
// ============================================================
// IQRANIX COMMUNITY
// Complete Community JavaScript
// Firebase JS SDK 12.17.1
//
// Uses existing firebase-config.js
// Does not modify Firebase Authentication configuration.
//
// Features:
// - Authentication and username onboarding
// - User profiles
// - Live posts and feed filters
// - Likes and comments
// - Stories
// - Groups
// - Leaderboard
// - Profile editing
// - Search
// - Basic text messaging
//
// NOTE:
// Image uploads, voice notes and audio/video calls require
// Firebase Storage and/or WebRTC configuration.
// ============================================================

import { auth, db } from "./firebase-config.js";

import {
    onAuthStateChanged,
    signOut
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    collection,
    doc,
    getDoc,
    getDocs,
    setDoc,
    addDoc,
    updateDoc,
    deleteDoc,
    query,
    where,
    orderBy,
    limit,
    onSnapshot,
    serverTimestamp,
    runTransaction,
    arrayUnion,
    arrayRemove,
    increment
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


// ============================================================
// 1. GLOBAL STATE
// ============================================================

let currentUser = null;
let currentProfile = null;

let activePage = "home";
let activeFilter = "all";

let feedUnsubscribe = null;
let storiesUnsubscribe = null;
let groupsUnsubscribe = null;
let leaderboardUnsubscribe = null;
let conversationsUnsubscribe = null;
let messagesUnsubscribe = null;

let activeConversationId = null;
let activeConversationData = null;

let cachedUsers = [];
let cachedPosts = [];

let toastTimeout = null;


// ============================================================
// 2. DOM HELPERS
// ============================================================

const $ = (selector, parent = document) =>
    parent.querySelector(selector);

const $$ = (selector, parent = document) =>
    [...parent.querySelectorAll(selector)];

function getElement(id) {
    return document.getElementById(id);
}

function setText(id, value) {
    const element = getElement(id);

    if (element) {
        element.textContent = value ?? "";
    }
}

function setHTML(id, html) {
    const element = getElement(id);

    if (element) {
        element.innerHTML = html;
    }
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

function escapeHTML(value = "") {
    return String(value).replace(/[&<>"']/g, character => {
        const characters = {
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#039;"
        };

        return characters[character];
    });
}

function safeImageURL(value) {
    if (!value) return "";

    try {
        const url = new URL(value);

        if (
            url.protocol === "https:" ||
            url.protocol === "http:"
        ) {
            return url.href;
        }
    } catch {
        return "";
    }

    return "";
}

function initials(name = "IQRANIX") {
    return String(name)
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map(part => part[0] || "")
        .join("")
        .toUpperCase();
}

function formatDate(timestamp) {
    if (!timestamp) return "Just now";

    const date = timestamp.toDate
        ? timestamp.toDate()
        : new Date(timestamp);

    if (Number.isNaN(date.getTime())) {
        return "Recently";
    }

    const now = new Date();
    const difference = now - date;

    const minutes = Math.floor(difference / 60000);
    const hours = Math.floor(difference / 3600000);
    const days = Math.floor(difference / 86400000);

    if (minutes < 1) return "Just now";
    if (minutes < 60) return `${minutes}m ago`;
    if (hours < 24) return `${hours}h ago`;
    if (days < 7) return `${days}d ago`;

    return date.toLocaleDateString();
}

function formatTime(timestamp) {
    if (!timestamp) return "";

    const date = timestamp.toDate
        ? timestamp.toDate()
        : new Date(timestamp);

    if (Number.isNaN(date.getTime())) return "";

    return date.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit"
    });
}

function showToast(message, duration = 3000) {
    const toast = getElement("communityToast");
    const text = getElement("toastMessage");

    if (!toast || !text) {
        console.log(message);
        return;
    }

    text.textContent = message;
    showElement(toast);

    clearTimeout(toastTimeout);

    toastTimeout = setTimeout(() => {
        hideElement(toast);
    }, duration);
}

function showError(elementId, message) {
    const element = getElement(elementId);

    if (element) {
        element.textContent = message;
        showElement(element);
    }
}

function clearError(elementId) {
    const element = getElement(elementId);

    if (element) {
        element.textContent = "";
        hideElement(element);
    }
}

function setButtonLoading(button, loading, loadingText = "Please wait...") {
    if (!button) return;

    if (loading) {
        button.dataset.originalText = button.textContent;
        button.textContent = loadingText;
        button.disabled = true;
    } else {
        button.textContent =
            button.dataset.originalText || button.textContent;

        button.disabled = false;
    }
}

function createEmptyState(title, description, icon = "✦") {
    return `
        <div class="empty-state">
            <div class="empty-state-icon">${icon}</div>
            <h3>${escapeHTML(title)}</h3>
            <p>${escapeHTML(description)}</p>
        </div>
    `;
}

function avatarHTML(photo, name, size = "") {
    const image = safeImageURL(photo);

    return `
        <div class="avatar ${size}">
            ${
                image
                    ? `<img src="${escapeHTML(image)}"
                         alt="${escapeHTML(name)}"
                         loading="lazy">`
                    : escapeHTML(initials(name))
            }
        </div>
    `;
}


// ============================================================
// 3. AUTHENTICATION
// ============================================================

const accessLoader = getElement("communityAccessLoader");
const authRequired = getElement("authRequired");
const communityApp = getElement("communityApp");

onAuthStateChanged(auth, async user => {
    try {
        if (!user) {
            currentUser = null;

            hideElement(communityApp);
            hideElement(accessLoader);

            // Preserve the existing login flow.
            window.location.replace("index.html");
            return;
        }

        currentUser = user;

        hideElement(authRequired);
        showElement(accessLoader);

        await loadOrCreateProfile();

        hideElement(accessLoader);
        showElement(communityApp);

        if (!currentProfile.username) {
            openUsernameModal();
            return;
        }

        await initializeCommunity();

    } catch (error) {
        console.error("Community authentication error:", error);

        hideElement(accessLoader);
        showElement(communityApp);

        showToast(
            "We couldn't load your community profile. Please refresh and try again."
        );
    }
});


// ============================================================
// 4. USER PROFILE
// ============================================================

async function loadOrCreateProfile() {
    const userRef = doc(db, "users", currentUser.uid);
    const snapshot = await getDoc(userRef);

    if (snapshot.exists()) {
        currentProfile = {
            uid: currentUser.uid,
            ...snapshot.data()
        };

        return;
    }

    const newProfile = {
        uid: currentUser.uid,

        displayName:
            currentUser.displayName ||
            currentUser.email?.split("@")[0] ||
            "IQRANIX Member",

        email: currentUser.email || "",

        avatar: currentUser.photoURL || "",

        photoURL: currentUser.photoURL || "",

        bio: "",

        username: "",
        usernameLower: "",

        followers: [],
        following: [],

        points: 0,
        postCount: 0,

        createdAt: serverTimestamp()
    };

    await setDoc(userRef, newProfile);

    currentProfile = {
        uid: currentUser.uid,
        ...newProfile
    };
}

async function refreshProfile() {
    const snapshot = await getDoc(
        doc(db, "users", currentUser.uid)
    );

    if (snapshot.exists()) {
        currentProfile = {
            uid: currentUser.uid,
            ...snapshot.data()
        };
    }

    updateProfileInterface();
}

