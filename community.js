
/* ============================================================
   IQRANIX COMMUNITY — COMPLETE JAVASCRIPT
   Firebase SDK 12.17.1

   IMAGES:
   Browser → Cloudflare Worker → R2

   VIDEOS:
   Browser → Cloudflare Worker → Bunny Stream (TUS)

   Bunny Library: 839780

   PRESERVED ARCHITECTURE:
   - Firebase authentication and profile
   - Username setup
   - Share an Athar stories
   - R2 image uploads
   - Bunny video uploads using TUS
   - Live Firestore feed
   - Likes and comments
   - Story viewer and deletion
   - Profile picture story shortcut
   - Post sharing and deletion
   - Discover people
   - Profile editing and tabs
   - Notifications modal placeholder
   - Shared community navigation
   - Viewport-based Bunny video autoplay with single active player
   - One-tap sound enable (browser autoplay policy compliant)
============================================================ */


/* ============================================================
   01. IMPORTS
============================================================ */

import { app, auth, db } from "./firebase-config.js";

// Shared live verification badge system (users/{uid}.verified).
import "./verification.js";

import {
    setFollowing,
    subscribeToFollowingList
} from "./follow-service.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    collection,
    doc,
    getDoc,
    getDocs,
    setDoc,
    updateDoc,
    runTransaction,
    addDoc,
    deleteDoc,
    query,
    where,
    orderBy,
    limit,
    onSnapshot,
    serverTimestamp,
    arrayUnion,
    arrayRemove,
    increment,
    writeBatch
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

import * as tus from
    "https://cdn.jsdelivr.net/npm/tus-js-client@4.3.1/+esm";


/* ============================================================
   02. CONFIGURATION
============================================================ */

const COMMUNITY_MEDIA_WORKER =
    "https://iqranix-community-media.athmanbilal16.workers.dev";

const COMMUNITY_ACTIONS_WORKER =
    "https://iqranix-community-actions.athmanbilal16.workers.dev";

const BUNNY_LIBRARY_ID = "839780";

const BUNNY_PLAYER_BASE =
    "https://player.mediadelivery.net/embed";

const BUNNY_TUS_ENDPOINT =
    "https://video.bunnycdn.com/tusupload";

const MAX_IMAGE_SIZE = 15 * 1024 * 1024;
const MAX_VIDEO_SIZE = 50 * 1024 * 1024;

const STORY_DURATION = 24 * 60 * 60 * 1000;

const COMMUNITY_ENTRY_KEY =
    "iqranix_community_entered";

const BUNNY_CHUNK_SIZE = 1 * 1024 * 1024;

const BUNNY_RETRY_DELAYS = [
    0, 3000, 5000, 10000, 20000
];


/* ============================================================
   03. DOM HELPERS
============================================================ */

const $ = id => document.getElementById(id);

(function loadIqranixVerificationStyles() {
    const stylesheetId = "iqranix-global-verification-css";
    if (document.getElementById(stylesheetId)) return;

    const stylesheet = document.createElement("link");
    stylesheet.id = stylesheetId;
    stylesheet.rel = "stylesheet";
    stylesheet.href = "./verification.css";
    document.head.appendChild(stylesheet);
})();

function addEvent(id, event, callback) {
    const element = $(id);

    if (!element || element.dataset.eventInitialized) {
        return;
    }

    element.dataset.eventInitialized = "true";
    element.addEventListener(event, callback);
}

function setText(id, value) {
    const element = $(id);

    if (element) {
        element.textContent = value ?? "";
    }
}

function escapeHTML(value = "") {
    return String(value).replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
}

function getDisplayName(profile) {
    return profile?.displayName ||
        profile?.name ||
        "IQRANIX Member";
}

function getAvatar(profile) {
    return profile?.avatar ||
        profile?.photoURL ||
        "https://ui-avatars.com/api/?name=IQRANIX&background=102B59&color=ffffff";
}

function showToast(message) {
    const toast = $("toast");

    if (!toast) {
        console.log("IQRANIX:", message);
        return;
    }

    toast.textContent = message;
    toast.classList.add("show");

    clearTimeout(showToast.timer);

    showToast.timer = setTimeout(() => {
        toast.classList.remove("show");
    }, 2800);
}

function openModal(modal) {
    if (!modal) return;

    modal.hidden = false;
    modal.classList.add("active");
}

function closeModal(modal) {
    if (!modal) return;

    if (modal.id === "commentsModal") {
        stopCommentsListener();
    }

    if (modal.id === "storyModal") {
        stopStoryVideo();

        // Restore the page scroll state after leaving the full-screen viewer.
        if (document.body.dataset.storyPreviousOverflow !== undefined) {
            document.body.style.overflow =
                document.body.dataset.storyPreviousOverflow;
            delete document.body.dataset.storyPreviousOverflow;
        }
    }

    modal.classList.remove("active");
    modal.hidden = true;
}

function getDateValue(value) {
    if (!value) return null;

    if (typeof value.toDate === "function") {
        return value.toDate();
    }

    const date = new Date(value);

    return Number.isNaN(date.getTime()) ? null : date;
}

function getTimeAgo(timestamp) {
    const date = getDateValue(timestamp);

    if (!date) return "Just now";

    const seconds = Math.floor(
        (Date.now() - date.getTime()) / 1000
    );

    if (seconds < 60) return "Just now";

    const minutes = Math.floor(seconds / 60);

    if (minutes < 60) return `${minutes}m ago`;

    const hours = Math.floor(minutes / 60);

    if (hours < 24) return `${hours}h ago`;

    const days = Math.floor(hours / 24);

    if (days < 7) return `${days}d ago`;

    return date.toLocaleDateString();
}

function getSafeMediaUrl(value) {
    if (!value) return "";

    try {
        const url = new URL(value);

        if (
            url.protocol !== "https:" &&
            url.protocol !== "http:"
        ) {
            return "";
        }

        return url.href;

    } catch {
        return "";
    }
}

function isOwnContent(item) {
    return item?.uid === currentUser?.uid;
}


/* ============================================================
   04. APPLICATION STATE
============================================================ */

const loader = $("communityAccessLoader");
const authRequired = $("authRequired");
const communityApp = $("communityApp");

const usernameModal = $("usernameModal");
const createModal = $("createModal");
const editProfileModal = $("editProfileModal");
const storyModal = $("storyModal");

let currentUser = null;
let currentProfile = null;

let posts = [];
let stories = [];
let users = [];

// Canonical follow state shared with Account, Member and Reels pages.
let followingIds = new Set();
let stopFollowingList = null;
let followRequests = new Set();

// A post opened from a shared URL is tracked separately from the normal
// 60-post feed so older posts can still be opened without changing feed order.
let sharedPost = null;
let sharedPostId = new URLSearchParams(window.location.search).get("post");
let sharedPostContentSignature = "";
let sharedPostHasScrolled = false;

let listeners = [];

let currentCreateType = "post";

let initialized = false;
let uploadingPost = false;
let uploadingStory = false;

let activeCommentPostId = null;
let activeCommentUnsubscribe = null;

let activeStory = null;

let postFileInput = $("postFileInput");
let storyFileInput = $("storyFileInput");

// Prevent an older authentication request from completing
// after a newer authentication state has already arrived.
let authStateVersion = 0;

// Bunny Player.js instances are managed centrally so only one community
// video can play at a time. Audible autoplay is enabled after the viewer's
// first explicit tap, as required by modern mobile browsers.
let bunnyPlayerScriptPromise = null;
let bunnyPlayers = new WeakMap();
let bunnyAudioEnabled = false;
let activeBunnyFrame = null;
let bunnyVideoObserver = null;


/* ============================================================
   05. COMMUNITY ENTRY LOADER
============================================================ */

function hasEnteredCommunity() {
    try {
        return sessionStorage.getItem(
            COMMUNITY_ENTRY_KEY
        ) === "true";

    } catch (error) {
        console.warn(error);
        return false;
    }
}

function markCommunityEntered() {
    try {
        sessionStorage.setItem(
            COMMUNITY_ENTRY_KEY,
            "true"
        );

    } catch (error) {
        console.warn(error);
    }
}


/* ============================================================
   06. FIRESTORE LISTENER CLEANUP
============================================================ */

function stopListeners() {
    if (stopFollowingList) {
        try { stopFollowingList(); } catch (error) {
            console.error("Following listener cleanup:", error);
        }
        stopFollowingList = null;
    }

    listeners.forEach(unsubscribe => {
        try {
            unsubscribe();
        } catch (error) {
            console.error("Listener cleanup:", error);
        }
    });

    listeners = [];
}

function stopCommentsListener() {
    if (activeCommentUnsubscribe) {
        activeCommentUnsubscribe();
        activeCommentUnsubscribe = null;
    }

    activeCommentPostId = null;
}

function stopStoryVideo() {
    const frame = $("storyViewerContent")
        ?.querySelector("iframe");

    if (frame) {
        const player = bunnyPlayers.get(frame);
        try { player?.pause(); } catch (error) {
            console.warn("Story video pause:", error);
        }
        frame.src = "about:blank";
    }

    if (activeBunnyFrame === frame) activeBunnyFrame = null;
}


/* ============================================================
   07. AUTHENTICATION
============================================================ */

onAuthStateChanged(auth, async user => {
    const requestVersion = ++authStateVersion;

    stopListeners();
    stopCommentsListener();
    stopStoryVideo();

    currentUser = user;
    currentProfile = null;

    posts = [];
    stories = [];
    users = [];
    followingIds = new Set();
    followRequests.clear();

    sharedPost = null;
    sharedPostContentSignature = "";
    sharedPostHasScrolled = false;

    initialized = false;

    if (!user) {
        if (loader) loader.hidden = true;
        if (communityApp) communityApp.hidden = true;
        if (authRequired) authRequired.hidden = false;

        return;
    }

    if (authRequired) authRequired.hidden = true;

    const firstEntry = !hasEnteredCommunity();

    if (loader) {
        loader.hidden = !firstEntry;
    }

    try {
        await loadUserProfile();

        // Ignore an outdated authentication request.
        if (requestVersion !== authStateVersion) return;

        // The Actions Worker health/auth check is useful diagnostics, but it
        // must never hold the first Community screen behind a network request.
        // It now runs in the background after the interface is available.

        if (!currentProfile?.username) {
            if (communityApp) communityApp.hidden = true;
            if (loader) loader.hidden = true;

            setupUsernameForm();
            openModal(usernameModal);

            return;
        }

        closeModal(usernameModal);

        if (communityApp) communityApp.hidden = false;
        if (loader) loader.hidden = true;

        initializeCommunity();

        // Non-blocking diagnostics: the feed can render while this completes.
        testCommunityWorkerAuth().catch(workerError => {
            console.error(
                "Community Actions Worker authentication test:",
                workerError
            );
        });

    } catch (error) {
        if (requestVersion !== authStateVersion) return;

        console.error("Community authentication:", error);

        if (loader) loader.hidden = true;

        showToast("Unable to load your community.");
    }
});


/* ============================================================
   08. LOAD PROFILE
============================================================ */

async function loadUserProfile() {
    const userRef = doc(db, "users", currentUser.uid);

    const snapshot = await getDoc(userRef);

    if (snapshot.exists()) {
        currentProfile = snapshot.data();

    } else {
        currentProfile = {
            uid: currentUser.uid,

            name: currentUser.displayName || "IQRANIX Member",
            displayName: currentUser.displayName || "IQRANIX Member",

            username: "",
            email: currentUser.email || "",

            avatar: currentUser.photoURL || "",
            bio: "",

            followers: [],
            following: [],

            points: 0,
            postCount: 0,

            createdAt: serverTimestamp()
        };

        await setDoc(userRef, currentProfile, {
            merge: true
        });
    }

    currentProfile.uid = currentUser.uid;

    try {
        await syncOwnPublicProfile();
    } catch (error) {
        // Public-profile backfill must not block Community startup.
        console.warn("Public profile sync deferred:", error);
    }
}


function currentPublicProfileAvatar(existingPublicProfile, profile, user) {
    return existingPublicProfile.avatar
        || existingPublicProfile.photoURL
        || profile.avatar
        || profile.photoURL
        || user.photoURL
        || "";
}

async function syncOwnPublicProfile() {
    if (!currentUser || !currentProfile) return;

    const publicProfileRef = doc(db, "publicProfiles", currentUser.uid);
    const publicData = {
        uid: currentUser.uid,
        name: currentProfile.name || currentProfile.displayName || "IQRANIX Member",
        displayName: currentProfile.displayName || currentProfile.name || "IQRANIX Member",
        avatar: currentProfile.avatar || currentProfile.photoURL || currentUser.photoURL || "",
        photoURL: currentProfile.photoURL || currentProfile.avatar || currentUser.photoURL || "",
        bio: currentProfile.bio || "",
        updatedAt: serverTimestamp()
    };

    if (typeof currentProfile.isPrivate === "boolean") {
        publicData.isPrivate = currentProfile.isPrivate;
    }

    const usernameLower = currentProfile.usernameLower;
    if (
        typeof usernameLower === "string" &&
        /^[a-z0-9_]{3,20}$/.test(usernameLower) &&
        currentProfile.username === usernameLower
    ) {
        const usernameSnapshot = await getDoc(doc(db, "usernames", usernameLower));
        if (
            usernameSnapshot.exists() &&
            usernameSnapshot.data().uid === currentUser.uid
        ) {
            publicData.username = usernameLower;
            publicData.usernameLower = usernameLower;
        }
    }

    await setDoc(publicProfileRef, publicData, { merge: true });
}

