import { createHmac, timingSafeEqual } from "node:crypto";
import { db, send, currentUser, sameOrigin } from "../lib/auth.js";

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
}
function unsubscribeToken(userId) {
  const signature = createHmac("sha256", process.env.POSTGRES_URL).update("fintrax-unsubscribe:" + userId).digest("hex");
  return userId + "." + signature;
}
function validUnsubscribeToken(token) {
  if (typeof token !== "string") return null;
  const [userId, signature, extra] = token.split(".");
  if (extra || !/^[0-9a-f-]{36}$/i.test(userId || "") || !/^[a-f0-9]{64}$/i.test(signature || "")) return null;
  const expected = createHmac("sha256", process.env.POSTGRES_URL).update("fintrax-unsubscribe:" + userId).digest();
  const supplied = Buffer.from(signature, "hex");
  return supplied.length === expected.length && timingSafeEqual(supplied, expected) ? userId : null;
}
function htmlPage(res, title, message) {
  res.statusCode = 200;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end("<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>" + escapeHtml(title) + " — FINTRAX</title><body style=\"margin:0;background:#050c16;color:#f2f7fc;font:16px system-ui;display:grid;min-height:100vh;place-items:center;padding:24px\"><main style=\"max-width:520px;background:#091827;border:1px solid #23635a;border-radius:18px;padding:32px\"><div style=\"color:#14d397;font-weight:800;letter-spacing:3px\">FINTRAX</div><h1>" + escapeHtml(title) + "</h1><p style=\"color:#b7c8d6;line-height:1.7\">" + escapeHtml(message) + "</p><a style=\"color:#14d397\" href=\"/\">Return to FINTRAX</a></main></body></html>");
}
async function requireAdmin(req) {
  const user = await currentUser(req);
  if (!user) return { error: "Sign in to your FINTRAX organizational account.", status: 401 };
  const result = await db().query("select role from private.users where id=$1 and account_status='active' and email_verified_at is not null", [user.id]);
  if (!result.rowCount || result.rows[0].role !== "org_admin") return { error: "Administrator access is required.", status: 403 };
  return { user };
}
async function sendBrevoBatch(recipients, subject, bodyText) {
  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.FINTRAX_EMAIL_FROM || process.env.GMAIL_USER;
  if (!apiKey || !senderEmail) throw new Error("Transactional email service is not configured.");
  const messageVersions = recipients.map(recipient => {
    const token = unsubscribeToken(recipient.id);
    const unsubscribeUrl = "https://fintrax-zfue.onrender.com/api/email/unsubscribe?token=" + encodeURIComponent(token);
    const safeBody = escapeHtml(bodyText).replace(/\r?\n/g, "<br>");
    const htmlContent = '<div style="font-family:Arial,sans-serif;max-width:620px;margin:auto;color:#17212b;line-height:1.65"><div style="font-weight:800;letter-spacing:2px;color:#079b73;margin-bottom:22px">FINTRAX</div><div>' + safeBody + '</div><hr style="border:0;border-top:1px solid #ddd;margin:28px 0 12px"><p style="font-size:12px;color:#667085">You are receiving this because you opted in to FINTRAX email updates. <a href="' + escapeHtml(unsubscribeUrl) + '">Unsubscribe</a>.</p></div>';
    return { to: [{ email: recipient.email }], htmlContent, textContent: bodyText + "\n\nUnsubscribe: " + unsubscribeUrl };
  });
  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "accept": "application/json", "api-key": apiKey, "content-type": "application/json" },
    body: JSON.stringify({
      sender: { name: "FINTRAX", email: senderEmail },
      subject,
      htmlContent: "<div>FINTRAX update</div>",
      textContent: bodyText,
      messageVersions
    }),
    signal: AbortSignal.timeout(20000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("Brevo returned HTTP " + response.status);
  if (Array.isArray(data.messageIds) && data.messageIds.length !== recipients.length) throw new Error("Brevo accepted an unexpected number of campaign messages.");
}

