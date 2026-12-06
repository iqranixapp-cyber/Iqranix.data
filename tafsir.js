/* =========================================================
   IQRANIX — TRANSLATION & TAFSIR
   File: tafsir.js
   Backend: IQRANIX Quran Cloudflare Worker
========================================================= */

const API_BASE = "https://iqranix-quran.athmanbilal16.workers.dev/api";

/*
  Curated Tafsir editions.

  Only IDs already identified in your API catalogue are included.
  Some works have a confirmed Arabic edition, some a confirmed
  English edition, and Ibn Kathir has both.

  The picker will NEVER display the full API catalogue.
*/
const CURATED_TAFSIRS = [
    {
        work: "Tafsir Ibn Kathir",
        editions: {
            english: {
                id: 169,
                name: "Tafsir Ibn Kathir (Abridged)",
                language: "English"
            },
            arabic: {
                id: 14,
                name: "Tafsir Ibn Kathir",
                language: "Arabic"
            }
        }
    },
    {
        work: "Tafsir al-Tabari",
        editions: {
            arabic: {
                id: 15,
                name: "Tafsir al-Tabari",
                language: "Arabic"
            }
        }
    },
    {
        work: "Tafsir al-Qurtubi",
        editions: {
            arabic: {
                id: 90,
                name: "Tafsir al-Qurtubi",
                language: "Arabic"
            }
        }
    },
    {
        work: "Tafsir al-Muyassar",
        editions: {
            arabic: {
                id: 16,
                name: "Tafsir al-Muyassar",
                language: "Arabic"
            }
        }
    },
    {
        work: "Tafsir al-Sa'di",
        editions: {
            arabic: {
                id: 91,
                name: "Tafsir al-Sa'di",
                language: "Arabic"
            }
        }
    },
    {
        work: "Ma'arif al-Qur'an",
        editions: {
            english: {
                id: 168,
                name: "Ma'arif al-Qur'an",
                language: "English"
            }
        }
    }
];

/* =========================================================
   STATE
========================================================= */

let chapters = [];
let translations = [];
let currentVerses = [];
let currentSurah = 1;

let selectedTranslation = null;
let selectedTafsir = CURATED_TAFSIRS[0].editions.english;
let selectedTafsirLanguage = "english";

let currentTafsirVerse = null;
let currentFontSize = 18;

let searchTerm = "";
let isLoadingVerses = false;

/* =========================================================
   ELEMENT HELPERS
========================================================= */

const $ = (id) => document.getElementById(id);

function show(element) {
    if (element) element.hidden = false;
}

function hide(element) {
    if (element) element.hidden = true;
}

function setText(id, value) {
    const element = $(id);
    if (element) element.textContent = value ?? "";
}

function setHTML(id, value) {
    const element = $(id);
    if (element) element.innerHTML = value ?? "";
}

function escapeHTML(value = "") {
    return String(value).replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[character]);
}

function getArray(data, possibleKeys = []) {
    if (Array.isArray(data)) return data;

    for (const key of possibleKeys) {
        if (Array.isArray(data?.[key])) return data[key];
    }

    if (Array.isArray(data?.data)) return data.data;

    return [];
}

async function apiRequest(path) {
    const response = await fetch(`${API_BASE}${path}`, {
        method: "GET",
        headers: {
            "Accept": "application/json"
        }
    });

    if (!response.ok) {
        throw new Error(`Request failed (${response.status})`);
    }

    return response.json();
}

/* =========================================================
   TOAST
========================================================= */

let toastTimer;

function showToast(message) {
    const toast = $("tafsirToast");
    if (!toast) return;

    toast.textContent = message;
    toast.classList.add("show");

    clearTimeout(toastTimer);

    toastTimer = setTimeout(() => {
        toast.classList.remove("show");
    }, 2800);
}

/* =========================================================
   INITIAL STARTUP
========================================================= */

document.addEventListener("DOMContentLoaded", initialiseTafsirPage);

async function initialiseTafsirPage() {
    setupEventListeners();
    setupThemes();
    setupTafsirPicker();

    renderTafsirOptions();

    updateSelectedTafsir();
    applyFontSize();

    try {
        await loadChapters();
        await loadTranslations();

        await loadSurah(1);
    } catch (error) {
        console.error("IQRANIX Tafsir startup error:", error);
        showToast("Unable to load the Quran data. Please try again.");
    }
}

