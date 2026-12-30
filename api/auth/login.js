import { db, send, method, sameOrigin, normalizeEmail, verifyPassword, createSession, sessionCookie, rateLimit } from "../../lib/auth.js";

export default async function handler(req, res) {
  if (!method(req, res, "POST")) return;
  if (!sameOrigin(req)) return send(res, 403, { error: "Request origin rejected." });
  const email = normalizeEmail(req.body?.email);
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  const ip = String(req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  if (!rateLimit("login:" + ip + ":" + email, 8)) return send(res, 429, { error: "Too many sign-in attempts. Please wait and try again." });
  if (!email || !password) return send(res, 400, { error: "Enter your email and password." });
  try {
    const result = await db().query("select id,full_name,email,password_hash,email_verified_at,account_status from private.users where lower(email)=lower($1) limit 1", [email]);
    if (!result.rowCount || !(await verifyPassword(password, result.rows[0].password_hash))) return send(res, 401, { error: "Email or password is incorrect." });
    const user = result.rows[0];
    if (!user.email_verified_at || user.account_status === "pending") return send(res, 403, { error: "Verify your email before signing in.", needsVerification: true });
    if (user.account_status !== "active") return send(res, 403, { error: "This account is not currently active. Contact FINTRAX support." });
    const token = await createSession(user.id, req);
    return send(res, 200, { ok: true, user: { id: user.id, fullName: user.full_name, email: user.email } }, { "Set-Cookie": sessionCookie(token) });
  } catch (error) {
    console.error("FINTRAX login failed:", error instanceof Error ? error.message : "unknown");
    return send(res, 500, { error: "Sign-in is temporarily unavailable. Please try again." });
  }
}
