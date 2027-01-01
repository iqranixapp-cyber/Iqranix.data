
/* =========================================================
   IQRANIX — QURAN AUDIO
   SURAH SELECTION
   Quran Foundation API via Cloudflare Worker
   Corrected reciter navigation for ALL reciters
========================================================= */

"use strict";

/* =========================================================
   CONFIGURATION
========================================================= */

const API_BASE =
  "https://iqranix-quran.athmanbilal16.workers.dev/api";

const REQUEST_TIMEOUT = 20000;

const RECITER_STORAGE_KEY = "iqranixSelectedReciter";


/* =========================================================
   RECITER CATALOGUE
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
  },

  bader: {
    name: "Bader Alturki",
    source: "mp3quran",
    mp3Name: "Bader Alturki",
    apiId: null,
    image: "reciter-bader-alturki.jpg"
  },

  johny: {
    name: "Abdullah Al-Johany",
    source: "mp3quran",
    mp3Name: "Abdullah Al-Johany",
    apiId: null,
    image: "reciter-abdullah-al-johany.jpg"
  },

  qatami: {
    name: "Nasser Alqatami",
    source: "mp3quran",
    mp3Name: "Nasser Alqatami",
    apiId: null,
    image: "reciter-nasser-alqatami.jpg"
  },

  arkani: {
    name: "Abdulwali Al-Arkani",
    source: "mp3quran",
    mp3Name: "Abdulwali Al-Arkani",
    apiId: null,
    image: "reciter-abdulwali-al-arkani.jpg"
  },

  balilah: {
    name: "Bandar Balilah",
    source: "mp3quran",
    mp3Name: "Bandar Balilah",
    apiId: null,
    image: "reciter-bandar-balilah.jpg"
  },

  bukhatir: {
    name: "Salah Bukhatir",
    source: "mp3quran",
    mp3Name: "Salah Bukhatir",
    apiId: null,
    image: "reciter-salah-bukhatir.jpg"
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
   SAFE STORAGE
========================================================= */

function saveSelectedReciter(reciter) {
  if (!reciter || !reciter.key) return;

  try {
    sessionStorage.setItem(
      RECITER_STORAGE_KEY,
      JSON.stringify({
        key: reciter.key,
        apiId: reciter.apiId ?? null,
        source: reciter.source || "quran-foundation"
      })
    );
  } catch (error) {
    console.warn(
      "IQRANIX: Could not save reciter selection.",
      error
    );
  }
}


function getStoredReciterKey() {
  try {
    const saved = JSON.parse(
      sessionStorage.getItem(RECITER_STORAGE_KEY) || "null"
    );

    if (
      saved &&
      typeof saved.key === "string" &&
      RECITERS[saved.key] &&
      (RECITERS[saved.key].source === "mp3quran"
        ? saved.source === "mp3quran"
        : (saved.source === undefined || saved.source === "quran-foundation") &&
          Number(saved.apiId) === RECITERS[saved.key].apiId)
    ) {
      return saved.key;
    }
  } catch (error) {
    console.warn(
      "IQRANIX: Stored reciter selection is unavailable."
    );
  }

  return null;
}


/* =========================================================
   SAFE API REQUEST
========================================================= */

