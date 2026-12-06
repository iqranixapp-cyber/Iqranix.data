
/* =========================================================
   IQRANIX AI — LEARN THE QURAN
   Reciter: Sheikh Mahmoud Khalil Al-Husary

   Uses AlQuran Cloud:
   - Arabic Quran text: Uthmani edition
   - Verse audio: ar.husary
   - Plays one verse at a time for verse-level highlighting
========================================================= */

"use strict";

document.addEventListener("DOMContentLoaded", () => {

    /* -----------------------------------------------------
       CONFIGURATION
    ----------------------------------------------------- */

    const API = "https://api.alquran.cloud/v1";
    const TEXT_EDITION = "quran-uthmani";
    const AUDIO_EDITION = "ar.husary";
    const THEME_KEY = "iqranix_ai_theme";

    /* -----------------------------------------------------
       ELEMENTS
    ----------------------------------------------------- */

    const elements = {
        surahSelect: document.getElementById("learnSurahSelect"),
        surahName: document.getElementById("learnSurahName"),
        ayahCount: document.getElementById("learnAyahCount"),
        revelation: document.getElementById("learnRevelation"),

        verses: document.getElementById("learnVerses"),

        audio: document.getElementById("learnAudio"),
        playButton: document.getElementById("learnPlayButton"),
        playIcon: document.getElementById("learnPlayIcon"),

        previous: document.getElementById("learnPreviousAyah"),
        next: document.getElementById("learnNextAyah"),
        rewind: document.getElementById("learnRewind"),
        forward: document.getElementById("learnForward"),

        progress: document.getElementById("learnAudioProgress"),
        currentTime: document.getElementById("learnCurrentTime"),
        duration: document.getElementById("learnDuration"),

        autoScroll: document.getElementById("autoScrollToggle"),
        autoHighlight: document.getElementById("autoHighlightToggle"),

        progressPercent: document.getElementById("learnProgressPercent"),
        progressFill: document.getElementById("learnProgressFill"),
        completedAyahs: document.getElementById("learnCompletedAyahs"),
        totalAyahs: document.getElementById("learnTotalAyahs"),

        loading: document.getElementById("learnLoading"),
        error: document.getElementById("learnError"),
        errorMessage: document.getElementById("learnErrorMessage"),
        retry: document.getElementById("retryLearn"),

        syncStatus: document.getElementById("syncStatus"),
        syncStatusText: document.getElementById("syncStatusText"),

        themeButton: document.getElementById("themeButton"),
        themePanel: document.getElementById("themePanel"),
        closeThemePanel: document.getElementById("closeThemePanel")
    };

    /* -----------------------------------------------------
       STATE
    ----------------------------------------------------- */

    let surahList = [];
    let currentSurah = null;
    let currentAyahIndex = 0;

    let isPlaying = false;
    let isLoading = false;
    let requestNumber = 0;

    let completedAyahs = new Set();

    let audioProgressTimer = null;

    /* -----------------------------------------------------
       HELPERS
    ----------------------------------------------------- */

    function formatTime(seconds) {
        if (!Number.isFinite(seconds)) return "0:00";

        const minutes = Math.floor(seconds / 60);
        const remaining = Math.floor(seconds % 60);

        return `${minutes}:${String(remaining).padStart(2, "0")}`;
    }

    function showLoading(show) {
        if (elements.loading) {
            elements.loading.hidden = !show;
        }

        if (elements.verses) {
            elements.verses.style.opacity = show ? "0.45" : "1";
        }
    }

    function showError(message) {
        if (elements.errorMessage) {
            elements.errorMessage.textContent = message;
        }

        if (elements.error) {
            elements.error.hidden = false;
        }

        showLoading(false);
    }

    function hideError() {
        if (elements.error) {
            elements.error.hidden = true;
        }
    }

    function setStatus(message, active = false) {
        if (elements.syncStatusText) {
            elements.syncStatusText.textContent = message;
        }

        if (elements.syncStatus) {
            elements.syncStatus.classList.toggle("active", active);
        }
    }

    function getCurrentAyah() {
        if (!currentSurah) return null;
        return currentSurah.ayahs[currentAyahIndex] || null;
    }

    /* -----------------------------------------------------
       THEME SELECTOR
    ----------------------------------------------------- */

    function applyTheme(theme) {
        const allowedThemes = ["royal", "emerald", "white", "black"];

        if (!allowedThemes.includes(theme)) {
            theme = "royal";
        }

        document.body.dataset.theme = theme;

        try {
            localStorage.setItem(THEME_KEY, theme);
        } catch (error) {
            console.warn("Theme preference could not be saved.", error);
        }

        document.querySelectorAll(".theme-option").forEach(button => {
            const selected =
                button.dataset.themeChoice === theme;

            button.classList.toggle("selected", selected);
            button.setAttribute("aria-pressed", String(selected));
        });
    }

    function setupThemes() {
        let savedTheme = "royal";

        try {
            savedTheme = localStorage.getItem(THEME_KEY) || "royal";
        } catch (error) {
            console.warn("Could not read saved theme.", error);
        }

        applyTheme(savedTheme);

        elements.themeButton?.addEventListener("click", () => {
            if (elements.themePanel) {
                elements.themePanel.hidden =
                    !elements.themePanel.hidden;
            }
        });

        elements.closeThemePanel?.addEventListener("click", () => {
            if (elements.themePanel) {
                elements.themePanel.hidden = true;
            }
        });

        document.querySelectorAll(".theme-option").forEach(button => {
            button.addEventListener("click", () => {
                applyTheme(button.dataset.themeChoice);

                if (elements.themePanel) {
                    elements.themePanel.hidden = true;
                }
            });
        });
    }

    /* -----------------------------------------------------
       LOAD SURAH LIST
    ----------------------------------------------------- */

    async function loadSurahList() {
        try {
            setStatus("Loading Quran chapters...");

            const response = await fetch(`${API}/surah`);

            if (!response.ok) {
                throw new Error("Could not load the Quran chapters.");
            }

            const result = await response.json();

            if (result.code !== 200 || !Array.isArray(result.data)) {
                throw new Error("The chapter list was not returned correctly.");
            }

            surahList = result.data;

            if (!elements.surahSelect) return;

            elements.surahSelect.innerHTML = "";

            surahList.forEach(surah => {
                const option = document.createElement("option");

                option.value = surah.number;
                option.textContent =
                    `${surah.number}. ${surah.englishName} — ${surah.name}`;

                elements.surahSelect.appendChild(option);
            });

            elements.surahSelect.value = "1";

            await loadSurah(1);

        } catch (error) {
            console.error(error);
            showError(
                "We could not load the Quran chapters. Please check your internet connection and try again."
            );
            setStatus("Unable to connect");
        }
    }

    /* -----------------------------------------------------
       LOAD A SURAH
    ----------------------------------------------------- */

    async function loadSurah(surahNumber) {
        if (isLoading) {
            requestNumber++;
        }

        const thisRequest = ++requestNumber;

        stopAudio();

        showLoading(true);
        hideError();

        setStatus("Loading Surah...");

        if (elements.verses) {
            elements.verses.innerHTML = "";
        }

        completedAyahs.clear();
        currentAyahIndex = 0;

        try {
            const response = await fetch(
                `${API}/surah/${surahNumber}/${TEXT_EDITION}`
            );

            if (!response.ok) {
                throw new Error("Unable to load this Surah.");
            }

            const result = await response.json();

            if (
                result.code !== 200 ||
                !result.data ||
                !Array.isArray(result.data.ayahs)
            ) {
                throw new Error("The Surah data is incomplete.");
            }

            if (thisRequest !== requestNumber) return;

            currentSurah = result.data;

            renderSurahInformation();
            renderVerses();

            updateProgress();
            showLoading(false);

            setStatus("Ready to learn", true);

        } catch (error) {
            if (thisRequest !== requestNumber) return;

            console.error(error);

            showError(
                "This Surah could not be loaded. Please try again."
            );

            setStatus("Loading failed");
        } finally {
            if (thisRequest === requestNumber) {
                isLoading = false;
            }
        }
    }

    /* -----------------------------------------------------
       SURAH INFORMATION
    ----------------------------------------------------- */

    function renderSurahInformation() {
        if (!currentSurah) return;

        if (elements.surahName) {
            elements.surahName.textContent =
                `${currentSurah.englishName} (${currentSurah.name})`;
        }

        if (elements.ayahCount) {
            elements.ayahCount.textContent =
                `${currentSurah.numberOfAyahs} Ayahs`;
        }

        if (elements.revelation) {
            elements.revelation.textContent =
                currentSurah.revelationType || "";
        }

        if (elements.totalAyahs) {
            elements.totalAyahs.textContent =
                currentSurah.numberOfAyahs;
        }
    }

    /* -----------------------------------------------------
       RENDER VERSES
    ----------------------------------------------------- */

    function renderVerses() {
        if (!elements.verses || !currentSurah) return;

        const fragment = document.createDocumentFragment();

        currentSurah.ayahs.forEach((ayah, index) => {
            const row = document.createElement("div");
            row.className = "learn-verse-row";
            row.dataset.ayahIndex = index;

            const number = document.createElement("span");
            number.className = "verse-number";
            number.textContent = ayah.numberInSurah;

            const verse = document.createElement("p");
            verse.className = "learn-verse";
            verse.textContent = ayah.text;
            verse.dir = "rtl";
            verse.lang = "ar";

            row.appendChild(number);
            row.appendChild(verse);

            row.addEventListener("click", () => {
                playAyah(index);
            });

            fragment.appendChild(row);
        });

        elements.verses.appendChild(fragment);
    }

    /* -----------------------------------------------------
       HIGHLIGHT CURRENT VERSE
    ----------------------------------------------------- */

    function highlightAyah(index) {
        if (!elements.verses) return;

        const rows = elements.verses.querySelectorAll(
            ".learn-verse-row"
        );

        rows.forEach((row, rowIndex) => {
            row.classList.remove(
                "active-verse",
                "completed-verse"
            );

            if (completedAyahs.has(rowIndex)) {
                row.classList.add("completed-verse");
            }

            if (
                rowIndex === index &&
                elements.autoHighlight?.checked !== false
            ) {
                row.classList.add("active-verse");
            }
        });

        const activeRow = rows[index];

        if (
            activeRow &&
            elements.autoScroll?.checked !== false
        ) {
            activeRow.scrollIntoView({
                behavior: "smooth",
                block: "center"
            });
        }
    }

    /* -----------------------------------------------------
       AUDIO PLAYBACK
    ----------------------------------------------------- */

    async function playAyah(index) {
        if (!currentSurah) return;

        if (index < 0 || index >= currentSurah.ayahs.length) {
            return;
        }

        const thisRequest = ++requestNumber;

        currentAyahIndex = index;
        isLoading = true;

        const ayah = getCurrentAyah();

        stopAudio(false);

        highlightAyah(index);
        updateProgress();

        setStatus(
            `Loading Ayah ${ayah.numberInSurah}...`
        );

        try {
            const reference =
                `${currentSurah.number}:${ayah.numberInSurah}`;

            const response = await fetch(
                `${API}/ayah/${reference}/${AUDIO_EDITION}`
            );

            if (!response.ok) {
                throw new Error("Audio could not be loaded.");
            }

            const result = await response.json();

            if (
                result.code !== 200 ||
                !result.data ||
                !result.data.audio
            ) {
                throw new Error("No audio file was returned for this verse.");
            }

            if (thisRequest !== requestNumber) return;

            elements.audio.src = result.data.audio;
            elements.audio.load();

            await elements.audio.play();

            if (thisRequest !== requestNumber) {
                elements.audio.pause();
                return;
            }

            isPlaying = true;
            isLoading = false;

            updatePlayButton();
            setStatus(
                `Playing Ayah ${ayah.numberInSurah}`,
                true
            );

        } catch (error) {
            if (thisRequest !== requestNumber) return;

            console.error(error);

            isPlaying = false;
            isLoading = false;

            updatePlayButton();

            setStatus("Audio unavailable");

            showError(
                "The recitation audio could not be loaded. Please check your connection or try another verse."
            );
        }
    }

    function stopAudio(clearSource = true) {
        if (!elements.audio) return;

        elements.audio.pause();

        if (clearSource) {
            elements.audio.removeAttribute("src");
            elements.audio.load();
        }

        isPlaying = false;
        updatePlayButton();

        if (audioProgressTimer) {
            clearInterval(audioProgressTimer);
            audioProgressTimer = null;
        }
    }

    async function togglePlayback() {
        if (!currentSurah) return;

        if (isPlaying) {
            elements.audio.pause();
            isPlaying = false;

            updatePlayButton();
            setStatus("Paused");

            return;
        }

        if (elements.audio.src && elements.audio.currentTime > 0) {
            try {
                await elements.audio.play();

                isPlaying = true;
                updatePlayButton();
                setStatus("Recitation resumed", true);

                return;
            } catch (error) {
                console.warn(error);
            }
        }

        await playAyah(currentAyahIndex);
    }

    function updatePlayButton() {
        if (!elements.playIcon) return;

        elements.playIcon.textContent = isPlaying ? "Ⅱ" : "▶";

        elements.playButton?.setAttribute(
            "aria-label",
            isPlaying ? "Pause recitation" : "Play recitation"
        );
    }

    /* -----------------------------------------------------
       NEXT / PREVIOUS AYAH
    ----------------------------------------------------- */

    function nextAyah() {
        if (!currentSurah) return;

        if (currentAyahIndex < currentSurah.ayahs.length - 1) {
            playAyah(currentAyahIndex + 1);
        } else {
            stopAudio();

            setStatus("Surah completed", true);

            completedAyahs.add(currentAyahIndex);
            highlightAyah(currentAyahIndex);
            updateProgress();
        }
    }

    function previousAyah() {
        if (!currentSurah) return;

        if (elements.audio.currentTime > 3) {
            playAyah(currentAyahIndex);
            return;
        }

        if (currentAyahIndex > 0) {
            playAyah(currentAyahIndex - 1);
        }
    }

    /* -----------------------------------------------------
       AUDIO EVENTS
    ----------------------------------------------------- */

    function setupAudioEvents() {
        if (!elements.audio) return;

        elements.audio.addEventListener("ended", () => {
            completedAyahs.add(currentAyahIndex);

            highlightAyah(currentAyahIndex);
            updateProgress();

            if (
                currentAyahIndex <
                currentSurah.ayahs.length - 1
            ) {
                nextAyah();
            } else {
                isPlaying = false;

                updatePlayButton();
                setStatus("Surah completed", true);
            }
        });

        elements.audio.addEventListener("play", () => {
            isPlaying = true;
            updatePlayButton();
        });

        elements.audio.addEventListener("pause", () => {
            isPlaying = false;
            updatePlayButton();
        });

        elements.audio.addEventListener("timeupdate", updateAudioProgress);

        elements.audio.addEventListener("loadedmetadata", () => {
            if (elements.duration) {
                elements.duration.textContent =
                    formatTime(elements.audio.duration);
            }
        });

        elements.audio.addEventListener("error", () => {
            if (!elements.audio.src) return;

            setStatus("Audio could not be played");
        });
    }

    /* -----------------------------------------------------
       AUDIO PROGRESS
    ----------------------------------------------------- */

    function updateAudioProgress() {
        if (!elements.audio) return;

        const current = elements.audio.currentTime || 0;
        const duration = elements.audio.duration || 0;

        if (elements.currentTime) {
            elements.currentTime.textContent = formatTime(current);
        }

        if (elements.duration) {
            elements.duration.textContent = formatTime(duration);
        }

        if (elements.progress) {
            const percentage = duration
                ? (current / duration) * 100
                : 0;

            if ("value" in elements.progress) {
                elements.progress.value = percentage;
            } else {
                elements.progress.style.width = `${percentage}%`;
            }
        }
    }

    /* -----------------------------------------------------
       LESSON PROGRESS
    ----------------------------------------------------- */

    function updateProgress() {
        if (!currentSurah) return;

        const total = currentSurah.ayahs.length;
        const completed = completedAyahs.size;

        const percentage = total
            ? Math.round((completed / total) * 100)
            : 0;

        if (elements.progressPercent) {
            elements.progressPercent.textContent =
                `${percentage}%`;
        }

        if (elements.progressFill) {
            elements.progressFill.style.width =
                `${percentage}%`;
        }

        if (elements.completedAyahs) {
            elements.completedAyahs.textContent = completed;
        }

        if (elements.totalAyahs) {
            elements.totalAyahs.textContent = total;
        }
    }

    /* -----------------------------------------------------
       PLAYER CONTROLS
    ----------------------------------------------------- */

    function setupPlayerControls() {
        elements.playButton?.addEventListener("click", togglePlayback);

        elements.next?.addEventListener("click", nextAyah);

        elements.previous?.addEventListener("click", previousAyah);

        elements.rewind?.addEventListener("click", () => {
            if (!elements.audio.src) return;

            elements.audio.currentTime = Math.max(
                0,
                elements.audio.currentTime - 10
            );
        });

        elements.forward?.addEventListener("click", () => {
            if (!elements.audio.src) return;

            const duration = elements.audio.duration || Infinity;

            elements.audio.currentTime = Math.min(
                duration,
                elements.audio.currentTime + 10
            );
        });
    }

    /* -----------------------------------------------------
       SURAH SELECTOR
    ----------------------------------------------------- */

    function setupSurahSelector() {
        elements.surahSelect?.addEventListener("change", event => {
            const number = Number(event.target.value);

            if (number >= 1 && number <= 114) {
                loadSurah(number);
            }
        });
    }

    /* -----------------------------------------------------
       RETRY
    ----------------------------------------------------- */

    elements.retry?.addEventListener("click", () => {
        hideError();

        if (currentSurah) {
            loadSurah(currentSurah.number);
        } else {
            loadSurahList();
        }
    });

    /* -----------------------------------------------------
       START
    ----------------------------------------------------- */

    setupThemes();
    setupAudioEvents();
    setupPlayerControls();
    setupSurahSelector();

    loadSurahList();

});
