import {auth,db} from "./firebase-config.js";
import {onAuthStateChanged} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";
import {collection,addDoc,query,where,orderBy,limit,onSnapshot,doc,updateDoc,arrayUnion,increment,serverTimestamp,getDoc} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";
const $=id=>document.getElementById(id);
const REQUESTS="ikhwahPrayerRequests";
const FCM_WORKER_URL="https://iqranix-fcm-notifications.athmanbilal16.workers.dev";
let currentUser=null,allRequests=[],filter="open",stopListening=null,pilgrimMode=false;
function toast(message){const el=$("toast");el.textContent=message;el.classList.add("show");setTimeout(()=>el.classList.remove("show"),3500)}
function escapeText(value){return String(value||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function dateLabel(value){const d=value?.toDate?value.toDate():value?new Date(value):null;return d&&!isNaN(d)?d.toLocaleDateString(undefined,{day:"numeric",month:"short",year:"numeric"}):"Recently"}
function render(){
 const open=allRequests.filter(x=>x.status==="open");
 $("openCount").textContent=open.length;$("openTabCount").textContent=open.length;
 const list=$("requestList"),items=allRequests.filter(x=>x.status===filter);
 if(!items.length){list.innerHTML='<div class="empty-state"><i class="fa-solid fa-hands-praying"></i><b>'+(filter==="open"?"No open requests just yet":"No completed requests yet")+'</b><span>'+(filter==="open"?"Be the first to share a request.":"Completed dua will appear here.")+'</span></div>';return}
 list.innerHTML=items.map(item=>{
  const own=item.requesterUid===currentUser?.uid,doneBy=(item.prayedBy||[]).includes(currentUser?.uid);
  const who=item.isAnonymous?"A member":(item.requesterName||"IQRANIX Member");
  return '<article class="request-item" data-id="'+escapeText(item.id)+'"><div class="request-meta"><span class="avatar"><i class="fa-solid fa-hands-praying"></i></span><div><div class="request-author">'+escapeText(who)+'</div><div class="request-date">'+dateLabel(item.createdAt)+'</div></div><span class="request-status">'+(item.status==="completed"?"REMEMBERED":"OPEN REQUEST")+'</span></div><p class="request-text">'+escapeText(item.requestText)+'</p><div class="request-foot"><span class="prayed-count"><i class="fa-solid fa-heart"></i> '+Number(item.prayerCount||0)+' remembered</span>'+(item.status==="open"&&!own&&pilgrimMode?'<button class="pray-button" data-pray="'+escapeText(item.id)+'" '+(doneBy?"disabled":"")+'><i class="fa-solid fa-check"></i> '+(doneBy?"You have prayed":"I have prayed")+'</button>':item.status==="completed"?'<span class="prayed-count">Dua marked as made</span>':"")+'</div></article>';
 }).join("");
 list.querySelectorAll("[data-pray]").forEach(btn=>btn.addEventListener("click",()=>markPrayed(btn.dataset.pray,btn)));
}
async function markPrayed(id,button){
 if(!currentUser){toast("Please sign in to continue.");return}
 button.disabled=true;
 try{
  await updateDoc(doc(db,REQUESTS,id),{prayedBy:arrayUnion(currentUser.uid),prayerCount:increment(1),status:"completed",completedAt:serverTimestamp(),completedBy:currentUser.uid});
  toast("JazakAllahu khayran. Your du'a has been marked as made.");

  // Ask the authenticated notification worker to notify the requester.
  // The worker re-reads and validates the completed Firestore request
  // before sending, so the browser cannot choose an arbitrary recipient.
  try {
   const idToken=await currentUser.getIdToken();
   const pushResponse=await fetch(FCM_WORKER_URL,{
    method:"POST",
    headers:{
     "Content-Type":"application/json",
     "Authorization":"Bearer "+idToken
    },
    body:JSON.stringify({type:"ikhwah_prayer_completed",requestId:id})
   });
   const pushResult=await pushResponse.json().catch(()=>({}));
   if(!pushResponse.ok||pushResult.success===false){
    console.warn("[Ikhwah] Prayer was saved, but push notification was not confirmed:",pushResult);
    toast("Your du'a was marked. The requester notification could not be sent just now.");
   }
  }catch(pushError){
   console.warn("[Ikhwah] Prayer was saved, but push notification failed:",pushError);
   toast("Your du'a was marked. The requester notification could not be sent just now.");
  }
 }catch(error){console.error(error);toast("Could not update this request. The database permissions may need the Ikhwah rules.");button.disabled=false}
}
function subscribe(){
 if(stopListening)stopListening();
 const q=query(collection(db,REQUESTS),orderBy("createdAt","desc"),limit(100));
 stopListening=onSnapshot(q,snap=>{allRequests=snap.docs.map(d=>({id:d.id,...d.data()}));render()},error=>{console.error("[Ikhwah]",error);$("requestList").innerHTML='<div class="empty-state"><i class="fa-solid fa-lock"></i><b>Prayer board unavailable</b><span>Sign-in or Firestore security rules may need configuration.</span></div>'});
}
onAuthStateChanged(auth,user=>{currentUser=user;if(user){subscribe()}else{if(stopListening)stopListening();allRequests=[];$("requestList").innerHTML='<div class="empty-state"><i class="fa-solid fa-user-lock"></i><b>Sign in to view the prayer board</b><span>Ikhwah Network is for signed-in IQRANIX members.</span></div>';$("openCount").textContent="—"}});
$("requestText").addEventListener("input",e=>$("charCount").textContent=e.target.value.length);
$("requestForm").addEventListener("submit",async e=>{
 e.preventDefault();if(!currentUser){toast("Please sign in before submitting a request.");return}
 const text=$("requestText").value.trim();if(text.length<8){toast("Please add a little more detail to your request.");return}
 const btn=$("submitRequest");btn.disabled=true;
 try{
  let name="IQRANIX Member";try{const snap=await getDoc(doc(db,"users",currentUser.uid));const data=snap.exists()?snap.data():{};name=data.displayName||data.name||currentUser.displayName||"IQRANIX Member"}catch(e){name=currentUser.displayName||name}
  const anonymous = $("anonymous").checked;
  const requestData = {
   requesterName: anonymous ? "" : name,
   isAnonymous: anonymous,
   requestText: text,
   status: "open",
   prayerCount: 0,
   prayedBy: [],
   createdAt: serverTimestamp()
  };
  if (!anonymous) requestData.requesterUid = currentUser.uid;
  await addDoc(collection(db,REQUESTS),requestData);
  $("requestText").value="";$("charCount").textContent="0";$("anonymous").checked=false;toast("Your request has been shared. May Allah grant what is best for you.");
 }catch(error){console.error(error);toast("Could not submit. Ikhwah Firestore rules may not be deployed yet.")}finally{btn.disabled=false}
});
document.querySelectorAll("[data-filter]").forEach(btn=>btn.addEventListener("click",()=>{filter=btn.dataset.filter;document.querySelectorAll("[data-filter]").forEach(x=>x.classList.toggle("active",x===btn));render()}));
$("refreshRequests").addEventListener("click",()=>{if(stopListening){stopListening();subscribe()}});
$("pilgrimModeToggle").addEventListener("click",()=>{
 pilgrimMode=!pilgrimMode;
 $("pilgrimModeToggle").textContent=pilgrimMode?"Exit pilgrim mode":"Enter pilgrim mode";
 $("pilgrimModeToggle").setAttribute("aria-pressed",String(pilgrimMode));
 $("pilgrimModeToggle").classList.toggle("active",pilgrimMode);
 render();
 toast(pilgrimMode?"Pilgrim mode enabled. Mark requests only after making du'a.":"Pilgrim mode disabled.");
});
