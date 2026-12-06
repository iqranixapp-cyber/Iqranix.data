
/* =========================================================
   IQRANIX AI — TEST MYSELF
   Blank Mushaf + Verse Numbering + Arabic Speech Recognition
========================================================= */

"use strict";

/* =========================================================
   CONFIGURATION
========================================================= */

const WORKER =
    "https://iqranix-quran.athmanbilal16.workers.dev";

const TOTAL_VERSES_PER_PAGE = 15;
const DEFAULT_SURAH = 1;

const SpeechRecognition =
    window.SpeechRecognition ||
    window.webkitSpeechRecognition;

/* =========================================================
   ELEMENTS
========================================================= */

const $ = id => document.getElementById(id);

const elements = {
    surahSelect: $("testSurahSelect"),

    page: $("testMushafPage"),
    lines: $("blankMushafLines"),

    surahName: $("pageSurahName"),
    juzNumber: $("pageJuzNumber"),

    ayahNumber: $("currentAyahNumber"),

    microphone: $("microphoneButton") ||
        document.querySelector(".microphone-button"),

    microphoneIcon: $("microphoneIcon"),
    microphoneLabel: $("microphoneLabel"),

    recognitionFeedback: $("recognitionFeedback"),
    recognitionTitle: $("recognitionTitle"),
    recognitionMessage: $("recognitionMessage"),
    recognitionIndicator: $("recognitionIndicator"),

    previousButton: $("previousAyahButton"),
    nextButton: $("nextAyahButton"),

    practiceStatus: $("practiceStatus"),
    statusIndicator: $("practiceStatusIndicator"),

    disclaimer: $("disclaimerOverlay") ||
        document.querySelector(".disclaimer-overlay"),

    disclaimerCheckbox: $("disclaimerCheckbox"),
    disclaimerAccept: $("acceptDisclaimer"),
    disclaimerBack: $("disclaimerBack"),

    helpButton: $("helpButton")
};

/* =========================================================
   APPLICATION STATE
========================================================= */

let chapters = [];
let verses = [];

let currentSurah = DEFAULT_SURAH;
let currentAyahIndex = 0;

let recognition = null;
let isListening = false;
let isStarting = false;

let spokenText = "";
let lastProcessedText = "";

let recognitionSupported = Boolean(SpeechRecognition);

let requestToken = 0;

/* =========================================================
   HELPERS
========================================================= */

function setStatus(message, state = "") {

    const status = elements.practiceStatus;

    if (status) {
        status.textContent = message;
    }

    if (elements.statusIndicator) {

        elements.statusIndicator.className = "";

        if (state) {
            elements.statusIndicator.classList.add(state);
        }
    }
}

function getCurrentVerse() {
    return verses[currentAyahIndex] || null;
}

function getVerseNumber(verse) {

    return Number(
        verse?.verse_number ||
        verse?.numberInSurah ||
        currentAyahIndex + 1
    );
}

function getVerseText(verse) {

    return (
        verse?.text_uthmani ||
        verse?.text ||
        verse?.text_uthmani_simple ||
        ""
    );
}

function normalizeArabic(text) {

    return String(text || "")

        // Remove Arabic vowel marks.
        .replace(/[\u064B-\u065F\u0670]/g, "")

        // Normalize different forms of Alif.
        .replace(/[أإآٱ]/g, "ا")

        // Normalize Arabic letters.
        .replace(/ى/g, "ي")
        .replace(/ؤ/g, "و")
        .replace(/ئ/g, "ي")

        // Remove Quranic annotation marks.
        .replace(/[\u06D6-\u06ED]/g, "")

        // Remove punctuation.
        .replace(/[،؛؟!.,:]/g, " ")

        // Remove non-Arabic characters.
        .replace(/[^\u0600-\u06FF\s]/g, " ")

        .replace(/\s+/g, " ")
        .trim();
}

function getWords(text) {
    return normalizeArabic(text)
        .split(" ")
        .filter(Boolean);
}

/* =========================================================
   API REQUEST
========================================================= */

async function apiRequest(url) {

    const response = await fetch(url, {
        method: "GET",
        headers: {
            Accept: "application/json"
        }
    });

    let data;

    try {
        data = await response.json();
    } catch {
        throw new Error("The Quran server returned an invalid response.");
    }

    if (!response.ok || data?.success === false) {

        throw new Error(
            data?.error ||
            `Quran request failed (${response.status}).`
        );
    }

    return data;
}

/* =========================================================
   LOAD SURAH LIST
========================================================= */

