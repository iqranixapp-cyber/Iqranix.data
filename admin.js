import { auth } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

const API_BASE = "https://iqranix-admin-api.athmanbilal16.workers.dev";
const HEALTH_URL = API_BASE + "/health";
const $ = (id) => document.getElementById(id);

const views = {
  verified: ["Verified accounts", "Open the existing secure verification management module.", "✧"],
  overview: ["Overview", "A central view of IQRANIX operations, security and platform health.", "◈"],
  members: ["Member management", "Member profiles, account status, restrictions and verified badges.", "♙"],
  reports: ["Reports & moderation", "Review reported posts, member accounts and reels, then record proportionate moderation decisions.", "⚑"],
  reviews: ["Account review requests", "Review member appeals, record decisions and communicate the outcome.", "✧"],
  community: ["Community management", "Posts, comments, stories, reports and moderation queues.", "◎"],
  media: ["Videos & media centre", "Reels, uploaded videos, media reports and processing status.", "▷"],
  marketplace: ["IQMart management", "Listings, seller activity, reports and marketplace moderation.", "▦"],
  ibaadah: ["Ibaadah management", "Qur'an resources, Islamic content and quality controls.", "۞"],
  messages: ["Messages & calls", "Messaging reports, group activity and calling-system health.", "◇"],
  support: ["Support & notifications", "Member support requests, announcements and notification operations.", "✉"],
  security: ["Security & audit centre", "Administrator access, security events and auditable actions.", "⬡"],
  staff: ["Staff & permissions", "Restricted staff roles and least-privilege access management.", "♧"]
};

let currentUser = null;
let sessionVerified = false;
let sessionVersion = 0;
let authUnsubscribe = null;
let refreshInProgress = false;
let memberPageTokens = [null];
let memberPageIndex = 0;
let memberPageData = [];
let memberNextToken = null;

function setText(id, value) {
  const element = $(id);
  if (element) element.textContent = value;
}

function showAccess(message) {
  sessionVerified = false;
  const shell = document.querySelector(".app-shell");
  const block = $("access-block");
  if ($("access-message")) $("access-message").textContent = message;
  if (shell) shell.classList.add("hidden");
  if (block) block.classList.remove("hidden");
}

function showWorkspace() {
  const shell = document.querySelector(".app-shell");
  const block = $("access-block");
  if (shell) shell.classList.remove("hidden");
  if (block) block.classList.add("hidden");
}

function setNotice(title, message, kind = "info") {
  const box = $("auth-notice");
  if (!box) return;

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
  if (!sessionVerified || !views[name]) return;

  const [title, description, emblem] = views[name];
  document.querySelectorAll(".nav-item").forEach((item) => {
    const active = item.dataset.view === name;
    item.classList.toggle("active", active);
    if (active) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  });

  $("overview-view")?.classList.toggle("hidden", name !== "overview");
  $("members-view")?.classList.toggle("hidden", name !== "members");
  $("reports-view")?.classList.toggle("hidden", name !== "reports");
  $("reviews-view")?.classList.toggle("hidden", name !== "reviews");
  $("security-view")?.classList.toggle("hidden", name !== "security");
  $("staff-view")?.classList.toggle("hidden", name !== "staff");
  $("module-view")?.classList.toggle("hidden", name === "overview" || name === "members" || name === "reports" || name === "reviews" || name === "security" || name === "staff");
  if (name === "members" && memberPageData.length === 0) void loadMembers(true);
  setText("breadcrumb-current", title);
  setText("page-title", name === "overview" ? "Administration overview" : title);
  setText("page-description", description);
  setText("module-title", title);
  setText("module-description", description);
  setText("module-emblem", emblem);
  $("verification-link")?.classList.toggle("hidden", name !== "members" && name !== "verified");
  $("sidebar")?.classList.remove("open");
  $("mobile-scrim")?.classList.remove("show");
}


