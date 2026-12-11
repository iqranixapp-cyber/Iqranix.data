
/* ============================================================
   IQRANIX COMMUNITY
   Firebase JS SDK 12.17.1

   MEDIA STORAGE:
   Cloudflare R2 through IQRANIX Community Media Worker.

   POSTS:
   R2 upload + Firestore metadata + real-time home feed.

   STORIES:
   R2 upload + Firestore metadata + 24-hour expiry.
   Rolling story upload limit enforced by the Worker.

   SHARED NAVIGATION:
   community-nav.html
   community-nav.css
   community-nav.js

   Community Account: account.html
   Main Spiritual Profile: profile.html

   Firebase Storage is no longer used here.
============================================================ */

import { auth, db } from "./firebase-config.js";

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


/* ============================================================
   CLOUDFLARE MEDIA WORKER
============================================================ */

const COMMUNITY_MEDIA_WORKER =
    "https://iqranix-community-media.athmanbilal16.workers.dev";


/* ============================================================
   MEDIA LIMITS

   Images: 15 MB
   Videos: 50 MB

   The current Worker configuration has a 50 MB video
   limit. Increase the Worker limit before increasing this.
============================================================ */

const MAX_IMAGE_SIZE = 15 * 1024 * 1024;
const MAX_VIDEO_SIZE = 50 * 1024 * 1024;

