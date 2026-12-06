
/* =========================================================
   IQRANIX AI — TEST MYSELF
   Blank Mushaf Memorisation Page
   Internal Arabic speech comparison
========================================================= */

"use strict";

/* =========================================================
   CONFIGURATION
========================================================= */

const QURAN_WORKER =
    "https://iqranix-quran.athmanbilal16.workers.dev";

const VERSES_PER_PAGE = 50;
const RECOGNITION_LANGUAGE = "ar-SA";

const STORAGE_KEY = "iqranix_test_surah";


/* =========================================================
   ELEMENT HELPERS
========================================================= */

const $ = (selector) => document.querySelector(selector);

const elements = {
    app: $("#practiceApp"),
    back: $("#backButton"),

    surahSelect: $("#testSurahSelect"),
    surahLoading: $("#surahLoading"),
    surahStatus: $("#surahStatusText"),
    surahStatusDot: $("#surahStatusDot"),

    emptyState: $("#emptyState"),
    mushafContainer: $("#testMushafContainer"),
    mushafPage: $("#testMushafPage"),
    mushafLines: $("#testMushafLines"),

    headerSurah: $("#testHeaderSurah"),
    footerCount: $("#mushafFooterCount"),
    currentAyah: $("#currentAyahNumber"),

    recognitionStatus: $("#recognitionStatus"),
    recognitionIndicator: $("#recognitionIndicator"),
    recognitionTitle: $("#recognitionTitle"),
    recognitionMessage: $("#recognitionMessage"),

    microphone: $("#testMicrophoneButton"),
    microphoneIcon: $("#microphoneIcon"),
    microphoneLabel: $("#microphoneLabel"),

    recordingDot: $("#recordingDot"),
    recordingTimer: $("#recordingTimer"),

    mistakesCounter: $("#mistakesCounter"),
    mistakesCount: $("#mistakesCount"),

    previous: $("#testPreviousAyah"),
    next: $("#testNextAyah"),

    overview: $("#pageOverviewButton"),
    completed: $("#completedVersesButton"),

    disclaimer: $("#testDisclaimer"),
    acceptCheckbox: $("#acceptDisclaimer"),
    acceptDisclaimer: $("#acceptDisclaimerButton"),
    declineDisclaimer: $("#declineDisclaimer"),

    messageModal: $("#messageModal"),
    messageTitle: $("#messageModalTitle"),
    messageText: $("#messageModalText"),
    closeMessage: $("#closeMessageButton")
};


/* =========================================================
   APPLICATION STATE
========================================================= */

const state = {
    chapters: [],
    verses: [],

    currentIndex: 0,
    currentSurah: null,

    recognition: null,
    recognitionSupported: false,
    listening: false,
    shouldRestart: false,

    finalTranscript: "",
    interimTranscript: "",
    resultCursor: 0,

    mistakes: 0,
    completedVerses: new Set(),
    incorrectVerses: new Set(),

    timerSeconds: 0,
    timerInterval: null,

    loading: false,
    disclaimerAccepted: false,
    recognitionRestartTimer: null
};


/* =========================================================
   GENERAL HELPERS
========================================================= */

function showMessage(title, message) {
    elements.messageTitle.textContent = title;
    elements.messageText.textContent = message;
    elements.messageModal.hidden = false;
}

function closeMessage() {
    elements.messageModal.hidden = true;
}

function setStatus(title, message, type = "normal") {
    elements.recognitionTitle.textContent = title;
    elements.recognitionMessage.textContent = message;

    elements.recognitionIndicator.className =
        "recognition-indicator";

    if (type === "listening") {
        elements.recognitionIndicator.classList.add("listening");
    }

    if (type === "correct") {
        elements.recognitionIndicator.classList.add("correct");
    }

    if (type === "incorrect") {
        elements.recognitionIndicator.classList.add("incorrect");
    }
}

function setSurahStatus(message, active = false) {
    elements.surahStatus.textContent = message;

    elements.surahStatusDot.classList.toggle(
        "active",
        active
    );
}

function setLoading(loading) {
    state.loading = loading;

    elements.surahSelect.disabled = loading;
    elements.microphone.disabled =
        loading || !state.verses.length;

    elements.surahLoading.textContent =
        loading ? "Loading..." : "";
}

