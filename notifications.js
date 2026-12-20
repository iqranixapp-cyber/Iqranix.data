
/* ============================================================
   IQRANIX — PREMIUM ISLAMIC NOTIFICATIONS ENGINE
   COMPLETE JAVASCRIPT REPLACEMENT

   Firebase SDK: 12.17.1
   Capacitor: 8
   Prayer calculation: AlAdhan Method 3
   Asr school: 0

   FEATURES:
   - Firebase notification settings synchronisation
   - Local settings backup
   - Five individual Salah reminders
   - Longer Qur'an and Hadith-based reminders
   - Nine Adhan recordings
   - Correct Adhan preview path
   - Browser notification support
   - Capacitor 8 native notification bridge
   - Prayer schedule integration
   - Android test notifications
   - Safe cancellation of IQRANIX reminders
============================================================ */

import { auth, db } from "./firebase-config.js";

import {
    doc,
    getDoc,
    setDoc
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";


(() => {
    "use strict";


    /* =====================================================
       1. CONFIGURATION
    ===================================================== */

    const SETTINGS_KEY = "iqranixNotificationSettings";
    const PRAYER_SCHEDULE_KEY = "iqranixPrayerSchedule";

    const ADHAN_PATH = "resources/adhan/";

    const NOTIFICATION_ID_START = 910000;
    const TEST_NOTIFICATION_ID = 900001;

    const CHANNEL_ID = "iqranix-prayer-reminders";

    const PRAYERS = [
        "fajr",
        "dhuhr",
        "asr",
        "maghrib",
        "isha"
    ];

    const PRAYER_NAMES = {
        fajr: "Fajr",
        dhuhr: "Dhuhr",
        asr: "Asr",
        maghrib: "Maghrib",
        isha: "Isha"
    };

    const ADHAN_FILES = {
        istanbul: "istanbul.mp3",
        abdulbasit: "abdulbasit.mp3",
        aqsa: "aqsa.mp3",
        dubai: "dubai.mp3",
        egypt: "egypt.mp3",
        fajr: "fajr.mp3",
        madinah: "madinah.mp3",
        makkah: "makkah.mp3",
        pakistan: "pakistan.mp3"
    };

    const DEFAULT_SETTINGS = {
        notificationsEnabled: true,
        adhanEnabled: true,
        adhan: "istanbul",

        prayers: {
            fajr: true,
            dhuhr: true,
            asr: true,
            maghrib: true,
            isha: true
        }
    };


    /* =====================================================
       2. ISLAMIC PRAYER REMINDERS

       Qur'an quotations are identified by Surah and verse.
       Hadith references are identified by collection and
       number. English wording follows common translations.

       Each reminder is written specifically for its Salah.
    ===================================================== */

    const PRAYER_REMINDERS = {

        fajr: {
            title: "Fajr — A Blessed Beginning",

            body:
                "Allah says: \"Indeed, the recitation of dawn is ever witnessed.\" (Qur'an 17:78). The Prophet ﷺ taught that angels gather at Fajr and Asr, witnessing those who pray. (Sahih al-Bukhari 555). Rise to remember Allah, seek His mercy and begin your day with Salah. Do not let the blessings of dawn pass you by.",

            reference: "Qur'an 17:78 • Sahih al-Bukhari 555"
        },

        dhuhr: {
            title: "Dhuhr — Return to Allah",

            body:
                "Allah reminds us: \"Indeed, prayer has been decreed upon the believers a decree of specified times.\" (Qur'an 4:103). Whatever has occupied your morning, pause and return to your Lord. Dhuhr is an opportunity to renew your remembrance, seek forgiveness and place your affairs in Allah's hands. Answer the call to Salah.",

            reference: "Qur'an 4:103"
        },

        asr: {
            title: "Asr — Guard Your Prayer",

            body:
                "Allah commands: \"Maintain with care the obligatory prayers and the middle prayer.\" (Qur'an 2:238). The Prophet ﷺ also warned about neglecting Asr. (Sahih al-Bukhari 552). Whatever remains on your schedule, give this prayer its rightful place. Protect your Salah and remember that your time is a blessing from Allah.",

            reference: "Qur'an 2:238 • Sahih al-Bukhari 552"
        },

        maghrib: {
            title: "Maghrib — Remember Allah",

            body:
                "Allah says: \"And establish prayer at the two ends of the day and at the approach of the night.\" (Qur'an 11:114). As daylight gives way to evening, turn your attention back to your Creator. Let Maghrib be a moment of gratitude, repentance and remembrance. Leave the distractions of the day and stand before Allah.",

            reference: "Qur'an 11:114"
        },

        isha: {
            title: "Isha — End Your Day With Salah",

            body:
                "The Prophet ﷺ taught that whoever prays Isha in congregation receives the reward of standing for half the night in prayer. (Sahih Muslim 656). Before resting, give your Lord the time He has commanded. Seek His forgiveness, remember His blessings and end your day with obedience and gratitude.",

            reference: "Sahih Muslim 656"
        }

    };


    /* =====================================================
       3. ELEMENTS
    ===================================================== */

    const elements = {

        permissionStatus:
            document.getElementById("notification-status"),

        permissionButton:
            document.getElementById("notification-permission-button"),

        masterToggle:
            document.getElementById("prayer-notifications-toggle"),

        adhanToggle:
            document.getElementById("adhan-toggle"),

        adhanSelect:
            document.getElementById("adhan-select"),

        previewButton:
            document.getElementById("preview-adhan"),

        audio:
            document.getElementById("adhan-audio"),

        audioStatus:
            document.getElementById("adhan-preview-status"),

        prayerToggles:
            document.querySelectorAll(".prayer-toggle"),

        nextPrayerName:
            document.getElementById("next-prayer-name"),

        nextPrayerTime:
            document.getElementById("next-prayer-time"),

        schedulerStatus:
            document.getElementById("scheduler-status"),

        saveButton:
            document.getElementById("save-notification-settings"),

        saveStatus:
            document.getElementById("save-status"),

        testButton:
            document.getElementById("test-notification-button"),

        testStatus:
            document.getElementById("test-notification-status")

    };


    /* =====================================================
       4. STATE
    ===================================================== */

    let currentUser = null;

    let settings = clone(DEFAULT_SETTINGS);

    let prayerSchedule = null;

    let nativeNotifications = null;

    let isNative = false;

    let saveTimeout = null;

    let audioPlaying = false;

    let scheduleRunning = false;


    function clone(value) {
        return JSON.parse(JSON.stringify(value));
    }


    /* =====================================================
       5. UTILITIES
    ===================================================== */

    function setText(element, message) {

        if (element) {
            element.textContent = message;
        }

    }


    function setStatus(element, message, color) {

        if (!element) return;

        element.textContent = message;

        if (color) {
            element.style.color = color;
        } else {
            element.style.removeProperty("color");
        }

    }


    function isValidPrayer(prayer) {

        return PRAYERS.includes(
            String(prayer).toLowerCase()
        );

    }


    function normaliseTime(value) {

        if (!value) return null;

        const match = String(value).match(
            /^(\d{1,2}):(\d{2})/
        );

        if (!match) return null;

        const hours = Number(match[1]);
        const minutes = Number(match[2]);

        if (
            hours < 0 ||
            hours > 23 ||
            minutes < 0 ||
            minutes > 59
        ) {
            return null;
        }

        return (
            String(hours).padStart(2, "0") +
            ":" +
            String(minutes).padStart(2, "0")
        );

    }


    function createDateFromTime(time) {

        const cleanTime = normaliseTime(time);

        if (!cleanTime) return null;

        const [hours, minutes] =
            cleanTime.split(":").map(Number);

        const date = new Date();

        date.setHours(hours, minutes, 0, 0);

        return date;

    }


    function formatTime(date) {

        if (!(date instanceof Date)) return "--:--";

        return date.toLocaleTimeString(
            undefined,
            {
                hour: "numeric",
                minute: "2-digit"
            }
        );

    }


    function getTodayKey() {

        const date = new Date();

        return [
            date.getFullYear(),
            String(date.getMonth() + 1).padStart(2, "0"),
            String(date.getDate()).padStart(2, "0")
        ].join("-");

    }


    /* =====================================================
       6. LOCAL SETTINGS
    ===================================================== */

    function normaliseSettings(data) {

        const result = clone(DEFAULT_SETTINGS);

        if (!data || typeof data !== "object") {
            return result;
        }

        result.notificationsEnabled =
            data.notificationsEnabled !== false;

        result.adhanEnabled =
            data.adhanEnabled !== false;

        if (
            typeof data.adhan === "string" &&
            Object.prototype.hasOwnProperty.call(
                ADHAN_FILES,
                data.adhan
            )
        ) {
            result.adhan = data.adhan;
        }

        if (
            data.prayers &&
            typeof data.prayers === "object"
        ) {

            PRAYERS.forEach(prayer => {

                result.prayers[prayer] =
                    data.prayers[prayer] !== false;

            });

        }

        return result;

    }


    function loadLocalSettings() {

        try {

            const stored =
                localStorage.getItem(SETTINGS_KEY);

            if (!stored) {
                return clone(DEFAULT_SETTINGS);
            }

            return normaliseSettings(
                JSON.parse(stored)
            );

        } catch (error) {

            console.warn(
                "IQRANIX: Local settings could not be loaded.",
                error
            );

            return clone(DEFAULT_SETTINGS);

        }

    }


    function saveLocalSettings() {

        try {

            localStorage.setItem(
                SETTINGS_KEY,
                JSON.stringify(settings)
            );

            return true;

        } catch (error) {

            console.error(
                "IQRANIX: Local settings could not be saved.",
                error
            );

            return false;

        }

    }


    /* =====================================================
       7. FIREBASE SETTINGS
    ===================================================== */

    async function loadCloudSettings(user) {

        if (!user) return;

        try {

            setStatus(
                elements.saveStatus,
                "Loading your account settings..."
            );

            const userRef = doc(
                db,
                "users",
                user.uid
            );

            const snapshot = await getDoc(userRef);

            if (snapshot.exists()) {

                const userData = snapshot.data();

                if (userData.notificationSettings) {

                    settings = normaliseSettings(
                        userData.notificationSettings
                    );

                    saveLocalSettings();

                } else {

                    settings = loadLocalSettings();

                }

            } else {

                settings = loadLocalSettings();

            }

            renderSettings();

            dispatchSettingsEvent();

            setStatus(
                elements.saveStatus,
                "Your IQRANIX account is connected."
            );

            await refreshNotificationSchedule();

        } catch (error) {

            console.error(
                "IQRANIX Firebase settings error:",
                error
            );

            setStatus(
                elements.saveStatus,
                "Using saved device settings. Account synchronisation is unavailable."
            );

        }

    }


    async function saveCloudSettings() {

        if (!currentUser) return false;

        const userRef = doc(
            db,
            "users",
            currentUser.uid
        );

        await setDoc(
            userRef,
            {
                notificationSettings: settings,

                notificationSettingsUpdatedAt:
                    new Date().toISOString()

            },
            {
                merge: true
            }
        );

        return true;

    }


    /* =====================================================
       8. RENDER SETTINGS
    ===================================================== */

    function renderSettings() {

        if (elements.masterToggle) {

            elements.masterToggle.checked =
                settings.notificationsEnabled;

        }

        if (elements.adhanToggle) {

            elements.adhanToggle.checked =
                settings.adhanEnabled;

        }

        if (elements.adhanSelect) {

            elements.adhanSelect.value =
                settings.adhan;

        }

        elements.prayerToggles.forEach(toggle => {

            const prayer =
                toggle.dataset.prayer?.toLowerCase();

            if (!isValidPrayer(prayer)) return;

            toggle.checked =
                settings.prayers[prayer];

        });

        updateAdhanAvailability();

    }


    function collectSettingsFromUI() {

        if (elements.masterToggle) {

            settings.notificationsEnabled =
                elements.masterToggle.checked;

        }

        if (elements.adhanToggle) {

            settings.adhanEnabled =
                elements.adhanToggle.checked;

        }

        if (elements.adhanSelect) {

            const selected =
                elements.adhanSelect.value;

            if (
                Object.prototype.hasOwnProperty.call(
                    ADHAN_FILES,
                    selected
                )
            ) {
                settings.adhan = selected;
            }

        }

        elements.prayerToggles.forEach(toggle => {

            const prayer =
                toggle.dataset.prayer?.toLowerCase();

            if (!isValidPrayer(prayer)) return;

            settings.prayers[prayer] =
                toggle.checked;

        });

    }


    function updateAdhanAvailability() {

        if (elements.adhanSelect) {

            elements.adhanSelect.disabled =
                !settings.adhanEnabled;

        }

        if (elements.previewButton) {

            elements.previewButton.disabled =
                !settings.adhanEnabled;

        }

    }


    /* =====================================================
       9. SETTINGS EVENTS
    ===================================================== */

    function dispatchSettingsEvent() {

        window.dispatchEvent(
            new CustomEvent(
                "iqranixNotificationSettingsUpdated",
                {
                    detail: clone(settings)
                }
            )
        );

    }


    function handleSettingsChange() {

        collectSettingsFromUI();

        saveLocalSettings();

        dispatchSettingsEvent();

        updateAdhanAvailability();

        updateNextPrayer();

        setStatus(
            elements.saveStatus,
            "Changes saved on this device. Account synchronisation is in progress."
        );

        clearTimeout(saveTimeout);

        saveTimeout = setTimeout(() => {

            saveSettings(false);

        }, 1200);

    }


    /* =====================================================
       10. SAVE SETTINGS
    ===================================================== */

    async function saveSettings(showMessage = true) {

        clearTimeout(saveTimeout);

        collectSettingsFromUI();

        saveLocalSettings();

        dispatchSettingsEvent();

        if (elements.saveButton) {
            elements.saveButton.disabled = true;
        }

        try {

            if (currentUser) {

                await saveCloudSettings();

                setStatus(
                    elements.saveStatus,
                    "Your notification preferences have been saved to your IQRANIX account.",
                    "#0B6E4F"
                );

            } else {

                setStatus(
                    elements.saveStatus,
                    "Saved on this device. Sign in to synchronise your preferences.",
                    "#9b7425"
                );

            }

            await refreshNotificationSchedule();

            if (showMessage && elements.saveButton) {

                const original =
                    "Save Notification Settings";

                elements.saveButton.textContent =
                    "Settings Saved ✓";

                setTimeout(() => {

                    elements.saveButton.textContent =
                        original;

                }, 2200);

            }

        } catch (error) {

            console.error(
                "IQRANIX settings save error:",
                error
            );

            setStatus(
                elements.saveStatus,
                "Device settings saved, but account synchronisation failed. Please try again.",
                "#b45309"
            );

        } finally {

            if (elements.saveButton) {
                elements.saveButton.disabled = false;
            }

        }

    }


    /* =====================================================
       11. PRAYER SCHEDULE
    ===================================================== */

    function readPrayerSchedule() {

        if (
            window.iqranixPrayerData &&
            window.iqranixPrayerData.times
        ) {

            return window.iqranixPrayerData;

        }

        if (window.iqranixPrayerTimes) {

            return {
                times: window.iqranixPrayerTimes,
                location:
                    window.iqranixPrayerLocation || null,
                date: null
            };

        }

        try {

            const stored =
                localStorage.getItem(PRAYER_SCHEDULE_KEY);

            if (!stored) return null;

            return JSON.parse(stored);

        } catch (error) {

            console.warn(
                "IQRANIX: Prayer schedule could not be read.",
                error
            );

            return null;

        }

    }


    function scheduleIsCurrent(schedule) {

        if (!schedule || !schedule.times) {
            return false;
        }

        const date = schedule.date;

        if (
            date &&
            date.gregorian &&
            date.gregorian.date
        ) {

            const parts =
                date.gregorian.date.split("-");

            if (parts.length === 3) {

                const scheduleKey = [
                    parts[2],
                    parts[1],
                    parts[0]
                ].join("-");

                return scheduleKey === getTodayKey();

            }

        }

        return true;

    }


    function getPrayerTime(schedule, prayer) {

        if (!schedule || !schedule.times) {
            return null;
        }

        const times = schedule.times;

        const value =
            times[prayer] ||
            times[
                prayer.charAt(0).toUpperCase() +
                prayer.slice(1)
            ];

        if (
            typeof value === "object" &&
            value !== null
        ) {

            return normaliseTime(
                value.time ||
                value.formatted ||
                value.display ||
                value.value
            );

        }

        return normaliseTime(value);

    }


    function getPrayerEvents(schedule) {

        const events = [];

        if (!schedule || !scheduleIsCurrent(schedule)) {
            return events;
        }

        PRAYERS.forEach(prayer => {

            const time =
                getPrayerTime(schedule, prayer);

            if (!time) return;

            const date =
                createDateFromTime(time);

            if (!date) return;

            events.push({
                prayer,
                name: PRAYER_NAMES[prayer],
                time,
                date
            });

        });

        return events.sort(
            (a, b) => a.date - b.date
        );

    }


    /* =====================================================
       12. NEXT PRAYER DISPLAY
    ===================================================== */

    function updateNextPrayer() {

        prayerSchedule = readPrayerSchedule();

        const events =
            getPrayerEvents(prayerSchedule);

        const now = new Date();

        const next = events.find(
            event => event.date > now
        );

        if (next) {

            setText(
                elements.nextPrayerName,
                next.name
            );

            setText(
                elements.nextPrayerTime,
                formatTime(next.date)
            );

            setStatus(
                elements.schedulerStatus,
                "Your IQRANIX prayer schedule is available."
            );

            return;

        }

        if (events.length) {

            setText(
                elements.nextPrayerName,
                "Fajr"
            );

            setText(
                elements.nextPrayerTime,
                "Tomorrow"
            );

            setStatus(
                elements.schedulerStatus,
                "Today's prayer times have passed. A fresh prayer schedule is needed for tomorrow."
            );

            return;

        }

        setText(
            elements.nextPrayerName,
            "Awaiting Schedule"
        );

        setText(
            elements.nextPrayerTime,
            "--:--"
        );

        setStatus(
            elements.schedulerStatus,
            "Open IQRANIX Home to load your GPS prayer schedule."
        );

    }


    /* =====================================================
       13. NATIVE NOTIFICATION BRIDGE
       
       Android build will expose:
       window.IqranixNativeNotifications

       The normal website does not need this bridge.
    ===================================================== */

    function detectNativeEnvironment() {

        const capacitor = window.Capacitor;

        isNative = Boolean(
            capacitor &&
            typeof capacitor.isNativePlatform === "function" &&
            capacitor.isNativePlatform()
        );

        nativeNotifications =
            window.IqranixNativeNotifications ||
            capacitor?.Plugins?.LocalNotifications ||
            null;

        return isNative;

    }


    /* =====================================================
       14. NOTIFICATION PERMISSION
    ===================================================== */

    async function checkNotificationPermission() {

        detectNativeEnvironment();

        if (isNative) {

            if (!nativeNotifications) {

                setStatus(
                    elements.permissionStatus,
                    "Android notification integration is not connected yet."
                );

                return false;

            }

            try {

                const result =
                    await nativeNotifications.checkPermissions();

                const granted =
                    result.display === "granted";

                setStatus(
                    elements.permissionStatus,
                    granted
                        ? "Android notifications are enabled."
                        : "Android notification permission has not been granted."
                );

                return granted;

            } catch (error) {

                console.error(error);

                setStatus(
                    elements.permissionStatus,
                    "Unable to check Android notification permission."
                );

                return false;

            }

        }

        if (!("Notification" in window)) {

            setStatus(
                elements.permissionStatus,
                "This browser does not support notifications."
            );

            return false;

        }

        const permission = Notification.permission;

        setStatus(
            elements.permissionStatus,

            permission === "granted"
                ? "Browser notifications are enabled."
                : permission === "denied"
                    ? "Notifications are blocked in browser settings."
                    : "Allow notifications to receive reminders on this device."
        );

        return permission === "granted";

    }


    async function requestNotificationPermission() {

        detectNativeEnvironment();

        if (isNative) {

            if (!nativeNotifications) {

                setStatus(
                    elements.permissionStatus,
                    "Android notification integration is not connected."
                );

                return false;

            }

            try {

                const result =
                    await nativeNotifications.requestPermissions();

                const granted =
                    result.display === "granted";

                await checkNotificationPermission();

                return granted;

            } catch (error) {

                console.error(
                    "IQRANIX Android permission error:",
                    error
                );

                setStatus(
                    elements.permissionStatus,
                    "Could not request Android notification permission."
                );

                return false;

            }

        }

        if (!("Notification" in window)) {

            setStatus(
                elements.permissionStatus,
                "Notifications are not supported in this browser."
            );

            return false;

        }

        try {

            const permission =
                await Notification.requestPermission();

            await checkNotificationPermission();

            return permission === "granted";

        } catch (error) {

            console.error(error);

            return false;

        }

    }


    /* =====================================================
       15. BROWSER TEST NOTIFICATION
    ===================================================== */

    async function sendBrowserTestNotification() {

        if (!("Notification" in window)) {

            throw new Error(
                "Browser notifications are not supported."
            );

        }

        if (Notification.permission !== "granted") {

            throw new Error(
                "Please enable notification permission first."
            );

        }

        const notification = new Notification(
            "IQRANIX — Islamic Companion",
            {
                body:
                    "Your notification setup is working. May Allah bless your day and guide your affairs.",

                tag: "iqranix-test-notification"
            }
        );

        notification.onclick = () => {

            window.focus();

            notification.close();

        };

    }


    /* =====================================================
       16. ANDROID TEST NOTIFICATION
    ===================================================== */

    async function sendAndroidTestNotification() {

        if (!nativeNotifications) {

            throw new Error(
                "Android Local Notifications plugin is unavailable."
            );

        }

        const permission =
            await nativeNotifications.checkPermissions();

        if (permission.display !== "granted") {

            throw new Error(
                "Android notification permission has not been granted."
            );

        }

        await nativeNotifications.schedule({

            notifications: [
                {
                    id: TEST_NOTIFICATION_ID,

                    title: "IQRANIX — Islamic Companion",

                    body:
                        "Your notification setup is working. May Allah bless your day and guide your affairs.",

                    schedule: {
                        at: new Date(Date.now() + 3000),
                        allowWhileIdle: true
                    },

                    channelId: CHANNEL_ID
                }
            ]

        });

    }


    async function sendTestNotification() {

        if (elements.testButton) {
            elements.testButton.disabled = true;
        }

        setStatus(
            elements.testStatus,
            "Preparing your test notification..."
        );

        try {

            detectNativeEnvironment();

            if (isNative) {

                await sendAndroidTestNotification();

                setStatus(
                    elements.testStatus,
                    "Android test notification scheduled.",
                    "#0B6E4F"
                );

            } else {

                await sendBrowserTestNotification();

                setStatus(
                    elements.testStatus,
                    "Browser test notification sent.",
                    "#0B6E4F"
                );

            }

        } catch (error) {

            console.error(error);

            setStatus(
                elements.testStatus,
                error.message ||
                    "Unable to send the test notification.",
                "#b45309"
            );

        } finally {

            if (elements.testButton) {
                elements.testButton.disabled = false;
            }

        }

    }


    /* =====================================================
       17. ADHAN AUDIO PREVIEW
    ===================================================== */

    function getAdhanUrl() {

        const filename =
            ADHAN_FILES[settings.adhan];

        if (!filename) return null;

        /*
          Files are now located in:
          resources/adhan/

          Resolve against the actual page URL.
        */

        return new URL(
            ADHAN_PATH + filename,
            window.location.href
        ).href;

    }


    async function previewAdhan() {

        if (!elements.audio) {

            setStatus(
                elements.audioStatus,
                "The audio player is missing from this page."
            );

            return;

        }

        if (!settings.adhanEnabled) {

            setStatus(
                elements.audioStatus,
                "Enable Adhan before previewing."
            );

            return;

        }

        const url = getAdhanUrl();

        if (!url) {

            setStatus(
                elements.audioStatus,
                "The selected Adhan recording is unavailable."
            );

            return;

        }

        try {

            if (audioPlaying) {

                stopAdhan();

                setStatus(
                    elements.audioStatus,
                    "Adhan preview stopped."
                );

                return;

            }

            elements.audio.pause();

            elements.audio.currentTime = 0;

            elements.audio.src = url;

            elements.audio.load();

            setStatus(
                elements.audioStatus,
                "Loading Adhan recording..."
            );

            await elements.audio.play();

            audioPlaying = true;

            setText(
                elements.previewButton,
                "Ⅱ Stop Preview"
            );

            setStatus(
                elements.audioStatus,
                "Playing your selected Adhan recording."
            );

        } catch (error) {

            console.error(
                "IQRANIX Adhan playback error:",
                error
            );

            audioPlaying = false;

            setText(
                elements.previewButton,
                "▶ Preview Adhan"
            );

            setStatus(
                elements.audioStatus,
                "Unable to play this recording. Check the MP3 file location and network connection."
            );

        }

    }


    function stopAdhan() {

        if (!elements.audio) return;

        elements.audio.pause();

        elements.audio.currentTime = 0;

        audioPlaying = false;

        setText(
            elements.previewButton,
            "▶ Preview Adhan"
        );

    }


    /* =====================================================
       18. ANDROID NOTIFICATION CHANNEL
    ===================================================== */

    async function createPrayerChannel() {

        if (
            !nativeNotifications ||
            typeof nativeNotifications.createChannel !== "function"
        ) {
            return;
        }

        try {

            await nativeNotifications.createChannel({

                id: CHANNEL_ID,

                name: "IQRANIX Prayer Reminders",

                description:
                    "Prayer time reminders and Islamic guidance from IQRANIX.",

                importance: 4,

                visibility: 1

            });

        } catch (error) {

            console.warn(
                "IQRANIX: Notification channel setup:",
                error
            );

        }

    }


    /* =====================================================
       19. CANCEL ONLY IQRANIX PRAYER REMINDERS
    ===================================================== */

    async function cancelExistingAndroidNotifications() {

        if (!nativeNotifications) return;

        try {

            const pending =
                await nativeNotifications.getPending();

            const existing =
                pending.notifications || [];

            const ours = existing.filter(item => {

                return (
                    Number(item.id) >= NOTIFICATION_ID_START &&
                    Number(item.id) < NOTIFICATION_ID_START + 10
                );

            });

            if (!ours.length) return;

            await nativeNotifications.cancel({

                notifications: ours.map(item => ({
                    id: item.id
                }))

            });

        } catch (error) {

            console.warn(
                "IQRANIX: Could not cancel previous prayer reminders.",
                error
            );

        }

    }


    /* =====================================================
       20. ANDROID PRAYER SCHEDULER
    ===================================================== */

    async function scheduleAndroidPrayerNotifications() {

        if (!nativeNotifications) {

            return {
                success: false,
                message:
                    "Android notification integration is unavailable."
            };

        }

        if (!settings.notificationsEnabled) {

            await cancelExistingAndroidNotifications();

            return {
                success: true,
                message: "Prayer notifications are disabled."
            };

        }

        const permission =
            await nativeNotifications.checkPermissions();

        if (permission.display !== "granted") {

            return {
                success: false,
                message:
                    "Allow Android notification permission first."
            };

        }

        await createPrayerChannel();

        prayerSchedule = readPrayerSchedule();

        const events =
            getPrayerEvents(prayerSchedule);

        if (!events.length) {

            return {
                success: false,
                message:
                    "No current prayer schedule is available. Open IQRANIX Home to load prayer times."
            };

        }

        const now = new Date();

        const notifications = [];

        events.forEach((event, index) => {

            if (!settings.prayers[event.prayer]) {
                return;
            }

            if (event.date <= now) {
                return;
            }

            const reminder =
                PRAYER_REMINDERS[event.prayer];

            if (!reminder) return;

            notifications.push({

                id: NOTIFICATION_ID_START + index,

                title: reminder.title,

                body: reminder.body,

                largeBody: reminder.body,

                summaryText: reminder.reference,

                schedule: {
                    at: event.date,
                    allowWhileIdle: true
                },

                channelId: CHANNEL_ID,

                extra: {
                    prayer: event.prayer,

                    reference: reminder.reference,

                    adhan: settings.adhan,

                    adhanEnabled: settings.adhanEnabled,

                    source: "IQRANIX"
                }

            });

        });


        await cancelExistingAndroidNotifications();

        if (!notifications.length) {

            return {
                success: true,
                message:
                    "No remaining enabled prayer reminders today."
            };

        }

        await nativeNotifications.schedule({
            notifications
        });

        return {
            success: true,

            message:
                `${notifications.length} Islamic prayer reminders scheduled for today.`
        };

    }


    /* =====================================================
       21. REFRESH SCHEDULE
    ===================================================== */

    async function refreshNotificationSchedule() {

        updateNextPrayer();

        detectNativeEnvironment();

        if (!isNative) {

            setStatus(
                elements.schedulerStatus,
                "Prayer times loaded. Background prayer reminders require the Android app."
            );

            return;

        }

        if (!nativeNotifications) {

            setStatus(
                elements.schedulerStatus,
                "Android notification bridge is not connected."
            );

            return;

        }

        if (scheduleRunning) return;

        scheduleRunning = true;

        try {

            const result =
                await scheduleAndroidPrayerNotifications();

            setStatus(
                elements.schedulerStatus,
                result.message,

                result.success
                    ? "#0B6E4F"
                    : "#d6b45c"
            );

        } catch (error) {

            console.error(
                "IQRANIX scheduling error:",
                error
            );

            setStatus(
                elements.schedulerStatus,
                "Unable to schedule Android prayer reminders."
            );

        } finally {

            scheduleRunning = false;

        }

    }


    /* =====================================================
       22. PRAYER SCHEDULE EVENTS
    ===================================================== */

    window.addEventListener(
        "iqranixPrayerScheduleUpdated",
        async () => {

            updateNextPrayer();

            await refreshNotificationSchedule();

        }
    );


    window.addEventListener(
        "storage",
        async event => {

            if (event.key === PRAYER_SCHEDULE_KEY) {

                updateNextPrayer();

                await refreshNotificationSchedule();

            }

        }
    );


    /* =====================================================
       23. PAGE VISIBILITY
    ===================================================== */

    document.addEventListener(
        "visibilitychange",
        async () => {

            if (
                document.visibilityState === "visible"
            ) {

                updateNextPrayer();

                await checkNotificationPermission();

                await refreshNotificationSchedule();

            }

        }
    );


    /* =====================================================
       24. EVENT LISTENERS
    ===================================================== */

    if (elements.masterToggle) {

        elements.masterToggle.addEventListener(
            "change",
            handleSettingsChange
        );

    }


    if (elements.adhanToggle) {

        elements.adhanToggle.addEventListener(
            "change",
            handleSettingsChange
        );

    }


    if (elements.adhanSelect) {

        elements.adhanSelect.addEventListener(
            "change",
            () => {

                stopAdhan();

                handleSettingsChange();

            }
        );

    }


    elements.prayerToggles.forEach(toggle => {

        toggle.addEventListener(
            "change",
            handleSettingsChange
        );

    });


    if (elements.permissionButton) {

        elements.permissionButton.addEventListener(
            "click",
            requestNotificationPermission
        );

    }


    if (elements.previewButton) {

        elements.previewButton.addEventListener(
            "click",
            previewAdhan
        );

    }


    if (elements.saveButton) {

        elements.saveButton.addEventListener(
            "click",
            () => saveSettings(true)
        );

    }


    if (elements.testButton) {

        elements.testButton.addEventListener(
            "click",
            sendTestNotification
        );

    }


    if (elements.audio) {

        elements.audio.addEventListener(
            "ended",
            () => {

                audioPlaying = false;

                setText(
                    elements.previewButton,
                    "▶ Preview Adhan"
                );

                setStatus(
                    elements.audioStatus,
                    "Adhan preview completed."
                );

            }
        );


        elements.audio.addEventListener(
            "error",
            () => {

                audioPlaying = false;

                setText(
                    elements.previewButton,
                    "▶ Preview Adhan"
                );

                setStatus(
                    elements.audioStatus,
                    "Audio could not be loaded. Verify the MP3 file and its location."
                );

            }
        );

    }


    /* =====================================================
       25. FIREBASE AUTHENTICATION
    ===================================================== */

    onAuthStateChanged(
        auth,
        async user => {

            currentUser = user || null;

            if (user) {

                console.log(
                    "IQRANIX notification account connected."
                );

                await loadCloudSettings(user);

            } else {

                settings = loadLocalSettings();

                renderSettings();

                setStatus(
                    elements.saveStatus,
                    "Using device settings. Sign in to synchronise your preferences."
                );

                await refreshNotificationSchedule();

            }

            dispatchSettingsEvent();

        }
    );


    /* =====================================================
       26. INITIALIZATION
    ===================================================== */

    async function initialize() {

        settings = loadLocalSettings();

        renderSettings();

        detectNativeEnvironment();

        updateNextPrayer();

        await checkNotificationPermission();

        console.log(
            "IQRANIX Islamic Notifications initialized."
        );

        console.log(
            "Adhan directory:",
            new URL(
                ADHAN_PATH,
                window.location.href
            ).href
        );

    }


    /* =====================================================
       27. PUBLIC API
    ===================================================== */

    window.IqranixNotifications = {

        getSettings() {
            return clone(settings);
        },

        getPrayerSchedule() {
            return prayerSchedule || readPrayerSchedule();
        },

        getPrayerReminders() {
            return clone(PRAYER_REMINDERS);
        },

        save() {
            return saveSettings(true);
        },

        refresh() {
            return refreshNotificationSchedule();
        },

        requestPermission() {
            return requestNotificationPermission();
        },

        test() {
            return sendTestNotification();
        },

        previewAdhan() {
            return previewAdhan();
        },

        stopAdhan() {
            stopAdhan();
        }

    };


    initialize();


})();
