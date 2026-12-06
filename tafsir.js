
/* ============================================================
   IQRANIX — TRANSLATION & TAFSIR
   Complete page controller
   Cloudflare Worker integration
============================================================ */

"use strict";

/* ============================================================
   CONFIGURATION
============================================================ */

const WORKER_URL =
    "https://iqranix-quran.athmanbilal16.workers.dev";

const REQUEST_TIMEOUT = 18000;

const DEFAULT_SURAH = 1;

const DEFAULT_TRANSLATION = "";

const DEFAULT_TAFSIR_ID = 169;


/* ============================================================
   CURATED TAFSIR LIBRARY

   Only confirmed source IDs are included.

   English:
   169 — Ibn Kathir (Abridged)
   168 — Ma'arif al-Qur'an

   Arabic:
   14  — Ibn Kathir
   15  — Al-Tabari
   90  — Al-Qurtubi
   16  — Al-Muyassar

   Exactly five works.
============================================================ */

const CURATED_TAFSIRS = [
    {
        id: 169,
        work: "Ibn Kathir",
        name: "Tafsir Ibn Kathir (Abridged)",
        language: "english",
        languageLabel: "English"
    },
    {
        id: 14,
        work: "Ibn Kathir",
        name: "Tafsir Ibn Kathir",
        language: "arabic",
        languageLabel: "العربية"
    },
    {
        id: 15,
        work: "Al-Tabari",
        name: "Tafsir al-Tabari",
        language: "arabic",
        languageLabel: "العربية"
    },
    {
        id: 90,
        work: "Al-Qurtubi",
        name: "Tafsir al-Qurtubi",
        language: "arabic",
        languageLabel: "العربية"
    },
    {
        id: 16,
        work: "Al-Muyassar",
        name: "Tafsir al-Muyassar",
        language: "arabic",
        languageLabel: "العربية"
    },
    {
        id: 168,
        work: "Ma'arif al-Qur'an",
        name: "Ma'arif al-Qur'an",
        language: "english",
        languageLabel: "English"
    }
];


/* ============================================================
   STATE
============================================================ */

const state = {
    chapters: [],
    translations: [],
    verses: [],

    currentSurah: DEFAULT_SURAH,
    currentTranslation: DEFAULT_TRANSLATION,

    currentTafsir: null,
    tafsirLanguage: "english",

    currentTheme: "sapphire",
    fontSize: 18,

    currentTafsirVerse: null,

    loadingVerses: false,
    loadingTafsir: false,

    lastVerseRequest: 0,
    lastTafsirRequest: 0
};


/* ============================================================
   ELEMENT HELPERS
============================================================ */

const $ = (id) => document.getElementById(id);

function show(element, visible = true) {
    if (!element) return;
    element.hidden = !visible;
}

function setText(id, value) {
    const element = $(id);
    if (element) element.textContent = value ?? "";
}

function setStatus(message) {
    setText("readingStatusText", message);
}

function showToast(message) {
    const toast = $("tafsirToast");

    if (!toast) return;

    toast.textContent = message;
    toast.classList.add("show");

    clearTimeout(showToast.timer);

    showToast.timer = setTimeout(() => {
        toast.classList.remove("show");
    }, 2600);
}

function makeUrl(path, params = {}) {
    const url = new URL(WORKER_URL + path);

    Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== "") {
            url.searchParams.set(key, value);
        }
    });

    return url.toString();
}


/* ============================================================
   SAFE API REQUEST

   Every request has a timeout.
============================================================ */

