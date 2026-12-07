
"use strict";

/* =========================================================
   IQRANIX KIDS — ASMA UL HUSNA
   Complete 99 Names Learning System

   FEATURES:
   - 99 Beautiful Names
   - Arabic names
   - English transliteration
   - English meanings
   - Search functionality
   - Learned / Not learned filters
   - Local progress saving
   - Automatic progress statistics
   - Search Arabic, transliteration and meaning
========================================================= */


/* =========================================================
   1. THE 99 BEAUTIFUL NAMES

   This is a commonly taught enumeration of the Names.
   English meanings are concise learning translations.
========================================================= */

const ASMA_NAMES = [

    {
        id: 1,
        arabic: "الرَّحْمَٰنُ",
        transliteration: "Ar-Rahman",
        meaning: "The Most Compassionate"
    },
    {
        id: 2,
        arabic: "الرَّحِيمُ",
        transliteration: "Ar-Raheem",
        meaning: "The Especially Merciful"
    },
    {
        id: 3,
        arabic: "الْمَلِكُ",
        transliteration: "Al-Malik",
        meaning: "The King"
    },
    {
        id: 4,
        arabic: "الْقُدُّوسُ",
        transliteration: "Al-Quddus",
        meaning: "The Most Holy"
    },
    {
        id: 5,
        arabic: "السَّلَامُ",
        transliteration: "As-Salam",
        meaning: "The Source of Peace"
    },
    {
        id: 6,
        arabic: "الْمُؤْمِنُ",
        transliteration: "Al-Mu'min",
        meaning: "The Giver of Security"
    },
    {
        id: 7,
        arabic: "الْمُهَيْمِنُ",
        transliteration: "Al-Muhaymin",
        meaning: "The Guardian"
    },
    {
        id: 8,
        arabic: "الْعَزِيزُ",
        transliteration: "Al-Aziz",
        meaning: "The Almighty"
    },
    {
        id: 9,
        arabic: "الْجَبَّارُ",
        transliteration: "Al-Jabbar",
        meaning: "The Compeller"
    },
    {
        id: 10,
        arabic: "الْمُتَكَبِّرُ",
        transliteration: "Al-Mutakabbir",
        meaning: "The Supremely Great"
    },

    {
        id: 11,
        arabic: "الْخَالِقُ",
        transliteration: "Al-Khaliq",
        meaning: "The Creator"
    },
    {
        id: 12,
        arabic: "الْبَارِئُ",
        transliteration: "Al-Bari",
        meaning: "The Originator"
    },
    {
        id: 13,
        arabic: "الْمُصَوِّرُ",
        transliteration: "Al-Musawwir",
        meaning: "The Fashioner"
    },
    {
        id: 14,
        arabic: "الْغَفَّارُ",
        transliteration: "Al-Ghaffar",
        meaning: "The Constant Forgiver"
    },
    {
        id: 15,
        arabic: "الْقَهَّارُ",
        transliteration: "Al-Qahhar",
        meaning: "The All-Prevailing"
    },
    {
        id: 16,
        arabic: "الْوَهَّابُ",
        transliteration: "Al-Wahhab",
        meaning: "The Bestower"
    },
    {
        id: 17,
        arabic: "الرَّزَّاقُ",
        transliteration: "Ar-Razzaq",
        meaning: "The Provider"
    },
    {
        id: 18,
        arabic: "الْفَتَّاحُ",
        transliteration: "Al-Fattah",
        meaning: "The Opener"
    },
    {
        id: 19,
        arabic: "الْعَلِيمُ",
        transliteration: "Al-Alim",
        meaning: "The All-Knowing"
    },
    {
        id: 20,
        arabic: "الْقَابِضُ",
        transliteration: "Al-Qabid",
        meaning: "The Withholder"
    },

    {
        id: 21,
        arabic: "الْبَاسِطُ",
        transliteration: "Al-Basit",
        meaning: "The Expander"
    },
    {
        id: 22,
        arabic: "الْخَافِضُ",
        transliteration: "Al-Khafid",
        meaning: "The One Who Lowers"
    },
    {
        id: 23,
        arabic: "الرَّافِعُ",
        transliteration: "Ar-Rafi",
        meaning: "The One Who Raises"
    },
    {
        id: 24,
        arabic: "الْمُعِزُّ",
        transliteration: "Al-Mu'izz",
        meaning: "The Giver of Honour"
    },
    {
        id: 25,
        arabic: "الْمُذِلُّ",
        transliteration: "Al-Mudhill",
        meaning: "The One Who Humbles"
    },
    {
        id: 26,
        arabic: "السَّمِيعُ",
        transliteration: "As-Sami",
        meaning: "The All-Hearing"
    },
    {
        id: 27,
        arabic: "الْبَصِيرُ",
        transliteration: "Al-Basir",
        meaning: "The All-Seeing"
    },
    {
        id: 28,
        arabic: "الْحَكَمُ",
        transliteration: "Al-Hakam",
        meaning: "The Judge"
    },
    {
        id: 29,
        arabic: "الْعَدْلُ",
        transliteration: "Al-Adl",
        meaning: "The Utterly Just"
    },
    {
        id: 30,
        arabic: "اللَّطِيفُ",
        transliteration: "Al-Latif",
        meaning: "The Most Subtle and Kind"
    },

    {
        id: 31,
        arabic: "الْخَبِيرُ",
        transliteration: "Al-Khabir",
        meaning: "The All-Aware"
    },
    {
        id: 32,
        arabic: "الْحَلِيمُ",
        transliteration: "Al-Halim",
        meaning: "The Forbearing"
    },
    {
        id: 33,
        arabic: "الْعَظِيمُ",
        transliteration: "Al-Azim",
        meaning: "The Magnificent"
    },
    {
        id: 34,
        arabic: "الْغَفُورُ",
        transliteration: "Al-Ghafur",
        meaning: "The All-Forgiving"
    },
    {
        id: 35,
        arabic: "الشَّكُورُ",
        transliteration: "Ash-Shakur",
        meaning: "The Most Appreciative"
    },
    {
        id: 36,
        arabic: "الْعَلِيُّ",
        transliteration: "Al-Ali",
        meaning: "The Most High"
    },
    {
        id: 37,
        arabic: "الْكَبِيرُ",
        transliteration: "Al-Kabir",
        meaning: "The Most Great"
    },
    {
        id: 38,
        arabic: "الْحَفِيظُ",
        transliteration: "Al-Hafiz",
        meaning: "The Preserver"
    },
    {
        id: 39,
        arabic: "الْمُقِيتُ",
        transliteration: "Al-Muqit",
        meaning: "The Sustainer"
    },
    {
        id: 40,
        arabic: "الْحَسِيبُ",
        transliteration: "Al-Hasib",
        meaning: "The Reckoner"
    },

    {
        id: 41,
        arabic: "الْجَلِيلُ",
        transliteration: "Al-Jalil",
        meaning: "The Majestic"
    },
    {
        id: 42,
        arabic: "الْكَرِيمُ",
        transliteration: "Al-Karim",
        meaning: "The Most Generous"
    },
    {
        id: 43,
        arabic: "الرَّقِيبُ",
        transliteration: "Ar-Raqib",
        meaning: "The Watchful"
    },
    {
        id: 44,
        arabic: "الْمُجِيبُ",
        transliteration: "Al-Mujib",
        meaning: "The Responsive"
    },
    {
        id: 45,
        arabic: "الْوَاسِعُ",
        transliteration: "Al-Wasi",
        meaning: "The All-Encompassing"
    },
    {
        id: 46,
        arabic: "الْحَكِيمُ",
        transliteration: "Al-Hakim",
        meaning: "The All-Wise"
    },
    {
        id: 47,
        arabic: "الْوَدُودُ",
        transliteration: "Al-Wadud",
        meaning: "The Most Loving"
    },
    {
        id: 48,
        arabic: "الْمَجِيدُ",
        transliteration: "Al-Majid",
        meaning: "The Most Glorious"
    },
    {
        id: 49,
        arabic: "الْبَاعِثُ",
        transliteration: "Al-Ba'ith",
        meaning: "The Resurrector"
    },
    {
        id: 50,
        arabic: "الشَّهِيدُ",
        transliteration: "Ash-Shahid",
        meaning: "The All-Witnessing"
    },

    {
        id: 51,
        arabic: "الْحَقُّ",
        transliteration: "Al-Haqq",
        meaning: "The Absolute Truth"
    },
    {
        id: 52,
        arabic: "الْوَكِيلُ",
        transliteration: "Al-Wakil",
        meaning: "The Trustee"
    },
    {
        id: 53,
        arabic: "الْقَوِيُّ",
        transliteration: "Al-Qawiyy",
        meaning: "The All-Strong"
    },
    {
        id: 54,
        arabic: "الْمَتِينُ",
        transliteration: "Al-Matin",
        meaning: "The Firm"
    },
    {
        id: 55,
        arabic: "الْوَلِيُّ",
        transliteration: "Al-Waliyy",
        meaning: "The Protecting Friend"
    },
    {
        id: 56,
        arabic: "الْحَمِيدُ",
        transliteration: "Al-Hamid",
        meaning: "The Praiseworthy"
    },
    {
        id: 57,
        arabic: "الْمُحْصِي",
        transliteration: "Al-Muhsi",
        meaning: "The One Who Counts All"
    },
    {
        id: 58,
        arabic: "الْمُبْدِئُ",
        transliteration: "Al-Mubdi",
        meaning: "The Originator"
    },
    {
        id: 59,
        arabic: "الْمُعِيدُ",
        transliteration: "Al-Mu'id",
        meaning: "The Restorer"
    },
    {
        id: 60,
        arabic: "الْمُحْيِي",
        transliteration: "Al-Muhyi",
        meaning: "The Giver of Life"
    },

    {
        id: 61,
        arabic: "الْمُمِيتُ",
        transliteration: "Al-Mumit",
        meaning: "The Creator of Death"
    },
    {
        id: 62,
        arabic: "الْحَيُّ",
        transliteration: "Al-Hayy",
        meaning: "The Ever-Living"
    },
    {
        id: 63,
        arabic: "الْقَيُّومُ",
        transliteration: "Al-Qayyum",
        meaning: "The Self-Subsisting"
    },
    {
        id: 64,
        arabic: "الْوَاجِدُ",
        transliteration: "Al-Wajid",
        meaning: "The Finder"
    },
    {
        id: 65,
        arabic: "الْمَاجِدُ",
        transliteration: "Al-Majid",
        meaning: "The Noble"
    },
    {
        id: 66,
        arabic: "الْوَاحِدُ",
        transliteration: "Al-Wahid",
        meaning: "The One"
    },
    {
        id: 67,
        arabic: "الْأَحَدُ",
        transliteration: "Al-Ahad",
        meaning: "The Unique"
    },
    {
        id: 68,
        arabic: "الصَّمَدُ",
        transliteration: "As-Samad",
        meaning: "The Eternal Refuge"
    },
    {
        id: 69,
        arabic: "الْقَادِرُ",
        transliteration: "Al-Qadir",
        meaning: "The All-Powerful"
    },
    {
        id: 70,
        arabic: "الْمُقْتَدِرُ",
        transliteration: "Al-Muqtadir",
        meaning: "The Omnipotent"
    },

    {
        id: 71,
        arabic: "الْمُقَدِّمُ",
        transliteration: "Al-Muqaddim",
        meaning: "The One Who Brings Forward"
    },
    {
        id: 72,
        arabic: "الْمُؤَخِّرُ",
        transliteration: "Al-Mu'akhkhir",
        meaning: "The One Who Delays"
    },
    {
        id: 73,
        arabic: "الْأَوَّلُ",
        transliteration: "Al-Awwal",
        meaning: "The First"
    },
    {
        id: 74,
        arabic: "الْآخِرُ",
        transliteration: "Al-Akhir",
        meaning: "The Last"
    },
    {
        id: 75,
        arabic: "الظَّاهِرُ",
        transliteration: "Az-Zahir",
        meaning: "The Manifest"
    },
    {
        id: 76,
        arabic: "الْبَاطِنُ",
        transliteration: "Al-Batin",
        meaning: "The Hidden"
    },
    {
        id: 77,
        arabic: "الْوَالِي",
        transliteration: "Al-Wali",
        meaning: "The Governor"
    },
    {
        id: 78,
        arabic: "الْمُتَعَالِي",
        transliteration: "Al-Muta'ali",
        meaning: "The Most Exalted"
    },
    {
        id: 79,
        arabic: "الْبَرُّ",
        transliteration: "Al-Barr",
        meaning: "The Source of Goodness"
    },
    {
        id: 80,
        arabic: "التَّوَّابُ",
        transliteration: "At-Tawwab",
        meaning: "The Accepter of Repentance"
    },

    {
        id: 81,
        arabic: "الْمُنْتَقِمُ",
        transliteration: "Al-Muntaqim",
        meaning: "The Avenger"
    },
    {
        id: 82,
        arabic: "الْعَفُوُّ",
        transliteration: "Al-Afuww",
        meaning: "The Pardoner"
    },
    {
        id: 83,
        arabic: "الرَّؤُوفُ",
        transliteration: "Ar-Ra'uf",
        meaning: "The Most Kind"
    },
    {
        id: 84,
        arabic: "مَالِكُ الْمُلْكِ",
        transliteration: "Malik-ul-Mulk",
        meaning: "Owner of All Sovereignty"
    },
    {
        id: 85,
        arabic: "ذُو الْجَلَالِ وَالْإِكْرَامِ",
        transliteration: "Dhul-Jalali wal-Ikram",
        meaning: "Lord of Majesty and Honour"
    },
    {
        id: 86,
        arabic: "الْمُقْسِطُ",
        transliteration: "Al-Muqsit",
        meaning: "The Just"
    },
    {
        id: 87,
        arabic: "الْجَامِعُ",
        transliteration: "Al-Jami",
        meaning: "The Gatherer"
    },
    {
        id: 88,
        arabic: "الْغَنِيُّ",
        transliteration: "Al-Ghaniyy",
        meaning: "The Self-Sufficient"
    },
    {
        id: 89,
        arabic: "الْمُغْنِي",
        transliteration: "Al-Mughni",
        meaning: "The Enricher"
    },
    {
        id: 90,
        arabic: "الْمَانِعُ",
        transliteration: "Al-Mani",
        meaning: "The Preventer"
    },

    {
        id: 91,
        arabic: "الضَّارُّ",
        transliteration: "Ad-Darr",
        meaning: "The One Who Allows Adversity"
    },
    {
        id: 92,
        arabic: "النَّافِعُ",
        transliteration: "An-Nafi",
        meaning: "The Giver of Benefit"
    },
    {
        id: 93,
        arabic: "النُّورُ",
        transliteration: "An-Nur",
        meaning: "The Light"
    },
    {
        id: 94,
        arabic: "الْهَادِي",
        transliteration: "Al-Hadi",
        meaning: "The Guide"
    },
    {
        id: 95,
        arabic: "الْبَدِيعُ",
        transliteration: "Al-Badi",
        meaning: "The Incomparable Originator"
    },
    {
        id: 96,
        arabic: "الْبَاقِي",
        transliteration: "Al-Baqi",
        meaning: "The Everlasting"
    },
    {
        id: 97,
        arabic: "الْوَارِثُ",
        transliteration: "Al-Warith",
        meaning: "The Inheritor"
    },
    {
        id: 98,
        arabic: "الرَّشِيدُ",
        transliteration: "Ar-Rashid",
        meaning: "The Guide to the Right Way"
    },
    {
        id: 99,
        arabic: "الصَّبُورُ",
        transliteration: "As-Sabur",
        meaning: "The Most Patient"
    }

];


