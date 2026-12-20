
/*========================================================
  IQRANIX — PRAYER.JS
  Unified Prayer Time Engine

  AlAdhan Method: 3
  Asr School: 0

  Features:
  - GPS location detection
  - City and country detection
  - Daily prayer times
  - Gregorian and Hijri dates
  - Next prayer countdown
  - Prayer card highlighting
  - Automatic schedule refresh
  - Notifications integration
  - Shared global prayer data
========================================================*/

"use strict";


/*========================================================
  1. ELEMENTS
========================================================*/

const city = document.getElementById("city");
const country = document.getElementById("country");

const gregorianDate = document.getElementById("gregorianDate");
const hijriDate = document.getElementById("hijriDate");

const nextPrayer = document.getElementById("nextPrayer");
const countdown = document.getElementById("countdown");
const progressBar = document.getElementById("progressBar");

const refreshBtn = document.getElementById("refreshBtn");

const fajrTime = document.getElementById("fajrTime");
const sunriseTime = document.getElementById("sunriseTime");
const dhuhrTime = document.getElementById("dhuhrTime");
const asrTime = document.getElementById("asrTime");
const maghribTime = document.getElementById("maghribTime");
const ishaTime = document.getElementById("ishaTime");


/*========================================================
  2. CONFIGURATION
========================================================*/

const PRAYER_API_METHOD = 3;
const ASR_SCHOOL = 0;

const PRAYER_SCHEDULE_STORAGE_KEY =
    "iqranixPrayerSchedule";

const AUTO_REFRESH_INTERVAL = 600000;


/*========================================================
  3. VARIABLES
========================================================*/

let latitude = null;
let longitude = null;

let prayerTimes = {};
let prayerDate = null;

let countdownTimer = null;
let refreshTimer = null;

let locationRequestActive = false;
let prayerRequestActive = false;


/*========================================================
  4. PRAYER DEFINITIONS
========================================================*/

const PRAYER_NAMES = [
    "Fajr",
    "Dhuhr",
    "Asr",
    "Maghrib",
    "Isha"
];

const PRAYER_CARD_NAMES = [
    "Fajr",
    "Dhuhr",
    "Asr",
    "Maghrib",
    "Isha"
];


/*========================================================
  5. START ENGINE
========================================================*/

function startPrayerEngine() {

    updateCurrentDate();

    initializePrayerPage();

}


if (document.readyState === "loading") {

    document.addEventListener(
        "DOMContentLoaded",
        startPrayerEngine,
        { once: true }
    );

} else {

    startPrayerEngine();

}


/*========================================================
  6. INITIALIZE
========================================================*/

async function initializePrayerPage() {

    await getLocation();

    startAutoRefresh();

}


/*========================================================
  7. REFRESH BUTTON
========================================================*/

if (refreshBtn) {

    refreshBtn.addEventListener(
        "click",
        async () => {

            refreshBtn.classList.add("rotating");

            await getLocation();

            setTimeout(() => {

                refreshBtn.classList.remove("rotating");

            }, 600);

        }
    );

}


/*========================================================
  8. LOCATION DETECTION
========================================================*/

function getLocation() {

    if (locationRequestActive) {

        return Promise.resolve(false);

    }

    return new Promise((resolve) => {

        if (!navigator.geolocation) {

            setLocationError(
                "Location is not supported on this device."
            );

            resolve(false);

            return;

        }

        locationRequestActive = true;

        if (city) {

            city.textContent =
                "Detecting location...";

        }

        if (country) {

            country.textContent =
                "Please allow location access";

        }

        navigator.geolocation.getCurrentPosition(

            async (position) => {

                try {

                    latitude =
                        position.coords.latitude;

                    longitude =
                        position.coords.longitude;

                    console.log(
                        "IQRANIX location:",
                        latitude,
                        longitude
                    );

                    await loadLocation();

                    await loadPrayerTimes();

                    resolve(true);

                } catch (error) {

                    console.error(
                        "Location initialization error:",
                        error
                    );

                    resolve(false);

                } finally {

                    locationRequestActive = false;

                }

            },

            (error) => {

                console.error(
                    "Location error:",
                    error
                );

                setLocationError(
                    "Location Disabled"
                );

                locationRequestActive = false;

                resolve(false);

            },

            {
                enableHighAccuracy: true,
                timeout: 15000,
                maximumAge: 300000
            }

        );

    });

}