function formatTime(seconds) {
    const minutes = Math.floor(seconds / 60);
    const remaining = seconds % 60;

    return (
        String(minutes).padStart(2, "0") +
        ":" +
        String(remaining).padStart(2, "0")
    );
}


/* =========================================================
   DISCLAIMER
========================================================= */

function openDisclaimer() {
    elements.disclaimer.hidden = false;
    elements.acceptCheckbox.checked = false;
    elements.acceptDisclaimer.disabled = true;
}

function closeDisclaimer() {
    elements.disclaimer.hidden = true;
    state.disclaimerAccepted = true;

    loadChapters();
}

elements.acceptCheckbox.addEventListener("change", () => {
    elements.acceptDisclaimer.disabled =
        !elements.acceptCheckbox.checked;
});

elements.acceptDisclaimer.addEventListener("click", () => {
    if (!elements.acceptCheckbox.checked) return;

    closeDisclaimer();
});

elements.declineDisclaimer.addEventListener("click", () => {
    if (state.listening) stopRecognition();

    history.back();
});

elements.closeMessage.addEventListener("click", closeMessage);


/* =========================================================
   API RESPONSE HELPERS
========================================================= */

function unwrapResponse(json) {
    if (!json) return null;

    if (json.data !== undefined) {
        return json.data;
    }

    return json;
}

function extractChapterList(json) {
    const data = unwrapResponse(json);

    if (Array.isArray(data)) return data;

    if (Array.isArray(data?.chapters)) return data.chapters;

    if (Array.isArray(data?.chapter)) return data.chapter;

    return [];
}

function extractVerseList(json) {
    const data = unwrapResponse(json);

    if (Array.isArray(data)) return data;

    if (Array.isArray(data?.verses)) return data.verses;

    if (Array.isArray(data?.results)) return data.results;

    return [];
}


/* =========================================================
   FETCH CHAPTERS
========================================================= */

async function loadChapters() {
    setLoading(true);

    setSurahStatus("Loading Surahs...");

    try {
        const response = await fetch(
            `${QURAN_WORKER}/api/chapters`
        );

        if (!response.ok) {
            throw new Error("Could not load Surahs.");
        }

        const json = await response.json();

        const chapters = extractChapterList(json);

        if (!chapters.length) {
            throw new Error("No Surahs were returned by the server.");
        }

        state.chapters = chapters;

        renderChapterOptions();

        elements.surahLoading.textContent = "";

        setSurahStatus("Choose a Surah to begin");

        const savedSurah = localStorage.getItem(STORAGE_KEY);

        if (savedSurah) {
            elements.surahSelect.value = savedSurah;

            if (elements.surahSelect.value) {
                await selectSurah(savedSurah);
            }
        }

    } catch (error) {
        console.error("Chapter loading error:", error);

        elements.surahLoading.textContent = "Could not load";

        setSurahStatus("Unable to load Surahs");

        showMessage(
            "Surahs Unavailable",
            "IQRANIX could not load the Surah list. Please check your connection and try again."
        );

    } finally {
        setLoading(false);
    }
}


/* =========================================================
   POPULATE SURAH SELECTOR
========================================================= */

function renderChapterOptions() {
    elements.surahSelect.innerHTML = "";

    const placeholder = document.createElement("option");

    placeholder.value = "";
    placeholder.textContent = "Select a Surah";

    elements.surahSelect.appendChild(placeholder);

    state.chapters.forEach((chapter) => {
        const option = document.createElement("option");

        option.value =
            chapter.id ??
            chapter.chapter_number ??
            chapter.number;

        const name =
            chapter.name_simple ??
            chapter.name ??
            chapter.translated_name?.name ??
            "Surah";

        const number =
            chapter.id ??
            chapter.chapter_number ??
            chapter.number;

        option.textContent = `${number}. ${name}`;

        elements.surahSelect.appendChild(option);
    });
}


/* =========================================================
   EXTRACT ARABIC TEXT FOR INTERNAL USE

   IMPORTANT:
   This text is never inserted into the page.
========================================================= */

