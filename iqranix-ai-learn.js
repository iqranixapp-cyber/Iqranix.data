
/* =========================================================
   IQRANIX AI — MADINAH MUSHAF READER
   604-page Mushaf | Al-Husary audio | Live verse highlight

   Quran Foundation data is accessed through the IQRANIX
   Cloudflare Worker. No API secrets are exposed here.
========================================================= */

"use strict";

document.addEventListener("DOMContentLoaded", () => {

    /* =====================================================
       CONFIGURATION
    ===================================================== */

    const WORKER = "https://iqranix-quran.athmanbilal16.workers.dev";

    const QURAN_AUDIO = "https://api.alquran.cloud/v1";
    const AUDIO_EDITION = "ar.husary";

    const MUSHAF_ID = 1;
    const THEME_KEY = "iqranix_ai_theme";

    const PAGE_CACHE_LIMIT = 12;

    /* =====================================================
       ELEMENTS
    ===================================================== */

    const el = {
        surahSelect: document.getElementById("learnSurahSelect"),

        page: document.getElementById("mushafPage"),
        lines: document.getElementById("mushafLines"),

        pageNumber: document.getElementById("mushafPageNumber"),
        pageLabel: document.getElementById("mushafPageLabel"),

        headerSurah: document.getElementById("mushafHeaderSurah"),
        headerJuz: document.getElementById("mushafHeaderJuz"),
        footerPage: document.getElementById("mushafFooterPage"),

        previousPage: document.getElementById("mushafPreviousPage"),
        nextPage: document.getElementById("mushafNextPage"),
        previousPageSmall: document.getElementById("mushafPreviousPageSmall"),
        nextPageSmall: document.getElementById("mushafNextPageSmall"),
        firstPage: document.getElementById("mushafFirstPage"),
        lastPage: document.getElementById("mushafLastPage"),

        syncStatus: document.getElementById("syncStatus"),
        syncStatusText: document.getElementById("syncStatusText"),

        audio: document.getElementById("learnAudio"),
        playButton: document.getElementById("learnPlayButton"),
        playIcon: document.getElementById("learnPlayIcon"),

        previousAyah: document.getElementById("learnPreviousAyah"),
        nextAyah: document.getElementById("learnNextAyah"),
        rewind: document.getElementById("learnRewind"),
        forward: document.getElementById("learnForward"),

        audioProgress: document.getElementById("learnAudioProgress"),
        currentTime: document.getElementById("learnCurrentTime"),
        duration: document.getElementById("learnDuration"),
        currentAyahLabel: document.getElementById("currentAyahLabel"),

        autoPageTurn: document.getElementById("autoScrollToggle"),
        autoHighlight: document.getElementById("autoHighlightToggle"),

        progressPercent: document.getElementById("learnProgressPercent"),
        progressFill: document.getElementById("learnProgressFill"),
        completedAyahs: document.getElementById("learnCompletedAyahs"),
        totalAyahs: document.getElementById("learnTotalAyahs"),

        loading: document.getElementById("learnLoading"),
        error: document.getElementById("learnError"),
        errorMessage: document.getElementById("learnErrorMessage"),
        retry: document.getElementById("retryLearn"),

        themeButton: document.getElementById("themeButton"),
        themePanel: document.getElementById("themePanel"),
        closeThemePanel: document.getElementById("closeThemePanel")
    };

    /* =====================================================
       STATE
    ===================================================== */

    let surahs = [];
    let currentSurah = null;

    let currentPage = 1;
    let currentVerseIndex = 0;

    let chapterVerses = [];
    let currentPageData = null;

    let completedVerses = new Set();

    let pageCache = new Map();
    let chapterCache = new Map();

    let isPlaying = false;
    let isLoading = false;

    let requestToken = 0;
    let audioToken = 0;

    let touchStartX = 0;
    let touchStartY = 0;

    /* =====================================================
       HELPERS
    ===================================================== */

    function setStatus(message, active = false) {
        if (el.syncStatusText) {
            el.syncStatusText.textContent = message;
        }

        el.syncStatus?.classList.toggle("active", active);
    }

    function showLoading(show) {
        if (el.loading) {
            el.loading.hidden = !show;
        }
    }

    function showError(message) {
        if (el.errorMessage) {
            el.errorMessage.textContent = message;
        }

        if (el.error) {
            el.error.hidden = false;
        }

        showLoading(false);
    }

    function hideError() {
        if (el.error) {
            el.error.hidden = true;
        }
    }

    function formatTime(seconds) {
        if (!Number.isFinite(seconds)) return "0:00";

        const minutes = Math.floor(seconds / 60);
        const remainder = Math.floor(seconds % 60);

        return `${minutes}:${String(remainder).padStart(2, "0")}`;
    }

    function getVerseKey(verse) {
        return verse?.verse_key ||
            `${currentSurah?.number}:${verse?.verse_number}`;
    }

    function getVerseNumber(verse) {
        return Number(
            verse?.verse_number ||
            verse?.numberInSurah ||
            getVerseKey(verse).split(":")[1]
        );
    }

    function unwrapResponse(data) {
        if (Array.isArray(data)) return data;

        if (Array.isArray(data?.verses)) return data.verses;
        if (Array.isArray(data?.data?.verses)) return data.data.verses;
        if (Array.isArray(data?.data)) return data.data;

        if (Array.isArray(data?.chapters)) return data.chapters;
        if (Array.isArray(data?.data?.chapters)) return data.data.chapters;

        return [];
    }

    async function fetchJSON(url) {
        const response = await fetch(url, {
            headers: {
                "Accept": "application/json"
            }
        });

        if (!response.ok) {
            throw new Error(
                `Request failed (${response.status}): ${url}`
            );
        }

        return response.json();
    }

    function makeWorkerURL(path, params = {}) {
        const url = new URL(WORKER + path);

        Object.entries(params).forEach(([key, value]) => {
            if (value !== undefined && value !== null) {
                url.searchParams.set(key, value);
            }
        });

        return url.toString();
    }

    /* =====================================================
       THEMES
    ===================================================== */

    function applyTheme(theme) {
        const allowed = ["royal", "emerald", "white", "black"];

        if (!allowed.includes(theme)) {
            theme = "royal";
        }

        document.body.dataset.theme = theme;

        try {
            localStorage.setItem(THEME_KEY, theme);
        } catch (error) {
            console.warn("Could not save theme.", error);
        }

        document.querySelectorAll(".theme-option").forEach(button => {
            const selected =
                button.dataset.themeChoice === theme;

            button.classList.toggle("selected", selected);
            button.setAttribute("aria-pressed", String(selected));
        });
    }

    function setupThemes() {
        let saved = "royal";

        try {
            saved = localStorage.getItem(THEME_KEY) || "royal";
        } catch (error) {
            console.warn(error);
        }

        applyTheme(saved);

        el.themeButton?.addEventListener("click", () => {
            if (el.themePanel) {
                el.themePanel.hidden = !el.themePanel.hidden;
            }
        });

        el.closeThemePanel?.addEventListener("click", () => {
            if (el.themePanel) {
                el.themePanel.hidden = true;
            }
        });

        document.querySelectorAll(".theme-option").forEach(button => {
            button.addEventListener("click", () => {
                applyTheme(button.dataset.themeChoice);

                if (el.themePanel) {
                    el.themePanel.hidden = true;
                }
            });
        });
    }

    /* =====================================================
       LOAD SURAH LIST
    ===================================================== */

    async function loadSurahs() {
        try {
            setStatus("Loading Quran chapters...");

            const result = await fetchJSON(
                `${QURAN_AUDIO}/surah`
            );

            if (!result.data || !Array.isArray(result.data)) {
                throw new Error("Invalid Surah list.");
            }

            surahs = result.data;

            el.surahSelect.innerHTML = "";

            surahs.forEach(surah => {
                const option = document.createElement("option");

                option.value = surah.number;
                option.textContent =
                    `${surah.number}. ${surah.englishName} — ${surah.name}`;

                el.surahSelect.appendChild(option);
            });

            el.surahSelect.value = "1";

            await selectSurah(1);

        } catch (error) {
            console.error(error);

            showError(
                "Could not load the Surah list. Please check your connection."
            );

            setStatus("Connection unavailable");
        }
    }

    /* =====================================================
       LOAD CHAPTER LAYOUT DATA
    ===================================================== */

    async function loadChapterLayout(chapterNumber) {

        if (chapterCache.has(chapterNumber)) {
            return chapterCache.get(chapterNumber);
        }

        setStatus("Preparing Mushaf page layout...");

        /*
          The Worker must forward these query parameters
          to Quran Foundation:

          chapter_number
          words=true
          word_fields=text_uthmani,page_number,line_number
        */

        const url = makeWorkerURL(
            "/api/verses/by_chapter",
            {
                chapter_number: chapterNumber,
                words: "true",
                word_fields: "text_uthmani,page_number,line_number"
            }
        );

        const response = await fetchJSON(url);
        const verses = unwrapResponse(response);

        if (!verses.length) {
            throw new Error("No chapter verses were returned.");
        }

        const firstWord = verses
            .flatMap(verse => verse.words || [])
            .find(word => Number(word.page_number) > 0);

        if (!firstWord) {
            throw new Error(
                "Mushaf page information is missing. The Worker must return word-level page_number and line_number fields."
            );
        }

        const layout = {
            verses,
            firstPage: Number(firstWord.page_number)
        };

        chapterCache.set(chapterNumber, layout);

        return layout;
    }

    /* =====================================================
       SELECT SURAH
    ===================================================== */

    async function selectSurah(number) {
        const surah = surahs.find(
            item => Number(item.number) === Number(number)
        );

        if (!surah) return;

        const thisRequest = ++requestToken;

        stopAudio();

        showLoading(true);
        hideError();

        currentSurah = surah;
        currentVerseIndex = 0;

        chapterVerses = [];
        currentPageData = null;

        completedVerses.clear();

        pageCache.clear();

        updateSurahLabels();

        try {
            const layout = await loadChapterLayout(number);

            if (thisRequest !== requestToken) return;

            chapterVerses = layout.verses;

            if (el.totalAyahs) {
                el.totalAyahs.textContent = surah.numberOfAyahs;
            }

            await displayPage(layout.firstPage);

            if (thisRequest !== requestToken) return;

            showLoading(false);
            setStatus("Mushaf ready", true);

            updateProgress();

        } catch (error) {
            if (thisRequest !== requestToken) return;

            console.error("Mushaf loading error:", error);

            showError(
                error.message ||
                "Could not load the Mushaf. Please try again."
            );

            setStatus("Mushaf unavailable");
        }
    }

    function updateSurahLabels() {
        if (!currentSurah) return;

        if (el.headerSurah) {
            el.headerSurah.textContent =
                currentSurah.name || currentSurah.englishName;
        }

        if (el.headerJuz) {
            el.headerJuz.textContent = "MADINAH MUSHAF";
        }

        if (el.currentAyahLabel) {
            el.currentAyahLabel.textContent =
                `${currentSurah.englishName} · Ayah 1`;
        }
    }

    /* =====================================================
       LOAD ONE MUSHAF PAGE
    ===================================================== */

    async function fetchMushafPage(pageNumber) {

        if (pageCache.has(pageNumber)) {
            return pageCache.get(pageNumber);
        }

        /*
          This page endpoint must be exposed by the Worker.

          Expected request:
          /api/verses/by_page?page_number=1&mushaf=1&words=true

          The Worker must forward the request to:
          Quran Foundation Content API v4
        */

        const url = makeWorkerURL(
            "/api/verses/by_page",
            {
                page_number: pageNumber,
                mushaf: MUSHAF_ID,
                words: "true",
                word_fields: "text_uthmani,page_number,line_number"
            }
        );

        const response = await fetchJSON(url);
        const verses = unwrapResponse(response);

        if (!verses.length) {
            throw new Error(
                `No Mushaf verses were returned for page ${pageNumber}.`
            );
        }

        const words = [];

        verses.forEach(verse => {
            (verse.words || []).forEach(word => {
                if (
                    Number(word.page_number) === Number(pageNumber) &&
                    word.line_number !== null &&
                    word.line_number !== undefined
                ) {
                    words.push({
                        ...word,
                        verse_key: word.verse_key || verse.verse_key,
                        verse_number:
                            word.verse_number || verse.verse_number
                    });
                }
            });
        });

        if (!words.length) {
            throw new Error(
                "The page response did not contain word-level Mushaf layout data."
            );
        }

        const pageData = {
            verses,
            words
        };

        pageCache.set(pageNumber, pageData);

        if (pageCache.size > PAGE_CACHE_LIMIT) {
            const oldestKey = pageCache.keys().next().value;
            pageCache.delete(oldestKey);
        }

        return pageData;
    }

    /* =====================================================
       DISPLAY PAGE
    ===================================================== */

    async function displayPage(pageNumber) {
        if (pageNumber < 1 || pageNumber > 604) return;

        const thisRequest = ++requestToken;

        showLoading(true);
        setStatus(`Opening Mushaf page ${pageNumber}...`);

        try {
            const pageData = await fetchMushafPage(pageNumber);

            if (thisRequest !== requestToken) return;

            currentPage = pageNumber;
            currentPageData = pageData;

            renderMushafPage(pageData);

            updatePageNavigation();
            updateActiveVerseHighlight();

            showLoading(false);
            setStatus(`Mushaf page ${pageNumber}`, true);

        } catch (error) {
            if (thisRequest !== requestToken) return;

            console.error(error);

            showError(
                error.message ||
                "Unable to open this Mushaf page."
            );

            setStatus("Page unavailable");
        }
    }

    /* =====================================================
       GROUP WORDS BY ORIGINAL MUSHAF LINE
    ===================================================== */

    function groupWordsByLine(words) {
        const groups = new Map();

        words.forEach(word => {
            const lineNumber = Number(word.line_number);

            if (!Number.isFinite(lineNumber)) return;

            if (!groups.has(lineNumber)) {
                groups.set(lineNumber, []);
            }

            groups.get(lineNumber).push(word);
        });

        return [...groups.entries()]
            .sort((a, b) => a[0] - b[0]);
    }

    /* =====================================================
       RENDER MUSHAF
    ===================================================== */

    function renderMushafPage(pageData) {
        if (!el.lines) return;

        el.lines.innerHTML = "";

        const groupedLines = groupWordsByLine(pageData.words);

        const fragment = document.createDocumentFragment();

        groupedLines.forEach(([lineNumber, words]) => {
            const line = document.createElement("div");

            line.className = "mushaf-line";
            line.dataset.lineNumber = lineNumber;

            words.forEach(word => {
                const span = document.createElement("span");

                span.className = "mushaf-word";

                span.textContent =
                    word.text_uthmani ||
                    word.text_qpc_hafs ||
                    "";

                span.dataset.verseKey = word.verse_key || "";
                span.dataset.position = word.position || "";
                span.dataset.lineNumber = lineNumber;

                if (word.char_type_name === "end") {
                    span.classList.add("mushaf-ayah-marker");
                }

                line.appendChild(span);
            });

            fragment.appendChild(line);
        });

        el.lines.appendChild(fragment);

        if (el.pageNumber) {
            el.pageNumber.textContent = currentPage;
        }

        if (el.footerPage) {
            el.footerPage.textContent = currentPage;
        }

        if (el.pageLabel) {
            el.pageLabel.textContent =
                `Page ${currentPage} of 604`;
        }

        updatePageSurahHeader(pageData);
    }

    /* =====================================================
       PAGE SURAH HEADER
    ===================================================== */

    function updatePageSurahHeader(pageData) {
        const firstVerse = pageData.verses[0];

        if (!firstVerse) return;

        const chapterNumber = Number(
            firstVerse.verse_key?.split(":")[0] ||
            currentSurah.number
        );

        const chapter = surahs.find(
            item => item.number === chapterNumber
        );

        if (el.headerSurah && chapter) {
            el.headerSurah.textContent = chapter.name;
        }

        if (el.headerJuz) {
            el.headerJuz.textContent =
                `PAGE ${currentPage}`;
        }
    }

    /* =====================================================
       VERSE HIGHLIGHTING
    ===================================================== */

    function updateActiveVerseHighlight() {
        if (!currentSurah || !el.lines) return;

        const verse = chapterVerses[currentVerseIndex];

        if (!verse) return;

        const activeKey = getVerseKey(verse);

        const words = el.lines.querySelectorAll(".mushaf-word");

        words.forEach(word => {
            word.classList.remove(
                "active-word",
                "active-ayah",
                "completed-word"
            );

            if (completedVerses.has(word.dataset.verseKey)) {
                word.classList.add("completed-word");
            }

            if (
                el.autoHighlight?.checked !== false &&
                word.dataset.verseKey === activeKey
            ) {
                word.classList.add("active-word");
            }
        });

        if (el.currentAyahLabel) {
            el.currentAyahLabel.textContent =
                `${currentSurah.englishName} · Ayah ${getVerseNumber(verse)}`;
        }
    }

    /* =====================================================
       FIND PAGE FOR A VERSE
    ===================================================== */

    function getVersePage(verse) {
        if (!verse) return null;

        const firstWord = (verse.words || []).find(
            word => Number(word.page_number) > 0
        );

        if (firstWord) {
            return Number(firstWord.page_number);
        }

        return Number(verse.page_number) || null;
    }

    /* =====================================================
       PLAY AUDIO FOR ONE AYAH
    ===================================================== */

    async function playAyah(index) {
        if (!currentSurah) return;

        if (index < 0 || index >= chapterVerses.length) return;

        const verse = chapterVerses[index];
        const thisAudio = ++audioToken;

        currentVerseIndex = index;

        stopAudio(false);

        updateActiveVerseHighlight();
        updateProgress();

        const page = getVersePage(verse);

        if (page && page !== currentPage) {
            if (el.autoPageTurn?.checked !== false) {
                await displayPage(page);
            }
        }

        if (thisAudio !== audioToken) return;

        updateActiveVerseHighlight();

        setStatus(
            `Preparing Ayah ${getVerseNumber(verse)}...`
        );

        try {
            const verseKey = getVerseKey(verse);

            const result = await fetchJSON(
                `${QURAN_AUDIO}/ayah/${verseKey}/${AUDIO_EDITION}`
            );

            if (!result.data?.audio) {
                throw new Error("No audio returned.");
            }

            if (thisAudio !== audioToken) return;

            el.audio.src = result.data.audio;
            el.audio.load();

            await el.audio.play();

            if (thisAudio !== audioToken) {
                el.audio.pause();
                return;
            }

            isPlaying = true;
            updatePlayButton();

            setStatus(
                `Reciting Ayah ${getVerseNumber(verse)}`,
                true
            );

        } catch (error) {
            if (thisAudio !== audioToken) return;

            console.error(error);

            isPlaying = false;
            updatePlayButton();

            setStatus("Audio unavailable");

            showError(
                "The Al-Husary recitation could not be loaded. Please try again."
            );
        }
    }

    /* =====================================================
       STOP AUDIO
    ===================================================== */

    function stopAudio(clearSource = true) {
        if (!el.audio) return;

        el.audio.pause();

        if (clearSource) {
            el.audio.removeAttribute("src");
            el.audio.load();
        }

        isPlaying = false;
        updatePlayButton();
    }

    /* =====================================================
       PLAY / PAUSE
    ===================================================== */

    async function togglePlayback() {
        if (!currentSurah || !chapterVerses.length) return;

        if (isPlaying) {
            el.audio.pause();
            isPlaying = false;

            updatePlayButton();
            setStatus("Recitation paused");

            return;
        }

        if (el.audio.src && el.audio.currentTime > 0) {
            try {
                await el.audio.play();

                isPlaying = true;
                updatePlayButton();
                setStatus("Recitation resumed", true);

                return;
            } catch (error) {
                console.warn(error);
            }
        }

        await playAyah(currentVerseIndex);
    }

    function updatePlayButton() {
        if (el.playIcon) {
            el.playIcon.textContent = isPlaying ? "Ⅱ" : "▶";
        }

        el.playButton?.setAttribute(
            "aria-label",
            isPlaying ? "Pause recitation" : "Play recitation"
        );
    }

    /* =====================================================
       AUDIO ENDED — MOVE TO NEXT VERSE
    ===================================================== */

    function setupAudioEvents() {
        el.audio?.addEventListener("ended", async () => {
            const finishedVerse = chapterVerses[currentVerseIndex];

            if (finishedVerse) {
                completedVerses.add(getVerseKey(finishedVerse));
            }

            updateProgress();

            if (currentVerseIndex < chapterVerses.length - 1) {
                await playAyah(currentVerseIndex + 1);
            } else {
                isPlaying = false;

                updatePlayButton();
                updateActiveVerseHighlight();

                setStatus("Surah recitation completed", true);
            }
        });

        el.audio?.addEventListener("timeupdate", () => {
            const duration = el.audio.duration || 0;
            const current = el.audio.currentTime || 0;

            if (el.currentTime) {
                el.currentTime.textContent = formatTime(current);
            }

            if (el.duration) {
                el.duration.textContent = formatTime(duration);
            }

            if (el.audioProgress) {
                el.audioProgress.value = duration
                    ? (current / duration) * 100
                    : 0;
            }
        });

        el.audio?.addEventListener("loadedmetadata", () => {
            if (el.duration) {
                el.duration.textContent =
                    formatTime(el.audio.duration);
            }
        });

        el.audio?.addEventListener("pause", () => {
            isPlaying = false;
            updatePlayButton();
        });

        el.audio?.addEventListener("play", () => {
            isPlaying = true;
            updatePlayButton();
        });
    }

    /* =====================================================
       AUDIO SEEKING
    ===================================================== */

    el.audioProgress?.addEventListener("input", () => {
        if (!el.audio.duration) return;

        const percentage = Number(el.audioProgress.value);

        el.audio.currentTime =
            (percentage / 100) * el.audio.duration;
    });

    /* =====================================================
       VERSE CONTROLS
    ===================================================== */

    function nextAyah() {
        if (currentVerseIndex < chapterVerses.length - 1) {
            playAyah(currentVerseIndex + 1);
        }
    }

    function previousAyah() {
        if (el.audio.currentTime > 3) {
            playAyah(currentVerseIndex);
            return;
        }

        if (currentVerseIndex > 0) {
            playAyah(currentVerseIndex - 1);
        }
    }

    el.playButton?.addEventListener("click", togglePlayback);
    el.nextAyah?.addEventListener("click", nextAyah);
    el.previousAyah?.addEventListener("click", previousAyah);

    el.rewind?.addEventListener("click", () => {
        el.audio.currentTime = Math.max(
            0,
            el.audio.currentTime - 10
        );
    });

    el.forward?.addEventListener("click", () => {
        el.audio.currentTime = Math.min(
            el.audio.duration || Infinity,
            el.audio.currentTime + 10
        );
    });

    /* =====================================================
       PAGE NAVIGATION
    ===================================================== */

    async function nextPage() {
        if (currentPage < 604) {
            await displayPage(currentPage + 1);
        }
    }

    async function previousPage() {
        if (currentPage > 1) {
            await displayPage(currentPage - 1);
        }
    }

    el.nextPage?.addEventListener("click", nextPage);
    el.nextPageSmall?.addEventListener("click", nextPage);

    el.previousPage?.addEventListener("click", previousPage);
    el.previousPageSmall?.addEventListener("click", previousPage);

    el.firstPage?.addEventListener("click", () => {
        displayPage(1);
    });

    el.lastPage?.addEventListener("click", () => {
        displayPage(604);
    });

    function updatePageNavigation() {
        const atStart = currentPage <= 1;
        const atEnd = currentPage >= 604;

        [
            el.previousPage,
            el.previousPageSmall,
            el.firstPage
        ].forEach(button => {
            if (button) button.disabled = atStart;
        });

        [
            el.nextPage,
            el.nextPageSmall,
            el.lastPage
        ].forEach(button => {
            if (button) button.disabled = atEnd;
        });
    }

    /* =====================================================
       HORIZONTAL SWIPE
    ===================================================== */

    el.page?.addEventListener("touchstart", event => {
        const touch = event.changedTouches[0];

        touchStartX = touch.screenX;
        touchStartY = touch.screenY;
    }, { passive: true });

    el.page?.addEventListener("touchend", event => {
        const touch = event.changedTouches[0];

        const differenceX = touch.screenX - touchStartX;
        const differenceY = touch.screenY - touchStartY;

        if (Math.abs(differenceX) < 55) return;
        if (Math.abs(differenceX) < Math.abs(differenceY) * 1.2) return;

        /*
          Reading direction is right-to-left:
          Swipe left = next page
          Swipe right = previous page
        */

        if (differenceX < 0) {
            nextPage();
        } else {
            previousPage();
        }
    }, { passive: true });

    /* =====================================================
       SURAH SELECTOR
    ===================================================== */

    el.surahSelect?.addEventListener("change", event => {
        selectSurah(Number(event.target.value));
    });

    /* =====================================================
       PROGRESS
    ===================================================== */

    function updateProgress() {
        if (!currentSurah) return;

        const total = Number(currentSurah.numberOfAyahs) || 0;
        const completed = completedVerses.size;

        const percentage = total
            ? Math.round((completed / total) * 100)
            : 0;

        if (el.progressPercent) {
            el.progressPercent.textContent = `${percentage}%`;
        }

        if (el.progressFill) {
            el.progressFill.style.width = `${percentage}%`;
        }

        if (el.completedAyahs) {
            el.completedAyahs.textContent = completed;
        }

        if (el.totalAyahs) {
            el.totalAyahs.textContent = total;
        }
    }

    /* =====================================================
       REFRESH ACTIVE HIGHLIGHT WHEN TOGGLE CHANGES
    ===================================================== */

    el.autoHighlight?.addEventListener(
        "change",
        updateActiveVerseHighlight
    );

    /* =====================================================
       RETRY
    ===================================================== */

    el.retry?.addEventListener("click", () => {
        hideError();

        if (currentSurah) {
            chapterCache.delete(currentSurah.number);
            pageCache.clear();

            selectSurah(currentSurah.number);
        } else {
            loadSurahs();
        }
    });

    /* =====================================================
       INITIALIZE
    ===================================================== */

    setupThemes();
    setupAudioEvents();

    loadSurahs();

});
