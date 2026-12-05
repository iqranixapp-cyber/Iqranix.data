
/* =========================================
   IQRANIX — QURAN READER
   AlQuran Cloud API
   604 Mushaf Pages
========================================= */


/* =========================================
   API CONFIGURATION
========================================= */

const API_BASE = "https://api.alquran.cloud/v1";

const TOTAL_PAGES = 604;
const TOTAL_SURAHS = 114;


/* =========================================
   HTML ELEMENTS
========================================= */

const surahSelect = document.getElementById("surahSelect");

const surahEnglishName = document.getElementById("surahEnglishName");
const surahTranslation = document.getElementById("surahTranslation");
const surahArabicName = document.getElementById("surahArabicName");

const currentPageDisplay = document.getElementById("currentPage");
const totalPagesDisplay = document.getElementById("totalPages");

const previousPageButton = document.getElementById("previousPage");
const nextPageButton = document.getElementById("nextPage");

const bottomPrevious = document.getElementById("bottomPrevious");
const bottomNext = document.getElementById("bottomNext");

const readerLoading = document.getElementById("readerLoading");
const readerError = document.getElementById("readerError");
const readerErrorMessage = document.getElementById("readerErrorMessage");

const mushafPage = document.getElementById("mushafPage");

const pageSurahName = document.getElementById("pageSurahName");
const pageJuz = document.getElementById("pageJuz");
const mushafPageNumber = document.getElementById("mushafPageNumber");

const surahOpening = document.getElementById("surahOpening");
const openingArabicName = document.getElementById("openingArabicName");
const basmala = document.getElementById("basmala");

const quranText = document.getElementById("quranText");

const retryPage = document.getElementById("retryPage");

const readerSettings = document.getElementById("readerSettings");
const readerSettingsPanel = document.getElementById("readerSettingsPanel");
const closeReaderSettings = document.getElementById("closeReaderSettings");
const arabicFontSize = document.getElementById("arabicFontSize");

const readerToast = document.getElementById("readerToast");


/* =========================================
   READER STATE
========================================= */

let currentPage = 1;

let surahs = [];

let currentPageData = [];

let isLoading = false;

let toastTimeout = null;


/* =========================================
   API REQUEST
========================================= */

async function fetchQuranAPI(endpoint) {

    const response = await fetch(`${API_BASE}${endpoint}`);

    if (!response.ok) {
        throw new Error("Unable to connect to the Quran service.");
    }

    const result = await response.json();

    if (result.code !== 200 || !result.data) {
        throw new Error("The Quran service returned an invalid response.");
    }

    return result.data;
}


/* =========================================
   INITIALISE READER
========================================= */

async function initialiseReader() {

    showLoading();

    try {

        const data = await fetchQuranAPI("/surah");

        surahs = data;

        populateSurahSelector();

        await loadPage(1);

    } catch (error) {

        console.error("Quran initialisation error:", error);

        showError(
            "Unable to load Quran information. Please check your internet connection."
        );

    }

}


/* =========================================
   POPULATE SURAH SELECTOR
========================================= */

function populateSurahSelector() {

    surahSelect.innerHTML = "";

    surahs.forEach(surah => {

        const option = document.createElement("option");

        option.value = surah.number;

        option.textContent =
            `${surah.number}. ${surah.englishName}`;

        surahSelect.appendChild(option);

    });

    surahSelect.value = "1";

    updateSurahInformation(surahs[0]);

}


/* =========================================
   UPDATE SURAH INFORMATION
========================================= */

function updateSurahInformation(surah) {

    if (!surah) return;

    surahEnglishName.textContent = surah.englishName;

    surahTranslation.textContent = surah.englishNameTranslation;

    surahArabicName.textContent = surah.name;

}


/* =========================================
   LOAD MUSHAF PAGE
========================================= */

async function loadPage(pageNumber, direction = null) {

    if (isLoading) return;

    if (pageNumber < 1 || pageNumber > TOTAL_PAGES) {
        return;
    }

    isLoading = true;

    showLoading();

    try {

        const data = await fetchQuranAPI(
            `/page/${pageNumber}/quran-uthmani`
        );

        if (!data.ayahs || data.ayahs.length === 0) {
            throw new Error("No Quran verses were found on this page.");
        }

        currentPage = pageNumber;

        currentPageData = data.ayahs;

        renderMushafPage(data);

        updatePageControls();

        updateSelectedSurah(data.ayahs);

        hideLoading();

        if (direction) {
            animatePageTurn(direction);
        }

    } catch (error) {

        console.error("Page loading error:", error);

        showError(
            "We could not load this Quran page. Please try again."
        );

    } finally {

        isLoading = false;

    }

}


