
/* =========================================================
   IQRANIX — ORIGINAL MUSHAF READER
   604 complete Mushaf pages
   Fixed page • No cropping • Horizontal page turning
========================================================= */

const QURAN_API = "https://api.alquran.cloud/v1";

const MUSHAF_API = "https://api.islamic.app/v1/mushaf/page";

const TOTAL_PAGES = 604;
const STORAGE_KEY = "iqranix_last_mushaf_page";

/* =========================================================
   ELEMENTS
========================================================= */

const el = {
    surahSelect: document.getElementById("surahSelect"),
    juzSelect: document.getElementById("juzSelect"),

    pageJuz: document.getElementById("pageJuz"),
    pageSurahName: document.getElementById("pageSurahName"),

    loading: document.getElementById("readerLoading"),
    error: document.getElementById("readerError"),
    errorMessage: document.getElementById("readerErrorMessage"),
    retry: document.getElementById("retryPage"),

    page: document.getElementById("mushafPage"),
    image: document.getElementById("mushafPageImage"),

    previous: document.getElementById("previousPage"),
    next: document.getElementById("nextPage"),

    current: document.getElementById("currentPage"),
    total: document.getElementById("totalPages"),

    settingsOpen: document.getElementById("openReaderSettings"),
    settingsClose: document.getElementById("closeReaderSettings"),
    settingsOverlay: document.getElementById("readerSettingsOverlay"),

    toast: document.getElementById("readerToast")
};


/* =========================================================
   STATE
========================================================= */

let currentPage = 1;
let requestedPage = 1;
let requestId = 0;

let touchStartX = 0;
let touchStartY = 0;

let toastTimer;


/* =========================================================
   API HELPER
========================================================= */

async function getJSON(url) {

    const response = await fetch(url);

    if (!response.ok) {
        throw new Error("Quran information could not be loaded.");
    }

    const result = await response.json();

    if (result.code !== 200) {
        throw new Error("The Quran service returned an error.");
    }

    return result.data;
}


/* =========================================================
   PAGE IMAGE ADDRESS

   One SVG contains the entire printed Mushaf page.
========================================================= */

function getPageImageURL(pageNumber) {

    return (
        `${MUSHAF_API}/${pageNumber}.svg` +
        "?font=indopak&theme=light&width=1000"
    );

}


/* =========================================================
   PAGE INFORMATION
========================================================= */

async function getPageInfo(pageNumber) {

    const data = await getJSON(
        `${QURAN_API}/page/${pageNumber}/quran-uthmani`
    );

    const firstAyah = data.ayahs?.[0];

    if (!firstAyah) {
        throw new Error("Page information is unavailable.");
    }

    return {
        surahNumber: firstAyah.surah.number,
        surahName: firstAyah.surah.englishName,
        juz: firstAyah.juz
    };

}


/* =========================================================
   LOADING AND ERROR DISPLAY
========================================================= */

function showLoading() {

    el.loading.hidden = false;
    el.error.hidden = true;
    el.page.hidden = true;

}


function showError(message) {

    el.loading.hidden = true;
    el.page.hidden = true;
    el.error.hidden = false;

    el.errorMessage.textContent = message;

}


function showPage() {

    el.loading.hidden = true;
    el.error.hidden = true;
    el.page.hidden = false;

}


/* =========================================================
   LOAD SURAH LIST
========================================================= */

async function loadSurahs() {

    const surahs = await getJSON(`${QURAN_API}/surah`);

    el.surahSelect.innerHTML = "";

    surahs.forEach(surah => {

        const option = document.createElement("option");

        option.value = surah.number;

        option.textContent =
            `${String(surah.number).padStart(3, "0")} ${surah.englishName}`;

        el.surahSelect.appendChild(option);

    });

}


/* =========================================================
   UPDATE PAGE LABELS
========================================================= */

function updatePageLabels(info) {

    el.pageJuz.textContent = `JUZ ${info.juz}`;

    el.pageSurahName.textContent =
        `SURAH ${info.surahName.toUpperCase()}`;

    el.surahSelect.value = String(info.surahNumber);

    el.juzSelect.value = String(info.juz);

}


/* =========================================================
   UPDATE PAGE BUTTONS
========================================================= */

function updateControls() {

    el.current.textContent = currentPage;
    el.total.textContent = TOTAL_PAGES;

    el.previous.disabled = currentPage === 1;
    el.next.disabled = currentPage === TOTAL_PAGES;

}


/* =========================================================
   SAVE READING POSITION
========================================================= */

function saveProgress() {

    try {
        localStorage.setItem(STORAGE_KEY, String(currentPage));
    } catch (error) {
        console.warn("Reading position could not be saved.");
    }

}


function getSavedPage() {

    try {

        const saved = Number(
            localStorage.getItem(STORAGE_KEY)
        );

        if (
            Number.isInteger(saved) &&
            saved >= 1 &&
            saved <= TOTAL_PAGES
        ) {
            return saved;
        }

    } catch (error) {
        console.warn("Saved page could not be retrieved.");
    }

    return 1;

}


/* =========================================================
   LOAD COMPLETE PAGE

   The image is never split into verses or rearranged.
========================================================= */

