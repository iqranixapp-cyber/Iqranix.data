
/* =========================================================
   IQRANIX QURAN READER
   COMPLETE MUSHAF PAGE READER
   604 Original Page Images
   No vertical scrolling • No cut verses
========================================================= */


/* =========================================================
   API CONFIGURATION
========================================================= */

const QURAN_API = "https://api.alquran.cloud/v1";

const MUSHAF_IMAGE_API =
    "https://api.islamic.app/v1/mushaf/page";

const TOTAL_PAGES = 604;

const STORAGE_KEY = "iqranix_quran_last_page";


/* =========================================================
   ELEMENTS
========================================================= */

const elements = {
    surahSelect: document.getElementById("surahSelect"),
    juzSelect: document.getElementById("juzSelect"),

    pageJuz: document.getElementById("pageJuz"),
    pageSurahName: document.getElementById("pageSurahName"),

    readerLoading: document.getElementById("readerLoading"),
    readerError: document.getElementById("readerError"),
    readerErrorMessage: document.getElementById("readerErrorMessage"),
    retryPage: document.getElementById("retryPage"),

    mushafPage: document.getElementById("mushafPage"),
    mushafPageImage: document.getElementById("mushafPageImage"),

    previousPage: document.getElementById("previousPage"),
    nextPage: document.getElementById("nextPage"),

    currentPage: document.getElementById("currentPage"),
    totalPages: document.getElementById("totalPages"),

    openReaderSettings: document.getElementById("openReaderSettings"),
    closeReaderSettings: document.getElementById("closeReaderSettings"),
    readerSettingsOverlay: document.getElementById("readerSettingsOverlay"),

    readerToast: document.getElementById("readerToast")
};


/* =========================================================
   READER STATE
========================================================= */

let currentPage = 1;

let lastRequestedPage = 1;

let pageRequestNumber = 0;

let surahs = [];

let touchStartX = 0;
let touchStartY = 0;


/* =========================================================
   HELPERS
========================================================= */

async function fetchJSON(url) {

    const response = await fetch(url);

    if (!response.ok) {
        throw new Error("Unable to retrieve Quran information.");
    }

    const result = await response.json();

    if (result.code && result.code !== 200) {
        throw new Error("The Quran service returned an error.");
    }

    return result.data;
}


function showLoading() {

    elements.readerLoading.hidden = false;
    elements.readerError.hidden = true;
    elements.mushafPage.hidden = true;

}


function showError(message) {

    elements.readerLoading.hidden = true;
    elements.mushafPage.hidden = true;
    elements.readerError.hidden = false;

    elements.readerErrorMessage.textContent =
        message || "Please check your internet connection and try again.";

}


function hideLoading() {

    elements.readerLoading.hidden = true;
    elements.readerError.hidden = true;
    elements.mushafPage.hidden = false;

}


function updateNavigationButtons() {

    elements.previousPage.disabled = currentPage <= 1;
    elements.nextPage.disabled = currentPage >= TOTAL_PAGES;

    elements.currentPage.textContent = currentPage;
    elements.totalPages.textContent = TOTAL_PAGES;

}


function saveCurrentPage() {

    try {
        localStorage.setItem(STORAGE_KEY, currentPage);
    } catch (error) {
        console.warn("Unable to save reading progress.");
    }

}


function getSavedPage() {

    try {

        const saved = Number(localStorage.getItem(STORAGE_KEY));

        if (
            Number.isInteger(saved) &&
            saved >= 1 &&
            saved <= TOTAL_PAGES
        ) {
            return saved;
        }

    } catch (error) {
        console.warn("Unable to retrieve saved reading page.");
    }

    return 1;

}


/* =========================================================
   TOAST MESSAGE
========================================================= */

let toastTimeout;

function showToast(message) {

    elements.readerToast.textContent = message;

    elements.readerToast.classList.add("show");

    clearTimeout(toastTimeout);

    toastTimeout = setTimeout(() => {
        elements.readerToast.classList.remove("show");
    }, 2500);

}


/* =========================================================
   LOAD ALL 114 SURAHS
========================================================= */

