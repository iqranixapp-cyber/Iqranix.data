"use strict";

/* IQRANIX RINGTONES
   Keep the storage key and public API stable for the calling system.
   When more audioN.mp3 files are added, increase TOTAL_RINGTONES below.
*/
const RINGTONE_STORAGE_KEY = "iqranixSelectedRingtone";
const TOTAL_RINGTONES = 30;
const AUDIO_BASE_URL = "https://raw.githubusercontent.com/iqranixapp-cyber/Iqranix.data/main/";

let currentAudio = null;
let currentPlayingButton = null;
let playbackTimer = null;

document.addEventListener("DOMContentLoaded", () => {
    createRingtoneCards();
    loadSelectedRingtone();
    updateRingtoneCount();
});

function getAudioPath(number) {
    return `${AUDIO_BASE_URL}audio${number}.mp3`;
}

function updateRingtoneCount() {
    const count = document.getElementById("ringtoneCount");
    if (count) count.textContent = String(TOTAL_RINGTONES);
}

function setAudioStatus(message, type = "info") {
    const status = document.getElementById("audioStatus");
    if (!status) return;
    status.textContent = message;
    status.className = `audio-status visible ${type}`;
}

function clearAudioStatus() {
    const status = document.getElementById("audioStatus");
    if (!status) return;
    status.textContent = "";
    status.className = "audio-status";
}

function createRingtoneCards() {
    const container = document.getElementById("ringtonesList");
    if (!container) {
        console.error("IQRANIX: #ringtonesList was not found.");
        return;
    }

    container.replaceChildren();

    for (let number = 1; number <= TOTAL_RINGTONES; number++) {
        const card = document.createElement("article");
        card.className = "ringtone-card";
        card.dataset.ringtone = String(number);
        card.innerHTML = `
            <div class="ringtone-number" aria-hidden="true">${number}</div>
            <div class="ringtone-info">
                <h3>Ringtone ${number}</h3>
                <p>IQRANIX notification sound</p>
            </div>
            <div class="ringtone-actions">
                <button class="play-button" type="button" aria-label="Preview Ringtone ${number}" title="Preview">
                    <i class="fas fa-play" aria-hidden="true"></i>
                </button>
                <button class="download-button" type="button" aria-label="Download Ringtone ${number}" title="Download">
                    <i class="fas fa-download" aria-hidden="true"></i>
                </button>
                <button class="select-button" type="button" aria-label="Select Ringtone ${number}">Select</button>
            </div>
        `;

        const playButton = card.querySelector(".play-button");
        const downloadButton = card.querySelector(".download-button");
        const selectButton = card.querySelector(".select-button");

        playButton.addEventListener("click", () => togglePreview(number, playButton));
        downloadButton.addEventListener("click", () => downloadRingtone(number));
        selectButton.addEventListener("click", () => selectRingtone(number));
        container.appendChild(card);
    }
}

function togglePreview(number, button) {
    if (currentAudio && currentPlayingButton === button) {
        stopPreview();
        return;
    }

    stopPreview();
    clearAudioStatus();

    const audio = new Audio();
    currentAudio = audio;
    currentPlayingButton = button;
    audio.preload = "auto";
    audio.src = getAudioPath(number);

    button.classList.add("is-playing");
    button.setAttribute("aria-label", `Stop Ringtone ${number}`);
    const icon = button.querySelector("i");
    if (icon) icon.className = "fas fa-stop";

    const finish = () => {
        if (currentAudio === audio) stopPreview();
    };

    audio.addEventListener("ended", finish, { once: true });
    audio.addEventListener("error", () => {
        if (currentAudio !== audio) return;
        finish();
        setAudioStatus(`Ringtone ${number} could not be loaded. Check that audio${number}.mp3 exists in the repository and try again.`, "error");
        console.error("IQRANIX audio load error:", audio.src, audio.error);
    }, { once: true });

    playbackTimer = window.setTimeout(() => {
        if (currentAudio === audio && audio.paused) {
            finish();
            setAudioStatus(`Ringtone ${number} is taking too long to load. Please check your connection and retry.`, "error");
        }
    }, 15000);

    audio.play().then(() => {
        if (currentAudio === audio) setAudioStatus(`Playing Ringtone ${number}`, "success");
    }).catch(error => {
        if (currentAudio !== audio) return;
        finish();
        setAudioStatus(`Ringtone ${number} could not start. Tap Preview to try again.`, "error");
        console.warn("IQRANIX playback was blocked or failed:", error);
    });
}