function extractArabicVerse(verse) {
    if (!verse) return "";

    const directText =
        verse.text_uthmani ??
        verse.text ??
        verse.text_imlaei ??
        verse.text_simple ??
        "";

    if (typeof directText === "string" && directText.trim()) {
        return directText.trim();
    }

    if (Array.isArray(verse.words)) {
        return verse.words
            .map((word) => {
                if (typeof word === "string") return word;

                return (
                    word.text_uthmani ??
                    word.text ??
                    word.text_imlaei ??
                    ""
                );
            })
            .filter(Boolean)
            .join(" ")
            .trim();
    }

    return "";
}


/* =========================================================
   FETCH ALL VERSES FOR A SURAH
========================================================= */

async function fetchAllVerses(chapterNumber) {
    const allVerses = [];

    let page = 1;
    let keepLoading = true;

    while (keepLoading) {
        const url = new URL(
            `${QURAN_WORKER}/api/verses/by_chapter`
        );

        url.searchParams.set("chapter_number", chapterNumber);
        url.searchParams.set("words", "true");

        url.searchParams.set(
            "word_fields",
            "text_uthmani,page_number,line_number"
        );

        url.searchParams.set("mushaf", "1");
        url.searchParams.set("per_page", VERSES_PER_PAGE);
        url.searchParams.set("page", page);

        const response = await fetch(url.toString());

        if (!response.ok) {
            throw new Error(
                `Could not load verses (page ${page}).`
            );
        }

        const json = await response.json();

        const verses = extractVerseList(json);

        if (!verses.length) {
            keepLoading = false;
            break;
        }

        allVerses.push(...verses);

        if (verses.length < VERSES_PER_PAGE) {
            keepLoading = false;
        } else {
            page++;
        }

        if (page > 30) {
            keepLoading = false;
        }
    }

    return allVerses;
}


/* =========================================================
   SELECT SURAH
========================================================= */

elements.surahSelect.addEventListener("change", async (event) => {
    const chapterNumber = event.target.value;

    if (!chapterNumber) {
        resetPractice();
        return;
    }

    await selectSurah(chapterNumber);
});

async function selectSurah(chapterNumber) {
    stopRecognition();

    setLoading(true);

    elements.microphone.disabled = true;

    state.verses = [];
    state.currentIndex = 0;

    state.completedVerses.clear();
    state.incorrectVerses.clear();

    state.mistakes = 0;

    updateMistakes();

    elements.emptyState.hidden = true;
    elements.mushafContainer.hidden = true;

    setSurahStatus("Preparing memorisation page...");

    try {
        const verses = await fetchAllVerses(chapterNumber);

        if (!verses.length) {
            throw new Error("No verses were returned.");
        }

        const preparedVerses = verses
            .map((verse, index) => {
                const arabicText = extractArabicVerse(verse);

                const verseNumber =
                    verse.verse_number ??
                    Number(
                        String(verse.verse_key || "").split(":")[1]
                    ) ??
                    index + 1;

                return {
                    number: Number(verseNumber) || index + 1,
                    key: verse.verse_key || "",
                    arabic: arabicText,
                    tokens: normaliseArabic(arabicText)
                };
            })
            .filter((verse) => verse.arabic && verse.tokens.length);

        if (!preparedVerses.length) {
            throw new Error(
                "The verse text could not be extracted from the server response."
            );
        }

        state.verses = preparedVerses;

        state.currentSurah = state.chapters.find((chapter) => {
            const id =
                chapter.id ??
                chapter.chapter_number ??
                chapter.number;

            return String(id) === String(chapterNumber);
        });

        localStorage.setItem(STORAGE_KEY, chapterNumber);

        const surahName =
            state.currentSurah?.name_simple ??
            state.currentSurah?.name ??
            "Selected Surah";

        elements.headerSurah.textContent = surahName;

        renderMemorisationPage();

        updateCurrentAyah();

        elements.emptyState.hidden = true;
        elements.mushafContainer.hidden = false;

        elements.microphone.disabled = false;

        setSurahStatus(
            `${state.verses.length} Ayahs ready`,
            true
        );

        setStatus(
            "Ready to practise",
            "Tap the microphone when you are ready to recite."
        );

    } catch (error) {
        console.error("Verse loading error:", error);

        state.verses = [];

        elements.mushafContainer.hidden = true;
        elements.emptyState.hidden = false;

        setSurahStatus("Unable to prepare this Surah");

        setStatus(
            "Verse unavailable",
            "The memorisation page could not be prepared."
        );

        showMessage(
            "Verse Unavailable",
            "The text needed for internal recognition could not be loaded. Please check your connection and try again."
        );

    } finally {
        setLoading(false);
    }
}


