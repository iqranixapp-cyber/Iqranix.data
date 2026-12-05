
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
   STATE
========================================================= */

let currentPage = 1;
let surahList = [];
let pageCache = new Map();
let surahCache = new Map();
let juzCache = new Map();
let activeController = null;
let toastTimeout = null;
let touchStartX = 0;
let touchStartY = 0;


/* =========================================================
   API REQUEST
========================================================= */

async function apiRequest(endpoint, signal) {
    const response = await fetch(`${API_BASE}${endpoint}`, {
        method: "GET",
        headers: {
            Accept: "application/json"
        },
        signal
    });

    if (!response.ok) {
        throw new Error(`API request failed (${response.status})`);
    }

    const result = await response.json();

    if (result.code !== 200 || !result.data) {
        throw new Error("The Quran API returned an invalid response.");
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
    }, 2400);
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

        surahList = data;

        el.surahSelect.innerHTML = "";

        surahList.forEach(surah => {
            const option = document.createElement("option");

            option.value = surah.number;
            option.textContent =
                `${surah.number}. ${surah.englishName}`;

            el.surahSelect.appendChild(option);
        });

    } catch (error) {
        console.error("Surah loading error:", error);

        el.surahSelect.innerHTML =
            '<option value="">Unable to load Surahs</option>';

        showToast("Could not load the Surah list.");
    }
}


/* =========================================================
   LOAD JUZ SELECTOR
========================================================= */

