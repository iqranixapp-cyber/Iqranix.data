
/* =========================================================
   IQRANIX — HIFZ JOURNEY
   Firebase + Quran API + Memorisation Tracker
========================================================= */

import { auth, db } from "./firebase-config.js";

import {
    doc,
    getDoc,
    setDoc,
    onSnapshot,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

/* =========================================================
   CONFIGURATION
========================================================= */

const QURAN_API = "https://api.alquran.cloud/v1";

const HIFZ_COLLECTION = "hifz";
const HIFZ_DOCUMENT = "data";

const DEFAULT_DAILY_GOAL = 3;

let currentUser = null;
let hifzRef = null;
let unsubscribeHifz = null;

let quranSurahs = [];
let juzData = [];
let selectedSurah = null;
let currentSurahData = null;
let currentFilter = "all";
let revisionFilter = "all";

let isSaving = false;
let saveQueue = Promise.resolve();

let hifzData = {
    dailyGoal: DEFAULT_DAILY_GOAL,
    progress: {},
    revision: {},
    dailyActivity: {},
    activityHistory: [],
    reminderTime: "",
    streak: {
        current: 0,
        longest: 0,
        lastActiveDate: ""
    }
};

const $ = (id) => document.getElementById(id);

const todayKey = () => {
    const date = new Date();

    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
};

const escapeHTML = (value) => {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[character]);
};

function showToast(message) {
    const toast = $("hifzToast");

    if (!toast) return;

    toast.textContent = message;
    toast.classList.add("show");

    clearTimeout(showToast.timer);

    showToast.timer = setTimeout(() => {
        toast.classList.remove("show");
    }, 2800);
}

function showLoader(show) {
    const loader = $("hifzLoader");

    if (loader) {
        loader.hidden = !show;
    }
}

/* =========================================================
   FIREBASE AUTHENTICATION
========================================================= */

onAuthStateChanged(auth, async (user) => {

    if (unsubscribeHifz) {
        unsubscribeHifz();
        unsubscribeHifz = null;
    }

    currentUser = user;

    if (!user) {
        showLoader(false);

        if ($("hifzApp")) {
            $("hifzApp").hidden = true;
        }

        if ($("authRequired")) {
            $("authRequired").hidden = false;
        }

        return;
    }

    if ($("authRequired")) {
        $("authRequired").hidden = true;
    }

    if ($("hifzApp")) {
        $("hifzApp").hidden = false;
    }

    showLoader(true);

    try {
        await loadQuranSurahs();
        await loadJuzData();

        hifzRef = doc(
            db,
            "users",
            user.uid,
            HIFZ_COLLECTION,
            HIFZ_DOCUMENT
        );

        await loadHifzData();

        startHifzListener();

        if ($("welcomeName")) {
            await loadWelcomeName(user);
        }

        renderEverything();

        showLoader(false);

    } catch (error) {
        console.error("Hifz initialisation error:", error);

        showLoader(false);

        showToast(
            "Could not load all Hifz information. Check your connection and refresh."
        );
    }
});

/* =========================================================
   LOAD USER NAME
========================================================= */

async function loadWelcomeName(user) {

    let name = user.displayName || "Muslim";

    try {
        const userRef = doc(db, "users", user.uid);
        const userSnapshot = await getDoc(userRef);

        if (userSnapshot.exists()) {
            const profile = userSnapshot.data();

            name =
                profile.name ||
                profile.fullName ||
                profile.username ||
                name;
        }

    } catch (error) {
        console.warn("Could not load profile name:", error);
    }

    $("welcomeName").textContent = `Assalamu Alaikum, ${name}`;
}

/* =========================================================
   LOAD ALL 114 SURAHS
========================================================= */

async function loadQuranSurahs() {

    const response = await fetch(`${QURAN_API}/surah`);

    if (!response.ok) {
        throw new Error("Could not load Surah information.");
    }

    const result = await response.json();

    if (!result.data || result.data.length !== 114) {
        throw new Error("Incomplete Surah information received.");
    }

    quranSurahs = result.data;

    renderSurahSelect();
}

/* =========================================================
   LOAD 30 JUZ
========================================================= */

