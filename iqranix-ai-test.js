
/* =========================================================
   IQRANIX AI — TEST MYSELF
   LIVE QURAN MEMORISATION
   Progressive Arabic word reveal
   Corrected recognition, retry and completion handling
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

    // Correctly recognised words in the current Ayah.
    revealedWordCount: 0,

    // Recognition attempt tracking.
    awaitingRetry: false,
    lastAttemptStartTokenIndex: -1,
    sessionBaseWordIndex: 0,

    // Prevent duplicate completion.
    completionLocked: false,

    // Mistake tracking.
    incorrectAttempts: new Set(),
    mistakes: 0,

    completedVerses: new Set(),
    incorrectVerses: new Set(),

    timerSeconds: 0,
    timerInterval: null,

    loading: false,
    disclaimerAccepted: false,

    recognitionRestartTimer: null,
    completionTimer: null
};


/* =========================================================
   DYNAMIC WORD DISPLAY STYLES
========================================================= */

function installWordDisplayStyles() {
    if ($("#iqranixLiveWordStyles")) return;

    const style = document.createElement("style");

    style.id = "iqranixLiveWordStyles";

    style.textContent = `
        .mushaf-line {
            position: relative;
        }

        .ayah-reveal-words {
            direction: rtl;
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            justify-content: center;
            gap: 9px 13px;
            width: 100%;
            min-height: 48px;
            padding: 8px 12px;
            box-sizing: border-box;
            text-align: center;
        }

        .ayah-reveal-word {
            display: inline-block;
            color: transparent;
            font-family: "Amiri", "Noto Naskh Arabic",
                "Traditional Arabic", serif;
            font-size: clamp(21px, 5vw, 29px);
            line-height: 1.9;
            opacity: 0;
            transition:
                color 180ms ease,
                opacity 180ms ease;
            white-space: nowrap;
        }

        .ayah-reveal-word.revealed {
            color: #152b22;
            opacity: 1;
        }

        .ayah-reveal-word.latest {
            color: #16834f;
        }

        .ayah-reveal-word.incorrect {
            color: #d44747;
        }

        .ayah-reveal-words.is-current {
            border-radius: 12px;
            background: rgba(20, 130, 78, 0.035);
        }

        .ayah-marker.correct {
            border-color: #249b68;
            color: #16834f;
        }

        .ayah-marker.incorrect {
            border-color: #d44747;
            color: #d44747;
        }

        .ayah-marker.current {
            border-color: #16834f;
        }

        @media (max-width: 480px) {
            .ayah-reveal-words {
                gap: 7px 10px;
                padding: 7px 5px;
            }

            .ayah-reveal-word {
                font-size: 23px;
            }
        }
    `;

    document.head.appendChild(style);
}


/* =========================================================
   GENERAL HELPERS
========================================================= */

function showMessage(title, message) {
    if (!elements.messageTitle || !elements.messageText ||
        !elements.messageModal) return;

    elements.messageTitle.textContent = title;
    elements.messageText.textContent = message;
    elements.messageModal.hidden = false;
}

function closeMessage() {
    if (elements.messageModal) {
        elements.messageModal.hidden = true;
    }
}

function setStatus(title, message, type = "normal") {
    if (!elements.recognitionTitle ||
        !elements.recognitionMessage ||
        !elements.recognitionIndicator) return;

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
    if (elements.surahStatus) {
        elements.surahStatus.textContent = message;
    }

    if (elements.surahStatusDot) {
        elements.surahStatusDot.classList.toggle(
            "active",
            active
        );
    }
}

