// ============================================================
// IQRANIX — APP PERMISSIONS
// The Android operating system is the source of truth.
// This page does not guess or fabricate permission statuses.
// ============================================================

const openSettingsButton = document.getElementById(
    "open-settings-button"
);

const settingsHelp = document.getElementById("settings-help");

openSettingsButton?.addEventListener("click", () => {
    if (!settingsHelp) return;

    const willShow = settingsHelp.hidden;
    settingsHelp.hidden = !willShow;

    openSettingsButton.setAttribute(
        "aria-expanded",
        String(willShow)
    );

    if (willShow) {
        settingsHelp.scrollIntoView({
            behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
                ? "auto"
                : "smooth",
            block: "nearest"
        });
    }
});

// This is intentionally an informational guide only.
// A normal web page cannot reliably query Android runtime permission
// states or open the app's native App Info screen without a configured
// native Android bridge/plugin.
console.info("IQRANIX Permissions page ready.");