function updateProfileInterface() {
    if (!currentProfile) return;

    const name =
        currentProfile.displayName ||
        currentUser?.displayName ||
        "IQRANIX Member";

    const username = currentProfile.username
        ? `@${currentProfile.username}`
        : "@username";

    const avatar =
        currentProfile.avatar ||
        currentProfile.photoURL ||
        "";

    setText("welcomeName", name);
    setText("menuName", name);
    setText("menuUsername", username);

    setText("accountMenuName", name);
    setText("accountMenuUsername", username);

    setText("profileDisplayName", name);
    setText("profileHandle", username);
    setText("profileBio", currentProfile.bio || "");

    setText(
        "profilePostsCount",
        currentProfile.postCount || 0
    );

    setText(
        "profileFollowersCount",
        (currentProfile.followers || []).length
    );

    setText(
        "profileFollowingCount",
        (currentProfile.following || []).length
    );

    updateAvatar("headerAvatar", "headerAvatarFallback", avatar, name);
    updateAvatar("menuAvatar", null, avatar, name);
    updateAvatar("composerAvatar", null, avatar, name);
    updateAvatar("profileAvatar", null, avatar, name);

    updateAvatar(
        "mobileAccountToggle",
        "mobileAvatarFallback",
        avatar,
        name
    );
}

function updateAvatar(imageId, fallbackId, photo, name) {
    const image = getElement(imageId);
    const fallback = fallbackId
        ? getElement(fallbackId)
        : null;

    if (image && image.tagName === "IMG") {
        const validURL = safeImageURL(photo);

        if (validURL) {
            image.src = validURL;
            image.alt = name;
            image.hidden = false;

            if (fallback) hideElement(fallback);
        } else {
            image.removeAttribute("src");
            image.hidden = true;

            if (fallback) {
                fallback.textContent = initials(name);
                showElement(fallback);
            }
        }

        return;
    }

    if (image) {
        const validURL = safeImageURL(photo);

        if (validURL) {
            image.innerHTML = `
                <img src="${escapeHTML(validURL)}"
                     alt="${escapeHTML(name)}">
            `;
        } else {
            image.textContent = initials(name);
        }
    }

    if (fallback) {
        fallback.textContent = initials(name);
    }
}


// ============================================================
// 5. USERNAME REGISTRATION
// ============================================================

function openUsernameModal() {
    const modal = getElement("usernameModal");

    if (modal) {
        showElement(modal);
    }

    const input = getElement("newUsername");

    if (input) {
        input.focus();
    }
}

function closeUsernameModal() {
    hideElement(getElement("usernameModal"));
}

const usernameForm = getElement("usernameForm");

usernameForm?.addEventListener("submit", async event => {
    event.preventDefault();

    const input = getElement("newUsername");
    const button = getElement("saveUsernameBtn");

    const username = input?.value
        .trim()
        .toLowerCase()
        .replace(/^@/, "");

    clearError("usernameError");

    if (!username) {
        showError("usernameError", "Please enter a username.");
        return;
    }

    if (!/^[a-z0-9._]{3,20}$/.test(username)) {
        showError(
            "usernameError",
            "Use 3–20 characters: letters, numbers, dots or underscores."
        );
        return;
    }

    setButtonLoading(button, true, "Creating username...");

    try {
        const userRef = doc(db, "users", currentUser.uid);
        const usernameRef = doc(db, "usernames", username);

        await runTransaction(db, async transaction => {
            const userSnapshot = await transaction.get(userRef);
            const usernameSnapshot = await transaction.get(usernameRef);

            if (usernameSnapshot.exists()) {
                throw new Error("USERNAME_TAKEN");
            }

            if (
                userSnapshot.exists() &&
                userSnapshot.data().username
            ) {
                throw new Error("USERNAME_ALREADY_SET");
            }

            transaction.set(usernameRef, {
                uid: currentUser.uid,
                username,
                createdAt: serverTimestamp()
            });

            transaction.set(
                userRef,
                {
                    uid: currentUser.uid,
                    username,
                    usernameLower: username,

                    displayName:
                        currentProfile.displayName ||
                        currentUser.displayName ||
                        "IQRANIX Member",

                    email: currentUser.email || "",

                    avatar:
                        currentProfile.avatar ||
                        currentUser.photoURL ||
                        "",

                    bio: currentProfile.bio || "",

                    followers: currentProfile.followers || [],
                    following: currentProfile.following || [],

                    points: currentProfile.points || 0,
                    postCount: currentProfile.postCount || 0,

                    updatedAt: serverTimestamp()
                },
                { merge: true }
            );
        });

        await refreshProfile();

        closeUsernameModal();

        await initializeCommunity();

        showToast("Your IQRANIX username is ready!");

    } catch (error) {
        console.error("Username registration error:", error);

        if (error.message === "USERNAME_TAKEN") {
            showError(
                "usernameError",
                "That username is already taken. Try another one."
            );
        } else if (error.message === "USERNAME_ALREADY_SET") {
            await refreshProfile();

            if (currentProfile.username) {
                closeUsernameModal();
                await initializeCommunity();
            }
        } else {
            showError(
                "usernameError",
                "Unable to create your username. Please try again."
            );
        }

    } finally {
        setButtonLoading(button, false);
    }
});


// ============================================================
// 6. INITIALIZE COMMUNITY
// ============================================================

async function initializeCommunity() {
    if (!currentUser || !currentProfile?.username) return;

    updateProfileInterface();

    startFeedListener();
    startStoriesListener();
    startGroupsListener();
    startLeaderboardListener();
    startConversationsListener();

    navigateTo("home");

    await loadMyProfilePosts();
}


// ============================================================
// 7. PAGE NAVIGATION
// ============================================================

function navigateTo(page) {
    activePage = page;

    const pageElements = {
        home: getElement("mainContent"),
        search: getElement("searchPage"),
        messages: getElement("messagesPage"),
        groups: getElement("groupsPage"),
        leaderboard: getElement("leaderboardPage"),
        profile: getElement("profilePage")
    };

    Object.entries(pageElements).forEach(([name, element]) => {
        if (!element) return;

        element.hidden = name !== page;
    });

    $$(".nav-item[data-page]").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.page === page
        );
    });

    const titles = {
        home: "Community",
        search: "Explore",
        messages: "Messages",
        groups: "Groups",
        leaderboard: "Leaderboard",
        profile: "Your Profile"
    };

    setText("pageTitle", titles[page] || "IQRANIX Community");

    if (page === "profile") {
        loadMyProfilePosts();
    }

    if (page === "search") {
        loadExplorePosts();
    }

    if (page === "messages") {
        showChatList();
    }

    closeAccountMenu();
    closeSearchPanel();

    window.scrollTo({
        top: 0,
        behavior: "smooth"
    });
}

$$("[data-page]").forEach(button => {
    button.addEventListener("click", () => {
        navigateTo(button.dataset.page);
    });
});


// ============================================================
// 8. ACCOUNT MENU
// ============================================================

function toggleAccountMenu() {
    const menu = getElement("accountMenu");

    if (!menu) return;

    menu.hidden = !menu.hidden;
}

function closeAccountMenu() {
    hideElement(getElement("accountMenu"));
}

getElement("accountToggle")?.addEventListener(
    "click",
    toggleAccountMenu
);

getElement("mobileAccountToggle")?.addEventListener(
    "click",
    toggleAccountMenu
);

getElement("profileMenuBtn")?.addEventListener("click", () => {
    navigateTo("profile");
});

getElement("settingsBtn")?.addEventListener("click", () => {
    navigateTo("profile");
    openEditProfile();
});