function stopPreview() {
    if (playbackTimer !== null) {
        window.clearTimeout(playbackTimer);
        playbackTimer = null;
    }

    if (currentAudio) {
        const audio = currentAudio;
        currentAudio = null;
        try {
            audio.pause();
            audio.removeAttribute("src");
            audio.load();
        } catch (error) {
            console.warn("IQRANIX: audio cleanup warning:", error);
        }
    }

    if (currentPlayingButton) {
        currentPlayingButton.classList.remove("is-playing");
        currentPlayingButton.setAttribute(
            "aria-label",
            currentPlayingButton.closest(".ringtone-card")?.querySelector(".ringtone-info h3")?.textContent
                ? `Preview ${currentPlayingButton.closest(".ringtone-card").querySelector(".ringtone-info h3").textContent}`
                : "Preview ringtone"
        );
        const icon = currentPlayingButton.querySelector("i");
        if (icon) icon.className = "fas fa-play";
    }
    currentPlayingButton = null;
}

function downloadRingtone(number) {
    if (!isValidRingtone(number)) return;
    const link = document.createElement("a");
    link.href = getAudioPath(number);
    link.download = `IQRANIX-Ringtone-${number}.mp3`;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setAudioStatus(`Download requested for Ringtone ${number}.`, "success");
}

function isValidRingtone(number) {
    return Number.isInteger(Number(number)) && Number(number) >= 1 && Number(number) <= TOTAL_RINGTONES;
}

function getSavedNumber() {
    const saved = Number(localStorage.getItem(RINGTONE_STORAGE_KEY) || 1);
    return isValidRingtone(saved) ? saved : 1;
}

function selectRingtone(number) {
    number = Number(number);
    if (!isValidRingtone(number)) return;

    try {
        localStorage.setItem(RINGTONE_STORAGE_KEY, String(number));
    } catch (error) {
        console.error("IQRANIX could not save ringtone preference:", error);
        setAudioStatus("Your browser could not save this selection. Check browser storage settings.", "error");
        return;
    }

    updateSelectedUI(number);
    showSelectedRingtone(`Ringtone ${number}`);
    stopPreview();
    setAudioStatus(`Ringtone ${number} selected.`, "success");
}

function updateSelectedUI(number) {
    document.querySelectorAll(".ringtone-card").forEach(card => {
        const selected = Number(card.dataset.ringtone) === Number(number);
        card.classList.toggle("selected", selected);
        const button = card.querySelector(".select-button");
        if (!button) return;
        button.textContent = selected ? "Selected" : "Select";
        button.classList.toggle("selected-button", selected);
        button.setAttribute("aria-pressed", selected ? "true" : "false");
    });
}

function showSelectedRingtone(name) {
    const element = document.getElementById("selectedRingtone");
    if (element) element.textContent = name;
}

function loadSelectedRingtone() {
    const number = getSavedNumber();
    updateSelectedUI(number);
    showSelectedRingtone(`Ringtone ${number}`);
}

function getSelectedRingtone() {
    return getAudioPath(getSavedNumber());
}

function getSelectedRingtoneNumber() {
    return getSavedNumber();
}

/* Stable public API used elsewhere in IQRANIX. */
window.IqranixRingtones = {
    getSelected: getSelectedRingtone,
    getSelectedNumber: getSelectedRingtoneNumber,
    getURL: getSelectedRingtone,
    select: selectRingtone,
    preview: togglePreview,
    stop: stopPreview,
    download: downloadRingtone
};