/* =========================================================
   CHAPTERS / SURAHS
========================================================= */

async function loadChapters() {
    const data = await apiRequest("/chapters");

    chapters = getArray(data, ["chapters"]);

    if (!chapters.length) {
        throw new Error("No surahs were returned by the API.");
    }

    populateSurahSelector();
}

function populateSurahSelector() {
    const selector = $("surahSelect");
    if (!selector) return;

    selector.innerHTML = "";

    chapters.forEach(chapter => {
        const option = document.createElement("option");

        option.value = chapter.id ?? chapter.chapter_number;
        option.textContent =
            `${chapter.id ?? chapter.chapter_number}. ${chapter.name_simple ?? chapter.name ?? "Surah"}`;

        selector.appendChild(option);
    });

    selector.value = String(currentSurah);
}

/* =========================================================
   TRANSLATIONS
========================================================= */

async function loadTranslations() {
    try {
        const data = await apiRequest("/translations");

        translations = getArray(data, ["translations"]);

        populateTranslationSelector();
    } catch (error) {
        console.warn("Translation catalogue could not load:", error);

        const selector = $("translationSelect");
        if (selector) {
            selector.innerHTML = '<option value="">Translation unavailable</option>';
        }
    }
}

function populateTranslationSelector() {
    const selector = $("translationSelect");
    if (!selector) return;

    selector.innerHTML = "";

    translations.forEach(translation => {
        const option = document.createElement("option");

        const id = translation.id ?? translation.resource_id;
        const name =
            translation.name ??
            translation.translated_name?.name ??
            translation.author_name ??
            "Translation";

        option.value = id;
        option.textContent = name;

        selector.appendChild(option);
    });

    if (translations.length) {
        selectedTranslation =
            translations[0].id ?? translations[0].resource_id;

        selector.value = String(selectedTranslation);
    }
}

/* =========================================================
   LOAD A SURAH
========================================================= */

async function loadSurah(surahNumber) {
    const number = Number(surahNumber);

    if (!Number.isInteger(number) || number < 1 || number > 114) {
        return;
    }

    currentSurah = number;
    searchTerm = "";

    const searchInput = $("verseSearch");
    if (searchInput) searchInput.value = "";

    const selector = $("surahSelect");
    if (selector) selector.value = String(number);

    updateSurahInformation();
    updateNavigation();

    await fetchVerses();
}

async function fetchVerses() {
    if (isLoadingVerses) return;

    isLoadingVerses = true;

    show($("versesLoading"));
    hide($("versesError"));
    hide($("versesEmpty"));

    setHTML("versesList", "");

    if ($("readingStatusText")) {
        setText("readingStatusText", "Loading verses...");
    }

    try {
        const translationQuery = selectedTranslation
            ? `&translation_id=${encodeURIComponent(selectedTranslation)}`
            : "";

        const data = await apiRequest(
            `/verses/by_chapter?chapter_number=${currentSurah}${translationQuery}`
        );

        currentVerses = getArray(data, ["verses"]);

        if (!currentVerses.length) {
            hide($("versesLoading"));
            show($("versesEmpty"));
            setText("readingStatusText", "No verses were returned.");
            return;
        }

        renderVerses();

        setText(
            "readingStatusText",
            `${currentVerses.length} verses`
        );

    } catch (error) {
        console.error("Verse loading error:", error);

        setText(
            "versesErrorMessage",
            "We couldn't load this surah. Check your connection and try again."
        );

        show($("versesError"));
        setText("readingStatusText", "Unable to load verses.");

    } finally {
        hide($("versesLoading"));
        isLoadingVerses = false;
    }
}

/* =========================================================
   SURAH INFORMATION
========================================================= */

function updateSurahInformation() {
    const chapter = chapters.find(item =>
        Number(item.id ?? item.chapter_number) === currentSurah
    );

    if (!chapter) return;

    setText("surahNumber", currentSurah);
    setText("surahName", chapter.name_simple ?? chapter.name ?? "");
    setText("surahEnglishName", chapter.translated_name?.name ?? "");
    setText("surahArabicName", chapter.name_arabic ?? "");
    setText(
        "surahRevelation",
        chapter.revelation_place
            ? `${capitalise(chapter.revelation_place)} revelation`
            : ""
    );
    setText(
        "surahVerseCount",
        `${chapter.verses_count ?? ""} verses`
    );
}