async function loadJuzData() {

    const requests = [];

    for (let number = 1; number <= 30; number++) {
        requests.push(
            fetch(`${QURAN_API}/juz/${number}/quran-uthmani`)
                .then(response => {
                    if (!response.ok) {
                        throw new Error(`Juz ${number} could not load.`);
                    }

                    return response.json();
                })
                .then(result => ({
                    number,
                    ayahs: result.data?.ayahs || []
                }))
        );
    }

    const results = await Promise.allSettled(requests);

    juzData = results
        .filter(result => result.status === "fulfilled")
        .map(result => result.value);

    if (juzData.length !== 30) {
        console.warn("Some Juz information could not be loaded.");
    }
}

/* =========================================================
   FIRESTORE DATA
========================================================= */

async function loadHifzData() {

    const snapshot = await getDoc(hifzRef);

    if (!snapshot.exists()) {
        await setDoc(hifzRef, {
            ...hifzData,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
        });

        return;
    }

    const saved = snapshot.data();

    hifzData = {
        ...hifzData,
        ...saved,

        progress: saved.progress || {},
        revision: saved.revision || {},
        dailyActivity: saved.dailyActivity || {},
        activityHistory: saved.activityHistory || [],

        streak: {
            current: 0,
            longest: 0,
            lastActiveDate: "",
            ...(saved.streak || {})
        }
    };
}

/* =========================================================
   REAL-TIME FIREBASE SYNC
========================================================= */

function startHifzListener() {

    if (unsubscribeHifz) {
        unsubscribeHifz();
    }

    unsubscribeHifz = onSnapshot(
        hifzRef,
        (snapshot) => {

            if (!snapshot.exists()) return;

            const saved = snapshot.data();

            hifzData = {
                ...hifzData,
                ...saved,
                progress: saved.progress || {},
                revision: saved.revision || {},
                dailyActivity: saved.dailyActivity || {},
                activityHistory: saved.activityHistory || [],
                streak: {
                    ...hifzData.streak,
                    ...(saved.streak || {})
                }
            };

            renderEverything();
        },
        (error) => {
            console.error("Firebase sync error:", error);

            showToast("Cloud synchronisation problem.");
        }
    );
}

/* =========================================================
   SAVE DATA TO FIRESTORE
========================================================= */

function saveHifzData() {

    if (!currentUser || !hifzRef) {
        return Promise.resolve();
    }

    const dataToSave = {
        dailyGoal: hifzData.dailyGoal,
        progress: hifzData.progress,
        revision: hifzData.revision,
        dailyActivity: hifzData.dailyActivity,
        activityHistory: hifzData.activityHistory.slice(0, 100),
        reminderTime: hifzData.reminderTime,
        streak: hifzData.streak,
        updatedAt: serverTimestamp()
    };

    saveQueue = saveQueue
        .catch(() => {})
        .then(async () => {
            isSaving = true;

            try {
                await setDoc(hifzRef, dataToSave, { merge: true });

            } finally {
                isSaving = false;
            }
        });

    return saveQueue;
}

/* =========================================================
   SURAH SELECTOR
========================================================= */

function renderSurahSelect() {

    const select = $("memorisationSurah");

    if (!select) return;

    select.innerHTML =
        `<option value="">Choose a Surah</option>` +
        quranSurahs.map(surah => `
            <option value="${surah.number}">
                ${surah.number}. ${escapeHTML(surah.englishName)}
                (${escapeHTML(surah.name)})
            </option>
        `).join("");
}

/* =========================================================
   SURAH PROGRESS HELPERS
========================================================= */

function getSurahProgress(surahNumber) {

    return hifzData.progress[String(surahNumber)] || {};
}

function getMemorisedCount(surahNumber) {

    const progress = getSurahProgress(surahNumber);

    return Object.values(progress).filter(
        item => item.status === "memorised"
    ).length;
}

function getSurahPercentage(surahNumber) {

    const surah = quranSurahs.find(
        item => item.number === Number(surahNumber)
    );

    if (!surah) return 0;

    const count = getMemorisedCount(surahNumber);

    return Math.round((count / surah.numberOfAyahs) * 100);
}

