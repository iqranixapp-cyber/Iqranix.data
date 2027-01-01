
/* =========================================================
   IQRANIX QURAN AUDIO
   Reciter Selection
   Quran Foundation Integration
========================================================= */

"use strict";

const IQRANIX_RECITERS = {
  yasser: {
    key: "yasser",
    name: "Yasser Al-Dosari",
    apiId: 174,
    image: "reciter-yasser-al-dosari.jpg",
    style: "Murattal"
  },

  abdulbasit: {
    key: "abdulbasit",
    name: "Abdul Basit Abdul Samad",
    apiId: 2,
    image: "reciter-abdul-basit.jpg",
    style: "Murattal"
  },

  mishary: {
    key: "mishary",
    name: "Mishary Rashid Alafasy",
    apiId: 7,
    image: "reciter-mishary-alafasy.jpg",
    style: "Murattal"
  },

  sudais: {
    key: "sudais",
    name: "Abdul Rahman Al-Sudais",
    apiId: 3,
    image: "reciter-sudais.jpg",
    style: "Murattal"
  },

  shuraim: {
    key: "shuraim",
    name: "Saud Al-Shuraim",
    apiId: 10,
    image: "reciter-shuraim.jpg",
    style: "Murattal"
  },

  maher: {
    key: "maher",
    name: "Maher Al-Muaiqly",
    apiId: 159,
    image: "reciter-maher-al-muaiqly.jpg",
    style: "Murattal"
  },

  shatri: {
    key: "shatri",
    name: "Abu Bakr Al-Shatri",
    apiId: 4,
    image: "reciter-abu-bakr-al-shatri.jpg",
    style: "Murattal"
  },

  husary: {
    key: "husary",
    name: "Mahmoud Khalil Al-Husary",
    apiId: 6,
    image: "reciter-mahmoud-al-husary.jpg",
    style: "Murattal"
  },

  minshawi: {
    key: "minshawi",
    name: "Muhammad Siddiq Al-Minshawi",
    apiId: 9,
    image: "reciter-muhammad-al-minshawi.jpg",
    style: "Murattal"
  },

  ghamdi: {
    key: "ghamdi",
    name: "Saad Al-Ghamdi",
    apiId: 13,
    image: "reciter-saad-al-ghamdi.jpg",
    style: "Murattal"
  },

  ajmy: {
    key: "ajmy",
    name: "Ahmed Al-Ajmy",
    apiId: 19,
    image: "reciter-ahmed-al-ajmy.jpg",
    style: "Murattal"
  },

  rifai: {
    key: "rifai",
    name: "Hani Ar-Rifai",
    apiId: 5,
    image: "reciter-hani-ar-rifai.jpg",
    style: "Murattal"
  },

  bader: {
    key: "bader",
    name: "Bader Alturki",
    source: "mp3quran",
    mp3Name: "Bader Alturki",
    image: "reciter-bader-alturki.jpg",
    style: "Murattal"
  },

  johny: {
    key: "johny",
    name: "Abdullah Al-Johany",
    source: "mp3quran",
    mp3Name: "Abdullah Al-Johany",
    image: "reciter-abdullah-al-johany.jpg",
    style: "Murattal"
  },

  qatami: {
    key: "qatami",
    name: "Nasser Alqatami",
    source: "mp3quran",
    mp3Name: "Nasser Alqatami",
    image: "reciter-nasser-alqatami.jpg",
    style: "Murattal"
  },

  arkani: {
    key: "arkani",
    name: "Abdulwali Al-Arkani",
    source: "mp3quran",
    mp3Name: "Abdulwali Al-Arkani",
    image: "reciter-abdulwali-al-arkani.jpg",
    style: "Murattal"
  },

  balilah: {
    key: "balilah",
    name: "Bandar Balilah",
    source: "mp3quran",
    mp3Name: "Bandar Balilah",
    image: "reciter-bandar-balilah.jpg",
    style: "Murattal"
  },

  bukhatir: {
    key: "bukhatir",
    name: "Salah Bukhatir",
    source: "mp3quran",
    mp3Name: "Salah Bukhatir",
    image: "reciter-salah-bukhatir.jpg",
    style: "Murattal"
  }
};


