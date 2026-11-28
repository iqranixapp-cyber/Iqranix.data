// ============================================================
// IQRANIX COMMUNITY
// Firebase Authentication + Firestore
// Firebase JS SDK 12.17.1
// ============================================================


// ============================================================
// 1. FIREBASE IMPORTS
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
    query,
    orderBy,
    limit,
    onSnapshot
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


// ============================================================
// 2. CONFIGURATION
// ============================================================

const DEFAULT_AVATAR = "assets/default-avatar.png";

const COLLECTIONS = {
    users: "users",
    posts: "posts",
    stories: "stories",
    groups: "groups"
};

const PAGES = {
    login: "login.html",
    username: "create-username.html",
    profile: "profile.html",
    groups: "groups.html",
    messages: "messages.html",
    reels: "reels.html",
    leaderboard: "leaderboard.html",
    saved: "saved-posts.html",
    notifications: "notifications.html",
    settings: "settings.html",
    help: "help.html",
    createPost: "post-create.html",
    createStory: "story-create.html",
    createReel: "create-reel.html"
};


// ============================================================
// 3. DOM ELEMENTS
// ============================================================

const app = document.getElementById("communityApp");

const loader = document.getElementById("communityAccessLoader");

const loaderMessage = document.getElementById("loaderMessage");

const welcomeUsername = document.getElementById("welcomeUsername");

const profileAvatar = document.getElementById("profileAvatar");

const quickPostAvatar = document.getElementById("quickPostAvatar");

const menuAvatar = document.getElementById("menuAvatar");

const menuUsername = document.getElementById("menuUsername");

const menuHandle = document.getElementById("menuHandle");

const storiesContainer = document.getElementById("storiesContainer");

const communityGroups = document.getElementById("communityGroups");

const communityFeed = document.getElementById("communityFeed");

const communityToast = document.getElementById("communityToast");

const toastIcon = document.getElementById("toastIcon");

const toastMessage = document.getElementById("toastMessage");


// ============================================================
// 4. APPLICATION STATE
// ============================================================

let currentUser = null;

let currentProfile = null;

let communityInitialised = false;

let authenticationCheckRunning = false;

let feedPosts = [];

let feedGroups = [];

let feedStories = [];

let activeFeedTab = "all";

let activeFilter = "all";

let toastTimeout = null;

let unsubscribePosts = null;

let unsubscribeGroups = null;

let unsubscribeStories = null;


// ============================================================
// 5. GENERAL HELPERS
// ============================================================

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => {
        const entities = {
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#039;"
        };

        return entities[character];
    });
}


function safeImageURL(value) {
    if (typeof value !== "string" || !value.trim()) {
        return DEFAULT_AVATAR;
    }

    const url = value.trim();

    if (
        url.startsWith("https://") ||
        url.startsWith("http://") ||
        url.startsWith("data:image/")
    ) {
        return url;
    }

    return DEFAULT_AVATAR;
}


function getDateValue(value) {
    if (!value) return 0;

    if (typeof value.toMillis === "function") {
        return value.toMillis();
    }

    if (typeof value.toDate === "function") {
        return value.toDate().getTime();
    }

    if (value instanceof Date) {
        return value.getTime();
    }

    const parsed = new Date(value).getTime();

    return Number.isNaN(parsed) ? 0 : parsed;
}


function formatPostDate(value) {
    const timestamp = getDateValue(value);

    if (!timestamp) return "Recently";

    const date = new Date(timestamp);

    const now = Date.now();

    const difference = now - timestamp;

    const minute = 60 * 1000;
    const hour = 60 * minute;
    const day = 24 * hour;

    if (difference < minute) return "Just now";

    if (difference < hour) {
        return Math.floor(difference / minute) + "m ago";
    }

    if (difference < day) {
        return Math.floor(difference / hour) + "h ago";
    }

    if (difference < 7 * day) {
        return Math.floor(difference / day) + "d ago";
    }

    return date.toLocaleDateString();
}


function redirectTo(page) {
    window.location.replace(page);
}


