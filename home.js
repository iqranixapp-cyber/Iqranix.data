
/* ============================================================
   IQRANIX — HOMEPAGE JAVASCRIPT
   Midnight Navy + Champagne Gold

   Features:
   - GPS-based prayer times
   - Live prayer countdown
   - Animated circular prayer progress
   - Gregorian and Hijri dates
   - Tasbih and daily goal display
   - Side navigation menu
   - Theme toggle
   - Firebase authenticated welcome name

   Prayer API: AlAdhan
   ============================================================ */

import { auth } from "./firebase-config.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";


/* ============================================================
   CONFIGURATION
============================================================ */

const CONFIG = {
    prayerMethod: 3,
    asrSchool: 0,
    refreshInterval: 1000,
    locationTimeout: 15000,
    locationMaximumAge: 300000
};

const PRAYERS = [
    "Fajr",
    "Dhuhr",
    "Asr",
    "Maghrib",
    "Isha"
];

const PRAYER_API = "https://api.aladhan.com/v1";


/* ============================================================
   ELEMENTS
============================================================ */

const elements = {
    menuToggle: document.getElementById("menu-toggle"),
    menuClose: document.getElementById("menu-close"),
    homeMenu: document.getElementById("home-menu"),
    menuBackdrop: document.getElementById("menu-backdrop"),

    themeToggle: document.getElementById("theme-toggle"),

    welcomeName: document.getElementById("welcome-name"),

    nextPrayer: document.getElementById("next-prayer"),
    prayerCountdown: document.getElementById("prayer-countdown"),
    nextPrayerTime: document.getElementById("next-prayer-time"),
    prayerProgress: document.getElementById("prayer-progress-circle"),
    prayerLocationStatus: document.getElementById("prayer-location-status"),

    gregorianDate: document.getElementById("gregorian-date"),
    hijriDate: document.getElementById("hijri-date"),

    worshipNextPrayer: document.getElementById("worship-next-prayer"),
    tasbihCount: document.getElementById("tasbih-count"),
    dailyGoalProgress: document.getElementById("daily-goal-progress"),

    quranLastRead: document.getElementById("quran-last-read")
};


/* ============================================================
   STATE
============================================================ */

let prayerSchedules = {
    today: null,
    tomorrow: null
};

let userCoordinates = null;
let userTimezone = null;
let prayerEvents = [];

let countdownInterval = null;
let locationLoaded = false;


/* ============================================================
   GENERAL HELPERS
============================================================ */

function getElement(id) {
    return document.getElementById(id);
}

function safeStorageGet(key) {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}

function formatTwoDigits(number) {
    return String(number).padStart(2, "0");
}

function getLocationDate(timezone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: timezone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).formatToParts(new Date());

    const values = {};

    parts.forEach(part => {
        values[part.type] = part.value;
    });

    return {
        year: Number(values.year),
        month: Number(values.month),
        day: Number(values.day)
    };
}

function formatApiDate(date) {
    return [
        formatTwoDigits(date.day),
        formatTwoDigits(date.month),
        date.year
    ].join("-");
}

function addDays(date, amount) {
    const result = new Date(Date.UTC(
        date.year,
        date.month - 1,
        date.day + amount
    ));

    return {
        year: result.getUTCFullYear(),
        month: result.getUTCMonth() + 1,
        day: result.getUTCDate()
    };
}


/* ============================================================
   PERSONAL WELCOME
============================================================ */

function updateWelcomeName(user) {
    if (!elements.welcomeName) return;

    let name = "Your Journey";

    if (user) {
        name =
            user.displayName ||
            user.email?.split("@")[0] ||
            "Your Journey";
    }

    elements.welcomeName.textContent = name;
}

if (auth) {
    onAuthStateChanged(auth, user => {
        updateWelcomeName(user);
    });
}


/* ============================================================
   DATE DISPLAY
============================================================ */

