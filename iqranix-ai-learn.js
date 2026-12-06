
/* =========================================================
   IQRANIX AI — FULL SCREEN QURAN LEARNING READER
   Reciter: Mahmoud Khalil Al-Husary
   Quran Foundation Worker + AlQuran Cloud Audio
   Corrected Mushaf Page Fitting
========================================================= */

"use strict";

/* =========================================================
   CONFIGURATION
========================================================= */

const WORKER =
    "https://iqranix-quran.athmanbilal16.workers.dev";

const AUDIO_API =
    "https://api.alquran.cloud/v1/ayah";

const AUDIO_EDITION = "ar.husary";

const DEFAULT_THEME = "royal";

const THEMES = [
    "royal",
    "emerald",
    "white",
    "black"
];

/* =========================================================
   ELEMENTS
========================================================= */

const $ = id => document.getElementById(id);

const elements = {
    surahSelect: $("learnSurahSelect"),

    pageNumber: $("mushafPageNumber"),
    pageLabel: $("mushafPageLabel"),
    footerPage: $("mushafFooterPage"),

    page: $("mushafPage"),
    lines: $("mushafLines"),

    headerSurah: $("mushafHeaderSurah"),
    headerJuz: $("mushafHeaderJuz"),

    previousPage: $("mushafPreviousPage"),
    nextPage: $("mushafNextPage"),

    previousPageSmall: $("mushafPreviousPageSmall"),
    nextPageSmall: $("mushafNextPageSmall"),

    firstPage: $("mushafFirstPage"),
    lastPage: $("mushafLastPage"),

    audio: $("learnAudio"),
    playButton: $("learnPlayButton"),
    playIcon: $("learnPlayIcon"),

    currentAyahLabel: $("currentAyahLabel"),

    currentTime: $("learnCurrentTime"),
    duration: $("learnDuration"),
    audioProgress: $("learnAudioProgress"),

    previousAyah: $("learnPreviousAyah"),
    nextAyah: $("learnNextAyah"),
    rewind: $("learnRewind"),
    forward: $("learnForward"),

    autoPageTurn: $("autoScrollToggle"),
    autoHighlight: $("autoHighlightToggle"),

    themeButton: $("themeButton"),
    themePanel: $("themePanel"),
    closeThemePanel: $("closeThemePanel"),

    syncStatus: $("syncStatus"),
    syncStatusText: $("syncStatusText"),

    loading: $("learnLoading"),
    error: $("learnError"),
    errorMessage: $("learnErrorMessage"),
    retry: $("retryLearn"),

    progressPercent: $("learnProgressPercent"),
    progressFill: $("learnProgressFill"),
    completedAyahs: $("learnCompletedAyahs"),
    totalAyahs: $("learnTotalAyahs")
};

/* =========================================================
   APPLICATION STATE
========================================================= */

let chapters = [];

let currentSurah = null;
let chapterVerses = [];

let currentAyahIndex = 0;
let currentPage = 1;

let completedAyahs = new Set();

let pageCache = new Map();
let audioUrlCache = new Map();

let chapterRequestToken = 0;
let pageRequestToken = 0;
let audioRequestToken = 0;

let isPlaying = false;
let isLoadingAudio = false;

let lastSelectedSurah = 1;

let resizeTimer = null;
let pageFitTimer = null;

/* =========================================================
   HELPERS
========================================================= */

function formatTime(seconds) {

    if (!Number.isFinite(seconds)) {
        return "0:00";
    }

    const minutes = Math.floor(seconds / 60);
    const remaining = Math.floor(seconds % 60);

    return `${minutes}:${String(remaining).padStart(2, "0")}`;
}

function getVerseKey(verse) {

    return verse?.verse_key ||
        `${verse?.chapter_id || currentSurah}:${verse?.verse_number}`;
}

function getVersePage(verse) {

    if (verse?.words?.length) {

        const word = verse.words.find(
            item => Number(item.page_number) > 0
        );

        if (word) {
            return Number(word.page_number);
        }
    }

    return Number(
        verse?.page_number ||
        verse?.page ||
        1
    );
}

function getCurrentVerse() {
    return chapterVerses[currentAyahIndex] || null;
}

function setStatus(message) {

    if (elements.syncStatusText) {
        elements.syncStatusText.textContent = message;
    }
}

function showLoading(show) {

    if (elements.loading) {
        elements.loading.hidden = !show;
    }
}

