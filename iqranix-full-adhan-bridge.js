/* ============================================================
   IQRANIX — FULL ADHAN PLAYBACK BRIDGE
   Add this API to iqranix-notifications-bridge.js after the
   existing LocalNotifications plugin is resolved.
============================================================ */

const NativeAdhan = window.Capacitor?.Plugins?.IqrAdhan || null;

window.IqranixFullAdhan = {
    available: !!NativeAdhan,

    async schedulePrayer(prayer, adhan, at) {
        if (!NativeAdhan) throw new Error("Native Adhan playback is unavailable in this build.");
        const timestamp = at instanceof Date ? at.getTime() : Number(at);
        if (!Number.isFinite(timestamp)) throw new Error("Invalid prayer time.");
        return NativeAdhan.schedule({
            prayer: String(prayer).toLowerCase(),
            adhan: String(adhan).toLowerCase(),
            at: timestamp
        });
    },

    async cancelAll() {
        if (!NativeAdhan) return { cancelled: false, reason: "not-native" };
        return NativeAdhan.cancelAll();
    },

    async stop() {
        if (!NativeAdhan) throw new Error("Native Adhan playback is unavailable.");
        return NativeAdhan.stop();
    },

    async openExactAlarmSettings() {
        if (!NativeAdhan) throw new Error("Native Adhan playback is unavailable.");
        return NativeAdhan.openExactAlarmSettings();
    }
};

window.dispatchEvent(new CustomEvent("iqranixFullAdhanReady", {
    detail: { available: !!NativeAdhan }
}));