function capitalise(value = "") {
    return String(value).charAt(0).toUpperCase() +
        String(value).slice(1);
}

/* =========================================================
   RENDER VERSES
========================================================= */

function renderVerses() {
    const container = $("versesList");
    if (!container) return;

    container.innerHTML = "";

    const filteredVerses = currentVerses.filter(verse => {
        if (!searchTerm) return true;

        const reference = verse.verse_key ?? "";
        const arabic = verse.text_uthmani ?? verse.text ?? "";
        const translation = getVerseTranslation(verse);

        const searchableText =
            `${reference} ${arabic} ${translation}`.toLowerCase();

        return searchableText.includes(searchTerm.toLowerCase());
    });

    if (!filteredVerses.length) {
        show($("versesEmpty"));
        setText("readingStatusText", "No matching verses.");
        return;
    }

    hide($("versesEmpty"));

    filteredVerses.forEach(verse => {
        const verseCard = document.createElement("article");
        verseCard.className = "verse-card";

        const verseKey =
            verse.verse_key ??
            `${currentSurah}:${verse.verse_number ?? ""}`;

        const arabicText =
            verse.text_uthmani ??
            verse.text ??
            "";

        const translationText = getVerseTranslation(verse);

        const translationHTML = translationText
            ? `<p class="verse-translation">${escapeHTML(translationText)}</p>`
            : `<p class="verse-translation unavailable">Translation not included in this response.</p>`;

        verseCard.innerHTML = `
            <div class="verse-card-top">
                <span class="verse-reference">${escapeHTML(verseKey)}</span>
                <button
                    type="button"
                    class="open-tafsir-button"
                    aria-label="Read Tafsir for verse ${escapeHTML(verseKey)}"
                >
                    Read Tafsir
                </button>
            </div>

            <p class="verse-arabic" dir="rtl" lang="ar">
                ${escapeHTML(arabicText)}
            </p>

            ${translationHTML}
        `;

        const tafsirButton = verseCard.querySelector(".open-tafsir-button");

        tafsirButton.addEventListener("click", () => {
            openTafsir(verse, verseKey, arabicText);
        });

        container.appendChild(verseCard);
    });

    setText(
        "readingStatusText",
        `${filteredVerses.length} of ${currentVerses.length} verses`
    );
}

function getVerseTranslation(verse) {
    const verseTranslations =
        verse.translations ??
        verse.translation ??
        [];

    if (typeof verseTranslations === "string") {
        return verseTranslations;
    }

    if (Array.isArray(verseTranslations)) {
        if (!verseTranslations.length) return "";

        const matching = verseTranslations.find(item =>
            String(item.resource_id ?? item.id) ===
            String(selectedTranslation)
        );

        const chosen = matching ?? verseTranslations[0];

        return stripHTML(
            chosen.text ??
            chosen.translation ??
            ""
        );
    }

    if (verseTranslations && typeof verseTranslations === "object") {
        return stripHTML(
            verseTranslations.text ??
            verseTranslations.translation ??
            ""
        );
    }

    return stripHTML(
        verse.translation_text ??
        verse.translated_text ??
        ""
    );
}

function stripHTML(value = "") {
    const temporary = document.createElement("div");
    temporary.innerHTML = String(value);
    return temporary.textContent || temporary.innerText || "";
}

/* =========================================================
   TAFSIR PICKER
========================================================= */

function setupTafsirPicker() {
    $("tafsirSourceSelector")?.addEventListener("click", () => {
        const picker = $("tafsirPicker");

        if (picker) {
            picker.hidden = !picker.hidden;
        }
    });

    $("closeTafsirPicker")?.addEventListener("click", () => {
        hide($("tafsirPicker"));
    });

    $("tafsirLanguageEnglish")?.addEventListener("click", () => {
        changeTafsirLanguage("english");
    });

    $("tafsirLanguageArabic")?.addEventListener("click", () => {
        changeTafsirLanguage("arabic");
    });

    document.addEventListener("click", event => {
        const picker = $("tafsirPicker");
        const selector = $("tafsirSourceSelector");

        if (!picker || picker.hidden) return;

        if (
            !picker.contains(event.target) &&
            !selector?.contains(event.target)
        ) {
            hide(picker);
        }
    });
}

