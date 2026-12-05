
/* ============================================================
   IQRANIX — TRANSLATION & TAFSIR
   Quran Foundation API
   ============================================================ */

"use strict";

const API_BASE =
  "https://iqranix-quran.athmanbilal16.workers.dev/api";

const DEFAULT_TAFSIR_ID = "169";
const DEFAULT_TRANSLATION_ID = "131";

const STORAGE = {
  tafsir: "iqranix_preferred_tafsir",
  translation: "iqranix_preferred_translation",
  theme: "iqranix_tafsir_theme",
  fontSize: "iqranix_tafsir_font_size"
};

const THEMES = [
  { id: "sapphire", name: "Royal Sapphire" },
  { id: "emerald", name: "Emerald" },
  { id: "white", name: "White" },
  { id: "black", name: "Black" }
];

let chapters = [];
let translations = [];
let tafsirSources = [];
let verses = [];

let currentChapter = 1;
let currentTafsirId =
  localStorage.getItem(STORAGE.tafsir) || DEFAULT_TAFSIR_ID;

let currentTranslationId =
  localStorage.getItem(STORAGE.translation) ||
  DEFAULT_TRANSLATION_ID;

let currentFontSize = Number(
  localStorage.getItem(STORAGE.fontSize) || 17
);

let currentSearch = "";
let currentTafsirVerse = null;
let isLoadingVerses = false;

/* ============================================================
   DOM ELEMENTS
   ============================================================ */

const $ = (selector) => document.querySelector(selector);

const el = {
  surahSelect: $("#surahSelect"),
  translationSelect: $("#translationSelect"),

  verseSearch: $("#verseSearch"),
  clearSearch: $("#clearSearch"),
  fontDecrease: $("#fontDecrease"),
  fontIncrease: $("#fontIncrease"),

  surahNumber: $("#surahNumber"),
  surahName: $("#surahName"),
  surahEnglishName: $("#surahEnglishName"),
  surahRevelation: $("#surahRevelation"),
  surahVerseCount: $("#surahVerseCount"),
  surahArabicName: $("#surahArabicName"),

  readingStatusText: $("#readingStatusText"),

  loading: $("#versesLoading"),
  error: $("#versesError"),
  errorMessage: $("#versesErrorMessage"),
  retry: $("#retryVerses"),
  empty: $("#versesEmpty"),
  versesContainer: $("#versesContainer"),
  versesList: $("#versesList"),

  previousSurah: $("#previousSurah"),
  nextSurah: $("#nextSurah"),

  tafsirModal: $("#tafsirModal"),
  modalBackdrop: $("#modalBackdrop"),
  closeTafsir: $("#closeTafsir"),

  tafsirVerseReference: $("#tafsirVerseReference"),
  tafsirArabicVerse: $("#tafsirArabicVerse"),
  tafsirSourceName: $("#tafsirSourceName"),
  tafsirSourceLanguage: $("#tafsirSourceLanguage"),

  tafsirLoading: $("#tafsirLoading"),
  tafsirError: $("#tafsirError"),
  tafsirErrorMessage: $("#tafsirErrorMessage"),
  retryTafsir: $("#retryTafsir"),
  tafsirText: $("#tafsirText")
};

/* ============================================================
   API HELPERS
   ============================================================ */

async function apiRequest(endpoint) {
  const response = await fetch(`${API_BASE}${endpoint}`, {
    method: "GET",
    headers: {
      Accept: "application/json"
    }
  });

  let data;

  try {
    data = await response.json();
  } catch {
    throw new Error("The server returned an invalid response.");
  }

  if (!response.ok || data?.error) {
    throw new Error(
      data?.error ||
      data?.message ||
      `Request failed (${response.status}).`
    );
  }

  return data;
}

function getArray(data, keys = []) {
  if (Array.isArray(data)) return data;

  for (const key of keys) {
    if (Array.isArray(data?.[key])) {
      return data[key];
    }
  }

  return [];
}

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[character]);
}

/* Allow safe formatting from the Tafsir API. */