getElement("logoutBtn")?.addEventListener("click", async () => {
    try {
        await signOut(auth);
        window.location.replace("index.html");
    } catch (error) {
        console.error(error);
        showToast("Unable to sign out. Please try again.");
    }
});


// ============================================================
// 9. SEARCH PANEL
// ============================================================

function openSearchPanel() {
    showElement(getElement("searchPanel"));

    getElement("communitySearch")?.focus();
}

function closeSearchPanel() {
    hideElement(getElement("searchPanel"));
}

getElement("searchToggle")?.addEventListener(
    "click",
    openSearchPanel
);

getElement("closeSearch")?.addEventListener(
    "click",
    closeSearchPanel
);

getElement("communitySearch")?.addEventListener(
    "keydown",
    event => {
        if (event.key === "Enter") {
            const search = event.target.value.trim();

            navigateTo("search");

            const input = getElement("exploreSearchInput");

            if (input) {
                input.value = search;
                searchExplore(search);
            }
        }
    }
);


// ============================================================
// 10. FEED LISTENER
// ============================================================

function startFeedListener() {
    if (feedUnsubscribe) {
        feedUnsubscribe();
    }

    const postsQuery = query(
        collection(db, "posts"),
        orderBy("createdAt", "desc"),
        limit(40)
    );

    feedUnsubscribe = onSnapshot(
        postsQuery,
        snapshot => {
            cachedPosts = snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }));

            renderFeed();
        },
        error => {
            console.error("Feed listener error:", error);

            setHTML(
                "feedContainer",
                createEmptyState(
                    "Feed unavailable",
                    "We couldn't load posts. Please check your connection."
                )
            );
        }
    );
}

function renderFeed() {
    const container = getElement("feedContainer");

    if (!container) return;

    let posts = [...cachedPosts];

    if (activeFilter === "following") {
        const following = currentProfile?.following || [];

        posts = posts.filter(post =>
            following.includes(post.authorId || post.uid)
        );
    }

    if (activeFilter === "popular") {
        posts.sort((a, b) =>
            (b.likes?.length || 0) - (a.likes?.length || 0)
        );
    }

    if (!posts.length) {
        container.innerHTML = createEmptyState(
            activeFilter === "following"
                ? "No posts from people you follow"
                : "Your feed is waiting",
            activeFilter === "following"
                ? "Follow some community members to see their posts here."
                : "Be the first to share something with the IQRANIX community.",
            "✦"
        );

        return;
    }

    container.innerHTML = posts.map(renderPost).join("");
}

function renderPost(post) {
    const authorId = post.authorId || post.uid || post.ownerId;

    const authorName =
        post.authorName ||
        post.displayName ||
        "IQRANIX Member";

    const username =
        post.authorUsername ||
        post.username ||
        "member";

    const avatar =
        post.authorAvatar ||
        post.avatar ||
        "";

    const likes = post.likes || [];

    const liked = likes.includes(currentUser.uid);

    const image = safeImageURL(
        post.imageUrl || post.image
    );

    const content =
        post.content ||
        post.text ||
        "";

    const isOwner = authorId === currentUser.uid;

    return `
        <article class="post-card" data-post-id="${escapeHTML(post.id)}">

            <div class="post-header">

                ${avatarHTML(avatar, authorName)}

                <div class="post-author">
                    <strong>${escapeHTML(authorName)}</strong>
                    <span>
                        @${escapeHTML(username)}
                        · ${escapeHTML(formatDate(post.createdAt))}
                    </span>
                </div>

                ${
                    isOwner
                        ? `
                            <button
                                class="post-menu-button"
                                data-action="delete-post"
                                data-id="${escapeHTML(post.id)}"
                                aria-label="Delete post">
                                ⋯
                            </button>
                        `
                        : ""
                }

            </div>

            ${
                content
                    ? `
                        <div class="post-content">
                            ${escapeHTML(content)}
                        </div>
                    `
                    : ""
            }

            ${
                image
                    ? `
                        <div class="post-image">
                            <img
                                src="${escapeHTML(image)}"
                                alt="Community post"
                                loading="lazy">
                        </div>
                    `
                    : ""
            }

            <div class="post-stats">
                <span>${likes.length} likes</span>
                <span>${post.commentCount || post.commentsCount || 0} comments</span>
            </div>

            <div class="post-actions">

                <button
                    class="post-action ${liked ? "liked" : ""}"
                    data-action="like-post"
                    data-id="${escapeHTML(post.id)}">

                    <span class="action-icon">
                        ${liked ? "♥" : "♡"}
                    </span>

                    Like
                </button>

                <button
                    class="post-action"
                    data-action="show-comments"
                    data-id="${escapeHTML(post.id)}">

                    <span class="action-icon">▤</span>
                    Comment
                </button>

                <button
                    class="post-action"
                    data-action="share-post"
                    data-id="${escapeHTML(post.id)}">

                    <span class="action-icon">↗</span>
                    Share
                </button>

            </div>

            <div
                class="comments-section"
                id="comments-${escapeHTML(post.id)}"
                hidden>
            </div>

        </article>
    `;
}


// ============================================================
// 11. FEED FILTERS
// ============================================================

$$("[data-filter]").forEach(button => {
    button.addEventListener("click", () => {
        activeFilter = button.dataset.filter;

        $$("[data-filter]").forEach(item => {
            item.classList.toggle(
                "active",
                item === button
            );
        });

        renderFeed();
    });
});

getElement("filterToggle")?.addEventListener("click", () => {
    const filters = getElement("feedFilters");

    if (filters) {
        filters.hidden = !filters.hidden;
    }
});


// ============================================================
// 12. CREATE MODAL
// ============================================================

let activeCreateType = "post";

function openCreateModal(type = "post") {
    activeCreateType = type;

    const modal = getElement("createModal");

    if (!modal) return;

    showElement(modal);

    switchCreateType(type);
}

function closeCreateModal() {
    hideElement(getElement("createModal"));

    getElement("createForm")?.reset();

    clearError("createError");
}

function switchCreateType(type) {
    activeCreateType = type;

    const types = ["post", "story", "group"];

    types.forEach(item => {
        const section = getElement(
            `${item}Fields`
        );

        if (section) {
            section.hidden = item !== type;
        }
    });

    $$(".create-type-tabs [data-action]").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.action === type
        );
    });

    const titles = {
        post: "Create a post",
        story: "Create a story",
        group: "Create a group"
    };

    setText("modalTitle", titles[type]);
}

getElement("openComposer")?.addEventListener(
    "click",
    () => openCreateModal("post")
);

getElement("composerTrigger")?.addEventListener(
    "click",
    () => openCreateModal("post")
);

getElement("createGroupButton")?.addEventListener(
    "click",
    () => openCreateModal("group")
);

$$("[data-action='post'], [data-action='story'], [data-action='group']").forEach(
    button => {
        button.addEventListener("click", () => {
            openCreateModal(button.dataset.action);
        });
    }
);

getElement("closeCreateModal")?.addEventListener(
    "click",
    closeCreateModal
);

$$(".create-type-tabs [data-action]").forEach(button => {
    button.addEventListener("click", () => {
        switchCreateType(button.dataset.action);
    });
});


// ============================================================
// 13. CREATE POSTS
// ============================================================

