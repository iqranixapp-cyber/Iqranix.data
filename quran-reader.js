/* =========================================================
   IQRANIX QURAN READER
   Fixed Mushaf screens
   Automatic complete-verse pagination
   AlQuran Cloud API
========================================================= */

const API_BASE = "https://api.alquran.cloud/v1";
const TOTAL_PAGES = 604;

const $ = id => document.getElementById(id);

const elements = {
    surahSelect: $("surahSelect"),
    juzSelect: $("juzSelect"),

    surahNumber: $("surahNumber"),
    surahEnglishName: $("surahEnglishName"),
    surahTranslation: $("surahTranslation"),
    surahArabicName: $("surahArabicName"),

    pageJuz: $("pageJuz"),
    pageSurahName: $("pageSurahName"),

    readerLoading: $("readerLoading"),
    readerError: $("readerError"),
    readerErrorMessage: $("readerErrorMessage"),
    retryPage: $("retryPage"),

    mushafPage: $("mushafPage"),
    mushafPageContent: document.querySelector(".mushaf-page-content"),
    quranText: $("quranText"),

    surahOpening: $("surahOpening"),
    openingArabicName: $("openingArabicName"),
    openingEnglishName: $("openingEnglishName"),
    basmala: $("basmala"),

    mushafPageNumber: $("mushafPageNumber"),

    previousPage: $("previousPage"),
    nextPage: $("nextPage"),

    currentPage: $("currentPage"),
    totalPages: $("totalPages"),

    readingProgress: $("readingProgress"),
    readingProgressFill: $("readingProgressFill"),
    readingProgressText: $("readingProgressText"),

    openReaderSettings: $("openReaderSettings"),
    closeReaderSettings: $("closeReaderSettings"),
    readerSettingsOverlay: $("readerSettingsOverlay"),

    ayahActionPanel: $("ayahActionPanel"),
    selectedAyahReference: $("selectedAyahReference"),
    closeAyahActions: $("closeAyahActions"),

    showTranslation: $("showTranslation"),
    showTafsir: $("showTafsir"),
    bookmarkAyah: $("bookmarkAyah"),
    copyAyah: $("copyAyah"),

    contentModal: $("contentModal"),
    contentModalTitle: $("contentModalTitle"),
    contentModalEyebrow: $("contentModalEyebrow"),
    contentModalBody: $("contentModalBody"),
    closeContentModal: $("closeContentModal"),

    readerToast: $("readerToast")
};


/* =========================================================
   STATE
========================================================= */

let surahList = [];

let currentApiPage = 1;
let currentChunkIndex = 0;

let currentChunks = [];
let currentPageData = null;
let currentAyah = null;

let requestNumber = 0;
let toastTimer = null;

let touchStartX = 0;
let touchStartY = 0;

const pageCache = new Map();


/* =========================================================
   API
========================================================= */

async function fetchJSON(url) {
    const response = await fetch(url);

    if (!response.ok) {
        throw new Error("Unable to load Quran data. Please try again.");
    }

    const result = await response.json();

    if (result.code !== 200 || !result.data) {
        throw new Error("The Quran service returned an invalid response.");
    }

    return result.data;
}

async function fetchPage(pageNumber) {
    if (pageCache.has(pageNumber)) {
        return pageCache.get(pageNumber);
    }

    const data = await fetchJSON(
        `${API_BASE}/page/${pageNumber}/quran-uthmani`
    );

    pageCache.set(pageNumber, data);

    return data;
}


/* =========================================================
   START READER
========================================================= */

async function initialiseReader() {
    elements.totalPages.textContent = TOTAL_PAGES;

    loadSavedTheme();

    try {
        surahList = await fetchJSON(`${API_BASE}/surah`);

        elements.surahSelect.innerHTML = "";

        surahList.forEach(surah => {
            const option = document.createElement("option");

            option.value = surah.number;
            option.textContent =
                `${String(surah.number).padStart(3, "0")} ${surah.englishName}`;

            elements.surahSelect.appendChild(option);
        });

        const savedPage = Number(
            localStorage.getItem("iqranix-quran-page") || 1
        );

        const savedChunk = Number(
            localStorage.getItem("iqranix-quran-chunk") || 0
        );

        await loadApiPage(
            savedPage >= 1 && savedPage <= TOTAL_PAGES ? savedPage : 1,
            savedChunk
        );

    } catch (error) {
        showError(error.message);
    }
}