async function apiRequest(path, params = {}) {
    const controller = new AbortController();

    const timeout = setTimeout(() => {
        controller.abort();
    }, REQUEST_TIMEOUT);

    try {
        const response = await fetch(makeUrl(path, params), {
            method: "GET",
            headers: {
                "Accept": "application/json"
            },
            signal: controller.signal
        });

        if (!response.ok) {
            throw new Error(
                `Server returned ${response.status}`
            );
        }

        const contentType =
            response.headers.get("content-type") || "";

        if (!contentType.includes("json")) {
            throw new Error("The server returned an unexpected response.");
        }

        const data = await response.json();

        if (data && data.error) {
            throw new Error(
                typeof data.error === "string"
                    ? data.error
                    : "The API returned an error."
            );
        }

        return data;

    } catch (error) {
        if (error.name === "AbortError") {
            throw new Error(
                "The request took too long. Please try again."
            );
        }

        throw error;

    } finally {
        clearTimeout(timeout);
    }
}


/* ============================================================
   RESPONSE NORMALISATION

   Worker responses may wrap their arrays in different keys.
============================================================ */

function extractArray(data, possibleKeys = []) {
    if (Array.isArray(data)) return data;

    if (!data || typeof data !== "object") {
        return [];
    }

    for (const key of possibleKeys) {
        if (Array.isArray(data[key])) {
            return data[key];
        }
    }

    if (data.data) {
        if (Array.isArray(data.data)) {
            return data.data;
        }

        for (const key of possibleKeys) {
            if (Array.isArray(data.data[key])) {
                return data.data[key];
            }
        }
    }

    return [];
}

function getChapterNumber(chapter) {
    return Number(
        chapter.id ??
        chapter.chapter_number ??
        chapter.number
    );
}

function getChapterName(chapter) {
    return (
        chapter.name_simple ||
        chapter.transliterated_name ||
        chapter.name ||
        `Surah ${getChapterNumber(chapter)}`
    );
}

function getChapterArabic(chapter) {
    return (
        chapter.name_arabic ||
        chapter.arabic_name ||
        ""
    );
}

function getTranslationId(translation) {
    return String(
        translation.id ??
        translation.resource_id ??
        translation.translation_id ??
        ""
    );
}

function getTranslationName(translation) {
    return (
        translation.name ||
        translation.translated_name?.name ||
        translation.author_name ||
        translation.slug ||
        "Quran Translation"
    );
}


/* ============================================================
   INITIALISATION
============================================================ */

document.addEventListener("DOMContentLoaded", initialiseTafsirPage);

async function initialiseTafsirPage() {
    bindEvents();

    applyTheme("sapphire");
    updateFontSize();

    populateTafsirPicker();

    setStatus("Connecting to the Quran library...");

    try {
        await Promise.all([
            loadChapters(),
            loadTranslations()
        ]);

        const requestedSurah = Number(
            new URLSearchParams(location.search).get("surah")
        );

        if (
            Number.isInteger(requestedSurah) &&
            requestedSurah >= 1 &&
            requestedSurah <= 114
        ) {
            state.currentSurah = requestedSurah;
        }

        $("surahSelect").value =
            String(state.currentSurah);

        updateSurahInformation();

        await loadVerses();

    } catch (error) {
        console.error("Tafsir initialisation:", error);

        setStatus("Unable to connect to the Quran library.");

        showVerseError(
            error.message ||
            "We couldn't initialise the reading page."
        );
    }
}


/* ============================================================
   EVENT LISTENERS
============================================================ */

