"use strict";
document.addEventListener("DOMContentLoaded", () => {
    const status = document.getElementById("compassStatus");
    const description = document.getElementById("statusDescription");
    const isAndroidNative = !!(window.Capacitor?.isNativePlatform?.());
    status.textContent = isAndroidNative ? "Android sensor available" : "Device status not verified";
    description.textContent = isAndroidNative
        ? "Return to the Qibla page to read the live sensor confidence reported by Android."
        : "The browser does not expose a dependable hardware calibration status on this device.";
    document.getElementById("returnQibla").addEventListener("click", () => location.assign("qibla.html"));
});