function getTotalMemorisedAyahs() {

    return Object.values(hifzData.progress)
        .reduce((total, surah) => {

            return total + Object.values(surah).filter(
                ayah => ayah.status === "memorised"
            ).length;

        }, 0);
}

function getCompletedSurahs() {

    return quranSurahs.filter(
        surah => getSurahPercentage(surah.number) === 100
    ).length;
}

function getStartedSurahs() {

    return quranSurahs.filter(
        surah => getMemorisedCount(surah.number) > 0
    ).length;
}

/* =========================================================
   SELECT A SURAH
========================================================= */

$("memorisationSurah")?.addEventListener("change", async (event) => {

    const number = Number(event.target.value);

    if (!number) {
        selectedSurah = null;
        currentSurahData = null;

        renderSelectedSurah();
        return;
    }

    selectedSurah = number;

    await loadSelectedSurah();
});

async function loadSelectedSurah() {

    if (!selectedSurah) return;

    const container = $("selectedSurahInfo");

    if (container) {
        container.innerHTML = `
            <div class="loading-placeholder">
                Loading Surah...
            </div>
        `;
    }

    try {

        const response = await fetch(
            `${QURAN_API}/surah/${selectedSurah}`
        );

        if (!response.ok) {
            throw new Error("Could not load selected Surah.");
        }

        const result = await response.json();

        currentSurahData = result.data;

        renderSelectedSurah();

    } catch (error) {
        console.error(error);

        if (container) {
            container.innerHTML = `
                <div class="empty-state">
                    <p>Could not load this Surah. Please try again.</p>
                </div>
            `;
        }
    }
}

/* =========================================================
   RENDER SELECTED SURAH
========================================================= */

function renderSelectedSurah() {

    const info = $("selectedSurahInfo");
    const list = $("ayahList");

    if (!selectedSurah || !currentSurahData) {

        if (info) {
            info.innerHTML = `
                <div class="surah-placeholder">
                    Select a Surah to view its Ayahs.
                </div>
            `;
        }

        if (list) {
            list.innerHTML = `
                <div class="empty-state">
                    <span class="empty-icon">۞</span>
                    <h3>Your memorisation starts here</h3>
                    <p>Select a Surah above to track your memorised Ayahs.</p>
                </div>
            `;
        }

        return;
    }

    const surah = currentSurahData;

    const count = getMemorisedCount(surah.number);
    const total = surah.numberOfAyahs;
    const percentage = Math.round((count / total) * 100);

    if (info) {
        info.innerHTML = `
            <div class="selected-surah">
                <h3>${escapeHTML(surah.name)}</h3>
                <p>
                    ${escapeHTML(surah.englishName)}
                    · ${escapeHTML(surah.englishNameTranslation)}
                </p>
                <p>
                    ${total} Ayahs ·
                    ${escapeHTML(surah.revelationType)}
                </p>
            </div>
        `;
    }

    if ($("surahMemorisedCount")) {
        $("surahMemorisedCount").textContent = count;
    }

    if ($("surahTotalCount")) {
        $("surahTotalCount").textContent = total;
    }

    if ($("surahPercentage")) {
        $("surahPercentage").textContent = `${percentage}%`;
    }

    if ($("surahProgressBar")) {
        $("surahProgressBar").style.width = `${percentage}%`;
    }

    if ($("ayahTrackerHint")) {
        $("ayahTrackerHint").textContent = `${total} Ayahs`;
    }

    if (list) {
        list.innerHTML = surah.ayahs.map(ayah => {

            const saved = getSurahProgress(surah.number)[
                String(ayah.numberInSurah)
            ] || {};

            const status = saved.status || "pending";

            let statusText = "Not memorised";

            if (status === "memorised") {
                statusText = "Memorised";
            }

            if (status === "revision") {
                statusText = "Needs revision";
            }

            return `
                <div class="ayah-item ${
                    status === "memorised"
                        ? "is-memorised"
                        : status === "revision"
                            ? "is-revision"
                            : ""
                }">

                    <div class="ayah-item-info">
                        <strong>Ayah ${ayah.numberInSurah}</strong>
                        <span>${statusText}</span>
                    </div>

                    <div class="ayah-item-actions">

                        <button
                            type="button"
                            data-ayah-action="memorised"
                            data-surah="${surah.number}"
                            data-ayah="${ayah.numberInSurah}"
                        >
                            ${status === "memorised" ? "Undo" : "Memorised"}
                        </button>

                        <button
                            type="button"
                            data-ayah-action="revision"
                            data-surah="${surah.number}"
                            data-ayah="${ayah.numberInSurah}"
                        >
                            Revise
                        </button>

                    </div>

                </div>
            `;

        }).join("");
    }
}