async function createPost() {
    const content = getElement("postContent")?.value.trim();

    const imageFile = getElement("postImage")?.files?.[0];

    if (!content && !imageFile) {
        showError(
            "createError",
            "Write something before publishing your post."
        );

        return;
    }

    if (imageFile) {
        showError(
            "createError",
            "Image uploads are not configured yet. Text posts are available."
        );

        return;
    }

    const profile = currentProfile;

    await addDoc(collection(db, "posts"), {
        uid: currentUser.uid,
        authorId: currentUser.uid,

        username: profile.username,
        authorUsername: profile.username,

        displayName: profile.displayName,
        authorName: profile.displayName,

        avatar: profile.avatar || "",
        authorAvatar: profile.avatar || "",

        content,

        image: "",
        imageUrl: "",

        likes: [],
        commentsCount: 0,
        commentCount: 0,

        shares: 0,

        createdAt: serverTimestamp()
    });

    await updateDoc(
        doc(db, "users", currentUser.uid),
        {
            postCount: increment(1),
            points: increment(5)
        }
    );

    await refreshProfile();

    closeCreateModal();

    showToast("Your post has been published!");
}


// ============================================================
// 14. CREATE STORIES
// ============================================================

async function createStory() {
    const text = getElement("storyText")?.value.trim();

    const imageFile = getElement("storyImage")?.files?.[0];

    if (!text && !imageFile) {
        showError(
            "createError",
            "Add some text before publishing your story."
        );

        return;
    }

    if (imageFile) {
        showError(
            "createError",
            "Image uploads are not configured yet. Text stories are available."
        );

        return;
    }

    const now = Date.now();

    await addDoc(collection(db, "stories"), {
        ownerId: currentUser.uid,
        ownerName: currentProfile.displayName,
        ownerUsername: currentProfile.username,
        ownerAvatar: currentProfile.avatar || "",

        text,
        imageUrl: "",

        viewers: [],

        createdAt: serverTimestamp(),

        expiresAt: new Date(
            now + 24 * 60 * 60 * 1000
        )
    });

    closeCreateModal();

    showToast("Your story is now live!");
}


// ============================================================
// 15. CREATE GROUPS
// ============================================================

async function createGroup() {
    const name = getElement("groupName")?.value.trim();

    const description =
        getElement("groupDescription")?.value.trim();

    const category =
        getElement("groupCategory")?.value || "General";

    if (!name || name.length < 3) {
        showError(
            "createError",
            "Group name must contain at least 3 characters."
        );

        return;
    }

    if (name.length > 50) {
        showError(
            "createError",
            "Group name must be 50 characters or fewer."
        );

        return;
    }

    await addDoc(collection(db, "groups"), {
        name,
        description,
        category,

        creatorId: currentUser.uid,
        ownerId: currentUser.uid,

        creatorName: currentProfile.displayName,
        creatorUsername: currentProfile.username,
        ownerUsername: currentProfile.username,

        members: [currentUser.uid],
        memberCount: 1,

        createdAt: serverTimestamp()
    });

    await updateDoc(
        doc(db, "users", currentUser.uid),
        {
            points: increment(10)
        }
    );

    await refreshProfile();

    closeCreateModal();

    showToast("Your group has been created!");
}


// ============================================================
// 16. CREATE FORM SUBMISSION
// ============================================================

getElement("createForm")?.addEventListener(
    "submit",
    async event => {
        event.preventDefault();

        const button = getElement("submitCreate");

        clearError("createError");

        setButtonLoading(button, true, "Publishing...");

        try {
            if (activeCreateType === "post") {
                await createPost();
            } else if (activeCreateType === "story") {
                await createStory();
            } else if (activeCreateType === "group") {
                await createGroup();
            }
        } catch (error) {
            console.error("Create content error:", error);

            showError(
                "createError",
                "Something went wrong. Please try again."
            );
        } finally {
            setButtonLoading(button, false);
        }
    }
);


// ============================================================
// 17. LIKE POSTS
// ============================================================

async function toggleLike(postId) {
    const postRef = doc(db, "posts", postId);

    try {
        await runTransaction(db, async transaction => {
            const snapshot = await transaction.get(postRef);

            if (!snapshot.exists()) {
                throw new Error("POST_NOT_FOUND");
            }

            const data = snapshot.data();
            const likes = data.likes || [];

            if (likes.includes(currentUser.uid)) {
                transaction.update(postRef, {
                    likes: arrayRemove(currentUser.uid)
                });
            } else {
                transaction.update(postRef, {
                    likes: arrayUnion(currentUser.uid)
                });
            }
        });
    } catch (error) {
        console.error("Like error:", error);
        showToast("Unable to update your like.");
    }
}


// ============================================================
// 18. COMMENTS
// ============================================================

async function openComments(postId) {
    const section = getElement(`comments-${postId}`);

    if (!section) return;

    if (!section.hidden) {
        hideElement(section);
        return;
    }

    showElement(section);

    section.innerHTML = `
        <p class="comment-loading">Loading comments...</p>
    `;

    try {
        const commentsQuery = query(
            collection(db, "posts", postId, "comments"),
            orderBy("createdAt", "asc"),
            limit(50)
        );

        const snapshot = await getDocs(commentsQuery);

        const comments = snapshot.docs.map(item => ({
            id: item.id,
            ...item.data()
        }));

        section.innerHTML = `
            <div class="comments-list">
                ${
                    comments.length
                        ? comments.map(comment => `
                            <div class="comment-item">
                                ${avatarHTML(
                                    comment.avatar,
                                    comment.displayName || comment.username,
                                    "small"
                                )}

                                <div class="comment-body">
                                    <strong>
                                        ${escapeHTML(
                                            comment.displayName ||
                                            comment.username ||
                                            "Member"
                                        )}
                                    </strong>

                                    <p>${escapeHTML(comment.content || "")}</p>
                                </div>
                            </div>
                        `).join("")
                        : `
                            <p class="comments-empty">
                                No comments yet. Start the conversation.
                            </p>
                        `
                }
            </div>

            <form class="comment-form" data-post-id="${escapeHTML(postId)}">

                <input
                    type="text"
                    name="comment"
                    maxlength="1000"
                    placeholder="Write a comment..."
                    required>

                <button type="submit">Send</button>

            </form>
        `;

        section.querySelector("form")?.addEventListener(
            "submit",
            async event => {
                event.preventDefault();

                const form = event.currentTarget;
                const input = form.elements.comment;
                const content = input.value.trim();

                if (!content) return;

                const button = form.querySelector("button");
                button.disabled = true;

                try {
                    await addDoc(
                        collection(db, "posts", postId, "comments"),
                        {
                            uid: currentUser.uid,
                            username: currentProfile.username,
                            displayName: currentProfile.displayName,
                            avatar: currentProfile.avatar || "",
                            content,
                            createdAt: serverTimestamp()
                        }
                    );

                    await updateDoc(
                        doc(db, "posts", postId),
                        {
                            commentsCount: increment(1),
                            commentCount: increment(1)
                        }
                    );

                    input.value = "";

                    showToast("Comment added.");

                    await openComments(postId);

                } catch (error) {
                    console.error(error);
                    showToast("Unable to add comment.");
                } finally {
                    button.disabled = false;
                }
            }
        );

    } catch (error) {
        console.error("Comments error:", error);

        section.innerHTML = `
            <p class="comments-empty">
                Unable to load comments.
            </p>
        `;
    }
}


// ============================================================
// 19. DELETE POSTS
// ============================================================

