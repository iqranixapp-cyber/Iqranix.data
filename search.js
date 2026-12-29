/* =========================================================
   IQRANIX COMMUNITY — PEOPLE SEARCH
   Complete JavaScript
   Firebase SDK 12.17.1

   Features:
   - Username-only search
   - Case-insensitive search input
   - Suggested community members
   - Recent searches
   - Profile navigation
   - Profile picture fallbacks
   - Search loading and error states
   - Global live IQRANIX verification badges
   - No Explore posts or post searching
========================================================= */

import { auth, db } from "./firebase-config.js";

// Shared live verification system. It watches users/{uid}.verified
// and updates every identity element carrying data-iqranix-user-uid.
import "./verification.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    collection,
    doc,
    getDoc,
    getDocs,
    query,
    orderBy,
    limit,
    startAt,
    endAt
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


/* =========================================================
   LOAD SHARED VERIFICATION STYLESHEET
========================================================= */

(function loadIqranixVerificationStyles() {
    const stylesheetId = "iqranix-global-verification-css";

    if (document.getElementById(stylesheetId)) return;

    const stylesheet = document.createElement("link");
    stylesheet.id = stylesheetId;
    stylesheet.rel = "stylesheet";
    stylesheet.href = "./verification.css";

    document.head.appendChild(stylesheet);
})();


/* =========================================================
   ELEMENTS
========================================================= */

const $ = (id) => document.getElementById(id);

const searchInput = $("searchInput");
const clearSearchButton = $("clearSearch");
const backButton = $("backToExplore");

const searchHomeSection = $("searchHomeSection");
const searchResultsSection = $("searchResultsSection");

const recentSearchesContainer = $("recentSearches");
const clearRecentButton = $("clearRecentSearches");

const suggestedUsersContainer = $("suggestedUsers");
const suggestedLoading = $("suggestedLoading");

const peopleResultsContainer = $("peopleResults");
const noSearchResults = $("noSearchResults");

const exploreLoading = $("exploreLoading");
const exploreEmpty = $("exploreEmpty");


/* =========================================================
   CONFIGURATION
========================================================= */

const RECENT_SEARCH_KEY = "iqranix_recent_searches";

const MAX_RECENT_SEARCHES = 8;
const SUGGESTED_USERS_LIMIT = 15;
const SEARCH_RESULTS_LIMIT = 30;

const SEARCH_DELAY = 350;


/* =========================================================
   STATE
========================================================= */

let currentUser = null;
let currentUserData = null;

let searchTimeout = null;
let activeSearchRequest = 0;

let isSearching = false;


/* =========================================================
   GENERAL HELPERS
========================================================= */

function getUsername(userData = {}) {
    return String(userData.username || "").trim();
}


function getDisplayName(userData = {}) {
    return (
        userData.displayName ||
        userData.fullName ||
        userData.name ||
        userData.username ||
        "IQRANIX Member"
    );
}


function getProfileImage(userData = {}) {
    return (
        userData.profileImage ||
        userData.profilePicture ||
        userData.photoURL ||
        userData.avatar ||
        userData.image ||
        ""
    );
}


function getInitials(name) {
    const words = String(name || "I")
        .trim()
        .split(/\s+/)
        .filter(Boolean);

    if (!words.length) return "I";

    return words
        .slice(0, 2)
        .map(word => word.charAt(0).toUpperCase())
        .join("");
}


function normalizeUsername(value) {
    return String(value || "")
        .trim()
        .replace(/^@/, "")
        .toLowerCase();
}


function showElement(element) {
    if (element) {
        element.hidden = false;
    }
}


function hideElement(element) {
    if (element) {
        element.hidden = true;
    }
}


/* =========================================================
   EMPTY STATE
========================================================= */

function setEmptyState(title, message) {
    if (!noSearchResults) return;

    const heading = noSearchResults.querySelector("h3");
    const paragraph = noSearchResults.querySelector("p");

    if (heading) {
        heading.textContent = title;
    }

    if (paragraph) {
        paragraph.textContent = message;
    }

    showElement(noSearchResults);
}


/* =========================================================
   RECENT SEARCHES
========================================================= */

function getRecentSearches() {
    try {
        const stored = localStorage.getItem(RECENT_SEARCH_KEY);

        if (!stored) return [];

        const parsed = JSON.parse(stored);

        return Array.isArray(parsed)
            ? parsed.filter(item => typeof item === "string")
            : [];

    } catch (error) {
        console.warn("Unable to read recent searches:", error);
        return [];
    }
}