function cleanTafsirHTML(html = "") {
  const template = document.createElement("template");
  template.innerHTML = String(html);

  const allowed = new Set([
    "P", "BR", "B", "STRONG", "I", "EM",
    "UL", "OL", "LI", "BLOCKQUOTE",
    "SUB", "SUP", "H3", "H4"
  ]);

  function clean(parent) {
    [...parent.childNodes].forEach((node) => {
      if (node.nodeType === Node.COMMENT_NODE) {
        node.remove();
        return;
      }

      if (node.nodeType !== Node.ELEMENT_NODE) return;

      if (!allowed.has(node.tagName)) {
        node.replaceWith(...node.childNodes);
        return;
      }

      [...node.attributes].forEach((attribute) => {
        node.removeAttribute(attribute.name);
      });

      clean(node);
    });
  }

  clean(template.content);
  return template.innerHTML;
}

function displayName(item) {
  return (
    item?.translated_name?.name ||
    item?.name ||
    "Unknown source"
  );
}

function languageName(item) {
  return (
    item?.language_name ||
    item?.language ||
    item?.translated_name?.language_name ||
    "Other"
  );
}

/* ============================================================
   INITIALIZATION
   ============================================================ */

document.addEventListener("DOMContentLoaded", initialize);

async function initialize() {
  setupThemeSelector();
  setupFontControls();
  setupEvents();

  applyTheme(
    localStorage.getItem(STORAGE.theme) || "sapphire"
  );

  applyFontSize();

  showVersesLoading();

  try {
    await Promise.all([
      loadChapters(),
      loadTranslations(),
      loadTafsirSources()
    ]);

    await loadChapter(currentChapter);
  } catch (error) {
    console.error("IQRANIX initialization:", error);
    showVersesError(error.message);
  }
}

/* ============================================================
   CHAPTERS
   ============================================================ */

async function loadChapters() {
  const response = await apiRequest("/chapters");

  chapters = getArray(response, ["chapters", "data"]);

  if (!chapters.length) {
    throw new Error("No Quran chapters were returned.");
  }

  if (el.surahSelect) {
    el.surahSelect.innerHTML = "";

    chapters.forEach((chapter) => {
      const option = document.createElement("option");
      option.value = chapter.id;
      option.textContent =
        `${chapter.id}. ${chapter.name_simple || chapter.name}`;

      el.surahSelect.appendChild(option);
    });

    el.surahSelect.value = String(currentChapter);
  }
}

function updateChapterInformation(chapter) {
  if (!chapter) return;

  if (el.surahNumber) {
    el.surahNumber.textContent =
      String(chapter.id).padStart(3, "0");
  }

  if (el.surahName) {
    el.surahName.textContent =
      chapter.name_simple || chapter.name || "";
  }

  if (el.surahEnglishName) {
    el.surahEnglishName.textContent =
      chapter.translated_name?.name ||
      chapter.name_simple ||
      "";
  }

  if (el.surahArabicName) {
    el.surahArabicName.textContent =
      chapter.name_arabic || "";
  }

  if (el.surahRevelation) {
    el.surahRevelation.textContent =
      chapter.revelation_place || "";
  }

  if (el.surahVerseCount) {
    el.surahVerseCount.textContent =
      `${chapter.verses_count || 0} verses`;
  }

  if (el.previousSurah) {
    el.previousSurah.disabled = chapter.id <= 1;
  }

  if (el.nextSurah) {
    el.nextSurah.disabled =
      chapter.id >= chapters.length;
  }
}

/* ============================================================
   TRANSLATIONS
   ============================================================ */

async function loadTranslations() {
  const response = await apiRequest("/translations");

  translations = getArray(response, [
    "translations",
    "data"
  ]);

  if (!translations.length) {
    throw new Error("No translations were returned.");
  }

  if (!el.translationSelect) return;

  el.translationSelect.innerHTML = "";

  translations.forEach((translation) => {
    const option = document.createElement("option");

    option.value = translation.id;
    option.textContent =
      `${displayName(translation)} (${languageName(translation)})`;

    el.translationSelect.appendChild(option);
  });

  const exists = translations.some(
    (item) =>
      String(item.id) === String(currentTranslationId)
  );

  if (!exists) {
    currentTranslationId = String(translations[0].id);
  }

  el.translationSelect.value = currentTranslationId;
}