function setLoading(loading) {
    state.loading = loading;

    if (elements.surahSelect) {
        elements.surahSelect.disabled = loading;
    }

    if (elements.microphone) {
        elements.microphone.disabled =
            loading ||
            !state.verses.length ||
            !state.recognitionSupported;
    }

    if (elements.surahLoading) {
        elements.surahLoading.textContent =
            loading ? "Loading..." : "";
    }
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

function getChapterId(chapter) {
    return (
        chapter.id ??
        chapter.chapter_number ??
        chapter.number
    );
}


/* =========================================================
   DISCLAIMER
========================================================= */

function openDisclaimer() {
    if (!elements.disclaimer) return;

    elements.disclaimer.hidden = false;

    if (elements.acceptCheckbox) {
        elements.acceptCheckbox.checked = false;
    }

    if (elements.acceptDisclaimer) {
        elements.acceptDisclaimer.disabled = true;
    }
}

function closeDisclaimer() {
    if (elements.disclaimer) {
        elements.disclaimer.hidden = true;
    }

    state.disclaimerAccepted = true;

    loadChapters();
}

elements.acceptCheckbox?.addEventListener("change", () => {
    elements.acceptDisclaimer.disabled =
        !elements.acceptCheckbox.checked;
});

elements.acceptDisclaimer?.addEventListener("click", () => {
    if (!elements.acceptCheckbox.checked) return;

    closeDisclaimer();
});

elements.declineDisclaimer?.addEventListener("click", () => {
    stopRecognition();

    if (history.length > 1) {
        history.back();
    } else {
        window.location.href = "index.html";
    }
});

elements.closeMessage?.addEventListener("click", closeMessage);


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
   LOAD CHAPTERS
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
            throw new Error("No Surahs were returned.");
        }

        state.chapters = chapters;

        renderChapterOptions();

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
   SURAH OPTIONS
========================================================= */

function renderChapterOptions() {
    elements.surahSelect.innerHTML = "";

    const placeholder = document.createElement("option");

    placeholder.value = "";
    placeholder.textContent = "Select a Surah";

    elements.surahSelect.appendChild(placeholder);

    state.chapters.forEach((chapter) => {
        const option = document.createElement("option");

        const number = getChapterId(chapter);

        const name =
            chapter.name_simple ??
            chapter.name ??
            chapter.translated_name?.name ??
            "Surah";

        option.value = number;
        option.textContent = `${number}. ${name}`;

        elements.surahSelect.appendChild(option);
    });
}


/* =========================================================
   EXTRACT QURAN WORDS
========================================================= */

function extractArabicWords(verse) {
    if (!verse) return [];

    if (Array.isArray(verse.words) && verse.words.length) {
        return verse.words
            .filter((word) => {
                return word &&
                    word.char_type_name !== "end";
            })
            .map((word) => {
                if (typeof word === "string") {
                    return word.trim();
                }

                return (
                    word.text_uthmani ??
                    word.text ??
                    word.text_imlaei ??
                    ""
                ).trim();
            })
            .filter(Boolean);
    }

    const directText =
        verse.text_uthmani ??
        verse.text ??
        verse.text_imlaei ??
        verse.text_simple ??
        "";

    return typeof directText === "string"
        ? directText.trim().split(/\s+/).filter(Boolean)
        : [];
}


/* =========================================================
   FETCH ALL VERSES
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

        if (!verses.length) break;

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

elements.surahSelect?.addEventListener("change", async (event) => {
    const chapterNumber = event.target.value;

    if (!chapterNumber) {
        resetPractice();
        return;
    }

    await selectSurah(chapterNumber);
});

async function selectSurah(chapterNumber) {
    stopRecognition();

    clearTimeout(state.completionTimer);

    setLoading(true);

    state.verses = [];
    state.currentIndex = 0;

    state.completedVerses.clear();
    state.incorrectVerses.clear();
    state.incorrectAttempts.clear();

    state.mistakes = 0;

    resetAttemptState();
    updateMistakes();

    elements.emptyState.hidden = true;
    elements.mushafContainer.hidden = true;

    setSurahStatus("Preparing memorisation page...");

    try {
        const verses = await fetchAllVerses(chapterNumber);

        if (!verses.length) {
            throw new Error("No verses were returned.");
        }

        const preparedVerses = verses.map((verse, index) => {
            const arabicWords = extractArabicWords(verse);

            const verseKey = verse.verse_key || "";

            const keyNumber = Number(
                verseKey.split(":")[1]
            );

            const suppliedNumber = Number(
                verse.verse_number
            );

            const verseNumber =
                Number.isFinite(suppliedNumber) &&
                suppliedNumber > 0
                    ? suppliedNumber
                    : Number.isFinite(keyNumber) &&
                      keyNumber > 0
                        ? keyNumber
                        : index + 1;

            return {
                number: verseNumber,
                key: verseKey,
                words: arabicWords,
                tokens: arabicWords
                    .map((word) => normaliseArabic(word)[0] || "")
                    .filter(Boolean)
            };
        }).filter((verse) => {
            return verse.words.length &&
                verse.tokens.length;
        });

        if (!preparedVerses.length) {
            throw new Error(
                "The Quran words could not be extracted."
            );
        }

        state.verses = preparedVerses;

        state.currentSurah = state.chapters.find((chapter) => {
            return String(getChapterId(chapter)) ===
                String(chapterNumber);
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

        elements.microphone.disabled =
            !state.recognitionSupported;

        setSurahStatus(
            `${state.verses.length} Ayahs ready`,
            true
        );

        setStatus(
            "Ready to practise",
            "Tap the microphone and begin reciting."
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
            "The Quran text could not be loaded. Please check your connection and try again."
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

        .replace(
            /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g,
            ""
        )

        .replace(/\u0640/g, "")

        .replace(/[أإآٱ]/g, "ا")
        .replace(/ى/g, "ي")
        .replace(/ؤ/g, "و")
        .replace(/ئ/g, "ي")

        .replace(/[^\u0621-\u064A\s]/g, " ")

        .replace(/\s+/g, " ")
        .trim();

    return normalised
        ? normalised.split(" ")
        : [];
}


/* =========================================================
   RENDER MEMORISATION PAGE
========================================================= */

