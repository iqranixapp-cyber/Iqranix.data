"use strict";

/*
 * IQRANIX RINGTONES
 * Audio files audio1.mp3 through audio30.mp3 live beside this page.
 * Relative same-origin URLs avoid depending on the raw GitHub media host.
 */

const RINGTONE_STORAGE_KEY = "iqranixSelectedRingtone";
const TOTAL_RINGTONES = 30;

let currentAudio = null;
let currentPlayingButton = null;
let playbackToken = 0;
let selectedRingtoneNumber = 1;

document.addEventListener("DOMContentLoaded", initializeRingtones);

function initializeRingtones() {
    createRingtoneCards();
    loadSelectedRingtone();

    const count = document.getElementById("ringtoneCount");
    if (count) count.textContent = String(TOTAL_RINGTONES);

    document.addEventListener("visibilitychange", () => {
        if (document.hidden && currentAudio && !currentAudio.paused) {
            stopPreview();
            setAudioStatus("Preview paused because you left this page.", "fa-circle-info");
        }
    });

    window.addEventListener("pagehide", stopPreview);
}

function getAudioPath(number) {
    return new URL("audio" + number + ".mp3", document.baseURI).href;
}

function createRingtoneCards() {
    const container = document.getElementById("ringtonesList");
    if (!container) {
        console.error("IQRANIX: #ringtonesList was not found.");
        return;
    }

    container.replaceChildren();

    for (let number = 1; number <= TOTAL_RINGTONES; number += 1) {
        const card = document.createElement("article");
        card.className = "ringtone-card";
        card.dataset.ringtone = String(number);

        card.innerHTML =
            '<div class="ringtone-number">' + String(number).padStart(2, "0") + '</div>' +
            '<div class="ringtone-info"><h3>Ringtone ' + number + '</h3>' +
            '<p>IQRANIX notification sound</p></div>' +
            '<div class="ringtone-actions">' +
            '<button class="play-button" type="button" aria-label="Preview Ringtone ' + number + '" aria-pressed="false">' +
            '<i class="fa-solid fa-play" aria-hidden="true"></i></button>' +
            '<button class="download-button" type="button" aria-label="Download Ringtone ' + number + '">' +
            '<i class="fa-solid fa-download" aria-hidden="true"></i></button>' +
            '<button class="select-button" type="button" aria-label="Select Ringtone ' + number + '">Select</button>' +
            '</div>';

        const playButton = card.querySelector(".play-button");
        const downloadButton = card.querySelector(".download-button");
        const selectButton = card.querySelector(".select-button");

        playButton.addEventListener("click", () => togglePreview(number, playButton));
        downloadButton.addEventListener("click", () => downloadRingtone(number));
        selectButton.addEventListener("click", () => selectRingtone(number));

        container.appendChild(card);
    }
}

async function togglePreview(number, button) {
    if (!Number.isInteger(number) || number < 1 || number > TOTAL_RINGTONES) return;

    if (currentAudio && currentPlayingButton === button) {
        stopPreview();
        setAudioStatus("Preview stopped.", "fa-circle-pause");
        return;
    }

    stopPreview();

    const token = ++playbackToken;
    const audio = new Audio();
    currentAudio = audio;
    currentPlayingButton = button;

    audio.preload = "auto";
    audio.playsInline = true;
    audio.src = getAudioPath(number);
    setButtonState(button, "loading");
    setAudioStatus("Loading Ringtone " + number + "…", "fa-spinner");

    let settled = false;
    let loadTimer = window.setTimeout(() => {
        if (token !== playbackToken || settled) return;
        settled = true;
        failPreview(number, token, "The sound is taking too long to load. Check your connection and try again.");
    }, 20000);

    const clearLoadTimer = () => {
        if (loadTimer) {
            window.clearTimeout(loadTimer);
            loadTimer = null;
        }
    };

    audio.addEventListener("playing", () => {
        if (token !== playbackToken) return;
        settled = true;
        clearLoadTimer();
        setButtonState(button, "playing");
        setAudioStatus("Now playing Ringtone " + number + ". Tap the pause button to stop.", "fa-volume-high");
    }, { once: true });

    audio.addEventListener("ended", () => {
        if (token !== playbackToken) return;
        clearLoadTimer();
        stopPreview();
        setAudioStatus("Preview finished.", "fa-circle-check");
    }, { once: true });

    audio.addEventListener("error", () => {
        if (token !== playbackToken || settled) return;
        settled = true;
        clearLoadTimer();
        failPreview(number, token, "Ringtone " + number + " could not be loaded. Please check your internet connection and try again.");
    }, { once: true });

    try {
        // play() is called directly from the user's tap flow for mobile browser permission.
        await audio.play();
        if (token !== playbackToken) return;
    } catch (error) {
        if (token !== playbackToken) return;
        settled = true;
        clearLoadTimer();
        console.warn("[IQRANIX AUDIO] Preview failed:", error);
        const message = error && error.name === "NotAllowedError"
            ? "Your browser blocked audio playback. Tap Preview again to allow it."
            : "Ringtone " + number + " could not be played. Check your connection and try again.";
        failPreview(number, token, message);
    }
}

