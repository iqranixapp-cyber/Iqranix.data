
/* =========================================================
   IQRANIX — QURAN AUDIO SURAH COLLECTION
   API: MP3Quran v3
   Purpose: Reciter matching + available Surahs + audio URLs
========================================================= */

"use strict";


/* =========================================================
   API CONFIGURATION
========================================================= */

const API_BASE = "https://mp3quran.net/api/v3";

const API_ENDPOINTS = {
    reciters: `${API_BASE}/reciters?language=eng`,
    surahsEnglish: `${API_BASE}/suwar?language=eng`,
    surahsArabic: `${API_BASE}/suwar?language=ar`
};


/* =========================================================
   IQRANIX RECITER COLLECTION

   These keys must match the links in quran-audio.html.
========================================================= */

const RECITERS = {

    yasser: {
        name: "Yasser Al-Dosari",
        country: "Saudi Arabia",
        image: "reciter-yasser-al-dosari.jpg",
        aliases: [
            "Yasser Al Dosari",
            "Yasser Al-Dossari",
            "ياسر الدوسري"
        ]
    },

    abdulbasit: {
        name: "Abdul Basit Abdul Samad",
        country: "Egypt",
        image: "reciter-abdul-basit.jpg",
        aliases: [
            "Abdulbasit Abdulsamad",
            "Abdul Basit Abdus Samad",
            "عبد الباسط عبد الصمد"
        ]
    },

    mishary: {
        name: "Mishary Rashid Alafasy",
        country: "Kuwait",
        image: "reciter-mishary-alafasy.jpg",
        aliases: [
            "Mishary Alafasy",
            "Mishary Rashid Al Afasy",
            "مشاري العفاسي"
        ]
    },

    sudais: {
        name: "Abdul Rahman Al-Sudais",
        country: "Saudi Arabia",
        image: "reciter-sudais.jpg",
        aliases: [
            "Abdurrahman As Sudais",
            "Abdul Rahman As Sudais",
            "Abdulrahman Al Sudais",
            "عبدالرحمن السديس"
        ]
    },

    shuraim: {
        name: "Saud Al-Shuraim",
        country: "Saudi Arabia",
        image: "reciter-shuraim.jpg",
        aliases: [
            "Saud Al Shuraim",
            "Saud Alshuraim",
            "سعود الشريم"
        ]
    },

    maher: {
        name: "Maher Al-Muaiqly",
        country: "Saudi Arabia",
        image: "reciter-maher-al-muaiqly.jpg",
        aliases: [
            "Maher Al Muaiqly",
            "Maher Al Mueaqly",
            "Maher Al-Mueaqly",
            "ماهر المعيقلي"
        ]
    },

    badr: {
        name: "Badr Al-Turki",
        country: "Saudi Arabia",
        image: "reciter-badr-al-turki.jpg",
        aliases: [
            "Badr Al Turki",
            "Badr Al-Turky",
            "بدر التركي"
        ]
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

    surahList: document.getElementById("surahList"),
    surahLoading: document.getElementById("surahLoading"),
    surahError: document.getElementById("surahError"),
    surahErrorMessage: document.getElementById("surahErrorMessage"),
    surahEmpty: document.getElementById("surahEmpty"),

    retrySurahs: document.getElementById("retrySurahs")
};


/* =========================================================
   PAGE STATE
========================================================= */

let selectedReciterKey = null;
let selectedReciter = null;
let selectedApiReciter = null;
let selectedMoshaf = null;

let allSurahs = [];
let availableSurahs = [];


/* =========================================================
   TEXT NORMALIZATION
========================================================= */

function normalizeName(value) {

    return String(value || "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[’']/g, "")
        .replace(/[^a-z0-9\u0600-\u06FF]/g, "");

}


/* =========================================================
   URL PARAMETERS
========================================================= */

function getSelectedReciterKey() {

    const params = new URLSearchParams(window.location.search);

    const urlReciter = params.get("reciter");

    if (urlReciter && RECITERS[urlReciter]) {
        return urlReciter;
    }

    // Fallback to the selection saved on the first page.
    const savedReciter = sessionStorage.getItem(
        "iqranixSelectedReciter"
    );

    if (savedReciter && RECITERS[savedReciter]) {
        return savedReciter;
    }

    return null;

}


/* =========================================================
   DISPLAY HELPERS
========================================================= */

function showLoading() {

    elements.surahLoading.hidden = false;
    elements.surahError.hidden = true;
    elements.surahEmpty.hidden = true;

    elements.surahList.innerHTML = "";

}


function hideLoading() {

    elements.surahLoading.hidden = true;

}


function showError(message) {

    hideLoading();

    elements.surahList.innerHTML = "";
    elements.surahEmpty.hidden = true;

    elements.surahErrorMessage.textContent = message;
    elements.surahError.hidden = false;

}


function hideError() {

    elements.surahError.hidden = true;

}


/* =========================================================
   RECITER PROFILE
========================================================= */

function loadReciterProfile() {

    elements.reciterName.textContent = selectedReciter.name;

    elements.reciterCountry.textContent =
        `Quran recitations · ${selectedReciter.country}`;

    elements.reciterImage.alt =
        `${selectedReciter.name} portrait`;

    elements.reciterImageFallback.textContent =
        selectedReciter.name
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 2)
            .map(word => word[0])
            .join("")
            .toUpperCase();

    elements.reciterImageFallback.style.display = "none";
    elements.reciterImage.style.display = "block";

    elements.reciterImage.onerror = function () {

        this.style.display = "none";

        elements.reciterImageFallback.style.display = "flex";

    };

    elements.reciterImage.src = selectedReciter.image;

}


/* =========================================================
   FETCH API DATA
========================================================= */

async function fetchJSON(url) {

    const response = await fetch(url, {
        method: "GET",
        headers: {
            "Accept": "application/json"
        }
    });

    if (!response.ok) {
        throw new Error(
            `API request failed (${response.status}).`
        );
    }

    return await response.json();

}


/* =========================================================
   MATCH RECITER WITH API CATALOGUE

   We use names and aliases instead of invented IDs.
========================================================= */

function findMatchingReciter(apiReciters) {

    const targetNames = [
        selectedReciter.name,
        ...selectedReciter.aliases
    ].map(normalizeName);

    const matches = apiReciters.filter(reciter => {

        const apiName = normalizeName(reciter.name);

        return targetNames.some(target => {

            return apiName === target;

        });

    });

    if (matches.length === 0) {
        return null;
    }

    return matches[0];

}


/* =========================================================
   SELECT BEST AVAILABLE RECITATION

   Prefer the recording with the largest available
   Surah collection. Do not invent missing Surahs.
========================================================= */

function selectBestMoshaf(apiReciter) {

    if (
        !apiReciter ||
        !Array.isArray(apiReciter.moshaf) ||
        apiReciter.moshaf.length === 0
    ) {
        return null;
    }

    const validMoshafs = apiReciter.moshaf.filter(moshaf => {

        return (
            moshaf.server &&
            moshaf.surah_list
        );

    });

    if (validMoshafs.length === 0) {
        return null;
    }

    validMoshafs.sort((a, b) => {

        const countA = Number(a.surah_total) || 0;
        const countB = Number(b.surah_total) || 0;

        return countB - countA;

    });

    return validMoshafs[0];

}


/* =========================================================
   PREPARE SURAH DATA
========================================================= */

function prepareSurahs(englishData, arabicData, moshaf) {

    const englishSurahs = englishData.suwar || [];
    const arabicSurahs = arabicData.suwar || [];

    const arabicMap = new Map();

    arabicSurahs.forEach(surah => {

        arabicMap.set(Number(surah.id), surah);

    });

    // Only include Surahs actually listed for this recitation.
    const availableIds = String(moshaf.surah_list)
        .split(",")
        .map(value => Number(value.trim()))
        .filter(value => Number.isInteger(value) && value >= 1 && value <= 114);

    const uniqueIds = [...new Set(availableIds)];

    return uniqueIds
        .map(id => {

            const english = englishSurahs.find(
                item => Number(item.id) === id
            );

            const arabic = arabicMap.get(id);

            if (!english) {
                return null;
            }

            return {
                id: id,
                name: String(english.name || `Surah ${id}`).trim(),
                arabicName: String(arabic?.name || "").trim(),
                revelation:
                    Number(english.makkia) === 1
                        ? "Makki"
                        : "Madani"
            };

        })
        .filter(Boolean)
        .sort((a, b) => a.id - b.id);

}


/* =========================================================
   CREATE SURAH CARD
========================================================= */

function createSurahCard(surah) {

    const card = document.createElement("button");

    card.type = "button";
    card.className = "surah-card";

    card.setAttribute(
        "aria-label",
        `Play Surah ${surah.name}`
    );

    const number = document.createElement("div");
    number.className = "surah-number";
    number.textContent = String(surah.id).padStart(2, "0");

    const details = document.createElement("div");
    details.className = "surah-details";

    const title = document.createElement("h3");
    title.textContent = surah.name;

    const description = document.createElement("p");
    description.textContent =
        `${surah.revelation} · Surah ${surah.id}`;

    details.append(title, description);

    const arabic = document.createElement("div");
    arabic.className = "surah-arabic";
    arabic.dir = "rtl";
    arabic.lang = "ar";
    arabic.textContent = surah.arabicName;

    const play = document.createElement("div");
    play.className = "surah-play-icon";
    play.textContent = "▶";

    card.append(number, details);

    if (surah.arabicName) {
        card.append(arabic);
    }

    card.append(play);

    card.addEventListener("click", () => {

        openSurahPlayer(surah);

    });

    return card;

}


/* =========================================================
   DISPLAY SURAH COLLECTION
========================================================= */

function renderSurahs(surahs) {

    elements.surahList.innerHTML = "";

    elements.surahEmpty.hidden = surahs.length !== 0;

    elements.surahCount.textContent = surahs.length;

    if (surahs.length === 0) {
        return;
    }

    const fragment = document.createDocumentFragment();

    surahs.forEach(surah => {

        fragment.appendChild(
            createSurahCard(surah)
        );

    });

    elements.surahList.appendChild(fragment);

}


/* =========================================================
   SEARCH SURAH
========================================================= */

function searchSurahs() {

    const query = elements.surahSearch.value
        .trim()
        .toLowerCase();

    elements.clearSearch.hidden = query.length === 0;

    if (!query) {

        renderSurahs(availableSurahs);
        return;

    }

    const normalizedQuery = normalizeName(query);

    const filtered = availableSurahs.filter(surah => {

        const englishName = surah.name.toLowerCase();
        const arabicName = normalizeName(surah.arabicName);
        const number = String(surah.id);

        return (
            englishName.includes(query) ||
            arabicName.includes(normalizedQuery) ||
            number === query
        );

    });

    renderSurahs(filtered);

}


/* =========================================================
   CLEAR SEARCH
========================================================= */

function clearSearch() {

    elements.surahSearch.value = "";

    elements.clearSearch.hidden = true;

    renderSurahs(availableSurahs);

    elements.surahSearch.focus();

}


/* =========================================================
   OPEN AUDIO PLAYER

   The next page will read these URL parameters.
========================================================= */

function openSurahPlayer(surah) {

    if (!selectedReciter || !selectedApiReciter || !selectedMoshaf) {
        return;
    }

    const server = String(selectedMoshaf.server)
        .replace(/\/+$/, "") + "/";

    const audioUrl =
        server + String(surah.id).padStart(3, "0") + ".mp3";

    const params = new URLSearchParams({

        reciter: selectedReciterKey,

        reciterName: selectedReciter.name,

        reciterImage: selectedReciter.image,

        surah: String(surah.id),

        surahName: surah.name,

        surahArabic: surah.arabicName,

        audio: audioUrl,

        moshafId: String(selectedMoshaf.id),

        moshafName: String(selectedMoshaf.name || "")

    });

    window.location.href =
        `quran-audio-player.html?${params.toString()}`;

}


/* =========================================================
   LOAD RECITER AND SURAH COLLECTION
========================================================= */

async function loadSurahCollection() {

    showLoading();

    try {

        const [
            recitersData,
            englishSurahsData,
            arabicSurahsData
        ] = await Promise.all([

            fetchJSON(API_ENDPOINTS.reciters),

            fetchJSON(API_ENDPOINTS.surahsEnglish),

            fetchJSON(API_ENDPOINTS.surahsArabic)

        ]);

        const apiReciters = recitersData.reciters || [];

        if (!Array.isArray(apiReciters) || apiReciters.length === 0) {
            throw new Error("The reciter catalogue is currently unavailable.");
        }

        // Match the selected reciter by name.
        selectedApiReciter = findMatchingReciter(apiReciters);

        if (!selectedApiReciter) {

            throw new Error(
                `${selectedReciter.name} could not be matched in the MP3Quran catalogue. We have not substituted another reciter.`
            );

        }

        // Choose an actual available recitation.
        selectedMoshaf = selectBestMoshaf(selectedApiReciter);

        if (!selectedMoshaf) {

            throw new Error(
                `No usable Surah audio collection was returned for ${selectedReciter.name}.`
            );

        }

        // Prepare only the Surahs supplied by the API.
        allSurahs = prepareSurahs(
            englishSurahsData,
            arabicSurahsData,
            selectedMoshaf
        );

        availableSurahs = allSurahs;

        if (availableSurahs.length === 0) {

            throw new Error(
                "No Surah recordings were returned for this recitation."
            );

        }

        hideLoading();
        hideError();

        renderSurahs(availableSurahs);

        console.info(
            `IQRANIX: Loaded ${availableSurahs.length} Surahs for ${selectedReciter.name}.`
        );

        console.info(
            "Selected recitation:",
            selectedMoshaf.name
        );

    } catch (error) {

        console.error("IQRANIX Quran Audio:", error);

        showError(
            error.message ||
            "Something went wrong while loading the Surah collection."
        );

    }

}


/* =========================================================
   EVENT LISTENERS
========================================================= */

function setupEventListeners() {

    elements.surahSearch.addEventListener(
        "input",
        searchSurahs
    );

    elements.clearSearch.addEventListener(
        "click",
        clearSearch
    );

    elements.retrySurahs.addEventListener(
        "click",
        loadSurahCollection
    );

}


/* =========================================================
   INITIALIZE PAGE
========================================================= */

function initializeQuranSurahs() {

    selectedReciterKey = getSelectedReciterKey();

    if (!selectedReciterKey) {

        window.location.replace("quran-audio.html");

        return;

    }

    selectedReciter = RECITERS[selectedReciterKey];

    loadReciterProfile();

    setupEventListeners();

    loadSurahCollection();

}


/* =========================================================
   START
========================================================= */

document.addEventListener(
    "DOMContentLoaded",
    initializeQuranSurahs
);
