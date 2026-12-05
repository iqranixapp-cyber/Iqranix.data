
/* =========================================================
   IQRANIX QURAN READER
   AlQuran Cloud API
   604 Quran pages | Uthmani Arabic
========================================================= */

const API_BASE = "https://api.alquran.cloud/v1";
const TOTAL_PAGES = 604;


/* =========================================================
   ELEMENTS
========================================================= */

const el = {
    surahSelect: document.getElementById("surahSelect"),
    juzSelect: document.getElementById("juzSelect"),

    pageSurahName: document.getElementById("pageSurahName"),
    pageJuz: document.getElementById("pageJuz"),

    // FIX: This element was missing in the previous JS.
    mushafContainer: document.getElementById("mushafContainer"),

    mushafPage: document.getElementById("mushafPage"),
    mushafPageNumber: document.getElementById("mushafPageNumber"),
    surahHeading: document.getElementById("surahHeading"),
    surahHeadingName: document.getElementById("surahHeadingName"),
    basmalah: document.getElementById("basmalah"),
    mushafText: document.getElementById("mushafText"),

    readerLoading: document.getElementById("readerLoading"),
    readerError: document.getElementById("readerError"),
    readerErrorMessage: document.getElementById("readerErrorMessage"),
    retryPage: document.getElementById("retryPage"),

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
   CHECK REQUIRED HTML ELEMENTS
========================================================= */

const requiredElements = [
    "surahSelect",
    "juzSelect",
    "mushafContainer",
    "mushafPage",
    "mushafPageNumber",
    "surahHeading",
    "surahHeadingName",
    "basmalah",
    "mushafText",
    "readerLoading",
    "readerError",
    "readerErrorMessage",
    "retryPage",
    "previousPage",
    "nextPage",
    "currentPage",
    "totalPages",
    "pageSurahName",
    "pageJuz"
];

const missingElements = requiredElements.filter(
    name => !el[name]
);

if (missingElements.length) {
    console.error(
        "IQRANIX Quran Reader: Missing HTML elements:",
        missingElements
    );
}


/* =========================================================
   STATE
========================================================= */

let currentPage = 1;

let surahList = [];

const pageCache = new Map();
const surahCache = new Map();
const juzCache = new Map();

let activeController = null;
let navigationToken = 0;

let toastTimeout = null;

let touchStartX = 0;
let touchStartY = 0;


/* =========================================================
   API REQUEST
========================================================= */

async function apiRequest(endpoint, signal) {

    const response = await fetch(
        `${API_BASE}${endpoint}`,
        {
            method: "GET",
            headers: {
                Accept: "application/json"
            },
            signal
        }
    );

    if (!response.ok) {
        throw new Error(
            `API request failed (${response.status})`
        );
    }

    const result = await response.json();

    if (
        result.code !== 200 ||
        result.data === undefined ||
        result.data === null
    ) {
        throw new Error(
            result.status || "Invalid Quran API response."
        );
    }

    return result.data;
}


/* =========================================================
   TOAST MESSAGE
========================================================= */

function showToast(message) {

    if (!el.readerToast) return;

    el.readerToast.textContent = message;

    el.readerToast.classList.add("show");

    clearTimeout(toastTimeout);

    toastTimeout = setTimeout(() => {
        el.readerToast.classList.remove("show");
    }, 2800);
}


/* =========================================================
   LOADING AND ERROR STATES
========================================================= */

function showLoading() {

    el.readerLoading.hidden = false;

    el.readerError.hidden = true;

    el.mushafPage.hidden = true;
}


function hideLoading() {

    el.readerLoading.hidden = true;
}


function showError(message) {

    hideLoading();

    el.mushafPage.hidden = true;

    el.readerError.hidden = false;

    el.readerErrorMessage.textContent = message;
}


/* =========================================================
   LOAD SURAH LIST
========================================================= */

async function loadSurahs() {

    try {

        const data = await apiRequest("/surah");

        if (!Array.isArray(data) || data.length !== 114) {
            throw new Error("The Surah list is incomplete.");
        }

        surahList = data;

        el.surahSelect.replaceChildren();

        surahList.forEach(surah => {

            const option = document.createElement("option");

            option.value = surah.number;

            option.textContent =
                `${surah.number}. ${surah.englishName}`;

            el.surahSelect.appendChild(option);

        });

        return true;

    } catch (error) {

        console.error("Surah loading error:", error);

        el.surahSelect.innerHTML =
            '<option value="">Unable to load Surahs</option>';

        showToast("Could not load Surahs. Check your connection.");

        return false;
    }
}


/* =========================================================
   LOAD JUZ SELECTOR
========================================================= */

function loadJuzList() {

    el.juzSelect.replaceChildren();

    for (let juz = 1; juz <= 30; juz++) {

        const option = document.createElement("option");

        option.value = juz;

        option.textContent = `Juz ${juz}`;

        el.juzSelect.appendChild(option);

    }
}


/* =========================================================
   LOAD QURAN PAGE
========================================================= */

async function loadPage(pageNumber) {

    const page = Number(pageNumber);

    if (
        !Number.isInteger(page) ||
        page < 1 ||
        page > TOTAL_PAGES
    ) {
        return;
    }

    // Invalidate any pending Surah/Juz navigation.
    navigationToken++;

    currentPage = page;

    // Cancel the previous page request.
    if (activeController) {
        activeController.abort();
    }

    activeController = new AbortController();

    const controller = activeController;

    showLoading();

    try {

        let data = pageCache.get(page);

        if (!data) {

            data = await apiRequest(
                `/page/${page}/quran-uthmani`,
                controller.signal
            );

            if (
                !data ||
                !Array.isArray(data.ayahs) ||
                data.ayahs.length === 0
            ) {
                throw new Error(
                    "No Quran verses were returned for this page."
                );
            }

            pageCache.set(page, data);
        }

        // Ignore outdated requests.
        if (
            controller.signal.aborted ||
            controller !== activeController
        ) {
            return;
        }

        renderPage(data);

    } catch (error) {

        if (error.name === "AbortError") {
            return;
        }

        console.error("Page loading error:", error);

        if (controller !== activeController) {
            return;
        }

        showError(
            "Unable to load this Quran page. Please check your internet connection and try again."
        );
    }
}


/* =========================================================
   ARABIC NUMBER CONVERSION
========================================================= */

function toArabicNumber(number) {

    const digits = "٠١٢٣٤٥٦٧٨٩";

    return String(number).replace(/[0-9]/g, digit => {
        return digits[Number(digit)];
    });

}


/* =========================================================
   RENDER SURAH HEADING
========================================================= */

function renderSurahHeading(surah) {

    el.surahHeadingName.textContent =
        surah.name || "";

    el.pageSurahName.textContent =
        (surah.englishName || "QURAN").toUpperCase();

    el.surahHeading.hidden = false;
}


/* =========================================================
   CREATE SURAH SECTION
========================================================= */

function createSurahSection(surah) {

    const section = document.createElement("div");

    section.className = "quran-surah-divider";

    section.style.textAlign = "center";
    section.style.fontFamily = '"Amiri", serif';
    section.style.fontSize = "19px";
    section.style.fontWeight = "700";
    section.style.color = "var(--page-border)";
    section.style.padding = "5px 0";
    section.style.margin = "5px 0";
    section.style.borderTop = "1px solid var(--page-border)";
    section.style.borderBottom = "1px solid var(--page-border)";

    section.textContent = surah.name || "";

    return section;
}


/* =========================================================
   CREATE BASMALAH
========================================================= */

function createBasmalah() {

    const basmalah = document.createElement("div");

    basmalah.className = "quran-inline-basmalah";

    basmalah.style.textAlign = "center";
    basmalah.style.fontFamily = '"Amiri", serif';
    basmalah.style.fontSize = "21px";
    basmalah.style.padding = "3px 0";
    basmalah.style.lineHeight = "1.8";

    basmalah.textContent =
        "بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ";

    return basmalah;
}


/* =========================================================
   RENDER QURAN TEXT
========================================================= */

function renderQuranText(ayahs) {

    el.mushafText.replaceChildren();

    // Let Arabic verses wrap naturally.
    el.mushafText.style.display = "block";

    let previousSurah = null;

    ayahs.forEach(ayah => {

        const surah = ayah.surah;

        if (!surah) return;

        // Detect a transition into another Surah.
        const isNewSurah =
            previousSurah !== null &&
            previousSurah.number !== surah.number;

        if (isNewSurah) {

            el.mushafText.appendChild(
                createSurahSection(surah)
            );

            // Surah At-Tawbah does not begin with Bismillah.
            if (
                surah.number !== 9 &&
                surah.number !== 1
            ) {
                el.mushafText.appendChild(
                    createBasmalah()
                );
            }
        }

        const verse = document.createElement("span");

        verse.className = "ayah";

        verse.textContent = ayah.text;

        el.mushafText.appendChild(verse);

        const marker = document.createElement("span");

        marker.className = "ayah-number";

        marker.textContent =
            ` ۝${toArabicNumber(ayah.numberInSurah)} `;

        el.mushafText.appendChild(marker);

        previousSurah = surah;

    });
}


/* =========================================================
   RENDER COMPLETE PAGE
========================================================= */

function renderPage(data) {

    const ayahs = data.ayahs;

    if (!Array.isArray(ayahs) || !ayahs.length) {

        showError("No verses are available for this page.");

        return;
    }

    const firstAyah = ayahs[0];

    const firstSurah = firstAyah.surah;

    if (!firstSurah) {

        showError("Surah information is unavailable.");

        return;
    }

    // Surah heading.
    renderSurahHeading(firstSurah);

    // Separate Bismillah for pages beginning at a Surah's first verse.
    const showBasmalah =
        firstAyah.numberInSurah === 1 &&
        firstSurah.number !== 1 &&
        firstSurah.number !== 9;

    el.basmalah.hidden = !showBasmalah;

    // Quran verses.
    renderQuranText(ayahs);

    // Page number.
    el.mushafPageNumber.textContent =
        toArabicNumber(currentPage);

    // Juz information.
    const juzNumber = firstAyah.juz || 1;

    el.pageJuz.textContent =
        `JUZ ${juzNumber}`;

    // Page counter.
    el.currentPage.textContent = currentPage;

    el.totalPages.textContent = TOTAL_PAGES;

    // Update Surah selector.
    el.surahSelect.value =
        String(firstSurah.number);

    // Update Juz selector.
    el.juzSelect.value =
        String(juzNumber);

    // Previous page.
    el.previousPage.disabled =
        currentPage === 1;

    // Next page.
    el.nextPage.disabled =
        currentPage === TOTAL_PAGES;

    el.previousPage.style.opacity =
        currentPage === 1 ? "0.4" : "1";

    el.nextPage.style.opacity =
        currentPage === TOTAL_PAGES ? "0.4" : "1";

    // Display the completed Mushaf page.
    hideLoading();

    el.readerError.hidden = true;

    el.mushafPage.hidden = false;
}


/* =========================================================
   PREVIOUS PAGE
========================================================= */

function previousPage() {

    if (currentPage <= 1) return;

    loadPage(currentPage - 1);
}


/* =========================================================
   NEXT PAGE
========================================================= */

function nextPage() {

    if (currentPage >= TOTAL_PAGES) return;

    loadPage(currentPage + 1);
}


/* =========================================================
   GO TO SELECTED SURAH
========================================================= */

async function goToSurah(surahNumber) {

    const number = Number(surahNumber);

    if (
        !Number.isInteger(number) ||
        number < 1 ||
        number > 114
    ) {
        return;
    }

    const requestToken = ++navigationToken;

    showLoading();

    try {

        let data = surahCache.get(number);

        if (!data) {

            data = await apiRequest(
                `/surah/${number}/quran-uthmani`
            );

            surahCache.set(number, data);
        }

        // Ignore an outdated Surah selection.
        if (requestToken !== navigationToken) {
            return;
        }

        const firstAyah = data.ayahs?.[0];

        if (!firstAyah || !firstAyah.page) {

            throw new Error(
                "Surah page information is missing."
            );
        }

        await loadPage(firstAyah.page);

    } catch (error) {

        console.error("Surah navigation error:", error);

        if (requestToken !== navigationToken) {
            return;
        }

        showError(
            "Unable to open this Surah. Please try again."
        );
    }
}


/* =========================================================
   GO TO SELECTED JUZ
========================================================= */

async function goToJuz(juzNumber) {

    const number = Number(juzNumber);

    if (
        !Number.isInteger(number) ||
        number < 1 ||
        number > 30
    ) {
        return;
    }

    const requestToken = ++navigationToken;

    showLoading();

    try {

        let data = juzCache.get(number);

        if (!data) {

            data = await apiRequest(
                `/juz/${number}/quran-uthmani`
            );

            juzCache.set(number, data);
        }

        // Ignore an outdated Juz selection.
        if (requestToken !== navigationToken) {
            return;
        }

        const firstAyah = data.ayahs?.[0];

        if (!firstAyah || !firstAyah.page) {

            throw new Error(
                "Juz page information is missing."
            );
        }

        await loadPage(firstAyah.page);

    } catch (error) {

        console.error("Juz navigation error:", error);

        if (requestToken !== navigationToken) {
            return;
        }

        showError(
            "Unable to open this Juz. Please try again."
        );
    }
}


/* =========================================================
   PAGE COLOUR SETTINGS
========================================================= */

function setPageTheme(theme) {

    const allowedThemes = [
        "cream",
        "white",
        "green",
        "dark"
    ];

    if (!allowedThemes.includes(theme)) {
        return;
    }

    el.mushafPage.dataset.theme = theme;

    document.querySelectorAll(".colour-option").forEach(button => {

        button.classList.toggle(
            "active",
            button.dataset.theme === theme
        );

    });

    try {

        localStorage.setItem(
            "iqranix-quran-theme",
            theme
        );

    } catch (error) {

        console.warn(
            "Theme preference could not be saved."
        );
    }
}


/* =========================================================
   LOAD SAVED PAGE COLOUR
========================================================= */

function loadSavedTheme() {

    let theme = "cream";

    try {

        theme =
            localStorage.getItem("iqranix-quran-theme") ||
            "cream";

    } catch (error) {

        console.warn(
            "Theme preference unavailable."
        );
    }

    setPageTheme(theme);
}


/* =========================================================
   SETTINGS OPEN AND CLOSE
========================================================= */

function openSettings() {

    el.readerSettingsOverlay.classList.add("open");
}


function closeSettings() {

    el.readerSettingsOverlay.classList.remove("open");
}


/* =========================================================
   HORIZONTAL PAGE SWIPING
========================================================= */

const swipeArea = el.mushafContainer;


swipeArea.addEventListener("touchstart", event => {

    touchStartX = event.changedTouches[0].screenX;

    touchStartY = event.changedTouches[0].screenY;

}, { passive: true });


swipeArea.addEventListener("touchend", event => {

    const touchEndX = event.changedTouches[0].screenX;

    const touchEndY = event.changedTouches[0].screenY;

    const differenceX = touchEndX - touchStartX;

    const differenceY = touchEndY - touchStartY;

    // Ignore vertical gestures and short movements.
    if (
        Math.abs(differenceX) < 65 ||
        Math.abs(differenceX) < Math.abs(differenceY)
    ) {
        return;
    }

    if (differenceX < 0) {

        nextPage();

    } else {

        previousPage();
    }

}, { passive: true });


/* =========================================================
   EVENT LISTENERS
========================================================= */

el.previousPage.addEventListener(
    "click",
    previousPage
);

el.nextPage.addEventListener(
    "click",
    nextPage
);

el.retryPage.addEventListener("click", () => {

    loadPage(currentPage);

});


el.surahSelect.addEventListener("change", event => {

    goToSurah(event.target.value);

});


el.juzSelect.addEventListener("change", event => {

    goToJuz(event.target.value);

});


el.openReaderSettings?.addEventListener(
    "click",
    openSettings
);


el.closeReaderSettings?.addEventListener(
    "click",
    closeSettings
);


el.readerSettingsOverlay?.addEventListener("click", event => {

    if (event.target === el.readerSettingsOverlay) {

        closeSettings();
    }

});


document.querySelectorAll(".colour-option").forEach(button => {

    button.addEventListener("click", () => {

        setPageTheme(button.dataset.theme);

    });

});


/* =========================================================
   KEYBOARD NAVIGATION
========================================================= */

document.addEventListener("keydown", event => {

    if (
        el.readerSettingsOverlay?.classList.contains("open")
    ) {

        if (event.key === "Escape") {
            closeSettings();
        }

        return;
    }

    // Do not turn pages while using a selector or input.
    if (
        event.target.matches("input, select, textarea, button")
    ) {
        return;
    }

    if (event.key === "ArrowRight") {

        previousPage();

    }

    if (event.key === "ArrowLeft") {

        nextPage();
    }

});


/* =========================================================
   INITIALISE READER
========================================================= */

async function initialiseReader() {

    if (missingElements.length) {

        console.error(
            "Reader startup stopped. Fix the missing HTML IDs first."
        );

        return;
    }

    el.totalPages.textContent = TOTAL_PAGES;

    loadJuzList();

    loadSavedTheme();

    // Load Surahs and then the first Quran page.
    await loadSurahs();

    await loadPage(1);

}


// Start the reader.
initialiseReader();