async function loadSurahs() {

    setStatus("Loading Surahs...");

    try {

        let data;

        try {

            data = await apiRequest(
                `${WORKER}/api/chapters`
            );

        } catch {

            const response = await fetch(
                "https://api.alquran.cloud/v1/surah"
            );

            if (!response.ok) {
                throw new Error("Unable to load the Surah list.");
            }

            const result = await response.json();

            data = {
                chapters: result.data
            };
        }

        chapters =
            data.chapters ||
            data.data?.chapters ||
            data.data ||
            [];

        if (!Array.isArray(chapters) || !chapters.length) {
            throw new Error("No Surahs were found.");
        }

        elements.surahSelect.innerHTML = "";

        chapters.forEach(chapter => {

            const number = Number(
                chapter.id || chapter.number
            );

            const name =
                chapter.name_simple ||
                chapter.englishName ||
                chapter.name ||
                `Surah ${number}`;

            const arabic =
                chapter.name_arabic ||
                chapter.arabicName ||
                "";

            const option = document.createElement("option");

            option.value = number;
            option.textContent =
                `${number}. ${name} — ${arabic}`;

            elements.surahSelect.appendChild(option);
        });

        const saved = Number(
            localStorage.getItem("iqranix_test_surah") ||
            DEFAULT_SURAH
        );

        const initial = chapters.some(
            chapter =>
                Number(chapter.id || chapter.number) === saved
        ) ? saved : DEFAULT_SURAH;

        elements.surahSelect.value = initial;

        await selectSurah(initial);

    } catch (error) {

        console.error(error);

        setStatus(error.message);
    }
}

/* =========================================================
   LOAD CHAPTER VERSES
========================================================= */

async function loadChapterVerses(chapterNumber) {

    const allVerses = [];

    let page = 1;
    let totalPages = 1;

    while (page <= totalPages) {

        const params = new URLSearchParams({
            chapter_number: String(chapterNumber),
            per_page: "50",
            page: String(page),
            words: "false"
        });

        const data = await apiRequest(
            `${WORKER}/api/verses/by_chapter?${params}`
        );

        const returned =
            data.verses ||
            data.data?.verses ||
            [];

        if (!Array.isArray(returned)) {
            throw new Error("The Quran server returned invalid verses.");
        }

        allVerses.push(...returned);

        const pagination =
            data.pagination ||
            data.meta?.pagination ||
            {};

        const reportedPages = Number(
            pagination.total_pages ||
            pagination.totalPages ||
            0
        );

        if (reportedPages > 0) {
            totalPages = reportedPages;
        } else if (returned.length < 50) {
            break;
        } else {
            totalPages = page + 1;
        }

        page++;

        if (page > 20) break;
    }

    allVerses.sort(
        (a, b) =>
            Number(a.verse_number) -
            Number(b.verse_number)
    );

    if (!allVerses.length) {
        throw new Error("No verses were returned for this Surah.");
    }

    return allVerses;
}

/* =========================================================
   SELECT SURAH
========================================================= */

async function selectSurah(number) {

    const thisRequest = ++requestToken;

    stopListening();

    currentSurah = Number(number);
    currentAyahIndex = 0;

    spokenText = "";
    lastProcessedText = "";

    verses = [];

    localStorage.setItem(
        "iqranix_test_surah",
        String(currentSurah)
    );

    setStatus("Preparing your Mushaf page...");

    if (elements.lines) {
        elements.lines.innerHTML = "";
    }

    try {

        const data = await loadChapterVerses(currentSurah);

        if (thisRequest !== requestToken) return;

        verses = data;

        const chapter = chapters.find(
            item =>
                Number(item.id || item.number) === currentSurah
        );

        const name =
            chapter?.name_simple ||
            chapter?.englishName ||
            `Surah ${currentSurah}`;

        if (elements.surahName) {
            elements.surahName.textContent =
                name.toUpperCase();
        }

        if (elements.surahSelect) {
            elements.surahSelect.value = currentSurah;
        }

        renderNumberedPage();

        setStatus(
            `${name} · ${verses.length} verses loaded`
        );

        updateAyahNumber();

    } catch (error) {

        console.error("Surah loading error:", error);

        setStatus(error.message);
    }
}

/* =========================================================
   RENDER BLANK MUSHAF PAGE
   No Quran text is displayed.
   Only verse numbers appear.
========================================================= */

