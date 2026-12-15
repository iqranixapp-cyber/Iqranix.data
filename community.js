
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
============================================================ */


/* ============================================================
   01. IMPORTS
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
        frame.src = "about:blank";
    }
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

            if (communityApp) {
                communityApp.hidden = false;
            }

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
   10. INITIALIZE COMMUNITY
============================================================ */

function initializeCommunity() {
    markCommunityEntered();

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

        addEvent("feedFilter", "change", renderFeed);
        addEvent("commentForm", "submit", submitComment);
    }

    startListeners();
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
                `Media server returned an invalid response (${response.status}).`
            );
        }
    }

    if (!response.ok || result.success === false) {
        throw new Error(
            result.error ||
            result.message ||
            `Media server error (${response.status}).`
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
   38. COMMUNITY FEED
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
            post.uid === currentUser?.uid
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

    container.innerHTML = displayed.map(renderPost).join("");

    attachPostActions(container);
}


/* ============================================================
   39. BUNNY PLAYER HTML
============================================================ */

function renderBunnyPlayer(
    mediaData,
    className = "community-video-player"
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

    return `
        <div class="community-video-shell">
            <iframe
                class="${escapeHTML(className)}"
                src="${escapeHTML(playerUrl)}"
                loading="lazy"
                allow="accelerometer;gyroscope;autoplay;encrypted-media;picture-in-picture;fullscreen"
                allowfullscreen
                title="IQRANIX community video">
            </iframe>
        </div>
    `;
}


/* ============================================================
   40. POST CARD
============================================================ */

function renderPost(post) {
    const liked =
        (post.likes || []).includes(currentUser?.uid);

    const ownPost =
        post.uid === currentUser?.uid;

    let mediaHTML = "";

    const mediaUrl = getSafeMediaUrl(post.mediaUrl);

    if (post.mediaType === "video") {
        mediaHTML = `
            <div class="post-media post-video-media">
                ${renderBunnyPlayer(post)}
            </div>
        `;

    } else if (mediaUrl && post.mediaType === "image") {
        mediaHTML = `
            <div class="post-media">
                <img
                    src="${escapeHTML(mediaUrl)}"
                    alt="Community post"
                    loading="lazy">
            </div>
        `;
    }

    return `
        <article
            class="post-card"
            data-post-id="${escapeHTML(post.id)}">

            <div class="post-header">

                <img
                    src="${escapeHTML(post.avatar || getAvatar({}))}"
                    alt="Profile"
                    loading="lazy">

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
                        type="button"
                        class="post-menu"
                        data-action="delete"
                        aria-label="Delete post">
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
                    type="button"
                    data-action="like"
                    class="${liked ? "liked" : ""}"
                    aria-label="Like post">

                    <i class="${liked ? "fa-solid" : "fa-regular"} fa-heart"></i>
                    <span>${post.likeCount || 0}</span>
                </button>

                <button
                    type="button"
                    data-action="comment"
                    aria-label="Comments">

                    <i class="fa-regular fa-comment"></i>
                    <span>${post.commentCount || 0}</span>
                </button>

                <button
                    type="button"
                    data-action="share"
                    aria-label="Share post">

                    <i class="fa-solid fa-paper-plane"></i>
                </button>

            </div>
        </article>
    `;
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
                    openComments(postId);
                }
            });
        });
}


/* ============================================================
   42. LIKE POST
============================================================ */