async function deletePost(postId) {
    const post = cachedPosts.find(item => item.id === postId);

    if (!post) return;

    const ownerId = post.authorId || post.uid;

    if (ownerId !== currentUser.uid) {
        showToast("You can only delete your own posts.");
        return;
    }

    if (!confirm("Delete this post permanently?")) {
        return;
    }

    try {
        await deleteDoc(doc(db, "posts", postId));

        await updateDoc(
            doc(db, "users", currentUser.uid),
            {
                postCount: increment(-1)
            }
        );

        await refreshProfile();

        showToast("Post deleted.");

    } catch (error) {
        console.error(error);
        showToast("Unable to delete this post.");
    }
}


// ============================================================
// 20. SHARE POSTS
// ============================================================

async function sharePost(postId) {
    const url = new URL(window.location.href);

    url.searchParams.set("post", postId);

    try {
        if (navigator.share) {
            await navigator.share({
                title: "IQRANIX Community",
                text: "Check out this community post.",
                url: url.href
            });
        } else if (navigator.clipboard) {
            await navigator.clipboard.writeText(url.href);
            showToast("Post link copied.");
        } else {
            showToast("Sharing is not supported on this browser.");
        }

        await updateDoc(
            doc(db, "posts", postId),
            {
                shares: increment(1)
            }
        );

    } catch (error) {
        if (error.name !== "AbortError") {
            console.error(error);
            showToast("Unable to share this post.");
        }
    }
}


// ============================================================
// 21. POST ACTION DELEGATION
// ============================================================

getElement("feedContainer")?.addEventListener(
    "click",
    async event => {
        const button = event.target.closest("[data-action]");

        if (!button) return;

        const action = button.dataset.action;
        const id = button.dataset.id;

        if (!id) return;

        if (action === "like-post") {
            await toggleLike(id);
        }

        if (action === "show-comments") {
            await openComments(id);
        }

        if (action === "delete-post") {
            await deletePost(id);
        }

        if (action === "share-post") {
            await sharePost(id);
        }
    }
);


// ============================================================
// 22. STORIES LISTENER
// ============================================================

function startStoriesListener() {
    if (storiesUnsubscribe) {
        storiesUnsubscribe();
    }

    const storiesQuery = query(
        collection(db, "stories"),
        orderBy("createdAt", "desc"),
        limit(60)
    );

    storiesUnsubscribe = onSnapshot(
        storiesQuery,
        snapshot => {
            const now = Date.now();

            const stories = snapshot.docs
                .map(item => ({
                    id: item.id,
                    ...item.data()
                }))
                .filter(story => {
                    if (!story.expiresAt) return true;

                    const expiry = story.expiresAt.toDate
                        ? story.expiresAt.toDate().getTime()
                        : new Date(story.expiresAt).getTime();

                    return expiry > now;
                });

            renderStories(stories);
        },
        error => {
            console.error("Stories listener error:", error);
        }
    );
}

function renderStories(stories) {
    const container = getElement("storiesContainer");

    if (!container) return;

    const ownStories = stories.filter(
        story => story.ownerId === currentUser.uid
    );

    const otherStories = stories.filter(
        story => story.ownerId !== currentUser.uid
    );

    container.innerHTML = `
        <div class="story-item story-add"
             data-action="new-story">

            <div class="story-ring">
                <div class="story-ring-inner">
                    <span class="story-add-icon">+</span>
                </div>
            </div>

            <span class="story-name">Your story</span>
        </div>

        ${
            ownStories.length
                ? `
                    <div class="story-item"
                         data-story-id="${escapeHTML(ownStories[0].id)}">

                        <div class="story-ring">
                            <div class="story-ring-inner">
                                ${avatarHTML(
                                    currentProfile.avatar,
                                    currentProfile.displayName
                                )}
                            </div>
                        </div>

                        <span class="story-name">Your story</span>
                    </div>
                `
                : ""
        }

        ${otherStories.map(story => `
            <div class="story-item"
                 data-story-id="${escapeHTML(story.id)}">

                <div class="story-ring">
                    <div class="story-ring-inner">
                        ${avatarHTML(
                            story.ownerAvatar,
                            story.ownerName
                        )}
                    </div>
                </div>

                <span class="story-name">
                    ${escapeHTML(story.ownerUsername || "Member")}
                </span>
            </div>
        `).join("")}
    `;
}

getElement("storiesContainer")?.addEventListener(
    "click",
    event => {
        const newStory = event.target.closest(
            "[data-action='new-story']"
        );

        if (newStory) {
            openCreateModal("story");
            return;
        }

        const storyItem = event.target.closest("[data-story-id]");

        if (storyItem) {
            openStory(storyItem.dataset.storyId);
        }
    }
);

async function openStory(storyId) {
    try {
        const snapshot = await getDoc(
            doc(db, "stories", storyId)
        );

        if (!snapshot.exists()) {
            showToast("This story is no longer available.");
            return;
        }

        const story = snapshot.data();

        const expiry = story.expiresAt?.toDate
            ? story.expiresAt.toDate().getTime()
            : new Date(story.expiresAt).getTime();

        if (expiry && expiry < Date.now()) {
            showToast("This story has expired.");
            return;
        }

        if (story.ownerId !== currentUser.uid) {
            await updateDoc(
                doc(db, "stories", storyId),
                {
                    viewers: arrayUnion(currentUser.uid)
                }
            );
        }

        alert(
            `${story.ownerName || "IQRANIX Member"}\n\n${story.text || ""}`
        );

    } catch (error) {
        console.error(error);
        showToast("Unable to open this story.");
    }
}


// ============================================================
// 23. GROUPS LISTENER
// ============================================================

function startGroupsListener() {
    if (groupsUnsubscribe) {
        groupsUnsubscribe();
    }

    const groupsQuery = query(
        collection(db, "groups"),
        orderBy("createdAt", "desc"),
        limit(50)
    );

    groupsUnsubscribe = onSnapshot(
        groupsQuery,
        snapshot => {
            const groups = snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }));

            renderGroups(groups);
        },
        error => {
            console.error("Groups listener error:", error);

            setHTML(
                "allGroupsContainer",
                createEmptyState(
                    "Groups unavailable",
                    "Unable to load community groups."
                )
            );
        }
    );
}

function renderGroups(groups) {
    const container = getElement("allGroupsContainer");

    if (!container) return;

    if (!groups.length) {
        container.innerHTML = createEmptyState(
            "No groups yet",
            "Create the first IQRANIX community group.",
            "◎"
        );

        return;
    }

    container.innerHTML = `
        <div class="groups-grid">
            ${groups.map(group => {
                const members = group.members || [];
                const joined = members.includes(currentUser.uid);

                return `
                    <article class="group-card">

                        <div class="group-icon">◎</div>

                        <h3>${escapeHTML(group.name)}</h3>

                        <p>
                            ${escapeHTML(
                                group.description ||
                                "A place to connect with the community."
                            )}
                        </p>

                        <div class="group-meta">
                            <span>${escapeHTML(group.category || "General")}</span>
                            <span>${members.length} members</span>
                        </div>

                        <button
                            data-action="toggle-group"
                            data-id="${escapeHTML(group.id)}"
                            data-joined="${joined}">

                            ${joined ? "Leave group" : "Join group"}

                        </button>

                    </article>
                `;
            }).join("")}
        </div>
    `;
}