export default async function handler(req, res) {
  const action = String(req.query?.action || "campaigns");
  const url = new URL(req.url || "/", "https://" + (req.headers.host || "localhost"));
  if (action === "unsubscribe") {
    const userId = validUnsubscribeToken(url.searchParams.get("token"));
    if (!userId) return htmlPage(res, "Invalid link", "This unsubscribe link is invalid. You can manage email preferences from your FINTRAX account.");
    if (req.method === "GET") {
      res.statusCode = 200;
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      return res.end("<!doctype html><html lang=\\"en\\"><meta charset=\\"utf-8\\"><meta name=\\"viewport\\" content=\\"width=device-width,initial-scale=1\\"><title>Unsubscribe — FINTRAX</title><body style=\\"margin:0;background:#050c16;color:#f2f7fc;font:16px system-ui;display:grid;min-height:100vh;place-items:center;padding:24px\\"><main style=\\"max-width:520px;background:#091827;border:1px solid #23635a;border-radius:18px;padding:32px\\"><div style=\\"color:#14d397;font-weight:800;letter-spacing:3px\\">FINTRAX</div><h1>Unsubscribe from updates?</h1><p style=\\"color:#b7c8d6;line-height:1.7\\">Confirm below to stop FINTRAX research insights, product updates and announcements. Essential account and security emails may still be sent.</p><form method=\\"post\\"><button style=\\"border:0;border-radius:9px;padding:12px 18px;background:#14d397;color:#032218;font-weight:800\\">Confirm unsubscribe</button></form></main></body></html>");
    }
    if (req.method !== "POST") { res.setHeader("Allow","GET, POST"); return send(res,405,{error:"Method not allowed."}); }
    if (!sameOrigin(req)) return send(res,403,{error:"Request origin rejected."});
    try {
      await db().query("update private.users set marketing_opt_in=false,marketing_unsubscribed_at=now() where id=$1", [userId]);
      return htmlPage(res, "Unsubscribed", "You will no longer receive FINTRAX campaign emails. Essential account and security emails may still be sent.");
    } catch (error) {
      console.error("FINTRAX unsubscribe failed:", error instanceof Error ? error.message : "unknown");
      return htmlPage(res, "Unable to update preferences", "Please try again later.");
    }
  }

  if (action === "preferences") {
    if (!["GET","POST"].includes(req.method)) { res.setHeader("Allow","GET, POST"); return send(res,405,{error:"Method not allowed."}); }
    if (req.method === "POST" && !sameOrigin(req)) return send(res,403,{error:"Request origin rejected."});
    const user = await currentUser(req);
    if (!user) return send(res,401,{error:"Sign in to manage email preferences."});
    try {
      if (req.method === "GET") {
        const result = await db().query("select marketing_opt_in,marketing_unsubscribed_at from private.users where id=$1",[user.id]);
        return send(res,200,{ok:true,optIn:result.rows[0]?.marketing_opt_in===true && !result.rows[0]?.marketing_unsubscribed_at});
      }
      if (typeof req.body?.optIn !== "boolean") return send(res,400,{error:"Choose whether to receive FINTRAX updates."});
      await db().query("update private.users set marketing_opt_in=$2,marketing_opted_at=case when $2 then now() else marketing_opted_at end,marketing_unsubscribed_at=case when $2 then null else now() end,updated_at=now() where id=$1",[user.id,req.body.optIn]);
      return send(res,200,{ok:true,optIn:req.body.optIn,message:req.body.optIn?"Email updates enabled.":"You have been unsubscribed from FINTRAX updates."});
    } catch (error) {
      console.error("FINTRAX email preferences failed:",error instanceof Error?error.message:"unknown");
      return send(res,503,{error:"Email preferences are temporarily unavailable."});
    }
  }

  if (action !== "campaigns") return send(res,404,{error:"Unknown email action."});
  if (!["GET","POST"].includes(req.method)) { res.setHeader("Allow","GET, POST"); return send(res,405,{error:"Method not allowed."}); }
  if (req.method === "POST" && !sameOrigin(req)) return send(res,403,{error:"Request origin rejected."});
  const auth = await requireAdmin(req);
  if (auth.error) return send(res,auth.status,{error:auth.error});

  if (req.method === "GET") {
    try {
      const [stats, campaigns] = await Promise.all([
        db().query("select count(*)::int as total, count(*) filter (where marketing_opt_in=true and marketing_unsubscribed_at is null and email_verified_at is not null and account_status='active')::int as subscribed from private.users"),
        db().query("select id,subject,status,recipient_count,sent_count,failed_count,created_at,completed_at from private.email_campaigns order by created_at desc limit 25")
      ]);
      return send(res,200,{ok:true,user:{email:auth.user.email},stats:stats.rows[0],campaigns:campaigns.rows});
    } catch (error) {
      console.error("FINTRAX Email Centre load failed:",error instanceof Error?error.message:"unknown");
      return send(res,503,{error:"Email Centre data is temporarily unavailable."});
    }
  }

  const subject = typeof req.body?.subject === "string" ? req.body.subject.trim() : "";
  const bodyText = typeof req.body?.body === "string" ? req.body.body.trim() : "";
  const idempotencyKey = typeof req.body?.idempotencyKey === "string" ? req.body.idempotencyKey : "";
  if (subject.length < 3 || subject.length > 150) return send(res,400,{error:"Subject must be 3–150 characters."});
  if (bodyText.length < 10 || bodyText.length > 10000) return send(res,400,{error:"Message must be 10–10,000 characters."});
  if (!/^[0-9a-f-]{36}$/i.test(idempotencyKey)) return send(res,400,{error:"Refresh the page and try again."});
  if (!process.env.BREVO_API_KEY) return send(res,503,{error:"Brevo email delivery is not configured."});

  const client = await db().connect();
  let campaign;
  let recipients;
  try {
    await client.query("begin");
    const existing = await client.query("select id,status from private.email_campaigns where idempotency_key=$1 for update",[idempotencyKey]);
    if (existing.rowCount) {
      await client.query("rollback");
      return send(res,409,{error:"This campaign request has already been submitted. Refresh the campaign history."});
    }
    const eligible = await client.query("select id,email from private.users where account_status='active' and email_verified_at is not null and marketing_opt_in=true and marketing_unsubscribed_at is null order by created_at asc limit 201");
    if (!eligible.rowCount) { await client.query("rollback"); return send(res,400,{error:"There are no verified users who have opted in to FINTRAX email updates yet."}); }
    if (eligible.rowCount > 200) { await client.query("rollback"); return send(res,400,{error:"This campaign exceeds the 200-recipient safety limit. Contact FINTRAX support to arrange a larger send."}); }
    const created = await client.query("insert into private.email_campaigns(idempotency_key,created_by,subject,body_text,recipient_count) values($1,$2,$3,$4,$5) returning id",[idempotencyKey,auth.user.id,subject,bodyText,eligible.rowCount]);
    campaign = created.rows[0].id;
    recipients = eligible.rows;
    for (const recipient of recipients) await client.query("insert into private.email_campaign_recipients(campaign_id,user_id,email) values($1,$2,$3)",[campaign,recipient.id,recipient.email]);
    await client.query("commit");
  } catch (error) {
    await client.query("rollback").catch(()=>{});
    console.error("FINTRAX campaign creation failed:",error instanceof Error?error.message:"unknown");
    return send(res,500,{error:"The campaign could not be prepared."});
  } finally { client.release(); }

  const host = "fintrax-zfue.onrender.com";
  let sent = 0, failed = 0;
  try {
    await sendBrevoBatch(recipients,subject,bodyText);
    sent = recipients.length;
    await db().query("update private.email_campaign_recipients set status='sent',sent_at=now() where campaign_id=$1",[campaign]);
  } catch (error) {
    failed = recipients.length;
    await db().query("update private.email_campaign_recipients set status='failed',error_message=$2 where campaign_id=$1",[campaign,String(error instanceof Error?error.message:"Delivery failed").slice(0,250)]);
  }
  const status = failed === 0 ? "completed" : sent === 0 ? "failed" : "completed_with_errors";
  await db().query("update private.email_campaigns set status=$2,sent_count=$3,failed_count=$4,completed_at=now() where id=$1",[campaign,status,sent,failed]);
  return send(res,200,{ok:true,campaignId:campaign,status,recipientCount:recipients.length,sentCount:sent,failedCount:failed});
}
