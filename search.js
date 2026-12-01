
/* =========================================================
   IQRANIX SEARCH
   Firebase JS SDK 12.17.1
   ========================================================= */

import { auth, db } from "./firebase-config.js";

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
   ELEMENTS
   ========================================================= */

const searchHeader = document.getElementById("searchHeader");

const searchInput = document.getElementById("searchInput");
const clearSearch = document.getElementById("clearSearch");
const backToExplore = document.getElementById("backToExplore");

const exploreSection = document.getElementById("exploreSection");
const searchHomeSection = document.getElementById("searchHomeSection");
const searchResultsSection = document.getElementById("searchResultsSection");

const exploreGrid = document.getElementById("exploreGrid");
const exploreLoading = document.getElementById("exploreLoading");
const exploreEmpty = document.getElementById("exploreEmpty");

const recentSearchesContainer =
    document.getElementById("recentSearches");

const clearRecentSearches =
    document.getElementById("clearRecentSearches");

const suggestedUsers =
    document.getElementById("suggestedUsers");

const suggestedLoading =
    document.getElementById("suggestedLoading");

const peopleResults =
    document.getElementById("peopleResults");

const postResults =
    document.getElementById("postResults");

const noSearchResults =
    document.getElementById("noSearchResults");

const navProfileImage =
    document.getElementById("navProfileImage");

const navProfileFallback =
    document.getElementById("navProfileFallback");


/* =========================================================
   VARIABLES
   ========================================================= */

let currentUser = null;
let currentUserData = {};

let allExplorePosts = [];
let allSuggestedUsers = [];

let searchTimer = null;
let searchRequestNumber = 0;

const RECENT_KEY = "iqranix_recent_searches";
const MAX_RECENT = 8;


/* =========================================================
   HELPERS
   ========================================================= */

function getText(value) {
    return typeof value === "string" ? value.trim() : "";
}


function getUserName(user) {
    return (
        getText(user.username) ||
        getText(user.displayName) ||
        getText(user.name) ||
        "IQRANIX User"
    );
}


function getDisplayName(user) {
    return (
        getText(user.displayName) ||
        getText(user.name) ||
        getText(user.username) ||
        "IQRANIX User"
    );
}


function getAvatar(user) {
    return (
        getText(user.avatar) ||
        getText(user.photoURL) ||
        getText(user.profilePicture) ||
        ""
    );
}


function getPostImage(post) {
    return (
        getText(post.imageUrl) ||
        getText(post.thumbnailUrl) ||
        getText(post.thumbnail) ||
        getText(post.coverUrl) ||
        getText(post.mediaUrl) ||
        ""
    );
}


function getPostText(post) {
    return (
        getText(post.text) ||
        getText(post.caption) ||
        ""
    );
}


function getPostMediaType(post) {
    return (
        getText(post.mediaType) ||
        getText(post.type) ||
        ""
    ).toLowerCase();
}


function makeElement(tag, className, text = "") {
    const element = document.createElement(tag);

    if (className) {
        element.className = className;
    }

    if (text) {
        element.textContent = text;
    }

    return element;
}


/* =========================================================
   PROFILE PHOTO IN BOTTOM NAVIGATION
   ========================================================= */

function showProfileFallback() {
    navProfileImage.hidden = true;
    navProfileImage.removeAttribute("src");

    navProfileFallback.hidden = false;
}


function setNavigationProfilePhoto(photoURL) {

    if (!photoURL) {
        showProfileFallback();
        return;
    }

    navProfileImage.onload = () => {
        navProfileImage.hidden = false;
        navProfileFallback.hidden = true;
    };

    navProfileImage.onerror = () => {
        showProfileFallback();
    };

    navProfileImage.src = photoURL;
}


async function loadCurrentUserProfile(user) {

    try {

        const userRef = doc(db, "users", user.uid);
        const userSnapshot = await getDoc(userRef);

        if (userSnapshot.exists()) {

            currentUserData = userSnapshot.data();

            const photoURL =
                getAvatar(currentUserData) ||
                getText(user.photoURL);

            setNavigationProfilePhoto(photoURL);

        } else {

            currentUserData = {};

            setNavigationProfilePhoto(
                getText(user.photoURL)
            );

        }

    } catch (error) {

        console.error("Profile loading error:", error);

        setNavigationProfilePhoto(
            getText(user.photoURL)
        );

    }
}


