
/* ============================================================
   IQRANIX — HOMEPAGE JAVASCRIPT
   File: home.js

   Features:
   • Side navigation menu
   • Firebase user greeting
   • Gregorian date
   • Hijri date
   • Next prayer countdown
   • Dhikr counter display
   • Daily goal progress
   • Worship streak
   • Prayer schedule update listeners

   Firebase authentication is READ ONLY here.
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

const elements = {
    welcomeName: document.getElementById("welcome-name"),

    currentDate: document.getElementById("current-date"),
    hijriDate: document.getElementById("hijri-date"),

    nextPrayer: document.getElementById("next-prayer"),
    nextPrayerTime: document.getElementById("next-prayer-time"),
    countdown: document.getElementById("prayer-countdown"),
    worshipNextPrayer: document.getElementById("worship-next-prayer"),

    dhikrCount: document.getElementById("dhikr-count"),
    goalProgress: document.getElementById("goal-progress"),
    streakCount: document.getElementById("streak-count"),

    menu: document.querySelector(".home-menu"),
    backdrop: document.querySelector(".menu-backdrop"),

    menuOpen: document.querySelector("[data-menu-open]"),
    menuClose: document.querySelector("[data-menu-close]")
};


/* ============================================================
   2. GENERAL HELPERS
============================================================ */

function safeJSON(value) {
    if (!value) return null;

    try {
        return JSON.parse(value);
    } catch {
        return null;
    }
}


function getStoredValue(keys) {
    for (const key of keys) {
        try {
            const value = localStorage.getItem(key);

            if (value !== null && value !== "") {
                return value;
            }
        } catch (error) {
            console.warn("Could not read local storage:", key);
        }
    }

    return null;
}


function getStoredNumber(keys, fallback = 0) {
    const value = getStoredValue(keys);

    if (value === null) return fallback;

    const parsed = Number(value);

    return Number.isFinite(parsed) ? parsed : fallback;
}


function setText(element, value) {
    if (element) {
        element.textContent = value;
    }
}


/* ============================================================
   3. SIDE MENU
============================================================ */

function openMenu() {
    if (!elements.menu || !elements.backdrop) return;

    elements.menu.classList.add("active");
    elements.backdrop.classList.add("active");

    elements.menu.setAttribute("aria-hidden", "false");

    document.body.classList.add("menu-open");
}


function closeMenu() {
    if (!elements.menu || !elements.backdrop) return;

    elements.menu.classList.remove("active");
    elements.backdrop.classList.remove("active");

    elements.menu.setAttribute("aria-hidden", "true");

    document.body.classList.remove("menu-open");
}


elements.menuOpen?.addEventListener("click", openMenu);
elements.menuClose?.addEventListener("click", closeMenu);
elements.backdrop?.addEventListener("click", closeMenu);


document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
        closeMenu();
    }
});


/* ============================================================
   4. GREETING AND FIREBASE PROFILE
============================================================ */

function getGreetingName(user, profile = {}) {
    const possibleNames = [
        profile.name,
        profile.displayName,
        profile.fullName,
        profile.username,
        user?.displayName,
        user?.email?.split("@")[0]
    ];

    for (const name of possibleNames) {
        if (typeof name === "string" && name.trim()) {
            return name.trim();
        }
    }

    return "Friend";
}


async function loadUserGreeting(user) {
    if (!elements.welcomeName) return;

    if (!user) {
        setText(elements.welcomeName, "Friend");
        return;
    }

    let profile = {};

    try {
        const profileRef = doc(db, "users", user.uid);
        const profileSnapshot = await getDoc(profileRef);

        if (profileSnapshot.exists()) {
            profile = profileSnapshot.data();
        }
    } catch (error) {
        console.warn("Could not load homepage profile:", error);
    }

    setText(
        elements.welcomeName,
        getGreetingName(user, profile)
    );
}


onAuthStateChanged(auth, user => {
    loadUserGreeting(user);
});