function updateDates() {
    const now = new Date();

    if (elements.gregorianDate) {
        elements.gregorianDate.textContent =
            new Intl.DateTimeFormat("en-GB", {
                weekday: "short",
                day: "numeric",
                month: "long",
                year: "numeric"
            }).format(now);
    }

    if (elements.hijriDate) {
        try {
            elements.hijriDate.textContent =
                new Intl.DateTimeFormat(
                    "en-GB-u-ca-islamic-umalqura",
                    {
                        day: "numeric",
                        month: "long",
                        year: "numeric"
                    }
                ).format(now) + " AH";
        } catch {
            elements.hijriDate.textContent = "Hijri date unavailable";
        }
    }
}


/* ============================================================
   SIDE MENU
============================================================ */

function openMenu() {
    if (!elements.homeMenu || !elements.menuBackdrop) return;

    elements.homeMenu.classList.add("open");
    elements.menuBackdrop.classList.add("show");

    elements.homeMenu.setAttribute("aria-hidden", "false");

    document.body.style.overflow = "hidden";
}

function closeMenu() {
    if (!elements.homeMenu || !elements.menuBackdrop) return;

    elements.homeMenu.classList.remove("open");
    elements.menuBackdrop.classList.remove("show");

    elements.homeMenu.setAttribute("aria-hidden", "true");

    document.body.style.overflow = "";
}

elements.menuToggle?.addEventListener("click", openMenu);
elements.menuClose?.addEventListener("click", closeMenu);
elements.menuBackdrop?.addEventListener("click", closeMenu);

document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
        closeMenu();
    }
});


/* ============================================================
   THEME TOGGLE
============================================================ */

function applyTheme(theme) {
    const light = theme === "light";

    document.body.classList.toggle("light-theme", light);

    if (elements.themeToggle) {
        elements.themeToggle.innerHTML = light
            ? '<i class="fa-solid fa-sun"></i>'
            : '<i class="fa-solid fa-moon"></i>';
    }
}

const savedTheme = safeStorageGet("iqranixHomeTheme") || "dark";

applyTheme(savedTheme);

elements.themeToggle?.addEventListener("click", () => {
    const nextTheme = document.body.classList.contains("light-theme")
        ? "dark"
        : "light";

    try {
        localStorage.setItem("iqranixHomeTheme", nextTheme);
    } catch {
        // Continue even if storage is unavailable.
    }

    applyTheme(nextTheme);
});


/* ============================================================
   LIGHT THEME STYLES
============================================================ */

const lightThemeStyles = document.createElement("style");

lightThemeStyles.textContent = `
    body.light-theme {
        background: #f1eee6;
        color: #17243a;
    }

    body.light-theme .topbar,
    body.light-theme .bottom-nav,
    body.light-theme .side-menu {
        background: rgba(247, 244, 235, 0.98);
        color: #17243a;
    }

    body.light-theme .brand-copy strong,
    body.light-theme .section-heading h2,
    body.light-theme .welcome-copy h1 {
        color: #24334a;
    }

    body.light-theme .brand-copy small,
    body.light-theme .section-heading > a {
        color: #536176;
    }

    body.light-theme .worship-section,
    body.light-theme .worship-card {
        background: linear-gradient(145deg, #fffdf7, #e8e1d2);
    }

    body.light-theme .worship-card strong {
        color: #17243a;
    }

    body.light-theme .bottom-nav {
        border-color: rgba(169, 130, 62, 0.5);
    }

    body.light-theme .nav-item {
        color: #596579;
    }

    body.light-theme .nav-item.active {
        color: #99712e;
    }
`;

document.head.appendChild(lightThemeStyles);


/* ============================================================
   GPS LOCATION
============================================================ */

function requestUserLocation() {
    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
            reject(new Error("Geolocation is not supported by this browser."));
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
                    message = "Location permission denied. Allow location access to load local prayer times.";
                } else if (error.code === 2) {
                    message = "Your location could not be determined.";
                } else if (error.code === 3) {
                    message = "Location request timed out. Please try again.";
                }

                reject(new Error(message));
            },
            {
                enableHighAccuracy: true,
                timeout: CONFIG.locationTimeout,
                maximumAge: CONFIG.locationMaximumAge
            }
        );
    });
}


