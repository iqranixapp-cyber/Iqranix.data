
/* =========================================================
   IQRANIX — OFFICIAL REEL REPORT SYSTEM
   File: reel-report.js

   Features:
   - Automatic Reel reference detection
   - Report category validation
   - Description character counter
   - Optional reply email
   - Accuracy declaration
   - Cloudflare Turnstile verification
   - Secure Cloudflare Worker submission

   IMPORTANT:
   Configure the Turnstile site key below.
   The Worker must implement POST /report.
========================================================= */


/* =========================================================
   01. CONFIGURATION
========================================================= */

const REPORT_CONFIG = {

    // IQRANIX Reels Cloudflare Worker
    workerURL:
        "https://iqranix-reels-api.athmanbilal16.workers.dev",

    // Cloudflare Turnstile PUBLIC site key.
    // Replace this with your actual Turnstile site key.
    turnstileSiteKey:
        "YOUR_CLOUDFLARE_TURNSTILE_SITE_KEY",

    // Worker endpoint
    reportEndpoint: "/report",

    // Maximum description length
    maxDescriptionLength: 2000,

    // Redirect after successful submission
    redirectAfterSuccess: false

};


/* =========================================================
   02. ELEMENTS
========================================================= */

const reportForm =
    document.getElementById("reelReportForm");

const reelIdInput =
    document.getElementById("reelId");

const reportReason =
    document.getElementById("reportReason");

const reportDescription =
    document.getElementById("reportDescription");

const senderEmail =
    document.getElementById("senderEmail");

const accuracyDeclaration =
    document.getElementById("accuracyDeclaration");

const characterCount =
    document.getElementById("characterCount");

const submitReportButton =
    document.getElementById("submitReportButton");

const reportStatus =
    document.getElementById("reportStatus");

const turnstileWidget =
    document.getElementById("turnstileWidget");


/* =========================================================
   03. APPLICATION STATE
========================================================= */

let turnstileToken = "";

let turnstileWidgetId = null;

let turnstileLoaded = false;

let isSubmitting = false;


/* =========================================================
   04. URL HELPERS
========================================================= */

function getReelReference() {

    const params = new URLSearchParams(
        window.location.search
    );

    return (
        params.get("reel") ||
        params.get("reelId") ||
        ""
    ).trim();

}


/* =========================================================
   05. INITIALIZE REEL REFERENCE
========================================================= */

function initializeReelReference() {

    const reelReference = getReelReference();

    if (!reelReference) {

        reelIdInput.value = "Reel reference unavailable";

        showStatus(
            "We could not identify the Reel being reported. Please return to the Reel and open the report form again.",
            "error"
        );

        submitReportButton.disabled = true;

        return false;
    }

    reelIdInput.value = reelReference;

    return true;

}


/* =========================================================
   06. CHARACTER COUNTER
========================================================= */

function updateCharacterCount() {

    const length = reportDescription.value.length;

    characterCount.textContent =
        `${length} / ${REPORT_CONFIG.maxDescriptionLength}`;

    if (length >= REPORT_CONFIG.maxDescriptionLength) {

        characterCount.style.color = "#c44747";

    } else {

        characterCount.style.color = "";

    }

}

reportDescription.addEventListener(
    "input",
    updateCharacterCount
);


/* =========================================================
   07. STATUS MESSAGE
========================================================= */

function showStatus(message, type = "error") {

    reportStatus.textContent = message;

    reportStatus.className =
        `report-status ${type}`;

    reportStatus.style.display = "block";

    reportStatus.scrollIntoView({
        behavior: "smooth",
        block: "nearest"
    });

}


function clearStatus() {

    reportStatus.textContent = "";

    reportStatus.className = "report-status";

    reportStatus.style.display = "none";

}


/* =========================================================
   08. BUTTON LOADING STATE
========================================================= */

function setSubmittingState(active) {

    isSubmitting = active;

    submitReportButton.disabled = active;

    const buttonText =
        submitReportButton.querySelector("span");

    if (active) {

        buttonText.textContent = "Submitting Report...";

    } else {

        buttonText.textContent =
            "Submit Official Report";

    }

}


/* =========================================================
   09. EMAIL VALIDATION
========================================================= */

function isValidEmail(email) {

    if (!email) return true;

    const emailPattern =
        /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

    return emailPattern.test(email);

}


/* =========================================================
   10. FORM VALIDATION
========================================================= */

function validateReportForm() {

    clearStatus();

    if (!getReelReference()) {

        showStatus(
            "The Reel reference is missing. Please reopen the report form from the Reel.",
            "error"
        );

        return false;

    }


    if (!reportReason.value) {

        showStatus(
            "Please select a reason for reporting this Reel.",
            "error"
        );

        reportReason.focus();

        return false;

    }


    const description =
        reportDescription.value.trim();

    if (description.length < 10) {

        showStatus(
            "Please provide a little more detail about your concern.",
            "error"
        );

        reportDescription.focus();

        return false;

    }


    if (
        description.length >
        REPORT_CONFIG.maxDescriptionLength
    ) {

        showStatus(
            "Your description exceeds the maximum character limit.",
            "error"
        );

        reportDescription.focus();

        return false;

    }


    if (!isValidEmail(senderEmail.value.trim())) {

        showStatus(
            "Please enter a valid email address or leave the field empty.",
            "error"
        );

        senderEmail.focus();

        return false;

    }


    if (!accuracyDeclaration.checked) {

        showStatus(
            "Please confirm that your report is submitted in good faith.",
            "error"
        );

        accuracyDeclaration.focus();

        return false;

    }


    if (!turnstileToken) {

        showStatus(
            "Please complete the Cloudflare human verification.",
            "error"
        );

        return false;

    }

    return true;

}