/*========================================================
  9. LOCATION ERROR
========================================================*/

function setLocationError(message) {

    if (city) {

        city.textContent = message;

    }

    if (country) {

        country.textContent =
            "Enable GPS/location permission";

    }

}


/*========================================================
  10. REVERSE GEOCODING
========================================================*/

async function loadLocation() {

    if (
        latitude === null ||
        longitude === null
    ) {

        return;

    }

    try {

        const response = await fetch(

            `https://geocode.maps.co/reverse` +
            `?lat=${latitude}` +
            `&lon=${longitude}`

        );

        if (!response.ok) {

            throw new Error(
                "Reverse geocoding failed"
            );

        }

        const data =
            await response.json();

        const address =
            data.address || {};

        const detectedCity =

            address.city ||

            address.town ||

            address.village ||

            address.municipality ||

            address.county ||

            "Unknown";

        const detectedCountry =
            address.country || "";

        if (city) {

            city.textContent =
                detectedCity;

        }

        if (country) {

            country.textContent =
                detectedCountry;

        }

    } catch (error) {

        console.error(
            "Location lookup error:",
            error
        );

        if (city) {

            city.textContent =
                "Current Location";

        }

        if (country) {

            country.textContent =
                "GPS location detected";

        }

    }

}


/*========================================================
  11. LOAD PRAYER TIMES
========================================================*/

async function loadPrayerTimes() {

    if (
        latitude === null ||
        longitude === null
    ) {

        return;

    }

    if (prayerRequestActive) {

        return;

    }

    prayerRequestActive = true;

    try {

        const timestamp =
            Math.floor(Date.now() / 1000);

        const url =

            `https://api.aladhan.com/v1/timings/${timestamp}` +

            `?latitude=${latitude}` +

            `&longitude=${longitude}` +

            `&method=${PRAYER_API_METHOD}` +

            `&school=${ASR_SCHOOL}`;

        const response =
            await fetch(url);

        if (!response.ok) {

            throw new Error(
                "Prayer API request failed"
            );

        }

        const result =
            await response.json();

        if (
            !result.data ||
            !result.data.timings
        ) {

            throw new Error(
                "Invalid prayer API response"
            );

        }

        prayerTimes =
            result.data.timings;

        prayerDate =
            result.data.date;


        /*------------------------------------
          DISPLAY PRAYER TIMES
        ------------------------------------*/

        setPrayerTime(
            fajrTime,
            prayerTimes.Fajr
        );

        setPrayerTime(
            sunriseTime,
            prayerTimes.Sunrise
        );

        setPrayerTime(
            dhuhrTime,
            prayerTimes.Dhuhr
        );

        setPrayerTime(
            asrTime,
            prayerTimes.Asr
        );

        setPrayerTime(
            maghribTime,
            prayerTimes.Maghrib
        );

        setPrayerTime(
            ishaTime,
            prayerTimes.Isha
        );


        /*------------------------------------
          GREGORIAN DATE
        ------------------------------------*/

        if (
            gregorianDate &&
            prayerDate &&
            prayerDate.readable
        ) {

            gregorianDate.textContent =
                prayerDate.readable;

        }


        /*------------------------------------
          HIJRI DATE
        ------------------------------------*/

        if (
            hijriDate &&
            prayerDate &&
            prayerDate.hijri
        ) {

            hijriDate.textContent =

                `${prayerDate.hijri.day} ` +

                `${prayerDate.hijri.month.en} ` +

                `${prayerDate.hijri.year} AH`;

        }


        /*------------------------------------
          PUBLISH SHARED DATA
        ------------------------------------*/

        publishPrayerData();


        /*------------------------------------
          UPDATE PRAYER INTERFACE
        ------------------------------------*/

        determineNextPrayer();

        highlightCurrentPrayer();


        console.log(
            "IQRANIX prayer times loaded:",
            prayerTimes
        );

    } catch (error) {

        console.error(
            "Prayer API Error:",
            error
        );

        if (nextPrayer) {

            nextPrayer.textContent =
                "Unable to load";

        }

        if (countdown) {

            countdown.textContent =
                "--:--";

        }

    } finally {

        prayerRequestActive = false;

    }

}