/* =========================================================
   2. SETTINGS
========================================================= */

const ASMA_STORAGE_KEY = "iqranixKidsAsmaProgressV1";

let learnedNames = new Set();
let activeFilter = "all";
let searchQuery = "";


/* =========================================================
   3. ELEMENT REFERENCES
========================================================= */

const namesGrid = document.getElementById("namesGrid");

const nameSearch = document.getElementById("nameSearch");

const clearSearch = document.getElementById("clearSearch");

const emptyState = document.getElementById("emptyState");

const heroProgressText =
    document.getElementById("heroProgressText");

const heroProgressBar =
    document.getElementById("heroProgressBar");

const totalNames =
    document.getElementById("totalNames");

const learnedCount =
    document.getElementById("learnedCount");

const remainingCount =
    document.getElementById("remainingCount");

const filterButtons =
    document.querySelectorAll(".filter-button");


/* =========================================================
   4. LOAD SAVED PROGRESS
========================================================= */

function loadAsmaProgress() {

    try {

        const savedData =
            localStorage.getItem(ASMA_STORAGE_KEY);

        if (!savedData) {
            learnedNames = new Set();
            return;
        }

        const parsedData = JSON.parse(savedData);

        if (!Array.isArray(parsedData)) {
            learnedNames = new Set();
            return;
        }

        const validIds = parsedData.filter(id =>
            Number.isInteger(id) &&
            id >= 1 &&
            id <= 99
        );

        learnedNames = new Set(validIds);

    } catch (error) {

        console.error(
            "Could not load Asma ul Husna progress:",
            error
        );

        learnedNames = new Set();

    }

}


