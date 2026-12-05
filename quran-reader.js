
/* =========================================================
   IQRANIX QURAN READER
   AlQuran Cloud API
   Reading only — no audio or recitation controls
========================================================= */

const API_BASE = "https://api.alquran.cloud/v1";
const QURAN_COM_API = "https://api.quran.com/api/v4";

const TOTAL_PAGES = 604;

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

    ayahActionPanel: document.getElementById("ayahActionPanel"),
    selectedAyahReference: document.getElementById("selectedAyahReference"),
    closeAyahActions: document.getElementById("closeAyahActions"),

    showTranslation: document.getElementById("showTranslation"),
    showTafsir: document.getElementById("showTafsir"),
    bookmarkAyah: document.getElementById("bookmarkAyah"),
    copyAyah: document.getElementById("copyAyah"),

    ayahExtraContent: document.getElementById("ayahExtraContent"),

    openReaderSettings: document.getElementById("openReaderSettings"),
    closeReaderSettings: document.getElementById("closeReaderSettings"),
    readerSettingsOverlay: document.getElementById("readerSettingsOverlay"),
    arabicFontSize: document.getElementById("arabicFontSize"),

    contentModal: document.getElementById("contentModal"),
    contentModalTitle: document.getElementById("contentModalTitle"),
    contentModalEyebrow: document.getElementById("contentModalEyebrow"),
    contentModalBody: document.getElementById("contentModalBody"),
    closeContentModal: document.getElementById("closeContentModal"),

    readerToast: document.getElementById("readerToast")
};

/* =========================================================
   STATE
========================================================= */

let currentPage = 1;
let currentAyahs = [];
let selectedAyah = null;

let isLoading = false;
let loadRequestNumber = 0;
let selectionRequestNumber = 0;

let lastToastTimeout = null;
let tafsirResources = null;

let preferredFontSize = 32;

let touchStartX = 0;
let touchStartY = 0;

const STORAGE_KEYS = {
    lastPage: "iqranix_quran_last_page",
    bookmarks: "iqranix_quran_bookmarks",
    fontSize: "iqranix_quran_font_size",
    theme: "iqranix_quran_theme"
};

/* =========================================================
   STORAGE
========================================================= */

function readStorage(key, fallback = null) {
    try {
        const value = localStorage.getItem(key);
        return value === null ? fallback : value;
    } catch {
        return fallback;
    }
}

function writeStorage(key, value) {
    try {
        localStorage.setItem(key, value);
    } catch (error) {
        console.warn("Reader storage unavailable:", error);
    }
}

function getBookmarks() {
    try {
        const result = JSON.parse(
            readStorage(STORAGE_KEYS.bookmarks, "[]")
        );

        return Array.isArray(result) ? result : [];
    } catch {
        return [];
    }
}

/* =========================================================
   API
========================================================= */

async function fetchQuranAPI(endpoint) {
    const response = await fetch(
        `${API_BASE}${endpoint}`
    );

    if (!response.ok) {
        throw new Error(
            "The Quran service is unavailable. Please try again."
        );
    }

    const result = await response.json();

    if (result.code !== 200 || !result.data) {
        throw new Error(
            typeof result.data === "string"
                ? result.data
                : "Unable to retrieve Quran information."
        );
    }

    return result.data;
}

/* =========================================================
   INITIALISE
========================================================= */

async function initialiseReader() {
    if (elements.totalPages) {
        elements.totalPages.textContent = TOTAL_PAGES;
    }

    applySavedFontSize();
    applySavedTheme();

    if (!elements.quranText || !elements.mushafPage) {
        console.error("Quran reader HTML elements are missing.");
        return;
    }

    try {
        const surahs = await fetchQuranAPI("/surah");

        populateSurahSelector(surahs);
        populateJuzSelector();

        const savedPage = Number(
            readStorage(STORAGE_KEYS.lastPage, "1")
        );

        const startingPage =
            Number.isInteger(savedPage) &&
            savedPage >= 1 &&
            savedPage <= TOTAL_PAGES
                ? savedPage
                : 1;

        await loadPage(startingPage);

    } catch (error) {
        console.error("Reader initialisation failed:", error);
        showError(error.message);
    }
}

/* =========================================================
   SURAH SELECTOR
========================================================= */