function setAvatar(element, image) {
    if (!element) return;

    element.src = safeImageURL(image);

    element.onerror = () => {
        element.onerror = null;
        element.src = DEFAULT_AVATAR;
    };
}


function showToast(message, type = "info") {
    if (!communityToast) return;

    clearTimeout(toastTimeout);

    const icons = {
        success: "fa-circle-check",
        error: "fa-circle-exclamation",
        info: "fa-circle-info",
        warning: "fa-triangle-exclamation"
    };

    const icon = icons[type] || icons.info;

    if (toastIcon) {
        toastIcon.innerHTML = `<i class="fa-solid ${icon}"></i>`;
    }

    if (toastMessage) {
        toastMessage.textContent = message;
    }

    communityToast.classList.remove("hidden");

    toastTimeout = setTimeout(() => {
        communityToast.classList.add("hidden");
    }, 3500);
}


// ============================================================
// 6. LOADER MANAGEMENT
// ============================================================

function showLoader(message = "Securing Community...") {
    if (loader) {
        loader.style.display = "flex";
        loader.style.opacity = "1";
        loader.style.visibility = "visible";
    }

    if (loaderMessage) {
        loaderMessage.textContent = message;
    }

    if (app) {
        app.setAttribute("aria-hidden", "true");
    }

    document.body.classList.add("community-locked");

    document.documentElement.classList.add("community-lock");
}


function hideLoader() {
    if (!loader) return;

    loader.style.opacity = "0";
    loader.style.visibility = "hidden";

    setTimeout(() => {
        loader.style.display = "none";
    }, 350);
}


function showAccessError(message) {
    showLoader(message);

    if (!loader) return;

    const content = loader.querySelector(".loader-content");

    if (!content) return;

    let errorButton = document.getElementById("communityRetryButton");

    if (!errorButton) {
        errorButton = document.createElement("button");

        errorButton.id = "communityRetryButton";

        errorButton.type = "button";

        errorButton.textContent = "Try again";

        errorButton.style.cssText = `
            display: block;
            margin: 25px auto 0;
            padding: 12px 28px;
            border: none;
            border-radius: 12px;
            background: #13b981;
            color: #07131f;
            font-size: 13px;
            font-weight: 800;
            cursor: pointer;
        `;

        errorButton.addEventListener("click", () => {
            window.location.reload();
        });

        content.appendChild(errorButton);
    }
}


// ============================================================
// 7. AUTHENTICATION AND USERNAME VERIFICATION
// ============================================================

async function verifyCommunityIdentity(user) {

    showLoader("Verifying your IQRANIX account...");

    try {

        const userReference = doc(
            db,
            COLLECTIONS.users,
            user.uid
        );

        const userSnapshot = await getDoc(userReference);

        // ----------------------------------------------------
        // NEW USER: PROFILE DOCUMENT DOES NOT EXIST
        // ----------------------------------------------------

        if (!userSnapshot.exists()) {

            redirectTo(PAGES.username);

            return false;
        }

        const profile = userSnapshot.data();

        const username = (
            typeof profile.username === "string"
                ? profile.username.trim()
                : ""
        );

        // ----------------------------------------------------
        // USER HAS NO IQRANIX USERNAME
        // ----------------------------------------------------

        if (!username) {

            redirectTo(PAGES.username);

            return false;
        }

        // ----------------------------------------------------
        // COMMUNITY ACCESS CHECK
        // ----------------------------------------------------

        if (profile.communityAccess === false) {

            redirectTo(PAGES.username);

            return false;
        }

        // ----------------------------------------------------
        // USER IS VERIFIED
        // ----------------------------------------------------

        currentUser = user;

        currentProfile = profile;

        communityInitialised = true;

        unlockCommunity();

        initialiseCommunity();

        return true;

    } catch (error) {

        console.error(
            "IQRANIX identity verification failed:",
            error
        );

        showAccessError(
            "Unable to verify your account. Check your connection and try again."
        );

        return false;
    }
}


// ============================================================
// 8. UNLOCK COMMUNITY
// ============================================================

function unlockCommunity() {

    if (!app) {
        console.error("Community application element not found.");
        return;
    }

    document.body.classList.remove("community-locked");

    document.documentElement.classList.remove("community-lock");

    app.setAttribute("aria-hidden", "false");

    hideLoader();
}


