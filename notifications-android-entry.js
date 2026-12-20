
/* ============================================================
   IQRANIX — ANDROID NATIVE NOTIFICATIONS BRIDGE

   Capacitor 8
   @capacitor/local-notifications

   Exposes the native plugin to notifications.js through:
   window.IqranixNativeNotifications
============================================================ */

import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";

(() => {
    "use strict";

    const isNative = Capacitor.isNativePlatform();

    if (!isNative) {
        console.info(
            "IQRANIX: Native notification bridge inactive on web."
        );
        return;
    }

    if (!LocalNotifications) {
        console.error(
            "IQRANIX: Local Notifications plugin unavailable."
        );
        return;
    }

    // Expose the registered Capacitor plugin.
    window.IqranixNativeNotifications = LocalNotifications;

    // Expose platform information.
    window.IqranixNotificationPlatform = {
        native: true,
        platform: Capacitor.getPlatform(),
        pluginAvailable: true
    };

    console.info(
        "IQRANIX: Android Local Notifications bridge connected."
    );

    // Notify the notification engine that the bridge is ready.
    window.dispatchEvent(
        new CustomEvent("iqranixNativeNotificationsReady", {
            detail: {
                platform: Capacitor.getPlatform(),
                pluginAvailable: true
            }
        })
    );
})();
