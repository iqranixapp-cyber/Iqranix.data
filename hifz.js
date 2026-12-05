
/* ============================================================
   IQRANIX — MY HIFZ JOURNEY
   Firebase + Quran API
============================================================ */

import { auth, db } from "./firebase-config.js";

import {
  doc,
  setDoc,
  onSnapshot,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

import {
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";


/* ============================================================
   CONFIGURATION
============================================================ */

const QURAN_API = "https://api.alquran.cloud/v1";

const TOTAL_JUZ = 30;
const AYAH_PAGE_SIZE = 30;

let currentUser = null;
let hifzRef = null;
let unsubscribeHifz = null;

let surahs = [];
let selectedSurah = null;
let selectedAyahs = [];

let displayedAyahs = 0;
let currentSurahFilter = "all";

let juzBoundaries = {};
let juzLoading = false;

let isInitialDataLoad = true;
let saveQueue = Promise.resolve();

let confirmCallback = null;


/* ============================================================
   DEFAULT DATA
============================================================ */

const defaultData = {
  statuses: {},
  dailyGoal: 5,
  lastSurah: null,
  lastAyah: null,
  reminderTime: "",
  activities: [],
  streak: 0,
  lastActivityDate: ""
};

let hifzData = structuredClone(defaultData);


/* ============================================================
   ELEMENT HELPER
============================================================ */

const $ = id => document.getElementById(id);

function setText(id, value) {
  const element = $(id);
  if (element) element.textContent = value;
}

function setWidth(id, percentage) {
  const element = $(id);

  if (element) {
    const safeValue = Math.max(0, Math.min(100, percentage));
    element.style.width = `${safeValue}%`;
  }
}

function showElement(id) {
  const element = $(id);
  if (element) element.hidden = false;
}

function hideElement(id) {
  const element = $(id);
  if (element) element.hidden = true;
}

function scrollToSection(id) {
  const element = $(id);

  if (element) {
    element.scrollIntoView({
      behavior: "smooth",
      block: "start"
    });
  }
}


/* ============================================================
   DATE HELPERS
============================================================ */

function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function dateDifference(dateA, dateB) {
  const a = new Date(`${dateA}T00:00:00`);
  const b = new Date(`${dateB}T00:00:00`);

  return Math.round((b - a) / 86400000);
}

function formatDate(dateString) {
  if (!dateString) return "";

  const date = new Date(`${dateString}T00:00:00`);

  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric"
  });
}

function todayLabel() {
  return new Date().toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long"
  });
}


/* ============================================================
   SAFE HTML
============================================================ */

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    };

    return entities[character];
  });
}


/* ============================================================
   TOAST
============================================================ */

let toastTimeout;

function showToast(message) {
  const toast = $("hifzToast");

  if (!toast) {
    console.log(message);
    return;
  }

  toast.textContent = message;
  toast.classList.add("show");

  clearTimeout(toastTimeout);

  toastTimeout = setTimeout(() => {
    toast.classList.remove("show");
  }, 2800);
}


/* ============================================================
   QURAN API
============================================================ */

async function fetchQuran(endpoint) {
  const response = await fetch(`${QURAN_API}${endpoint}`);

  if (!response.ok) {
    throw new Error("Unable to connect to the Quran service.");
  }

  const result = await response.json();

  if (result.code !== 200 || !result.data) {
    throw new Error("The Quran service returned an invalid response.");
  }

  return result.data;
}


async function loadSurahMetadata() {
  try {
    const data = await fetchQuran("/surah");

    surahs = data.map(surah => ({
      number: surah.number,
      name: surah.englishName,
      englishNameTranslation: surah.englishNameTranslation,
      arabicName: surah.name,
      numberOfAyahs: surah.numberOfAyahs,
      revelationType: surah.revelationType
    }));

    populateSurahSelect();
    renderAllSurahs();
    updateDashboard();

  } catch (error) {
    console.error("Surah loading error:", error);

    showToast("Could not load Surahs. Check your internet connection.");

    const list = $("allSurahsList");

    if (list) {
      list.innerHTML = `
        <div class="empty-state">
          <span>۞</span>
          <h3>Unable to load Surahs</h3>
          <p>Please check your internet connection and refresh the page.</p>
        </div>
      `;
    }
  }
}


function getSurah(number) {
  return surahs.find(surah => surah.number === Number(number));
}


function getSurahName(number) {
  const surah = getSurah(number);
  return surah ? surah.name : `Surah ${number}`;
}


function getAyahKey(surahNumber, ayahNumber) {
  return `${surahNumber}:${ayahNumber}`;
}


/* ============================================================
   SURAH SELECT
============================================================ */

