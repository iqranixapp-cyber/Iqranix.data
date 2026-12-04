
/* =========================================================
   IQRANIX — GUIDE TO SWALAH
   swalah.js
   ========================================================= */

document.addEventListener("DOMContentLoaded", () => {
  "use strict";

  /* ---------------------------------------------------------
     1. SMOOTH TABLE OF CONTENTS NAVIGATION
  --------------------------------------------------------- */

  document.querySelectorAll('a[href^="#"]').forEach(link => {
    link.addEventListener("click", event => {
      const targetId = link.getAttribute("href");

      if (!targetId || targetId === "#") return;

      const target = document.querySelector(targetId);

      if (!target) return;

      event.preventDefault();

      target.scrollIntoView({
        behavior: "smooth",
        block: "start"
      });

      history.replaceState(null, "", targetId);
    });
  });


  /* ---------------------------------------------------------
     2. ACTIVE CHAPTER HIGHLIGHTING
  --------------------------------------------------------- */

  const chapters = document.querySelectorAll(
    ".guide-chapter[id]"
  );

  const tocLinks = document.querySelectorAll(
    '.toc a[href^="#"]'
  );

  if ("IntersectionObserver" in window && chapters.length) {
    const chapterObserver = new IntersectionObserver(
      entries => {
        entries.forEach(entry => {
          if (!entry.isIntersecting) return;

          const activeId = entry.target.id;

          tocLinks.forEach(link => {
            const isActive =
              link.getAttribute("href") === `#${activeId}`;

            link.classList.toggle("active", isActive);

            if (isActive) {
              link.setAttribute("aria-current", "location");
            } else {
              link.removeAttribute("aria-current");
            }
          });
        });
      },
      {
        root: null,
        rootMargin: "-20% 0px -65% 0px",
        threshold: 0
      }
    );

    chapters.forEach(chapter => {
      chapterObserver.observe(chapter);
    });
  }


  /* ---------------------------------------------------------
     3. PRINT / SAVE AS PDF
  --------------------------------------------------------- */

  document.querySelectorAll(
    ".print-button, [data-print-guide]"
  ).forEach(button => {
    button.addEventListener("click", () => {
      window.print();
    });
  });


  /* ---------------------------------------------------------
     4. COLLAPSIBLE CONTENT
     Works with elements using:
     data-collapsible
     data-collapse-button
     data-collapse-content
  --------------------------------------------------------- */

  document.querySelectorAll("[data-collapse-button]")
    .forEach(button => {
      button.addEventListener("click", () => {
        const contentId =
          button.getAttribute("aria-controls");

        const content = contentId
          ? document.getElementById(contentId)
          : button.parentElement?.querySelector(
              "[data-collapse-content]"
            );

        if (!content) return;

        const isExpanded =
          button.getAttribute("aria-expanded") === "true";

        button.setAttribute(
          "aria-expanded",
          String(!isExpanded)
        );

        content.hidden = isExpanded;
      });
    });


  /* ---------------------------------------------------------
     5. COPY ARABIC / TRANSLITERATION TEXT
     Add class="copy-text" to a button.
     Put the text to copy in data-copy.
  --------------------------------------------------------- */

  document.querySelectorAll(".copy-text").forEach(button => {
    button.addEventListener("click", async () => {
      const textToCopy =
        button.getAttribute("data-copy") ||
        button.closest(".recitation-card")
          ?.querySelector(".arabic-text, .transliteration")
          ?.textContent;

      if (!textToCopy) return;

      const originalText = button.textContent;

      try {
        await navigator.clipboard.writeText(
          textToCopy.trim()
        );

        button.textContent = "Copied!";

        setTimeout(() => {
          button.textContent = originalText;
        }, 1600);

      } catch (error) {
        button.textContent = "Unable to copy";

        setTimeout(() => {
          button.textContent = originalText;
        }, 1600);
      }
    });
  });


  /* ---------------------------------------------------------
     6. READING PROGRESS
  --------------------------------------------------------- */

  const progressBar = document.querySelector(
    ".reading-progress-bar"
  );

  if (progressBar) {
    const updateProgress = () => {
      const scrollableHeight =
        document.documentElement.scrollHeight -
        window.innerHeight;

      const progress = scrollableHeight > 0
        ? (window.scrollY / scrollableHeight) * 100
        : 0;

      progressBar.style.width =
        `${Math.min(100, Math.max(0, progress))}%`;
    };

    window.addEventListener("scroll", updateProgress, {
      passive: true
    });

    window.addEventListener("resize", updateProgress);

    updateProgress();
  }


  /* ---------------------------------------------------------
     7. READING CHECKLISTS
     Checklist state is saved on this device.
  --------------------------------------------------------- */

  document.querySelectorAll(
    ".learning-checklist input[type='checkbox']"
  ).forEach((checkbox, index) => {
    const section =
      checkbox.closest(".guide-chapter");

    const sectionId =
      section?.id || "general";

    const storageKey =
      `iqranix-swalah-${sectionId}-${index}`;

    try {
      const savedState =
        localStorage.getItem(storageKey);

      if (savedState !== null) {
        checkbox.checked = savedState === "true";
      }

      checkbox.addEventListener("change", () => {
        localStorage.setItem(
          storageKey,
          String(checkbox.checked)
        );
      });
    } catch (error) {
      // Checklist still works for the current page session.
    }
  });


  /* ---------------------------------------------------------
     8. BACK TO TOP BUTTON
     Add a button with id="backToTop" to use this feature.
  --------------------------------------------------------- */

  const backToTop = document.getElementById("backToTop");

  if (backToTop) {
    const updateBackToTop = () => {
      backToTop.hidden = window.scrollY < 500;
    };

    window.addEventListener("scroll", updateBackToTop, {
      passive: true
    });

    backToTop.addEventListener("click", () => {
      window.scrollTo({
        top: 0,
        behavior: "smooth"
      });
    });

    updateBackToTop();
  }


  /* ---------------------------------------------------------
     9. EXTERNAL REFERENCE LINKS
     Open external references safely in a new tab.
  --------------------------------------------------------- */

  document.querySelectorAll(
    'a[href^="http"]'
  ).forEach(link => {
    link.setAttribute("target", "_blank");
    link.setAttribute("rel", "noopener noreferrer");
  });


  /* ---------------------------------------------------------
     10. CURRENT YEAR
  --------------------------------------------------------- */

  document.querySelectorAll("[data-current-year]")
    .forEach(element => {
      element.textContent = new Date().getFullYear();
    });


  /* ---------------------------------------------------------
     11. PAGE READY
  --------------------------------------------------------- */

  document.documentElement.classList.add(
    "swalah-guide-ready"
  );

  console.log("IQRANIX Guide to Swalah loaded successfully.");
});