function populateSurahSelector(surahs) {
    if (!elements.surahSelect) return;

    elements.surahSelect.innerHTML = "";

    surahs.forEach(surah => {
        const option = document.createElement("option");

        option.value = surah.number;
        option.textContent =
            `${String(surah.number).padStart(3, "0")}  ${surah.englishName}`;

        elements.surahSelect.appendChild(option);
    });
}

function updateSurahInformation(surah) {
    if (!surah) return;

    if (elements.surahNumber) {
        elements.surahNumber.textContent =
            String(surah.number).padStart(2, "0");
    }

    if (elements.surahEnglishName) {
        elements.surahEnglishName.textContent =
            surah.englishName;
    }

    if (elements.surahTranslation) {
        elements.surahTranslation.textContent =
            surah.englishNameTranslation || "";
    }

    if (elements.surahArabicName) {
        elements.surahArabicName.textContent =
            surah.name || "";
    }
}

function updateSelectedSurah(ayahs) {
    if (!ayahs || !ayahs.length) return;

    const surah = ayahs[0].surah;

    if (elements.surahSelect) {
        elements.surahSelect.value = surah.number;
    }

    updateSurahInformation(surah);
}

/* =========================================================
   JUZ SELECTOR
========================================================= */

function populateJuzSelector() {
    if (!elements.juzSelect) return;

    elements.juzSelect.innerHTML = "";

    const placeholder = document.createElement("option");

    placeholder.value = "";
    placeholder.textContent = "Select Juz";

    elements.juzSelect.appendChild(placeholder);

    for (let i = 1; i <= 30; i++) {
        const option = document.createElement("option");

        option.value = i;
        option.textContent = `Juz ${i}`;

        elements.juzSelect.appendChild(option);
    }
}

/* =========================================================
   LOAD MUSHAF PAGE
========================================================= */

async function loadPage(pageNumber, direction = "none") {
    pageNumber = Number(pageNumber);

    if (
        !Number.isInteger(pageNumber) ||
        pageNumber < 1 ||
        pageNumber > TOTAL_PAGES
    ) {
        return;
    }

    const requestNumber = ++loadRequestNumber;

    isLoading = true;

    showLoading();

    try {
        const data = await fetchQuranAPI(
            `/page/${pageNumber}/quran-uthmani`
        );

        if (requestNumber !== loadRequestNumber) return;

        if (!data.ayahs || !data.ayahs.length) {
            throw new Error("No verses were found on this page.");
        }

        currentPage = pageNumber;
        currentAyahs = data.ayahs;

        selectedAyah = null;

        renderMushafPage(data);

        updatePageNavigation();
        updateReadingProgress();
        updateSelectedSurah(currentAyahs);

        if (elements.juzSelect) {
            elements.juzSelect.value = currentAyahs[0].juz;
        }

        writeStorage(
            STORAGE_KEYS.lastPage,
            String(currentPage)
        );

        if (elements.readerLoading) {
            elements.readerLoading.hidden = true;
        }

        if (elements.readerError) {
            elements.readerError.hidden = true;
        }

        elements.mushafPage.hidden = false;

        if (elements.ayahActionPanel) {
            elements.ayahActionPanel.hidden = true;
        }

        if (elements.ayahExtraContent) {
            elements.ayahExtraContent.hidden = true;
        }

        if (direction !== "none") {
            animatePage(direction);
        }

        requestAnimationFrame(() => {
            fitMushafText();
        });

    } catch (error) {
        if (requestNumber !== loadRequestNumber) return;

        console.error("Page loading failed:", error);
        showError(error.message);

    } finally {
        if (requestNumber === loadRequestNumber) {
            isLoading = false;
        }
    }
}

/* =========================================================
   RENDER MUSHAF PAGE
========================================================= */