function populateSurahSelect() {
  const select = $("memorisationSurah");

  if (!select) return;

  const previousValue = select.value;

  select.innerHTML = `
    <option value="">Choose a Surah...</option>
    ${surahs.map(surah => `
      <option value="${surah.number}">
        ${surah.number}. ${escapeHTML(surah.name)}
        (${escapeHTML(surah.arabicName)})
      </option>
    `).join("")}
  `;

  if (previousValue) {
    select.value = previousValue;
  }
}


/* ============================================================
   FIREBASE AUTHENTICATION
============================================================ */

onAuthStateChanged(auth, async user => {
  currentUser = user;

  if (unsubscribeHifz) {
    unsubscribeHifz();
    unsubscribeHifz = null;
  }

  hideElement("hifzApp");
  hideElement("authRequired");

  if (!user) {
    hideElement("hifzLoader");
    showElement("authRequired");
    return;
  }

  showElement("hifzLoader");

  hifzRef = doc(db, "users", user.uid, "hifz", "data");

  try {
    await loadSurahMetadata();

    subscribeToHifzData();

  } catch (error) {
    console.error("Hifz initialisation error:", error);

    hideElement("hifzLoader");
    showElement("hifzApp");

    showToast("Some Hifz information could not be loaded.");
  }
});


/* ============================================================
   FIRESTORE LIVE DATA
============================================================ */

function subscribeToHifzData() {
  if (!hifzRef) return;

  unsubscribeHifz = onSnapshot(
    hifzRef,

    snapshot => {
      if (snapshot.exists()) {
        const saved = snapshot.data();

        hifzData = {
          ...structuredClone(defaultData),
          ...saved,
          statuses: saved.statuses || {},
          activities: Array.isArray(saved.activities)
            ? saved.activities
            : []
        };

      } else {
        hifzData = structuredClone(defaultData);
      }

      if (!Number.isFinite(Number(hifzData.dailyGoal))) {
        hifzData.dailyGoal = 5;
      }

      if (!hifzData.statuses || typeof hifzData.statuses !== "object") {
        hifzData.statuses = {};
      }

      if (!Array.isArray(hifzData.activities)) {
        hifzData.activities = [];
      }

      renderEverything();

      hideElement("hifzLoader");
      showElement("hifzApp");

      isInitialDataLoad = false;
    },

    error => {
      console.error("Firestore subscription error:", error);

      hideElement("hifzLoader");
      showElement("hifzApp");

      showToast("Unable to sync Hifz progress. Check Firebase permissions.");
    }
  );
}


/* ============================================================
   SAVE TO FIRESTORE
============================================================ */

function saveHifzData() {
  if (!currentUser || !hifzRef) {
    showToast("Please sign in before saving your progress.");
    return Promise.resolve(false);
  }

  const dataToSave = {
    ...hifzData,
    updatedAt: serverTimestamp()
  };

  saveQueue = saveQueue
    .catch(() => {})
    .then(() => setDoc(hifzRef, dataToSave, { merge: true }))
    .then(() => {
      updateSyncStatus(true);
      return true;
    })
    .catch(error => {
      console.error("Hifz save error:", error);

      updateSyncStatus(false);
      showToast("Your progress could not be saved. Please try again.");

      return false;
    });

  return saveQueue;
}


function updateSyncStatus(success) {
  const status = $("cloudSyncStatus");
  const indicator = $("cloudSyncIndicator");

  if (status) {
    status.textContent = success
      ? "Your progress is synced."
      : "Cloud sync needs attention.";
  }

  if (indicator) {
    indicator.textContent = success ? "●" : "!";
    indicator.style.color = success ? "#8bbd9c" : "#d98d8d";
  }
}


/* ============================================================
   ACTIVITY RECORDING
============================================================ */

function recordActivity(type, surahNumber, ayahNumber) {
  const date = localDateKey();
  const key = getAyahKey(surahNumber, ayahNumber);

  const existing = hifzData.activities.find(activity =>
    activity.date === date &&
    activity.key === key &&
    activity.type === type
  );

  if (existing) return;

  hifzData.activities.unshift({
    type,
    key,
    surahNumber: Number(surahNumber),
    ayahNumber: Number(ayahNumber),
    date,
    timestamp: Date.now()
  });

  // Keep the most recent 500 activity records.
  hifzData.activities = hifzData.activities.slice(0, 500);

  updateStreak();
}


