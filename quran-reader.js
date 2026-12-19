
/* =========================================================
   IQRANIX — IMMERSIVE QURAN READER
   AlQuran Cloud API
   604 pages | Uthmani Arabic

   UPDATED:
   - Full-screen reading
   - Automatic Arabic text fitting
   - Responsive page recalculation
   - Horizontal swipe navigation
   - Preserves all verses
   - Existing Surah/Juz navigation
   - Reading appearance settings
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
   REQUIRED ELEMENT VALIDATION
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
        "IQRANIX: Missing HTML elements:",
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
let fitFrame = null;

let touchStartX = 0;
let touchStartY = 0;

let currentPageData = null;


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
   TOAST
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

        showToast("Could not load Surahs.");

        return false;
    }
}


/* =========================================================
   LOAD JUZ LIST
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
   ARABIC NUMBER CONVERSION
========================================================= */

function toArabicNumber(number) {

    const digits = "٠١٢٣٤٥٦٧٨٩";

    return String(number).replace(/[0-9]/g, digit => {
        return digits[Number(digit)];
    });

}


/* =========================================================
   SURAH HEADING
========================================================= */

function renderSurahHeading(surah) {

    el.surahHeadingName.textContent =
        surah.name || "";

    el.pageSurahName.textContent =
        (surah.englishName || "QURAN").toUpperCase();

    el.surahHeading.hidden = false;
}


/* =========================================================
   CREATE SURAH DIVIDER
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

   Preserve every ayah returned by the API.
========================================================= */

function renderQuranText(ayahs) {

    const fragment = document.createDocumentFragment();

    let previousSurah = null;

    ayahs.forEach(ayah => {

        const surah = ayah.surah;

        if (!surah) return;

        const isNewSurah =
            previousSurah !== null &&
            previousSurah.number !== surah.number;

        if (isNewSurah) {

            fragment.appendChild(
                createSurahSection(surah)
            );

            if (
                surah.number !== 9 &&
                surah.number !== 1
            ) {

                fragment.appendChild(
                    createBasmalah()
                );

            }
        }

        const verse = document.createElement("span");

        verse.className = "ayah";

        verse.textContent = ayah.text;

        fragment.appendChild(verse);

        const marker = document.createElement("span");

        marker.className = "ayah-number";

        marker.textContent =
            ` ۝${toArabicNumber(ayah.numberInSurah)} `;

        fragment.appendChild(marker);

        previousSurah = surah;

    });

    el.mushafText.replaceChildren(fragment);

}


/* =========================================================
   AUTOMATIC PAGE TEXT FITTING

   Each page is measured independently.

   The system adjusts:
   - Arabic font size
   - Line spacing

   It never removes or truncates verses.
========================================================= */

function fitMushafText() {

    if (
        el.mushafPage.hidden ||
        !el.mushafText ||
        !el.mushafText.isConnected
    ) {
        return;
    }

    const text = el.mushafText;

    if (!text.children.length) return;

    // Ensure the text area is available for measurement.
    text.style.overflowY = "hidden";

    // Start with a comfortable reading size.
    const isSmallScreen = window.innerWidth <= 380;

    const baseSize = isSmallScreen ? 19 : 23;

    const minimumSize = 12;

    const maximumSize = baseSize;

    let fontSize = maximumSize;

    let lineHeight = 1.85;

    // Reset before calculating.
    text.style.fontSize = `${fontSize}px`;

    text.style.lineHeight = lineHeight;

    // Force browser layout calculation.
    void text.offsetHeight;

    let attempts = 0;

    const maxAttempts = 100;

    while (
        text.scrollHeight > text.clientHeight + 1 &&
        attempts < maxAttempts
    ) {

        attempts++;

        if (lineHeight > 1.25) {

            lineHeight = Math.max(
                1.25,
                lineHeight - 0.04
            );

        } else if (fontSize > minimumSize) {

            fontSize = Math.max(
                minimumSize,
                fontSize - 0.25
            );

        } else {

            break;
        }

        text.style.fontSize = `${fontSize}px`;

        text.style.lineHeight = lineHeight;

        void text.offsetHeight;
    }

    // Determine whether the entire text fits.
    const fits =
        text.scrollHeight <= text.clientHeight + 1;

    if (fits) {

        text.style.overflowY = "hidden";

        text.scrollTop = 0;

    } else {

        /*
         * Extremely dense pages or unusually short screens:
         * retain all text and make the text area scrollable
         * instead of hiding the remaining verses.
         */

        text.style.overflowY = "auto";

        text.scrollTop = 0;

        console.warn(
            `IQRANIX: Page ${currentPage} requires additional scrolling at minimum readable font size.`
        );

    }

    text.style.overflowX = "hidden";

    text.dataset.fitted = "true";

    text.dataset.fontSize = String(fontSize);

}


/* =========================================================
   SCHEDULE PAGE FITTING
========================================================= */

function schedulePageFit() {

    if (fitFrame) {
        cancelAnimationFrame(fitFrame);
    }

    fitFrame = requestAnimationFrame(() => {

        fitFrame = null;

        fitMushafText();

    });

}


