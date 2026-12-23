"use strict";

(function () {
    var STORAGE_KEY = "iqranix_developer_notice_accepted";
    var form = document.getElementById("notice-form");
    var checkbox = document.getElementById("notice-accepted");
    var continueButton = document.getElementById("continue-button");
    var errorMessage = document.getElementById("notice-error");

    if (!form || !checkbox || !continueButton) return;

    // If the visitor has already accepted, skip the notice on future visits.
    try {
        if (localStorage.getItem(STORAGE_KEY) === "true") {
            window.location.replace("index.html");
            return;
        }
    } catch (error) {
        errorMessage.textContent =
            "Your browser is preventing this one-time confirmation from being saved. Please enable site storage and reload this page.";
        checkbox.disabled = true;
        continueButton.disabled = true;
        return;
    }

    checkbox.addEventListener("change", function () {
        continueButton.disabled = !checkbox.checked;
        errorMessage.textContent = "";
    });

    form.addEventListener("submit", function (event) {
        event.preventDefault();

        if (!checkbox.checked) {
            errorMessage.textContent =
                "Please tick the confirmation box before continuing.";
            return;
        }

        try {
            localStorage.setItem(STORAGE_KEY, "true");

            // Verify that the browser actually saved the acceptance.
            if (localStorage.getItem(STORAGE_KEY) !== "true") {
                throw new Error("Acceptance could not be verified.");
            }

            continueButton.disabled = true;
            continueButton.querySelector("span").textContent = "Opening IQRANIX…";
            window.location.replace("index.html");
        } catch (error) {
            errorMessage.textContent =
                "We couldn't save your confirmation. Please enable site storage and try again.";
            continueButton.disabled = false;
        }
    });
})();