/* =========================================================
   5. SAVE PROGRESS
========================================================= */

function saveAsmaProgress() {

    try {

        const savedData =
            JSON.stringify([...learnedNames]);

        localStorage.setItem(
            ASMA_STORAGE_KEY,
            savedData
        );

    } catch (error) {

        console.error(
            "Could not save Asma ul Husna progress:",
            error
        );

    }

}


/* =========================================================
   6. SEARCH NORMALISATION

   Supports:
   - Uppercase / lowercase English
   - Accented transliterations
   - Arabic vowel marks
   - Arabic letter search
========================================================= */

function normalizeSearch(value) {

    return String(value || "")

        .toLowerCase()

        .normalize("NFD")

        .replace(/[\u0300-\u036f]/g, "")

        .replace(/[\u064B-\u065F\u0670\u0640]/g, "")

        .replace(/\s+/g, " ")

        .trim();

}


/* =========================================================
   7. FILTER THE NAMES
========================================================= */

function getFilteredNames() {

    return ASMA_NAMES.filter(name => {

        const isLearned =
            learnedNames.has(name.id);

        if (
            activeFilter === "learned" &&
            !isLearned
        ) {
            return false;
        }

        if (
            activeFilter === "not-learned" &&
            isLearned
        ) {
            return false;
        }

        if (!searchQuery) {
            return true;
        }

        const searchableText = normalizeSearch(

            name.arabic + " " +
            name.transliteration + " " +
            name.meaning + " " +
            String(name.id)

        );

        return searchableText.includes(searchQuery);

    });

}