async function loadPage(pageNumber) {

    if (
        !Number.isInteger(pageNumber) ||
        pageNumber < 1 ||
        pageNumber > TOTAL_PAGES
    ) {
        return;
    }

    const thisRequest = ++requestId;

    requestedPage = pageNumber;

    showLoading();

    try {

        const imageURL = getPageImageURL(pageNumber);

        const imagePromise = new Promise((resolve, reject) => {

            const image = new Image();

            image.onload = () => resolve(image);

            image.onerror = () => {
                reject(new Error("The Mushaf page image failed to load."));
            };

            image.src = imageURL;

        });

        const infoPromise = getPageInfo(pageNumber);

        const [loadedImage, info] = await Promise.all([
            imagePromise,
            infoPromise
        ]);

        if (thisRequest !== requestId) return;

        /*
         * Display the complete page image.
         */

        el.image.src = loadedImage.src;

        el.image.alt =
            `Complete Mushaf page ${pageNumber}`;

        currentPage = pageNumber;

        updatePageLabels(info);
        updateControls();
        saveProgress();

        showPage();

        /*
         * Prepare the next page in the background.
         */

        preloadPage(currentPage + 1);

    } catch (error) {

        if (thisRequest !== requestId) return;

        console.error("Mushaf reader:", error);

        showError(
            "The complete Mushaf page could not be loaded. Check your connection and try again."
        );

    }

}


/* =========================================================
   PRELOAD NEIGHBOURING PAGE
========================================================= */

function preloadPage(pageNumber) {

    if (pageNumber < 1 || pageNumber > TOTAL_PAGES) {
        return;
    }

    const image = new Image();

    image.src = getPageImageURL(pageNumber);

}


/* =========================================================
   PAGE TURNING
========================================================= */

function nextPage() {

    if (currentPage < TOTAL_PAGES) {
        loadPage(currentPage + 1);
    }

}


function previousPage() {

    if (currentPage > 1) {
        loadPage(currentPage - 1);
    }

}


/* =========================================================
   SELECT SURAH
========================================================= */

async function selectSurah(number) {

    if (!number) return;

    showLoading();

    try {

        const data = await getJSON(
            `${QURAN_API}/surah/${number}`
        );

        const firstAyah = data.ayahs?.[0];

        if (!firstAyah?.page) {
            throw new Error("Surah page not found.");
        }

        await loadPage(firstAyah.page);

    } catch (error) {

        console.error(error);

        showError("Unable to open this Surah. Please try again.");

    }

}


/* =========================================================
   SELECT JUZ
========================================================= */

async function selectJuz(number) {

    if (!number) return;

    showLoading();

    try {

        const data = await getJSON(
            `${QURAN_API}/juz/${number}/quran-uthmani`
        );

        const firstAyah = data.ayahs?.[0];

        if (!firstAyah?.page) {
            throw new Error("Juz page not found.");
        }

        await loadPage(firstAyah.page);

    } catch (error) {

        console.error(error);

        showError("Unable to open this Juz. Please try again.");

    }

}


/* =========================================================
   SETTINGS
========================================================= */

function openSettings() {
    el.settingsOverlay.hidden = false;
}

function closeSettings() {
    el.settingsOverlay.hidden = true;
}


/* =========================================================
   TOAST
========================================================= */

function showToast(message) {

    el.toast.textContent = message;
    el.toast.classList.add("show");

    clearTimeout(toastTimer);

    toastTimer = setTimeout(() => {
        el.toast.classList.remove("show");
    }, 2500);

}


/* =========================================================
   SWIPE GESTURES
========================================================= */

function touchStart(event) {

    if (event.touches.length !== 1) return;

    touchStartX = event.touches[0].clientX;
    touchStartY = event.touches[0].clientY;

}


function touchEnd(event) {

    if (!touchStartX) return;

    const endX = event.changedTouches[0].clientX;
    const endY = event.changedTouches[0].clientY;

    const differenceX = endX - touchStartX;
    const differenceY = endY - touchStartY;

    touchStartX = 0;
    touchStartY = 0;

    if (Math.abs(differenceX) < 55) return;

    if (Math.abs(differenceX) <= Math.abs(differenceY)) return;

    if (differenceX < 0) {
        nextPage();
    } else {
        previousPage();
    }

}


/* =========================================================
   EVENT LISTENERS
========================================================= */

el.previous.addEventListener("click", previousPage);

el.next.addEventListener("click", nextPage);

el.surahSelect.addEventListener("change", event => {
    selectSurah(Number(event.target.value));
});

el.juzSelect.addEventListener("change", event => {
    selectJuz(Number(event.target.value));
});

el.retry.addEventListener("click", () => {
    loadPage(requestedPage);
});

el.settingsOpen.addEventListener("click", openSettings);

el.settingsClose.addEventListener("click", closeSettings);

el.settingsOverlay.addEventListener("click", event => {

    if (event.target === el.settingsOverlay) {
        closeSettings();
    }

});

el.page.addEventListener("touchstart", touchStart, {
    passive: true
});

el.page.addEventListener("touchend", touchEnd, {
    passive: true
});

el.image.addEventListener("dragstart", event => {
    event.preventDefault();
});


/* =========================================================
   KEYBOARD PAGE TURNING
========================================================= */

document.addEventListener("keydown", event => {

    if (!el.settingsOverlay.hidden) {

        if (event.key === "Escape") {
            closeSettings();
        }

        return;
    }

    if (event.key === "ArrowRight") nextPage();

    if (event.key === "ArrowLeft") previousPage();

});


/* =========================================================
   START READER
========================================================= */

async function startReader() {

    el.total.textContent = TOTAL_PAGES;

    showLoading();

    try {

        await loadSurahs();

        await loadPage(getSavedPage());

    } catch (error) {

        console.error(error);

        showError(
            "The Quran reader could not start. Please refresh and try again."
        );

    }

}

startReader();