/* =========================================================
   RENDER COMPLETE MUSHAF PAGE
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

    currentPageData = data;

    // Surah heading.
    renderSurahHeading(firstSurah);

    // Separate Basmalah when required.
    const showBasmalah =
        firstAyah.numberInSurah === 1 &&
        firstSurah.number !== 1 &&
        firstSurah.number !== 9;

    el.basmalah.hidden = !showBasmalah;

    // All Quran verses.
    renderQuranText(ayahs);

    // Mushaf page number.
    el.mushafPageNumber.textContent =
        toArabicNumber(currentPage);

    // Juz.
    const juzNumber = firstAyah.juz || 1;

    el.pageJuz.textContent =
        `JUZ ${juzNumber}`;

    // Page counter.
    el.currentPage.textContent = currentPage;

    el.totalPages.textContent = TOTAL_PAGES;

    // Internal navigation selectors.
    el.surahSelect.value =
        String(firstSurah.number);

    el.juzSelect.value =
        String(juzNumber);

    // Display the page before measuring its dimensions.
    hideLoading();

    el.readerError.hidden = true;

    el.mushafPage.hidden = false;

    // Reset previous fitting.
    el.mushafText.style.fontSize = "";
    el.mushafText.style.lineHeight = "";
    el.mushafText.style.overflowY = "hidden";

    el.mushafText.dataset.fitted = "false";

    // Fit after the browser calculates the page layout.
    schedulePageFit();

}


/* =========================================================
   LOAD PAGE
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

    navigationToken++;

    currentPage = page;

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
                    "No Quran verses were returned."
                );
            }

            pageCache.set(page, data);
        }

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
   PAGE NAVIGATION
========================================================= */

function previousPage() {

    if (currentPage <= 1) return;

    loadPage(currentPage - 1);
}


function nextPage() {

    if (currentPage >= TOTAL_PAGES) return;

    loadPage(currentPage + 1);
}


/* =========================================================
   GO TO SURAH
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

    if (activeController) {
        activeController.abort();
    }

    showLoading();

    try {

        let data = surahCache.get(number);

        if (!data) {

            data = await apiRequest(
                `/surah/${number}/quran-uthmani`
            );

            surahCache.set(number, data);
        }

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
   GO TO JUZ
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

    if (activeController) {
        activeController.abort();
    }

    showLoading();

    try {

        let data = juzCache.get(number);

        if (!data) {

            data = await apiRequest(
                `/juz/${number}/quran-uthmani`
            );

            juzCache.set(number, data);
        }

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
   READER APPEARANCE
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

        console.warn("Theme preference could not be saved.");

    }

    schedulePageFit();
}


function loadSavedTheme() {

    let theme = "cream";

    try {

        theme =
            localStorage.getItem("iqranix-quran-theme") ||
            "cream";

    } catch (error) {

        console.warn("Theme preference unavailable.");

    }

    setPageTheme(theme);
}


/* =========================================================
   SETTINGS PANEL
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

el.mushafContainer.addEventListener(
    "touchstart",
    event => {

        const touch = event.changedTouches[0];

        touchStartX = touch.screenX;

        touchStartY = touch.screenY;

    },
    { passive: true }
);


el.mushafContainer.addEventListener(
    "touchend",
    event => {

        const touch = event.changedTouches[0];

        const differenceX = touch.screenX - touchStartX;

        const differenceY = touch.screenY - touchStartY;

        if (
            Math.abs(differenceX) < 65 ||
            Math.abs(differenceX) < Math.abs(differenceY)
        ) {
            return;
        }

        // Swipe left = next page.
        // Swipe right = previous page.

        if (differenceX < 0) {

            nextPage();

        } else {

            previousPage();

        }

    },
    { passive: true }
);


/* =========================================================
   RESPONSIVE PAGE RECALCULATION
========================================================= */

// Screen rotation and resizing.
window.addEventListener(
    "resize",
    schedulePageFit
);

window.addEventListener(
    "orientationchange",
    () => {
        setTimeout(schedulePageFit, 200);
    }
);


// Watch Mushaf dimensions for layout changes.
if ("ResizeObserver" in window) {

    const pageResizeObserver = new ResizeObserver(() => {

        if (!el.mushafPage.hidden) {
            schedulePageFit();
        }

    });

    pageResizeObserver.observe(el.mushafPage);

    pageResizeObserver.observe(el.mushafText);

}


/* =========================================================
   FONT LOADING RECALCULATION
========================================================= */

if (document.fonts) {

    document.fonts.ready.then(() => {

        schedulePageFit();

    });

}


/* =========================================================
   EVENT LISTENERS
========================================================= */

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


el.readerSettingsOverlay?.addEventListener(
    "click",
    event => {

        if (event.target === el.readerSettingsOverlay) {
            closeSettings();
        }

    }
);


document.querySelectorAll(".colour-option").forEach(button => {

    button.addEventListener("click", () => {

        setPageTheme(button.dataset.theme);

    });

});


/* =========================================================
   KEYBOARD NAVIGATION
========================================================= */

document.addEventListener("keydown", event => {

    if (el.readerSettingsOverlay?.classList.contains("open")) {

        if (event.key === "Escape") {
            closeSettings();
        }

        return;
    }

    if (
        event.target.matches(
            "input, select, textarea, button"
        )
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
            "IQRANIX startup stopped: missing HTML elements."
        );

        return;
    }

    el.totalPages.textContent = TOTAL_PAGES;

    loadJuzList();

    loadSavedTheme();

    await loadSurahs();

    await loadPage(1);

}


// Start.
initialiseReader();