function showError(message) {

    if (elements.errorMessage) {
        elements.errorMessage.textContent = message;
    }

    if (elements.error) {
        elements.error.hidden = false;
    }
}

function hideError() {

    if (elements.error) {
        elements.error.hidden = true;
    }
}

/* =========================================================
   API REQUEST
========================================================= */

async function apiRequest(url) {

    const response = await fetch(url, {
        method: "GET",
        headers: {
            "Accept": "application/json"
        }
    });

    let result;

    try {
        result = await response.json();
    } catch {
        throw new Error(
            "The server returned an invalid response."
        );
    }

    if (!response.ok) {
        throw new Error(
            result?.error ||
            `Request failed (${response.status}).`
        );
    }

    if (result?.success === false) {
        throw new Error(
            result.error || "Quran API request failed."
        );
    }

    return result;
}

/* =========================================================
   LOAD SURAH LIST
========================================================= */

async function loadSurahs() {

    setStatus("Loading Surahs...");

    try {

        let data;

        try {

            data = await apiRequest(
                `${WORKER}/api/chapters`
            );

        } catch {

            const fallback = await fetch(
                "https://api.alquran.cloud/v1/surah"
            );

            if (!fallback.ok) {
                throw new Error("Unable to load Surahs.");
            }

            const result = await fallback.json();

            data = {
                chapters: result.data
            };
        }

        chapters =
            data.chapters ||
            data.data?.chapters ||
            data.data ||
            [];

        if (!Array.isArray(chapters) || !chapters.length) {
            throw new Error(
                "No Surahs were returned by the API."
            );
        }

        if (!elements.surahSelect) {
            throw new Error(
                "Surah selector was not found."
            );
        }

        elements.surahSelect.innerHTML = "";

        chapters.forEach(chapter => {

            const number = Number(
                chapter.id || chapter.number
            );

            const name =
                chapter.name_simple ||
                chapter.englishName ||
                chapter.name ||
                `Surah ${number}`;

            const arabic =
                chapter.name_arabic ||
                chapter.arabicName ||
                "";

            const option = document.createElement("option");

            option.value = number;

            option.textContent =
                `${number}. ${name} — ${arabic}`;

            elements.surahSelect.appendChild(option);
        });

        const savedSurah = Number(
            localStorage.getItem("iqranix_last_surah") || 1
        );

        const initialSurah =
            chapters.some(item =>
                Number(item.id || item.number) === savedSurah
            )
                ? savedSurah
                : 1;

        elements.surahSelect.value = initialSurah;

        await selectSurah(initialSurah);

    } catch (error) {

        console.error("Surah loading error:", error);

        showLoading(false);
        showError(error.message);
        setStatus("Unable to load Surahs.");
    }
}

/* =========================================================
   LOAD ALL VERSES IN A CHAPTER
========================================================= */

async function loadChapterVerses(chapterNumber) {

    const allVerses = [];

    let page = 1;
    const perPage = 50;
    let totalPages = 1;

    while (page <= totalPages) {

        const params = new URLSearchParams({
            chapter_number: String(chapterNumber),
            words: "true",
            word_fields: "text_uthmani,page_number,line_number",
            mushaf: "1",
            per_page: String(perPage),
            page: String(page)
        });

        const data = await apiRequest(
            `${WORKER}/api/verses/by_chapter?${params}`
        );

        const verses =
            data.verses ||
            data.data?.verses ||
            [];

        if (!Array.isArray(verses)) {
            throw new Error(
                "Invalid chapter data received."
            );
        }

        allVerses.push(...verses);

        const pagination =
            data.pagination ||
            data.meta?.pagination ||
            {};

        const reportedPages = Number(
            pagination.total_pages ||
            pagination.totalPages ||
            0
        );

        if (reportedPages > 0) {

            totalPages = reportedPages;

        } else {

            if (verses.length < perPage) {
                break;
            }

            totalPages = page + 1;
        }

        page++;

        if (page > 20) {
            break;
        }
    }

    if (!allVerses.length) {
        throw new Error(
            "No Quran verses were returned for this Surah."
        );
    }

    return allVerses;
}

/* =========================================================
   SELECT SURAH
========================================================= */