function setupReportFilters() {
  const buttons = Array.from(document.querySelectorAll("[data-report-filter]"));
  const empty = $("reports-empty-state");
  const labels = {
    all: "All reports",
    post: "Post reports",
    account: "Account reports",
    reel: "Reel reports"
  };

  buttons.forEach((button) => {
    button.addEventListener("click", () => {
      const selected = button.dataset.reportFilter;
      buttons.forEach((item) => {
        const active = item === button;
        item.classList.toggle("active", active);
        item.setAttribute("aria-pressed", active ? "true" : "false");
      });
      if (empty) {
        const title = empty.querySelector("b");
        const detail = empty.querySelector("p");
        if (title) title.textContent = labels[selected] + " are not connected yet";
        if (detail) detail.textContent = "The secure report queue has not been connected. No report records are available to display for this filter.";
      }
    });
  });
}


function setupReviewFilters() {
  const buttons = Array.from(document.querySelectorAll("[data-review-filter]"));
  const empty = $("review-empty-state");
  const labels = {
    all: "All account review requests",
    pending: "Pending requests",
    in_review: "Requests in review",
    approved: "Approved requests",
    declined: "Declined requests"
  };
  buttons.forEach((button) => {
    button.addEventListener("click", () => {
      const selected = button.dataset.reviewFilter;
      buttons.forEach((item) => {
        const active = item === button;
        item.classList.toggle("active", active);
        item.setAttribute("aria-pressed", active ? "true" : "false");
      });
      if (empty) {
        const title = empty.querySelector("b");
        const detail = empty.querySelector("p");
        if (title) title.textContent = labels[selected] + " are not connected yet";
        if (detail) detail.textContent = "The secure account-review endpoint has not been connected. No member requests are available to display.";
      }
    });
  });
}

