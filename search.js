
// ============================================================
// IQRANIX SEARCH
// Instagram-inspired Search and Explore
// Firebase JS SDK 12.17.1
// ============================================================

import { auth, db } from "./firebase-config.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    collection,
    getDocs,
    query,
    orderBy,
    limit
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


// ============================================================
// DOM ELEMENTS
// ============================================================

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


// ============================================================
// STATE
// ============================================================

let currentUser = null;

let allUsers = [];
let allPosts = [];

let searchTimer = null;

const MAX_USERS = 100;
const MAX_POSTS = 60;


// ============================================================
// HELPERS
// ============================================================

function createElement(tag, className, text = "") {
    const element = document.createElement(tag);

    if (className) {
        element.className = className;
    }

    if (text) {
        element.textContent = text;
    }

    return element;
}


function safeUrl(value) {
    if (typeof value !== "string" || !value.trim()) {
        return "";
    }

    try {
        const url = new URL(value);

        if (url.protocol === "https:" || url.protocol === "http:") {
            return url.href;
        }
    } catch (error) {
        return "";
    }

    return "";
}


function getUserName(user) {
    return (
        user.displayName ||
        user.name ||
        user.fullName ||
        user.username ||
        "IQRANIX Member"
    );
}


function getUsername(user) {
    const username = user.username || "member";

    return username.startsWith("@")
        ? username
        : `@${username}`;
}


function getAvatar(user) {
    return safeUrl(
        user.avatar ||
        user.photoURL ||
        user.profileImage ||
        ""
    );
}


function getPostText(post) {
    return (
        post.text ||
        post.caption ||
        post.description ||
        ""
    );
}


function getPostImage(post) {
    return safeUrl(
        post.imageUrl ||
        post.mediaUrl ||
        post.image ||
        post.photoURL ||
        ""
    );
}


function getPostVideo(post) {
    return safeUrl(
        post.videoUrl ||
        post.videoURL ||
        ""
    );
}


function getPostThumbnail(post) {
    return safeUrl(
        post.thumbnailUrl ||
        post.thumbnail ||
        post.coverUrl ||
        post.posterUrl ||
        ""
    );
}


// ============================================================
// PROFILE AVATAR
// ============================================================

function updateNavigationAvatar(user) {
    const avatar = getAvatar(user);

    if (avatar) {
        bottomNavAvatar.src = avatar;
        bottomNavAvatar.hidden = false;
        bottomNavDefaultIcon.hidden = true;

        bottomNavAvatar.onerror = () => {
            bottomNavAvatar.hidden = true;
            bottomNavDefaultIcon.hidden = false;
        };
    } else {
        bottomNavAvatar.hidden = true;
        bottomNavDefaultIcon.hidden = false;
    }
}


// ============================================================
// LOAD USERS
// ============================================================

async function loadUsers() {
    try {
        const snapshot = await getDocs(
            query(
                collection(db, "users"),
                limit(MAX_USERS)
            )
        );

        allUsers = snapshot.docs.map(document => ({
            uid: document.id,
            ...document.data()
        }));

    } catch (error) {
        console.error("Could not load users:", error);
        allUsers = [];
    }
}


// ============================================================
// LOAD POSTS
// ============================================================

async function loadPosts() {
    try {
        const postsQuery = query(
            collection(db, "posts"),
            orderBy("createdAt", "desc"),
            limit(MAX_POSTS)
        );

        const snapshot = await getDocs(postsQuery);

        allPosts = snapshot.docs.map(document => ({
            id: document.id,
            ...document.data()
        }));

    } catch (error) {
        console.error("Could not load posts:", error);

        // Fallback if createdAt ordering is unavailable.
        try {
            const snapshot = await getDocs(
                query(
                    collection(db, "posts"),
                    limit(MAX_POSTS)
                )
            );

            allPosts = snapshot.docs.map(document => ({
                id: document.id,
                ...document.data()
            }));

        } catch (fallbackError) {
            console.error("Post loading failed:", fallbackError);
            allPosts = [];
        }
    }
}


// ============================================================
// EXPLORE GRID
// ============================================================

function createPostCard(post) {
    const card = createElement("a", "explore-post");

    card.href = `community.html?post=${encodeURIComponent(post.id)}`;
    card.setAttribute("aria-label", "Open community post");

    const image = getPostImage(post);
    const video = getPostVideo(post);
    const thumbnail = getPostThumbnail(post);

    if (image) {
        const img = document.createElement("img");

        img.src = image;
        img.alt = "Community post";
        img.loading = "lazy";

        img.onerror = () => {
            img.remove();
            createTextPostPreview(card, post);
        };

        card.appendChild(img);

    } else if (video || thumbnail) {
        const img = document.createElement("img");

        img.src = thumbnail || "";
        img.alt = "Video post";
        img.loading = "lazy";

        if (!thumbnail) {
            createTextPostPreview(card, post);
        } else {
            img.onerror = () => {
                img.remove();
                createTextPostPreview(card, post);
            };

            card.appendChild(img);
        }

        const videoIcon = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "svg"
        );

        videoIcon.setAttribute("viewBox", "0 0 24 24");
        videoIcon.setAttribute("class", "explore-post-video-icon");

        const path = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "path"
        );

        path.setAttribute("d", "M8 5v14l11-7z");
        videoIcon.appendChild(path);

        card.appendChild(videoIcon);

    } else {
        createTextPostPreview(card, post);
    }

    const overlay = createElement("div", "explore-post-overlay");

    const caption = createElement(
        "span",
        "",
        getPostText(post).slice(0, 70)
    );

    overlay.appendChild(caption);
    card.appendChild(overlay);

    return card;
}