async function apiRequest(endpoint, signal) {
  const controller = new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    REQUEST_TIMEOUT
  );

  const abortParentRequest = () => {
    controller.abort();
  };

  if (signal) {
    if (signal.aborted) {
      controller.abort();
    } else {
      signal.addEventListener(
        "abort",
        abortParentRequest,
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

    if (signal) {
      signal.removeEventListener(
        "abort",
        abortParentRequest
      );
    }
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
  if (!selectedReciter) return;

  const reciter = selectedReciter;

  if (elements.reciterName) {
    elements.reciterName.textContent = reciter.name;
  }

  if (elements.reciterCountry) {
    elements.reciterCountry.textContent = "QURAN RECITER";
  }

  if (!elements.reciterImage) return;

  elements.reciterImage.onerror = function () {
    this.style.display = "none";
    this.hidden = true;

    if (elements.reciterImageFallback) {
      const initials = reciter.name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map(word => word.charAt(0))
        .join("")
        .toUpperCase();

      elements.reciterImageFallback.textContent = initials;

      elements.reciterImageFallback.hidden = false;
      elements.reciterImageFallback.style.display = "flex";
    }
  };

  elements.reciterImage.onload = function () {
    this.hidden = false;
    this.style.display = "block";

    if (elements.reciterImageFallback) {
      elements.reciterImageFallback.hidden = true;
    }
  };

  elements.reciterImage.src = reciter.image;
  elements.reciterImage.alt = reciter.name;
}


/* =========================================================
   LOADING / ERROR STATES
========================================================= */

function showLoading() {
  if (elements.loading) {
    elements.loading.hidden = false;
  }

  if (elements.error) {
    elements.error.hidden = true;
  }

  if (elements.empty) {
    elements.empty.hidden = true;
  }

  if (elements.list) {
    elements.list.hidden = true;
    elements.list.innerHTML = "";
  }
}


function showError(message) {
  if (elements.loading) {
    elements.loading.hidden = true;
  }

  if (elements.error) {
    elements.error.hidden = false;
  }

  if (elements.empty) {
    elements.empty.hidden = true;
  }

  if (elements.list) {
    elements.list.hidden = true;
  }

  if (elements.errorMessage) {
    elements.errorMessage.textContent = message;
  }
}


function showResults() {
  if (elements.loading) {
    elements.loading.hidden = true;
  }

  if (elements.error) {
    elements.error.hidden = true;
  }

  if (elements.list) {
    elements.list.hidden = false;
  }
}


/* =========================================================
   FORMAT AUDIO DURATION
   API duration is supplied in milliseconds.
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

  const number = document.createElement("span");

  number.className = "surah-number";

  number.textContent = String(surah.id).padStart(3, "0");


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


  const arabic = document.createElement("span");

  arabic.className = "surah-arabic";

  arabic.lang = "ar";

  arabic.dir = "rtl";

  arabic.textContent = surah.arabic;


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
  if (!elements.list) return;

  elements.list.innerHTML = "";

  if (elements.surahCount) {
    elements.surahCount.textContent = surahs.length;
  }

  if (!surahs.length) {
    elements.list.hidden = true;

    if (elements.empty) {
      elements.empty.hidden = false;
    }

    return;
  }

  if (elements.empty) {
    elements.empty.hidden = true;
  }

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
  if (!elements.surahSearch) return;

  const query = elements.surahSearch.value
    .trim()
    .toLowerCase();

  if (elements.clearSearch) {
    elements.clearSearch.hidden = !query;
  }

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
  elements.surahSearch?.addEventListener(
    "input",
    searchSurahs
  );

  elements.clearSearch?.addEventListener(
    "click",
    () => {
      if (!elements.surahSearch) return;

      elements.surahSearch.value = "";

      searchSurahs();

      elements.surahSearch.focus();
    }
  );
}


/* =========================================================
   OPEN PLAYER
   IMPORTANT:
   selectedReciter.key is now preserved for every reciter.
========================================================= */

function openPlayer(surah) {
  if (!selectedReciter || !selectedReciter.key) {
    showError(
      "Your reciter selection could not be confirmed. Please select a reciter again."
    );

    return;
  }

  // Preserve the selected reciter for the return journey.
  saveSelectedReciter(selectedReciter);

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

async function mp3QuranRequest(url, signal) {
  const response = await fetch(url, {
    method: "GET",
    headers: { "Accept": "application/json" },
    signal,
    cache: "no-store"
  });

  if (!response.ok) {
    throw new Error(`MP3Quran returned HTTP ${response.status}.`);
  }

  return response.json();
}


function normalizeReciterName(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}


async function loadMp3QuranRecordings(signal) {
  const base = "https://api.mp3quran.net/v4";
  const queryName = selectedReciter.mp3Name || selectedReciter.name;

  const searchResult = await mp3QuranRequest(
    `${base}/reciters?q=${encodeURIComponent(queryName)}`,
    signal
  );

  const reciters = Array.isArray(searchResult.data) ? searchResult.data : [];
  const wantedName = normalizeReciterName(queryName);

  const reciter = reciters.find(item => {
    const names = [
      normalizeReciterName(item.name_latin),
      normalizeReciterName(item.name)
    ].filter(Boolean);

    return names.some(name =>
      name === wantedName ||
      name.includes(wantedName) ||
      wantedName.includes(name)
    );
  });

  if (!reciter || !reciter.code) {
    throw new Error(`MP3Quran could not verify the catalogue entry for ${selectedReciter.name}.`);
  }

  const recitationsResult = await mp3QuranRequest(
    `${base}/recitations?reciter=${encodeURIComponent(reciter.code)}&riwayah=hafs_an_asim&style=murattal`,
    signal
  );

  const recitations = Array.isArray(recitationsResult.data)
    ? recitationsResult.data
    : [];

  const chosen = recitations.find(item =>
    item.coverage &&
    item.coverage.complete === true &&
    Array.isArray(item.coverage.surahs) &&
    item.coverage.surahs.length >= 114 &&
    item.riwayahs &&
    item.riwayahs.some(riwayah => riwayah.code === "hafs_an_asim")
  );

  if (!chosen || !chosen.code) {
    throw new Error(`${selectedReciter.name} does not have a verified complete Hafs Murattal collection in MP3Quran.`);
  }

  const detailResult = await mp3QuranRequest(
    `${base}/recitations/${chosen.code}`,
    signal
  );

  const detail = detailResult.data || {};
  const audio = detail.audio || detail;
  const audioBase = audio.base || "";
  const originalFile = audio.files && audio.files.original;
  // v4 may return files.original as either a URL string or an object
  // containing its URL. Accept both documented response representations.
  const originalPattern = typeof originalFile === "string"
    ? originalFile
    : (originalFile && typeof originalFile.url === "string"
        ? originalFile.url
        : "");

  if (!originalPattern) {
    throw new Error(`MP3Quran did not return an original audio URL pattern for ${selectedReciter.name}.`);
  }

  const coverage = chosen.coverage.surahs;
  const surahNumbers = new Set(coverage.map(Number));
  const normalizedBase = typeof audioBase === "string"
    ? (audioBase && !audioBase.endsWith("/") ? audioBase + "/" : audioBase)
    : "";

  return {
    reciterCode: reciter.code,
    recitationCode: chosen.code,
    surahNumbers,
    audioBase: normalizedBase,
    audioPattern: originalPattern
  };
}


function matchMp3QuranSurahs(chapters, collection) {
  return chapters
    .map(chapter => {
      const chapterId = Number(chapter.id);
      if (!collection.surahNumbers.has(chapterId)) return null;

      const padded = String(chapterId).padStart(3, "0");
      const filename = collection.audioPattern.replace(
        /\{surah:03d\}/g,
        padded
      );

      const audioUrl = /^https:\/\//i.test(filename)
        ? filename
        : collection.audioBase + filename;

      return {
        id: chapterId,
        name: getChapterName(chapter),
        arabic: getChapterArabic(chapter),
        translation: getChapterTranslation(chapter),
        revelation: getRevelationPlace(chapter),
        verses: Number(chapter.verses_count || 0),
        audioUrl,
        duration: 0
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.id - b.id);
}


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
    const chapterData = await apiRequest("/chapters", signal);
    if (signal.aborted) return;

    const chapters = getChapterArray(chapterData);
    let matched = [];

    if (selectedReciter.source === "mp3quran") {
      const collection = await loadMp3QuranRecordings(signal);
      if (signal.aborted) return;
      matched = matchMp3QuranSurahs(chapters, collection);
    } else {
      const audioData = await apiRequest(
        `/reciters/${selectedReciter.apiId}/chapters`,
        signal
      );
      if (signal.aborted) return;

      const recordings = getAudioArray(audioData);
      matched = matchSurahs(chapters, recordings);
    }

    if (!matched.length) {
      throw new Error("No recordings were found for this reciter.");
    }

    availableSurahs = matched;

    if (elements.surahSearch) {
      elements.surahSearch.value = "";
    }

    if (elements.clearSearch) {
      elements.clearSearch.hidden = true;
    }

    renderSurahs(availableSurahs);
    showResults();

    console.log(
      `IQRANIX: Loaded ${matched.length} Surahs for ${selectedReciter.name}.`
    );

  } catch (error) {
    if (signal.aborted) return;

    console.error("IQRANIX Quran Audio error:", error);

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
   FIX:
   Always return the reciter key together with its catalogue
   information. This works for every reciter in RECITERS.
========================================================= */

function getSelectedReciter() {
  const params = new URLSearchParams(
    window.location.search
  );

  let key = params.get("reciter");

  // Recover from the saved selection if the URL has no valid key.
  if (!key || !RECITERS[key]) {
    key = getStoredReciterKey();
  }

  if (!key || !RECITERS[key]) {
    return null;
  }

  const catalogueReciter = RECITERS[key];

  // This key property is essential for back navigation.
  return {
    ...catalogueReciter,
    key: key
  };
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

  // Keep the selection available when returning from the player.
  saveSelectedReciter(selectedReciter);

  loadReciterInformation();

  setupSearch();

  elements.retry?.addEventListener(
    "click",
    loadSurahs
  );

  loadSurahs();
}


/* =========================================================
   START
========================================================= */

if (document.readyState === "loading") {
  document.addEventListener(
    "DOMContentLoaded",
    initializeSurahPage,
    { once: true }
  );
} else {
  initializeSurahPage();
}
