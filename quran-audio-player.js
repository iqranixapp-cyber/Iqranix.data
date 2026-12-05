
/* =========================================================
   IQRANIX — QURAN AUDIO PLAYER
   Audio playback and listening controls
========================================================= */


/* =========================================================
   1. URL PARAMETERS
========================================================= */

const params = new URLSearchParams(window.location.search);

const playerData = {
    reciter: params.get("reciter") || "",
    reciterName: params.get("reciterName") || "Quran Reciter",
    reciterImage: params.get("reciterImage") || "",
    surah: params.get("surah") || "",
    surahName: params.get("surahName") || "Surah",
    surahArabic: params.get("surahArabic") || "",
    audio: params.get("audio") || ""
};


/* =========================================================
   2. ELEMENTS
========================================================= */

const elements = {
    audio: document.getElementById("quranAudio"),

    reciterImage: document.getElementById("playerReciterImage"),
    imageFallback: document.getElementById("playerImageFallback"),

    surahName: document.getElementById("playerSurahName"),
    reciterName: document.getElementById("playerReciterName"),
    arabicName: document.getElementById("playerArabicName"),

    progress: document.getElementById("audioProgress"),
    currentTime: document.getElementById("currentTime"),
    duration: document.getElementById("duration"),

    playButton: document.getElementById("playButton"),
    restartButton: document.getElementById("restartButton"),
    repeatButton: document.getElementById("repeatButton"),

    playerStatus: document.getElementById("playerStatus"),

    speedButton: document.getElementById("speedButton"),
    speedLabel: document.getElementById("speedLabel"),

    sleepButton: document.getElementById("sleepButton"),
    moreButton: document.getElementById("moreButton"),

    backButton: document.querySelector(".player-back"),
    backToSurahs: document.getElementById("backToSurahs")
};


/* =========================================================
   3. PLAYER STATE
========================================================= */

const playbackSpeeds = [0.75, 1, 1.25, 1.5, 1.75, 2];

let speedIndex = 1;

let sleepTimer = null;
let sleepInterval = null;
let sleepEndTime = null;

let sleepDurationIndex = 0;

const sleepDurations = [
    15,
    30,
    45,
    60
];

let isSeeking = false;


/* =========================================================
   4. BASIC HELPERS
========================================================= */

function setStatus(message) {
    if (elements.playerStatus) {
        elements.playerStatus.textContent = message;
    }
}


function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) {
        return "0:00";
    }

    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = Math.floor(seconds % 60);

    return `${minutes}:${String(remainingSeconds).padStart(2, "0")}`;
}


function setButtonLabel(button, label) {
    if (!button) return;

    button.setAttribute("aria-label", label);
    button.setAttribute("title", label);
}


/* =========================================================
   5. RECITER AND SURAH INFORMATION
========================================================= */

function loadTrackInformation() {

    if (elements.surahName) {
        elements.surahName.textContent = playerData.surahName;
    }

    if (elements.reciterName) {
        elements.reciterName.textContent = playerData.reciterName;
    }

    if (elements.arabicName) {
        elements.arabicName.textContent = playerData.surahArabic;
    }

    if (elements.reciterImage) {

        elements.reciterImage.alt = playerData.reciterName;

        if (playerData.reciterImage) {
            elements.reciterImage.src = playerData.reciterImage;
            elements.reciterImage.style.display = "block";
        } else {
            showImageFallback();
        }

        elements.reciterImage.addEventListener("error", showImageFallback);
    }

    updateBackLinks();
}


function showImageFallback() {

    if (elements.reciterImage) {
        elements.reciterImage.style.display = "none";
    }

    if (elements.imageFallback) {

        const initials = playerData.reciterName
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 2)
            .map(word => word.charAt(0))
            .join("")
            .toUpperCase();

        elements.imageFallback.textContent = initials || "IQ";

        elements.imageFallback.style.display = "flex";
    }
}


/* =========================================================
   6. BACK NAVIGATION
========================================================= */

function updateBackLinks() {

    const backURL =
        `quran-audio-surahs.html?reciter=${encodeURIComponent(playerData.reciter)}`;

    if (elements.backButton) {
        elements.backButton.href = backURL;
    }

    if (elements.backToSurahs) {
        elements.backToSurahs.href = backURL;
    }
}


/* =========================================================
   7. AUDIO SOURCE
========================================================= */

function loadAudio() {

    if (!elements.audio) {
        setStatus("Audio player could not be initialized.");
        return;
    }

    if (!playerData.audio) {
        setStatus("Audio recording information is missing.");
        return;
    }

    let audioURL;

    try {
        audioURL = new URL(playerData.audio);

        if (audioURL.protocol !== "https:") {
            throw new Error("Insecure audio URL.");
        }

    } catch (error) {
        setStatus("The audio recording address is invalid.");
        return;
    }

    elements.audio.src = audioURL.href;
    elements.audio.load();

    setStatus("Preparing your recitation...");
}