/* ============================================================
   5. GREGORIAN DATE
============================================================ */

function updateGregorianDate() {
    if (!elements.currentDate) return;

    const now = new Date();

    const formatted = new Intl.DateTimeFormat("en-GB", {
        weekday: "short",
        day: "numeric",
        month: "long",
        year: "numeric"
    }).format(now);

    setText(elements.currentDate, formatted);
}


/* ============================================================
   6. HIJRI DATE
============================================================ */

function updateHijriDateFallback() {
    if (!elements.hijriDate) return;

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

    } catch (error) {
        setText(elements.hijriDate, "Hijri date unavailable");
    }
}


async function updateHijriDate() {
    if (!elements.hijriDate) return;

    const now = new Date();

    const day = now.getDate();
    const month = now.getMonth() + 1;
    const year = now.getFullYear();

    updateHijriDateFallback();

    try {
        const url =
            `https://api.aladhan.com/v1/gToH/${day}-${month}-${year}`;

        const response = await fetch(url);

        if (!response.ok) {
            throw new Error("Hijri date request failed");
        }

        const result = await response.json();

        const hijri = result?.data?.hijri;

        if (!hijri) return;

        const formatted =
            `${hijri.day} ${hijri.month.en} ${hijri.year} AH`;

        setText(elements.hijriDate, formatted);

        try {
            localStorage.setItem("iqranixHijriDate", formatted);
        } catch {}

    } catch (error) {
        console.warn("Using local Hijri date fallback:", error);
    }
}


/* ============================================================
   7. PRAYER SCHEDULE
============================================================ */

const PRAYERS = [
    { name: "Fajr", key: "Fajr" },
    { name: "Dhuhr", key: "Dhuhr" },
    { name: "Asr", key: "Asr" },
    { name: "Maghrib", key: "Maghrib" },
    { name: "Isha", key: "Isha" }
];


function getPrayerSchedule() {
    /*
       Read the schedule supplied by the existing
       IQRANIX prayer system first.
    */

    if (window.iqranixPrayerTimes) {
        return window.iqranixPrayerTimes;
    }

    if (window.iqranixPrayerData?.times) {
        return window.iqranixPrayerData.times;
    }

    if (window.iqranixPrayerData?.data?.timings) {
        return window.iqranixPrayerData.data.timings;
    }

    /*
       Local storage fallback.
    */

    const stored = getStoredValue([
        "iqranixPrayerSchedule",
        "iqranixPrayerTimes",
        "prayerSchedule"
    ]);

    if (stored) {
        const parsed = safeJSON(stored);

        if (parsed) {
            return parsed;
        }
    }

    return null;
}


function extractPrayerTimes(schedule) {
    if (!schedule) return null;

    /*
       Support common schedule structures.
    */

    if (schedule.times) {
        schedule = schedule.times;
    }

    if (schedule.data?.timings) {
        schedule = schedule.data.timings;
    }

    if (schedule.timings) {
        schedule = schedule.timings;
    }

    if (Array.isArray(schedule)) {
        const first = schedule[0];

        if (first?.timings) {
            schedule = first.timings;
        } else if (first?.times) {
            schedule = first.times;
        }
    }

    if (typeof schedule !== "object") {
        return null;
    }

    return schedule;
}


function findPrayerTime(schedule, prayerKey) {
    if (!schedule) return null;

    const target = prayerKey.toLowerCase();

    const key = Object.keys(schedule).find(item => {
        return item.toLowerCase() === target;
    });

    if (!key) return null;

    return schedule[key];
}