/* ============================================================
   09. USERNAME SETUP
============================================================ */

function setupUsernameForm() {
    const form = $("usernameForm");

    if (!form || form.dataset.initialized) return;

    form.dataset.initialized = "true";

    form.addEventListener("submit", async event => {
        event.preventDefault();

        const username = $("usernameInput")?.value
            .trim()
            .toLowerCase()
            .replace(/^@/, "");

        const error = $("usernameError");
        const button = $("saveUsernameBtn");

        if (!username || !error || !button) return;

        error.textContent = "";

        if (!/^[a-z0-9_]{3,20}$/.test(username)) {
            error.textContent =
                "Use 3–20 letters, numbers or underscores.";

            return;
        }

        button.disabled = true;
        button.textContent = "Checking...";

        try {
            const usernameRef = doc(db, "usernames", username);
            const userRef = doc(db, "users", currentUser.uid);
            const publicProfileRef = doc(db, "publicProfiles", currentUser.uid);

            await runTransaction(db, async transaction => {
                // Complete every read before writing any document.
                const usernameSnapshot = await transaction.get(usernameRef);
                const userSnapshot = await transaction.get(userRef);
                const publicProfileSnapshot = await transaction.get(publicProfileRef);

                if (
                    usernameSnapshot.exists() &&
                    usernameSnapshot.data().uid !== currentUser.uid
                ) {
                    throw new Error("USERNAME_TAKEN");
                }

                const existingProfile = userSnapshot.exists()
                    ? userSnapshot.data()
                    : {};
                const existingPublicProfile = publicProfileSnapshot.exists()
                    ? publicProfileSnapshot.data()
                    : {};

                if (
                    typeof existingProfile.username === "string" &&
                    existingProfile.username.trim() &&
                    existingProfile.username !== username
                ) {
                    throw new Error("PROFILE_ALREADY_COMPLETED");
                }

                if (!usernameSnapshot.exists()) {
                    transaction.set(usernameRef, {
                        uid: currentUser.uid,
                        username,
                        createdAt: serverTimestamp()
                    });
                }

                transaction.set(userRef, {
                    uid: currentUser.uid,
                    username,
                    usernameLower: username,
                    updatedAt: serverTimestamp()
                }, { merge: true });

                transaction.set(publicProfileRef, {
                    uid: currentUser.uid,
                    username,
                    usernameLower: username,
                    name: existingPublicProfile.name
                        || currentProfile.name
                        || currentProfile.displayName
                        || "IQRANIX Member",
                    displayName: currentProfile.displayName
                        || currentProfile.name
                        || "IQRANIX Member",
                    avatar: currentPublicProfileAvatar(existingPublicProfile, currentProfile, currentUser),
                    photoURL: currentPublicProfileAvatar(existingPublicProfile, currentProfile, currentUser),
                    bio: existingPublicProfile.bio || currentProfile.bio || "",
                    createdAt: existingPublicProfile.createdAt
                        || existingProfile.createdAt
                        || serverTimestamp(),
                    updatedAt: serverTimestamp()
                }, { merge: true });
            });

            currentProfile.username = username;
            currentProfile.usernameLower = username;

            closeModal(usernameModal);

            if (communityApp) {
                communityApp.hidden = false;
            }

            initializeCommunity();

            showToast("Welcome to IQRANIX Community!");

        } catch (err) {
            console.error(err);

            error.textContent = err.message === "USERNAME_TAKEN"
                ? "This username is already taken."
                : err.message === "PROFILE_ALREADY_COMPLETED"
                    ? "Your profile already has a username."
                    : "Unable to save username. Please try again.";

        } finally {
            button.disabled = false;
            button.textContent = "Continue";
        }
    });
}


/* ============================================================
   10. INITIALIZE COMMUNITY
============================================================ */

function initializeCommunity() {
    markCommunityEntered();
    ensurePostFollowStyles();

    updateProfileUI();

    createPostInputIfMissing();
    createStoryInputIfMissing();

    if (!initialized) {
        initialized = true;

        setupNavigation();
        setupCreateButtons();
        setupModals();
        setupProfileEditor();
        setupProfileActions();
        setupProfileTabs();
        setupStoryGallery();
        setupPostGallery();
        setupLogout();

        setupFeedTabs();
        addEvent("commentForm", "submit", submitComment);
    }

    startListeners();

    // Open the exact post when Community was reached through a shared URL.
    if (sharedPostId) {
        listenToSharedPost(sharedPostId);
    }
}


/* ============================================================
   11. PROFILE DISPLAY
============================================================ */

function updateProfileUI() {
    if (!currentProfile) return;

    const name = getDisplayName(currentProfile);
    const username = currentProfile.username || "username";
    const avatar = getAvatar(currentProfile);

    setText("profileName", name);

    const profileNameElement = $("profileName");
    if (profileNameElement) {
        profileNameElement.dataset.iqranixUserUid = currentUser?.uid || "";
    }

    const usernameHeading = $("profileUsernameHeading");

    if (usernameHeading) {
        usernameHeading.innerHTML =
            `${escapeHTML(username)} <i class="fa-solid fa-chevron-down"></i>`;
    }

    setText(
        "profileBio",
        currentProfile.bio || "Welcome to my IQRANIX profile."
    );

    const profileAvatar = $("profileAvatar");

    if (profileAvatar) {
        profileAvatar.src = avatar;
        profileAvatar.alt = "Profile picture";
    }

    const storyAvatar = $("yourNurProfileImage");
    const storyFallback = $("yourNurFallback");
    if (storyAvatar) {
        storyAvatar.src = avatar;
        storyAvatar.alt = "Your profile picture";
        storyAvatar.hidden = false;
    }
    if (storyFallback) storyFallback.hidden = true;

    const bottomAvatar = $("bottomNavAvatar");
    const bottomAvatarFallback = $("bottomNavAvatarFallback");

    if (bottomAvatar) {
        bottomAvatar.src = avatar;
        bottomAvatar.alt = "My Account";
        bottomAvatar.hidden = false;
    }

    if (bottomAvatarFallback) {
        bottomAvatarFallback.hidden = true;
    }

    updateProfileStats();
}

function updateProfileStats() {
    if (!currentProfile || !currentUser) return;

    const myPosts = posts.filter(
        post => post.uid === currentUser.uid
    );

    setText("profilePostCount", myPosts.length);

    setText(
        "profileFollowerCount",
        (currentProfile.followers || []).length
    );

    setText(
        "profileFollowingCount",
        (currentProfile.following || []).length
    );
}


/* ============================================================
   12. SHARED NAVIGATION
============================================================ */

function setupNavigation() {
    const navigationMount = $("communityNavMount");

    if (!navigationMount) {
        console.error("Community navigation mount is missing.");
        return;
    }

    navigationMount.querySelectorAll("[data-page]")
        .forEach(button => {
            if (button.dataset.communityHomeInitialized) {
                return;
            }

            button.dataset.communityHomeInitialized = "true";

            button.addEventListener("click", event => {
                event.preventDefault();

                showPage(button.dataset.page);
            });
        });
}

function showPage(page) {
    document.querySelectorAll(".page").forEach(section => {
        section.classList.remove("active");
    });

    const target = $(`${page}Page`);

    if (target) {
        target.classList.add("active");

    } else if (page === "home") {
        $("homePage")?.classList.add("active");

    } else if (page === "profile") {
        $("profilePage")?.classList.add("active");

    } else {
        return;
    }

    const navigationMount = $("communityNavMount");

    navigationMount?.querySelectorAll("[data-page]")
        .forEach(button => {
            button.classList.toggle(
                "active",
                button.dataset.page === page
            );
        });

    window.scrollTo({
        top: 0,
        behavior: "smooth"
    });
}


/* ============================================================
   13. MEDIA INPUTS
============================================================ */

function createMediaInput(id) {
    let input = $(id);

    if (input) return input;

    input = document.createElement("input");

    input.type = "file";
    input.id = id;
    input.accept = "image/*,video/*";
    input.hidden = true;

    document.body.appendChild(input);

    return input;
}

function createPostInputIfMissing() {
    postFileInput = createMediaInput("postFileInput");
}

function createStoryInputIfMissing() {
    storyFileInput = createMediaInput("storyFileInput");
}


/* ============================================================
   14. CREATE BUTTONS
============================================================ */

function setupCreateButtons() {
    addEvent("mobileCreateBtn", "click", openPostGallery);
    addEvent("createPostBtn", "click", openPostGallery);
    addEvent("postMediaPickBtn", "click", openPostGallery);
    addEvent("profileCreateBtn", "click", openPostGallery);

    addEvent("createHighlightBtn", "click", openStoryGallery);

    addEvent("profileStoryBtn", "click", openMyStory);

    addEvent("notificationBtn", "click", openNotifications);
}


/* ============================================================
   15. POST GALLERY
============================================================ */

function setupPostGallery() {
    createPostInputIfMissing();

    if (!postFileInput || postFileInput.dataset.initialized) {
        return;
    }

    postFileInput.dataset.initialized = "true";

    postFileInput.addEventListener("change", async event => {
        const file = event.target.files?.[0];

        if (!file) return;

        postFileInput.value = "";

        await uploadPost(file);
    });
}

function openPostGallery() {
    if (!currentUser) {
        showToast("Please log in first.");
        return;
    }

    createPostInputIfMissing();

    if (!postFileInput.dataset.initialized) {
        setupPostGallery();
    }

    postFileInput.click();
}


/* ============================================================
   16. STORY GALLERY
============================================================ */

function setupStoryGallery() {
    createStoryInputIfMissing();

    if (!storyFileInput || storyFileInput.dataset.initialized) {
        return;
    }

    storyFileInput.dataset.initialized = "true";

    storyFileInput.addEventListener("change", async event => {
        const file = event.target.files?.[0];

        if (!file) return;

        storyFileInput.value = "";

        await uploadStory(file);
    });
}

function openStoryGallery() {
    if (!currentUser) {
        showToast("Please log in first.");
        return;
    }

    createStoryInputIfMissing();

    if (!storyFileInput.dataset.initialized) {
        setupStoryGallery();
    }

    storyFileInput.click();
}


/* ============================================================
   17. PROFILE PICTURE STORY SHORTCUT
============================================================ */

function openMyStory() {
    if (!currentUser) {
        showToast("Please log in first.");
        return;
    }

    const myStory = stories.find(
        story => story.uid === currentUser.uid
    );

    if (myStory) {
        showStory(myStory);

    } else {
        openStoryGallery();
    }
}


/* ============================================================
   18. MEDIA VALIDATION
============================================================ */

function validateMediaFile(file) {
    if (!file) {
        throw new Error("Please choose a file.");
    }

    const allowedImages = [
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/gif"
    ];

    const allowedVideos = [
        "video/mp4",
        "video/webm",
        "video/quicktime"
    ];

    if (allowedImages.includes(file.type)) {
        if (file.size <= 0 || file.size > MAX_IMAGE_SIZE) {
            throw new Error("Images must be 15 MB or smaller.");
        }

        return "image";
    }

    if (allowedVideos.includes(file.type)) {
        if (file.size <= 0 || file.size > MAX_VIDEO_SIZE) {
            throw new Error("Videos must be 50 MB or smaller.");
        }

        return "video";
    }

    throw new Error(
        "Unsupported file format. Use JPG, PNG, WEBP, GIF, MP4, WEBM or MOV."
    );
}


/* ============================================================
   19. WORKER AUTHENTICATION
============================================================ */

async function getWorkerAuthHeaders() {
    if (!currentUser) {
        throw new Error("Please sign in to continue.");
    }

    const token = await currentUser.getIdToken(true);

    return {
        Authorization: `Bearer ${token}`
    };
}

/*
   Send an authenticated Community action to the Actions Worker.
   The Worker performs the Firestore write; the existing live listeners
   then update the feed and comments window.
*/
async function sendCommunityAction(endpoint, payload) {
    if (!currentUser) {
        throw new Error("Please sign in to continue.");
    }

    const headers = await getWorkerAuthHeaders();
    headers["Content-Type"] = "application/json";

    const response = await fetch(
        `${COMMUNITY_ACTIONS_WORKER}${endpoint}`,
        {
            method: "POST",
            headers,
            body: JSON.stringify(payload)
        }
    );

    return await readWorkerResponse(response);
}

/*
   Verify that the separate Community Actions Worker accepts the
   signed-in Firebase user. This is currently a connection/authentication
   test only; likes and comments still use the existing Firestore code.
*/
async function testCommunityWorkerAuth() {
    if (!currentUser) {
        throw new Error("User is not signed in.");
    }

    const headers = await getWorkerAuthHeaders();
    headers["Content-Type"] = "application/json";

    const response = await fetch(
        `${COMMUNITY_ACTIONS_WORKER}/api/auth-check`,
        {
            method: "POST",
            headers,
            body: JSON.stringify({})
        }
    );

    const result = await readWorkerResponse(response);

    if (
        result.authenticated !== true ||
        result.uid !== currentUser.uid
    ) {
        throw new Error("Community Actions Worker authentication was not confirmed.");
    }

    console.log(
        "IQRANIX Community Worker authenticated:",
        result.uid
    );

    return result;
}


/* ============================================================
   20. WORKER RESPONSE HANDLER
============================================================ */

async function readWorkerResponse(response) {
    const responseText = await response.text();

    let result = {};

    if (responseText) {
        try {
            result = JSON.parse(responseText);

        } catch (error) {
            console.error(
                "Invalid Worker response:",
                response.status,
                responseText
            );

            throw new Error(
                `Server returned an invalid response (${response.status}).`
            );
        }
    }

    if (!response.ok || result.success === false) {
        throw new Error(
            result.error ||
            result.message ||
            `Server error (${response.status}).`
        );
    }

    return result;
}


