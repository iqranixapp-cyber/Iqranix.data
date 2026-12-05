
/* =========================================================
   IQRANIX QURAN READER
   Static Digital Mushaf
   AlQuran Cloud API
   Quran.com API
   No audio controls
   No font-size adjustment
========================================================= */


/* =========================================================
   API CONFIGURATION
========================================================= */

const API_BASE = "https://api.alquran.cloud/v1";
const QURAN_COM_API = "https://api.quran.com/api/v4";

const TOTAL_PAGES = 604;

const PAGE_HEIGHT_MOBILE = 720;
const PAGE_HEIGHT_DESKTOP = 850;


/* =========================================================
   ELEMENTS
========================================================= */

const elements = {
    surahSelect: document.getElementById("surahSelect"),
    juzSelect: document.getElementById("juzSelect"),

    surahNumber: document.getElementById("surahNumber"),
    surahEnglishName: document.getElementById("surahEnglishName"),
    surahTranslation: document.getElementById("surahTranslation"),
    surahArabicName: document.getElementById("surahArabicName"),

    pageJuz: document.getElementById("pageJuz"),
    pageSurahName: document.getElementById("pageSurahName"),

    readerLoading: document.getElementById("readerLoading"),
    readerError: document.getElementById("readerError"),
    readerErrorMessage: document.getElementById("readerErrorMessage"),
    retryPage: document.getElementById("retryPage"),

    mushafPage: document.getElementById("mushafPage"),
    quranText: document.getElementById("quranText"),

    surahOpening: document.getElementById("surahOpening"),
    openingArabicName: document.getElementById("openingArabicName"),
    openingEnglishName: document.getElementById("openingEnglishName"),
    basmala: document.getElementById("basmala"),

    mushafPageNumber: document.getElementById("mushafPageNumber"),

    previousPage: document.getElementById("previousPage"),
    nextPage: document.getElementById("nextPage"),

    bottomPrevious: document.getElementById("bottomPrevious"),
    bottomNext: document.getElementById("bottomNext"),

    currentPage: document.getElementById("currentPage"),
    totalPages: document.getElementById("totalPages"),

    readingProgress: document.getElementById("readingProgress"),
    readingProgressFill: document.getElementById("readingProgressFill"),
    readingProgressText: document.getElementById("readingProgressText"),

    openReaderSettings: document.getElementById("openReaderSettings"),
    closeReaderSettings: document.getElementById("closeReaderSettings"),
    readerSettingsOverlay: document.getElementById("readerSettingsOverlay"),

    colourOptions: document.querySelectorAll(".colour-option"),

    ayahActionPanel: document.getElementById("ayahActionPanel"),
    selectedAyahReference: document.getElementById("selectedAyahReference"),
    closeAyahActions: document.getElementById("closeAyahActions"),

    showTranslation: document.getElementById("showTranslation"),
    showTafsir: document.getElementById("showTafsir"),
    bookmarkAyah: document.getElementById("bookmarkAyah"),
    copyAyah: document.getElementById("copyAyah"),
    ayahExtraContent: document.getElementById("ayahExtraContent"),

    contentModal: document.getElementById("contentModal"),
    contentModalTitle: document.getElementById("contentModalTitle"),
    contentModalEyebrow: document.getElementById("contentModalEyebrow"),
    contentModalBody: document.getElementById("contentModalBody"),
    closeContentModal: document.getElementById("closeContentModal"),

    readerToast: document.getElementById("readerToast")
};


/* =========================================================
   STORAGE
========================================================= */

const STORAGE_KEYS = {
    lastPage: "iqranix_quran_last_page",
    bookmarks: "iqranix_quran_bookmarks",
    pageColour: "iqranix_quran_page_colour"
};


/* =========================================================
   READER STATE
========================================================= */

let currentPage = 1;

let currentAyahs = [];

let selectedAyah = null;

let displayPages = [];

