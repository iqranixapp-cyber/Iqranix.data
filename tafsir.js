
"use strict";

/* =========================================================
   IQRANIX — TRANSLATION & TAFSIR
   Royal Sapphire / Champagne Gold
========================================================= */

const API_BASE = "https://iqranix-quran.athmanbilal16.workers.dev/api";

const DEFAULT_THEME = "sapphire";
const THEME_KEY = "iqranixTafsirTheme";
const FONT_KEY = "iqranixTafsirFontSize";
const DEFAULT_TAFSIR_ID = 169;

const ROUTES = {
    chapters: "/chapters",
    translations: "/translations",
    tafsirs: "/tafsirs",
    verses: "/verses/by_chapter",
    tafsir: "/tafsirs/by_ayah"
};

/* =========================================================
   ELEMENTS
========================================================= */

const el = {
    surahSelect: document.getElementById("surahSelect"),
    translationSelect: document.getElementById("translationSelect"),

    verseSearch: document.getElementById("verseSearch"),
    clearSearch: document.getElementById("clearSearch"),

    fontDecrease: document.getElementById("fontDecrease"),
    fontIncrease: document.getElementById("fontIncrease"),

    surahNumber: document.getElementById("surahNumber"),
    surahName: document.getElementById("surahName"),
    surahEnglishName: document.getElementById("surahEnglishName"),
    surahRevelation: document.getElementById("surahRevelation"),
    surahVerseCount: document.getElementById("surahVerseCount"),
    surahArabicName: document.getElementById("surahArabicName"),

    readingStatusText: document.getElementById("readingStatusText"),

    versesLoading: document.getElementById("versesLoading"),
    versesError: document.getElementById("versesError"),
    versesErrorMessage: document.getElementById("versesErrorMessage"),
    retryVerses: document.getElementById("retryVerses"),
    versesEmpty: document.getElementById("versesEmpty"),
    versesContainer: document.getElementById("versesContainer"),
    versesList: document.getElementById("versesList"),

    previousSurah: document.getElementById("previousSurah"),
    nextSurah: document.getElementById("nextSurah"),

    tafsirModal: document.getElementById("tafsirModal"),
    modalBackdrop: document.getElementById("modalBackdrop"),
    closeTafsir: document.getElementById("closeTafsir"),

    tafsirVerseReference: document.getElementById("tafsirVerseReference"),
    tafsirArabicVerse: document.getElementById("tafsirArabicVerse"),
    tafsirSourceName: document.getElementById("tafsirSourceName"),
    tafsirSourceLanguage: document.getElementById("tafsirSourceLanguage"),

    tafsirLoading: document.getElementById("tafsirLoading"),
    tafsirError: document.getElementById("tafsirError"),
    tafsirErrorMessage: document.getElementById("tafsirErrorMessage"),
    retryTafsir: document.getElementById("retryTafsir"),
    tafsirText: document.getElementById("tafsirText")
};

/* =========================================================
   STATE
========================================================= */

const state = {
    chapters: [],
    translations: [],
    tafsirs: [],
    verses: [],

    currentSurah: 1,
    currentTranslation: "",
    currentTafsir: DEFAULT_TAFSIR_ID,
    currentTafsirVerse: null,

    searchTerm: "",

    fontSize: Number(localStorage.getItem(FONT_KEY)) || 28,

    verseRequest: 0,
    tafsirRequest: 0
};

/* =========================================================
   HELPERS
========================================================= */

function setText(element, value) {
    if (element) element.textContent = value ?? "";
}

function show(element, visible) {
    if (element) element.hidden = !visible;
}

function getArray(data, keys = []) {
    if (Array.isArray(data)) return data;

    if (!data || typeof data !== "object") return [];

    for (const key of keys) {
        if (Array.isArray(data[key])) return data[key];
    }

    if (data.data) {
        if (Array.isArray(data.data)) return data.data;

        for (const key of keys) {
            if (Array.isArray(data.data[key])) {
                return data.data[key];
            }
        }
    }

    return [];
}

function getSurahName(chapter) {
    return chapter?.name_simple ||
        chapter?.englishName ||
        chapter?.name ||
        `Surah ${chapter?.id || ""}`;
}

function getArabicSurahName(chapter) {
    return chapter?.name_arabic ||
        chapter?.arabicName ||
        "";
}

function getVerseKey(verse) {
    return verse?.verse_key ||
        verse?.verseKey ||
        verse?.key ||
        "";
}

