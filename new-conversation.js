import { auth, db } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";
import { collection, getDocs, limit, query } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

const $ = id => document.getElementById(id);
const searchInput = $("memberSearch");
const results = $("memberResults");
const count = $("resultsCount");
const clearButton = $("clearMemberSearch");
let currentUser = null;
let members = [];
let loading = false;

function displayName(profile = {}) {
  return profile.displayName || profile.name || profile.username || "IQRANIX Member";
}
function username(profile = {}) {
  return String(profile.username || "member").replace(/^@/, "");
}
function photoUrl(profile = {}) {
  return profile.photoURL || profile.photoUrl || profile.avatar || "";
}
function initials(name = "") {
  return String(name).trim().split(/\s+/).slice(0, 2).map(part => part.charAt(0).toUpperCase()).join("") || "I";
}
function showState(title, message = "", action = null) {
  results.replaceChildren();
  const state = document.createElement("div");
  state.className = "nc-state";
  const heading = document.createElement("strong");
  heading.textContent = title;
  state.appendChild(heading);
  if (message) {
    const copy = document.createElement("p");
    copy.textContent = message;
    state.appendChild(copy);
  }
  if (action) state.appendChild(action);
  results.appendChild(state);
  count.textContent = "";
  results.setAttribute("aria-busy", "false");
}
function renderMembers(search = "") {
  if (loading) return;
  const term = search.toLowerCase().replace(/^@/, "").trim();
  const matches = members.filter(member => {
    const name = displayName(member).toLowerCase();
    const handle = username(member).toLowerCase();
    return !term || name.includes(term) || handle.includes(term);
  });
  results.replaceChildren();
  count.textContent = String(matches.length);
  results.setAttribute("aria-busy", "false");
  if (!matches.length) {
    showState("No members found", term ? "Try another name or username." : "There are no suggested members to display yet.");
    count.textContent = "0";
    return;
  }
  const fragment = document.createDocumentFragment();
  matches.forEach(member => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "nc-member";
    const avatar = document.createElement("span");
    avatar.className = "nc-avatar";
    const photo = photoUrl(member);
    if (photo) {
      const image = document.createElement("img");
      image.alt = "";
      image.loading = "lazy";
      image.referrerPolicy = "no-referrer";
      image.src = photo;
      image.onerror = () => { avatar.replaceChildren(); avatar.textContent = initials(displayName(member)); };
      avatar.appendChild(image);
    } else {
      avatar.textContent = initials(displayName(member));
    }
    const copy = document.createElement("span");
    copy.className = "nc-member-copy";
    const name = document.createElement("strong");
    name.textContent = displayName(member);
    const handle = document.createElement("small");
    handle.textContent = "@" + username(member);
    copy.append(name, handle);
    const arrow = document.createElement("span");
    arrow.className = "nc-member-arrow";
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "›";
    button.append(avatar, copy, arrow);
    button.setAttribute("aria-label", "Start a conversation with " + displayName(member));
    button.addEventListener("click", () => {
      if (!member.uid || member.uid === currentUser?.uid) return;
      window.location.href = "./messages.html?uid=" + encodeURIComponent(member.uid);
    });
    fragment.appendChild(button);
  });
  results.appendChild(fragment);
}
async function loadMembers() {
  if (!currentUser || loading) return;
  loading = true;
  results.setAttribute("aria-busy", "true");
  try {
    // Public profiles are preferred; legacy users remain a temporary fallback.
    const [publicSnapshot, legacySnapshot] = await Promise.all([
      getDocs(query(collection(db, "publicProfiles"), limit(100))),
      getDocs(query(collection(db, "users"), limit(100)))
    ]);
    const merged = new Map();
    legacySnapshot.docs.forEach(item => merged.set(item.id, {
      uid: item.id,
      ...item.data()
    }));
    publicSnapshot.docs.forEach(item => merged.set(item.id, {
      uid: item.id,
      ...item.data()
    }));
    members = [...merged.values()]
      .filter(member => member.uid !== currentUser.uid);
    loading = false;
    renderMembers(searchInput.value);
  } catch (error) {
    console.error("[IQRANIX] Could not load members:", error);
    loading = false;
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "nc-retry";
    retry.textContent = "Try again";
    retry.addEventListener("click", loadMembers);
    showState("Members could not be loaded", "Check your connection and try again.", retry);
  }
}
searchInput.addEventListener("input", () => {
  clearButton.hidden = !searchInput.value;
  renderMembers(searchInput.value);
});
clearButton.addEventListener("click", () => {
  searchInput.value = "";
  clearButton.hidden = true;
  renderMembers("");
  searchInput.focus();
});
onAuthStateChanged(auth, user => {
  if (!user) {
    window.location.replace("./login.html");
    return;
  }
  currentUser = user;
  loadMembers();
});