/* =========================================================
   LOAD ORIGINAL MUSHAF PAGE
========================================================= */

async function loadApiPage(pageNumber, requestedChunk = 0) {
    const thisRequest = ++requestNumber;

    currentApiPage = Math.max(
        1,
        Math.min(TOTAL_PAGES, pageNumber)
    );

    currentChunkIndex = requestedChunk;

    hideError();
    showLoading();

    elements.ayahActionPanel.hidden = true;

    try {
        const data = await fetchPage(currentApiPage);

        if (thisRequest !== requestNumber) return;

        if (!data.ayahs || !data.ayahs.length) {
            throw new Error("No verses were found on this page.");
        }

        currentPageData = data;

        // Show the page before measuring its available space.
        elements.mushafPage.hidden = false;
        hideLoading();

        prepareSurahOpening(data.ayahs[0]);

        // Wait for the browser to calculate the real layout.
        await new Promise(resolve =>
            requestAnimationFrame(() =>
                requestAnimationFrame(resolve)
            )
        );

        if (thisRequest !== requestNumber) return;

        currentChunks = paginateVerses(data.ayahs);

        if (!currentChunks.length) {
            throw new Error("Unable to arrange the verses on this page.");
        }

        currentChunkIndex = Math.min(
            currentChunkIndex,
            currentChunks.length - 1
        );

        renderCurrentChunk();

        updateNavigation();
        updateProgress();

        localStorage.setItem(
            "iqranix-quran-page",
            currentApiPage
        );

        localStorage.setItem(
            "iqranix-quran-chunk",
            currentChunkIndex
        );

    } catch (error) {
        if (thisRequest !== requestNumber) return;

        hideLoading();
        showError(error.message);
    }
}


/* =========================================================
   SURAH OPENING
========================================================= */

function prepareSurahOpening(firstAyah) {
    const surah = firstAyah.surah;
    const isBeginning = firstAyah.numberInSurah === 1;

    elements.surahOpening.hidden = !isBeginning;

    if (!isBeginning) return;

    elements.openingArabicName.textContent = surah.name;
    elements.openingEnglishName.textContent = surah.englishName;

    // Do not add a second Basmala to Al-Fatihah.
    // At-Tawbah does not begin with a Basmala.
    elements.basmala.hidden =
        surah.number === 1 || surah.number === 9;
}


/* =========================================================
   CREATE A VERSE ELEMENT
========================================================= */

function createVerseElements(ayah) {
    const verse = document.createElement("span");

    verse.className = "ayah";
    verse.dataset.surah = ayah.surah.number;
    verse.dataset.ayah = ayah.numberInSurah;
    verse.dataset.globalNumber = ayah.number;
    verse.dataset.text = ayah.text;

    verse.textContent = ayah.text;

    const marker = document.createElement("span");

    marker.className = "ayah-marker";
    marker.textContent = toArabicNumber(ayah.numberInSurah);
    marker.setAttribute(
        "aria-label",
        `Ayah ${ayah.numberInSurah}`
    );

    return { verse, marker };
}


/* =========================================================
   AUTOMATIC VERSE PAGINATION

   Measures complete verses against the actual available
   Quran text area.

   A verse and its marker are always placed together.
========================================================= */

function paginateVerses(ayahs) {
    const availableHeight = elements.quranText.clientHeight;
    const availableWidth = elements.quranText.clientWidth;

    if (!availableHeight || !availableWidth) {
        throw new Error("The reading area is not ready. Please retry.");
    }

    const measureBox = document.createElement("div");

    measureBox.className = "quran-text";

    measureBox.style.position = "fixed";
    measureBox.style.left = "-10000px";
    measureBox.style.top = "0";
    measureBox.style.width = `${availableWidth}px`;
    measureBox.style.height = "auto";
    measureBox.style.minHeight = "0";
    measureBox.style.maxHeight = "none";
    measureBox.style.overflow = "visible";
    measureBox.style.flex = "none";
    measureBox.style.visibility = "hidden";
    measureBox.style.pointerEvents = "none";

    document.body.appendChild(measureBox);

    const chunks = [];
    let currentChunk = [];

    function fits(ayah) {
        const { verse, marker } = createVerseElements(ayah);

        const previousNodes = measureBox.childNodes.length;

        measureBox.appendChild(verse);
        measureBox.appendChild(marker);
        measureBox.appendChild(document.createTextNode(" "));

        const fitsHeight =
            measureBox.scrollHeight <= availableHeight + 1;

        // Remove the candidate after measuring it.
        while (measureBox.childNodes.length > previousNodes) {
            measureBox.removeChild(measureBox.lastChild);
        }

        return fitsHeight;
    }

    ayahs.forEach(ayah => {
        if (fits(ayah)) {
            currentChunk.push(ayah);

            const { verse, marker } = createVerseElements(ayah);

            measureBox.appendChild(verse);
            measureBox.appendChild(marker);
            measureBox.appendChild(document.createTextNode(" "));

        } else {
            // Save the completed group before starting another.
            if (currentChunk.length) {
                chunks.push(currentChunk);
                currentChunk = [];
                measureBox.replaceChildren();
            }

            currentChunk.push(ayah);

            const { verse, marker } = createVerseElements(ayah);

            measureBox.appendChild(verse);
            measureBox.appendChild(marker);
            measureBox.appendChild(document.createTextNode(" "));
        }
    });

    if (currentChunk.length) {
        chunks.push(currentChunk);
    }

    measureBox.remove();

    return chunks;
}