let currentDisplayIndex = 0;

let isLoading = false;

let loadRequestNumber = 0;

let lastToastTimeout = null;

let touchStartX = 0;
let touchStartY = 0;

let currentPageColour = "white";

let lastLoadedPage = 1;


/* =========================================================
   HELPERS
========================================================= */

function getJSON(key, fallback) {
    try {
        const value = localStorage.getItem(key);

        return value ? JSON.parse(value) : fallback;

    } catch {
        return fallback;
    }
}


function saveJSON(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch {
        showToast("Unable to save this setting.");
    }
}


function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[character]);
}


function arabicNumber(number) {
    return String(number).replace(/\d/g, digit =>
        "٠١٢٣٤٥٦٧٨٩"[digit]
    );
}


function getStoredBookmarks() {
    return getJSON(STORAGE_KEYS.bookmarks, []);
}


function getPageHeight() {
    return window.innerWidth >= 700
        ? PAGE_HEIGHT_DESKTOP
        : PAGE_HEIGHT_MOBILE;
}


function getPageColourValue(colour) {
    const colours = {
        white: "#ffffff",
        cream: "#f5ebd5",
        beige: "#f1e2c2",
        green: "#dce8d9"
    };

    return colours[colour] || colours.white;
}


async function fetchJSON(url) {
    const response = await fetch(url);

    if (!response.ok) {
        throw new Error(`Request failed: ${response.status}`);
    }

    const data = await response.json();

    if (data.code && data.code !== 200) {
        throw new Error(data.status || "API request failed");
    }

    return data;
}


/* =========================================================
   PAGE COLOUR
========================================================= */

function applyPageColour(colour, save = true) {

    const validColours = ["white", "cream", "beige", "green"];

    if (!validColours.includes(colour)) {
        colour = "white";
    }

    currentPageColour = colour;

    elements.mushafPage.dataset.pageColor = colour;

    elements.mushafPage.style.setProperty(
        "--page-background",
        getPageColourValue(colour)
    );

    elements.colourOptions.forEach(button => {

        const isActive = button.dataset.pageColor === colour;

        button.classList.toggle("active", isActive);

        button.setAttribute(
            "aria-pressed",
            String(isActive)
        );

    });

    if (save) {
        localStorage.setItem(STORAGE_KEYS.pageColour, colour);
    }
}


function loadSavedPageColour() {

    const savedColour =
        localStorage.getItem(STORAGE_KEYS.pageColour) || "white";

    applyPageColour(savedColour, false);
}