function saveRecentSearches(searches) {
    try {
        localStorage.setItem(
            RECENT_SEARCH_KEY,
            JSON.stringify(searches)
        );
    } catch (error) {
        console.warn("Unable to save recent searches:", error);
    }
}


function addRecentSearch(username) {
    const normalized = normalizeUsername(username);

    if (!normalized) return;

    let searches = getRecentSearches();

    searches = searches.filter(
        item => normalizeUsername(item) !== normalized
    );

    searches.unshift(normalized);

    searches = searches.slice(0, MAX_RECENT_SEARCHES);

    saveRecentSearches(searches);

    renderRecentSearches();
}


function removeRecentSearch(username) {
    const normalized = normalizeUsername(username);

    const searches = getRecentSearches().filter(
        item => normalizeUsername(item) !== normalized
    );

    saveRecentSearches(searches);

    renderRecentSearches();
}


function clearAllRecentSearches() {
    saveRecentSearches([]);

    renderRecentSearches();
}


function renderRecentSearches() {
    if (!recentSearchesContainer) return;

    recentSearchesContainer.replaceChildren();

    const searches = getRecentSearches();

    if (!searches.length) {
        const empty = document.createElement("div");

        empty.className = "recent-empty";
        empty.textContent = "Your recent searches will appear here.";

        recentSearchesContainer.appendChild(empty);

        return;
    }

    searches.forEach(username => {

        const item = document.createElement("div");
        item.className = "recent-search-item";

        const icon = document.createElement("div");
        icon.className = "recent-search-icon";

        const clockIcon = document.createElement("i");
        clockIcon.className = "fa-solid fa-clock-rotate-left";

        icon.appendChild(clockIcon);


        const info = document.createElement("div");
        info.className = "recent-search-info";

        const name = document.createElement("span");
        name.textContent = "@" + username;

        info.appendChild(name);


        const removeButton = document.createElement("button");

        removeButton.type = "button";
        removeButton.setAttribute(
            "aria-label",
            "Remove " + username + " from recent searches"
        );

        const removeIcon = document.createElement("i");
        removeIcon.className = "fa-solid fa-xmark";

        removeButton.appendChild(removeIcon);


        info.addEventListener("click", () => {
            runSearch(username);
        });

        icon.addEventListener("click", () => {
            runSearch(username);
        });

        removeButton.addEventListener("click", () => {
            removeRecentSearch(username);
        });


        item.appendChild(icon);
        item.appendChild(info);
        item.appendChild(removeButton);

        recentSearchesContainer.appendChild(item);

    });
}


/* =========================================================
   ACCOUNT CARD
========================================================= */

function createPersonCard(userData, uid) {

    const username = getUsername(userData);
    const displayName = getDisplayName(userData);
    const imageURL = getProfileImage(userData);

    const link = document.createElement("a");

    link.className = "person-card";
    link.href = "profile.html?uid=" + encodeURIComponent(uid);

    link.setAttribute(
        "aria-label",
        "View " + displayName + "'s profile"
    );


    /* AVATAR */

    const avatar = document.createElement("div");
    avatar.className = "person-avatar";

    avatar.textContent = getInitials(displayName);

    if (imageURL) {

        const image = document.createElement("img");

        image.src = imageURL;
        image.alt = displayName;
        image.loading = "lazy";

        image.onerror = () => {
            image.remove();
            avatar.textContent = getInitials(displayName);
        };

        avatar.textContent = "";
        avatar.appendChild(image);

    }


    /* USER INFORMATION */

    const info = document.createElement("div");
    info.className = "person-info";

    const name = document.createElement("span");
    name.className = "person-name";
    name.textContent = displayName;

    // The shared verification.js uses this UID to watch the
    // canonical users/{uid}.verified field and place the badge here.
    name.setAttribute("data-iqranix-user-uid", uid);

    const usernameElement = document.createElement("span");
    usernameElement.className = "person-username";

    usernameElement.textContent = username
        ? "@" + username
        : "IQRANIX Member";

    info.appendChild(name);
    info.appendChild(usernameElement);


    /* ARROW */

    const arrow = document.createElement("span");
    arrow.className = "person-arrow";

    const arrowIcon = document.createElement("i");
    arrowIcon.className = "fa-solid fa-chevron-right";

    arrow.appendChild(arrowIcon);


    link.appendChild(avatar);
    link.appendChild(info);
    link.appendChild(arrow);


    link.addEventListener("click", () => {
        if (username) {
            addRecentSearch(username);
        }
    });

    return link;
}


/* =========================================================
   RENDER PEOPLE
========================================================= */