// ============================================================
// 9. UPDATE USER INTERFACE
// ============================================================

function updateUserInterface() {

    if (!currentUser) return;

    const profile = currentProfile || {};

    const username =
        profile.username ||
        "Member";

    const displayName =
        profile.displayName ||
        profile.name ||
        username;

    const avatar =
        profile.photoURL ||
        profile.avatar ||
        currentUser.photoURL ||
        DEFAULT_AVATAR;

    if (welcomeUsername) {
        welcomeUsername.textContent = displayName;
    }

    if (menuUsername) {
        menuUsername.textContent = displayName;
    }

    if (menuHandle) {
        menuHandle.textContent = "@" + username;
    }

    setAvatar(profileAvatar, avatar);

    setAvatar(quickPostAvatar, avatar);

    setAvatar(menuAvatar, avatar);
}


// ============================================================
// 10. INITIALISE COMMUNITY
// ============================================================

function initialiseCommunity() {

    if (communityInitialised === false) {
        return;
    }

    updateUserInterface();

    setupNavigation();

    setupCreateSheet();

    setupSearch();

    setupFeedTabs();

    setupFilters();

    setupCommunityMenu();

    setupLogout();

    setupKeyboardControls();

    loadCommunityGroups();

    loadCommunityStories();

    loadCommunityPosts();

    console.log("IQRANIX Community initialised successfully.");
}


// ============================================================
// 11. NAVIGATION
// ============================================================

function navigateTo(page) {
    if (!page) return;

    window.location.href = page;
}


function setupNavigation() {

    const navigation = {

        profileMiniBtn: PAGES.profile,

        bottomProfileBtn: PAGES.profile,

        menuProfileBtn: PAGES.profile,

        groupsBtn: PAGES.groups,

        viewGroupsBtn: PAGES.groups,

        menuGroups: PAGES.groups,

        bottomGroups: PAGES.groups,

        leaderboardBtn: PAGES.leaderboard,

        menuLeaderboard: PAGES.leaderboard,

        reelsBtn: PAGES.reels,

        menuReels: PAGES.reels,

        bottomMessages: PAGES.messages,

        menuMessages: PAGES.messages,

        savedPostsMenu: PAGES.saved,

        notificationBtn: PAGES.notifications,

        notificationsMenu: PAGES.notifications,

        menuSettings: PAGES.settings,

        menuHelp: PAGES.help
    };

    Object.entries(navigation).forEach(([id, page]) => {

        const element = document.getElementById(id);

        if (!element) return;

        element.addEventListener("click", () => {
            navigateTo(page);
        });
    });

    const homeButton = document.getElementById("bottomHome");

    if (homeButton) {
        homeButton.addEventListener("click", () => {
            window.scrollTo({
                top: 0,
                behavior: "smooth"
            });
        });
    }

    const storiesButton = document.getElementById("watchStories");

    if (storiesButton) {
        storiesButton.addEventListener("click", () => {
            navigateTo("stories.html");
        });
    }

    const quickPostButton = document.getElementById("quickPostButton");

    const quickPostImage = document.getElementById("quickPostImage");

    if (quickPostButton) {
        quickPostButton.addEventListener("click", openCreateSheet);
    }

    if (quickPostImage) {
        quickPostImage.addEventListener("click", openCreateSheet);
    }
}


// ============================================================
// 12. CREATE ACTION SHEET
// ============================================================

function setupCreateSheet() {

    const overlay = document.getElementById("actionOverlay");

    const openButton = document.getElementById("bottomCreate");

    const closeButton = document.getElementById("closeActions");

    const postButton = document.getElementById("addPostOption");

    const storyButton = document.getElementById("addStoryOption");

    const reelButton = document.getElementById("createReelOption");

    if (openButton) {
        openButton.addEventListener("click", openCreateSheet);
    }

    if (closeButton) {
        closeButton.addEventListener("click", closeCreateSheet);
    }

    if (overlay) {
        overlay.addEventListener("click", event => {

            if (event.target === overlay) {
                closeCreateSheet();
            }
        });
    }

    if (postButton) {
        postButton.addEventListener("click", () => {
            navigateTo(PAGES.createPost);
        });
    }

    if (storyButton) {
        storyButton.addEventListener("click", () => {
            navigateTo(PAGES.createStory);
        });
    }

    if (reelButton) {
        reelButton.addEventListener("click", () => {
            navigateTo(PAGES.createReel);
        });
    }
}