function parsePrayerTime(value) {
    if (typeof value !== "string" && typeof value !== "number") {
        return null;
    }

    /*
       Accept values such as:
       05:20
       05:20 (EAT)
       5:20 AM
       17:20
    */

    const text = String(value).trim();

    const match = text.match(
        /(\d{1,2}):(\d{2})(?:\s*([APap][Mm]))?/
    );

    if (!match) return null;

    let hours = Number(match[1]);
    const minutes = Number(match[2]);

    const period = match[3]?.toUpperCase();

    if (minutes > 59 || hours > 23) {
        if (!period || hours > 12) return null;
    }

    if (period === "PM" && hours < 12) {
        hours += 12;
    }

    if (period === "AM" && hours === 12) {
        hours = 0;
    }

    if (hours > 23 || minutes > 59) {
        return null;
    }

    return {
        hours,
        minutes,
        display: formatTime(hours, minutes)
    };
}


function formatTime(hours, minutes) {
    const date = new Date();

    date.setHours(hours, minutes, 0, 0);

    return new Intl.DateTimeFormat("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true
    }).format(date);
}


function getPrayerDate(time, tomorrow = false) {
    const date = new Date();

    if (tomorrow) {
        date.setDate(date.getDate() + 1);
    }

    date.setHours(time.hours, time.minutes, 0, 0);

    return date;
}


/* ============================================================
   8. FIND NEXT PRAYER
============================================================ */

function getNextPrayer() {
    const schedule = extractPrayerTimes(getPrayerSchedule());

    if (!schedule) return null;

    const now = new Date();
    const todayPrayers = [];

    for (const prayer of PRAYERS) {
        const rawTime = findPrayerTime(schedule, prayer.key);

        const parsedTime = parsePrayerTime(rawTime);

        if (!parsedTime) continue;

        todayPrayers.push({
            name: prayer.name,
            time: parsedTime.display,
            date: getPrayerDate(parsedTime)
        });
    }

    if (todayPrayers.length === 0) {
        return null;
    }

    todayPrayers.sort((a, b) => a.date - b.date);

    const nextToday = todayPrayers.find(prayer => {
        return prayer.date.getTime() > now.getTime();
    });

    if (nextToday) {
        return nextToday;
    }

    /*
       If all today's prayers have passed,
       use tomorrow's Fajr.
    */

    const fajrRaw = findPrayerTime(schedule, "Fajr");
    const fajrTime = parsePrayerTime(fajrRaw);

    if (!fajrTime) return null;

    return {
        name: "Fajr",
        time: fajrTime.display,
        date: getPrayerDate(fajrTime, true)
    };
}


/* ============================================================
   9. PRAYER COUNTDOWN
============================================================ */

let prayerTimer = null;


function showPrayerUnavailable() {
    setText(elements.nextPrayer, "Unavailable");
    setText(elements.nextPrayerTime, "Prayer schedule not loaded");
    setText(elements.countdown, "--:--:--");
    setText(elements.worshipNextPrayer, "--");
}


function updatePrayerCountdown() {
    const next = getNextPrayer();

    if (!next) {
        showPrayerUnavailable();
        return;
    }

    const now = new Date();
    const difference = next.date.getTime() - now.getTime();

    if (difference <= 0) {
        showPrayerUnavailable();
        return;
    }

    const totalSeconds = Math.floor(difference / 1000);

    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    const formattedCountdown = [
        String(hours).padStart(2, "0"),
        String(minutes).padStart(2, "0"),
        String(seconds).padStart(2, "0")
    ].join(":");

    setText(elements.nextPrayer, next.name);
    setText(elements.nextPrayerTime, next.time);
    setText(elements.countdown, formattedCountdown);
    setText(elements.worshipNextPrayer, next.name);
}


function startPrayerCountdown() {
    if (prayerTimer) {
        clearInterval(prayerTimer);
    }

    updatePrayerCountdown();

    prayerTimer = setInterval(() => {
        updatePrayerCountdown();
    }, 1000);
}


/* ============================================================
   10. DHIKR COUNT
============================================================ */

function updateDhikrCount() {
    const count = getStoredNumber([
        "iqranixDhikrCount",
        "dailyDhikrCount",
        "dhikrCount",
        "tasbihCount",
        "iqranixTasbihCount"
    ]);

    setText(elements.dhikrCount, Math.max(0, count));
}


