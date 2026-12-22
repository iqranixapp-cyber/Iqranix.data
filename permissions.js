// ============================================================
// IQRANIX — APP PERMISSIONS
// Android remains the source of truth.
// Camera, microphone and notification permissions are exposed by
// the IqrPermissions native Capacitor plugin.
// Location is handled by @capacitor/geolocation.
// ============================================================

import { Capacitor, registerPlugin } from "@capacitor/core";
import { Geolocation } from "@capacitor/geolocation";

const IqrPermissions = registerPlugin("IqrPermissions");

const openSettingsButton = document.getElementById("open-settings-button");
const settingsHelp = document.getElementById("settings-help");

const permissionDefinitions = [
    {
        key: "camera",
        title: "Camera",
        description: "Used when you take a profile photo, capture an image, or join a video call.",
        plugin: "native",
        alias: "camera"
    },
    {
        key: "microphone",
        title: "Microphone",
        description: "Used for voice messages and audio or video calls.",
        plugin: "native",
        alias: "microphone"
    },
    {
        key: "location",
        title: "Location",
        description: "Used for location-based features, such as local prayer-time calculations when enabled.",
        plugin: "location"
    },
    {
        key: "notifications",
        title: "Notifications",
        description: "Used for call alerts, messages, and other notifications you allow.",
        plugin: "native",
        alias: "notifications"
    }
];

const statusStyles = {
    granted: { label: "Allowed", color: "#137A55", background: "#E8F5EF" },
    denied: { label: "Not allowed", color: "#A33A3A", background: "#FBECEC" },
    prompt: { label: "Not yet requested", color: "#765A20", background: "#F8F1DF" },
    "prompt-with-rationale": { label: "Permission needed", color: "#765A20", background: "#F8F1DF" },
    approximate: { label: "Allowed · approximate", color: "#137A55", background: "#E8F5EF" },
    unavailable: { label: "Status unavailable", color: "#596579", background: "#EEF1F5" },
    web: { label: "Android app only", color: "#596579", background: "#EEF1F5" },
    managed: { label: "System-managed", color: "#596579", background: "#EEF1F5" }
};

function makeElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
}

function setInlineStyles(element, styles) {
    Object.assign(element.style, styles);
}

function getPermissionState(value) {
    if (value === "granted") return "granted";
    if (value === "denied") return "denied";
    if (value === "prompt-with-rationale") return "prompt-with-rationale";
    if (value === "prompt") return "prompt";
    return "unavailable";
}

function createStatusBadge(state) {
    const style = statusStyles[state] || statusStyles.unavailable;
    const badge = makeElement("span", "iqr-permission-status", style.label);
    setInlineStyles(badge, {
        display: "inline-flex",
        alignItems: "center",
        padding: "5px 9px",
        borderRadius: "999px",
        fontSize: "11px",
        fontWeight: "700",
        lineHeight: "1.2",
        color: style.color,
        background: style.background,
        whiteSpace: "nowrap"
    });
    return badge;
}

function createActionButton(label, handler, disabled = false) {
    const button = makeElement("button", "iqr-permission-action", label);
    button.type = "button";
    button.addEventListener("click", handler);
    button.disabled = disabled;
    setInlineStyles(button, {
        border: "1px solid rgba(7, 27, 69, 0.18)",
        borderRadius: "9px",
        padding: "8px 11px",
        background: "#071B45",
        color: "#E8CC91",
        font: "600 12px 'DM Sans', sans-serif",
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? "0.55" : "1",
        marginTop: "8px"
    });
    return button;
}

function setMessage(card, message, isError = false) {
    let note = card.querySelector(".iqr-permission-message");
    if (!note) {
        note = makeElement("p", "iqr-permission-message");
        card.querySelector(".permission-copy")?.append(note);
    }
    note.textContent = message;
    setInlineStyles(note, {
        margin: "7px 0 0",
        fontSize: "12px",
        lineHeight: "1.5",
        color: isError ? "#A33A3A" : "#596579"
    });
}

function findCard(definition) {
    const cards = [...document.querySelectorAll(".permission-item")];
    return cards.find(card => {
        const heading = card.querySelector("h3")?.textContent?.trim().toLowerCase();
        return heading === definition.title.toLowerCase();
    });
}

function getOrCreateControls(card) {
    let controls = card.querySelector(".iqr-permission-controls");
    if (!controls) {
        controls = makeElement("div", "iqr-permission-controls");
        setInlineStyles(controls, {
            display: "flex",
            alignItems: "center",
            gap: "8px",
            flexWrap: "wrap",
            marginTop: "9px"
        });
        card.querySelector(".permission-copy")?.append(controls);
    }
    return controls;
}

function updateCard(definition, state, options = {}) {
    const card = findCard(definition);
    if (!card) return;

    const controls = getOrCreateControls(card);
    controls.replaceChildren(createStatusBadge(state));

    if (options.action) {
        controls.append(createActionButton(
            options.action.label,
            options.action.handler,
            Boolean(options.action.disabled)
        ));
    }
}