/* ============================================================
   21. CLOUDFLARE R2 IMAGE UPLOAD
============================================================ */

async function uploadImageToR2(file, type) {
    if (!["post", "story"].includes(type)) {
        throw new Error("Invalid image upload type.");
    }

    const headers = await getWorkerAuthHeaders();

    const formData = new FormData();

    formData.append("file", file);

    const response = await fetch(
        `${COMMUNITY_MEDIA_WORKER}/upload/${type}`,
        {
            method: "POST",
            headers,
            body: formData
        }
    );

    const result = await readWorkerResponse(response);

    const mediaUrl =
        result.mediaUrl ||
        result.url ||
        result.publicUrl;

    if (!result.key || !mediaUrl) {
        console.error("R2 upload response:", result);

        throw new Error(
            "The media server did not return the image URL or storage key."
        );
    }

    return {
        storage: "r2",
        key: result.key,
        mediaUrl,
        fileName: result.fileName || file.name,
        fileSize: result.fileSize || file.size
    };
}


/* ============================================================
   22. DELETE R2 MEDIA
============================================================ */

async function deleteWorkerMedia(key) {
    if (!key || !currentUser) return false;

    const headers = await getWorkerAuthHeaders();

    const encodedKey = key
        .split("/")
        .map(segment => encodeURIComponent(segment))
        .join("/");

    const response = await fetch(
        `${COMMUNITY_MEDIA_WORKER}/media/${encodedKey}`,
        {
            method: "DELETE",
            headers
        }
    );

    await readWorkerResponse(response);

    return true;
}


/* ============================================================
   23. BUNNY PLAYER URL
============================================================ */

function getBunnyPlayerUrl(
    videoId,
    libraryId = BUNNY_LIBRARY_ID
) {
    if (!videoId) return "";

    const params = new URLSearchParams({
        autoplay: "true",
        loop: "true",
        muted: "true",
        preload: "true",
        responsive: "true"
    });

    return (
        `${BUNNY_PLAYER_BASE}/` +
        `${encodeURIComponent(libraryId)}/` +
        `${encodeURIComponent(videoId)}?${params.toString()}`
    );
}


/* ============================================================
   24. DELETE BUNNY VIDEO
============================================================ */

async function deleteWorkerVideo(videoId) {
    if (!videoId || !currentUser) return false;

    const headers = await getWorkerAuthHeaders();

    const response = await fetch(
        `${COMMUNITY_MEDIA_WORKER}/video/${encodeURIComponent(videoId)}`,
        {
            method: "DELETE",
            headers
        }
    );

    await readWorkerResponse(response);

    return true;
}


/* ============================================================
   25. CREATE BUNNY VIDEO ENTRY
============================================================ */

async function createBunnyVideo(file, category) {
    if (!file) {
        throw new Error("Please choose a video.");
    }

    let workerCategory;

    if (category === "post" || category === "posts") {
        workerCategory = "posts";

    } else if (category === "story" || category === "stories") {
        workerCategory = "stories";

    } else {
        throw new Error("Invalid video upload category.");
    }

    const headers = await getWorkerAuthHeaders();

    headers["Content-Type"] = "application/json";

    const response = await fetch(
        `${COMMUNITY_MEDIA_WORKER}/upload/video/create`,
        {
            method: "POST",
            headers,
            body: JSON.stringify({
                title: file.name,
                fileName: file.name,
                fileSize: file.size,
                contentType: file.type,
                category: workerCategory
            })
        }
    );

    const result = await readWorkerResponse(response);

    const videoId =
        result.videoId ||
        result.video?.guid ||
        result.guid;

    const libraryId = String(
        result.libraryId ||
        result.video?.libraryId ||
        BUNNY_LIBRARY_ID
    );

    const authorizationSignature =
        result.signature ||
        result.authorizationSignature ||
        result.AuthorizationSignature;

    const authorizationExpire =
        result.expirationTime ||
        result.authorizationExpire ||
        result.authorizationExpires ||
        result.expiration ||
        result.AuthorizationExpire;

    const uploadUrl =
        result.tusEndpoint ||
        result.uploadUrl ||
        result.tusUploadUrl ||
        BUNNY_TUS_ENDPOINT;

    if (!videoId || !authorizationSignature || !authorizationExpire) {
        console.error("Incomplete Bunny credentials:", result);

        throw new Error(
            "The Worker did not return all Bunny upload credentials."
        );
    }

    const expiry = Number(authorizationExpire);

    if (
        !Number.isFinite(expiry) ||
        expiry <= Math.floor(Date.now() / 1000)
    ) {
        throw new Error(
            "Bunny upload authorization has expired. Please try again."
        );
    }

    return {
        videoId,
        libraryId,
        authorizationSignature,
        authorizationExpire: expiry,
        uploadUrl,
        category: workerCategory
    };
}


/* ============================================================
   26. BUNNY UPLOAD DIAGNOSTICS
============================================================ */

function updateBunnyDiagnostic(message) {
    let panel = $("iqranix-bunny-diagnostic");

    if (!panel) {
        panel = document.createElement("div");

        panel.id = "iqranix-bunny-diagnostic";

        Object.assign(panel.style, {
            position: "fixed",
            left: "12px",
            right: "12px",
            bottom: "85px",
            zIndex: "999999",
            background: "#07172F",
            color: "#FFFFFF",
            padding: "14px",
            borderRadius: "12px",
            fontSize: "13px",
            lineHeight: "1.5",
            boxShadow: "0 4px 20px rgba(0,0,0,.3)",
            overflowWrap: "anywhere"
        });

        document.body.appendChild(panel);
    }

    panel.textContent =
        "IQRANIX UPLOAD DIAGNOSTICS\n" + message;
}


/* ============================================================
   27. BUNNY TUS UPLOAD
============================================================ */

function uploadFileToBunny(file, credentials) {
    return new Promise((resolve, reject) => {
        let settled = false;
        let lastProgressNotice = -1;

        const endpoint =
            credentials.uploadUrl || BUNNY_TUS_ENDPOINT;

        function fail(error) {
            if (settled) return;

            settled = true;

            const status =
                error?.originalResponse?.getStatus?.() ||
                "No HTTP response";

            const responseText =
                error?.originalResponse?.getBody?.() ||
                "No response body";

            updateBunnyDiagnostic(
                "UPLOAD FAILED\n" +
                "Error: " + (error?.message || "Unknown error") + "\n" +
                "HTTP status: " + status + "\n" +
                "Chunk size: 1 MB\n" +
                "Response: " + responseText
            );

            console.error("BUNNY UPLOAD ERROR:", error);

            reject(error);
        }

        updateBunnyDiagnostic(
            "Preparing video transfer...\n" +
            "File: " + file.name + "\n" +
            "Size: " + (file.size / 1048576).toFixed(2) + " MB\n" +
            "Chunk size: 1 MB\n" +
            "Upload method: TUS"
        );

        const upload = new tus.Upload(file, {
            endpoint,
            chunkSize: BUNNY_CHUNK_SIZE,
            retryDelays: BUNNY_RETRY_DELAYS,

            headers: {
                AuthorizationSignature:
                    credentials.authorizationSignature,

                AuthorizationExpire:
                    String(credentials.authorizationExpire),

                LibraryId:
                    String(credentials.libraryId),

                VideoId:
                    credentials.videoId
            },

            metadata: {
                filetype: file.type || "application/octet-stream",
                title: file.name || "IQRANIX Community Video"
            },

            onBeforeRequest(request) {
                const method = request.getMethod();

                updateBunnyDiagnostic(
                    method === "POST"
                        ? "Connecting to Bunny...\nCreating upload session."
                        : method === "PATCH"
                            ? "Sending a video chunk to Bunny..."
                            : "Checking upload session..."
                );

                const xhr = request.getUnderlyingObject();

                if (xhr && "timeout" in xhr) {
                    xhr.timeout = 600000;
                }
            },

            onAfterResponse(request, response) {
                updateBunnyDiagnostic(
                    "Bunny responded.\n" +
                    "Request: " + request.getMethod() + "\n" +
                    "HTTP status: " + response.getStatus()
                );
            },

            onUploadUrlAvailable() {
                updateBunnyDiagnostic(
                    "Upload session created successfully.\n" +
                    "Starting 1 MB chunk transfer..."
                );
            },

            onShouldRetry(error, retryAttempt) {
                const status =
                    error?.originalResponse?.getStatus?.() || 0;

                updateBunnyDiagnostic(
                    "Bunny upload request needs retry.\n" +
                    "Attempt: " + (retryAttempt + 1) + "\n" +
                    "HTTP status: " + (status || "No response") + "\n" +
                    "Message: " + (error?.message || "Network issue")
                );

                if (
                    status >= 400 &&
                    status < 500 &&
                    status !== 409 &&
                    status !== 423
                ) {
                    return false;
                }

                return true;
            },

            onProgress(bytesUploaded, bytesTotal) {
                const percentage = Math.floor(
                    (bytesUploaded / bytesTotal) * 100
                );

                const uploadedMB =
                    (bytesUploaded / 1048576).toFixed(2);

                const totalMB =
                    (bytesTotal / 1048576).toFixed(2);

                updateBunnyDiagnostic(
                    "Transferring video in 1 MB chunks...\n" +
                    percentage + "% complete\n" +
                    uploadedMB + " MB of " + totalMB + " MB sent."
                );

                if (
                    percentage === 100 ||
                    percentage - lastProgressNotice >= 10
                ) {
                    lastProgressNotice = percentage;

                    showToast(
                        "Uploading video: " + percentage + "%"
                    );
                }
            },

            onChunkComplete(chunkSize, bytesAccepted, bytesTotal) {
                updateBunnyDiagnostic(
                    "Bunny accepted a video chunk.\n" +
                    "Chunk sent: " +
                    (chunkSize / 1048576).toFixed(2) + " MB\n" +
                    "Total accepted: " +
                    (bytesAccepted / 1048576).toFixed(2) + " MB\n" +
                    "Total video: " +
                    (bytesTotal / 1048576).toFixed(2) + " MB"
                );
            },

            onError(error) {
                fail(error);
            },

            onSuccess() {
                if (settled) return;

                settled = true;

                updateBunnyDiagnostic(
                    "VIDEO TRANSFER COMPLETED.\n" +
                    "All chunks were accepted by Bunny.\n" +
                    "Waiting for IQRANIX to finish publishing..."
                );

                resolve(true);
            }
        });

        try {
            upload.start();

        } catch (error) {
            fail(error);
        }
    });
}


/* ============================================================
   28. VERIFY BUNNY UPLOAD THROUGH WORKER
============================================================ */

async function completeBunnyVideo(videoId) {
    const headers = await getWorkerAuthHeaders();

    headers["Content-Type"] = "application/json";

    const response = await fetch(
        `${COMMUNITY_MEDIA_WORKER}/upload/video/complete`,
        {
            method: "POST",
            headers,
            body: JSON.stringify({ videoId })
        }
    );

    return await readWorkerResponse(response);
}


/* ============================================================
   29. FULL BUNNY VIDEO UPLOAD
============================================================ */

async function uploadVideoToBunny(file, category) {
    let credentials = null;

    try {
        showToast("Preparing video upload...");

        credentials = await createBunnyVideo(file, category);

        showToast("Uploading video to Bunny Stream...");

        await uploadFileToBunny(file, credentials);

        showToast("Video uploaded. Verifying...");

        const completion = await completeBunnyVideo(
            credentials.videoId
        );

        const mediaUrl =
            completion.embedUrl ||
            completion.playerUrl ||
            completion.videoUrl ||
            getBunnyPlayerUrl(
                credentials.videoId,
                credentials.libraryId
            );

        return {
            storage: "bunny",
            videoId: credentials.videoId,
            libraryId: credentials.libraryId,
            mediaUrl,

            thumbnailUrl:
                completion.thumbnailUrl ||
                completion.thumbnail ||
                "",

            fileName: file.name,
            fileSize: file.size,

            processingStatus:
                completion.status ||
                completion.video?.status ||
                "processing"
        };

    } catch (error) {
        if (credentials?.videoId) {
            console.error("Bunny upload record preserved:", {
                videoId: credentials.videoId,
                libraryId: credentials.libraryId,
                error: error.message
            });
        }

        throw error;
    }
}


/* ============================================================
   30. UNIVERSAL MEDIA UPLOAD
============================================================ */

async function uploadCommunityMedia(file, category) {
    const mediaType = validateMediaFile(file);

    if (mediaType === "video") {
        return await uploadVideoToBunny(file, category);
    }

    return await uploadImageToR2(file, category);
}


/* ============================================================
   31. DELETE COMMUNITY MEDIA
============================================================ */

async function deleteCommunityMedia(mediaData) {
    if (!mediaData) return false;

    const videoId = mediaData.videoId || "";

    const storage =
        mediaData.storage ||
        mediaData.mediaStorage ||
        "";

    const mediaKey =
        mediaData.mediaKey ||
        mediaData.key ||
        "";

    if (videoId || storage === "bunny") {
        if (!videoId) return false;

        return await deleteWorkerVideo(videoId);
    }

    if (mediaKey || storage === "r2") {
        if (!mediaKey) return false;

        return await deleteWorkerMedia(mediaKey);
    }

    return false;
}


/* ============================================================
   32. UPLOAD AND PUBLISH POST
============================================================ */

