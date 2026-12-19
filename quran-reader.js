
/* ============================================================
   IQRANIX — PREMIUM QURAN READER
   COMPLETE JAVASCRIPT REPLACEMENT

   Quran Foundation API through IQRANIX Cloudflare Worker

   Features:
   - Premium Surah selection
   - Search all 114 Surahs
   - Correct Madani Mushaf: 604 pages / 15 lines
   - Full Arabic verse rendering
   - Word-by-word line layout
   - Safe fallback when word data is unavailable
   - Page navigation
   - Reader themes and font controls
   - Mobile swipe navigation
   - Loading, error and retry handling
============================================================ */

(() => {
    "use strict";

    /* ========================================================
       1. CONFIGURATION
    ======================================================== */

    const API_BASE =
        "https://iqranix-quran.athmanbilal16.workers.dev";

    // Quran Foundation Mushaf ID 4:
    // Uthmani Hafs, Madani, 604 pages, 15 lines.
    const MUSHAF_ID = 4;

    const TOTAL_PAGES = 604;
    const CACHE_LIMIT = 40;
    const REQUEST_TIMEOUT = 25000;

    const STORAGE_KEYS = {
        theme: "iqranix_quran_theme",
        fontSize: "iqranix_quran_font_size"
    };

    const state = {
        chapters: [],
        currentPage: 1,
        currentChapter: null,
        currentJuz: null,
        theme: "cream",
        fontSize: 25,
        pageCache: new Map(),
        chapterCache: new Map(),
        controller: null,
        requestNumber: 0,
        toastTimer: null,
        touchStartX: 0,
        touchStartY: 0
    };


    /* ========================================================
       2. ELEMENTS
    ======================================================== */

    const $ = id => document.getElementById(id);

    const el = {
        selectionScreen: $("surahSelectionScreen"),
        readerScreen: $("mushafReaderScreen"),

        surahList: $("surahList"),
        surahLoading: $("surahListLoading"),
        surahSearch: $("surahSearch"),
        clearSearch: $("clearSurahSearch"),
        emptyState: $("surahEmptyState"),
        totalLabel: $("surahTotalLabel"),

        backToSelection: $("backToSurahSelection"),

        mushafContainer: $("mushafContainer"),
        mushafPage: $("mushafPage"),
        pageNumber: $("mushafPageNumber"),
        bottomPageNumber: $("mushafBottomPageNumber"),

        pageSurahName: $("pageSurahName"),
        pageJuz: $("pageJuz"),

        surahHeading: $("surahHeading"),
        surahHeadingName: $("surahHeadingName"),
        surahHeadingContainer: $("surahHeadingContainer"),
        surahHeadingTitle: $("surahHeadingTitle"),

        basmalah: $("basmalah"),
        mushafText: $("mushafText"),

        loading: $("readerLoading"),
        error: $("readerError"),
        errorMessage: $("readerErrorMessage"),
        retry: $("retryPage"),

        previous: $("previousPage"),
        next: $("nextPage"),
        currentPage: $("currentPage"),
        totalPages: $("totalPages"),

        openSettings: $("openReaderSettings"),
        closeSettings: $("closeReaderSettings"),
        settingsOverlay: $("readerSettingsOverlay"),

        themeSelect: $("readerTheme"),
        increaseFont: $("increaseFont"),
        decreaseFont: $("decreaseFont"),

        toast: $("readerToast")
    };


    /* ========================================================
       3. INITIALIZATION
    ======================================================== */

    function init() {
        loadSavedSettings();

        if (el.totalPages) {
            el.totalPages.textContent = TOTAL_PAGES;
        }

        applyTheme();
        applyFontSize();
        bindEvents();

        if (!el.selectionScreen || !el.readerScreen ||
            !el.surahList || !el.mushafText) {
            console.error(
                "IQRANIX Quran Reader: Required HTML elements are missing."
            );
            return;
        }

        showSelectionScreen();
        loadChapters();
    }


    /* ========================================================
       4. SAVED SETTINGS
    ======================================================== */

    function loadSavedSettings() {
        try {
            const savedTheme =
                localStorage.getItem(STORAGE_KEYS.theme);

            const savedFont =
                Number(localStorage.getItem(STORAGE_KEYS.fontSize));

            if (["cream", "white", "dark"].includes(savedTheme)) {
                state.theme = savedTheme;
            }

            if (
                Number.isFinite(savedFont) &&
                savedFont >= 18 &&
                savedFont <= 38
            ) {
                state.fontSize = savedFont;
            }
        } catch (error) {
            console.warn("Reader settings unavailable:", error);
        }
    }

    function saveSettings() {
        try {
            localStorage.setItem(
                STORAGE_KEYS.theme,
                state.theme
            );

            localStorage.setItem(
                STORAGE_KEYS.fontSize,
                String(state.fontSize)
            );
        } catch (error) {
            console.warn("Could not save reader settings:", error);
        }
    }

    function applyTheme() {
        if (el.mushafPage) {
            el.mushafPage.dataset.theme = state.theme;
        }

        if (el.mushafContainer) {
            el.mushafContainer.dataset.theme = state.theme;
        }

        if (el.themeSelect) {
            el.themeSelect.value = state.theme;
        }
    }

    function applyFontSize() {
        if (el.mushafText) {
            el.mushafText.style.fontSize =
                `${state.fontSize}px`;
        }
    }


    /* ========================================================
       5. EVENTS
    ======================================================== */

    function bindEvents() {
        el.surahSearch?.addEventListener("input", event => {
            filterChapters(event.target.value);
        });

        el.clearSearch?.addEventListener("click", () => {
            if (el.surahSearch) {
                el.surahSearch.value = "";
                filterChapters("");
                el.surahSearch.focus();
            }
        });

        el.backToSelection?.addEventListener(
            "click",
            showSelectionScreen
        );

        el.previous?.addEventListener("click", () => {
            changePage(state.currentPage - 1);
        });

        el.next?.addEventListener("click", () => {
            changePage(state.currentPage + 1);
        });

        el.retry?.addEventListener("click", () => {
            loadPage(state.currentPage, true);
        });

        el.openSettings?.addEventListener("click", () => {
            el.settingsOverlay?.removeAttribute("hidden");
        });

        el.closeSettings?.addEventListener("click", closeSettings);

        el.settingsOverlay?.addEventListener("click", event => {
            if (event.target === el.settingsOverlay) {
                closeSettings();
            }
        });

        el.themeSelect?.addEventListener("change", event => {
            const theme = event.target.value;

            if (["cream", "white", "dark"].includes(theme)) {
                state.theme = theme;
                applyTheme();
                saveSettings();
            }
        });

        el.increaseFont?.addEventListener("click", () => {
            state.fontSize = Math.min(38, state.fontSize + 1);
            applyFontSize();
            saveSettings();
        });

        el.decreaseFont?.addEventListener("click", () => {
            state.fontSize = Math.max(18, state.fontSize - 1);
            applyFontSize();
            saveSettings();
        });

        el.mushafPage?.addEventListener("touchstart", event => {
            const touch = event.changedTouches[0];
            state.touchStartX = touch.screenX;
            state.touchStartY = touch.screenY;
        }, { passive: true });

        el.mushafPage?.addEventListener("touchend", event => {
            const touch = event.changedTouches[0];

            const differenceX =
                touch.screenX - state.touchStartX;

            const differenceY =
                touch.screenY - state.touchStartY;

            if (
                Math.abs(differenceX) > 65 &&
                Math.abs(differenceX) > Math.abs(differenceY)
            ) {
                if (differenceX < 0) {
                    changePage(state.currentPage + 1);
                } else {
                    changePage(state.currentPage - 1);
                }
            }
        }, { passive: true });

        document.addEventListener("keydown", event => {
            if (
                el.readerScreen?.hidden ||
                !el.readerScreen
            ) return;

            if (event.key === "ArrowLeft") {
                changePage(state.currentPage + 1);
            }

            if (event.key === "ArrowRight") {
                changePage(state.currentPage - 1);
            }

            if (event.key === "Escape") {
                closeSettings();
            }
        });
    }

    function closeSettings() {
        el.settingsOverlay?.setAttribute("hidden", "");
    }


    /* ========================================================
       6. API REQUEST HANDLER
    ======================================================== */

    async function apiRequest(path, signal) {
        const url = `${API_BASE}${path}`;

        const response = await fetch(url, {
            method: "GET",
            headers: {
                "Accept": "application/json"
            },
            signal
        });

        const rawText = await response.text();

        let data;

        try {
            data = JSON.parse(rawText);
        } catch {
            throw new Error(
                `The Quran service returned an invalid response (${response.status}).`
            );
        }

        if (!response.ok) {
            const message =
                data?.error ||
                data?.message ||
                `Quran service error (${response.status}).`;

            throw new Error(message);
        }

        if (data?.success === false) {
            throw new Error(
                data.error || "The Quran service could not complete the request."
            );
        }

        return data;
    }

    function createTimedController() {
        const controller = new AbortController();

        const timer = setTimeout(() => {
            controller.abort();
        }, REQUEST_TIMEOUT);

        return {
            controller,
            clear: () => clearTimeout(timer)
        };
    }


    /* ========================================================
       7. RESPONSE HELPERS
    ======================================================== */

    function getArray(data, possibleKeys) {
        if (Array.isArray(data)) return data;

        for (const key of possibleKeys) {
            if (Array.isArray(data?.[key])) {
                return data[key];
            }

            if (Array.isArray(data?.data?.[key])) {
                return data.data[key];
            }
        }

        if (Array.isArray(data?.data)) {
            return data.data;
        }

        return [];
    }

    function safeText(value) {
        return value == null ? "" : String(value);
    }

    function getChapterNumber(chapter) {
        return Number(
            chapter?.id ||
            chapter?.chapter_number ||
            chapter?.number ||
            0
        );
    }

    function getChapterPage(chapter) {
        const pages = chapter?.pages;

        if (Array.isArray(pages) && pages.length) {
            return Number(pages[0]);
        }

        return Number(
            chapter?.page_number ||
            chapter?.start_page ||
            1
        );
    }

    function getArabicName(chapter) {
        return (
            chapter?.name_arabic ||
            chapter?.arabic_name ||
            chapter?.name ||
            ""
        );
    }

    function getEnglishName(chapter) {
        return (
            chapter?.translated_name?.name ||
            chapter?.name_simple ||
            chapter?.name ||
            `Surah ${getChapterNumber(chapter)}`
        );
    }


    /* ========================================================
       8. LOAD ALL 114 CHAPTERS
    ======================================================== */

    async function loadChapters() {
        setSurahLoading(true);

        const timed = createTimedController();

        try {
            const data = await apiRequest(
                "/api/chapters?language=en",
                timed.controller.signal
            );

            const chapters = getArray(data, ["chapters"]);

            if (!chapters.length) {
                throw new Error(
                    "No Surahs were returned by the Quran service."
                );
            }

            state.chapters = chapters
                .filter(chapter => getChapterNumber(chapter) > 0)
                .sort((a, b) =>
                    getChapterNumber(a) - getChapterNumber(b)
                );

            renderChapters(state.chapters);

            if (el.totalLabel) {
                el.totalLabel.textContent =
                    `${state.chapters.length} Surahs`;
            }

        } catch (error) {
            console.error("Surah loading error:", error);

            if (el.surahList) {
                el.surahList.innerHTML = "";

                const message = document.createElement("p");
                message.className = "surah-empty-state";
                message.textContent =
                    `Unable to load Surahs. ${error.message}`;

                el.surahList.appendChild(message);
            }

            showToast("Unable to load Surahs. Please try again.");

        } finally {
            timed.clear();
            setSurahLoading(false);
        }
    }

    function setSurahLoading(loading) {
        if (!el.surahLoading) return;

        el.surahLoading.hidden = !loading;
    }


    /* ========================================================
       9. SURAH CARDS
    ======================================================== */

    function renderChapters(chapters) {
        if (!el.surahList) return;

        el.surahList.innerHTML = "";

        const fragment = document.createDocumentFragment();

        chapters.forEach(chapter => {
            const number = getChapterNumber(chapter);

            const card = document.createElement("button");
            card.type = "button";
            card.className = "surah-card";
            card.setAttribute(
                "aria-label",
                `Open Surah ${getEnglishName(chapter)}`
            );

            const numberBox = document.createElement("span");
            numberBox.className = "surah-card-number";

            const numberText = document.createElement("span");
            numberText.textContent = number;

            numberBox.appendChild(numberText);

            const content = document.createElement("span");
            content.className = "surah-card-content";

            const name = document.createElement("span");
            name.className = "surah-card-name";
            name.textContent = getEnglishName(chapter);

            const translation = document.createElement("span");
            translation.className = "surah-card-translation";
            translation.textContent =
                chapter?.translated_name?.name ||
                chapter?.name_translation ||
                "Quran Surah";

            const meta = document.createElement("span");
            meta.className = "surah-card-meta";

            const revelation =
                chapter?.revelation_place ||
                chapter?.revelation_type ||
                "";

            const verses =
                chapter?.verses_count ||
                chapter?.versesCount ||
                "";

            meta.textContent = [
                revelation,
                verses ? `${verses} verses` : ""
            ].filter(Boolean).join(" • ");

            content.append(name, translation, meta);

            const arabic = document.createElement("span");
            arabic.className = "surah-card-arabic";
            arabic.dir = "rtl";
            arabic.textContent = getArabicName(chapter);

            const arrow = document.createElement("span");
            arrow.className = "surah-card-arrow";
            arrow.textContent = "›";

            card.append(
                numberBox,
                content,
                arabic,
                arrow
            );

            card.addEventListener("click", () => {
                openChapter(chapter);
            });

            fragment.appendChild(card);
        });

        el.surahList.appendChild(fragment);

        if (el.emptyState) {
            el.emptyState.hidden = chapters.length > 0;
        }
    }


    /* ========================================================
       10. SURAH SEARCH
    ======================================================== */

    function filterChapters(searchValue) {
        const query = safeText(searchValue)
            .trim()
            .toLowerCase();

        const filtered = state.chapters.filter(chapter => {
            const searchable = [
                getChapterNumber(chapter),
                getEnglishName(chapter),
                chapter?.name_simple,
                chapter?.translated_name?.name,
                getArabicName(chapter)
            ].join(" ").toLowerCase();

            return searchable.includes(query);
        });

        renderChapters(filtered);

        if (el.clearSearch) {
            el.clearSearch.hidden = !query;
        }

        if (el.totalLabel) {
            el.totalLabel.textContent =
                query
                    ? `${filtered.length} results`
                    : `${state.chapters.length} Surahs`;
        }

        if (el.emptyState) {
            el.emptyState.hidden = filtered.length > 0;
        }
    }


    /* ========================================================
       11. SCREEN NAVIGATION
    ======================================================== */

    function showSelectionScreen() {
        cancelCurrentRequest();

        if (el.selectionScreen) {
            el.selectionScreen.hidden = false;
        }

        if (el.readerScreen) {
            el.readerScreen.hidden = true;
        }

        hideLoading();
        hideError();

        window.scrollTo({
            top: 0,
            behavior: "auto"
        });
    }

    function showReaderScreen() {
        if (el.selectionScreen) {
            el.selectionScreen.hidden = true;
        }

        if (el.readerScreen) {
            el.readerScreen.hidden = false;
        }

        window.scrollTo({
            top: 0,
            behavior: "auto"
        });
    }

    function openChapter(chapter) {
        const page = getChapterPage(chapter);

        if (!Number.isInteger(page) || page < 1 || page > TOTAL_PAGES) {
            showToast("This Surah has an invalid starting page.");
            return;
        }

        state.currentChapter = chapter;
        showReaderScreen();
        loadPage(page);
    }


    /* ========================================================
       12. REQUEST CANCELLATION
    ======================================================== */

    function cancelCurrentRequest() {
        state.requestNumber++;

        if (state.controller) {
            state.controller.abort();
            state.controller = null;
        }
    }


    /* ========================================================
       13. PAGE NAVIGATION
    ======================================================== */

    function changePage(page) {
        if (
            !Number.isInteger(page) ||
            page < 1 ||
            page > TOTAL_PAGES ||
            page === state.currentPage
        ) {
            return;
        }

        loadPage(page);
    }

    function updateNavigation() {
        if (el.currentPage) {
            el.currentPage.textContent = state.currentPage;
        }

        if (el.pageNumber) {
            el.pageNumber.textContent = state.currentPage;
        }

        if (el.bottomPageNumber) {
            el.bottomPageNumber.textContent = state.currentPage;
        }

        if (el.previous) {
            el.previous.disabled = state.currentPage <= 1;
        }

        if (el.next) {
            el.next.disabled =
                state.currentPage >= TOTAL_PAGES;
        }
    }


    /* ========================================================
       14. FETCH MUSHAF PAGE

       Important:
       - Request all page verses (per_page=50).
       - Request verse text and word line metadata.
       - The Worker must forward per_page.
    ======================================================== */

    async function fetchMushafPage(page, signal) {
        const query = new URLSearchParams({
            mushaf: String(MUSHAF_ID),
            words: "true",
            per_page: "50",
            fields: [
                "text_uthmani",
                "chapter_id",
                "verse_number",
                "verse_key",
                "page_number",
                "juz_number"
            ].join(","),
            word_fields: [
                "text_uthmani",
                "verse_key",
                "line_number",
                "position",
                "char_type_name"
            ].join(",")
        });

        const data = await apiRequest(
            `/api/verses/by_page?page_number=${page}&${query.toString()}`,
            signal
        );

        const verses = getArray(data, ["verses"]);

        if (!verses.length) {
            throw new Error(
                `No verses were returned for Mushaf page ${page}.`
            );
        }

        return verses;
    }


    /* ========================================================
       15. LOAD PAGE
    ======================================================== */

    async function loadPage(page, forceRefresh = false) {
        if (page < 1 || page > TOTAL_PAGES) return;

        cancelCurrentRequest();

        const requestNumber = state.requestNumber;
        const timed = createTimedController();

        state.controller = timed.controller;
        state.currentPage = page;

        updateNavigation();
        hideError();
        showLoading();

        if (el.mushafText) {
            el.mushafText.innerHTML = "";
        }

        try {
            let verses;

            if (
                !forceRefresh &&
                state.pageCache.has(page)
            ) {
                verses = state.pageCache.get(page);
            } else {
                verses = await fetchMushafPage(
                    page,
                    timed.controller.signal
                );

                cachePage(page, verses);
            }

            if (requestNumber !== state.requestNumber) {
                return;
            }

            renderMushafPage(verses, page);

            hideLoading();

            window.scrollTo({
                top: 0,
                behavior: "auto"
            });

        } catch (error) {
            if (error.name === "AbortError") return;

            if (requestNumber !== state.requestNumber) {
                return;
            }

            console.error("Mushaf page error:", error);

            hideLoading();
            showError(
                error.message ||
                "Unable to load this Mushaf page."
            );

        } finally {
            timed.clear();

            if (state.controller === timed.controller) {
                state.controller = null;
            }
        }
    }

    function cachePage(page, verses) {
        state.pageCache.set(page, verses);

        if (state.pageCache.size > CACHE_LIMIT) {
            const firstKey =
                state.pageCache.keys().next().value;

            state.pageCache.delete(firstKey);
        }
    }


    /* ========================================================
       16. RENDER MUSHAF PAGE
    ======================================================== */

    function renderMushafPage(verses, page) {
        if (!el.mushafText) return;

        const validVerses = verses.filter(verse =>
            verse &&
            (
                verse.verse_key ||
                verse.text_uthmani ||
                Array.isArray(verse.words)
            )
        );

        if (!validVerses.length) {
            throw new Error(
                "The page response did not contain readable Quran text."
            );
        }

        const firstVerse = validVerses[0];

        const chapterNumber =
            Number(firstVerse.chapter_id) ||
            Number(
                safeText(firstVerse.verse_key).split(":")[0]
            );

        const chapter =
            state.chapters.find(
                item => getChapterNumber(item) === chapterNumber
            );

        const chapterName = chapter
            ? getEnglishName(chapter)
            : `Surah ${chapterNumber || ""}`;

        const juz = Number(
            firstVerse.juz_number ||
            firstVerse.juz ||
            0
        );

        state.currentJuz = juz || null;

        updatePageInformation(
            page,
            chapterName,
            juz
        );

        renderSurahHeading(validVerses, chapter);

        // Prefer real word-level line metadata.
        const hasLineData = validVerses.some(verse =>
            Array.isArray(verse.words) &&
            verse.words.some(word =>
                Number(word.line_number) > 0 &&
                word.text_uthmani
            )
        );

        if (hasLineData) {
            renderWordBasedLines(validVerses);
        } else {
            // Complete verse fallback. Never discard a verse
            // simply because word layout metadata is missing.
            renderCompleteVerses(validVerses);
        }

        applyTheme();
        applyFontSize();

        // Allow the page to expand instead of clipping text.
        makePageContentExpandable();
    }


    /* ========================================================
       17. PAGE INFORMATION
    ======================================================== */

    function updatePageInformation(page, chapterName, juz) {
        if (el.pageSurahName) {
            el.pageSurahName.textContent = chapterName;
        }

        if (el.pageJuz) {
            el.pageJuz.textContent =
                juz ? `Juz ${juz}` : "";
        }

        if (el.currentPage) {
            el.currentPage.textContent = page;
        }

        if (el.pageNumber) {
            el.pageNumber.textContent = page;
        }

        if (el.bottomPageNumber) {
            el.bottomPageNumber.textContent = page;
        }

        updateNavigation();
    }


    /* ========================================================
       18. SURAH HEADING AND BASMALAH
    ======================================================== */

    function renderSurahHeading(verses, chapter) {
        const firstVerse = verses[0];

        const verseKey = safeText(firstVerse?.verse_key);
        const verseNumber = Number(
            firstVerse?.verse_number ||
            verseKey.split(":")[1] ||
            0
        );

        const chapterNumber = Number(
            firstVerse?.chapter_id ||
            verseKey.split(":")[0] ||
            0
        );

        const isSurahStart = verseNumber === 1;

        const isTawbah = chapterNumber === 9;
        const isFatiha = chapterNumber === 1;

        const shouldShowBasmalah =
            isSurahStart && !isFatiha && !isTawbah;

        const headingName = chapter
            ? getArabicName(chapter)
            : "";

        const headingExists =
            Boolean(el.surahHeadingContainer);

        if (el.surahHeadingContainer) {
            el.surahHeadingContainer.hidden = !isSurahStart;
        }

        if (el.surahHeading) {
            el.surahHeading.hidden = !isSurahStart;
        }

        if (el.surahHeadingName) {
            el.surahHeadingName.textContent = headingName;
        }

        if (el.surahHeadingTitle) {
            el.surahHeadingTitle.textContent =
                chapter ? getEnglishName(chapter) : "";
        }

        if (el.basmalah) {
            el.basmalah.hidden = !shouldShowBasmalah;
            el.basmalah.textContent = shouldShowBasmalah
                ? "بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ"
                : "";
        }

        if (!headingExists && el.surahHeading) {
            el.surahHeading.hidden = !isSurahStart;
        }
    }


    /* ========================================================
       19. WORD-BASED 15-LINE RENDERING

       Quran Foundation provides line_number for each word.
       Words are grouped by their actual Mushaf line.

       Verses are kept complete. The ayah marker is appended
       after the final word belonging to that verse.
    ======================================================== */

    function renderWordBasedLines(verses) {
        const lineMap = new Map();
        const verseLastWord = new Map();

        verses.forEach(verse => {
            const verseKey = safeText(verse.verse_key);

            if (!verseKey || !Array.isArray(verse.words)) {
                return;
            }

            const validWords = verse.words.filter(word =>
                word &&
                safeText(word.text_uthmani).trim()
            );

            validWords.forEach((word, index) => {
                const lineNumber = Number(word.line_number);

                if (!lineNumber) return;

                if (!lineMap.has(lineNumber)) {
                    lineMap.set(lineNumber, []);
                }

                lineMap.get(lineNumber).push({
                    ...word,
                    verseKey,
                    verseNumber: Number(
                        verse.verse_number ||
                        verseKey.split(":")[1]
                    ),
                    isLastWord:
                        index === validWords.length - 1
                });
            });
        });

        if (!lineMap.size) {
            renderCompleteVerses(verses);
            return;
        }

        const fragment = document.createDocumentFragment();

        const sortedLines = [...lineMap.keys()]
            .sort((a, b) => a - b);

        sortedLines.forEach(lineNumber => {
            const line = document.createElement("div");
            line.className = "mushaf-line";
            line.dataset.lineNumber = lineNumber;

            const wordsContainer =
                document.createElement("div");

            wordsContainer.className = "mushaf-line-words";
            wordsContainer.dir = "rtl";

            const words = lineMap.get(lineNumber);

            words.forEach(word => {
                const wordElement =
                    document.createElement("span");

                wordElement.className = "mushaf-word";
                wordElement.textContent =
                    safeText(word.text_uthmani);

                wordsContainer.appendChild(wordElement);

                if (word.isLastWord) {
                    const marker = createAyahMarker(
                        word.verseNumber
                    );

                    wordsContainer.appendChild(marker);
                }
            });

            line.appendChild(wordsContainer);
            fragment.appendChild(line);
        });

        el.mushafText.replaceChildren(fragment);
    }


    /* ========================================================
       20. COMPLETE VERSE FALLBACK

       If word metadata is absent, use the complete verse-level
       text from Quran Foundation. Do not truncate the verse.
    ======================================================== */

    function renderCompleteVerses(verses) {
        const fragment = document.createDocumentFragment();

        verses.forEach(verse => {
            const verseText =
                safeText(verse.text_uthmani).trim();

            if (!verseText) {
                // Reconstruct from all returned words if needed.
                const words = Array.isArray(verse.words)
                    ? verse.words
                        .map(word => safeText(word.text_uthmani).trim())
                        .filter(Boolean)
                    : [];

                if (!words.length) return;

                const reconstructed =
                    words.join(" ");

                appendCompleteVerse(
                    fragment,
                    reconstructed,
                    verse.verse_number ||
                    safeText(verse.verse_key).split(":")[1]
                );

                return;
            }

            appendCompleteVerse(
                fragment,
                verseText,
                verse.verse_number ||
                safeText(verse.verse_key).split(":")[1]
            );
        });

        el.mushafText.replaceChildren(fragment);
    }

    function appendCompleteVerse(fragment, text, number) {
        const line = document.createElement("div");
        line.className = "mushaf-line mushaf-complete-verse";

        const verse = document.createElement("span");
        verse.className = "mushaf-word";
        verse.textContent = text;

        line.appendChild(verse);
        line.appendChild(createAyahMarker(number));

        fragment.appendChild(line);
    }


    /* ========================================================
       21. AYAH MARKER
    ======================================================== */

    function createAyahMarker(number) {
        const marker = document.createElement("span");

        marker.className = "ayah-marker";
        marker.setAttribute("aria-label", `Ayah ${number}`);

        const numericNumber = Number(number);

        marker.textContent =
            Number.isFinite(numericNumber) && numericNumber > 0
                ? numericNumber.toLocaleString("ar-EG")
                : "۞";

        return marker;
    }


    /* ========================================================
       22. PREVENT CONTENT CLIPPING

       The supplied CSS used overflow:hidden and fixed minimum
       heights. This overrides those constraints after rendering
       so a long page cannot silently hide the final verses.
    ======================================================== */

    function makePageContentExpandable() {
        if (el.mushafPage) {
            el.mushafPage.style.height = "auto";
            el.mushafPage.style.minHeight = "780px";
            el.mushafPage.style.overflow = "visible";
        }

        if (el.mushafText) {
            el.mushafText.style.height = "auto";
            el.mushafText.style.minHeight = "0";
            el.mushafText.style.overflow = "visible";
            el.mushafText.style.justifyContent = "flex-start";
            el.mushafText.style.gap = "4px";
        }

        document.querySelectorAll(".mushaf-line").forEach(line => {
            line.style.minHeight = "0";
            line.style.height = "auto";
            line.style.overflow = "visible";
            line.style.flexShrink = "0";
        });
    }


    /* ========================================================
       23. LOADING AND ERROR STATES
    ======================================================== */

    function showLoading() {
        if (el.loading) {
            el.loading.hidden = false;
        }
    }

    function hideLoading() {
        if (el.loading) {
            el.loading.hidden = true;
        }
    }

    function showError(message) {
        if (el.errorMessage) {
            el.errorMessage.textContent = message;
        }

        if (el.error) {
            el.error.hidden = false;
        }
    }

    function hideError() {
        if (el.error) {
            el.error.hidden = true;
        }
    }


    /* ========================================================
       24. TOAST
    ======================================================== */

    function showToast(message) {
        if (!el.toast) {
            console.info(message);
            return;
        }

        el.toast.textContent = message;
        el.toast.classList.add("show");

        clearTimeout(state.toastTimer);

        state.toastTimer = setTimeout(() => {
            el.toast.classList.remove("show");
        }, 2800);
    }


    /* ========================================================
       25. START
    ======================================================== */

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init, {
            once: true
        });
    } else {
        init();
    }

})();
