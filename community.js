
/* =========================================================
   IQRANIX COMMUNITY
   Firebase Authentication + Firestore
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
    collection,
    getDocs,
    query,
    where,
    orderBy,
    limit,
    startAfter,
    serverTimestamp,
    arrayUnion,
    arrayRemove,
    increment
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


/* =========================================================
   ELEMENTS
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

const DEFAULT_AVATAR =
    "https://placehold.co/100x100/102a35/ffffff?text=I";


/* =========================================================
   HELPERS
   ========================================================= */

function showToast(message) {
    const toast = $("communityToast");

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
    if (typeof url !== "string") return DEFAULT_AVATAR;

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

    if (timestamp instanceof Date) return timestamp;

    return null;
}

function timeAgo(timestamp) {
    const date = timestampToDate(timestamp);

    if (!date) return "Just now";

    const seconds = Math.floor((Date.now() - date.getTime()) / 1000);

    if (seconds < 60) return "Just now";
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
    if (seconds < 604800) return `${Math.floor(seconds / 86400)}d ago`;

    return date.toLocaleDateString();
}

function setButtonLoading(button, loading, text = "Please wait...") {
    if (!button) return;

    if (loading) {
        button.dataset.originalText = button.textContent;
        button.disabled = true;
        button.textContent = text;
    } else {
        button.disabled = false;
        button.textContent = button.dataset.originalText || "Submit";
    }
}

function getUserName(profile) {
    return profile?.displayName ||
        profile?.name ||
        "IQRANIX Member";
}

function getUserAvatar(profile) {
    return safeImage(profile?.photoURL || profile?.avatar || DEFAULT_AVATAR);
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

        showToast("Unable to load your profile. Please refresh.");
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

        // Create a basic account record.
        // A username will be requested before entering the community.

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

    $("newUsername").value = suggested.length >= 3
        ? suggested
        : "";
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

    setButtonLoading(button, true, "Checking username...");

    try {

        const usernameRef = doc(db, "usernames", username);
        const usernameSnapshot = await getDoc(usernameRef);

        if (usernameSnapshot.exists()) {
            errorElement.textContent = "This username is already taken.";
            return;
        }

        // Reserve the username and update the user profile atomically.

        const userRef = doc(db, "users", currentUser.uid);

        const { runTransaction } = await import(
            "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js"
        );

        await runTransaction(db, async transaction => {

            const existingUsername = await transaction.get(usernameRef);

            if (existingUsername.exists()) {
                throw new Error("USERNAME_TAKEN");
            }

            const existingUser = await transaction.get(userRef);

            if (existingUser.exists() && existingUser.data().username) {
                throw new Error("USERNAME_ALREADY_SET");
            }

            transaction.set(usernameRef, {
                uid: currentUser.uid,
                username,
                createdAt: serverTimestamp()
            });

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
            }, { merge: true });

        });

        await loadUserProfile();

        $("usernameModal").hidden = true;

        showToast("Welcome to IQRANIX Community!");

        initializeCommunity();

    } catch (error) {

        console.error(error);

        if (error.message === "USERNAME_TAKEN") {
            errorElement.textContent = "This username is already taken.";
        } else if (error.message === "USERNAME_ALREADY_SET") {
            await loadUserProfile();
            $("usernameModal").hidden = true;
            initializeCommunity();
        } else {
            errorElement.textContent =
                "Something went wrong. Please try again.";
        }

    } finally {
        setButtonLoading(button, false);
    }
});


/* =========================================================
   INITIALIZE COMMUNITY
   ========================================================= */

let communityInitialized = false;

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
        currentProfile.followers?.length || 0;

    $("profileFollowingCount").textContent =
        currentProfile.following?.length || 0;
}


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

$("openComposer").addEventListener("click", () => {
    openCreateModal("post");
});

document.querySelectorAll("[data-action]").forEach(button => {
    button.addEventListener("click", () => {
        openCreateModal(button.dataset.action);
    });
});