function renderPeople(container, users) {

    if (!container) return;

    container.replaceChildren();

    users.forEach(user => {

        if (!user.uid) return;

        const card = createPersonCard(
            user.data,
            user.uid
        );

        container.appendChild(card);

    });
}


/* =========================================================
   LOAD CURRENT USER PROFILE
========================================================= */

async function loadCurrentUserProfile(user) {

    currentUserData = null;

    if (!user) return;

    try {

        const userRef = doc(db, "users", user.uid);

        const snapshot = await getDoc(userRef);

        if (!snapshot.exists()) return;

        currentUserData = snapshot.data();

        /*
           Shared navigation profile elements are optional.
           This page does not depend on them.
        */

        const navProfileImage = $("navProfileImage");
        const navProfileFallback = $("navProfileFallback");

        const imageURL = getProfileImage(currentUserData);

        if (navProfileImage && imageURL) {

            navProfileImage.src = imageURL;
            navProfileImage.hidden = false;

            if (navProfileFallback) {
                navProfileFallback.hidden = true;
            }

        }

    } catch (error) {

        console.error(
            "Unable to load current user profile:",
            error
        );

    }
}


/* =========================================================
   LOAD SUGGESTED ACCOUNTS
========================================================= */

async function loadSuggestedUsers() {

    if (!suggestedUsersContainer) return;

    showElement(suggestedLoading);

    suggestedUsersContainer.replaceChildren();

    try {

        const usersRef = collection(db, "publicProfiles");

        const usersQuery = query(
            usersRef,
            limit(40)
        );

        const snapshot = await getDocs(usersQuery);

        const suggestedUsers = [];

        snapshot.forEach(documentSnapshot => {

            const uid = documentSnapshot.id;
            const data = documentSnapshot.data();

            if (data.disabled === true || data.deleted === true) return;

            const username = getUsername(data);

            // Only show accounts with a username.
            if (!username) return;

            // Exclude the currently signed-in user.
            if (currentUser && uid === currentUser.uid) {
                return;
            }

            suggestedUsers.push({
                uid,
                data
            });

        });


        if (!suggestedUsers.length) {

            suggestedUsersContainer.innerHTML = `
                <div class="recent-empty">
                    No community accounts are available yet.
                </div>
            `;

            return;
        }


        const selectedUsers = suggestedUsers.slice(
            0,
            SUGGESTED_USERS_LIMIT
        );

        renderPeople(
            suggestedUsersContainer,
            selectedUsers
        );

    } catch (error) {

        console.error(
            "Unable to load suggested accounts:",
            error
        );

        suggestedUsersContainer.replaceChildren();

        const message = document.createElement("div");

        message.className = "recent-empty";
        message.textContent =
            "Unable to load suggestions. Please try again later.";

        suggestedUsersContainer.appendChild(message);

    } finally {

        hideElement(suggestedLoading);

    }

}


/* =========================================================
   SEARCH DISPLAY
========================================================= */

function showSearchHome() {

    isSearching = false;

    showElement(searchHomeSection);

    hideElement(searchResultsSection);
    hideElement(exploreLoading);
    hideElement(exploreEmpty);

    if (backButton) {
        backButton.hidden = true;
    }

    if (searchInput) {
        searchInput.value = "";
    }

    updateClearButton();

}


function showSearchResults() {

    isSearching = true;

    hideElement(searchHomeSection);

    showElement(searchResultsSection);

    hideElement(exploreLoading);
    hideElement(exploreEmpty);

    if (backButton) {
        backButton.hidden = false;
    }

    updateClearButton();

}


/* =========================================================
   CLEAR BUTTON
========================================================= */

function updateClearButton() {

    if (!clearSearchButton || !searchInput) return;

    if (searchInput.value.trim()) {

        clearSearchButton.classList.add("visible");

    } else {

        clearSearchButton.classList.remove("visible");

    }

}


/* =========================================================
   SEARCH USERS BY USERNAME
========================================================= */

