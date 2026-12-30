import { db, send, method, sameOrigin, normalizeEmail, randomToken, tokenHash, sendResetEmail, rateLimit } from "../../lib/auth.js";

export default async function handler(req, res) {
  if (!method(req, res, "POST")) return;
  if (!sameOrigin(req)) return send(res, 403, { error: "Request origin rejected." });
  const email = normalizeEmail(req.body?.email);
  const ip = String(req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  if (!rateLimit("forgot:" + ip, 4, 15 * 60 * 1000)) return send(res, 429, { error: "Too many requests. Please wait and try again." });
  if (!email) return send(res, 400, { error: "Enter your email address." });
  try {
    const found = await db().query("select id,full_name,email from private.users where lower(email)=lower($1) and account_status='active' and email_verified_at is not null limit 1", [email]);
    if (found.rowCount) {
      const user = found.rows[0], token = randomToken(32);
      await db().query("update private.password_reset_tokens set consumed_at=now() where user_id=$1 and consumed_at is null", [user.id]);
      await db().query("insert into private.password_reset_tokens(user_id,token_hash,expires_at) values($1,$2,now()+interval '30 minutes')", [user.id, tokenHash(token, "password-reset")]);
      const origin = "https://" + String(req.headers["x-forwarded-host"] || req.headers.host).split(",")[0];
      await sendResetEmail(user.email, user.full_name, origin + "/reset-password.html?token=" + encodeURIComponent(token));
    }
    return send(res, 200, { ok: true, message: "If an active account matches that email, a password-reset link has been sent." });
  } catch (error) {
    console.error("FINTRAX password reset request failed:", error instanceof Error ? error.message : "unknown");
    return send(res, 503, { error: "Password recovery is temporarily unavailable. Please try again." });
  }
}
