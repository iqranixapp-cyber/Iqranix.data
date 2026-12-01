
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


// =========================================================
// ELEMENTS
// =========================================================

const searchInput = document.getElementById("searchInput");
const clearSearch = document.getElementById("clearSearch");

const exploreSection = document.getElementById("exploreSection");
const exploreGrid = document.getElementById("exploreGrid");
const exploreLoading = document.getElementById("exploreLoading");
const exploreEmpty = document.getElementById("exploreEmpty");

const searchResultsSection = document.getElementById("searchResultsSection");
const peopleResults = document.getElementById("peopleResults");
const postResults = document.getElementById("postResults");
const noSearchResults = document.getElementById("noSearchResults");

const bottomNavAvatar = document.getElementById("bottomNavAvatar");
const bottomNavDefaultIcon = document.getElementById("bottomNavDefaultIcon");


// =========================================================
// SETTINGS AND STATE
// =========================================================

const EXPLORE_LIMIT = 60;
const SEARCH_POST_LIMIT = 100;
const USER_SEARCH_LIMIT = 20;

let currentUser = null;
let searchTimeout = null;
let latestSearch = 0;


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
    if (typeof value !== "string" || !value.trim()) return "";

    try {
        const url = new URL(value);

        if (["https:", "http:"].includes(url.protocol)) {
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
        .map(part => part[0].toUpperCase())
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
    const type = String(post.mediaType || post.type || "").toLowerCase();

    return (
        type.includes("video") ||
        Boolean(post.videoUrl)
    );
}


function showExplore() {
    exploreSection.hidden = false;
    searchResultsSection.hidden = true;
}


function showResults() {
    exploreSection.hidden = true;
    searchResultsSection.hidden = false;
}


// =========================================================
// ACCOUNT AVATAR
// =========================================================

async function loadAccountAvatar(user) {
    if (!user) return;

    try {
        const userSnapshot = await getDoc(
            doc(db, "users", user.uid)
        );

        let avatar = user.photoURL || "";

        if (userSnapshot.exists()) {
            const data = userSnapshot.data();

            avatar =
                data.avatar ||
                data.photoURL ||
                data.profilePicture ||
                avatar;
        }

        const url = safeUrl(avatar);

        if (url) {
            bottomNavAvatar.src = url;
            bottomNavAvatar.hidden = false;
            bottomNavDefaultIcon.hidden = true;

            bottomNavAvatar.onerror = () => {
                bottomNavAvatar.hidden = true;
                bottomNavDefaultIcon.hidden = false;
            };
        }

    } catch (error) {
        console.error("Avatar loading error:", error);
    }
}


// =========================================================
// TEXT POST PLACEHOLDER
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


// =========================================================
// POST TILE
// =========================================================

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
// LOAD EXPLORE POSTS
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
            const post = postDoc.data();

            exploreGrid.appendChild(
                createPostTile(post)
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

        return snapshot.docs.map(userDoc => ({
            id: userDoc.id,
            ...userDoc.data()
        }));

    } catch (error) {
        console.error("User search error:", error);
        return [];
    }
}


// =========================================================
// DISPLAY USERS
// =========================================================

function renderUsers(users) {
    peopleResults.replaceChildren();

    users.forEach(user => {
        const username = String(user.username || "user");

        const name =
            user.displayName ||
            user.name ||
            username;

        const row = createElement("div", "person-result");

        const avatarUrl = safeUrl(
            user.avatar ||
            user.photoURL ||
            user.profilePicture ||
            ""
        );

        if (avatarUrl) {
            const avatar = document.createElement("img");

            avatar.src = avatarUrl;
            avatar.alt = "";
            avatar.loading = "lazy";
            avatar.className = "person-result-avatar";

            avatar.onerror = () => {
                const fallback = createElement(
                    "div",
                    "person-result-avatar",
                    getInitials(name)
                );

                fallback.style.display = "flex";
                fallback.style.alignItems = "center";
                fallback.style.justifyContent = "center";
                fallback.style.fontWeight = "700";
                fallback.style.color = "#16a36a";

                avatar.replaceWith(fallback);
            };

            row.appendChild(avatar);

        } else {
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

            row.appendChild(avatar);
        }

        const info = createElement("div", "person-result-info");

        info.appendChild(
            createElement("h3", "", name)
        );

        info.appendChild(
            createElement("p", "", "@" + username)
        );

        row.appendChild(info);

        peopleResults.appendChild(row);
    });
}


// =========================================================
// SEARCH POSTS
// =========================================================

async function searchPosts(term) {
    try {
        const postsQuery = query(
            collection(db, "posts"),
            orderBy("createdAt", "desc"),
            limit(SEARCH_POST_LIMIT)
        );

        const snapshot = await getDocs(postsQuery);

        const normalized = term.toLowerCase();

        return snapshot.docs
            .map(postDoc => ({
                id: postDoc.id,
                ...postDoc.data()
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
// DISPLAY POSTS
// =========================================================

function renderPosts(posts) {
    postResults.replaceChildren();

    posts.forEach(post => {
        postResults.appendChild(
            createPostTile(post)
        );
    });
}


// =========================================================
// SEARCH
// =========================================================

async function performSearch(term) {
    const searchNumber = ++latestSearch;

    showResults();

    peopleResults.replaceChildren();
    postResults.replaceChildren();
    noSearchResults.hidden = true;

    const loading = createElement(
        "div",
        "loading-state",
        "Searching..."
    );

    peopleResults.appendChild(loading);

    try {
        const [users, posts] = await Promise.all([
            searchUsers(term),
            searchPosts(term)
        ]);

        if (searchNumber !== latestSearch) return;

        renderUsers(users);
        renderPosts(posts);

        noSearchResults.hidden = (
            users.length > 0 ||
            posts.length > 0
        );

    } catch (error) {
        console.error("Search error:", error);

        if (searchNumber === latestSearch) {
            peopleResults.replaceChildren();
            postResults.replaceChildren();
            noSearchResults.hidden = false;
        }
    }
}


// =========================================================
// INPUT EVENTS
// =========================================================

searchInput.addEventListener("input", () => {
    const term = searchInput.value.trim();

    clearSearch.classList.toggle(
        "visible",
        term.length > 0
    );

    clearTimeout(searchTimeout);

    if (!term) {
        latestSearch++;
        showExplore();
        return;
    }

    searchTimeout = setTimeout(() => {
        performSearch(term);
    }, 400);
});


// =========================================================
// CLEAR BUTTON
// =========================================================

clearSearch.addEventListener("click", () => {
    searchInput.value = "";

    clearSearch.classList.remove("visible");

    clearTimeout(searchTimeout);

    latestSearch++;

    showExplore();

    searchInput.focus();
});


// =========================================================
// AUTHENTICATION
// =========================================================

onAuthStateChanged(auth, async user => {
    currentUser = user;

    if (user) {
        await loadAccountAvatar(user);
    } else {
        bottomNavAvatar.hidden = true;
        bottomNavDefaultIcon.hidden = false;
    }
});


// =========================================================
// INITIALIZE
// =========================================================

showExplore();
loadExplorePosts();

console.log("IQRANIX Search ready.");