async function loadSurahs() {

    try {

        const data = await fetchJSON(
            `${QURAN_API}/surah`
        );

        surahs = data;

        elements.surahSelect.innerHTML = "";

        surahs.forEach(surah => {

            const option = document.createElement("option");

            option.value = surah.number;

            option.textContent =
                `${String(surah.number).padStart(3, "0")} ${surah.englishName}`;

            elements.surahSelect.appendChild(option);

        });

    } catch (error) {

        console.error("Surah loading error:", error);

        elements.surahSelect.innerHTML =
            '<option value="">Unable to load Surahs</option>';

    }

}


/* =========================================================
   GET MUSHAF PAGE IMAGE URL

   One complete page is loaded as one image.
   No individual verses are inserted into the page.
========================================================= */

function getMushafImageURL(pageNumber) {

    return (
        `${MUSHAF_IMAGE_API}/${pageNumber}.svg` +
        `?font=indopak&theme=light&width=1000`
    );

}


/* =========================================================
   LOAD PAGE INFORMATION

   Used only for the Surah and Juz labels.
   The displayed Quran itself remains a complete page image.
========================================================= */

async function getPageInformation(pageNumber) {

    try {

        const data = await fetchJSON(
            `${QURAN_API}/page/${pageNumber}/quran-uthmani`
        );

        const firstAyah = data.ayahs?.[0];

        if (!firstAyah) {
            return null;
        }

        return {
            surahNumber: firstAyah.surah.number,
            surahName: firstAyah.surah.englishName,
            juz: firstAyah.juz
        };

    } catch (error) {

        console.warn("Page information unavailable:", error);

        return null;

    }

}


/* =========================================================
   UPDATE PAGE INFORMATION
========================================================= */

function updatePageInformation(info) {

    if (!info) return;

    elements.pageJuz.textContent =
        `JUZ ${info.juz}`;

    elements.pageSurahName.textContent =
        `SURAH ${info.surahName.toUpperCase()}`;

    if (elements.surahSelect.options.length) {
        elements.surahSelect.value = info.surahNumber;
    }

    if (elements.juzSelect.options.length) {
        elements.juzSelect.value = info.juz;
    }

}


/* =========================================================
   LOAD A COMPLETE MUSHAF PAGE
========================================================= */

async function loadPage(pageNumber) {

    if (pageNumber < 1 || pageNumber > TOTAL_PAGES) {
        return;
    }

    const requestNumber = ++pageRequestNumber;

    lastRequestedPage = pageNumber;

    showLoading();

    const imageURL = getMushafImageURL(pageNumber);

    const imagePromise = new Promise((resolve, reject) => {

        elements.mushafPageImage.onload = () => resolve(true);

        elements.mushafPageImage.onerror = () => {
            reject(new Error("The Mushaf page image could not be loaded."));
        };

        elements.mushafPageImage.src = imageURL;

    });

    const informationPromise =
        getPageInformation(pageNumber);

    try {

        const [, pageInformation] = await Promise.all([
            imagePromise,
            informationPromise
        ]);

        if (requestNumber !== pageRequestNumber) {
            return;
        }

        currentPage = pageNumber;

        elements.mushafPageImage.alt =
            `Complete Quran Mushaf page ${pageNumber}`;

        updatePageInformation(pageInformation);

        elements.mushafPageImage.draggable = false;

        elements.mushafPageNumber &&
            (elements.mushafPageNumber.textContent = pageNumber);

        hideLoading();

        updateNavigationButtons();

        saveCurrentPage();

    } catch (error) {

        if (requestNumber !== pageRequestNumber) {
            return;
        }

        console.error("Mushaf page loading error:", error);

        showError(
            "Unable to load the Mushaf page. Please check your internet connection and try again."
        );

    }

}


/* =========================================================
   PREVIOUS PAGE
========================================================= */

function goToPreviousPage() {

    if (currentPage <= 1) return;

    loadPage(currentPage - 1);

}


/* =========================================================
   NEXT PAGE
========================================================= */

function goToNextPage() {

    if (currentPage >= TOTAL_PAGES) return;

    loadPage(currentPage + 1);

}


/* =========================================================
   SELECT SURAH

   Finds the first Mushaf page of the selected Surah.
========================================================= */

