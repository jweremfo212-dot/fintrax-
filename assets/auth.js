const $ = (id) => document.getElementById(id);
const form = $("auth-form");
const message = $("message");
const button = form?.querySelector("button[type=submit]");
function show(text, error=false){message.textContent=text;message.className="message show"+(error?" error":"");}
async function request(path, body){const response=await fetch(path,{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",body:JSON.stringify(body)});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||"Request failed.");return data;}
function busy(on){if(button){button.disabled=on;button.textContent=on?"Please wait…":button.dataset.label;}}
const page=document.body.dataset.page;
if(page==="register"||page==="login"||page==="verify"||page==="forgot"||page==="reset"){
  button.dataset.label=button.textContent;
  form.addEventListener("submit",async event=>{
    event.preventDefault();busy(true);
    try{
      if(page==="register"){
        const data=await request("/api/auth/register",{fullName:$("fullName").value,email:$("email").value,password:$("password").value,marketingOptIn:$("marketingOptIn")?.checked===true});
        sessionStorage.setItem("fintrax_pending_email",$("email").value.trim());
        show(data.message);location.href="/verify.html?email="+encodeURIComponent($("email").value.trim());
      }else if(page==="login"){
        await request("/api/auth/login",{email:$("email").value,password:$("password").value});
        location.href="/account.html";
      }else if(page==="verify"){
        const data=await request("/api/auth/verify-email",{email:$("email").value,code:$("code").value});
        if(data.user){show(data.message);location.href="/account.html";}else show(data.message||"Verified. Please sign in.");
      }else if(page==="forgot"){
        const data=await request("/api/auth/forgot-password",{email:$("email").value});show(data.message);
      }else if(page==="reset"){
        const data=await request("/api/auth/reset-password",{token:new URLSearchParams(location.search).get("token"),password:$("password").value});show(data.message);setTimeout(()=>location.href="/login.html",1800);
      }
    }catch(error){show(error.message,true);}finally{busy(false);}
  });
}
if(page==="verify"){
  const emailInput=$("email");emailInput.value=new URLSearchParams(location.search).get("email")||sessionStorage.getItem("fintrax_pending_email")||"";
  $("resend")?.addEventListener("click",async()=>{try{const data=await request("/api/auth/resend-code",{email:emailInput.value});show(data.message);}catch(error){show(error.message,true);}});
}
if(page==="account"){
  (async()=>{
    try{const response=await fetch("/api/auth/me",{credentials:"same-origin",cache:"no-store"});const data=await response.json();if(!response.ok||!data.authenticated){location.href="/login.html";return;}$("full-name").textContent=data.user.fullName;$("email").textContent=data.user.email;$("status").textContent="Email verified";if(data.user.role==="org_admin"){$("email-centre-link").hidden=false;$("organization-link").hidden=false;}const pref=await fetch("/api/email/preferences",{credentials:"same-origin",cache:"no-store"});if(pref.ok){const p=await pref.json();$("marketing-opt-in").checked=p.optIn;}$("save-email-preferences")?.addEventListener("click",async()=>{const b=$("save-email-preferences");b.disabled=true;try{const p=await request("/api/email/preferences",{optIn:$("marketing-opt-in").checked});show(p.message);}catch(e){show(e.message,true);}finally{b.disabled=false;}});}catch{show("Could not load your account. Refresh the page.",true);}
  })();
  $("logout")?.addEventListener("click",async()=>{try{await request("/api/auth/logout",{});}finally{location.href="/login.html";}});
}