function renderNumberedPage() {

    if (!elements.lines) return;

    elements.lines.innerHTML = "";

    const first = currentAyahIndex;

    const last = Math.min(
        first + TOTAL_VERSES_PER_PAGE,
        verses.length
    );

    for (let index = first; index < last; index++) {

        const verse = verses[index];

        const row = document.createElement("div");

        row.className = "blank-line";

        const marker = document.createElement("span");

        marker.className = "verse-number";

        marker.textContent =
            toArabicNumber(getVerseNumber(verse));

        marker.dataset.ayahIndex = index;

        marker.setAttribute(
            "aria-label",
            `Verse ${getVerseNumber(verse)}`
        );

        row.appendChild(marker);

        elements.lines.appendChild(row);
    }

    updateAyahNumber();
}

/* =========================================================
   ARABIC NUMBERS
========================================================= */

function toArabicNumber(number) {

    const digits = [
        "٠", "١", "٢", "٣", "٤",
        "٥", "٦", "٧", "٨", "٩"
    ];

    return String(number).replace(
        /\d/g,
        digit => digits[Number(digit)]
    );
}

/* =========================================================
   UPDATE CURRENT VERSE
========================================================= */

function updateAyahNumber() {

    const verse = getCurrentVerse();

    if (!verse) return;

    const number = getVerseNumber(verse);

    if (elements.ayahNumber) {
        elements.ayahNumber.textContent =
            `Ayah ${number}`;
    }

    document.querySelectorAll(
        ".verse-number"
    ).forEach(marker => {

        marker.classList.toggle(
            "current",
            Number(marker.dataset.ayahIndex) === currentAyahIndex
        );
    });
}

/* =========================================================
   MOVE TO NEXT VERSE
========================================================= */

function nextAyah() {

    if (currentAyahIndex >= verses.length - 1) {

        stopListening();

        setStatus("You have reached the end of this Surah.");

        return;
    }

    currentAyahIndex++;

    spokenText = "";
    lastProcessedText = "";

    resetFeedback();

    if (
        currentAyahIndex % TOTAL_VERSES_PER_PAGE === 0
    ) {
        renderNumberedPage();
    } else {
        updateAyahNumber();
    }

    setStatus(
        `Continue with Ayah ${getVerseNumber(getCurrentVerse())}`
    );
}

/* =========================================================
   PREVIOUS VERSE
========================================================= */

function previousAyah() {

    if (currentAyahIndex <= 0) return;

    stopListening();

    currentAyahIndex--;

    spokenText = "";
    lastProcessedText = "";

    resetFeedback();
    renderNumberedPage();

    setStatus(
        `Ayah ${getVerseNumber(getCurrentVerse())}`
    );
}

/* =========================================================
   FEEDBACK INDICATOR
========================================================= */

function showFeedback(state, title, message) {

    const box = elements.recognitionFeedback;

    if (!box) return;

    box.classList.remove(
        "correct",
        "incorrect",
        "listening"
    );

    if (state) {
        box.classList.add(state);
    }

    if (elements.recognitionTitle) {
        elements.recognitionTitle.textContent = title;
    }

    if (elements.recognitionMessage) {
        elements.recognitionMessage.textContent = message;
    }
}

function resetFeedback() {

    showFeedback(
        "",
        "Ready to practise",
        "Start reciting when you are ready."
    );
}

/* =========================================================
   SPEECH COMPARISON
========================================================= */

function compareRecitation(transcript) {

    const verse = getCurrentVerse();

    if (!verse) return;

    const expected = getWords(getVerseText(verse));
    const spoken = getWords(transcript);

    if (!expected.length || !spoken.length) return;

    const matching = countMatchingWords(
        expected,
        spoken
    );

    const ratio = matching / Math.max(
        expected.length,
        spoken.length
    );

    /*
       Only assess after enough words have been recognised.
       This reduces false red warnings from short speech fragments.
    */

    if (spoken.length < 3) {

        showFeedback(
            "listening",
            "Listening...",
            "Keep reciting. Your words are being checked."
        );

        return;
    }

    if (ratio >= 0.78) {

        showFeedback(
            "correct",
            "Good match",
            "The recognised words are matching this verse."
        );

    } else if (spoken.length >= 4) {

        showFeedback(
            "incorrect",
            "Check your recitation",
            "The recognised words do not fully match. Try again carefully."
        );
    }

    /*
       Advance only when most of the expected verse
       has been recognised and the match is strong.
    */

    const expectedCoverage =
        matching / expected.length;

    if (
        expectedCoverage >= 0.88 &&
        spoken.length >= Math.min(4, expected.length)
    ) {

        setTimeout(() => {

            if (!isListening) return;

            if (
                getCurrentVerse() === verse
            ) {
                nextAyah();
            }

        }, 900);
    }
}

/* =========================================================
   WORD MATCHING
   Allows a small amount of recognition variation.
========================================================= */