async function searchUsers(searchTerm, requestNumber) {

    const normalized = normalizeUsername(searchTerm);

    if (!normalized) return;

    showSearchResults();

    if (peopleResultsContainer) {
        peopleResultsContainer.replaceChildren();
    }

    hideElement(noSearchResults);

    showElement(exploreLoading);

    try {

        /*
           Usernames are stored in lowercase when created
           by the IQRANIX username system.

           Lowercasing the input allows searches such as:
           Bilal
           BILAL
           bilal

           to match the same stored username.
        */

        const usersRef = collection(db, "publicProfiles");

        const usersQuery = query(
            usersRef,
            orderBy("usernameLower"),
            startAt(normalized),
            endAt(normalized + "\uf8ff"),
            limit(SEARCH_RESULTS_LIMIT)
        );

        const snapshot = await getDocs(usersQuery);

        // Ignore results from an older search.
        if (requestNumber !== activeSearchRequest) {
            return;
        }

        const matchingUsers = [];

        snapshot.forEach(documentSnapshot => {

            const uid = documentSnapshot.id;
            const data = documentSnapshot.data();

            if (data.disabled === true || data.deleted === true) return;

            const username = getUsername(data);

            if (!username) return;

            if (
                currentUser &&
                uid === currentUser.uid
            ) {
                return;
            }

            matchingUsers.push({
                uid,
                data
            });

        });


        hideElement(exploreLoading);

        if (!matchingUsers.length) {

            if (peopleResultsContainer) {
                peopleResultsContainer.replaceChildren();
            }

            setEmptyState(
                "No people found",
                "We couldn't find an account matching that username. Check the spelling or try another username."
            );

            return;
        }


        hideElement(noSearchResults);

        renderPeople(
            peopleResultsContainer,
            matchingUsers
        );

    } catch (error) {

        console.error(
            "Username search failed:",
            error
        );

        if (requestNumber !== activeSearchRequest) {
            return;
        }

        hideElement(exploreLoading);

        if (peopleResultsContainer) {
            peopleResultsContainer.replaceChildren();
        }

        setEmptyState(
            "Search unavailable",
            "We couldn't complete your search. Please check your connection and try again."
        );

    }

}


/* =========================================================
   RUN SEARCH
========================================================= */

function runSearch(value) {

    const normalized = normalizeUsername(value);

    clearTimeout(searchTimeout);

    if (!searchInput) return;

    searchInput.value = normalized;

    updateClearButton();

    if (!normalized) {

        activeSearchRequest++;

        showSearchHome();

        return;
    }

    const requestNumber = ++activeSearchRequest;

    searchTimeout = setTimeout(() => {

        searchUsers(
            normalized,
            requestNumber
        );

    }, SEARCH_DELAY);

}


/* =========================================================
   SEARCH INPUT EVENTS
========================================================= */

if (searchInput) {

    searchInput.addEventListener("input", event => {

        runSearch(event.target.value);

    });


    searchInput.addEventListener("keydown", event => {

        if (event.key === "Enter") {

            event.preventDefault();

            clearTimeout(searchTimeout);

            const value = normalizeUsername(
                searchInput.value
            );

            if (!value) return;

            runSearch(value);

            searchInput.blur();

        }

        if (event.key === "Escape") {

            searchInput.value = "";

            activeSearchRequest++;

            showSearchHome();

            searchInput.blur();

        }

    });

}


/* =========================================================
   CLEAR SEARCH
========================================================= */

if (clearSearchButton) {

    clearSearchButton.addEventListener("click", () => {

        clearTimeout(searchTimeout);

        activeSearchRequest++;

        showSearchHome();

        if (searchInput) {
            searchInput.focus();
        }

    });

}


/* =========================================================
   BACK BUTTON
========================================================= */

if (backButton) {

    backButton.addEventListener("click", () => {

        clearTimeout(searchTimeout);

        activeSearchRequest++;

        showSearchHome();

    });

}


/* =========================================================
   RECENT SEARCH EVENTS
========================================================= */

if (clearRecentButton) {

    clearRecentButton.addEventListener(
        "click",
        clearAllRecentSearches
    );

}


/* =========================================================
   AUTHENTICATION
========================================================= */

onAuthStateChanged(auth, async user => {

    currentUser = user || null;

    /*
       Load profile and suggested users independently.
       A profile loading problem must not block suggestions.
    */

    const profileTask = loadCurrentUserProfile(user);

    const suggestionsTask = loadSuggestedUsers();

    await Promise.allSettled([
        profileTask,
        suggestionsTask
    ]);

});


/* =========================================================
   INITIALIZE SEARCH PAGE
========================================================= */

function initializeSearchPage() {

    renderRecentSearches();

    showSearchHome();

    hideElement(exploreLoading);
    hideElement(exploreEmpty);
    hideElement(noSearchResults);

    if (suggestedLoading) {
        hideElement(suggestedLoading);
    }

    if (backButton) {
        backButton.hidden = true;
    }

}


initializeSearchPage();


/* =========================================================
   END OF IQRANIX PEOPLE SEARCH
========================================================= */