function updateStreak() {
  const dates = [...new Set(
    hifzData.activities.map(activity => activity.date)
  )].sort().reverse();

  if (!dates.length) {
    hifzData.streak = 0;
    hifzData.lastActivityDate = "";
    return;
  }

  const today = localDateKey();
  const yesterday = localDateKey(
    new Date(Date.now() - 86400000)
  );

  if (dates[0] !== today && dates[0] !== yesterday) {
    hifzData.streak = 0;
    hifzData.lastActivityDate = dates[0];
    return;
  }

  let streak = 1;
  let previous = dates[0];

  for (let index = 1; index < dates.length; index++) {
    const difference = dateDifference(dates[index], previous);

    if (difference === 1) {
      streak++;
      previous = dates[index];
    } else {
      break;
    }
  }

  hifzData.streak = streak;
  hifzData.lastActivityDate = dates[0];
}


/* ============================================================
   AYAH STATUS
============================================================ */

function getAyahStatus(surahNumber, ayahNumber) {
  const key = getAyahKey(surahNumber, ayahNumber);

  return hifzData.statuses[key]?.status || "pending";
}


async function changeAyahStatus(surahNumber, ayahNumber, newStatus) {
  const key = getAyahKey(surahNumber, ayahNumber);

  if (!["memorised", "revision", "pending"].includes(newStatus)) {
    return;
  }

  const previousStatus = getAyahStatus(surahNumber, ayahNumber);

  if (previousStatus === newStatus) return;

  hifzData.statuses[key] = {
    status: newStatus,
    updatedAt: Date.now()
  };

  if (newStatus === "memorised") {
    recordActivity("memorised", surahNumber, ayahNumber);
  }

  if (newStatus === "revision") {
    recordActivity("revision", surahNumber, ayahNumber);
  }

  await saveHifzData();

  renderEverything();

  if (selectedSurah) {
    renderAyahList(false);
  }

  showToast(
    newStatus === "memorised"
      ? "Ayah marked as memorised."
      : newStatus === "revision"
        ? "Ayah added to revision."
        : "Ayah marked as pending."
  );
}


/* ============================================================
   PROGRESS CALCULATIONS
============================================================ */

function getMemorisedCount() {
  return Object.values(hifzData.statuses)
    .filter(item => item?.status === "memorised")
    .length;
}


function getRevisionCount() {
  return Object.values(hifzData.statuses)
    .filter(item => item?.status === "revision")
    .length;
}


function getSurahMemorisedCount(surahNumber) {
  return Object.entries(hifzData.statuses)
    .filter(([key, item]) =>
      key.startsWith(`${surahNumber}:`) &&
      item?.status === "memorised"
    )
    .length;
}


function getSurahProgress(surahNumber) {
  const surah = getSurah(surahNumber);

  if (!surah) return 0;

  return getSurahMemorisedCount(surahNumber) /
    surah.numberOfAyahs * 100;
}


function getCompletedSurahs() {
  return surahs.filter(surah =>
    getSurahMemorisedCount(surah.number) >= surah.numberOfAyahs
  ).length;
}


function getStartedSurahs() {
  return surahs.filter(surah => {
    const count = getSurahMemorisedCount(surah.number);

    return count > 0 && count < surah.numberOfAyahs;
  }).length;
}


/* ============================================================
   DAILY GOAL CALCULATIONS
============================================================ */

function getTodayNewAyahs() {
  const today = localDateKey();

  return new Set(
    hifzData.activities
      .filter(activity =>
        activity.type === "memorised" &&
        activity.date === today
      )
      .map(activity => activity.key)
  ).size;
}


function getTodayRevisedAyahs() {
  const today = localDateKey();

  return new Set(
    hifzData.activities
      .filter(activity =>
        activity.type === "revision" &&
        activity.date === today
      )
      .map(activity => activity.key)
  ).size;
}


/* ============================================================
   MAIN DASHBOARD
============================================================ */

function updateDashboard() {
  const memorised = getMemorisedCount();

  const totalAyahs = surahs.reduce(
    (total, surah) => total + surah.numberOfAyahs,
    0
  );

  const percentage = totalAyahs
    ? memorised / totalAyahs * 100
    : 0;

  const roundedProgress = Math.min(100, percentage);

  setText("overallProgress", `${roundedProgress.toFixed(1)}%`);
  setText("memorisedAyahs", memorised.toLocaleString());
  setText("completedSurahs", getCompletedSurahs());

  const circumference = 590.62;

  const progressBar = $("overallProgressBar");

  if (progressBar) {
    progressBar.style.strokeDasharray = circumference;
    progressBar.style.strokeDashoffset =
      circumference * (1 - roundedProgress / 100);
  }

  if (memorised === 0) {
    setText(
      "progressCaption",
      "Your memorisation journey starts with your first Ayah."
    );
  } else {
    setText(
      "progressCaption",
      `You have memorised ${memorised.toLocaleString()} Ayahs. Keep going, one Ayah at a time.`
    );
  }

  setText("hifzStreak", hifzData.streak || 0);

  updateDailyGoal();
  updateContinueCard();
  updateSurahSummary();
  updateActivitySummary();
  updateJuzSummary();
}