/* ============================================================
   11. DAILY GOAL PROGRESS
============================================================ */

function updateGoalProgress() {
    const directValue = getStoredValue([
        "iqranixGoalProgress",
        "dailyGoalProgress",
        "goalProgress"
    ]);

    if (directValue !== null) {
        const number = Number(directValue);

        if (Number.isFinite(number)) {
            const percentage = Math.max(
                0,
                Math.min(100, Math.round(number))
            );

            setText(elements.goalProgress, percentage + "%");
            return;
        }
    }

    /*
       Try calculating from completed and total goals.
    */

    const completed = getStoredNumber([
        "iqranixCompletedGoals",
        "completedGoals",
        "dailyGoalsCompleted"
    ]);

    const total = getStoredNumber([
        "iqranixTotalGoals",
        "totalGoals",
        "dailyGoalsTotal"
    ]);

    if (total > 0) {
        const percentage = Math.round(
            (completed / total) * 100
        );

        setText(
            elements.goalProgress,
            Math.max(0, Math.min(100, percentage)) + "%"
        );

        return;
    }

    setText(elements.goalProgress, "0%");
}


/* ============================================================
   12. WORSHIP STREAK
============================================================ */

function updateStreak() {
    const streak = getStoredNumber([
        "iqranixStreak",
        "iqranixDailyStreak",
        "dailyStreak",
        "streakCount",
        "currentStreak"
    ]);

    setText(elements.streakCount, Math.max(0, streak));
}


/* ============================================================
   13. REFRESH HOMEPAGE DATA
============================================================ */

function refreshHomepage() {
    updateGregorianDate();
    updateDhikrCount();
    updateGoalProgress();
    updateStreak();
    updatePrayerCountdown();
}


/* ============================================================
   14. PRAYER SYSTEM EVENTS
============================================================ */

/*
   Listen for the existing prayer system.

   These events allow the prayer page or prayer module
   to notify the homepage when a new schedule is ready.
*/

window.addEventListener(
    "iqranix:prayer-times-updated",
    event => {
        if (event.detail) {
            window.iqranixPrayerTimes =
                event.detail.times ||
                event.detail.timings ||
                event.detail;
        }

        updatePrayerCountdown();
    }
);


window.addEventListener(
    "iqranix:scheduler-updated",
    () => {
        updatePrayerCountdown();
    }
);


/* ============================================================
   15. LOCAL STORAGE UPDATES
============================================================ */

window.addEventListener("storage", event => {
    if (!event.key) {
        refreshHomepage();
        return;
    }

    const relevantKeys = [
        "iqranixDhikrCount",
        "dailyDhikrCount",
        "dhikrCount",
        "tasbihCount",
        "iqranixTasbihCount",

        "iqranixGoalProgress",
        "dailyGoalProgress",
        "goalProgress",

        "iqranixCompletedGoals",
        "completedGoals",
        "dailyGoalsCompleted",

        "iqranixTotalGoals",
        "totalGoals",
        "dailyGoalsTotal",

        "iqranixStreak",
        "iqranixDailyStreak",
        "dailyStreak",
        "streakCount",
        "currentStreak",

        "iqranixPrayerSchedule",
        "iqranixPrayerTimes",
        "prayerSchedule"
    ];

    if (relevantKeys.includes(event.key)) {
        refreshHomepage();
    }
});


/* ============================================================
   16. WHEN USER RETURNS TO THE APP
============================================================ */

document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
        refreshHomepage();
        updateHijriDate();
    }
});


/* ============================================================
   17. PUBLIC HOMEPAGE FUNCTIONS
============================================================ */

window.IqranixHome = {
    refresh: refreshHomepage,

    updatePrayerCountdown,

    updateHijriDate,

    getPrayerSchedule,

    getNextPrayer
};


/* ============================================================
   18. INITIALISE
============================================================ */

function initialiseHomepage() {
    refreshHomepage();

    updateHijriDate();

    startPrayerCountdown();
}


initialiseHomepage();