function setupNavigation() {
  document.querySelectorAll("[data-view]").forEach((item) => {
    item.addEventListener("click", () => {
      if (!sessionVerified) {
        setNotice("Session verification required", "Wait for the administrator session check to complete before opening workspace sections.", "info");
        return;
      }
      showView(item.dataset.view);
    });
  });

  $("menu-toggle")?.addEventListener("click", () => {
    if (!sessionVerified) return;
    $("sidebar")?.classList.toggle("open");
    $("mobile-scrim")?.classList.toggle("show");
  });

  $("mobile-scrim")?.addEventListener("click", () => {
    $("sidebar")?.classList.remove("open");
    $("mobile-scrim")?.classList.remove("show");
  });
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function checkServerAdmin(user) {
  const token = await user.getIdToken(true);
  const response = await fetchWithTimeout(API_BASE + "/admin/me", {
    method: "GET",
    headers: {
      Authorization: "Bearer " + token,
      Accept: "application/json"
    },
    cache: "no-store",
    credentials: "omit",
    redirect: "error"
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.authorized !== true) {
    const error = new Error(
      response.status === 403
        ? "This account does not have administrator permission."
        : "The server could not verify this administrator session."
    );
    error.status = response.status;
    throw error;
  }

  if (data.uid !== user.uid) {
    throw new Error("The server identity did not match the signed-in account.");
  }
  return data;
}

function renderMemberAnalytics(snapshot) {
  if (!snapshot || snapshot.complete !== true) {
    throw new Error("The member analytics response was incomplete.");
  }

  const cards = document.querySelectorAll(".kpi-card");
  const totalCard = cards[0];
  if (totalCard) {
    const value = totalCard.querySelector(".kpi-value");
    const foot = totalCard.querySelector(".kpi-foot");
    const small = totalCard.querySelector("small");
    if (value) value.textContent = Number(snapshot.totalUsers || 0).toLocaleString();
    if (small) small.textContent = "Registered Firebase accounts";
    if (foot) {
      foot.replaceChildren();
      const dot = document.createElement("span");
      dot.className = "online-dot";
      const label = document.createElement("span");
      label.textContent = "Live server analytics";
      foot.append(dot, label);
    }
  }

  const chart = $("member-growth-chart");
  if (chart) {
    const points = Array.isArray(snapshot.registrationsByDay)
      ? snapshot.registrationsByDay.slice(-30)
      : [];
    chart.replaceChildren();

    const grid = document.createElement("div");
    grid.className = "viz-grid";
    chart.append(grid);

    const bars = document.createElement("div");
    bars.style.cssText = "position:absolute;inset:16px 12px 20px;display:flex;align-items:flex-end;gap:3px;z-index:1";
    const max = Math.max(1, ...points.map((item) => Number(item.count) || 0));

    points.forEach((item) => {
      const bar = document.createElement("span");
      const count = Math.max(0, Number(item.count) || 0);
      bar.title = String(item.date || "") + ": " + count + " registrations";
      bar.style.cssText = "display:block;flex:1;min-width:2px;height:" + Math.max(2, count / max * 100) + "%;background:linear-gradient(180deg,#e8cc91,#b28a49);border-radius:3px 3px 0 0;opacity:.9";
      bars.append(bar);
    });
    chart.append(bars);

    const note = document.createElement("div");
    note.style.cssText = "position:absolute;left:12px;bottom:4px;z-index:2;font-size:10px;color:#aebbd0";
    note.textContent = "Last 30 days · Daily registrations";
    chart.append(note);
  }

  const growthPanel = document.querySelector(".chart-panel .panel-heading .muted-tag");
  if (growthPanel) growthPanel.textContent = "LIVE · 30 DAYS";

  const activeLabel = document.querySelector(".viz-axis span:last-child");
  if (activeLabel) activeLabel.textContent = Number(snapshot.activeLast30Days || 0).toLocaleString() + " active in 30 days";

  setText("analytics-health", "Connected");
}

async function loadMemberAnalytics(user) {
  setText("analytics-health", "Getting token…");
  let token;

  try {
    token = await user.getIdToken();
  } catch (error) {
    const failure = new Error("Firebase token retrieval failed. " + (error?.message || "Sign in again and retry."));
    failure.stage = "token";
    throw failure;
  }

  setText("analytics-health", "Requesting data…");
  let response;

  try {
    response = await fetchWithTimeout(API_BASE + "/admin/analytics/members", {
      method: "GET",
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/json"
      },
      cache: "no-store",
      credentials: "omit",
      redirect: "error"
    }, 20000);
  } catch (error) {
    const failure = new Error("Analytics network request failed. " + (error?.name === "AbortError" ? "The request timed out." : (error?.message || "Check the connection or browser console.")));
    failure.stage = "network";
    throw failure;
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.analytics) {
    const failure = new Error(data.error || ("Analytics endpoint returned HTTP " + response.status + "."));
    failure.stage = "server";
    failure.status = response.status;
    throw failure;
  }

  try {
    renderMemberAnalytics(data.analytics);
  } catch (error) {
    const failure = new Error("Analytics response could not be rendered. " + (error?.message || "Unexpected response format."));
    failure.stage = "render";
    throw failure;
  }

  return data.analytics;
}

async function checkApiHealth() {
  const response = await fetchWithTimeout(HEALTH_URL, {
    method: "GET",
    headers: { Accept: "application/json" },
    cache: "no-store",
    credentials: "omit",
    redirect: "error"
  }, 10000);

  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.status !== "online") {
    throw new Error("Admin API health check did not pass.");
  }
  return data;
}

