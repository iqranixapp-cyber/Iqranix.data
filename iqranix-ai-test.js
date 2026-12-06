
/* =========================================================
   IQRANIX AI — TEST MYSELF
   Quran Memorisation & Recitation Recognition
   Uses the existing IQRANIX Quran Worker
========================================================= */

const WORKER_URL = "https://iqranix-quran.athmanbilal16.workers.dev";

const VERSES_PER_PAGE = 50;


/* =========================================================
   ELEMENTS
========================================================= */

const $ = (id) => document.getElementById(id);

const elements = {
    backButton: $("backButton"),

    testSurahSelect: $("testSurahSelect"),
    surahLoading: $("surahLoading"),
    surahStatusDot: $("surahStatusDot"),
    surahStatusText: $("surahStatusText"),

    currentAyahNumber: $("currentAyahNumber"),

    emptyState: $("emptyState"),
    mushafContainer: $("mushafContainer"),
    mushafPage: $("testMushafPage"),
    headerSurah: $("testHeaderSurah"),
    headerTranslation: $("testHeaderTranslation"),
    mushafBismillah: $("mushafBismillah"),
    mushafLines: $("testMushafLines"),
    footerSurah: $("mushafFooterSurah"),
    footerCount: $("mushafFooterCount"),

    microphoneButton: $("testMicrophoneButton"),
    microphoneLabel: $("microphoneLabel"),
    microphoneIcon: $("microphoneIcon"),

    recognitionIndicator: $("recognitionIndicator"),
    recognitionTitle: $("recognitionTitle"),
    recognitionMessage: $("recognitionMessage"),

    previousButton: $("testPreviousAyah"),
    nextButton: $("testNextAyah"),

    disclaimer: $("testDisclaimer"),
    acceptDisclaimer: $("acceptDisclaimer"),
    acceptDisclaimerButton: $("acceptDisclaimerButton"),
    declineDisclaimer: $("declineDisclaimer"),

    helpButton: $("helpButton"),
    helpModal: $("helpModal"),
    closeHelpButton: $("closeHelpButton"),
    helpDoneButton: $("helpDoneButton"),

    messageModal: $("messageModal"),
    messageModalTitle: $("messageModalTitle"),
    messageModalText: $("messageModalText"),
    closeMessageButton: $("closeMessageButton")
};


/* =========================================================
   APPLICATION STATE
========================================================= */

let chapters = [];
let verses = [];

let currentSurah = null;
let currentAyahIndex = 0;

let completedAyahs = new Set();

let recognition = null;
let isRecording = false;
let shouldRestartRecognition = false;
let restartTimer = null;

let latestTranscript = "";
let verseStartTokenCount = 0;

let completionLocked = false;
let disclaimerAccepted = false;
let loadingSurah = false;


/* =========================================================
   GENERAL HELPERS
========================================================= */

function showMessage(title, message) {
    elements.messageModalTitle.textContent = title;
    elements.messageModalText.textContent = message;

    elements.messageModal.hidden = false;
}

function closeMessage() {
    elements.messageModal.hidden = true;
}

function setRecognitionStatus(type, title, message) {
    elements.recognitionIndicator.className =
        "recognition-indicator";

    if (type) {
        elements.recognitionIndicator.classList.add(type);
    }

    elements.recognitionTitle.textContent = title;
    elements.recognitionMessage.textContent = message;
}

function setSurahStatus(message, active = false) {
    elements.surahStatusText.textContent = message;

    elements.surahStatusDot.classList.toggle(
        "active",
        active
    );
}

function getCurrentAyahNumber() {
    return currentAyahIndex + 1;
}

function getSelectedChapterName(chapter) {
    return (
        chapter.name_simple ||
        chapter.name ||
        `Surah ${chapter.id}`
    );
}

function getChapterTranslation(chapter) {
    return (
        chapter.translated_name?.name ||
        chapter.name_translation ||
        "QURAN MEMORISATION"
    );
}


/* =========================================================
   DISCLAIMER
========================================================= */

function openDisclaimer() {
    elements.disclaimer.hidden = false;
    document.body.style.overflow = "hidden";
}