/* ============================================================
   TIMEZONE CONVERSION
============================================================ */

/*
   Converts a local date and time in a specified timezone
   into a JavaScript Date representing the correct instant.
*/

function zonedTimeToDate(year, month, day, hour, minute, timezone) {
    const targetAsUTC = Date.UTC(
        year,
        month - 1,
        day,
        hour,
        minute,
        0
    );

    let guess = targetAsUTC;

    for (let i = 0; i < 4; i++) {
        const parts = new Intl.DateTimeFormat("en-GB", {
            timeZone: timezone,
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
            hourCycle: "h23"
        }).formatToParts(new Date(guess));

        const values = {};

        parts.forEach(part => {
            values[part.type] = Number(part.value);
        });

        const representedAsUTC = Date.UTC(
            values.year,
            values.month - 1,
            values.day,
            values.hour,
            values.minute,
            values.second
        );

        const difference = targetAsUTC - representedAsUTC;

        guess += difference;

        if (difference === 0) break;
    }

    return new Date(guess);
}


/* ============================================================
   ALADHAN PRAYER API
============================================================ */

async function fetchPrayerSchedule(date) {
    const dateString = formatApiDate(date);

    const url = new URL(
        `${PRAYER_API}/timings/${dateString}`
    );

    url.searchParams.set("latitude", userCoordinates.latitude);
    url.searchParams.set("longitude", userCoordinates.longitude);
    url.searchParams.set("method", CONFIG.prayerMethod);
    url.searchParams.set("school", CONFIG.asrSchool);

    const response = await fetch(url.toString(), {
        method: "GET",
        headers: {
            "Accept": "application/json"
        }
    });

    if (!response.ok) {
        throw new Error("Prayer-time service is currently unavailable.");
    }

    const result = await response.json();

    if (result.code !== 200 || !result.data?.timings) {
        throw new Error("Prayer times could not be loaded.");
    }

    return result.data;
}


/* ============================================================
   PRAYER TIME PARSING
============================================================ */

function cleanPrayerTime(value) {
    if (!value) return null;

    const match = String(value).match(/(\d{1,2}):(\d{2})/);

    if (!match) return null;

    const hour = Number(match[1]);
    const minute = Number(match[2]);

    if (hour > 23 || minute > 59) return null;

    return { hour, minute };
}

function createPrayerEvents(schedule, date) {
    const timezone = userTimezone;

    return PRAYERS.map(prayer => {
        const parsed = cleanPrayerTime(
            schedule.timings[prayer]
        );

        if (!parsed) return null;

        return {
            name: prayer,
            time: zonedTimeToDate(
                date.year,
                date.month,
                date.day,
                parsed.hour,
                parsed.minute,
                timezone
            )
        };
    }).filter(Boolean);
}


/* ============================================================
   LOAD TODAY AND TOMORROW'S PRAYERS
============================================================ */

async function loadPrayerTimes() {
    if (!userCoordinates) return;

    if (elements.prayerLocationStatus) {
        elements.prayerLocationStatus.textContent =
            "Loading prayer times for your location…";
    }

    try {
        const today = getLocationDate(userTimezone);
        const tomorrow = addDays(today, 1);

        const [todaySchedule, tomorrowSchedule] = await Promise.all([
            fetchPrayerSchedule(today),
            fetchPrayerSchedule(tomorrow)
        ]);

        prayerSchedules.today = todaySchedule;
        prayerSchedules.tomorrow = tomorrowSchedule;

        const todayEvents = createPrayerEvents(todaySchedule, today);
        const tomorrowEvents = createPrayerEvents(tomorrowSchedule, tomorrow);

        prayerEvents = [
            ...todayEvents,
            ...tomorrowEvents
        ].sort((a, b) => a.time - b.time);

        if (!prayerEvents.length) {
            throw new Error("No valid prayer times were returned.");
        }

        if (elements.prayerLocationStatus) {
            elements.prayerLocationStatus.textContent =
                `Prayer times for your location · ${userTimezone}`;
        }

        locationLoaded = true;

        updatePrayerDisplay();

    } catch (error) {
        console.error("IQRANIX prayer loading error:", error);

        if (elements.prayerLocationStatus) {
            elements.prayerLocationStatus.textContent =
                "Prayer times could not be loaded. Please check your connection and try again.";
        }

        if (elements.nextPrayer) {
            elements.nextPrayer.textContent = "Unavailable";
        }

        if (elements.prayerCountdown) {
            elements.prayerCountdown.textContent = "--:--:--";
        }

        if (elements.nextPrayerTime) {
            elements.nextPrayerTime.textContent = "Schedule unavailable";
        }

        setPrayerRing(0);
    }
}