/* =========================================================
   ARABIC NORMALISATION
========================================================= */

function normaliseArabic(text) {
    if (!text) return [];

    const normalised = text
        .normalize("NFKC")

        // Remove Arabic vowel marks and Quranic annotation marks
        .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g, "")

        // Remove tatweel
        .replace(/\u0640/g, "")

        // Normalise Alef forms
        .replace(/[أإآٱ]/g, "ا")

        // Normalise other common variants
        .replace(/ى/g, "ي")
        .replace(/ؤ/g, "و")
        .replace(/ئ/g, "ي")

        // Remove punctuation and symbols
        .replace(/[^\u0621-\u064A\s]/g, " ")

        .replace(/\s+/g, " ")
        .trim();

    return normalised
        ? normalised.split(" ")
        : [];
}


/* =========================================================
   CREATE BLANK MEMORISATION PAGE

   NO QURAN TEXT IS DISPLAYED.

   Each line contains:
   - horizontal line
   - decorative Ayah number
   - horizontal line
========================================================= */

function renderMemorisationPage() {
    elements.mushafLines.innerHTML = "";

    const positions = [
        0.17,
        0.50,
        0.78,
        0.34,
        0.66,
        0.22,
        0.56,
        0.83
    ];

    state.verses.forEach((verse, index) => {
        const line = document.createElement("div");

        line.className = "mushaf-line";

        const before = document.createElement("span");
        before.className = "mushaf-line-before";

        const marker = document.createElement("button");

        marker.type = "button";
        marker.className = "ayah-marker";
        marker.textContent = toArabicNumerals(verse.number);

        marker.setAttribute(
            "aria-label",
            `Ayah ${verse.number}`
        );

        marker.dataset.index = index;

        const after = document.createElement("span");
        after.className = "mushaf-line-after";

        const position = positions[index % positions.length];

        before.style.flex = String(position);
        after.style.flex = String(1 - position);

        marker.addEventListener("click", () => {
            jumpToAyah(index);
        });

        line.appendChild(before);
        line.appendChild(marker);
        line.appendChild(after);

        elements.mushafLines.appendChild(line);
    });

    updateMarkerStyles();
}

function toArabicNumerals(number) {
    return String(number).replace(/\d/g, (digit) => {
        return "٠١٢٣٤٥٦٧٨٩"[Number(digit)];
    });
}


/* =========================================================
   UPDATE MARKER COLOURS
========================================================= */

function updateMarkerStyles() {
    const markers = elements.mushafLines.querySelectorAll(
        ".ayah-marker"
    );

    markers.forEach((marker, index) => {
        marker.classList.remove(
            "current",
            "correct",
            "incorrect"
        );

        if (state.completedVerses.has(index)) {
            marker.classList.add("correct");
        } else if (state.incorrectVerses.has(index)) {
            marker.classList.add("incorrect");
        }

        if (index === state.currentIndex) {
            marker.classList.add("current");
        }
    });
}


/* =========================================================
   CURRENT AYAH
========================================================= */

function updateCurrentAyah() {
    const verse = state.verses[state.currentIndex];

    if (!verse) return;

    elements.currentAyah.textContent = verse.number;

    elements.footerCount.textContent =
        `AYAH ${verse.number} / ${state.verses.length}`;

    elements.previous.disabled = state.currentIndex <= 0;

    elements.next.disabled =
        state.currentIndex >= state.verses.length - 1;

    updateMarkerStyles();
}

function jumpToAyah(index) {
    if (index < 0 || index >= state.verses.length) return;

    if (state.listening) {
        stopRecognition();
    }

    state.currentIndex = index;

    resetSpeechComparison();

    updateCurrentAyah();

    setStatus(
        "Ayah selected",
        "Tap the microphone to begin reciting."
    );

    const marker = elements.mushafLines.querySelector(
        `[data-index="${index}"]`
    );

    marker?.scrollIntoView({
        behavior: "smooth",
        block: "center"
    });
}


/* =========================================================
   PREVIOUS AND NEXT AYAH
========================================================= */

elements.previous.addEventListener("click", () => {
    jumpToAyah(state.currentIndex - 1);
});