function renderMushafPage(data) {
    if (!elements.quranText) return;

    const ayahs = data.ayahs;

    elements.quranText.replaceChildren();

    const firstAyah = ayahs[0];
    const firstSurah = firstAyah.surah;

    if (elements.pageJuz) {
        elements.pageJuz.textContent =
            `JUZ ${firstAyah.juz}`;
    }

    if (elements.pageSurahName) {
        elements.pageSurahName.textContent =
            `SURAH ${firstSurah.englishName.toUpperCase()}`;
    }

    if (elements.mushafPageNumber) {
        elements.mushafPageNumber.textContent = currentPage;
    }

    renderSurahOpening(firstAyah);

    ayahs.forEach(ayah => {
        const verse = document.createElement("span");

        verse.className = "quran-ayah";

        verse.dataset.surah = ayah.surah.number;
        verse.dataset.ayah = ayah.numberInSurah;
        verse.dataset.global = ayah.number;

        verse.textContent = ayah.text;

        const marker = document.createElement("span");

        marker.className = "ayah-number";
        marker.textContent = convertToArabicNumbers(
            ayah.numberInSurah
        );

        verse.appendChild(marker);

        elements.quranText.appendChild(verse);
        elements.quranText.appendChild(
            document.createTextNode(" ")
        );
    });

    elements.quranText.dir = "rtl";
    elements.quranText.lang = "ar";
}

/* =========================================================
   FIT ARABIC TEXT
========================================================= */

function fitMushafText() {
    const text = elements.quranText;

    if (
        !text ||
        !elements.mushafPage ||
        elements.mushafPage.hidden
    ) {
        return;
    }

    const minimumSize = 17;
    const maximumSize = preferredFontSize;

    let fontSize = maximumSize;

    text.style.fontSize = `${fontSize}px`;

    /*
       Wait until the layout has settled.
    */

    while (
        text.scrollHeight > text.clientHeight + 2 &&
        fontSize > minimumSize
    ) {
        fontSize -= 1;
        text.style.fontSize = `${fontSize}px`;
    }

    if (text.scrollHeight > text.clientHeight + 2) {
        console.warn(
            "This page contains more text than the available reading area."
        );
    }
}

/* =========================================================
   SURAH OPENING
========================================================= */

function renderSurahOpening(firstAyah) {
    const isBeginning = firstAyah.numberInSurah === 1;
    const isFatihah = firstAyah.surah.number === 1;
    const isTawbah = firstAyah.surah.number === 9;

    const shouldShow =
        isBeginning && !isFatihah && !isTawbah;

    if (elements.surahOpening) {
        elements.surahOpening.hidden = !shouldShow;
    }

    if (elements.basmala) {
        elements.basmala.hidden = !shouldShow;
    }

    if (!shouldShow) return;

    if (elements.openingArabicName) {
        elements.openingArabicName.textContent =
            firstAyah.surah.name;
    }

    if (elements.openingEnglishName) {
        elements.openingEnglishName.textContent =
            firstAyah.surah.englishName;
    }
}

/* =========================================================
   ARABIC NUMBERS
========================================================= */

function convertToArabicNumbers(number) {
    const digits = [
        "٠", "١", "٢", "٣", "٤",
        "٥", "٦", "٧", "٨", "٩"
    ];

    return String(number).replace(/[0-9]/g, digit => {
        return digits[Number(digit)];
    });
}

/* =========================================================
   PAGE NAVIGATION
========================================================= */

async function nextPage() {
    if (isLoading || currentPage >= TOTAL_PAGES) return;

    await loadPage(currentPage + 1, "next");
}

async function previousPage() {
    if (isLoading || currentPage <= 1) return;

    await loadPage(currentPage - 1, "previous");
}

function updatePageNavigation() {
    if (elements.currentPage) {
        elements.currentPage.textContent = currentPage;
    }

    const previousDisabled = currentPage <= 1;
    const nextDisabled = currentPage >= TOTAL_PAGES;

    [
        elements.previousPage,
        elements.bottomPrevious
    ].forEach(button => {
        if (button) button.disabled = previousDisabled;
    });

    [
        elements.nextPage,
        elements.bottomNext
    ].forEach(button => {
        if (button) button.disabled = nextDisabled;
    });
}

function animatePage(direction) {
    const page = elements.mushafPage;

    if (!page) return;

    page.classList.remove(
        "turn-next",
        "turn-previous"
    );

    void page.offsetWidth;

    page.classList.add(
        direction === "next"
            ? "turn-next"
            : "turn-previous"
    );
}

/* =========================================================
   READING PROGRESS
========================================================= */

function updateReadingProgress() {
    const percentage = Math.round(
        (currentPage / TOTAL_PAGES) * 100
    );

    if (elements.readingProgress) {
        elements.readingProgress.textContent =
            `${percentage}%`;
    }

    if (elements.readingProgressFill) {
        elements.readingProgressFill.style.width =
            `${percentage}%`;
    }

    if (elements.readingProgressText) {
        elements.readingProgressText.textContent =
            `Page ${currentPage} of ${TOTAL_PAGES}`;
    }
}