async function initializeAdmin(user, version) {
  if (version !== sessionVersion) return;

  currentUser = user || null;
  sessionVerified = false;

  if (!user) {
    setText("side-api-state", "Sign-in required");
    setText("firebase-health", "Signed out");
    setText("api-health", "Not verified");
    setText("system-status", "RESTRICTED");
    showAccess("Sign in with the authorized IQRANIX administrator account to continue.");
    return;
  }

  showWorkspace();
  setText("user-name", user.displayName || user.email || "Administrator");
  setText("user-role", "Checking server permissions…");
  setText("user-avatar", escapeInitial(user.displayName || user.email));
  setText("firebase-health", "Authenticated");
  setText("api-health", "Verifying…");
  setText("system-status", "CHECKING");
  setText("side-api-state", "Verifying");
  setNotice(
    "Verifying administrator session",
    "Checking your Firebase identity and server-side administrator permission.",
    "info"
  );

  try {
    const [admin, health] = await Promise.all([
      checkServerAdmin(user),
      checkApiHealth()
    ]);

    if (version !== sessionVersion || currentUser?.uid !== user.uid) return;

    sessionVerified = true;
    setText("user-name", admin.email || user.displayName || "Administrator");
    setText("user-role", "Verified owner administrator");
    setText("user-avatar", escapeInitial(admin.email || user.displayName));
    setText("api-health", "Online");
    setText("firebase-health", "Verified");
    setText("side-api-state", "Connected");
    setText("system-status", "OPERATIONAL");
    setNotice(
      "Administrator access verified",
      "Your Firebase identity and administrator permission were confirmed by the central server. Management actions remain locked until their secure modules are implemented.",
      "success"
    );
    showView("overview");
    setText("analytics-health", "Connecting…");
    void loadMemberAnalytics(user).catch((error) => {
      if (version !== sessionVersion || currentUser?.uid !== user.uid) return;

      const stage = error?.stage || "unknown";
      const status = error?.status ? " HTTP " + error.status : "";
      const message = error?.message || "Unknown analytics error.";
      setText("analytics-health", "Unavailable");
      console.warn("[IQRANIX Admin] Member analytics failed:", {
        stage,
        status: error?.status || null,
        message
      });

      const chart = $("member-growth-chart");
      if (chart) {
        const empty = document.createElement("div");
        empty.className = "viz-empty";
        const copy = document.createElement("div");
        copy.className = "viz-empty-copy";
        const heading = document.createElement("b");
        heading.textContent = "Member analytics unavailable";
        const detail = document.createElement("small");
        detail.textContent = message + status + " · Check the Cloudflare request log for /admin/analytics/members.";
        copy.append(heading, detail);
        empty.append(copy);
        chart.replaceChildren(empty);
      }
    });
  } catch (error) {
    if (version !== sessionVersion) return;

    setText("api-health", "Unavailable");
    setText("side-api-state", "Access restricted");
    setText("system-status", "RESTRICTED");
    showAccess(
      error.status === 403
        ? "Your account is signed in, but it does not have permission to access this administration centre."
        : "Administrator verification could not be completed. Check your connection and sign in again. If the problem continues, contact the IQRANIX system owner."
    );
  }
}