async function toggleLike(postId) {
    const post = posts.find(item => item.id === postId);

    if (!post || !currentUser) return;

    const liked =
        (post.likes || []).includes(currentUser.uid);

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
        console.error("Like error:", error);
        showToast("Unable to update like.");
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

    const post = posts.find(item => item.id === postId);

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

                        <strong>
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

    if (text.length > 2000) {
        if (error) {
            error.textContent =
                "Comments cannot exceed 2,000 characters.";
        }

        return;
    }

    if (error) error.textContent = "";

    if (button) button.disabled = true;

    try {
        const postRef = doc(db, "posts", postId);

        const commentRef = doc(
            collection(db, "posts", postId, "comments")
        );

        const batch = writeBatch(db);

        batch.set(commentRef, {
            uid: currentUser.uid,

            authorName: getDisplayName(currentProfile),
            username: currentProfile.username || "",
            avatar: getAvatar(currentProfile),

            text,

            createdAt: serverTimestamp()
        });

        batch.update(postRef, {
            commentCount: increment(1)
        });

        await batch.commit();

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

    if (!confirm("Delete this comment?")) return;

    try {
        const commentRef = doc(
            db,
            "posts",
            postId,
            "comments",
            commentId
        );

        const commentSnapshot = await getDoc(commentRef);

        if (!commentSnapshot.exists()) {
            showToast("This comment no longer exists.");

            return;
        }

        const comment = commentSnapshot.data();

        if (comment.uid !== currentUser.uid) {
            showToast("You can only delete your own comments.");

            return;
        }

        const batch = writeBatch(db);

        batch.delete(commentRef);

        batch.update(doc(db, "posts", postId), {
            commentCount: increment(-1)
        });

        await batch.commit();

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

    if (!confirm("Delete this post?")) return;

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
   49. SHARE POST
============================================================ */

async function sharePost(postId) {
    const post = posts.find(item => item.id === postId);

    if (!post) return;

    const text =
        `${post.authorName || "IQRANIX Member"} on IQRANIX:\n\n` +
        `${post.text || "Shared a photo or video."}`;

    try {
        if (navigator.share) {
            await navigator.share({
                title: "IQRANIX Community",
                text,
                url: window.location.href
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
    const container = $("storiesContainer");

    if (!container || !currentUser) return;

    const otherStories = new Map();

    stories.forEach(story => {
        if (
            story.uid !== currentUser.uid &&
            !otherStories.has(story.uid)
        ) {
            otherStories.set(story.uid, story);
        }
    });

    const latestMyStory = stories.find(
        story => story.uid === currentUser.uid
    );

    container.innerHTML = `
        <div
            class="story-item share-athar"
            data-my-story
            role="button"
            tabindex="0"
            aria-label="Share an Athar">

            <div class="story-add-avatar">

                <img
                    src="${escapeHTML(getAvatar(currentProfile))}"
                    alt="Your profile picture">

                <span class="story-plus">
                    <i class="fa-solid fa-plus"></i>
                </span>

            </div>

            <p>Share an Athar</p>

            <span class="story-brand">IQRANIX</span>

        </div>

        ${Array.from(otherStories.values()).map(story => `
            <div
                class="story-item"
                data-story-id="${escapeHTML(story.id)}"
                role="button"
                tabindex="0">

                <div class="story-avatar">
                    <img
                        src="${escapeHTML(story.avatar || getAvatar({}))}"
                        alt=""
                        loading="lazy">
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

    const myStoryButton =
        container.querySelector("[data-my-story]");

    const openMyStoryAction = () => {
        if (latestMyStory) {
            showStory(latestMyStory);

        } else {
            openStoryGallery();
        }
    };

    myStoryButton?.addEventListener("click", openMyStoryAction);

    myStoryButton?.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openMyStoryAction();
        }
    });

    container.querySelectorAll("[data-story-id]")
        .forEach(item => {
            const openAction = () => {
                const story = stories.find(
                    entry => entry.id === item.dataset.storyId
                );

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

    activeStory = story;

    let mediaHTML = "";

    if (story.mediaUrl && story.mediaType === "video") {
        mediaHTML = `
            <div class="story-video-container">
                ${renderBunnyPlayer(
                    story,
                    "story-media story-video-player"
                )}
            </div>
        `;

    } else if (story.mediaUrl) {
        mediaHTML = `
            <img
                src="${escapeHTML(getSafeMediaUrl(story.mediaUrl))}"
                alt="Story"
                class="story-media">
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
                <h3>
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
}


/* ============================================================
   54. DELETE STORY
============================================================ */

async function deleteStory(story) {
    if (!currentUser || story.uid !== currentUser.uid) {
        showToast("You can only delete your own story.");

        return;
    }

    if (!confirm("Delete this story?")) return;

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