async function uploadPost(file) {
    if (uploadingPost) return;

    if (!currentProfile || !currentUser) {
        showToast("Your profile is still loading.");
        return;
    }

    try {
        validateMediaFile(file);

    } catch (error) {
        showToast(error.message);
        return;
    }

    uploadingPost = true;

    let uploadedMedia = null;

    showToast("Uploading your post...");

    try {
        uploadedMedia = await uploadCommunityMedia(file, "post");

        const postData = {
            uid: currentUser.uid,

            authorName: getDisplayName(currentProfile),
            username: currentProfile.username,
            avatar: getAvatar(currentProfile),

            text: "",

            mediaUrl: uploadedMedia.mediaUrl,
            mediaKey: uploadedMedia.key || "",

            mediaType: file.type.startsWith("video/")
                ? "video"
                : "image",

            mediaStorage: uploadedMedia.storage,

            videoId: uploadedMedia.videoId || "",
            libraryId: uploadedMedia.libraryId || "",

            thumbnailUrl: uploadedMedia.thumbnailUrl || "",

            fileName: uploadedMedia.fileName || file.name,
            fileSize: uploadedMedia.fileSize || file.size,

            likes: [],
            likeCount: 0,
            commentCount: 0,

            createdAt: serverTimestamp()
        };

        await addDoc(collection(db, "posts"), postData);

        showToast("Your post has been shared!");

    } catch (error) {
        console.error("Post upload error:", error);

        if (uploadedMedia) {
            try {
                await deleteCommunityMedia({
                    videoId: uploadedMedia.videoId,
                    mediaKey: uploadedMedia.key,
                    storage: uploadedMedia.storage
                });

            } catch (cleanupError) {
                console.error("Post media cleanup failed:", cleanupError);
            }
        }

        showToast(
            error.message || "Unable to upload your post."
        );

    } finally {
        uploadingPost = false;
    }
}


/* ============================================================
   33. MODALS
============================================================ */

function setupModals() {
    document.querySelectorAll("[data-close]")
        .forEach(button => {
            if (button.dataset.closeInitialized) return;

            button.dataset.closeInitialized = "true";

            button.addEventListener("click", () => {
                closeModal($(button.dataset.close));
            });
        });

    [
        createModal,
        editProfileModal,
        storyModal,
        $("commentsModal"),
        $("notificationsModal")
    ].forEach(modal => {
        if (!modal || modal.dataset.backgroundInitialized) {
            return;
        }

        modal.dataset.backgroundInitialized = "true";

        modal.addEventListener("click", event => {
            if (event.target === modal) {
                closeModal(modal);
            }
        });
    });

    document.querySelectorAll("[data-create-type]")
        .forEach(button => {
            if (button.dataset.createInitialized) return;

            button.dataset.createInitialized = "true";

            button.addEventListener("click", () => {
                setCreateType(button.dataset.createType);
            });
        });

    addEvent("createForm", "submit", publishContent);

    document.addEventListener("keydown", event => {
        if (
            event.key === "Escape" &&
            $("communityConfirmModal") &&
            !$("communityConfirmModal").hidden
        ) {
            // Let the confirmation prompt handle Escape without also
            // closing the story/comments window underneath it.
            return;
        }

        if (event.key === "Escape") {
            [
                createModal,
                editProfileModal,
                storyModal,
                $("commentsModal"),
                $("notificationsModal")
            ].forEach(modal => {
                if (modal && !modal.hidden) {
                    closeModal(modal);
                }
            });
        }
    });
}

function openCreateModal(type) {
    $("createForm")?.reset();

    setText("createError", "");

    setCreateType(type);

    openModal(createModal);
}

function setCreateType(type) {
    currentCreateType = type;

    document.querySelectorAll("[data-create-type]")
        .forEach(button => {
            button.classList.toggle(
                "active",
                button.dataset.createType === type
            );
        });

    const postFields = $("postFields");
    const storyFields = $("storyFields");
    const groupFields = $("groupFields");

    if (postFields) postFields.hidden = type !== "post";
    if (storyFields) storyFields.hidden = type !== "story";
    if (groupFields) groupFields.hidden = type !== "group";

    const titles = {
        post: "Create Post",
        story: "Create Story",
        group: "Create Group"
    };

    setText("createModalTitle", titles[type] || "Create");

    setText(
        "publishBtn",
        type === "group" ? "Create Group" : "Publish"
    );
}


/* ============================================================
   34. PUBLISH TEXT POSTS AND GROUPS
============================================================ */

async function publishContent(event) {
    event.preventDefault();

    const error = $("createError");
    const button = $("publishBtn");

    if (!button || !currentUser || !currentProfile) return;

    if (error) error.textContent = "";

    button.disabled = true;
    button.textContent = "Publishing...";

    try {
        if (currentCreateType === "post") {
            const text = $("postText")?.value.trim();

            if (!text) {
                throw new Error(
                    "Write something first, or use the plus button to add a photo or video."
                );
            }

            await addDoc(collection(db, "posts"), {
                uid: currentUser.uid,

                authorName: getDisplayName(currentProfile),
                username: currentProfile.username,
                avatar: getAvatar(currentProfile),

                text,

                mediaUrl: "",
                mediaKey: "",
                mediaType: "",
                mediaStorage: "",
                videoId: "",
                libraryId: "",
                thumbnailUrl: "",

                likes: [],
                likeCount: 0,
                commentCount: 0,

                createdAt: serverTimestamp()
            });

            showToast("Your post has been published!");

        } else if (currentCreateType === "group") {
            const name = $("groupName")?.value.trim();

            const description =
                $("groupDescription")?.value.trim();

            const category = $("groupCategory")?.value;

            if (!name || !description) {
                throw new Error("Complete all group details.");
            }

            await addDoc(collection(db, "communityGroups"), {
                name,
                description,
                category,

                creatorId: currentUser.uid,
                creatorName: getDisplayName(currentProfile),

                members: [currentUser.uid],
                memberCount: 1,

                createdAt: serverTimestamp()
            });

            showToast("Your group has been created!");

        } else if (currentCreateType === "story") {
            closeModal(createModal);
            openStoryGallery();

            return;
        }

        closeModal(createModal);

        $("createForm")?.reset();

    } catch (err) {
        console.error(err);

        if (error) {
            error.textContent =
                err.message || "Unable to publish. Please try again.";
        }

    } finally {
        button.disabled = false;

        button.textContent =
            currentCreateType === "group"
                ? "Create Group"
                : "Publish";
    }
}


/* ============================================================
   35. UPLOAD AND PUBLISH STORY
============================================================ */

async function uploadStory(file) {
    if (uploadingStory) return;

    if (!currentProfile || !currentUser) {
        showToast("Your profile is still loading.");
        return;
    }

    try {
        validateMediaFile(file);

    } catch (error) {
        showToast(error.message);
        return;
    }

    uploadingStory = true;

    let uploadedMedia = null;

    showToast("Uploading your story...");

    try {
        uploadedMedia = await uploadCommunityMedia(file, "story");

        const storyRef = doc(collection(db, "stories"));

        const expiresAt = new Date(
            Date.now() + STORY_DURATION
        );

        await setDoc(storyRef, {
            uid: currentUser.uid,

            authorName: getDisplayName(currentProfile),
            username: currentProfile.username,
            avatar: getAvatar(currentProfile),

            mediaUrl: uploadedMedia.mediaUrl,
            mediaKey: uploadedMedia.key || "",

            mediaType: file.type.startsWith("video/")
                ? "video"
                : "image",

            mediaStorage: uploadedMedia.storage,

            videoId: uploadedMedia.videoId || "",
            libraryId: uploadedMedia.libraryId || "",

            thumbnailUrl: uploadedMedia.thumbnailUrl || "",

            fileName: uploadedMedia.fileName || file.name,
            fileSize: uploadedMedia.fileSize || file.size,

            createdAt: serverTimestamp(),
            expiresAt
        });

        showToast("Your Athar has been shared!");

    } catch (error) {
        console.error("Story upload error:", error);

        if (uploadedMedia) {
            try {
                await deleteCommunityMedia({
                    videoId: uploadedMedia.videoId,
                    mediaKey: uploadedMedia.key,
                    storage: uploadedMedia.storage
                });

            } catch (cleanupError) {
                console.error("Story media cleanup:", cleanupError);
            }
        }

        showToast(
            error.message || "Unable to upload your story."
        );

    } finally {
        uploadingStory = false;
    }
}


/* ============================================================
   36. FIRESTORE LISTENERS
============================================================ */

function startListeners() {
    stopListeners();

    listenToPosts();
    listenToStories();
    listenToUsers();
    listenToOwnProfile();
    startFollowingSync(currentUser);
}


/* ============================================================
   36A. SHARED POST DEEP LINK
============================================================ */

function getPostById(postId) {
    return posts.find(item => item.id === postId) ||
        (sharedPost?.id === postId ? sharedPost : null);
}

function ensureSharedPostView() {
    let view = $("sharedPostView");
    if (view) return view;

    const feed = $("communityFeed");
    if (!feed || !feed.parentNode) return null;

    view = document.createElement("section");
    view.id = "sharedPostView";
    view.className = "shared-post-view";
    view.setAttribute("aria-label", "Shared post");
    view.innerHTML = `
        <div class="shared-post-heading">
            <div>
                <span class="shared-post-kicker">IQRANIX COMMUNITY</span>
                <h3>Shared post</h3>
            </div>
            <span class="shared-post-link-mark">
                <i class="fa-solid fa-link" aria-hidden="true"></i>
                Direct link
            </span>
        </div>
        <div id="sharedPostCard"></div>
    `;

    feed.parentNode.insertBefore(view, feed);
    return view;
}

function showSharedPostMessage(message) {
    const view = ensureSharedPostView();
    if (!view) return;

    const card = $("sharedPostCard");
    if (card) {
        card.innerHTML = `
            <div class="shared-post-message">
                <i class="fa-regular fa-circle-info" aria-hidden="true"></i>
                <p>${escapeHTML(message)}</p>
            </div>
        `;
    }
    view.hidden = false;
}

function renderSharedPostView() {
    if (!sharedPost || !sharedPostId) return;

    const view = ensureSharedPostView();
    const card = $("sharedPostCard");
    if (!view || !card) return;

    const signature = getPostContentSignature(sharedPost);

    // Keep an existing media iframe mounted when only likes/comments change.
    if (signature !== sharedPostContentSignature || !card.querySelector(".post-card")) {
        card.innerHTML = renderPost(sharedPost, "eager");
        attachPostActions(card);
        sharedPostContentSignature = signature;
    }

    view.hidden = false;

    if (!sharedPostHasScrolled) {
        sharedPostHasScrolled = true;
        requestAnimationFrame(() => {
            $("sharedPostView")?.scrollIntoView({
                behavior: "smooth",
                block: "start"
            });
        });
    }
}

function listenToSharedPost(postId) {
    const safeId = String(postId || "").trim();

    if (!safeId || safeId.length > 150 || /[\\/]/.test(safeId)) {
        showSharedPostMessage("This shared post link is invalid.");
        return;
    }

    const unsubscribe = onSnapshot(
        doc(db, "posts", safeId),
        snapshot => {
            if (!snapshot.exists()) {
                sharedPost = null;
                showSharedPostMessage("This post is no longer available. It may have been deleted.");
                return;
            }

            sharedPost = {
                id: snapshot.id,
                ...snapshot.data()
            };

            renderSharedPostView();
            updatePostEngagementUI();
        },
        error => {
            console.error("Shared post listener:", error);
            showSharedPostMessage(
                "This post could not be opened. Please sign in or check that you have permission to view it."
            );
        }
    );

    listeners.push(unsubscribe);
}


/* ============================================================
   37. POSTS LISTENER
============================================================ */

function listenToPosts() {
    const postsQuery = query(
        collection(db, "posts"),
        orderBy("createdAt", "desc"),
        limit(60)
    );

    const unsubscribe = onSnapshot(
        postsQuery,

        snapshot => {
            const previousPosts = posts;

            const nextPosts = snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }));

            // Likes and comment totals change frequently. When those are the
            // only changes, update the existing buttons in-place instead of
            // replacing feed HTML and destroying/reloading Bunny iframes.
            const engagementOnlyUpdate =
                canPatchPostEngagement(previousPosts, nextPosts);

            posts = nextPosts;

            if (engagementOnlyUpdate) {
                updatePostEngagementUI();
            } else {
                renderFeed();
                renderProfilePosts();
            }

            updateProfileStats();
        },

        error => {
            console.error("Posts listener:", error);

            const container = $("communityFeed");

            if (container) {
                container.innerHTML = `
                    <div class="empty-state">
                        Unable to load posts. Please try again.
                    </div>
                `;
            }
        }
    );

    listeners.push(unsubscribe);
}


/* ============================================================
   38. BUNNY AUTOPLAY + SINGLE-AUDIO PLAYBACK
============================================================ */

function loadBunnyPlayerLibrary() {
    if (window.playerjs?.Player) return Promise.resolve();
    if (bunnyPlayerScriptPromise) return bunnyPlayerScriptPromise;

    bunnyPlayerScriptPromise = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://assets.mediadelivery.net/playerjs/player-0.1.0.min.js";
        script.async = true;
        script.onload = () => window.playerjs?.Player
            ? resolve()
            : reject(new Error("Bunny Player.js did not initialize."));
        script.onerror = () => reject(new Error("Unable to load Bunny Player.js."));
        document.head.appendChild(script);
    });

    return bunnyPlayerScriptPromise;
}