/* =========================================================
   RECENT SEARCHES
   ========================================================= */

function getRecentSearches() {

    try {

        const saved = localStorage.getItem(RECENT_KEY);

        return saved ? JSON.parse(saved) : [];

    } catch (error) {

        console.error("Recent search error:", error);

        return [];

    }
}


function saveRecentSearch(value) {

    const search = getText(value);

    if (!search) return;

    let recent = getRecentSearches();

    recent = recent.filter(
        item => item.toLowerCase() !== search.toLowerCase()
    );

    recent.unshift(search);

    recent = recent.slice(0, MAX_RECENT);

    localStorage.setItem(
        RECENT_KEY,
        JSON.stringify(recent)
    );

}


function renderRecentSearches() {

    recentSearchesContainer.innerHTML = "";

    const recent = getRecentSearches();

    if (!recent.length) {

        recentSearchesContainer.appendChild(
            makeElement(
                "p",
                "no-recent",
                "Your recent searches will appear here."
            )
        );

        return;
    }

    recent.forEach(item => {

        const row = makeElement(
            "div",
            "recent-search-item"
        );

        const icon = makeElement(
            "div",
            "recent-search-icon"
        );

        icon.innerHTML = `
            <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="9"></circle>
                <path d="M12 7v5l3 2"></path>
            </svg>
        `;

        const text = makeElement(
            "span",
            "recent-search-text",
            item
        );

        text.addEventListener("click", () => {

            searchInput.value = item;

            performSearch(item);

        });

        const remove = makeElement(
            "button",
            "remove-recent",
            "×"
        );

        remove.type = "button";
        remove.setAttribute("aria-label", "Remove search");

        remove.addEventListener("click", () => {

            const updated = getRecentSearches().filter(
                value => value !== item
            );

            localStorage.setItem(
                RECENT_KEY,
                JSON.stringify(updated)
            );

            renderRecentSearches();

        });

        row.append(icon, text, remove);

        recentSearchesContainer.appendChild(row);

    });

}


/* =========================================================
   EXPLORE POSTS
   ========================================================= */

async function loadExplorePosts() {

    exploreLoading.hidden = false;
    exploreEmpty.hidden = true;

    try {

        const postsQuery = query(
            collection(db, "posts"),
            orderBy("createdAt", "desc"),
            limit(60)
        );

        const snapshot = await getDocs(postsQuery);

        allExplorePosts = snapshot.docs.map(document => ({
            id: document.id,
            ...document.data()
        }));

        renderPostGrid(allExplorePosts, exploreGrid);

        exploreLoading.hidden = true;

        exploreEmpty.hidden = allExplorePosts.length > 0;

    } catch (error) {

        console.error("Explore loading error:", error);

        exploreLoading.hidden = true;

        exploreEmpty.hidden = false;

        exploreEmpty.querySelector("h3").textContent =
            "Unable to load posts";

        exploreEmpty.querySelector("p").textContent =
            "Please check your connection and try again.";

    }

}


/* =========================================================
   RENDER POSTS
   ========================================================= */

function renderPostGrid(posts, container) {

    container.innerHTML = "";

    posts.forEach(post => {

        const tile = makeElement(
            "div",
            "explore-post"
        );

        const mediaURL = getPostImage(post);

        const mediaType = getPostMediaType(post);

        if (
            mediaURL &&
            (
                mediaType.includes("video") ||
                mediaType === "reel"
            )
        ) {

            const video = document.createElement("video");

            video.src = mediaURL;

            video.muted = true;
            video.playsInline = true;
            video.preload = "metadata";

            video.controls = false;

            tile.appendChild(video);

            const videoIcon = document.createElementNS(
                "http://www.w3.org/2000/svg",
                "svg"
            );

            videoIcon.setAttribute("viewBox", "0 0 24 24");
            videoIcon.setAttribute("class", "explore-post-video-icon");

            videoIcon.innerHTML = `
                <path d="M8 5v14l11-7z"></path>
            `;

            tile.appendChild(videoIcon);

        } else if (mediaURL) {

            const image = document.createElement("img");

            image.src = mediaURL;
            image.alt = "Community post";

            image.loading = "lazy";

            image.onerror = () => {
                image.remove();
            };

            tile.appendChild(image);

        } else {

            const placeholder = makeElement(
                "div",
                "text-post-placeholder"
            );

            const paragraph = makeElement(
                "p",
                "",
                getPostText(post).slice(0, 100) ||
                "IQRANIX Community"
            );

            placeholder.appendChild(paragraph);

            tile.appendChild(placeholder);

        }

        container.appendChild(tile);

    });

}