async function checkNativePermission(alias) {
    const result = await IqrPermissions.checkPermissions();
    return getPermissionState(result?.[alias]);
}

async function checkLocationPermission() {
    const result = await Geolocation.checkPermissions();
    if (result?.location === "granted") return "granted";
    if (result?.coarseLocation === "granted") return "approximate";
    return getPermissionState(result?.location || result?.coarseLocation);
}

async function refreshPermissionStates() {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "android") {
        for (const definition of permissionDefinitions) {
            updateCard(definition, "web", {
                action: {
                    label: "Open guidance",
                    handler: () => showSettingsHelp()
                }
            });
        }
        updateInformationalCards();
        return;
    }

    await Promise.all(permissionDefinitions.map(async definition => {
        try {
            const state = definition.plugin === "location"
                ? await checkLocationPermission()
                : await checkNativePermission(definition.alias);

            updateCard(definition, state, {
                action: state === "granted" || state === "approximate"
                    ? null
                    : {
                        label: "Allow",
                        handler: () => requestPermission(definition)
                    }
            });
        } catch (error) {
            console.warn(`IQRANIX: Could not check ${definition.key} permission.`, error);
            updateCard(definition, "unavailable", {
                action: {
                    label: "Open app settings",
                    handler: openAndroidAppSettings
                }
            });
        }
    }));

    updateInformationalCards();
}

async function requestPermission(definition) {
    const card = findCard(definition);
    const controls = card?.querySelector(".iqr-permission-controls");
    if (controls) {
        const button = controls.querySelector("button");
        if (button) {
            button.disabled = true;
            button.textContent = "Please wait…";
        }
    }

    try {
        if (definition.plugin === "location") {
            await Geolocation.requestPermissions({ permissions: ["location"] });
        } else {
            await IqrPermissions.requestPermissions({
                permissions: [definition.alias]
            });
        }

        await refreshPermissionStates();
    } catch (error) {
        console.warn(`IQRANIX: ${definition.key} permission request did not complete.`, error);
        setMessage(
            card,
            "Android did not complete this request. You can review the permission in App Info.",
            true
        );
        updateCard(definition, "unavailable", {
            action: {
                label: "Open app settings",
                handler: openAndroidAppSettings
            }
        });
    }
}

async function openAndroidAppSettings() {
    if (!Capacitor.isNativePlatform()) {
        showSettingsHelp();
        return;
    }

    try {
        await IqrPermissions.openAppSettings();
    } catch (error) {
        console.error("IQRANIX: Unable to open Android App Info.", error);
        showSettingsHelp();
    }
}

function showSettingsHelp() {
    if (!settingsHelp) return;
    settingsHelp.hidden = false;
    openSettingsButton?.setAttribute("aria-expanded", "true");
    settingsHelp.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
            ? "auto"
            : "smooth",
        block: "nearest"
    });
}

function updateInformationalCards() {
    const cards = [...document.querySelectorAll(".permission-item")];

    const bluetoothCard = cards.find(card =>
        card.querySelector("h3")?.textContent?.trim().toLowerCase() === "bluetooth & audio devices"
    );
    if (bluetoothCard) {
        const controls = getOrCreateControls(bluetoothCard);
        controls.replaceChildren(createStatusBadge("managed"));
        setMessage(
            bluetoothCard,
            "Audio routing is handled by Android and the calling framework. IQRANIX does not request a separate Bluetooth permission from this page."
        );
    }

    const mediaCard = cards.find(card =>
        card.querySelector("h3")?.textContent?.trim().toLowerCase() === "photos & videos"
    );
    if (mediaCard) {
        const controls = getOrCreateControls(mediaCard);
        controls.replaceChildren(createStatusBadge("managed"));
        setMessage(
            mediaCard,
            "Media access is requested when you choose a photo or video. Android's system photo picker can work without granting broad library access."
        );
    }
}

async function initializePermissionsPage() {
    if (openSettingsButton && settingsHelp) {
        openSettingsButton.addEventListener("click", () => {
            const willShow = settingsHelp.hidden;
            settingsHelp.hidden = !willShow;
            openSettingsButton.setAttribute("aria-expanded", String(willShow));

            if (willShow) {
                settingsHelp.scrollIntoView({
                    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
                        ? "auto"
                        : "smooth",
                    block: "nearest"
                });
            }
        });
    }

    const settingsCard = document.querySelector(".settings-card-copy");
    if (settingsCard) {
        const openButton = createActionButton("Open Android App Info", openAndroidAppSettings);
        openButton.classList.add("iqr-open-app-settings");
        openButton.style.marginTop = "12px";
        settingsCard.append(openButton);
    }

    await refreshPermissionStates();
}

document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refreshPermissionStates();
});

window.addEventListener("pageshow", () => refreshPermissionStates());

initializePermissionsPage().catch(error => {
    console.error("IQRANIX: Permissions page could not initialize.", error);
    updateInformationalCards();
    for (const definition of permissionDefinitions) {
        updateCard(definition, "unavailable", {
            action: {
                label: "Open app settings",
                handler: openAndroidAppSettings
            }
        });
    }
});