elements.next.addEventListener("click", () => {
    jumpToAyah(state.currentIndex + 1);
});


/* =========================================================
   RESET PRACTICE
========================================================= */

function resetPractice() {
    stopRecognition();

    state.verses = [];
    state.currentIndex = 0;

    state.completedVerses.clear();
    state.incorrectVerses.clear();

    state.mistakes = 0;

    elements.mushafContainer.hidden = true;
    elements.emptyState.hidden = false;

    elements.mushafLines.innerHTML = "";

    elements.currentAyah.textContent = "—";
    elements.footerCount.textContent = "AYAH — / —";

    elements.microphone.disabled = true;

    updateMistakes();

    setSurahStatus("Select a Surah to begin");

    setStatus(
        "Ready to practise",
        "Choose a Surah above."
    );
}


/* =========================================================
   SPEECH RECOGNITION SUPPORT
========================================================= */

function setupRecognition() {
    const SpeechRecognition =
        window.SpeechRecognition ||
        window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
        state.recognitionSupported = false;

        elements.microphone.disabled = true;

        setStatus(
            "Voice recognition unavailable",
            "This browser does not support Arabic speech recognition. Try a compatible version of Chrome."
        );

        return;
    }

    state.recognitionSupported = true;

    const recognition = new SpeechRecognition();

    recognition.lang = RECOGNITION_LANGUAGE;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 3;

    recognition.onstart = () => {
        state.listening = true;

        updateMicrophoneAppearance();

        setStatus(
            "Listening",
            "Recite the selected Ayah clearly.",
            "listening"
        );
    };

    recognition.onresult = handleRecognitionResult;

    recognition.onerror = handleRecognitionError;

    recognition.onend = handleRecognitionEnd;

    state.recognition = recognition;
}


/* =========================================================
   START RECOGNITION
========================================================= */

function startRecognition() {
    if (!state.recognitionSupported || !state.recognition) {
        showMessage(
            "Microphone Unavailable",
            "Arabic speech recognition is not supported in this browser."
        );

        return;
    }

    if (!state.verses.length) {
        showMessage(
            "Select a Surah",
            "Please select a Surah before starting recitation."
        );

        return;
    }

    if (state.listening) return;

    resetSpeechComparison();

    state.shouldRestart = true;

    try {
        state.recognition.start();

        startTimer();

    } catch (error) {
        console.error("Recognition start error:", error);

        state.shouldRestart = false;

        showMessage(
            "Could Not Start",
            "The microphone could not be started. Please try again."
        );
    }
}


/* =========================================================
   STOP RECOGNITION
========================================================= */

function stopRecognition() {
    state.shouldRestart = false;
    state.listening = false;

    clearTimeout(state.recognitionRestartTimer);

    if (state.recognition) {
        try {
            state.recognition.stop();
        } catch (error) {
            console.warn("Recognition stop:", error);
        }
    }

    stopTimer();

    updateMicrophoneAppearance();

    if (state.verses.length) {
        setStatus(
            "Practice paused",
            "Tap the microphone to continue."
        );
    }
}


/* =========================================================
   MICROPHONE BUTTON
========================================================= */

elements.microphone.addEventListener("click", () => {
    if (state.listening) {
        stopRecognition();
    } else {
        startRecognition();
    }
});

function updateMicrophoneAppearance() {
    elements.microphone.classList.toggle(
        "recording",
        state.listening
    );

    elements.recordingDot.classList.toggle(
        "active",
        state.listening
    );

    if (state.listening) {
        elements.microphoneLabel.textContent = "STOP RECITATION";

        // Stop icon
        elements.microphoneIcon.innerHTML = `
            <rect x="6" y="6" width="12" height="12" rx="2"/>
        `;

    } else {
        elements.microphoneLabel.textContent = "START RECITATION";

        // Microphone icon
        elements.microphoneIcon.innerHTML = `
            <rect x="9" y="2" width="6" height="13" rx="3"/>
            <path d="M5 11a7 7 0 0 0 14 0"/>
            <path d="M12 18v4M8 22h8"/>
        `;
    }
}


/* =========================================================
   HANDLE SPEECH RESULTS

   Speech is processed internally.
   Recognised words are never displayed.
========================================================= */