function openCreateSheet() {

    const overlay = document.getElementById("actionOverlay");

    if (!overlay) return;

    overlay.classList.remove("hidden");

    document.body.style.overflow = "hidden";
}


function closeCreateSheet() {

    const overlay = document.getElementById("actionOverlay");

    if (!overlay) return;

    overlay.classList.add("hidden");

    document.body.style.overflow = "";
}


// ============================================================
// 13. COMMUNITY MENU
// ============================================================

function setupCommunityMenu() {

    const menu = document.getElementById("communityMenuOverlay");

    const openButton = document.getElementById("menuBtn");

    const closeButton = document.getElementById("communityMenuClose");

    if (openButton) {
        openButton.addEventListener("click", () => {
            openCommunityMenu();
        });
    }

    if (closeButton) {
        closeButton.addEventListener("click", closeCommunityMenu);
    }

    if (menu) {
        menu.addEventListener("click", event => {

            if (event.target === menu) {
                closeCommunityMenu();
            }
        });
    }
}


function openCommunityMenu() {

    const menu = document.getElementById("communityMenuOverlay");

    if (!menu) return;

    menu.classList.remove("hidden");

    document.body.style.overflow = "hidden";
}


function closeCommunityMenu() {

    const menu = document.getElementById("communityMenuOverlay");

    if (!menu) return;

    menu.classList.add("hidden");

    document.body.style.overflow = "";
}


// ============================================================
// 14. LOGOUT
// ============================================================

function setupLogout() {

    const logoutButton = document.getElementById("logoutBtn");

    if (!logoutButton) return;

    logoutButton.addEventListener("click", async () => {

        try {

            logoutButton.disabled = true;

            logoutButton.textContent = "Signing out...";

            await signOut(auth);

            redirectTo(PAGES.login);

        } catch (error) {

            console.error("Logout failed:", error);

            showToast(
                "Unable to sign out. Please try again.",
                "error"
            );

            logoutButton.disabled = false;

            logoutButton.innerHTML = `
                <i class="fa-solid fa-arrow-right-from-bracket"></i>
                Sign out
            `;
        }
    });
}


// ============================================================
// 15. SEARCH
// ============================================================

function setupSearch() {

    const openButton = document.getElementById("communitySearchBtn");

    const searchPanel = document.getElementById("communitySearch");

    const closeButton = document.getElementById("closeSearchBtn");

    const searchInput = document.getElementById("communitySearchInput");

    if (!searchPanel) return;

    if (openButton) {

        openButton.addEventListener("click", () => {

            searchPanel.classList.remove("hidden");

            setTimeout(() => {
                searchInput?.focus();
            }, 100);
        });
    }

    if (closeButton) {

        closeButton.addEventListener("click", () => {

            searchPanel.classList.add("hidden");

            if (searchInput) {
                searchInput.value = "";
            }

            filterPostsBySearch("");
        });
    }

    if (searchInput) {

        searchInput.addEventListener("input", event => {

            filterPostsBySearch(event.target.value);
        });
    }
}


function filterPostsBySearch(searchValue) {

    const search = searchValue.trim().toLowerCase();

    const cards = document.querySelectorAll(".post-card");

    cards.forEach(card => {

        const text = card.textContent.toLowerCase();

        card.style.display = text.includes(search) ? "" : "none";
    });
}


// ============================================================
// 16. FEED TABS
// ============================================================