async function refreshDashboardStatus() {
  if (refreshInProgress) return;
  const button = $("refresh-dashboard");
  const originalText = button?.textContent || "↻ Refresh status";

  if (!currentUser) {
    showAccess("Sign in with the authorized IQRANIX administrator account to continue.");
    return;
  }

  refreshInProgress = true;
  if (button) {
    button.disabled = true;
    button.textContent = "Checking session…";
  }

  const version = sessionVersion;
  try {
    const [adminResult, healthResult] = await Promise.allSettled([
      checkServerAdmin(currentUser),
      checkApiHealth()
    ]);

    if (version !== sessionVersion || !currentUser) return;

    if (adminResult.status === "rejected") {
      const error = adminResult.reason;
      if (error?.status === 401 || error?.status === 403) {
        showAccess("The server could not reconfirm administrator permission. Sign in again or contact the IQRANIX system owner.");
      } else {
        sessionVerified = false;
        setText("system-status", "RESTRICTED");
        setText("side-api-state", "Verification failed");
        setNotice(
          "Administrator verification incomplete",
          "The server could not reconfirm your administrator session. Workspace controls are locked until verification succeeds.",
          "error"
        );
      }
      return;
    }

    const admin = adminResult.value;
    sessionVerified = true;
    setText("user-name", admin.email || currentUser.displayName || "Administrator");
    setText("user-role", "Verified owner administrator");
    setText("firebase-health", "Verified");

    if (healthResult.status === "fulfilled") {
      setText("api-health", "Online");
      setText("side-api-state", "Connected");
      setText("system-status", "OPERATIONAL");
      setNotice(
        "Security and service checks passed",
        "The server reconfirmed your administrator permission and the Admin API is responding.",
        "success"
      );
    } else {
      setText("api-health", "Unavailable");
      setText("side-api-state", "Connection issue");
      setText("system-status", "DEGRADED");
      setNotice(
        "Administrator verified · API health warning",
        "Your administrator permission was reconfirmed, but the public health check did not complete. Data-management modules remain unavailable until their service checks pass.",
        "error"
      );
    }
  } catch (error) {
    if (version !== sessionVersion) return;

    if (error.status === 401 || error.status === 403) {
      showAccess("The server could not reconfirm administrator permission. Sign in again or contact the IQRANIX system owner.");
    } else {
      setText("api-health", "Unavailable");
      setText("side-api-state", "Connection issue");
      setText("system-status", "DEGRADED");
      setNotice(
        "Service check incomplete",
        "The administrator session could not be fully reconfirmed. Management actions remain unavailable until both checks pass.",
        "error"
      );
      sessionVerified = false;
    }
  } finally {
    refreshInProgress = false;
    if (button) {
      button.disabled = false;
      button.textContent = originalText;
    }
  }
}


function formatMemberDate(value) {
  if (!value) return "—";
  const date = new Date(Number(value));
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}

