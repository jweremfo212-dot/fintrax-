import { db, send, method, sameOrigin, normalizeEmail, passwordHash, randomCode, codeHash, sendVerificationEmail, rateLimit } from "../../lib/auth.js";

export default async function handler(req, res) {
  if (!method(req, res, "POST")) return;
  if (!sameOrigin(req)) return send(res, 403, { error: "Request origin rejected." });
  const ip = String(req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  if (!rateLimit("register:" + ip, 5)) return send(res, 429, { error: "Too many registration attempts. Please wait and try again." });

  const fullName = typeof req.body?.fullName === "string" ? req.body.fullName.trim().replace(/\s+/g, " ") : "";
  const email = normalizeEmail(req.body?.email);
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (fullName.length < 2 || fullName.length > 100) return send(res, 400, { error: "Enter your full name (2–100 characters)." });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 254) return send(res, 400, { error: "Enter a valid email address." });
  if (password.length < 10 || password.length > 128) return send(res, 400, { error: "Your password must be 10–128 characters." });

  const client = await db().connect();
  try {
    await client.query("begin");
    const existing = await client.query("select id, account_status, email_verified_at from private.users where lower(email)=lower($1) for update", [email]);
    if (existing.rowCount && existing.rows[0].email_verified_at) {
      await client.query("rollback");
      return send(res, 409, { error: "An account with this email already exists. Sign in or use password recovery." });
    }
    const hash = await passwordHash(password);
    let userId;
    if (existing.rowCount) {
      userId = existing.rows[0].id;
      await client.query("update private.users set full_name=$1,password_hash=$2,account_status='pending',updated_at=now() where id=$3", [fullName, hash, userId]);
      await client.query("update private.email_verification_codes set consumed_at=now() where user_id=$1 and consumed_at is null", [userId]);
    } else {
      const inserted = await client.query("insert into private.users(full_name,email,password_hash,account_status) values($1,$2,$3,'pending') returning id", [fullName, email, hash]);
      userId = inserted.rows[0].id;
    }
    const code = randomCode();
    await client.query("insert into private.email_verification_codes(user_id,code_hash,expires_at) values($1,$2,now()+interval '10 minutes')", [userId, codeHash(userId, code)]);
    await client.query("commit");
    try {
      await sendVerificationEmail(email, fullName, code);
    } catch (mailError) {
      console.error("FINTRAX verification email failed:", mailError instanceof Error ? mailError.message : "unknown");
      return send(res, 503, { error: "Your account is saved as pending, but the verification email could not be sent. Check FINTRAX mail configuration and use resend code." });
    }
    return send(res, 201, { ok: true, message: "Verification code sent. Check your inbox and spam folder.", email });
  } catch (error) {
    await client.query("rollback").catch(() => {});
    console.error("FINTRAX registration failed:", error instanceof Error ? error.message : "unknown");
    return send(res, 500, { error: "Registration could not be completed. Please try again." });
  } finally { client.release(); }
}
