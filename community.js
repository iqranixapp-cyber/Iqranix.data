
/* ============================================================
   IQRANIX COMMUNITY
   Firebase JS SDK 12.17.1

   SHARED NAVIGATION:
   community-nav.html is mounted through communityNavMount.
   Navigation styling and construction:
   community-nav.css
   community-nav.js

   Community Account: account.html
   Main Spiritual Profile: profile.html

   First-entry loader preserved.
============================================================ */

import { app, auth, db } from "./firebase-config.js";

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
    increment
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

import {
    getStorage,
    ref,
    uploadBytes,
    getDownloadURL,
    deleteObject
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-storage.js";


/* ============================================================
   FIREBASE STORAGE
============================================================ */

const storage = getStorage(app);


/* ============================================================
   ELEMENTS AND HELPERS
============================================================ */

const $ = id => document.getElementById(id);

function addEvent(id, event, callback) {
    const element = $(id);

    if (element) {
        element.addEventListener(event, callback);
    }
}

function setText(id, value) {
    const element = $(id);

    if (element) {
        element.textContent = value;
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

    if (!toast) return;

    toast.textContent = message;
    toast.classList.add("show");

    clearTimeout(showToast.timer);

    showToast.timer = setTimeout(() => {
        toast.classList.remove("show");
    }, 2800);
}

function openModal(modal) {
    if (modal) modal.hidden = false;
}

function closeModal(modal) {
    if (modal) modal.hidden = true;
}

function getTimeAgo(timestamp) {
    if (!timestamp) return "Just now";

    const date = timestamp.toDate
        ? timestamp.toDate()
        : new Date(timestamp);

    if (Number.isNaN(date.getTime())) return "Just now";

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


/* ============================================================
   APPLICATION STATE
============================================================ */

const loader = $("communityAccessLoader");
const authRequired = $("authRequired");
const communityApp = $("communityApp");

const usernameModal = $("usernameModal");
const createModal = $("createModal");
const editProfileModal = $("editProfileModal");
const storyModal = $("storyModal");

const storyFileInput = $("storyFileInput");

let currentUser = null;
let currentProfile = null;

let posts = [];
let stories = [];
let users = [];

let listeners = [];

let currentCreateType = "post";
let initialized = false;


/* ============================================================
   COMMUNITY FIRST-ENTRY LOADER
============================================================ */

const COMMUNITY_ENTRY_KEY = "iqranix_community_entered";

function hasEnteredCommunity() {
    try {
        return sessionStorage.getItem(COMMUNITY_ENTRY_KEY) === "true";
    } catch (error) {
        console.warn("Session storage unavailable:", error);
        return false;
    }
}

function markCommunityEntered() {
    try {
        sessionStorage.setItem(COMMUNITY_ENTRY_KEY, "true");
    } catch (error) {
        console.warn("Could not save Community entry state:", error);
    }
}


/* ============================================================
   FIRESTORE LISTENER CLEANUP
============================================================ */

function stopListeners() {
    listeners.forEach(unsubscribe => {
        try {
            unsubscribe();
        } catch (error) {
            console.error("Listener cleanup error:", error);
        }
    });

    listeners = [];
}


/* ============================================================
   AUTHENTICATION
============================================================ */

onAuthStateChanged(auth, async user => {

    stopListeners();

    currentUser = user;
    currentProfile = null;

    posts = [];
    stories = [];
    users = [];

    if (!user) {

        if (loader) loader.hidden = true;
        if (communityApp) communityApp.hidden = true;
        if (authRequired) authRequired.hidden = false;

        return;
    }

    if (authRequired) authRequired.hidden = true;

    const firstCommunityEntry = !hasEnteredCommunity();

    if (loader) {
        loader.hidden = !firstCommunityEntry;
    }

    try {

        await loadUserProfile();

        if (!currentProfile.username) {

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

    } catch (error) {

        console.error("Community loading error:", error);

        if (loader) loader.hidden = true;

        showToast("Unable to load your community.");

    }

});


/* ============================================================
   LOAD USER PROFILE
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

        await setDoc(userRef, currentProfile, { merge: true });

    }

    currentProfile.uid = currentUser.uid;

}


/* ============================================================
   USERNAME SETUP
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

            const usernameQuery = query(
                collection(db, "users"),
                where("username", "==", username),
                limit(1)
            );

            const result = await getDocs(usernameQuery);

            const taken = result.docs.some(
                item => item.id !== currentUser.uid
            );

            if (taken) {

                error.textContent =
                    "This username is already taken.";

                return;

            }

            await updateDoc(
                doc(db, "users", currentUser.uid),
                { username }
            );

            currentProfile.username = username;

            closeModal(usernameModal);

            if (communityApp) communityApp.hidden = false;

            initializeCommunity();

            showToast("Welcome to IQRANIX Community!");

        } catch (err) {

            console.error(err);

            error.textContent =
                "Unable to save username. Please try again.";

        } finally {

            button.disabled = false;
            button.textContent = "Continue";

        }

    });

}


/* ============================================================
   INITIALIZE COMMUNITY
============================================================ */

function initializeCommunity() {

    markCommunityEntered();

    updateProfileUI();

    if (!initialized) {

        initialized = true;

        setupNavigation();
        setupCreateButtons();
        setupModals();
        setupProfileEditor();
        setupProfileActions();
        setupProfileTabs();
        setupStoryGallery();
        setupLogout();

    }

    startListeners();

}


/* ============================================================
   PROFILE DISPLAY
============================================================ */

function updateProfileUI() {

    if (!currentProfile) return;

    const name = getDisplayName(currentProfile);
    const username = currentProfile.username || "username";
    const avatar = getAvatar(currentProfile);

    setText("profileName", name);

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

    /*
       The shared navigation creates these same IDs
       inside communityNavMount.

       Keep the Account avatar synchronized with
       the currently authenticated user's profile.
    */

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

    const followers = currentProfile.followers || [];
    const following = currentProfile.following || [];

    setText("profilePostCount", myPosts.length);
    setText("profileFollowerCount", followers.length);
    setText("profileFollowingCount", following.length);

}


/* ============================================================
   SHARED NAVIGATION INTEGRATION
============================================================ */

function setupNavigation() {

    const navigationMount = $("communityNavMount");

    if (!navigationMount) {
        console.error("IQRANIX navigation mount is missing.");
        return;
    }

    /*
       Only the Home button inside the shared navigation
       is handled here.

       Search, Reels, Messages and Account remain normal
       links created by community-nav.js.
    */

    const homeButton = navigationMount.querySelector(
        '[data-page="home"]'
    );

    if (!homeButton || homeButton.dataset.communityHomeInitialized) {
        return;
    }

    homeButton.dataset.communityHomeInitialized = "true";

    homeButton.addEventListener("click", event => {

        event.preventDefault();

        showPage("home");

    });

}


function showPage(page) {

    if (page !== "home") return;

    document.querySelectorAll(".page").forEach(section => {
        section.classList.remove("active");
    });

    const homePage = $("homePage");

    if (homePage) {
        homePage.classList.add("active");
    }

    /*
       Update active state in the NEW shared navigation.
       The old .mobile-bottom-nav selector is no longer used.
    */

    const navigationMount = $("communityNavMount");

    if (navigationMount) {

        navigationMount.querySelectorAll("[data-page]")
            .forEach(button => {

                button.classList.toggle(
                    "active",
                    button.dataset.page === "home"
                );

            });

    }

    window.scrollTo({
        top: 0,
        behavior: "smooth"
    });

}


/* ============================================================
   CREATE BUTTONS
============================================================ */

function setupCreateButtons() {

    addEvent("mobileCreateBtn", "click", () => {
        openCreateModal("post");
    });

    addEvent("profileCreateBtn", "click", () => {
        openCreateModal("post");
    });

    addEvent("createHighlightBtn", "click", () => {
        openStoryGallery();
    });

}


/* ============================================================
   MODALS
============================================================ */

function setupModals() {

    document.querySelectorAll("[data-close]").forEach(button => {

        if (button.dataset.closeInitialized) return;

        button.dataset.closeInitialized = "true";

        button.addEventListener("click", () => {
            closeModal($(button.dataset.close));
        });

    });

    [
        createModal,
        editProfileModal,
        storyModal
    ].forEach(modal => {

        if (!modal || modal.dataset.backgroundInitialized) return;

        modal.dataset.backgroundInitialized = "true";

        modal.addEventListener("click", event => {

            if (event.target === modal) {
                closeModal(modal);
            }

        });

    });

    document.querySelectorAll("[data-create-type]").forEach(button => {

        if (button.dataset.createInitialized) return;

        button.dataset.createInitialized = "true";

        button.addEventListener("click", () => {
            setCreateType(button.dataset.createType);
        });

    });

    addEvent("createForm", "submit", publishContent);

}


function openCreateModal(type) {

    const form = $("createForm");

    if (form) form.reset();

    setText("createError", "");

    setCreateType(type);

    openModal(createModal);

}


function setCreateType(type) {

    currentCreateType = type;

    document.querySelectorAll("[data-create-type]").forEach(button => {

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
   PUBLISH POSTS AND GROUPS
============================================================ */

async function publishContent(event) {

    event.preventDefault();

    const error = $("createError");
    const button = $("publishBtn");

    if (!button) return;

    if (error) error.textContent = "";

    button.disabled = true;
    button.textContent = "Publishing...";

    try {

        if (currentCreateType === "post") {

            const text = $("postText")?.value.trim();

            if (!text) {
                throw new Error("Please write something first.");
            }

            await addDoc(collection(db, "posts"), {

                uid: currentUser.uid,

                authorName: getDisplayName(currentProfile),

                username: currentProfile.username,

                avatar: getAvatar(currentProfile),

                text,

                likes: [],

                likeCount: 0,

                commentCount: 0,

                createdAt: serverTimestamp()

            });

            showToast("Your post has been published!");

        }

        else if (currentCreateType === "group") {

            const name = $("groupName")?.value.trim();

            const description =
                $("groupDescription")?.value.trim();

            const category = $("groupCategory")?.value;

            if (!name || !description) {
                throw new Error("Complete all group details.");
            }

            await addDoc(collection(db, "groups"), {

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

        }

        else if (currentCreateType === "story") {

            closeModal(createModal);

            openStoryGallery();

            return;

        }

        closeModal(createModal);

        const form = $("createForm");

        if (form) form.reset();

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
   STORY GALLERY
============================================================ */

function setupStoryGallery() {

    if (!storyFileInput || storyFileInput.dataset.initialized) return;

    storyFileInput.dataset.initialized = "true";

    storyFileInput.addEventListener("change", async event => {

        const file = event.target.files?.[0];

        if (!file) return;

        storyFileInput.value = "";

        await uploadStory(file);

    });

}


function openStoryGallery() {

    if (!currentUser || !storyFileInput) return;

    storyFileInput.click();

}


/* ============================================================
   STORY UPLOAD TO FIREBASE STORAGE
============================================================ */

async function uploadStory(file) {

    const allowedImage = file.type.startsWith("image/");
    const allowedVideo = file.type.startsWith("video/");

    if (!allowedImage && !allowedVideo) {

        showToast("Choose an image or video.");

        return;

    }

    const maxSize = allowedVideo
        ? 100 * 1024 * 1024
        : 15 * 1024 * 1024;

    if (file.size > maxSize) {

        showToast(
            allowedVideo
                ? "Video must be 100 MB or smaller."
                : "Image must be 15 MB or smaller."
        );

        return;

    }

    if (!currentProfile) {

        showToast("Your profile is still loading.");

        return;

    }

    let uploadedFileRef = null;

    showToast("Uploading your story...");

    try {

        const storyRef = doc(collection(db, "stories"));
        const storyId = storyRef.id;

        const storagePath =
            `stories/${currentUser.uid}/${storyId}`;

        uploadedFileRef = ref(storage, storagePath);

        const metadata = {

            contentType: file.type,

            customMetadata: {
                uid: currentUser.uid,
                storyId
            }

        };

        await uploadBytes(
            uploadedFileRef,
            file,
            metadata
        );

        const mediaUrl = await getDownloadURL(uploadedFileRef);

        const expiresAt = new Date(
            Date.now() + 24 * 60 * 60 * 1000
        );

        await setDoc(storyRef, {

            uid: currentUser.uid,

            authorName: getDisplayName(currentProfile),

            username: currentProfile.username,

            avatar: getAvatar(currentProfile),

            mediaUrl,

            mediaType: allowedVideo ? "video" : "image",

            storagePath,

            fileName: file.name,

            fileSize: file.size,

            createdAt: serverTimestamp(),

            expiresAt

        });

        showToast("Your story has been shared!");

    } catch (err) {

        console.error("Story upload error:", err);

        if (uploadedFileRef) {

            try {
                await deleteObject(uploadedFileRef);
            } catch (cleanupError) {
                console.error(
                    "Uploaded file cleanup failed:",
                    cleanupError
                );
            }

        }

        showToast(
            "Story upload failed. Check Firebase Storage settings."
        );

    }

}


/* ============================================================
   FIRESTORE LISTENERS
============================================================ */

function startListeners() {

    stopListeners();

    listenToPosts();
    listenToStories();
    listenToUsers();
    listenToOwnProfile();

}


/* ============================================================
   POSTS LISTENER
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

            posts = snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }));

            renderFeed();
            renderProfilePosts();
            updateProfileStats();

        },

        error => {

            console.error("Posts listener:", error);

            const container = $("feedContainer");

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
   RENDER COMMUNITY FEED
============================================================ */

function renderFeed() {

    const container = $("feedContainer");

    if (!container) return;

    let displayed = [...posts];

    const filter = $("feedFilter")?.value || "latest";

    if (filter === "popular") {

        displayed.sort((a, b) =>
            (b.likeCount || 0) - (a.likeCount || 0)
        );

    }

    if (filter === "following") {

        const following = currentProfile?.following || [];

        displayed = displayed.filter(post =>
            following.includes(post.uid) ||
            post.uid === currentUser.uid
        );

    }

    if (!displayed.length) {

        container.innerHTML = `
            <div class="empty-state">
                <p>No posts yet.</p>
                <p>Be the first to share something with the community!</p>
            </div>
        `;

        return;

    }

    container.innerHTML = displayed
        .map(renderPost)
        .join("");

    attachPostActions(container);

}


/* ============================================================
   POST CARD
============================================================ */

function renderPost(post) {

    const liked = (post.likes || []).includes(currentUser.uid);
    const ownPost = post.uid === currentUser.uid;

    return `

        <article
            class="post-card"
            data-post-id="${escapeHTML(post.id)}"
        >

            <div class="post-header">

                <img
                    src="${escapeHTML(post.avatar || "")}"
                    alt="Profile"
                >

                <div class="post-user-info">

                    <h4>
                        ${escapeHTML(post.authorName || "IQRANIX Member")}
                    </h4>

                    <p>
                        @${escapeHTML(post.username || "member")}
                        · ${getTimeAgo(post.createdAt)}
                    </p>

                </div>

                ${ownPost ? `

                    <button
                        class="post-menu"
                        data-action="delete"
                        aria-label="Delete post"
                    >
                        <i class="fa-solid fa-ellipsis"></i>
                    </button>

                ` : ""}

            </div>

            <div class="post-content">${escapeHTML(post.text || "")}</div>

            <div class="post-actions">

                <button
                    data-action="like"
                    class="${liked ? "liked" : ""}"
                    aria-label="Like post"
                >
                    <i class="${liked ? "fa-solid" : "fa-regular"} fa-heart"></i>
                    <span>${post.likeCount || 0}</span>
                </button>

                <button
                    data-action="comment"
                    aria-label="Comments"
                >
                    <i class="fa-regular fa-comment"></i>
                    <span>${post.commentCount || 0}</span>
                </button>

                <button
                    data-action="share"
                    aria-label="Share post"
                >
                    <i class="fa-solid fa-paper-plane"></i>
                </button>

            </div>

        </article>

    `;

}


/* ============================================================
   POST ACTIONS
============================================================ */

function attachPostActions(container) {

    container.querySelectorAll(".post-card").forEach(card => {

        if (card.dataset.initialized) return;

        card.dataset.initialized = "true";

        card.addEventListener("click", async event => {

            const button = event.target.closest("[data-action]");

            if (!button) return;

            const action = button.dataset.action;
            const postId = card.dataset.postId;

            if (action === "like") {
                await toggleLike(postId);
            }

            if (action === "delete") {
                await deletePost(postId);
            }

            if (action === "share") {
                await sharePost(postId);
            }

            if (action === "comment") {
                showToast("Comments will be implemented separately.");
            }

        });

    });

}


/* ============================================================
   LIKE POST
============================================================ */

async function toggleLike(postId) {

    const post = posts.find(item => item.id === postId);

    if (!post || !currentUser) return;

    const liked = (post.likes || []).includes(currentUser.uid);

    try {

        await updateDoc(
            doc(db, "posts", postId),
            {

                likes: liked
                    ? arrayRemove(currentUser.uid)
                    : arrayUnion(currentUser.uid),

                likeCount: increment(liked ? -1 : 1)

            }
        );

    } catch (error) {

        console.error(error);

        showToast("Unable to update like.");

    }

}


/* ============================================================
   DELETE POST
============================================================ */

async function deletePost(postId) {

    const confirmed = confirm("Delete this post?");

    if (!confirmed) return;

    try {

        const postRef = doc(db, "posts", postId);
        const snapshot = await getDoc(postRef);

        if (!snapshot.exists()) {
            showToast("This post no longer exists.");
            return;
        }

        if (snapshot.data().uid !== currentUser.uid) {
            showToast("You can only delete your own posts.");
            return;
        }

        await deleteDoc(postRef);

        showToast("Post deleted.");

    } catch (error) {

        console.error(error);

        showToast("Unable to delete post.");

    }

}


/* ============================================================
   SHARE POST
============================================================ */

async function sharePost(postId) {

    const post = posts.find(item => item.id === postId);

    if (!post) return;

    const text =
        `${post.authorName || "IQRANIX Member"} on IQRANIX:\n\n${post.text || ""}`;

    try {

        if (navigator.share) {

            await navigator.share({
                title: "IQRANIX Community",
                text
            });

        } else if (navigator.clipboard) {

            await navigator.clipboard.writeText(text);

            showToast("Post copied.");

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
   FEED FILTER
============================================================ */

addEvent("feedFilter", "change", renderFeed);


/* ============================================================
   STORIES LISTENER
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

                    const expiry = story.expiresAt.toDate
                        ? story.expiresAt.toDate().getTime()
                        : new Date(story.expiresAt).getTime();

                    return expiry > now;

                });

            renderStories();

        },

        error => {
            console.error("Stories listener:", error);
        }
    );

    listeners.push(unsubscribe);

}


/* ============================================================
   RENDER STORIES ROW
============================================================ */

function renderStories() {

    const container = $("storiesContainer");

    if (!container || !currentUser) return;

    const myStories = stories.filter(
        story => story.uid === currentUser.uid
    );

    const otherStories = new Map();

    stories.forEach(story => {

        if (
            story.uid !== currentUser.uid &&
            !otherStories.has(story.uid)
        ) {
            otherStories.set(story.uid, story);
        }

    });

    const latestMyStory = myStories[0];

    container.innerHTML = `

        <div class="story-item" data-my-story>

            <div class="story-add-avatar">

                <img
                    src="${escapeHTML(getAvatar(currentProfile))}"
                    alt="Your story"
                >

                <span class="story-plus">
                    <i class="fa-solid fa-plus"></i>
                </span>

            </div>

            <p>Your story</p>

        </div>

        ${Array.from(otherStories.values()).map(story => `

            <div
                class="story-item"
                data-story-id="${escapeHTML(story.id)}"
            >

                <div class="story-avatar">

                    <img
                        src="${escapeHTML(story.avatar || "")}"
                        alt=""
                    >

                </div>

                <p>
                    ${escapeHTML(
                        story.username ||
                        story.authorName ||
                        "Member"
                    )}
                </p>

            </div>

        `).join("")}

    `;

    const myStoryButton = container.querySelector("[data-my-story]");

    if (myStoryButton) {

        myStoryButton.addEventListener("click", () => {

            if (latestMyStory) {
                showStory(latestMyStory);
            } else {
                openStoryGallery();
            }

        });

    }

    container.querySelectorAll("[data-story-id]")
        .forEach(item => {

            item.addEventListener("click", () => {

                const story = stories.find(
                    entry => entry.id === item.dataset.storyId
                );

                if (story) showStory(story);

            });

        });

}


/* ============================================================
   STORY VIEWER
============================================================ */

function showStory(story) {

    const container = $("storyViewerContent");

    if (!container) return;

    let mediaHTML = "";

    if (story.mediaUrl && story.mediaType === "video") {

        mediaHTML = `

            <video
                src="${escapeHTML(story.mediaUrl)}"
                controls
                autoplay
                playsinline
                class="story-media"
            ></video>

        `;

    } else if (story.mediaUrl) {

        mediaHTML = `

            <img
                src="${escapeHTML(story.mediaUrl)}"
                alt="Story"
                class="story-media"
            >

        `;

    } else {

        mediaHTML = `

            <div class="story-text">
                ${escapeHTML(story.text || "")}
            </div>

        `;

    }

    container.innerHTML = `

        <div class="story-author">

            <img
                src="${escapeHTML(story.avatar || "")}"
                alt=""
                style="
                    width:45px;
                    height:45px;
                    border-radius:50%;
                    object-fit:cover;
                "
            >

            <div>

                <h3>
                    ${escapeHTML(story.authorName || "Member")}
                </h3>

                <p>${getTimeAgo(story.createdAt)}</p>

            </div>

        </div>

        ${mediaHTML}

    `;

    openModal(storyModal);

}


/* ============================================================
   USERS LISTENER
============================================================ */

function listenToUsers() {

    const usersQuery = query(
        collection(db, "users"),
        limit(100)
    );

    const unsubscribe = onSnapshot(
        usersQuery,

        snapshot => {

            users = snapshot.docs.map(item => ({
                uid: item.id,
                ...item.data()
            }));

            renderDiscoverPeople(users);

        },

        error => {
            console.error("Users listener:", error);
        }
    );

    listeners.push(unsubscribe);

}


/* ============================================================
   DISCOVER PEOPLE
============================================================ */

function renderDiscoverPeople(userList) {

    const container = $("exploreResults");

    if (!container || !currentUser) return;

    const suggestions = userList.filter(user =>
        user.uid !== currentUser.uid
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
                >

                <h4>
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
   OWN PROFILE LISTENER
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

        },

        error => {
            console.error("Profile listener:", error);
        }
    );

    listeners.push(unsubscribe);

}


/* ============================================================
   PROFILE EDITING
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
   PROFILE ACTIONS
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


    addEvent("notificationBtn", "click", () => {

        showToast("Notifications will be implemented separately.");

    });

}


/* ============================================================
   LEGACY PROFILE TABS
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
   LEGACY PROFILE POSTS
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

    container.innerHTML = myPosts
        .map(renderPost)
        .join("");

    attachPostActions(container);

}


/* ============================================================
   LOGOUT
============================================================ */

function setupLogout() {

    // Logout is handled separately.
    // Firebase authentication configuration remains unchanged.

}


/* ============================================================
   CLEANUP
============================================================ */

window.addEventListener("beforeunload", () => {
    stopListeners();
});


/* ============================================================
   END OF IQRANIX COMMUNITY
============================================================ */