/* =========================================================
   CREATE POST / STORY / GROUP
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

        console.error("Create content error:", error);
        showToast("Unable to publish. Please try again.");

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

    currentProfile.points = (currentProfile.points || 0) + 5;

    postsCache = [];
    lastPostDocument = null;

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
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000)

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
            <div class="feed-loading">
                <div class="spinner"></div>
                <p>Loading community posts...</p>
            </div>`;
    }

    if (!hasMorePosts) {
        loadingPosts = false;
        return;
    }

    try {

        let postsQuery = query(
            collection(db, "posts"),
            orderBy("createdAt", "desc"),
            limit(10)
        );

        if (lastPostDocument) {
            postsQuery = query(
                collection(db, "posts"),
                orderBy("createdAt", "desc"),
                startAfter(lastPostDocument),
                limit(10)
            );
        }

        const snapshot = await getDocs(postsQuery);

        if (snapshot.empty) {
            hasMorePosts = false;

            if (!postsCache.length) {
                container.innerHTML = `
                    <div class="empty-state">
                        <i class="fa-regular fa-comments"></i>
                        <p>No posts yet.</p>
                        <p>Be the first to share something beneficial!</p>
                    </div>`;
            }

            $("loadMorePosts").hidden = true;
            return;
        }

        lastPostDocument = snapshot.docs[snapshot.docs.length - 1];

        if (snapshot.docs.length < 10) {
            hasMorePosts = false;
        }

        const newPosts = snapshot.docs.map(document => ({
            id: document.id,
            ...document.data()
        }));

        postsCache.push(...newPosts);

        renderPosts();

        $("loadMorePosts").hidden = !hasMorePosts;

    } catch (error) {

        console.error("Load posts error:", error);

        if (!postsCache.length) {
            container.innerHTML = `
                <div class="empty-state">
                    Unable to load posts. Check your connection.
                </div>`;
        }

    } finally {
        loadingPosts = false;
    }
}

$("loadMorePosts").addEventListener("click", () => {
    loadPosts(false);
});


/* =========================================================
   RENDER POSTS
   ========================================================= */

function renderPosts() {

    const container = $("feedContainer");

    let filtered = [...postsCache];

    if (currentFilter === "popular") {
        filtered.sort((a, b) =>
            (b.likes?.length || 0) - (a.likes?.length || 0)
        );
    }

    if (currentFilter === "following") {
        const following = currentProfile.following || [];

        filtered = filtered.filter(post =>
            following.includes(post.uid) ||
            post.uid === currentUser.uid
        );
    }

    const search = $("communitySearch").value.trim().toLowerCase();

    if (search) {
        filtered = filtered.filter(post =>
            (post.content || "").toLowerCase().includes(search) ||
            (post.username || "").toLowerCase().includes(search) ||
            (post.displayName || "").toLowerCase().includes(search)
        );
    }

    if (!filtered.length) {
        container.innerHTML = `
            <div class="empty-state">
                No posts found in this section.
            </div>`;
        return;
    }

    container.innerHTML = filtered.map(post => {

        const liked = post.likes?.includes(currentUser.uid);

        return `
            <article class="post-card" data-post-id="${escapeHTML(post.id)}">

                <div class="post-header">

                    <img
                        src="${escapeHTML(safeImage(post.avatar))}"
                        alt=""
                        loading="lazy"
                    >

                    <div class="post-author">
                        <strong>${escapeHTML(post.displayName || "Member")}</strong>
                        <small>@${escapeHTML(post.username || "member")} · ${timeAgo(post.createdAt)}</small>
                    </div>

                    ${post.uid === currentUser.uid ? `
                        <button class="post-menu" data-delete-post="${escapeHTML(post.id)}" aria-label="Delete post">
                            <i class="fa-solid fa-ellipsis"></i>
                        </button>
                    ` : ""}

                </div>

                ${post.content ? `
                    <div class="post-content">${escapeHTML(post.content)}</div>
            