async function toggleGroup(groupId) {
    const groupRef = doc(db, "groups", groupId);

    try {
        await runTransaction(db, async transaction => {
            const snapshot = await transaction.get(groupRef);

            if (!snapshot.exists()) {
                throw new Error("GROUP_NOT_FOUND");
            }

            const group = snapshot.data();
            const members = group.members || [];

            const joined = members.includes(currentUser.uid);

            const nextMembers = joined
                ? members.filter(id => id !== currentUser.uid)
                : [...members, currentUser.uid];

            transaction.update(groupRef, {
                members: nextMembers,
                memberCount: nextMembers.length
            });
        });

        showToast("Group membership updated.");

    } catch (error) {
        console.error(error);
        showToast("Unable to update group membership.");
    }
}

getElement("allGroupsContainer")?.addEventListener(
    "click",
    event => {
        const button = event.target.closest(
            "[data-action='toggle-group']"
        );

        if (button) {
            toggleGroup(button.dataset.id);
        }
    }
);


// ============================================================
// 24. LEADERBOARD
// ============================================================

function startLeaderboardListener() {
    if (leaderboardUnsubscribe) {
        leaderboardUnsubscribe();
    }

    const usersQuery = query(
        collection(db, "users"),
        orderBy("points", "desc"),
        limit(50)
    );

    leaderboardUnsubscribe = onSnapshot(
        usersQuery,
        snapshot => {
            const users = snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }));

            renderLeaderboard(users);
        },
        error => {
            console.error("Leaderboard error:", error);
        }
    );
}

function renderLeaderboard(users) {
    const container = getElement("fullLeaderboardContainer");

    if (!container) return;

    if (!users.length) {
        container.innerHTML = createEmptyState(
            "Leaderboard is empty",
            "Community members will appear here as they earn points."
        );

        return;
    }

    container.innerHTML = `
        <div class="leaderboard-list">

            ${users.map((user, index) => `
                <div class="leaderboard-item">

                    <div class="leaderboard-rank">
                        ${index + 1}
                    </div>

                    ${avatarHTML(
                        user.avatar || user.photoURL,
                        user.displayName || user.username
                    )}

                    <div class="leaderboard-info">
                        <strong>
                            ${escapeHTML(
                                user.displayName || "IQRANIX Member"
                            )}
                        </strong>

                        <span>
                            @${escapeHTML(user.username || "member")}
                        </span>
                    </div>

                    <div class="leaderboard-points">
                        ${Number(user.points || 0).toLocaleString()} pts
                    </div>

                </div>
            `).join("")}

        </div>
    `;
}


// ============================================================
// 25. PROFILE POSTS
// ============================================================

async function loadMyProfilePosts() {
    const container = getElement("profilePosts");

    if (!container || !currentUser) return;

    try {
        const postsQuery = query(
            collection(db, "posts"),
            where("authorId", "==", currentUser.uid),
            limit(40)
        );

        const snapshot = await getDocs(postsQuery);

        let posts = snapshot.docs.map(item => ({
            id: item.id,
            ...item.data()
        }));

        // Include older posts that use uid instead of authorId.
        if (!posts.length) {
            const olderQuery = query(
                collection(db, "posts"),
                where("uid", "==", currentUser.uid),
                limit(40)
            );

            const olderSnapshot = await getDocs(olderQuery);

            posts = olderSnapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }));
        }

        posts.sort((a, b) => {
            const dateA = a.createdAt?.toMillis?.() || 0;
            const dateB = b.createdAt?.toMillis?.() || 0;

            return dateB - dateA;
        });

        if (!posts.length) {
            container.innerHTML = createEmptyState(
                "No posts yet",
                "Your published posts will appear here."
            );

            return;
        }

        container.innerHTML = posts.map(renderPost).join("");

    } catch (error) {
        console.error("Profile posts error:", error);

        container.innerHTML = createEmptyState(
            "Unable to load posts",
            "Please try again later."
        );
    }
}


// ============================================================
// 26. EDIT PROFILE
// ============================================================

function openEditProfile() {
    const modal = getElement("editProfileModal");

    if (!modal) return;

    showElement(modal);

    if (getElement("editDisplayName")) {
        getElement("editDisplayName").value =
            currentProfile.displayName || "";
    }

    if (getElement("editAvatar")) {
        getElement("editAvatar").value =
            currentProfile.avatar || "";
    }

    if (getElement("editBio")) {
        getElement("editBio").value =
            currentProfile.bio || "";
    }
}

function closeEditProfile() {
    hideElement(getElement("editProfileModal"));
}

getElement("editProfileBtn")?.addEventListener(
    "click",
    openEditProfile
);

getElement("closeEditProfile")?.addEventListener(
    "click",
    closeEditProfile
);

getElement("editProfileForm")?.addEventListener(
    "submit",
    async event => {
        event.preventDefault();

        clearError("editProfileError");

        const displayName =
            getElement("editDisplayName")?.value.trim();

        const avatar =
            getElement("editAvatar")?.value.trim();

        const bio =
            getElement("editBio")?.value.trim();

        if (!displayName || displayName.length < 2) {
            showError(
                "editProfileError",
                "Display name must contain at least 2 characters."
            );

            return;
        }

        if (displayName.length > 40) {
            showError(
                "editProfileError",
                "Display name must be 40 characters or fewer."
            );

            return;
        }

        if (bio.length > 160) {
            showError(
                "editProfileError",
                "Your bio must be 160 characters or fewer."
            );

            return;
        }

        if (avatar && !safeImageURL(avatar)) {
            showError(
                "editProfileError",
                "Please enter a valid image URL beginning with https://."
            );

            return;
        }

        try {
            await updateDoc(
                doc(db, "users", currentUser.uid),
                {
                    displayName,
                    avatar,
                    photoURL: avatar,
                    bio,
                    updatedAt: serverTimestamp()
                }
            );

            await refreshProfile();

            closeEditProfile();

            showToast("Your profile has been updated.");

        } catch (error) {
            console.error(error);

            showError(
                "editProfileError",
                "Unable to update your profile."
            );
        }
    }
);


// ============================================================
// 27. EXPLORE / SEARCH
// ============================================================

async function loadExplorePosts() {
    const container = getElement("explorePostsContainer");

    if (!container) return;

    try {
        const snapshot = await getDocs(
            query(
                collection(db, "posts"),
                orderBy("createdAt", "desc"),
                limit(40)
            )
        );

        const posts = snapshot.docs.map(item => ({
            id: item.id,
            ...item.data()
        }));

        renderExplorePosts(posts);

    } catch (error) {
        console.error("Explore error:", error);

        container.innerHTML = createEmptyState(
            "Explore unavailable",
            "Unable to load community posts."
        );
    }
}

function renderExplorePosts(posts) {
    const container = getElement("explorePostsContainer");

    if (!container) return;

    const withImages = posts.filter(post =>
        safeImageURL(post.imageUrl || post.image)
    );

    if (!withImages.length) {
        container.innerHTML = createEmptyState(
            "Nothing to explore yet",
            "Posts with images will appear here."
        );

        return;
    }

    container.innerHTML = withImages.map(post => {
        const image = safeImageURL(
            post.imageUrl || post.image
        );

        return `
            <div class="explore-post"
                 data-post-id="${escapeHTML(post.id)}">

                <img
                    src="${escapeHTML(image)}"
                    alt="Community post"
                    loading="lazy">

                <div class="explore-post-overlay">
                    ${escapeHTML(post.authorName || post.displayName || "Member")}
                </div>

            </div>
        `;
    }).join("");
}

