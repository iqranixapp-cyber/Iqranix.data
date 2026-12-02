
/* ============================================================
   IQRANIX — HOMEPAGE JAVASCRIPT
   Location-based prayer times + live circular countdown
============================================================ */

import { auth, db } from "./firebase-config.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    doc,
    getDoc
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


/* ============================================================
   1. ELEMENTS
============================================================ */

const $ = id => document.getElementById(id);

const elements = {
    welcomeName: $("welcome-name"),
    menuUserName: $("menu-user-name"),

    currentDate: $("current-date"),
    hijriDate: $("hijri-date"),

    nextPrayer: $("next-prayer"),
    nextPrayerTime: $("next-prayer-time"),
    countdown: $("prayer-countdown"),
    prayerCircle: $("prayer-circle"),
    worshipNextPrayer: $("worship-next-prayer"),

    dhikrCount: $("dhikr-count"),
    goalProgress: $("goal-progress"),
    streakCount: $("streak-count"),

    locationStatus: $("location-status"),
    locationRetry: $("location-retry"),

    menu: $("side-menu"),
    menuBackdrop: $("menu-backdrop"),
    menuOpen: $("menu-open"),
    menuClose: $("menu-close"),
    themeToggle: $("theme-toggle")
};


/* ============================================================
   2. GENERAL HELPERS
============================================================ */

function setText(element, value) {
    if (element) element.textContent = value;
}

function readNumber(keys, fallback = 0) {
    for (const key of keys) {
        try {
            const value = localStorage.getItem(key);

            if (value !== null && value !== "") {
                const number = Number(value);

                if (Number.isFinite(number)) {
                    return number;
                }
            }
        } catch {}
    }

    return fallback;
}

function readStored(keys) {
    for (const key of keys) {
        try {
            const value = localStorage.getItem(key);

            if (value) return value;
        } catch {}
    }

    return null;
}


/* ============================================================
   3. SIDE MENU
============================================================ */

function openMenu() {
    elements.menu?.classList.add("active");
    elements.menuBackdrop?.classList.add("active");

    elements.menu?.setAttribute("aria-hidden", "false");
}

function closeMenu() {
    elements.menu?.classList.remove("active");
    elements.menuBackdrop?.classList.remove("active");

    elements.menu?.setAttribute("aria-hidden", "true");
}

elements.menuOpen?.addEventListener("click", openMenu);
elements.menuClose?.addEventListener("click", closeMenu);
elements.menuBackdrop?.addEventListener("click", closeMenu);

document.addEventListener("keydown", event => {
    if (event.key === "Escape") closeMenu();
});


/* ============================================================
   4. FIREBASE PROFILE
============================================================ */

async function loadProfile(user) {
    if (!user) {
        setText(elements.welcomeName, "Friend");
        setText(elements.menuUserName, "Assalamu Alaikum");
        return;
    }

    let profile = {};

    try {
        const snapshot = await getDoc(
            doc(db, "users", user.uid)
        );

        if (snapshot.exists()) {
            profile = snapshot.data();
        }
    } catch (error) {
        console.warn("Homepage profile could not be loaded:", error);
    }

    const name =
        profile.name ||
        profile.displayName ||
        profile.fullName ||
        profile.username ||
        user.displayName ||
        user.email?.split("@")[0] ||
        "Friend";

    setText(elements.welcomeName, name);
    setText(elements.menuUserName, name);
}

onAuthStateChanged(auth, loadProfile);


/* ============================================================
   5. DATE DISPLAY
============================================================ */

function updateGregorianDate() {
    const now = new Date();

    setText(
        elements.currentDate,
        new Intl.DateTimeFormat("en-GB", {
            weekday: "short",
            day: "numeric",
            month: "long",
            year: "numeric"
        }).format(now)
    );
}

function updateHijriFallback() {
    try {
        const hijri = new Intl.DateTimeFormat(
            "en-TN-u-ca-islamic-umalqura",
            {
                day: "numeric",
                month: "long",
                year: "numeric"
            }
        ).format(new Date());

        setText(elements.hijriDate, hijri + " AH");
    } catch {
        setText(elements.hijriDate, "Hijri date unavailable");
    }
}


