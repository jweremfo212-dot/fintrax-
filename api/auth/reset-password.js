import { db, send, method, sameOrigin, passwordHash, tokenHash } from "../../lib/auth.js";

export default async function handler(req, res) {
  if (!method(req, res, "POST")) return;
  if (!sameOrigin(req)) return send(res, 403, { error: "Request origin rejected." });
  const token = typeof req.body?.token === "string" ? req.body.token : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!token || token.length < 30) return send(res, 400, { error: "This reset link is invalid or expired." });
  if (password.length < 10 || password.length > 128) return send(res, 400, { error: "Your new password must be 10–128 characters." });
  const client = await db().connect();
  try {
    await client.query("begin");
    const result = await client.query("select id,user_id from private.password_reset_tokens where token_hash=$1 and consumed_at is null and expires_at>now() limit 1 for update", [tokenHash(token, "password-reset")]);
    if (!result.rowCount) { await client.query("rollback"); return send(res, 400, { error: "This reset link is invalid or expired." }); }
    const userId = result.rows[0].user_id;
    const newHash = await passwordHash(password);
    await client.query("update private.users set password_hash=$1,updated_at=now() where id=$2", [newHash, userId]);
    await client.query("update private.password_reset_tokens set consumed_at=now() where user_id=$1 and consumed_at is null", [userId]);
    await client.query("update private.sessions set revoked_at=now() where user_id=$1 and revoked_at is null", [userId]);
    await client.query("commit");
    return send(res, 200, { ok: true, message: "Password updated. Sign in with your new password." });
  } catch (error) {
    await client.query("rollback").catch(() => {});
    console.error("FINTRAX password reset failed:", error instanceof Error ? error.message : "unknown");
    return send(res, 500, { error: "Your password could not be reset. Please try again." });
  } finally { client.release(); }
}