function changeTafsirLanguage(language) {
    selectedTafsirLanguage = language;

    $("tafsirLanguageEnglish")?.classList.toggle(
        "active",
        language === "english"
    );

    $("tafsirLanguageArabic")?.classList.toggle(
        "active",
        language === "arabic"
    );

    renderTafsirOptions();
}

function renderTafsirOptions() {
    const container = $("tafsirSourceOptions");
    if (!container) return;

    container.innerHTML = "";

    const availableEditions = CURATED_TAFSIRS
        .filter(item => item.editions[selectedTafsirLanguage])
        .map(item => ({
            work: item.work,
            edition: item.editions[selectedTafsirLanguage]
        }));

    if (!availableEditions.length) {
        container.innerHTML = `
            <p class="tafsir-no-options">
                No editions are currently available in this language.
            </p>
        `;
        return;
    }

    availableEditions.forEach((item, index) => {
        const edition = item.edition;

        const option = document.createElement("button");
        option.type = "button";
        option.className = "tafsir-option";

        const isSelected =
            Number(selectedTafsir?.id) === Number(edition.id);

        if (isSelected) option.classList.add("selected");

        option.innerHTML = `
            <span class="tafsir-option-number">${index + 1}</span>

            <span class="tafsir-option-info">
                <strong>${escapeHTML(item.work)}</strong>
                <small>${escapeHTML(edition.name)}</small>
            </span>

            <span class="tafsir-option-check">
                ${isSelected ? "✓" : ""}
            </span>
        `;

        option.addEventListener("click", () => {
            selectedTafsir = edition;
            selectedTafsirLanguage = selectedTafsirLanguage;

            updateSelectedTafsir();
            renderTafsirOptions();
            hide($("tafsirPicker"));

            showToast(`${edition.name} selected`);
        });

        container.appendChild(option);
    });

    $("tafsirLanguageEnglish")?.classList.toggle(
        "active",
        selectedTafsirLanguage === "english"
    );

    $("tafsirLanguageArabic")?.classList.toggle(
        "active",
        selectedTafsirLanguage === "arabic"
    );
}

function updateSelectedTafsir() {
    if (!selectedTafsir) return;

    setText("selectedTafsirName", selectedTafsir.name);
    setText("selectedTafsirLanguage", selectedTafsir.language);
}

/* =========================================================
   OPEN AND LOAD TAFSIR
========================================================= */

async function openTafsir(verse, verseKey, arabicText) {
    currentTafsirVerse = {
        verse,
        verseKey,
        arabicText
    };

    setText("tafsirVerseReference", verseKey);
    setText("tafsirArabicVerse", arabicText);
    setText("tafsirSourceName", selectedTafsir?.name ?? "");
    setText("tafsirSourceLanguage", selectedTafsir?.language ?? "");

    setHTML("tafsirText", "");
    hide($("tafsirError"));
    show($("tafsirLoading"));
    show($("tafsirModal"));

    await fetchTafsir();
}

async function fetchTafsir() {
    if (!currentTafsirVerse || !selectedTafsir) return;

    show($("tafsirLoading"));
    hide($("tafsirError"));
    setHTML("tafsirText", "");

    try {
        const ayahKey = currentTafsirVerse.verseKey;

        const data = await apiRequest(
            `/tafsirs/by_ayah?ayah_key=${encodeURIComponent(ayahKey)}&tafsir_id=${encodeURIComponent(selectedTafsir.id)}`
        );

        const tafsir = data.tafsir ?? data.data?.tafsir ?? data;

        const tafsirContent =
            tafsir.text ??
            tafsir.content ??
            tafsir.tafsir ??
            "";

        if (!tafsirContent) {
            throw new Error("No Tafsir text was returned.");
        }

        /*
          The API may return formatted HTML.
          We retain basic paragraph and emphasis formatting,
          while removing script elements and inline event handlers.
        */
        setHTML("tafsirText", sanitiseTafsirHTML(tafsirContent));

        setText("tafsirSourceName", selectedTafsir.name);
        setText("tafsirSourceLanguage", selectedTafsir.language);

    } catch (error) {
        console.error("Tafsir request error:", error);

        setText(
            "tafsirErrorMessage",
            "This Tafsir could not be loaded. Please try again."
        );

        show($("tafsirError"));

    } finally {
        hide($("tafsirLoading"));
    }
}

