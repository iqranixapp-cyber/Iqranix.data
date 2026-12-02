
/* ============================================================
   IQRANIX — NEW HOMEPAGE JAVASCRIPT
   File: home.js

   Features:
   1. Firebase welcome name
   2. Mobile side navigation
   3. Gregorian date
   4. Hijri date
   5. Next prayer detection
   6. Live prayer countdown
   7. Dhikr counter display
   8. Daily goal progress
   9. Worship streak
   10. Homepage refresh events

   Firebase configuration remains unchanged.
============================================================ */

import { auth, db } from "./firebase-config.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    doc,
    getDoc
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


document.addEventListener("DOMContentLoaded", () => {

    "use strict";


    /* ========================================================
       1. HELPERS
    ======================================================== */

    const $ = (selector, parent = document) =>
        parent.querySelector(selector);

    const $$ = (selector, parent = document) =>
        [...parent.querySelectorAll(selector)];

    const setText = (selector, value) => {
        const element = $(selector);

        if (element) {
            element.textContent = value;
        }
    };

    function readStorage(key, fallback = null) {
        try {
            const value = localStorage.getItem(key);

            return value === null ? fallback : value;

        } catch {
            return fallback;
        }
    }

    function writeStorage(key, value) {
        try {
            localStorage.setItem(key, value);
        } catch {
            // Storage may be unavailable.
        }
    }

    function toNumber(value, fallback = 0) {
        const number = Number(value);

        return Number.isFinite(number)
            ? number
            : fallback;
    }


    /* ========================================================
       2. FIREBASE USER AND WELCOME NAME
    ======================================================== */

    function setWelcomeName(name) {

        if (!name || typeof name !== "string") {
            setText("#welcome-name", "Friend");
            return;
        }

        const cleanName = name
            .trim()
            .replace(/^@/, "");

        if (!cleanName) {
            setText("#welcome-name", "Friend");
            return;
        }

        const firstName = cleanName.split(/\s+/)[0];

        setText("#welcome-name", firstName);
    }


    onAuthStateChanged(auth, async (user) => {

        if (!user) {
            setWelcomeName("Friend");
            return;
        }

        // Show a name from Firebase Authentication first.
        setWelcomeName(
            user.displayName ||
            user.email?.split("@")[0] ||
            "Friend"
        );

        try {

            const userRef = doc(db, "users", user.uid);
            const userSnapshot = await getDoc(userRef);

            if (!userSnapshot.exists()) return;

            const userData = userSnapshot.data();

            const displayName =
                userData.name ||
                userData.displayName ||
                userData.fullName ||
                userData.username ||
                user.displayName ||
                "Friend";

            setWelcomeName(displayName);

        } catch (error) {

            console.error(
                "IQRANIX: Could not load user profile:",
                error
            );

        }

    });


    /* ========================================================
       3. SIDE MENU
    ======================================================== */

    const menu = $(".home-menu");
    const backdrop = $(".menu-backdrop");

    const openButtons = $$(
        "[data-menu-open], .menu-toggle, .menu-open"
    );

    const closeButtons = $$(
        "[data-menu-close], .menu-close"
    );


    function openMenu() {

        if (!menu) return;

        menu.classList.add("active");

        backdrop?.classList.add("active");

        menu.setAttribute("aria-hidden", "false");

        document.body.classList.add("menu-open");

        openButtons.forEach(button => {
            button.setAttribute("aria-expanded", "true");
        });

    }


    function closeMenu() {

        if (!menu) return;

        menu.classList.remove("active");

        backdrop?.classList.remove("active");

        menu.setAttribute("aria-hidden", "true");

        document.body.classList.remove("menu-open");

        openButtons.forEach(button => {
            button.setAttribute("aria-expanded", "false");
        });

    }


    openButtons.forEach(button => {
        button.addEventListener("click", openMenu);
    });

    closeButtons.forEach(button => {
        button.addEventListener("click", closeMenu);
    });

    backdrop?.addEventListener("click", closeMenu);


    document.addEventListener("keydown", event => {

        if (event.key === "Escape") {
            closeMenu();
        }

    });


    $$(".home-menu a").forEach(link => {

        link.addEventListener("click", closeMenu);

    });


    /* ========================================================
       4. GREGORIAN DATE
    ======================================================== */

    function updateGregorianDate() {

        const now = new Date();

        const formattedDate = new Intl.DateTimeFormat(
            "en-GB",
            {
                weekday: "short",
                day: "numeric",
                month: "long",
                year: "numeric"
            }
        ).format(now);


        setText("#current-date", formattedDate);

    }


    /* ========================================================
       5. HIJRI DATE
    ======================================================== */

    function getLocalHijriDate() {

        try {

            return new Intl.DateTimeFormat(
                "en-TN-u-ca-islamic-umalqura",
                {
                    day: "numeric",
                    month: "long",
                    year: "numeric"
                }
            ).format(new Date());

        } catch {

            return "Hijri date unavailable";

        }

    }


    async function updateHijriDate() {

        const savedDate = readStorage("iqranixHijriDate");

        if (savedDate) {
            setText("#hijri-date", savedDate);
        } else {
            setText("#hijri-date", getLocalHijriDate());
        }


        const now = new Date();

        const day = String(now.getDate()).padStart(2, "0");

        const month = String(now.getMonth() + 1).padStart(2, "0");

        const year = now.getFullYear();

        const dateString = `${day}-${month}-${year}`;


        try {

            const response = await fetch(
                `https://api.aladhan.com/v1/gToH/${dateString}`
            );

            if (!response.ok) {
                throw new Error("Hijri date request failed");
            }

            const result = await response.json();

            const hijri = result?.data?.hijri;

            if (!hijri) {
                throw new Error("Hijri date not found");
            }

            const formattedDate =
                `${hijri.day} ${hijri.month.en} ${hijri.year} AH`;


            writeStorage(
                "iqranixHijriDate",
                formattedDate
            );

            setText("#hijri-date", formattedDate);

        } catch (error) {

            console.warn(
                "IQRANIX: Using local Hijri date:",
                error
            );

            setText("#hijri-date", getLocalHijriDate());

        }

    }


    /* ========================================================
       6. GET PRAYER SCHEDULE
    ======================================================== */

    function getPrayerSchedule() {

        // First: prayer data already loaded by IQRANIX.
        if (window.iqranixPrayerTimes) {

            const data = window.iqranixPrayerTimes;

            return data.times || data;

        }


        // Second: prayer data exposed by another app module.
        if (window.iqranixPrayerData?.times) {

            return window.iqranixPrayerData.times;

        }


        // Third: previously saved schedule.
        try {

            const saved = localStorage.getItem(
                "iqranixPrayerSchedule"
            );

            if (saved) {

                const parsed = JSON.parse(saved);

                return parsed.times || parsed;

            }

        } catch (error) {

            console.warn(
                "IQRANIX: Could not read saved prayer schedule:",
                error
            );

        }

        return null;

    }


    /* ========================================================
       7. PARSE PRAYER TIMES
    ======================================================== */

    function parsePrayerTime(value) {

        if (!value) return null;


        if (typeof value === "object") {

            value =
                value.time ||
                value.start ||
                value.prayerTime ||
                value.value;

        }


        if (typeof value !== "string") {
            return null;
        }


        const match = value.match(
            /(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?/i
        );

        if (!match) return null;


        let hours = Number(match[1]);

        const minutes = Number(match[2]);

        const period = match[3]?.toUpperCase();


        if (period === "PM" && hours !== 12) {
            hours += 12;
        }

        if (period === "AM" && hours === 12) {
            hours = 0;
        }


        if (
            hours < 0 ||
            hours > 23 ||
            minutes < 0 ||
            minutes > 59
        ) {
            return null;
        }


        const date = new Date();

        date.setHours(hours, minutes, 0, 0);

        return date;

    }


    /* ========================================================
       8. FIND NEXT PRAYER
    ======================================================== */

    const prayerOrder = [
        {
            name: "Fajr",
            key: "Fajr"
        },
        {
            name: "Dhuhr",
            key: "Dhuhr"
        },
        {
            name: "Asr",
            key: "Asr"
        },
        {
            name: "Maghrib",
            key: "Maghrib"
        },
        {
            name: "Isha",
            key: "Isha"
        }
    ];


    let nextPrayerData = null;


    function getNextPrayer() {

        const schedule = getPrayerSchedule();

        if (!schedule) return null;


        const now = new Date();


        for (const prayer of prayerOrder) {

            const value =
                schedule[prayer.key] ||
                schedule[prayer.key.toLowerCase()];


            if (!value) continue;


            const prayerDate = parsePrayerTime(value);

            if (!prayerDate) continue;


            if (prayerDate > now) {

                return {
                    name: prayer.name,
                    time: prayerDate
                };

            }

        }


        // All today's prayers have passed.
        // The next prayer is tomorrow's Fajr.

        const fajrValue =
            schedule.Fajr ||
            schedule.fajr;


        if (!fajrValue) return null;


        const fajrTomorrow = parsePrayerTime(fajrValue);

        if (!fajrTomorrow) return null;


        fajrTomorrow.setDate(
            fajrTomorrow.getDate() + 1
        );


        return {
            name: "Fajr",
            time: fajrTomorrow
        };

    }


    /* ========================================================
       9. FORMAT COUNTDOWN
    ======================================================== */

    function formatCountdown(milliseconds) {

        const totalSeconds = Math.max(
            0,
            Math.floor(milliseconds / 1000)
        );


        const hours = Math.floor(
            totalSeconds / 3600
        );

        const minutes = Math.floor(
            (totalSeconds % 3600) / 60
        );

        const seconds = totalSeconds % 60;


        return [
            String(hours).padStart(2, "0"),
            String(minutes).padStart(2, "0"),
            String(seconds).padStart(2, "0")
        ].join(":");

    }


    function formatPrayerClock(date) {

        return date.toLocaleTimeString(
            [],
            {
                hour: "numeric",
                minute: "2-digit"
            }
        );

    }


    /* ========================================================
       10. LIVE PRAYER COUNTDOWN
    ======================================================== */

    function updatePrayerCountdown() {

        nextPrayerData = getNextPrayer();


        const prayerName = $("#next-prayer");

        const prayerTime = $("#next-prayer-time");

        const countdown = $("#prayer-countdown");


        if (!nextPrayerData) {

            if (prayerName) {
                prayerName.textContent = "Unavailable";
            }

            if (prayerTime) {
                prayerTime.textContent =
                    "Prayer schedule not loaded";
            }

            if (countdown) {
                countdown.textContent = "--:--:--";
            }

            setText(
                "#worship-next-prayer",
                "Unavailable"
            );

            return;

        }


        const now = new Date();

        const remaining =
            nextPrayerData.time.getTime() - now.getTime();


        if (prayerName) {
            prayerName.textContent = nextPrayerData.name;
        }

        if (prayerTime) {
            prayerTime.textContent =
                formatPrayerClock(nextPrayerData.time);
        }

        if (countdown) {
            countdown.textContent =
                formatCountdown(remaining);
        }


        setText(
            "#worship-next-prayer",
            nextPrayerData.name
        );

    }


    /* ========================================================
       11. DHIKR COUNTER
    ======================================================== */

    function updateDhikrCount() {

        const possibleKeys = [
            "iqranixDhikrCount",
            "dhikrCount",
            "tasbihCount",
            "iqranixTasbihCount",
            "todayDhikrCount"
        ];


        let count = 0;


        for (const key of possibleKeys) {

            const stored = readStorage(key);

            if (stored === null) continue;


            try {

                const parsed = JSON.parse(stored);

                if (typeof parsed === "object" && parsed !== null) {

                    count = toNumber(
                        parsed.count ??
                        parsed.total ??
                        parsed.value,
                        0
                    );

                } else {

                    count = toNumber(parsed, 0);

                }

            } catch {

                count = toNumber(stored, 0);

            }

            break;

        }


        count = Math.max(0, count);


        const formatted = count.toLocaleString();

        setText("#dhikr-count", formatted);

    }


    /* ========================================================
       12. DAILY GOAL
    ======================================================== */

    function updateDailyGoal() {

        const possibleKeys = [
            "iqranixGoalProgress",
            "dailyGoalProgress",
            "iqranixDailyGoal",
            "goalProgress"
        ];


        let progress = 0;


        for (const key of possibleKeys) {

            const stored = readStorage(key);

            if (stored === null) continue;


            try {

                const parsed = JSON.parse(stored);

                if (typeof parsed === "object" && parsed !== null) {

                    if (
                        parsed.progress !== undefined
                    ) {
                        progress = toNumber(parsed.progress);

                    } else if (
                        parsed.completed !== undefined &&
                        parsed.target
                    ) {

                        progress =
                            (
                                toNumber(parsed.completed) /
                                toNumber(parsed.target)
                            ) * 100;

                    } else if (
                        parsed.percentage !== undefined
                    ) {

                        progress = toNumber(parsed.percentage);

                    }

                } else {

                    progress = toNumber(parsed);

                }

            } catch {

                progress = toNumber(stored);

            }

            break;

        }


        progress = Math.max(
            0,
            Math.min(100, progress)
        );


        setText(
            "#goal-progress",
            `${Math.round(progress)}%`
        );

    }


    /* ========================================================
       13. WORSHIP STREAK
    ======================================================== */

    function updateStreak() {

        const possibleKeys = [
            "iqranixStreak",
            "dailyStreak",
            "streakCount",
            "iqranixDailyStreak"
        ];


        let streak = 0;


        for (const key of possibleKeys) {

            const stored = readStorage(key);

            if (stored === null) continue;


            try {

                const parsed = JSON.parse(stored);

                if (typeof parsed === "object" && parsed !== null) {

                    streak = toNumber(
                        parsed.streak ??
                        parsed.count ??
                        parsed.days ??
                        parsed.value,
                        0
                    );

                } else {

                    streak = toNumber(parsed);

                }

            } catch {

                streak = toNumber(stored);

            }

            break;

        }


        streak = Math.max(0, streak);


        setText(
            "#streak-count",
            streak.toLocaleString()
        );

    }


    /* ========================================================
       14. HOMEPAGE REFRESH
    ======================================================== */

    function refreshHomepage() {

        updateGregorianDate();

        updatePrayerCountdown();

        updateDhikrCount();

        updateDailyGoal();

        updateStreak();

    }


    /* ========================================================
       15. LISTEN FOR PRAYER UPDATES
    ======================================================== */

    window.addEventListener(
        "iqranix:prayer-times-updated",
        updatePrayerCountdown
    );


    window.addEventListener(
        "iqranix:scheduler-updated",
        updatePrayerCountdown
    );


    window.addEventListener(
        "storage",
        event => {

            if (!event.key) return;


            const relevantKeys = [

                "iqranixDhikrCount",
                "dhikrCount",
                "tasbihCount",
                "iqranixTasbihCount",
                "todayDhikrCount",

                "iqranixGoalProgress",
                "dailyGoalProgress",
                "iqranixDailyGoal",
                "goalProgress",

                "iqranixStreak",
                "dailyStreak",
                "streakCount",
                "iqranixDailyStreak",

                "iqranixPrayerSchedule"

            ];


            if (relevantKeys.includes(event.key)) {
                refreshHomepage();
            }

        }
    );


    /* ========================================================
       16. REFRESH WHEN RETURNING TO THE APP
    ======================================================== */

    document.addEventListener(
        "visibilitychange",
        () => {

            if (
                document.visibilityState === "visible"
            ) {

                refreshHomepage();

                updateHijriDate();

            }

        }
    );


    /* ========================================================
       17. START HOMEPAGE
    ======================================================== */

    refreshHomepage();

    updateHijriDate();


    // Live countdown: update every second.
    window.setInterval(
        updatePrayerCountdown,
        1000
    );


    // Refresh other homepage information periodically.
    window.setInterval(
        () => {

            updateGregorianDate();

            updateDhikrCount();

            updateDailyGoal();

            updateStreak();

        },
        60000
    );


    /* ========================================================
       18. PUBLIC HOMEPAGE FUNCTIONS
    ======================================================== */

    window.IqranixHome = {

        refresh: refreshHomepage,

        getPrayerSchedule,

        getNextPrayer,

        updateGregorianDate,

        updateHijriDate,

        updatePrayerCountdown,

        updateDhikrCount,

        updateDailyGoal,

        updateStreak

    };


    console.log("IQRANIX homepage initialized.");

});