/* ============================================================
   TAFSIR SOURCES AND PREFERENCE
   ============================================================ */

async function loadTafsirSources() {
  const response = await apiRequest("/tafsirs");

  tafsirSources = getArray(response, [
    "tafsirs",
    "data"
  ]);

  if (!tafsirSources.length) {
    throw new Error("No Tafsir sources were returned.");
  }

  createTafsirSelector();
}

function createTafsirSelector() {
  const header = $(".tafsir-header");
  if (!header) return;

  let wrapper = $("#tafsirSourceSelector");

  if (!wrapper) {
    wrapper = document.createElement("div");
    wrapper.id = "tafsirSourceSelector";
    wrapper.className = "tafsir-source-selector";

    const label = document.createElement("label");
    label.htmlFor = "preferredTafsirSelect";
    label.textContent = "Preferred Tafsir";

    const select = document.createElement("select");
    select.id = "preferredTafsirSelect";
    select.className = "tafsir-source-select";

    wrapper.append(label, select);
    header.appendChild(wrapper);
  }

  const select = $("#preferredTafsirSelect");
  select.innerHTML = "";

  const sorted = [...tafsirSources].sort((a, b) => {
    return languageName(a).localeCompare(languageName(b));
  });

  const groups = new Map();

  sorted.forEach((source) => {
    const language = languageName(source);

    if (!groups.has(language)) {
      groups.set(language, []);
    }

    groups.get(language).push(source);
  });

  groups.forEach((sources, language) => {
    const group = document.createElement("optgroup");
    group.label = language;

    sources.forEach((source) => {
      const option = document.createElement("option");
      option.value = source.id;

      const author = source.author_name
        ? ` — ${source.author_name}`
        : "";

      option.textContent =
        `${displayName(source)}${author}`;

      group.appendChild(option);
    });

    select.appendChild(group);
  });

  const savedExists = tafsirSources.some(
    (source) =>
      String(source.id) === String(currentTafsirId)
  );

  if (!savedExists) {
    currentTafsirId = String(
      tafsirSources.find(
        (source) => String(source.id) === DEFAULT_TAFSIR_ID
      )?.id || tafsirSources[0].id
    );
  }

  select.value = currentTafsirId;

  select.addEventListener("change", async () => {
    currentTafsirId = select.value;

    localStorage.setItem(
      STORAGE.tafsir,
      currentTafsirId
    );

    if (currentTafsirVerse) {
      await openTafsir(currentTafsirVerse);
    }
  });
}

/* ============================================================
   LOAD VERSES
   ============================================================ */

async function loadChapter(chapterNumber) {
  if (isLoadingVerses) return;

  isLoadingVerses = true;
  currentChapter = Number(chapterNumber);
  currentSearch = "";

  if (el.verseSearch) el.verseSearch.value = "";
  if (el.clearSearch) el.clearSearch.hidden = true;

  showVersesLoading();

  try {
    const params = new URLSearchParams({
      chapter_number: String(currentChapter),
      translations: String(currentTranslationId),
      language: "en",
      words: "false",
      per_page: "300"
    });

    const response = await apiRequest(
      `/verses/by_chapter?${params.toString()}`
    );

    verses = getArray(response, ["verses", "data"]);

    const chapter = chapters.find(
      (item) => Number(item.id) === currentChapter
    );

    updateChapterInformation(chapter);

    if (el.surahSelect) {
      el.surahSelect.value = String(currentChapter);
    }

    renderVerses();

    if (el.readingStatusText) {
      el.readingStatusText.textContent =
        `${verses.length} verses loaded`;
    }
  } catch (error) {
    console.error("Verse loading:", error);
    showVersesError(error.message);
  } finally {
    isLoadingVerses = false;
  }
}

/* ============================================================
   VERSE HELPERS
   ============================================================ */

function getArabicText(verse) {
  return (
    verse.text_uthmani ||
    verse.text_indopak ||
    verse.text ||
    ""
  );
}