/* ============================================================
   DAILY GOAL DISPLAY
============================================================ */

function updateDailyGoal() {
  const completed = getTodayNewAyahs();
  const target = Math.max(1, Number(hifzData.dailyGoal) || 5);

  const percentage = Math.min(100, completed / target * 100);
  const remaining = Math.max(0, target - completed);

  setText("todayDate", todayLabel().toUpperCase());
  setText("todayCompleted", completed);
  setText("dailyTarget", target);

  setWidth("dailyGoalBar", percentage);

  setText(
    "goalRemaining",
    remaining === 0
      ? "Your daily Hifz goal has been reached. Alhamdulillah!"
      : `${remaining} more ${remaining === 1 ? "Ayah" : "Ayahs"} to reach today's goal.`
  );

  setText(
    "activityGoalStatus",
    completed >= target ? "Reached" : "Not reached"
  );
}


/* ============================================================
   CONTINUE HIFZ CARD
============================================================ */

function updateContinueCard() {
  const number = Number(hifzData.lastSurah);
  const ayahNumber = Number(hifzData.lastAyah);

  const surah = getSurah(number);

  if (!surah) {
    setText("continueSurahName", "Begin your journey");
    setText(
      "continueAyahInfo",
      "Choose a Surah and start memorising your first Ayah."
    );

    setText("continueProgressText", "0% completed");
    setText("continueAyahCount", "0 Ayahs");
    setWidth("continueProgressBar", 0);

    return;
  }

  const memorised = getSurahMemorisedCount(number);
  const percentage = getSurahProgress(number);

  setText("continueSurahName", surah.name);

  setText(
    "continueAyahInfo",
    `Continue from Ayah ${ayahNumber || 1} of ${surah.numberOfAyahs}.`
  );

  setText("continueProgressText", `${percentage.toFixed(0)}% completed`);

  setText(
    "continueAyahCount",
    `${memorised} / ${surah.numberOfAyahs} Ayahs`
  );

  setWidth("continueProgressBar", percentage);
}


/* ============================================================
   SURAH SUMMARY
============================================================ */

function updateSurahSummary() {
  setText("allSurahsCompleted", getCompletedSurahs());
  setText("allSurahsStarted", getStartedSurahs());
}


/* ============================================================
   SURAH WORKSPACE
============================================================ */

async function selectSurah(surahNumber) {
  const number = Number(surahNumber);

  if (!number) return;

  const surah = getSurah(number);

  if (!surah) return;

  selectedSurah = surah;
  displayedAyahs = 0;

  hifzData.lastSurah = number;
  hifzData.lastAyah = Number(hifzData.lastAyah) || 1;

  if (hifzData.lastAyah > surah.numberOfAyahs) {
    hifzData.lastAyah = 1;
  }

  setText("selectedSurahName", surah.name);
  setText("selectedSurahArabic", surah.arabicName);

  const list = $("ayahList");

  if (list) {
    list.innerHTML = `
      <div class="empty-state">
        <span>۞</span>
        <h3>Loading Ayahs</h3>
        <p>Please wait while the Quran verses are loaded.</p>
      </div>
    `;
  }

  updateSurahSummaryDisplay();

  try {
    const data = await fetchQuran(
      `/surah/${number}/quran-uthmani`
    );

    selectedAyahs = data.ayahs || [];

    renderAyahList(true);
    updateSurahSummaryDisplay();

    setText(
      "ayahTrackerHint",
      `${surah.numberOfAyahs} Ayahs in ${surah.name}. Mark each Ayah as you progress.`
    );

    await saveHifzData();

  } catch (error) {
    console.error("Ayah loading error:", error);

    if (list) {
      list.innerHTML = `
        <div class="empty-state">
          <span>۞</span>
          <h3>Unable to load Ayahs</h3>
          <p>Please check your internet connection and try again.</p>
        </div>
      `;
    }

    showToast("Unable to load this Surah.");
  }
}


function updateSurahSummaryDisplay() {
  if (!selectedSurah) return;

  const memorised = getSurahMemorisedCount(selectedSurah.number);
  const total = selectedSurah.numberOfAyahs;
  const percentage = total ? memorised / total * 100 : 0;

  setText("surahMemorisedCount", memorised);
  setText("surahTotalCount", total);
  setText("surahPercentage", `${percentage.toFixed(0)}%`);

  setWidth("surahProgressBar", percentage);
}


/* ============================================================
   AYAH RENDERING
============================================================ */