/* =========================================================
   8. PLAY AND PAUSE
========================================================= */

function updatePlayButton() {

    if (!elements.playButton) return;

    if (elements.audio.paused) {

        elements.playButton.textContent = "▶";
        setButtonLabel(elements.playButton, "Play recitation");

    } else {

        elements.playButton.textContent = "Ⅱ";
        setButtonLabel(elements.playButton, "Pause recitation");
    }
}


async function togglePlayback() {

    if (!elements.audio || !elements.audio.src) {
        setStatus("No audio recording is available.");
        return;
    }

    if (elements.audio.paused) {

        try {

            await elements.audio.play();

            setStatus("Now playing");

        } catch (error) {

            console.error("Playback error:", error);

            setStatus(
                "Unable to play this recording. Check your connection and try again."
            );
        }

    } else {

        elements.audio.pause();

        setStatus("Recitation paused");
    }

    updatePlayButton();
}


/* =========================================================
   9. RESTART
========================================================= */

function restartAudio() {

    if (!elements.audio || !elements.audio.src) return;

    elements.audio.currentTime = 0;

    if (!elements.audio.paused) {
        elements.audio.play().catch(() => {
            setStatus("Press play to continue.");
        });
    } else {
        setStatus("Recitation restarted. Press play to listen.");
    }

}


/* =========================================================
   10. PROGRESS BAR
========================================================= */

function updateProgress() {

    if (!elements.audio) return;

    const duration = elements.audio.duration;
    const current = elements.audio.currentTime;

    if (elements.currentTime) {
        elements.currentTime.textContent = formatTime(current);
    }

    if (elements.duration) {
        elements.duration.textContent = formatTime(duration);
    }

    if (
        elements.progress &&
        Number.isFinite(duration) &&
        duration > 0 &&
        !isSeeking
    ) {

        elements.progress.value =
            Math.round((current / duration) * 1000);
    }
}


function seekAudio() {

    if (!elements.audio || !elements.progress) return;

    const duration = elements.audio.duration;

    if (!Number.isFinite(duration) || duration <= 0) return;

    const percentage = Number(elements.progress.value) / 1000;

    elements.audio.currentTime = percentage * duration;

    updateProgress();
}


function setupProgressBar() {

    if (!elements.progress) return;

    elements.progress.addEventListener("input", () => {
        isSeeking = true;

        const duration = elements.audio.duration;

        if (Number.isFinite(duration) && duration > 0) {

            const previewTime =
                (Number(elements.progress.value) / 1000) * duration;

            if (elements.currentTime) {
                elements.currentTime.textContent = formatTime(previewTime);
            }
        }
    });

    elements.progress.addEventListener("change", () => {
        seekAudio();
        isSeeking = false;
        updateProgress();
    });
}


/* =========================================================
   11. REPEAT
========================================================= */

function toggleRepeat() {

    if (!elements.audio || !elements.repeatButton) return;

    elements.audio.loop = !elements.audio.loop;

    elements.repeatButton.classList.toggle(
        "active",
        elements.audio.loop
    );

    elements.repeatButton.setAttribute(
        "aria-pressed",
        String(elements.audio.loop)
    );

    if (elements.audio.loop) {
        setStatus("Repeat enabled");
        setButtonLabel(elements.repeatButton, "Turn repeat off");
    } else {
        setStatus("Repeat disabled");
        setButtonLabel(elements.repeatButton, "Turn repeat on");
    }
}


/* =========================================================
   12. PLAYBACK SPEED
========================================================= */

function changePlaybackSpeed() {

    if (!elements.audio) return;

    speedIndex = (speedIndex + 1) % playbackSpeeds.length;

    const speed = playbackSpeeds[speedIndex];

    elements.audio.playbackRate = speed;

    if (elements.speedLabel) {
        elements.speedLabel.textContent = `${speed}×`;
    }

    if (elements.speedButton) {
        elements.speedButton.setAttribute(
            "aria-label",
            `Playback speed ${speed} times`
        );
    }

    setStatus(`Playback speed: ${speed}×`);
}


/* =========================================================
   13. SLEEP TIMER
========================================================= */

function clearSleepTimer() {

    clearTimeout(sleepTimer);
    clearInterval(sleepInterval);

    sleepTimer = null;
    sleepInterval = null;
    sleepEndTime = null;

    if (elements.sleepButton) {
        elements.sleepButton.textContent = "◷ Sleep timer";
        elements.sleepButton.classList.remove("active");
    }
}


