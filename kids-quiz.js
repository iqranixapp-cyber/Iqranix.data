
/* =========================================================
   IQRANIX KIDS QUIZ
   Dynamic Stage Engine
   50 Questions Per Stage
   Unlimited Stage Expansion
========================================================= */

"use strict";

document.addEventListener("DOMContentLoaded", () => {

    /* =====================================================
       CONFIGURATION
    ===================================================== */

    const QUESTIONS_PER_STAGE = 50;

    const STORAGE_KEY = "iqranixKidsQuizProgressV1";

    const QUESTION_BANK =
        window.IQRANIX_KIDS_QUESTIONS || [];


    /* =====================================================
       ELEMENTS
    ===================================================== */

    const welcomeSection =
        document.getElementById("quiz-welcome");

    const stageSection =
        document.getElementById("stage-section");

    const playSection =
        document.getElementById("quiz-play-section");

    const resultsSection =
        document.getElementById("stage-results");

    const celebrationSection =
        document.getElementById("quiz-celebration");

    const stageList =
        document.getElementById("stage-list");

    const emptyBank =
        document.getElementById("empty-question-bank");

    const totalQuestionCount =
        document.getElementById("total-question-count");

    const totalStageCount =
        document.getElementById("total-stage-count");

    const completedStageCount =
        document.getElementById("completed-stage-count");

    const stageCountLabel =
        document.getElementById("stage-count-label");

    const currentStageLabel =
        document.getElementById("current-stage-label");

    const questionNumber =
        document.getElementById("question-number");

    const questionProgressBar =
        document.getElementById("question-progress-bar");

    const correctCount =
        document.getElementById("correct-count");

    const correctTotal =
        document.getElementById("correct-total");

    const wrongCount =
        document.getElementById("wrong-count");

    const questionText =
        document.getElementById("question-text");

    const answerOptions =
        document.getElementById("answer-options");

    const answerFeedback =
        document.getElementById("answer-feedback");

    const feedbackIcon =
        document.getElementById("feedback-icon");

    const feedbackTitle =
        document.getElementById("feedback-title");

    const feedbackAnswer =
        document.getElementById("feedback-answer");

    const feedbackExplanation =
        document.getElementById("feedback-explanation");

    const nextQuestionButton =
        document.getElementById("next-question");

    const exitButton =
        document.getElementById("exit-quiz");

    const resultTitle =
        document.getElementById("result-title");

    const resultScore =
        document.getElementById("result-score");

    const resultCorrect =
        document.getElementById("result-correct");

    const resultWrong =
        document.getElementById("result-wrong");

    const resultTotal =
        document.getElementById("result-total");

    const resultMessage =
        document.getElementById("result-message");

    const resultAction =
        document.getElementById("result-action");

    const celebrationTitle =
        document.getElementById("celebration-title");

    const celebrationMessage =
        document.getElementById("celebration-message");

    const celebrationContinue =
        document.getElementById("celebration-continue");


    /* =====================================================
       PROGRESS STORAGE
    ===================================================== */

    function loadProgress() {

        try {

            const saved = localStorage.getItem(STORAGE_KEY);

            if (!saved) {
                return {
                    completedStages: {},
                    bestScores: {}
                };
            }

            const parsed = JSON.parse(saved);

            return {
                completedStages:
                    parsed.completedStages || {},

                bestScores:
                    parsed.bestScores || {}
            };

        } catch (error) {

            console.warn(
                "Could not load quiz progress:",
                error
            );

            return {
                completedStages: {},
                bestScores: {}
            };
        }
    }


    let progress = loadProgress();


    function saveProgress() {

        try {

            localStorage.setItem(
                STORAGE_KEY,
                JSON.stringify(progress)
            );

        } catch (error) {

            console.warn(
                "Could not save quiz progress:",
                error
            );
        }
    }


    /* =====================================================
       QUESTION VALIDATION
    ===================================================== */

    function validateQuestion(question) {

        if (!question || typeof question !== "object") {
            return false;
        }

        if (
            typeof question.question !== "string" ||
            question.question.trim() === ""
        ) {
            return false;
        }

        if (
            !Array.isArray(question.options) ||
            question.options.length !== 3
        ) {
            return false;
        }

        if (
            !question.options.every(
                option =>
                    typeof option === "string" &&
                    option.trim() !== ""
            )
        ) {
            return false;
        }

        if (
            !Number.isInteger(question.answer) ||
            question.answer < 0 ||
            question.answer > 2
        ) {
            return false;
        }

        return true;
    }


    const validQuestions = QUESTION_BANK.filter(
        validateQuestion
    );

    if (validQuestions.length !== QUESTION_BANK.length) {

        console.warn(
            "Some quiz questions were ignored because their format was invalid."
        );
    }


    /* =====================================================
       AUTOMATIC STAGE GENERATION
    ===================================================== */

    function generateStages() {

        const stages = [];

        for (
            let i = 0;
            i < validQuestions.length;
            i += QUESTIONS_PER_STAGE
        ) {

            const stageQuestions = validQuestions.slice(
                i,
                i + QUESTIONS_PER_STAGE
            );

            stages.push({
                number: stages.length + 1,
                questions: stageQuestions
            });
        }

        return stages;
    }


    const stages = generateStages();


    /* =====================================================
       STAGE INFORMATION
    ===================================================== */

    function getDifficulty(stageNumber) {

        if (stageNumber <= 2) return "Beginner";

        if (stageNumber <= 5) return "Growing knowledge";

        if (stageNumber <= 10) return "Explorer";

        if (stageNumber <= 20) return "Advanced";

        return "Knowledge champion";
    }


    function getStageIcon(stageNumber) {

        const icons = [
            "fa-seedling",
            "fa-book-open",
            "fa-star",
            "fa-compass",
            "fa-crown",
            "fa-moon",
            "fa-lightbulb",
            "fa-graduation-cap"
        ];

        return icons[(stageNumber - 1) % icons.length];
    }


    /* =====================================================
       DASHBOARD
    ===================================================== */

    function updateDashboard() {

        const completedCount = Object.keys(
            progress.completedStages
        ).filter(key =>
            progress.completedStages[key] === true
        ).length;

        totalQuestionCount.textContent =
            validQuestions.length;

        totalStageCount.textContent =
            stages.length;

        completedStageCount.textContent =
            completedCount;

        stageCountLabel.textContent =
            stages.length +
            (stages.length === 1 ? " stage" : " stages");

    }


    /* =====================================================
       GENERATE STAGE CARDS
    ===================================================== */

    function renderStages() {

        stageList.innerHTML = "";

        if (stages.length === 0) {

            emptyBank.hidden = false;
            return;
        }

        emptyBank.hidden = true;

        stages.forEach(stage => {

            const completed =
                progress.completedStages[stage.number] === true;

            const bestScore =
                progress.bestScores[stage.number];

            const card = document.createElement("button");

            card.type = "button";
            card.className = "stage-card";

            if (completed) {
                card.classList.add("completed");
            }

            const top = document.createElement("div");
            top.className = "stage-card-top";

            const icon = document.createElement("span");
            icon.className = "stage-icon";

            const iconElement = document.createElement("i");
            iconElement.className =
                "fa-solid " + getStageIcon(stage.number);

            icon.appendChild(iconElement);

            const number = document.createElement("span");
            number.className = "stage-number";
            number.textContent =
                "STAGE " + String(stage.number).padStart(2, "0");

            top.append(icon, number);


            const heading = document.createElement("h3");
            heading.textContent = "Stage " + stage.number;

            const description = document.createElement("p");
            description.textContent =
                getDifficulty(stage.number);


            const difficulty = document.createElement("span");
            difficulty.className = "stage-difficulty";
            difficulty.textContent =
                getDifficulty(stage.number);


            const bottom = document.createElement("div");
            bottom.className = "stage-card-bottom";

            const questionLabel = document.createElement("span");
            questionLabel.className = "stage-question-count";

            questionLabel.textContent =
                stage.questions.length +
                (stage.questions.length === 1
                    ? " question"
                    : " questions");


            const playIcon = document.createElement("span");
            playIcon.className = "stage-play-icon";

            const playSymbol = document.createElement("i");

            playSymbol.className = completed
                ? "fa-solid fa-check"
                : "fa-solid fa-arrow-right";

            playIcon.appendChild(playSymbol);

            bottom.append(questionLabel, playIcon);

            card.append(
                top,
                heading,
                description,
                difficulty,
                bottom
            );


            if (completed) {

                const completedLabel =
                    document.createElement("span");

                completedLabel.className =
                    "stage-completed-label";

                completedLabel.textContent = "✓ COMPLETED";

                top.appendChild(completedLabel);

                if (typeof bestScore === "number") {

                    const scoreLabel =
                        document.createElement("span");

                    scoreLabel.className =
                        "stage-completed-label";

                    scoreLabel.textContent =
                        "Best: " + bestScore + "%";

                    bottom.insertBefore(
                        scoreLabel,
                        playIcon
                    );
                }
            }


            card.addEventListener("click", () => {
                startStage(stage.number);
            });

            stageList.appendChild(card);

        });
    }


    /* =====================================================
       QUIZ STATE
    ===================================================== */

    let currentStage = null;

    let currentQuestions = [];

    let currentQuestionIndex = 0;

    let correctAnswers = 0;

    let wrongAnswers = 0;

    let answered = false;

    let lastStageScore = 0;


    /* =====================================================
       SHUFFLE FUNCTION
    ===================================================== */

    function shuffleArray(array) {

        const shuffled = [...array];

        for (
            let i = shuffled.length - 1;
            i > 0;
            i--
        ) {

            const j = Math.floor(
                Math.random() * (i + 1)
            );

            [shuffled[i], shuffled[j]] =
                [shuffled[j], shuffled[i]];
        }

        return shuffled;
    }


    /* =====================================================
       PREPARE QUESTIONS
    ===================================================== */

    function prepareQuestions(stage) {

        return shuffleArray(stage.questions).map(question => {

            const options = question.options.map(
                (text, index) => ({
                    text,
                    correct: index === question.answer
                })
            );

            return {
                question: question.question,
                options: shuffleArray(options),
                explanation:
                    question.explanation ||
                    "Keep learning and discovering more about Islam."
            };
        });
    }


    /* =====================================================
       SECTION NAVIGATION
    ===================================================== */

    function showSection(section) {

        welcomeSection.hidden = true;
        stageSection.hidden = true;
        playSection.hidden = true;
        resultsSection.hidden = true;
        celebrationSection.hidden = true;

        section.hidden = false;

        window.scrollTo({
            top: 0,
            behavior: "smooth"
        });
    }


    function returnToStages() {

        currentStage = null;

        updateDashboard();
        renderStages();

        showSection(stageSection);
    }


    /* =====================================================
       START STAGE
    ===================================================== */

    function startStage(stageNumber) {

        const stage = stages.find(
            item => item.number === stageNumber
        );

        if (!stage || stage.questions.length === 0) {
            return;
        }

        currentStage = stage;

        currentQuestions = prepareQuestions(stage);

        currentQuestionIndex = 0;

        correctAnswers = 0;
        wrongAnswers = 0;

        answered = false;

        currentStageLabel.textContent =
            "Stage " + stage.number;

        showSection(playSection);

        renderQuestion();
    }


    /* =====================================================
       RENDER QUESTION
    ===================================================== */

    function renderQuestion() {

        if (!currentQuestions.length) {
            return;
        }

        const question =
            currentQuestions[currentQuestionIndex];

        answered = false;

        const total = currentQuestions.length;

        questionNumber.textContent =
            "Question " +
            (currentQuestionIndex + 1) +
            " of " + total;

        const percentage =
            (currentQuestionIndex / total) * 100;

        questionProgressBar.style.width =
            percentage + "%";

        correctCount.textContent =
            correctAnswers;

        correctTotal.textContent =
            correctAnswers;

        wrongCount.textContent =
            wrongAnswers;

        questionText.textContent =
            question.question;

        answerFeedback.hidden = true;

        answerFeedback.classList.remove("incorrect");

        feedbackIcon.textContent = "";
        feedbackTitle.textContent = "";
        feedbackAnswer.textContent = "";
        feedbackExplanation.textContent = "";

        nextQuestionButton.disabled = true;

        nextQuestionButton.innerHTML =
            'Next question <i class="fa-solid fa-arrow-right"></i>';

        const buttons = Array.from(
            answerOptions.querySelectorAll(".answer-option")
        );

        buttons.forEach((button, index) => {

            const option = question.options[index];

            button.disabled = false;

            button.classList.remove("correct", "wrong");

            button.querySelector("strong").textContent =
                option.text;

            button.querySelector(".option-letter").textContent =
                ["A", "B", "C"][index];

            button.querySelector(".option-status").textContent =
                "";

        });

    }


    /* =====================================================
       ANSWER SUBMISSION
    ===================================================== */

    function submitAnswer(selectedIndex) {

        if (answered) {
            return;
        }

        const question =
            currentQuestions[currentQuestionIndex];

        if (!question || !question.options[selectedIndex]) {
            return;
        }

        answered = true;

        const selectedOption =
            question.options[selectedIndex];

        const correctOption =
            question.options.find(option => option.correct);

        const isCorrect =
            selectedOption.correct;

        if (isCorrect) {

            correctAnswers++;

        } else {

            wrongAnswers++;
        }


        const buttons = Array.from(
            answerOptions.querySelectorAll(".answer-option")
        );

        buttons.forEach((button, index) => {

            button.disabled = true;

            const option = question.options[index];

            if (option.correct) {

                button.classList.add("correct");

            } else if (index === selectedIndex) {

                button.classList.add("wrong");
            }

        });


        /* FEEDBACK */

        answerFeedback.hidden = false;

        if (isCorrect) {

            feedbackIcon.textContent = "✓";

            feedbackTitle.textContent = "Excellent! Correct answer!";

            answerFeedback.classList.remove("incorrect");

        } else {

            feedbackIcon.textContent = "✕";

            feedbackTitle.textContent = "Good try! Keep learning.";

            answerFeedback.classList.add("incorrect");
        }


        feedbackAnswer.textContent =
            correctOption.text;

        feedbackExplanation.textContent =
            question.explanation;


        correctCount.textContent =
            correctAnswers;

        correctTotal.textContent =
            correctAnswers;

        wrongCount.textContent =
            wrongAnswers;


        const total = currentQuestions.length;

        const answeredCount =
            currentQuestionIndex + 1;

        questionNumber.textContent =
            "Question " +
            answeredCount +
            " of " + total;

        questionProgressBar.style.width =
            (answeredCount / total * 100) + "%";


        nextQuestionButton.disabled = false;

        if (answeredCount === total) {

            nextQuestionButton.innerHTML =
                'View results <i class="fa-solid fa-trophy"></i>';
        }

    }


    /* =====================================================
       ANSWER BUTTON EVENTS
    ===================================================== */

    answerOptions.addEventListener("click", event => {

        const button = event.target.closest(
            ".answer-option"
        );

        if (!button || button.disabled) {
            return;
        }

        const index = Number(button.dataset.option);

        if (!Number.isInteger(index)) {
            return;
        }

        submitAnswer(index);
    });


    /* =====================================================
       NEXT QUESTION
    ===================================================== */

    nextQuestionButton.addEventListener("click", () => {

        if (!answered) {
            return;
        }

        if (
            currentQuestionIndex <
            currentQuestions.length - 1
        ) {

            currentQuestionIndex++;

            renderQuestion();

            return;
        }

        finishStage();
    });


    /* =====================================================
       FINISH STAGE
    ===================================================== */

    function finishStage() {

        const total = currentQuestions.length;

        lastStageScore = Math.round(
            (correctAnswers / total) * 100
        );

        const stageNumber = currentStage.number;

        const previousBest =
            progress.bestScores[stageNumber] || 0;

        progress.bestScores[stageNumber] =
            Math.max(previousBest, lastStageScore);

        progress.completedStages[stageNumber] = true;

        saveProgress();

        resultTitle.textContent =
            "Stage " + stageNumber + " completed!";

        resultScore.textContent =
            lastStageScore + "%";

        resultCorrect.textContent =
            correctAnswers;

        resultWrong.textContent =
            wrongAnswers;

        resultTotal.textContent =
            total;

        resultMessage.textContent =
            "You answered " +
            correctAnswers +
            " questions correctly out of " +
            total +
            ". Every question is a chance to learn something new!";

        resultAction.textContent =
            "Celebrate my achievement";

        updateDashboard();

        showSection(resultsSection);
    }


    /* =====================================================
       RESULTS TO CELEBRATION
    ===================================================== */

    resultAction.addEventListener("click", () => {

        const stageNumber = currentStage.number;

        celebrationTitle.textContent =
            "Amazing work!";

        celebrationMessage.textContent =
            "You completed Stage " +
            stageNumber +
            " with a score of " +
            lastStageScore +
            "%. Keep learning and growing!";

        celebrationContinue.textContent =
            "Return to stages";

        showSection(celebrationSection);
    });


    /* =====================================================
       CELEBRATION TO STAGES
    ===================================================== */

    celebrationContinue.addEventListener(
        "click",
        returnToStages
    );


    /* =====================================================
       EXIT QUIZ
    ===================================================== */

    exitButton.addEventListener("click", () => {

        if (
            currentStage &&
            currentQuestionIndex > 0 &&
            !answered
        ) {

            const leave = window.confirm(
                "Leave this attempt? Your unfinished score will not be saved."
            );

            if (!leave) {
                return;
            }
        }

        returnToStages();
    });


    /* =====================================================
       INITIALISE QUIZ
    ===================================================== */

    function initialiseQuiz() {

        updateDashboard();

        renderStages();

        showSection(
            welcomeSection
        );

        /* Welcome and stage selection appear together. */

        welcomeSection.hidden = false;
        stageSection.hidden = false;

        playSection.hidden = true;
        resultsSection.hidden = true;
        celebrationSection.hidden = true;
    }


    initialiseQuiz();


    /* =====================================================
       DEVELOPMENT INFORMATION
    ===================================================== */

    console.info(
        "IQRANIX Kids Quiz ready.",
        {
            totalQuestions: validQuestions.length,
            totalStages: stages.length,
            questionsPerStage: QUESTIONS_PER_STAGE
        }
    );

});
