import {
  db, send, method, sameOrigin, normalizeEmail, passwordHash, verifyPassword,
  randomCode, codeHash, sendVerificationEmail, sendNewUserAdminAlert, createSession, sessionCookie,
  clearSessionCookie, readCookie, tokenHash, randomToken, sendResetEmail, rateLimit, currentUser
} from "../../lib/auth.js";

export default async function handler(req, res) {
  const action = String(req.query?.action || req.url?.split("?")[0].split("/").pop() || "").toLowerCase();
  const postActions = ["register","verify-email","resend-code","login","logout","forgot-password","reset-password","profile"];
  if (postActions.includes(action) && !method(req,res,"POST")) return;
  if (action === "me" && !method(req,res,"GET")) return;
  if (action !== "me" && !postActions.includes(action)) return send(res,404,{error:"Unknown authentication action."});
  if (action !== "me" && !sameOrigin(req)) return send(res,403,{error:"Request origin rejected."});

  const ip = String(req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  const body = req.body || {};

  if (action === "register") {
    if (!rateLimit("register:"+ip,5)) return send(res,429,{error:"Too many registration attempts. Please wait and try again."});
    const fullName = typeof body.fullName === "string" ? body.fullName.trim().replace(/\s+/g," ") : "";
    const email = normalizeEmail(body.email);
    const password = typeof body.password === "string" ? body.password : "";
    const marketingOptIn = body.marketingOptIn === true;
    if (fullName.length<2 || fullName.length>100) return send(res,400,{error:"Enter your full name (2–100 characters)."});
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length>254) return send(res,400,{error:"Enter a valid email address."});
    if (password.length<10 || password.length>128) return send(res,400,{error:"Your password must be 10–128 characters."});
    const client=await db().connect();
    try {
      await client.query("begin");
      const existing=await client.query("select id,account_status,email_verified_at from private.users where lower(email)=lower($1) for update",[email]);
      const isNewAccount = !existing.rowCount;
      if(existing.rowCount && existing.rows[0].email_verified_at){await client.query("rollback");return send(res,409,{error:"An account with this email already exists. Sign in or use password recovery."});}
      const hash=await passwordHash(password); let userId;
      if(existing.rowCount){userId=existing.rows[0].id;await client.query("update private.users set full_name=$1,password_hash=$2,account_status='pending',marketing_opt_in=$3,marketing_opted_at=case when $3 then now() else null end,marketing_unsubscribed_at=null,updated_at=now() where id=$4",[fullName,hash,marketingOptIn,userId]);await client.query("update private.email_verification_codes set consumed_at=now() where user_id=$1 and consumed_at is null",[userId]);}
      else {const inserted=await client.query("insert into private.users(full_name,email,password_hash,account_status,marketing_opt_in,marketing_opted_at) values($1,$2,$3,'pending',$4,case when $4 then now() else null end) returning id",[fullName,email,hash,marketingOptIn]);userId=inserted.rows[0].id;}
      const code=randomCode();
      await client.query("insert into private.email_verification_codes(user_id,code_hash,expires_at) values($1,$2,now()+interval '10 minutes')",[userId,codeHash(userId,code)]);
      await client.query("commit");
      if (isNewAccount) { try { await sendNewUserAdminAlert({ name: fullName, email, createdAt: new Date().toISOString() }); } catch (alertError) { console.error("FINTRAX new-user admin alert failed:", alertError instanceof Error ? alertError.message : "unknown"); } }
      try {await sendVerificationEmail(email,fullName,code);} catch(mailError){console.error("FINTRAX verification email failed:",mailError instanceof Error?mailError.message:"unknown");return send(res,503,{error:"Your account is saved as pending, but the verification email could not be sent. Check FINTRAX mail configuration and use resend code."});}
      return send(res,201,{ok:true,message:"Verification code sent. Check your inbox and spam folder.",email});
    } catch(error){await client.query("rollback").catch(()=>{});console.error("FINTRAX registration failed:",error instanceof Error?error.message:"unknown");return send(res,500,{error:"Registration could not be completed. Please try again."});}
    finally{client.release();}
  }

  if (action === "verify-email") {
    const email=normalizeEmail(body.email),code=typeof body.code==="string"?body.code.trim():"";
    if(!rateLimit("verify:"+ip+":"+email,10))return send(res,429,{error:"Too many verification attempts. Request a new code later."});
    if(!email||!/^\d{6}$/.test(code))return send(res,400,{error:"Enter your email and six-digit code."});
    const client=await db().connect();
    try{
      await client.query("begin");
      const user=await client.query("select id,full_name,email,account_status,email_verified_at from private.users where lower(email)=lower($1) for update",[email]);
      if(!user.rowCount){await client.query("rollback");return send(res,400,{error:"The code is invalid or expired."});}
      const row=user.rows[0];
      if(row.email_verified_at&&row.account_status==="active"){await client.query("rollback");return send(res,200,{ok:true,message:"Email already verified. Please sign in."});}
      const record=await client.query("select id,code_hash,expires_at,attempts from private.email_verification_codes where user_id=$1 and consumed_at is null order by created_at desc limit 1 for update",[row.id]);
      if(!record.rowCount||new Date(record.rows[0].expires_at)<=new Date()||record.rows[0].attempts>=5){await client.query("rollback");return send(res,400,{error:"The code is invalid or expired. Request a new code."});}
      if(codeHash(row.id,code)!==record.rows[0].code_hash){await client.query("update private.email_verification_codes set attempts=attempts+1 where id=$1",[record.rows[0].id]);await client.query("commit");return send(res,400,{error:"The code is incorrect. Check it and try again."});}
      await client.query("update private.email_verification_codes set consumed_at=now() where id=$1",[record.rows[0].id]);
      await client.query("update private.users set email_verified_at=coalesce(email_verified_at,now()),account_status='active',updated_at=now() where id=$1",[row.id]);
      const token=await createSession(row.id,req,client);
      await client.query("commit");
      return send(res,200,{ok:true,message:"Email verified. Your FINTRAX account is active.",user:{id:row.id,fullName:row.full_name,email:row.email}},{"Set-Cookie":sessionCookie(token)});
    }catch(error){await client.query("rollback").catch(()=>{});console.error("FINTRAX email verification failed:",error instanceof Error?error.message:"unknown");return send(res,500,{error:"Email verification could not be completed. Please try again."});}
    finally{client.release();}
  }

  if (action === "resend-code") {
    const email=normalizeEmail(body.email);
    if(!rateLimit("resend:"+ip+":"+email,3,15*60*1000))return send(res,429,{error:"Please wait before requesting another code."});
    if(!email)return send(res,400,{error:"Enter your email address."});
    const client=await db().connect();
    try{
      await client.query("begin");
      const found=await client.query("select id,full_name,email,email_verified_at from private.users where lower(email)=lower($1) for update",[email]);
      if(!found.rowCount||found.rows[0].email_verified_at){await client.query("rollback");return send(res,200,{ok:true,message:"If the account needs verification, a new code will be sent."});}
      const user=found.rows[0];
      const recent=await client.query("select created_at from private.email_verification_codes where user_id=$1 order by created_at desc limit 1",[user.id]);
      if(recent.rowCount&&Date.now()-new Date(recent.rows[0].created_at).getTime()<60000){await client.query("rollback");return send(res,429,{error:"Wait one minute before requesting another code."});}
      await client.query("update private.email_verification_codes set consumed_at=now() where user_id=$1 and consumed_at is null",[user.id]);
      const code=randomCode();
      await client.query("insert into private.email_verification_codes(user_id,code_hash,expires_at) values($1,$2,now()+interval '10 minutes')",[user.id,codeHash(user.id,code)]);
      await client.query("commit");
      await sendVerificationEmail(user.email,user.full_name,code);
      return send(res,200,{ok:true,message:"A new verification code has been sent if the account requires verification."});
    }catch(error){await client.query("rollback").catch(()=>{});console.error("FINTRAX resend failed:",error instanceof Error?error.message:"unknown");return send(res,503,{error:"The verification email could not be sent. Please try again later."});}
    finally{client.release();}
  }

  if (action === "login") {
    const email=normalizeEmail(body.email),password=typeof body.password==="string"?body.password:"";
    if(!rateLimit("login:"+ip+":"+email,8))return send(res,429,{error:"Too many sign-in attempts. Please wait and try again."});
    if(!email||!password)return send(res,400,{error:"Enter your email and password."});
    try{
      const result=await db().query("select id,full_name,email,password_hash,email_verified_at,account_status from private.users where lower(email)=lower($1) limit 1",[email]);
      if(!result.rowCount||!(await verifyPassword(password,result.rows[0].password_hash)))return send(res,401,{error:"Email or password is incorrect."});
      const user=result.rows[0];
      if(!user.email_verified_at||user.account_status==="pending")return send(res,403,{error:"Verify your email before signing in.",needsVerification:true});
      if(user.account_status!=="active")return send(res,403,{error:"This account is not currently active. Contact FINTRAX support."});
      const token=await createSession(user.id,req);
      return send(res,200,{ok:true,user:{id:user.id,fullName:user.full_name,email:user.email}},{"Set-Cookie":sessionCookie(token)});
    }catch(error){console.error("FINTRAX login failed:",error instanceof Error?error.message:"unknown");return send(res,500,{error:"Sign-in is temporarily unavailable. Please try again."});}
  }

  if (action === "logout") {
    try{const token=readCookie(req,"fintrax_session");if(token)await db().query("update private.sessions set revoked_at=now() where token_hash=$1 and revoked_at is null",[tokenHash(token)]);return send(res,200,{ok:true,message:"Signed out."},{"Set-Cookie":clearSessionCookie()});}
    catch(error){console.error("FINTRAX logout failed:",error instanceof Error?error.message:"unknown");return send(res,500,{error:"Could not sign out. Please try again."},{"Set-Cookie":clearSessionCookie()});}
  }

  if (action === "profile") {
    const user = await currentUser(req);
    if (!user) return send(res, 401, { error: "Please sign in to update your profile." });
    const fullName = typeof body.fullName === "string" ? body.fullName.trim().replace(/\\s+/g, " ") : "";
    if (fullName.length < 2 || fullName.length > 100) return send(res, 400, { error: "Your name must be 2–100 characters." });
    try {
      const updated = await db().query(
        "update private.users set full_name=$1,updated_at=now() where id=$2 returning id,full_name,email,role,email_verified_at",
        [fullName, user.id]
      );
      const u = updated.rows[0];
      return send(res, 200, { ok: true, message: "Your profile has been updated.", user: { id: u.id, fullName: u.full_name, email: u.email, role: u.role, emailVerifiedAt: u.email_verified_at } });
    } catch (error) {
      console.error("FINTRAX profile update failed:", error instanceof Error ? error.message : "unknown");
      return send(res, 500, { error: "Your profile could not be updated. Please try again." });
    }
  }

  if (action === "me") {
    try{const token=readCookie(req,"fintrax_session");if(!token)return send(res,401,{authenticated:false});const result=await db().query("select u.id,u.full_name,u.email,u.email_verified_at,u.account_status,u.role from private.sessions s join private.users u on u.id=s.user_id where s.token_hash=$1 and s.revoked_at is null and s.expires_at>now() and u.account_status='active' and u.email_verified_at is not null limit 1",[tokenHash(token)]);if(!result.rowCount)return send(res,401,{authenticated:false});await db().query("update private.sessions set last_seen_at=now() where token_hash=$1",[tokenHash(token)]);const u=result.rows[0];return send(res,200,{authenticated:true,user:{id:u.id,fullName:u.full_name,email:u.email,emailVerifiedAt:u.email_verified_at,role:u.role}});}
    catch(error){console.error("FINTRAX session check failed:",error instanceof Error?error.message:"unknown");return send(res,503,{error:"Account service is temporarily unavailable."});}
  }

  if (action === "forgot-password") {
    const email=normalizeEmail(body.email);
    if(!rateLimit("forgot:"+ip,4,15*60*1000))return send(res,429,{error:"Too many requests. Please wait and try again."});
    if(!email)return send(res,400,{error:"Enter your email address."});
    try{
      const found=await db().query("select id,full_name,email from private.users where lower(email)=lower($1) and account_status='active' and email_verified_at is not null limit 1",[email]);
      if(found.rowCount){const user=found.rows[0],token=randomToken(32);await db().query("update private.password_reset_tokens set consumed_at=now() where user_id=$1 and consumed_at is null",[user.id]);await db().query("insert into private.password_reset_tokens(user_id,token_hash,expires_at) values($1,$2,now()+interval '30 minutes')",[user.id,tokenHash(token,"password-reset")]);const host=String(req.headers["x-forwarded-host"]||req.headers.host||"");const origin="https://"+host.split(",")[0].trim();await sendResetEmail(user.email,user.full_name,origin+"/reset-password.html?token="+encodeURIComponent(token));}
      return send(res,200,{ok:true,message:"If an active account matches that email, a password-reset link has been sent."});
    }catch(error){console.error("FINTRAX password reset request failed:",error instanceof Error?error.message:"unknown");return send(res,503,{error:"Password recovery is temporarily unavailable. Please try again."});}
  }

  if (action === "reset-password") {
    const token=typeof body.token==="string"?body.token:"",password=typeof body.password==="string"?body.password:"";
    if(!token||token.length<30)return send(res,400,{error:"This reset link is invalid or expired."});
    if(password.length<10||password.length>128)return send(res,400,{error:"Your new password must be 10–128 characters."});
    const client=await db().connect();
    try{await client.query("begin");const result=await client.query("select id,user_id from private.password_reset_tokens where token_hash=$1 and consumed_at is null and expires_at>now() limit 1 for update",[tokenHash(token,"password-reset")]);if(!result.rowCount){await client.query("rollback");return send(res,400,{error:"This reset link is invalid or expired."});}const userId=result.rows[0].user_id,newHash=await passwordHash(password);await client.query("update private.users set password_hash=$1,updated_at=now() where id=$2",[newHash,userId]);await client.query("update private.password_reset_tokens set consumed_at=now() where user_id=$1 and consumed_at is null",[userId]);await client.query("update private.sessions set revoked_at=now() where user_id=$1 and revoked_at is null",[userId]);await client.query("commit");return send(res,200,{ok:true,message:"Password updated. Sign in with your new password."});}
    catch(error){await client.query("rollback").catch(()=>{});console.error("FINTRAX password reset failed:",error instanceof Error?error.message:"unknown");return send(res,500,{error:"Your password could not be reset. Please try again."});}
    finally{client.release();}
  }
}
