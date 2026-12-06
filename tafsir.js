
/* =========================================================
   IQRANIX — TRANSLATION & TAFSIR
   Quran Foundation API through existing Cloudflare Worker
========================================================= */

"use strict";

const API_BASE =
    "https://iqranix-quran.athmanbilal16.workers.dev";


/* =========================================================
   CONFIGURATION
========================================================= */

const STORAGE = {
    tafsir: "iqranix_preferred_tafsir",
    tafsirLanguage: "iqranix_tafsir_language",
    translation: "iqranix_preferred_translation",
    theme: "iqranix_tafsir_theme",
    fontSize: "iqranix_tafsir_font_size"
};

const DEFAULT_TRANSLATION_ID = 131;
const DEFAULT_TAFSIR_ID = 169;
const DEFAULT_TAFSIR_LANGUAGE = "english";

const THEMES = [
    "sapphire",
    "emerald",
    "white",
    "black"
];


/*
   Only these five works are allowed.

   Arabic editions use the catalogue IDs already
   identified for IQRANIX.

   English editions are discovered from the API
   catalogue by matching their actual titles and
   language information.

   No replacement Tafsir is silently substituted.
*/

const CURATED_TAFSIRS = [
    {
        key: "ibn-kathir",
        number: "01",
        name: "Tafsir Ibn Kathir",
        arabicName: "تفسير ابن كثير",
        aliases: [
            "ibn kathir",
            "tafseer ibn kathir",
            "tafsir ibn kathir"
        ],
        ids: {
            arabic: 14,
            english: 169
        }
    },
    {
        key: "tabari",
        number: "02",
        name: "Tafsir al-Tabari",
        arabicName: "تفسير الطبري",
        aliases: [
            "tabari",
            "al tabari",
            "at tabari"
        ],
        ids: {
            arabic: 15
        }
    },
    {
        key: "qurtubi",
        number: "03",
        name: "Tafsir al-Qurtubi",
        arabicName: "تفسير القرطبي",
        aliases: [
            "qurtubi",
            "al qurtubi",
            "al-qurtubi"
        ],
        ids: {
            arabic: 90
        }
    },
    {
        key: "saadi",
        number: "04",
        name: "Tafsir al-Sa'di",
        arabicName: "تفسير السعدي",
        aliases: [
            "saadi",
            "sa di",
            "al sa di",
            "al-sa'di"
        ],
        ids: {
            arabic: 91
        }
    },
    {
        key: "muyassar",
        number: "05",
        name: "Tafsir al-Muyassar",
        arabicName: "التفسير الميسر",
        aliases: [
            "muyassar",
            "al muyassar",
            "tafsir muyassar"
        ],
        ids: {
            arabic: 16
        }
    }
];


/* =========================================================
   STATE
========================================================= */

let chapters = [];
let translations = [];
let tafsirCatalogue = [];
let verses = [];

let currentChapter = 1;

let currentTranslationId = DEFAULT_TRANSLATION_ID;
let currentTafsirId = DEFAULT_TAFSIR_ID;

let currentTafsirLanguage = DEFAULT_TAFSIR_LANGUAGE;
let currentTafsirKey = "ibn-kathir";

let currentTafsirVerse = null;

let currentFontSize = 16;
let currentTheme = "sapphire";

let isLoadingVerses = false;
let isLoadingTafsir = false;

let lastTafsirRequest = null;


/* =========================================================
   DOM HELPERS
========================================================= */

const $ = id => document.getElementById(id);