/* ============================================================
   PRAYER COUNTDOWN
============================================================ */

function findCurrentAndNextPrayer() {
    const now = new Date();

    const nextIndex = prayerEvents.findIndex(event => event.time > now);

    if (nextIndex === -1) {
        return null;
    }

    return {
        previous: nextIndex > 0
            ? prayerEvents[nextIndex - 1]
            : null,

        next: prayerEvents[nextIndex]
    };
}

function formatCountdown(milliseconds) {
    const totalSeconds = Math.max(
        0,
        Math.floor(milliseconds / 1000)
    );

    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    return [
        formatTwoDigits(hours),
        formatTwoDigits(minutes),
        formatTwoDigits(seconds)
    ].join(":");
}

function formatPrayerClock(date) {
    return new Intl.DateTimeFormat("en-GB", {
        timeZone: userTimezone,
        hour: "2-digit",
        minute: "2-digit",
        hour12: true
    }).format(date);
}

function setPrayerRing(progress) {
    if (!elements.prayerProgress) return;

    const circumference = 2 * Math.PI * 101;

    const safeProgress = Math.max(
        0,
        Math.min(1, progress)
    );

    elements.prayerProgress.style.strokeDasharray =
        circumference;

    elements.prayerProgress.style.strokeDashoffset =
        circumference * (1 - safeProgress);
}

function updatePrayerDisplay() {
    if (!locationLoaded || !prayerEvents.length) return;

    const current = findCurrentAndNextPrayer();

    if (!current) {
        setPrayerRing(0);
        return;
    }

    const now = new Date();
    const next = current.next;
    const previous = current.previous;

    const remaining = next.time.getTime() - now.getTime();

    if (elements.nextPrayer) {
        elements.nextPrayer.textContent = next.name;
    }

    if (elements.prayerCountdown) {
        elements.prayerCountdown.textContent =
            formatCountdown(remaining);
    }

    if (elements.nextPrayerTime) {
        elements.nextPrayerTime.textContent =
            formatPrayerClock(next.time);
    }

    if (elements.worshipNextPrayer) {
        elements.worshipNextPrayer.textContent =
            `Next: ${next.name}`;
    }

    /*
       The ring begins empty after the previous prayer
       and gradually fills as the next prayer approaches.
    */

    if (previous) {
        const totalDuration =
            next.time.getTime() - previous.time.getTime();

        const elapsed =
            now.getTime() - previous.time.getTime();

        const progress = totalDuration > 0
            ? elapsed / totalDuration
            : 0;

        setPrayerRing(progress);
    } else {
        setPrayerRing(0);
    }

    /*
       Reload tomorrow's schedule after the day changes.
    */

    const expectedTomorrow = addDays(
        getLocationDate(userTimezone),
        1
    );

    const loadedTomorrowDate =
        prayerSchedules.tomorrow?.date?.gregorian?.date;

    if (!loadedTomorrowDate) return;

    const expectedDate = formatApiDate(expectedTomorrow);

    if (loadedTomorrowDate !== expectedDate) {
        loadPrayerTimes();
    }
}