async function selectSurah(chapterNumber, startAyah = 1) {

    const thisRequest = ++chapterRequestToken;

    audioRequestToken++;
    stopAudio();

    showLoading(true);
    hideError();

    setStatus("Preparing Surah...");

    try {

        currentSurah = Number(chapterNumber);
        lastSelectedSurah = currentSurah;

        localStorage.setItem(
            "iqranix_last_surah",
            String(currentSurah)
        );

        const chapterInfo = chapters.find(
            item => Number(item.id || item.number) === currentSurah
        );

        const surahName =
            chapterInfo?.name_simple ||
            chapterInfo?.englishName ||
            chapterInfo?.name ||
            `Surah ${currentSurah}`;

        const arabicName =
            chapterInfo?.name_arabic ||
            chapterInfo?.arabicName ||
            "";

        if (elements.headerSurah) {
            elements.headerSurah.textContent =
                `${surahName} ${arabicName}`.trim();
        }

        if (elements.headerJuz) {
            elements.headerJuz.textContent = "MUSHAF";
        }

        const verses = await loadChapterVerses(currentSurah);

        if (thisRequest !== chapterRequestToken) {
            return;
        }

        chapterVerses = verses;

        chapterVerses.sort((a, b) =>
            Number(a.verse_number) - Number(b.verse_number)
        );

        const foundIndex = chapterVerses.findIndex(
            verse =>
                Number(verse.verse_number) === Number(startAyah)
        );

        currentAyahIndex = Math.max(0, foundIndex);

        completedAyahs.clear();

        updateProgress();

        const verse = getCurrentVerse();

        if (!verse) {
            throw new Error(
                "Unable to locate the selected Ayah."
            );
        }

        await displayPage(getVersePage(verse));

        if (thisRequest !== chapterRequestToken) {
            return;
        }

        updateCurrentAyahInfo();
        updateHighlight();
        updateProgress();

        setStatus(
            `${surahName} · ${chapterVerses.length} Ayahs`
        );

        showLoading(false);

    } catch (error) {

        if (thisRequest !== chapterRequestToken) {
            return;
        }

        console.error("Chapter loading error:", error);

        showLoading(false);
        showError(error.message);
        setStatus("Unable to load Surah.");
    }
}

/* =========================================================
   LOAD MUSHAF PAGE
========================================================= */

async function fetchMushafPage(pageNumber) {

    const params = new URLSearchParams({
        page_number: String(pageNumber),
        mushaf: "1",
        words: "true",
        word_fields: "text_uthmani,page_number,line_number"
    });

    return apiRequest(
        `${WORKER}/api/verses/by_page?${params}`
    );
}

/* =========================================================
   DISPLAY MUSHAF PAGE
========================================================= */

async function displayPage(pageNumber) {

    pageNumber = Math.max(
        1,
        Math.min(604, Number(pageNumber))
    );

    const thisRequest = ++pageRequestToken;

    currentPage = pageNumber;

    showPageNumber();
    updateNavigationButtons();

    setStatus(`Loading Mushaf page ${pageNumber}...`);

    try {

        let data = pageCache.get(pageNumber);

        if (!data) {

            data = await fetchMushafPage(pageNumber);

            if (thisRequest !== pageRequestToken) {
                return;
            }

            pageCache.set(pageNumber, data);

            if (pageCache.size > 12) {
                const oldestKey = pageCache.keys().next().value;
                pageCache.delete(oldestKey);
            }
        }

        if (thisRequest !== pageRequestToken) {
            return;
        }

        const verses =
            data.verses ||
            data.data?.verses ||
            [];

        if (!verses.length) {
            throw new Error(
                "This Mushaf page contains no verses."
            );
        }

        renderMushafPage(verses);

        updateHighlight();
        updateNavigationButtons();

        fitMushafPage();

        setStatus(`Mushaf page ${pageNumber}`);

    } catch (error) {

        if (thisRequest !== pageRequestToken) {
            return;
        }

        console.error("Mushaf page error:", error);

        if (elements.lines) {

            elements.lines.innerHTML = "";

            const message = document.createElement("p");

            message.textContent = error.message;
            message.className = "mushaf-loading";

            elements.lines.appendChild(message);
        }

        showError(error.message);
        setStatus("Unable to load Mushaf page.");
    }
}

/* =========================================================
   MUSHAF PAGE FITTING — MAIN CORRECTION

   Each page is measured independently.

   The reader:
   1. Keeps the original readable font size if possible.
   2. Measures the actual height of all Arabic lines.
   3. Reduces font size only when necessary.
   4. Distributes lines throughout the available page.
   5. Recalculates after fonts and layout are ready.
========================================================= */