function getVerseNumber(verse) {
    const key = getVerseKey(verse);

    if (key.includes(":")) return key.split(":")[1];

    return verse?.verse_number ||
        verse?.verseNumber ||
        verse?.number ||
        "";
}

function getArabicText(verse) {
    return verse?.text_uthmani ||
        verse?.text_indopak ||
        verse?.text ||
        verse?.arabic ||
        "";
}

function getTranslationText(verse) {
    if (Array.isArray(verse?.translations)) {
        return verse.translations[0]?.text || "";
    }

    return verse?.translation ||
        verse?.translation_text ||
        verse?.text_translation ||
        "";
}

function stripHTML(value) {
    const node = document.createElement("div");
    node.innerHTML = String(value || "");

    node.querySelectorAll(
        "script,style,iframe,object,embed"
    ).forEach(item => item.remove());

    return node.textContent || "";
}

/* =========================================================
   API
========================================================= */

async function apiRequest(route, params = {}) {
    const url = new URL(API_BASE + route);

    Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== "") {
            url.searchParams.set(key, value);
        }
    });

    const response = await fetch(url.toString(), {
        method: "GET",
        headers: {
            Accept: "application/json"
        }
    });

    const contentType = response.headers.get("content-type") || "";
    let data;

    if (contentType.includes("application/json")) {
        data = await response.json();
    } else {
        data = { message: await response.text() };
    }

    if (!response.ok) {
        throw new Error(
            data?.message ||
            data?.error ||
            `Server error: ${response.status}`
        );
    }

    if (data?.error) {
        throw new Error(
            typeof data.error === "string"
                ? data.error
                : data.error.message || "API request failed"
        );
    }

    return data;
}

/* =========================================================
   THEMES
========================================================= */

const themes = [
    { id: "sapphire", name: "Royal Sapphire" },
    { id: "emerald", name: "Emerald" },
    { id: "white", name: "Pearl White" },
    { id: "black", name: "Midnight Black" }
];

function setupThemes() {
    const header = document.querySelector(".tafsir-header");

    if (!header) return;

    const wrapper = document.createElement("div");
    wrapper.className = "tafsir-theme-control";

    const select = document.createElement("select");
    select.id = "tafsirThemeSelect";
    select.setAttribute("aria-label", "Choose theme");

    themes.forEach(theme => {
        const option = document.createElement("option");
        option.value = theme.id;
        option.textContent = theme.name;
        select.appendChild(option);
    });

    wrapper.appendChild(select);
    header.appendChild(wrapper);

    const saved = localStorage.getItem(THEME_KEY) || DEFAULT_THEME;

    applyTheme(saved);
    select.value = themes.some(t => t.id === saved) ? saved : DEFAULT_THEME;

    select.addEventListener("change", () => {
        applyTheme(select.value);
    });
}

function applyTheme(theme) {
    const valid = themes.some(item => item.id === theme)
        ? theme
        : DEFAULT_THEME;

    document.body.dataset.theme = valid;
    localStorage.setItem(THEME_KEY, valid);

    const selector = document.getElementById("tafsirThemeSelect");
    if (selector) selector.value = valid;
}

/* =========================================================
   FONT SIZE
========================================================= */

function applyFontSize() {
    state.fontSize = Math.max(20, Math.min(42, state.fontSize));

    document.documentElement.style.setProperty(
        "--tafsir-arabic-size",
        `${state.fontSize}px`
    );

    localStorage.setItem(FONT_KEY, state.fontSize);
}

function setupFontControls() {
    el.fontIncrease?.addEventListener("click", () => {
        state.fontSize += 2;
        applyFontSize();
    });

    el.fontDecrease?.addEventListener("click", () => {
        state.fontSize -= 2;
        applyFontSize();
    });

    applyFontSize();
}

/* =========================================================
   LOAD SURAH LIST
========================================================= */

async function loadChapters() {
    const response = await apiRequest(ROUTES.chapters);

    state.chapters = getArray(response, [
        "chapters",
        "chapter"
    ]);

    if (!state.chapters.length) {
        throw new Error("No Surahs were returned.");
    }

    el.surahSelect.innerHTML = "";

    state.chapters.forEach(chapter => {
        const option = document.createElement("option");

        option.value = chapter.id;
        option.textContent =
            `${chapter.id}. ${getSurahName(chapter)}`;

        el.surahSelect.appendChild(option);
    });

    updateSurahInformation();
    updateSurahNavigation();
}

/* =========================================================
   LOAD TRANSLATIONS
========================================================= */