/* =========================================================
   SELECT SURAH
========================================================= */

async function selectSurah(surahNumber) {
    if (!surahNumber) return;

    const requestNumber = ++selectionRequestNumber;

    try {
        showToast("Opening Surah...");

        const data = await fetchQuranAPI(
            `/surah/${Number(surahNumber)}/quran-uthmani`
        );

        if (requestNumber !== selectionRequestNumber) return;

        if (!data.ayahs || !data.ayahs.length) {
            throw new Error("Surah could not be found.");
        }

        await loadPage(data.ayahs[0].page);

    } catch (error) {
        if (requestNumber !== selectionRequestNumber) return;

        console.error("Surah selection failed:", error);
        showToast("Unable to open this Surah.");
    }
}

/* =========================================================
   SELECT JUZ
========================================================= */

async function selectJuz(juzNumber) {
    if (!juzNumber) return;

    const requestNumber = ++selectionRequestNumber;

    try {
        showToast("Opening Juz...");

        const data = await fetchQuranAPI(
            `/juz/${Number(juzNumber)}/quran-uthmani`
        );

        if (requestNumber !== selectionRequestNumber) return;

        if (!data.ayahs || !data.ayahs.length) {
            throw new Error("No verses found for this Juz.");
        }

        await loadPage(data.ayahs[0].page);

    } catch (error) {
        if (requestNumber !== selectionRequestNumber) return;

        console.error("Juz selection failed:", error);
        showToast("Unable to open this Juz.");
    }
}

/* =========================================================
   AYAH SELECTION
========================================================= */

function selectAyah(ayahElement) {
    const surahNumber = Number(ayahElement.dataset.surah);
    const ayahNumber = Number(ayahElement.dataset.ayah);

    selectedAyah = currentAyahs.find(ayah =>
        ayah.surah.number === surahNumber &&
        ayah.numberInSurah === ayahNumber
    );

    if (!selectedAyah) return;

    document.querySelectorAll(".quran-ayah.selected")
        .forEach(element => {
            element.classList.remove("selected");
        });

    ayahElement.classList.add("selected");

    if (elements.selectedAyahReference) {
        elements.selectedAyahReference.textContent =
            `${selectedAyah.surah.englishName} · Ayah ${ayahNumber}`;
    }

    updateBookmarkButton();

    if (elements.ayahExtraContent) {
        elements.ayahExtraContent.hidden = true;
    }

    if (elements.ayahActionPanel) {
        elements.ayahActionPanel.hidden = false;
    }
}

function closeAyahActions() {
    if (elements.ayahActionPanel) {
        elements.ayahActionPanel.hidden = true;
    }

    document.querySelectorAll(".quran-ayah.selected")
        .forEach(element => {
            element.classList.remove("selected");
        });

    selectedAyah = null;
}

/* =========================================================
   TRANSLATION
========================================================= */

async function showAyahTranslation() {
    if (!selectedAyah) return;

    const ayah = selectedAyah;

    openContentModal(
        "Translation",
        "ENGLISH TRANSLATION",
        "Loading translation..."
    );

    try {
        const reference =
            `${ayah.surah.number}:${ayah.numberInSurah}`;

        const data = await fetchQuranAPI(
            `/ayah/${reference}/en.sahih`
        );

        if (!data) {
            throw new Error("Translation unavailable.");
        }

        if (!elements.contentModalBody) return;

        elements.contentModalBody.replaceChildren();

        const arabic = document.createElement("p");
        arabic.className = "translation-arabic";
        arabic.dir = "rtl";
        arabic.textContent = ayah.text;

        const translation = document.createElement("p");
        translation.className = "translation-text";
        translation.textContent = data.text;

        elements.contentModalBody.append(
            arabic,
            translation
        );

    } catch (error) {
        console.error("Translation error:", error);

        if (elements.contentModalBody) {
            elements.contentModalBody.textContent =
                "The translation could not be loaded. Please try again later.";
        }
    }
}

/* =========================================================
   TAFSIR RESOURCES
========================================================= */

async function getEnglishTafsir() {
    if (tafsirResources) return tafsirResources;

    const response = await fetch(
        `${QURAN_COM_API}/resources/tafsirs?language=en`
    );

    if (!response.ok) {
        throw new Error("Unable to load tafsir resources.");
    }

    const result = await response.json();

    tafsirResources = result.tafsirs || [];

    if (!tafsirResources.length) {
        throw new Error("No English tafsir resources are available.");
    }

    return tafsirResources;
}