const elements = {
    surahSelect: $("surahSelect"),
    translationSelect: $("translationSelect"),

    verseSearch: $("verseSearch"),
    clearSearch: $("clearSearch"),

    fontDecrease: $("fontDecrease"),
    fontIncrease: $("fontIncrease"),

    surahNumber: $("surahNumber"),
    surahName: $("surahName"),
    surahEnglishName: $("surahEnglishName"),
    surahRevelation: $("surahRevelation"),
    surahVerseCount: $("surahVerseCount"),
    surahArabicName: $("surahArabicName"),

    readingStatus: $("readingStatus"),
    readingStatusText: $("readingStatusText"),

    versesLoading: $("versesLoading"),
    versesError: $("versesError"),
    versesErrorMessage: $("versesErrorMessage"),
    retryVerses: $("retryVerses"),
    versesEmpty: $("versesEmpty"),

    versesContainer: $("versesContainer"),
    versesList: $("versesList"),

    previousSurah: $("previousSurah"),
    nextSurah: $("nextSurah"),

    tafsirSourceSelector: $("tafsirSourceSelector"),
    selectedTafsirName: $("selectedTafsirName"),
    selectedTafsirLanguage: $("selectedTafsirLanguage"),

    tafsirPicker: $("tafsirPicker"),
    closeTafsirPicker: $("closeTafsirPicker"),

    tafsirLanguageEnglish: $("tafsirLanguageEnglish"),
    tafsirLanguageArabic: $("tafsirLanguageArabic"),

    tafsirSourceOptions: $("tafsirSourceOptions"),

    tafsirThemeSelector: $("tafsirThemeSelector"),

    tafsirModal: $("tafsirModal"),
    closeTafsir: $("closeTafsir"),
    closeTafsirFooter: $("closeTafsirFooter"),

    tafsirVerseReference: $("tafsirVerseReference"),
    tafsirArabicVerse: $("tafsirArabicVerse"),

    tafsirSourceName: $("tafsirSourceName"),
    tafsirSourceLanguage: $("tafsirSourceLanguage"),

    tafsirLoading: $("tafsirLoading"),
    tafsirError: $("tafsirError"),
    tafsirErrorMessage: $("tafsirErrorMessage"),
    retryTafsir: $("retryTafsir"),

    tafsirText: $("tafsirText"),

    tafsirToast: $("tafsirToast")
};


/* =========================================================
   STORAGE HELPERS
========================================================= */

function readStorage(key, fallback) {
    try {
        const value = localStorage.getItem(key);
        return value === null ? fallback : value;
    } catch (error) {
        return fallback;
    }
}

function saveStorage(key, value) {
    try {
        localStorage.setItem(key, String(value));
    } catch (error) {
        console.warn("Unable to save preference:", key);
    }
}

function restorePreferences() {
    currentTranslationId =
        Number(readStorage(
            STORAGE.translation,
            DEFAULT_TRANSLATION_ID
        ));

    currentTafsirId =
        Number(readStorage(
            STORAGE.tafsir,
            DEFAULT_TAFSIR_ID
        ));

    currentTafsirLanguage =
        readStorage(
            STORAGE.tafsirLanguage,
            DEFAULT_TAFSIR_LANGUAGE
        );

    currentTheme =
        readStorage(STORAGE.theme, "sapphire");

    currentFontSize =
        Number(readStorage(STORAGE.fontSize, 16));

    if (!THEMES.includes(currentTheme)) {
        currentTheme = "sapphire";
    }

    if (
        !["arabic", "english"].includes(
            currentTafsirLanguage
        )
    ) {
        currentTafsirLanguage = "english";
    }

    currentFontSize = Math.min(
        22,
        Math.max(12, currentFontSize)
    );

    document.body.dataset.theme = currentTheme;

    updateThemeButtons();
    updateFontSize();
}


/* =========================================================
   API REQUESTS
========================================================= */

async function apiRequest(path) {
    const response = await fetch(API_BASE + path, {
        method: "GET",
        headers: {
            "Accept": "application/json"
        },
        cache: "no-store"
    });

    if (!response.ok) {
        throw new Error(
            `Request failed (${response.status})`
        );
    }

    const data = await response.json();

    if (
        data &&
        data.error
    ) {
        throw new Error(
            typeof data.error === "string"
                ? data.error
                : "The API returned an error."
        );
    }

    return data;
}


function extractArray(data, possibleKeys) {
    if (Array.isArray(data)) {
        return data;
    }

    for (const key of possibleKeys) {
        if (Array.isArray(data?.[key])) {
            return data[key];
        }
    }

    return [];
}


function getItemId(item) {
    return Number(
        item?.id ??
        item?.resource_id ??
        item?.translation_id ??
        0
    );
}


function getItemName(item) {
    return (
        item?.name ??
        item?.translated_name?.name ??
        item?.name_simple ??
        item?.title ??
        item?.resource_name ??
        "Unknown"
    );
}


