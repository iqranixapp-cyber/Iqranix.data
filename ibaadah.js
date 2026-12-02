
/* ============================================================
   IQRANIX — IBAADAH PAGE JAVASCRIPT
   Midnight Navy + Champagne Gold

   Features:
   - Full-page background image handling
   - Individual card image fallbacks
   - Lazy loading for card images
   - Smooth card entrance animation
   - Image loading error handling
   - Active navigation protection

   No Firebase changes required.
============================================================ */

"use strict";


/* ============================================================
   IMAGE FALLBACKS
============================================================ */

const imageFallbacks = {
    "ibaadah-background.jpg":
        "linear-gradient(145deg, #050f20, #10233d, #050b16)",

    "ibaadah-quran.jpg":
        "linear-gradient(145deg, #172c48, #071323)",

    "ibaadah-ikhwah.jpg":
        "linear-gradient(145deg, #26354b, #091323)",

    "ibaadah-tasbih.jpg":
        "linear-gradient(145deg, #173b43, #071323)",

    "ibaadah-duas.jpg":
        "linear-gradient(145deg, #49304b, #10152b)",

    "ibaadah-fasting.jpg":
        "linear-gradient(145deg, #26324f, #081323)",

    "ibaadah-hifz.jpg":
        "linear-gradient(145deg, #263b55, #071323)",

    "ibaadah-prayer-guide.jpg":
        "linear-gradient(145deg, #354052, #091323)",

    "ibaadah-qibla.jpg":
        "linear-gradient(145deg, #17434b, #071323)",

    "ibaadah-zakat.jpg":
        "linear-gradient(145deg, #4a3b28, #11182a)",

    "ibaadah-mosque.jpg":
        "linear-gradient(145deg, #263d55, #071323)",

    "ibaadah-calendar.jpg":
        "linear-gradient(145deg, #39314c, #081323)"
};


/* ============================================================
   IMAGE ERROR HANDLING
============================================================ */

function getImageFilename(image) {
    try {
        return new URL(image.src, window.location.href)
            .pathname
            .split("/")
            .pop();
    } catch {
        return "";
    }
}


function handleImageError(image) {
    if (!image || image.dataset.fallbackApplied === "true") {
        return;
    }

    image.dataset.fallbackApplied = "true";

    const filename = getImageFilename(image);
    const fallback = imageFallbacks[filename];

    image.style.display = "none";

    const parent = image.parentElement;

    if (!parent) return;

    parent.classList.add("image-fallback");

    if (fallback) {
        parent.style.backgroundImage = fallback;
    }
}


function initialiseImages() {
    const images = document.querySelectorAll(
        ".ibaadah-background img, .card-image"
    );

    images.forEach(image => {
        if (image.complete && image.naturalWidth === 0) {
            handleImageError(image);
        }

        image.addEventListener("error", () => {
            handleImageError(image);
        });

        if (!image.closest(".ibaadah-background")) {
            image.loading = "lazy";
            image.decoding = "async";
        }
    });
}


/* ============================================================
   CARD ENTRANCE ANIMATION
============================================================ */

function initialiseCardAnimations() {
    const cards = document.querySelectorAll(
        ".featured-card, .service-card"
    );

    if (!("IntersectionObserver" in window)) {
        cards.forEach(card => {
            card.classList.add("card-visible");
        });

        return;
    }

    const observer = new IntersectionObserver(
        entries => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    entry.target.classList.add("card-visible");
                    observer.unobserve(entry.target);
                }
            });
        },
        {
            threshold: 0.08
        }
    );

    cards.forEach((card, index) => {
        card.style.setProperty(
            "--card-delay",
            `${Math.min(index % 4, 3) * 60}ms`
        );

        observer.observe(card);
    });
}


/* ============================================================
   BOTTOM NAVIGATION
============================================================ */

function initialiseNavigation() {
    const currentPage = window.location.pathname
        .split("/")
        .pop()
        .toLowerCase();

    const navigationItems = document.querySelectorAll(
        ".bottom-nav .nav-item"
    );

    navigationItems.forEach(item => {
        const linkPage = item.getAttribute("href")
            ?.split("/")
            .pop()
            .toLowerCase();

        if (linkPage === currentPage) {
            item.classList.add("active");
            item.setAttribute("aria-current", "page");
        } else {
            item.classList.remove("active");
            item.removeAttribute("aria-current");
        }
    });
}


/* ============================================================
   PREMIUM CARD INTERACTION
============================================================ */

function initialiseCardInteractions() {
    const cards = document.querySelectorAll(
        ".featured-card, .service-card"
    );

    cards.forEach(card => {
        card.addEventListener("touchstart", () => {
            card.classList.add("card-pressed");
        }, { passive: true });

        ["touchend", "touchcancel"].forEach(eventName => {
            card.addEventListener(eventName, () => {
                card.classList.remove("card-pressed");
            }, { passive: true });
        });
    });
}


/* ============================================================
   PAGE INITIALISATION
============================================================ */

function initialiseIbaadahPage() {
    initialiseImages();
    initialiseCardAnimations();
    initialiseNavigation();
    initialiseCardInteractions();

    document.body.classList.add("ibaadah-ready");
}


/* ============================================================
   START
============================================================ */

if (document.readyState === "loading") {
    document.addEventListener(
        "DOMContentLoaded",
        initialiseIbaadahPage,
        { once: true }
    );
} else {
    initialiseIbaadahPage();
}