/*========================================================
  12. DISPLAY PRAYER TIME
========================================================*/

function setPrayerTime(element, value) {

    if (!element) return;

    if (!value) {

        element.textContent =
            "--:--";

        return;

    }

    element.textContent =
        normalizePrayerTime(value);

}


/*========================================================
  13. NORMALIZE TIME
========================================================*/

function normalizePrayerTime(time) {

    if (!time) {

        return "";

    }

    return time
        .toString()
        .substring(0, 5);

}


/*========================================================
  14. PUBLISH PRAYER DATA
========================================================

  Shared with:
  - IQRANIX Notifications
  - Other prayer-related features
  - Android notification scheduler

========================================================*/

function publishPrayerData() {

    const cleanTimes = {

        Fajr:
            normalizePrayerTime(
                prayerTimes.Fajr
            ),

        Sunrise:
            normalizePrayerTime(
                prayerTimes.Sunrise
            ),

        Dhuhr:
            normalizePrayerTime(
                prayerTimes.Dhuhr
            ),

        Asr:
            normalizePrayerTime(
                prayerTimes.Asr
            ),

        Maghrib:
            normalizePrayerTime(
                prayerTimes.Maghrib
            ),

        Isha:
            normalizePrayerTime(
                prayerTimes.Isha
            )

    };


    /*------------------------------------
      GLOBAL PRAYER TIMES
    ------------------------------------*/

    window.iqranixPrayerTimes =
        cleanTimes;


    /*------------------------------------
      GLOBAL LOCATION
    ------------------------------------*/

    window.iqranixPrayerLocation = {

        latitude:
            latitude,

        longitude:
            longitude

    };


    /*------------------------------------
      COMPLETE PRAYER DATA
    ------------------------------------*/

    window.iqranixPrayerData = {

        date:
            prayerDate,

        location: {

            latitude:
                latitude,

            longitude:
                longitude

        },

        times:
            cleanTimes,

        calculation: {

            method:
                PRAYER_API_METHOD,

            school:
                ASR_SCHOOL

        }

    };


    /*------------------------------------
      LOCAL STORAGE BACKUP
    ------------------------------------*/

    try {

        localStorage.setItem(

            PRAYER_SCHEDULE_STORAGE_KEY,

            JSON.stringify(
                window.iqranixPrayerData
            )

        );

    } catch (error) {

        console.warn(
            "Could not save prayer schedule:",
            error
        );

    }


    /*------------------------------------
      NOTIFY OTHER IQRANIX SCRIPTS
    ------------------------------------*/

    window.dispatchEvent(

        new CustomEvent(
            "iqranixPrayerScheduleUpdated",
            {
                detail:
                    window.iqranixPrayerData
            }
        )

    );

}


/*========================================================
  15. CREATE TODAY'S PRAYER DATE
========================================================*/

function createTodayTime(time) {

    const parts =
        normalizePrayerTime(time).split(":");

    if (parts.length !== 2) {

        return new Date(NaN);

    }

    const date =
        new Date();

    date.setHours(

        Number(parts[0]),

        Number(parts[1]),

        0,

        0

    );

    return date;

}


