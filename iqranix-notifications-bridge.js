"use strict";

import { registerPlugin } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import { FirebaseMessaging } from "@capacitor-firebase/messaging";

/* ============================================================
   IQRANIX — ANDROID NOTIFICATION + FULL ADHAN BRIDGE
   Capacitor 8
   Local Notifications 8.3.x
   Firebase Messaging 8.x
   Native plugin: IqrAdhan
============================================================ */

const NativeNotifications = LocalNotifications;
const NativeMessaging = FirebaseMessaging;
const NativeAdhan = registerPlugin("IqrAdhan");

window.IqranixNativeNotifications = NativeNotifications;
window.IqranixNativeMessaging = NativeMessaging;

/* ============================================================
   1. NATIVE FULL ADHAN API
============================================================ */

const FullAdhan = {
    available: !!NativeAdhan,

    async schedulePrayer({ prayer, adhan, at } = {}) {
        if (!prayer || !adhan || !Number.isFinite(Number(at))) {
            throw new Error("Prayer, Adhan recording and alarm time are required.");
        }
        if (!NativeAdhan || typeof NativeAdhan.schedule !== "function") {
            throw new Error("The IQRANIX native Adhan service is not available in this app build.");
        }
        return NativeAdhan.schedule({
            prayer: String(prayer).toLowerCase(),
            adhan: String(adhan).toLowerCase(),
            at: Number(at)
        });
    },

    async cancelAll() {
        if (!NativeAdhan || typeof NativeAdhan.cancelAll !== "function") {
            return { cancelled: false, unavailable: true };
        }
        return NativeAdhan.cancelAll();
    },

    async stop() {
        if (!NativeAdhan || typeof NativeAdhan.stop !== "function") {
            return { stopped: false, unavailable: true };
        }
        return NativeAdhan.stop();
    },

    async exactAlarmPermission() {
        if (!NativeAdhan || typeof NativeAdhan.exactAlarmPermission !== "function") {
            return { allowed: false, unavailable: true };
        }
        return NativeAdhan.exactAlarmPermission();
    },

    async openExactAlarmSettings() {
        if (!NativeAdhan || typeof NativeAdhan.openExactAlarmSettings !== "function") {
            throw new Error("The native exact-alarm settings action is unavailable.");
        }
        return NativeAdhan.openExactAlarmSettings();
    }
};

window.IqranixFullAdhan = FullAdhan;

/* ============================================================
   2. CHECK NOTIFICATION PERMISSIONS
============================================================ */

async function checkNotificationPermissions() {
    const [local, remote] = await Promise.all([
        NativeNotifications.checkPermissions(),
        NativeMessaging.checkPermissions()
    ]);

    return {
        local,
        remote,
        localGranted: local.display === "granted",
        remoteGranted: remote.receive === "granted",
        granted:
            local.display === "granted" &&
            remote.receive === "granted"
    };
}

/* ============================================================
   3. REQUEST NOTIFICATION PERMISSIONS
============================================================ */

async function requestNotificationPermissions() {
    const remote = await NativeMessaging.requestPermissions();
    const local = await NativeNotifications.requestPermissions();

    const result = {
        local,
        remote,
        localGranted: local.display === "granted",
        remoteGranted: remote.receive === "granted",
        granted:
            local.display === "granted" &&
            remote.receive === "granted"
    };

    window.dispatchEvent(
        new CustomEvent("iqranixNotificationPermissionChanged", {
            detail: result
        })
    );

    console.log("[IQRANIX] Notification permission result:", result);
    return result;
}

/* ============================================================
   4. GET FCM TOKEN
============================================================ */

async function getFCMToken() {
    const permission = await NativeMessaging.checkPermissions();

    if (permission.receive !== "granted") {
        throw new Error("FCM notification permission is not granted.");
    }

    const result = await NativeMessaging.getToken();

    if (!result || !result.token) {
        throw new Error("Firebase did not return an FCM token.");
    }

    return result.token;
}

/* ============================================================
   5. REGISTER NATIVE EVENT LISTENERS
============================================================ */

async function initializeNotificationListeners() {
    await Promise.all([
        NativeMessaging.addListener("tokenReceived", event => {
            console.log("[IQRANIX] FCM token received.");
            window.dispatchEvent(
                new CustomEvent("iqranixFCMTokenReceived", {
                    detail: { token: event?.token }
                })
            );
        }),

        NativeMessaging.addListener("notificationReceived", event => {
            window.dispatchEvent(
                new CustomEvent("iqranixRemoteNotificationReceived", {
                    detail: event
                })
            );
        }),

        NativeMessaging.addListener("notificationActionPerformed", event => {
            window.dispatchEvent(
                new CustomEvent("iqranixNotificationActionPerformed", {
                    detail: event
                })
            );
        })
    ]);

    console.log("[IQRANIX] Native notification listeners initialized.");

    window.dispatchEvent(
        new CustomEvent("iqranixNativeNotificationsReady", {
            detail: {
                available: true,
                messagingAvailable: true,
                fullAdhanAvailable: true
            }
        })
    );
}

/* ============================================================
   6. PUBLIC API
============================================================ */

window.IqranixAndroidNotifications = {
    checkPermissions: checkNotificationPermissions,
    requestPermissions: requestNotificationPermissions,
    getFCMToken
};

/* ============================================================
   7. INITIALIZE
============================================================ */

initializeNotificationListeners().catch(error => {
    console.error("[IQRANIX] Notification bridge initialization failed:", error);

    window.dispatchEvent(
        new CustomEvent("iqranixNativeNotificationsReady", {
            detail: {
                available: false,
                messagingAvailable: false,
                fullAdhanAvailable: !!NativeAdhan,
                error: error?.message || String(error)
            }
        })
    );
});

console.log("[IQRANIX] Notification and full Adhan bridge loaded.");