// ============================================================
// TEXT POST PREVIEW
// ============================================================

function createTextPostPreview(card, post) {
    const preview = createElement("div", "text-post-preview");

    preview.style.width = "100%";
    preview.style.height = "100%";
    preview.style.display = "flex";
    preview.style.alignItems = "center";
    preview.style.justifyContent = "center";
    preview.style.padding = "12px";
    preview.style.textAlign = "center";
    preview.style.background =
        "linear-gradient(145deg, #153d2d, #071a14)";

    const text = createElement(
        "p",
        "",
        getPostText(post).slice(0, 110) || "IQRANIX Community"
    );

    text.style.color = "#f4f8f5";
    text.style.fontSize = "11px";
    text.style.lineHeight = "1.5";
    text.style.fontWeight = "600";

    preview.appendChild(text);
    card.appendChild(preview);
}


// ============================================================
// RENDER EXPLORE
// ============================================================

function renderExplore() {
    exploreGrid.replaceChildren();

    if (!allPosts.length) {
        exploreLoading.hidden = true;
        exploreEmpty.hidden = false;
        return;
    }

    exploreEmpty.hidden = true;

    allPosts.forEach(post => {
        exploreGrid.appendChild(createPostCard(post));
    });

    exploreLoading.hidden = true;
}


// ============================================================
// CREATE PERSON RESULT
// ============================================================

function createPersonResult(user) {
    const row = createElement("a", "person-result");

    row.href = `community.html?profile=${encodeURIComponent(user.uid)}`;

    const avatar = document.createElement("img");

    avatar.className = "person-result-avatar";
    avatar.alt = "";
    avatar.loading = "lazy";

    const avatarUrl = getAvatar(user);

    if (avatarUrl) {
        avatar.src = avatarUrl;

        avatar.onerror = () => {
            avatar.removeAttribute("src");
        };
    }

    const info = createElement("div", "person-result-info");

    const name = createElement(
        "h3",
        "",
        getUserName(user)
    );

    const username = createElement(
        "p",
        "",
        getUsername(user)
    );

    info.append(name, username);

    row.append(avatar, info);

    return row;
}


// ============================================================
// RENDER PEOPLE
// ============================================================

function renderPeople(users) {
    peopleResults.replaceChildren();

    users.forEach(user => {
        peopleResults.appendChild(
            createPersonResult(user)
        );
    });
}


// ============================================================
// RENDER SEARCHED POSTS
// ============================================================

function renderPostResults(posts) {
    postResults.replaceChildren();

    posts.forEach(post => {
        postResults.appendChild(
            createPostCard(post)
        );
    });
}


// ============================================================
// SEARCH
// ============================================================

function performSearch() {
    const searchTerm = searchInput.value
        .trim()
        .toLowerCase()
        .replace(/^@/, "");

    clearSearch.classList.toggle(
        "visible",
        searchInput.value.length > 0
    );

    if (!searchTerm) {
        searchResultsSection.hidden = true;
        exploreSection.hidden = false;
        return;
    }

    exploreSection.hidden = true;
    searchResultsSection.hidden = false;
    noSearchResults.hidden = true;

    const matchedUsers = allUsers
        .filter(user => {
            if (currentUser && user.uid === currentUser.uid) {
                return false;
            }

            const name = getUserName(user).toLowerCase();
            const username = String(user.username || "").toLowerCase();

            return (
                name.includes(searchTerm) ||
                username.includes(searchTerm)
            );
        })
        .slice(0, 20);

    const matchedPosts = allPosts
        .filter(post => {
            const caption = getPostText(post).toLowerCase();

            const username = String(
                post.username || ""
            ).toLowerCase();

            const author = String(
                post.authorName || ""
            ).toLowerCase();

            return (
                caption.includes(searchTerm) ||
                username.includes(searchTerm) ||
                author.includes(searchTerm)
            );
        })
        .slice(0, 30);

    renderPeople(matchedUsers);
    renderPostResults(matchedPosts);

    if (!matchedUsers.length && !matchedPosts.length) {
        noSearchResults.hidden = false;
    }
}


// ============================================================
// SEARCH INPUT EVENTS
// ============================================================

searchInput.addEventListener("input", () => {
    clearTimeout(searchTimer);

    searchTimer = setTimeout(() => {
        performSearch();
    }, 250);
});


clearSearch.addEventListener("click", () => {
    searchInput.value = "";

    performSearch();

    searchInput.focus();
});


// ============================================================
// AUTHENTICATION
// ============================================================

onAuthStateChanged(auth, async user => {
    currentUser = user;

    if (!user) {
        window.location.href = "login.html";
        return;
    }

    exploreLoading.hidden = false;
    exploreEmpty.hidden = true;

    updateNavigationAvatar(user);

    await Promise.all([
        loadUsers(),
        loadPosts()
    ]);

    renderExplore();

    if (searchInput.value.trim()) {
        performSearch();
    }
});


// ============================================================
// END IQRANIX SEARCH
// ============================================================
