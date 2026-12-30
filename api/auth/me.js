import { send, method, currentUser } from "../../lib/auth.js";

export default async function handler(req, res) {
  if (!method(req, res, "GET")) return;
  try {
    const user = await currentUser(req);
    if (!user) return send(res, 401, { authenticated: false });
    return send(res, 200, { authenticated: true, user: { id: user.id, fullName: user.full_name, email: user.email, emailVerifiedAt: user.email_verified_at } });
  } catch (error) {
    console.error("FINTRAX session check failed:", error instanceof Error ? error.message : "unknown");
    return send(res, 503, { error: "Account service is temporarily unavailable." });
  }
}
