
/* =========================================================
   IQRANIX — QURAN AUDIO
   SURAH SELECTION
   Quran Foundation API via Cloudflare Worker
========================================================= */

"use strict";

/* =========================================================
   CONFIGURATION
========================================================= */

const API_BASE =
  "https://iqranix-quran.athmanbilal16.workers.dev/api";

const REQUEST_TIMEOUT = 20000;


/* =========================================================
   RECITER CATALOGUE
   IDs are chapter-recitation IDs from your API catalogue.
========================================================= */

const RECITERS = {
  yasser: {
    name: "Yasser Al-Dosari",
    apiId: 174,
    image: "reciter-yasser-al-dosari.jpg"
  },

  abdulbasit: {
    name: "Abdul Basit Abdul Samad",
    apiId: 2,
    image: "reciter-abdul-basit.jpg"
  },

  mishary: {
    name: "Mishary Rashid Alafasy",
    apiId: 7,
    image: "reciter-mishary-alafasy.jpg"
  },

  sudais: {
    name: "Abdul Rahman Al-Sudais",
    apiId: 3,
    image: "reciter-sudais.jpg"
  },

  shuraim: {
    name: "Saud Al-Shuraim",
    apiId: 10,
    image: "reciter-shuraim.jpg"
  },

  maher: {
    name: "Maher Al-Muaiqly",
    apiId: 159,
    image: "reciter-maher-al-muaiqly.jpg"
  },

  shatri: {
    name: "Abu Bakr Al-Shatri",
    apiId: 4,
    image: "reciter-abu-bakr-al-shatri.jpg"
  },

  husary: {
    name: "Mahmoud Khalil Al-Husary",
    apiId: 6,
    image: "reciter-mahmoud-al-husary.jpg"
  },

  minshawi: {
    name: "Muhammad Siddiq Al-Minshawi",
    apiId: 9,
    image: "reciter-muhammad-al-minshawi.jpg"
  },

  ghamdi: {
    name: "Saad Al-Ghamdi",
    apiId: 13,
    image: "reciter-saad-al-ghamdi.jpg"
  },

  ajmy: {
    name: "Ahmed Al-Ajmy",
    apiId: 19,
    image: "reciter-ahmed-al-ajmy.jpg"
  },

  rifai: {
    name: "Hani Ar-Rifai",
    apiId: 5,
    image: "reciter-hani-ar-rifai.jpg"
  }
};


/* =========================================================
   PAGE ELEMENTS
========================================================= */

const elements = {
  reciterImage: document.getElementById("reciterImage"),
  reciterImageFallback: document.getElementById("reciterImageFallback"),
  reciterName: document.getElementById("reciterName"),
  reciterCountry: document.getElementById("reciterCountry"),

  surahCount: document.getElementById("surahCount"),
  surahSearch: document.getElementById("surahSearch"),
  clearSearch: document.getElementById("clearSearch"),

  loading: document.getElementById("surahLoading"),
  error: document.getElementById("surahError"),
  errorMessage: document.getElementById("surahErrorMessage"),
  retry: document.getElementById("retrySurahs"),
  empty: document.getElementById("surahEmpty"),

  list: document.getElementById("surahList")
};


/* =========================================================
   PAGE STATE
========================================================= */

let selectedReciter = null;
let availableSurahs = [];
let requestController = null;


/* =========================================================
   SAFE API REQUEST
========================================================= */

async function apiRequest(endpoint, signal) {
  const controller = new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    REQUEST_TIMEOUT
  );

  if (signal) {
    if (signal.aborted) {
      controller.abort();
    } else {
      signal.addEventListener(
        "abort",
        () => controller.abort(),
        { once: true }
      );
    }
  }

  try {
    const response = await fetch(
      `${API_BASE}${endpoint}`,
      {
        method: "GET",
        headers: {
          "Accept": "application/json"
        },
        signal: controller.signal,
        cache: "no-store"
      }
    );

    if (!response.ok) {
      throw new Error(
        `Server returned HTTP ${response.status}`
      );
    }

    return await response.json();

  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error(
        "The request timed out. Please check your connection and try again."
      );
    }

    throw error;

  } finally {
    clearTimeout(timeout);
  }
}


/* =========================================================
   RESPONSE NORMALIZATION
========================================================= */

function getChapterArray(data) {
  if (Array.isArray(data)) {
    return data;
  }

  if (Array.isArray(data?.chapters)) {
    return data.chapters;
  }

  throw new Error(
    "The Quran chapter catalogue has an unexpected format."
  );
}


function getAudioArray(data) {
  if (Array.isArray(data)) {
    return data;
  }

  if (Array.isArray(data?.audio_files)) {
    return data.audio_files;
  }

  if (Array.isArray(data?.recitations)) {
    return data.recitations;
  }

  throw new Error(
    "The reciter audio catalogue has an unexpected format."
  );
}


/* =========================================================
   SURAH DATA HELPERS
========================================================= */

