import { Pool } from "pg";
import { randomBytes, randomInt, createHash, createHmac, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCallback);
let pool;

export function db() {
  if (!process.env.POSTGRES_URL) throw new Error("POSTGRES_URL is not configured.");
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.POSTGRES_URL,
      ssl: { rejectUnauthorized: false },
      // Ask PostgreSQL for writable transactions; this cannot override a read replica or read-only role.
      options: "-c default_transaction_read_only=off",
      max: 5,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 8000,
      allowExitOnIdle: true
    });
    // Supabase's managed PostgreSQL configuration starts sessions read-only.
    // Queue a session-level override on every newly-created pooled connection before
    // Pool.query() or checked-out clients can issue application statements.
    pool.on("connect", client => {
      client.query("SET SESSION default_transaction_read_only = off")
        .then(async () => {
          await client.query("BEGIN");
          try {
            await client.query("UPDATE private.sessions SET last_seen_at = last_seen_at WHERE false");
            await client.query("INSERT INTO private.sessions (user_id, token_hash, expires_at, last_seen_at) SELECT NULL, '__fintrax_permission_probe__', now(), now() WHERE false");
            await client.query("ROLLBACK");
          } catch (error) {
            await client.query("ROLLBACK").catch(() => {});
            throw error;
          }
          return client.query("select current_user as db_role, current_setting('transaction_read_only') as transaction_read_only, current_setting('default_transaction_read_only') as default_transaction_read_only, pg_is_in_recovery() as is_replica");
        })
        .then(result => console.info("FINTRAX auth database write permissions verified:", JSON.stringify(result.rows[0])))
        .catch(error => console.error("FINTRAX writable-session initialization failed:", error instanceof Error ? error.message : "unknown"));
    });
  }
  return pool;
}

export function send(res, status, body, extraHeaders = {}) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Vary", "Cookie");
  for (const [key, value] of Object.entries(extraHeaders)) res.setHeader(key, value);
  res.end(JSON.stringify(body));
}

export function method(req, res, allowed) {
  if (req.method === allowed) return true;
  res.setHeader("Allow", allowed);
  send(res, 405, { error: "Method not allowed." });
  return false;
}

export function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
    return parsed.host === host;
  } catch { return false; }
}

export function normalizeEmail(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function hash(value) {
  return createHash("sha256").update(String(value)).digest("hex");
}

function pepperedHash(value, purpose) {
  const secret = process.env.POSTGRES_URL;
  if (!secret) throw new Error("POSTGRES_URL is not configured.");
  return createHmac("sha256", secret).update(purpose).update(":").update(String(value)).digest("hex");
}

export function codeHash(userId, code) {
  return pepperedHash(userId + ":" + code, "email-verification");
}

export function tokenHash(token, purpose = "session") {
  return pepperedHash(token, purpose);
}

export async function passwordHash(password) {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return "scrypt$16384$8$1$" + salt.toString("base64url") + "$" + Buffer.from(derived).toString("base64url");
}

export async function verifyPassword(password, stored) {
  try {
    const [scheme, n, r, p, saltText, hashText] = String(stored).split("$");
    if (scheme !== "scrypt" || Number(n) !== 16384 || Number(r) !== 8 || Number(p) !== 1) return false;
    const salt = Buffer.from(saltText, "base64url");
    const expected = Buffer.from(hashText, "base64url");
    const actual = Buffer.from(await scrypt(password, salt, expected.length, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }));
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch { return false; }
}

export function randomToken(bytes = 32) {
  return randomBytes(bytes).toString("base64url");
}

export function randomCode() {
  return String(randomInt(0, 1000000)).padStart(6, "0");
}

export function sessionCookie(token, maxAge = 60 * 60 * 24 * 14) {
  return "fintrax_session=" + token + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=" + maxAge;
}

export function clearSessionCookie() {
  return "fintrax_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0";
}

export function readCookie(req, name) {
  const raw = String(req.headers.cookie || "");
  for (const part of raw.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) return decodeURIComponent(part.slice(index + 1).trim());
  }
  return "";
}

export async function currentUser(req) {
  const token = readCookie(req, "fintrax_session");
  if (!token) return null;
  const result = await db().query(
    "select u.id, u.full_name, u.email, u.email_verified_at, u.account_status, u.role from private.sessions s join private.users u on u.id=s.user_id where s.token_hash=$1 and s.revoked_at is null and s.expires_at > now() and u.account_status='active' and u.email_verified_at is not null limit 1",
    [tokenHash(token)]
  );
  if (!result.rowCount) return null;
  await db().query("update private.sessions set last_seen_at=now() where token_hash=$1", [tokenHash(token)]);
  return result.rows[0];
}

export async function createSession(userId, req, executor = db()) {
  const token = randomToken(32);
  await executor.query(
    "insert into private.sessions (user_id, token_hash, expires_at, last_seen_at, user_agent) values ($1,$2,now()+interval '14 days',now(),$3)",
    [userId, tokenHash(token), String(req.headers["user-agent"] || "").slice(0, 500) || null]
  );
  return token;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
}