function getBunnyPlayer(frame) {
    if (!frame) return Promise.reject(new Error("Video frame is missing."));

    const existing = bunnyPlayers.get(frame);
    if (existing) return existing;

    const pending = loadBunnyPlayerLibrary().then(() => new Promise(resolve => {
        const player = new window.playerjs.Player(frame);
        let ready = false;

        player.on("ready", () => {
            ready = true;
            // Bunny Player.js expects volume from 0 to 100. Starting at 100
            // lets the phone's media-volume buttons provide the normal volume
            // adjustment without requiring a second low in-player setting.
            try { player.setVolume(100); } catch (error) {
                console.warn("Could not set initial video volume:", error);
            }
            resolve(player);
        });

        // If the embed is already ready by the time Player.js attaches,
        // the ready event is still emitted by Bunny's Player.js receiver.
        // Keep a reference immediately so pause requests can be queued.
        bunnyPlayers.set(frame, player);

        // Defensive recovery for embeds that initialize unusually slowly.
        setTimeout(() => {
            if (!ready) console.warn("Bunny video is taking longer than expected to initialize.");
        }, 12000);
    }));

    bunnyPlayers.set(frame, pending);
    return pending;
}

function pauseBunnyFrame(frame) {
    if (!frame) return;
    const playerOrPromise = bunnyPlayers.get(frame);
    if (playerOrPromise && typeof playerOrPromise.then === "function") {
        playerOrPromise.then(player => player.pause()).catch(() => {});
    } else {
        try { playerOrPromise?.pause(); } catch (error) {
            console.warn("Video pause:", error);
        }
    }
}

function pauseOtherBunnyVideos(keepFrame = null) {
    document.querySelectorAll(".community-video-shell iframe").forEach(frame => {
        if (frame !== keepFrame) pauseBunnyFrame(frame);
    });

    if (activeBunnyFrame && activeBunnyFrame !== keepFrame) {
        pauseBunnyFrame(activeBunnyFrame);
    }
    activeBunnyFrame = keepFrame;
}

function addBunnyAudioButton(shell, frame) {
    if (!shell || shell.querySelector(".bunny-audio-enable")) return;

    const button = document.createElement("button");
    button.type = "button";
    button.className = "bunny-audio-enable";
    button.textContent = "Tap to enable video sound";
    button.setAttribute("aria-label", "Enable sound for community videos");
    button.style.cssText = [
        "position:absolute", "z-index:5", "left:12px", "bottom:12px",
        "border:0", "border-radius:24px", "padding:10px 14px",
        "background:rgba(7,23,47,.92)", "color:#fff",
        "font:600 13px/1.2 system-ui,sans-serif", "cursor:pointer"
    ].join(";");

    button.addEventListener("click", () => {
        const playerOrPromise = bunnyPlayers.get(frame);

        // Player.js must be ready before the tap can reliably unlock audio.
        // If it is still initializing, keep the button visible for a second tap.
        if (!playerOrPromise || typeof playerOrPromise.then === "function") {
            button.disabled = true;
            button.textContent = "Preparing video sound…";
            getBunnyPlayer(frame).then(() => {
                button.disabled = false;
                button.textContent = "Tap again to enable sound";
            }).catch(error => {
                button.disabled = false;
                button.textContent = "Tap to enable video sound";
                console.warn("Bunny sound preparation:", error);
            });
            return;
        }

        // This direct user tap unlocks audible playback for subsequent videos.
        bunnyAudioEnabled = true;
        try {
            playerOrPromise.unmute();
            playerOrPromise.setVolume?.(100);
            playerOrPromise.play();
            document.querySelectorAll(".bunny-audio-enable").forEach(item => {
                item.hidden = true;
            });
        } catch (error) {
            console.warn("Could not enable video sound:", error);
            button.textContent = "Tap to enable video sound";
        }
    });

    shell.appendChild(button);
    if (bunnyAudioEnabled) button.hidden = true;
}

function activateBunnyFrame(frame) {
    if (!frame || document.visibilityState === "hidden") return;

    pauseOtherBunnyVideos(frame);

    getBunnyPlayer(frame).then(player => {
        if (activeBunnyFrame !== frame || !frame.isConnected) {
            player.pause();
            return;
        }

        if (bunnyAudioEnabled) {
            player.unmute();
            player.setVolume?.(100);
        } else {
            player.mute();
        }

        player.play();
    }).catch(error => {
        console.warn("Bunny autoplay:", error);
    });
}

function setupBunnyAutoplay(root = document) {
    const frames = [];
    if (root.matches?.(".community-video-shell iframe")) frames.push(root);
    root.querySelectorAll?.(".community-video-shell iframe").forEach(frame => frames.push(frame));
    if (!frames.length) return;

    loadBunnyPlayerLibrary().catch(error => {
        console.warn("Bunny player library:", error);
    });

    if (!("IntersectionObserver" in window)) {
        frames.forEach(frame => addBunnyAudioButton(frame.closest(".community-video-shell"), frame));
        return;
    }

    if (!bunnyVideoObserver) {
        bunnyVideoObserver = new IntersectionObserver(entries => {
            // Pick the most visible video in the feed. This avoids two videos
            // competing when adjacent cards briefly overlap the threshold.
            const candidates = [...document.querySelectorAll(".community-video-shell iframe")]
                .map(frame => {
                    const rect = frame.getBoundingClientRect();
                    const visibleHeight = Math.max(0, Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0));
                    const ratio = rect.height ? visibleHeight / rect.height : 0;
                    return { frame, ratio };
                })
                .filter(item => item.ratio >= 0.55);

            candidates.sort((a, b) => b.ratio - a.ratio);
            const nextFrame = candidates[0]?.frame || null;

            if (nextFrame) activateBunnyFrame(nextFrame);
            else pauseOtherBunnyVideos(null);
        }, { threshold: [0, 0.25, 0.55, 0.75, 1] });
    }

    frames.forEach(frame => {
        addBunnyAudioButton(frame.closest(".community-video-shell"), frame);
        bunnyVideoObserver.observe(frame);
    });
}

// Pause all videos when the app is backgrounded or the tab is hidden.
document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") pauseOtherBunnyVideos(null);
});


/* ============================================================
   38A. COMMUNITY FEED TABS
============================================================ */

function setupFeedTabs() {
    const tabs = document.querySelectorAll("[data-feed-filter]");
    if (!tabs.length) return;

    tabs.forEach(button => {
        if (button.dataset.feedTabInitialized) return;
        button.dataset.feedTabInitialized = "true";

        button.addEventListener("click", () => {
            const filter = button.dataset.feedFilter;
            const hiddenFilter = $("feedFilter");
            if (!["popular", "latest", "following"].includes(filter)) return;

            if (hiddenFilter) hiddenFilter.value = filter;

            tabs.forEach(tab => {
                const active = tab.dataset.feedFilter === filter;
                tab.classList.toggle("active", active);
                tab.setAttribute("aria-pressed", String(active));
            });

            renderFeed();
        });
    });

    const initial = $("feedFilter")?.value || "latest";
    const selected = ["popular", "latest", "following"].includes(initial)
        ? initial
        : "latest";

    if ($("feedFilter")) $("feedFilter").value = selected;
    tabs.forEach(tab => {
        const active = tab.dataset.feedFilter === selected;
        tab.classList.toggle("active", active);
        tab.setAttribute("aria-pressed", String(active));
    });
}


/* ============================================================
   38B. IQRANIX CONFIRMATION PROMPT
============================================================ */

function confirmCommunityAction({
    title = "Are you sure?",
    message = "Would you like to continue?",
    confirmText = "Continue",
    cancelText = "Cancel",
    danger = true
} = {}) {
    return new Promise(resolve => {
        let modal = $("communityConfirmModal");

        if (!modal) {
            modal = document.createElement("div");
            modal.id = "communityConfirmModal";
            modal.className = "community-confirm-modal";
            modal.hidden = true;
            modal.innerHTML = `
                <div class="community-confirm-card" role="dialog" aria-modal="true" aria-labelledby="communityConfirmTitle" aria-describedby="communityConfirmMessage" tabindex="-1">
                    <div class="community-confirm-symbol"><i class="fa-solid fa-shield-halved" aria-hidden="true"></i></div>
                    <p class="community-confirm-kicker">IQRANIX COMMUNITY</p>
                    <h2 id="communityConfirmTitle">Confirm action</h2>
                    <p id="communityConfirmMessage"></p>
                    <div class="community-confirm-actions">
                        <button type="button" class="community-confirm-cancel" data-confirm-cancel>Cancel</button>
                        <button type="button" class="community-confirm-accept" data-confirm-accept>Delete</button>
                    </div>
                </div>
            `;
            document.body.appendChild(modal);
        }

        const card = modal.querySelector(".community-confirm-card");
        const titleNode = $("communityConfirmTitle");
        const messageNode = $("communityConfirmMessage");
        const accept = modal.querySelector("[data-confirm-accept]");
        const cancel = modal.querySelector("[data-confirm-cancel]");

        titleNode.textContent = title;
        messageNode.textContent = message;
        accept.textContent = confirmText;
        cancel.textContent = cancelText;
        accept.classList.toggle("is-danger", danger);
        accept.classList.toggle("is-primary", !danger);

        modal.hidden = false;
        requestAnimationFrame(() => {
            modal.classList.add("is-visible");
            card.focus();
        });

        const previousFocus = document.activeElement;
        let settled = false;

        const finish = answer => {
            if (settled) return;
            settled = true;
            modal.classList.remove("is-visible");
            modal.hidden = true;
            accept.removeEventListener("click", acceptAction);
            cancel.removeEventListener("click", cancelAction);
            modal.removeEventListener("click", backdropAction);
            document.removeEventListener("keydown", keyAction);
            if (previousFocus && typeof previousFocus.focus === "function") {
                previousFocus.focus();
            }
            resolve(answer);
        };

        const acceptAction = () => finish(true);
        const cancelAction = () => finish(false);
        const backdropAction = event => {
            if (event.target === modal) finish(false);
        };
        const keyAction = event => {
            if (event.key === "Escape") {
                event.preventDefault();
                finish(false);
            } else if (event.key === "Tab") {
                event.preventDefault();
                (document.activeElement === cancel ? accept : cancel).focus();
            }
        };

        accept.addEventListener("click", acceptAction);
        cancel.addEventListener("click", cancelAction);
        modal.addEventListener("click", backdropAction);
        document.addEventListener("keydown", keyAction);
    });
}


/* ============================================================
   39. COMMUNITY FEED
============================================================ */

function getDisplayedFeedPosts(sourcePosts = posts) {
    let displayed = [...sourcePosts];
    const filter = $("feedFilter")?.value || "latest";

    if (filter === "popular") {
        displayed.sort((a, b) =>
            (b.likeCount || 0) - (a.likeCount || 0)
        );
    }

    if (filter === "following") {
        displayed = displayed.filter(post =>
            followingIds.has(post.uid) || post.uid === currentUser?.uid
        );
    }

    return displayed;
}

// This signature contains fields that affect the card's actual content or
// media player. Engagement fields are intentionally excluded.
function getPostContentSignature(post) {
    const createdAt = getDateValue(post.createdAt);

    return JSON.stringify({
        id: post.id,
        uid: post.uid || "",
        authorName: post.authorName || "",
        username: post.username || "",
        avatar: post.avatar || "",
        text: post.text || "",
        mediaUrl: post.mediaUrl || "",
        mediaKey: post.mediaKey || "",
        mediaType: post.mediaType || "",
        mediaStorage: post.mediaStorage || "",
        videoId: post.videoId || "",
        libraryId: post.libraryId || "",
        thumbnailUrl: post.thumbnailUrl || "",
        fileName: post.fileName || "",
        fileSize: post.fileSize || 0,
        createdAt: createdAt ? createdAt.getTime() : null
    });
}

function canPatchPostEngagement(previousPosts, nextPosts) {
    if (!previousPosts.length || previousPosts.length !== nextPosts.length) {
        return false;
    }

    const previousById = new Map(
        previousPosts.map(post => [post.id, post])
    );

    // A changed card, a new/deleted post, or changed feed ordering still
    // needs the normal render. Only engagement-only updates are patched.
    for (const nextPost of nextPosts) {
        const previousPost = previousById.get(nextPost.id);

        if (
            !previousPost ||
            getPostContentSignature(previousPost) !==
                getPostContentSignature(nextPost)
        ) {
            return false;
        }
    }

    // The feed may be sorted by popularity. A changed like total can alter
    // that order, but existing cards can be moved in the DOM without replacing
    // their iframe nodes, so order changes are safe to patch too.
    return true;
}

function updatePostFollowButtons() {
    document.querySelectorAll('.post-card [data-action="follow-author"]').forEach(button => {
        const targetUid = button.dataset.targetUid;
        const isFollowing = !!targetUid && followingIds.has(targetUid);
        button.textContent = isFollowing ? "Following" : "Follow";
        button.classList.toggle("is-following", isFollowing);
        button.setAttribute("aria-pressed", String(isFollowing));
        button.disabled = !targetUid || followRequests.has(targetUid);
    });
}

function startFollowingSync(user) {
    if (stopFollowingList) {
        stopFollowingList();
        stopFollowingList = null;
    }

    followingIds = new Set();
    updatePostFollowButtons();

    if (!user?.uid) return;

    stopFollowingList = subscribeToFollowingList(
        user.uid,
        ids => {
            followingIds = new Set(ids || []);
            updatePostFollowButtons();
            // Keep the Following feed filter aligned with the same relationship source.
            if (($("feedFilter")?.value || "latest") === "following") {
                renderFeed();
            }
        },
        error => {
            console.error("Community following sync:", error);
            showToast("Unable to refresh follow status.");
        }
    );
}

