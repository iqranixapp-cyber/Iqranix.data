
/* =========================================================
   IQRANIX COMMUNITY
   Complete Community JavaScript
   Firebase SDK 12.17.1
   ========================================================= */

import { auth, db } from "./firebase-config.js";

import {
    onAuthStateChanged,
    signOut
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    doc,
    getDoc,
    setDoc,
    updateDoc,
    addDoc,
    deleteDoc,
    collection,
    getDocs,
    query,
    orderBy,
    limit,
    startAfter,
    serverTimestamp,
    arrayUnion,
    arrayRemove,
    increment,
    runTransaction
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


/* =========================================================
   ELEMENTS AND STATE
   ========================================================= */

const $ = id => document.getElementById(id);

const loader = $("communityAccessLoader");
const app = $("communityApp");

let currentUser = null;
let currentProfile = null;

let currentFilter = "all";
let currentPage = "home";
let currentCreateType = "post";

let postsCache = [];
let groupsCache = [];
let storiesCache = [];

let lastPostDocument = null;
let hasMorePosts = true;
let loadingPosts = false;
let communityInitialized = false;

const DEFAULT_AVATAR =
    "https://placehold.co/100x100/102a35/ffffff?text=I";


/* =========================================================
   HELPERS
   ========================================================= */

function showToast(message) {
    const toast = $("communityToast");
    if (!toast) return;

    toast.textContent = message;
    toast.classList.add("show");

    clearTimeout(showToast.timer);

    showToast.timer = setTimeout(() => {
        toast.classList.remove("show");
    }, 3000);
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

function safeImage(url) {
    if (typeof url !== "string" || !url.trim()) {
        return DEFAULT_AVATAR;
    }

    try {
        const parsed = new URL(url);

        if (!["https:", "http:"].includes(parsed.protocol)) {
            return DEFAULT_AVATAR;
        }

        return parsed.href;
    } catch {
        return DEFAULT_AVATAR;
    }
}

function timestampToDate(timestamp) {
    if (!timestamp) return null;

    if (typeof timestamp.toDate === "function") {
        return timestamp.toDate();
    }

    if (timestamp instanceof Date) {
        return timestamp;
    }

    return null;
}

function timeAgo(timestamp) {
    const date = timestampToDate(timestamp);

    if (!date) return "Just now";

    const seconds = Math.floor(
        (Date.now() - date.getTime()) / 1000
    );

    if (seconds < 60) return "Just now";
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
    if (seconds < 604800) return `${Math.floor(seconds / 86400)}d ago`;

    return date.toLocaleDateString();
}

function getUserName(profile) {
    return profile?.displayName ||
        profile?.name ||
        "IQRANIX Member";
}

function getUserAvatar(profile) {
    return safeImage(
        profile?.photoURL ||
        profile?.avatar ||
        DEFAULT_AVATAR
    );
}

function setButtonLoading(button, loading, text = "Please wait...") {
    if (!button) return;

    if (loading) {
        if (!button.dataset.originalText) {
            button.dataset.originalText = button.textContent;
        }

        button.disabled = true;
        button.textContent = text;
    } else {
        button.disabled = false;
        button.textContent =
            button.dataset.originalText || "Submit";

        delete button.dataset.originalText;
    }
}

function getErrorMessage(error) {
    console.error(error);

    if (error?.code === "permission-denied") {
        return "Access denied. Please check your Firestore security rules.";
    }

    if (error?.code === "unavailable") {
        return "Firebase is temporarily unavailable. Check your connection.";
    }

    return error?.message || "Something went wrong.";
}


/* =========================================================
   AUTHENTICATION
   ========================================================= */

onAuthStateChanged(auth, async user => {

    if (!user) {
        window.location.replace("index.html");
        return;
    }

    currentUser = user;

    try {
        await loadUserProfile();

        loader.hidden = true;
        app.hidden = false;

        if (!currentProfile.username) {
            openUsernameSetup();
            return;
        }

        initializeCommunity();

    } catch (error) {
        console.error("Community authentication error:", error);

        loader.hidden = true;
        app.hidden = false;

        showToast(
            "Unable to load your profile: " + getErrorMessage(error)
        );
    }
});


/* =========================================================
   LOAD USER PROFILE
   ========================================================= */

async function loadUserProfile() {

    const userRef = doc(db, "users", currentUser.uid);
    const snapshot = await getDoc(userRef);

    if (snapshot.exists()) {

        currentProfile = {
            uid: currentUser.uid,
            ...snapshot.data()
        };

    } else {

        currentProfile = {
            uid: currentUser.uid,
            displayName: currentUser.displayName || "IQRANIX Member",
            photoURL: currentUser.photoURL || DEFAULT_AVATAR,
            email: currentUser.email || "",
            username: "",
            bio: "",
            followers: [],
            following: [],
            points: 0,
            createdAt: serverTimestamp()
        };

        await setDoc(userRef, currentProfile);
    }

    currentProfile.uid = currentUser.uid;

    currentProfile.followers =
        Array.isArray(currentProfile.followers)
            ? currentProfile.followers
            : [];

    currentProfile.following =
        Array.isArray(currentProfile.following)
            ? currentProfile.following
            : [];

    currentProfile.points =
        Number(currentProfile.points || 0);
}


/* =========================================================
   USERNAME ONBOARDING
   ========================================================= */

function openUsernameSetup() {

    $("usernameModal").hidden = false;

    const suggested = (currentUser.displayName || "")
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, "")
        .slice(0, 20);

    $("newUsername").value =
        suggested.length >= 3 ? suggested : "";
}

$("usernameForm").addEventListener("submit", async event => {

    event.preventDefault();

    const input = $("newUsername");
    const errorElement = $("usernameError");
    const button = $("saveUsernameBtn");

    const username = input.value.trim().toLowerCase();

    errorElement.textContent = "";

    if (!/^[a-z0-9_]{3,20}$/.test(username)) {
        errorElement.textContent =
            "Use 3–20 letters, numbers or underscores.";
        return;
    }

    setButtonLoading(button, true, "Creating username...");

    try {

        const usernameRef = doc(db, "usernames", username);
        const userRef = doc(db, "users", currentUser.uid);

        await runTransaction(db, async transaction => {

            const usernameSnapshot =
                await transaction.get(usernameRef);

            const userSnapshot =
                await transaction.get(userRef);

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

            if (userSnapshot.exists()) {

                transaction.update(userRef, {
                    username,
                    usernameLower: username
                });

            } else {

                transaction.set(userRef, {
                    uid: currentUser.uid,
                    displayName: currentUser.displayName || "IQRANIX Member",
                    photoURL: currentUser.photoURL || DEFAULT_AVATAR,
                    email: currentUser.email || "",
                    username,
                    usernameLower: username,
                    bio: "",
                    followers: [],
                    following: [],
                    points: 0,
                    createdAt: serverTimestamp()
                });

            }

        });

        await loadUserProfile();

        $("usernameModal").hidden = true;

        showToast("Welcome to IQRANIX Community!");

        initializeCommunity();

    } catch (error) {

        console.error("Username error:", error);

        if (error.message === "USERNAME_TAKEN") {

            errorElement.textContent =
                "This username is already taken.";

        } else if (error.message === "USERNAME_ALREADY_SET") {

            await loadUserProfile();

            $("usernameModal").hidden = true;

            initializeCommunity();

        } else {

            errorElement.textContent =
                getErrorMessage(error);

        }

    } finally {

        setButtonLoading(button, false);

    }
});


/* =========================================================
   INITIALIZE COMMUNITY
   ========================================================= */

function initializeCommunity() {

    if (!currentProfile?.username) {
        openUsernameSetup();
        return;
    }

    if (communityInitialized) return;

    communityInitialized = true;

    updateUserInterface();

    loadPosts(true);
    loadStories();
    loadGroups();
    loadLeaderboard();
    loadProfilePosts();
}


/* =========================================================
   UPDATE USER INTERFACE
   ========================================================= */

function updateUserInterface() {

    const avatar = getUserAvatar(currentProfile);
    const name = getUserName(currentProfile);
    const username = currentProfile.username;

    $("headerAvatar").src = avatar;
    $("composerAvatar").src = avatar;
    $("menuAvatar").src = avatar;

    $("menuName").textContent = name;
    $("menuUsername").textContent = "@" + username;

    $("profileAvatar").src = avatar;
    $("profileDisplayName").textContent = name;
    $("profileHandle").textContent = "@" + username;

    $("profileBio").textContent =
        currentProfile.bio || "Welcome to IQRANIX Community.";

    $("profileFollowersCount").textContent =
        currentProfile.followers.length;

    $("profileFollowingCount").textContent =
        currentProfile.following.length;
}


/* =========================================================
   NAVIGATION
   ========================================================= */

function navigateTo(page) {

    currentPage = page;

    $("mainContent").hidden = page !== "home";
    $("profilePage").hidden = page !== "profile";
    $("groupsPage").hidden = page !== "groups";
    $("leaderboardPage").hidden = page !== "leaderboard";

    document.querySelectorAll(".nav-item").forEach(item => {

        item.classList.toggle(
            "active",
            item.dataset.page === page
        );

    });

    $("accountMenu").hidden = true;

    window.scrollTo({
        top: 0,
        behavior: "smooth"
    });

    if (page === "profile") {
        loadProfilePosts();
    }

    if (page === "groups") {
        loadGroups();
    }

    if (page === "leaderboard") {
        loadLeaderboard();
    }
}

document.addEventListener("click", event => {

    const pageButton = event.target.closest("[data-page]");

    if (pageButton) {
        navigateTo(pageButton.dataset.page);
    }

});


/* =========================================================
   ACCOUNT MENU
   ========================================================= */

$("profileMenuBtn").addEventListener("click", () => {

    $("accountMenu").hidden =
        !$("accountMenu").hidden;

});

document.addEventListener("click", event => {

    if (
        !event.target.closest("#accountMenu") &&
        !event.target.closest("#profileMenuBtn")
    ) {
        $("accountMenu").hidden = true;
    }

});

$("logoutBtn").addEventListener("click", async () => {

    try {

        await signOut(auth);

        window.location.replace("index.html");

    } catch (error) {

        showToast("Unable to log out. Please try again.");

        console.error(error);

    }

});

$("settingsBtn").addEventListener("click", () => {
    showToast("Community settings are coming soon.");
});


/* =========================================================
   SEARCH
   ========================================================= */

$("searchToggle").addEventListener("click", () => {

    $("searchPanel").hidden = !$("searchPanel").hidden;

    if (!$("searchPanel").hidden) {
        $("communitySearch").focus();
    }

});

$("closeSearch").addEventListener("click", () => {

    $("searchPanel").hidden = true;

    $("communitySearch").value = "";

    renderPosts();

});

$("communitySearch").addEventListener("input", () => {
    renderPosts();
});


/* =========================================================
   FILTERS
   ========================================================= */

$("filterToggle").addEventListener("click", () => {

    const filters = $("feedFilters");

    filters.hidden = !filters.hidden;

});

document.querySelectorAll("[data-filter]").forEach(button => {

    button.addEventListener("click", () => {

        currentFilter = button.dataset.filter;

        document.querySelectorAll("[data-filter]").forEach(item => {
            item.classList.toggle(
                "active",
                item.dataset.filter === currentFilter
            );
        });

        renderPosts();

    });

});


/* =========================================================
   CREATE CONTENT MODAL
   ========================================================= */

function openCreateModal(type = "post") {

    currentCreateType = type;

    $("createModal").hidden = false;

    $("postFields").hidden = type !== "post";
    $("storyFields").hidden = type !== "story";
    $("groupFields").hidden = type !== "group";

    const titles = {
        post: "Create post",
        story: "Create story",
        group: "Create group"
    };

    const buttons = {
        post: "Publish post",
        story: "Share story",
        group: "Create group"
    };

    $("modalTitle").textContent = titles[type];
    $("submitCreate").textContent = buttons[type];
}

function closeCreateModal() {

    $("createModal").hidden = true;

    $("createForm").reset();

}

$("closeCreateModal").addEventListener("click", closeCreateModal);

$("createModal").addEventListener("click", event => {

    if (event.target === $("createModal")) {
        closeCreateModal();
    }

});

$("openComposer").addEventListener("click", () => {
    openCreateModal("post");
});


/* Delegated handler: also works for dynamically rendered buttons. */

document.addEventListener("click", event => {

    const actionButton = event.target.closest("[data-action]");

    if (!actionButton) return;

    const action = actionButton.dataset.action;

    if (["post", "story", "group"].includes(action)) {
        openCreateModal(action);
    }

});


/* =========================================================
   CREATE CONTENT FORM
   ========================================================= */

$("createForm").addEventListener("submit", async event => {

    event.preventDefault();

    const button = $("submitCreate");

    setButtonLoading(button, true, "Publishing...");

    try {

        if (currentCreateType === "post") {
            await createPost();
        }

        if (currentCreateType === "story") {
            await createStory();
        }

        if (currentCreateType === "group") {
            await createGroup();
        }

        closeCreateModal();

        showToast("Successfully published!");

    } catch (error) {

        showToast(getErrorMessage(error));

    } finally {

        setButtonLoading(button, false);

    }

});


/* =========================================================
   CREATE POST
   ========================================================= */

async function createPost() {

    const content = $("postContent").value.trim();
    const image = $("postImage").value.trim();

    if (!content && !image) {
        throw new Error("Write something or add an image.");
    }

    if (image && safeImage(image) === DEFAULT_AVATAR) {
        throw new Error("Please enter a valid image URL.");
    }

    await addDoc(collection(db, "posts"), {

        uid: currentUser.uid,
        username: currentProfile.username,
        displayName: getUserName(currentProfile),
        avatar: getUserAvatar(currentProfile),

        content,
        image: image || "",

        likes: [],
        commentsCount: 0,
        shares: 0,

        createdAt: serverTimestamp()

    });

    await updateDoc(doc(db, "users", currentUser.uid), {
        points: increment(5)
    });

    currentProfile.points =
        (currentProfile.points || 0) + 5;

    postsCache = [];
    lastPostDocument = null;
    hasMorePosts = true;

    await loadPosts(true);
    await loadLeaderboard();
    await loadProfilePosts();
}


/* =========================================================
   CREATE STORY
   ========================================================= */

async function createStory() {

    const content = $("storyText").value.trim();
    const image = $("storyImage").value.trim();

    if (!content && !image) {
        throw new Error("Add some text or an image.");
    }

    if (image && safeImage(image) === DEFAULT_AVATAR) {
        throw new Error("Please enter a valid image URL.");
    }

    await addDoc(collection(db, "stories"), {

        uid: currentUser.uid,
        username: currentProfile.username,
        displayName: getUserName(currentProfile),
        avatar: getUserAvatar(currentProfile),

        content,
        image: image || "",

        viewers: [],
        createdAt: serverTimestamp(),

        expiresAt: new Date(
            Date.now() + 24 * 60 * 60 * 1000
        )

    });

    await loadStories();
}


/* =========================================================
   CREATE GROUP
   ========================================================= */

async function createGroup() {

    const name = $("groupName").value.trim();
    const description = $("groupDescription").value.trim();
    const category = $("groupCategory").value;

    if (name.length < 3) {
        throw new Error("Group name must have at least 3 characters.");
    }

    if (!description) {
        throw new Error("Please describe your group.");
    }

    await addDoc(collection(db, "groups"), {

        name,
        description,
        category,

        ownerId: currentUser.uid,
        ownerUsername: currentProfile.username,

        members: [currentUser.uid],
        memberCount: 1,

        createdAt: serverTimestamp()

    });

    await loadGroups();
}


/* =========================================================
   LOAD POSTS
   ========================================================= */

async function loadPosts(reset = false) {

    if (loadingPosts) return;

    loadingPosts = true;

    const container = $("feedContainer");

    if (reset) {

        postsCache = [];
        lastPostDocument = null;
        hasMorePosts = true;

        container.innerHTML = `
            <div cla
