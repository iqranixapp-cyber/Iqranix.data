
/* ============================================================
   IQRANIX COMMUNITY
   Firebase JS SDK 12.17.1

   MEDIA STORAGE:
   - Images: Cloudflare R2
   - Videos: Bunny Stream using TUS

   Worker:
   https://iqranix-community-media.athmanbilal16.workers.dev

   Bunny Stream Library: 839780

   SHARED NAVIGATION:
   community-nav.html
   community-nav.css
   community-nav.js

   Community Account: account.html
   Main Spiritual Profile: profile.html
============================================================ */


/* ============================================================
   FIREBASE IMPORTS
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


/* ============================================================
   BUNNY TUS CLIENT
============================================================ */

import * as tus from
    "https://cdn.jsdelivr.net/npm/tus-js-client@4.3.1/+esm";


/* ============================================================
   MEDIA CONFIGURATION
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


/* ============================================================
   ELEMENTS AND HELPERS
============================================================ */

const $ = id => document.getElementById(id);


function addEvent(id, event, callback) {

    const element = $(id);

    if (element && !element.dataset.eventInitialized) {

        element.dataset.eventInitialized = "true";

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


function getDateValue(value) {

    if (!value) return null;

    if (value.toDate) return value.toDate();

    const date = new Date(value);

    return Number.isNaN(date.getTime()) ? null : date;

}


/* ============================================================
   MEDIA INPUTS
============================================================ */

let postFileInput = $("postFileInput");

let storyFileInput = $("storyFileInput");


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

let initialized = false;

let uploadingPost = false;

let uploadingStory = false;


/* ============================================================
   COMMUNITY FIRST-ENTRY LOADER
============================================================ */

const COMMUNITY_ENTRY_KEY = "iqranix_community_entered";


function hasEnteredCommunity() {

    try {

        return sessionStorage.getItem(
            COMMUNITY_ENTRY_KEY
        ) === "true";

    } catch (error) {

        console.warn("Session storage unavailable:", error);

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

        console.warn(
            "Could not save Community entry state:",
            error
        );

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

            console.error(
                "Listener cleanup error:",
                error
            );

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

            displayName:
                currentUser.displayName || "IQRANIX Member",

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

        await setDoc(
            userRef,
            currentProfile,
            { merge: true }
        );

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
   INITIALIZE COMMUNITY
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

        console.error(
            "IQRANIX navigation mount is missing."
        );

        return;

    }

    const homeButton = navigationMount.querySelector(
        '[data-page="home"]'
    );

    if (
        !homeButton ||
        homeButton.dataset.communityHomeInitialized
    ) {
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
                    button.dataset.page === page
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

    addEvent("mobileCreateBtn", "click", openPostGallery);

    addEvent("profileCreateBtn", "click", openPostGallery);

    addEvent("createHighlightBtn", "click", openStoryGallery);

}


/* ============================================================
   POST GALLERY
============================================================ */

function setupPostGallery() {

    createPostInputIfMissing();

    if (
        !postFileInput ||
        postFileInput.dataset.initialized
    ) {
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

    postFileInput.click();

}


/* ============================================================
   STORY GALLERY
============================================================ */

function setupStoryGallery() {

    createStoryInputIfMissing();

    if (
        !storyFileInput ||
        storyFileInput.dataset.initialized
    ) {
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
   MEDIA VALIDATION
============================================================ */

function validateMediaFile(file) {

    if (!file) {

        throw new Error("Please choose a file.");

    }

    const allowedImage = file.type.startsWith("image/");

    const allowedVideo = file.type.startsWith("video/");

    if (!allowedImage && !allowedVideo) {

        throw new Error("Choose an image or video.");

    }

    if (allowedImage && file.size > MAX_IMAGE_SIZE) {

        throw new Error(
            "Images must be 15 MB or smaller."
        );

    }

    if (allowedVideo && file.size > MAX_VIDEO_SIZE) {

        throw new Error(
            "Videos must be 50 MB or smaller."
        );

    }

    return allowedVideo ? "video" : "image";

}


/* ============================================================
   WORKER AUTHENTICATION
============================================================ */

async function getWorkerAuthHeaders() {

    if (!currentUser) {

        throw new Error(
            "Please sign in to continue."
        );

    }

    const token = await currentUser.getIdToken(true);

    return {
        Authorization: `Bearer ${token}`
    };

}


/* ============================================================
   WORKER RESPONSE HELPER
============================================================ */

async function readWorkerResponse(response) {

    const responseText = await response.text();

    let result = {};

    if (responseText) {

        try {

            result = JSON.parse(responseText);

        } catch {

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
   CLOUDFLARE R2 IMAGE UPLOAD
============================================================ */

async function uploadImageToR2(file, type) {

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
   DELETE CLOUDFLARE R2 MEDIA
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
   BUNNY PLAYER URL
============================================================ */

function getBunnyPlayerUrl(
    videoId,
    libraryId = BUNNY_LIBRARY_ID
) {

    if (!videoId) return "";

    return `${BUNNY_PLAYER_BASE}/${encodeURIComponent(libraryId)}/${encodeURIComponent(videoId)}`;

}


/* ============================================================
   BUNNY VIDEO DELETION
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
   CREATE BUNNY VIDEO ENTRY
============================================================ */

async function createBunnyVideo(file, category) {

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

                category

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
        result.authorizationSignature ||
        result.signature ||
        result.AuthorizationSignature;

    const authorizationExpire =
        result.authorizationExpire ||
        result.authorizationExpires ||
        result.expiration ||
        result.AuthorizationExpire;

    const uploadUrl =
        result.uploadUrl ||
        result.tusUploadUrl ||
        BUNNY_TUS_ENDPOINT;

    if (
        !videoId ||
        !authorizationSignature ||
        !authorizationExpire
    ) {

        console.error(
            "Incomplete Bunny credentials:",
            result
        );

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

        uploadUrl

    };

}


/* ============================================================
   COMPLETE BUNNY VIDEO UPLOAD
============================================================ */

async function completeBunnyVideo(videoId) {

    const headers = await getWorkerAuthHeaders();

    headers["Content-Type"] = "application/json";

    const response = await fetch(
        `${COMMUNITY_MEDIA_WORKER}/upload/video/complete`,
        {
            method: "POST",
            headers,
            body: JSON.stringify({
                videoId
            })
        }
    );

    return await readWorkerResponse(response);

}


/* ============================================================
   DIRECT BUNNY TUS UPLOAD
============================================================ */

function uploadFileToBunny(file, credentials) {

    return new Promise((resolve, reject) => {

        let lastProgressNotice = -1;

        let settled = false;

        const upload = new tus.Upload(file, {

            endpoint:
                credentials.uploadUrl || BUNNY_TUS_ENDPOINT,

            retryDelays: [
                0,
                3000,
                5000,
                10000,
                20000,
                30000,
                60000
            ],

            chunkSize: 5 * 1024 * 1024,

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

                filetype:
                    file.type || "application/octet-stream",

                title:
                    file.name || "IQRANIX Community Video"

            },

            onError(error) {

                if (settled) return;

                settled = true;

                console.error(
                    "BUNNY TUS UPLOAD FAILED",
                    {
                        message: error?.message,
                        originalError: error?.originalError,
                        originalRequest: error?.originalRequest,
                        originalResponse: error?.originalResponse,
                        videoId: credentials.videoId,
                        libraryId: credentials.libraryId,
                        fileName: file.name,
                        fileSize: file.size
                    }
                );

                let message =
                    error?.message ||
                    "The video upload failed.";

                const response = error?.originalResponse;

                if (response) {

                    const status = response.getStatus?.();

                    const body = response.getBody?.();

                    if (status) {

                        message += ` Bunny response: ${status}.`;

                    }

                    if (body) {

                        console.error(
                            "Bunny response body:",
                            body
                        );

                    }

                }

                reject(
                    new Error(
                        `${message} Your Bunny upload record has been preserved for diagnosis.`
                    )
                );

            },

            onProgress(bytesUploaded, bytesTotal) {

                const percentage = Math.floor(
                    (bytesUploaded / bytesTotal) * 100
                );

                if (
                    percentage === 100 ||
                    percentage - lastProgressNotice >= 10
                ) {

                    lastProgressNotice = percentage;

                    console.log(
                        `IQRANIX video upload: ${percentage}%`
                    );

                }

            },

            onChunkComplete(
                chunkSize,
                bytesAccepted,
                bytesTotal
            ) {

                console.log(
                    "Bunny chunk accepted:",
                    {
                        chunkSize,
                        bytesAccepted,
                        bytesTotal
                    }
                );

            },

            onSuccess() {

                if (settled) return;

                settled = true;

                console.log(
                    "Bunny TUS upload completed:",
                    credentials.videoId
                );

                resolve(true);

            }

        });

        console.log(
            "Starting Bunny TUS upload:",
            {
                endpoint: credentials.uploadUrl || BUNNY_TUS_ENDPOINT,
                videoId: credentials.videoId,
                libraryId: credentials.libraryId,
                fileName: file.name,
                fileSize: file.size,
                fileType: file.type
            }
        );

        upload.start();

    });

}


/* ============================================================
   COMPLETE BUNNY UPLOAD AND BUILD MEDIA RECORD
============================================================ */

async function uploadVideoToBunny(file, category) {

    let credentials = null;

    let transferCompleted = false;

    try {

        showToast("Preparing video upload...");

        credentials = await createBunnyVideo(
            file,
            category
        );

        showToast("Uploading video to Bunny Stream...");

        await uploadFileToBunny(
            file,
            credentials
        );

        transferCompleted = true;

        showToast("Video uploaded. Processing...");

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

        /*
           Do not automatically delete the Bunny video here.

           If TUS fails, the video record is preserved so
           the failed upload can be investigated.

           If TUS succeeds but the completion request fails,
           the uploaded video is also preserved.
        */

        if (credentials?.videoId) {

            console.error(
                "Bunny upload record preserved:",
                {
                    videoId: credentials.videoId,
                    libraryId: credentials.libraryId,
                    transferCompleted
                }
            );

        }

        throw error;

    }

}


/* ============================================================
   UNIVERSAL COMMUNITY MEDIA UPLOAD
============================================================ */

async function uploadCommunityMedia(file, category) {

    const mediaType = validateMediaFile(file);

    if (mediaType === "video") {

        return await uploadVideoToBunny(
            file,
            category
        );

    }

    return await uploadImageToR2(
        file,
        category
    );

}


/* ============================================================
   DELETE COMMUNITY MEDIA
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
   UPLOAD AND PUBLISH POST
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

        uploadedMedia = await uploadCommunityMedia(
            file,
            "post"
        );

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

        await addDoc(
            collection(db, "posts"),
            postData
        );

        showToast("Your post has been shared!");

    } catch (error) {

        console.error("Post upload error:", error);

        /*
           Cleanup only if the media upload returned
           successfully but Firestore publishing failed.
        */

        if (uploadedMedia) {

            try {

                await deleteCommunityMedia({

                    videoId: uploadedMedia.videoId,

                    mediaKey: uploadedMedia.key,

                    storage: uploadedMedia.storage

                });

            } catch (cleanupError) {

                console.error(
                    "Post media cleanup failed:",
                    cleanupError
                );

            }

        }

        showToast(
            error.message ||
            "Unable to upload your post."
        );

    } finally {

        uploadingPost = false;

    }

}


/* ============================================================
   CREATE MODAL
============================================================ */

function setupModals() {

    document.querySelectorAll("[data-close]")
        .forEach(button => {

            if (button.dataset.closeInitialized) return;

            button.dataset.closeInitialized = "true";

            button.addEventListener("click", () => {

                closeModal(
                    $(button.dataset.close)
                );

            });

        });

    [
        createModal,
        editProfileModal,
        storyModal
    ].forEach(modal => {

        if (
            !modal ||
            modal.dataset.backgroundInitialized
        ) {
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

                setCreateType(
                    button.dataset.createType
                );

            });

        });

    addEvent(
        "createForm",
        "submit",
        publishContent
    );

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

    if (postFields) {
        postFields.hidden = type !== "post";
    }

    if (storyFields) {
        storyFields.hidden = type !== "story";
    }

    if (groupFields) {
        groupFields.hidden = type !== "group";
    }

    const titles = {

        post: "Create Post",

        story: "Create Story",

        group: "Create Group"

    };

    setText(
        "createModalTitle",
        titles[type] || "Create"
    );

    setText(
        "publishBtn",
        type === "group"
            ? "Create Group"
            : "Publish"
    );

}


/* ============================================================
   PUBLISH TEXT POSTS AND GROUPS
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

            await addDoc(
                collection(db, "posts"),
                {

                    uid: currentUser.uid,

                    authorName:
                        getDisplayName(currentProfile),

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

                }
            );

            showToast("Your post has been published!");

        }

        else if (currentCreateType === "group") {

            const name = $("groupName")?.value.trim();

            const description =
                $("groupDescription")?.value.trim();

            const category = $("groupCategory")?.value;

            if (!name || !description) {

                throw new Error(
                    "Complete all group details."
                );

            }

            await addDoc(
                collection(db, "groups"),
                {

                    name,

                    description,

                    category,

                    creatorId: currentUser.uid,

                    creatorName:
                        getDisplayName(currentProfile),

                    members: [currentUser.uid],

                    memberCount: 1,

                    createdAt: serverTimestamp()

                }
            );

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
                err.message ||
                "Unable to publish. Please try again.";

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
   UPLOAD AND PUBLISH STORY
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

        uploadedMedia = await uploadCommunityMedia(
            file,
            "story"
        );

        const storyRef = doc(
            collection(db, "stories")
        );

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

        showToast("Your story has been shared!");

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

                console.error(
                    "Story media cleanup failed:",
                    cleanupError
                );

            }

        }

        showToast(
            error.message ||
            "Unable to upload your story."
        );

    } finally {

        uploadingStory = false;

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

            console.error(
                "Posts listener:",
                error
            );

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

    const filter =
        $("feedFilter")?.value || "latest";

    if (filter === "popular") {

        displayed.sort((a, b) =>
            (b.likeCount || 0) - (a.likeCount || 0)
        );

    }

    if (filter === "following") {

        const following =
            currentProfile?.following || [];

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
   BUNNY VIDEO PLAYER HTML
============================================================ */

function renderBunnyPlayer(
    mediaData,
    className = "community-video-player"
) {

    const videoId = mediaData.videoId;

    const libraryId =
        mediaData.libraryId || BUNNY_LIBRARY_ID;

    if (!videoId) {

        const oldUrl = mediaData.mediaUrl || "";

        if (
            oldUrl.startsWith(
                "https://player.mediadelivery.net/"
            )
        ) {

            return `
                <iframe
                    class="${escapeHTML(className)}"
                    src="${escapeHTML(oldUrl)}"
                    loading="lazy"
                    allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture;"
                    allowfullscreen
                    title="IQRANIX community video"
                ></iframe>
            `;

        }

        return "";

    }

    const playerUrl = getBunnyPlayerUrl(
        videoId,
        libraryId
    );

    return `
        <iframe
            class="${escapeHTML(className)}"
            src="${escapeHTML(playerUrl)}"
            loading="lazy"
            allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture;"
            allowfullscreen
            title="IQRANIX community video"
        ></iframe>
    `;

}


/* ============================================================
   POST CARD
============================================================ */

function renderPost(post) {

    const liked =
        (post.likes || []).includes(currentUser.uid);

    const ownPost =
        post.uid === currentUser.uid;

    let mediaHTML = "";

    if (
        post.mediaUrl &&
        post.mediaType === "video"
    ) {

        mediaHTML = `
            <div class="post-media post-video-media">
                ${renderBunnyPlayer(post)}
            </div>
        `;

    } else if (
        post.mediaUrl &&
        post.mediaType === "image"
    ) {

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
                    src="${escapeHTML(post.avatar || getAvatar({}))}"
                    alt="Profile"
                    loading="lazy"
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

    container.querySelectorAll(".post-card")
        .forEach(card => {

            if (card.dataset.initialized) return;

            card.dataset.initialized = "true";

            card.addEventListener("click", async event => {

                const button =
                    event.target.closest("[data-action]");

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

                    showToast(
                        "Comments will be implemented separately."
                    );

                }

            });

        });

}


/* ============================================================
   LIKE POST
============================================================ */

async function toggleLike(postId) {

    const post = posts.find(
        item => item.id === postId
    );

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

                likeCount: increment(
                    liked ? -1 : 1
                )

            }
        );

    } catch (error) {

        console.error(error);

        showToast("Unable to update like.");

    }

}


/* ============================================================
   DELETE POST AND ITS MEDIA
============================================================ */

async function deletePost(postId) {

    const confirmed = confirm(
        "Delete this post?"
    );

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

            showToast(
                "You can only delete your own posts."
            );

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

                console.error(
                    "Post media deletion error:",
                    mediaError
                );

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
   SHARE POST
============================================================ */

async function sharePost(postId) {

    const post = posts.find(
        item => item.id === postId
    );

    if (!post) return;

    const text =
        `${post.authorName || "IQRANIX Member"} on IQRANIX:\n\n${post.text || "Shared a photo or video."}`;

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
   FEED FILTER
============================================================ */

addEvent(
    "feedFilter",
    "change",
    renderFeed
);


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

                    const expiry = getDateValue(
                        story.expiresAt
                    );

                    return (
                        expiry &&
                        expiry.getTime() > now
                    );

                });

            renderStories();

        },

        error => {

            console.error(
                "Stories listener:",
                error
            );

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

            otherStories.set(
                story.uid,
                story
            );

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
                        src="${escapeHTML(story.avatar || getAvatar({}))}"
                        alt=""
                        loading="lazy"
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

    const myStoryButton =
        container.querySelector("[data-my-story]");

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

    if (
        story.mediaUrl &&
        story.mediaType === "video"
    ) {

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

    const ownStory =
        story.uid === currentUser.uid;

    container.innerHTML = `

        <div class="story-author">

            <img
                src="${escapeHTML(story.avatar || getAvatar({}))}"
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

            ${ownStory ? `

                <button
                    type="button"
                    data-delete-story="${escapeHTML(story.id)}"
                    aria-label="Delete story"
                >
                    <i class="fa-solid fa-trash"></i>
                </button>

            ` : ""}

        </div>

        ${mediaHTML}

    `;

    const deleteButton =
        container.querySelector("[data-delete-story]");

    if (deleteButton) {

        deleteButton.addEventListener("click", () => {

            deleteStory(story);

        });

    }

    openModal(storyModal);

}


/* ============================================================
   DELETE OWN STORY
============================================================ */

async function deleteStory(story) {

    if (story.uid !== currentUser.uid) {

        showToast(
            "You can only delete your own story."
        );

        return;

    }

    if (!confirm("Delete this story?")) return;

    try {

        await deleteDoc(
            doc(db, "stories", story.id)
        );

        if (
            story.videoId ||
            story.mediaKey ||
            story.mediaStorage
        ) {

            await deleteCommunityMedia({

                videoId: story.videoId,

                libraryId: story.libraryId,

                mediaKey: story.mediaKey,

                mediaStorage: story.mediaStorage

            });

        }

        closeModal(storyModal);

        showToast("Story deleted.");

    } catch (error) {

        console.error(
            "Story deletion error:",
            error
        );

        showToast(
            "Story deleted, but media cleanup could not be completed."
        );

    }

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

            console.error(
                "Users listener:",
                error
            );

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
                    loading="lazy"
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

            console.error(
                "Profile listener:",
                error
            );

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

            nameInput.value =
                getDisplayName(currentProfile);

        }

        if (avatarInput) {

            avatarInput.value =
                currentProfile.avatar || "";

        }

        if (bioInput) {

            bioInput.value =
                currentProfile.bio || "";

        }

        setText("editProfileError", "");

        openModal(editProfileModal);

    });

    addEvent(
        "editProfileForm",
        "submit",
        saveProfile
    );

}


async function saveProfile(event) {

    event.preventDefault();

    const name = $("editName")?.value.trim();

    const avatar = $("editAvatar")?.value.trim();

    const bio = $("editBio")?.value.trim();

    const error = $("editProfileError");

    if (error) error.textContent = "";

    if (!name) {

        if (error) {
            error.textContent = "Please enter your name.";
        }

        return;

    }

    if (avatar && !/^https?:\/\/\S+$/i.test(avatar)) {

        if (error) {
            error.textContent = "Enter a valid image URL.";
        }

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

            error.textContent =
                "Unable to update your profile.";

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

                await navigator.clipboard.writeText(
                    profileLink
                );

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

        showToast(
            "Profile settings will be added separately."
        );

    });


    addEvent("notificationBtn", "click", () => {

        showToast(
            "Notifications will be implemented separately."
        );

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

                    showToast(
                        "Tagged posts will be added later."
                    );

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

    /*
       Logout remains handled separately.
       Firebase authentication configuration is unchanged.
    */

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
