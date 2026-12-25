"use strict";
document.addEventListener("DOMContentLoaded", () => {
    const status = document.getElementById("compassStatus");
    const description = document.getElementById("statusDescription");
    status.textContent = "Not measured on this page";
    description.textContent = "This guide does not start or calibrate the hardware sensor. Return to the Qibla page to see the live sensor status reported by your device.";
    document.getElementById("returnQibla").addEventListener("click", () => location.assign("qibla.html"));
});