/* =========================================================
   AYAH STATUS CHANGES
========================================================= */

$("ayahList")?.addEventListener("click", async (event) => {

    const button = event.target.closest("[data-ayah-action]");

    if (!button) return;

    const surahNumber = Number(button.dataset.surah);
    const ayahNumber = Number(button.dataset.ayah);
    const action = button.dataset.ayahAction;

    if (!surahNumber || !ayahNumber) return;

    const key = String(surahNumber);
    const ayahKey = String(ayahNumber);

    if (!hifzData.progress[key]) {
        hifzData.progress[key] = {};
    }

    const previous =
        hifzData.progress[key][ayahKey]?.status || "pending";

    let nextStatus = action;

    if (action === "memorised" && previous === "memorised") {
        nextStatus = "pending";
    }

    if (nextStatus === "memorised") {

        hifzData.progress[key][ayahKey] = {
            status: "memorised",
            updatedAt: new Date().toISOString()
        };

        delete hifzData.revision[`${key}:${ayahKey}`];

        recordDailyActivity("newAyahs", `${key}:${ayahKey}`);

        addActivityHistory(
            `Memorised Ayah ${ayahNumber}`,
            getSurahName(surahNumber)
        );

        updateStreak();

        showToast("Ayah progress updated.");

    } else if (nextStatus === "revision") {

        hifzData.progress[key][ayahKey] = {
            status: "revision",
            updatedAt: new Date().toISOString()
        };

        hifzData.revision[`${key}:${ayahKey}`] = {
            surah: surahNumber,
            ayah: ayahNumber,
            revisedToday: false,
            updatedAt: new Date().toISOString()
        };

        addActivityHistory(
            `Marked Ayah ${ayahNumber} for revision`,
            getSurahName(surahNumber)
        );

        showToast("Added to your revision list.");

    } else {

        delete hifzData.progress[key][ayahKey];
        delete hifzData.revision[`${key}:${ayahKey}`];

        showToast("Ayah status reset.");
    }

    renderEverything();

    await saveHifzData();
});

/* =========================================================
   DAILY ACTIVITY
========================================================= */

function getTodayActivity() {

    const key = todayKey();

    if (!hifzData.dailyActivity[key]) {
        hifzData.dailyActivity[key] = {
            newAyahs: [],
            revisedAyahs: []
        };
    }

    return hifzData.dailyActivity[key];
}

function recordDailyActivity(type, ayahKey) {

    const activity = getTodayActivity();

    if (!activity[type].includes(ayahKey)) {
        activity[type].push(ayahKey);
    }
}

function addActivityHistory(title, detail) {

    hifzData.activityHistory.unshift({
        title,
        detail,
        date: new Date().toISOString()
    });

    hifzData.activityHistory =
        hifzData.activityHistory.slice(0, 100);
}

/* =========================================================
   STREAK
========================================================= */

function updateStreak() {

    const today = todayKey();
    const last = hifzData.streak.lastActiveDate;

    if (last === today) return;

    const yesterdayDate = new Date();
    yesterdayDate.setDate(yesterdayDate.getDate() - 1);

    const yesterday =
        `${yesterdayDate.getFullYear()}-${String(
            yesterdayDate.getMonth() + 1
        ).padStart(2, "0")}-${String(
            yesterdayDate.getDate()
        ).padStart(2, "0")}`;

    if (last === yesterday) {
        hifzData.streak.current += 1;
    } else {
        hifzData.streak.current = 1;
    }

    hifzData.streak.longest = Math.max(
        hifzData.streak.longest,
        hifzData.streak.current
    );

    hifzData.streak.lastActiveDate = today;
}

