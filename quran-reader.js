/* ============================================================
IQRANIX — PREMIUM QURAN READER
Quran Foundation API — QCF V2 / 15-Line Madani Mushaf

SOURCE OF TRUTH:

- Quran Foundation chapters endpoint
- Quran Foundation verses/by_page endpoint
- API-provided word text
- API-provided line_number
- API-provided word position and verse_key

FEATURES:

- Automatic Surah selection
- 114 Surahs
- Arabic and English Surah names
- Search
- Authentic API-based Mushaf line grouping
- 604-page QCF V2 layout
- Multiple ayahs on the same physical line
- API-provided ayah-ending glyphs
- Page navigation
- Themes and font settings
- Page caching
- Swipe and keyboard navigation
- Loading and error handling

IMPORTANT:
No verse-per-line reconstruction.
No artificial ayah line breaks.
No fabricated missing Quran text.
============================================================ */

(() => {
"use strict";

/* ========================================================
   1. CONFIGURATION
======================================================== */

const API_BASE =
    "https://iqranix-quran.athmanbilal16.workers.dev";

const TOTAL_PAGES = 604;

// Quran Foundation QCF V2: 604 pages, 15 lines.
const MUSHAF_ID = 1;

const LINES_PER_PAGE = 15;

const PAGE_CACHE_LIMIT = 35;

const API_VERSES_PER_PAGE = 50;

const STORAGE_KEYS = {
    theme: "iqranix_quran_theme",
    fontSize: "iqranix_quran_font_size"
};

const BASMALAH_TEXT =
    "بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ";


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
   3. REQUIRED ELEMENT VALIDATION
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

function showElement(element) {
    if (element) element.hidden = false;
}

function hideElement(element) {
    if (element) element.hidden = true;
}

function normaliseText(value) {
    return String(value || "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim();
}

function getArabicNumber(number) {
    const digits = [
        "٠", "١", "٢", "٣", "٤",
        "٥", "٦", "٧", "٨", "٩"
    ];

    return String(number).replace(
        /\d/g,
        digit => digits[Number(digit)]
    );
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

    if (!Array.isArray(pages) || !pages.length) {
        return null;
    }

    const firstPage = Number(pages[0]);

    return (
        Number.isInteger(firstPage) &&
        firstPage >= 1 &&
        firstPage <= TOTAL_PAGES
    ) ? firstPage : null;
}

function getVerseKey(verse) {
    return String(verse?.verse_key || "");
}

function getChapterIdFromKey(key) {
    const match = String(key || "").match(/^(\d+):(\d+)$/);

    return match ? Number(match[1]) : null;
}

function getVerseNumberFromKey(key) {
    const match = String(key || "").match(/^(\d+):(\d+)$/);

    return match ? Number(match[2]) : null;
}

function getErrorMessage(error) {
    return error instanceof Error
        ? error.message
        : "An unexpected error occurred.";
}


/* ========================================================
   6. API REQUEST HELPER
======================================================== */

async function apiRequest(endpoint, options = {}) {
    const controller = options.controller || null;

    const response = await fetch(
        `${API_BASE}${endpoint}`,
        {
            method: "GET",

            headers: {
                Accept: "application/json"
            },

            signal: controller?.signal
        }
    );

    let result;

    try {
        result = await response.json();
    } catch {
        throw new Error(
            "The Quran service returned an invalid response."
        );
    }

    if (!response.ok) {
        throw new Error(
            result?.error ||
            result?.message ||
            `Server returned ${response.status}.`
        );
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
   7. EXTRACT API DATA
======================================================== */

function extractChapters(response) {
    if (Array.isArray(response?.chapters)) {
        return response.chapters;
    }

    if (Array.isArray(response?.data?.chapters)) {
        return response.data.chapters;
    }

    if (Array.isArray(response?.data)) {
        return response.data;
    }

    return [];
}

function extractPageData(response) {
    if (Array.isArray(response?.verses)) {
        return response;
    }

    if (Array.isArray(response?.data?.verses)) {
        return response.data;
    }

    if (Array.isArray(response?.data?.data?.verses)) {
        return response.data.data;
    }

    return null;
}


/* ========================================================
   8. LOAD ALL 114 CHAPTERS
======================================================== */

async function loadChapters() {
    try {
        showElement(elements.surahListLoading);
        hideElement(elements.surahEmptyState);

        if (elements.surahListLoading) {
            elements.surahListLoading.textContent =
                "Loading the Qur'an collection...";
        }

        const response = await apiRequest(
            "/api/chapters"
        );

        const chapters = extractChapters(response);

        if (!chapters.length) {
            throw new Error(
                "Quran Foundation returned no chapters."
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

        if (state.chapters.length !== 114) {
            console.warn(
                "[IQRANIX Quran] Expected 114 chapters. Received:",
                state.chapters.length
            );
        }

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
            elements.surahListLoading.replaceChildren();

            const message = document.createElement("p");
            message.textContent =
                "Unable to load the Surah collection.";

            const retry = document.createElement("button");
            retry.type = "button";
            retry.textContent = "Try Again";
            retry.addEventListener("click", loadChapters);

            elements.surahListLoading.append(
                message,
                retry
            );

            showElement(elements.surahListLoading);
        }
    }
}


/* ========================================================
   9. CREATE SURAH CARD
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

    meta.textContent = [
        revelation,
        verseCount
    ].filter(Boolean).join(" · ");

    content.append(
        name,
        translation,
        meta
    );

    const arabic = document.createElement("span");
    arabic.className = "surah-card-arabic";
    arabic.lang = "ar";
    arabic.dir = "rtl";
    arabic.textContent = getChapterArabicName(chapter);

    const arrow = document.createElement("span");
    arrow.className = "surah-card-arrow";
    arrow.textContent = "›";

    card.append(
        number,
        content,
        arabic,
        arrow
    );

    card.addEventListener("click", () => {
        selectSurah(Number(chapter.id));
    });

    return card;
}


/* ========================================================
   10. RENDER SURAH COLLECTION
======================================================== */

function renderSurahList() {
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
   11. SEARCH SURAH
======================================================== */

function searchSurahs() {
    const query = normaliseText(
        elements.surahSearch.value
    );

    if (elements.clearSurahSearch) {
        elements.clearSurahSearch.hidden = !query;
    }

    if (!query) {
        state.filteredChapters = [...state.chapters];
    } else {
        state.filteredChapters = state.chapters.filter(
            chapter => {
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
            }
        );
    }

    renderSurahList();
}

function clearSurahSearch() {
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
        behavior: "auto"
    });
}

function showReaderScreen() {
    hideElement(elements.selectionScreen);
    showElement(elements.readerScreen);

    window.scrollTo({
        top: 0,
        behavior: "auto"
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
   15. FETCH COMPLETE MUSHAF PAGE
======================================================== */

async function fetchMushafPage(pageNumber, controller) {
    const params = new URLSearchParams();

    params.set("page_number", String(pageNumber));
    params.set("mushaf", String(MUSHAF_ID));
    params.set("words", "true");

    /*
       Request every field needed for authentic line layout.

       line_number:
       Physical Mushaf line supplied by Quran Foundation.

       position:
       Word position within its verse.

       verse_key:
       Identifies the verse belonging to each word.

       char_type_name:
       Identifies ordinary words and ayah-ending glyphs.

       text_uthmani:
       Original Uthmani word text.
    */

    params.set(
        "word_fields",
        [
            "verse_key",
            "position",
            "text_uthmani",
            "line_number",
            "char_type_name"
        ].join(",")
    );

    // API supports up to 50 records per request.
    params.set(
        "per_page",
        String(API_VERSES_PER_PAGE)
    );

    params.set("page", "1");

    const response = await apiRequest(
        `/api/verses/by_page?${params.toString()}`,
        { controller }
    );

    const data = extractPageData(response);

    if (!data || !Array.isArray(data.verses)) {
        throw new Error(
            "The Quran page response did not contain verses."
        );
    }

    if (!data.verses.length) {
        throw new Error(
            "Quran Foundation returned an empty page."
        );
    }

    return data;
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

            if (state.pageCache.size > PAGE_CACHE_LIMIT) {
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
            updateNavigation();
        }
    }
}


/* ========================================================
   17. VERSE AND CHAPTER HELPERS
======================================================== */

function findChapterForVerse(verse) {
    const chapterId =
        Number(verse?.chapter_id) ||
        getChapterIdFromKey(verse?.verse_key);

    return state.chapters.find(
        chapter => Number(chapter.id) === chapterId
    ) || null;
}

function getVerseChapter(word, verse) {
    const chapterId =
        Number(word?.chapter_id) ||
        getChapterIdFromKey(word?.verse_key) ||
        Number(verse?.chapter_id) ||
        getChapterIdFromKey(verse?.verse_key);

    return state.chapters.find(
        chapter => Number(chapter.id) === chapterId
    ) || null;
}


/* ========================================================
   18. UPDATE PAGE INFORMATION
======================================================== */

function updatePageInformation(verses) {
    if (!verses.length) return;

    const firstVerse = verses[0];

    const chapter = findChapterForVerse(firstVerse);

    if (chapter) {
        state.currentSurah = Number(chapter.id);
        state.selectedChapter = chapter;

        if (elements.pageSurahName) {
            elements.pageSurahName.textContent =
                getChapterName(chapter);
        }

        if (elements.surahHeadingName) {
            elements.surahHeadingName.textContent =
                getChapterName(chapter);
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

    if (juz >= 1 && juz <= 30) {
        state.currentJuz = juz;

        if (elements.pageJuz) {
            elements.pageJuz.textContent = String(juz);
        }
    }
}


/* ========================================================
   19. EXTRACT ALL API WORDS
======================================================== */

function extractPageWords(verses) {
    const words = [];

    verses.forEach(verse => {
        if (!Array.isArray(verse.words)) {
            throw new Error(
                `Word data is missing for ${verse.verse_key || "a verse"}.`
            );
        }

        verse.words.forEach(word => {
            const verseKey =
                word.verse_key ||
                verse.verse_key;

            const lineNumber = Number(word.line_number);

            const position = Number(word.position);

            const text =
                word.text_uthmani ||
                "";

            if (!verseKey) {
                throw new Error(
                    "A Quran word is missing its verse reference."
                );
            }

            if (
                !Number.isInteger(lineNumber) ||
                lineNumber < 1 ||
                lineNumber > LINES_PER_PAGE
            ) {
                throw new Error(
                    `Quran Foundation did not return a valid Mushaf line number for ${verseKey}.`
                );
            }

            if (!Number.isInteger(position) || position < 1) {
                throw new Error(
                    `A Quran word is missing its original position for ${verseKey}.`
                );
            }

            if (!text) {
                throw new Error(
                    `Uthmani text is missing for ${verseKey}.`
                );
            }

            words.push({
                word,
                verse,
                verseKey,
                lineNumber,
                position,
                text
            });
        });
    });

    if (!words.length) {
        throw new Error(
            "No word-level Quran data was returned."
        );
    }

    return words;
}


/* ========================================================
   20. GROUP WORDS BY API LINE NUMBER
======================================================== */

function groupWordsByLine(words) {
    const lineMap = new Map();

    words.forEach(entry => {
        if (!lineMap.has(entry.lineNumber)) {
            lineMap.set(entry.lineNumber, []);
        }

        lineMap.get(entry.lineNumber).push(entry);
    });

    /*
       The API already returns words in Mushaf order.

       Do not sort by verse number.
       Do not sort by word text.
       Do not split a line at an ayah boundary.

       Preserve the original API sequence.
    */

    return lineMap;
}


/* ========================================================
   21. CREATE API WORD ELEMENT
======================================================== */

function createArabicWord(entry) {
    const span = document.createElement("span");

    span.className = "mushaf-word";
    span.lang = "ar";
    span.dir = "rtl";

    span.textContent = entry.text;

    span.dataset.verseKey = entry.verseKey;
    span.dataset.position = entry.position;

    return span;
}


/* ========================================================
   22. CREATE API AYAH ENDING
======================================================== */

function createApiAyahEnding(entry) {
    const marker = document.createElement("span");

    marker.className = "ayah-marker";
    marker.lang = "ar";
    marker.dir = "rtl";

    /*
       Preserve the actual glyph returned by Quran Foundation.

       Do not replace it with a manually generated marker
       when the API already supplies the ending glyph.
    */

    marker.textContent = entry.text;

    const verseNumber =
        getVerseNumberFromKey(entry.verseKey);

    marker.setAttribute(
        "aria-label",
        verseNumber
            ? `Verse ${verseNumber}`
            : "Verse ending"
    );

    marker.dataset.verseKey = entry.verseKey;

    return marker;
}


/* ========================================================
   23. CREATE MUSHAF LINE
======================================================== */

function createMushafLine(lineNumber, entries = []) {
    const line = document.createElement("div");

    line.className = "mushaf-line";
    line.dataset.lineNumber = lineNumber;

    const wordContainer =
        document.createElement("div");

    wordContainer.className = "mushaf-line-words";

    entries.forEach(entry => {
        const type = String(
            entry.word?.char_type_name || ""
        ).toLowerCase();

        if (type === "end") {
            wordContainer.appendChild(
                createApiAyahEnding(entry)
            );
        } else {
            wordContainer.appendChild(
                createArabicWord(entry)
            );
        }
    });

    line.appendChild(wordContainer);

    return line;
}


/* ========================================================
   24. SURAH HEADING INFORMATION
======================================================== */

function isFirstVerse(entry) {
    return (
        getVerseNumberFromKey(entry.verseKey) === 1 &&
        entry.position === 1
    );
}

function getChapterBismillahSetting(chapter) {
    return chapter?.bismillah_pre === true ||
        chapter?.bismillah_pre === 1 ||
        chapter?.bismillah_pre === "true";
}

function createHeadingLine(lineNumber, chapter, type) {
    const line = document.createElement("div");

    line.className = "mushaf-line mushaf-heading-line";

    line.dataset.lineNumber = lineNumber;
    line.dataset.headingType = type;

    const content = document.createElement("div");

    content.className = "mushaf-line-words";

    if (type === "surah") {
        const heading = document.createElement("span");

        heading.className = "mushaf-inline-heading";
        heading.lang = "ar";
        heading.dir = "rtl";

        heading.textContent =
            getChapterArabicName(chapter);

        content.appendChild(heading);
    }

    if (type === "basmalah") {
        const basmalah = document.createElement("span");

        basmalah.className = "mushaf-inline-heading mushaf-inline-basmalah";
        basmalah.lang = "ar";
        basmalah.dir = "rtl";

        basmalah.textContent = BASMALAH_TEXT;

        content.appendChild(basmalah);
    }

    line.appendChild(content);

    return line;
}


/* ========================================================
   25. IDENTIFY API HEADING SLOTS
======================================================== */

function buildHeadingSlots(lineMap) {
    const headings = new Map();

    const occupiedLines = [...lineMap.keys()]
        .sort((a, b) => a - b);

    for (
        let lineNumber = 1;
        lineNumber <= LINES_PER_PAGE;
        lineNumber++
    ) {
        if (lineMap.has(lineNumber)) {
            continue;
        }

        const nextOccupiedLine = occupiedLines.find(
            number => number > lineNumber
        );

        if (!nextOccupiedLine) {
            continue;
        }

        const nextEntries = lineMap.get(nextOccupiedLine);

        const firstEntry = nextEntries?.[0];

        if (!firstEntry || !isFirstVerse(firstEntry)) {
            continue;
        }

        const chapter = getChapterForEntry(firstEntry);

        if (!chapter) continue;

        /*
           Find the start of this consecutive empty-line group.
        */

        let groupStart = lineNumber;

        while (
            groupStart > 1 &&
            !lineMap.has(groupStart - 1)
        ) {
            groupStart--;
        }

        const groupEnd = nextOccupiedLine - 1;

        const hasBismillah =
            getChapterBismillahSetting(chapter) &&
            Number(chapter.id) !== 1 &&
            Number(chapter.id) !== 9;

        const bismillahLine =
            hasBismillah ? groupEnd : null;

        for (
            let emptyLine = groupStart;
            emptyLine <= groupEnd;
            emptyLine++
        ) {
            if (emptyLine === bismillahLine) {
                headings.set(
                    emptyLine,
                    {
                        chapter,
                        type: "basmalah"
                    }
                );
            } else if (
                emptyLine === groupStart &&
                !headings.has(emptyLine)
            ) {
                headings.set(
                    emptyLine,
                    {
                        chapter,
                        type: "surah"
                    }
                );
            }
        }
    }

    return headings;
}

function getChapterForEntry(entry) {
    return state.chapters.find(
        chapter =>
            Number(chapter.id) ===
            getChapterIdFromKey(entry.verseKey)
    ) || null;
}


/* ========================================================
   26. RENDER THE COMPLETE API PAGE
======================================================== */

function renderWordBasedPage(verses) {
    const words = extractPageWords(verses);

    const lineMap = groupWordsByLine(words);

    const headingSlots = buildHeadingSlots(lineMap);

    const fragment = document.createDocumentFragment();

    /*
       Create the 15 physical line positions.

       Occupied lines use Quran Foundation word data.
       Empty heading slots use chapter metadata.
       Other empty positions remain empty.

       No verse-based line breaks are created.
    */

    for (
        let lineNumber = 1;
        lineNumber <= LINES_PER_PAGE;
        lineNumber++
    ) {
        if (lineMap.has(lineNumber)) {
            fragment.appendChild(
                createMushafLine(
                    lineNumber,
                    lineMap.get(lineNumber)
                )
            );

            continue;
        }

        if (headingSlots.has(lineNumber)) {
            const heading = headingSlots.get(lineNumber);

            fragment.appendChild(
                createHeadingLine(
                    lineNumber,
                    heading.chapter,
                    heading.type
                )
            );

            continue;
        }

        const emptyLine = document.createElement("div");

        emptyLine.className = "mushaf-line mushaf-empty-line";
        emptyLine.dataset.lineNumber = lineNumber;
        emptyLine.setAttribute("aria-hidden", "true");

        fragment.appendChild(emptyLine);
    }

    elements.mushafText.replaceChildren(fragment);

    return {
        wordCount: words.length,
        populatedLines: lineMap.size,
        headingLines: headingSlots.size
    };
}


/* ========================================================
   27. SURAH AND BASMALAH OUTER HEADINGS
======================================================== */

function hideSeparateSurahHeadings() {
    /*
       The headings now belong to the actual Mushaf line grid.

       Keeping the old external headings visible would duplicate
       them and shift all the Quran lines.
    */

    hideElement(elements.surahHeadingContainer);
    hideElement(elements.surahHeading);
    hideElement(elements.basmalah);
}


/* ========================================================
   28. RENDER MUSHAF PAGE
======================================================== */

function renderMushafPage(data, pageNumber) {
    const verses = data?.verses || [];

    if (!verses.length) {
        throw new Error(
            "This Mushaf page contains no verses."
        );
    }

    updatePageInformation(verses);

    hideSeparateSurahHeadings();

    const layout = renderWordBasedPage(verses);

    state.currentPage = pageNumber;

    updatePageCounters();

    updateNavigation();

    applyReaderSettings();

    console.info(
        `[IQRANIX Quran] Page ${pageNumber}:`,
        {
            mushaf: MUSHAF_ID,
            verses: verses.length,
            words: layout.wordCount,
            populatedLines: layout.populatedLines,
            headingLines: layout.headingLines
        }
    );
}


/* ========================================================
   29. PAGE COUNTERS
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
   30. PAGE NAVIGATION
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

async function retryCurrentPage() {
    state.pageCache.delete(state.currentPage);

    await loadPage(state.currentPage);
}


/* ========================================================
   31. ERROR DISPLAY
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
   32. READER SETTINGS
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
        elements.mushafPage.dataset.theme = state.theme;
    }

    if (elements.mushafContainer) {
        elements.mushafContainer.dataset.theme = state.theme;
    }

    if (elements.mushafText) {
        elements.mushafText.style.fontSize =
            `${state.fontSize}px`;
    }

    if (elements.readerTheme) {
        elements.readerTheme.value = state.theme;
    }
}

function changeTheme(theme) {
    if (!["cream", "white", "dark"].includes(theme)) {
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
   33. SETTINGS OVERLAY
======================================================== */

function openSettings() {
    showElement(elements.readerSettingsOverlay);
}

function closeSettings() {
    hideElement(elements.readerSettingsOverlay);
}


/* ========================================================
   34. TOAST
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
   35. TOUCH SWIPE NAVIGATION
======================================================== */

function handleTouchStart(event) {
    if (
        !elements.readerScreen ||
        elements.readerScreen.hidden
    ) {
        return;
    }

    const touch = event.changedTouches[0];

    state.touchStartX = touch.clientX;
    state.touchStartY = touch.clientY;
    state.touchStartTime = Date.now();
}

function handleTouchEnd(event) {
    if (
        !elements.readerScreen ||
        elements.readerScreen.hidden
    ) {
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
   36. KEYBOARD NAVIGATION
======================================================== */

function handleKeyboard(event) {
    if (
        !elements.readerScreen ||
        elements.readerScreen.hidden
    ) {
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
   37. EVENT LISTENERS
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
        event => changeTheme(event.target.value)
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
   38. INITIALISE
======================================================== */

async function initialise() {
    showSelectionScreen();

    loadSavedSettings();

    applyReaderSettings();

    updatePageCounters();

    updateNavigation();

    bindEvents();

    await loadChapters();

    console.info(
        "[IQRANIX Quran] QCF V2 reader initialised."
    );
}


/* ========================================================
   39. START APPLICATION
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