function closeDisclaimer() {
    elements.disclaimer.hidden = true;
    document.body.style.overflow = "";
}

elements.acceptDisclaimer.addEventListener("change", () => {
    elements.acceptDisclaimerButton.disabled =
        !elements.acceptDisclaimer.checked;
});

elements.acceptDisclaimerButton.addEventListener("click", () => {
    if (!elements.acceptDisclaimer.checked) return;

    disclaimerAccepted = true;

    closeDisclaimer();

    setRecognitionStatus(
        "",
        "Ready to practise",
        "Select a Surah to begin your recitation."
    );
});

elements.declineDisclaimer.addEventListener("click", () => {
    window.history.back();
});


/* =========================================================
   HELP MODAL
========================================================= */

function openHelp() {
    stopRecognition();

    elements.helpModal.hidden = false;
    document.body.style.overflow = "hidden";
}

function closeHelp() {
    elements.helpModal.hidden = true;
    document.body.style.overflow = "";
}

elements.helpButton.addEventListener("click", openHelp);
elements.closeHelpButton.addEventListener("click", closeHelp);
elements.helpDoneButton.addEventListener("click", closeHelp);

elements.closeMessageButton.addEventListener(
    "click",
    closeMessage
);


/* =========================================================
   BACK BUTTON
========================================================= */

elements.backButton.addEventListener("click", () => {
    stopRecognition();

    if (window.history.length > 1) {
        window.history.back();
    } else {
        window.location.href = "index.html";
    }
});


/* =========================================================
   LOAD SURAH LIST
========================================================= */

async function loadChapters() {
    elements.surahLoading.textContent = "Loading Surahs...";

    try {
        const response = await fetch(
            `${WORKER_URL}/api/chapters`
        );

        if (!response.ok) {
            throw new Error("Unable to load Surahs.");
        }

        const result = await response.json();

        chapters = extractChapters(result);

        if (!chapters.length) {
            throw new Error("No Surahs were returned.");
        }

        populateSurahSelect();

        elements.surahLoading.textContent =
            `${chapters.length} Surahs available`;

        const savedSurah = localStorage.getItem(
            "iqranix_test_surah"
        );

        if (savedSurah) {
            const savedChapter = chapters.find(
                chapter => String(chapter.id) === savedSurah
            );

            if (savedChapter) {
                elements.testSurahSelect.value = savedSurah;
                await selectSurah(savedSurah);
            }
        }

    } catch (error) {
        console.error("Chapter loading error:", error);

        elements.surahLoading.textContent = "Unable to load";

        setRecognitionStatus(
            "incorrect",
            "Unable to load Surahs",
            "Please check your internet connection and reload the page."
        );

        setSurahStatus("Surah list could not be loaded.");
    }
}


function extractChapters(result) {
    if (Array.isArray(result)) {
        return result;
    }

    const possibleArrays = [
        result?.chapters,
        result?.data?.chapters,
        result?.data,
        result?.results
    ];

    for (const item of possibleArrays) {
        if (Array.isArray(item)) {
            return item;
        }
    }

    return [];
}


function populateSurahSelect() {
    elements.testSurahSelect.innerHTML = "";

    const defaultOption = document.createElement("option");

    defaultOption.value = "";
    defaultOption.textContent = "Select a Surah";

    elements.testSurahSelect.appendChild(defaultOption);

    chapters.forEach(chapter => {
        const option = document.createElement("option");

        option.value = chapter.id;

        option.textContent =
            `${chapter.id}. ${getSelectedChapterName(chapter)}`;

        elements.testSurahSelect.appendChild(option);
    });
}


/* =========================================================
   SURAH SELECTION
========================================================= */

elements.testSurahSelect.addEventListener("change", async () => {
    const surahId = elements.testSurahSelect.value;

    if (!surahId) return;

    await selectSurah(surahId);
});