/* =========================================================
   RENDER CURRENT READING SCREEN
========================================================= */

function renderCurrentChunk() {
    const chunk = currentChunks[currentChunkIndex];

    if (!chunk || !chunk.length) return;

    elements.quranText.replaceChildren();

    chunk.forEach((ayah, index) => {
        const { verse, marker } = createVerseElements(ayah);

        elements.quranText.appendChild(verse);
        elements.quranText.appendChild(marker);

        if (index !== chunk.length - 1) {
            elements.quranText.appendChild(
                document.createTextNode(" ")
            );
        }
    });

    const firstAyah = chunk[0];
    const surah = firstAyah.surah;

    elements.surahNumber.textContent =
        String(surah.number).padStart(2, "0");

    elements.surahEnglishName.textContent =
        surah.englishName;

    elements.surahTranslation.textContent =
        surah.englishNameTranslation;

    elements.surahArabicName.textContent =
        surah.name;

    elements.pageJuz.textContent =
        `JUZ ${firstAyah.juz}`;

    elements.pageSurahName.textContent =
        `SURAH ${surah.englishName.toUpperCase()}`;

    elements.surahSelect.value = String(surah.number);
    elements.juzSelect.value = String(firstAyah.juz);

    elements.mushafPageNumber.textContent =
        currentApiPage;

    updateNavigation();
    updateProgress();
}


/* =========================================================
   NEXT READING SCREEN
========================================================= */

async function nextPage() {
    if (currentChunkIndex < currentChunks.length - 1) {
        currentChunkIndex++;

        renderCurrentChunk();
        saveReadingPosition();

        return;
    }

    if (currentApiPage < TOTAL_PAGES) {
        await loadApiPage(currentApiPage + 1, 0);
    }
}


/* =========================================================
   PREVIOUS READING SCREEN
========================================================= */

async function previousPage() {
    if (currentChunkIndex > 0) {
        currentChunkIndex--;

        renderCurrentChunk();
        saveReadingPosition();

        return;
    }

    if (currentApiPage > 1) {
        await loadApiPage(
            currentApiPage - 1,
            Number.MAX_SAFE_INTEGER
        );
    }
}


/* =========================================================
   NAVIGATION BUTTONS
========================================================= */

elements.nextPage.addEventListener("click", nextPage);
elements.previousPage.addEventListener("click", previousPage);

function updateNavigation() {
    const isFirst =
        currentApiPage === 1 &&
        currentChunkIndex === 0;

    const isLast =
        currentApiPage === TOTAL_PAGES &&
        currentChunkIndex === currentChunks.length - 1;

    elements.previousPage.disabled = isFirst;
    elements.nextPage.disabled = isLast;
}

function saveReadingPosition() {
    localStorage.setItem(
        "iqranix-quran-page",
        currentApiPage
    );

    localStorage.setItem(
        "iqranix-quran-chunk",
        currentChunkIndex
    );
}


/* =========================================================
   PROGRESS
========================================================= */

function updateProgress() {
    const percentage = Math.round(
        (currentApiPage / TOTAL_PAGES) * 100
    );

    elements.currentPage.textContent = currentApiPage;
    elements.readingProgress.textContent = `${percentage}%`;

    elements.readingProgressFill.style.width =
        `${percentage}%`;

    elements.readingProgressText.textContent =
        `Mushaf page ${currentApiPage} of ${TOTAL_PAGES}`;
}