async function selectSurah(surahNumber) {

    if (!surahNumber) return;

    try {

        showLoading();

        const data = await fetchJSON(
            `${QURAN_API}/surah/${surahNumber}`
        );

        const firstAyah = data.ayahs?.[0];

        if (!firstAyah?.page) {
            throw new Error("Unable to find this Surah's page.");
        }

        await loadPage(firstAyah.page);

    } catch (error) {

        console.error("Surah selection error:", error);

        showError(
            "Unable to open this Surah. Please try again."
        );

    }

}


/* =========================================================
   SELECT JUZ

   Finds the first Mushaf page of the selected Juz.
========================================================= */

async function selectJuz(juzNumber) {

    if (!juzNumber) return;

    try {

        showLoading();

        const data = await fetchJSON(
            `${QURAN_API}/juz/${juzNumber}/quran-uthmani`
        );

        const firstAyah = data.ayahs?.[0];

        if (!firstAyah?.page) {
            throw new Error("Unable to find this Juz's page.");
        }

        await loadPage(firstAyah.page);

    } catch (error) {

        console.error("Juz selection error:", error);

        showError(
            "Unable to open this Juz. Please try again."
        );

    }

}


/* =========================================================
   SETTINGS PANEL
========================================================= */

function openSettings() {

    elements.readerSettingsOverlay.hidden = false;

}


function closeSettings() {

    elements.readerSettingsOverlay.hidden = true;

}


/* =========================================================
   SWIPE PAGE NAVIGATION

   Horizontal swipe turns the page.
   Vertical swiping does not scroll the reader.
========================================================= */

function handleTouchStart(event) {

    if (!event.touches || event.touches.length !== 1) {
        return;
    }

    touchStartX = event.touches[0].clientX;
    touchStartY = event.touches[0].clientY;

}


function handleTouchEnd(event) {

    if (!event.changedTouches || !touchStartX) {
        return;
    }

    const touchEndX = event.changedTouches[0].clientX;
    const touchEndY = event.changedTouches[0].clientY;

    const differenceX = touchEndX - touchStartX;
    const differenceY = touchEndY - touchStartY;

    touchStartX = 0;
    touchStartY = 0;

    if (
        Math.abs(differenceX) < 55 ||
        Math.abs(differenceX) < Math.abs(differenceY) * 1.3
    ) {
        return;
    }

    if (differenceX < 0) {
        goToNextPage();
    } else {
        goToPreviousPage();
    }

}


/* =========================================================
   KEYBOARD NAVIGATION
========================================================= */

document.addEventListener("keydown", event => {

    if (!elements.readerSettingsOverlay.hidden) {
        if (event.key === "Escape") {
            closeSettings();
        }
        return;
    }

    if (event.key === "ArrowRight") {
        goToNextPage();
    }

    if (event.key === "ArrowLeft") {
        goToPreviousPage();
    }

});


/* =========================================================
   EVENT LISTENERS
========================================================= */

elements.previousPage.addEventListener(
    "click",
    goToPreviousPage
);

elements.nextPage.addEventListener(
    "click",
    goToNextPage
);


elements.surahSelect.addEventListener("change", event => {

    selectSurah(Number(event.target.value));

});


elements.juzSelect.addEventListener("change", event => {

    selectJuz(Number(event.target.value));

});


elements.retryPage.addEventListener("click", () => {

    loadPage(lastRequestedPage);

});


elements.openReaderSettings.addEventListener(
    "click",
    openSettings
);


elements.closeReaderSettings.addEventListener(
    "click",
    closeSettings
);


elements.readerSettingsOverlay.addEventListener(
    "click",
    event => {

        if (event.target === elements.readerSettingsOverlay) {
            closeSettings();
        }

    }
);


/* =========================================================
   SWIPE LISTENERS
========================================================= */

elements.mushafPage.addEventListener(
    "touchstart",
    handleTouchStart,
    { passive: true }
);

elements.mushafPage.addEventListener(
    "touchend",
    handleTouchEnd,
    { passive: true }
);


/* =========================================================
   PREVENT ACCIDENTAL IMAGE DRAGGING
========================================================= */

elements.mushafPageImage.addEventListener(
    "dragstart",
    event => event.preventDefault()
);


/* =========================================================
   INITIALISE READER
========================================================= */

async function initialiseReader() {

    elements.totalPages.textContent = TOTAL_PAGES;

    await loadSurahs();

    const savedPage = getSavedPage();

    await loadPage(savedPage);

}


/* =========================================================
   START
========================================================= */

initialiseReader();