function bindEvents() {

    $("surahSelect")?.addEventListener("change", async (event) => {
        const number = Number(event.target.value);

        if (!number) return;

        state.currentSurah = number;

        updateSurahInformation();

        await loadVerses();
    });


    $("translationSelect")?.addEventListener("change", async (event) => {
        state.currentTranslation = event.target.value;

        await loadVerses();
    });


    $("verseSearch")?.addEventListener("input", filterVerses);


    $("clearSearch")?.addEventListener("click", () => {
        $("verseSearch").value = "";
        filterVerses();
    });


    $("retryVerses")?.addEventListener("click", loadVerses);


    $("previousSurah")?.addEventListener("click", async () => {
        if (state.currentSurah <= 1) return;

        state.currentSurah--;

        $("surahSelect").value =
            String(state.currentSurah);

        updateSurahInformation();

        await loadVerses();

        window.scrollTo({ top: 0, behavior: "smooth" });
    });


    $("nextSurah")?.addEventListener("click", async () => {
        if (state.currentSurah >= 114) return;

        state.currentSurah++;

        $("surahSelect").value =
            String(state.currentSurah);

        updateSurahInformation();

        await loadVerses();

        window.scrollTo({ top: 0, behavior: "smooth" });
    });


    $("tafsirSourceSelector")?.addEventListener("click", toggleTafsirPicker);


    $("closeTafsirPicker")?.addEventListener("click", closeTafsirPicker);


    $("tafsirLanguageEnglish")?.addEventListener("click", () => {
        changeTafsirLanguage("english");
    });


    $("tafsirLanguageArabic")?.addEventListener("click", () => {
        changeTafsirLanguage("arabic");
    });


    $("tafsirThemeSelector")?.addEventListener("click", (event) => {
        const button = event.target.closest("[data-theme]");

        if (!button) return;

        applyTheme(button.dataset.theme);
    });


    $("fontIncrease")?.addEventListener("click", () => {
        state.fontSize = Math.min(30, state.fontSize + 1);
        updateFontSize();
    });


    $("fontDecrease")?.addEventListener("click", () => {
        state.fontSize = Math.max(13, state.fontSize - 1);
        updateFontSize();
    });


    $("closeTafsir")?.addEventListener("click", closeTafsirModal);


    $("closeTafsirFooter")?.addEventListener("click", closeTafsirModal);


    $("retryTafsir")?.addEventListener("click", () => {
        if (state.currentTafsirVerse) {
            loadTafsir(state.currentTafsirVerse);
        }
    });


    $("tafsirModal")?.addEventListener("click", (event) => {
        if (event.target === $("tafsirModal")) {
            closeTafsirModal();
        }
    });


    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            closeTafsirPicker();
            closeTafsirModal();
        }
    });
}


/* ============================================================
   LOAD CHAPTERS
============================================================ */

async function loadChapters() {
    const data = await apiRequest("/api/chapters");

    const chapters = extractArray(data, [
        "chapters",
        "data",
        "results"
    ]);

    if (!chapters.length) {
        throw new Error("The Surah list was empty.");
    }

    state.chapters = chapters;

    const select = $("surahSelect");

    if (!select) return;

    select.replaceChildren();

    chapters.forEach((chapter) => {
        const option = document.createElement("option");

        option.value = String(getChapterNumber(chapter));

        option.textContent =
            `${getChapterNumber(chapter)}. ${getChapterName(chapter)}`;

        select.appendChild(option);
    });
}


/* ============================================================
   LOAD TRANSLATIONS
============================================================ */

async function loadTranslations() {
    const select = $("translationSelect");

    try {
        const data = await apiRequest("/api/translations");

        const translations = extractArray(data, [
            "translations",
            "resources",
            "data",
            "results"
        ]);

        state.translations = translations;

        if (!select) return;

        select.replaceChildren();

        const englishTranslations = translations.filter((item) => {
            const language =
                String(
                    item.language_name ||
                    item.language ||
                    item.language_code ||
                    ""
                ).toLowerCase();

            return (
                language.includes("english") ||
                language === "en"
            );
        });

        const available =
            englishTranslations.length
                ? englishTranslations
                : translations;

        const placeholder = document.createElement("option");

        placeholder.value = "";
        placeholder.textContent = "Default translation";

        select.appendChild(placeholder);

        available.forEach((translation) => {
            const option = document.createElement("option");

            option.value = getTranslationId(translation);

            option.textContent = getTranslationName(translation);

            if (option.value) {
                select.appendChild(option);
            }
        });

        if (DEFAULT_TRANSLATION) {
            select.value = DEFAULT_TRANSLATION;
        }

    } catch (error) {
        console.warn("Translations could not be loaded:", error);

        state.translations = [];

        if (select) {
            select.replaceChildren();

            const option = document.createElement("option");

            option.value = "";
            option.textContent = "Default translation";

            select.appendChild(option);
        }
    }
}