/* =========================================================
   8. CREATE NAME CARD
========================================================= */

function createNameCard(name) {

    const isLearned =
        learnedNames.has(name.id);

    const card = document.createElement("article");

    card.className =
        "name-card" + (isLearned ? " learned" : "");

    card.dataset.id = name.id;

    const top = document.createElement("div");

    top.className = "name-card-top";

    const number = document.createElement("span");

    number.className = "name-number";

    number.textContent =
        String(name.id).padStart(2, "0");

    const indicator = document.createElement("span");

    indicator.className = "learned-indicator";

    indicator.textContent =
        isLearned ? "✓" : "✧";

    indicator.setAttribute(
        "aria-label",
        isLearned ? "Learned" : "Not learned"
    );

    top.append(number, indicator);


    const arabic = document.createElement("div");

    arabic.className = "name-arabic";

    arabic.textContent = name.arabic;

    arabic.setAttribute("lang", "ar");

    arabic.setAttribute("dir", "rtl");


    const transliteration = document.createElement("div");

    transliteration.className = "name-transliteration";

    transliteration.textContent =
        name.transliteration;


    const meaning = document.createElement("div");

    meaning.className = "name-meaning";

    meaning.textContent = name.meaning;


    const action = document.createElement("button");

    action.type = "button";

    action.className = "name-card-action";

    action.dataset.action = "toggle-learned";

    action.dataset.id = name.id;

    action.setAttribute(
        "aria-pressed",
        String(isLearned)
    );

    action.textContent =
        isLearned ? "✓ Learned" : "Mark as Learned";


    card.append(
        top,
        arabic,
        transliteration,
        meaning,
        action
    );

    return card;

}