/* =========================================================
   SHOW TAFSIR
========================================================= */

async function showAyahTafsir() {
    if (!selectedAyah) return;

    const ayah = selectedAyah;

    openContentModal(
        "Tafsir",
        "QURAN EXPLANATION",
        "Finding an available tafsir..."
    );

    try {
        const resources = await getEnglishTafsir();

        const tafsir = resources[0];

        const reference =
            `${ayah.surah.number}:${ayah.numberInSurah}`;

        const response = await fetch(
            `${QURAN_COM_API}/tafsirs/${tafsir.id}/by_ayah/${reference}`
        );

        if (!response.ok) {
            throw new Error("Unable to retrieve this tafsir.");
        }

        const result = await response.json();
        const tafsirData = result.tafsir;

        if (!elements.contentModalBody) return;

        elements.contentModalBody.replaceChildren();

        const source = document.createElement("p");
        source.className = "section-eyebrow";
        source.textContent = tafsir.name || "Tafsir";

        const referenceText = document.createElement("p");
        referenceText.textContent =
            `${ayah.surah.englishName}, Ayah ${ayah.numberInSurah}`;

        const explanation = document.createElement("p");

        /*
           Convert returned markup to plain text.
        */

        const temporary = document.createElement("div");
        temporary.innerHTML = tafsirData?.text || "";

        explanation.textContent =
            temporary.textContent ||
            "No explanation was returned.";

        explanation.style.whiteSpace = "pre-wrap";

        elements.contentModalBody.append(
            source,
            referenceText,
            explanation
        );

    } catch (error) {
        console.error("Tafsir error:", error);

        if (elements.contentModalBody) {
            elements.contentModalBody.textContent =
                "Tafsir is currently unavailable for this verse. Please try again later.";
        }
    }
}

/* =========================================================
   CONTENT MODAL
========================================================= */

function openContentModal(title, eyebrow, message) {
    if (elements.contentModalTitle) {
        elements.contentModalTitle.textContent = title;
    }

    if (elements.contentModalEyebrow) {
        elements.contentModalEyebrow.textContent = eyebrow;
    }

    if (elements.contentModalBody) {
        elements.contentModalBody.textContent = message;
    }

    if (elements.contentModal) {
        elements.contentModal.hidden = false;
    }
}

function closeContentModal() {
    if (elements.contentModal) {
        elements.contentModal.hidden = true;
    }
}

/* =========================================================
   BOOKMARKS
========================================================= */

function updateBookmarkButton() {
    if (!selectedAyah || !elements.bookmarkAyah) return;

    const bookmarks = getBookmarks();

    const reference =
        `${selectedAyah.surah.number}:${selectedAyah.numberInSurah}`;

    const isBookmarked = bookmarks.some(item =>
        item.reference === reference
    );

    elements.bookmarkAyah.innerHTML = isBookmarked
        ? '<i class="fa-solid fa-bookmark"></i><span>Saved</span>'
        : '<i class="fa-regular fa-bookmark"></i><span>Bookmark</span>';
}

function toggleBookmark() {
    if (!selectedAyah) return;

    const bookmarks = getBookmarks();

    const reference =
        `${selectedAyah.surah.number}:${selectedAyah.numberInSurah}`;

    const existingIndex = bookmarks.findIndex(item =>
        item.reference === reference
    );

    if (existingIndex >= 0) {
        bookmarks.splice(existingIndex, 1);
        showToast("Bookmark removed.");

    } else {
        bookmarks.push({
            reference,
            surah: selectedAyah.surah.englishName,
            ayah: selectedAyah.numberInSurah,
            arabic: selectedAyah.text,
            page: currentPage,
            savedAt: new Date().toISOString()
        });

        showToast("Ayah bookmarked.");
    }

    writeStorage(
        STORAGE_KEYS.bookmarks,
        JSON.stringify(bookmarks)
    );

    updateBookmarkButton();
}

/* =========================================================
   COPY AYAH
========================================================= */