/* ============================================================
   6. LOCATION AND PRAYER DATA
============================================================ */

const CALCULATION_METHOD = 3;
// AlAdhan method 3 = Muslim World League.

let userCoordinates = null;
let prayerSchedule = null;
let prayerTimer = null;
let lastScheduleDate = null;
let locationRequestRunning = false;


function setLocationMessage(message, showRetry = false) {
    if (elements.locationStatus) {
        elements.locationStatus.innerHTML =
            `<i class="fa-solid fa-location-dot"></i><span></span>`;

        elements.locationStatus.querySelector("span").textContent = message;
    }

    if (elements.locationRetry) {
        elements.locationRetry.hidden = !showRetry;
    }
}


function getLocalDateKey() {
    const now = new Date();

    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
}


function getCurrentTimestamp() {
    return Math.floor(Date.now() / 1000);
}


function getLocation() {
    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
            reject(new Error("Your browser does not support location."));
            return;
        }

        navigator.geolocation.getCurrentPosition(
            position => {
                resolve({
                    latitude: position.coords.latitude,
                    longitude: position.coords.longitude
                });
            },

            error => {
                let message = "Unable to access your location.";

                if (error.code === 1) {
                    message = "Location permission was denied. Allow location access in Chrome.";
                } else if (error.code === 2) {
                    message = "Your location could not be determined.";
                } else if (error.code === 3) {
                    message = "Location request timed out. Please try again.";
                }

                reject(new Error(message));
            },

            {
                enableHighAccuracy: false,
                timeout: 15000,
                maximumAge: 300000
            }
        );
    });
}


/* ============================================================
   7. FETCH PRAYER TIMES FROM ALADHAN
============================================================ */

async function fetchPrayerTimes(coordinates) {
    const url = new URL(
        `https://api.aladhan.com/v1/timings/${getCurrentTimestamp()}`
    );

    url.searchParams.set("latitude", coordinates.latitude);
    url.searchParams.set("longitude", coordinates.longitude);
    url.searchParams.set("method", CALCULATION_METHOD);

    const response = await fetch(url.toString(), {
        cache: "no-store"
    });

    if (!response.ok) {
        throw new Error("Prayer-time service could not be reached.");
    }

    const result = await response.json();

    if (result.code !== 200 || !result.data?.timings) {
        throw new Error("Prayer times were not returned.");
    }

    return result.data;
}


function updateHijriFromAPI(data) {
    const hijri = data?.date?.hijri;

    if (!hijri) {
        updateHijriFallback();
        return;
    }

    const formatted =
        `${hijri.day} ${hijri.month.en} ${hijri.year} AH`;

    setText(elements.hijriDate, formatted);
}


async function loadPrayerSchedule() {
    if (!userCoordinates) return;

    try {
        setLocationMessage("Updating prayer times...");

        const data = await fetchPrayerTimes(userCoordinates);

        prayerSchedule = data.timings;
        lastScheduleDate = getLocalDateKey();

        updateHijriFromAPI(data);
        updatePrayerCountdown();

        const timezone = data.meta?.timezone;

        setLocationMessage(
            timezone
                ? `Prayer times for your location · ${timezone}`
                : "Prayer times updated for your location"
        );

    } catch (error) {
        console.error("Prayer schedule error:", error);

        setLocationMessage(
            "Could not load prayer times. Check your connection and retry.",
            true
        );

        showPrayerUnavailable();
    }
}


/* ============================================================
   8. PRAYER TIME PARSING
============================================================ */

const PRAYER_NAMES = [
    "Fajr",
    "Dhuhr",
    "Asr",
    "Maghrib",
    "Isha"
];