/* =========================================================
   SURAH SELECTOR
========================================================= */

elements.surahSelect.addEventListener("change", async () => {
    const number = Number(elements.surahSelect.value);

    if (!number) return;

    try {
        showLoading();

        const data = await fetchJSON(
            `${API_BASE}/surah/${number}/quran-uthmani`
        );

        const firstAyah = data.ayahs[0];

        if (!firstAyah || !firstAyah.page) {
            throw new Error("Unable to find the beginning of this Surah.");
        }

        await loadApiPage(firstAyah.page, 0);

    } catch (error) {
        hideLoading();
        showError(error.message);
    }
});


/* =========================================================
   JUZ SELECTOR
========================================================= */

elements.juzSelect.addEventListener("change", async () => {
    const number = Number(elements.juzSelect.value);

    if (!number) return;

    try {
        showLoading();

        const data = await fetchJSON(
            `${API_BASE}/juz/${number}/quran-uthmani`
        );

        const firstAyah = data.ayahs[0];

        if (!firstAyah || !firstAyah.page) {
            throw new Error("Unable to find the beginning of this Juz.");
        }

        await loadApiPage(firstAyah.page, 0);

    } catch (error) {
        hideLoading();
        showError(error.message);
    }
});


/* =========================================================
   SWIPE HORIZONTALLY
========================================================= */

elements.mushafPage.addEventListener("touchstart", event => {
    if (event.touches.length !== 1) return;

    touchStartX = event.touches[0].clientX;
    touchStartY = event.touches[0].clientY;

}, { passive: true });


elements.mushafPage.addEventListener("touchend", event => {
    if (event.changedTouches.length !== 1) return;

    const endX = event.changedTouches[0].clientX;
    const endY = event.changedTouches[0].clientY;

    const dx = endX - touchStartX;
    const dy = endY - touchStartY;

    if (
        Math.abs(dx) > 60 &&
        Math.abs(dx) > Math.abs(dy) * 1.3
    ) {
        if (dx < 0) {
            nextPage();
        } else {
            previousPage();
        }
    }

}, { passive: true });


/* =========================================================
   AYAH SELECTION
========================================================= */

elements.quranText.addEventListener("click", event => {
    const verse = event.target.closest(".ayah");

    if (!verse) return;

    currentAyah = {
        surah: Number(verse.dataset.surah),
        ayah: Number(verse.dataset.ayah),
        globalNumber: Number(verse.dataset.globalNumber),
        text: verse.dataset.text
    };

    elements.selectedAyahReference.textContent =
        `Surah ${currentAyah.surah} : Ayah ${currentAyah.ayah}`;

    elements.ayahActionPanel.hidden = false;

    elements.ayahActionPanel.scrollIntoView({
        behavior: "smooth",
        block: "nearest"
    });
});

elements.closeAyahActions.addEventListener("click", () => {
    elements.ayahActionPanel.hidden = true;
});


/* =========================================================
   TRANSLATION
========================================================= */

elements.showTranslation.addEventListener("click", async () => {
    if (!currentAyah) return;

    openContentModal("Translation", "QURAN TRANSLATION");

    elements.contentModalBody.textContent =
        "Loading translation...";

    try {
        const data = await fetchJSON(
            `${API_BASE}/ayah/${currentAyah.surah}:${currentAyah.ayah}/en.asad`
        );

        elements.contentModalBody.textContent = data.text;

    } catch {
        elements.contentModalBody.textContent =
            "Translation could not be loaded. Please try again.";
    }
});


/* =========================================================
   TAFSIR
========================================================= */

elements.showTafsir.addEventListener("click", async () => {
    if (!currentAyah) return;

    openContentModal("Tafsir", "VERSE EXPLANATION");

    elements.contentModalBody.textContent =
        "Loading tafsir...";

    try {
        const response = await fetch(
            `https://api.quran.com/api/v4/tafsirs/169/by_ayah/${currentAyah.surah}:${currentAyah.ayah}`
        );

        if (!response.ok) {
            throw new Error("Tafsir unavailable");
        }

        const result = await response.json();

        const tafsirText =
            result.tafsir?.text ||
            result.text ||
            "Tafsir is not available for this verse.";

        elements.contentModalBody.textContent =
            tafsirText.replace(/<[^>]*>/g, " ");

    } catch {
        elements.contentModalBody.textContent =
            "Tafsir could not be loaded right now.";
    }
});


