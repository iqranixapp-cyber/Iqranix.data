/* ============================================================
   IQRANIX — PREMIUM QURAN READER
   Complete Replacement JavaScript

   Quran Foundation API through IQRANIX Cloudflare Worker

   Features:
   - Automatic Surah selection screen
   - All 114 Surahs
   - Surah search
   - Arabic Surah names
   - English Surah translations
   - Full-screen Mushaf reader
   - 604 Mushaf pages
   - Quran Foundation Uthmani text
   - Word and line metadata support
   - Page navigation
   - Surah navigation
   - Reading themes
   - Arabic font-size controls
   - Loading and error states
   - Page caching
   - Swipe navigation
   - Keyboard navigation
============================================================ */

(() => {
    "use strict";


    /* ========================================================
       1. CONFIGURATION
    ======================================================== */

    const API_BASE =
        "https://iqranix-quran.athmanbilal16.workers.dev";

    const TOTAL_PAGES = 604;

    /*
       Quran Foundation Mushaf resource ID.

       ID 1 is configured here for the Madani Mushaf request.
       If your account's API response identifies another
       resource ID, change this value accordingly.
    */

    const MUSHAF_ID = 1;

    const PAGE_CACHE_LIMIT = 35;

    const STORAGE_KEYS = {
        theme: "iqranix_quran_theme",
        fontSize: "iqranix_quran_font_size"
    };


    /* ========================================================
       2. DOM ELEMENTS
    ======================================================== */

    const elements = {

        selectionScreen:
            document.getElementById("surahSelectionScreen"),

        readerScreen:
            document.getElementById("mushafReaderScreen"),

        surahList:
            document.getElementById("surahList"),

        surahListLoading:
            document.getElementById("surahListLoading"),

        surahSearch:
            document.getElementById("surahSearch"),

        clearSurahSearch:
            document.getElementById("clearSurahSearch"),

        surahEmptyState:
            document.getElementById("surahEmptyState"),

        surahTotalLabel:
            document.getElementById("surahTotalLabel"),

        backToSurahSelection:
            document.getElementById("backToSurahSelection"),

        mushafContainer:
            document.getElementById("mushafContainer"),

        mushafPage:
            document.getElementById("mushafPage"),

        mushafPageNumber:
            document.getElementById("mushafPageNumber"),

        mushafBottomPageNumber:
            document.getElementById("mushafBottomPageNumber"),

        pageSurahName:
            document.getElementById("pageSurahName"),

        pageJuz:
            document.getElementById("pageJuz"),

        surahHeading:
            document.getElementById("surahHeading"),

        surahHeadingName:
            document.getElementById("surahHeadingName"),

        surahHeadingContainer:
            document.getElementById("surahHeadingContainer"),

        surahHeadingTitle:
            document.getElementById("surahHeadingTitle"),

        basmalah:
            document.getElementById("basmalah"),

        mushafText:
            document.getElementById("mushafText"),

        readerLoading:
            document.getElementById("readerLoading"),

        readerError:
            document.getElementById("readerError"),

        readerErrorMessage:
            document.getElementById("readerErrorMessage"),

        retryPage:
            document.getElementById("retryPage"),

        previousPage:
            document.getElementById("previousPage"),

        nextPage:
            document.getElementById("nextPage"),

        currentPage:
            document.getElementById("currentPage"),

        totalPages:
            document.getElementById("totalPages"),

        openReaderSettings:
            document.getElementById("openReaderSettings"),

        closeReaderSettings:
            document.getElementById("closeReaderSettings"),

        readerSettingsOverlay:
            document.getElementById("readerSettingsOverlay"),

        readerTheme:
            document.getElementById("readerTheme"),

        increaseFont:
            document.getElementById("increaseFont"),

        decreaseFont:
            document.getElementById("decreaseFont"),

        readerToast:
            document.getElementById("readerToast")
    };


    /* ========================================================
       3. VALIDATE REQUIRED ELEMENTS
    ======================================================== */

    const requiredElements = [
        "selectionScreen",
        "readerScreen",
        "surahList",
        "surahSearch",
        "mushafPage",
        "mushafText",
        "previousPage",
        "nextPage",
        "currentPage",
        "totalPages"
    ];

    for (const key of requiredElements) {
        if (!elements[key]) {
            console.error(
                `[IQRANIX Quran] Missing HTML element: ${key}`
            );
            return;
        }
    }


    /* ========================================================
       4. APPLICATION STATE
    ======================================================== */

    const state = {

        chapters: [],

        filteredChapters: [],

        currentPage: 1,

        currentSurah: 1,

        currentJuz: 1,

        selectedChapter: null,

        pageCache: new Map(),

        loadingPage: false,

        navigationToken: 0,

        currentAbortController: null,

        toastTimer: null,

        theme: "cream",

        fontSize: 25,

        touchStartX: 0,

        touchStartY: 0,

        touchStartTime: 0,

        lastPageData: null

    };


    /* ========================================================
       5. GENERAL HELPERS
    ======================================================== */

    function getElementValue(element, fallback = "") {
        return element ? element.value : fallback;
    }


    function showElement(element) {
        if (element) {
            element.hidden = false;
        }
    }


    function hideElement(element) {
        if (element) {
            element.hidden = true;
        }
    }


    function normaliseText(value) {
        return String(value || "")
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .trim();
    }


    function getArabicNumber(number) {
        const arabicNumbers = [
            "٠", "١", "٢", "٣", "٤",
            "٥", "٦", "٧", "٨", "٩"
        ];

        return String(number)
            .replace(/\d/g, digit => arabicNumbers[Number(digit)]);
    }


    function getChapterName(chapter) {
        return (
            chapter?.name_simple ||
            chapter?.translated_name?.name ||
            `Surah ${chapter?.id || ""}`
        );
    }


    function getChapterArabicName(chapter) {
        return chapter?.name_arabic || "";
    }


    function getChapterTranslation(chapter) {
        return (
            chapter?.translated_name?.name ||
            chapter?.name_simple ||
            ""
        );
    }


    function getChapterPages(chapter) {
        const pages = chapter?.pages;

        if (Array.isArray(pages) && pages.length) {
            const firstPage = Number(pages[0]);

            if (
                Number.isInteger(firstPage) &&
                firstPage >= 1 &&
                firstPage <= TOTAL_PAGES
            ) {
                return firstPage;
            }
        }

        return null;
    }


    function getErrorMessage(error) {
        if (error instanceof Error) {
            return error.message;
        }

        return "An unexpected error occurred.";
    }


    /* ========================================================
       6. API REQUEST HELPER
    ======================================================== */

    async function apiRequest(
        endpoint,
        options = {}
    ) {

        const controller = options.controller || null;

        const url = `${API_BASE}${endpoint}`;

        const response = await fetch(url, {
            method: "GET",

            headers: {
                "Accept": "application/json"
            },

            signal: controller?.signal
        });

        let result;

        try {
            result = await response.json();
        } catch {
            throw new Error(
                "The Quran service returned an invalid response."
            );
        }

        if (!response.ok) {

            const message =
                result?.error ||
                result?.message ||
                `Server returned ${response.status}.`;

            throw new Error(message);
        }

        if (result?.success === false) {
            throw new Error(
                result.error ||
                "Unable to retrieve Quran data."
            );
        }

        return result;
    }


    /* ========================================================
       7. LOAD ALL 114 CHAPTERS
    ======================================================== */

    async function loadChapters() {

        try {

            showElement(elements.surahListLoading);

            hideElement(elements.surahEmptyState);

            const response = await apiRequest(
                "/api/chapters"
            );

            const chapters =
                response?.chapters ||
                response?.data?.chapters ||
                response?.data ||
                [];

            if (!Array.isArray(chapters) || !chapters.length) {
                throw new Error(
                    "No Surah information was returned by Quran Foundation."
                );
            }

            state.chapters = chapters
                .filter(chapter => {
                    const id = Number(chapter.id);

                    return (
                        Number.isInteger(id) &&
                        id >= 1 &&
                        id <= 114
                    );
                })
                .sort((a, b) => Number(a.id) - Number(b.id));

            state.filteredChapters = [...state.chapters];

            renderSurahList();

            if (elements.surahTotalLabel) {
                elements.surahTotalLabel.textContent =
                    `${state.chapters.length} Surahs`;
            }

        } catch (error) {

            console.error(
                "[IQRANIX Quran] Chapter loading failed:",
                error
            );

            if (elements.surahListLoading) {
                elements.surahListLoading.innerHTML = `
                    <i class="fa-solid fa-circle-exclamation"
                       style="color:#E8CC91;font-size:25px"></i>

                    <p>Unable to load the Surah collection.</p>

                    <button
                        type="button"
                        id="retryChapters"
                        style="
                            border:0;
                            border-radius:8px;
                            padding:10px 17px;
                            background:#E8CC91;
                            color:#07172F;
                            font-weight:700;
                            margin-top:8px;
                        ">
                        Try Again
                    </button>
                `;

                const retry =
                    document.getElementById("retryChapters");

                retry?.addEventListener("click", loadChapters);
            }

        }

    }


    /* ========================================================
       8. CREATE SURAH CARD
    ======================================================== */

    function createSurahCard(chapter) {

        const card = document.createElement("button");

        card.type = "button";

        card.className = "surah-card";

        card.dataset.surahId = chapter.id;

        card.setAttribute(
            "aria-label",
            `Open Surah ${getChapterName(chapter)}`
        );


        const number = document.createElement("span");

        number.className = "surah-card-number";

        const numberText = document.createElement("span");

        numberText.textContent = chapter.id;

        number.appendChild(numberText);


        const content = document.createElement("div");

        content.className = "surah-card-content";


        const name = document.createElement("div");

        name.className = "surah-card-name";

        name.textContent = getChapterName(chapter);


        const translation = document.createElement("div");

        translation.className = "surah-card-translation";

        translation.textContent = getChapterTranslation(chapter);


        const meta = document.createElement("div");

        meta.className = "surah-card-meta";

        const revelation = chapter.revelation_place
            ? chapter.revelation_place.charAt(0).toUpperCase() +
              chapter.revelation_place.slice(1)
            : "";

        const verseCount = chapter.verses_count
            ? `${chapter.verses_count} Verses`
            : "";

        meta.textContent = [revelation, verseCount]
            .filter(Boolean)
            .join(" · ");


        content.appendChild(name);

        content.appendChild(translation);

        content.appendChild(meta);


        const arabic = document.createElement("span");

        arabic.className = "surah-card-arabic";

        arabic.lang = "ar";

        arabic.dir = "rtl";

        arabic.textContent = getChapterArabicName(chapter);


        const arrow = document.createElement("span");

        arrow.className = "surah-card-arrow";

        arrow.innerHTML =
            '<i class="fa-solid fa-chevron-right"></i>';


        card.appendChild(number);

        card.appendChild(content);

        card.appendChild(arabic);

        card.appendChild(arrow);


        card.addEventListener("click", () => {
            selectSurah(Number(chapter.id));
        });


        return card;
    }


    /* ========================================================
       9. RENDER SURAH COLLECTION
    ======================================================== */

    function renderSurahList() {

        if (!elements.surahList) return;

        hideElement(elements.surahListLoading);

        elements.surahList.replaceChildren();

        const fragment = document.createDocumentFragment();

        state.filteredChapters.forEach(chapter => {
            fragment.appendChild(
                createSurahCard(chapter)
            );
        });

        elements.surahList.appendChild(fragment);

        const count = state.filteredChapters.length;

        if (elements.surahTotalLabel) {
            elements.surahTotalLabel.textContent =
                `${count} Surah${count === 1 ? "" : "s"}`;
        }

        if (count === 0) {
            showElement(elements.surahEmptyState);
        } else {
            hideElement(elements.surahEmptyState);
        }

    }


    /* ========================================================
       10. SEARCH SURAH
    ======================================================== */

    function searchSurahs() {

        const query = normaliseText(
            getElementValue(elements.surahSearch)
        );

        if (elements.clearSurahSearch) {
            elements.clearSurahSearch.hidden = !query;
        }

        if (!query) {

            state.filteredChapters = [...state.chapters];

        } else {

            state.filteredChapters = state.chapters.filter(chapter => {

                const id = String(chapter.id);

                const name = normaliseText(
                    getChapterName(chapter)
                );

                const translation = normaliseText(
                    getChapterTranslation(chapter)
                );

                const arabic = getChapterArabicName(chapter);

                return (
                    id.includes(query) ||
                    name.includes(query) ||
                    translation.includes(query) ||
                    arabic.includes(query)
                );

            });

        }

        renderSurahList();

    }


    /* ========================================================
       11. CLEAR SEARCH
    ======================================================== */

    function clearSurahSearch() {

        if (!elements.surahSearch) return;

        elements.surahSearch.value = "";

        searchSurahs();

        elements.surahSearch.focus();

    }


    /* ========================================================
       12. SCREEN NAVIGATION
    ======================================================== */

    function showSelectionScreen() {

        cancelCurrentRequest();

        hideElement(elements.readerScreen);

        showElement(elements.selectionScreen);

        hideElement(elements.readerLoading);

        hideElement(elements.readerError);

        hideElement(elements.readerSettingsOverlay);

        window.scrollTo({
            top: 0,
            behavior: "smooth"
        });

    }


    function showReaderScreen() {

        hideElement(elements.selectionScreen);

        showElement(elements.readerScreen);

        window.scrollTo({
            top: 0,
            behavior: "instant"
        });

    }


    /* ========================================================
       13. CANCEL ACTIVE REQUEST
    ======================================================== */

    function cancelCurrentRequest() {

        if (state.currentAbortController) {

            state.currentAbortController.abort();

            state.currentAbortController = null;

        }

        state.navigationToken++;

        state.loadingPage = false;

    }


    /* ========================================================
       14. SELECT SURAH
    ======================================================== */

    async function selectSurah(surahNumber) {

        const chapter = state.chapters.find(
            item => Number(item.id) === Number(surahNumber)
        );

        if (!chapter) {
            showToast("Surah information is unavailable.");
            return;
        }

        const firstPage = getChapterPages(chapter);

        if (!firstPage) {

            showToast(
                "The starting Mushaf page is unavailable."
            );

            return;
        }

        state.currentSurah = Number(surahNumber);

        state.selectedChapter = chapter;

        state.currentPage = firstPage;

        state.lastPageData = null;

        showReaderScreen();

        await loadPage(firstPage);

    }


    /* ========================================================
       15. FETCH MUSHAF PAGE
    ======================================================== */

    async function fetchMushafPage(pageNumber, controller) {

        /*
           First request asks Quran Foundation for:
           - Uthmani word text
           - Mushaf line number
           - Verse reference
           - Word type

           If the API rejects the extended field selection,
           retry with a smaller field list.
        */

        const requestVariants = [

            {
                words: "true",
                word_fields:
                    "line_number,text_uthmani,verse_key,char_type_name"
            },

            {
                words: "true",
                word_fields:
                    "line_number,text_uthmani"
            },

            {
                words: "true"
            }

        ];

        let lastError = null;

        for (const variant of requestVariants) {

            const params = new URLSearchParams();

            params.set("page_number", String(pageNumber));

            params.set("mushaf", String(MUSHAF_ID));

            params.set("words", variant.words);

            if (variant.word_fields) {
                params.set(
                    "word_fields",
                    variant.word_fields
                );
            }

            try {

                const response = await apiRequest(
                    `/api/verses/by_page?${params.toString()}`,
                    { controller }
                );

                const data =
                    response?.verses
                        ? response
                        : response?.data?.verses
                            ? response.data
                            : response?.data || response;

                if (!Array.isArray(data?.verses)) {
                    throw new Error(
                        "The Quran page response did not contain verses."
                    );
                }

                return data;

            } catch (error) {

                if (error.name === "AbortError") {
                    throw error;
                }

                lastError = error;

            }

        }

        throw lastError || new Error(
            "Unable to load Mushaf page."
        );

    }


    /* ========================================================
       16. LOAD PAGE
    ======================================================== */

    async function loadPage(pageNumber) {

        const page = Number(pageNumber);

        if (
            !Number.isInteger(page) ||
            page < 1 ||
            page > TOTAL_PAGES
        ) {
            return;
        }

        cancelCurrentRequest();

        const token = state.navigationToken;

        state.currentPage = page;

        state.loadingPage = true;

        hideElement(elements.readerError);

        showElement(elements.readerLoading);

        updateNavigation();


        try {

            let data = state.pageCache.get(page);

            if (!data) {

                const controller = new AbortController();

                state.currentAbortController = controller;

                data = await fetchMushafPage(
                    page,
                    controller
                );

                if (token !== state.navigationToken) {
                    return;
                }

                state.pageCache.set(page, data);

                /*
                   Keep the cache within the configured limit.
                */

                if (
                    state.pageCache.size > PAGE_CACHE_LIMIT
                ) {

                    const oldestKey =
                        state.pageCache.keys().next().value;

                    state.pageCache.delete(oldestKey);

                }

            }

            if (token !== state.navigationToken) {
                return;
            }

            state.lastPageData = data;

            renderMushafPage(data, page);

            hideElement(elements.readerLoading);

            hideElement(elements.readerError);

        } catch (error) {

            if (error.name === "AbortError") {
                return;
            }

            if (token !== state.navigationToken) {
                return;
            }

            console.error(
                "[IQRANIX Quran] Page loading error:",
                error
            );

            hideElement(elements.readerLoading);

            showReaderError(getErrorMessage(error));

        } finally {

            if (token === state.navigationToken) {

                state.loadingPage = false;

                state.currentAbortController = null;

            }

        }

    }


    /* ========================================================
       17. FIND CHAPTER FOR VERSE
    ======================================================== */

    function findChapterForVerse(verse) {

        const chapterId = Number(
            verse?.chapter_id ||
            String(verse?.verse_key || "").split(":")[0]
        );

        return state.chapters.find(
            chapter => Number(chapter.id) === chapterId
        ) || state.selectedChapter;

    }


    /* ========================================================
       18. DETERMINE CURRENT SURAH AND JUZ
    ======================================================== */

    function updatePageInformation(verses) {

        if (!Array.isArray(verses) || !verses.length) {
            return;
        }

        const firstVerse = verses[0];

        const chapter = findChapterForVerse(firstVerse);

        if (chapter) {

            state.currentSurah = Number(chapter.id);

            state.selectedChapter = chapter;

            const name = getChapterName(chapter);

            if (elements.pageSurahName) {
                elements.pageSurahName.textContent = name;
            }

            if (elements.surahHeadingName) {
                elements.surahHeadingName.textContent = name;
            }

            if (elements.surahHeadingTitle) {
                elements.surahHeadingTitle.textContent =
                    getChapterArabicName(chapter);
            }

        }

        const juz = Number(
            firstVerse?.juz_number ||
            firstVerse?.juz
        );

        if (juz > 0 && juz <= 30) {

            state.currentJuz = juz;

            if (elements.pageJuz) {
                elements.pageJuz.textContent = String(juz);
            }

        }

    }


    /* ========================================================
       19. CHECK SURAH START
    ======================================================== */

    function isSurahBeginning(verse) {

        const verseNumber = Number(
            verse?.verse_number ||
            String(verse?.verse_key || "").split(":")[1]
        );

        return verseNumber === 1;

    }


    /* ========================================================
       20. SURAH HEADING AND BASMALAH
    ======================================================== */

    function updateSurahHeading(verses) {

        const firstVerse = verses[0];

        const chapter = findChapterForVerse(firstVerse);

        const isBeginning = isSurahBeginning(firstVerse);

        const chapterId = Number(chapter?.id);

        if (elements.surahHeadingContainer) {
            elements.surahHeadingContainer.hidden =
                !isBeginning;
        }

        if (elements.surahHeading) {
            elements.surahHeading.hidden = false;
        }

        if (elements.basmalah) {

            /*
               Al-Fatihah already begins with its Basmalah verse.
               At-Tawbah does not begin with a Basmalah.
               Other Surahs display the separate opening.
            */

            const showBasmalah =
                isBeginning &&
                chapterId !== 1 &&
                chapterId !== 9;

            elements.basmalah.hidden = !showBasmalah;

        }

    }


    /* ========================================================
       21. EXTRACT WORDS FROM VERSES
    ======================================================== */

    function getVerseWords(verse) {

        if (Array.isArray(verse?.words)) {
            return verse.words;
        }

        return [];

    }


    function getWordLineNumber(word) {

        const number = Number(
            word?.line_number ||
            word?.lineNumber
        );

        return (
            Number.isInteger(number) &&
            number >= 1 &&
            number <= 15
        ) ? number : null;

    }


    /* ========================================================
       22. CREATE ARABIC WORD ELEMENT
    ======================================================== */

    function createArabicWord(word) {

        const span = document.createElement("span");

        span.className = "mushaf-word";

        span.lang = "ar";

        span.dir = "rtl";

        span.textContent =
            word?.text_uthmani ||
            word?.text ||
            "";

        return span;

    }


    /* ========================================================
       23. CREATE VERSE MARKER
    ======================================================== */

    function createVerseMarker(verseNumber) {

        const marker = document.createElement("span");

        marker.className = "ayah-marker";

        marker.setAttribute("aria-label", `Verse ${verseNumber}`);

        marker.textContent = getArabicNumber(verseNumber);

        return marker;

    }


    /* ========================================================
       24. RENDER WORD-BASED MUSHAF LINES
    ======================================================== */

    function renderWordBasedLines(verses) {

        const lineMap = new Map();

        let hasLineMetadata = false;

        verses.forEach(verse => {

            const words = getVerseWords(verse);

            words.forEach(word => {

                const lineNumber = getWordLineNumber(word);

                if (!lineNumber) return;

                hasLineMetadata = true;

                if (!lineMap.has(lineNumber)) {

                    lineMap.set(
                        lineNumber,
                        []
                    );

                }

                lineMap.get(lineNumber).push({
                    word,
                    verse
                });

            });

        });


        if (!hasLineMetadata || lineMap.size === 0) {
            return false;
        }


        /*
           Only render the line numbers actually supplied
           by the Quran Foundation response.

           Do not invent missing lines.
        */

        const sortedLines = [...lineMap.keys()]
            .sort((a, b) => a - b);


        sortedLines.forEach(lineNumber => {

            const line = document.createElement("div");

            line.className = "mushaf-line";

            line.dataset.lineNumber = lineNumber;

            const wordContainer =
                document.createElement("div");

            wordContainer.className = "mushaf-line-words";

            const entries = lineMap.get(lineNumber);

            const lastWordByVerse = new Map();

            entries.forEach(entry => {

                const key =
                    entry.verse?.verse_key ||
                    `${entry.verse?.chapter_id}:${entry.verse?.verse_number}`;

                lastWordByVerse.set(key, entry);

            });


            entries.forEach(entry => {

                const word = entry.word;

                const verse = entry.verse;

                const type = String(
                    word?.char_type_name || ""
                ).toLowerCase();

                const isEndMarker = type === "end";

                if (isEndMarker) {

                    const verseNumber = Number(
                        verse?.verse_number ||
                        String(verse?.verse_key || "").split(":")[1]
                    );

                    if (verseNumber) {
                        wordContainer.appendChild(
                            createVerseMarker(verseNumber)
                        );
                    }

                    return;

                }


                const wordElement = createArabicWord(word);

                if (wordElement.textContent.trim()) {

                    wordContainer.appendChild(wordElement);

                }


                /*
                   Some responses do not provide a separate
                   end-marker word. Add the verse marker after
                   the last word of each verse on this line.
                */

                const key =
                    verse?.verse_key ||
                    `${verse?.chapter_id}:${verse?.verse_number}`;

                const isLastWord =
                    lastWordByVerse.get(key) === entry;

                const hasSeparateEndWord =
                    entries.some(item => {

                        const itemKey =
                            item.verse?.verse_key ||
                            `${item.verse?.chapter_id}:${item.verse?.verse_number}`;

                        return (
                            itemKey === key &&
                            String(
                                item.word?.char_type_name || ""
                            ).toLowerCase() === "end"
                        );

                    });

                if (isLastWord && !hasSeparateEndWord) {

                    const verseNumber = Number(
                        verse?.verse_number ||
                        String(verse?.verse_key || "").split(":")[1]
                    );

                    if (verseNumber) {
                        wordContainer.appendChild(
                            createVerseMarker(verseNumber)
                        );
                    }

                }

            });


            line.appendChild(wordContainer);

            elements.mushafText.appendChild(line);

        });

        return true;

    }


    /* ========================================================
       25. FALLBACK VERSE RENDERING
    ======================================================== */

    function renderVerseFallback(verses) {

        /*
           Used only when line metadata is unavailable.
           Preserve complete Uthmani verse text instead of
           dropping content or fabricating Mushaf line breaks.
        */

        verses.forEach(verse => {

            const text =
                verse?.text_uthmani ||
                verse?.text_imlaei ||
                "";

            if (!text) return;

            const line = document.createElement("div");

            line.className = "mushaf-line";

            const wordContainer =
                document.createElement("div");

            wordContainer.className = "mushaf-line-words";

            const textSpan = document.createElement("span");

            textSpan.className = "mushaf-word";

            textSpan.textContent = text;

            wordContainer.appendChild(textSpan);


            const verseNumber = Number(
                verse?.verse_number ||
                String(verse?.verse_key || "").split(":")[1]
            );

            if (verseNumber) {

                wordContainer.appendChild(
                    createVerseMarker(verseNumber)
                );

            }

            line.appendChild(wordContainer);

            elements.mushafText.appendChild(line);

        });

    }


    /* ========================================================
       26. RENDER MUSHAF PAGE
    ======================================================== */

    function renderMushafPage(data, pageNumber) {

        const verses = data?.verses || [];

        if (!verses.length) {

            throw new Error(
                "This Mushaf page contains no verses."
            );

        }

        elements.mushafText.replaceChildren();

        updatePageInformation(verses);

        updateSurahHeading(verses);


        /*
           Prefer actual Quran Foundation word and line data.
        */

        const hasWordLines =
            renderWordBasedLines(verses);


        if (!hasWordLines) {

            renderVerseFallback(verses);

            console.warn(
                "[IQRANIX Quran] Word-level Mushaf line metadata " +
                "was not returned. Displaying complete verse text " +
                "instead of claiming an exact 15-line layout."
            );

        }


        state.currentPage = pageNumber;

        updatePageCounters();

        updateNavigation();

        applyReaderSettings();

    }


    /* ========================================================
       27. PAGE COUNTER
    ======================================================== */

    function updatePageCounters() {

        if (elements.currentPage) {
            elements.currentPage.textContent =
                String(state.currentPage);
        }

        if (elements.totalPages) {
            elements.totalPages.textContent =
                String(TOTAL_PAGES);
        }

        if (elements.mushafPageNumber) {
            elements.mushafPageNumber.textContent =
                String(state.currentPage);
        }

        if (elements.mushafBottomPageNumber) {
            elements.mushafBottomPageNumber.textContent =
                String(state.currentPage);
        }

    }


    /* ========================================================
       28. NAVIGATION BUTTONS
    ======================================================== */

    function updateNavigation() {

        if (elements.previousPage) {

            elements.previousPage.disabled =
                state.currentPage <= 1 ||
                state.loadingPage;

        }

        if (elements.nextPage) {

            elements.nextPage.disabled =
                state.currentPage >= TOTAL_PAGES ||
                state.loadingPage;

        }

    }


    async function goToPreviousPage() {

        if (state.currentPage <= 1) return;

        await loadPage(state.currentPage - 1);

    }


    async function goToNextPage() {

        if (state.currentPage >= TOTAL_PAGES) return;

        await loadPage(state.currentPage + 1);

    }


    /* ========================================================
       29. RETRY FAILED PAGE
    ======================================================== */

    async function retryCurrentPage() {

        await loadPage(state.currentPage);

    }


    /* ========================================================
       30. ERROR DISPLAY
    ======================================================== */

    function showReaderError(message) {

        if (elements.readerErrorMessage) {

            elements.readerErrorMessage.textContent =
                message || "Unable to load this Mushaf page.";

        }

        showElement(elements.readerError);

        updateNavigation();

    }


    /* ========================================================
       31. SETTINGS
    ======================================================== */

    function loadSavedSettings() {

        try {

            const savedTheme =
                localStorage.getItem(STORAGE_KEYS.theme);

            const savedFont =
                Number(
                    localStorage.getItem(STORAGE_KEYS.fontSize)
                );

            if (
                ["cream", "white", "dark"].includes(savedTheme)
            ) {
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

            console.warn(
                "[IQRANIX Quran] Settings could not be restored:",
                error
            );

        }

        if (elements.readerTheme) {
            elements.readerTheme.value = state.theme;
        }

    }


    function saveSetting(key, value) {

        try {

            localStorage.setItem(key, String(value));

        } catch (error) {

            console.warn(
                "[IQRANIX Quran] Could not save setting:",
                error
            );

        }

    }


    function applyReaderSettings() {

        if (elements.mushafPage) {

            elements.mushafPage.dataset.theme =
                state.theme;

        }

        if (elements.mushafContainer) {

            elements.mushafContainer.dataset.theme =
                state.theme;

        }

        if (elements.mushafText) {

            elements.mushafText.style.fontSize =
                `${state.fontSize}px`;

        }

        if (elements.readerTheme) {

            elements.readerTheme.value =
                state.theme;

        }

    }


    function changeTheme(theme) {

        if (
            !["cream", "white", "dark"].includes(theme)
        ) {
            return;
        }

        state.theme = theme;

        saveSetting(STORAGE_KEYS.theme, theme);

        applyReaderSettings();

    }


    function changeFontSize(amount) {

        state.fontSize = Math.max(
            18,
            Math.min(38, state.fontSize + amount)
        );

        saveSetting(
            STORAGE_KEYS.fontSize,
            state.fontSize
        );

        applyReaderSettings();

    }


    /* ========================================================
       32. OPEN AND CLOSE SETTINGS
    ======================================================== */

    function openSettings() {

        showElement(elements.readerSettingsOverlay);

    }


    function closeSettings() {

        hideElement(elements.readerSettingsOverlay);

    }


    /* ========================================================
       33. TOAST MESSAGE
    ======================================================== */

    function showToast(message) {

        if (!elements.readerToast) return;

        elements.readerToast.textContent = message;

        elements.readerToast.classList.add("show");

        clearTimeout(state.toastTimer);

        state.toastTimer = setTimeout(() => {

            elements.readerToast.classList.remove("show");

        }, 2500);

    }


    /* ========================================================
       34. TOUCH SWIPE NAVIGATION
    ======================================================== */

    function handleTouchStart(event) {

        if (!elements.readerScreen ||
            elements.readerScreen.hidden) {
            return;
        }

        const touch = event.changedTouches[0];

        state.touchStartX = touch.clientX;

        state.touchStartY = touch.clientY;

        state.touchStartTime = Date.now();

    }


    function handleTouchEnd(event) {

        if (!elements.readerScreen ||
            elements.readerScreen.hidden) {
            return;
        }

        if (
            elements.readerSettingsOverlay &&
            !elements.readerSettingsOverlay.hidden
        ) {
            return;
        }

        const touch = event.changedTouches[0];

        const deltaX =
            touch.clientX - state.touchStartX;

        const deltaY =
            touch.clientY - state.touchStartY;

        const duration =
            Date.now() - state.touchStartTime;

        if (duration > 650) return;

        if (Math.abs(deltaX) < 65) return;

        if (Math.abs(deltaY) > Math.abs(deltaX)) return;

        if (deltaX < 0) {

            goToNextPage();

        } else {

            goToPreviousPage();

        }

    }


    /* ========================================================
       35. KEYBOARD NAVIGATION
    ======================================================== */

    function handleKeyboard(event) {

        if (!elements.readerScreen ||
            elements.readerScreen.hidden) {
            return;
        }

        if (
            elements.readerSettingsOverlay &&
            !elements.readerSettingsOverlay.hidden
        ) {
            if (event.key === "Escape") {
                closeSettings();
            }

            return;
        }

        if (
            event.target instanceof HTMLInputElement ||
            event.target instanceof HTMLSelectElement ||
            event.target instanceof HTMLTextAreaElement
        ) {
            return;
        }

        if (event.key === "ArrowLeft") {

            goToNextPage();

        } else if (event.key === "ArrowRight") {

            goToPreviousPage();

        } else if (event.key === "Escape") {

            showSelectionScreen();

        }

    }


    /* ========================================================
       36. EVENT LISTENERS
    ======================================================== */

    function bindEvents() {

        elements.surahSearch?.addEventListener(
            "input",
            searchSurahs
        );


        elements.clearSurahSearch?.addEventListener(
            "click",
            clearSurahSearch
        );


        elements.backToSurahSelection?.addEventListener(
            "click",
            showSelectionScreen
        );


        elements.previousPage?.addEventListener(
            "click",
            goToPreviousPage
        );


        elements.nextPage?.addEventListener(
            "click",
            goToNextPage
        );


        elements.retryPage?.addEventListener(
            "click",
            retryCurrentPage
        );


        elements.openReaderSettings?.addEventListener(
            "click",
            openSettings
        );


        elements.closeReaderSettings?.addEventListener(
            "click",
            closeSettings
        );


        elements.readerSettingsOverlay?.addEventListener(
            "click",
            event => {

                if (
                    event.target ===
                    elements.readerSettingsOverlay
                ) {
                    closeSettings();
                }

            }
        );


        elements.readerTheme?.addEventListener(
            "change",
            event => {

                changeTheme(event.target.value);

            }
        );


        elements.increaseFont?.addEventListener(
            "click",
            () => changeFontSize(1)
        );


        elements.decreaseFont?.addEventListener(
            "click",
            () => changeFontSize(-1)
        );


        elements.mushafContainer?.addEventListener(
            "touchstart",
            handleTouchStart,
            { passive: true }
        );


        elements.mushafContainer?.addEventListener(
            "touchend",
            handleTouchEnd,
            { passive: true }
        );


        document.addEventListener(
            "keydown",
            handleKeyboard
        );

    }


    /* ========================================================
       37. INITIALISE APPLICATION
    ======================================================== */

    async function initialise() {

        /*
           Always begin with the Surah selection screen.
           Never open the Mushaf automatically.
        */

        showSelectionScreen();

        loadSavedSettings();

        applyReaderSettings();

        updatePageCounters();

        updateNavigation();

        bindEvents();

        await loadChapters();

        console.info(
            "[IQRANIX Quran] Reader initialised."
        );

    }


    /* ========================================================
       38. START
    ======================================================== */

    if (document.readyState === "loading") {

        document.addEventListener(
            "DOMContentLoaded",
            initialise,
            { once: true }
        );

    } else {

        initialise();

    }


})();