function fitMushafPage() {

    if (!elements.lines) return;

    clearTimeout(pageFitTimer);

    pageFitTimer = setTimeout(() => {

        const container = elements.lines;

        const lines = [
            ...container.querySelectorAll(".mushaf-line")
        ];

        if (!lines.length) return;

        const fitPage = () => {

            const availableHeight = container.clientHeight;

            if (!availableHeight) return;

            /*
             * Read the original CSS font settings
             * before applying JavaScript adjustments.
             */

            const originalStyle = getComputedStyle(lines[0]);

            const originalFontSize =
                parseFloat(originalStyle.fontSize) || 25;

            const originalLineHeight =
                parseFloat(originalStyle.lineHeight);

            let fontSize = originalFontSize;

            let lineHeightRatio =
                Number.isFinite(originalLineHeight)
                    ? originalLineHeight / originalFontSize
                    : 1.55;

            /*
             * Measure available content height.
             */

            const containerStyle = getComputedStyle(container);

            const paddingTop =
                parseFloat(containerStyle.paddingTop) || 0;

            const paddingBottom =
                parseFloat(containerStyle.paddingBottom) || 0;

            const gap =
                parseFloat(containerStyle.rowGap) ||
                parseFloat(containerStyle.gap) ||
                0;

            const usableHeight = Math.max(
                0,
                availableHeight - paddingTop - paddingBottom
            );

            /*
             * Lines must retain their natural height.
             */

            lines.forEach(line => {

                line.style.flex = "0 0 auto";
                line.style.flexShrink = "0";
            });

            function applyMeasurements() {

                lines.forEach(line => {

                    line.style.fontSize =
                        `${fontSize}px`;

                    line.style.lineHeight =
                        String(lineHeightRatio);
                });

                let totalHeight = 0;

                lines.forEach(line => {

                    totalHeight +=
                        line.getBoundingClientRect().height;
                });

                totalHeight += Math.max(
                    0,
                    lines.length - 1
                ) * gap;

                return totalHeight;
            }

            /*
             * Start with the CSS font size.
             */

            let totalHeight = applyMeasurements();

            let attempts = 0;

            /*
             * Only reduce text when it genuinely
             * exceeds the available Mushaf height.
             */

            while (
                totalHeight > usableHeight &&
                attempts < 60
            ) {

                if (fontSize > 16) {

                    fontSize -= 0.5;

                } else if (lineHeightRatio > 1.15) {

                    lineHeightRatio -= 0.025;

                } else {

                    break;
                }

                totalHeight = applyMeasurements();

                attempts++;
            }

            /*
             * If the page fits, use the full available
             * vertical space without forcing the lines
             * into the upper section.
             */

            container.style.justifyContent = "space-evenly";
            container.style.alignItems = "stretch";

            /*
             * Final measurement after browser layout.
             */

            requestAnimationFrame(() => {

                const finalHeight = lines.reduce(
                    (total, line) =>
                        total + line.getBoundingClientRect().height,
                    0
                ) + Math.max(0, lines.length - 1) * gap;

                /*
                 * One final small adjustment if the
                 * rendered Arabic font changes the height.
                 */

                if (finalHeight > usableHeight + 1) {

                    fontSize = Math.max(
                        15,
                        fontSize - 1
                    );

                    applyMeasurements();
                }

                /*
                 * Keep the lines distributed evenly.
                 */

                container.style.justifyContent = "space-evenly";
            });
        };

        /*
         * Wait for the browser to finish layout.
         */

        requestAnimationFrame(() => {
            requestAnimationFrame(fitPage);
        });

    }, 30);
}

/* =========================================================
   RENDER MUSHAF WORDS
========================================================= */