function getLanguage(item) {
    const raw = [
        item?.language_name,
        item?.language,
        item?.language_code,
        item?.translated_name?.language_name
    ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

    if (
        raw.includes("arabic") ||
        raw.includes("ar")
    ) {
        return "arabic";
    }

    if (
        raw.includes("english") ||
        raw.includes("en")
    ) {
        return "english";
    }

    return "unknown";
}


/* =========================================================
   INITIAL DATA
========================================================= */

async function loadInitialData() {
    showReadingStatus("Connecting to Quran Foundation...");

    try {
        const results = await Promise.all([
            apiRequest("/api/chapters"),
            apiRequest("/api/translations"),
            apiRequest("/api/tafsirs")
        ]);

        chapters = extractArray(
            results[0],
            ["chapters", "data"]
        );

        translations = extractArray(
            results[1],
            ["translations", "data"]
        );

        tafsirCatalogue = extractArray(
            results[2],
            ["tafsirs", "data"]
        );

        if (!chapters.length) {
            throw new Error("No Surahs were returned.");
        }

        if (!translations.length) {
            throw new Error(
                "The translation catalogue is unavailable."
            );
        }

        if (!tafsirCatalogue.length) {
            throw new Error(
                "The Tafsir catalogue is unavailable."
            );
        }

        renderSurahOptions();
        renderTranslationOptions();

        restoreSelectedTafsir();

        renderTafsirOptions();

        await loadChapter(currentChapter);

    } catch (error) {
        console.error("Initial loading error:", error);

        showVerseError(
            error.message ||
            "Unable to connect to Quran Foundation."
        );
    }
}


/* =========================================================
   SURAH SELECTOR
========================================================= */

function renderSurahOptions() {
    elements.surahSelect.innerHTML = "";

    chapters.forEach(chapter => {
        const option = document.createElement("option");

        option.value = chapter.id;

        option.textContent =
            `${chapter.id}. ${chapter.name_simple}`;

        elements.surahSelect.appendChild(option);
    });

    const savedChapter = chapters.find(
        chapter => Number(chapter.id) === currentChapter
    );

    if (!savedChapter) {
        currentChapter = 1;
    }

    elements.surahSelect.value = currentChapter;
}


function updateSurahInformation(chapter) {
    elements.surahNumber.textContent =
        String(chapter.id).padStart(3, "0");

    elements.surahName.textContent =
        chapter.name_simple || "";

    elements.surahEnglishName.textContent =
        chapter.translated_name?.name ||
        chapter.name_simple ||
        "";

    elements.surahRevelation.textContent =
        chapter.revelation_place || "";

    elements.surahVerseCount.textContent =
        chapter.verses_count || "";

    elements.surahArabicName.textContent =
        chapter.name_arabic || "";
}


/* =========================================================
   TRANSLATION SELECTOR
========================================================= */

function renderTranslationOptions() {
    elements.translationSelect.innerHTML = "";

    translations.forEach(translation => {
        const option = document.createElement("option");

        option.value = getItemId(translation);

        const author =
            translation?.author_name ||
            translation?.translator_name ||
            "";

        option.textContent =
            author
                ? `${getItemName(translation)} (${author})`
                : getItemName(translation);

        elements.translationSelect.appendChild(option);
    });

    const available = translations.some(
        item => getItemId(item) === currentTranslationId
    );

    if (!available) {
        currentTranslationId = getItemId(
            translations[0]
        );
    }

    elements.translationSelect.value =
        currentTranslationId;
}


/* =========================================================
   TAFSIR CATALOGUE
========================================================= */

function normalizeName(value) {
    return String(value || "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9 ]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}


function getTafsirLanguage(item) {
    const language = getLanguage(item);

    if (language !== "unknown") {
        return language;
    }

    const id = getItemId(item);

    for (const work of CURATED_TAFSIRS) {
        if (work.ids.arabic === id) {
            return "arabic";
        }

        if (work.ids.english === id) {
            return "english";
        }
    }

    return "unknown";
}


function findCuratedWork(item) {
    const id = getItemId(item);

    const title = normalizeName(
        [
            item?.name,
            item?.translated_name?.name,
            item?.author_name,
            item?.title
        ]
            .filter(Boolean)
            .join(" ")
    );

    for (const work of CURATED_TAFSIRS) {
        if (
            Object.values(work.ids).includes(id)
        ) {
            return work;
        }

        const matches = work.aliases.some(alias => {
            const normalizedAlias =
                normalizeName(alias);

            return title.includes(normalizedAlias);
        });

        if (matches) {
            return work;
        }
    }

    return null;
}


function getAvailableTafsir(work, language) {
    const candidates = tafsirCatalogue.filter(item => {
        const matchedWork = findCuratedWork(item);

        return (
            matchedWork?.key === work.key &&
            getTafsirLanguage(item) === language
        );
    });

    if (!candidates.length) {
        return null;
    }

    const preferredId = work.ids[language];

    if (preferredId) {
        const exact = candidates.find(
            item => getItemId(item) === preferredId
        );

        if (exact) {
            return exact;
        }
    }

    return candidates[0];
}


function getSelectedTafsir() {
    const work = CURATED_TAFSIRS.find(
        item => item.key === currentTafsirKey
    );

    if (!work) {
        return null;
    }

    return getAvailableTafsir(
        work,
        currentTafsirLanguage
    );
}


function restoreSelectedTafsir() {
    const saved = tafsirCatalogue.find(
        item => getItemId(item) === currentTafsirId
    );

    if (saved) {
        const work = findCuratedWork(saved);

        if (work) {
            currentTafsirKey = work.key;
            currentTafsirLanguage =
                getTafsirLanguage(saved);
            return;
        }
    }

    const defaultWork = CURATED_TAFSIRS[0];

    currentTafsirKey = defaultWork.key;

    let selected = getAvailableTafsir(
        defaultWork,
        currentTafsirLanguage
    );

    if (!selected) {
        currentTafsirLanguage = "arabic";

        selected = getAvailableTafsir(
            defaultWork,
            "arabic"
        );
    }

    if (!selected) {
        selected = tafsirCatalogue.find(
            item => getItemId(item) === DEFAULT_TAFSIR_ID
        );
    }

    if (selected) {
        currentTafsirId = getItemId(selected);
    }
}


/* =========================================================
   TAFSIR SELECTOR DISPLAY
========================================================= */

function renderTafsirOptions() {
    const availableWorks = CURATED_TAFSIRS;

    elements.tafsirSourceOptions.innerHTML = "";

    let availableCount = 0;

    availableWorks.forEach(work => {
        const edition = getAvailableTafsir(
            work,
            currentTafsirLanguage
        );

        if (!edition) {
            const unavailable = document.createElement("div");

            unavailable.className = "tafsir-option";

            unavailable.innerHTML = `
                <span class="tafsir-option-number">
                    ${work.number}
                </span>

                <span class="tafsir-option-info">
                    <strong></strong>
                    <small>Edition not available in this language</small>
                </span>
            `;

            unavailable.querySelector("strong").textContent =
                currentTafsirLanguage === "arabic"
                    ? work.arabicName
                    : work.name;

            unavailable.style.opacity = "0.45";
            unavailable.style.cursor = "not-allowed";

            elements.tafsirSourceOptions.appendChild(
                unavailable
            );

            return;
        }

        availableCount++;

        const button = document.createElement("button");

        button.type = "button";
        button.className = "tafsir-option";

        const selected =
            work.key === currentTafsirKey &&
            getItemId(edition) === currentTafsirId;

        if (selected) {
            button.classList.add("selected");
        }

        const title =
            currentTafsirLanguage === "arabic"
                ? work.arabicName
                : work.name;

        const author =
            edition.author_name ||
            edition.translated_name?.name ||
            getItemName(edition);

        button.innerHTML = `
            <span class="tafsir-option-number">
                ${work.number}
            </span>

            <span class="tafsir-option-info">
                <strong></strong>
                <small></small>
            </span>

            <span class="tafsir-option-check">✓</span>
        `;

        const info = button.querySelector(
            ".tafsir-option-info"
        );

        const strong = info.querySelector("strong");
        const small = info.querySelector("small");

        strong.textContent = title;
        small.textContent =
            currentTafsirLanguage === "arabic"
                ? "اللغة العربية"
                : "English edition";

        if (currentTafsirLanguage === "arabic") {
            info.dir = "rtl";
        }

        button.addEventListener("click", () => {
            selectTafsir(work, edition);
        });

        elements.tafsirSourceOptions.appendChild(button);
    });

    if (!availableCount) {
        const message = document.createElement("p");

        message.className = "source-loading";
        message.textContent =
            "No selected Tafsir editions are available in this language.";

        elements.tafsirSourceOptions.appendChild(message);
    }

    updateLanguageTabs();
    updateSelectedTafsirDisplay();
}


function updateLanguageTabs() {
    const english =
        currentTafsirLanguage === "english";

    elements.tafsirLanguageEnglish.classList.toggle(
        "active",
        english
    );

    elements.tafsirLanguageArabic.classList.toggle(
        "active",
        !english
    );

    elements.tafsirLanguageEnglish.setAttribute(
        "aria-selected",
        String(english)
    );

    elements.tafsirLanguageArabic.setAttribute(
        "aria-selected",
        String(!english)
    );
}


function updateSelectedTafsirDisplay() {
    const work = CURATED_TAFSIRS.find(
        item => item.key === currentTafsirKey
    );

    const edition = getSelectedTafsir();

    if (!work || !edition) {
        elements.selectedTafsirName.textContent =
            "Choose an available Tafsir";

        elements.selectedTafsirLanguage.textContent =
            "No edition selected";

        return;
    }

    elements.selectedTafsirName.textContent =
        currentTafsirLanguage === "arabic"
            ? work.arabicName
            : work.name;

    elements.selectedTafsirLanguage.textContent =
        currentTafsirLanguage === "arabic"
            ? "العربية"
            : "English";
}


function selectTafsir(work, edition) {
    currentTafsirKey = work.key;
    currentTafsirId = getItemId(edition);

    saveStorage(STORAGE.tafsir, currentTafsirId);

    saveStorage(
        STORAGE.tafsirLanguage,
        currentTafsirLanguage
    );

    renderTafsirOptions();

    closeTafsirPicker();

    showToast(
        currentTafsirLanguage === "arabic"
            ? "تم اختيار التفسير"
            : "Tafsir selected"
    );
}


function changeTafsirLanguage(language) {
    if (!["arabic", "english"].includes(language)) {
        return;
    }

    currentTafsirLanguage = language;

    saveStorage(
        STORAGE.tafsirLanguage,
        language
    );

    const work = CURATED_TAFSIRS.find(
        item => item.key === currentTafsirKey
    );

    const edition = work
        ? getAvailableTafsir(work, language)
        : null;

    if (edition) {
        currentTafsirId = getItemId(edition);
        saveStorage(STORAGE.tafsir, currentTafsirId);
    }

    renderTafsirOptions();
}


/* =========================================================
   PICKER OPEN AND CLOSE
========================================================= */

function openTafsirPicker() {
    elements.tafsirPicker.hidden = false;

    elements.tafsirSourceSelector.setAttribute(
        "aria-expanded",
        "true"
    );

    renderTafsirOptions();
}


function closeTafsirPicker() {
    elements.tafsirPicker.hidden = true;

    elements.tafsirSourceSelector.setAttribute(
        "aria-expanded",
        "false"
    );
}


/* =========================================================
   LOAD SURAH VERSES
========================================================= */

async function loadChapter(chapterNumber) {
    if (isLoadingVerses) {
        return;
    }

    const chapter = chapters.find(
        item => Number(item.id) === Number(chapterNumber)
    );

    if (!chapter) {
        return;
    }

    currentChapter = Number(chapterNumber);

    elements.surahSelect.value = currentChapter;

    updateSurahInformation(chapter);

    elements.verseSearch.value = "";

    isLoadingVerses = true;

    showVerseLoading();

    try {
        const query = new URLSearchParams({
            chapter_number: currentChapter,
            translation_id: currentTranslationId
        });

        const data = await apiRequest(
            `/api/verses/by_chapter?${query.toString()}`
        );

        verses = extractArray(
            data,
            ["verses", "data"]
        );

        if (!verses.length) {
            throw new Error(
                "No verses were returned for this Surah."
            );
        }

        renderVerses(verses);

        showReadingStatus(
            `${verses.length} verses loaded`
        );

        updateNavigationButtons();

    } catch (error) {
        console.error("Verse loading error:", error);

        showVerseError(
            error.message ||
            "Unable to load verses."
        );

    } finally {
        isLoadingVerses = false;
    }
}


/* =========================================================
   VERSE DATA HELPERS
========================================================= */

function getVerseKey(verse) {
    return (
        verse?.verse_key ||
        verse?.key ||
        `${currentChapter}:${verse?.verse_number || ""}`
    );
}


function getVerseNumber(verse) {
    return (
        verse?.verse_number ||
        Number(String(getVerseKey(verse)).split(":")[1]) ||
        ""
    );
}


function getArabicText(verse) {
    return (
        verse?.text_uthmani ||
        verse?.text_arabic ||
        verse?.text ||
        ""
    );
}


function getTranslationText(verse) {
    const list = verse?.translations || [];

    const selected = list.find(item => {
        return (
            Number(item.resource_id || item.id) ===
            Number(currentTranslationId)
        );
    });

    if (selected?.text) {
        return selected.text;
    }

    if (selected?.text_clean) {
        return selected.text_clean;
    }

    if (verse?.translation?.text) {
        return verse.translation.text;
    }

    if (typeof verse?.translation === "string") {
        return verse.translation;
    }

    return "Translation unavailable for this verse.";
}


/* =========================================================
   SAFE TEXT DISPLAY
========================================================= */

function cleanHTML(html) {
    const template = document.createElement("template");

    template.innerHTML = String(html || "");

    const allowedTags = [
        "P",
        "BR",
        "B",
        "STRONG",
        "I",
        "EM",
        "U",
        "SUB",
        "SUP",
        "UL",
        "OL",
        "LI",
        "BLOCKQUOTE"
    ];

    function cleanNode(node) {
        [...node.childNodes].forEach(child => {
            if (child.nodeType === Node.ELEMENT_NODE) {
                if (!allowedTags.includes(child.tagName)) {
                    child.replaceWith(
                        document.createTextNode(
                            child.textContent || ""
                        )
                    );
                    return;
                }

                [...child.attributes].forEach(attribute => {
                    child.removeAttribute(attribute.name);
                });

                cleanNode(child);

            } else if (
                child.nodeType !== Node.TEXT_NODE
            ) {
                child.remove();
            }
        });
    }

    cleanNode(template.content);

    return template.innerHTML;
}


function plainText(html) {
    const temporary = document.createElement("div");

    temporary.innerHTML = cleanHTML(html);

    return temporary.textContent || "";
}


/* =========================================================
   RENDER VERSES
========================================================= */

function renderVerses(list) {
    elements.versesList.innerHTML = "";

    elements.versesEmpty.hidden = list.length !== 0;

    if (!list.length) {
        return;
    }

    const fragment = document.createDocumentFragment();

    list.forEach(verse => {
        const key = getVerseKey(verse);
        const number = getVerseNumber(verse);

        const card = document.createElement("article");

        card.className = "verse-card";
        card.dataset.verseKey = key;

        card.innerHTML = `
            <div class="verse-top">

                <span class="verse-reference"></span>

                <div class="verse-actions">

                    <button
                        type="button"
                        class="copy-verse-button"
                    >
                        Copy
                    </button>

                    <button
                        type="button"
                        class="tafsir-button"
                    >
                        Tafsir
                    </button>

                </div>

            </div>

            <div class="verse-arabic" dir="rtl" lang="ar"></div>

            <div class="verse-translation"></div>

            <div class="verse-explanation-action">

                <span class="verse-explanation-reference"></span>

                <button
                    type="button"
                    class="read-explanation-button"
                >
                    Read explanation
                </button>

            </div>
        `;

        card.querySelector(".verse-reference").textContent =
            key;

        card.querySelector(".verse-arabic").textContent =
            getArabicText(verse);

        card.querySelector(".verse-translation").textContent =
            plainText(getTranslationText(verse));

        card.querySelector(
            ".verse-explanation-reference"
        ).textContent = key;

        const copyButton = card.querySelector(
            ".copy-verse-button"
        );

        const tafsirButton = card.querySelector(
            ".tafsir-button"
        );

        const explanationButton = card.querySelector(
            ".read-explanation-button"
        );

        copyButton.addEventListener("click", () => {
            copyVerse(verse);
        });

        tafsirButton.addEventListener("click", () => {
            openTafsirForVerse(verse);
        });

        explanationButton.addEventListener(
            "click",
            () => {
                openTafsirForVerse(verse);
            }
        );

        fragment.appendChild(card);
    });

    elements.versesList.appendChild(fragment);
}


/* =========================================================
   COPY VERSE
========================================================= */

async function copyVerse(verse) {
    const text = [
        getArabicText(verse),
        plainText(getTranslationText(verse)),
        getVerseKey(verse)
    ].filter(Boolean).join("\n\n");

    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
        } else {
            const textarea =
                document.createElement("textarea");

            textarea.value = text;

            document.body.appendChild(textarea);

            textarea.select();

            document.execCommand("copy");

            textarea.remove();
        }

        showToast("Verse copied");

    } catch (error) {
        console.error("Copy error:", error);
        showToast("Unable to copy verse");
    }
}


/* =========================================================
   VERSE SEARCH
========================================================= */

function searchVerses() {
    const query = elements.verseSearch.value
        .trim()
        .toLowerCase();

    if (!query) {
        renderVerses(verses);
        return;
    }

    const filtered = verses.filter(verse => {
        const key = getVerseKey(verse).toLowerCase();

        const arabic = getArabicText(verse);

        const translation = plainText(
            getTranslationText(verse)
        ).toLowerCase();

        return (
            key.includes(query) ||
            arabic.includes(query) ||
            translation.includes(query)
        );
    });

    renderVerses(filtered);

    showReadingStatus(
        `${filtered.length} matching verses`
    );
}


/* =========================================================
   TAFSIR MODAL
========================================================= */

function openTafsirForVerse(verse) {
    const selected = getSelectedTafsir();

    if (!selected) {
        showToast(
            "This Tafsir edition is unavailable in the selected language."
        );

        openTafsirPicker();

        return;
    }

    currentTafsirVerse = verse;

    elements.tafsirVerseReference.textContent =
        getVerseKey(verse);

    elements.tafsirArabicVerse.textContent =
        getArabicText(verse);

    elements.tafsirArabicVerse.dir = "rtl";

    elements.tafsirSourceName.textContent =
        getItemName(selected);

    elements.tafsirSourceLanguage.textContent =
        currentTafsirLanguage === "arabic"
            ? "Arabic edition"
            : "English edition";

    elements.tafsirModal.hidden = false;

    document.body.style.overflow = "hidden";

    loadTafsirExplanation(verse, selected);
}


async function loadTafsirExplanation(verse, selected) {
    if (isLoadingTafsir) {
        return;
    }

    isLoadingTafsir = true;

    elements.tafsirLoading.hidden = false;
    elements.tafsirError.hidden = true;

    elements.tafsirText.innerHTML = "";

    const request = {
        ayahKey: getVerseKey(verse),
        tafsirId: getItemId(selected)
    };

    lastTafsirRequest = request;

    try {
        const query = new URLSearchParams({
            ayah_key: request.ayahKey,
            tafsir_id: request.tafsirId
        });

        const data = await apiRequest(
            `/api/tafsirs/by_ayah?${query.toString()}`
        );

        /*
           Prevent an older response from replacing
           the explanation currently being viewed.
        */

        if (
            currentTafsirVerse !== verse ||
            lastTafsirRequest !== request
        ) {
            return;
        }

        const result =
            data?.tafsir ||
            data?.data?.tafsir ||
            data?.data ||
            data;

        const explanation =
            result?.text ||
            result?.tafsir_text ||
            result?.content ||
            "";

        if (!explanation) {
            throw new Error(
                "No explanation was returned for this verse."
            );
        }

        elements.tafsirText.innerHTML =
            cleanHTML(explanation);

        elements.tafsirText.dir =
            currentTafsirLanguage === "arabic"
                ? "rtl"
                : "ltr";

        elements.tafsirLoading.hidden = true;

    } catch (error) {
        console.error("Tafsir loading error:", error);

        elements.tafsirLoading.hidden = true;
        elements.tafsirError.hidden = false;

        elements.tafsirErrorMessage.textContent =
            error.message ||
            "Unable to load the Tafsir explanation.";

    } finally {
        isLoadingTafsir = false;
    }
}


function closeTafsirModal() {
    elements.tafsirModal.hidden = true;

    document.body.style.overflow = "";

    currentTafsirVerse = null;
    lastTafsirRequest = null;
}


/* =========================================================
   THEME CONTROLS
========================================================= */

function updateThemeButtons() {
    document.querySelectorAll(
        ".theme-option"
    ).forEach(button => {
        const active =
            button.dataset.theme === currentTheme;

        button.classList.toggle("active", active);
        button.setAttribute(
            "aria-pressed",
            String(active)
        );
    });
}


function changeTheme(theme) {
    if (!THEMES.includes(theme)) {
        return;
    }

    currentTheme = theme;

    document.body.dataset.theme = theme;

    saveStorage(STORAGE.theme, theme);

    updateThemeButtons();
}


/* =========================================================
   FONT CONTROLS
========================================================= */

function updateFontSize() {
    document.documentElement.style.setProperty(
        "--arabic-size",
        `${currentFontSize + 11}px`
    );

    document.documentElement.style.setProperty(
        "--translation-size",
        `${currentFontSize}px`
    );

    saveStorage(
        STORAGE.fontSize,
        currentFontSize
    );
}


function changeFontSize(amount) {
    currentFontSize = Math.min(
        22,
        Math.max(12, currentFontSize + amount)
    );

    updateFontSize();
}


/* =========================================================
   SURAH NAVIGATION
========================================================= */

function updateNavigationButtons() {
    elements.previousSurah.disabled =
        currentChapter <= 1;

    elements.nextSurah.disabled =
        currentChapter >= chapters.length;
}


function goToPreviousSurah() {
    if (currentChapter > 1) {
        loadChapter(currentChapter - 1);
    }
}


function goToNextSurah() {
    if (currentChapter < chapters.length) {
        loadChapter(currentChapter + 1);
    }
}


/* =========================================================
   LOADING AND ERROR STATES
========================================================= */

function showVerseLoading() {
    elements.versesLoading.hidden = false;
    elements.versesError.hidden = true;
    elements.versesEmpty.hidden = true;

    elements.versesContainer.hidden = true;

    elements.versesList.innerHTML = "";

    showReadingStatus("Loading verses...");
}


function showVerseError(message) {
    elements.versesLoading.hidden = true;
    elements.versesError.hidden = false;

    elements.versesContainer.hidden = true;

    elements.versesErrorMessage.textContent =
        message;

    showReadingStatus("Unable to load verses");
}


function showReadingStatus(message) {
    elements.readingStatusText.textContent =
        message;
}


/* =========================================================
   TOAST
========================================================= */

let toastTimeout = null;

function showToast(message) {
    elements.tafsirToast.textContent = message;

    elements.tafsirToast.classList.add("show");

    clearTimeout(toastTimeout);

    toastTimeout = setTimeout(() => {
        elements.tafsirToast.classList.remove("show");
    }, 2300);
}


/* =========================================================
   EVENT LISTENERS
========================================================= */

function setupEvents() {

    elements.surahSelect.addEventListener(
        "change",
        event => {
            loadChapter(Number(event.target.value));
        }
    );


    elements.translationSelect.addEventListener(
        "change",
        event => {
            currentTranslationId =
                Number(event.target.value);

            saveStorage(
                STORAGE.translation,
                currentTranslationId
            );

            loadChapter(currentChapter);
        }
    );


    elements.verseSearch.addEventListener(
        "input",
        searchVerses
    );


    elements.clearSearch.addEventListener(
        "click",
        () => {
            elements.verseSearch.value = "";
            renderVerses(verses);
            showReadingStatus(
                `${verses.length} verses loaded`
            );
        }
    );


    elements.fontDecrease.addEventListener(
        "click",
        () => changeFontSize(-1)
    );


    elements.fontIncrease.addEventListener(
        "click",
        () => changeFontSize(1)
    );


    elements.previousSurah.addEventListener(
        "click",
        goToPreviousSurah
    );


    elements.nextSurah.addEventListener(
        "click",
        goToNextSurah
    );


    elements.tafsirSourceSelector.addEventListener(
        "click",
        () => {
            if (elements.tafsirPicker.hidden) {
                openTafsirPicker();
            } else {
                closeTafsirPicker();
            }
        }
    );


    elements.closeTafsirPicker.addEventListener(
        "click",
        closeTafsirPicker
    );


    elements.tafsirLanguageEnglish.addEventListener(
        "click",
        () => changeTafsirLanguage("english")
    );


    elements.tafsirLanguageArabic.addEventListener(
        "click",
        () => changeTafsirLanguage("arabic")
    );


    elements.tafsirThemeSelector.addEventListener(
        "click",
        event => {
            const button = event.target.closest(
                ".theme-option"
            );

            if (!button) {
                return;
            }

            changeTheme(button.dataset.theme);
        }
    );


    elements.closeTafsir.addEventListener(
        "click",
        closeTafsirModal
    );


    elements.closeTafsirFooter.addEventListener(
        "click",
        closeTafsirModal
    );


    elements.tafsirModal.addEventListener(
        "click",
        event => {
            if (event.target === elements.tafsirModal) {
                closeTafsirModal();
            }
        }
    );


    elements.retryVerses.addEventListener(
        "click",
        () => loadChapter(currentChapter)
    );


    elements.retryTafsir.addEventListener(
        "click",
        () => {
            if (!currentTafsirVerse) {
                return;
            }

            const selected = getSelectedTafsir();

            if (selected) {
                loadTafsirExplanation(
                    currentTafsirVerse,
                    selected
                );
            }
        }
    );


    document.addEventListener(
        "keydown",
        event => {
            if (event.key === "Escape") {
                if (!elements.tafsirModal.hidden) {
                    closeTafsirModal();
                } else if (!elements.tafsirPicker.hidden) {
                    closeTafsirPicker();
                }
            }
        }
    );

}


/* =========================================================
   INITIALIZE
========================================================= */

document.addEventListener("DOMContentLoaded", () => {

    restorePreferences();

    setupEvents();

    loadInitialData();

});