/* =========================================================
   DAILY GOAL
========================================================= */

function renderDailyGoal() {

    const activity = getTodayActivity();

    const completed = activity.newAyahs.length;
    const target = Number(hifzData.dailyGoal) || DEFAULT_DAILY_GOAL;

    const percentage = Math.min(
        100,
        Math.round((completed / target) * 100)
    );

    if ($("todayDate")) {
        $("todayDate").textContent = new Date().toLocaleDateString(
            undefined,
            {
                weekday: "long",
                day: "numeric",
                month: "long"
            }
        );
    }

    if ($("todayCompleted")) {
        $("todayCompleted").textContent = completed;
    }

    if ($("dailyTarget")) {
        $("dailyTarget").textContent = target;
    }

    if ($("dailyGoalBar")) {
        $("dailyGoalBar").style.width = `${percentage}%`;
    }

    if ($("goalRemaining")) {
        $("goalRemaining").textContent =
            completed >= target
                ? "Daily goal completed. Alhamdulillah!"
                : `${target - completed} Ayahs remaining to reach your goal.`;
    }

    if ($("activityNewAyahs")) {
        $("activityNewAyahs").textContent = completed;
    }

    if ($("activityRevisedAyahs")) {
        $("activityRevisedAyahs").textContent =
            activity.revisedAyahs.length;
    }

    if ($("activityGoalStatus")) {
        $("activityGoalStatus").textContent =
            completed >= target ? "Completed" : "In progress";
    }

    if ($("hifzStreak")) {
        $("hifzStreak").textContent =
            hifzData.streak.current || 0;
    }
}

/* =========================================================
   GOAL EDITOR
========================================================= */

function openModal(id) {
    const modal = $(id);

    if (modal) {
        modal.hidden = false;
    }
}

function closeModal(id) {
    const modal = $(id);

    if (modal) {
        modal.hidden = true;
    }
}

$("editDailyGoal")?.addEventListener("click", openGoalModal);
$("settingsEditGoal")?.addEventListener("click", openGoalModal);

function openGoalModal() {

    if ($("dailyGoalInput")) {
        $("dailyGoalInput").value = hifzData.dailyGoal;
    }

    if ($("goalModalFeedback")) {
        $("goalModalFeedback").textContent = "";
    }

    openModal("dailyGoalModal");
}

document.querySelectorAll("[data-goal]").forEach(button => {

    button.addEventListener("click", () => {

        if ($("dailyGoalInput")) {
            $("dailyGoalInput").value = button.dataset.goal;
        }
    });
});

$("saveDailyGoal")?.addEventListener("click", async () => {

    const input = $("dailyGoalInput");
    const goal = Number(input?.value);

    if (!Number.isInteger(goal) || goal < 1 || goal > 100) {
        if ($("goalModalFeedback")) {
            $("goalModalFeedback").textContent =
                "Choose a target between 1 and 100 Ayahs.";
        }

        return;
    }

    hifzData.dailyGoal = goal;

    renderDailyGoal();

    await saveHifzData();

    if ($("goalModalFeedback")) {
        $("goalModalFeedback").textContent = "Your goal has been saved.";
    }

    showToast("Daily goal saved.");

    setTimeout(() => closeModal("dailyGoalModal"), 700);
});

/* =========================================================
   REVISION TRACKER
========================================================= */

function getRevisionItems() {

    return Object.values(hifzData.revision || {});
}