/* =========================================================
   9. RENDER THE NAMES
========================================================= */

function renderNames() {

    if (!namesGrid) return;

    const filteredNames =
        getFilteredNames();

    const fragment =
        document.createDocumentFragment();

    filteredNames.forEach(name => {

        fragment.appendChild(
            createNameCard(name)
        );

    });

    namesGrid.replaceChildren(fragment);

    if (emptyState) {

        emptyState.hidden =
            filteredNames.length !== 0;

    }

}


/* =========================================================
   10. UPDATE PROGRESS STATISTICS
========================================================= */

function updateProgress() {

    const total = ASMA_NAMES.length;

    const learned = learnedNames.size;

    const remaining = total - learned;

    const percentage =
        total > 0
            ? (learned / total) * 100
            : 0;


    if (totalNames) {
        totalNames.textContent = total;
    }

    if (learnedCount) {
        learnedCount.textContent = learned;
    }

    if (remainingCount) {
        remainingCount.textContent = remaining;
    }

    if (heroProgressText) {

        heroProgressText.textContent =
            learned + " / " + total + " learned";

    }

    if (heroProgressBar) {

        heroProgressBar.style.width =
            percentage + "%";

        heroProgressBar.setAttribute(
            "aria-valuenow",
            String(Math.round(percentage))
        );

        heroProgressBar.setAttribute(
            "aria-valuemin",
            "0"
        );

        heroProgressBar.setAttribute(
            "aria-valuemax",
            "100"
        );

        heroProgressBar.setAttribute(
            "role",
            "progressbar"
        );

    }

}