async function loadTranslations() {
    if (!el.translationSelect) return;

    try {
        const response = await apiRequest(ROUTES.translations);

        state.translations = getArray(response, [
            "translations",
            "resources"
        ]);

        el.translationSelect.innerHTML = "";

        state.translations.forEach(item => {
            const option = document.createElement("option");

            const id = item.id ||
                item.resource_id ||
                item.resourceId;

            option.value = id ?? "";

            option.textContent =
                item.name ||
                item.translated_name?.name ||
                item.author_name ||
                `Translation ${id}`;

            el.translationSelect.appendChild(option);
        });

        if (el.translationSelect.options.length) {
            el.translationSelect.selectedIndex = 0;
            state.currentTranslation = el.translationSelect.value;
        }

    } catch (error) {
        console.error("Translation resources:", error);

        el.translationSelect.innerHTML =
            '<option value="">Translations unavailable</option>';
    }
}

/* =========================================================
   LOAD TAFSIR RESOURCES
========================================================= */

async function loadTafsirs() {
    try {
        const response = await apiRequest(ROUTES.tafsirs);

        state.tafsirs = getArray(response, [
            "tafsirs",
            "resources"
        ]);

        const ibnKathir = state.tafsirs.find(item =>
            String(item.id || item.resource_id || item.resourceId) ===
            String(DEFAULT_TAFSIR_ID)
        );

        if (ibnKathir) {
            state.currentTafsir = Number(
                ibnKathir.id ||
                ibnKathir.resource_id ||
                ibnKathir.resourceId
            );

            setText(
                el.tafsirSourceName,
                ibnKathir.name ||
                ibnKathir.translated_name?.name ||
                "Tafsir Ibn Kathir"
            );
        }

    } catch (error) {
        console.error("Tafsir resources:", error);
        setText(el.tafsirSourceName, "Tafsir Ibn Kathir");
    }

    setText(el.tafsirSourceLanguage, "English");
}

/* =========================================================
   SURAH INFORMATION
========================================================= */

function updateSurahInformation() {
    const chapter = state.chapters.find(
        item => Number(item.id) === Number(state.currentSurah)
    );

    if (!chapter) return;

    setText(el.surahNumber, chapter.id);
    setText(el.surahName, getSurahName(chapter));
    setText(
        el.surahEnglishName,
        chapter.translated_name?.name || ""
    );
    setText(el.surahArabicName, getArabicSurahName(chapter));

    setText(
        el.surahRevelation,
        chapter.revelation_place || ""
    );

    setText(
        el.surahVerseCount,
        chapter.verses_count || ""
    );

    if (el.surahSelect) {
        el.surahSelect.value = String(state.currentSurah);
    }
}

function updateSurahNavigation() {
    if (el.previousSurah) {
        el.previousSurah.disabled = state.currentSurah <= 1;
    }

    if (el.nextSurah) {
        el.nextSurah.disabled =
            state.currentSurah >= state.chapters.length;
    }
}

/* =========================================================
   VERSE LOADING STATES
========================================================= */

function setVerseLoading(loading) {
    show(el.versesLoading, loading);

    if (loading) {
        show(el.versesError, false);
        show(el.versesEmpty, false);
    }
}

function showVerseError(message) {
    setVerseLoading(false);
    setText(el.versesErrorMessage, message);
    show(el.versesError, true);
}

function showVerseEmpty() {
    setVerseLoading(false);
    show(el.versesEmpty, true);
}

/* =========================================================
   LOAD VERSES
========================================================= */

async function loadVerses() {
    const requestId = ++state.verseRequest;

    setVerseLoading(true);

    if (el.versesList) {
        el.versesList.innerHTML = "";
    }

    try {
        const response = await apiRequest(ROUTES.verses, {
            chapter_number: state.currentSurah,
            language: "en",
            words: "false",
            translations: state.currentTranslation,
            fields: "text_uthmani"
        });

        if (requestId !== state.verseRequest) return;

        state.verses = getArray(response, [
            "verses",
            "ayahs"
        ]);

        setVerseLoading(false);

        if (!state.verses.length) {
            showVerseEmpty();
            return;
        }

        renderVerses();

        const chapter = state.chapters.find(
            item => Number(item.id) === Number(state.currentSurah)
        );

        setText(
            el.readingStatusText,
            `${getSurahName(chapter)} • ${state.verses.length} verses`
        );

    } catch (error) {
        if (requestId !== state.verseRequest) return;

        console.error("Verse loading:", error);

        showVerseError(
            "Unable to load verses. Please check your connection and try again."
        );
    }
}