function startSleepTimer(minutes) {

    clearSleepTimer();

    const milliseconds = minutes * 60 * 1000;

    sleepEndTime = Date.now() + milliseconds;

    if (elements.sleepButton) {
        elements.sleepButton.classList.add("active");
    }

    updateSleepTimerLabel(minutes * 60);

    sleepInterval = setInterval(() => {

        const remaining = Math.max(
            0,
            Math.ceil((sleepEndTime - Date.now()) / 1000)
        );

        updateSleepTimerLabel(remaining);

    }, 1000);

    sleepTimer = setTimeout(() => {

        elements.audio.pause();

        updatePlayButton();

        clearSleepTimer();

        setStatus("Sleep timer finished. Recitation paused.");

    }, milliseconds);

    setStatus(`Sleep timer set for ${minutes} minutes.`);
}


function updateSleepTimerLabel(seconds) {

    if (!elements.sleepButton) return;

    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;

    elements.sleepButton.textContent =
        `◷ ${minutes}:${String(remainingSeconds).padStart(2, "0")}`;
}


function cycleSleepTimer() {

    if (!elements.sleepButton) return;

    if (sleepTimer) {

        clearSleepTimer();

        sleepDurationIndex = 0;

        setStatus("Sleep timer cancelled.");

        return;
    }

    const minutes = sleepDurations[sleepDurationIndex];

    startSleepTimer(minutes);

    sleepDurationIndex =
        (sleepDurationIndex + 1) % sleepDurations.length;
}


/* =========================================================
   14. SHARE / MORE BUTTON
========================================================= */

async function shareTrack() {

    const shareURL = window.location.href;

    const shareData = {
        title: `IQRANIX — ${playerData.surahName}`,
        text: `${playerData.surahName} recited by ${playerData.reciterName}.`,
        url: shareURL
    };

    try {

        if (navigator.share) {

            await navigator.share(shareData);

            setStatus("Share options opened.");

        } else if (navigator.clipboard) {

            await navigator.clipboard.writeText(shareURL);

            setStatus("Player link copied.");

        } else {

            setStatus("Sharing is not supported by this browser.");
        }

    } catch (error) {

        if (error.name !== "AbortError") {
            console.error("Sharing error:", error);
            setStatus("Unable to share this recording.");
        }
    }
}


/* =========================================================
   15. AUDIO EVENTS
========================================================= */

function setupAudioEvents() {

    if (!elements.audio) return;

    elements.audio.addEventListener("loadedmetadata", () => {

        updateProgress();

        setStatus("Ready to listen");
    });


    elements.audio.addEventListener("timeupdate", updateProgress);


    elements.audio.addEventListener("durationchange", updateProgress);


    elements.audio.addEventListener("play", () => {

        updatePlayButton();

        setStatus("Now playing");
    });


    elements.audio.addEventListener("pause", () => {

        updatePlayButton();

        if (!elements.audio.ended) {
            setStatus("Recitation paused");
        }
    });


    elements.audio.addEventListener("ended", () => {

        updatePlayButton();

        updateProgress();

        if (!elements.audio.loop) {
            setStatus("Recitation finished");
        }
    });


    elements.audio.addEventListener("waiting", () => {
        setStatus("Buffering recitation...");
    });


    elements.audio.addEventListener("error", () => {

        updatePlayButton();

        setStatus(
            "This recording could not be loaded. Please check your connection or try another Surah."
        );

        console.error(
            "Audio error:",
            elements.audio.error
        );
    });
}


/* =========================================================
   16. BUTTON EVENTS
========================================================= */

function setupButtons() {

    elements.playButton?.addEventListener(
        "click",
        togglePlayback
    );

    elements.restartButton?.addEventListener(
        "click",
        restartAudio
    );

    elements.repeatButton?.addEventListener(
        "click",
        toggleRepeat
    );

    elements.speedButton?.addEventListener(
        "click",
        changePlaybackSpeed
    );

    elements.sleepButton?.addEventListener(
        "click",
        cycleSleepTimer
    );

    elements.moreButton?.addEventListener(
        "click",
        shareTrack
    );
}


/* =========================================================
   17. ACCESSIBILITY DEFAULTS
========================================================= */

function setupAccessibility() {

    if (elements.repeatButton) {
        elements.repeatButton.setAttribute(
            "aria-pressed",
            "false"
        );

        setButtonLabel(elements.repeatButton, "Turn repeat on");
    }

    if (elements.progress) {
        elements.progress.setAttribute(
            "aria-label",
            "Audio playback position"
        );
    }

    if (elements.playButton) {
        setButtonLabel(elements.playButton, "Play recitation");
    }

    if (elements.speedButton) {
        setButtonLabel(elements.speedButton, "Playback speed 1 times");
    }
}


/* =========================================================
   18. INITIALIZATION
========================================================= */

function initializePlayer() {

    if (!elements.audio) {
        console.error("IQRANIX audio element was not found.");
        return;
    }

    loadTrackInformation();

    setupAccessibility();

    setupAudioEvents();

    setupProgressBar();

    setupButtons();

    loadAudio();

    updatePlayButton();

    updateProgress();
}


/* =========================================================
   START
========================================================= */

document.addEventListener("DOMContentLoaded", initializePlayer);