async function sendEmailViaBrevo({ to, subject, text, html }) {
  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.FINTRAX_EMAIL_FROM || process.env.GMAIL_USER;
  if (!apiKey) throw new Error("BREVO_API_KEY is not configured.");
  if (!senderEmail) throw new Error("FINTRAX_EMAIL_FROM is not configured.");

  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "accept": "application/json",
      "api-key": apiKey,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      sender: { name: "FINTRAX", email: senderEmail },
      to: [{ email: to }],
      subject,
      textContent: text,
      htmlContent: html
    }),
    signal: AbortSignal.timeout(15000)
  });

  if (!response.ok) {
    throw new Error("Brevo email API returned HTTP " + response.status + ".");
  }
}

export async function sendNewUserAdminAlert({ name, email, createdAt }) {
  const adminEmail = process.env.FINTRAX_ADMIN_EMAIL || "fintrax.research@gmail.com";
  const safeName = escapeHtml(name || "New member");
  const safeEmail = escapeHtml(email);
  const registered = new Date(createdAt || Date.now()).toISOString();
  await sendEmailViaBrevo({
    to: adminEmail,
    subject: "New FINTRAX account registration",
    text: "A new FINTRAX account has been registered.\n\nName: " + (name || "Not provided") + "\nEmail: " + email + "\nRegistered: " + registered + "\nStatus: Pending email verification.\n\nOpen the organization dashboard: https://fintrax-zfue.onrender.com/organization.html",
    html: '<div style="background:#071321;padding:28px;font-family:Arial,sans-serif;color:#edf6ff"><div style="max-width:560px;margin:auto;border:1px solid #1d4a4a;border-radius:16px;padding:26px;background:#0b1d2b"><div style="font-weight:800;letter-spacing:2px;color:#22d7a0">FINTRAX</div><h2>New account registered</h2><p style="color:#b3c4d3">A new person has created a FINTRAX account.</p><p><strong>Name:</strong> ' + safeName + '</p><p><strong>Email:</strong> ' + safeEmail + '</p><p><strong>Registered:</strong> ' + escapeHtml(registered) + '</p><p><strong>Current status:</strong> Pending email verification</p><p><a href="https://fintrax-zfue.onrender.com/organization.html" style="color:#22d7a0">Open Organization Centre</a></p></div></div>'
  });
}

export async function sendVerificationEmail(email, name, code) {
  const sender = process.env.GMAIL_USER;
  const safeName = escapeHtml(name || "there");
  await sendEmailViaBrevo({
    to: email,
    subject: "Your FINTRAX verification code",
    text: "Hello " + (name || "there") + ",\n\nYour FINTRAX verification code is " + code + ". It expires in 10 minutes. If you did not request this, you can ignore this email.",
    html: '<div style="background:#071321;padding:32px;font-family:Arial,sans-serif;color:#edf6ff"><div style="max-width:520px;margin:auto;border:1px solid #1d4a4a;border-radius:18px;padding:28px;background:#0b1d2b"><div style="font-weight:800;letter-spacing:2px;color:#22d7a0">FINTRAX</div><h2 style="margin:24px 0 8px">Verify your email</h2><p style="color:#b3c4d3">Hello ' + safeName + ', use this code to activate your FINTRAX account:</p><div style="font-size:32px;letter-spacing:8px;font-weight:800;color:#22d7a0;padding:18px 0">' + code + '</div><p style="color:#b3c4d3">This code expires in 10 minutes and can only be used once.</p><p style="font-size:12px;color:#8196a8">If you did not request this, ignore this email.</p></div></div>'
  });
}

export async function sendResetEmail(email, name, link) {
  const sender = process.env.GMAIL_USER;
  const safeName = escapeHtml(name || "there");
  const safeLink = escapeHtml(link);
  await sendEmailViaBrevo({
    to: email,
    subject: "Reset your FINTRAX password",
    text: "Hello " + (name || "there") + ",\n\nReset your FINTRAX password using this link: " + link + "\nThe link expires in 30 minutes.",
    html: '<div style="background:#071321;padding:32px;font-family:Arial,sans-serif;color:#edf6ff"><div style="max-width:520px;margin:auto;border:1px solid #1d4a4a;border-radius:18px;padding:28px;background:#0b1d2b"><div style="font-weight:800;letter-spacing:2px;color:#22d7a0">FINTRAX</div><h2>Reset your password</h2><p style="color:#b3c4d3">Hello ' + safeName + ', use the link below. It expires in 30 minutes.</p><p><a href="' + safeLink + '" style="display:inline-block;padding:13px 18px;border-radius:9px;background:#22d7a0;color:#062218;text-decoration:none;font-weight:700">Reset password</a></p><p style="font-size:12px;color:#8196a8">If you did not request this, ignore this email.</p></div></div>'
  });
}

const windows = new Map();
export function rateLimit(key, limit = 8, windowMs = 10 * 60 * 1000) {
  const now = Date.now();
  const entry = windows.get(key);
  if (!entry || now - entry.start >= windowMs) {
    windows.set(key, { start: now, count: 1 });
    return true;
  }
  if (entry.count >= limit) return false;
  entry.count += 1;
  return true;
}