async function selectSurah(surahId) {
    if (loadingSurah) return;

    const chapter = chapters.find(
        item => String(item.id) === String(surahId)
    );

    if (!chapter) return;

    loadingSurah = true;

    stopRecognition();

    currentSurah = chapter;
    currentAyahIndex = 0;

    verses = [];
    completedAyahs.clear();

    elements.microphoneButton.disabled = true;
    elements.previousButton.disabled = true;
    elements.nextButton.disabled = true;

    elements.emptyState.hidden = true;
    elements.mushafContainer.hidden = true;

    elements.surahLoading.textContent = "Loading verses...";

    setSurahStatus("Preparing your Mushaf page...");

    setRecognitionStatus(
        "listening",
        "Loading Surah",
        "Please wait while the practice page is prepared."
    );

    try {
        verses = await loadAllVerses(chapter.id);

        if (!verses.length) {
            throw new Error("No verses were found for this Surah.");
        }

        localStorage.setItem(
            "iqranix_test_surah",
            String(chapter.id)
        );

        elements.headerSurah.textContent =
            getSelectedChapterName(chapter).toUpperCase();

        elements.headerTranslation.textContent =
            getChapterTranslation(chapter).toUpperCase();

        elements.footerSurah.textContent =
            getSelectedChapterName(chapter).toUpperCase();

        // Keep the page blank: do not display Quran text.
        elements.mushafBismillah.hidden = true;

        renderVerseNumbers();

        elements.mushafContainer.hidden = false;
        elements.emptyState.hidden = true;

        elements.microphoneButton.disabled = false;
        elements.previousButton.disabled = true;
        elements.nextButton.disabled = verses.length <= 1;

        elements.surahLoading.textContent =
            `${verses.length} verses loaded`;

        setSurahStatus(
            `${getSelectedChapterName(chapter)} is ready`,
            true
        );

        setRecognitionStatus(
            "",
            "Ready to recite",
            "Tap the microphone when you are ready."
        );

        updateCurrentAyah();

    } catch (error) {
        console.error("Surah loading error:", error);

        elements.emptyState.hidden = false;
        elements.mushafContainer.hidden = true;

        elements.surahLoading.textContent = "Loading failed";

        setSurahStatus("Could not load this Surah.");

        setRecognitionStatus(
            "incorrect",
            "Unable to open Surah",
            "Please try selecting it again."
        );

        showMessage(
            "Unable to Load Surah",
            "We could not load the verses. Please check your connection and try again."
        );

    } finally {
        loadingSurah = false;
    }
}


/* =========================================================
   LOAD ALL VERSES
========================================================= */

async function loadAllVerses(chapterNumber) {
    const allVerses = [];

    let page = 1;
    let keepLoading = true;

    while (keepLoading) {
        const url =
            `${WORKER_URL}/api/verses/by_chapter` +
            `?chapter_number=${chapterNumber}` +
            `&words=true` +
            `&word_fields=text_uthmani,page_number,line_number` +
            `&mushaf=1` +
            `&per_page=${VERSES_PER_PAGE}` +
            `&page=${page}`;

        const response = await fetch(url);

        if (!response.ok) {
            throw new Error(
                `Verse request failed: ${response.status}`
            );
        }

        const result = await response.json();

        const batch = extractVerses(result);

        if (!batch.length) {
            keepLoading = false;
            break;
        }

        allVerses.push(...batch);

        if (batch.length < VERSES_PER_PAGE) {
            keepLoading = false;
        } else {
            page++;

            // Safety limit in case the API repeats pages.
            if (page > 30) {
                keepLoading = false;
            }
        }
    }

    return allVerses;
}


function extractVerses(result) {
    if (Array.isArray(result)) {
        return result;
    }

    const possibleArrays = [
        result?.verses,
        result?.data?.verses,
        result?.data,
        result?.results
    ];

    for (const item of possibleArrays) {
        if (Array.isArray(item)) {
            return item;
        }
    }

    return [];
}


/* =========================================================
   RENDER BLANK MUSHAF VERSE NUMBERS
========================================================= */