/* =========================================================
   SUGGESTED USERS
   ========================================================= */

async function loadSuggestedUsers() {

    suggestedLoading.hidden = false;

    try {

        const usersQuery = query(
            collection(db, "users"),
            limit(30)
        );

        const snapshot = await getDocs(usersQuery);

        allSuggestedUsers = snapshot.docs
            .map(document => ({
                uid: document.id,
                ...document.data()
            }))
            .filter(user => user.uid !== currentUser.uid)
            .slice(0, 15);

        renderPeople(
            allSuggestedUsers,
            suggestedUsers
        );

        suggestedLoading.hidden = true;

    } catch (error) {

        console.error("Suggested users error:", error);

        suggestedLoading.hidden = true;

    }

}


/* =========================================================
   RENDER PEOPLE
   ========================================================= */

function renderPeople(users, container) {

    container.innerHTML = "";

    users.forEach(user => {

        const row = makeElement(
            "a",
            "person-result"
        );

        row.href =
            "profile.html?uid=" +
            encodeURIComponent(user.uid);

        const avatar = document.createElement("img");

        avatar.className = "person-result-avatar";

        avatar.src =
            getAvatar(user) ||
            "data:image/svg+xml," +
            encodeURIComponent(`
                <svg xmlns="http://www.w3.org/2000/svg"
                     viewBox="0 0 100 100">
                    <rect width="100" height="100" fill="#edf3ef"/>
                    <circle cx="50" cy="37" r="19" fill="#a8b9ae"/>
                    <path d="M15 100c2-26 16-38 35-38s33 12 35 38"
                          fill="#a8b9ae"/>
                </svg>
            `);

        avatar.alt = "Profile picture";

        avatar.onerror = () => {
            avatar.src =
                "data:image/svg+xml," +
                encodeURIComponent(`
                    <svg xmlns="http://www.w3.org/2000/svg"
                         viewBox="0 0 100 100">
                        <rect width="100" height="100" fill="#edf3ef"/>
                        <circle cx="50" cy="37" r="19" fill="#a8b9ae"/>
                        <path d="M15 100c2-26 16-38 35-38s33 12 35 38"
                              fill="#a8b9ae"/>
                    </svg>
                `);
        };

        const info = makeElement(
            "div",
            "person-result-info"
        );

        const name = makeElement(
            "h3",
            "",
            getDisplayName(user)
        );

        const username = makeElement(
            "p",
            "",
            "@" + getUserName(user)
        );

        info.append(name, username);

        row.append(avatar, info);

        row.addEventListener("click", () => {
            saveRecentSearch(getUserName(user));
        });

        container.appendChild(row);

    });

}


/* =========================================================
   SEARCH USERS
   ========================================================= */

async function searchUsers(searchTerm) {

    if (!searchTerm) return [];

    try {

        const normalized = searchTerm.toLowerCase();

        const usersQuery = query(
            collection(db, "users"),
            orderBy("username"),
            startAt(normalized),
            endAt(normalized + "\uf8ff"),
            limit(30)
        );

        const snapshot = await getDocs(usersQuery);

        return snapshot.docs
            .map(document => ({
                uid: document.id,
                ...document.data()
            }))
            .filter(user => user.uid !== currentUser.uid);

    } catch (error) {

        console.error("User search error:", error);

        return [];

    }

}


