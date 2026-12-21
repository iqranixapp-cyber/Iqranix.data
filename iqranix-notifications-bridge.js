"use strict";

import { LocalNotifications } from "@capacitor/local-notifications";
import { FirebaseMessaging } from "@capacitor-firebase/messaging";

/* =========================================================
   IQRANIX — ANDROID NOTIFICATION BRIDGE
   Capacitor 8
   Firebase Messaging 8.7.0
   Local Notifications 8.3.2
========================================================= */

const NativeNotifications = LocalNotifications;
const NativeMessaging = FirebaseMessaging;

/* ---------------------------------------------------------
   EXPOSE NATIVE PLUGINS
--------------------------------------------------------- */

window.IqranixNativeNotifications = NativeNotifications;
window.IqranixNativeMessaging = NativeMessaging;

/* ---------------------------------------------------------
   PERMISSION MANAGEMENT
--------------------------------------------------------- */

async function checkNotificationPermissions() {
    const [local, remote] = await Promise.all([
        NativeNotifications.checkPermissions(),
        NativeMessaging.checkPermissions()
    ]);

    return {
        local,
        remote,
        granted:
            local.display === "granted" &&
            remote.receive === "granted"
    };
}

async function requestNotificationPermissions() {
    const local = await NativeNotifications.requestPermissions();

    const remote = await NativeMessaging.checkPermissions();

    return {
        local,
        remote,
        granted:
            local.display === "granted" &&
            remote.receive === "granted"
    };
}

/* ---------------------------------------------------------
   FIREBASE CLOUD MESSAGING TOKEN
--------------------------------------------------------- */

async function getFCMToken() {
    const permissions = await NativeMessaging.checkPermissions();

    if (permissions.receive !== "granted") {
        throw new Error("Notification permission has not been granted.");
    }

    const result = await NativeMessaging.getToken();

    if (!result?.token) {
        throw new Error("Firebase did not return a notification token.");
    }

    return result.token;
}

/* ---------------------------------------------------------
   NOTIFICATION EVENTS
--------------------------------------------------------- */

NativeMessaging.addListener(
    "tokenReceived",
    event => {
        window.dispatchEvent(
            new CustomEvent("iqranixFCMTokenReceived", {
                detail: event
            })
        );
    }
);

NativeMessaging.addListener(
    "notificationReceived",
    event => {
        window.dispatchEvent(
            new CustomEvent("iqranixRemoteNotificationReceived", {
                detail: event
            })
        );
    }
);

NativeMessaging.addListener(
    "notificationActionPerformed",
    event => {
        window.dispatchEvent(
            new CustomEvent("iqranixNotificationActionPerformed", {
                detail: event
            })
        );
    }
);

/* ---------------------------------------------------------
   PUBLIC API
--------------------------------------------------------- */

window.IqranixAndroidNotifications = {
    checkPermissions: checkNotificationPermissions,
    requestPermissions: requestNotificationPermissions,
    getFCMToken
};

/* ---------------------------------------------------------
   READY EVENT
--------------------------------------------------------- */

window.dispatchEvent(
    new CustomEvent("iqranixNativeNotificationsReady", {
        detail: {
            available: true,
            messagingAvailable: true
        }
    })
);

console.log(
    "[IQRANIX] Native notification and Firebase Messaging bridge ready."
);