function renderRevision() {

    const list = $("revisionList");

    if (!list) return;

    const items = getRevisionItems();

    const today = todayKey();

    const revisedToday = getTodayActivity().revisedAyahs;

    if ($("revisionDueCount")) {
        $("revisionDueCount").textContent = items.filter(
            item => !revisedToday.includes(`${item.surah}:${item.ayah}`)
        ).length;
    }

    let filtered = items;

    if (revisionFilter === "due") {
        filtered = items.filter(
            item => !revisedToday.includes(`${item.surah}:${item.ayah}`)
        );
    }

    if (revisionFilter === "completed") {
        filtered = items.filter(
            item => revisedToday.includes(`${item.surah}:${item.ayah}`)
        );
    }

    if (!filtered.length) {
        list.innerHTML = `
            <div class="empty-state">
                <span class="empty-icon">✦</span>
                <h3>No revision items here</h3>
                <p>Your revision list will update as you mark Ayahs for revision.</p>
            </div>
        `;

        return;
    }

    list.innerHTML = filtered.map(item => {

        const key = `${item.surah}:${item.ayah}`;
        const done = revisedToday.includes(key);

        return `
            <div class="revision-item">

                <div>
                    <strong>${escapeHTML(getSurahName(item.surah))}</strong>
                    <span>Ayah ${item.ayah} · ${done ? "Revised today" : "Awaiting revision"}</span>
                </div>

                <button
                    type="button"
                    class="secondary-action"
                    data-revise="${key}"
                >
                    ${done ? "Revised" : "Mark revised"}
                </button>

            </div>
        `;

    }).join("");
}

$("revisionFilter")?.addEventListener("change", event => {
    revisionFilter = event.target.value;
    renderRevision();
});

$("revisionList")?.addEventListener("click", async event => {

    const button = event.target.closest("[data-revise]");

    if (!button) return;

    const [surah, ayah] = button.dataset.revise.split(":");

    const key = `${surah}:${ayah}`;

    const activity = getTodayActivity();

    if (!activity.revisedAyahs.includes(key)) {
        activity.revisedAyahs.push(key);
    }

    addActivityHistory(
        `Revised Ayah ${ayah}`,
        getSurahName(surah)
    );

    updateStreak();

    renderEverything();

    await saveHifzData();

    showToast("Revision recorded.");
});

$("startRevision")?.addEventListener("click", () => {

    const first = getRevisionItems().find(item => {
        return !getTodayActivity().revisedAyahs.includes(
            `${item.surah}:${item.ayah}`
        );
    });

    if (!first) {
        showToast("No pending revision items.");
        return;
    }

    selectedSurah = Number(first.surah);

    if ($("memorisationSurah")) {
        $("memorisationSurah").value = String(first.surah);
    }

    loadSelectedSurah();

    $("memorisationSection")?.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });
});

/* =========================================================
   ALL SURAHS TRACKER
========================================================= */

function renderAllSurahs() {

    const list = $("allSurahsList");

    if (!list) return;

    const search = ($("surahSearch")?.value || "")
        .trim()
        .toLowerCase();

    const filtered = quranSurahs.filter(surah => {

        const count = getMemorisedCount(surah.number);
        const percentage = getSurahPercentage(surah.number);

        const started = count > 0;
        const completed = percentage === 100;

        const matchesSearch =
            String(surah.number).includes(search) ||
            surah.englishName.toLowerCase().includes(search) ||
            surah.name.includes(search);

        let matchesFilter = true;

        if (currentFilter === "started") {
            matchesFilter = started && !completed;
        }

        if (currentFilter === "completed") {
            matchesFilter = completed;
        }

        if (currentFilter === "not-started") {
            matchesFilter = !started;
        }

        return matchesSearch && matchesFilter;
    });

    if (!filtered.length) {
        list.innerHTML = `
            <div class="empty-state">
                <p>No Surahs match your search.</p>
            </div>
        `;

        return;
    }

    list.innerHTML = filtered.map(surah => {

        const count = getMemorisedCount(surah.number);
        const percentage = getSurahPercentage(surah.number);

        return `
            <div class="surah-row">

                <div class="surah-number">
                    ${surah.number}
                </div>

                <div class="surah-row-info">
                    <strong>${escapeHTML(surah.englishName)}</strong>
                    <span>
                        ${escapeHTML(surah.name)}
                        · ${count}/${surah.numberOfAyahs} Ayahs
                    </span>
                </div>

                <div class="surah-row-progress">
                    <strong>${percentage}%</strong>
                    <div class="progress-track">
                        <div
                            class="progress-fill"
                            style="width:${percentage}%"
                        ></div>
                    </div>
                </div>

                <button
                    type="button"
                    data-open-surah="${surah.number}"
                >
                    Open
                </button>

            </div>
        `;

    }).join("");

    if ($("allSurahsCompleted")) {
        $("allSurahsCompleted").textContent = getCompletedSurahs();
    }

    if ($("allSurahsStarted")) {
        $("allSurahsStarted").textContent = getStartedSurahs();
    }
}