function renderMushafPage(verses) {

    if (!elements.lines) return;

    elements.lines.innerHTML = "";

    const lineMap = new Map();

    verses.forEach(verse => {

        const verseKey = getVerseKey(verse);

        const words = verse.words || [];

        words.forEach(word => {

            const lineNumber = Number(
                word.line_number || 1
            );

            if (!lineMap.has(lineNumber)) {
                lineMap.set(lineNumber, []);
            }

            lineMap.get(lineNumber).push({
                word,
                verseKey
            });
        });
    });

    const sortedLines = [...lineMap.entries()]
        .sort((a, b) => a[0] - b[0]);

    if (!sortedLines.length) {
        throw new Error(
            "The API did not return word-level Mushaf information."
        );
    }

    sortedLines.forEach(([lineNumber, items]) => {

        const line = document.createElement("div");

        line.className = "mushaf-line";
        line.dataset.line = lineNumber;

        items.forEach((item, index) => {

            const word = item.word;

            const text =
                word.text_uthmani ||
                word.text ||
                "";

            if (!text) return;

            const span = document.createElement("span");

            const isEndMarker =
                word.char_type_name === "end" ||
                word.char_type_name === "ayah_end";

            span.className = isEndMarker
                ? "mushaf-ayah-marker"
                : "mushaf-word";

            span.textContent = text;

            span.dataset.verseKey = item.verseKey;

            span.setAttribute("role", "button");

            span.setAttribute(
                "aria-label",
                `Play Ayah ${item.verseKey}`
            );

            span.tabIndex = 0;

            line.appendChild(span);

            if (index < items.length - 1) {
                line.appendChild(
                    document.createTextNode(" ")
                );
            }
        });

        elements.lines.appendChild(line);
    });

    updatePageHeader(verses);
}

/* =========================================================
   PAGE HEADER
========================================================= */

function updatePageHeader(verses) {

    if (!verses.length) return;

    const firstVerse = verses[0];

    const chapterNumber =
        Number(firstVerse.chapter_id) ||
        Number(String(firstVerse.verse_key).split(":")[0]);

    const chapter = chapters.find(
        item => Number(item.id || item.number) === chapterNumber
    );

    const name =
        chapter?.name_simple ||
        chapter?.englishName ||
        `Surah ${chapterNumber}`;

    if (elements.headerSurah) {
        elements.headerSurah.textContent = name.toUpperCase();
    }

    if (elements.headerJuz) {

        const juz =
            firstVerse.juz_number ||
            firstVerse.juz ||
            "";

        elements.headerJuz.textContent =
            juz ? `JUZ ${juz}` : "MUSHAF";
    }
}

/* =========================================================
   PAGE NUMBER DISPLAY
========================================================= */

function showPageNumber() {

    if (elements.pageNumber) {
        elements.pageNumber.textContent = currentPage;
    }

    if (elements.footerPage) {
        elements.footerPage.textContent = currentPage;
    }

    if (elements.pageLabel) {
        elements.pageLabel.textContent =
            `Page ${currentPage} of 604`;
    }
}

/* =========================================================
   PAGE NAVIGATION
========================================================= */

function updateNavigationButtons() {

    const previousDisabled = currentPage <= 1;
    const nextDisabled = currentPage >= 604;

    [
        elements.previousPage,
        elements.previousPageSmall,
        elements.firstPage
    ].forEach(button => {

        if (button) {
            button.disabled = previousDisabled;
        }
    });

    [
        elements.nextPage,
        elements.nextPageSmall,
        elements.lastPage
    ].forEach(button => {

        if (button) {
            button.disabled = nextDisabled;
        }
    });
}

function previousPage() {

    if (currentPage > 1) {
        displayPage(currentPage - 1);
    }
}

function nextPage() {

    if (currentPage < 604) {
        displayPage(currentPage + 1);
    }
}

/* =========================================================
   FIND AYAH INDEX
========================================================= */

function findAyahIndex(verseKey) {

    return chapterVerses.findIndex(
        verse => getVerseKey(verse) === verseKey
    );
}

/* =========================================================
   TAP ANY AYAH TO PLAY
========================================================= */

async function handleVerseSelection(event) {

    const target = event.target.closest(
        "[data-verse-key]"
    );

    if (!target) return;

    const verseKey = target.dataset.verseKey;

    if (!verseKey) return;

    const [chapterNumber, ayahNumber] =
        verseKey.split(":").map(Number);

    if (!chapterNumber || !ayahNumber) return;

    if (chapterNumber !== currentSurah) {

        if (elements.surahSelect) {
            elements.surahSelect.value = chapterNumber;
        }

        await selectSurah(chapterNumber, ayahNumber);

        playCurrentAyah();

        return;
    }

    const index = findAyahIndex(verseKey);

    if (index === -1) return;

    currentAyahIndex = index;

    updateCurrentAyahInfo();
    updateHighlight();
    updateProgress();

    playCurrentAyah();
}

/* =========================================================
   VERSE HIGHLIGHTING
========================================================= */