function getChapterName(chapter) {
  return (
    chapter.name_simple ||
    chapter.translated_name?.name ||
    chapter.name ||
    `Surah ${chapter.id}`
  );
}


function getChapterArabic(chapter) {
  return chapter.name_arabic || "";
}


function getChapterTranslation(chapter) {
  return (
    chapter.translated_name?.name ||
    chapter.name_simple ||
    ""
  );
}


function getRevelationPlace(chapter) {
  const place = chapter.revelation_place;

  if (!place) {
    return "Quran chapter";
  }

  return (
    place.charAt(0).toUpperCase() +
    place.slice(1)
  );
}


/* =========================================================
   RECITER INFORMATION
========================================================= */

function loadReciterInformation() {
  const reciter = selectedReciter;

  elements.reciterName.textContent = reciter.name;

  elements.reciterCountry.textContent =
    "QURAN RECITER";

  elements.reciterImage.src = reciter.image;
  elements.reciterImage.alt = reciter.name;

  elements.reciterImage.hidden = false;
  elements.reciterImage.style.display = "block";

  elements.reciterImageFallback.hidden = true;

  elements.reciterImage.onerror = function () {
    this.style.display = "none";

    const initials = reciter.name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(word => word.charAt(0))
      .join("")
      .toUpperCase();

    elements.reciterImageFallback.textContent =
      initials;

    elements.reciterImageFallback.hidden = false;
    elements.reciterImageFallback.style.display =
      "flex";
  };
}


/* =========================================================
   LOADING / ERROR STATES
========================================================= */

function showLoading() {
  elements.loading.hidden = false;
  elements.error.hidden = true;
  elements.empty.hidden = true;
  elements.list.hidden = true;

  elements.list.innerHTML = "";
}


function showError(message) {
  elements.loading.hidden = true;
  elements.error.hidden = false;
  elements.empty.hidden = true;
  elements.list.hidden = true;

  elements.errorMessage.textContent = message;
}


function showResults() {
  elements.loading.hidden = true;
  elements.error.hidden = true;
  elements.list.hidden = false;
}


/* =========================================================
   FORMAT AUDIO DURATION
   Quran Foundation duration is supplied in milliseconds.
========================================================= */

function formatDuration(milliseconds) {
  const totalSeconds = Math.floor(
    Number(milliseconds || 0) / 1000
  );

  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}


/* =========================================================
   MATCH CHAPTERS TO AUDIO RECORDINGS
========================================================= */