function renderAyahList(reset = false) {
  const list = $("ayahList");

  if (!list || !selectedSurah) return;

  if (reset) {
    list.innerHTML = "";
    displayedAyahs = 0;
  }

  if (!selectedAyahs.length) return;

  const start = displayedAyahs;
  const end = Math.min(
    start + AYAH_PAGE_SIZE,
    selectedAyahs.length
  );

  const visibleAyahs = selectedAyahs.slice(start, end);

  const html = visibleAyahs.map(ayah => {
    const ayahNumber = ayah.numberInSurah;
    const status = getAyahStatus(
      selectedSurah.number,
      ayahNumber
    );

    const statusLabel = {
      memorised: "Memorised",
      revision: "Revision",
      pending: "Not started"
    }[status];

    return `
      <article class="ayah-card">

        <div class="ayah-card-top">
          <span class="ayah-number">${ayahNumber}</span>
          <span class="ayah-status">${statusLabel}</span>
        </div>

        <div class="ayah-arabic" lang="ar" dir="rtl">
          ${escapeHTML(ayah.text)}
        </div>

        <p class="ayah-reference">
          ${escapeHTML(selectedSurah.name)} • Ayah ${ayahNumber}
        </p>

        <div class="ayah-actions">

          <button
            type="button"
            data-status="memorised"
            data-surah="${selectedSurah.number}"
            data-ayah="${ayahNumber}"
            class="${status === "memorised" ? "active" : ""}">
            ✓ Memorised
          </button>

          <button
            type="button"
            data-status="revision"
            data-surah="${selectedSurah.number}"
            data-ayah="${ayahNumber}"
            class="${status === "revision" ? "active" : ""}">
            ↻ Revision
          </button>

          <button
            type="button"
            data-status="pending"
            data-surah="${selectedSurah.number}"
            data-ayah="${ayahNumber}"
            class="${status === "pending" ? "active" : ""}">
            Pending
          </button>

        </div>

      </article>
    `;
  }).join("");

  list.insertAdjacentHTML("beforeend", html);

  displayedAyahs = end;

  const oldButton = $("loadMoreAyahs");

  if (oldButton) oldButton.remove();

  if (displayedAyahs < selectedAyahs.length) {
    const button = document.createElement("button");

    button.id = "loadMoreAyahs";
    button.type = "button";
    button.className = "primary-button";
    button.textContent = "Load more Ayahs";

    button.addEventListener("click", () => {
      renderAyahList(false);
    });

    list.appendChild(button);
  }
}


/* ============================================================
   AYAH BUTTON EVENTS
============================================================ */

document.addEventListener("click", event => {
  const button = event.target.closest("[data-status][data-surah][data-ayah]");

  if (!button) return;

  changeAyahStatus(
    button.dataset.surah,
    button.dataset.ayah,
    button.dataset.status
  );
});


/* ============================================================
   ALL 114 SURAHS
============================================================ */

function getSurahFilterStatus(surah) {
  const memorised = getSurahMemorisedCount(surah.number);

  if (memorised >= surah.numberOfAyahs) {
    return "completed";
  }

  if (memorised > 0) {
    return "started";
  }

  return "not-started";
}


function renderAllSurahs() {
  const list = $("allSurahsList");

  if (!list) return;

  const search = ($("surahSearch")?.value || "")
    .trim()
    .toLowerCase();

  const filtered = surahs.filter(surah => {
    const matchesSearch =
      surah.name.toLowerCase().includes(search) ||
      surah.arabicName.includes(search) ||
      String(surah.number).includes(search);

    const status = getSurahFilterStatus(surah);

    const matchesFilter =
      currentSurahFilter === "all" ||
      currentSurahFilter === status;

    return matchesSearch && matchesFilter;
  });

  if (!filtered.length) {
    list.innerHTML = `
      <div class="empty-state">
        <span>⌕</span>
        <h3>No Surahs found</h3>
        <p>Try another search or filter.</p>
      </div>
    `;

    return;
  }

  list.innerHTML = filtered.map(surah => {
    const memorised = getSurahMemorisedCount(surah.number);
    const status = getSurahFilterStatus(surah);

    const statusLabel = {
      completed: "Completed",
      started: "In progress",
      "not-started": "Not started"
    }[status];

    return `
      <button
        type="button"
        class="surah-tracker-item"
        data-open-surah="${surah.number}">

        <span class="surah-tracker-number">
          ${surah.number}
        </span>

        <span class="surah-tracker-details">
          <strong>${escapeHTML(surah.name)}</strong>
          <span>${memorised} / ${surah.numberOfAyahs} memorised • ${statusLabel}</span>
        </span>

        <span class="surah-tracker-arabic">
          ${escapeHTML(surah.arabicName)}
        </span>

      </button>
    `;
  }).join("");
}


