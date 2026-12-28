import { auth } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

const API_BASE = "https://iqranix-admin-api.athmanbilal16.workers.dev";
const HEALTH_URL = API_BASE + "/health";
const $ = (id) => document.getElementById(id);
const views = {\n  verified: ["Verified accounts","Open the existing secure verification management module.","✧"],
  overview: ["Overview","A central view of IQRANIX operations, security and platform health.","◈"],
  members: ["Member management","Member profiles, account status, restrictions and verified badges.","♙"],
  community: ["Community management","Posts, comments, stories, reports and moderation queues.","◎"],
  media: ["Videos & media centre","Reels, uploaded videos, media reports and processing status.","▷"],
  marketplace: ["IQMart management","Listings, seller activity, reports and marketplace moderation.","▦"],
  ibaadah: ["Ibaadah management","Qur'an resources, Islamic content and quality controls.","۞"],
  messages: ["Messages & calls","Messaging reports, group activity and calling-system health.","◇"],
  support: ["Support & notifications","Member support requests, announcements and notification operations.","✉"],
  security: ["Security & audit centre","Administrator access, security events and auditable actions.","⬡"],
  staff: ["Staff & permissions","Restricted staff roles and least-privilege access management.","♧"]
};
let currentUser = null;
let sessionVerified = false;
let authUnsubscribe = null;

function setText(id, value) { const el = $(id); if (el) el.textContent = value; }
function showAccess(message) {
  $("access-message").textContent = message;
  $("access-block").classList.remove("hidden");
  document.querySelector(".app-shell").classList.add("hidden");
}
function setNotice(title, message, kind = "info") {
  const box = $("auth-notice");
  box.className = "notice notice-" + kind;
  const titleNode = document.createElement("b");
  titleNode.textContent = title;
  const messageNode = document.createElement("p");
  messageNode.textContent = message;
  const content = document.createElement("div");
  content.append(titleNode, messageNode);
  const symbol = document.createElement("span");
  symbol.className = "notice-symbol";
  symbol.textContent = kind === "success" ? "✓" : kind === "error" ? "!" : "◈";
  box.replaceChildren(symbol, content);
}
function escapeInitial(value) {
  const clean = String(value || "").trim();
  return clean ? clean.slice(0, 1).toUpperCase() : "IQ";
}
function showView(name) {
  if (!views[name]) return;
  const [title, description, emblem] = views[name];
  document.querySelectorAll(".nav-item").forEach((button) => {
    button.classList.toggle("active", button.dataset.view === name);
  });
  $("overview-view").classList.toggle("hidden", name !== "overview");
  $("module-view").classList.toggle("hidden", name === "overview");
  setText("breadcrumb-current", title);
  setText("page-title", name === "overview" ? "Administration overview" : title);
  setText("page-description", description);
  setText("module-title", title);
  setText("module-description", description);
  setText("module-emblem", emblem);\n  if (name === "verified") { $("verification-link").classList.remove("hidden"); }
  $("verification-link").classList.toggle("hidden", name !== "members" && name !== "verified");
  $("sidebar").classList.remove("open");
  $("mobile-scrim").classList.remove("show");
}
function setupNavigation() {
  document.querySelectorAll("[data-view]").forEach((button) => {
    button.addEventListener("click", () => showView(button.dataset.view));
  });
  $("menu-toggle").addEventListener("click", () => {
    $("sidebar").classList.toggle("open");
    $("mobile-scrim").classList.toggle("show");
  });
  $("mobile-scrim").addEventListener("click", () => {
    $("sidebar").classList.remove("open");
    $("mobile-scrim").classList.remove("show");
  });
}
async function checkServerAdmin(user) {
  const token = await user.getIdToken(true);
  const response = await fetch(API_BASE + "/admin/me", {
    method: "GET",
    headers: { Authorization: "Bearer " + token, Accept: "application/json" },
    cache: "no-store",
    credentials: "omit",
    redirect: "error"
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.authorized !== true) {
    const error = new Error(response.status === 403 ? "This account does not have administrator permission." : "The server could not verify this administrator session.");
    error.status = response.status;
    throw error;
  }
  if (data.uid !== user.uid) throw new Error("The server identity did not match the signed-in account.");
  return data;
}
async function initializeAdmin(user) {
  if (!user) {
    sessionVerified = false;
    setText("side-api-state", "Sign-in required");
    setText("firebase-health", "Signed out");
    showAccess("Sign in with the authorized IQRANIX administrator account to continue.");
    return;
  }
  currentUser = user;
  setText("user-name", user.displayName || user.email || "Administrator");
  setText("user-role", "Checking server permissions…");
  setText("user-avatar", escapeInitial(user.displayName || user.email));
  setText("firebase-health", "Authenticated");
  try {
    const admin = await checkServerAdmin(user);
    sessionVerified = true;
    setText("user-name", admin.email || user.displayName || "Administrator");
    setText("user-role", "Verified owner administrator");
    setText("user-avatar", escapeInitial(admin.email || user.displayName));
    setText("api-health", "Verified");
    setText("firebase-health", "Verified");
    setText("side-api-state", "Connected");
    setText("system-status", "AUTHENTICATED");
    setNotice("Administrator access verified", "Your Firebase identity and administrator permission were confirmed by the central server. Management actions remain locked until their secure modules are implemented.", "success");
  } catch (error) {
    sessionVerified = false;
    setText("api-health", "Rejected");
    setText("side-api-state", "Access denied");
    setText("system-status", "RESTRICTED");
    showAccess(error.status === 403 ? "Your account is signed in, but it does not have permission to access this administration centre." : "Administrator verification failed. Please sign in again or contact the IQRANIX system owner.");
  }
}
async function refreshHealth() {
  const button = $("refresh-dashboard");
  if (button) { button.disabled = true; button.textContent = "Refreshing…"; }
  try {
    const response = await fetch(HEALTH_URL, { method: "GET", headers: { Accept: "application/json" }, cache: "no-store", credentials: "omit", redirect: "error" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.status !== "online") throw new Error("Admin API health check did not pass.");
    setText("api-health", "Online");
    setText("side-api-state", "Online");
    if (sessionVerified) setText("system-status", "OPERATIONAL");
  } catch (error) {
    setText("api-health", "Unavailable");
    setText("side-api-state", "Unavailable");
    setText("system-status", "DEGRADED");
  } finally {
    if (button) { button.disabled = false; button.textContent = "↻ Refresh status"; }
  }
}

function start() {
  setupNavigation();
  const refreshButton = $("refresh-dashboard");
  if (refreshButton) refreshButton.addEventListener("click", () => { void refreshHealth(); });
  void refreshHealth();
  showView("overview");
  setText("current-date", new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date()));
  authUnsubscribe = onAuthStateChanged(auth, (user) => { void initializeAdmin(user); }, () => showAccess("Firebase authentication could not be initialized."));
}
window.addEventListener("pagehide", () => { if (authUnsubscribe) authUnsubscribe(); }, { once: true });
start();