async function searchExplore(searchTerm) {
    const container = getElement("explorePostsContainer");

    if (!container) return;

    const term = searchTerm.toLowerCase().trim();

    if (!term) {
        await loadExplorePosts();
        return;
    }

    container.innerHTML = createEmptyState(
        "Searching...",
        "Looking through community posts."
    );

    try {
        const snapshot = await getDocs(
            query(
                collection(db, "posts"),
                orderBy("createdAt", "desc"),
                limit(100)
            )
        );

        const posts = snapshot.docs.map(item => ({
            id: item.id,
            ...item.data()
        }));

        const matching = posts.filter(post => {
            const content = (
                post.content ||
                post.text ||
                ""
            ).toLowerCase();

            const author = (
                post.authorName ||
                post.displayName ||
                ""
            ).toLowerCase();

            const username = (
                post.authorUsername ||
                post.username ||
                ""
            ).toLowerCase();

            return (
                content.includes(term) ||
                author.includes(term) ||
                username.includes(term)
            );
        });

        renderExplorePosts(matching);

        if (!matching.length) {
            container.innerHTML = createEmptyState(
                "No results found",
                "Try another name or keyword."
            );
        }

    } catch (error) {
        console.error(error);

        container.innerHTML = createEmptyState(
            "Search unavailable",
            "Please try again."
        );
    }
}

getElement("exploreSearchButton")?.addEventListener(
    "click",
    () => {
        searchExplore(
            getElement("exploreSearchInput")?.value || ""
        );
    }
);

getElement("exploreSearchInput")?.addEventListener(
    "keydown",
    event => {
        if (event.key === "Enter") {
            searchExplore(event.target.value);
        }
    }
);


// ============================================================
// 28. BASIC TEXT MESSAGING
// ============================================================

function makeConversationId(uid1, uid2) {
    return [uid1, uid2].sort().join("__");
}

function startConversationsListener() {
    if (conversationsUnsubscribe) {
        conversationsUnsubscribe();
    }

    const conversationsQuery = query(
        collection(db, "conversations"),
        where("participants", "array-contains", currentUser.uid)
    );

    conversationsUnsubscribe = onSnapshot(
        conversationsQuery,
        snapshot => {
            const conversations = snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }));

            conversations.sort((a, b) => {
                const dateA = a.updatedAt?.toMillis?.() || 0;
                const dateB = b.updatedAt?.toMillis?.() || 0;

                return dateB - dateA;
            });

            renderConversationList(conversations);
        },
        error => {
            console.error("Conversation listener error:", error);

            setHTML(
                "chatList",
                createEmptyState(
                    "Messages unavailable",
                    "Unable to load conversations."
                )
            );
        }
    );
}

function getOtherParticipant(conversation) {
    return (conversation.participants || []).find(
        uid => uid !== currentUser.uid
    );
}

function getParticipantInfo(conversation, uid) {
    const info = conversation.participantInfo || {};

    return info[uid] || {};
}

function renderConversationList(conversations) {
    const container = getElement("chatList");

    if (!container) return;

    if (!conversations.length) {
        container.innerHTML = createEmptyState(
            "No conversations yet",
            "Start a conversation with another IQRANIX member.",
            "✉"
        );

        return;
    }

    container.innerHTML = conversations.map(conversation => {
        const otherUid = getOtherParticipant(conversation);

        const other = getParticipantInfo(
            conversation,
            otherUid
        );

        const name = other.displayName || "IQRANIX Member";

        return `
            <div
                class="chat-list-item ${
                    activeConversationId === conversation.id
                        ? "active"
                        : ""
                }"
                data-conversation-id="${escapeHTML(conversation.id)}">

                ${avatarHTML(other.avatar, name)}

                <div class="chat-list-info">
                    <strong>${escapeHTML(name)}</strong>

                    <p>
                        ${escapeHTML(
                            conversation.lastMessage || "Start chatting"
                        )}
                    </p>
                </div>

                <span class="chat-list-time">
                    ${escapeHTML(formatTime(conversation.updatedAt))}
                </span>

            </div>
        `;
    }).join("");
}

getElement("chatList")?.addEventListener(
    "click",
    event => {
        const item = event.target.closest(
            "[data-conversation-id]"
        );

        if (item) {
            openConversation(item.dataset.conversationId);
        }
    }
);

async function openConversation(conversationId) {
    try {
        const snapshot = await getDoc(
            doc(db, "conversations", conversationId)
        );

        if (!snapshot.exists()) {
            showToast("Conversation not found.");
            return;
        }

        const conversation = snapshot.data();

        if (!conversation.participants?.includes(currentUser.uid)) {
            showToast("You do not have access to this conversation.");
            return;
        }

        activeConversationId = conversationId;
        activeConversationData = conversation;

        const otherUid = getOtherParticipant(conversation);

        const other = getParticipantInfo(
            conversation,
            otherUid
        );

        setText(
            "chatHeaderName",
            other.displayName || "IQRANIX Member"
        );

        setText(
            "chatHeaderStatus",
            `@${other.username || "member"}`
        );

        updateAvatar(
            "chatHeaderAvatar",
            "chatHeaderFallback",
            other.avatar || "",
            other.displayName || "Member"
        );

        showElement(getElement("chatConversationView"));
        hideElement(getElement("chatListView"));

        const layout = $(".messages-layout");

        layout?.classList.add("conversation-open");

        if (messagesUnsubscribe) {
            messagesUnsubscribe();
            messagesUnsubscribe = null;
        }

        const messagesQuery = query(
            collection(
                db,
                "conversations",
                conversationId,
                "messages"
            ),
            orderBy("createdAt", "asc"),
            limit(100)
        );

        messagesUnsubscribe = onSnapshot(
            messagesQuery,
            messageSnapshot => {
                const messages = messageSnapshot.docs.map(item => ({
                    id: item.id,
                    ...item.data()
                }));

                renderMessages(messages);
            },
            error => {
                console.error("Messages listener error:", error);

                setHTML(
                    "chatMessages",
                    createEmptyState(
                        "Messages unavailable",
                        "Unable to load this conversation."
                    )
                );
            }
        );

    } catch (error) {
        console.error("Open conversation error:", error);
        showToast("Unable to open this conversation.");
    }
}

function renderMessages(messages) {
    const container = getElement("chatMessages");

    if (!container) return;

    if (!messages.length) {
        container.innerHTML = `
            <div class="chat-empty-state">
                <div class="empty-icon">✉</div>
                <h3>Start the conversation</h3>
                <p>Send your first message to this member.</p>
            </div>
        `;

        return;
    }

    container.innerHTML = messages.map(message => {
        const own = message.senderId === currentUser.uid;

        return `
            <div class="message-row ${own ? "own" : ""}">

                <div class="message-bubble">

                    ${escapeHTML(message.text || "")}

                    <span class="message-time">
                        ${escapeHTML(formatTime(message.createdAt))}
                    </span>

                </div>

            </div>
        `;
    }).join("");

    const area = getElement("chatMessagesArea");

    if (area) {
        area.scrollTop = area.scrollHeight;
    }
}

async function sendMessage(event) {
    event.preventDefault();

    if (!activeConversationId) {
        showToast("Open a conversation first.");
        return;
    }

    const input = getElement("messageInput");
    const button = getElement("sendMessageBtn");

    const text = input?.value.trim();

    if (!text) return;

    if (text.length > 4000) {
        showToast("Messages must be 4000 characters or fewer.");
        return;
    }

    button.disabled = true;

    try {
        const conversationRef = doc(
            db,
            "conversations",
            activeConversationId
        );

        const messageRef = collection(
            db,
            "conversations",
            activeConversationId,
            "messages"
        );

        await addDoc(messageRef, {
            senderId: currentUser.uid,
            text,
            type: "text",
            createdAt: serverTimestamp()
        });

        await updateDoc(conversationRef, {
            lastMessage: text,
            lastMessageSenderId: currentUser.uid,
            updatedAt: serverTimestamp()
        });

        input.value = "";

    } catch (error) {
        console.error("Send message error:", error);

        showToast("Message could not be sent.");

    } finally {
        button.disabled = false;
        input?.focus();
    }
}