/* =========================================
   RENDER MUSHAF PAGE
========================================= */

function renderMushafPage(data) {

    const ayahs = data.ayahs;

    quranText.innerHTML = "";

    const firstAyah = ayahs[0];

    const firstSurah = firstAyah.surah;

    const surahNumber = firstSurah.number;

    const startsNewSurah = firstAyah.numberInSurah === 1;

    /* Page header */

    const surahNames = [
        ...new Set(
            ayahs.map(ayah => ayah.surah.name)
        )
    ];

    pageSurahName.textContent = surahNames.join(" • ");

    pageJuz.textContent = `Juz ${firstAyah.juz}`;

    /* Surah opening */

    if (
        startsNewSurah &&
        surahNumber !== 1 &&
        surahNumber !== 9
    ) {

        surahOpening.hidden = false;

        openingArabicName.textContent = firstSurah.name;

        basmala.hidden = false;

    } else {

        surahOpening.hidden = true;

    }

    /* Quran verses */

    ayahs.forEach((ayah, index) => {

        const verseText = document.createTextNode(
            ayah.text + " "
        );

        quranText.appendChild(verseText);

        const marker = document.createElement("span");

        marker.className = "ayah-number";

        marker.textContent = convertToArabicNumbers(
            ayah.numberInSurah
        );

        marker.setAttribute(
            "aria-label",
            `Ayah ${ayah.numberInSurah}`
        );

        quranText.appendChild(marker);

        if (index !== ayahs.length - 1) {

            quranText.appendChild(
                document.createTextNode(" ")
            );

        }

    });

    /* Page number */

    currentPageDisplay.textContent = currentPage;

    mushafPageNumber.textContent = currentPage;

    totalPagesDisplay.textContent = `OF ${TOTAL_PAGES}`;

    mushafPage.hidden = false;

    readerError.hidden = true;

}


/* =========================================
   ARABIC NUMBERS
========================================= */

function convertToArabicNumbers(number) {

    const arabicNumbers = [
        "٠", "١", "٢", "٣", "٤",
        "٥", "٦", "٧", "٨", "٩"
    ];

    return String(number).replace(
        /\d/g,
        digit => arabicNumbers[Number(digit)]
    );

}


/* =========================================
   UPDATE SELECTED SURAH
========================================= */

function updateSelectedSurah(ayahs) {

    if (!ayahs.length) return;

    const surahNumber = ayahs[0].surah.number;

    surahSelect.value = String(surahNumber);

    const selectedSurah = surahs.find(
        surah => surah.number === surahNumber
    );

    updateSurahInformation(selectedSurah);

}


/* =========================================
   SURAH SELECTION
========================================= */

async function selectSurah(surahNumber) {

    const surah = surahs.find(
        item => item.number === Number(surahNumber)
    );

    if (!surah) return;

    updateSurahInformation(surah);

    showToast(`Opening ${surah.englishName}...`);

    try {

        const data = await fetchQuranAPI(
            `/surah/${surah.number}/quran-uthmani`
        );

        if (!data.ayahs || !data.ayahs.length) {
            throw new Error("Surah information unavailable.");
        }

        const startingPage = data.ayahs[0].page;

        await loadPage(startingPage);

    } catch (error) {

        console.error("Surah selection error:", error);

        showToast("Unable to open this Surah. Please try again.");

    }

}


/* =========================================
   NEXT PAGE
========================================= */

function nextPage() {

    if (currentPage >= TOTAL_PAGES) {

        showToast("You have reached the final Quran page.");

        return;

    }

    loadPage(currentPage + 1, "next");

}


/* =========================================
   PREVIOUS PAGE
========================================= */

function previousPage() {

    if (currentPage <= 1) {

        showToast("You are already on the first page.");

        return;

    }

    loadPage(currentPage - 1, "previous");

}


/* =========================================
   PAGE CONTROL STATES
========================================= */