function renderVerseNumbers() {
    elements.mushafLines.innerHTML = "";

    verses.forEach((verse, index) => {
        const number = document.createElement("button");

        number.type = "button";
        number.className = "test-ayah-number";

        number.textContent = index + 1;

        number.setAttribute(
            "aria-label",
            `Go to verse ${index + 1}`
        );

        number.addEventListener("click", () => {
            stopRecognition();

            currentAyahIndex = index;

            updateCurrentAyah();

            setRecognitionStatus(
                "",
                `Ayah ${index + 1} selected`,
                "Tap the microphone to begin reciting."
            );
        });

        elements.mushafLines.appendChild(number);
    });

    updateVerseMarkers();
}


function updateVerseMarkers() {
    const markers = elements.mushafLines.querySelectorAll(
        ".test-ayah-number"
    );

    markers.forEach((marker, index) => {
        marker.classList.remove(
            "current",
            "correct",
            "incorrect"
        );

        if (completedAyahs.has(index)) {
            marker.classList.add("correct");
        }

        if (index === currentAyahIndex) {
            marker.classList.add("current");
        }
    });
}


/* =========================================================
   CURRENT AYAH
========================================================= */

function updateCurrentAyah() {
    if (!verses.length) return;

    const number = getCurrentAyahNumber();

    elements.currentAyahNumber.textContent = number;

    elements.footerCount.textContent =
        `AYAH ${number} / ${verses.length}`;

    elements.previousButton.disabled =
        currentAyahIndex === 0;

    elements.nextButton.disabled =
        currentAyahIndex >= verses.length - 1;

    updateVerseMarkers();
}


function goToPreviousAyah() {
    if (currentAyahIndex <= 0) return;

    stopRecognition();

    currentAyahIndex--;

    updateCurrentAyah();

    setRecognitionStatus(
        "",
        `Ayah ${getCurrentAyahNumber()}`,
        "You can repeat this verse."
    );
}


function goToNextAyah() {
    if (currentAyahIndex >= verses.length - 1) return;

    stopRecognition();

    currentAyahIndex++;

    updateCurrentAyah();

    setRecognitionStatus(
        "",
        `Ayah ${getCurrentAyahNumber()}`,
        "Tap the microphone to recite."
    );
}


elements.previousButton.addEventListener(
    "click",
    goToPreviousAyah
);

elements.nextButton.addEventListener(
    "click",
    goToNextAyah
);


/* =========================================================
   ARABIC TEXT NORMALISATION
   Used internally only.
   Never displayed on the Mushaf page.
========================================================= */

function normalizeArabic(text) {
    return String(text || "")
        .normalize("NFC")

        // Remove Arabic vowel marks and Quranic annotations.
        .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g, "")

        // Remove tatweel.
        .replace(/\u0640/g, "")

        // Normalize Alef variations.
        .replace(/[أإآٱ]/g, "ا")

        // Normalize letter variations.
        .replace(/ى/g, "ي")
        .replace(/ة/g, "ه")

        // Remove punctuation and non-Arabic symbols.
        .replace(/[^\u0621-\u064A\s]/g, " ")

        .replace(/\s+/g, " ")
        .trim();
}


function getArabicTokens(text) {
    const normalized = normalizeArabic(text);

    return normalized
        ? normalized.split(" ").filter(Boolean)
        : [];
}


/* =========================================================
   GET EXPECTED VERSE TEXT
   Used only for internal comparison.
========================================================= */

function getExpectedVerseText(verse) {
    return (
        verse?.text_uthmani ||
        verse?.text ||
        verse?.verse_text ||
        ""
    );
}


/* =========================================================
   SPEECH RECOGNITION SUPPORT
========================================================= */

const SpeechRecognition =
    window.SpeechRecognition ||
    window.webkitSpeechRecognition;