function setupFeedTabs() {

    const tabs = document.querySelectorAll(".feed-tab");

    tabs.forEach(tab => {

        tab.addEventListener("click", () => {

            tabs.forEach(item => {
                item.classList.remove("active");
            });

            tab.classList.add("active");

            activeFeedTab = tab.dataset.tab || "all";

            if (activeFeedTab === "following") {

                showToast(
                    "Following feed is coming soon.",
                    "info"
                );

                return;
            }

            if (activeFeedTab === "groups") {

                showToast(
                    "Group feed is coming soon.",
                    "info"
                );

                return;
            }

            renderPosts();
        });
    });
}


// ============================================================
// 17. FEED FILTERS
// ============================================================

function setupFilters() {

    const filterButton = document.getElementById("filterBtn");

    const filterPanel = document.getElementById("communityFilterPanel");

    const filterOptions = document.querySelectorAll(".filter-option");

    if (filterButton && filterPanel) {

        filterButton.addEventListener("click", () => {

            filterPanel.classList.toggle("hidden");
        });
    }

    filterOptions.forEach(option => {

        option.addEventListener("click", () => {

            filterOptions.forEach(item => {
                item.classList.remove("active");
            });

            option.classList.add("active");

            activeFilter = option.dataset.filter || "all";

            renderPosts();
        });
    });
}


// ============================================================
// 18. LOAD COMMUNITY GROUPS
// ============================================================

function loadCommunityGroups() {

    if (unsubscribeGroups) {
        unsubscribeGroups();
    }

    const groupsQuery = query(
        collection(db, COLLECTIONS.groups),
        orderBy("createdAt", "desc"),
        limit(6)
    );

    unsubscribeGroups = onSnapshot(
        groupsQuery,

        snapshot => {

            feedGroups = snapshot.docs.map(document => ({
                id: document.id,
                ...document.data()
            }));

            renderGroups();

            updateCounter(
                "communityGroupsCount",
                snapshot.size
            );
        },

        error => {

            console.error("Groups loading failed:", error);

            if (communityGroups) {
                communityGroups.innerHTML = `
                    <div class="groups-loading">
                        Unable to load groups. Please refresh.
                    </div>
                `;
            }
        }
    );
}


// ============================================================
// 19. RENDER GROUPS
// ============================================================

function renderGroups() {

    if (!communityGroups) return;

    if (feedGroups.length === 0) {

        communityGroups.innerHTML = `
            <div class="groups-loading">
                No groups available yet.
            </div>
        `;

        return;
    }

    communityGroups.innerHTML = feedGroups.map(group => {

        const name = escapeHTML(
            group.name || group.title || "Community Group"
        );

        const description = escapeHTML(
            group.description || "Join this community and connect with others."
        );

        const members = Number(group.memberCount || 0);

        const icon = escapeHTML(
            group.icon || "fa-users"
        );

        return `
            <article class="group-card" data-group-id="${escapeHTML(group.id)}">

                <div class="group-icon">
                    <i class="fa-solid ${icon}"></i>
                </div>

                <h3>${name}</h3>

                <p>${description}</p>

                <div class="group-meta">
                    <i class="fa-solid fa-users"></i>
                    <span>${members} members</span>
                </div>

            </article>
        `;

    }).join("");

    communityGroups.querySelectorAll(".group-card").forEach(card => {

        card.addEventListener("click", () => {

            const groupId = card.dataset.groupId;

            navigateTo(
                `${PAGES.groups}?id=${encodeURIComponent(groupId)}`
            );
        });
    });
}


// ============================================================
// 20. LOAD COMMUNITY STORIES
// ============================================================

function loadCommunityStories() {

    if (unsubscribeStories) {
        unsubscribeStories();
    }

    const storiesQuery = query(
        collection(db, COLLECTIONS.stories),
        orderBy("createdAt", "desc"),
        limit(15)
    );

    unsubscribeStories = onSnapshot(
        storiesQuery,

        snapshot => {

            feedStories = snapshot.docs.map(document => ({
                id: document.id,
                ...document.data()
            }));

            renderStories();
        },

        error => {

            console.error("Stories loading failed:", error);

            if (storiesContainer) {
                storiesContainer.innerHTML = `
                    <div class="story-loading">
                        Unable to load stories.
                    </div>
                `;
            }
        }
    );
}


// ============================================================
// 21. RENDER STORIES
// ============================================================