function updateHighlight() {

    if (!elements.lines) return;

    const currentVerse = getCurrentVerse();

    const currentKey = currentVerse
        ? getVerseKey(currentVerse)
        : "";

    const highlightEnabled =
        elements.autoHighlight?.checked !== false;

    elements.lines
        .querySelectorAll("[data-verse-key]")
        .forEach(word => {

            const matches =
                word.dataset.verseKey === currentKey;

            word.classList.toggle(
                "active-word",
                highlightEnabled && matches
            );

            word.classList.toggle(
                "selected-word",
                !highlightEnabled && matches
            );

            word.classList.toggle(
                "completed-word",
                completedAyahs.has(word.dataset.verseKey)
            );
        });
}

/* =========================================================
   CURRENT AYAH INFORMATION
========================================================= */

function updateCurrentAyahInfo() {

    const verse = getCurrentVerse();

    if (!verse) return;

    const chapter = chapters.find(
        item => Number(item.id || item.number) === currentSurah
    );

    const name =
        chapter?.name_simple ||
        chapter?.englishName ||
        `Surah ${currentSurah}`;

    const ayahNumber =
        verse.verse_number ||
        currentAyahIndex + 1;

    if (elements.currentAyahLabel) {
        elements.currentAyahLabel.textContent =
            `${name} · Ayah ${ayahNumber}`;
    }
}

/* =========================================================
   AUDIO URL
========================================================= */

async function getAudioUrl(verseKey) {

    if (audioUrlCache.has(verseKey)) {
        return audioUrlCache.get(verseKey);
    }

    const response = await fetch(
        `${AUDIO_API}/${encodeURIComponent(verseKey)}/${AUDIO_EDITION}`
    );

    if (!response.ok) {
        throw new Error(
            "Unable to retrieve Quran recitation."
        );
    }

    const result = await response.json();

    const audioUrl = result?.data?.audio;

    if (!audioUrl) {
        throw new Error(
            "Audio is unavailable for this Ayah."
        );
    }

    audioUrlCache.set(verseKey, audioUrl);

    return audioUrl;
}

/* =========================================================
   STOP AUDIO
========================================================= */

function stopAudio() {

    isPlaying = false;
    isLoadingAudio = false;

    if (elements.audio) {
        elements.audio.pause();
    }

    updatePlayButton();
}

/* =========================================================
   PLAY CURRENT AYAH
========================================================= */

async function playCurrentAyah() {

    const verse = getCurrentVerse();

    if (!verse || !elements.audio) return;

    const thisAudioRequest = ++audioRequestToken;

    const verseKey = getVerseKey(verse);
    const targetPage = getVersePage(verse);

    isLoadingAudio = true;

    updatePlayButton();
    updateCurrentAyahInfo();
    updateHighlight();

    setStatus("Preparing recitation...");

    try {

        if (
            elements.autoPageTurn?.checked !== false &&
            targetPage !== currentPage
        ) {
            await displayPage(targetPage);
        }

        if (thisAudioRequest !== audioRequestToken) {
            return;
        }

        const audioUrl = await getAudioUrl(verseKey);

        if (thisAudioRequest !== audioRequestToken) {
            return;
        }

        elements.audio.pause();
        elements.audio.src = audioUrl;
        elements.audio.currentTime = 0;

        await elements.audio.play();

        if (thisAudioRequest !== audioRequestToken) {
            elements.audio.pause();
            return;
        }

        isPlaying = true;
        isLoadingAudio = false;

        updatePlayButton();

        setStatus("Now reciting · Al-Husary");

    } catch (error) {

        if (thisAudioRequest !== audioRequestToken) {
            return;
        }

        console.error("Audio playback error:", error);

        isPlaying = false;
        isLoadingAudio = false;

        updatePlayButton();

        setStatus("Unable to play this Ayah.");
        showError(error.message);
    }
}

/* =========================================================
   PLAY / PAUSE BUTTON
========================================================= */

function updatePlayButton() {

    if (!elements.playButton || !elements.playIcon) return;

    elements.playIcon.textContent =
        isLoadingAudio
            ? "…"
            : isPlaying
                ? "Ⅱ"
                : "▶";

    elements.playButton.setAttribute(
        "aria-label",
        isPlaying ? "Pause recitation" : "Play recitation"
    );
}

function togglePlayback() {

    if (!elements.audio || isLoadingAudio) return;

    if (isPlaying) {

        elements.audio.pause();

        isPlaying = false;

        updatePlayButton();
        setStatus("Recitation paused.");

    } else if (
        elements.audio.src &&
        elements.audio.currentTime > 0 &&
        !elements.audio.ended
    ) {

        elements.audio.play()
            .then(() => {

                isPlaying = true;

                updatePlayButton();
                setStatus("Now reciting · Al-Husary");
            })
            .catch(error => {
                console.error("Resume error:", error);
            });

    } else {

        playCurrentAyah();
    }
}