function createRecognition() {
    if (!SpeechRecognition) {
        return false;
    }

    recognition = new SpeechRecognition();

    recognition.lang = "ar-SA";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 3;

    recognition.onstart = () => {
        isRecording = true;

        elements.microphoneButton.classList.add("recording");

        elements.microphoneLabel.textContent = "LISTENING...";

        setRecognitionStatus(
            "listening",
            "Listening to your recitation",
            `Recite Ayah ${getCurrentAyahNumber()} clearly.`
        );
    };


    recognition.onresult = (event) => {
        let combinedTranscript = "";

        for (let i = 0; i < event.results.length; i++) {
            const alternatives = event.results[i];

            if (alternatives && alternatives[0]) {
                combinedTranscript +=
                    " " + alternatives[0].transcript;
            }
        }

        latestTranscript = combinedTranscript.trim();

        processRecognition();
    };


    recognition.onerror = (event) => {
        console.warn(
            "Speech recognition error:",
            event.error
        );

        if (event.error === "not-allowed" ||
            event.error === "service-not-allowed") {

            shouldRestartRecognition = false;

            stopRecognition();

            showMessage(
                "Microphone Permission",
                "Please allow microphone access in your browser settings before trying again."
            );

            setRecognitionStatus(
                "incorrect",
                "Microphone permission needed",
                "Allow microphone access to continue."
            );

            return;
        }

        if (event.error === "audio-capture") {
            shouldRestartRecognition = false;
            stopRecognition();

            showMessage(
                "Microphone Unavailable",
                "Your device could not access a microphone. Check your microphone connection and permissions."
            );

            return;
        }

        if (event.error === "network") {
            shouldRestartRecognition = false;
            stopRecognition();

            showMessage(
                "Recognition Connection",
                "Speech recognition could not connect. Check your internet connection and try again."
            );

            return;
        }

        if (event.error === "no-speech") {
            setRecognitionStatus(
                "listening",
                "No speech detected",
                "Please speak clearly near your microphone."
            );
        }
    };


    recognition.onend = () => {
        isRecording = false;

        elements.microphoneButton.classList.remove("recording");

        if (shouldRestartRecognition) {
            restartTimer = setTimeout(() => {
                if (
                    shouldRestartRecognition &&
                    !isRecording
                ) {
                    startRecognitionSession();
                }
            }, 350);

        } else {
            elements.microphoneLabel.textContent =
                "START RECITATION";
        }
    };

    return true;
}


/* =========================================================
   START / STOP RECOGNITION
========================================================= */

function startRecognitionSession() {
    if (!recognition || isRecording) return;

    try {
        recognition.start();
    } catch (error) {
        console.warn("Recognition start:", error);
    }
}


function startRecognition() {
    if (!disclaimerAccepted) {
        openDisclaimer();
        return;
    }

    if (!verses.length) {
        showMessage(
            "Select a Surah",
            "Please select a Surah before starting your recitation."
        );
        return;
    }

    if (!SpeechRecognition) {
        showMessage(
            "Speech Recognition Unavailable",
            "This browser does not support Arabic speech recognition. Please try a compatible version of Chrome."
        );
        return;
    }

    if (isRecording) {
        stopRecognition();

        setRecognitionStatus(
            "",
            "Recitation paused",
            "Tap the microphone when you are ready to continue."
        );

        return;
    }

    if (!recognition && !createRecognition()) {
        return;
    }

    clearTimeout(restartTimer);

    latestTranscript = "";
    verseStartTokenCount = 0;

    const expected = getArabicTokens(
        getExpectedVerseText(verses[currentAyahIndex])
    );

    if (!expected.length) {
        showMessage(
            "Verse Unavailable",
            "The text needed for internal recognition could not be loaded."
        );
        return;
    }

    completionLocked = false;
    shouldRestartRecognition = true;

    startRecognitionSession();
}


function stopRecognition() {
    shouldRestartRecognition = false;

    clearTimeout(restartTimer);

    if (recognition && isRecording) {
        try {
            recognition.stop();
        } catch (error) {
            console.warn(error);
        }
    }

    isRecording = false;

    elements.microphoneButton.classList.remove("recording");

    elements.microphoneLabel.textContent =
        "START RECITATION";
}


elements.microphoneButton.addEventListener(
    "click",
    startRecognition
);


/* =========================================================
   SPEECH COMPARISON
========================================================= */

