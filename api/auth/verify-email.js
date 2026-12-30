import { db, send, method, sameOrigin, normalizeEmail, codeHash, createSession, sessionCookie, rateLimit } from "../../lib/auth.js";

export default async function handler(req, res) {
  if (!method(req, res, "POST")) return;
  if (!sameOrigin(req)) return send(res, 403, { error: "Request origin rejected." });
  const email = normalizeEmail(req.body?.email);
  const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
  const ip = String(req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  if (!rateLimit("verify:" + ip + ":" + email, 10)) return send(res, 429, { error: "Too many verification attempts. Request a new code later." });
  if (!email || !/^\d{6}$/.test(code)) return send(res, 400, { error: "Enter your email and six-digit code." });

  const client = await db().connect();
  try {
    await client.query("begin");
    const user = await client.query("select id,full_name,email,account_status,email_verified_at from private.users where lower(email)=lower($1) for update", [email]);
    if (!user.rowCount) { await client.query("rollback"); return send(res, 400, { error: "The code is invalid or expired." }); }
    const row = user.rows[0];
    if (row.email_verified_at && row.account_status === "active") { await client.query("rollback"); return send(res, 200, { ok: true, message: "Email already verified. Please sign in." }); }
    const record = await client.query("select id,code_hash,expires_at,attempts from private.email_verification_codes where user_id=$1 and consumed_at is null order by created_at desc limit 1 for update", [row.id]);
    if (!record.rowCount || new Date(record.rows[0].expires_at) <= new Date() || record.rows[0].attempts >= 5) {
      await client.query("rollback");
      return send(res, 400, { error: "The code is invalid or expired. Request a new code." });
    }
    const expected = codeHash(row.id, code);
    if (expected !== record.rows[0].code_hash) {
      await client.query("update private.email_verification_codes set attempts=attempts+1 where id=$1", [record.rows[0].id]);
      await client.query("commit");
      return send(res, 400, { error: "The code is incorrect. Check it and try again." });
    }
    await client.query("update private.email_verification_codes set consumed_at=now() where id=$1", [record.rows[0].id]);
    await client.query("update private.users set email_verified_at=coalesce(email_verified_at,now()),account_status='active',updated_at=now() where id=$1", [row.id]);
    const token = await createSession(row.id, req, client);
    await client.query("commit");
    return send(res, 200, { ok: true, message: "Email verified. Your FINTRAX account is active.", user: { id: row.id, fullName: row.full_name, email: row.email } }, { "Set-Cookie": sessionCookie(token) });
  } catch (error) {
    await client.query("rollback").catch(() => {});
    console.error("FINTRAX email verification failed:", error instanceof Error ? error.message : "unknown");
    return send(res, 500, { error: "Email verification could not be completed. Please try again." });
  } finally { client.release(); }
}