/*========================================================
  16. CREATE TOMORROW'S FAJR DATE
========================================================*/

function createTomorrowTime(time) {

    const parts =
        normalizePrayerTime(time).split(":");

    if (parts.length !== 2) {

        return new Date(NaN);

    }

    const date =
        new Date();

    date.setDate(
        date.getDate() + 1
    );

    date.setHours(

        Number(parts[0]),

        Number(parts[1]),

        0,

        0

    );

    return date;

}


/*========================================================
  17. NEXT PRAYER
========================================================*/

function determineNextPrayer() {

    if (!prayerTimes) return;

    const prayers = [

        {
            name: "Fajr",
            time: prayerTimes.Fajr
        },

        {
            name: "Dhuhr",
            time: prayerTimes.Dhuhr
        },

        {
            name: "Asr",
            time: prayerTimes.Asr
        },

        {
            name: "Maghrib",
            time: prayerTimes.Maghrib
        },

        {
            name: "Isha",
            time: prayerTimes.Isha
        }

    ];

    const now =
        new Date();

    let next = null;

    for (const prayer of prayers) {

        const time =
            normalizePrayerTime(
                prayer.time
            );

        if (!time) continue;

        const prayerDateTime =
            createTodayTime(time);

        if (
            prayerDateTime > now
        ) {

            next = {

                name:
                    prayer.name,

                date:
                    prayerDateTime

            };

            break;

        }

    }


    /*------------------------------------
      AFTER ISHA: TOMORROW'S FAJR
    ------------------------------------*/

    if (!next) {

        const fajr =
            normalizePrayerTime(
                prayerTimes.Fajr
            );

        next = {

            name:
                "Fajr",

            date:
                createTomorrowTime(fajr)

        };

    }


    if (nextPrayer) {

        nextPrayer.textContent =
            next.name;

    }

    startCountdown(
        next.date
    );

}


/*========================================================
  18. COUNTDOWN
========================================================*/

function startCountdown(targetTime) {

    if (countdownTimer) {

        clearInterval(
            countdownTimer
        );

    }

    function updateCountdown() {

        const now =
            new Date();

        const difference =
            targetTime - now;

        if (difference <= 0) {

            clearInterval(
                countdownTimer
            );

            loadPrayerTimes();

            return;

        }

        const totalSeconds =
            Math.floor(
                difference / 1000
            );

        const hours =
            Math.floor(
                totalSeconds / 3600
            );

        const minutes =
            Math.floor(
                (totalSeconds % 3600) / 60
            );

        const seconds =
            totalSeconds % 60;

        if (countdown) {

            countdown.textContent =

                `${String(hours).padStart(2, "0")}:` +

                `${String(minutes).padStart(2, "0")}:` +

                `${String(seconds).padStart(2, "0")}`;

        }


        /*------------------------------------
          DAILY PROGRESS
        ------------------------------------*/

        const midnight =
            new Date();

        midnight.setHours(
            0, 0, 0, 0
        );

        const nextMidnight =
            new Date(midnight);

        nextMidnight.setDate(
            nextMidnight.getDate() + 1
        );

        const dayDuration =
            nextMidnight - midnight;

        const elapsed =
            now - midnight;

        const percentage =
            (elapsed / dayDuration) * 100;

        if (progressBar) {

            progressBar.style.width =

                `${Math.min(
                    Math.max(percentage, 0),
                    100
                )}%`;

        }

    }

    updateCountdown();

    countdownTimer =
        setInterval(
            updateCountdown,
            1000
        );

}


/*========================================================
  19. HIGHLIGHT CURRENT PRAYER
========================================================*/