/* =========================================================
   AUTOMATIC NEXT AYAH
========================================================= */

async function playNextAyah() {

    if (currentAyahIndex >= chapterVerses.length - 1) {

        isPlaying = false;

        updatePlayButton();
        updateProgress();

        setStatus("Surah completed.");

        return;
    }

    const completedVerse = getCurrentVerse();

    if (completedVerse) {
        completedAyahs.add(getVerseKey(completedVerse));
    }

    currentAyahIndex++;

    updateProgress();
    updateCurrentAyahInfo();
    updateHighlight();

    await playCurrentAyah();
}

/* =========================================================
   PREVIOUS AYAH
========================================================= */

function playPreviousAyah() {

    if (currentAyahIndex > 0) {
        currentAyahIndex--;
    }

    updateCurrentAyahInfo();
    updateHighlight();

    playCurrentAyah();
}

/* =========================================================
   AUDIO EVENTS
========================================================= */

if (elements.audio) {

    elements.audio.addEventListener("ended", () => {

        isPlaying = false;

        updatePlayButton();

        playNextAyah();
    });

    elements.audio.addEventListener("play", () => {

        isPlaying = true;

        updatePlayButton();
    });

    elements.audio.addEventListener("pause", () => {

        if (!elements.audio.ended) {
            isPlaying = false;
            updatePlayButton();
        }
    });

    elements.audio.addEventListener("timeupdate", () => {

        const audio = elements.audio;

        if (elements.currentTime) {
            elements.currentTime.textContent =
                formatTime(audio.currentTime);
        }

        if (elements.duration) {
            elements.duration.textContent =
                formatTime(audio.duration);
        }

        if (elements.audioProgress && audio.duration) {
            elements.audioProgress.value =
                (audio.currentTime / audio.duration) * 100;
        }
    });

    elements.audio.addEventListener("loadedmetadata", () => {

        if (elements.duration) {
            elements.duration.textContent =
                formatTime(elements.audio.duration);
        }
    });
}

/* =========================================================
   OPTIONAL AUDIO CONTROLS
========================================================= */

if (elements.previousAyah) {

    elements.previousAyah.addEventListener(
        "click",
        playPreviousAyah
    );
}

if (elements.nextAyah) {

    elements.nextAyah.addEventListener(
        "click",
        playNextAyah
    );
}

if (elements.rewind) {

    elements.rewind.addEventListener("click", () => {

        if (elements.audio) {
            elements.audio.currentTime = Math.max(
                0,
                elements.audio.currentTime - 10
            );
        }
    });
}

if (elements.forward) {

    elements.forward.addEventListener("click", () => {

        if (
            elements.audio &&
            Number.isFinite(elements.audio.duration)
        ) {
            elements.audio.currentTime = Math.min(
                elements.audio.duration,
                elements.audio.currentTime + 10
            );
        }
    });
}

if (elements.audioProgress) {

    elements.audioProgress.addEventListener("input", () => {

        if (elements.audio?.duration) {

            elements.audio.currentTime =
                (Number(elements.audioProgress.value) / 100) *
                elements.audio.duration;
        }
    });
}

/* =========================================================
   PROGRESS
========================================================= */