function handleRecognitionResult(event) {
    let latestInterim = "";

    for (
        let i = state.resultCursor;
        i < event.results.length;
        i++
    ) {
        const result = event.results[i];

        const transcript =
            result[0]?.transcript?.trim() || "";

        if (!transcript) continue;

        if (result.isFinal) {
            state.finalTranscript += " " + transcript;
        } else {
            latestInterim += " " + transcript;
        }
    }

    state.resultCursor = event.results.length;

    state.interimTranscript = latestInterim;

    compareCurrentAyah(
        state.finalTranscript + " " + state.interimTranscript
    );
}


/* =========================================================
   TOKEN COMPARISON
========================================================= */

function tokenMatches(spoken, expected) {
    if (spoken === expected) return true;

    // Allow a small ASR spelling difference on longer words.
    if (
        spoken.length >= 4 &&
        expected.length >= 4 &&
        editDistance(spoken, expected) <= 1
    ) {
        return true;
    }

    return false;
}

function editDistance(a, b) {
    const matrix = [];

    for (let i = 0; i <= a.length; i++) {
        matrix[i] = [i];
    }

    for (let j = 0; j <= b.length; j++) {
        matrix[0][j] = j;
    }

    for (let i = 1; i <= a.length; i++) {
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;

            matrix[i][j] = Math.min(
                matrix[i - 1][j] + 1,
                matrix[i][j - 1] + 1,
                matrix[i - 1][j - 1] + cost
            );
        }
    }

    return matrix[a.length][b.length];
}


/* =========================================================
   COMPARE RECITATION WITH CURRENT AYAH
========================================================= */

function compareCurrentAyah(spokenText) {
    const verse = state.verses[state.currentIndex];

    if (!verse) return;

    const spokenTokens = normaliseArabic(spokenText);
    const expectedTokens = verse.tokens;

    if (!spokenTokens.length || !expectedTokens.length) {
        return;
    }

    let matched = 0;
    let mismatches = 0;

    const count = Math.min(
        spokenTokens.length,
        expectedTokens.length
    );

    for (let i = 0; i < count; i++) {
        if (tokenMatches(spokenTokens[i], expectedTokens[i])) {
            matched++;
        } else {
            mismatches++;
        }
    }

    const matchRatio = matched / Math.max(count, 1);

    // Wait for enough speech before marking an error.
    if (
        mismatches >= 2 &&
        spokenTokens.length >= 3 &&
        matchRatio < 0.65
    ) {
        markCurrentAyahIncorrect();

        setStatus(
            "Please repeat this Ayah",
            "The recognition result does not match closely enough.",
            "incorrect"
        );

        return;
    }

    if (matchRatio >= 0.8 && matched >= 2) {
        setStatus(
            "Good progress",
            "Keep reciting the current Ayah.",
            "listening"
        );
    }

    const enoughWords =
        spokenTokens.length >= expectedTokens.length;

    const nearlyComplete =
        enoughWords &&
        matched >= expectedTokens.length &&
        mismatches === 0;

    if (nearlyComplete) {
        markCurrentAyahCorrect();
    }
}


/* =========================================================
   MARK INCORRECT AYAH
========================================================= */

function markCurrentAyahIncorrect() {
    const index = state.currentIndex;

    if (state.incorrectVerses.has(index)) return;

    state.incorrectVerses.add(index);

    state.mistakes++;

    updateMistakes();
    updateMarkerStyles();
}


/* =========================================================
   MARK CORRECT AYAH
========================================================= */

function markCurrentAyahCorrect() {
    const index = state.currentIndex;

    if (state.completedVerses.has(index)) return;

    state.completedVerses.add(index);

    state.incorrectVerses.delete(index);

    updateMarkerStyles();

    setStatus(
        "Ayah completed",
        "Your recitation matched. Moving to the next Ayah.",
        "correct"
    );

    resetSpeechComparison();

    if (index < state.verses.length - 1) {
        setTimeout(() => {
            if (!state.listening) return;

            state.currentIndex++;

            updateCurrentAyah();

            setStatus(
                "Next Ayah",
                "Continue reciting when ready.",
                "listening"
            );
        }, 900);

    } else {
        stopRecognition();

        setStatus(
            "Surah practice completed",
            "You have reached the final Ayah.",
            "correct"
        );

        showMessage(
            "Practice Completed",
            "You have reached the end of this Surah. Well done for completing your practice."
        );
    }
}