async function togglePostAuthorFollow(targetUid, button) {
    if (!currentUser) {
        showToast("Please sign in to follow members.");
        return;
    }

    if (!targetUid || targetUid === currentUser.uid || followRequests.has(targetUid)) {
        return;
    }

    const shouldFollow = !followingIds.has(targetUid);
    followRequests.add(targetUid);
    updatePostFollowButtons();
    if (button) button.disabled = true;

    try {
        await setFollowing(currentUser.uid, targetUid, shouldFollow);
        // The shared onSnapshot listener is authoritative and updates every
        // visible copy of this author's Follow button across the Community feed.
        showToast(shouldFollow ? "You are now following this member." : "You unfollowed this member.");
    } catch (error) {
        console.error("Community follow action:", error);
        showToast(error?.message || "Unable to update follow status.");
    } finally {
        followRequests.delete(targetUid);
        updatePostFollowButtons();
    }
}

function updatePostEngagementUI() {
    const postById = new Map(posts.map(post => [post.id, post]));
    if (sharedPost) postById.set(sharedPost.id, sharedPost);

    // Update every visible copy of a post (main feed and profile) without
    // touching the card's media element or Bunny iframe.
    document.querySelectorAll(".post-card[data-post-id]").forEach(card => {
        const post = postById.get(card.dataset.postId);
        if (!post) return;

        const liked = (post.likes || []).includes(currentUser?.uid);
        const likeButton = card.querySelector(
            '.post-action[data-action="like"]'
        );
        const commentButton = card.querySelector(
            '.post-action[data-action="comment"]'
        );

        if (likeButton) {
            likeButton.classList.toggle("liked", liked);

            const icon = likeButton.querySelector("i");
            if (icon) {
                icon.className = liked
                    ? "fa-solid fa-heart"
                    : "fa-regular fa-heart";
            }

            const count = likeButton.querySelector("span");
            if (count) count.textContent = String(post.likeCount || 0);
        }

        if (commentButton) {
            const count = commentButton.querySelector("span");
            if (count) count.textContent = String(post.commentCount || 0);
        }
    });

    // Preserve the actual card/iframe elements while reflecting a changed
    // order in the Popular feed. appendChild moves an existing node; it does
    // not recreate the Bunny player.
    const displayed = getDisplayedFeedPosts(posts);
    const regularPosts = displayed.filter(post => post.mediaType !== "video");
    const videoPosts = displayed.filter(post => post.mediaType === "video");

    const reorderExistingCards = (container, orderedPosts) => {
        if (!container) return;

        const cardsById = new Map(
            [...container.querySelectorAll(".post-card")]
                .map(card => [card.dataset.postId, card])
        );

        // Reorder only cards that are genuinely out of position. Calling
        // appendChild on an already-correct card detaches/reinserts it, which
        // can reset an embedded video even though its content did not change.
        let cursor = container.firstElementChild;
        orderedPosts.forEach(post => {
            const card = cardsById.get(post.id);
            if (!card) return;

            if (card !== cursor) {
                container.insertBefore(card, cursor);
            }
            cursor = card.nextElementSibling;
        });
    };

    reorderExistingCards($("communityFeed"), regularPosts);

    // Do not move Bunny iframe cards during engagement-only snapshots.
    // Their like/comment counts update in place; video order is refreshed on
    // the next structural feed render so playback is never interrupted here.

    const emptyState = $("emptyFeed");
    const videoContainer = $("videoFeed");

    if (emptyState) emptyState.hidden = displayed.length > 0;
    if (videoContainer) videoContainer.hidden = videoPosts.length === 0;
    updatePostFollowButtons();
}

function renderFeed() {
    const container = $("communityFeed");
    const videoContainer = $("videoFeed");
    const emptyState = $("emptyFeed");

    if (!container) return;

    const displayed = getDisplayedFeedPosts(posts);
    const videoPosts = displayed.filter(post => post.mediaType === "video");
    const regularPosts = displayed.filter(post => post.mediaType !== "video");

    // Profile refreshes can call renderFeed even when no post content changed.
    // If the same cards are already mounted, update engagement labels only.
    // This is important for Bunny: replacing or even detaching an iframe can
    // make it stop and expose the player's navy loading/background screen.
    const cardsMatch = (target, expectedPosts) => {
        if (!target) return expectedPosts.length === 0;
        const existing = [...target.querySelectorAll(":scope > .post-card")];
        if (existing.length !== expectedPosts.length) return false;

        return expectedPosts.every((post, index) => {
            const card = existing[index];
            return card &&
                card.dataset.postId === post.id &&
                card.dataset.contentSignature === getPostContentSignature(post);
        });
    };

    const feedAlreadyCurrent =
        cardsMatch(container, regularPosts) &&
        cardsMatch(videoContainer, videoPosts);

    if (feedAlreadyCurrent) {
        updatePostEngagementUI();
        if (emptyState) emptyState.hidden = displayed.length > 0;
        if (videoContainer) videoContainer.hidden = videoPosts.length === 0;
        return;
    }

    // Only a genuine structural/content change reaches this point.
    pauseOtherBunnyVideos(null);

    container.innerHTML = regularPosts
        .map((post, index) => renderPost(post, index === 0 ? "eager" : "lazy"))
        .join("");

    if (videoContainer) {
        videoContainer.innerHTML = videoPosts
            .map((post, index) => renderPost(post, index === 0 ? "eager" : "lazy"))
            .join("");
    }

    if (emptyState) emptyState.hidden = displayed.length > 0;
    if (videoContainer) videoContainer.hidden = videoPosts.length === 0;

    attachPostActions(container);
    if (videoContainer) attachPostActions(videoContainer);

    setupBunnyAutoplay(container);
    if (videoContainer) setupBunnyAutoplay(videoContainer);
}


/* ============================================================
   39. BUNNY PLAYER HTML
============================================================ */

function renderBunnyPlayer(
    mediaData,
    className = "community-video-player",
    loading = "lazy"
) {
    const videoId = mediaData.videoId;

    const libraryId =
        mediaData.libraryId || BUNNY_LIBRARY_ID;

    let playerUrl = "";

    if (videoId) {
        playerUrl = getBunnyPlayerUrl(videoId, libraryId);

    } else {
        const oldUrl = getSafeMediaUrl(mediaData.mediaUrl);

        if (
            oldUrl.startsWith(
                "https://player.mediadelivery.net/"
            )
        ) {
            playerUrl = oldUrl;
        }
    }

    if (!playerUrl) return "";

    // Player.js controls playback as the card enters/leaves the viewport.
    // Keep the embed muted until the viewer explicitly enables sound once.
    const isStoryPlayer = className.includes("story-video-player");
    const shellStyle = isStoryPlayer
        ? "position:absolute;inset:0;width:100%;height:100%;"
        : "position:relative;";
    const frameStyle = isStoryPlayer
        ? "display:block;position:absolute;inset:0;width:100%;height:100%;border:0;"
        : "";
    const controlledUrl = new URL(playerUrl);
    controlledUrl.searchParams.set("autoplay", "false");
    controlledUrl.searchParams.set("muted", "true");

    return `
        <div class="community-video-shell" style="${shellStyle}">
            <iframe
                class="${escapeHTML(className)}"
                style="${frameStyle}"
                src="${escapeHTML(controlledUrl.href)}"
                loading="${loading === "eager" ? "eager" : "lazy"}"
                allow="accelerometer;gyroscope;autoplay;encrypted-media;picture-in-picture;fullscreen"
                allowfullscreen
                title="IQRANIX community video">
            </iframe>
        </div>
    `;
}


function ensurePostFollowStyles() {
    if (document.getElementById("iqranixPostFollowStyles")) return;

    const style = document.createElement("style");
    style.id = "iqranixPostFollowStyles";
    style.textContent = `
        .post-user-info {
            min-width: 0;
            flex: 1 1 auto;
        }
        .post-name-line {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 9px;
            min-width: 0;
        }
        .post-profile-link {
            color: inherit;
            text-decoration: none;
            min-width: 0;
        }
        .post-profile-link:hover .post-username {
            text-decoration: underline;
            text-underline-offset: 3px;
        }
        .post-follow-button {
            flex: 0 0 auto;
            min-width: 76px;
            min-height: 29px;
            padding: 5px 13px;
            border: 1px solid #07845D;
            border-radius: 999px;
            background: #07845D;
            color: #fff;
            font: inherit;
            font-size: 11px;
            font-weight: 700;
            line-height: 1.2;
            cursor: pointer;
            transition: background .18s ease, color .18s ease, opacity .18s ease;
        }
        .post-follow-button.is-following {
            background: #fff;
            color: #07845D;
        }
        .post-follow-button:disabled {
            opacity: .6;
            cursor: wait;
        }
    `;
    document.head.appendChild(style);
}

/* ============================================================
   40. POST CARD
============================================================ */

function renderPost(post, mediaLoading = "lazy") {
    const liked = (post.likes || []).includes(currentUser?.uid);
    const ownPost = post.uid === currentUser?.uid;
    const mediaUrl = getSafeMediaUrl(post.mediaUrl);
    let mediaHTML = "";

    if (post.mediaType === "video") {
        mediaHTML = `<div class="post-media post-video-media">${renderBunnyPlayer(post, "community-video-player", mediaLoading)}</div>`;
    } else if (mediaUrl && post.mediaType === "image") {
        mediaHTML = `
            <div class="post-media">
                <img src="${escapeHTML(mediaUrl)}" alt="Community post" loading="${mediaLoading === "eager" ? "eager" : "lazy"}" decoding="async"${mediaLoading === "eager" ? ' fetchpriority="high"' : ""}>
            </div>`;
    }

    return `
        <article class="post-card" data-post-id="${escapeHTML(post.id)}" data-content-signature="${escapeHTML(getPostContentSignature(post))}">
            <header class="post-header">
                <img class="post-profile-photo" src="${escapeHTML(post.avatar || getAvatar({}))}" alt="Profile" loading="lazy">
                <div class="post-user-info">
                    <div class="post-name-line">
                        <a class="post-profile-link"
                            href="member.html?uid=${encodeURIComponent(post.uid || "")}" 
                            aria-label="View ${escapeHTML(post.authorName || "IQRANIX Member")} profile">
                            <h4 class="post-username" data-iqranix-user-uid="${escapeHTML(post.uid || "")}">${escapeHTML(post.authorName || "IQRANIX Member")}</h4>
                        </a>
                        ${!ownPost && post.uid ? `
                            <button type="button"
                                class="post-follow-button ${followingIds.has(post.uid) ? "is-following" : ""}"
                                data-action="follow-author"
                                data-target-uid="${escapeHTML(post.uid)}"
                                aria-pressed="${followingIds.has(post.uid) ? "true" : "false"}"
                                ${followRequests.has(post.uid) ? "disabled" : ""}>
                                ${followingIds.has(post.uid) ? "Following" : "Follow"}
                            </button>
                        ` : ""}
                    </div>
                    <p class="post-meta">@${escapeHTML(post.username || "member")} <span aria-hidden="true">·</span> ${getTimeAgo(post.createdAt)}</p>
                </div>
                <div class="post-menu-wrap">
                    <button type="button" class="post-menu" data-action="toggle-menu" aria-label="Post options" aria-expanded="false" aria-haspopup="true">
                        <i class="fa-solid fa-ellipsis"></i>
                    </button>
                    <div class="post-options-menu" hidden>
                        <button type="button" data-action="save">
                            <i class="fa-regular fa-bookmark"></i>
                            <span>Save post</span>
                        </button>
                        <button type="button" data-action="report">
                            <i class="fa-regular fa-flag"></i>
                            <span>Report post</span>
                        </button>
                        ${ownPost ? `<button type="button" class="post-option-danger" data-action="delete"><i class="fa-regular fa-trash-can"></i><span>Delete post</span></button>` : ""}
                    </div>
                </div>
            </header>
            ${post.text ? `<div class="post-caption">${escapeHTML(post.text).replace(/\n/g, "<br>")}</div>` : ""}
            ${mediaHTML}
            <footer class="post-actions">
                <button type="button" class="post-action ${liked ? "liked" : ""}" data-action="like" aria-label="Like post">
                    <i class="${liked ? "fa-solid" : "fa-regular"} fa-heart"></i><span>${post.likeCount || 0}</span>
                </button>
                <button type="button" class="post-action" data-action="comment" aria-label="Comments">
                    <i class="fa-regular fa-comment"></i><span>${post.commentCount || 0}</span>
                </button>
                <button type="button" class="post-action" data-action="share" aria-label="Share post">
                    <i class="fa-solid fa-paper-plane"></i><span>Share</span>
                </button>
            </footer>
        </article>`;
}

/* ============================================================
   41. POST ACTIONS
============================================================ */

function attachPostActions(container) {
    container.querySelectorAll(".post-card")
        .forEach(card => {
            if (card.dataset.initialized) return;

            card.dataset.initialized = "true";

            card.addEventListener("click", async event => {
                const button = event.target.closest("[data-action]");

                if (!button) return;

                const action = button.dataset.action;
                const postId = card.dataset.postId;

                if (action === "follow-author") {
                    event.preventDefault();
                    event.stopPropagation();
                    await togglePostAuthorFollow(button.dataset.targetUid, button);
                    return;
                }

                if (action === "like") {
                    await toggleLike(postId);
                }

                if (action === "toggle-menu") {
                    const menu = card.querySelector(".post-options-menu");
                    const willOpen = !!menu?.hidden;
                    container.querySelectorAll(".post-options-menu").forEach(item => {
                        item.hidden = true;
                    });
                    container.querySelectorAll('[data-action="toggle-menu"]').forEach(item => {
                        item.setAttribute("aria-expanded", "false");
                    });
                    if (menu && willOpen) {
                        menu.hidden = false;
                        button.setAttribute("aria-expanded", "true");
                    }
                    return;
                }

                if (action === "save") {
                    await savePost(postId);
                    const menu = card.querySelector(".post-options-menu");
                    if (menu) menu.hidden = true;
                    card.querySelector('[data-action="toggle-menu"]')?.setAttribute("aria-expanded", "false");
                }

                if (action === "report") {
                    openPostReport(postId);
                }

                if (action === "delete") {
                    await deletePost(postId);
                }

                if (action === "share") {
                    await sharePost(postId);
                }

                if (action === "comment") {
                    openComments(postId);
                }
            });
        });

    updatePostFollowButtons();
}