/* =========================================================
   RENDER VERSES
========================================================= */

function renderVerses() {
    if (!el.versesList) return;

    const search = state.searchTerm.toLowerCase().trim();

    const filtered = state.verses.filter(verse => {
        if (!search) return true;

        return (
            getVerseKey(verse).toLowerCase().includes(search) ||
            String(getVerseNumber(verse)).includes(search) ||
            stripHTML(getTranslationText(verse))
                .toLowerCase()
                .includes(search)
        );
    });

    el.versesList.innerHTML = "";

    if (!filtered.length) {
        showVerseEmpty();
        return;
    }

    show(el.versesEmpty, false);

    filtered.forEach(verse => {
        const key = getVerseKey(verse);
        const number = getVerseNumber(verse);
        const arabic = getArabicText(verse);
        const translation = getTranslationText(verse);

        const card = document.createElement("article");
        card.className = "verse-card";

        const header = document.createElement("div");
        header.className = "verse-card-header";

        const reference = document.createElement("div");
        reference.className = "verse-reference";

        const referenceNumber = document.createElement("span");
        referenceNumber.className = "verse-reference-number";
        referenceNumber.textContent =
            `${state.currentSurah}:${number}`;

        reference.appendChild(referenceNumber);

        const actions = document.createElement("div");
        actions.className = "verse-actions";

        const copyButton = document.createElement("button");
        copyButton.type = "button";
        copyButton.className = "verse-action-button";
        copyButton.textContent = "Copy";

        copyButton.addEventListener("click", () => {
            copyVerse(arabic, translation, key);
        });

        actions.appendChild(copyButton);
        header.append(reference, actions);

        const arabicElement = document.createElement("p");
        arabicElement.className = "verse-arabic";
        arabicElement.dir = "rtl";
        arabicElement.lang = "ar";
        arabicElement.textContent = arabic || "Arabic unavailable";

        const label = document.createElement("div");
        label.className = "verse-translation-label";
        label.textContent = "TRANSLATION";

        const translationElement = document.createElement("p");
        translationElement.className = "verse-translation";
        translationElement.textContent =
            stripHTML(translation) || "Translation unavailable";

        const tafsirButton = document.createElement("button");
        tafsirButton.type = "button";
        tafsirButton.className = "verse-tafsir-button";
        tafsirButton.textContent = "Read Tafsir";

        tafsirButton.addEventListener("click", () => {
            openTafsir(verse);
        });

        card.append(
            header,
            arabicElement,
            label,
            translationElement,
            tafsirButton
        );

        el.versesList.appendChild(card);
    });
}

/* =========================================================
   COPY VERSE
========================================================= */

async function copyVerse(arabic, translation, key) {
    const content = [
        arabic,
        stripHTML(translation),
        `IQRANIX • ${key}`
    ].filter(Boolean).join("\n\n");

    try {
        await navigator.clipboard.writeText(content);
        showToast("Verse copied");
    } catch (error) {
        console.error("Copy failed:", error);
        showToast("Unable to copy verse");
    }
}

function showToast(message) {
    let toast = document.getElementById("tafsirToast");

    if (!toast) {
        toast = document.createElement("div");
        toast.id = "tafsirToast";
        toast.className = "tafsir-toast";
        document.body.appendChild(toast);
    }

    toast.textContent = message;
    toast.classList.add("visible");

    clearTimeout(toast.timer);

    toast.timer = setTimeout(() => {
        toast.classList.remove("visible");
    }, 2200);
}

/* =========================================================
   OPEN TAFSIR
========================================================= */

function openTafsir(verse) {
    state.currentTafsirVerse = verse;

    setText(
        el.tafsirVerseReference,
        `Surah ${state.currentSurah} • Verse ${getVerseNumber(verse)}`
    );

    setText(el.tafsirArabicVerse, getArabicText(verse));
    setText(el.tafsirSourceName, "Tafsir Ibn Kathir");
    setText(el.tafsirSourceLanguage, "English");

    show(el.tafsirModal, true);
    document.body.classList.add("tafsir-modal-open");

    loadTafsir(getVerseKey(verse));
}

function closeTafsir() {
    show(el.tafsirModal, false);
    document.body.classList.remove("tafsir-modal-open");

    state.currentTafsirVerse = null;
}

/* =========================================================
   LOAD TAFSIR
========================================================= */