function renderMemorisationPage() {
    elements.mushafLines.innerHTML = "";

    state.verses.forEach((verse, index) => {
        const line = document.createElement("div");

        line.className = "mushaf-line";

        const marker = document.createElement("button");

        marker.type = "button";
        marker.className = "ayah-marker";

        marker.textContent =
            toArabicNumerals(verse.number);

        marker.setAttribute(
            "aria-label",
            `Ayah ${verse.number}`
        );

        marker.dataset.index = index;

        const wordContainer = document.createElement("div");

        wordContainer.className = "ayah-reveal-words";
        wordContainer.dataset.ayahIndex = index;

        verse.words.forEach((word, wordIndex) => {
            const wordElement = document.createElement("span");

            wordElement.className = "ayah-reveal-word";
            wordElement.textContent = word;
            wordElement.dataset.wordIndex = wordIndex;

            wordContainer.appendChild(wordElement);
        });

        marker.addEventListener("click", () => {
            jumpToAyah(index);
        });

        line.appendChild(marker);
        line.appendChild(wordContainer);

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
   UPDATE REVEALED WORDS
========================================================= */

function updateRevealedWords() {
    const container = elements.mushafLines.querySelector(
        `[data-ayah-index="${state.currentIndex}"]`
    );

    if (!container) return;

    const wordElements = container.querySelectorAll(
        ".ayah-reveal-word"
    );

    wordElements.forEach((word, index) => {
        word.classList.remove(
            "revealed",
            "latest",
            "incorrect"
        );

        if (index < state.revealedWordCount) {
            word.classList.add("revealed");
        }

        if (index === state.revealedWordCount - 1) {
            word.classList.add("latest");
        }
    });

    container.classList.add("is-current");
}


/* =========================================================
   UPDATE MARKER COLOURS
========================================================= */

function updateMarkerStyles() {
    const markers = elements.mushafLines.querySelectorAll(
        ".ayah-marker"
    );

    const wordContainers = elements.mushafLines.querySelectorAll(
        ".ayah-reveal-words"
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

    wordContainers.forEach((container, index) => {
        container.classList.toggle(
            "is-current",
            index === state.currentIndex
        );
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

    elements.previous.disabled =
        state.currentIndex <= 0;

    elements.next.disabled =
        state.currentIndex >= state.verses.length - 1;

    updateMarkerStyles();
    updateRevealedWords();

    const currentLine = elements.mushafLines.querySelector(
        `[data-ayah-index="${state.currentIndex}"]`
    );

    currentLine?.scrollIntoView({
        behavior: "smooth",
        block: "center"
    });
}

function jumpToAyah(index) {
    if (index < 0 || index >= state.verses.length) return;

    stopRecognition();

    clearTimeout(state.completionTimer);

    state.currentIndex = index;

    resetAttemptState();

    state.revealedWordCount = 0;

    updateCurrentAyah();

    setStatus(
        "Ayah selected",
        "Tap the microphone to begin reciting."
    );
}


/* =========================================================
   PREVIOUS AND NEXT AYAH
========================================================= */

elements.previous?.addEventListener("click", () => {
    jumpToAyah(state.currentIndex - 1);
});

elements.next?.addEventListener("click", () => {
    jumpToAyah(state.currentIndex + 1);
});


/* =========================================================
   RESET ATTEMPT STATE
========================================================= */

function resetAttemptState() {
    state.finalTranscript = "";
    state.interimTranscript = "";

    state.awaitingRetry = false;
    state.lastAttemptStartTokenIndex = -1;

    state.sessionBaseWordIndex =
        state.revealedWordCount;

    state.completionLocked = false;

    state.incorrectAttempts.clear();
}


/* =========================================================
   RESET PRACTICE
========================================================= */

function resetPractice() {
    stopRecognition();

    state.verses = [];
    state.currentIndex = 0;

    state.completedVerses.clear();
    state.incorrectVerses.clear();
    state.incorrectAttempts.clear();

    state.mistakes = 0;
    state.revealedWordCount = 0;

    resetAttemptState();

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
            "This browser does not support Arabic speech recognition. Try Chrome."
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

        // Each recognition start has a fresh result list.
        state.finalTranscript = "";
        state.interimTranscript = "";

        // Continue from the current progress, or restart
        // from the beginning if the user is correcting an Ayah.
        state.sessionBaseWordIndex =
            state.awaitingRetry
                ? 0
                : state.revealedWordCount;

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

    if (state.listening || state.shouldRestart) return;

    clearTimeout(state.recognitionRestartTimer);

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

elements.microphone?.addEventListener("click", () => {
    if (state.listening || state.shouldRestart) {
        stopRecognition();
    } else {
        startRecognition();
    }
});

function updateMicrophoneAppearance() {
    if (!elements.microphone) return;

    elements.microphone.classList.toggle(
        "recording",
        state.listening
    );

    elements.recordingDot?.classList.toggle(
        "active",
        state.listening
    );

    if (state.listening) {
        elements.microphoneLabel.textContent =
            "STOP RECITATION";

        elements.microphoneIcon.innerHTML = `
            <rect x="6" y="6" width="12" height="12" rx="2"/>
        `;

    } else {
        elements.microphoneLabel.textContent =
            "START RECITATION";

        elements.microphoneIcon.innerHTML = `
            <rect x="9" y="2" width="6" height="13" rx="3"/>
            <path d="M5 11a7 7 0 0 0 14 0"/>
            <path d="M12 18v4M8 22h8"/>
        `;
    }
}


/* =========================================================
   SPEECH RESULT HANDLING

   Rebuild the transcript from the current recognition
   result list. Interim speech is used for live feedback;
   final speech is used for mistake detection.
========================================================= */

function handleRecognitionResult(event) {
    if (state.completionLocked) return;

    const finalParts = [];
    const interimParts = [];

    for (let i = 0; i < event.results.length; i++) {
        const result = event.results[i];

        const transcript =
            result[0]?.transcript?.trim() || "";

        if (!transcript) continue;

        if (result.isFinal) {
            finalParts.push(transcript);
        } else {
            interimParts.push(transcript);
        }
    }

    state.finalTranscript = finalParts.join(" ");
    state.interimTranscript = interimParts.join(" ");

    const finalTokens =
        normaliseArabic(state.finalTranscript);

    const liveTokens =
        normaliseArabic(
            [
                state.finalTranscript,
                state.interimTranscript
            ].join(" ")
        );

    compareCurrentAyah(liveTokens, finalTokens);
}


/* =========================================================
   TOKEN MATCHING

   Exact normalised matching is deliberately used here.
   Fuzzy matching can reveal an incorrect Quran word.
========================================================= */

function tokenMatches(spoken, expected) {
    return Boolean(
        spoken &&
        expected &&
        spoken === expected
    );
}


/* =========================================================
   FIND THE START OF A RECITATION ATTEMPT
========================================================= */

function findLatestToken(tokens, target, afterIndex = -1) {
    let found = -1;

    for (let i = 0; i < tokens.length; i++) {
        if (
            i > afterIndex &&
            tokenMatches(tokens[i], target)
        ) {
            found = i;
        }
    }

    return found;
}


/* =========================================================
   RECORD A MISTAKE ONCE
========================================================= */

function recordMistake(wordIndex) {
    if (state.incorrectAttempts.has(wordIndex)) return;

    state.incorrectAttempts.add(wordIndex);

    state.mistakes++;

    updateMistakes();
}


/* =========================================================
   HANDLE AN INCORRECT ATTEMPT
========================================================= */

function markCurrentAyahIncorrect() {
    if (state.completedVerses.has(state.currentIndex)) return;

    state.incorrectVerses.add(state.currentIndex);

    updateMarkerStyles();

    setStatus(
        "Check your recitation",
        "A word was not recognised as matching. Repeat the Ayah carefully.",
        "incorrect"
    );
}


/* =========================================================
   CLEAR INCORRECT STATE WHEN A RETRY BEGINS
========================================================= */

function beginCorrectiveAttempt() {
    state.awaitingRetry = false;

    state.revealedWordCount = 0;

    state.incorrectVerses.delete(state.currentIndex);

    state.lastAttemptStartTokenIndex = -1;

    updateRevealedWords();
    updateMarkerStyles();

    setStatus(
        "Retry recognised",
        "Your new attempt is being checked.",
        "listening"
    );
}


/* =========================================================
   LIVE WORD COMPARISON

   - Correct words are progressively revealed.
   - Incorrect words are never displayed.
   - A failed attempt can be repeated from the beginning.
   - Old transcript words cannot block a fresh attempt.
========================================================= */

function compareCurrentAyah(liveTokens, finalTokens) {
    const verse = state.verses[state.currentIndex];

    if (
        !verse ||
        !state.listening ||
        state.completionLocked
    ) {
        return;
    }

    const expected = verse.tokens;

    if (!liveTokens.length || !expected.length) return;

    let baseIndex = state.sessionBaseWordIndex;
    let startPosition = 0;

    /*
       If the previous attempt was incorrect, look for
       a fresh occurrence of the first Quran word.

       This allows the user to repeat the complete Ayah
       instead of remaining stuck on the old mismatch.
    */

    if (state.awaitingRetry) {
        const retryStart = findLatestToken(
            liveTokens,
            expected[0],
            state.lastAttemptStartTokenIndex
        );

        if (retryStart !== -1) {
            beginCorrectiveAttempt();

            baseIndex = 0;
            startPosition = retryStart;

            state.sessionBaseWordIndex = 0;
            state.lastAttemptStartTokenIndex = retryStart;
        } else {
            return;
        }
    }

    /*
       Find where the current expected word begins.
       This allows the user to pause, stop, and resume
       without comparing the new speech to old words.
    */

    if (baseIndex > 0) {
        const expectedStart = expected[baseIndex];

        const foundStart = findLatestToken(
            liveTokens,
            expectedStart
        );

        if (foundStart !== -1) {
            startPosition = foundStart;
        }
    } else {
        const foundStart = findLatestToken(
            liveTokens,
            expected[0]
        );

        if (foundStart !== -1) {
            startPosition = foundStart;
        }
    }

    if (
        state.lastAttemptStartTokenIndex === -1 ||
        baseIndex === 0
    ) {
        state.lastAttemptStartTokenIndex = startPosition;
    }

    let expectedIndex = baseIndex;
    let spokenIndex = startPosition;

    let mismatchIndex = -1;

    while (
        spokenIndex < liveTokens.length &&
        expectedIndex < expected.length
    ) {
        const spoken = liveTokens[spokenIndex];
        const target = expected[expectedIndex];

        if (tokenMatches(spoken, target)) {
            expectedIndex++;
            spokenIndex++;
            continue;
        }

        mismatchIndex = expectedIndex;
        break;
    }

    /*
       Only reveal words that have matched in order.
       Never reveal a word after a mismatch.
    */

    if (expectedIndex > state.revealedWordCount) {
        state.revealedWordCount = expectedIndex;

        updateRevealedWords();
    }

    /*
       Mistakes are counted from final speech only.
       Interim recognition can change while the person
       is still speaking, so it must not create mistakes.
    */

    if (finalTokens.length) {
        checkFinalTranscriptForMistake(
            finalTokens,
            baseIndex
        );
    }

    /*
       If a mismatch was detected in live speech,
       show feedback only when the final transcript
       confirms that mismatch.
    */

    if (
        mismatchIndex !== -1 &&
        state.awaitingRetry
    ) {
        markCurrentAyahIncorrect();
    }

    if (
        state.revealedWordCount >= expected.length
    ) {
        markCurrentAyahCorrect();
    } else if (
        state.revealedWordCount > 0 &&
        !state.awaitingRetry
    ) {
        setStatus(
            "Correct words recognised",
            "Your matching Quran words are appearing on the page.",
            "correct"
        );
    }
}


/* =========================================================
   CHECK FINAL SPEECH FOR A MISMATCH
========================================================= */

function checkFinalTranscriptForMistake(finalTokens, baseIndex) {
    const verse = state.verses[state.currentIndex];

    if (!verse || !finalTokens.length) return;

    const expected = verse.tokens;

    let start = 0;
    let expectedIndex = baseIndex;

    if (baseIndex > 0) {
        const found = findLatestToken(
            finalTokens,
            expected[baseIndex]
        );

        if (found === -1) return;

        start = found;

    } else {
        const found = findLatestToken(
            finalTokens,
            expected[0]
        );

        if (found === -1) return;

        start = found;
    }

    let spokenIndex = start;

    while (
        spokenIndex < finalTokens.length &&
        expectedIndex < expected.length
    ) {
        if (
            tokenMatches(
                finalTokens[spokenIndex],
                expected[expectedIndex]
            )
        ) {
            expectedIndex++;
            spokenIndex++;
        } else {
            break;
        }
    }

    /*
       Do not classify a short, unfinished phrase as
       incorrect. A mismatch is considered only when
       the recognition service has finalised the word.
    */

    if (
        spokenIndex < finalTokens.length &&
        expectedIndex < expected.length
    ) {
        const spoken = finalTokens[spokenIndex];
        const target = expected[expectedIndex];

        if (spoken && target && !tokenMatches(spoken, target)) {
            recordMistake(expectedIndex);

            state.awaitingRetry = true;

            state.lastAttemptStartTokenIndex = start;

            markCurrentAyahIncorrect();
        }
    }
}


/* =========================================================
   MARK AYAH CORRECT
========================================================= */

function markCurrentAyahCorrect() {
    const index = state.currentIndex;

    if (
        state.completedVerses.has(index) ||
        state.completionLocked
    ) {
        return;
    }

    state.completionLocked = true;

    state.completedVerses.add(index);
    state.incorrectVerses.delete(index);

    state.awaitingRetry = false;

    updateMarkerStyles();

    setStatus(
        "Ayah completed",
        "All words have been recognised. Moving to the next Ayah.",
        "correct"
    );

    clearTimeout(state.completionTimer);

    state.completionTimer = setTimeout(() => {
        if (!state.shouldRestart) return;

        if (index < state.verses.length - 1) {
            state.currentIndex++;

            state.revealedWordCount = 0;

            resetAttemptState();

            updateCurrentAyah();

            /*
               Stop the current recognition session.
               The recognizer will restart with a fresh
               result list, preventing the previous Ayah
               from being compared with the next one.
            */

            try {
                state.recognition.stop();
            } catch (error) {
                console.warn("Recognition transition:", error);
            }

            setStatus(
                "Next Ayah",
                "Continue reciting when ready.",
                "listening"
            );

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

    }, 1100);
}


/* =========================================================
   RECOGNITION ERRORS
========================================================= */

function handleRecognitionError(event) {
    console.error(
        "Speech recognition error:",
        event.error
    );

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
            "normal"
        );
    }
}


/* =========================================================
   RESTART RECOGNITION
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
        if (!state.shouldRestart || !state.recognition) {
            return;
        }

        try {
            state.recognition.start();
        } catch (error) {
            console.warn(
                "Recognition restart:",
                error
            );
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
    if (elements.mistakesCount) {
        elements.mistakesCount.textContent =
            state.mistakes;
    }

    elements.mistakesCounter?.classList.toggle(
        "has-mistakes",
        state.mistakes > 0
    );
}


/* =========================================================
   PAGE OVERVIEW
========================================================= */

elements.overview?.addEventListener("click", () => {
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

elements.completed?.addEventListener("click", () => {
    const total = state.completedVerses.size;

    showMessage(
        "Your Progress",
        `${total} of ${state.verses.length} Ayahs have been marked as completed.`
    );
});


/* =========================================================
   BACK BUTTON
========================================================= */

elements.back?.addEventListener("click", () => {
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
    clearTimeout(state.completionTimer);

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
    installWordDisplayStyles();

    updateMicrophoneAppearance();
    updateMistakes();

    setupRecognition();

    openDisclaimer();
}

initialisePracticePage();