function renderStories() {

    if (!storiesContainer) return;

    const ownStory = `
        <div class="story-item" id="createStoryShortcut">

            <div class="story-avatar story-add">
                <i class="fa-solid fa-plus"></i>
            </div>

            <span>Your story</span>

        </div>
    `;

    const otherStories = feedStories
        .filter(story => story.userId !== currentUser?.uid)
        .map(story => {

            const username = escapeHTML(
                story.username || story.userName || "Member"
            );

            const avatar = escapeHTML(
                safeImageURL(story.userAvatar || story.avatar)
            );

            return `
                <div class="story-item" data-story-id="${escapeHTML(story.id)}">

                    <div class="story-ring">
                        <img src="${avatar}" alt="${username}" loading="lazy">
                    </div>

                    <span>${username}</span>

                </div>
            `;
        })
        .join("");

    storiesContainer.innerHTML = ownStory + otherStories;

    const ownStoryButton = document.getElementById("createStoryShortcut");

    if (ownStoryButton) {
        ownStoryButton.addEventListener("click", () => {
            navigateTo(PAGES.createStory);
        });
    }

    storiesContainer.querySelectorAll("[data-story-id]").forEach(item => {

        item.addEventListener("click", () => {

            const storyId = item.dataset.storyId;

            navigateTo(
                `stories.html?id=${encodeURIComponent(storyId)}`
            );
        });
    });
}


// ============================================================
// 22. LOAD COMMUNITY POSTS
// ============================================================

function loadCommunityPosts() {

    if (unsubscribePosts) {
        unsubscribePosts();
    }

    const postsQuery = query(
        collection(db, COLLECTIONS.posts),
        orderBy("createdAt", "desc"),
        limit(15)
    );

    unsubscribePosts = onSnapshot(
        postsQuery,

        snapshot => {

            feedPosts = snapshot.docs.map(document => ({
                id: document.id,
                ...document.data()
            }));

            renderPosts();

            updateCounter(
                "communityPostsCount",
                snapshot.size
            );
        },

        error => {

            console.error("Posts loading failed:", error);

            if (communityFeed) {
                communityFeed.innerHTML = `
                    <div class="empty-feed">
                        <i class="fa-solid fa-cloud-arrow-down"></i>
                        <h3>Unable to load posts</h3>
                        <p>Please check your connection and refresh.</p>
                    </div>
                `;
            }
        }
    );
}


// ============================================================
// 23. RENDER POSTS
// ============================================================

function renderPosts() {

    if (!communityFeed) return;

    let posts = [...feedPosts];

    if (activeFilter === "recent") {

        posts.sort((a, b) => {
            return getDateValue(b.createdAt) -
                   getDateValue(a.createdAt);
        });
    }

    if (activeFilter === "popular") {

        posts.sort((a, b) => {
            return Number(b.likesCount || 0) -
                   Number(a.likesCount || 0);
        });
    }

    if (posts.length === 0) {

        communityFeed.innerHTML = `
            <div class="empty-feed">
                <i class="fa-regular fa-comments"></i>
                <h3>No posts yet</h3>
                <p>Be the first to share something with the community.</p>
            </div>
        `;

        return;
    }

    communityFeed.innerHTML = posts.map(post => {

        const username = escapeHTML(
            post.username || post.userName || "Member"
        );

        const avatar = escapeHTML(
            safeImageURL(post.userAvatar || post.avatar)
        );

        const content = escapeHTML(
            post.content || post.text || ""
        );

        const image = post.imageURL || post.imageUrl || post.image || "";

        const safePostImage = image
            ? escapeHTML(safeImageURL(image))
            : "";

        const likes = Number(post.likesCount || 0);

        const comments = Number(post.commentsCount || 0);

        const date = escapeHTML(
            formatPostDate(post.createdAt)
        );

        const imageHTML = safePostImage
            ? `
                <img
                    class="post-image"
                    src="${safePostImage}"
                    alt="Post image"
                    loading="lazy"
                >
            `
            : "";

        return `
            <article class="post-card" data-post-id="${escapeHTML(post.id)}">

                <div class="post-header">

                    <img
                        class="post-avatar"
                        src="${avatar}"
                        alt="${username}"
                        loading="lazy"
                    >

                    <div class="post-user-info">
                        <strong>${username}</strong>
                        <small>${date}</small>
                    </div>

                    <button
                        type="button"
                        class="post-menu-button"
                        aria-label="Post options"
                        data-post-action="options"
                    >
                        <i class="fa-solid fa-ellipsis"></i>
                    </button>

                </div>

                <div class="post-content">
                    ${content}
                </div>

                ${imageHTML}

                <div class="post-actions">

                    <div class="post-action-group">

                        <button
                            type="button"
                            class="post-action"
                            data-post-action="like"
                        >
                            <i class="fa-regular fa-heart"></i>
                            <span>${likes}</span>
                        </button>

                        <button
                            type="button"
                            class="post-action"
                            data-post-action="comment"
                        >
                            <i class="fa-regular fa-comment"></i>
                            <span>${comments}</span>
                        </button>

                    </div>

                    <button
                        type="button"
                        class="post-action"
                        data-post-action="save"
                    >
                        <i class="fa-regular fa-bookmark"></i>
                    </button>

                </div>

            </article>
        `;

    }).join("");

    setupPostActions();
}