function editDistance(first, second) {
    const rows = first.length + 1;
    const cols = second.length + 1;

    const matrix = Array.from(
        { length: rows },
        () => Array(cols).fill(0)
    );

    for (let i = 0; i < rows; i++) {
        matrix[i][0] = i;
    }

    for (let j = 0; j < cols; j++) {
        matrix[0][j] = j;
    }

    for (let i = 1; i < rows; i++) {
        for (let j = 1; j < cols; j++) {
            const cost =
                first[i - 1] === second[j - 1] ? 0 : 1;

            matrix[i][j] = Math.min(
                matrix[i - 1][j] + 1,
                matrix[i][j - 1] + 1,
                matrix[i - 1][j - 1] + cost
            );
        }
    }

    return matrix[rows - 1][cols - 1];
}


function calculateSimilarity(expected, spoken) {
    if (!expected.length || !spoken.length) return 0;

    const distance = editDistance(expected, spoken);

    return Math.max(
        0,
        1 - distance / Math.max(expected.length, spoken.length)
    );
}


/* =========================================================
   PROCESS RECOGNISED SPEECH
========================================================= */

function processRecognition() {
    if (completionLocked || !verses.length) return;

    const expectedText = getExpectedVerseText(
        verses[currentAyahIndex]
    );

    const expectedTokens = getArabicTokens(expectedText);

    const allSpokenTokens = getArabicTokens(latestTranscript);

    const spokenTokens = allSpokenTokens.slice(
        verseStartTokenCount
    );

    if (!expectedTokens.length || !spokenTokens.length) {
        return;
    }

    if (spokenTokens.length < 3) {
        setRecognitionStatus(
            "listening",
            "Listening...",
            "Continue reciting your verse."
        );

        return;
    }

    const comparedTokens = spokenTokens.slice(
        0,
        expectedTokens.length
    );

    const similarity = calculateSimilarity(
        expectedTokens.slice(0, comparedTokens.length),
        comparedTokens
    );

    const expectedLength = expectedTokens.length;

    const spokenLength = spokenTokens.length;

    // A match needs enough words to avoid premature green feedback.
    if (
        spokenLength >= expectedLength &&
        similarity >= 0.88
    ) {
        markAyahCorrect();
        return;
    }

    // Give speech recognition room to correct its interim results.
    if (
        spokenLength >= 4 &&
        similarity < 0.48
    ) {
        setRecognitionStatus(
            "incorrect",
            "Possible mismatch",
            "The recognised words do not closely match this verse. Please repeat it."
        );

        return;
    }

    setRecognitionStatus(
        "listening",
        "Recitation in progress",
        "Keep reciting. Your words are being checked."
    );
}


/* =========================================================
   AYAH COMPLETION
========================================================= */

function markAyahCorrect() {
    if (completionLocked) return;

    completionLocked = true;

    const finishedIndex = currentAyahIndex;

    completedAyahs.add(finishedIndex);

    updateVerseMarkers();

    setRecognitionStatus(
        "correct",
        "Ayah recognised",
        `Ayah ${finishedIndex + 1} received a strong text match.`
    );

    if (currentAyahIndex < verses.length - 1) {
        setTimeout(() => {
            if (currentAyahIndex !== finishedIndex) return;

            currentAyahIndex++;

            verseStartTokenCount = getArabicTokens(
                latestTranscript
            ).length;

            completionLocked = false;

            updateCurrentAyah();

            setRecognitionStatus(
                "listening",
                "Next Ayah",
                `Continue with Ayah ${getCurrentAyahNumber()}.`
            );

        }, 1100);

    } else {
        setTimeout(() => {
            stopRecognition();

            setRecognitionStatus(
                "correct",
                "Surah completed",
                "You have reached the end of this Surah. Well done."
            );

            elements.microphoneButton.disabled = true;

        }, 1100);
    }
}


/* =========================================================
   INITIALISE
========================================================= */

function initialiseApp() {
    // Show the disclaimer before practice begins.
    openDisclaimer();

    // Prevent microphone interaction until a Surah is loaded.
    elements.microphoneButton.disabled = true;

    // Hide Bismillah so the practice page contains only verse numbers.
    elements.mushafBismillah.hidden = true;

    loadChapters();
}

initialiseApp();


/* =========================================================
   CLEAN UP
========================================================= */

window.addEventListener("pagehide", () => {
    stopRecognition();

    if (recognition) {
        try {
            recognition.abort();
        } catch (error) {
            console.warn(error);
        }
    }
});
