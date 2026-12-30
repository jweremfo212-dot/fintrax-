import { db, send, method, sameOrigin, normalizeEmail, randomCode, codeHash, sendVerificationEmail, rateLimit } from "../../lib/auth.js";

export default async function handler(req, res) {
  if (!method(req, res, "POST")) return;
  if (!sameOrigin(req)) return send(res, 403, { error: "Request origin rejected." });
  const email = normalizeEmail(req.body?.email);
  const ip = String(req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  if (!rateLimit("resend:" + ip + ":" + email, 3, 15 * 60 * 1000)) return send(res, 429, { error: "Please wait before requesting another code." });
  if (!email) return send(res, 400, { error: "Enter your email address." });

  const client = await db().connect();
  try {
    await client.query("begin");
    const found = await client.query("select id,full_name,email,email_verified_at from private.users where lower(email)=lower($1) for update", [email]);
    if (!found.rowCount || found.rows[0].email_verified_at) {
      await client.query("rollback");
      return send(res, 200, { ok: true, message: "If the account needs verification, a new code will be sent." });
    }
    const user = found.rows[0];
    const recent = await client.query("select created_at from private.email_verification_codes where user_id=$1 order by created_at desc limit 1", [user.id]);
    if (recent.rowCount && Date.now() - new Date(recent.rows[0].created_at).getTime() < 60_000) {
      await client.query("rollback");
      return send(res, 429, { error: "Wait one minute before requesting another code." });
    }
    await client.query("update private.email_verification_codes set consumed_at=now() where user_id=$1 and consumed_at is null", [user.id]);
    const code = randomCode();
    await client.query("insert into private.email_verification_codes(user_id,code_hash,expires_at) values($1,$2,now()+interval '10 minutes')", [user.id, codeHash(user.id, code)]);
    await client.query("commit");
    await sendVerificationEmail(user.email, user.full_name, code);
    return send(res, 200, { ok: true, message: "A new verification code has been sent if the account requires verification." });
  } catch (error) {
    await client.query("rollback").catch(() => {});
    console.error("FINTRAX resend failed:", error instanceof Error ? error.message : "unknown");
    return send(res, 503, { error: "The verification email could not be sent. Please try again later." });
  } finally { client.release(); }
}