/* ============================================================
   TASBIH COUNTER
============================================================ */

function updateTasbihCount() {
    if (!elements.tasbihCount) return;

    const possibleKeys = [
        "iqranixTasbihCount",
        "tasbihCount",
        "dhikrCount"
    ];

    let count = 0;

    for (const key of possibleKeys) {
        const value = safeStorageGet(key);

        if (value !== null && Number.isFinite(Number(value))) {
            count = Math.max(0, Number(value));
            break;
        }
    }

    elements.tasbihCount.textContent =
        `${count.toLocaleString()} today`;
}


/* ============================================================
   DAILY GOAL PROGRESS
============================================================ */

function updateDailyGoal() {
    if (!elements.dailyGoalProgress) return;

    const possibleKeys = [
        "iqranixDailyGoalProgress",
        "dailyGoalProgress",
        "goalProgress"
    ];

    let progress = 0;

    for (const key of possibleKeys) {
        const value = safeStorageGet(key);

        if (value !== null && Number.isFinite(Number(value))) {
            progress = Number(value);
            break;
        }
    }

    progress = Math.max(0, Math.min(100, progress));

    elements.dailyGoalProgress.textContent =
        `${Math.round(progress)}%`;
}


/* ============================================================
   QURAN LAST READ
============================================================ */

function updateQuranLastRead() {
    if (!elements.quranLastRead) return;

    const possibleKeys = [
        "iqranixQuranLastRead",
        "quranLastRead",
        "lastReadAyah"
    ];

    for (const key of possibleKeys) {
        const value = safeStorageGet(key);

        if (value) {
            elements.quranLastRead.textContent = value;
            return;
        }
    }

    elements.quranLastRead.textContent =
        "Continue your Quran journey";
}


/* ============================================================
   START LOCATION AND PRAYER TIMES
============================================================ */

async function initialiseLocationAndPrayer() {
    if (elements.prayerLocationStatus) {
        elements.prayerLocationStatus.textContent =
            "Requesting your location for accurate prayer times…";
    }

    try {
        userCoordinates = await requestUserLocation();

        userTimezone =
            Intl.DateTimeFormat().resolvedOptions().timeZone ||
            "UTC";

        await loadPrayerTimes();

        if (countdownInterval) {
            clearInterval(countdownInterval);
        }

        countdownInterval = setInterval(() => {
            updatePrayerDisplay();
        }, CONFIG.refreshInterval);

    } catch (error) {
        console.warn("IQRANIX location:", error.message);

        if (elements.prayerLocationStatus) {
            elements.prayerLocationStatus.textContent =
                error.message;
        }

        if (elements.nextPrayer) {
            elements.nextPrayer.textContent = "Unavailable";
        }

        if (elements.prayerCountdown) {
            elements.prayerCountdown.textContent = "--:--:--";
        }

        if (elements.nextPrayerTime) {
            elements.nextPrayerTime.textContent =
                "Location required";
        }

        setPrayerRing(0);
    }
}


/* ============================================================
   PAGE REFRESH
============================================================ */

function refreshHomepage() {
    updateDates();
    updateTasbihCount();
    updateDailyGoal();
    updateQuranLastRead();

    if (locationLoaded) {
        updatePrayerDisplay();
    }
}


/* ============================================================
   VISIBILITY REFRESH
============================================================ */

document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
        refreshHomepage();

        if (userCoordinates) {
            loadPrayerTimes();
        }
    }
});


/* ============================================================
   START IQRANIX HOMEPAGE
============================================================ */

function startHomepage() {
    refreshHomepage();
    initialiseLocationAndPrayer();
}

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startHomepage, {
        once: true
    });
} else {
    startHomepage();
}


/* ============================================================
   PUBLIC HOMEPAGE FUNCTIONS
============================================================ */

window.IqranixHome = {
    refresh: refreshHomepage,

    reloadPrayerTimes: loadPrayerTimes,

    getPrayerSchedule: () => prayerSchedules,

    getLocation: () => userCoordinates
};