// ============================================================
// 24. POST ACTIONS
// ============================================================

function setupPostActions() {

    const actionButtons = communityFeed.querySelectorAll(
        "[data-post-action]"
    );

    actionButtons.forEach(button => {

        button.addEventListener("click", () => {

            const action = button.dataset.postAction;

            if (action === "like") {

                showToast(
                    "Post likes are being prepared.",
                    "info"
                );

            } else if (action === "comment") {

                showToast(
                    "Comments are coming soon.",
                    "info"
                );

            } else if (action === "save") {

                showToast(
                    "Post saving is coming soon.",
                    "info"
                );

            } else if (action === "options") {

                showToast(
                    "Post options are coming soon.",
                    "info"
                );
            }
        });
    });
}


// ============================================================
// 25. UPDATE COUNTERS
// ============================================================

function updateCounter(elementId, value) {

    const element = document.getElementById(elementId);

    if (!element) return;

    element.textContent = Number(value).toLocaleString();
}


// ============================================================
// 26. KEYBOARD CONTROLS
// ============================================================

function setupKeyboardControls() {

    document.addEventListener("keydown", event => {

        if (event.key === "Escape") {

            closeCreateSheet();

            closeCommunityMenu();

            const search = document.getElementById("communitySearch");

            if (search) {
                search.classList.add("hidden");
            }
        }
    });
}


// ============================================================
// 27. CLEAN UP FIRESTORE LISTENERS
// ============================================================

function cleanupCommunityListeners() {

    if (unsubscribePosts) {
        unsubscribePosts();
        unsubscribePosts = null;
    }

    if (unsubscribeGroups) {
        unsubscribeGroups();
        unsubscribeGroups = null;
    }

    if (unsubscribeStories) {
        unsubscribeStories();
        unsubscribeStories = null;
    }
}


window.addEventListener("pagehide", () => {
    cleanupCommunityListeners();
});


// ============================================================
// 28. FIREBASE AUTHENTICATION STATE
// ============================================================

onAuthStateChanged(auth, async user => {

    if (authenticationCheckRunning) return;

    authenticationCheckRunning = true;

    try {

        // ----------------------------------------------------
        // USER IS NOT SIGNED IN
        // ----------------------------------------------------

        if (!user) {

            cleanupCommunityListeners();

            currentUser = null;

            currentProfile = null;

            communityInitialised = false;

            redirectTo(PAGES.login);

            return;
        }

        // ----------------------------------------------------
        // USER IS SIGNED IN
        // ----------------------------------------------------

        await verifyCommunityIdentity(user);

    } catch (error) {

        console.error(
            "Authentication state error:",
            error
        );

        showAccessError(
            "Something went wrong while opening the community."
        );

    } finally {

        authenticationCheckRunning = false;
    }
});


// ============================================================
// 29. STARTUP
// ============================================================

showLoader("Securing Community...");

console.log("IQRANIX Community script loaded.");