/* =========================================================
   STORAGE
========================================================= */

function saveSelectedReciter(reciter) {
  try {
    sessionStorage.setItem(
      "iqranixSelectedReciter",
      JSON.stringify(reciter)
    );

    return true;

  } catch (error) {
    console.error(
      "IQRANIX: Could not save selected reciter:",
      error
    );

    return false;
  }
}


/* =========================================================
   IMAGE FALLBACK
   Shows initials if a portrait cannot load.
========================================================= */

function setupReciterImages() {
  const images = document.querySelectorAll(
    ".reciter-image img"
  );

  images.forEach((img) => {
    img.addEventListener("error", function () {
      const container = this.parentElement;

      if (!container || container.querySelector(".reciter-fallback")) {
        return;
      }

      const name = this.alt || "Quran Reciter";

      const initials = name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map(word => word.charAt(0))
        .join("")
        .toUpperCase();

      this.style.display = "none";

      const fallback = document.createElement("span");

      fallback.className = "reciter-fallback";
      fallback.textContent = initials;

      fallback.style.width = "100%";
      fallback.style.height = "100%";
      fallback.style.display = "flex";
      fallback.style.alignItems = "center";
      fallback.style.justifyContent = "center";
      fallback.style.borderRadius = "50%";
      fallback.style.background = "#10265d";
      fallback.style.color = "#f1d9a0";
      fallback.style.fontFamily = "Georgia, serif";
      fallback.style.fontSize = "23px";
      fallback.style.fontWeight = "bold";

      container.appendChild(fallback);
    });
  });
}


/* =========================================================
   RECITER SELECTION
========================================================= */

function setupReciterSelection() {
  const cards = document.querySelectorAll(
    ".reciter-card"
  );

  cards.forEach((card) => {
    card.addEventListener("click", function (event) {
      const reciterKey = this.dataset.reciter;

      const reciter = IQRANIX_RECITERS[reciterKey];

      if (!reciter) {
        event.preventDefault();

        console.error(
          "IQRANIX: Unknown reciter:",
          reciterKey
        );

        return;
      }

      // Confirm the selected audio source and catalogue entry match.
      const htmlSource = this.dataset.reciterSource || "quran-foundation";

      if (reciter.source === "mp3quran") {
        if (htmlSource !== "mp3quran") {
          event.preventDefault();
          console.error("IQRANIX: Reciter source mismatch:", reciterKey);
          return;
        }
      } else {
        const htmlApiId = Number(this.dataset.reciterId);
        if (htmlSource !== "quran-foundation" || htmlApiId !== reciter.apiId) {
          event.preventDefault();
          console.error("IQRANIX: Reciter ID/source mismatch:", reciterKey);
          return;
        }
      }

      // Save the selected reciter before navigating.
      saveSelectedReciter(reciter);

      // Keep the existing destination URL and explicitly navigate.
      // This makes the full card reliably tappable on mobile browsers.
      event.preventDefault();

      const destination = new URL(
        this.getAttribute("href"),
        window.location.href
      );

      destination.searchParams.set(
        "reciter",
        reciter.key
      );

      window.location.assign(destination.href);
    });
  });
}


/* =========================================================
   INITIALIZATION
========================================================= */

function initializeQuranReciters() {
  setupReciterImages();
  setupReciterSelection();

  console.log(
    "IQRANIX Quran Audio: 18 reciters loaded (12 Quran Foundation + 6 MP3Quran)."
  );
}

if (document.readyState === "loading") {
  document.addEventListener(
    "DOMContentLoaded",
    initializeQuranReciters
  );
} else {
  initializeQuranReciters();
}