function initialisePageColour() {

    elements.colourOptions.forEach(button => {

        button.addEventListener("click", () => {

            const colour = button.dataset.pageColor;

            applyPageColour(colour);

            showToast("Page colour updated");

        });

    });

    loadSavedPageColour();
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


function initialiseSettings() {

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

    initialisePageColour();
}


/* =========================================================
   LOAD SURAH LIST
========================================================= */

async function loadSurahs() {

    try {

        const data = await fetchJSON(
            `${API_BASE}/surah`
        );

        elements.surahSelect.innerHTML = "";

        data.data.forEach(surah => {

            const option = document.createElement("option");

            option.value = surah.number;

            option.textContent =
                `${String(surah.number).padStart(3, "0")} — ${surah.englishName}`;

            elements.surahSelect.appendChild(option);

        });

    } catch (error) {

        console.error("Surah loading error:", error);

        showToast("Unable to load Surahs.");

    }
}


/* =========================================================
   LOAD A MUSHAF PAGE
========================================================= */

async function loadPage(pageNumber, remember = true) {

    if (pageNumber < 1 || pageNumber > TOTAL_PAGES) {
        return;
    }

    const requestNumber = ++loadRequestNumber;

    isLoading = true;

    lastLoadedPage = pageNumber;

    showLoading(true);

    hideError();

    closeAyahPanel();

    try {

        const data = await fetchJSON(
            `${API_BASE}/page/${pageNumber}/quran-uthmani`
        );

        if (requestNumber !== loadRequestNumber) {
            return;
        }

        currentPage = pageNumber;

        currentAyahs = data.data.ayahs || [];

        if (!currentAyahs.length) {
            throw new Error("No Quran verses were returned.");
        }

        renderCurrentPage();

        updatePageInformation();

        updateSurahInformation();

        updateProgress();

        if (remember) {
            localStorage.setItem(
                STORAGE_KEYS.lastPage,
                String(pageNumber)
            );
        }

    } catch (error) {

        if (requestNumber !== loadRequestNumber) {
            return;
        }

        console.error("Page loading error:", error);

        showError(
            "The Quran page could not be loaded. Please check your connection and try again."
        );

    } finally {

        if (requestNumber === loadRequestNumber) {

            isLoading = false;

            showLoading(false);

        }

    }
}


/* =========================================================
   CREATE AYAH HTML
========================================================= */

function createAyahHTML(ayah) {

    const reference =
        `${ayah.surah.number}:${ayah.numberInSurah}`;

    return `
        <span
            class="ayah"
            data-reference="${reference}"
            data-global-number="${ayah.number}"
            data-surah="${ayah.surah.number}"
            data-ayah="${ayah.numberInSurah}"
        >${escapeHTML(ayah.text)}</span>
        <span class="ayah-number" aria-label="Verse ${ayah.numberInSurah}">
            ۝${arabicNumber(ayah.numberInSurah)}
        </span>
    `;
}


/* =========================================================
   STATIC PAGE PAGINATION
   SPLIT ONLY BETWEEN COMPLETE VERSES
========================================================= */

function calculateDisplayPages(ayahs) {

    const result = [];

    const temporary = document.createElement("div");

    temporary.className = "quran-text";

    temporary.dir = "rtl";

    temporary.style.position = "absolute";
    temporary.style.visibility = "hidden";
    temporary.style.pointerEvents = "none";
    temporary.style.left = "-10000px";
    temporary.style.top = "0";

    temporary.style.width =
        `${elements.quranText.clientWidth || 300}px`;

    document.body.appendChild(temporary);

    const pageHeight = getPageHeight();

    const pageTopPadding =
        window.innerWidth >= 700 ? 50 : 30;

    const pageBottomPadding =
        window.innerWidth >= 700 ? 75 : 60;

    const footerSpace = 35;

    const availableHeight =
        pageHeight -
        pageTopPadding -
        pageBottomPadding -
        footerSpace;

    let currentChunk = [];

    let currentHTML = "";

    let firstChunk = true;

    function fits(html, openingSpace = 0) {

        temporary.innerHTML = html;

        return (
            temporary.scrollHeight + openingSpace
            <= availableHeight
        );

    }

    ayahs.forEach((ayah, index) => {

        const ayahHTML = createAyahHTML(ayah);

        const proposedHTML = currentHTML + ayahHTML;

        let openingSpace = 0;

        if (firstChunk && isSurahOpening(ayah)) {
            openingSpace = 145;
        }

        if (
            currentChunk.length > 0 &&
            !fits(proposedHTML, openingSpace)
        ) {

            result.push({
                ayahs: [...currentChunk],
                showOpening: firstChunk &&
                    isSurahOpening(currentChunk[0])
            });

            firstChunk = false;

            currentChunk = [];
            currentHTML = "";

        }

        currentChunk.push(ayah);

        currentHTML += ayahHTML;

    });


    if (currentChunk.length) {

        result.push({
            ayahs: [...currentChunk],
            showOpening: firstChunk &&
                isSurahOpening(currentChunk[0])
        });

    }

    temporary.remove();

    return result.length ? result : [{
        ayahs,
        showOpening: false
    }];
}


/* =========================================================
   CHECK SURAH OPENING
========================================================= */

function isSurahOpening(ayah) {

    if (!ayah || !ayah.surah) {
        return false;
    }

    return (
        ayah.numberInSurah === 1 &&
        ayah.surah.number !== 1 &&
        ayah.surah.number !== 9
    );
}


/* =========================================================
   RENDER CURRENT MUSHAF PAGE
========================================================= */

function renderCurrentPage() {

    displayPages = calculateDisplayPages(currentAyahs);

    currentDisplayIndex = 0;

    renderDisplayPage();
}


function renderDisplayPage() {

    const displayPage = displayPages[currentDisplayIndex];

    if (!displayPage) {
        return;
    }

    const pageHeight = getPageHeight();

    elements.mushafPage.style.height = `${pageHeight}px`;

    elements.mushafPage.style.overflow = "hidden";

    elements.quranText.innerHTML = "";

    elements.quranText.style.fontSize = "32px";

    elements.surahOpening.hidden = !displayPage.showOpening;

    if (displayPage.showOpening) {

        const surah = displayPage.ayahs[0].surah;

        elements.openingArabicName.textContent =
            surah.name || "";

        elements.openingEnglishName.textContent =
            surah.englishName || "";

        elements.basmala.textContent =
            "بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ";

    }

    const fragment = document.createDocumentFragment();

    displayPage.ayahs.forEach(ayah => {

        const wrapper = document.createElement("span");

        wrapper.innerHTML = createAyahHTML(ayah);

        const ayahElement = wrapper.querySelector(".ayah");
        const numberElement = wrapper.querySelector(".ayah-number");

        fragment.appendChild(ayahElement);
        fragment.appendChild(document.createTextNode(" "));
        fragment.appendChild(numberElement);
        fragment.appendChild(document.createTextNode(" "));

    });

    elements.quranText.appendChild(fragment);

    elements.quranText.querySelectorAll(".ayah").forEach(ayahElement => {

        ayahElement.addEventListener("click", () => {

            const reference = ayahElement.dataset.reference;

            const ayah = displayPage.ayahs.find(item =>
                `${item.surah.number}:${item.numberInSurah}` === reference
            );

            if (ayah) {
                selectAyah(ayah);
            }

        });

    });

    updateDisplayNavigation();

    updateMushafPageNumber();

    applyPageColour(currentPageColour, false);

    requestAnimationFrame(() => {

        elements.quranText.scrollTop = 0;

    });

}


/* =========================================================
   DISPLAY PAGE NAVIGATION
========================================================= */

function updateDisplayNavigation() {

    const isFirstPart = currentDisplayIndex === 0;

    const isLastPart =
        currentDisplayIndex === displayPages.length - 1;

    const canGoPrevious =
        currentPage > 1 || !isFirstPart;

    const canGoNext =
        currentPage < TOTAL_PAGES || !isLastPart;

    elements.previousPage.disabled = !canGoPrevious;
    elements.bottomPrevious.disabled = !canGoPrevious;

    elements.nextPage.disabled = !canGoNext;
    elements.bottomNext.disabled = !canGoNext;

    elements.currentPage.textContent =
        currentPage;

    elements.totalPages.textContent =
        TOTAL_PAGES;

    elements.bottomPageNumber.textContent =
        displayPages.length > 1
            ? `${currentPage} · ${currentDisplayIndex + 1}/${displayPages.length}`
            : currentPage;

}


function updateMushafPageNumber() {

    elements.mushafPageNumber.textContent =
        displayPages.length > 1
            ? `${currentPage} · ${currentDisplayIndex + 1}`
            : currentPage;

}


function nextPage() {

    if (currentDisplayIndex < displayPages.length - 1) {

        currentDisplayIndex++;

        renderDisplayPage();

        return;
    }

    if (currentPage < TOTAL_PAGES) {

        loadPage(currentPage + 1);

    }

}


function previousPage() {

    if (currentDisplayIndex > 0) {

        currentDisplayIndex--;

        renderDisplayPage();

        return;
    }

    if (currentPage > 1) {

        loadPage(currentPage - 1);

    }

}


/* =========================================================
   SURAH INFORMATION
========================================================= */

function updateSurahInformation() {

    if (!currentAyahs.length) {
        return;
    }

    const surah = currentAyahs[0].surah;

    elements.surahNumber.textContent =
        String(surah.number).padStart(2, "0");

    elements.surahEnglishName.textContent =
        surah.englishName;

    elements.surahTranslation.textContent =
        surah.englishNameTranslation || "";

    elements.surahArabicName.textContent =
        surah.name;

    elements.surahSelect.value =
        surah.number;

    elements.pageSurahName.textContent =
        surah.englishName.toUpperCase();

    const juz = currentAyahs[0].juz || 1;

    elements.pageJuz.textContent =
        `JUZ ${juz}`;

}


/* =========================================================
   PAGE INFORMATION
========================================================= */

function updatePageInformation() {

    elements.currentPage.textContent = currentPage;

    elements.totalPages.textContent = TOTAL_PAGES;

}


function updateProgress() {

    const percentage =
        (currentPage / TOTAL_PAGES) * 100;

    elements.readingProgressFill.style.width =
        `${percentage}%`;

    elements.readingProgressText.textContent =
        `Page ${currentPage} of ${TOTAL_PAGES}`;

}


/* =========================================================
   SELECT SURAH
========================================================= */

async function selectSurah(surahNumber) {

    if (!surahNumber) {
        return;
    }

    showLoading(true);

    hideError();

    const requestNumber = ++loadRequestNumber;

    try {

        const data = await fetchJSON(
            `${API_BASE}/surah/${surahNumber}/quran-uthmani`
        );

        if (requestNumber !== loadRequestNumber) {
            return;
        }

        const ayahs = data.data.ayahs || [];

        if (!ayahs.length) {
            throw new Error("No Surah verses were found.");
        }

        const firstPage = ayahs[0].page || 1;

        showLoading(false);

        await loadPage(firstPage);

    } catch (error) {

        if (requestNumber === loadRequestNumber) {

            console.error("Surah selection error:", error);

            showError("Unable to open this Surah.");

            showLoading(false);

        }

    }

}


/* =========================================================
   SELECT JUZ
========================================================= */

async function selectJuz(juzNumber) {

    if (!juzNumber) {
        return;
    }

    showLoading(true);

    hideError();

    const requestNumber = ++loadRequestNumber;

    try {

        const data = await fetchJSON(
            `${API_BASE}/juz/${juzNumber}/quran-uthmani`
        );

        if (requestNumber !== loadRequestNumber) {
            return;
        }

        const ayahs = data.data.ayahs || [];

        if (!ayahs.length) {
            throw new Error("No Juz verses were found.");
        }

        const firstPage = ayahs[0].page || 1;

        showLoading(false);

        await loadPage(firstPage);

    } catch (error) {

        if (requestNumber === loadRequestNumber) {

            console.error("Juz selection error:", error);

            showError("Unable to open this Juz.");

            showLoading(false);

        }

    }

}


/* =========================================================
   AYAH SELECTION
========================================================= */

function selectAyah(ayah) {

    selectedAyah = ayah;

    elements.selectedAyahReference.textContent =
        `${ayah.surah.englishName} · ${ayah.numberInSurah}`;

    elements.ayahExtraContent.innerHTML = "";

    elements.ayahActionPanel.hidden = false;

}


/* =========================================================
   CLOSE AYAH PANEL
========================================================= */

function closeAyahPanel() {

    selectedAyah = null;

    elements.ayahActionPanel.hidden = true;

}


/* =========================================================
   TRANSLATION
========================================================= */

async function loadTranslation() {

    if (!selectedAyah) {
        return;
    }

    const reference =
        `${selectedAyah.surah.number}:${selectedAyah.numberInSurah}`;

    elements.ayahExtraContent.textContent =
        "Loading translation...";

    try {

        const data = await fetchJSON(
            `${QURAN_COM_API}/verses/by_key/${reference}?translations=131`
        );

        const translation =
            data.verse.translations?.[0]?.text ||
            "Translation unavailable.";

        openContentModal(
            "TRANSLATION",
            reference,
            translation
        );

    } catch (error) {

        console.error("Translation error:", error);

        showToast("Unable to load translation.");

    }

}


/* =========================================================
   TAFSIR
========================================================= */

async function loadTafsir() {

    if (!selectedAyah) {
        return;
    }

    const reference =
        `${selectedAyah.surah.number}:${selectedAyah.numberInSurah}`;

    openContentModal(
        "TAFSIR",
        reference,
        "Loading explanation..."
    );

    try {

        const data = await fetchJSON(
            `${QURAN_COM_API}/tafsirs/169/by_ayah/${reference}`
        );

        const tafsirText =
            data.tafsir?.text ||
            "Tafsir is currently unavailable.";

        elements.contentModalBody.textContent =
            tafsirText.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();

    } catch (error) {

        console.error("Tafsir error:", error);

        elements.contentModalBody.textContent =
            "Unable to load Tafsir at the moment.";

    }

}


/* =========================================================
   BOOKMARK AYAH
========================================================= */

function bookmarkSelectedAyah() {

    if (!selectedAyah) {
        return;
    }

    const bookmarks = getStoredBookmarks();

    const reference =
        `${selectedAyah.surah.number}:${selectedAyah.numberInSurah}`;

    const alreadySaved = bookmarks.some(item =>
        item.reference === reference
    );

    if (alreadySaved) {

        showToast("This verse is already bookmarked.");

        return;

    }

    bookmarks.push({
        reference,
        surah: selectedAyah.surah.englishName,
        surahNumber: selectedAyah.surah.number,
        ayahNumber: selectedAyah.numberInSurah,
        text: selectedAyah.text,
        savedAt: new Date().toISOString()
    });

    saveJSON(STORAGE_KEYS.bookmarks, bookmarks);

    showToast("Verse bookmarked successfully.");

}


/* =========================================================
   COPY AYAH
========================================================= */

async function copySelectedAyah() {

    if (!selectedAyah) {
        return;
    }

    const text =
        `${selectedAyah.text}\n` +
        `${selectedAyah.surah.englishName} ${selectedAyah.numberInSurah}`;

    try {

        await navigator.clipboard.writeText(text);

        showToast("Verse copied.");

    } catch {

        showToast("Unable to copy this verse.");

    }

}


/* =========================================================
   CONTENT MODAL
========================================================= */

function openContentModal(eyebrow, title, content) {

    elements.contentModalEyebrow.textContent = eyebrow;

    elements.contentModalTitle.textContent = title;

    elements.contentModalBody.textContent = content;

    elements.contentModal.hidden = false;

}


function closeContentModal() {

    elements.contentModal.hidden = true;

}


function initialiseContentModal() {

    elements.closeContentModal.addEventListener(
        "click",
        closeContentModal
    );

    elements.contentModal.addEventListener(
        "click",
        event => {

            if (event.target === elements.contentModal) {
                closeContentModal();
            }

        }
    );

}


/* =========================================================
   LOADING AND ERROR STATES
========================================================= */

function showLoading(show) {

    elements.readerLoading.hidden = !show;

    if (show) {

        elements.mushafPage.style.visibility = "hidden";

    } else {

        elements.mushafPage.style.visibility = "visible";

    }

}


function showError(message) {

    elements.readerErrorMessage.textContent = message;

    elements.readerError.hidden = false;

}


function hideError() {

    elements.readerError.hidden = true;

}


/* =========================================================
   TOAST
========================================================= */

function showToast(message) {

    elements.readerToast.textContent = message;

    elements.readerToast.classList.add("show");

    clearTimeout(lastToastTimeout);

    lastToastTimeout = setTimeout(() => {

        elements.readerToast.classList.remove("show");

    }, 2500);

}


/* =========================================================
   HORIZONTAL SWIPE NAVIGATION
========================================================= */

function initialiseSwipeNavigation() {

    elements.mushafPage.addEventListener(
        "touchstart",
        event => {

            touchStartX = event.changedTouches[0].screenX;

            touchStartY = event.changedTouches[0].screenY;

        },
        { passive: true }
    );


    elements.mushafPage.addEventListener(
        "touchend",
        event => {

            const endX = event.changedTouches[0].screenX;

            const endY = event.changedTouches[0].screenY;

            const differenceX = endX - touchStartX;

            const differenceY = endY - touchStartY;

            if (Math.abs(differenceX) < 65) {
                return;
            }

            if (Math.abs(differenceX) < Math.abs(differenceY)) {
                return;
            }

            if (differenceX < 0) {

                nextPage();

            } else {

                previousPage();

            }

        },
        { passive: true }
    );

}


/* =========================================================
   KEYBOARD NAVIGATION
========================================================= */

function initialiseKeyboardNavigation() {

    document.addEventListener("keydown", event => {

        if (
            elements.contentModal.hidden === false ||
            elements.readerSettingsOverlay.hidden === false
        ) {
            return;
        }

        if (event.key === "ArrowLeft") {

            nextPage();

        }

        if (event.key === "ArrowRight") {

            previousPage();

        }

        if (event.key === "Escape") {

            closeAyahPanel();

            closeContentModal();

            closeSettings();

        }

    });

}


/* =========================================================
   EVENT LISTENERS
========================================================= */

function initialiseEventListeners() {

    elements.previousPage.addEventListener(
        "click",
        previousPage
    );

    elements.bottomPrevious.addEventListener(
        "click",
        previousPage
    );

    elements.nextPage.addEventListener(
        "click",
        nextPage
    );

    elements.bottomNext.addEventListener(
        "click",
        nextPage
    );


    elements.surahSelect.addEventListener(
        "change",
        event => selectSurah(event.target.value)
    );


    elements.juzSelect.addEventListener(
        "change",
        event => selectJuz(event.target.value)
    );


    elements.retryPage.addEventListener(
        "click",
        () => loadPage(lastLoadedPage)
    );


    elements.closeAyahActions.addEventListener(
        "click",
        closeAyahPanel
    );


    elements.showTranslation.addEventListener(
        "click",
        loadTranslation
    );


    elements.showTafsir.addEventListener(
        "click",
        loadTafsir
    );


    elements.bookmarkAyah.addEventListener(
        "click",
        bookmarkSelectedAyah
    );


    elements.copyAyah.addEventListener(
        "click",
        copySelectedAyah
    );

}


/* =========================================================
   RESPONSIVE REPAGINATION
========================================================= */

let resizeTimeout = null;

window.addEventListener("resize", () => {

    clearTimeout(resizeTimeout);

    resizeTimeout = setTimeout(() => {

        if (currentAyahs.length && !isLoading) {

            renderCurrentPage();

        }

    }, 250);

});


/* =========================================================
   INITIALISE READER
========================================================= */

async function initialiseReader() {

    initialiseSettings();

    initialiseContentModal();

    initialiseEventListeners();

    initialiseSwipeNavigation();

    initialiseKeyboardNavigation();

    await loadSurahs();

    const savedPage = Number(
        localStorage.getItem(STORAGE_KEYS.lastPage) || 1
    );

    await loadPage(
        savedPage >= 1 && savedPage <= TOTAL_PAGES
            ? savedPage
            : 1,
        false
    );

}


/* =========================================================
   START
========================================================= */

initialiseReader();