$("surahSearch")?.addEventListener("input", renderAllSurahs);

$("surahFilterTabs")?.addEventListener("click", event => {

    const button = event.target.closest("[data-filter]");

    if (!button) return;

    currentFilter = button.dataset.filter;

    document.querySelectorAll("#surahFilterTabs button")
        .forEach(item => item.classList.remove("active"));

    button.classList.add("active");

    renderAllSurahs();
});

$("allSurahsList")?.addEventListener("click", event => {

    const button = event.target.closest("[data-open-surah]");

    if (!button) return;

    selectedSurah = Number(button.dataset.openSurah);

    if ($("memorisationSurah")) {
        $("memorisationSurah").value = String(selectedSurah);
    }

    loadSelectedSurah();

    $("memorisationSection")?.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });
});

/* =========================================================
   JUZ TRACKER
========================================================= */

function isJuzCompleted(juz) {

    if (!juz.ayahs.length) return false;

    return juz.ayahs.every(ayah => {

        const surahNumber = String(ayah.surah.number);
        const ayahNumber = String(ayah.numberInSurah);

        return (
            hifzData.progress[surahNumber]?.[ayahNumber]?.status ===
            "memorised"
        );
    });
}

function getCompletedJuz() {

    return juzData.filter(isJuzCompleted).length;
}

function renderJuz() {

    const grid = $("juzGrid");

    if (!grid) return;

    const completed = getCompletedJuz();

    if ($("completedJuzCount")) {
        $("completedJuzCount").textContent = completed;
    }

    if ($("completedJuz")) {
        $("completedJuz").textContent = completed;
    }

    if ($("juzProgressBar")) {
        $("juzProgressBar").style.width =
            `${(completed / 30) * 100}%`;
    }

    if (!juzData.length) {
        grid.innerHTML = `
            <div class="loading-placeholder">
                Juz information is currently unavailable.
            </div>
        `;

        return;
    }

    grid.innerHTML = juzData.map(juz => {

        const done = isJuzCompleted(juz);

        const memorisedCount = juz.ayahs.filter(ayah => {

            const surahNumber = String(ayah.surah.number);
            const ayahNumber = String(ayah.numberInSurah);

            return hifzData.progress[surahNumber]?.[ayahNumber]?.status ===
                "memorised";

        }).length;

        const percentage = juz.ayahs.length
            ? Math.round((memorisedCount / juz.ayahs.length) * 100)
            : 0;

        return `
            <div class="juz-item ${done ? "completed" : ""}">
                <strong>${juz.number}</strong>
                <span>Juz ${juz.number}</span>
                <span>${percentage}%</span>
            </div>
        `;

    }).join("");
}

/* =========================================================
   REMINDER SETTINGS
========================================================= */

function renderReminder() {

    if ($("revisionReminderTime")) {
        $("revisionReminderTime").value =
            hifzData.reminderTime || "";
    }
}

$("saveRevisionReminder")?.addEventListener("click", async () => {

    const time = $("revisionReminderTime")?.value || "";

    hifzData.reminderTime = time;

    await saveHifzData();

    if ($("reminderStatus")) {
        $("reminderStatus").textContent = time
            ? `Your preferred revision reminder is set for ${time}.`
            : "No reminder time selected.";
    }

    showToast("Reminder preference saved.");
});

$("settingsEditReminder")?.addEventListener("click", () => {

    closeHifzSettings();

    $("hifzRemindersSection")?.scrollIntoView({
        behavior: "smooth"
    });
});

/* =========================================================
   RECENT ACTIVITY
========================================================= */