function failPreview(number, token, message) {
    if (token !== playbackToken) return;
    stopPreview();
    setAudioStatus(message, "fa-triangle-exclamation");
    console.warn("[IQRANIX AUDIO] Unable to play ringtone " + number + ".");
}

function setButtonState(button, state) {
    if (!button) return;
    const icon = button.querySelector("i");
    button.classList.remove("is-loading", "is-playing");
    button.setAttribute("aria-pressed", state === "playing" ? "true" : "false");

    if (state === "loading") {
        button.classList.add("is-loading");
        if (icon) icon.className = "fa-solid fa-spinner fa-spin";
        button.setAttribute("aria-label", "Loading ringtone preview");
    } else if (state === "playing") {
        button.classList.add("is-playing");
        if (icon) icon.className = "fa-solid fa-pause";
        button.setAttribute("aria-label", "Stop ringtone preview");
    } else {
        if (icon) icon.className = "fa-solid fa-play";
        button.setAttribute("aria-label", "Preview ringtone");
    }
}

function stopPreview() {
    playbackToken += 1;

    if (currentAudio) {
        const audio = currentAudio;
        currentAudio = null;
        try {
            audio.pause();
            audio.removeAttribute("src");
            audio.load();
        } catch (error) {
            console.warn("[IQRANIX AUDIO] Preview cleanup warning:", error);
        }
    }

    if (currentPlayingButton) setButtonState(currentPlayingButton, "idle");
    currentPlayingButton = null;
}

function setAudioStatus(message, iconName) {
    const status = document.getElementById("audioStatus");
    if (!status) return;

    status.replaceChildren();
    const icon = document.createElement("i");
    icon.className = "fa-solid " + (iconName || "fa-circle-info");
    icon.setAttribute("aria-hidden", "true");

    const text = document.createElement("span");
    text.textContent = message;

    status.append(icon, text);
    status.classList.add("visible");
}

function clearAudioStatus() {
    const status = document.getElementById("audioStatus");
    if (!status) return;
    status.classList.remove("visible");
    status.replaceChildren();
}

function downloadRingtone(number) {
    if (!Number.isInteger(number) || number < 1 || number > TOTAL_RINGTONES) return;

    const link = document.createElement("a");
    link.href = getAudioPath(number);
    link.download = "IQRANIX-Ringtone-" + number + ".mp3";
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();

    setAudioStatus("Download requested for Ringtone " + number + ". Your browser may ask where to save it.", "fa-download");
}

function selectRingtone(number) {
    if (!Number.isInteger(number) || number < 1 || number > TOTAL_RINGTONES) return;

    selectedRingtoneNumber = number;

    try {
        localStorage.setItem(RINGTONE_STORAGE_KEY, String(number));
    } catch (error) {
        console.warn("[IQRANIX] Could not save ringtone preference locally:", error);
        setAudioStatus("Ringtone selected for this session, but this browser could not save the preference.", "fa-circle-info");
    }

    updateSelectedUI(number);
    showSelectedRingtone("Ringtone " + number);
    stopPreview();

    if (!document.getElementById("audioStatus")?.classList.contains("visible")) {
        setAudioStatus("Ringtone " + number + " selected on this device.", "fa-circle-check");
    } else {
        setAudioStatus("Ringtone " + number + " selected on this device.", "fa-circle-check");
    }
}

function updateSelectedUI(number) {
    document.querySelectorAll(".ringtone-card").forEach(card => {
        const isSelected = Number(card.dataset.ringtone) === number;
        const button = card.querySelector(".select-button");
        card.classList.toggle("selected", isSelected);

        if (button) {
            button.textContent = isSelected ? "Selected" : "Select";
            button.classList.toggle("selected-button", isSelected);
            button.setAttribute("aria-pressed", isSelected ? "true" : "false");
        }
    });
}

function showSelectedRingtone(name) {
    const element = document.getElementById("selectedRingtone");
    if (element) element.textContent = name;
}

function readSavedRingtone() {
    try {
        const saved = Number(localStorage.getItem(RINGTONE_STORAGE_KEY));
        return Number.isInteger(saved) && saved >= 1 && saved <= TOTAL_RINGTONES ? saved : 1;
    } catch (error) {
        console.warn("[IQRANIX] Could not read saved ringtone preference:", error);
        return selectedRingtoneNumber;
    }
}

function loadSelectedRingtone() {
    selectedRingtoneNumber = readSavedRingtone();
    updateSelectedUI(selectedRingtoneNumber);
    showSelectedRingtone("Ringtone " + selectedRingtoneNumber);
}

function getSelectedRingtoneNumber() {
    return readSavedRingtone();
}

function getSelectedRingtone() {
    return getAudioPath(getSelectedRingtoneNumber());
}

window.IqranixRingtones = {
    getSelected: getSelectedRingtone,
    getSelectedNumber: getSelectedRingtoneNumber,
    getURL: getSelectedRingtone,
    select: selectRingtone,
    preview: togglePreview,
    stop: stopPreview,
    download: downloadRingtone
};