
/* =========================================================
   IQRANIX — NOTIFICATIONS ENGINE
   COMPLETE JAVASCRIPT REPLACEMENT

   Firebase SDK: 12.17.1
   Prayer system: Unified IQRANIX schedule
   Calculation: AlAdhan Method 3
   Asr school: 0

   Features:
   - Firebase settings synchronisation
   - Local settings backup
   - Five individual Salah reminders
   - Nine Adhan recordings
   - Adhan preview
   - Browser notification permission
   - Capacitor Android local notification adapter
   - Prayer schedule integration
   - Test notification
========================================================= */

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

    const SETTINGS_KEY =
        "iqranixNotificationSettings";

    const PRAYER_SCHEDULE_KEY =
        "iqranixPrayerSchedule";

    const COLLECTION =
        "users";

    const ADHAN_PATH =
        "resources/adhan/";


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
       2. ELEMENTS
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
       3. STATE
    ===================================================== */

    let currentUser = null;

    let settings = clone(DEFAULT_SETTINGS);

    let prayerSchedule = null;

    let nativeNotifications = null;

    let isNative = false;

    let saveTimeout = null;

    let audioPlaying = false;


    function clone(value) {
        return JSON.parse(JSON.stringify(value));
    }


    /* =====================================================
       4. UTILITIES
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

        date.setHours(
            hours,
            minutes,
            0,
            0
        );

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
       5. LOAD LOCAL SETTINGS
    ===================================================== */

    function loadLocalSettings() {

        try {

            const stored =
                localStorage.getItem(SETTINGS_KEY);

            if (!stored) {
                return clone(DEFAULT_SETTINGS);
            }

            const parsed = JSON.parse(stored);

            return normaliseSettings(parsed);

        } catch (error) {

            console.warn(
                "IQRANIX: Could not load local settings.",
                error
            );

            return clone(DEFAULT_SETTINGS);

        }

    }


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


    function saveLocalSettings() {

        try {

            localStorage.setItem(
                SETTINGS_KEY,
                JSON.stringify(settings)
            );

            return true;

        } catch (error) {

            console.error(
                "IQRANIX: Local settings save failed.",
                error
            );

            return false;

        }

    }


    /* =====================================================
       6. FIREBASE SETTINGS
    ===================================================== */

    async function loadCloudSettings(user) {

        if (!user) return;

        try {

            setStatus(
                elements.saveStatus,
                "Loading your IQRANIX account settings..."
            );

            const userRef = doc(
                db,
                COLLECTION,
                user.uid
            );

            const snapshot = await getDoc(userRef);

            if (!snapshot.exists()) {

                settings = loadLocalSettings();

                renderSettings();

                return;

            }

            const userData = snapshot.data();

            if (userData.notificationSettings) {

                settings = normaliseSettings(
                    userData.notificationSettings
                );

                saveLocalSettings();

                renderSettings();

                dispatchSettingsEvent();

            } else {

                settings = loadLocalSettings();

                renderSettings();

            }

            setStatus(
                elements.saveStatus,
                "Your IQRANIX account is connected."
            );

        } catch (error) {

            console.error(
                "IQRANIX: Firebase settings load failed.",
                error
            );

            setStatus(
                elements.saveStatus,
                "Using saved device settings. Account sync is unavailable."
            );

        }

    }


    async function saveCloudSettings() {

        if (!currentUser) {

            return false;

        }

        try {

            const userRef = doc(
                db,
                COLLECTION,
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

        } catch (error) {

            console.error(
                "IQRANIX: Firebase settings save failed.",
                error
            );

            throw error;

        }

    }


    /* =====================================================
       7. RENDER SETTINGS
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

        if (!elements.adhanSelect) return;

        elements.adhanSelect.disabled =
            !settings.adhanEnabled;

        if (elements.previewButton) {

            elements.previewButton.disabled =
                !settings.adhanEnabled;

        }

    }


    /* =====================================================
       8. SETTINGS EVENTS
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
            "Changes updated on this device. Save to sync your account."
        );

        clearTimeout(saveTimeout);

        saveTimeout = setTimeout(() => {

            if (currentUser) {
                saveSettings(false);
            }

        }, 1200);

    }


    /* =====================================================
       9. SAVE SETTINGS
    ===================================================== */

    async function saveSettings(showMessage = true) {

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
                    "Your notification settings have been saved to your IQRANIX account.",
                    "#0B6E4F"
                );

            } else {

                setStatus(
                    elements.saveStatus,
                    "Saved on this device. Sign in to synchronise settings across devices.",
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

                }, 2000);

            }

        } catch (error) {

            console.error(error);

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
       10. PRAYER SCHEDULE READING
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
                location: window.iqranixPrayerLocation || null,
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
                "IQRANIX: Could not read prayer schedule.",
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

        /*
          The existing prayer engine does not currently
          publish a timestamp. If no date is available,
          use its available schedule rather than inventing
          a new prayer calculation.
        */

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

        if (typeof value === "object" && value !== null) {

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

        return events;

    }


    /* =====================================================
       11. NEXT PRAYER
    ===================================================== */

    function updateNextPrayer() {

        prayerSchedule = readPrayerSchedule();

        const events =
            getPrayerEvents(prayerSchedule);

        const now = new Date();

        const next = events.find(event => {
            return event.date > now;
        });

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
                "Prayer schedule received from IQRANIX."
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
                "Today's prayer times have passed. Refresh the prayer schedule for tomorrow."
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
            "Open the IQRANIX Home page to load your GPS prayer schedule."
        );

    }


    /* =====================================================
       12. CAPACITOR DETECTION
    ===================================================== */

    function detectNativeEnvironment() {

        const capacitor = window.Capacitor;

        isNative = Boolean(
            capacitor &&
            typeof capacitor.isNativePlatform === "function" &&
            capacitor.isNativePlatform()
        );

        nativeNotifications =
            capacitor?.Plugins?.LocalNotifications || null;

        return isNative;

    }


    /* =====================================================
       13. NOTIFICATION PERMISSION
    ===================================================== */

    async function checkNotificationPermission() {

        detectNativeEnvironment();

        if (isNative) {

            if (!nativeNotifications) {

                setStatus(
                    elements.permissionStatus,
                    "Android notification plugin is not connected."
                );

                return false;

            }

            try {

                const permission =
                    await nativeNotifications.checkPermissions();

                const granted =
                    permission.display === "granted";

                setStatus(
                    elements.permissionStatus,
                    granted
                        ? "Android notifications are enabled."
                        : "Android notification permission is not enabled."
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

        if (permission === "granted") {

            setStatus(
                elements.permissionStatus,
                "Browser notifications are enabled."
            );

            return true;

        }

        if (permission === "denied") {

            setStatus(
                elements.permissionStatus,
                "Notifications are blocked. Change permission in your browser settings."
            );

            return false;

        }

        setStatus(
            elements.permissionStatus,
            "Allow notifications to receive reminders on this device."
        );

        return false;

    }


    async function requestNotificationPermission() {

        detectNativeEnvironment();

        if (isNative) {

            if (!nativeNotifications) {

                setStatus(
                    elements.permissionStatus,
                    "Android Local Notifications plugin is not available."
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
                    "Android permission error:",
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
       14. BROWSER TEST NOTIFICATION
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
            "IQRANIX",
            {
                body: "Your notification setup is working. May Allah bless your day.",
                tag: "iqranix-test-notification"
            }
        );

        notification.onclick = () => {

            window.focus();

            notification.close();

        };

    }


    /* =====================================================
       15. ANDROID TEST NOTIFICATION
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
                    id: 900001,
                    title: "IQRANIX",
                    body: "Your notification setup is working. May Allah bless your day.",
                    schedule: {
                        at: new Date(Date.now() + 3000),
                        allowWhileIdle: true
                    }
                }
            ]
        });

    }


    /* =====================================================
       16. TEST NOTIFICATION
    ===================================================== */

    async function sendTestNotification() {

        if (elements.testButton) {
            elements.testButton.disabled = true;
        }

        setStatus(
            elements.testStatus,
            "Preparing test notification..."
        );

        try {

            detectNativeEnvironment();

            if (isNative) {

                await sendAndroidTestNotification();

                setStatus(
                    elements.testStatus,
                    "Test notification scheduled for this device.",
                    "#0B6E4F"
                );

            } else {

                await sendBrowserTestNotification();

                setStatus(
                    elements.testStatus,
                    "Test notification sent.",
                    "#0B6E4F"
                );

            }

        } catch (error) {

            console.error(error);

            setStatus(
                elements.testStatus,
                error.message || "Unable to send test notification.",
                "#b45309"
            );

        } finally {

            if (elements.testButton) {
                elements.testButton.disabled = false;
            }

        }

    }


    /* =====================================================
       17. ADHAN AUDIO
    ===================================================== */

    function getAdhanUrl() {

        const selected = settings.adhan;

        const filename =
            ADHAN_FILES[selected];

        if (!filename) return null;

        return new URL(
            ADHAN_PATH + filename,
            document.baseURI
        ).href;

    }


    async function previewAdhan() {

        if (!elements.audio) return;

        if (!settings.adhanEnabled) {

            setStatus(
                elements.audioStatus,
                "Enable Adhan notifications before previewing."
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

                elements.audio.pause();

                elements.audio.currentTime = 0;

                audioPlaying = false;

                setText(
                    elements.previewButton,
                    "▶ Preview Adhan"
                );

                setStatus(
                    elements.audioStatus,
                    "Preview stopped."
                );

                return;

            }

            elements.audio.pause();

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
                "Playing the selected Adhan."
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
                "Could not play recording. Check the audio file path and try again."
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
       18. ANDROID PRAYER SCHEDULER
    ===================================================== */

    async function cancelExistingAndroidNotifications() {

        if (!nativeNotifications) return;

        try {

            const pending =
                await nativeNotifications.getPending();

            const notifications =
                pending.notifications || [];

            if (!notifications.length) return;

            await nativeNotifications.cancel({
                notifications: notifications.map(item => ({
                    id: item.id
                }))
            });

        } catch (error) {

            console.warn(
                "IQRANIX: Could not cancel previous reminders.",
                error
            );

        }

    }


    async function scheduleAndroidPrayerNotifications() {

        if (!nativeNotifications) {

            return {
                success: false,
                message: "Android notification plugin is unavailable."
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
                message: "Notification permission is required."
            };

        }

        prayerSchedule = readPrayerSchedule();

        const events =
            getPrayerEvents(prayerSchedule);

        if (!events.length) {

            return {
                success: false,
                message: "No current prayer schedule is available."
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

            notifications.push({

                id: 910000 + index,

                title: `${event.name} Prayer`,

                body: settings.adhanEnabled
                    ? `It is time for ${event.name}. Remember Allah and prepare for Salah.`
                    : `Your ${event.name} prayer time has arrived.`,

                schedule: {
                    at: event.date,
                    allowWhileIdle: true
                },

                extra: {
                    prayer: event.prayer,
                    adhan: settings.adhan,
                    source: "IQRANIX"
                }

            });

        });


        await cancelExistingAndroidNotifications();

        if (!notifications.length) {

            return {
                success: true,
                message: "No remaining prayer reminders today."
            };

        }

        await nativeNotifications.schedule({
            notifications
        });

        return {
            success: true,
            message: `${notifications.length} prayer reminders scheduled for today.`
        };

    }


    /* =====================================================
       19. REFRESH NOTIFICATION SCHEDULE
    ===================================================== */

    async function refreshNotificationSchedule() {

        updateNextPrayer();

        detectNativeEnvironment();

        if (!isNative) {

            setStatus(
                elements.schedulerStatus,
                "Prayer schedule loaded. Background reminders require the Android app."
            );

            return;

        }

        if (!nativeNotifications) {

            setStatus(
                elements.schedulerStatus,
                "Android notification plugin is not connected to this build."
            );

            return;

        }

        try {

            const result =
                await scheduleAndroidPrayerNotifications();

            setStatus(
                elements.schedulerStatus,
                result.message,
                result.success ? "#0B6E4F" : "#d6b45c"
            );

        } catch (error) {

            console.error(
                "IQRANIX Android scheduling error:",
                error
            );

            setStatus(
                elements.schedulerStatus,
                "Unable to schedule Android prayer reminders."
            );

        }

    }


    /* =====================================================
       20. PRAYER SCHEDULE EVENTS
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

            if (
                event.key === PRAYER_SCHEDULE_KEY
            ) {

                updateNextPrayer();

                await refreshNotificationSchedule();

            }

        }
    );


    /* =====================================================
       21. PAGE VISIBILITY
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
       22. EVENT LISTENERS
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
                    "Audio file could not be loaded. Verify its location."
                );

            }
        );

    }


    /* =====================================================
       23. FIREBASE AUTHENTICATION
    ===================================================== */

    onAuthStateChanged(
        auth,
        async user => {

            currentUser = user || null;

            if (user) {

                console.log(
                    "IQRANIX notification account:",
                    user.uid
                );

                await loadCloudSettings(user);

            } else {

                settings = loadLocalSettings();

                renderSettings();

                setStatus(
                    elements.saveStatus,
                    "Using device settings. Sign in to synchronise your preferences."
                );

            }

            dispatchSettingsEvent();

        }
    );


    /* =====================================================
       24. INITIALIZE
    ===================================================== */

    async function initialize() {

        settings = loadLocalSettings();

        renderSettings();

        detectNativeEnvironment();

        updateNextPrayer();

        await checkNotificationPermission();

        console.log(
            "IQRANIX Notifications initialized."
        );

    }


    /* =====================================================
       25. PUBLIC API
    ===================================================== */

    window.IqranixNotifications = {

        getSettings() {
            return clone(settings);
        },

        getPrayerSchedule() {
            return prayerSchedule || readPrayerSchedule();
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

        stopAdhan() {
            stopAdhan();
        }

    };


    initialize();


})();
