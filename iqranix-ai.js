
"use strict";

/* ================================================
   IQRANIX AI — MAIN PAGE JAVASCRIPT
================================================ */

document.addEventListener("DOMContentLoaded", () => {

    const body = document.body;

    const themeButton = document.getElementById("themeButton");
    const themePanel = document.getElementById("themePanel");
    const closeThemePanel = document.getElementById("closeThemePanel");

    const themeOptions = document.querySelectorAll(
        ".theme-option"
    );

    const themeMeta = document.querySelector(
        'meta[name="theme-color"]'
    );

    const STORAGE_KEY = "iqranix_ai_theme";

    const availableThemes = [
        "royal",
        "emerald",
        "white",
        "black"
    ];


    /* =========================================
       THEME COLOURS
    ========================================= */

    const themeColors = {
        royal: "#080e25",
        emerald: "#071b17",
        white: "#f4f3ef",
        black: "#050505"
    };


    /* =========================================
       APPLY THEME
    ========================================= */

    function applyTheme(theme) {

        if (!availableThemes.includes(theme)) {
            theme = "royal";
        }

        // Apply selected theme
        body.setAttribute("data-theme", theme);

        // Save user's preference
        try {
            localStorage.setItem(STORAGE_KEY, theme);
        } catch (error) {
            console.warn("Unable to save theme preference:", error);
        }

        // Update phone browser theme colour
        if (themeMeta) {
            themeMeta.setAttribute(
                "content",
                themeColors[theme]
            );
        }

        // Update selected theme appearance
        themeOptions.forEach(option => {

            const isActive =
                option.dataset.themeChoice === theme;

            option.classList.toggle(
                "active",
                isActive
            );

            option.setAttribute(
                "aria-pressed",
                String(isActive)
            );

        });

    }


    /* =========================================
       LOAD SAVED THEME
    ========================================= */

    function loadSavedTheme() {

        let savedTheme = "royal";

        try {

            const storedTheme =
                localStorage.getItem(STORAGE_KEY);

            if (availableThemes.includes(storedTheme)) {
                savedTheme = storedTheme;
            }

        } catch (error) {

            console.warn(
                "Unable to retrieve saved theme:",
                error
            );

        }

        applyTheme(savedTheme);

    }


    /* =========================================
       OPEN THEME SELECTOR
    ========================================= */

    function openThemePanel() {

        if (!themePanel) return;

        themePanel.hidden = false;

        if (themeButton) {
            themeButton.setAttribute(
                "aria-expanded",
                "true"
            );
        }

    }


    /* =========================================
       CLOSE THEME SELECTOR
    ========================================= */

    function closePanel() {

        if (!themePanel) return;

        themePanel.hidden = true;

        if (themeButton) {
            themeButton.setAttribute(
                "aria-expanded",
                "false"
            );
        }

    }


    /* =========================================
       TOGGLE THEME SELECTOR
    ========================================= */

    if (themeButton) {

        themeButton.addEventListener("click", event => {

            event.stopPropagation();

            if (themePanel.hidden) {
                openThemePanel();
            } else {
                closePanel();
            }

        });

    }


    /* =========================================
       CLOSE BUTTON
    ========================================= */

    if (closeThemePanel) {

        closeThemePanel.addEventListener(
            "click",
            closePanel
        );

    }


    /* =========================================
       SELECT A COLOUR
    ========================================= */

    themeOptions.forEach(option => {

        option.addEventListener("click", () => {

            const selectedTheme =
                option.dataset.themeChoice;

            applyTheme(selectedTheme);

            closePanel();

        });

    });


    /* =========================================
       CLOSE WHEN TAPPING OUTSIDE
    ========================================= */

    document.addEventListener("click", event => {

        if (!themePanel || themePanel.hidden) {
            return;
        }

        const clickedInsidePanel =
            themePanel.contains(event.target);

        const clickedThemeButton =
            themeButton &&
            themeButton.contains(event.target);

        if (
            !clickedInsidePanel &&
            !clickedThemeButton
        ) {
            closePanel();
        }

    });


    /* =========================================
       ESCAPE KEY
    ========================================= */

    document.addEventListener("keydown", event => {

        if (event.key === "Escape") {
            closePanel();
        }

    });


    /* =========================================
       START
    ========================================= */

    loadSavedTheme();

    console.log("IQRANIX AI main page initialized.");

});
