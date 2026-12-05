
/* =========================================================
   IQRANIX — QURAN AUDIO
   Reciter Selection
========================================================= */

document.addEventListener("DOMContentLoaded", () => {

  /* =======================================================
     RECITER DATABASE
  ======================================================= */

  const RECITERS = {
    yasser: {
      name: "Yasser Al-Dosari",
      country: "Saudi Arabia",
      image: "reciter-yasser-al-dosari.jpg"
    },

    abdulbasit: {
      name: "Abdul Basit",
      country: "Egypt",
      image: "reciter-abdul-basit.jpg"
    },

    mishary: {
      name: "Mishary Alafasy",
      country: "Kuwait",
      image: "reciter-mishary-alafasy.jpg"
    },

    sudais: {
      name: "Abdul Rahman Al-Sudais",
      country: "Saudi Arabia",
      image: "reciter-sudais.jpg"
    },

    shuraim: {
      name: "Saud Al-Shuraim",
      country: "Saudi Arabia",
      image: "reciter-shuraim.jpg"
    },

    maher: {
      name: "Maher Al-Muaiqly",
      country: "Saudi Arabia",
      image: "reciter-maher-al-muaiqly.jpg"
    },

    badr: {
      name: "Badr Al-Turki",
      country: "Saudi Arabia",
      image: "reciter-badr-al-turki.jpg"
    }
  };


  /* =======================================================
     ELEMENTS
  ======================================================= */

  const reciterCards = document.querySelectorAll(".reciter-card");


  /* =======================================================
     IMAGE FALLBACK
     Handles missing or incorrectly named images.
  ======================================================= */

  document.querySelectorAll(".portrait-wrap img").forEach(image => {

    image.addEventListener("error", () => {

      const card = image.closest(".reciter-card");

      const reciterId = card?.dataset.reciter;
      const reciter = RECITERS[reciterId];

      if (!reciter) return;

      const initials = reciter.name
        .split(" ")
        .map(word => word.charAt(0))
        .slice(0, 2)
        .join("");

      const fallback = document.createElement("div");

      fallback.className = "portrait-fallback";
      fallback.textContent = initials;

      fallback.style.cssText = `
        width: 100%;
        height: 100%;
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: 50%;
        background: linear-gradient(145deg, #183b2b, #071a14);
        color: #e6c98d;
        font-family: Georgia, serif;
        font-size: 30px;
        font-weight: bold;
      `;

      image.replaceWith(fallback);

    }, { once: true });

  });


  /* =======================================================
     RECITER SELECTION
  ======================================================= */

  reciterCards.forEach(card => {

    card.addEventListener("click", event => {

      const reciterId = card.dataset.reciter;
      const reciter = RECITERS[reciterId];

      if (!reciter) {
        event.preventDefault();
        console.error("Unknown IQRANIX reciter:", reciterId);
        return;
      }

      // Save selected reciter for the next screen.
      try {
        sessionStorage.setItem(
          "iqranixSelectedReciter",
          reciterId
        );
      } catch (error) {
        console.warn("Session storage unavailable:", error);
      }

      // The link already contains the correct reciter ID.
      // Navigation is handled by the browser.

    });

  });


  /* =======================================================
     PAGE INITIALISATION
  ======================================================= */

  console.log("IQRANIX Quran Audio initialised.");

  console.log(
    "Available reciters:",
    Object.keys(RECITERS).length
  );

});