/* =========================================================
   BOOKMARK
========================================================= */

elements.bookmarkAyah.addEventListener("click", () => {
    if (!currentAyah) return;

    const key = "iqranix-quran-bookmarks";

    let bookmarks = [];

    try {
        bookmarks = JSON.parse(
            localStorage.getItem(key) || "[]"
        );
    } catch {
        bookmarks = [];
    }

    const exists = bookmarks.some(item =>
        item.surah === currentAyah.surah &&
        item.ayah === currentAyah.ayah
    );

    if (exists) {
        showToast("This verse is already bookmarked.");
        return;
    }

    bookmarks.push({
        surah: currentAyah.surah,
        ayah: currentAyah.ayah,
        mushafPage: currentApiPage,
        readingScreen: currentChunkIndex,
        text: currentAyah.text,
        savedAt: new Date().toISOString()
    });

    localStorage.setItem(key, JSON.stringify(bookmarks));

    showToast("Verse bookmarked.");
});


/* =========================================================
   COPY
========================================================= */

elements.copyAyah.addEventListener("click", async () => {
    if (!currentAyah) return;

    const text =
        `${currentAyah.text} (${currentAyah.surah}:${currentAyah.ayah})`;

    try {
        await navigator.clipboard.writeText(text);
        showToast("Verse copied.");
    } catch {
        showToast("Copy is unavailable in this browser.");
    }
});


/* =========================================================
   MODAL
========================================================= */

function openContentModal(title, eyebrow) {
    elements.contentModalTitle.textContent = title;
    elements.contentModalEyebrow.textContent = eyebrow;
    elements.contentModalBody.textContent = "";

    elements.contentModal.hidden = false;
}

elements.closeContentModal.addEventListener("click", () => {
    elements.contentModal.hidden = true;
});

elements.contentModal.addEventListener("click", event => {
    if (event.target === elements.contentModal) {
        elements.contentModal.hidden = true;
    }
});


/* =========================================================
   SETTINGS
========================================================= */

elements.openReaderSettings.addEventListener("click", () => {
    elements.readerSettingsOverlay.hidden = false;
});

elements.closeReaderSettings.addEventListener("click", () => {
    elements.readerSettingsOverlay.hidden = true;
});

elements.readerSettingsOverlay.addEventListener("click", event => {
    if (event.target === elements.readerSettingsOverlay) {
        elements.readerSettingsOverlay.hidden = true;
    }
});


/* =========================================================
   READING THEMES
========================================================= */

function setTheme(theme) {
    const allowed = ["light", "dark", "sepia"];

    if (!allowed.includes(theme)) return;

    elements.mushafPage.dataset.theme = theme;

    localStorage.setItem("iqranix-quran-theme", theme);

    document.querySelectorAll(".theme-option").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.theme === theme
        );
    });
}

function loadSavedTheme() {
    setTheme(
        localStorage.getItem("iqranix-quran-theme") || "light"
    );
}

document.querySelectorAll(".theme-option").forEach(button => {
    button.addEventListener("click", () => {
        setTheme(button.dataset.theme);
    });
});


/* =========================================================
   LOADING AND ERROR
========================================================= */

function showLoading() {
    elements.readerLoading.hidden = false;
    elements.mushafPage.hidden = true;
    elements.readerError.hidden = true;
}

function hideLoading() {
    elements.readerLoading.hidden = true;
}

function showError(message) {
    elements.readerLoading.hidden = true;
    elements.mushafPage.hidden = true;
    elements.readerError.hidden = false;

    elements.readerErrorMessage.textContent =
        message || "Please check your internet connection.";
}

function hideError() {
    elements.readerError.hidden = true;
}

elements.retryPage.addEventListener("click", () => {
    loadApiPage(currentApiPage, currentChunkIndex);
});


/* =========================================================
   TOAST
========================================================= */

function showToast(message) {
    elements.readerToast.textContent = message;
    elements.readerToast.classList.add("show");

    clearTimeout(toastTimer);

    toastTimer = setTimeout(() => {
        elements.readerToast.classList.remove("show");
    }, 2500);
}


/* =========================================================
   ARABIC NUMBERS
========================================================= */

function toArabicNumber(number) {
    const digits = "٠١٢٣٤٥٦٧٨٩";

    return String(number).replace(/[0-9]/g, digit => {
        return digits[Number(digit)];
    });
}


/* =========================================================
   START
========================================================= */

initialiseReader();