function parsePrayerTime(value) {
    if (!value) return null;

    const match = String(value).match(
        /(\d{1,2}):(\d{2})(?:\s*([APap][Mm]))?/
    );

    if (!match) return null;

    let hours = Number(match[1]);
    const minutes = Number(match[2]);
    const period = match[3]?.toUpperCase();

    if (minutes > 59 || hours > 23) return null;

    if (period === "PM" && hours < 12) hours += 12;
    if (period === "AM" && hours === 12) hours = 0;

    if (hours > 23) return null;

    return { hours, minutes };
}


function makePrayerDate(time, offset = 0) {
    const date = new Date();

    date.setDate(date.getDate() + offset);
    date.setHours(time.hours, time.minutes, 0, 0);

    return date;
}


function getPrayerWindow() {
    if (!prayerSchedule) return null;

    const today = [];

    for (const name of PRAYER_NAMES) {
        const parsed = parsePrayerTime(prayerSchedule[name]);

        if (!parsed) return null;

        today.push({
            name,
            date: makePrayerDate(parsed)
        });
    }

    const now = new Date();

    const nextIndex = today.findIndex(
        prayer => prayer.date.getTime() > now.getTime()
    );

    if (nextIndex === -1) {
        const fajrTime = parsePrayerTime(prayerSchedule.Fajr);

        return {
            previous: today[4],
            next: {
                name: "Fajr",
                date: makePrayerDate(fajrTime, 1)
            }
        };
    }

    if (nextIndex === 0) {
        const yesterdayIsha = parsePrayerTime(prayerSchedule.Isha);

        return {
            previous: {
                name: "Isha",
                date: makePrayerDate(yesterdayIsha, -1)
            },
            next: today[0]
        };
    }

    return {
        previous: today[nextIndex - 1],
        next: today[nextIndex]
    };
}


/* ============================================================
   9. LIVE COUNTDOWN AND CIRCULAR PROGRESS
============================================================ */

function formatPrayerTime(date) {
    return new Intl.DateTimeFormat("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true
    }).format(date);
}


function showPrayerUnavailable() {
    setText(elements.nextPrayer, "Unavailable");
    setText(elements.nextPrayerTime, "Schedule not loaded");
    setText(elements.countdown, "--:--:--");
    setText(elements.worshipNextPrayer, "--");

    elements.prayerCircle?.style.setProperty(
        "--prayer-progress",
        "0%"
    );
}


function updatePrayerCountdown() {
    const windowData = getPrayerWindow();

    if (!windowData) {
        showPrayerUnavailable();
        return;
    }

    const now = Date.now();

    const start = windowData.previous.date.getTime();
    const end = windowData.next.date.getTime();

    const totalDuration = end - start;
    const elapsed = now - start;

    const progress = Math.max(
        0,
        Math.min(100, (elapsed / totalDuration) * 100)
    );

    elements.prayerCircle?.style.setProperty(
        "--prayer-progress",
        `${progress}%`
    );

    const remaining = Math.max(0, end - now);
    const secondsRemaining = Math.floor(remaining / 1000);

    const hours = Math.floor(secondsRemaining / 3600);
    const minutes = Math.floor((secondsRemaining % 3600) / 60);
    const seconds = secondsRemaining % 60;

    const countdown = [
        String(hours).padStart(2, "0"),
        String(minutes).padStart(2, "0"),
        String(seconds).padStart(2, "0")
    ].join(":");

    setText(elements.nextPrayer, windowData.next.name);
    setText(elements.nextPrayerTime, formatPrayerTime(windowData.next.date));
    setText(elements.countdown, countdown);
    setText(elements.worshipNextPrayer, windowData.next.name);
}


function startPrayerCountdown() {
    if (prayerTimer) {
        clearInterval(prayerTimer);
    }

    updatePrayerCountdown();

    prayerTimer = setInterval(() => {
        updatePrayerCountdown();

        /*
           Check for a new local day.
           If the date changes, fetch the new schedule.
        */

        if (
            userCoordinates &&
            lastScheduleDate !== getLocalDateKey()
        ) {
            loadPrayerSchedule();
        }

    }, 1000);
}


/* ============================================================
   10. REQUEST LOCATION AND INITIALISE PRAYER TIMES
============================================================ */