function countMatchingWords(expected, spoken) {

    let matched = 0;
    let searchFrom = 0;

    for (const spokenWord of spoken) {

        let found = false;

        for (
            let i = searchFrom;
            i < expected.length;
            i++
        ) {

            if (expected[i] === spokenWord) {

                matched++;
                searchFrom = i + 1;
                found = true;

                break;
            }
        }

        if (!found) {

            // Allow minor differences in recognised Arabic words.
            for (
                let i = searchFrom;
                i < expected.length;
                i++
            ) {

                if (
                    expected[i].length > 2 &&
                    spokenWord.length > 2 &&
                    (
                        expected[i].includes(spokenWord) ||
                        spokenWord.includes(expected[i])
                    )
                ) {

                    matched++;
                    searchFrom = i + 1;
                    break;
                }
            }
        }
    }

    return matched;
}

/* =========================================================
   MICROPHONE UI
========================================================= */

function updateMicrophoneUI() {

    if (elements.microphone) {

        elements.microphone.classList.toggle(
            "listening",
            isListening
        );

        elements.microphone.setAttribute(
            "aria-label",
            isListening ? "Stop listening" : "Start listening"
        );
    }

    if (elements.microphoneIcon) {
        elements.microphoneIcon.textContent =
            isListening ? "■" : "🎙";
    }

    if (elements.microphoneLabel) {
        elements.microphoneLabel.textContent =
            isListening ? "STOP" : "START";
    }

    const recordingDot = document.querySelector(
        ".recording-dot"
    );

    if (recordingDot) {
        recordingDot.classList.toggle(
            "active",
            isListening
        );
    }
}

/* =========================================================
   START SPEECH RECOGNITION
========================================================= */

function startListening() {

    if (!recognitionSupported) {

        showFeedback(
            "incorrect",
            "Voice recognition unavailable",
            "Use a supported browser with microphone and speech recognition access."
        );

        setStatus(
            "Speech recognition is not supported in this browser."
        );

        return;
    }

    if (isListening || isStarting) return;

    const verse = getCurrentVerse();

    if (!verse) {

        setStatus("Select a Surah first.");

        return;
    }

    spokenText = "";
    lastProcessedText = "";

    resetFeedback();

    recognition = new SpeechRecognition();

    recognition.lang = "ar-SA";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 3;

    recognition.onstart = () => {

        isStarting = false;
        isListening = true;

        updateMicrophoneUI();

        showFeedback(
            "listening",
            "Listening...",
            "Recite the selected verse clearly."
        );

        setStatus("Microphone is listening.", "listening");
    };

    recognition.onresult = event => {

        let interim = "";
        let finalText = "";

        for (
            let i = event.resultIndex;
            i < event.results.length;
            i++
        ) {

            const result = event.results[i];

            if (!result || !result[0]) continue;

            if (result.isFinal) {
                finalText += result[0].transcript + " ";
            } else {
                interim += result[0].transcript + " ";
            }
        }

        if (finalText.trim()) {

            spokenText += " " + finalText;

            spokenText = spokenText.trim();

            lastProcessedText = spokenText;

            compareRecitation(spokenText);

        } else if (interim.trim()) {

            compareRecitation(
                `${spokenText} ${interim}`
            );
        }
    };

    recognition.onerror = event => {

        console.error(
            "Speech recognition error:",
            event.error
        );

        if (event.error === "not-allowed") {

            setStatus(
                "Microphone permission was denied."
            );

        } else if (event.error === "no-speech") {

            setStatus(
                "No speech detected. Try speaking again."
            );

        } else if (event.error === "network") {

            setStatus(
                "Speech recognition needs an internet connection."
            );

        } else {

            setStatus(
                `Recognition issue: ${event.error}`
            );
        }
    };

    recognition.onend = () => {

        isListening = false;
        isStarting = false;

        updateMicrophoneUI();

        /*
           Do not automatically restart.
           The user can tap the microphone again.
        */

        if (spokenText) {
            setStatus("Listening stopped.");
        }
    };

    try {

        isStarting = true;

        recognition.start();

    } catch (error) {

        isStarting = false;
        isListening = false;

        updateMicrophoneUI();

        console.error(error);

        setStatus(
            "Unable to start the microphone. Please try again."
        );
    }
}

/* =========================================================
   STOP SPEECH RECOGNITION
========================================================= */

function stopListening() {

    if (recognition) {

        try {
            recognition.stop();
        } catch (error) {
            console.warn(error);
        }

        recognition = null;
    }

    isListening = false;
    isStarting = false;

    updateMicrophoneUI();
}

