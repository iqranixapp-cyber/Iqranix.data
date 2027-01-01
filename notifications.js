/* ============================================================
   IQRANIX — PREMIUM ISLAMIC NOTIFICATIONS ENGINE
   COMPLETE REPLACEMENT

   Calculation: AlAdhan method 3 / Asr school 0
   Firebase: SDK 12.17.1
   Native reminders: Capacitor Local Notifications
   Full Adhan playback: IqrAdhan Android native service

   Full selected Adhan recordings are scheduled separately from
   silent reminder notifications. Android exact-alarm permission
   and device background policies still apply.
   ============================================================ */

import { auth, db } from "./firebase-config.js";
import { doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

(() => {
    "use strict";

    const SETTINGS_KEY = "iqranixNotificationSettings";
    const SCHEDULE_KEY = "iqranixPrayerSchedule";
    const ADHAN_PATH = "resources/adhan/";
    const CHANNEL_ID = "iqranix-prayer-reminders-silent";
    const FIRST_NOTIFICATION_ID = 910000;
    const TEST_NOTIFICATION_ID = 900001;
    const METHOD = 3;
    const SCHOOL = 0;

    const PRAYERS = [
        { key: "fajr", label: "Fajr", timeKey: "Fajr", id: 0 },
        { key: "dhuhr", label: "Dhuhr", timeKey: "Dhuhr", id: 1 },
        { key: "asr", label: "Asr", timeKey: "Asr", id: 2 },
        { key: "maghrib", label: "Maghrib", timeKey: "Maghrib", id: 3 },
        { key: "isha", label: "Isha", timeKey: "Isha", id: 4 }
    ];

    const ADHANS = {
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
        selectedAdhan: "istanbul",
        prayers: { fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true }
    };

    const $ = id => document.getElementById(id);
    const status = (id, message) => {
        const el = $(id);
        if (el) el.textContent = message;
    };
    const safeJson = value => {
        try { return JSON.parse(value); } catch { return null; }
    };

    let settings = structuredClone(DEFAULT_SETTINGS);
    let currentUser = null;
    let saveTimer = null;
    let scheduleBusy = false;

    function mergeSettings(raw) {
        const source = raw && typeof raw === "object" ? raw : {};
        const prayerSource = source.prayers && typeof source.prayers === "object" ? source.prayers : {};
        const merged = {
            notificationsEnabled: source.notificationsEnabled !== false,
            adhanEnabled: source.adhanEnabled !== false,
            selectedAdhan: ADHANS[source.selectedAdhan] ? source.selectedAdhan : DEFAULT_SETTINGS.selectedAdhan,
            prayers: {}
        };
        PRAYERS.forEach(prayer => {
            merged.prayers[prayer.key] = prayerSource[prayer.key] !== false;
        });
        return merged;
    }

    function readLocalSettings() {
        const stored = safeJson(localStorage.getItem(SETTINGS_KEY));
        if (stored) settings = mergeSettings(stored);
    }

    function writeLocalSettings() {
        try {
            localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
        } catch (error) {
            console.warn("[IQRANIX Notifications] Local settings could not be saved.", error);
        }
    }

    function renderSettings() {
        if ($("prayer-notifications-toggle")) $("prayer-notifications-toggle").checked = settings.notificationsEnabled;
        if ($("adhan-toggle")) $("adhan-toggle").checked = settings.adhanEnabled;
        if ($("adhan-select")) $("adhan-select").value = settings.selectedAdhan;
        const stopAdhanButton = $("stop-adhan-button");
        if (stopAdhanButton) stopAdhanButton.hidden = !settings.adhanEnabled;
        document.querySelectorAll(".prayer-toggle").forEach(input => {
            input.checked = settings.prayers[input.dataset.prayer] !== false;
        });
    }

    function describeCloudError(error) {
        const rawCode = typeof error?.code === "string" ? error.code : "unknown";
        const code = rawCode.replace(/^firestore\//, "");
        const messages = {
            "permission-denied": "Firestore denied this account's settings write.",
            "unauthenticated": "Your sign-in session is no longer valid.",
            "unavailable": "Firebase is temporarily unreachable. Check the connection.",
            "deadline-exceeded": "Firebase did not respond in time.",
            "failed-precondition": "The Firebase project is not ready for this write.",
            "not-found": "The target account document could not be found.",
            "resource-exhausted": "Firebase temporarily rejected the request due to quota or rate limits."
        };
        return { code, message: messages[code] || (error?.message || "An unexpected Firebase error occurred.") };
    }

    async function loadCloudSettings() {
        const user = auth.currentUser;
        if (!user) return false;
        try {
            const snapshot = await getDoc(doc(db, "users", user.uid));
            const data = snapshot.exists() ? snapshot.data() : {};
            if (data.notificationSettings && typeof data.notificationSettings === "object") {
                settings = mergeSettings(data.notificationSettings);
                writeLocalSettings();
                renderSettings();
                return true;
            }
        } catch (error) {
            const detail = describeCloudError(error);
            console.warn(`[IQRANIX Notifications] Cloud settings read failed (${detail.code}); local settings retained.`, error);
        }
        return false;
    }

    async function saveCloudSettings() {
        // Use the live Firebase auth state; the page observer can briefly lag.
        const user = auth.currentUser;
        if (!user) {
            const error = new Error("Sign in again before syncing notification settings.");
            error.code = "unauthenticated";
            throw error;
        }

        const userRef = doc(db, "users", user.uid);
        const cloudSettings = {
            ...mergeSettings(settings),
            updatedAt: serverTimestamp()
        };

        await setDoc(userRef, { notificationSettings: cloudSettings }, { merge: true });
        return true;
    }

    function collectSettings() {
        settings.notificationsEnabled = $("prayer-notifications-toggle")?.checked !== false;
        settings.adhanEnabled = $("adhan-toggle")?.checked !== false;
        settings.selectedAdhan = ADHANS[$("adhan-select")?.value] ? $("adhan-select").value : "istanbul";
        document.querySelectorAll(".prayer-toggle").forEach(input => {
            settings.prayers[input.dataset.prayer] = input.checked;
        });
        settings = mergeSettings(settings);
    }

    function getNativePlugin() {
        return window.IqranixNativeNotifications ||
            window.Capacitor?.Plugins?.LocalNotifications ||
            window.Capacitor?.Plugins?.LocalNotification;
    }

    function getFullAdhanPlugin() {
        // The native Capacitor plugin is registered as "IqrAdhan".
        // Keep the explicit legacy bridge as first priority for compatibility.
        return window.IqranixFullAdhan ||
            window.Capacitor?.Plugins?.IqrAdhan ||
            null;
    }

    async function nativeCall(method, args) {
        const plugin = getNativePlugin();
        if (!plugin || typeof plugin[method] !== "function") {
            throw new Error("Native notification bridge is not available in this app build.");
        }
        return plugin[method](args);
    }

    async function cancelFullAdhan() {
        const fullAdhan = getFullAdhanPlugin();
        if (!fullAdhan || typeof fullAdhan.cancelAll !== "function") return false;
        await fullAdhan.cancelAll();
        return true;
    }

    function isNativeApp() {
        return !!(window.Capacitor?.isNativePlatform?.() ||
            window.IqranixNativeNotifications ||
            window.IqranixFullAdhan);
    }

    async function checkPermission() {
        if (isNativeApp()) {
            try {
                const result = await nativeCall("checkPermissions");
                const display = result?.display || result?.receive || result?.notifications;
                const granted = display === "granted" || display === true || result?.granted === true;
                status("notification-status", granted
                    ? "Notifications are allowed on this device."
                    : "Notification permission is not enabled yet.");
                const button = $("notification-permission-button");
                if (button) button.textContent = granted ? "Enabled" : "Enable";
                return granted;
            } catch (error) {
                status("notification-status", "Native permission status is unavailable. Try enabling notifications in Android settings.");
                const button = $("notification-permission-button");
                if (button) button.textContent = "Check";
                return false;
            }
        }

        if (!("Notification" in window)) {
            status("notification-status", "This browser does not support notifications.");
            const button = $("notification-permission-button");
            if (button) button.textContent = "Unavailable";
            return false;
        }
        const granted = Notification.permission === "granted";
        status("notification-status",
            granted ? "Browser notifications are allowed." :
            Notification.permission === "denied" ? "Notifications are blocked in browser settings." :
            "Allow notifications to receive reminders while this page is available.");
        const button = $("notification-permission-button");
        if (button) button.textContent = granted ? "Enabled" : "Enable";
        return granted;
    }

    async function requestPermission() {
        const button = $("notification-permission-button");
        if (button) button.disabled = true;
        try {
            if (isNativeApp()) {
                let result;
                try {
                    result = await nativeCall("requestPermissions");
                } catch {
                    result = await nativeCall("requestPermissions", { permissions: ["receive"] });
                }
                const granted = result?.display === "granted" || result?.receive === "granted" ||
                    result?.granted === true || result?.display === true;
                status("notification-status", granted
                    ? "Notifications are allowed on this device."
                    : "Permission was not granted. Check Android app settings.");
            } else if ("Notification" in window) {
                const permission = await Notification.requestPermission();
                status("notification-status", permission === "granted"
                    ? "Browser notifications are allowed."
                    : "Notification permission was not granted.");
            } else {
                status("notification-status", "This browser does not support notifications.");
            }
        } catch (error) {
            status("notification-status", error.message || "Could not request notification permission.");
        } finally {
            if (button) button.disabled = false;
            await checkPermission();
        }
    }

    function parsePrayerTime(value, date) {
        if (!value || typeof value !== "string") return null;
        const match = value.match(/(\d{1,2}):(\d{2})/);
        if (!match) return null;
        const result = new Date(
            date.getFullYear(), date.getMonth(), date.getDate(),
            Number(match[1]), Number(match[2]), 0, 0
        );
        return Number.isNaN(result.getTime()) ? null : result;
    }

    function dateKey(date) {
        return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    }

    function normalizeSchedule(raw) {
        if (!raw || typeof raw !== "object") return null;
        const timings = raw.timings || raw.prayerTimes || raw;
        const result = {};
        PRAYERS.forEach(prayer => {
            const value = timings[prayer.timeKey] ?? timings[prayer.key];
            if (typeof value === "string") result[prayer.key] = value;
        });
        if (!PRAYERS.some(prayer => result[prayer.key])) return null;
        const latitude = Number(raw.latitude ?? raw.lat ?? raw.coordinates?.latitude);
        const longitude = Number(raw.longitude ?? raw.lng ?? raw.lon ?? raw.coordinates?.longitude);
        return {
            date: raw.date || raw.dateKey || dateKey(new Date()),
            timings: result,
            latitude: Number.isFinite(latitude) ? latitude : null,
            longitude: Number.isFinite(longitude) ? longitude : null,
            tomorrowTimings: raw.tomorrowTimings && typeof raw.tomorrowTimings === "object"
                ? Object.fromEntries(PRAYERS.map(prayer => [prayer.key, raw.tomorrowTimings[prayer.timeKey] ?? raw.tomorrowTimings[prayer.key]]).filter(([, value]) => typeof value === "string"))
                : null,
            source: raw.source || "IQRANIX shared prayer schedule"
        };
    }

    function getAvailableSchedule() {
        const candidates = [
            window.iqranixPrayerData,
            window.iqranixPrayerTimes,
            safeJson(localStorage.getItem(SCHEDULE_KEY))
        ];
        for (const candidate of candidates) {
            const normalized = normalizeSchedule(candidate);
            if (normalized) return normalized;
        }
        return null;
    }

    async function fetchAlAdhanSchedule(date, latitude, longitude) {
        const timestamp = Math.floor(
            new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12).getTime() / 1000
        );
        const url = `https://api.aladhan.com/v1/timings/${timestamp}?latitude=${encodeURIComponent(latitude)}&longitude=${encodeURIComponent(longitude)}&method=${METHOD}&school=${SCHOOL}`;
        const response = await fetch(url, { cache: "no-store" });
        if (!response.ok) throw new Error(`Prayer time service returned ${response.status}.`);
        const json = await response.json();
        if (json.code !== 200 || !json.data?.timings) {
            throw new Error("Prayer time service returned an invalid schedule.");
        }
        return {
            date: dateKey(date),
            timings: Object.fromEntries(PRAYERS.map(prayer => [prayer.key, json.data.timings[prayer.timeKey]])),
            latitude,
            longitude,
            source: "AlAdhan Method 3 / Asr School 0"
        };
    }

    async function ensurePrayerSchedule() {
        const existing = getAvailableSchedule();
        if (existing) return existing;
        if (!navigator.geolocation) throw new Error("Location services are unavailable. Open IQRANIX Home to load prayer times.");

        const position = await new Promise((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(resolve, reject, {
                enableHighAccuracy: true, timeout: 20000, maximumAge: 300000
            });
        });
        const latitude = position.coords.latitude;
        const longitude = position.coords.longitude;
        const todayDate = new Date();
        const tomorrowDate = new Date(todayDate);
        tomorrowDate.setDate(tomorrowDate.getDate() + 1);
        const results = await Promise.allSettled([
            fetchAlAdhanSchedule(todayDate, latitude, longitude),
            fetchAlAdhanSchedule(tomorrowDate, latitude, longitude)
        ]);
        if (results[0].status !== "fulfilled") {
            throw results[0].reason || new Error("Today’s prayer schedule could not be loaded.");
        }
        const today = results[0].value;
        const tomorrow = results[1].status === "fulfilled" ? results[1].value : null;
        const payload = { ...today, tomorrowTimings: tomorrow?.timings || null };
        try { localStorage.setItem(SCHEDULE_KEY, JSON.stringify(payload)); }
        catch (error) { console.warn("[IQRANIX Notifications] Local prayer schedule could not be cached.", error); }
        window.dispatchEvent(new CustomEvent("iqranixPrayerScheduleUpdated", { detail: payload }));
        return normalizeSchedule(payload);
    }

    function getUpcomingEvents() {
        const schedule = getAvailableSchedule();
        if (!schedule) return [];
        const today = new Date();
        const events = [];
        const todayKey = dateKey(today);
        if (schedule.date === todayKey || !schedule.date) {
            PRAYERS.forEach(prayer => {
                const at = parsePrayerTime(schedule.timings[prayer.key], today);
                if (at) events.push({ ...prayer, at, date: todayKey });
            });
        }
        return events;
    }

    function findNextPrayer() {
        const now = new Date();
        const events = getUpcomingEvents()
            .filter(event => event.at > now)
            .sort((a, b) => a.at - b.at);
        if (events.length) return events[0];

        const schedule = getAvailableSchedule();
        if (schedule) {
            const tomorrow = new Date();
            tomorrow.setDate(tomorrow.getDate() + 1);
            const tomorrowTimes = schedule.tomorrowTimings || schedule.timings;
            for (const prayer of PRAYERS) {
                const at = parsePrayerTime(tomorrowTimes[prayer.key], tomorrow);
                if (at) return { ...prayer, at, date: dateKey(tomorrow) };
            }
        }
        return null;
    }

    function formatTime(date) {
        return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(date);
    }

    function updateNextPrayer() {
        const next = findNextPrayer();
        if (!next) {
            status("next-prayer-name", "Prayer schedule unavailable");
            status("next-prayer-time", "--:--");
            status("scheduler-status", "Open IQRANIX Home and allow location access to load your shared prayer schedule.");
            return;
        }
        status("next-prayer-name", next.label);
        status("next-prayer-time", formatTime(next.at));
        status("scheduler-status",
            `${next.date === dateKey(new Date()) ? "Today" : "Tomorrow"} • ${next.label} is next. Android scheduling depends on device permissions and battery settings.`);
    }

    function getPrayerReminder(prayerKey) {
        const reminders = {
            fajr: "“The recitation of dawn is ever witnessed.” — Qur’an 17:78. Begin your day with Fajr and remembrance of Allah.",
            dhuhr: "“Establish prayer at the decline of the sun...” — Qur’an 17:78. Pause your day for Dhuhr and turn back to Allah.",
            asr: "“Guard strictly the prayers, especially the middle prayer.” — Qur’an 2:238. Protect your Asr from the day’s distractions.",
            maghrib: "“Establish prayer at the two ends of the day and in the early part of the night.” — Qur’an 11:114. Welcome Maghrib with gratitude.",
            isha: "The Prophet ﷺ taught that Isha and Fajr carry great reward for those who attend them. — Sahih al-Bukhari 657. End your day with Isha."
        };
        return reminders[prayerKey] || "It is time to pause, remember Allah and establish your prayer.";
    }

    function makeNotificationEvents(todaySchedule, tomorrowSchedule) {
        const now = new Date();
        const events = [];
        [todaySchedule, tomorrowSchedule].forEach((schedule, dayIndex) => {
            if (!schedule) return;
            const date = new Date();
            date.setDate(date.getDate() + dayIndex);
            PRAYERS.forEach(prayer => {
                if ((!settings.notificationsEnabled && !settings.adhanEnabled) || !settings.prayers[prayer.key]) return;
                const at = parsePrayerTime(schedule.timings[prayer.key], date);
                if (!at || at <= now) return;
                events.push({
                    id: FIRST_NOTIFICATION_ID + dayIndex * 10 + prayer.id,
                    key: prayer.key,
                    at,
                    title: `${prayer.label} prayer`,
                    body: getPrayerReminder(prayer.key),
                    schedule: { at },
                    channelId: CHANNEL_ID,
                    extra: {
                        iqranix: true,
                        prayer: prayer.key,
                        selectedAdhan: settings.selectedAdhan
                    }
                });
            });
        });
        return events;
    }

    async function ensureNativeChannel() {
        const plugin = getNativePlugin();
        if (!plugin || typeof plugin.createChannel !== "function") return;
        try {
            await plugin.createChannel({
                id: CHANNEL_ID,
                name: "IQRANIX Prayer Reminders (Silent)",
                description: "Silent reminder notifications. The selected full Adhan is played separately.",
                importance: 2,
                visibility: 1,
                sound: null,
                vibration: false,
                lights: false
            });
        } catch (error) {
            console.warn("[IQRANIX Notifications] Silent channel setup:", error);
        }
    }

    async function cancelExistingAndroidNotifications() {
        const plugin = getNativePlugin();
        if (!plugin) return;
        try {
            const pending = await plugin.getPending();
            const list = pending?.notifications || pending || [];
            const ids = Array.isArray(list)
                ? list.map(item => item.id).filter(id =>
                    Number(id) >= FIRST_NOTIFICATION_ID && Number(id) < FIRST_NOTIFICATION_ID + 20
                )
                : [];
            if (ids.length && typeof plugin.cancel === "function") {
                await plugin.cancel({ notifications: ids.map(id => ({ id })) });
            }
        } catch (error) {
            console.warn("[IQRANIX Notifications] Existing reminders could not be inspected/cancelled.", error);
        }
    }

    async function scheduleFullAdhan(events) {
        const fullAdhan = getFullAdhanPlugin();
        if (!settings.adhanEnabled) {
            await cancelFullAdhan();
            return { scheduled: 0, disabled: true };
        }
        if (!fullAdhan ||
            (typeof fullAdhan.schedule !== "function" &&
             typeof fullAdhan.schedulePrayer !== "function")) {
            return { scheduled: 0, unavailable: true };
        }

        const permission = await fullAdhan.exactAlarmPermission();
        if (permission?.allowed !== true) {
            await cancelFullAdhan();
            return { scheduled: 0, permissionRequired: true };
        }

        await cancelFullAdhan();
        let scheduled = 0;
        for (const event of events) {
            // Keep the event contract explicit: makeNotificationEvents supplies
            // both the prayer key and a Date instance as "at".
            const prayerTime = event?.at instanceof Date ? event.at : null;
            if (!event?.key || !prayerTime || Number.isNaN(prayerTime.getTime())) {
                console.warn("[IQRANIX Notifications] Skipping an invalid full-Adhan event.", event);
                continue;
            }
            if (prayerTime.getTime() <= Date.now()) continue;
            const scheduleArgs = {
                prayer: event.key,
                adhan: settings.selectedAdhan,
                at: prayerTime.getTime()
            };
            // Native IqrAdhanPlugin exposes schedule(); older bridge builds
            // may expose schedulePrayer(). Support both without double scheduling.
            if (typeof fullAdhan.schedule === "function") {
                await fullAdhan.schedule(scheduleArgs);
            } else {
                await fullAdhan.schedulePrayer(scheduleArgs);
            }
            scheduled += 1;
        }
        return { scheduled };
    }

    async function scheduleNativeReminders() {
        let current = getAvailableSchedule();
        if (!current) {
            try {
                current = await ensurePrayerSchedule();
            } catch (error) {
                status("scheduler-status", error.message || "Waiting for your location-based prayer schedule.");
                return;
            }
        }

        let today = current;
        if (today.date && today.date !== dateKey(new Date())) {
            if (today.latitude == null || today.longitude == null) {
                status("scheduler-status", "The saved prayer schedule is out of date. Refresh prayer times from IQRANIX Home.");
                return;
            }
            today = await fetchAlAdhanSchedule(new Date(), today.latitude, today.longitude);
        }

        let tomorrow = null;
        if (today.latitude != null && today.longitude != null) {
            const tomorrowDate = new Date();
            tomorrowDate.setDate(tomorrowDate.getDate() + 1);
            tomorrow = await fetchAlAdhanSchedule(tomorrowDate, today.latitude, today.longitude);
        }

        const events = makeNotificationEvents(today, tomorrow);
        const reminderEvents = settings.notificationsEnabled ? events : [];
        const plugin = getNativePlugin();

        // Silent reminder notifications and full Adhan playback are separate
        // schedules. Turning off reminders must not cancel a selected Adhan.
        if (reminderEvents.length) {
            await ensureNativeChannel();
            await cancelExistingAndroidNotifications();
        } else {
            await cancelExistingAndroidNotifications();
        }

        let reminderError = "";
        if (reminderEvents.length) {
            if (!plugin || typeof plugin.schedule !== "function") {
                reminderError = "The Android local-notification plugin is unavailable.";
            } else {
                try {
                    await plugin.schedule({ notifications: reminderEvents });
                } catch (error) {
                    reminderError = error?.message || "Android could not schedule silent reminders.";
                    console.error("[IQRANIX Notifications] Silent reminder scheduling failed:", error);
                }
            }
        }

        let adhanResult = { scheduled: 0, disabled: true };
        try {
            adhanResult = await scheduleFullAdhan(events);
        } catch (error) {
            console.error("[IQRANIX Notifications] Full Adhan scheduling failed:", error);
            await cancelFullAdhan().catch(() => {});
            adhanResult = { scheduled: 0, error: error.message || "unknown error" };
        }

        const exactAlarmButton = $("exact-alarm-button");
        if (exactAlarmButton) {
            exactAlarmButton.hidden = !(settings.adhanEnabled && adhanResult.permissionRequired);
        }

        const reminderSummary = settings.notificationsEnabled
            ? (reminderError
                ? `Silent reminders could not be scheduled: ${reminderError}`
                : `${reminderEvents.length} silent reminders scheduled.`)
            : "Silent reminders are turned off.";

        let adhanSummary;
        if (!settings.adhanEnabled) {
            adhanSummary = "Full Adhan playback is turned off.";
        } else if (adhanResult.permissionRequired) {
            adhanSummary = "Allow IQRANIX exact alarms in Android Settings → Apps → Special app access → Alarms & reminders.";
        } else if (adhanResult.unavailable) {
            adhanSummary = "Full Adhan playback is not connected in this installed app build.";
        } else if (adhanResult.error) {
            adhanSummary = `Full Adhan setup failed: ${adhanResult.error}`;
        } else {
            adhanSummary = `${adhanResult.scheduled} full Adhan alarm${adhanResult.scheduled === 1 ? "" : "s"} scheduled.`;
        }

        status("scheduler-status", `${reminderSummary} ${adhanSummary} Android delivery remains subject to alarm permission and device battery policies.`);
    }

    async function refreshScheduleAndScheduler() {
        if (scheduleBusy) return;
        scheduleBusy = true;
        try {
            if (!getAvailableSchedule()) {
                try { await ensurePrayerSchedule(); }
                catch (error) {
                    status("scheduler-status", error.message || "Waiting for your location-based prayer schedule.");
                }
            }
            updateNextPrayer();
            if (!getAvailableSchedule()) return;
            if (isNativeApp()) {
                await scheduleNativeReminders();
            } else {
                status("scheduler-status",
                    "Browser reminders can be tested here, but background prayer scheduling and full Adhan playback require the IQRANIX Android app.");
            }
        } catch (error) {
            console.error("[IQRANIX Notifications] Scheduler refresh failed:", error);
            status("scheduler-status", error.message || "Could not refresh the prayer reminder schedule.");
        } finally {
            scheduleBusy = false;
        }
    }

    function previewAdhan() {
        const key = $("adhan-select")?.value || settings.selectedAdhan;
        const file = ADHANS[key];
        const audio = $("adhan-audio");
        if (!file || !audio) return;

        if (!audio.paused) {
            audio.pause();
            audio.currentTime = 0;
            status("adhan-preview-status", "Preview stopped.");
            const button = $("preview-adhan");
            if (button) button.innerHTML = "<span aria-hidden=\"true\">▶</span> Preview Adhan";
            return;
        }

        audio.src = new URL(`${ADHAN_PATH}${file}`, document.baseURI).href;
        audio.load();
        audio.play().then(() => {
            status("adhan-preview-status", `Playing ${key === "aqsa" ? "Al-Aqsa" : key} Adhan preview.`);
            const button = $("preview-adhan");
            if (button) button.innerHTML = "<span aria-hidden=\"true\">Ⅱ</span> Stop Preview";
        }).catch(error => {
            console.warn("[IQRANIX Notifications] Audio preview failed:", error);
            status("adhan-preview-status", "Could not play this audio. Check that the MP3 exists in resources/adhan/.");
        });
    }

    function showTestResult(message) {
        status("test-notification-status", message);
    }

    async function sendTestNotification() {
        const button = $("test-notification-button");
        if (button) button.disabled = true;
        showTestResult("Checking notification permission...");
        try {
            if (isNativeApp()) {
                const permission = await checkPermission();
                if (!permission) throw new Error("Allow notifications first, then try the test again.");
                const plugin = getNativePlugin();
                if (!plugin) throw new Error("The Android notification plugin is unavailable.");
                await ensureNativeChannel();
                await plugin.schedule({
                    notifications: [{
                        id: TEST_NOTIFICATION_ID,
                        title: "IQRANIX notification test",
                        body: "Your device can receive IQRANIX notifications.",
                        schedule: { at: new Date(Date.now() + 1500) },
                        channelId: CHANNEL_ID
                    }]
                });
                showTestResult("Silent test notification submitted. It should arrive shortly if Android permits it.");
            } else {
                if (!("Notification" in window)) throw new Error("This browser does not support notifications.");
                if (Notification.permission !== "granted") throw new Error("Enable browser notifications first.");
                new Notification("IQRANIX notification test", {
                    body: "Your browser can display IQRANIX notifications.",
                    icon: "iqranix-logo.png"
                });
                showTestResult("Browser test notification sent.");
            }
        } catch (error) {
            showTestResult(error.message || "The test notification could not be sent.");
        } finally {
            if (button) button.disabled = false;
        }
    }

    async function saveSettings() {
        const button = $("save-notification-settings");
        if (button) button.disabled = true;
        status("save-status", "Saving your preferences...");
        collectSettings();
        writeLocalSettings();

        try {
            if (auth.currentUser) {
                await saveCloudSettings();
                status("save-status", "Preferences saved to this device and your IQRANIX account.");
            } else {
                status("save-status", "Saved on this device. Sign in to sync these preferences to your IQRANIX account.");
            }
        } catch (error) {
            const detail = describeCloudError(error);
            console.error(`[IQRANIX Notifications] Cloud save failed (${detail.code}):`, error);
            status("save-status", `Saved on this device. Cloud sync failed (${detail.code}): ${detail.message}`);
        }

        try {
            await refreshScheduleAndScheduler();
        } catch (error) {
            console.error("[IQRANIX Notifications] Prayer scheduler refresh failed after saving settings:", error);
        } finally {
            if (button) button.disabled = false;
        }
    }

    function scheduleAutosave() {
        collectSettings();
        writeLocalSettings();
        status("save-status", "Changes saved on this device. Select Save to sync with your IQRANIX account.");
        clearTimeout(saveTimer);
        saveTimer = setTimeout(async () => {
            if (auth.currentUser) {
                try {
                    await saveCloudSettings();
                    status("save-status", "Preferences synced to your IQRANIX account.");
                } catch (error) {
                    const detail = describeCloudError(error);
                    console.error(`[IQRANIX Notifications] Automatic cloud sync failed (${detail.code}):`, error);
                    status("save-status", `Local changes are safe. Cloud sync failed (${detail.code}): ${detail.message}`);
                }
            }
            await refreshScheduleAndScheduler();
        }, 900);
    }

    function bindEvents() {
        $("notification-permission-button")?.addEventListener("click", requestPermission);
        $("preview-adhan")?.addEventListener("click", previewAdhan);
        $("test-notification-button")?.addEventListener("click", sendTestNotification);
        $("save-notification-settings")?.addEventListener("click", saveSettings);
        $("stop-adhan-button")?.addEventListener("click", async () => {
            const button = $("stop-adhan-button");
            if (button) button.disabled = true;
            try {
                const fullAdhan = getFullAdhanPlugin();
                if (!fullAdhan?.stop) {
                    throw new Error("The Adhan stop control is unavailable in this app build.");
                }
                await fullAdhan.stop();
                status("scheduler-status", "The currently playing Adhan has been stopped.");
                if (button) button.hidden = true;
            } catch (error) {
                status("scheduler-status", error.message || "Could not stop the Adhan.");
            } finally {
                if (button) button.disabled = false;
            }
        });
        $("exact-alarm-button")?.addEventListener("click", async () => {
            const button = $("exact-alarm-button");
            if (button) button.disabled = true;
            try {
                const fullAdhan = getFullAdhanPlugin();
                if (!fullAdhan?.openExactAlarmSettings) throw new Error("Open Android Settings → Apps → IQRANIX → Alarms & reminders to allow exact alarms.");
                await fullAdhan.openExactAlarmSettings();
                status("scheduler-status", "Android alarm settings opened. Enable exact alarms for IQRANIX, then return here.");
            } catch (error) {
                status("scheduler-status", error.message || "Could not open exact-alarm settings.");
            } finally {
                if (button) button.disabled = false;
            }
        });

        ["prayer-notifications-toggle", "adhan-toggle", "adhan-select"].forEach(id => {
            $(id)?.addEventListener("change", scheduleAutosave);
        });
        document.querySelectorAll(".prayer-toggle").forEach(input => {
            input.addEventListener("change", scheduleAutosave);
        });

        $("adhan-audio")?.addEventListener("ended", () => {
            status("adhan-preview-status", "Preview finished.");
            const button = $("preview-adhan");
            if (button) button.innerHTML = "<span aria-hidden=\"true\">▶</span> Preview Adhan";
        });
        $("adhan-audio")?.addEventListener("error", () => {
            status("adhan-preview-status", "Audio file could not be loaded. Verify the MP3 filename and resources/adhan/ path.");
            const button = $("preview-adhan");
            if (button) button.innerHTML = "<span aria-hidden=\"true\">▶</span> Preview Adhan";
        });

        window.addEventListener("iqranixNativeNotificationsReady", async () => {
            await checkPermission();
            await refreshScheduleAndScheduler();
        });
        window.addEventListener("iqranixPrayerScheduleUpdated", () => {
            updateNextPrayer();
            refreshScheduleAndScheduler();
        });
        window.addEventListener("storage", event => {
            if (event.key === SCHEDULE_KEY) {
                updateNextPrayer();
                refreshScheduleAndScheduler();
            }
        });
    }

    async function initialize() {
        readLocalSettings();
        renderSettings();
        bindEvents();
        await checkPermission();
        updateNextPrayer();

        onAuthStateChanged(auth, async user => {
            currentUser = user || null;
            if (currentUser) {
                const cloudLoaded = await loadCloudSettings();
                if (!cloudLoaded) {
                    try {
                        await saveCloudSettings();
                    } catch (error) {
                        const detail = describeCloudError(error);
                        console.warn(`[IQRANIX Notifications] Initial cloud sync failed (${detail.code}); local settings retained.`, error);
                        status("save-status", `Saved on this device. Initial cloud sync failed (${detail.code}): ${detail.message}`);
                    }
                }
            }
            await refreshScheduleAndScheduler();
        });

        document.addEventListener("visibilitychange", () => {
            if (!document.hidden) {
                checkPermission();
                updateNextPrayer();
                refreshScheduleAndScheduler();
            }
        });
    }

    initialize().catch(error => {
        console.error("[IQRANIX Notifications] Initialization failed:", error);
        status("scheduler-status", "Notifications could not initialize. Check the console and Firebase configuration.");
    });

    window.IQRANIXNotifications = {
        getSettings: () => structuredClone(settings),
        refresh: refreshScheduleAndScheduler,
        save: saveSettings,
        previewAdhan,
        checkPermission,
        openExactAlarmSettings: async () => {
            const fullAdhan = getFullAdhanPlugin();
            if (!fullAdhan || typeof fullAdhan.openExactAlarmSettings !== "function") {
                throw new Error("Exact-alarm settings are available in the IQRANIX Android app.");
            }
            return fullAdhan.openExactAlarmSettings();
        },
        exactAlarmPermission: async () => {
            const fullAdhan = getFullAdhanPlugin();
            if (!fullAdhan || typeof fullAdhan.exactAlarmPermission !== "function") {
                return { available: false, allowed: false };
            }
            return fullAdhan.exactAlarmPermission();
        }
    };
})();