/* =========================================================
   11. TOGGLE LEARNED STATUS
========================================================= */

function toggleLearned(id) {

    const numericId = Number(id);

    if (
        !Number.isInteger(numericId) ||
        numericId < 1 ||
        numericId > 99
    ) {
        return;
    }

    if (learnedNames.has(numericId)) {

        learnedNames.delete(numericId);

    } else {

        learnedNames.add(numericId);

    }

    saveAsmaProgress();

    updateProgress();

    renderNames();

}


/* =========================================================
   12. NAME CARD CLICK HANDLER
========================================================= */

if (namesGrid) {

    namesGrid.addEventListener("click", event => {

        const button =
            event.target.closest(
                '[data-action="toggle-learned"]'
            );

        if (!button || !namesGrid.contains(button)) {
            return;
        }

        toggleLearned(button.dataset.id);

    });

}


/* =========================================================
   13. SEARCH FUNCTIONALITY
========================================================= */

if (nameSearch) {

    nameSearch.addEventListener("input", () => {

        searchQuery = normalizeSearch(
            nameSearch.value
        );

        if (clearSearch) {

            clearSearch.style.display =
                nameSearch.value ? "grid" : "none";

        }

        renderNames();

    });

}


/* =========================================================
   14. CLEAR SEARCH
========================================================= */

if (clearSearch) {

    clearSearch.addEventListener("click", () => {

        if (nameSearch) {

            nameSearch.value = "";

            searchQuery = "";

            nameSearch.focus();

        }

        clearSearch.style.display = "none";

        renderNames();

    });

}


/* =========================================================
   15. FILTER BUTTONS
========================================================= */

filterButtons.forEach(button => {

    button.addEventListener("click", () => {

        const selectedFilter =
            button.dataset.filter;

        if (
            ![
                "all",
                "learned",
                "not-learned"
            ].includes(selectedFilter)
        ) {
            return;
        }

        activeFilter = selectedFilter;

        filterButtons.forEach(filterButton => {

            filterButton.classList.toggle(
                "active",
                filterButton === button
            );

            filterButton.setAttribute(
                "aria-pressed",
                String(filterButton === button)
            );

        });

        renderNames();

    });

});


/* =========================================================
   16. INITIALISE PAGE
========================================================= */

function initialiseAsmaPage() {

    if (!namesGrid) {

        console.error(
            "IQRANIX Asma: namesGrid element was not found."
        );

        return;

    }

    loadAsmaProgress();

    if (totalNames) {
        totalNames.textContent = ASMA_NAMES.length;
    }

    if (clearSearch) {
        clearSearch.style.display = "none";
    }

    filterButtons.forEach(button => {

        button.setAttribute(
            "aria-pressed",
            String(button.dataset.filter === "all")
        );

    });

    updateProgress();

    renderNames();

    console.log(
        "IQRANIX Asma ul Husna loaded successfully."
    );

    console.log(
        "Total Names:",
        ASMA_NAMES.length
    );

}


/* =========================================================
   17. START
========================================================= */

if (document.readyState === "loading") {

    document.addEventListener(
        "DOMContentLoaded",
        initialiseAsmaPage,
        { once: true }
    );

} else {

    initialiseAsmaPage();

}