/* =========================================================
   SEARCH POSTS
   ========================================================= */

async function searchPosts(searchTerm) {

    const normalized = searchTerm.toLowerCase();

    try {

        const postsQuery = query(
            collection(db, "posts"),
            orderBy("createdAt", "desc"),
            limit(100)
        );

        const snapshot = await getDocs(postsQuery);

        return snapshot.docs
            .map(document => ({
                id: document.id,
                ...document.data()
            }))
            .filter(post => {

                const text = (
                    getPostText(post) +
                    " " +
                    getText(post.username) +
                    " " +
                    getText(post.authorName)
                ).toLowerCase();

                return text.includes(normalized);

            });

    } catch (error) {

        console.error("Post search error:", error);

        return [];

    }

}


/* =========================================================
   PERFORM SEARCH
   ========================================================= */

async function performSearch(value) {

    const searchTerm = getText(value);

    const requestNumber = ++searchRequestNumber;

    if (!searchTerm) {

        showSearchHome();

        return;

    }

    searchHeader.classList.add("searching");

    exploreSection.hidden = true;
    searchHomeSection.hidden = true;
    searchResultsSection.hidden = false;

    clearSearch.classList.add("visible");

    peopleResults.innerHTML = "";
    postResults.innerHTML = "";

    noSearchResults.hidden = true;

    peopleResults.appendChild(
        makeElement(
            "p",
            "small-loading",
            "Searching..."
        )
    );

    const [users, posts] = await Promise.all([
        searchUsers(searchTerm),
        searchPosts(searchTerm)
    ]);

    if (requestNumber !== searchRequestNumber) {
        return;
    }

    renderPeople(users, peopleResults);

    renderPostGrid(posts, postResults);

    const hasResults =
        users.length > 0 || posts.length > 0;

    noSearchResults.hidden = hasResults;

    if (!hasResults) {

        peopleResults.innerHTML = "";
        postResults.innerHTML = "";

    }

}


/* =========================================================
   SEARCH HOME
   ========================================================= */

function showSearchHome() {

    searchRequestNumber++;

    searchHeader.classList.add("searching");

    exploreSection.hidden = true;
    searchHomeSection.hidden = false;
    searchResultsSection.hidden = true;

    clearSearch.classList.remove("visible");

    renderRecentSearches();

}


/* =========================================================
   EXPLORE HOME
   ========================================================= */

function showExplore() {

    searchRequestNumber++;

    searchHeader.classList.remove("searching");

    exploreSection.hidden = false;
    searchHomeSection.hidden = true;
    searchResultsSection.hidden = true;

    searchInput.value = "";

    clearSearch.classList.remove("visible");

}


/* =========================================================
   EVENTS
   ========================================================= */

searchInput.addEventListener("focus", () => {

    showSearchHome();

});


searchInput.addEventListener("input", () => {

    const value = searchInput.value.trim();

    clearSearch.classList.toggle(
        "visible",
        value.length > 0
    );

    if (!value) {

        showSearchHome();

        return;

    }

    clearTimeout(searchTimer);

    searchTimer = setTimeout(() => {

        performSearch(value);

    }, 350);

});


searchInput.addEventListener("keydown", event => {

    if (event.key === "Enter") {

        event.preventDefault();

        const value = searchInput.value.trim();

        if (value) {

            saveRecentSearch(value);

            performSearch(value);

            searchInput.blur();

        }

    }

});


clearSearch.addEventListener("click", () => {

    searchInput.value = "";

    showSearchHome();

    searchInput.focus();

});


backToExplore.addEventListener("click", () => {

    showExplore();

});


clearRecentSearches.addEventListener("click", () => {

    localStorage.removeItem(RECENT_KEY);

    renderRecentSearches();

});


/* =========================================================
   FIREBASE AUTHENTICATION
   ========================================================= */

onAuthStateChanged(auth, async user => {

    if (!user) {

        window.location.replace("login.html");

        return;

    }

    currentUser = user;

    await loadCurrentUserProfile(user);

    await Promise.all([
        loadExplorePosts(),
        loadSuggestedUsers()
    ]);

});