function getTranslationText(verse) {
  const list = verse.translations || [];

  const selected = list.find(
    (item) =>
      String(item.resource_id || item.id) ===
      String(currentTranslationId)
  );

  return (
    selected?.text ||
    list[0]?.text ||
    "Translation unavailable."
  );
}

/* ============================================================
   RENDER VERSES
   ============================================================ */

function renderVerses() {
  if (!el.versesList) return;

  el.versesList.innerHTML = "";

  const filtered = verses.filter((verse) => {
    if (!currentSearch) return true;

    const search = currentSearch.toLowerCase();

    const key = String(
      verse.verse_key || ""
    ).toLowerCase();

    const translation = getTranslationText(verse)
      .replace(/<[^>]*>/g, "")
      .toLowerCase();

    return (
      key.includes(search) ||
      translation.includes(search) ||
      getArabicText(verse).includes(currentSearch)
    );
  });

  if (!filtered.length) {
    showEmptyState();
    return;
  }

  hideEmptyState();

  filtered.forEach((verse) => {
    const verseKey =
      verse.verse_key ||
      `${currentChapter}:${verse.verse_number}`;

    const card = document.createElement("article");
    card.className = "verse-card";

    const arabic = getArabicText(verse);
    const translation = getTranslationText(verse);

    card.innerHTML = `
      <div class="verse-card-top">
        <span class="verse-number">
          ${escapeHTML(verseKey)}
        </span>

        <div class="verse-actions">
          <button
            type="button"
            class="verse-action"
            data-action="copy"
            aria-label="Copy verse"
            title="Copy verse"
          >⧉</button>

          <button
            type="button"
            class="verse-action tafsir-open-button"
            data-action="tafsir"
          >Tafsir</button>
        </div>
      </div>

      <div class="verse-arabic" dir="rtl">
        ${escapeHTML(arabic)}
      </div>

      <div class="verse-translation">
        ${cleanTafsirHTML(translation)}
      </div>

      <div class="verse-card-bottom">
        <span class="verse-reference">
          ${escapeHTML(verseKey)}
        </span>

        <button
          type="button"
          class="read-tafsir-button"
          data-action="tafsir"
        >Read explanation</button>
      </div>
    `;

    card.querySelectorAll('[data-action="tafsir"]')
      .forEach((button) => {
        button.addEventListener("click", () => {
          openTafsir(verse);
        });
      });

    card.querySelector('[data-action="copy"]')
      .addEventListener("click", () => {
        copyVerse(verse);
      });

    el.versesList.appendChild(card);
  });

  showVerses();
}

/* ============================================================
   COPY VERSE
   ============================================================ */

async function copyVerse(verse) {
  const key =
    verse.verse_key ||
    `${currentChapter}:${verse.verse_number}`;

  const content = [
    getArabicText(verse),
    getTranslationText(verse).replace(/<[^>]*>/g, ""),
    `(${key})`,
    "IQRANIX"
  ].join("\n\n");

  try {
    await navigator.clipboard.writeText(content);
    showMessage("Verse copied successfully.");
  } catch {
    showMessage("Unable to copy this verse.");
  }
}

/* ============================================================
   OPEN TAFSIR
   ============================================================ */

async function openTafsir(verse) {
  currentTafsirVerse = verse;

  if (!el.tafsirModal) return;

  const key =
    verse.verse_key ||
    `${currentChapter}:${verse.verse_number}`;

  if (el.tafsirVerseReference) {
    el.tafsirVerseReference.textContent =
      `Surah ${currentChapter} · Verse ${key}`;
  }

  if (el.tafsirArabicVerse) {
    el.tafsirArabicVerse.textContent =
      getArabicText(verse);
  }

  updateTafsirSourceInformation();

  el.tafsirModal.hidden = false;
  document.body.classList.add("tafsir-modal-open");

  await loadTafsirText(verse);
}

function updateTafsirSourceInformation() {
  const source = tafsirSources.find(
    (item) =>
      String(item.id) === String(currentTafsirId)
  );

  if (el.tafsirSourceName) {
    el.tafsirSourceName.textContent =
      source ? displayName(source) : "Selected Tafsir";
  }

  if (el.tafsirSourceLanguage) {
    el.tafsirSourceLanguage.textContent =
      source ? languageName(source) : "";
  }
}