document.addEventListener("click", event => {
  const button = event.target.closest("[data-open-surah]");

  if (!button) return;

  const number = Number(button.dataset.openSurah);

  const select = $("memorisationSurah");

  if (select) select.value = number;

  selectSurah(number);

  scrollToSection("memorisationSection");
});


/* ============================================================
   SURAH FILTERS
============================================================ */

const filterTabs = $("surahFilterTabs");

if (filterTabs) {
  filterTabs.addEventListener("click", event => {
    const button = event.target.closest("[data-filter]");

    if (!button) return;

    currentSurahFilter = button.dataset.filter;

    filterTabs.querySelectorAll(".filter-tab").forEach(tab => {
      tab.classList.toggle("active", tab === button);
    });

    renderAllSurahs();
  });
}


$("surahSearch")?.addEventListener("input", renderAllSurahs);


/* ============================================================
   REVISION CENTRE
============================================================ */

function getRevisionEntries() {
  return Object.entries(hifzData.statuses)
    .filter(([, item]) => item?.status === "revision")
    .map(([key]) => {
      const [surahNumber, ayahNumber] = key.split(":");

      return {
        key,
        surahNumber: Number(surahNumber),
        ayahNumber: Number(ayahNumber),
        surah: getSurah(Number(surahNumber))
      };
    })
    .filter(item => item.surah);
}


function renderRevisionList() {
  const list = $("revisionList");

  if (!list) return;

  const filter = $("revisionFilter")?.value || "all";

  let entries = getRevisionEntries();

  if (filter === "recent") {
    entries = Object.entries(hifzData.statuses)
      .filter(([, item]) => item?.status === "memorised")
      .map(([key]) => {
        const [surahNumber, ayahNumber] = key.split(":");

        return {
          key,
          surahNumber: Number(surahNumber),
          ayahNumber: Number(ayahNumber),
          surah: getSurah(Number(surahNumber))
        };
      })
      .filter(item => item.surah)
      .slice(0, 30);
  }

  if (!entries.length) {
    list.innerHTML = `
      <div class="empty-state">
        <span>۞</span>
        <h3>No revision entries yet</h3>
        <p>Ayahs you mark for revision will appear here.</p>
      </div>
    `;

    setText("revisionDueCount", "0 due");
    return;
  }

  setText("revisionDueCount", `${entries.length} due`);

  list.innerHTML = entries.map(item => `
    <article class="revision-item">

      <h3>
        ${escapeHTML(item.surah.name)}
        • Ayah ${item.ayahNumber}
      </h3>

      <p>
        ${escapeHTML(item.surah.arabicName)}
      </p>

      <div class="ayah-actions">

        <button
          type="button"
          data-status="memorised"
          data-surah="${item.surahNumber}"
          data-ayah="${item.ayahNumber}">
          ✓ Memorised again
        </button>

        <button
          type="button"
          data-status="pending"
          data-surah="${item.surahNumber}"
          data-ayah="${item.ayahNumber}">
          Pending
        </button>

      </div>

    </article>
  `).join("");
}


$("revisionFilter")?.addEventListener("change", renderRevisionList);

$("startRevision")?.addEventListener("click", () => {
  const entries = getRevisionEntries();

  if (!entries.length) {
    showToast("You have no Ayahs marked for revision.");
    return;
  }

  const first = entries[0];

  const select = $("memorisationSurah");

  if (select) select.value = first.surahNumber;

  selectSurah(first.surahNumber).then(() => {
    scrollToSection("memorisationSection");

    setTimeout(() => {
      const ayahCard = [...document.querySelectorAll(".ayah-card")]
        .find(card => {
          return card.querySelector(".ayah-number")?.textContent ===
            String(first.ayahNumber);
        });

      ayahCard?.scrollIntoView({
        behavior: "smooth",
        block: "center"
      });
    }, 300);
  });
});


/* ============================================================
   JUZ TRACKER
============================================================ */

async function loadJuzBoundaries() {
  if (Object.keys(juzBoundaries).length === TOTAL_JUZ) {
    return juzBoundaries;
  }

  if (juzLoading) return null;

  juzLoading = true;

  const grid = $("juzGrid");

  if (grid) {
    grid.innerHTML = `
      <div class="empty-state">
        <span>◈</span>
        <h3>Preparing your Juz tracker</h3>
        <p>Loading the Quran's Juz boundaries. This may take a moment.</p>
      </div>
    `;
  }

  try {
    const results = await Promise.all(
      Array.from({ length: TOTAL_JUZ }, (_, index) =>
        fetchQuran(`/juz/${index + 1}/quran-uthmani`)
      )
    );

    results.forEach((data, index) => {
      juzBoundaries[index + 1] = (data.ayahs || []).map(ayah => ({
        surah: ayah.surah.number,
        ayah: ayah.numberInSurah
      }));
    });

    renderJuzTracker();

    return juzBoundaries;

  } catch (error) {
    console.error("Juz loading error:", error);

    if (grid) {
      grid.innerHTML = `
        <div class="empty-state">
          <span>◈</span>
          <h3>Unable to load Juz information</h3>
          <p>Please check your internet connection and try again.</p>
        </div>
      `;
    }

    showToast("Could not load Juz information.");

    return null;

  } finally {
    juzLoading = false;
  }
}