/* ============================================================
   SURAH INFORMATION
============================================================ */

function updateSurahInformation() {
    const chapter = state.chapters.find(
        item => getChapterNumber(item) === state.currentSurah
    );

    if (!chapter) return;

    setText("surahNumber",
        String(state.currentSurah).padStart(2, "0")
    );

    setText("surahName", getChapterName(chapter));

    setText(
        "surahEnglishName",
        chapter.translated_name?.name ||
        chapter.name_translation ||
        ""
    );

    setText("surahArabicName", getChapterArabic(chapter));

    setText(
        "surahRevelation",
        chapter.revelation_place ||
        chapter.revelation_type ||
        "Quran"
    );

    setText(
        "surahVerseCount",
        `${chapter.verses_count || chapter.versesCount || "—"} verses`
    );

    const previous = $("previousSurah");
    const next = $("nextSurah");

    if (previous) previous.disabled = state.currentSurah <= 1;
    if (next) next.disabled = state.currentSurah >= 114;
}


/* ============================================================
   VERSE LOADING
============================================================ */

async function loadVerses() {
    const requestId = ++state.lastVerseRequest;

    state.loadingVerses = true;

    show($("versesLoading"), true);
    show($("versesError"), false);
    show($("versesEmpty"), false);

    if ($("versesList")) {
        $("versesList").replaceChildren();
    }

    setStatus("Loading Surah " + state.currentSurah + "...");

    try {
        const params = {
            chapter_number: state.currentSurah
        };

        if (state.currentTranslation) {
            params.translations = state.currentTranslation;
        }

        const data = await apiRequest(
            "/api/verses/by_chapter",
            params
        );

        if (requestId !== state.lastVerseRequest) return;

        const verses = extractArray(data, [
            "verses",
            "data",
            "results"
        ]);

        if (!verses.length) {
            throw new Error(
                "No verses were returned. Please check the Worker response."
            );
        }

        state.verses = verses;

        renderVerses(verses);

        setStatus(
            `${verses.length} verses available`
        );

        updateSurahVerseCount(verses.length);

        show($("versesError"), false);

    } catch (error) {
        if (requestId !== state.lastVerseRequest) return;

        console.error("Verse loading failed:", error);

        state.verses = [];

        showVerseError(error.message);

        setStatus("Unable to load this Surah.");

    } finally {
        if (requestId === state.lastVerseRequest) {
            state.loadingVerses = false;
            show($("versesLoading"), false);
        }
    }
}


function updateSurahVerseCount(count) {
    const chapter = state.chapters.find(
        item => getChapterNumber(item) === state.currentSurah
    );

    if (!chapter) return;

    const expected = Number(chapter.verses_count || count);

    setText("surahVerseCount", `${expected} verses`);
}


/* ============================================================
   VERSE NORMALISATION
============================================================ */

function getVerseKey(verse) {
    if (verse.verse_key) return verse.verse_key;

    if (verse.key) return verse.key;

    const chapter =
        verse.chapter_id ||
        verse.chapter_number ||
        state.currentSurah;

    const number =
        verse.verse_number ||
        verse.number ||
        verse.ayah_number ||
        "";

    return `${chapter}:${number}`;
}


function getVerseArabic(verse) {
    return (
        verse.text_uthmani ||
        verse.text_indopak ||
        verse.text ||
        verse.text_arabic ||
        verse.arabic_text ||
        ""
    );
}


function getVerseTranslation(verse) {
    const translations = verse.translations;

    if (Array.isArray(translations) && translations.length) {
        const selectedId = String(state.currentTranslation);

        let selected = translations.find(item =>
            String(
                item.resource_id ??
                item.id ??
                item.translation_id ??
                ""
            ) === selectedId
        );

        if (!selected) selected = translations[0];

        return (
            selected.text ||
            selected.translation ||
            selected.text_translation ||
            ""
        );
    }

    return (
        verse.translation ||
        verse.translated_text ||
        verse.translation_text ||
        ""
    );
}