/* ============================================================
   42. LIKE POST
============================================================ */

async function toggleLike(postId) {
    const post = getPostById(postId);

    if (!post || !currentUser) {
        if (!currentUser) showToast("Please sign in to like posts.");
        return;
    }

    try {
        const result = await sendCommunityAction("/api/like", {
            postId
        });

        if (typeof result.liked !== "boolean") {
            throw new Error("The Community Worker returned an invalid like response.");
        }

        // The live posts listener will render the authoritative likes/count.

    } catch (error) {
        console.error("Like error:", error);
        showToast(error.message || "Unable to update like. Please try again.");
    }
}


/* ============================================================
   43. COMMENTS — OPEN COMMENT WINDOW
============================================================ */

function openComments(postId) {
    if (!currentUser) {
        showToast("Please sign in to view comments.");
        return;
    }

    const post = getPostById(postId);

    if (!post) {
        showToast("This post is no longer available.");
        return;
    }

    const modal = $("commentsModal");
    const input = $("commentInput");
    const error = $("commentError");

    if (!modal || !$("commentsList")) {
        showToast("The comments window is missing from the page.");
        return;
    }

    stopCommentsListener();

    activeCommentPostId = postId;

    if (input) input.value = "";
    if (error) error.textContent = "";

    openModal(modal);

    listenToComments(postId);

    setTimeout(() => input?.focus(), 100);
}


/* ============================================================
   44. COMMENTS — LIVE FIRESTORE LISTENER
============================================================ */

function listenToComments(postId) {
    const commentsList = $("commentsList");

    if (!commentsList) return;

    commentsList.innerHTML = `
        <div class="empty-state">Loading comments...</div>
    `;

    const commentsQuery = query(
        collection(db, "posts", postId, "comments"),
        orderBy("createdAt", "asc"),
        limit(200)
    );

    activeCommentUnsubscribe = onSnapshot(
        commentsQuery,

        snapshot => {
            if (activeCommentPostId !== postId) return;

            const comments = snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }));

            renderComments(comments);
        },

        error => {
            console.error("Comments listener:", error);

            if (commentsList) {
                commentsList.innerHTML = `
                    <div class="empty-state">
                        Unable to load comments.
                        Please check your connection and Firestore rules.
                    </div>
                `;
            }
        }
    );
}


/* ============================================================
   45. COMMENTS — RENDER
============================================================ */

function renderComments(comments) {
    const container = $("commentsList");

    if (!container) return;

    if (!comments.length) {
        container.innerHTML = `
            <div class="empty-state">
                <p>No comments yet.</p>
                <p>Start the conversation.</p>
            </div>
        `;

        return;
    }

    container.innerHTML = comments.map(comment => {
        const ownComment =
            comment.uid === currentUser?.uid;

        return `
            <article
                class="community-comment"
                data-comment-id="${escapeHTML(comment.id)}">

                <img
                    class="comment-avatar"
                    src="${escapeHTML(comment.avatar || getAvatar({}))}"
                    alt=""
                    loading="lazy">

                <div class="comment-content">

                    <div class="comment-bubble">

                        <strong data-iqranix-user-uid="${escapeHTML(comment.uid || "")}">
                            ${escapeHTML(comment.authorName || "IQRANIX Member")}
                        </strong>

                        <p>
                            ${escapeHTML(comment.text || "")}
                        </p>

                    </div>

                    <div class="comment-meta">
                        <span>${getTimeAgo(comment.createdAt)}</span>

                        ${ownComment ? `
                            <button
                                type="button"
                                class="comment-delete"
                                data-delete-comment="${escapeHTML(comment.id)}">
                                Delete
                            </button>
                        ` : ""}
                    </div>

                </div>
            </article>
        `;
    }).join("");

    container.querySelectorAll("[data-delete-comment]")
        .forEach(button => {
            button.addEventListener("click", () => {
                deleteComment(
                    activeCommentPostId,
                    button.dataset.deleteComment
                );
            });
        });

    container.scrollTop = container.scrollHeight;
}


/* ============================================================
   46. COMMENTS — SUBMIT
============================================================ */

async function submitComment(event) {
    event.preventDefault();

    const postId = activeCommentPostId;

    const input = $("commentInput");
    const error = $("commentError");
    const button = $("sendCommentBtn");

    if (!postId || !currentUser || !currentProfile || !input) {
        return;
    }

    const text = input.value.trim();

    if (!text) {
        if (error) error.textContent = "Write a comment first.";

        return;
    }

    // The Actions Worker accepts comments up to 1,000 characters.
    if (text.length > 1000) {
        if (error) {
            error.textContent =
                "Comments cannot exceed 1,000 characters.";
        }

        return;
    }

    if (error) error.textContent = "";

    if (button) button.disabled = true;

    try {
        // Generate the comment ID locally; the Worker creates the document.
        const commentRef = doc(
            collection(db, "posts", postId, "comments")
        );

        await sendCommunityAction("/api/comment", {
            postId,
            commentId: commentRef.id,
            text,
            authorName: getDisplayName(currentProfile),
            username: currentProfile.username || "",
            avatar: getAvatar(currentProfile)
        });

        if (activeCommentPostId === postId && input) {
            input.value = "";
            input.focus();
        }

    } catch (err) {
        console.error("Comment submission:", err);

        if (error) {
            error.textContent =
                "Unable to send comment. Please try again.";
        }

    } finally {
        if (button) button.disabled = false;
    }
}


/* ============================================================
   47. COMMENTS — DELETE
============================================================ */

async function deleteComment(postId, commentId) {
    if (!currentUser || !postId || !commentId) return;

    const confirmed = await confirmCommunityAction({
        title: "Delete comment?",
        message: "This comment will be permanently removed from the conversation.",
        confirmText: "Delete comment"
    });
    if (!confirmed) return;

    try {
        await sendCommunityAction("/api/comment-delete", {
            postId,
            commentId
        });

        // The Worker verifies comment ownership before deleting it.
        // The live comments listener removes it from the window.
        showToast("Comment deleted.");

    } catch (error) {
        console.error("Comment deletion:", error);
        showToast("Unable to delete comment.");
    }
}


/* ============================================================
   48. DELETE POST AND MEDIA
============================================================ */

async function deletePost(postId) {
    if (!currentUser) return;

    const confirmed = await confirmCommunityAction({
        title: "Delete post?",
        message: "This post and its attached media will be removed from your community feed.",
        confirmText: "Delete post"
    });
    if (!confirmed) return;

    try {
        const postRef = doc(db, "posts", postId);

        const snapshot = await getDoc(postRef);

        if (!snapshot.exists()) {
            showToast("This post no longer exists.");

            return;
        }

        const postData = snapshot.data();

        if (postData.uid !== currentUser.uid) {
            showToast("You can only delete your own posts.");

            return;
        }

        await deleteDoc(postRef);

        if (
            postData.videoId ||
            postData.mediaKey ||
            postData.mediaStorage
        ) {
            try {
                await deleteCommunityMedia({
                    videoId: postData.videoId,
                    libraryId: postData.libraryId,

                    mediaKey: postData.mediaKey,
                    mediaStorage: postData.mediaStorage
                });

            } catch (mediaError) {
                console.error("Post media deletion:", mediaError);

                showToast(
                    "Post deleted, but its media could not be removed."
                );

                return;
            }
        }

        showToast("Post deleted.");

    } catch (error) {
        console.error(error);
        showToast("Unable to delete post.");
    }
}


/* ============================================================
   SAVE POST / OPEN REPORT PAGE
============================================================ */

async function savePost(postId) {
    const post = getPostById(postId);

    if (!post || !currentUser) {
        showToast("Please sign in to save content.");
        return;
    }

    const itemId = `post_${postId}`;
    const savedRef = doc(db, "users", currentUser.uid, "savedItems", itemId);

    try {
        const existing = await getDoc(savedRef);

        if (existing.exists()) {
            await deleteDoc(savedRef);
            showToast("Removed from saved items.");
            return;
        }

        await setDoc(savedRef, {
            uid: currentUser.uid,
            contentType: post.mediaType === "video" ? "reel" : "post",
            contentId: post.id,
            authorUid: post.uid || "",
            authorName: post.authorName || "IQRANIX Member",
            username: post.username || "member",
            text: post.text || "",
            mediaType: post.mediaType || "text",
            mediaUrl: getSafeMediaUrl(post.mediaUrl) || "",
            videoId: post.videoId || "",
            libraryId: post.libraryId || BUNNY_LIBRARY_ID,
            createdAt: post.createdAt || null,
            savedAt: serverTimestamp()
        });

        showToast("Saved to your account.");

    } catch (error) {
        console.error("Save post error:", error);
        showToast(
            error?.message
                ? `Unable to save: ${error.message}`
                : "Unable to save this post. Please try again."
        );
    }
}

function openPostReport(postId) {
    const post = getPostById(postId);

    if (!post) {
        showToast("This post is no longer available.");
        return;
    }

    const reportType = post.mediaType === "video" ? "reel" : "post";
    const reportUrl = new URL("report.html", window.location.href);
    reportUrl.searchParams.set("type", reportType);
    reportUrl.searchParams.set("postId", post.id);
    reportUrl.searchParams.set("username", post.username || "member");
    window.location.href = reportUrl.href;
}


/* ============================================================
   49. SHARE POST
============================================================ */

async function sharePost(postId) {
    const post = getPostById(postId);

    if (!post) return;

    const text =
        `${post.authorName || "IQRANIX Member"} on IQRANIX:\n\n` +
        `${post.text || "Shared a photo or video."}`;

    const postUrl = new URL(window.location.href);
    postUrl.search = "";
    postUrl.hash = "";
    postUrl.searchParams.set("post", postId);

    try {
        if (navigator.share) {
            await navigator.share({
                title: "IQRANIX Community — Shared post",
                text,
                url: postUrl.href
            });

        } else if (navigator.clipboard) {
            await navigator.clipboard.writeText(
                `${text}\n\nOpen this post on IQRANIX:\n${postUrl.href}`
            );

            showToast("Post link copied.");

        } else {
            showToast("Sharing is unavailable.");
        }

    } catch (error) {
        if (error.name !== "AbortError") {
            console.error(error);
        }
    }
}


/* ============================================================
   50. STORIES LISTENER
============================================================ */

function listenToStories() {
    const storiesQuery = query(
        collection(db, "stories"),
        orderBy("createdAt", "desc"),
        limit(100)
    );

    const unsubscribe = onSnapshot(
        storiesQuery,

        snapshot => {
            const now = Date.now();

            stories = snapshot.docs
                .map(item => ({
                    id: item.id,
                    ...item.data()
                }))
                .filter(story => {
                    if (!story.expiresAt) return true;

                    const expiry = getDateValue(story.expiresAt);

                    return expiry && expiry.getTime() > now;
                });

            renderStories();

            updateProfileStoryState();
        },

        error => {
            console.error("Stories listener:", error);
        }
    );

    listeners.push(unsubscribe);
}


/* ============================================================
   51. RENDER STORIES — SHARE AN ATHAR
============================================================ */

function renderStories() {
    const container = $("nurStories");
    const dynamicStories = $("communityStories") || container;
    const yourNur = $("yourNur");

    if (!container || !currentUser) return;

    const otherStories = new Map();

    stories.forEach(story => {
        if (story.uid !== currentUser.uid && !otherStories.has(story.uid)) {
            otherStories.set(story.uid, story);
        }
    });

    const latestMyStory = stories.find(story => story.uid === currentUser.uid);

    // Keep the authored Your Nūr tile intact; render only other members after it.
    if (dynamicStories) {
        dynamicStories.innerHTML = Array.from(otherStories.values()).map(story => `
            <button type="button" class="nur-story-item" data-story-id="${escapeHTML(story.id)}">
                <span class="nur-story-ring">
                    <img src="${escapeHTML(story.avatar || getAvatar({}))}" alt="" loading="lazy">
                </span>
                <span class="nur-story-name" data-iqranix-user-uid="${escapeHTML(story.uid || "")}">${escapeHTML(story.username || story.authorName || "Member")}</span>
            </button>
        `).join("");
    }

    const openMyStoryAction = () => {
        if (latestMyStory) showStory(latestMyStory);
        else openStoryGallery();
    };

    if (yourNur && !yourNur.dataset.storyInitialized) {
        yourNur.dataset.storyInitialized = "true";
        yourNur.addEventListener("click", openMyStoryAction);
        yourNur.addEventListener("keydown", event => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                openMyStoryAction();
            }
        });
    }

    if (yourNur) yourNur.classList.toggle("has-story", Boolean(latestMyStory));

    dynamicStories?.querySelectorAll("[data-story-id]").forEach(item => {
        const openAction = () => {
            const story = stories.find(entry => entry.id === item.dataset.storyId);
            if (story) showStory(story);
        };
        item.addEventListener("click", openAction);
        item.addEventListener("keydown", event => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                openAction();
            }
        });
    });
}