function loadJuzList() {
    el.juzSelect.innerHTML = "";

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

    if (!Number.isInteger(page) || page < 1 || page > TOTAL_PAGES) {
        return;
    }

    currentPage = page;

    if (activeController) {
        activeController.abort();
    }

    activeController = new AbortController();

    const signal = activeController.signal;

    showLoading();

    try {
        let data = pageCache.get(page);

        if (!data) {
            data = await apiRequest(
                `/page/${page}/quran-uthmani`,
                signal
            );

            if (!data.ayahs || data.ayahs.length === 0) {
                throw new Error("No Quran verses were returned for this page.");
            }

            pageCache.set(page, data);
        }

        if (signal.aborted) return;

        renderPage(data);

    } catch (error) {
        if (error.name === "AbortError") return;

        console.error("Page loading error:", error);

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
    el.surahHeadingName.textContent = surah.name || "";

    el.pageSurahName.textContent =
        (surah.englishName || "QURAN").toUpperCase();

    el.surahHeading.hidden = false;
}


/* =========================================================
   RENDER QURAN TEXT
========================================================= */

function renderQuranText(ayahs) {
    el.mushafText.replaceChildren();

    // Allow verses to flow naturally across the reading area.
    el.mushafText.style.display = "block";

    let previousSurah = null;

    ayahs.forEach((ayah, index) => {
        const surah = ayah.surah;

        if (!surah) return;

        const isNewSurah =
            previousSurah !== null &&
            previousSurah.number !== surah.number;

        if (isNewSurah) {
            const section = document.createElement("div");

            section.style.textAlign = "center";
            section.style.fontFamily = '"Amiri", serif';
            section.style.fontSize = "19px";
            section.style.fontWeight = "700";
            section.style.color = "var(--page-border)";
            section.style.padding = "5px 0";
            section.style.borderTop = "1px solid var(--page-border)";
            section.style.borderBottom = "1px solid var(--page-border)";
            section.textContent = surah.name;

            el.mushafText.appendChild(section);

            if (surah.number !== 9 && surah.number !== 1) {
                const basmalah = document.createElement("div");

                basmalah.style.textAlign = "center";
                basmalah.style.fontFamily = '"Amiri", serif';
                basmalah.style.fontSize = "21px";
                basmalah.style.padding = "3px 0";
                basmalah.textContent =
                    "بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ";

                el.mushafText.appendChild(basmalah);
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

    if (!ayahs || !ayahs.length) {
        showError("No verses are available for this page.");
        return;
    }

    const firstAyah = ayahs[0];
    const firstSurah = firstAyah.surah;

    if (!firstSurah) {
        showError("Surah information is unavailable.");
        return;
    }

    // Main page heading
    renderSurahHeading(firstSurah);

    // Show a separate Basmala only when the page begins
    // at the beginning of a Surah, except Al-Fatihah and At-Tawbah.
    const showBasmalah =
        firstAyah.numberInSurah === 1 &&
        firstSurah.number !== 1 &&
        firstSurah.number !== 9;

    el.basmalah.hidden = !showBasmalah;

    // Page text
    renderQuranText(ayahs);

    // Page and Juz information
    el.mushafPageNumber.textContent = toArabicNumber(currentPage);

    const juzNumber = firstAyah.juz || 1;

    el.pageJuz.textContent = `JUZ ${juzNumber}`;

    // Page counter
    el.currentPage.textContent = currentPage;
    el.totalPages.textContent = TOTAL_PAGES;

    // Update selectors
    el.surahSelect.value = String(firstSurah.number);
    el.juzSelect.value = String(juzNumber);

    // Previous and next buttons
    el.previousPage.disabled = currentPage === 1;
    el.nextPage.disabled = currentPage === TOTAL_PAGES;

    el.previousPage.style.opacity =
        currentPage === 1 ? "0.4" : "1";

    el.nextPage.style.opacity =
        currentPage === TOTAL_PAGES ? "0.4" : "1";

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

    if (!number || number < 1 || number > 114) return;

    try {
        showLoading();

        let data = surahCache.get(number);

        if (!data) {
            data = await apiRequest(
                `/surah/${number}/quran-uthmani`
            );

            surahCache.set(number, data);
        }

        const firstAyah = data.ayahs?.[0];

        if (!firstAyah || !firstAyah.page) {
            throw new Error("Surah page information is missing.");
        }

        await loadPage(firstAyah.page);

    } catch (error) {
        console.error("Surah navigation error:", error);

        showError("Unable to open this Surah. Please try again.");
    }
}


/* =========================================================
   GO TO SELECTED JUZ
========================================================= */

async function goToJuz(juzNumber) {
    const number = Number(juzNumber);

    if (!number || number < 1 || number > 30) return;

    try {
        showLoading();

        let data = juzCache.get(number);

        if (!data) {
            data = await apiRequest(
                `/juz/${number}/quran-uthmani`
            );

            juzCache.set(number, data);
        }

        const firstAyah = data.ayahs?.[0];

        if (!firstAyah || !firstAyah.page) {
            throw new Error("Juz page information is missing.");
        }

        await loadPage(firstAyah.page);

    } catch (error) {
        console.error("Juz navigation error:", error);

        showError("Unable to open this Juz. Please try again.");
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

    if (!allowedThemes.includes(theme)) return;

    el.mushafPage.dataset.theme = theme;

    document.querySelectorAll(".colour-option").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.theme === theme
        );
    });

    try {
        localStorage.setItem("iqranix-quran-theme", theme);
    } catch (error) {
        console.warn("Theme preference could not be saved.");
    }
}


function loadSavedTheme() {
    let theme = "cream";

    try {
        theme = localStorage.getItem("iqranix-quran-theme") || "cream";
    } catch (error) {
        console.warn("Theme preference unavailable.");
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

el.previousPage.addEventListener("click", previousPage);

el.nextPage.addEventListener("click", nextPage);

el.retryPage.addEventListener("click", () => {
    loadPage(currentPage);
});

el.surahSelect.addEventListener("change", event => {
    goToSurah(event.target.value);
});

el.juzSelect.addEventListener("change", event => {
    goToJuz(event.target.value);
});

el.openReaderSettings.addEventListener("click", openSettings);

el.closeReaderSettings.addEventListener("click", closeSettings);

el.readerSettingsOverlay.addEventListener("click", event => {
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
    if (el.readerSettingsOverlay.classList.contains("open")) {
        if (event.key === "Escape") closeSettings();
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
    el.totalPages.textContent = TOTAL_PAGES;

    loadJuzList();
    loadSavedTheme();

    await loadSurahs();

    await loadPage(1);
}

initialiseReader();