/* ============================================================
   RENDER VERSES
============================================================ */

function renderVerses(verses) {
    const container = $("versesList");

    if (!container) return;

    container.replaceChildren();

    const fragment = document.createDocumentFragment();

    verses.forEach((verse) => {
        const key = getVerseKey(verse);

        const card = document.createElement("article");

        card.className = "verse-card";
        card.dataset.verseKey = key;

        const top = document.createElement("div");
        top.className = "verse-card-top";

        const reference = document.createElement("span");
        reference.className = "verse-reference";
        reference.textContent = key;

        const tafsirButton = document.createElement("button");

        tafsirButton.type = "button";
        tafsirButton.className = "open-tafsir-button";
        tafsirButton.textContent = "Read Tafsir";
        tafsirButton.dataset.verseKey = key;

        tafsirButton.addEventListener("click", () => {
            openTafsirForVerse(verse);
        });

        top.append(reference, tafsirButton);

        const arabic = document.createElement("p");

        arabic.className = "verse-arabic";
        arabic.dir = "rtl";
        arabic.lang = "ar";
        arabic.textContent = getVerseArabic(verse);

        const translation = document.createElement("p");

        translation.className = "verse-translation";

        const translatedText = getVerseTranslation(verse);

        if (translatedText) {
            translation.textContent = stripHtml(translatedText);
        } else {
            translation.textContent =
                "Translation is not available in this response.";
            translation.classList.add("unavailable");
        }

        card.append(top, arabic, translation);

        fragment.appendChild(card);
    });

    container.appendChild(fragment);

    filterVerses();
}


/* ============================================================
   SAFE TEXT CLEANING
============================================================ */

function stripHtml(value) {
    if (!value) return "";

    const parser = new DOMParser();

    const documentFragment = parser.parseFromString(
        String(value),
        "text/html"
    );

    return documentFragment.body.textContent || "";
}


/* ============================================================
   VERSE SEARCH
============================================================ */

function filterVerses() {
    const query = (
        $("verseSearch")?.value || ""
    ).trim().toLowerCase();

    const cards = document.querySelectorAll(
        "#versesList .verse-card"
    );

    let visibleCount = 0;

    cards.forEach((card) => {
        const text = card.textContent.toLowerCase();

        const matches = !query || text.includes(query);

        card.hidden = !matches;

        if (matches) visibleCount++;
    });

    show(
        $("versesEmpty"),
        cards.length > 0 && visibleCount === 0
    );
}


/* ============================================================
   VERSE ERROR STATE
============================================================ */

function showVerseError(message) {
    show($("versesLoading"), false);
    show($("versesEmpty"), false);
    show($("versesError"), true);

    setText(
        "versesErrorMessage",
        message || "Unable to load verses. Please try again."
    );
}


/* ============================================================
   TAFSIR PICKER
============================================================ */

function populateTafsirPicker() {
    renderTafsirOptions();
    updateSelectedTafsir();
}


function renderTafsirOptions() {
    const container = $("tafsirSourceOptions");

    if (!container) return;

    container.replaceChildren();

    const sources = CURATED_TAFSIRS.filter(
        item => item.language === state.tafsirLanguage
    );

    if (!sources.length) {
        const empty = document.createElement("p");

        empty.className = "tafsir-no-options";
        empty.textContent =
            "No confirmed editions are available in this language yet.";

        container.appendChild(empty);

        return;
    }

    sources.forEach((source, index) => {
        const button = document.createElement("button");

        button.type = "button";
        button.className = "tafsir-option";

        if (
            state.currentTafsir &&
            Number(state.currentTafsir.id) === Number(source.id)
        ) {
            button.classList.add("selected");
        }

        const number = document.createElement("span");

        number.className = "tafsir-option-number";
        number.textContent = String(index + 1).padStart(2, "0");

        const info = document.createElement("span");

        info.className = "tafsir-option-info";

        const name = document.createElement("strong");
        name.textContent = source.name;

        const language = document.createElement("small");
        language.textContent = source.languageLabel;

        info.append(name, language);

        const check = document.createElement("span");

        check.className = "tafsir-option-check";
        check.textContent =
            state.currentTafsir &&
            Number(state.currentTafsir.id) === Number(source.id)
                ? "✓"
                : "";

        button.append(number, info, check);

        button.addEventListener("click", () => {
            selectTafsir(source);
        });

        container.appendChild(button);
    });
}