function openMemberDetails(member) {
  if (!member) return;
  const initials = String(member.displayName || member.email || "IQ").trim().slice(0, 2).toUpperCase();
  setText("member-detail-avatar", initials || "IQ");
  setText("member-detail-name", member.displayName || "Unnamed member");
  setText("member-detail-email", member.email || "No email address");
  setText("member-detail-status", member.disabled ? "Disabled" : "Active");
  setText("member-detail-verified", member.emailVerified ? "Verified" : "Not verified");
  setText("member-detail-created", formatMemberDate(member.createdAt));
  setText("member-detail-last", formatMemberDate(member.lastLoginAt));
  const backdrop = $("member-detail-backdrop");
  if (backdrop) { backdrop.classList.remove("hidden"); backdrop.setAttribute("aria-hidden", "false"); }
}
function closeMemberDetails() {
  const backdrop = $("member-detail-backdrop");
  if (backdrop) { backdrop.classList.add("hidden"); backdrop.setAttribute("aria-hidden", "true"); }
}
function renderMembers() {
  const body = $("members-table-body");
  if (!body) return;
  const term = ($("member-search")?.value || "").trim().toLowerCase();
  const filtered = memberPageData.filter((member) =>
    (member.displayName || "").toLowerCase().includes(term) ||
    (member.email || "").toLowerCase().includes(term)
  );
  body.replaceChildren();
  if (!filtered.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 5;
    cell.className = "members-empty";
    cell.textContent = term ? "No matching members on this page." : "No member accounts were returned.";
    row.append(cell); body.append(row);
  } else {
    filtered.forEach((member) => {
      const row = document.createElement("tr");
      row.className = "member-row";
      row.tabIndex = 0;
      row.setAttribute("role", "button");
      row.setAttribute("aria-label", "View member details");
      row.addEventListener("click", () => openMemberDetails(member));
      row.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openMemberDetails(member); } });
      const identity = document.createElement("td");
      const name = document.createElement("b");
      name.className = "member-name";
      name.textContent = member.displayName || "Unnamed member";
      const email = document.createElement("small");
      email.textContent = member.email || "No email address";
      identity.append(name, email);
      const account = document.createElement("td");
      account.textContent = member.emailVerified ? "Email verified" : "Not verified";
      const joined = document.createElement("td");
      joined.textContent = formatMemberDate(member.createdAt);
      const last = document.createElement("td");
      last.textContent = formatMemberDate(member.lastLoginAt);
      const status = document.createElement("td");
      const pill = document.createElement("span");
      pill.className = "member-status " + (member.disabled ? "is-disabled" : "is-active");
      pill.textContent = member.disabled ? "Disabled" : "Active";
      status.append(pill);
      row.append(identity, account, joined, last, status);
      body.append(row);
    });
  }
  setText("members-count", filtered.length + " shown · " + memberPageData.length + " loaded");
  setText("members-page-label", "Page " + (memberPageIndex + 1));
  if ($("members-prev")) $("members-prev").disabled = memberPageIndex === 0;
  if ($("members-next")) $("members-next").disabled = !memberNextToken;
}
async function loadMembers(reset = false) {
  if (!sessionVerified || !currentUser) return;
  if (reset) { memberPageTokens = [null]; memberPageIndex = 0; memberPageData = []; memberNextToken = null; }
  const body = $("members-table-body");
  if (body) {
    body.replaceChildren();
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 5; cell.className = "members-empty"; cell.textContent = "Loading member accounts…";
    row.append(cell); body.append(row);
  }
  setText("members-count", "Loading directory…");
  try {
    const token = await currentUser.getIdToken();
    const url = new URL(API_BASE + "/admin/members");
    url.searchParams.set("limit", "50");
    if (memberPageTokens[memberPageIndex]) url.searchParams.set("pageToken", memberPageTokens[memberPageIndex]);
    const response = await fetchWithTimeout(url.toString(), {
      method: "GET",
      headers: { Authorization: "Bearer " + token, Accept: "application/json" },
      cache: "no-store", credentials: "omit", redirect: "error"
    }, 20000);
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !Array.isArray(data.members)) throw new Error(data.error || ("Member directory returned HTTP " + response.status + "."));
    memberPageData = data.members;
    memberNextToken = data.nextPageToken || null;
    renderMembers();
  } catch (error) {
    if (body) {
      body.replaceChildren();
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 5; cell.className = "members-empty members-error";
      cell.textContent = error?.message || "Member directory could not be loaded.";
      row.append(cell); body.append(row);
    }
    setText("members-count", "Directory unavailable");
  }
}
function setupMemberDirectory() {
  $("member-search")?.addEventListener("input", renderMembers);
  $("close-member-detail")?.addEventListener("click", closeMemberDetails);
  $("member-detail-backdrop")?.addEventListener("click", (event) => { if (event.target?.id === "member-detail-backdrop") closeMemberDetails(); });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") closeMemberDetails(); });
  $("refresh-members")?.addEventListener("click", () => void loadMembers(true));
  $("members-prev")?.addEventListener("click", () => {
    if (memberPageIndex <= 0) return;
    memberPageIndex -= 1; void loadMembers(false);
  });
  $("members-next")?.addEventListener("click", () => {
    if (!memberNextToken) return;
    memberPageTokens[memberPageIndex + 1] = memberNextToken;
    memberPageIndex += 1; void loadMembers(false);
  });
}

function start() {
  setupNavigation();
  setupReportFilters();
  setupReviewFilters();
  setupMemberDirectory();

  const refreshButton = $("refresh-dashboard");
  refreshButton?.addEventListener("click", () => {
    void refreshDashboardStatus();
  });

  setText(
    "current-date",
    new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date())
  );

  authUnsubscribe = onAuthStateChanged(
    auth,
    (user) => {
      sessionVersion += 1;
      refreshInProgress = false;
      void initializeAdmin(user, sessionVersion);
    },
    () => {
      sessionVersion += 1;
      currentUser = null;
      sessionVerified = false;
      showAccess("Firebase authentication could not be initialized.");
    }
  );
}

window.addEventListener(
  "pagehide",
  () => {
    sessionVersion += 1;
    if (authUnsubscribe) authUnsubscribe();
  },
  { once: true }
);

start();
