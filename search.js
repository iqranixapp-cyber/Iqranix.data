
/* =========================================================
   IQRANIX SEARCH
   Firebase JS SDK 12.17.1
   Clean white Instagram-inspired search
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


// =========================================================
// ELEMENTS
// =========================================================

const searchHeader = document.querySelector(".search-header");
const pageTitle = document.getElementById("pageTitle");
const backButton = document.getElementById("backToExplore");

const searchInput = document.getElementById("searchInput");
const clearSearch = document.getElementById("clearSearch");

const exploreSection = document.getElementById("exploreSection");
const exploreGrid = document.getElementById("exploreGrid");
const exploreLoading = document.getElementById("exploreLoading");
const exploreEmpty = document.getElementById("exploreEmpty");

const searchHomeSection = document.getElementById("searchHomeSection");
const recentSearches = document.getElementById("recentSearches");
const clearRecentSearches = document.getElementById("clearRecentSearches");
const suggestedUsers = document.getElementById("suggestedUsers");
const suggestedLoading = document.getElementById("suggestedLoading");

const searchResultsSection = document.getElementById("searchResultsSection");
const peopleResults = document.getElementById("peopleResults");
const postResults = document.getElementById("postResults");
const noSearchResults = document.getElementById("noSearchResults");

const bottomNavAvatar = document.getElementById("bottomNavAvatar");
const bottomNavDefaultIcon = document.getElementById("bottomNavDefaultIcon");


// =========================================================
// SETTINGS
// =========================================================

const EXPLORE_LIMIT = 60;
const USER_SEARCH_LIMIT = 20;
const POST_SEARCH_LIMIT = 100;
const RECENT_SEARCH_LIMIT = 8;

const RECENT_STORAGE_KEY = "iqranix_recent_searches";

let currentUser = null;
let searchTimeout = null;
let latestSearch = 0;
let searchMode = false;
let suggestedUsersLoaded = false;
let avatarRequestNumber = 0;


// =========================================================
// HELPERS
// =========================================================

function createElement(tag, className = "", text = "") {
    const element = document.createElement(tag);

    if (className) element.className = className;
    if (text) element.textContent = text;

    return element;
}


function safeUrl(value) {
    if (typeof value !== "string" || !value.trim()) {
        return "";
    }

    try {
        const url = new URL(value);

        if (
            url.protocol === "https:" ||
            url.protocol === "http:"
        ) {
            return url.href;
        }
    } catch {}

    return "";
}


function getInitials(name) {
    return String(name || "I")
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map(part => part.charAt(0).toUpperCase())
        .join("");
}


function getPostText(post) {
    return String(post.text || post.caption || "").trim();
}


function getMediaUrl(post) {
    return safeUrl(
        post.imageUrl ||
        post.thumbnailUrl ||
        post.thumbnail ||
        post.coverUrl ||
        post.videoUrl ||
        post.mediaUrl ||
        ""
    );
}


function isVideo(post) {
    const type = String(
        post.mediaType || post.type || ""
    ).toLowerCase();

    return type.includes("video") || Boolean(post.videoUrl);
}


// =========================================================
// ACCOUNT NAVIGATION ICON
// Only ONE of the avatar or default icon may be visible.
// =========================================================

function showDefaultAccountIcon() {
    bottomNavAvatar.hidden = true;
    bottomNavDefaultIcon.hidden = false;

    bottomNavAvatar.removeAttribute("src");
}


async function loadAccountAvatar(user) {
    const requestNumber = ++avatarRequestNumber;

    showDefaultAccountIcon();

    if (!user) return;

    try {
        const snapshot = await getDoc(
            doc(db, "users", user.uid)
        );

        // Ignore an old request if the signed-in user changed.
        if (requestNumber !== avatarRequestNumber) return;

        if (!auth.currentUser || auth.currentUser.uid !== user.uid) {
            return;
        }

        const data = snapshot.exists()
            ? snapshot.data()
            : {};

        const photo =
            data.avatar ||
            data.photoURL ||
            data.profilePicture ||
            user.photoURL ||
            "";

        const avatarUrl = safeUrl(photo);

        if (!avatarUrl) return;

        bottomNavAvatar.onload = () => {
            if (requestNumber !== avatarRequestNumber) return;

            bottomNavAvatar.hidden = false;
            bottomNavDefaultIcon.hidden = true;
        };

        bottomNavAvatar.onerror = () => {
            if (requestNumber !== avatarRequestNumber) return;

            showDefaultAccountIcon();
        };

        bottomNavAvatar.src = avatarUrl;

    } catch (error) {
        console.error("Account avatar error:", error);

        if (requestNumber === avatarRequestNumber) {
            showDefaultAccountIcon();
        }
    }
}


// =========================================================
// SCREEN NAVIGATION
// =========================================================

function openSearchScreen() {
    if (searchMode) return;

    searchMode = true;

    searchHeader.classList.add("searching");

    exploreSection.hidden = true;
    searchHomeSection.hidden = false;
    searchResultsSection.hidden = true;

    pageTitle.textContent = "Search";

    renderRecentSearches();

    if (!suggestedUsersLoaded) {
        loadSuggestedUsers();
    }
}


function showExploreScreen() {
    searchMode = false;

    clearTimeout(searchTimeout);
    latestSearch++;

    searchHeader.classList.remove("searching");

    exploreSection.hidden = false;
    searchHomeSection.hidden = true;
    searchResultsSection.hidden = true;

    searchInput.value = "";
    clearSearch.classList.remove("visible");

    pageTitle.textContent = "Explore";
}


function showSearchHome() {
    searchHomeSection.hidden = false;
    exploreSection.hidden = true;
    searchResultsSection.hidden = true;

    renderRecentSearches();
}


function showSearchResults() {
    searchHomeSection.hidden = true;
    exploreSection.hidden = true;
    searchResultsSection.hidden = false;
}


// =========================================================
// RECENT SEARCHES
// =========================================================

function getRecentSearches() {
    try {
        const stored = localStorage.getItem(RECENT_STORAGE_KEY);
        const searches = stored ? JSON.parse(stored) : [];

        return Array.isArray(searches)
            ? searches.filter(item => typeof item === "string")
            : [];

    } catch {
        return [];
    }
}


function saveRecentSearch(term) {
    const value = term.trim();

    if (!value) return;

    let searches = getRecentSearches();

    searches = searches.filter(
        item => item.toLowerCase() !== value.toLowerCase()
    );

    searches.unshift(value);

    searches = searches.slice(0, RECENT_SEARCH_LIMIT);

    try {
        localStorage.setItem(
            RECENT_STORAGE_KEY,
            JSON.stringify(searches)
        );
    } catch (error) {
        console.error("Recent search storage error:", error);
    }

    renderRecentSearches();
}


function renderRecentSearches() {
    recentSearches.replaceChildren();

    const searches = getRecentSearches();

    clearRecentSearches.hidden = searches.length === 0;

    if (searches.length === 0) {
        recentSearches.appendChild(
            createElement(
                "p",
                "no-recent",
                "Your recent searches will appear here."
            )
        );

        return;
    }

    searches.forEach(term => {
        const row = createElement("div", "recent-search-item");

        const icon = createElement("div", "recent-search-icon");

        icon.innerHTML = `
            <svg viewBox="0 0 24 24">
                <circle cx="11" cy="11" r="7"></circle>
                <path d="m16 16 5 5"></path>
            </svg>
        `;

        const text = createElement(
            "span",
            "recent-search-text",
            term
        );

        text.addEventListener("click", () => {
            searchInput.value = term;
            clearSearch.classList.add("visible");
            performSearch(term);
        });

        const remove = createElement(
            "button",
            "remove-recent",
            "×"
        );

        remove.type = "button";
        remove.setAttribute("aria-label", "Remove recent search");

        remove.addEventListener("click", () => {
            const updated = getRecentSearches().filter(
                item => item !== term
            );

            try {
                localStorage.setItem(
                    RECENT_STORAGE_KEY,
                    JSON.stringify(updated)
                );
            } catch {}

            renderRecentSearches();
        });

        row.append(icon, text, remove);
        recentSearches.appendChild(row);
    });
}


clearRecentSearches.addEventListener("click", () => {
    try {
        localStorage.removeItem(RECENT_STORAGE_KEY);
    } catch {}

    renderRecentSearches();
});


// =========================================================
// USER AVATARS
// =========================================================

function createUserFallback(name) {
    const avatar = createElement(
        "div",
        "person-result-avatar",
        getInitials(name)
    );

    avatar.style.display = "flex";
    avatar.style.alignItems = "center";
    avatar.style.justifyContent = "center";
    avatar.style.fontWeight = "700";
    avatar.style.color = "#16a36a";

    return avatar;
}


function createUserAvatar(user, name) {
    const avatarUrl = safeUrl(
        user.avatar ||
        user.photoURL ||
        user.profilePicture ||
        ""
    );

    if (!avatarUrl) {
        return createUserFallback(name);
    }

    const image = document.createElement("img");

    image.src = avatarUrl;
    image.alt = "";
    image.loading = "lazy";
    image.className = "person-result-avatar";

    image.onerror = () => {
        image.replaceWith(createUserFallback(name));
    };

    return image;
}


// =========================================================
// USER RESULT
// =========================================================

function createUserResult(user) {
    const username = String(user.username || "user");

    const name =
        user.displayName ||
        user.name ||
        username;

    const row = createElement("div", "person-result");

    const avatar = createUserAvatar(user, name);

    const info = createElement("div", "person-result-info");

    info.appendChild(
        createElement("h3", "", name)
    );

    info.appendChild(
        createElement("p", "", "@" + username)
    );

    row.append(avatar, info);

    return row;
}


// =========================================================
// SUGGESTED USERS
// =========================================================

async function loadSuggestedUsers() {
    suggestedUsers.replaceChildren();
    suggestedLoading.hidden = false;

    try {
        const usersQuery = query(
            collection(db, "users"),
            orderBy("username"),
            limit(12)
        );

        const snapshot = await getDocs(usersQuery);

        const users = snapshot.docs
            .map(item => ({
                id: item.id,
                ...item.data()
            }))
            .filter(user => user.id !== currentUser?.uid)
            .slice(0, 8);

        suggestedLoading.hidden = true;

        if (users.length === 0) {
            suggestedUsers.appendChild(
                createElement(
                    "p",
                    "no-recent",
                    "No suggested accounts available yet."
                )
            );

            suggestedUsersLoaded = true;
            return;
        }

        users.forEach(user => {
            suggestedUsers.appendChild(
                createUserResult(user)
            );
        });

        suggestedUsersLoaded = true;

    } catch (error) {
        console.error("Suggested users error:", error);

        suggestedLoading.hidden = true;

        suggestedUsers.appendChild(
            createElement(
                "p",
                "no-recent",
                "Unable to load suggestions."
            )
        );
    }
}


// =========================================================
// POST TILE
// =========================================================

function addTextPlaceholder(tile, post) {
    const placeholder = createElement(
        "div",
        "text-post-placeholder"
    );

    placeholder.appendChild(
        createElement(
            "p",
            "",
            getPostText(post) || "IQRANIX Community"
        )
    );

    tile.appendChild(placeholder);
}


function createPostTile(post) {
    const tile = createElement("div", "explore-post");

    const mediaUrl = getMediaUrl(post);

    if (mediaUrl && isVideo(post)) {
        const video = document.createElement("video");

        video.src = mediaUrl;
        video.muted = true;
        video.playsInline = true;
        video.preload = "metadata";

        const poster = safeUrl(
            post.thumbnailUrl ||
            post.thumbnail ||
            post.coverUrl ||
            ""
        );

        if (poster) video.poster = poster;

        tile.appendChild(video);

        const icon = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "svg"
        );

        icon.setAttribute("viewBox", "0 0 24 24");
        icon.setAttribute("class", "explore-post-video-icon");

        const path = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "path"
        );

        path.setAttribute("d", "M8 5v14l11-7z");

        icon.appendChild(path);
        tile.appendChild(icon);

    } else if (mediaUrl) {
        const image = document.createElement("img");

        image.src = mediaUrl;
        image.alt = "Community post";
        image.loading = "lazy";

        image.onerror = () => {
            image.remove();

            if (!tile.querySelector(".text-post-placeholder")) {
                addTextPlaceholder(tile, post);
            }
        };

        tile.appendChild(image);

    } else {
        addTextPlaceholder(tile, post);
    }

    const overlay = createElement("div", "explore-post-overlay");
    const caption = getPostText(post);

    if (caption) {
        overlay.appendChild(
            createElement(
                "span",
                "",
                caption.length > 65
                    ? caption.slice(0, 65) + "..."
                    : caption
            )
        );
    }

    tile.appendChild(overlay);

    return tile;
}


// =========================================================
// EXPLORE POSTS
// =========================================================

async function loadExplorePosts() {
    exploreLoading.hidden = false;
    exploreEmpty.hidden = true;

    exploreGrid.replaceChildren();

    try {
        const postsQuery = query(
            collection(db, "posts"),
            orderBy("createdAt", "desc"),
            limit(EXPLORE_LIMIT)
        );

        const snapshot = await getDocs(postsQuery);

        exploreLoading.hidden = true;

        if (snapshot.empty) {
            exploreEmpty.hidden = false;
            return;
        }

        snapshot.forEach(postDoc => {
            exploreGrid.appendChild(
                createPostTile(postDoc.data())
            );
        });

    } catch (error) {
        console.error("Explore loading error:", error);

        exploreLoading.hidden = true;
        exploreEmpty.hidden = false;

        const message = exploreEmpty.querySelector("p");

        if (message) {
            message.textContent =
                "Unable to load posts. Please try again later.";
        }
    }
}


// =========================================================
// SEARCH USERS
// =========================================================

async function searchUsers(term) {
    const normalized = term
        .trim()
        .toLowerCase()
        .replace(/^@/, "");

    if (!normalized) return [];

    try {
        const usersQuery = query(
            collection(db, "users"),
            orderBy("username"),
            startAt(normalized),
            endAt(normalized + "\uf8ff"),
            limit(USER_SEARCH_LIMIT)
        );

        const snapshot = await getDocs(usersQuery);

        return snapshot.docs
            .map(item => ({
                id: item.id,
                ...item.data()
            }))
            .filter(user => user.id !== currentUser?.uid);

    } catch (error) {
        console.error("User search error:", error);
        return [];
    }
}


// =========================================================
// SEARCH POSTS
// =========================================================

async function searchPosts(term) {
    try {
        const postsQuery = query(
            collection(db, "posts"),
            orderBy("createdAt", "desc"),
            limit(POST_SEARCH_LIMIT)
        );

        const snapshot = await getDocs(postsQuery);

        const normalized = term.toLowerCase();

        return snapshot.docs
            .map(item => ({
                id: item.id,
                ...item.data()
            }))
            .filter(post => {
                const caption = getPostText(post).toLowerCase();

                const username = String(
                    post.username || ""
                ).toLowerCase();

                const author = String(
                    post.authorName || ""
                ).toLowerCase();

                return (
                    caption.includes(normalized) ||
                    username.includes(normalized) ||
                    author.includes(normalized)
                );
            });

    } catch (error) {
        console.error("Post search error:", error);
        return [];
    }
}


// =========================================================
// DISPLAY RESULTS
// =========================================================

function renderSearchResults(users, posts) {
    peopleResults.replaceChildren();
    postResults.replaceChildren();

    users.forEach(user => {
        peopleResults.appendChild(
            createUserResult(user)
        );
    });

    posts.forEach(post => {
        postResults.appendChild(
            createPostTile(post)
        );
    });

    noSearchResults.hidden = (
        users.length > 0 || posts.length > 0
    );
}


// =========================================================
// PERFORM SEARCH
// =========================================================

async function performSearch(term) {
    const value = term.trim();

    if (!value) {
        showSearchHome();
        return;
    }

    const searchNumber = ++latestSearch;

    showSearchResults();

    peopleResults.replaceChildren();
    postResults.replaceChildren();
    noSearchResults.hidden = true;

    peopleResults.appendChild(
        createElement(
            "div",
            "small-loading",
            "Searching..."
        )
    );

    try {
        const [users, posts] = await Promise.all([
            searchUsers(value),
            searchPosts(value)
        ]);

        if (searchNumber !== latestSearch) return;

        renderSearchResults(users, posts);

    } catch (error) {
        console.error("Search failed:", error);

        if (searchNumber === latestSearch) {
            peopleResults.replaceChildren();
            postResults.replaceChildren();
            noSearchResults.hidden = false;
        }
    }
}


// =========================================================
// SEARCH INPUT
// =========================================================

searchInput.addEventListener("focus", () => {
    openSearchScreen();
});


searchInput.addEventListener("input", () => {
    const term = searchInput.value.trim();

    clearSearch.classList.toggle(
        "visible",
        term.length > 0
    );

    clearTimeout(searchTimeout);

    if (!term) {
        latestSearch++;
        showSearchHome();
        return;
    }

    searchTimeout = setTimeout(() => {
        performSearch(term);
    }, 400);
});


// =========================================================
// ENTER KEY
// =========================================================

searchInput.addEventListener("keydown", event => {
    if (event.key === "Enter") {
        event.preventDefault();

        const term = searchInput.value.trim();

        if (term) {
            clearTimeout(searchTimeout);
            saveRecentSearch(term);
            performSearch(term);
            searchInput.blur();
        }
    }
});


// =========================================================
// CLEAR SEARCH
// =========================================================

clearSearch.addEventListener("click", () => {
    searchInput.value = "";

    clearSearch.classList.remove("visible");

    clearTimeout(searchTimeout);
    latestSearch++;

    showSearchHome();
    searchInput.focus();
});


// =========================================================
// BACK TO EXPLORE
// =========================================================

backButton.addEventListener("click", () => {
    showExploreScreen();
    searchInput.blur();
});


// =========================================================
// AUTHENTICATION
// =========================================================

onAuthStateChanged(auth, async user => {
    currentUser = user;

    if (user) {
        await loadAccountAvatar(user);
    } else {
        avatarRequestNumber++;
        showDefaultAccountIcon();
    }
});


// =========================================================
// INITIALIZE
// =========================================================

showExploreScreen();

loadExplorePosts();

console.log("IQRANIX Search ready.");
