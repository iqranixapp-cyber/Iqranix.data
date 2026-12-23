/* IQRANIX Messages quality layer.
   Adds day separators using the active chat's Firestore timestamps.
   Does not replace or intercept existing message send/read/call handlers. */
import { auth, db } from "./firebase-config.js";
import {
  collection, query, limit, onSnapshot
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

const $ = id => document.getElementById(id);
let activeUnsubscribe = null;
let activeConversation = "";
let messageDates = new Map();
let renderQueued = false;
let lastDecorationSignature = "";

function millis(value) {
  if (!value) return 0;
  if (typeof value.toMillis === "function") return value.toMillis();
  if (typeof value.seconds === "number") return value.seconds * 1000;
  if (value instanceof Date) return value.getTime();
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}
function dayKey(value) {
  const d = new Date(value);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}
function ordinal(n) {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  return `${n}${({1:"st",2:"nd",3:"rd"})[n%10] || "th"}`;
}
function labelForDay(key) {
  const [y,m,d] = key.split("-").map(Number);
  const date = new Date(y,m-1,d);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate()-1);
  if (dayKey(date.getTime()) === dayKey(today.getTime())) return "Today";
  if (dayKey(date.getTime()) === dayKey(yesterday.getTime())) return "Yesterday";
  const month = date.toLocaleDateString(undefined,{month:"short"});
  return `${month} ${ordinal(d)}${y !== today.getFullYear() ? `, ${y}` : ""}`;
}
function queueDecorate() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    decorateMessageDates();
    decorateVideoCards();
    markLocalCallTile();
  });
}
function decorateMessageDates() {
  const list = $("messageList");
  if (!list || !list.children.length) return;
  const rows = [...list.querySelectorAll(".message-row")];
  const signature = rows.map(row => `${row.dataset.messageId}:${messageDates.get(row.dataset.messageId) || ""}`).join("|");
  if (signature === lastDecorationSignature) return;
  lastDecorationSignature = signature;
  list.querySelectorAll(".message-date-stamp").forEach(node => node.remove());
  let previous = "";
  rows.forEach(row => {
    const key = messageDates.get(row.dataset.messageId);
    if (!key) return;
    row.dataset.messageDay = key;
    if (key !== previous) {
      const stamp = document.createElement("div");
      stamp.className = "message-date-stamp";
      stamp.textContent = labelForDay(key);
      list.insertBefore(stamp,row);
      previous = key;
    }
  });
}
function decorateVideoCards() {
  document.querySelectorAll(".message-video").forEach(video => {
    video.preload = "metadata";
    video.playsInline = true;
    video.setAttribute("controlsList","nodownload");
    video.closest(".message-bubble")?.classList.add("has-video-card");
  });
}
function markLocalCallTile() {
  const grid = $("callParticipantsGrid");
  if (!grid) return;
  const tiles = [...grid.querySelectorAll(".livekit-participant-tile")];
  let primaryAssigned = false;
  tiles.forEach(tile => {
    const local = !!tile.querySelector(".local-call-video");
    tile.classList.toggle("iqx-local-tile",local);
    tile.classList.remove("iqx-primary-remote","iqx-secondary-remote");
    if (!local && tile.querySelector(".remote-call-video")) {
      tile.classList.add(primaryAssigned ? "iqx-secondary-remote" : "iqx-primary-remote");
      primaryAssigned = true;
    }
  });
  const overlay = $("callOverlay");
  if (overlay) {
    const label = $("callTypeLabel")?.textContent || "";
    const hasVideo = /video/i.test(label) ||
      !!grid.querySelector(".remote-call-video, .local-call-video");
    overlay.classList.toggle("iqx-video-call",hasVideo);
  }
}
function attachDateListener(conversationId) {
  if (!conversationId || conversationId === activeConversation) return;
  activeUnsubscribe?.();
  activeUnsubscribe = null;
  activeConversation = conversationId;
  messageDates = new Map();
  const ref = collection(db,"conversations",conversationId,"messages");
  activeUnsubscribe = onSnapshot(query(ref,limit(200)),snapshot => {
    if (activeConversation !== conversationId) return;
    messageDates = new Map();
    snapshot.docs.forEach(docSnap => {
      const data = docSnap.data();
      const time = millis(data.createdAt);
      if (time) messageDates.set(docSnap.id,dayKey(time));
    });
    queueDecorate();
  },error => console.warn("[IQRANIX] Date separator listener:",error));
}

onAuthStateChanged(auth,user => {
  if (!user) {
    activeUnsubscribe?.();
    activeUnsubscribe = null;
    activeConversation = "";
    messageDates.clear();
    lastDecorationSignature = "";
  }
});

document.addEventListener("click",event => {
  const row = event.target instanceof Element ? event.target.closest(".conversation-item") : null;
  if (!row) return;
  // messages.js sets this global as part of openConversation().
  let tries = 0;
  const waitForConversation = () => {
    const id = window.IQRANIX_ACTIVE_CONVERSATION_ID;
    if (id) return attachDateListener(id);
    if (++tries < 12) setTimeout(waitForConversation,40);
  };
  setTimeout(waitForConversation,0);
},true);

const list = $("messageList");
if (list && "MutationObserver" in window) {
  new MutationObserver(queueDecorate).observe(list,{childList:true,subtree:true});
}
const callGrid = $("callParticipantsGrid");
if (callGrid && "MutationObserver" in window) {
  new MutationObserver(queueDecorate).observe(callGrid,{childList:true,subtree:true});
}
const callOverlay = $("callOverlay");
if (callOverlay && "MutationObserver" in window) {
  new MutationObserver(queueDecorate).observe(callOverlay,{attributes:true,attributeFilter:["hidden"]});
}
document.addEventListener("click",event => {
  const tile = event.target instanceof Element ? event.target.closest(".iqx-local-tile") : null;
  if (tile) return;
},true);

/* Drag the self-view tile without affecting the call controls. */
let drag = null;
document.addEventListener("pointerdown",event => {
  const target = event.target instanceof Element ? event.target : null;
  const tile = target?.closest("#callOverlay.iqx-video-call .iqx-local-tile");
  if (!tile || event.button !== 0) return;
  const grid = $("callParticipantsGrid");
  const bounds = grid.getBoundingClientRect();
  const rect = tile.getBoundingClientRect();
  drag = {tile,grid,bounds,dx:event.clientX-rect.left,dy:event.clientY-rect.top};
  tile.setPointerCapture?.(event.pointerId);
  event.preventDefault();
},{passive:false});
document.addEventListener("pointermove",event => {
  if (!drag) return;
  const {tile,bounds,dx,dy} = drag;
  const width = tile.offsetWidth, height = tile.offsetHeight;
  const x = Math.max(8,Math.min(bounds.width-width-8,event.clientX-bounds.left-dx));
  const y = Math.max(8,Math.min(bounds.height-height-8,event.clientY-bounds.top-dy));
  tile.style.inset = `${y}px auto auto ${x}px`;
  tile.style.right = "auto";
  tile.style.bottom = "auto";
});
document.addEventListener("pointerup",() => { drag = null; });
document.addEventListener("pointercancel",() => { drag = null; });
window.addEventListener("resize",queueDecorate,{passive:true});
console.info("[IQRANIX] Messages quality layer ready.");