function selectTafsir(source) {
    state.currentTafsir = source;

    updateSelectedTafsir();

    renderTafsirOptions();

    closeTafsirPicker();

    showToast(source.name + " selected.");

    if (state.currentTafsirVerse) {
        loadTafsir(state.currentTafsirVerse);
    }
}


function updateSelectedTafsir() {
    if (!state.currentTafsir) {
        state.currentTafsir =
            CURATED_TAFSIRS.find(
                item => Number(item.id) === DEFAULT_TAFSIR_ID
            ) || CURATED_TAFSIRS[0];
    }

    setText(
        "selectedTafsirName",
        state.currentTafsir.name
    );

    setText(
        "selectedTafsirLanguage",
        state.currentTafsir.languageLabel
    );
}


function toggleTafsirPicker() {
    const picker = $("tafsirPicker");

    if (!picker) return;

    const opening = picker.hidden;

    show(picker, opening);

    $("tafsirSourceSelector")?.setAttribute(
        "aria-expanded",
        String(opening)
    );
}


function closeTafsirPicker() {
    show($("tafsirPicker"), false);

    $("tafsirSourceSelector")?.setAttribute(
        "aria-expanded",
        "false"
    );
}


function changeTafsirLanguage(language) {
    state.tafsirLanguage = language;

    $("tafsirLanguageEnglish")?.classList.toggle(
        "active",
        language === "english"
    );

    $("tafsirLanguageArabic")?.classList.toggle(
        "active",
        language === "arabic"
    );

    const available = CURATED_TAFSIRS.filter(
        item => item.language === language
    );

    if (
        available.length &&
        !available.some(
            item => Number(item.id) === Number(state.currentTafsir?.id)
        )
    ) {
        state.currentTafsir = available[0];
        updateSelectedTafsir();
    }

    renderTafsirOptions();
}


/* ============================================================
   OPEN TAFSIR
============================================================ */

function openTafsirForVerse(verse) {
    state.currentTafsirVerse = verse;

    const modal = $("tafsirModal");

    if (!modal) return;

    setText("tafsirModalTitle", "Tafsir");

    setText("tafsirVerseReference", getVerseKey(verse));

    setText("tafsirArabicVerse", getVerseArabic(verse));

    setText("tafsirSourceName", state.currentTafsir.name);

    setText(
        "tafsirSourceLanguage",
        state.currentTafsir.languageLabel
    );

    show(modal, true);

    document.body.style.overflow = "hidden";

    loadTafsir(verse);
}


function closeTafsirModal() {
    show($("tafsirModal"), false);

    document.body.style.overflow = "";

    state.currentTafsirVerse = null;
}


/* ============================================================
   LOAD TAFSIR COMMENTARY
============================================================ */