/* =========================================================
   MICROPHONE BUTTON
========================================================= */

function toggleMicrophone() {

    if (isListening || isStarting) {
        stopListening();

        setStatus("Listening stopped.");

    } else {
        startListening();
    }
}

/* =========================================================
   DISCLAIMER
========================================================= */

function createDisclaimerIfMissing() {

    if (elements.disclaimer) return;

    const overlay = document.createElement("div");

    overlay.id = "disclaimerOverlay";
    overlay.className = "disclaimer-overlay";

    overlay.innerHTML = `
        <div class="disclaimer-card">
            <div class="disclaimer-symbol">۞</div>

            <div class="disclaimer-eyebrow">
                IQRANIX AI
            </div>

            <h2>Before You Begin</h2>

            <p>
                This practice tool uses automated speech recognition
                to compare your recitation with Quranic text.
                Recognition may make mistakes, especially with
                Arabic pronunciation and Tajweed.
                It cannot reliably judge Tajweed or replace
                a qualified Quran teacher.
            </p>

            <label class="disclaimer-agreement">
                <input type="checkbox" id="disclaimerCheckbox">
                <span>
                    I understand that this is a learning aid,
                    not a certified Quran recitation assessment.
                </span>
            </label>

            <button
                class="accept-button"
                id="acceptDisclaimer"
                disabled
            >
                Continue to Practice
            </button>

            <button
                class="disclaimer-back"
                id="disclaimerBack"
            >
                Go Back
            </button>
        </div>
    `;

    document.body.appendChild(overlay);

    elements.disclaimer = overlay;
    elements.disclaimerCheckbox = $("disclaimerCheckbox");
    elements.disclaimerAccept = $("acceptDisclaimer");
    elements.disclaimerBack = $("disclaimerBack");

    initializeDisclaimer();
}

function initializeDisclaimer() {

    if (!elements.disclaimer) return;

    if (elements.disclaimerCheckbox &&
        elements.disclaimerAccept) {

        elements.disclaimerAccept.disabled =
            !elements.disclaimerCheckbox.checked;

        elements.disclaimerCheckbox.addEventListener(
            "change",
            () => {
                elements.disclaimerAccept.disabled =
                    !elements.disclaimerCheckbox.checked;
            }
        );

        elements.disclaimerAccept.addEventListener(
            "click",
            () => {

                if (!elements.disclaimerCheckbox.checked) {
                    return;
                }

                elements.disclaimer.hidden = true;

                sessionStorage.setItem(
                    "iqranix_test_disclaimer",
                    "accepted"
                );
            }
        );
    }

    if (elements.disclaimerBack) {

        elements.disclaimerBack.addEventListener(
            "click",
            () => {
                window.location.href = "iqranix-ai.html";
            }
        );
    }

    if (
        sessionStorage.getItem(
            "iqranix_test_disclaimer"
        ) === "accepted"
    ) {
        elements.disclaimer.hidden = true;
    }
}

/* =========================================================
   HELP PANEL
========================================================= */

function initializeHelp() {

    if (!elements.helpButton) return;

    elements.helpButton.addEventListener("click", () => {

        alert(
            "How to practise:\n\n" +
            "1. Select a Surah.\n" +
            "2. The blank Mushaf displays verse numbers only.\n" +
            "3. Tap the microphone.\n" +
            "4. Recite the verse from memory.\n" +
            "5. The indicator gives an approximate text match.\n\n" +
            "This tool cannot certify Tajweed accuracy."
        );
    });
}

/* =========================================================
   EVENT LISTENERS
========================================================= */

if (elements.surahSelect) {

    elements.surahSelect.addEventListener(
        "change",
        () => {

            const number = Number(
                elements.surahSelect.value
            );

            if (number) {
                selectSurah(number);
            }
        }
    );
}

if (elements.microphone) {

    elements.microphone.addEventListener(
        "click",
        toggleMicrophone
    );
}

if (elements.previousButton) {

    elements.previousButton.addEventListener(
        "click",
        previousAyah
    );
}

if (elements.nextButton) {

    elements.nextButton.addEventListener(
        "click",
        nextAyah
    );
}

/* =========================================================
   INITIALIZE
========================================================= */

async function initializeTestMyself() {

    createDisclaimerIfMissing();

    initializeDisclaimer();
    initializeHelp();

    resetFeedback();
    updateMicrophoneUI();

    if (!recognitionSupported) {

        setStatus(
            "Voice recognition is unavailable in this browser."
        );
    }

    await loadSurahs();
}

initializeTestMyself();
