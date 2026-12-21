
"use strict";

import { LocalNotifications } from "@capacitor/local-notifications";
import { FirebaseMessaging } from "@capacitor-firebase/messaging";

/* ============================================================
   IQRANIX — ANDROID NOTIFICATION BRIDGE
   Capacitor 8
   Firebase Messaging 8.7.0
   Local Notifications 8.3.2
============================================================ */

const NativeNotifications = LocalNotifications;
const NativeMessaging = FirebaseMessaging;

window.IqranixNativeNotifications = NativeNotifications;
window.IqranixNativeMessaging = NativeMessaging;

/* ============================================================
   1. CHECK PERMISSIONS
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
   2. REQUEST PERMISSIONS
============================================================ */

async function requestNotificationPermissions() {

    // Request Firebase remote notification permission.
    const remote = await NativeMessaging.requestPermissions();

    // Request local notification permission.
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
   3. GET FCM TOKEN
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
   4. REGISTER NATIVE EVENT LISTENERS
============================================================ */

async function initializeNotificationListeners() {

    await Promise.all([

        NativeMessaging.addListener(
            "tokenReceived",
            event => {

                console.log("[IQRANIX] FCM token received.");

                window.dispatchEvent(
                    new CustomEvent("iqranixFCMTokenReceived", {
                        detail: {
                            token: event?.token
                        }
                    })
                );
            }
        ),

        NativeMessaging.addListener(
            "notificationReceived",
            event => {

                window.dispatchEvent(
                    new CustomEvent("iqranixRemoteNotificationReceived", {
                        detail: event
                    })
                );
            }
        ),

        NativeMessaging.addListener(
            "notificationActionPerformed",
            event => {

                window.dispatchEvent(
                    new CustomEvent("iqranixNotificationActionPerformed", {
                        detail: event
                    })
                );
            }
        )

    ]);

    console.log("[IQRANIX] Native notification listeners initialized.");

    window.dispatchEvent(
        new CustomEvent("iqranixNativeNotificationsReady", {
            detail: {
                available: true,
                messagingAvailable: true
            }
        })
    );
}

/* ============================================================
   5. PUBLIC API
============================================================ */

window.IqranixAndroidNotifications = {
    checkPermissions: checkNotificationPermissions,
    requestPermissions: requestNotificationPermissions,
    getFCMToken
};

/* ============================================================
   6. INITIALIZE
============================================================ */

initializeNotificationListeners().catch(error => {

    console.error(
        "[IQRANIX] Notification bridge initialization failed:",
        error
    );

    window.dispatchEvent(
        new CustomEvent("iqranixNativeNotificationsReady", {
            detail: {
                available: false,
                messagingAvailable: false,
                error: error?.message || String(error)
            }
        })
    );
});

console.log("[IQRANIX] Notification bridge loaded.");