async function loadTafsir(verse) {
    if (!verse || !state.currentTafsir) return;

    const requestId = ++state.lastTafsirRequest;

    state.loadingTafsir = true;

    show($("tafsirLoading"), true);
    show($("tafsirError"), false);

    const textContainer = $("tafsirText");

    if (textContainer) {
        textContainer.replaceChildren();
    }

    setText("tafsirSourceName", state.currentTafsir.name);

    setText(
        "tafsirSourceLanguage",
        state.currentTafsir.languageLabel
    );

    const verseKey = getVerseKey(verse);

    try {
        const data = await apiRequest(
            "/api/tafsirs/by_ayah",
            {
                ayah_key: verseKey,
                tafsir_id: state.currentTafsir.id
            }
        );

        if (requestId !== state.lastTafsirRequest) return;

        const tafsir = extractTafsirObject(data);

        const commentary =
            tafsir?.text ||
            tafsir?.tafsir_text ||
            tafsir?.content ||
            tafsir?.body ||
            "";

        if (!commentary) {
            throw new Error(
                "No commentary was returned for this verse."
            );
        }

        renderTafsirText(commentary);

        setText(
            "tafsirModalTitle",
            "Verse Commentary"
        );

        show($("tafsirError"), false);

    } catch (error) {
        if (requestId !== state.lastTafsirRequest) return;

        console.error("Tafsir loading failed:", error);

        show($("tafsirError"), true);

        setText(
            "tafsirErrorMessage",
            error.message ||
            "We couldn't retrieve this commentary."
        );

    } finally {
        if (requestId === state.lastTafsirRequest) {
            state.loadingTafsir = false;
            show($("tafsirLoading"), false);
        }
    }
}


function extractTafsirObject(data) {
    if (!data) return null;

    if (data.tafsir) return data.tafsir;

    if (data.data?.tafsir) return data.data.tafsir;

    if (data.data && typeof data.data === "object") {
        return data.data;
    }

    return data;
}


/* ============================================================
   RENDER TAFSIR TEXT

   Allows basic formatting while removing unsafe elements.
============================================================ */

function renderTafsirText(value) {
    const container = $("tafsirText");

    if (!container) return;

    container.replaceChildren();

    const parser = new DOMParser();

    const parsed = parser.parseFromString(
        String(value),
        "text/html"
    );

    const allowedTags = new Set([
        "P",
        "BR",
        "STRONG",
        "B",
        "EM",
        "I",
        "U",
        "H1",
        "H2",
        "H3",
        "H4",
        "UL",
        "OL",
        "LI",
        "BLOCKQUOTE",
        "SUP",
        "SUB"
    ]);

    function copySafeNode(node, destination) {
        if (node.nodeType === Node.TEXT_NODE) {
            destination.appendChild(
                document.createTextNode(node.textContent)
            );

            return;
        }

        if (node.nodeType !== Node.ELEMENT_NODE) return;

        if (!allowedTags.has(node.tagName)) {
            node.childNodes.forEach(child => {
                copySafeNode(child, destination);
            });

            return;
        }

        const safeElement = document.createElement(
            node.tagName.toLowerCase()
        );

        node.childNodes.forEach(child => {
            copySafeNode(child, safeElement);
        });

        destination.appendChild(safeElement);
    }

    parsed.body.childNodes.forEach(node => {
        copySafeNode(node, container);
    });

    if (!container.textContent.trim()) {
        container.textContent = stripHtml(value);
    }
}


/* ============================================================
   THEMES
============================================================ */

function applyTheme(theme) {
    const supportedThemes = [
        "sapphire",
        "emerald",
        "white",
        "black"
    ];

    if (!supportedThemes.includes(theme)) {
        theme = "sapphire";
    }

    state.currentTheme = theme;

    document.documentElement.dataset.theme = theme;

    document
        .querySelectorAll(".theme-option")
        .forEach(button => {
            button.classList.toggle(
                "active",
                button.dataset.theme === theme
            );
        });
}


/* ============================================================
   FONT SIZE
============================================================ */

function updateFontSize() {
    document.documentElement.style.setProperty(
        "--reading-font-size",
        state.fontSize + "px"
    );
}


/* ============================================================
   INITIAL TAFSIR SELECTION
============================================================ */

state.currentTafsir =
    CURATED_TAFSIRS.find(
        item => Number(item.id) === DEFAULT_TAFSIR_ID
    ) || CURATED_TAFSIRS[0];

