
/* =========================================================
   IQRANIX AI — TEST MYSELF
   LIVE QURAN MEMORISATION
   Progressive Arabic word reveal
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

    // Number of correctly recognised Quran words.
    revealedWordCount: 0,

    // Track recognition errors.
    lastIncorrectWord: -1,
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

   Keeps the existing HTML and CSS.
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
            direction: rtl;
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
    stopRecognition();

    if (history.length > 1) {
        history.back();
    } else {
        window.location.href = "index.html";
    }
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

   Preserve the original Arabic text for display.
   Normalised text is used only for comparison.
========================================================= */

function extractArabicWords(verse) {
    if (!verse) return [];

    if (Array.isArray(verse.words) && verse.words.length) {
        return verse.words
            .filter((word) => {
                if (!word || word.char_type_name === "end") {
                    return false;
                }

                return true;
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

    clearTimeout(state.completionTimer);

    setLoading(true);

    state.verses = [];
    state.currentIndex = 0;

    state.completedVerses.clear();
    state.incorrectVerses.clear();
    state.incorrectAttempts.clear();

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
                tokens: arabicWords.map((word) => {
                    return normaliseArabic(word)[0] || "";
                }).filter(Boolean)
            };
        }).filter((verse) => {
            return verse.words.length && verse.tokens.length;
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

   Each Ayah has:
   - A decorative Ayah marker
   - A blank Arabic word area
   - Words revealed progressively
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

    container.classList.toggle(
        "is-current",
        true
    );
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

    resetSpeechComparison();

    state.revealedWordCount = 0;
    state.lastIncorrectWord = -1;

    updateCurrentAyah();

    setStatus(
        "Ayah selected",
        "Tap the microphone to begin reciting."
    );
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
    state.incorrectAttempts.clear();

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

   Rebuild the transcript from the complete result list.
   This avoids losing or duplicating interim speech.
========================================================= */

function handleRecognitionResult(event) {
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

    const completeTranscript = [
        state.finalTranscript,
        state.interimTranscript
    ].join(" ").trim();

    compareCurrentAyah(completeTranscript);
}


/* =========================================================
   TOKEN MATCHING
========================================================= */

function tokenMatches(spoken, expected) {
    if (!spoken || !expected) return false;

    if (spoken === expected) return true;

    // Small recognition variation allowance.
    if (
        spoken.length >= 5 &&
        expected.length >= 5 &&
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
            const cost =
                a[i - 1] === b[j - 1] ? 0 : 1;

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
   LIVE WORD COMPARISON

   Correct words are progressively revealed.

   Incorrect words are never displayed.

   Recognition is an approximation, not a Tajweed grade.
========================================================= */

function compareCurrentAyah(spokenText) {
    const verse = state.verses[state.currentIndex];

    if (!verse || !state.listening) return;

    const spokenTokens = normaliseArabic(spokenText);
    const expectedTokens = verse.tokens;

    if (!spokenTokens.length || !expectedTokens.length) {
        return;
    }

    let expectedIndex = state.revealedWordCount;

    let incorrectFound = false;
    let newCorrectWords = 0;

    for (
        let spokenIndex = 0;
        spokenIndex < spokenTokens.length &&
        expectedIndex < expectedTokens.length;
        spokenIndex++
    ) {
        const spoken = spokenTokens[spokenIndex];
        const expected = expectedTokens[expectedIndex];

        if (tokenMatches(spoken, expected)) {
            expectedIndex++;
            newCorrectWords++;

            continue;
        }

        // A mismatch is not revealed.
        incorrectFound = true;

        if (!state.incorrectAttempts.has(expectedIndex)) {
            state.incorrectAttempts.add(expectedIndex);
            state.mistakes++;

            updateMistakes();
        }

        state.lastIncorrectWord = expectedIndex;

        // Do not advance the expected Quran word.
        // A later correct recognition may still match it.
    }

    if (expectedIndex > state.revealedWordCount) {
        state.revealedWordCount = expectedIndex;

        updateRevealedWords();
    }

    if (incorrectFound && newCorrectWords === 0) {
        state.incorrectVerses.add(state.currentIndex);

        updateMarkerStyles();

        setStatus(
            "Check your recitation",
            "A word was not recognised as matching. Repeat it carefully.",
            "incorrect"
        );

    } else if (newCorrectWords > 0) {
        state.incorrectVerses.delete(state.currentIndex);

        updateMarkerStyles();

        setStatus(
            "Correct words recognised",
            "Your matching Quran words are appearing on the page.",
            "correct"
        );
    }

    if (
        state.revealedWordCount >= expectedTokens.length
    ) {
        markCurrentAyahCorrect();
    }
}


/* =========================================================
   MARK INCORRECT AYAH
========================================================= */

function markCurrentAyahIncorrect() {
    state.incorrectVerses.add(state.currentIndex);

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
        "All words have been recognised. Moving to the next Ayah.",
        "correct"
    );

    clearTimeout(state.completionTimer);

    state.completionTimer = setTimeout(() => {
        if (!state.listening) return;

        if (index < state.verses.length - 1) {
            state.currentIndex++;

            resetSpeechComparison();

            state.revealedWordCount = 0;
            state.lastIncorrectWord = -1;
            state.incorrectAttempts.clear();

            updateCurrentAyah();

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
   RESET SPEECH COMPARISON
========================================================= */

function resetSpeechComparison() {
    state.finalTranscript = "";
    state.interimTranscript = "";
    state.incorrectAttempts.clear();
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
            "incorrect"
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
    elements.mistakesCount.textContent =
        state.mistakes;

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