async function loadTafsir(ayahKey) {
    if (!ayahKey) {
        showTafsirError("Verse reference unavailable.");
        return;
    }

    const requestId = ++state.tafsirRequest;

    show(el.tafsirLoading, true);
    show(el.tafsirError, false);

    if (el.tafsirText) {
        el.tafsirText.textContent = "";
    }

    try {
        const response = await apiRequest(ROUTES.tafsir, {
            ayah_key: ayahKey,
            tafsir_id: state.currentTafsir
        });

        if (requestId !== state.tafsirRequest) return;

        show(el.tafsirLoading, false);

        const content = extractTafsirText(response);

        if (!content) {
            showTafsirError(
                "No Tafsir explanation was returned for this verse."
            );
            return;
        }

        // Display returned content as text, not executable HTML.
        if (el.tafsirText) {
            el.tafsirText.textContent = content;
        }

    } catch (error) {
        if (requestId !== state.tafsirRequest) return;

        console.error("Tafsir loading:", error);

        showTafsirError(
            "Unable to load Tafsir. Please try again."
        );
    }
}

function extractTafsirText(response) {
    const candidates = [
        response?.tafsir,
        response?.resource,
        response?.data?.tafsir,
        response?.data,
        response
    ];

    for (const item of candidates) {
        if (typeof item === "string" && item.trim()) {
            return stripHTML(item);
        }

        if (item && typeof item === "object") {
            const text = item.text ||
                item.content ||
                item.tafsir_text ||
                item.body;

            if (typeof text === "string" && text.trim()) {
                return stripHTML(text);
            }
        }
    }

    return "";
}

function showTafsirError(message) {
    show(el.tafsirLoading, false);
    setText(el.tafsirErrorMessage, message);
    show(el.tafsirError, true);
}

/* =========================================================
   SEARCH
========================================================= */

function setupSearch() {
    el.verseSearch?.addEventListener("input", event => {
        state.searchTerm = event.target.value || "";

        show(el.clearSearch, Boolean(state.searchTerm));

        renderVerses();
    });

    el.clearSearch?.addEventListener("click", () => {
        el.verseSearch.value = "";
        state.searchTerm = "";

        show(el.clearSearch, false);

        renderVerses();
    });
}

/* =========================================================
   SURAH NAVIGATION
========================================================= */

async function changeSurah(number) {
    number = Number(number);

    if (
        !Number.isInteger(number) ||
        number < 1 ||
        number > state.chapters.length
    ) return;

    state.currentSurah = number;
    state.searchTerm = "";

    if (el.verseSearch) el.verseSearch.value = "";

    show(el.clearSearch, false);

    updateSurahInformation();
    updateSurahNavigation();

    await loadVerses();

    window.scrollTo({
        top: 0,
        behavior: "smooth"
    });
}

function setupNavigation() {
    el.surahSelect?.addEventListener("change", event => {
        changeSurah(event.target.value);
    });

    el.previousSurah?.addEventListener("click", () => {
        changeSurah(state.currentSurah - 1);
    });

    el.nextSurah?.addEventListener("click", () => {
        changeSurah(state.currentSurah + 1);
    });

    el.translationSelect?.addEventListener("change", event => {
        state.currentTranslation = event.target.value;
        loadVerses();
    });
}

/* =========================================================
   MODAL EVENTS
========================================================= */

function setupModal() {
    el.closeTafsir?.addEventListener("click", closeTafsir);
    el.modalBackdrop?.addEventListener("click", closeTafsir);

    el.retryTafsir?.addEventListener("click", () => {
        if (state.currentTafsirVerse) {
            loadTafsir(getVerseKey(state.currentTafsirVerse));
        }
    });

    document.addEventListener("keydown", event => {
        if (
            event.key === "Escape" &&
            el.tafsirModal &&
            !el.tafsirModal.hidden
        ) {
            closeTafsir();
        }
    });
}

/* =========================================================
   RETRY
========================================================= */

function setupRetry() {
    el.retryVerses?.addEventListener("click", loadVerses);
}

/* =========================================================
   INITIALIZE
========================================================= */

async function initializeTafsir() {
    setupThemes();
    setupFontControls();
    setupSearch();
    setupNavigation();
    setupModal();
    setupRetry();

    const results = await Promise.allSettled([
        loadChapters(),
        loadTranslations(),
        loadTafsirs()
    ]);

    const chapterResult = results[0];

    if (chapterResult.status === "fulfilled" && state.chapters.length) {
        await loadVerses();
    } else {
        showVerseError(
            "Unable to initialize the Quran reader. Please refresh and try again."
        );
    }
}

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initializeTafsir);
} else {
    initializeTafsir();
}