function renderActivityHistory() {

    const container = $("hifzActivityHistory");

    if (!container) return;

    const history = hifzData.activityHistory || [];

    if (!history.length) {
        container.innerHTML = `
            <div class="empty-state compact-empty">
                <p>Your memorisation and revision activity will appear here.</p>
            </div>
        `;

        return;
    }

    container.innerHTML = history.slice(0, 15).map(item => {

        const date = new Date(item.date);

        return `
            <div class="history-item">

                <div class="section-icon">۞</div>

                <div>
                    <strong>${escapeHTML(item.title)}</strong>
                    <span>
                        ${escapeHTML(item.detail)}
                        · ${date.toLocaleDateString()}
                    </span>
                </div>

            </div>
        `;

    }).join("");
}

/* =========================================================
   MAIN DASHBOARD
========================================================= */

function renderOverview() {

    const totalMemorised = getTotalMemorisedAyahs();
    const completedSurahs = getCompletedSurahs();
    const completedJuz = getCompletedJuz();

    const totalAyahs = quranSurahs.reduce(
        (total, surah) => total + surah.numberOfAyahs,
        0
    );

    const percentage = totalAyahs
        ? Math.round((totalMemorised / totalAyahs) * 100)
        : 0;

    if ($("memorisedAyahs")) {
        $("memorisedAyahs").textContent = totalMemorised;
    }

    if ($("completedSurahs")) {
        $("completedSurahs").textContent = completedSurahs;
    }

    if ($("completedJuz")) {
        $("completedJuz").textContent = completedJuz;
    }

    if ($("overallProgress")) {
        $("overallProgress").textContent = `${percentage}%`;
    }

    if ($("overallProgressBar")) {
        $("overallProgressBar").style.width = `${percentage}%`;
    }

    if ($("progressCaption")) {
        $("progressCaption").textContent =
            `${totalMemorised.toLocaleString()} of ${totalAyahs.toLocaleString()} Ayahs memorised`;
    }
}

function renderEverything() {

    renderOverview();
    renderDailyGoal();
    renderSelectedSurah();
    renderRevision();
    renderAllSurahs();
    renderJuz();
    renderReminder();
    renderActivityHistory();
}

/* =========================================================
   SETTINGS PANEL
========================================================= */

$("hifzSettingsButton")?.addEventListener("click", () => {

    const panel = $("hifzSettingsPanel");

    if (panel) {
        panel.hidden = false;
    }
});

$("closeHifzSettings")?.addEventListener("click", closeHifzSettings);

function closeHifzSettings() {

    const panel = $("hifzSettingsPanel");

    if (panel) {
        panel.hidden = true;
    }
}

/* =========================================================
   MODAL CLOSE BUTTONS
========================================================= */

document.querySelectorAll("[data-close-modal]").forEach(element => {

    element.addEventListener("click", () => {
        closeModal(element.dataset.closeModal);
    });
});

/* =========================================================
   QUICK NAVIGATION
========================================================= */

function scrollToSection(id) {

    const section = $(id);

    if (!section) return;

    section.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });
}

$("openMemorisation")?.addEventListener("click", () => {
    scrollToSection("memorisationSection");
});

$("openRevision")?.addEventListener("click", () => {
    scrollToSection("revisionSection");
});

$("openSurahTracker")?.addEventListener("click", () => {
    scrollToSection("surahTrackerSection");
});

$("openJuzTracker")?.addEventListener("click", () => {
    scrollToSection("juzTrackerSection");
});

/* =========================================================
   CLOUD STATUS
========================================================= */

function renderCloudStatus() {

    if ($("cloudSyncStatus")) {
        $("cloudSyncStatus").textContent =
            currentUser
                ? "Signed in. Your Hifz data is stored in Firebase."
                : "Sign in to synchronise your progress.";
    }

    if ($("cloudSyncIndicator")) {
        $("cloudSyncIndicator").style.color =
            currentUser ? "#75b99a" : "#d98585";
    }
}

/* =========================================================
   FINAL INITIALISATION
========================================================= */

const originalRenderEverything = renderEverything;

renderEverything = function () {
    originalRenderEverything();
    renderCloudStatus();
};

console.log("IQRANIX Hifz Journey loaded.");