/* ============================================================
   LOAD TAFSIR TEXT
   ============================================================ */

async function loadTafsirText(verse) {
  if (!verse) return;

  setTafsirLoading(true);
  hideTafsirError();

  if (el.tafsirText) {
    el.tafsirText.innerHTML = "";
  }

  const key =
    verse.verse_key ||
    `${currentChapter}:${verse.verse_number}`;

  try {
    const params = new URLSearchParams({
      ayah_key: key,
      tafsir_id: String(currentTafsirId)
    });

    const response = await apiRequest(
      `/tafsirs/by_ayah?${params.toString()}`
    );

    const tafsir =
      response?.tafsir ||
      response?.data?.tafsir;

    const text =
      tafsir?.text ||
      response?.text ||
      "";

    if (!text) {
      throw new Error(
        "This Tafsir is not available for this verse."
      );
    }

    updateTafsirSourceInformation();

    if (tafsir?.resource_name && el.tafsirSourceName) {
      el.tafsirSourceName.textContent =
        tafsir.resource_name;
    }

    if (el.tafsirText) {
      el.tafsirText.innerHTML = cleanTafsirHTML(text);
    }
  } catch (error) {
    console.error("Tafsir loading:", error);
    showTafsirError(error.message);
  } finally {
    setTafsirLoading(false);
  }
}

/* ============================================================
   TAFSIR MODAL CONTROLS
   ============================================================ */

function closeTafsirModal() {
  if (!el.tafsirModal) return;

  el.tafsirModal.hidden = true;
  document.body.classList.remove("tafsir-modal-open");
}

function setTafsirLoading(loading) {
  if (el.tafsirLoading) {
    el.tafsirLoading.hidden = !loading;
  }

  if (el.tafsirText) {
    el.tafsirText.hidden = loading;
  }
}

function showTafsirError(message) {
  if (el.tafsirError) {
    el.tafsirError.hidden = false;
  }

  if (el.tafsirErrorMessage) {
    el.tafsirErrorMessage.textContent =
      message || "Unable to load Tafsir.";
  }
}

function hideTafsirError() {
  if (el.tafsirError) {
    el.tafsirError.hidden = true;
  }
}

/* ============================================================
   VERSE LOADING STATES
   ============================================================ */

function showVersesLoading() {
  if (el.loading) el.loading.hidden = false;
  if (el.error) el.error.hidden = true;
  if (el.empty) el.empty.hidden = true;

  if (el.versesContainer) {
    el.versesContainer.hidden = true;
  }
}

function showVerses() {
  if (el.loading) el.loading.hidden = true;
  if (el.error) el.error.hidden = true;
  if (el.empty) el.empty.hidden = true;

  if (el.versesContainer) {
    el.versesContainer.hidden = false;
  }
}

function showVersesError(message) {
  if (el.loading) el.loading.hidden = true;

  if (el.versesContainer) {
    el.versesContainer.hidden = true;
  }

  if (el.error) el.error.hidden = false;

  if (el.errorMessage) {
    el.errorMessage.textContent =
      message || "Something went wrong.";
  }
}

function showEmptyState() {
  if (el.versesContainer) {
    el.versesContainer.hidden = true;
  }

  if (el.empty) el.empty.hidden = false;
}

function hideEmptyState() {
  if (el.empty) el.empty.hidden = true;
}

/* ============================================================
   SEARCH
   ============================================================ */

function searchVerses(value) {
  currentSearch = String(value || "").trim();

  if (el.clearSearch) {
    el.clearSearch.hidden = !currentSearch;
  }

  renderVerses();
}

/* ============================================================
   THEME SELECTOR
   ============================================================ */