/* =========================================================
   11. LOAD CLOUDFLARE TURNSTILE
========================================================= */

function loadTurnstileScript() {

    return new Promise((resolve, reject) => {

        if (window.turnstile) {

            turnstileLoaded = true;

            resolve();

            return;

        }


        const existingScript =
            document.querySelector(
                'script[src*="challenges.cloudflare.com/turnstile"]'
            );

        if (existingScript) {

            existingScript.addEventListener(
                "load",
                () => {
                    turnstileLoaded = true;
                    resolve();
                },
                { once: true }
            );

            existingScript.addEventListener(
                "error",
                reject,
                { once: true }
            );

            return;

        }


        const script = document.createElement("script");

        script.src =
            "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

        script.async = true;

        script.defer = true;

        script.onload = () => {

            turnstileLoaded = true;

            resolve();

        };

        script.onerror = () => {

            reject(
                new Error(
                    "Cloudflare verification could not be loaded."
                )
            );

        };

        document.head.appendChild(script);

    });

}


/* =========================================================
   12. RENDER TURNSTILE
========================================================= */

async function initializeTurnstile() {

    if (
        !REPORT_CONFIG.turnstileSiteKey ||
        REPORT_CONFIG.turnstileSiteKey ===
        "YOUR_CLOUDFLARE_TURNSTILE_SITE_KEY"
    ) {

        showStatus(
            "Cloudflare verification has not been configured yet.",
            "error"
        );

        submitReportButton.disabled = true;

        return;

    }


    try {

        await loadTurnstileScript();

        if (!window.turnstile || !turnstileLoaded) {

            throw new Error(
                "Cloudflare verification is unavailable."
            );

        }


        turnstileWidgetId =
            window.turnstile.render(
                turnstileWidget,
                {

                    sitekey:
                        REPORT_CONFIG.turnstileSiteKey,

                    theme: "light",

                    size: "normal",

                    callback: function (token) {

                        turnstileToken = token;

                        clearStatus();

                    },

                    "expired-callback": function () {

                        turnstileToken = "";

                        showStatus(
                            "Your verification expired. Please verify again.",
                            "error"
                        );

                    },

                    "error-callback": function () {

                        turnstileToken = "";

                        showStatus(
                            "Cloudflare verification failed. Please try again.",
                            "error"
                        );

                    }

                }
            );

    } catch (error) {

        console.error(
            "Turnstile initialization error:",
            error
        );

        showStatus(
            "We could not load the security verification. Please refresh the page and try again.",
            "error"
        );

        submitReportButton.disabled = true;

    }

}


/* =========================================================
   13. RESET TURNSTILE
========================================================= */

function resetTurnstile() {

    turnstileToken = "";

    if (
        window.turnstile &&
        turnstileWidgetId !== null
    ) {

        window.turnstile.reset(
            turnstileWidgetId
        );

    }

}


/* =========================================================
   14. BUILD REPORT DATA
========================================================= */

function buildReportData() {

    return {

        reelId: getReelReference(),

        category: reportReason.value,

        description:
            reportDescription.value.trim(),

        senderEmail:
            senderEmail.value.trim() || null,

        declarationAccepted:
            accuracyDeclaration.checked,

        turnstileToken: turnstileToken,

        source: "IQRANIX_REELS",

        submittedAt:
            new Date().toISOString()

    };

}


/* =========================================================
   15. SUBMIT REPORT TO CLOUDFLARE WORKER
========================================================= */

async function submitReport(data) {

    const endpoint =
        REPORT_CONFIG.workerURL +
        REPORT_CONFIG.reportEndpoint;

    const response = await fetch(endpoint, {

        method: "POST",

        headers: {

            "Content-Type": "application/json"

        },

        body: JSON.stringify(data)

    });


    let result;

    try {

        result = await response.json();

    } catch {

        throw new Error(
            "The report server returned an invalid response."
        );

    }


    if (!response.ok || !result.success) {

        throw new Error(
            result.message ||
            "Your report could not be submitted. Please try again."
        );

    }

    return result;

}


/* =========================================================
   16. FORM SUBMISSION
========================================================= */

reportForm.addEventListener(
    "submit",
    async function (event) {

        event.preventDefault();

        if (isSubmitting) return;


        if (!validateReportForm()) {

            return;

        }


        setSubmittingState(true);

        clearStatus();


        try {

            const reportData =
                buildReportData();

            const result =
                await submitReport(reportData);


            showStatus(
                result.message ||
                "Your report has been submitted successfully. Thank you for helping us maintain a respectful IQRANIX community.",
                "success"
            );


            // Clear the form after successful submission.
            reportReason.value = "";

            reportDescription.value = "";

            senderEmail.value = "";

            accuracyDeclaration.checked = false;

            updateCharacterCount();

            resetTurnstile();


            if (
                REPORT_CONFIG.redirectAfterSuccess
            ) {

                setTimeout(() => {

                    window.location.href = "reels.html";

                }, 3500);

            }

        } catch (error) {

            console.error(
                "IQRANIX report submission error:",
                error
            );

            showStatus(
                error.message ||
                "Something went wrong while submitting your report. Please try again.",
                "error"
            );

            resetTurnstile();

        } finally {

            setSubmittingState(false);

        }

    }
);


/* =========================================================
   17. INITIALIZE REPORT PAGE
========================================================= */

function initializeReportPage() {

    const validReference =
        initializeReelReference();

    updateCharacterCount();

    if (validReference) {

        initializeTurnstile();

    }

}


/* =========================================================
   18. START
========================================================= */

initializeReportPage();