function highlightCurrentPrayer() {

    const cards =
        document.querySelectorAll(
            ".prayer-card"
        );

    cards.forEach(card => {

        card.classList.remove(
            "active"
        );

    });

    if (!prayerTimes) return;

    const now =
        new Date();

    const prayerOrder = [

        {
            name: "Fajr",
            time: prayerTimes.Fajr
        },

        {
            name: "Dhuhr",
            time: prayerTimes.Dhuhr
        },

        {
            name: "Asr",
            time: prayerTimes.Asr
        },

        {
            name: "Maghrib",
            time: prayerTimes.Maghrib
        },

        {
            name: "Isha",
            time: prayerTimes.Isha
        }

    ];

    let currentIndex = -1;

    for (
        let i = 0;
        i < prayerOrder.length;
        i++
    ) {

        const currentTime =
            normalizePrayerTime(
                prayerOrder[i].time
            );

        if (!currentTime) continue;

        const currentDate =
            createTodayTime(
                currentTime
            );

        if (
            currentDate <= now
        ) {

            currentIndex = i;

        }

    }


    /*
      Before Fajr, Isha from the
      previous prayer cycle remains
      the current completed prayer.

      After Isha, keep Isha highlighted.
    */

    if (currentIndex === -1) {

        currentIndex = 4;

    }

    const activePrayerName =
        PRAYER_CARD_NAMES[currentIndex];

    const activeCard =
        Array.from(cards).find(card => {

            const cardName =

                card.dataset.prayer ||

                card.dataset.name ||

                card.querySelector(
                    "[data-prayer-name]"
                )?.dataset.prayerName ||

                card.textContent.trim();

            return cardName
                .toLowerCase()
                .includes(
                    activePrayerName.toLowerCase()
                );

        });

    /*
      Prefer matching the card by its
      prayer label, then fall back to
      the normal five-card order.
    */

    if (activeCard) {

        activeCard.classList.add("active");

    } else if (cards[currentIndex]) {

        cards[currentIndex]
            .classList
            .add("active");

    }

}


/*========================================================
  20. CURRENT DATE
========================================================*/

function updateCurrentDate() {

    if (!gregorianDate) return;

    const today =
        new Date();

    gregorianDate.textContent =

        today.toLocaleDateString(
            undefined,
            {

                weekday: "long",

                day: "numeric",

                month: "long",

                year: "numeric"

            }
        );

}


/*========================================================
  21. AUTOMATIC REFRESH
========================================================*/

function startAutoRefresh() {

    if (refreshTimer) {

        clearInterval(
            refreshTimer
        );

    }

    refreshTimer =
        setInterval(

            () => {

                if (
                    latitude !== null &&
                    longitude !== null
                ) {

                    loadPrayerTimes();

                }

            },

            AUTO_REFRESH_INTERVAL

        );

}


/*========================================================
  22. VISIBILITY REFRESH
========================================================*/

document.addEventListener(
    "visibilitychange",
    () => {

        if (
            document.visibilityState === "visible"
        ) {

            if (
                latitude !== null &&
                longitude !== null
            ) {

                loadPrayerTimes();

            } else {

                getLocation();

            }

        }

    }
);


/*========================================================
  23. GLOBAL IQRANIX PRAYER API
========================================================*/

window.IqranixPrayer = {

    getTimes: function () {

        return {

            ...window.iqranixPrayerTimes

        };

    },

    getLocation: function () {

        return {

            latitude:
                latitude,

            longitude:
                longitude

        };

    },

    getData: function () {

        return window.iqranixPrayerData
            ? JSON.parse(
                JSON.stringify(
                    window.iqranixPrayerData
                )
            )
            : null;

    },

    refresh: function () {

        if (
            latitude !== null &&
            longitude !== null
        ) {

            return loadPrayerTimes();

        }

        return getLocation();

    }

};


/*========================================================
  24. READY
========================================================*/

window.addEventListener(
    "load",
    () => {

        console.log(
            "IQRANIX Prayer Engine Ready."
        );

        console.log(
            "Calculation method:",
            PRAYER_API_METHOD
        );

        console.log(
            "Asr school:",
            ASR_SCHOOL
        );

    }
);