const STORY_DURATION = 24 * 60 * 60 * 1000;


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

    if (!toast) {
        console.log("[IQRANIX Community]", message);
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

function getDateValue(value) {
    if (!value) return null;

    if (value.toDate) return value.toDate();

    const date = new Date(value);

    return Number.isNaN(date.getTime()) ? null : date;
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

let currentUser = null;
let currentProfile = null;

let posts = [];
let stories = [];
let users = [];

let listeners = [];

let currentCreateType = "post";
let pendingPostFile = null;

let initialized = false;

let postFileInput = null;
let storyFileInput = null;


/* ============================================================
   COMMUNITY ENTRY LOADER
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

    initialized = false;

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

    setupMediaInputs();

    if (!initialized) {

        initialized = true;

        setupNavigation();
        setupCreateButtons();
        setupModals();
        setupProfileEditor();
        setupProfileActions();
        setupProfileTabs();
        setupLogout();

    }

    startListeners();

}


/* ============================================================
   CREATE PHONE GALLERY INPUTS

   These are created automatically if they are not yet
   present in the HTML. We will add the final HTML elements
   and styling in the next steps.
============================================================ */

function createHiddenFileInput(id, accept) {

    let input = $(id);

    if (!input) {

        input = document.createElement("input");

        input.type = "file";
        input.id = id;
        input.accept = accept;
        input.hidden = true;

        document.body.appendChild(input);

    }

    input.type = "file";
    input.accept = accept;
    input.hidden = true;

    return input;

}


function setupMediaInputs() {

    postFileInput = createHiddenFileInput(
        "postFileInput",
        "image/*,video/*"
    );

    storyFileInput = createHiddenFileInput(
        "storyFileInput",
        "image/*,video/*"
    );

    if (!postFileInput.dataset.initialized) {

        postFileInput.dataset.initialized = "true";

        postFileInput.addEventListener("change", async event => {

            const file = event.target.files?.[0];

            if (!file) return;

            /*
               Reset immediately so the same file can be
               selected again later.
            */

            postFileInput.value = "";

            pendingPostFile = file;

            if ($("createModal") && $("createForm")) {

                openCreateModal("post");

                showToast("Media selected. Add a caption and publish.");

            } else {

                await uploadPost(file, "");

            }

        });

    }

    if (!storyFileInput.dataset.initialized) {

        storyFileInput.dataset.initialized = "true";

        storyFileInput.addEventListener("change", async event => {

            const file = event.target.files?.[0];

            if (!file) return;

            storyFileInput.value = "";

            await uploadStory(file);

        });

    }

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
   SHARED NAVIGATION
============================================================ */

function setupNavigation() {

    const navigationMount = $("communityNavMount");

    if (!navigationMount) {
        console.error("IQRANIX navigation mount is missing.");
        return;
    }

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
   PLUS BUTTONS

   Home plus = Post gallery
   Profile plus = Post gallery
   Your Story plus = Story gallery
============================================================ */

function setupCreateButtons() {

    addEvent("mobileCreateBtn", "click", event => {

        event.preventDefault();

        openPostGallery();

    });

    addEvent("profileCreateBtn", "click", event => {

        event.preventDefault();

        openPostGallery();

    });

    addEvent("createHighlightBtn", "click", event => {

        event.preventDefault();

        openStoryGallery();

    });

}


function openPostGallery() {

    if (!currentUser) {
        showToast("Please sign in first.");
        return;
    }

    if (!postFileInput) setupMediaInputs();

    postFileInput.click();

}


function openStoryGallery() {

    if (!currentUser) {
        showToast("Please sign in first.");
        return;
    }

    if (!storyFileInput) setupMediaInputs();

    storyFileInput.click();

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

    if (form) {

        form.reset();

        /*
           Do not lose the selected gallery file when
           opening the caption form.
        */

        if (pendingPostFile) {
            const postText = $("postText");

            if (postText) {
                postText.value = "";
            }
        }

    }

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
   FIREBASE ID TOKEN
============================================================ */

async function getCommunityAuthToken() {

    if (!currentUser) {
        throw new Error("Please sign in to IQRANIX Community.");
    }

    return await currentUser.getIdToken();

}


/* ============================================================
   UPLOAD MEDIA TO CLOUDFLARE R2

   Endpoint:
   POST /upload/post
   POST /upload/story

   FormData field:
   file

   Authentication:
   Firebase ID token
============================================================ */

async function uploadMediaToWorker(file, type) {

    const token = await getCommunityAuthToken();

    const formData = new FormData();

    formData.append("file", file);

    const response = await fetch(
        `${COMMUNITY_MEDIA_WORKER}/upload/${type}`,
        {
            method: "POST",

            headers: {
                Authorization: `Bearer ${token}`
            },

            body: formData
        }
    );

    let data;

    try {
        data = await response.json();
    } catch (error) {
        throw new Error("The media server returned an invalid response.");
    }

    if (!response.ok || data.success !== true) {

        throw new Error(
            data.error ||
            data.message ||
            `Media upload failed (${response.status}).`
        );

    }

    if (!data.key || !data.mediaUrl) {
        throw new Error("The media server did not return a media URL.");
    }

    return data;

}


/* ============================================================
   DELETE MEDIA FROM CLOUDFLARE R2
============================================================ */

async function deleteR2Media(key) {

    if (!key || !currentUser) return false;

    const token = await getCommunityAuthToken();

    const response = await fetch(
        `${COMMUNITY_MEDIA_WORKER}/media/${encodeURI(key)}`,
        {
            method: "DELETE",

            headers: {
                Authorization: `Bearer ${token}`
            }
        }
    );

    let data = {};

    try {
        data = await response.json();
    } catch (error) {
        // A non-JSON response is handled below.
    }

    if (!response.ok || data.success === false) {

        throw new Error(
            data.error ||
            data.message ||
            `Media deletion failed (${response.status}).`
        );

    }

    return true;

}


/* ============================================================
   VALIDATE MEDIA
============================================================ */

function validateMediaFile(file) {

    if (!file) {
        throw new Error("Please select an image or video.");
    }

    const isImage = file.type.startsWith("image/");
    const isVideo = file.type.startsWith("video/");

    if (!isImage && !isVideo) {
        throw new Error("Choose a valid image or video.");
    }

    if (isImage && file.size > MAX_IMAGE_SIZE) {
        throw new Error("Images must be 15 MB or smaller.");
    }

    if (isVideo && file.size > MAX_VIDEO_SIZE) {
        throw new Error("Videos must be 50 MB or smaller.");
    }

    return {
        mediaType: isVideo ? "video" : "image"
    };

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

            const text = $("postText")?.value.trim() || "";

            if (!text && !pendingPostFile) {
                throw new Error(
                    "Write something or select an image or video."
                );
            }

            if (pendingPostFile) {

                const file = pendingPostFile;

                pendingPostFile = null;

                await uploadPost(file, text);

            } else {

                await createTextPost(text);

            }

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

        console.error("Publishing error:", err);

        if (error) {
            error.textContent =
                err.message || "Unable to publish. Please try again.";
        }

        showToast(err.message || "Unable to publish.");

    } finally {

        button.disabled = false;

        button.textContent =
            currentCreateType === "group"
                ? "Create Group"
                : "Publish";

    }

}


/* ============================================================
   CREATE TEXT-ONLY POST
============================================================ */

async function createTextPost(text) {

    const postData = {

        uid: currentUser.uid,

        authorName: getDisplayName(currentProfile),

        username: currentProfile.username,

        avatar: getAvatar(currentProfile),

        text,

        mediaUrl: "",

        mediaKey: "",

        mediaType: "",

        fileName: "",

        fileSize: 0,

        likes: [],

        likeCount: 0,

        commentCount: 0,

        createdAt: serverTimestamp()

    };

    const postRef = await addDoc(
        collection(db, "posts"),
        postData
    );

    addOptimisticPost(postRef.id, {
        ...postData,
        createdAt: new Date()
    });

}


/* ============================================================
   UPLOAD AND PUBLISH POST

   1. Upload selected file to R2.
   2. Save returned URL and metadata in Firestore.
   3. Immediately add the new post to the local feed.
   4. Real-time Firestore listener then takes over.
============================================================ */

async function uploadPost(file, text = "") {

    let uploadedMedia = null;

    try {

        const validation = validateMediaFile(file);

        showToast("Uploading your post...");

        uploadedMedia = await uploadMediaToWorker(
            file,
            "post"
        );

        const postData = {

            uid: currentUser.uid,

            authorName: getDisplayName(currentProfile),

            username: currentProfile.username,

            avatar: getAvatar(currentProfile),

            text: text || "",

            mediaUrl: uploadedMedia.mediaUrl,

            mediaKey: uploadedMedia.key,

            mediaType:
                uploadedMedia.mediaType || validation.mediaType,

            fileName:
                uploadedMedia.fileName || file.name,

            fileSize:
                uploadedMedia.fileSize || file.size,

            likes: [],

            likeCount: 0,

            commentCount: 0,

            createdAt: serverTimestamp()

        };

        const postRef = await addDoc(
            collection(db, "posts"),
            postData
        );

        /*
           Optimistic rendering:
           the post appears immediately after Firestore
           confirms the new document, without waiting for
           the next page refresh.
        */

        addOptimisticPost(postRef.id, {
            ...postData,
            createdAt: new Date()
        });

        showToast("Your post is now live!");

        return postRef.id;

    } catch (error) {

        console.error("Post upload error:", error);

        /*
           If R2 upload succeeded but Firestore failed,
           remove the unused media object.
        */

        if (uploadedMedia?.key) {

            try {

                await deleteR2Media(uploadedMedia.key);

            } catch (cleanupError) {

                console.error(
                    "Post media cleanup failed:",
                    cleanupError
                );

            }

        }

        throw error;

    }

}


/* ============================================================
   IMMEDIATE LOCAL FEED UPDATE
============================================================ */

function addOptimisticPost(id, postData) {

    const existingIndex = posts.findIndex(
        post => post.id === id
    );

    const newPost = {
        id,
        ...postData
    };

    if (existingIndex !== -1) {

        posts[existingIndex] = newPost;

    } else {

        posts.unshift(newPost);

    }

    renderFeed();
    renderProfilePosts();
    updateProfileStats();

}


/* ============================================================
   STORY GALLERY
============================================================ */

function openStoryPicker() {
    openStoryGallery();
}


/* ============================================================
   STORY UPLOAD TO CLOUDFLARE R2
============================================================ */

async function uploadStory(file) {

    let uploadedMedia = null;

    try {

        const validation = validateMediaFile(file);

        if (!currentProfile) {
            throw new Error("Your profile is still loading.");
        }

        showToast("Uploading your story...");

        uploadedMedia = await uploadMediaToWorker(
            file,
            "story"
        );

        const expiresAt = new Date(
            Date.now() + STORY_DURATION
        );

        const storyData = {

            uid: currentUser.uid,

            authorName: getDisplayName(currentProfile),

            username: currentProfile.username,

            avatar: getAvatar(currentProfile),

            mediaUrl: uploadedMedia.mediaUrl,

            mediaKey: uploadedMedia.key,

            mediaType:
                uploadedMedia.mediaType || validation.mediaType,

            fileName:
                uploadedMedia.fileName || file.name,

            fileSize:
                uploadedMedia.fileSize || file.size,

            createdAt: serverTimestamp(),

            expiresAt

        };

        const storyRef = await addDoc(
            collection(db, "stories"),
            storyData
        );

        /*
           Optimistic story update.
           The story appears in the row immediately.
        */

        stories = [
            {
                id: storyRef.id,
                ...storyData,
                createdAt: new Date()
            },
            ...stories
        ];

        renderStories();

        showToast("Your story has been shared!");

        return storyRef.id;

    } catch (error) {

        console.error("Story upload error:", error);

        if (uploadedMedia?.key) {

            try {

                await deleteR2Media(uploadedMedia.key);

            } catch (cleanupError) {

                console.error(
                    "Story media cleanup failed:",
                    cleanupError
                );

            }

        }

        showToast(
            error.message || "Unable to upload your story."
        );

        return null;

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

    let mediaHTML = "";

    if (post.mediaUrl && post.mediaType === "video") {

        mediaHTML = `
            <div class="post-media">
                <video
                    src="${escapeHTML(post.mediaUrl)}"
                    controls
                    playsinline
                    preload="metadata"
                ></video>
            </div>
        `;

    } else if (post.mediaUrl && post.mediaType === "image") {

        mediaHTML = `
            <div class="post-media">
                <img
                    src="${escapeHTML(post.mediaUrl)}"
                    alt="Community post"
                    loading="lazy"
                >
            </div>
        `;

    }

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

            ${post.text ? `
                <div class="post-content">
                    ${escapeHTML(post.text)}
                </div>
            ` : ""}

            ${mediaHTML}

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
   DELETE POST AND ITS R2 MEDIA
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

        const postData = snapshot.data();

        if (postData.uid !== currentUser.uid) {
            showToast("You can only delete your own posts.");
            return;
        }

        await deleteDoc(postRef);

        if (postData.mediaKey) {

            try {

                await deleteR2Media(postData.mediaKey);

                showToast("Post and media deleted.");

            } catch (mediaError) {

                console.error(
                    "R2 media deletion error:",
                    mediaError
                );

                showToast(
                    "Post deleted, but its media could not be removed."
                );

            }

        } else {

            showToast("Post deleted.");

        }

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
                text,
                url: post.mediaUrl || undefined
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

                    const expiry = getDateValue(story.expiresAt);

                    /*
                       Do not display stories with no expiry
                       or stories that have expired.
                    */

                    return expiry && expiry.getTime() > now;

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

            renderStories();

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
   PROFILE TABS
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
   PROFILE POSTS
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

    // Logout remains handled separately.
    // Firebase authentication configuration is unchanged.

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