function getJuzProgress(juzNumber) {
  const ayahs = juzBoundaries[juzNumber];

  if (!ayahs || !ayahs.length) {
    return {
      memorised: 0,
      total: 0,
      percentage: 0,
      completed: false
    };
  }

  const memorised = ayahs.filter(ayah =>
    getAyahStatus(ayah.surah, ayah.ayah) === "memorised"
  ).length;

  const total = ayahs.length;
  const percentage = memorised / total * 100;

  return {
    memorised,
    total,
    percentage,
    completed: memorised === total
  };
}


function renderJuzTracker() {
  const grid = $("juzGrid");

  if (!grid) return;

  if (Object.keys(juzBoundaries).length !== TOTAL_JUZ) {
    return;
  }

  let completed = 0;

  grid.innerHTML = Array.from({ length: TOTAL_JUZ }, (_, index) => {
    const number = index + 1;
    const progress = getJuzProgress(number);

    if (progress.completed) completed++;

    return `
      <div class="juz-card ${progress.completed ? "completed" : ""}">

        <strong>${number}</strong>

        <span>
          ${progress.completed
            ? "✓ Completed"
            : `${progress.percentage.toFixed(0)}%`}
        </span>

        <span>
          ${progress.memorised}/${progress.total} Ayahs
        </span>

      </div>
    `;
  }).join("");

  setText("completedJuz", completed);
  setText("completedJuzCount", completed);

  setWidth("juzProgressBar", completed / TOTAL_JUZ * 100);
}


function updateJuzSummary() {
  if (Object.keys(juzBoundaries).length === TOTAL_JUZ) {
    renderJuzTracker();
  } else {
    setText("completedJuz", "—");
    setText("completedJuzCount", "—");
    setWidth("juzProgressBar", 0);
  }
}


/* ============================================================
   ACTIVITY SUMMARY
============================================================ */

function updateActivitySummary() {
  const newAyahs = getTodayNewAyahs();
  const revisedAyahs = getTodayRevisedAyahs();

  setText("activityNewAyahs", newAyahs);
  setText("activityRevisedAyahs", revisedAyahs);

  renderActivityHistory();
}


function renderActivityHistory() {
  const list = $("hifzActivityHistory");

  if (!list) return;

  const activities = hifzData.activities.slice(0, 30);

  if (!activities.length) {
    list.innerHTML = `
      <div class="empty-state">
        <span>◷</span>
        <h3>Your history will appear here</h3>
        <p>As you memorise and revise, your activity will be recorded.</p>
      </div>
    `;

    return;
  }

  list.innerHTML = activities.map(activity => {
    const surah = getSurah(activity.surahNumber);

    const title = activity.type === "memorised"
      ? "Ayah memorised"
      : "Ayah added to revision";

    const description = `${surah?.name || "Surah"} • Ayah ${activity.ayahNumber}`;

    return `
      <article class="activity-item">

        <span class="activity-item-icon">
          ${activity.type === "memorised" ? "✧" : "↻"}
        </span>

        <div>
          <strong>${title}</strong>
          <p>${escapeHTML(description)}</p>
          <p>${formatDate(activity.date)}</p>
        </div>

      </article>
    `;
  }).join("");
}


/* ============================================================
   DAILY GOAL MODAL
============================================================ */

function openGoalModal() {
  const modal = $("dailyGoalModal");

  if (!modal) {
    showToast("Goal settings are unavailable.");
    return;
  }

  const input = $("dailyGoalInput");

  if (input) {
    input.value = hifzData.dailyGoal || 5;
  }

  const feedback = $("goalModalFeedback");

  if (feedback) feedback.textContent = "";

  modal.hidden = false;
}


function closeGoalModal() {
  hideElement("dailyGoalModal");
}


async function saveDailyGoal() {
  const input = $("dailyGoalInput");
  const feedback = $("goalModalFeedback");

  const goal = Number(input?.value);

  if (!Number.isInteger(goal) || goal < 1 || goal > 100) {
    if (feedback) {
      feedback.textContent = "Enter a whole number between 1 and 100.";
    }

    return;
  }

  hifzData.dailyGoal = goal;

  await saveHifzData();

  updateDailyGoal();

  closeGoalModal();

  showToast("Your daily goal has been updated.");
}


