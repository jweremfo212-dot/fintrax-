const $=id=>document.getElementById(id);const n=v=>Number(v||0).toLocaleString();async function load(){const b=$("refresh");b.disabled=true;try{const r=await fetch("/api/analytics/overview",{credentials:"same-origin",cache:"no-store"});const d=await r.json();if(!r.ok){if(r.status===401){location.href="/login.html";return;}if(r.status===403){document.querySelector(".wrap").innerHTML="<h1>Administrator access required</h1><p>This page is restricted to FINTRAX organization administrators.</p><a href='/'>Return to FINTRAX</a>";return;}throw new Error(d.error||"Unable to load metrics");}const a=d.accounts,t=d.traffic;$("visitors").textContent=n(t.visitors_7d);$("views").textContent=n(t.views_7d);$("views24").textContent=n(t.views_24h)+" views in the last 24 hours";$("guests").textContent=n(t.guest_visitors_7d);$("online").textContent=n(t.online_now);$("onlineBreakdown").textContent=n(t.guest_online_now)+" guests · "+n(t.signed_in_online_now)+" signed-in visitors";$("accounts").textContent=n(a.total);$("newAccounts").textContent=n(a.new_7d)+" new in the last 7 days";$("active").textContent=n(a.active);$("verified").textContent=n(a.verified);$("updated").textContent="Updated "+new Date(d.generatedAt).toLocaleTimeString();renderChart(d.series);renderRows("pages",d.topPages.map(x=>[x.page_path,n(x.views)]));renderRows("sources",d.referrers.map(x=>[x.source,n(x.visits)]));renderRows("devices",d.devices.map(x=>[x.device_category,n(x.views)]));}catch(e){$("updated").textContent=e.message;}finally{b.disabled=false;}}function renderRows(id,items){const el=$(id);el.innerHTML="";if(!items.length){el.innerHTML='<div class="empty">No data collected yet.</div>';return;}for(const [label,value] of items){const row=document.createElement("div");row.className="row-item";const a=document.createElement("span"),b=document.createElement("strong");a.textContent=label;b.textContent=value;row.append(a,b);el.append(row);}}function renderChart(data){const el=$("chart");el.innerHTML="";const max=Math.max(1,...data.map(x=>Number(x.views)));for(const day of data){const group=document.createElement("div");group.className="bar-group";const bar=document.createElement("div");bar.className="bar";bar.style.height=Math.max(2,Number(day.views)/max*100)+"%";bar.dataset.value=day.views;const guest=document.createElement("div");guest.className="bar guest";guest.style.height=Math.max(2,Number(day.guests)/max*100)+"%";const label=document.createElement("span");label.className="bar-label";label.textContent=day.label;group.append(bar,guest,label);el.append(group);}}$("refresh").addEventListener("click",load);load();
const memberState={offset:0,limit:50,total:0,query:"",loading:false};
const memberDate=value=>value?new Date(value).toLocaleString(): "Never";
function renderMembers(items,append=false){
 const body=$("members-body");if(!append)body.innerHTML="";
 if(!items.length&&!append){body.innerHTML='<tr><td colspan="8" class="empty">No registered accounts match this search.</td></tr>';return;}
 for(const u of items){
  const tr=document.createElement("tr");
  const user=document.createElement("td"),name=document.createElement("strong"),email=document.createElement("small");
  name.textContent=u.fullName||"Name not provided";email.textContent=u.email;user.append(name,email);
  const joined=document.createElement("td");joined.textContent=memberDate(u.registeredAt);
  const verification=document.createElement("td");verification.append(statusPill(u.emailVerifiedAt?"Verified":"Pending verification",!!u.emailVerifiedAt));
  const account=document.createElement("td");account.append(statusPill(u.accountStatus||"Unknown",u.accountStatus==="active"));
  const role=document.createElement("td");role.textContent=u.role==="org_admin"?"Organization admin":"Member";
  const active=document.createElement("td");active.textContent=memberDate(u.lastSeenAt);
  const sessions=document.createElement("td");sessions.textContent=String(u.activeSessions||0);
  const prefs=document.createElement("td");prefs.textContent=u.marketingOptIn?"Opted in":"Not opted in";
  tr.append(user,joined,verification,account,role,active,sessions,prefs);body.append(tr);
 }
}
function statusPill(label,good){const span=document.createElement("span");span.className="status-pill"+(good?" good":"");span.textContent=label;return span;}
async function loadMembers(reset=true){
 if(memberState.loading)return;memberState.loading=true;
 const button=$("members-more");if(button)button.disabled=true;
 if(reset){memberState.offset=0;$("members-body").innerHTML='<tr><td colspan="8" class="empty">Loading registered users…</td></tr>';}
 try{
  const params=new URLSearchParams({q:memberState.query,limit:String(memberState.limit),offset:String(memberState.offset)});
  const response=await fetch("/api/analytics/members?"+params.toString(),{credentials:"same-origin",cache:"no-store"});
  const data=await response.json();if(!response.ok)throw new Error(data.error||"Could not load registered users.");
  memberState.total=data.total;renderMembers(data.members,!reset);memberState.offset+=data.members.length;
  $("member-total").textContent=n(data.total)+" registered account"+(data.total===1?"":"s");
  $("member-range").textContent=data.total?("Showing "+memberState.offset+" of "+data.total):"No accounts found";
  button.hidden=memberState.offset>=data.total;button.disabled=false;
 }catch(error){$("member-total").textContent=error.message;if(reset)$("members-body").innerHTML='<tr><td colspan="8" class="empty">Could not load the user directory. Try refreshing.</td></tr>';button.hidden=true;}
 finally{memberState.loading=false;button.disabled=false;}
}
$("member-search-form").addEventListener("submit",event=>{event.preventDefault();memberState.query=$("member-search").value.trim();loadMembers(true);});
$("members-more").addEventListener("click",()=>loadMembers(false));
loadMembers();