function setupThemeSelector() {
  const header = $(".tafsir-header");
  if (!header) return;

  let wrapper = $("#tafsirThemeSelector");

  if (!wrapper) {
    wrapper = document.createElement("div");
    wrapper.id = "tafsirThemeSelector";
    wrapper.className = "tafsir-theme-selector";

    const label = document.createElement("label");
    label.htmlFor = "tafsirThemeSelect";
    label.textContent = "Appearance";

    const select = document.createElement("select");
    select.id = "tafsirThemeSelect";
    select.className = "tafsir-theme-select";

    THEMES.forEach((theme) => {
      const option = document.createElement("option");
      option.value = theme.id;
      option.textContent = theme.name;
      select.appendChild(option);
    });

    wrapper.append(label, select);
    header.appendChild(wrapper);
  }

  $("#tafsirThemeSelect")?.addEventListener(
    "change",
    (event) => applyTheme(event.target.value)
  );
}

function applyTheme(theme) {
  const valid = THEMES.some(
    (item) => item.id === theme
  );

  const selected = valid ? theme : "sapphire";

  document.body.dataset.theme = selected;

  localStorage.setItem(STORAGE.theme, selected);

  const selector = $("#tafsirThemeSelect");

  if (selector) {
    selector.value = selected;
  }
}

/* ============================================================
   FONT SIZE
   ============================================================ */

function applyFontSize() {
  currentFontSize = Math.max(
    13,
    Math.min(26, currentFontSize)
  );

  document.documentElement.style.setProperty(
    "--tafsir-font-size",
    `${currentFontSize}px`
  );

  localStorage.setItem(
    STORAGE.fontSize,
    String(currentFontSize)
  );
}

function applySavedFontSize() {
  const saved = Number(
    localStorage.getItem(STORAGE.fontSize)
  );

  if (Number.isFinite(saved) && saved >= 13 && saved <= 26) {
    currentFontSize = saved;
  }

  applyFontSize();
}

function setupFontControls() {
  el.fontDecrease?.addEventListener("click", () => {
    currentFontSize--;
    applyFontSize();
  });

  el.fontIncrease?.addEventListener("click", () => {
    currentFontSize++;
    applyFontSize();
  });
}

/* ============================================================
   EVENT LISTENERS
   ============================================================ */

function setupEvents() {
  el.surahSelect?.addEventListener("change", (event) => {
    loadChapter(Number(event.target.value));
  });

  el.translationSelect?.addEventListener(
    "change",
    async (event) => {
      currentTranslationId = event.target.value;

      localStorage.setItem(
        STORAGE.translation,
        currentTranslationId
      );

      await loadChapter(currentChapter);
    }
  );

  el.verseSearch?.addEventListener("input", (event) => {
    searchVerses(event.target.value);
  });

  el.clearSearch?.addEventListener("click", () => {
    if (el.verseSearch) {
      el.verseSearch.value = "";
    }

    searchVerses("");
  });

  el.previousSurah?.addEventListener("click", () => {
    if (currentChapter > 1) {
      loadChapter(currentChapter - 1);
    }
  });

  el.nextSurah?.addEventListener("click", () => {
    if (currentChapter < chapters.length) {
      loadChapter(currentChapter + 1);
    }
  });

  el.retry?.addEventListener("click", () => {
    loadChapter(currentChapter);
  });

  el.closeTafsir?.addEventListener(
    "click",
    closeTafsirModal
  );

  el.modalBackdrop?.addEventListener(
    "click",
    closeTafsirModal
  );

  el.retryTafsir?.addEventListener("click", () => {
    if (currentTafsirVerse) {
      loadTafsirText(currentTafsirVerse);
    }
  });

  document.addEventListener("keydown", (event) => {
    if (
      event.key === "Escape" &&
      el.tafsirModal &&
      !el.tafsirModal.hidden
    ) {
      closeTafsirModal();
    }
  });
}

/* ============================================================
   NOTIFICATIONS
   ============================================================ */

function showMessage(message) {
  let toast = $("#tafsirToast");

  if (!toast) {
    toast = document.createElement("div");
    toast.id = "tafsirToast";
    toast.className = "tafsir-toast";
    document.body.appendChild(toast);
  }

  toast.textContent = message;
  toast.classList.add("show");

  clearTimeout(showMessage.timer);

  showMessage.timer = setTimeout(() => {
    toast.classList.remove("show");
  }, 2500);
}

/* ============================================================
   RESTORE SAVED FONT SIZE
   ============================================================ */

applySavedFontSize();
