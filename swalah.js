
/* =========================================================
   IQRANIX — SWALAH GUIDE
   Copyright © 2026 IQRANIX
   ========================================================= */

"use strict";

document.addEventListener("DOMContentLoaded", () => {

    // -----------------------------------------------------
    // 1. PRINT GUIDE
    // -----------------------------------------------------

    window.printGuide = function () {
        window.print();
    };

    const printButtons = document.querySelectorAll(".print-button");

    printButtons.forEach(button => {
        // Avoid duplicate print dialogs if HTML already has
        // onclick="window.print()".
        if (!button.hasAttribute("onclick")) {
            button.addEventListener("click", window.printGuide);
        }
    });


    // -----------------------------------------------------
    // 2. TABLE OF CONTENTS NAVIGATION
    // -----------------------------------------------------

    const contentsLinks = document.querySelectorAll(
        '.contents-list a[href^="#"]'
    );

    contentsLinks.forEach(link => {

        link.addEventListener("click", event => {

            const targetId = link.getAttribute("href").slice(1);
            const targetSection = document.getElementById(targetId);

            if (!targetSection) return;

            event.preventDefault();

            targetSection.scrollIntoView({
                behavior: "smooth",
                block: "start"
            });

            // Update the browser URL without reloading.
            history.replaceState(null, "", `#${targetId}`);

        });

    });


    // -----------------------------------------------------
    // 3. ACTIVE LESSON HIGHLIGHTING
    // -----------------------------------------------------

    const guideSections = document.querySelectorAll(
        ".guide-section[id]"
    );

    if ("IntersectionObserver" in window && guideSections.length) {

        const sectionObserver = new IntersectionObserver(entries => {

            entries.forEach(entry => {

                if (!entry.isIntersecting) return;

                const activeId = entry.target.id;

                contentsLinks.forEach(link => {

                    const linkTarget = link.getAttribute("href");

                    if (linkTarget === `#${activeId}`) {
                        link.classList.add("active");
                        link.setAttribute("aria-current", "location");
                    } else {
                        link.classList.remove("active");
                        link.removeAttribute("aria-current");
                    }

                });

            });

        }, {
            root: null,
            rootMargin: "-20% 0px -65% 0px",
            threshold: 0
        });

        guideSections.forEach(section => {
            sectionObserver.observe(section);
        });

    }


    // -----------------------------------------------------
    // 4. OPEN A SECTION WHEN A HASH LINK IS PROVIDED
    // -----------------------------------------------------

    function openHashSection() {

        const hash = decodeURIComponent(
            window.location.hash.substring(1)
        );

        if (!hash) return;

        const section = document.getElementById(hash);

        if (section) {
            section.scrollIntoView({
                behavior: "smooth",
                block: "start"
            });
        }

    }

    // Allow the page to finish rendering before scrolling.
    if (window.location.hash) {
        setTimeout(openHashSection, 150);
    }


    // -----------------------------------------------------
    // 5. ACCESSIBILITY FOR CONTENTS LINKS
    // -----------------------------------------------------

    contentsLinks.forEach(link => {

        if (!link.hasAttribute("aria-label")) {
            const text = link.textContent.trim();

            if (text) {
                link.setAttribute("aria-label", `Go to ${text}`);
            }
        }

    });


    // -----------------------------------------------------
    // 6. EXTERNAL REFERENCE LINKS
    // -----------------------------------------------------

    const externalLinks = document.querySelectorAll(
        '.reference a[href^="http"], a.reference[href^="http"]'
    );

    externalLinks.forEach(link => {

        link.setAttribute("target", "_blank");
        link.setAttribute("rel", "noopener noreferrer");

    });


    // -----------------------------------------------------
    // 7. PRINT PREPARATION
    // -----------------------------------------------------

    window.addEventListener("beforeprint", () => {
        document.body.classList.add("printing-guide");
    });

    window.addEventListener("afterprint", () => {
        document.body.classList.remove("printing-guide");
    });


    // -----------------------------------------------------
    // 8. PAGE READY
    // -----------------------------------------------------

    document.documentElement.classList.add("swalah-ready");

});
