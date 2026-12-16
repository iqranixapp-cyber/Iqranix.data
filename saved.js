/* ============================================================
   IQRANIX — SAVED POSTS & REELS
   Firebase JS SDK 12.17.1
   Saved items are private to users/{uid}/savedItems.
============================================================ */

import { auth, db } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";
import {
  collection, query, orderBy, onSnapshot, doc, deleteDoc
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

const $ = id => document.getElementById(id);
const loader = $("savedLoader");
const authRequired = $("savedAuthRequired");
const app = $("savedApp");
const grid = $("savedGrid");
const empty = $("savedEmpty");
const errorBox = $("savedError");
let currentUser = null;
let savedItems = [];
let activeFilter = "all";
let unsubscribeSaved = null;
let toastTimer = null;

function safeText(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function safeUrl(value = "") {
  try {
    const url = new URL(String(value), window.location.href);
    return ["https:", "http:"].includes(url.protocol) ? url.href : "";
  } catch { return ""; }
}

function showToast(message) {
  const toast = $("savedToast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2400);
}

function formatSavedDate(value) {
  const date = value?.toDate ? value.toDate() : (value ? new Date(value) : null);
  if (!date || Number.isNaN(date.getTime())) return "Saved item";
  return `Saved ${date.toLocaleDateString(undefined, { day: "numeric", month: "short" })}`;
}

function renderMedia(item) {
  const url = safeUrl(item.mediaUrl || "");
  if (item.mediaType === "image" && url) {
    return `<div class="saved-media"><img src="${safeText(url)}" alt="Saved post media" loading="lazy"><span class="saved-type">POST</span></div>`;
  }
  if (item.mediaType === "video" || item.contentType === "reel") {
    return `<div class="saved-media"><div class="media-placeholder"><i class="fa-solid fa-circle-play"></i><small>Saved reel</small></div><span class="saved-type">REEL</span></div>`;
  }
  return `<div class="saved-media"><div class="media-placeholder"><i class="fa-regular fa-message"></i><small>Community post</small></div><span class="saved-type">POST</span></div>`;
}

function renderCard(item) {
  const id = item.id;
  const isReel = item.contentType === "reel" || item.mediaType === "video";
  const destination = new URL("community.html", window.location.href);
  if (item.contentId) destination.searchParams.set("post", item.contentId);
  const caption = item.text || (isReel ? "A reel saved from the IQRANIX community." : "A post saved from the IQRANIX community.");
  const author = item.authorName || (item.username ? `@${item.username}` : "IQRANIX Member");
  return `
    <article class="saved-card" data-saved-id="${safeText(id)}">
      ${renderMedia(item)}
      <div class="saved-card-body">
        <div class="saved-author"><span class="author-dot"><i class="fa-solid fa-user"></i></span><span>${safeText(author)}</span></div>
        <p class="saved-caption">${safeText(caption)}</p>
        <div class="saved-card-actions">
          <a class="open-saved" href="${safeText(destination.href)}"><span>Open ${isReel ? "reel" : "post"}</span><i class="fa-solid fa-arrow-up-right-from-square"></i></a>
          <button class="remove-saved" type="button" data-remove-saved="${safeText(id)}" aria-label="Remove from saved" title="Remove from saved"><i class="fa-solid fa-bookmark"></i></button>
        </div>
      </div>
    </article>`;
}

function renderSaved() {
  const filtered = savedItems.filter(item => {
    if (activeFilter === "all") return true;
    const type = item.contentType === "reel" || item.mediaType === "video" ? "reel" : "post";
    return type === activeFilter;
  });

  $("savedCount").textContent = String(savedItems.length);
  grid.innerHTML = filtered.map(renderCard).join("");
  empty.hidden = filtered.length > 0;
  grid.hidden = filtered.length === 0;

  if (savedItems.length === 0) {
    $("savedEmptyTitle").textContent = "Nothing saved yet";
    $("savedEmptyText").textContent = "When you save a post or reel, it will appear here for you to revisit.";
  } else if (filtered.length === 0) {
    $("savedEmptyTitle").textContent = activeFilter === "post" ? "No saved posts" : "No saved reels";
    $("savedEmptyText").textContent = "Try another filter or save more content from the Community.";
  }
}

function listenToSavedItems(user) {
  unsubscribeSaved?.();
  const savedRef = collection(db, "users", user.uid, "savedItems");
  const savedQuery = query(savedRef, orderBy("savedAt", "desc"));

  unsubscribeSaved = onSnapshot(savedQuery, snapshot => {
    savedItems = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
    errorBox.hidden = true;
    renderSaved();
    loader.hidden = true;
  }, error => {
    console.error("Saved items listener:", error);
    errorBox.textContent = "Your saved items could not be loaded. Check your connection and Firestore permissions, then try again.";
    errorBox.hidden = false;
    loader.hidden = true;
  });
}

async function removeSavedItem(savedId) {
  if (!currentUser || !savedId) return;
  try {
    await deleteDoc(doc(db, "users", currentUser.uid, "savedItems", savedId));
    showToast("Removed from saved items.");
  } catch (error) {
    console.error("Remove saved item:", error);
    showToast("Unable to remove this item.");
  }
}

document.querySelectorAll("[data-filter]").forEach(button => {
  button.addEventListener("click", () => {
    activeFilter = button.dataset.filter || "all";
    document.querySelectorAll("[data-filter]").forEach(item => {
      const active = item === button;
      item.classList.toggle("active", active);
      item.setAttribute("aria-pressed", String(active));
    });
    renderSaved();
  });
});

grid.addEventListener("click", event => {
  const button = event.target.closest("[data-remove-saved]");
  if (button) removeSavedItem(button.dataset.removeSaved);
});

onAuthStateChanged(auth, user => {
  currentUser = user || null;
  if (!user) {
    unsubscribeSaved?.();
    loader.hidden = true;
    authRequired.hidden = false;
    app.hidden = true;
    return;
  }
  authRequired.hidden = true;
  app.hidden = false;
  listenToSavedItems(user);
});