async function copySelectedAyah() {
    if (!selectedAyah) return;

    const reference =
        `${selectedAyah.surah.englishName} ${selectedAyah.numberInSurah}`;

    const text =
        `${selectedAyah.text}\n${reference}`;

    try {
        if (!navigator.clipboard?.writeText) {
            throw new Error("Clipboard unavailable.");
        }

        await navigator.clipboard.writeText(text);

        showToast("Ayah copied.");

    } catch (error) {
        console.error("Copy failed:", error);
        showToast("Copy is unavailable in this browser.");
    }
}

/* =========================================================
   SETTINGS
========================================================= */

function openSettings() {
    if (elements.readerSettingsOverlay) {
        elements.readerSettingsOverlay.hidden = false;
    }
}

function closeSettings() {
    if (elements.readerSettingsOverlay) {
        elements.readerSettingsOverlay.hidden = true;
    }
}

/* =========================================================
   FONT SIZE
========================================================= */

function applyFontSize(size) {
    const parsedSize = Number(size);

    const fontSize = Math.min(
        48,
        Math.max(
            22,
            Number.isFinite(parsedSize) ? parsedSize : 32
        )
    );

    preferredFontSize = fontSize;

    if (elements.quranText) {
        elements.quranText.style.fontSize =
            `${fontSize}px`;
    }

    if (elements.arabicFontSize) {
        elements.arabicFontSize.value = fontSize;
    }

    writeStorage(
        STORAGE_KEYS.fontSize,
        String(fontSize)
    );

    requestAnimationFrame(fitMushafText);
}

function applySavedFontSize() {
    const savedSize = Number(
        readStorage(STORAGE_KEYS.fontSize, "32")
    );

    applyFontSize(
        Number.isFinite(savedSize) ? savedSize : 32
    );
}

/* =========================================================
   READING THEMES
========================================================= */

function applyTheme(theme) {
    const validThemes = ["light", "dark", "sepia"];

    if (!validThemes.includes(theme)) {
        theme = "light";
    }

    if (elements.mushafPage) {
        elements.mushafPage.classList.remove(
            "theme-dark",
            "theme-sepia"
        );

        if (theme === "dark") {
            elements.mushafPage.classList.add("theme-dark");
        }

        if (theme === "sepia") {
            elements.mushafPage.classList.add("theme-sepia");
        }
    }

    document.querySelectorAll(".theme-option").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.theme === theme
        );
    });

    writeStorage(STORAGE_KEYS.theme, theme);
}

function applySavedTheme() {
    const theme = readStorage(
        STORAGE_KEYS.theme,
        "light"
    );

    applyTheme(theme);
}

/* =========================================================
   LOADING AND ERROR STATES
========================================================= */

function showLoading() {
    if (elements.readerLoading) {
        elements.readerLoading.hidden = false;
    }

    if (elements.readerError) {
        elements.readerError.hidden = true;
    }

    if (elements.mushafPage) {
        elements.mushafPage.hidden = true;
    }
}

function showError(message) {
    if (elements.readerLoading) {
        elements.readerLoading.hidden = true;
    }

    if (elements.mushafPage) {
        elements.mushafPage.hidden = true;
    }

    if (elements.readerError) {
        elements.readerError.hidden = false;
    }

    if (elements.readerErrorMessage) {
        elements.readerErrorMessage.textContent =
            message || "Please check your internet connection.";
    }
}

/* =========================================================
   TOAST
========================================================= */

function showToast(message) {
    if (!elements.readerToast) return;

    elements.readerToast.textContent = message;
    elements.readerToast.classList.add("show");

    clearTimeout(lastToastTimeout);

    lastToastTimeout = setTimeout(() => {
        elements.readerToast.classList.remove("show");
    }, 2400);
}

/* =========================================================
   TOUCH SWIPING
========================================================= */

if (elements.mushafPage) {

    elements.mushafPage.addEventListener("touchstart", event => {
        if (event.touches.length !== 1) return;

        touchStartX = event.touches[0].clientX;
        touchStartY = event.touches[0].clientY;

    }, { passive: true });

    elements.mushafPage.addEventListener("touchend", event => {
        if (event.changedTouches.length !== 1) return;

        const endX = event.changedTouches[0].clientX;
        const endY = event.changedTouches[0].clientY;

        const differenceX = endX - touchStartX;
        const differenceY = endY - touchStartY;

        if (Math.abs(differenceX) < 65) return;

        if (
            Math.abs(differenceX) <
            Math.abs(differenceY) * 1.3
        ) {
            return;
        }

        /*
           Swipe left = next page.
           Swipe right = previous page.
        */

        if (differenceX < 0) {
            nextPage();
        } else {
            previousPage();
        }

    }, { passive: true });
}