function matchSurahs(chapters, recordings) {
  const audioByChapter = new Map();

  recordings.forEach(recording => {
    const chapterId = Number(recording.chapter_id);

    const audioUrl = recording.audio_url;

    if (
      !Number.isInteger(chapterId) ||
      chapterId < 1 ||
      chapterId > 114 ||
      typeof audioUrl !== "string"
    ) {
      return;
    }

    try {
      const parsedUrl = new URL(audioUrl);

      if (parsedUrl.protocol !== "https:") {
        return;
      }

      audioByChapter.set(chapterId, recording);

    } catch {
      // Ignore invalid audio URLs.
    }
  });

  return chapters
    .map(chapter => {
      const chapterId = Number(chapter.id);

      const recording = audioByChapter.get(chapterId);

      if (!recording) {
        return null;
      }

      return {
        id: chapterId,
        name: getChapterName(chapter),
        arabic: getChapterArabic(chapter),
        translation: getChapterTranslation(chapter),
        revelation: getRevelationPlace(chapter),
        verses: Number(chapter.verses_count || 0),
        audioUrl: recording.audio_url,
        duration: Number(recording.duration || 0)
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.id - b.id);
}


/* =========================================================
   CREATE SURAH CARD
========================================================= */

function createSurahCard(surah) {
  const card = document.createElement("a");

  card.className = "surah-card";

  card.href = "#";

  card.setAttribute(
    "aria-label",
    `Play ${surah.name}`
  );

  // Surah number
  const number = document.createElement("span");

  number.className = "surah-number";

  number.textContent = String(surah.id).padStart(3, "0");

  // Surah information
  const information = document.createElement("div");

  information.className = "surah-information";

  const name = document.createElement("h3");

  name.textContent = surah.name;

  const details = document.createElement("p");

  const durationText = surah.duration
    ? ` · ${formatDuration(surah.duration)}`
    : "";

  details.textContent =
    `${surah.revelation} · ${surah.verses} verses${durationText}`;

  information.appendChild(name);
  information.appendChild(details);

  // Arabic name
  const arabic = document.createElement("span");

  arabic.className = "surah-arabic";

  arabic.lang = "ar";
  arabic.dir = "rtl";
  arabic.textContent = surah.arabic;

  // Play icon
  const play = document.createElement("span");

  play.className = "surah-play-icon";

  play.innerHTML = `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 5v14l11-7z"></path>
    </svg>
  `;

  card.appendChild(number);
  card.appendChild(information);
  card.appendChild(arabic);
  card.appendChild(play);

  card.addEventListener("click", event => {
    event.preventDefault();

    openPlayer(surah);
  });

  return card;
}


/* =========================================================
   RENDER SURAH LIST
========================================================= */

function renderSurahs(surahs) {
  elements.list.innerHTML = "";

  elements.surahCount.textContent =
    surahs.length;

  if (!surahs.length) {
    elements.list.hidden = true;
    elements.empty.hidden = false;
    return;
  }

  elements.empty.hidden = true;
  elements.list.hidden = false;

  const fragment = document.createDocumentFragment();

  surahs.forEach(surah => {
    fragment.appendChild(
      createSurahCard(surah)
    );
  });

  elements.list.appendChild(fragment);
}


/* =========================================================
   SEARCH
========================================================= */

function searchSurahs() {
  const query = elements.surahSearch.value
    .trim()
    .toLowerCase();

  elements.clearSearch.hidden = !query;

  const filtered = availableSurahs.filter(surah => {
    return (
      surah.name.toLowerCase().includes(query) ||
      surah.arabic.includes(query) ||
      String(surah.id).includes(query) ||
      surah.translation.toLowerCase().includes(query)
    );
  });

  renderSurahs(filtered);
}


function setupSearch() {
  elements.surahSearch.addEventListener(
    "input",
    searchSurahs
  );

  elements.clearSearch.addEventListener(
    "click",
    () => {
      elements.surahSearch.value = "";

      searchSurahs();

      elements.surahSearch.focus();
    }
  );
}


/* =========================================================
   OPEN PLAYER
========================================================= */

function openPlayer(surah) {
  const params = new URLSearchParams({
    reciter: selectedReciter.key,
    reciterName: selectedReciter.name,
    reciterImage: selectedReciter.image,
    reciterId: String(selectedReciter.apiId),

    surah: String(surah.id),
    surahName: surah.name,
    surahArabic: surah.arabic,

    audio: surah.audioUrl,
    duration: String(surah.duration)
  });

  window.location.href =
    `quran-audio-player.html?${params.toString()}`;
}


/* =========================================================
   LOAD QURAN DATA
========================================================= */

async function loadSurahs() {
  if (!selectedReciter) {
    showError(
      "No reciter was selected. Please return and choose a reciter."
    );

    return;
  }

  if (requestController) {
    requestController.abort();
  }

  requestController = new AbortController();

  const signal = requestController.signal;

  showLoading();

  try {
    const [chapterData, audioData] = await Promise.all([
      apiRequest("/chapters", signal),

      apiRequest(
        `/reciters/${selectedReciter.apiId}/chapters`,
        signal
      )
    ]);

    if (signal.aborted) {
      return;
    }

    const chapters = getChapterArray(chapterData);
    const recordings = getAudioArray(audioData);

    const matched = matchSurahs(
      chapters,
      recordings
    );

    if (!matched.length) {
      throw new Error(
        "No recordings were found for this reciter."
      );
    }

    availableSurahs = matched;

    elements.surahSearch.value = "";
    elements.clearSearch.hidden = true;

    renderSurahs(availableSurahs);

    showResults();

    console.log(
      `IQRANIX: Loaded ${matched.length} Surahs for ${selectedReciter.name}.`
    );

  } catch (error) {
    if (signal.aborted) {
      return;
    }

    console.error(
      "IQRANIX Quran Audio error:",
      error
    );

    showError(
      error.message ||
      "Unable to load the recitation collection. Please try again."
    );

  } finally {
    if (requestController?.signal === signal) {
      requestController = null;
    }
  }
}


/* =========================================================
   GET SELECTED RECITER
========================================================= */

function getSelectedReciter() {
  const params = new URLSearchParams(
    window.location.search
  );

  const key = params.get("reciter");

  if (!key || !RECITERS[key]) {
    return null;
  }

  const reciter = RECITERS[key];

  // Verify stored selection when available.
  try {
    const saved = JSON.parse(
      sessionStorage.getItem("iqranixSelectedReciter") ||
      "null"
    );

    if (
      saved &&
      saved.key === key &&
      Number(saved.apiId) === reciter.apiId
    ) {
      return reciter;
    }

  } catch (error) {
    console.warn(
      "IQRANIX: Stored reciter information unavailable."
    );
  }

  // URL is the fallback source of selection.
  return reciter;
}


/* =========================================================
   INITIALIZATION
========================================================= */

function initializeSurahPage() {
  selectedReciter = getSelectedReciter();

  if (!selectedReciter) {
    showError(
      "Please return to the reciter selection screen and choose a reciter."
    );

    return;
  }

  loadReciterInformation();

  setupSearch();

  elements.retry.addEventListener(
    "click",
    loadSurahs
  );

  loadSurahs();
}


if (document.readyState === "loading") {
  document.addEventListener(
    "DOMContentLoaded",
    initializeSurahPage
  );
} else {
  initializeSurahPage();
}