function updateProgress() {

    const total = chapterVerses.length;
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

/* =========================================================
   THEME MANAGEMENT
========================================================= */

function applyTheme(theme) {

    if (!THEMES.includes(theme)) {
        theme = DEFAULT_THEME;
    }

    document.body.dataset.theme = theme;

    localStorage.setItem("iqranix_ai_theme", theme);

    document.querySelectorAll("[data-theme-choice]")
        .forEach(button => {

            const selected =
                button.dataset.themeChoice === theme;

            button.classList.toggle("active", selected);

            button.setAttribute(
                "aria-pressed",
                String(selected)
            );
        });

    fitMushafPage();
}

function initializeThemes() {

    const savedTheme =
        localStorage.getItem("iqranix_ai_theme") ||
        DEFAULT_THEME;

    applyTheme(savedTheme);

    if (elements.themeButton && elements.themePanel) {

        elements.themeButton.addEventListener("click", () => {

            elements.themePanel.hidden =
                !elements.themePanel.hidden;
        });
    }

    if (elements.closeThemePanel && elements.themePanel) {

        elements.closeThemePanel.addEventListener("click", () => {
            elements.themePanel.hidden = true;
        });
    }

    document.querySelectorAll("[data-theme-choice]")
        .forEach(button => {

            button.addEventListener("click", () => {

                applyTheme(button.dataset.themeChoice);

                if (elements.themePanel) {
                    elements.themePanel.hidden = true;
                }
            });
        });
}

/* =========================================================
   SWIPE PAGE NAVIGATION
========================================================= */

let touchStartX = 0;
let touchStartY = 0;

if (elements.page) {

    elements.page.addEventListener("touchstart", event => {

        const touch = event.changedTouches[0];

        touchStartX = touch.screenX;
        touchStartY = touch.screenY;

    }, { passive: true });

    elements.page.addEventListener("touchend", event => {

        const touch = event.changedTouches[0];

        const differenceX =
            touch.screenX - touchStartX;

        const differenceY =
            touch.screenY - touchStartY;

        if (
            Math.abs(differenceX) < 65 ||
            Math.abs(differenceX) < Math.abs(differenceY)
        ) {
            return;
        }

        if (differenceX < 0) {
            nextPage();
        } else {
            previousPage();
        }

    }, { passive: true });
}

/* =========================================================
   AYAH CLICK EVENTS
========================================================= */

if (elements.lines) {

    elements.lines.addEventListener(
        "click",
        handleVerseSelection
    );

    elements.lines.addEventListener("keydown", event => {

        if (
            event.key !== "Enter" &&
            event.key !== " "
        ) {
            return;
        }

        const target = event.target.closest(
            "[data-verse-key]"
        );

        if (!target) return;

        event.preventDefault();

        handleVerseSelection(event);
    });
}

/* =========================================================
   PAGE BUTTON EVENTS
========================================================= */

if (elements.previousPage) {
    elements.previousPage.addEventListener(
        "click",
        previousPage
    );
}

if (elements.previousPageSmall) {
    elements.previousPageSmall.addEventListener(
        "click",
        previousPage
    );
}

if (elements.nextPage) {
    elements.nextPage.addEventListener(
        "click",
        nextPage
    );
}

if (elements.nextPageSmall) {
    elements.nextPageSmall.addEventListener(
        "click",
        nextPage
    );
}

if (elements.firstPage) {

    elements.firstPage.addEventListener("click", () => {
        displayPage(1);
    });
}

if (elements.lastPage) {

    elements.lastPage.addEventListener("click", () => {
        displayPage(604);
    });
}

/* =========================================================
   PLAY BUTTON
========================================================= */

if (elements.playButton) {

    elements.playButton.addEventListener(
        "click",
        togglePlayback
    );
}

/* =========================================================
   SURAH SELECTOR
========================================================= */

if (elements.surahSelect) {

    elements.surahSelect.addEventListener("change", () => {

        const number = Number(elements.surahSelect.value);

        if (number) {
            selectSurah(number);
        }
    });
}

/* =========================================================
   HIGHLIGHT TOGGLE
========================================================= */

if (elements.autoHighlight) {

    elements.autoHighlight.addEventListener("change", () => {
        updateHighlight();
    });
}

/* =========================================================
   AUTOMATIC PAGE TURN SETTING
========================================================= */

if (elements.autoPageTurn) {

    elements.autoPageTurn.addEventListener("change", () => {

        setStatus(
            elements.autoPageTurn.checked
                ? "Automatic page turning enabled."
                : "Automatic page turning disabled."
        );
    });
}

/* =========================================================
   RETRY
========================================================= */

if (elements.retry) {

    elements.retry.addEventListener("click", () => {

        hideError();

        pageCache.clear();

        selectSurah(lastSelectedSurah);
    });
}

/* =========================================================
   REFIT WHEN SCREEN SIZE CHANGES
========================================================= */

window.addEventListener("resize", () => {

    clearTimeout(resizeTimer);

    resizeTimer = setTimeout(() => {
        fitMushafPage();
    }, 150);
});

/* =========================================================
   REFIT AFTER ARABIC FONT LOADS
========================================================= */

if (document.fonts?.ready) {

    document.fonts.ready.then(() => {
        fitMushafPage();
    });
}

/* =========================================================
   INITIALIZE READER
========================================================= */

async function initializeReader() {

    initializeThemes();

    updatePlayButton();
    updateNavigationButtons();

    await loadSurahs();
}

initializeReader();