/* =========================================================
   KEYBOARD NAVIGATION
========================================================= */

document.addEventListener("keydown", event => {
    const target = event.target;

    if (
        target instanceof HTMLElement &&
        (
            target.matches("input, select, textarea") ||
            target.isContentEditable
        )
    ) {
        return;
    }

    if (
        (elements.contentModal && !elements.contentModal.hidden) ||
        (elements.readerSettingsOverlay && !elements.readerSettingsOverlay.hidden)
    ) {
        if (event.key === "Escape") {
            closeContentModal();
            closeSettings();
            closeAyahActions();
        }

        return;
    }

    if (event.key === "ArrowLeft") {
        event.preventDefault();
        nextPage();
    }

    if (event.key === "ArrowRight") {
        event.preventDefault();
        previousPage();
    }

    if (event.key === "Escape") {
        closeAyahActions();
        closeContentModal();
        closeSettings();
    }
});

/* =========================================================
   EVENT LISTENERS
========================================================= */

if (elements.surahSelect) {
    elements.surahSelect.addEventListener("change", event => {
        selectSurah(event.target.value);
    });
}

if (elements.juzSelect) {
    elements.juzSelect.addEventListener("change", event => {
        selectJuz(event.target.value);
    });
}

if (elements.previousPage) {
    elements.previousPage.addEventListener("click", previousPage);
}

if (elements.nextPage) {
    elements.nextPage.addEventListener("click", nextPage);
}

if (elements.bottomPrevious) {
    elements.bottomPrevious.addEventListener("click", previousPage);
}

if (elements.bottomNext) {
    elements.bottomNext.addEventListener("click", nextPage);
}

if (elements.retryPage) {
    elements.retryPage.addEventListener("click", () => {
        loadPage(currentPage);
    });
}

/* =========================================================
   AYAH SELECTION
========================================================= */

if (elements.quranText) {
    elements.quranText.addEventListener("click", event => {
        const ayahElement = event.target.closest(".quran-ayah");

        if (!ayahElement) return;

        selectAyah(ayahElement);
    });
}

/* =========================================================
   AYAH ACTIONS
========================================================= */

if (elements.closeAyahActions) {
    elements.closeAyahActions.addEventListener(
        "click",
        closeAyahActions
    );
}

if (elements.showTranslation) {
    elements.showTranslation.addEventListener(
        "click",
        showAyahTranslation
    );
}

if (elements.showTafsir) {
    elements.showTafsir.addEventListener(
        "click",
        showAyahTafsir
    );
}

if (elements.bookmarkAyah) {
    elements.bookmarkAyah.addEventListener(
        "click",
        toggleBookmark
    );
}

if (elements.copyAyah) {
    elements.copyAyah.addEventListener(
        "click",
        copySelectedAyah
    );
}

/* =========================================================
   SETTINGS EVENTS
========================================================= */

if (elements.openReaderSettings) {
    elements.openReaderSettings.addEventListener(
        "click",
        openSettings
    );
}

if (elements.closeReaderSettings) {
    elements.closeReaderSettings.addEventListener(
        "click",
        closeSettings
    );
}

if (elements.readerSettingsOverlay) {
    elements.readerSettingsOverlay.addEventListener("click", event => {
        if (event.target === elements.readerSettingsOverlay) {
            closeSettings();
        }
    });
}

if (elements.arabicFontSize) {
    elements.arabicFontSize.addEventListener("input", event => {
        applyFontSize(event.target.value);
    });
}

/* =========================================================
   THEME EVENTS
========================================================= */

document.querySelectorAll(".theme-option").forEach(button => {
    button.addEventListener("click", () => {
        applyTheme(button.dataset.theme);
    });
});

/* =========================================================
   CONTENT MODAL EVENTS
========================================================= */

if (elements.closeContentModal) {
    elements.closeContentModal.addEventListener(
        "click",
        closeContentModal
    );
}

if (elements.contentModal) {
    elements.contentModal.addEventListener("click", event => {
        if (event.target === elements.contentModal) {
            closeContentModal();
        }
    });
}

/* =========================================================
   START READER
========================================================= */

initialiseReader();