/* =========================================================
   RESET SPEECH COMPARISON
========================================================= */

function resetSpeechComparison() {
    state.finalTranscript = "";
    state.interimTranscript = "";
}


/* =========================================================
   HANDLE RECOGNITION ERRORS
========================================================= */

function handleRecognitionError(event) {
    console.error("Speech recognition error:", event.error);

    const errorMessages = {
        "not-allowed":
            "Microphone permission was denied. Allow microphone access in your browser settings.",

        "service-not-allowed":
            "The browser speech recognition service is unavailable.",

        "audio-capture":
            "No working microphone was detected.",

        "no-speech":
            "No speech was detected. Please speak clearly.",

        "network":
            "Speech recognition needs a working internet connection.",

        "language-not-supported":
            "Arabic speech recognition is not supported by this browser."
    };

    const message =
        errorMessages[event.error] ||
        "Speech recognition encountered a problem. Please try again.";

    if (
        event.error === "not-allowed" ||
        event.error === "service-not-allowed" ||
        event.error === "audio-capture" ||
        event.error === "language-not-supported"
    ) {
        state.shouldRestart = false;
        state.listening = false;

        stopTimer();

        updateMicrophoneAppearance();

        showMessage("Microphone Problem", message);

    } else {
        setStatus(
            "Recognition interrupted",
            message,
            "incorrect"
        );
    }
}


/* =========================================================
   RESTART RECOGNITION WHEN IT ENDS UNEXPECTEDLY
========================================================= */

function handleRecognitionEnd() {
    state.listening = false;

    updateMicrophoneAppearance();

    if (!state.shouldRestart) {
        stopTimer();
        return;
    }

    clearTimeout(state.recognitionRestartTimer);

    state.recognitionRestartTimer = setTimeout(() => {
        if (!state.shouldRestart || !state.recognition) return;

        try {
            state.recognition.start();
        } catch (error) {
            console.warn("Recognition restart:", error);
        }
    }, 500);
}


/* =========================================================
   TIMER
========================================================= */

function startTimer() {
    if (state.timerInterval) return;

    state.timerInterval = setInterval(() => {
        state.timerSeconds++;

        elements.recordingTimer.textContent =
            formatTime(state.timerSeconds);

    }, 1000);
}

function stopTimer() {
    clearInterval(state.timerInterval);

    state.timerInterval = null;
}


/* =========================================================
   MISTAKES COUNTER
========================================================= */

function updateMistakes() {
    elements.mistakesCount.textContent = state.mistakes;

    elements.mistakesCounter.classList.toggle(
        "has-mistakes",
        state.mistakes > 0
    );
}


/* =========================================================
   PAGE OVERVIEW
========================================================= */

elements.overview.addEventListener("click", () => {
    if (!state.verses.length) return;

    const firstIncomplete = state.verses.findIndex(
        (_, index) => !state.completedVerses.has(index)
    );

    if (firstIncomplete === -1) {
        showMessage(
            "Practice Overview",
            "All Ayahs in this Surah have been marked as completed."
        );

        return;
    }

    jumpToAyah(firstIncomplete);
});


/* =========================================================
   COMPLETED VERSES
========================================================= */

elements.completed.addEventListener("click", () => {
    const total = state.completedVerses.size;

    showMessage(
        "Your Progress",
        `${total} of ${state.verses.length} Ayahs have been marked as completed.`
    );
});


/* =========================================================
   BACK BUTTON
========================================================= */

elements.back.addEventListener("click", () => {
    stopRecognition();

    if (history.length > 1) {
        history.back();
    } else {
        window.location.href = "index.html";
    }
});


/* =========================================================
   CLEANUP
========================================================= */

window.addEventListener("pagehide", () => {
    state.shouldRestart = false;

    clearTimeout(state.recognitionRestartTimer);

    stopTimer();

    if (state.recognition) {
        try {
            state.recognition.abort();
        } catch (error) {
            // Page is closing.
        }
    }
});


/* =========================================================
   INITIALISE
========================================================= */

function initialisePracticePage() {
    updateMicrophoneAppearance();

    updateMistakes();

    setupRecognition();

    // The disclaimer must be accepted before practice begins.
    openDisclaimer();
}

initialisePracticePage();