async function initialiseLocationPrayerTimes() {
    if (locationRequestRunning) return;

    locationRequestRunning = true;

    setLocationMessage("Requesting your location...");

    try {
        userCoordinates = await getLocation();

        await loadPrayerSchedule();

    } catch (error) {
        console.warn("Location unavailable:", error);

        setLocationMessage(error.message, true);

        showPrayerUnavailable();

    } finally {
        locationRequestRunning = false;
    }
}


elements.locationRetry?.addEventListener("click", () => {
    initialiseLocationPrayerTimes();
});


/* ============================================================
   11. DHIKR, GOALS AND STREAK
============================================================ */

function updateDhikrCount() {
    const count = readNumber([
        "iqranixDhikrCount",
        "dailyDhikrCount",
        "dhikrCount",
        "tasbihCount",
        "iqranixTasbihCount"
    ]);

    setText(elements.dhikrCount, Math.max(0, count));
}


function updateGoalProgress() {
    const direct = readStored([
        "iqranixGoalProgress",
        "dailyGoalProgress",
        "goalProgress"
    ]);

    if (direct !== null && Number.isFinite(Number(direct))) {
        const percentage = Math.max(
            0,
            Math.min(100, Math.round(Number(direct)))
        );

        setText(elements.goalProgress, percentage + "%");
        return;
    }

    const completed = readNumber([
        "iqranixCompletedGoals",
        "completedGoals",
        "dailyGoalsCompleted"
    ]);

    const total = readNumber([
        "iqranixTotalGoals",
        "totalGoals",
        "dailyGoalsTotal"
    ]);

    const percentage = total > 0
        ? Math.round((completed / total) * 100)
        : 0;

    setText(
        elements.goalProgress,
        Math.max(0, Math.min(100, percentage)) + "%"
    );
}


function updateStreak() {
    const streak = readNumber([
        "iqranixStreak",
        "iqranixDailyStreak",
        "dailyStreak",
        "streakCount",
        "currentStreak"
    ]);

    setText(elements.streakCount, Math.max(0, streak));
}


/* ============================================================
   12. THEME BUTTON
============================================================ */

elements.themeToggle?.addEventListener("click", () => {
    document.body.classList.toggle("light-mode");

    const icon = elements.themeToggle.querySelector("i");

    if (icon) {
        icon.classList.toggle("fa-moon");
        icon.classList.toggle("fa-sun");
    }
});


/* ============================================================
   13. REFRESH EVENTS
============================================================ */

function refreshHomepage() {
    updateGregorianDate();
    updateDhikrCount();
    updateGoalProgress();
    updateStreak();
    updatePrayerCountdown();
}


window.addEventListener("storage", refreshHomepage);

document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
        refreshHomepage();

        if (
            userCoordinates &&
            lastScheduleDate !== getLocalDateKey()
        ) {
            loadPrayerSchedule();
        }
    }
});


window.addEventListener("iqranix:prayer-times-updated", event => {
    const timings =
        event.detail?.times ||
        event.detail?.timings ||
        event.detail;

    if (timings) {
        prayerSchedule = timings;
        updatePrayerCountdown();
    }
});


window.addEventListener("iqranix:scheduler-updated", () => {
    updatePrayerCountdown();
});


/* ============================================================
   14. PUBLIC HOMEPAGE API
============================================================ */

window.IqranixHome = {
    refresh: refreshHomepage,

    updatePrayerCountdown,

    loadPrayerSchedule,

    requestLocation: initialiseLocationPrayerTimes,

    getPrayerSchedule: () => prayerSchedule,

    getCoordinates: () => userCoordinates
};


/* ============================================================
   15. START HOMEPAGE
============================================================ */

function initialiseHomepage() {
    updateGregorianDate();
    updateHijriFallback();

    updateDhikrCount();
    updateGoalProgress();
    updateStreak();

    showPrayerUnavailable();

    startPrayerCountdown();

    initialiseLocationPrayerTimes();
}

initialiseHomepage();