function updatePageControls() {

    const isFirstPage = currentPage === 1;

    const isLastPage = currentPage === TOTAL_PAGES;

    previousPageButton.disabled = isFirstPage;

    bottomPrevious.disabled = isFirstPage;

    nextPageButton.disabled = isLastPage;

    bottomNext.disabled = isLastPage;

}


/* =========================================
   PAGE TURN ANIMATION
========================================= */

function animatePageTurn(direction) {

    mushafPage.classList.remove(
        "page-turn-next",
        "page-turn-previous"
    );

    void mushafPage.offsetWidth;

    mushafPage.classList.add(
        direction === "next"
            ? "page-turn-next"
            : "page-turn-previous"
    );

}


/* =========================================
   LOADING DISPLAY
========================================= */

function showLoading() {

    readerLoading.hidden = false;

    readerError.hidden = true;

    mushafPage.hidden = true;

}


function hideLoading() {

    readerLoading.hidden = true;

}


/* =========================================
   ERROR DISPLAY
========================================= */

function showError(message) {

    readerLoading.hidden = true;

    mushafPage.hidden = true;

    readerError.hidden = false;

    readerErrorMessage.textContent = message;

}


/* =========================================
   RETRY PAGE
========================================= */

retryPage.addEventListener("click", () => {

    loadPage(currentPage);

});


/* =========================================
   SURAH SELECT EVENT
========================================= */

surahSelect.addEventListener("change", event => {

    selectSurah(event.target.value);

});


/* =========================================
   PAGE BUTTON EVENTS
========================================= */

nextPageButton.addEventListener("click", nextPage);

bottomNext.addEventListener("click", nextPage);

previousPageButton.addEventListener("click", previousPage);

bottomPrevious.addEventListener("click", previousPage);


/* =========================================
   SIDEWAYS SWIPING
========================================= */

let touchStartX = 0;

let touchStartY = 0;

let touchEndX = 0;

let touchEndY = 0;

const SWIPE_THRESHOLD = 55;


mushafPage.addEventListener("touchstart", event => {

    const touch = event.changedTouches[0];

    touchStartX = touch.screenX;

    touchStartY = touch.screenY;

}, { passive: true });


mushafPage.addEventListener("touchend", event => {

    const touch = event.changedTouches[0];

    touchEndX = touch.screenX;

    touchEndY = touch.screenY;

    handleSwipe();

}, { passive: true });


function handleSwipe() {

    const differenceX = touchEndX - touchStartX;

    const differenceY = touchEndY - touchStartY;

    if (Math.abs(differenceX) < SWIPE_THRESHOLD) {
        return;
    }

    /* Ignore vertical gestures */

    if (Math.abs(differenceY) > Math.abs(differenceX)) {
        return;
    }

    /*
       Arabic reading direction:
       Swipe left = next page.
       Swipe right = previous page.
    */

    if (differenceX < 0) {

        nextPage();

    } else {

        previousPage();

    }

}


/* =========================================
   KEYBOARD PAGE NAVIGATION
========================================= */

document.addEventListener("keydown", event => {

    if (
        event.target.tagName === "INPUT" ||
        event.target.tagName === "SELECT"
    ) {
        return;
    }

    if (event.key === "ArrowLeft") {

        nextPage();

    }

    if (event.key === "ArrowRight") {

        previousPage();

    }

});


/* =========================================
   READER SETTINGS
========================================= */

readerSettings.addEventListener("click", () => {

    readerSettingsPanel.hidden = false;

});


closeReaderSettings.addEventListener("click", () => {

    readerSettingsPanel.hidden = true;

});


readerSettingsPanel.addEventListener("click", event => {

    if (event.target === readerSettingsPanel) {

        readerSettingsPanel.hidden = true;

    }

});


/* =========================================
   ARABIC FONT SIZE
========================================= */

arabicFontSize.addEventListener("input", event => {

    const size = Number(event.target.value);

    quranText.style.fontSize = `${size}px`;

});


/* =========================================
   TOAST NOTIFICATION
========================================= */

function showToast(message) {

    readerToast.textContent = message;

    readerToast.classList.add("show");

    clearTimeout(toastTimeout);

    toastTimeout = setTimeout(() => {

        readerToast.classList.remove("show");

    }, 2500);

}


/* =========================================
   START READER
========================================= */

initialiseReader();
