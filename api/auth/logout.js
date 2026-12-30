import { db, send, method, sameOrigin, readCookie, tokenHash, clearSessionCookie } from "../../lib/auth.js";

export default async function handler(req, res) {
  if (!method(req, res, "POST")) return;
  if (!sameOrigin(req)) return send(res, 403, { error: "Request origin rejected." });
  try {
    const token = readCookie(req, "fintrax_session");
    if (token) await db().query("update private.sessions set revoked_at=now() where token_hash=$1 and revoked_at is null", [tokenHash(token)]);
    return send(res, 200, { ok: true, message: "Signed out." }, { "Set-Cookie": clearSessionCookie() });
  } catch (error) {
    console.error("FINTRAX logout failed:", error instanceof Error ? error.message : "unknown");
    return send(res, 500, { error: "Could not sign out. Please try again." }, { "Set-Cookie": clearSessionCookie() });
  }
}