getElement("messageForm")?.addEventListener(
    "submit",
    sendMessage
);


// ============================================================
// 29. START NEW CONVERSATION
// ============================================================

getElement("newMessageBtn")?.addEventListener(
    "click",
    startNewConversation
);

async function startNewConversation() {
    const usernameInput = prompt(
        "Enter the IQRANIX username of the person you want to message:"
    );

    if (!usernameInput) return;

    const username = usernameInput
        .trim()
        .toLowerCase()
        .replace(/^@/, "");

    if (username === currentProfile.username) {
        showToast("You cannot start a conversation with yourself.");
        return;
    }

    try {
        const usernameSnapshot = await getDoc(
            doc(db, "usernames", username)
        );

        if (!usernameSnapshot.exists()) {
            showToast("That username does not exist.");
            return;
        }

        const otherUid = usernameSnapshot.data().uid;

        if (!otherUid || otherUid === currentUser.uid) {
            showToast("Invalid recipient.");
            return;
        }

        const otherUserSnapshot = await getDoc(
            doc(db, "users", otherUid)
        );

        if (!otherUserSnapshot.exists()) {
            showToast("User profile not found.");
            return;
        }

        const otherUser = otherUserSnapshot.data();

        const conversationId = makeConversationId(
            currentUser.uid,
            otherUid
        );

        const conversationRef = doc(
            db,
            "conversations",
            conversationId
        );

        const existing = await getDoc(conversationRef);

        if (!existing.exists()) {
            await setDoc(conversationRef, {
                participants: [
                    currentUser.uid,
                    otherUid
                ],

                participantInfo: {
                    [currentUser.uid]: {
                        displayName: currentProfile.displayName,
                        username: currentProfile.username,
                        avatar: currentProfile.avatar || ""
                    },

                    [otherUid]: {
                        displayName: otherUser.displayName || "Member",
                        username: otherUser.username || username,
                        avatar:
                            otherUser.avatar ||
                            otherUser.photoURL ||
                            ""
                    }
                },

                lastMessage: "",
                lastMessageSenderId: "",

                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp()
            });
        }

        navigateTo("messages");

        await openConversation(conversationId);

    } catch (error) {
        console.error("New conversation error:", error);

        showToast(
            "Unable to start a conversation. Check your Firestore rules."
        );
    }
}


// ============================================================
// 30. MESSAGE SEARCH
// ============================================================

getElement("chatSearchInput")?.addEventListener(
    "input",
    event => {
        const term = event.target.value.toLowerCase().trim();

        $$(".chat-list-item").forEach(item => {
            const text = item.textContent.toLowerCase();

            item.hidden = !text.includes(term);
        });
    }
);


// ============================================================
// 31. CHAT NAVIGATION
// ============================================================

function showChatList() {
    showElement(getElement("chatListView"));
    hideElement(getElement("chatConversationView"));

    $(".messages-layout")?.classList.remove("conversation-open");

    activeConversationId = null;
    activeConversationData = null;

    if (messagesUnsubscribe) {
        messagesUnsubscribe();
        messagesUnsubscribe = null;
    }
}

getElement("backToChats")?.addEventListener(
    "click",
    showChatList
);


// ============================================================
// 32. CHAT FILTERS
// ============================================================

$$("[data-chat-filter]").forEach(button => {
    button.addEventListener("click", () => {
        $$("[data-chat-filter]").forEach(item => {
            item.classList.toggle(
                "active",
                item === button
            );
        });

        // This basic version displays all conversations.
        // A real unread filter requires read-state tracking.
        showToast(
            button.dataset.chatFilter === "unread"
                ? "Unread filtering requires read receipts."
                : "Showing all conversations."
        );
    });
});


// ============================================================
// 33. ATTACHMENTS / CALLS / VOICE NOTES
// ============================================================

// Firebase Storage has not been configured in this script.
// These controls do not pretend to upload files or place calls.

getElement("chatAttachmentBtn")?.addEventListener(
    "click",
    () => {
        showToast(
            "Image attachments require Firebase Storage setup."
        );
    }
);

getElement("chatAttachmentInput")?.addEventListener(
    "change",
    event => {
        event.target.value = "";
        showToast(
            "File uploads are not configured yet."
        );
    }
);

getElement("voiceRecordBtn")?.addEventListener(
    "click",
    () => {
        showToast(
            "Voice messages require audio recording and Firebase Storage setup."
        );
    }
);

getElement("audioCallBtn")?.addEventListener(
    "click",
    () => {
        showToast(
            "Audio calling has not been configured yet."
        );
    }
);

getElement("videoCallBtn")?.addEventListener(
    "click",
    () => {
        showToast(
            "Video calling has not been configured yet."
        );
    }
);


// ============================================================
// 34. LOAD MORE POSTS
// ============================================================

getElement("loadMorePosts")?.addEventListener(
    "click",
    () => {
        showToast(
            "Your latest community posts are already displayed."
        );
    }
);


// ============================================================
// 35. NOTIFICATION BUTTON
// ============================================================

getElement("notificationBtn")?.addEventListener(
    "click",
    () => {
        showToast(
            "Notifications will be available when notification features are connected."
        );
    }
);


// ============================================================
// 36. CLOSE MENUS WHEN CLICKING OUTSIDE
// ============================================================

document.addEventListener("click", event => {
    const accountMenu = getElement("accountMenu");

    const accountToggle = getElement("accountToggle");
    const mobileToggle = getElement("mobileAccountToggle");

    if (
        accountMenu &&
        !accountMenu.hidden &&
        !accountMenu.contains(event.target) &&
        !accountToggle?.contains(event.target) &&
        !mobileToggle?.contains(event.target)
    ) {
        closeAccountMenu();
    }
});


// ============================================================
// 37. MODAL BACKDROP CLOSING
// ============================================================

getElement("createModal")?.addEventListener(
    "click",
    event => {
        if (
            event.target.classList.contains(
                "create-modal-backdrop"
            )
        ) {
            closeCreateModal();
        }
    }
);

getElement("editProfileModal")?.addEventListener(
    "click",
    event => {
        if (
            event.target === getElement("editProfileModal")
        ) {
            closeEditProfile();
        }
    }
);


// ============================================================
// 38. KEYBOARD SUPPORT
// ============================================================

document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
        closeCreateModal();
        closeEditProfile();
        closeAccountMenu();
        closeSearchPanel();
    }
});


// ============================================================
// 39. CLEANUP
// ============================================================

window.addEventListener("beforeunload", () => {
    feedUnsubscribe?.();
    storiesUnsubscribe?.();
    groupsUnsubscribe?.();
    leaderboardUnsubscribe?.();
    conversationsUnsubscribe?.();
    messagesUnsubscribe?.();
});


// ============================================================
// 40. INITIAL UI STATE
// ============================================================

hideElement(getElement("accountMenu"));
hideElement(getElement("searchPanel"));

console.log("IQRANIX Community JavaScript loaded.");