function sanitiseTafsirHTML(html) {
    const template = document.createElement("template");
    template.innerHTML = String(html);

    template.content.querySelectorAll(
        "script, iframe, object, embed, form, style"
    ).forEach(element => element.remove());

    template.content.querySelectorAll("*").forEach(element => {
        [...element.attributes].forEach(attribute => {
            const name = attribute.name.toLowerCase();
            const value = attribute.value.trim().toLowerCase();

            if (
                name.startsWith("on") ||
                name === "style" ||
                (name === "href" && value.startsWith("javascript:")) ||
                (name === "src" && value.startsWith("javascript:"))
            ) {
                element.removeAttribute(attribute.name);
            }
        });
    });

    return template.innerHTML;
}

/* =========================================================
   MODAL CONTROLS
========================================================= */

function closeTafsirModal() {
    hide($("tafsirModal"));
}

$("closeTafsir")?.addEventListener("click", closeTafsirModal);
$("closeTafsirFooter")?.addEventListener("click", closeTafsirModal);

$("tafsirModal")?.addEventListener("click", event => {
    if (event.target === $("tafsirModal")) {
        closeTafsirModal();
    }
});

$("retryTafsir")?.addEventListener("click", fetchTafsir);

/* =========================================================
   THEME SELECTOR
========================================================= */

function setupThemes() {
    const themeButtons = document.querySelectorAll(
        "#tafsirThemeSelector [data-theme]"
    );

    const savedTheme = localStorage.getItem("iqranix-tafsir-theme");
    const allowedThemes = ["sapphire", "emerald", "white", "black"];

    const initialTheme = allowedThemes.includes(savedTheme)
        ? savedTheme
        : "sapphire";

    applyTheme(initialTheme);

    themeButtons.forEach(button => {
        button.addEventListener("click", () => {
            const theme = button.dataset.theme;

            if (!allowedThemes.includes(theme)) return;

            applyTheme(theme);

            try {
                localStorage.setItem("iqranix-tafsir-theme", theme);
            } catch (error) {
                console.warn("Theme preference could not be saved.");
            }
        });
    });
}

function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;

    document.querySelectorAll(
        "#tafsirThemeSelector [data-theme]"
    ).forEach(button => {
        const active = button.dataset.theme === theme;

        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
    });
}

/* =========================================================
   FONT SIZE
========================================================= */

function applyFontSize() {
    document.documentElement.style.setProperty(
        "--tafsir-reading-size",
        `${currentFontSize}px`
    );
}

$("fontIncrease")?.addEventListener("click", () => {
    currentFontSize = Math.min(30, currentFontSize + 1);
    applyFontSize();
});

$("fontDecrease")?.addEventListener("click", () => {
    currentFontSize = Math.max(14, currentFontSize - 1);
    applyFontSize();
});

/* =========================================================
   SEARCH
========================================================= */

$("verseSearch")?.addEventListener("input", event => {
    searchTerm = event.target.value.trim();
    renderVerses();
});

$("clearSearch")?.addEventListener("click", () => {
    searchTerm = "";

    if ($("verseSearch")) {
        $("verseSearch").value = "";
    }

    renderVerses();
});

/* =========================================================
   NAVIGATION
========================================================= */

function updateNavigation() {
    const previous = $("previousSurah");
    const next = $("nextSurah");

    if (previous) previous.disabled = currentSurah <= 1;
    if (next) next.disabled = currentSurah >= 114;
}

$("surahSelect")?.addEventListener("change", event => {
    loadSurah(event.target.value);
});

$("previousSurah")?.addEventListener("click", () => {
    if (currentSurah > 1) {
        loadSurah(currentSurah - 1);
    }
});

$("nextSurah")?.addEventListener("click", () => {
    if (currentSurah < 114) {
        loadSurah(currentSurah + 1);
    }
});

$("translationSelect")?.addEventListener("change", event => {
    selectedTranslation = event.target.value || null;
    fetchVerses();
});

$("retryVerses")?.addEventListener("click", fetchVerses);

/* =========================================================
   KEYBOARD SUPPORT
========================================================= */

document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
        closeTafsirModal();
        hide($("tafsirPicker"));
    }
});

/* =========================================================
   END
========================================================= */