$("editDailyGoal")?.addEventListener("click", openGoalModal);
$("settingsEditGoal")?.addEventListener("click", openGoalModal);
$("saveDailyGoal")?.addEventListener("click", saveDailyGoal);


/* ============================================================
   SETTINGS PANEL
============================================================ */

function openSettings() {
  showElement("hifzSettingsPanel");
}


function closeSettings() {
  hideElement("hifzSettingsPanel");
}


$("hifzSettingsButton")?.addEventListener("click", openSettings);

$("closeHifzSettings")?.addEventListener("click", closeSettings);


$("settingsEditReminder")?.addEventListener("click", () => {
  closeSettings();
  scrollToSection("hifzRemindersSection");
});


/* ============================================================
   REVISION REMINDER PREFERENCE
============================================================ */

function loadReminderPreference() {
  const input = $("revisionReminderTime");

  if (input) {
    input.value = hifzData.reminderTime || "";
  }

  const status = $("reminderStatus");

  if (status) {
    status.textContent = hifzData.reminderTime
      ? `Your preferred reminder time is ${hifzData.reminderTime}.`
      : "No reminder preference saved.";
  }
}


$("saveRevisionReminder")?.addEventListener("click", async () => {
  const input = $("revisionReminderTime");

  if (!input?.value) {
    showToast("Please choose a reminder time.");
    return;
  }

  hifzData.reminderTime = input.value;

  await saveHifzData();

  loadReminderPreference();

  showToast("Reminder preference saved.");
});


/* ============================================================
   CONFIRMATION MODAL
============================================================ */

function openConfirmModal(title, message, callback) {
  const modal = $("hifzConfirmModal");

  if (!modal) return;

  setText("confirmTitle", title);
  setText("confirmMessage", message);

  confirmCallback = callback;

  modal.hidden = false;
}


function closeConfirmModal() {
  hideElement("hifzConfirmModal");
  confirmCallback = null;
}


$("cancelHifzAction")?.addEventListener("click", closeConfirmModal);

$("confirmHifzAction")?.addEventListener("click", async () => {
  if (typeof confirmCallback === "function") {
    await confirmCallback();
  }

  closeConfirmModal();
});


/* ============================================================
   QUICK ACCESS BUTTONS
============================================================ */

$("openMemorisation")?.addEventListener("click", () => {
  scrollToSection("memorisationSection");

  if (!selectedSurah && hifzData.lastSurah) {
    const select = $("memorisationSurah");

    if (select) select.value = hifzData.lastSurah;

    selectSurah(hifzData.lastSurah);
  }
});


$("openRevision")?.addEventListener("click", () => {
  scrollToSection("revisionSection");
  renderRevisionList();
});


$("openSurahTracker")?.addEventListener("click", () => {
  scrollToSection("surahTrackerSection");
  renderAllSurahs();
});


$("openJuzTracker")?.addEventListener("click", () => {
  scrollToSection("juzTrackerSection");

  if (Object.keys(juzBoundaries).length !== TOTAL_JUZ) {
    loadJuzBoundaries();
  } else {
    renderJuzTracker();
  }
});


$("openHifzHistory")?.addEventListener("click", () => {
  scrollToSection("hifzHistorySection");
  renderActivityHistory();
});


/* ============================================================
   SURAH SELECT EVENT
============================================================ */

$("memorisationSurah")?.addEventListener("change", event => {
  selectSurah(event.target.value);
});


/* ============================================================
   RENDER EVERYTHING
============================================================ */

function renderEverything() {
  updateStreak();

  updateDashboard();

  renderAllSurahs();

  renderRevisionList();

  renderActivityHistory();

  loadReminderPreference();

  if (selectedSurah && selectedAyahs.length) {
    updateSurahSummaryDisplay();
    renderAyahList(true);
  }

  if (Object.keys(juzBoundaries).length === TOTAL_JUZ) {
    renderJuzTracker();
  }

  // Restore the last selected Surah.
  if (
    !selectedSurah &&
    hifzData.lastSurah &&
    $("memorisationSurah")
  ) {
    $("memorisationSurah").value = hifzData.lastSurah;

    // Load only when the user opens the workspace.
  }
}


/* ============================================================
   INITIAL DATE DISPLAY
============================================================ */

setText("todayDate", todayLabel().toUpperCase());


/* ============================================================
   CLEANUP
============================================================ */

window.addEventListener("pagehide", () => {
  if (unsubscribeHifz) {
    unsubscribeHifz();
    unsubscribeHifz = null;
  }
});


console.log("IQRANIX Hifz Journey initialised.");