/* ============================================================
   52. PROFILE STORY STATE
============================================================ */

function updateProfileStoryState() {
    const button = $("profileStoryBtn");

    if (!button) return;

    const hasStory = stories.some(
        story => story.uid === currentUser?.uid
    );

    button.classList.toggle("has-story", hasStory);
}


/* ============================================================
   53. STORY VIEWER
============================================================ */

function showStory(story) {
    const container = $("storyViewerContent");

    if (!container || !currentUser) return;

    // Expand the story modal and its content to the full browser viewport.
    // 100dvh handles mobile browser viewport changes more reliably than 100vh.
    if (storyModal) {
        storyModal.style.position = "fixed";
        storyModal.style.inset = "0";
        storyModal.style.width = "100vw";
        storyModal.style.height = "100dvh";
        storyModal.style.maxWidth = "none";
        storyModal.style.maxHeight = "none";
        storyModal.style.margin = "0";
        storyModal.style.padding = "0";
        storyModal.style.borderRadius = "0";
        storyModal.style.zIndex = "99999";
        storyModal.style.overflow = "hidden";
    }

    if (document.body.dataset.storyPreviousOverflow === undefined) {
        document.body.dataset.storyPreviousOverflow =
            document.body.style.overflow || "";
    }
    document.body.style.overflow = "hidden";

    container.style.position = "fixed";
    container.style.inset = "0";
    container.style.width = "100vw";
    container.style.height = "100dvh";
    container.style.minHeight = "100dvh";
    container.style.maxWidth = "none";
    container.style.maxHeight = "none";
    container.style.margin = "0";
    container.style.padding = "0";
    container.style.borderRadius = "0";
    container.style.overflow = "hidden";
    container.style.background = "#07172f";
    container.style.zIndex = "100000";

    activeStory = story;
    pauseOtherBunnyVideos(null);

    let mediaHTML = "";

    if (story.mediaUrl && story.mediaType === "video") {
        mediaHTML = `
            <div class="story-video-container" style="position:absolute;inset:0;width:100%;height:100%;">
                ${renderBunnyPlayer(
                    story,
                    "story-media story-video-player",
                    "eager"
                )}
            </div>
        `;

    } else if (story.mediaUrl) {
        mediaHTML = `
            <img
                src="${escapeHTML(getSafeMediaUrl(story.mediaUrl))}"
                alt="Story"
                class="story-media"
                style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain;">
        `;

    } else {
        mediaHTML = `
            <div class="story-text">
                ${escapeHTML(story.text || "")}
            </div>
        `;
    }

    const ownStory = story.uid === currentUser.uid;

    const ownerStories = stories.filter(
        item => item.uid === story.uid
    );

    const storyIndex = ownerStories.findIndex(
        item => item.id === story.id
    );

    container.innerHTML = `
        <div class="story-author">

            <img
                src="${escapeHTML(story.avatar || getAvatar({}))}"
                alt=""
                class="story-author-avatar">

            <div>
                <h3 data-iqranix-user-uid="${escapeHTML(story.uid || "")}">
                    ${escapeHTML(story.authorName || "Member")}
                </h3>

                <p>${getTimeAgo(story.createdAt)}</p>
            </div>

            ${ownStory ? `
                <button
                    type="button"
                    data-delete-story="${escapeHTML(story.id)}"
                    aria-label="Delete story">

                    <i class="fa-solid fa-trash"></i>
                </button>
            ` : ""}

        </div>

        <div class="story-progress">
            <span></span>
        </div>

        ${mediaHTML}

        <div class="story-viewer-navigation">

            <button
                type="button"
                data-story-previous
                aria-label="Previous story">
                <i class="fa-solid fa-chevron-left"></i>
            </button>

            <button
                type="button"
                data-story-next
                aria-label="Next story">
                <i class="fa-solid fa-chevron-right"></i>
            </button>

        </div>
    `;

    container.querySelector("[data-delete-story]")
        ?.addEventListener("click", () => {
            deleteStory(story);
        });

    container.querySelector("[data-story-previous]")
        ?.addEventListener("click", () => {
            if (storyIndex > 0) {
                showStory(ownerStories[storyIndex - 1]);
            }
        });

    container.querySelector("[data-story-next]")
        ?.addEventListener("click", () => {
            if (storyIndex < ownerStories.length - 1) {
                showStory(ownerStories[storyIndex + 1]);
            } else {
                closeModal(storyModal);
            }
        });

    openModal(storyModal);
    setupBunnyAutoplay(container);
}


/* ============================================================
   54. DELETE STORY
============================================================ */

async function deleteStory(story) {
    if (!currentUser || story.uid !== currentUser.uid) {
        showToast("You can only delete your own story.");

        return;
    }

    const confirmed = await confirmCommunityAction({
        title: "Delete story?",
        message: "This Nūr moment will be removed from your story and will no longer be visible to the community.",
        confirmText: "Delete story"
    });
    if (!confirmed) return;

    try {
        await deleteDoc(doc(db, "stories", story.id));

        if (
            story.videoId ||
            story.mediaKey ||
            story.mediaStorage
        ) {
            try {
                await deleteCommunityMedia({
                    videoId: story.videoId,
                    libraryId: story.libraryId,

                    mediaKey: story.mediaKey,
                    mediaStorage: story.mediaStorage
                });

            } catch (mediaError) {
                console.error("Story media cleanup:", mediaError);

                closeModal(storyModal);

                showToast(
                    "Story deleted, but media cleanup could not be completed."
                );

                return;
            }
        }

        closeModal(storyModal);

        showToast("Story deleted.");

    } catch (error) {
        console.error("Story deletion:", error);
        showToast("Unable to delete story.");
    }
}


/* ============================================================
   55. USERS LISTENER
============================================================ */

function listenToUsers() {
    let legacyUsers = [];
    let publicUsers = [];

    const renderMergedUsers = () => {
        const merged = new Map();
        legacyUsers.forEach(user => merged.set(user.uid, user));
        publicUsers.forEach(user => merged.set(user.uid, user));
        users = [...merged.values()];
        renderDiscoverPeople(users);
    };

    const legacyUnsubscribe = onSnapshot(
        query(collection(db, "users"), limit(100)),
        snapshot => {
            legacyUsers = snapshot.docs.map(item => ({
                uid: item.id,
                ...item.data()
            }));
            renderMergedUsers();
        },
        error => console.error("Legacy users listener:", error)
    );

    const publicUnsubscribe = onSnapshot(
        query(collection(db, "publicProfiles"), limit(100)),
        snapshot => {
            publicUsers = snapshot.docs.map(item => ({
                uid: item.id,
                ...item.data()
            }));
            renderMergedUsers();
        },
        error => console.error("Public profiles listener:", error)
    );

    listeners.push(() => {
        legacyUnsubscribe();
        publicUnsubscribe();
    });
}


/* ============================================================
   56. DISCOVER PEOPLE
============================================================ */

function renderDiscoverPeople(userList) {
    const container = $("exploreResults");

    if (!container || !currentUser) return;

    const suggestions = userList.filter(
        user => user.uid !== currentUser.uid
    );

    if (!suggestions.length) {
        container.innerHTML = `
            <div class="empty-state">
                Discover people will appear here.
            </div>
        `;

        return;
    }

    container.innerHTML = suggestions
        .slice(0, 15)
        .map(user => `
            <div class="explore-user-card">

                <img
                    src="${escapeHTML(getAvatar(user))}"
                    alt=""
                    loading="lazy">

                <h4 data-iqranix-user-uid="${escapeHTML(user.uid || "")}">
                    ${escapeHTML(getDisplayName(user))}
                </h4>

                <p>
                    @${escapeHTML(user.username || "member")}
                </p>

            </div>
        `)
        .join("");
}


/* ============================================================
   57. OWN PROFILE LISTENER
============================================================ */

function listenToOwnProfile() {
    const unsubscribe = onSnapshot(
        doc(db, "users", currentUser.uid),

        snapshot => {
            if (!snapshot.exists()) return;

            currentProfile = {
                ...snapshot.data(),
                uid: currentUser.uid
            };

            updateProfileUI();
            renderFeed();
            renderStories();
        },

        error => {
            console.error("Profile listener:", error);
        }
    );

    listeners.push(unsubscribe);
}


/* ============================================================
   58. PROFILE EDITING
============================================================ */

function setupProfileEditor() {
    addEvent("editProfileBtn", "click", () => {
        if (!currentProfile) return;

        const nameInput = $("editName");
        const avatarInput = $("editAvatar");
        const bioInput = $("editBio");

        if (nameInput) {
            nameInput.value = getDisplayName(currentProfile);
        }

        if (avatarInput) {
            avatarInput.value = currentProfile.avatar || "";
        }

        if (bioInput) {
            bioInput.value = currentProfile.bio || "";
        }

        setText("editProfileError", "");

        openModal(editProfileModal);
    });

    addEvent("editProfileForm", "submit", saveProfile);
}

async function saveProfile(event) {
    event.preventDefault();

    const name = $("editName")?.value.trim();
    const avatar = $("editAvatar")?.value.trim();
    const bio = $("editBio")?.value.trim();

    const error = $("editProfileError");

    if (error) error.textContent = "";

    if (!name) {
        if (error) error.textContent = "Please enter your name.";

        return;
    }

    if (avatar && !/^https?:\/\/\S+$/i.test(avatar)) {
        if (error) error.textContent = "Enter a valid image URL.";

        return;
    }

    try {
        await updateDoc(
            doc(db, "users", currentUser.uid),
            {
                name,
                displayName: name,
                avatar,
                bio
            }
        );

        currentProfile.name = name;
        currentProfile.displayName = name;
        currentProfile.avatar = avatar;
        currentProfile.bio = bio;

        await syncOwnPublicProfile();

        updateProfileUI();

        closeModal(editProfileModal);

        showToast("Profile updated!");

    } catch (err) {
        console.error(err);

        if (error) {
            error.textContent = "Unable to update your profile.";
        }
    }
}


/* ============================================================
   59. PROFILE ACTIONS
============================================================ */

function setupProfileActions() {
    addEvent("shareProfileBtn", "click", async () => {
        if (!currentProfile) return;

        const profileLink =
            `${window.location.origin}${window.location.pathname}?user=${encodeURIComponent(currentProfile.username)}`;

        try {
            if (navigator.share) {
                await navigator.share({
                    title: "IQRANIX Profile",

                    text:
                        `Connect with ${getDisplayName(currentProfile)} on IQRANIX.`,

                    url: profileLink
                });

            } else if (navigator.clipboard) {
                await navigator.clipboard.writeText(profileLink);

                showToast("Profile link copied.");

            } else {
                showToast("Sharing is unavailable.");
            }

        } catch (error) {
            if (error.name !== "AbortError") {
                console.error(error);
            }
        }
    });

    addEvent("profileAddPeopleBtn", "click", () => {
        $("exploreResults")?.scrollIntoView({
            behavior: "smooth"
        });
    });

    addEvent("profileMenuBtn", "click", () => {
        showToast("Profile settings will be added separately.");
    });
}


/* ============================================================
   60. NOTIFICATIONS WINDOW
============================================================ */

function openNotifications() {
    const modal = $("notificationsModal");
    const list = $("notificationsList");

    if (!modal) {
        showToast("Notifications are not available on this page yet.");

        return;
    }

    if (list) {
        list.innerHTML = `
            <div class="empty-state">
                <p>No notifications to display yet.</p>
            </div>
        `;
    }

    openModal(modal);
}


/* ============================================================
   61. PROFILE TABS
============================================================ */

function setupProfileTabs() {
    document.querySelectorAll("[data-profile-tab]")
        .forEach(button => {
            if (button.dataset.tabInitialized) return;

            button.dataset.tabInitialized = "true";

            button.addEventListener("click", () => {
                const tab = button.dataset.profileTab;

                document.querySelectorAll("[data-profile-tab]")
                    .forEach(item => {
                        item.classList.toggle(
                            "active",
                            item === button
                        );
                    });

                if (tab === "posts") {
                    renderProfilePosts();

                } else if (tab === "reels") {
                    window.location.href = "reels.html";

                } else {
                    showToast("Tagged posts will be added later.");
                }
            });
        });
}


/* ============================================================
   62. PROFILE POSTS
============================================================ */

function renderProfilePosts() {
    const container = $("profilePosts");

    if (!container || !currentUser) return;

    const myPosts = posts.filter(
        post => post.uid === currentUser.uid
    );

    if (!myPosts.length) {
        container.innerHTML = `
            <div class="empty-state">
                <p>No posts yet.</p>
                <p>Share your first post with the community.</p>
            </div>
        `;

        return;
    }

    container.innerHTML = myPosts.map(renderPost).join("");

    attachPostActions(container);
}


/* ============================================================
   63. LOGOUT
============================================================ */

function setupLogout() {
    // Logout remains handled by the shared navigation.
}


/* ============================================================
   64. PAGE CLEANUP
============================================================ */

window.addEventListener("pagehide", () => {
    stopListeners();
    stopCommentsListener();
    stopStoryVideo();
});


/* ============================================================
   65. INITIALIZE
============================================================ */

console.log("IQRANIX Community JavaScript initialized.");
console.log("Community Worker:", COMMUNITY_MEDIA_WORKER);
console.log("Bunny Library:", BUNNY_LIBRARY_ID);
console.log("Bunny TUS endpoint:", BUNNY_TUS_ENDPOINT);


/* ============================================================
   END OF IQRANIX COMMUNITY JAVASCRIPT
============================================================ */
