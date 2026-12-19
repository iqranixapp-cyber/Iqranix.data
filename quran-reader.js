
/* ============================================================
   IQRANIX — PREMIUM QURAN READER
   Quran Foundation Content API v4
   Uthmani Hafs — Mushaf ID 4

   FEATURES
   - Quran Foundation API through existing IQRANIX Worker
   - All 114 Surahs in the Surah selector
   - Jump directly to selected Surah
   - Authentic 604-page Mushaf navigation
   - 15-line page rendering using API line metadata
   - Word-level Uthmani Arabic
   - Page caching
   - Previous / Next navigation
   - Juz information display
   - Keyboard navigation
   - Mobile swipe navigation
   - Reader settings and themes
   - Loading, error and retry handling

   IMPORTANT
   - Does not expose Quran Foundation credentials.
   - Does not replace the existing audio integration.
============================================================ */

(() => {
    "use strict";

    /* ========================================================
       CONFIGURATION
    ======================================================== */

    const WORKER_URL =
        "https://iqranix-quran.athmanbilal16.workers.dev";

    const API_BASE = `${WORKER_URL}/api`;

    const MUSHAF_ID = 4;
    const TOTAL_PAGES = 604;
    const TOTAL_LINES = 15;

    const PAGE_CACHE_LIMIT = 35;

    const STORAGE = {
        page: "iqranix_quran_reader_page",
        theme: "iqranix_quran_reader_theme",
        fontSize: "iqranix_quran_reader_font_size",
        selectedSurah: "iqranix_quran_reader_surah"
    };

    /* ========================================================
       DOM ELEMENTS
    ======================================================== */

    const elements = {
        surahSelect: document.getElementById("surahSelect"),
        juzSelect: document.getElementById("juzSelect"),

        pageSurahName: document.getElementById("pageSurahName"),
        pageJuz: document.getElementById("pageJuz"),

        mushafContainer: document.getElementById("mushafContainer"),
        mushafPage: document.getElementById("mushafPage"),
        mushafPageNumber: document.getElementById("mushafPageNumber"),

        surahHeading: document.getElementById("surahHeading"),
        surahHeadingName: document.getElementById("surahHeadingName"),
        basmalah: document.getElementById("basmalah"),

        mushafText: document.getElementById("mushafText"),

        readerLoading: document.getElementById("readerLoading"),
        readerError: document.getElementById("readerError"),
        readerErrorMessage: document.getElementById("readerErrorMessage"),
        retryPage: document.getElementById("retryPage"),

        previousPage: document.getElementById("previousPage"),
        nextPage: document.getElementById("nextPage"),

        currentPage: document.getElementById("currentPage"),
        totalPages: document.getElementById("totalPages"),

        openReaderSettings: document.getElementById("openReaderSettings"),
        closeReaderSettings: document.getElementById("closeReaderSettings"),
        readerSettingsOverlay: document.getElementById("readerSettingsOverlay"),

        readerToast: document.getElementById("readerToast")
    };

    /* ========================================================
       STATE
    ======================================================== */

    const state = {
        currentPage: 1,

        currentSurah: 1,
        currentJuz: null,

        chapters: [],
        chaptersLoaded: false,

        pageCache: new Map(),

        loading: false,
        requestNumber: 0,

        currentController: null,

        theme: localStorage.getItem(STORAGE.theme) || "cream",

        fontSize: Number(
            localStorage.getItem(STORAGE.fontSize) || 25
        ),

        touchStartX: 0,
        touchStartY: 0,

        toastTimer: null
    };

    /* ========================================================
       GENERAL HELPERS
    ======================================================== */

    function escapeHTML(value) {
        return String(value ?? "").replace(
            /[&<>"']/g,
            character => ({
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&#039;"
            })[character]
        );
    }

    function validPage(page) {
        return (
            Number.isInteger(Number(page)) &&
            Number(page) >= 1 &&
            Number(page) <= TOTAL_PAGES
        );
    }

    function getPageValue(page) {
        return Math.min(
            TOTAL_PAGES,
            Math.max(1, Number(page) || 1)
        );
    }

    function getChapter(id) {
        return state.chapters.find(
            chapter => Number(chapter.id) === Number(id)
        );
    }

    function getChapterName(chapter) {
        if (!chapter) return "Al-Quran";

        return (
            chapter.name_simple ||
            chapter.name_complex ||
            `Surah ${chapter.id}`
        );
    }

    function getArabicChapterName(chapter) {
        return chapter?.name_arabic || "";
    }

    function showToast(message) {
        if (!elements.readerToast) return;

        elements.readerToast.textContent = message;
        elements.readerToast.classList.add("show");

        clearTimeout(state.toastTimer);

        state.toastTimer = setTimeout(() => {
            elements.readerToast.classList.remove("show");
        }, 2600);
    }

    function showLoading(show) {
        state.loading = show;

        if (elements.readerLoading) {
            elements.readerLoading.hidden = !show;
        }

        if (elements.mushafPage) {
            elements.mushafPage.classList.toggle(
                "is-loading",
                show
            );
        }

        updateNavigationButtons();
    }

    function showError(message) {
        if (elements.readerErrorMessage) {
            elements.readerErrorMessage.textContent = message;
        }

        if (elements.readerError) {
            elements.readerError.hidden = false;
        }

        if (elements.mushafText) {
            elements.mushafText.innerHTML = "";
        }
    }

    function hideError() {
        if (elements.readerError) {
            elements.readerError.hidden = true;
        }
    }

    async function requestJSON(url, signal) {
        const response = await fetch(url, {
            method: "GET",
            headers: {
                "Accept": "application/json"
            },
            signal
        });

        let result;

        try {
            result = await response.json();
        } catch {
            throw new Error("The server returned an invalid response.");
        }

        if (!response.ok) {
            throw new Error(
                result.error ||
                `Request failed (${response.status}).`
            );
        }

        if (result.success === false) {
            throw new Error(
                result.error || "Unable to retrieve Quran content."
            );
        }

        return result;
    }

    /* ========================================================
       LOAD ALL 114 CHAPTERS
    ======================================================== */

    async function loadChapters() {
        if (state.chaptersLoaded) return state.chapters;

        try {
            const result = await requestJSON(
                `${API_BASE}/chapters?language=en`
            );

            const chapters = result.chapters || result.data?.chapters;

            if (!Array.isArray(chapters) || chapters.length !== 114) {
                throw new Error(
                    "Unable to load the complete Surah list."
                );
            }

            state.chapters = chapters;
            state.chaptersLoaded = true;

            populateSurahSelector();

            return chapters;

        } catch (error) {
            console.error("IQRANIX chapter loading:", error);
            throw error;
        }
    }

    /* ========================================================
       SURAH SELECTOR
    ======================================================== */

    function populateSurahSelector() {
        const select = elements.surahSelect;

        if (!select) return;

        const previousValue = select.value;

        select.innerHTML = `
            <option value="">Choose a Surah</option>
            ${state.chapters.map(chapter => `
                <option value="${Number(chapter.id)}">
                    ${Number(chapter.id)}. ${escapeHTML(
                        getChapterName(chapter)
                    )} — ${escapeHTML(
                        getArabicChapterName(chapter)
                    )}
                </option>
            `).join("")}
        `;

        if (previousValue) {
            select.value = previousValue;
        } else {
            select.value = String(state.currentSurah);
        }

        select.disabled = false;
    }

    function getChapterStartPage(chapter) {
        if (!chapter) return null;

        // Quran Foundation chapter metadata.
        if (Array.isArray(chapter.pages) && chapter.pages.length) {
            const page = Number(chapter.pages[0]);

            if (validPage(page)) return page;
        }

        // Alternative metadata formats.
        const possibleValues = [
            chapter.start_page,
            chapter.first_page,
            chapter.page_number
        ];

        for (const value of possibleValues) {
            if (validPage(Number(value))) {
                return Number(value);
            }
        }

        return null;
    }

    async function selectSurah(surahNumber) {
        const number = Number(surahNumber);

        if (
            !Number.isInteger(number) ||
            number < 1 ||
            number > 114
        ) {
            return;
        }

        const chapter = getChapter(number);

        if (!chapter) {
            showToast("Surah information is unavailable.");
            return;
        }

        const startPage = getChapterStartPage(chapter);

        if (!startPage) {
            showToast("Unable to locate this Surah's opening page.");
            return;
        }

        state.currentSurah = number;

        localStorage.setItem(
            STORAGE.selectedSurah,
            String(number)
        );

        if (elements.surahSelect) {
            elements.surahSelect.value = String(number);
        }

        await loadPage(startPage);

        showToast(
            `Opening Surah ${getChapterName(chapter)}`
        );
    }

    /* ========================================================
       PAGE CACHE
    ======================================================== */

    function cachePage(page, data) {
        if (state.pageCache.has(page)) {
            state.pageCache.delete(page);
        }

        state.pageCache.set(page, data);

        while (state.pageCache.size > PAGE_CACHE_LIMIT) {
            const oldestKey = state.pageCache.keys().next().value;

            state.pageCache.delete(oldestKey);
        }
    }

    /* ========================================================
       FETCH MUSHAF PAGE
    ======================================================== */

    async function fetchPage(page, signal) {
        const url = new URL(
            `${API_BASE}/verses/by_page`
        );

        url.searchParams.set("page_number", String(page));
        url.searchParams.set("mushaf", String(MUSHAF_ID));
        url.searchParams.set("words", "true");

        url.searchParams.set(
            "word_fields",
            [
                "text_uthmani",
                "line_number",
                "page_number",
                "position",
                "verse_key",
                "char_type_name"
            ].join(",")
        );

        url.searchParams.set(
            "fields",
            "text_uthmani"
        );

        return requestJSON(url.toString(), signal);
    }

    /* ========================================================
       EXTRACT PAGE DATA
    ======================================================== */

    function extractVerses(result) {
        if (Array.isArray(result.verses)) {
            return result.verses;
        }

        if (Array.isArray(result.data?.verses)) {
            return result.data.verses;
        }

        return [];
    }

    function extractWords(verses) {
        const words = [];

        for (const verse of verses) {
            if (!Array.isArray(verse.words)) continue;

            for (const word of verse.words) {
                const lineNumber = Number(word.line_number);

                if (
                    !Number.isInteger(lineNumber) ||
                    lineNumber < 1 ||
                    lineNumber > TOTAL_LINES
                ) {
                    continue;
                }

                const text = word.text_uthmani || "";

                if (!text.trim()) continue;

                words.push({
                    text,
                    line: lineNumber,
                    page: Number(word.page_number),
                    position: Number(word.position),
                    verseKey: word.verse_key || verse.verse_key || "",
                    chapterId: Number(
                        verse.chapter_id ||
                        word.chapter_id ||
                        String(
                            word.verse_key ||
                            verse.verse_key ||
                            ""
                        ).split(":")[0]
                    ),
                    charType: word.char_type_name || ""
                });
            }
        }

        return words;
    }

    function extractPageMetadata(verses) {
        const firstVerse = verses[0] || {};

        const verseKey = firstVerse.verse_key || "";

        const chapterId = Number(
            firstVerse.chapter_id ||
            verseKey.split(":")[0] ||
            1
        );

        const juz = Number(
            firstVerse.juz_number || 1
        );

        return {
            chapterId,
            juz,
            verseKey
        };
    }

    /* ========================================================
       GROUP WORDS INTO AUTHENTIC MUSHAF LINES
    ======================================================== */

    function groupWordsIntoLines(words) {
        const lines = Array.from(
            { length: TOTAL_LINES },
            () => []
        );

        for (const word of words) {
            const index = word.line - 1;

            if (index >= 0 && index < TOTAL_LINES) {
                lines[index].push(word);
            }
        }

        return lines;
    }

    /* ========================================================
       DETECT SURAH STARTS ON THIS PAGE
    ======================================================== */

    function getSurahStartsOnPage(verses) {
        const starts = new Map();

        for (const verse of verses) {
            const verseKey = verse.verse_key || "";

            const parts = verseKey.split(":");

            if (parts.length !== 2) continue;

            const chapterId = Number(parts[0]);
            const ayahNumber = Number(parts[1]);

            if (ayahNumber !== 1) continue;

            const chapter = getChapter(chapterId);

            if (!chapter) continue;

            const words = Array.isArray(verse.words)
                ? verse.words
                : [];

            const firstWord = words.find(
                word => Number(word.line_number) >= 1
            );

            if (!firstWord) continue;

            const line = Number(firstWord.line_number);

            if (!starts.has(line)) {
                starts.set(line, []);
            }

            starts.get(line).push({
                chapter,
                hasBasmalah:
                    chapterId !== 1 &&
                    chapterId !== 9 &&
                    Boolean(chapter.bismillah_pre)
            });
        }

        return starts;
    }

    /* ========================================================
       BUILD SURAH HEADER ROW
    ======================================================== */

    function buildSurahHeader(startInfo) {
        const chapter = startInfo.chapter;

        const heading = document.createElement("div");

        heading.className = "mushaf-inline-heading";

        heading.innerHTML = `
            <span class="mushaf-surah-title">
                ${escapeHTML(getArabicChapterName(chapter))}
            </span>
            ${
                startInfo.hasBasmalah
                    ? `
                        <span class="mushaf-inline-basmalah">
                            بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
                        </span>
                    `
                    : ""
            }
        `;

        return heading;
    }

    /* ========================================================
       RENDER WORDS
    ======================================================== */

    function buildWord(word) {
        const span = document.createElement("span");

        span.className = "mushaf-word";

        span.textContent = word.text;

        span.setAttribute("dir", "rtl");

        span.dataset.verseKey = word.verseKey;

        if (word.charType === "end") {
            span.classList.add("mushaf-ayah-end");
        }

        return span;
    }

    /* ========================================================
       RENDER A SINGLE LINE
    ======================================================== */

    function buildLine(words, lineNumber, starts) {
        const line = document.createElement("div");

        line.className = "mushaf-line";

        line.dataset.line = String(lineNumber);

        line.setAttribute("dir", "rtl");

        const lineStarts = starts.get(lineNumber) || [];

        for (const startInfo of lineStarts) {
            line.appendChild(
                buildSurahHeader(startInfo)
            );
        }

        const wordContainer = document.createElement("div");

        wordContainer.className = "mushaf-line-words";

        wordContainer.setAttribute("dir", "rtl");

        for (const word of words) {
            wordContainer.appendChild(
                buildWord(word)
            );
        }

        if (words.length) {
            line.appendChild(wordContainer);
        }

        if (!words.length && !lineStarts.length) {
            line.classList.add("mushaf-empty-line");
        }

        return line;
    }

    /* ========================================================
       RENDER COMPLETE MUSHAF PAGE
    ======================================================== */

    function renderPage(page, result) {
        const verses = extractVerses(result);

        if (!verses.length) {
            throw new Error(
                "No Quran verses were returned for this page."
            );
        }

        const words = extractWords(verses);

        if (!words.length) {
            throw new Error(
                "The API returned no usable Uthmani word and line data. " +
                "Please check the Mushaf response configuration."
            );
        }

        const lines = groupWordsIntoLines(words);

        const starts = getSurahStartsOnPage(verses);

        const fragment = document.createDocumentFragment();

        for (let i = 0; i < TOTAL_LINES; i++) {
            fragment.appendChild(
                buildLine(
                    lines[i],
                    i + 1,
                    starts
                )
            );
        }

        elements.mushafText.replaceChildren(fragment);

        updatePageInformation(page, verses);

        applyTheme(state.theme);
        applyFontSize(state.fontSize);

        if (elements.mushafPage) {
            elements.mushafPage.dataset.mushaf = String(MUSHAF_ID);
        }

        if (elements.mushafContainer) {
            elements.mushafContainer.scrollTop = 0;
        }

        localStorage.setItem(
            STORAGE.page,
            String(page)
        );
    }

    /* ========================================================
       UPDATE PAGE INFORMATION
    ======================================================== */

    function updatePageInformation(page, verses) {
        const metadata = extractPageMetadata(verses);

        state.currentPage = page;
        state.currentSurah = metadata.chapterId || 1;
        state.currentJuz = metadata.juz || null;

        const chapter = getChapter(state.currentSurah);

        const chapterName = getChapterName(chapter);

        if (elements.pageSurahName) {
            elements.pageSurahName.textContent = chapterName;
        }

        if (elements.pageJuz) {
            elements.pageJuz.textContent = state.currentJuz
                ? `Juz ${state.currentJuz}`
                : "";
        }

        if (elements.surahHeadingName) {
            elements.surahHeadingName.textContent =
                getArabicChapterName(chapter);
        }

        if (elements.surahHeading) {
            elements.surahHeading.hidden = true;
        }

        // Surah selector follows the page's first verse.
        if (elements.surahSelect) {
            elements.surahSelect.value =
                String(state.currentSurah);
        }

        if (elements.mushafPageNumber) {
            elements.mushafPageNumber.textContent =
                String(page);
        }

        if (elements.currentPage) {
            if ("value" in elements.currentPage) {
                elements.currentPage.value = String(page);
            } else {
                elements.currentPage.textContent = String(page);
            }
        }

        if (elements.totalPages) {
            elements.totalPages.textContent =
                String(TOTAL_PAGES);
        }

        if (elements.juzSelect && state.currentJuz) {
            elements.juzSelect.value =
                String(state.currentJuz);
        }

        updateNavigationButtons();
    }

    /* ========================================================
       NAVIGATION BUTTONS
    ======================================================== */

    function updateNavigationButtons() {
        if (elements.previousPage) {
            elements.previousPage.disabled =
                state.loading || state.currentPage <= 1;
        }

        if (elements.nextPage) {
            elements.nextPage.disabled =
                state.loading ||
                state.currentPage >= TOTAL_PAGES;
        }
    }

    /* ========================================================
       LOAD PAGE
    ======================================================== */

    async function loadPage(page, forceRefresh = false) {
        const targetPage = getPageValue(Number(page));

        if (!validPage(targetPage)) return;

        const requestId = ++state.requestNumber;

        if (state.currentController) {
            state.currentController.abort();
        }

        const controller = new AbortController();

        state.currentController = controller;

        hideError();
        showLoading(true);

        try {
            let result;

            if (
                !forceRefresh &&
                state.pageCache.has(targetPage)
            ) {
                result = state.pageCache.get(targetPage);

            } else {
                result = await fetchPage(
                    targetPage,
                    controller.signal
                );

                cachePage(targetPage, result);
            }

            if (requestId !== state.requestNumber) return;

            renderPage(targetPage, result);

        } catch (error) {
            if (error.name === "AbortError") return;

            console.error("IQRANIX Mushaf reader:", error);

            if (requestId === state.requestNumber) {
                showError(
                    error.message ||
                    "Unable to load this Quran page. Please try again."
                );
            }

        } finally {
            if (requestId === state.requestNumber) {
                showLoading(false);
                updateNavigationButtons();
            }
        }
    }

    /* ========================================================
       PAGE NAVIGATION
    ======================================================== */

    function nextPage() {
        if (state.currentPage >= TOTAL_PAGES) {
            showToast("You are on the final page.");
            return;
        }

        loadPage(state.currentPage + 1);
    }

    function previousPage() {
        if (state.currentPage <= 1) {
            showToast("You are on the first page.");
            return;
        }

        loadPage(state.currentPage - 1);
    }

    /* ========================================================
       MANUAL PAGE INPUT
    ======================================================== */

    function handlePageInput() {
        if (!elements.currentPage) return;

        const value = Number(
            elements.currentPage.value
        );

        if (!validPage(value)) {
            showToast("Enter a page between 1 and 604.");

            elements.currentPage.value =
                String(state.currentPage);

            return;
        }

        loadPage(value);
    }

    /* ========================================================
       THEME SETTINGS
    ======================================================== */

    function applyTheme(theme) {
        const validThemes = [
            "cream",
            "white",
            "dark",
            "green"
        ];

        if (!validThemes.includes(theme)) {
            theme = "cream";
        }

        state.theme = theme;

        if (elements.mushafPage) {
            elements.mushafPage.dataset.theme = theme;
        }

        if (elements.mushafContainer) {
            elements.mushafContainer.dataset.theme = theme;
        }

        document.documentElement.dataset.quranTheme = theme;

        localStorage.setItem(
            STORAGE.theme,
            theme
        );

        document.querySelectorAll("[data-reader-theme]").forEach(button => {
            button.classList.toggle(
                "active",
                button.dataset.readerTheme === theme
            );
        });
    }

    /* ========================================================
       FONT SIZE SETTINGS
    ======================================================== */

    function applyFontSize(size) {
        const value = Math.min(
            38,
            Math.max(18, Number(size) || 25)
        );

        state.fontSize = value;

        if (elements.mushafText) {
            elements.mushafText.style.setProperty(
                "--mushaf-font-size",
                `${value}px`
            );
        }

        document.documentElement.style.setProperty(
            "--quran-font-size",
            `${value}px`
        );

        localStorage.setItem(
            STORAGE.fontSize,
            String(value)
        );
    }

    /* ========================================================
       SETTINGS PANEL
    ======================================================== */

    function openSettings() {
        if (!elements.readerSettingsOverlay) return;

        elements.readerSettingsOverlay.hidden = false;

        elements.readerSettingsOverlay.classList.add("open");

        document.body.classList.add("reader-settings-open");
    }

    function closeSettings() {
        if (!elements.readerSettingsOverlay) return;

        elements.readerSettingsOverlay.classList.remove("open");

        elements.readerSettingsOverlay.hidden = true;

        document.body.classList.remove("reader-settings-open");
    }

    /* ========================================================
       SETTINGS EVENT DELEGATION
    ======================================================== */

    function bindSettings() {
        document.querySelectorAll("[data-reader-theme]").forEach(button => {
            button.addEventListener("click", () => {
                applyTheme(button.dataset.readerTheme);
            });
        });

        document.querySelectorAll("[data-font-size]").forEach(button => {
            button.addEventListener("click", () => {
                applyFontSize(
                    Number(button.dataset.fontSize)
                );
            });
        });

        const fontSlider = document.getElementById(
            "readerFontSize"
        );

        if (fontSlider) {
            fontSlider.value = String(state.fontSize);

            fontSlider.addEventListener("input", () => {
                applyFontSize(fontSlider.value);
            });
        }
    }

    /* ========================================================
       KEYBOARD NAVIGATION
    ======================================================== */

    function bindKeyboard() {
        document.addEventListener("keydown", event => {
            if (
                event.target instanceof HTMLInputElement ||
                event.target instanceof HTMLSelectElement ||
                event.target instanceof HTMLTextAreaElement
            ) {
                return;
            }

            if (
                elements.readerSettingsOverlay &&
                !elements.readerSettingsOverlay.hidden &&
                event.key === "Escape"
            ) {
                closeSettings();
                return;
            }

            if (
                event.key === "ArrowRight" ||
                event.key === "PageDown"
            ) {
                event.preventDefault();
                nextPage();
            }

            if (
                event.key === "ArrowLeft" ||
                event.key === "PageUp"
            ) {
                event.preventDefault();
                previousPage();
            }
        });
    }

    /* ========================================================
       MOBILE SWIPE NAVIGATION
    ======================================================== */

    function bindSwipe() {
        const target =
            elements.mushafContainer ||
            elements.mushafPage;

        if (!target) return;

        target.addEventListener("touchstart", event => {
            const touch = event.changedTouches[0];

            state.touchStartX = touch.screenX;
            state.touchStartY = touch.screenY;

        }, { passive: true });

        target.addEventListener("touchend", event => {
            const touch = event.changedTouches[0];

            const differenceX =
                touch.screenX - state.touchStartX;

            const differenceY =
                touch.screenY - state.touchStartY;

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

    /* ========================================================
       EVENT LISTENERS
    ======================================================== */

    function bindEvents() {
        if (elements.surahSelect) {
            elements.surahSelect.addEventListener(
                "change",
                event => {
                    selectSurah(event.target.value);
                }
            );
        }

        if (elements.previousPage) {
            elements.previousPage.addEventListener(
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

        if (elements.retryPage) {
            elements.retryPage.addEventListener(
                "click",
                () => loadPage(state.currentPage, true)
            );
        }

        if (elements.currentPage) {
            elements.currentPage.addEventListener(
                "change",
                handlePageInput
            );

            elements.currentPage.addEventListener(
                "keydown",
                event => {
                    if (event.key === "Enter") {
                        handlePageInput();
                    }
                }
            );
        }

        if (elements.openReaderSettings) {
            elements.openReaderSettings.addEventListener(
                "click",
                openSettings
            );
        }

        if (elements.closeReaderSettings) {
            elements.closeReaderSettings.addEventListener(
                "click",
                closeSettings
            );
        }

        if (elements.readerSettingsOverlay) {
            elements.readerSettingsOverlay.addEventListener(
                "click",
                event => {
                    if (
                        event.target === elements.readerSettingsOverlay
                    ) {
                        closeSettings();
                    }
                }
            );
        }

        bindSettings();
        bindKeyboard();
        bindSwipe();
    }

    /* ========================================================
       INITIALIZE READER
    ======================================================== */

    async function initializeReader() {
        bindEvents();

        applyTheme(state.theme);
        applyFontSize(state.fontSize);

        if (elements.totalPages) {
            elements.totalPages.textContent =
                String(TOTAL_PAGES);
        }

        if (elements.surahSelect) {
            elements.surahSelect.disabled = true;
            elements.surahSelect.innerHTML =
                '<option value="">Loading Surahs...</option>';
        }

        try {
            await loadChapters();

            const savedSurah = Number(
                localStorage.getItem(STORAGE.selectedSurah) || 1
            );

            const savedPage = Number(
                localStorage.getItem(STORAGE.page) || 1
            );

            const chapter = getChapter(savedSurah);

            const startPage = getChapterStartPage(chapter);

            state.currentSurah = savedSurah;

            // Restore the reader's last page when available.
            const initialPage = validPage(savedPage)
                ? savedPage
                : (startPage || 1);

            await loadPage(initialPage);

        } catch (error) {
            console.error(
                "IQRANIX reader initialization:",
                error
            );

            showError(
                error.message ||
                "Unable to initialize the Quran reader."
            );

            showLoading(false);
        }
    }

    /* ========================================================
       START
    ======================================================== */

    if (document.readyState === "loading") {
        document.addEventListener(
            "DOMContentLoaded",
            initializeReader,
            { once: true }
        );
    } else {
        initializeReader();
    }

    /* ========================================================
       PUBLIC READER CONTROLS
    ======================================================== */

    window.IQRANIX_QURAN_READER = {
        nextPage,
        previousPage,
        loadPage,
        selectSurah,
        applyTheme,
        applyFontSize,
        openSettings,
        closeSettings,

        getCurrentPage() {
            return state.currentPage;
        },

        getCurrentSurah() {
            return state.currentSurah;
        },

        getChapters() {
            return [...state.chapters];
        }
    };

})();
