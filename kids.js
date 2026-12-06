
/* =========================================================
   IQRANIX KIDS
   Main Page JavaScript
========================================================= */

"use strict";

document.addEventListener("DOMContentLoaded", () => {

    /* =====================================================
       SMOOTH CARD NAVIGATION
    ===================================================== */

    const activityCards = document.querySelectorAll(
        ".kids-activity-card"
    );

    activityCards.forEach(card => {

        card.addEventListener("click", event => {

            const destination = card.getAttribute("href");

            // Prevent placeholder links from jumping unnecessarily.
            if (destination && destination.startsWith("#")) {

                event.preventDefault();

                const target = document.querySelector(destination);

                if (target) {
                    target.scrollIntoView({
                        behavior: "smooth",
                        block: "start"
                    });
                }

            }

        });

    });


    /* =====================================================
       IMAGE LOADING
    ===================================================== */

    const activityImages = document.querySelectorAll(
        ".kids-activity-image"
    );

    activityImages.forEach(image => {

        const background = getComputedStyle(image).backgroundImage;

        if (background && background !== "none") {

            const match = background.match(/url\(["']?(.*?)["']?\)/);

            if (match && match[1]) {

                const preloadImage = new Image();

                preloadImage.src = match[1];

            }

        }

    });


    /* =====================================================
       CARD PRESS FEEDBACK
    ===================================================== */

    activityCards.forEach(card => {

        card.addEventListener("pointerdown", () => {
            card.classList.add("card-pressed");
        });

        const removePressed = () => {
            card.classList.remove("card-pressed");
        };

        card.addEventListener("pointerup", removePressed);
        card.addEventListener("pointerleave", removePressed);
        card.addEventListener("pointercancel", removePressed);

    });


    /* =====================================================
       CURRENT YEAR — OPTIONAL FOOTER SUPPORT
    ===================================================== */

    const currentYear = document.getElementById("kids-year");

    if (currentYear) {
        currentYear.textContent = new Date().getFullYear();
    }

});
