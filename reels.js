
/* ============================================================
   IQRANIX — SIGNATURE REELS EXPERIENCE
   Complete Reels JavaScript
   Firebase JS SDK 12.17.1

   Bunny Library: 839780
   Bunny CDN: vz-3f008782-3df.b-cdn.net
   Worker: https://iqranix-reels-api.athmanbilal16.workers.dev
   Worker contract: POST /upload
   Authorization: Bearer Firebase ID token
   FormData fields: video, title, duration

   Upload limits:
   - 50 MB maximum
   - 180 seconds maximum

   INTERACTIONS:
   - Reel likes persist through IQRANIX Community Actions Worker.
   - Reel comments persist through the same Worker.
   - Comment reads and per-user like state use Firestore.
   - Only the active Reel is allowed to keep playing audio.
   - Follow relationships sync through shared Firestore service.

   HIDDEN REELS:
   - feedHidden: true hides a Reel from the public feed.
   - Its Firestore record and Bunny video remain untouched.
   - New uploads receive feedHidden: false.
============================================================ */


/* ============================================================
   1. FIREBASE IMPORTS
============================================================ */

import { auth, db } from "./firebase-config.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    collection,
    getDocs,
    getDoc,
    query,
    orderBy,
    limit,
    where,
    doc,
    addDoc,
    updateDoc,
    deleteDoc,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

import {
    setFollowing,
    subscribeToFollowingList
} from "./follow-service.js";

/* ============================================================
   GLOBAL IQRANIX VERIFICATION
   Watches users/{uid}.verified and updates every matching
   identity on this page in real time.
============================================================ */

import "./verification.js";

(function loadIqranixVerificationStyles() {
    const stylesheetId = "iqranix-global-verification-css";

    if (document.getElementById(stylesheetId)) return;

    const stylesheet = document.createElement("link");
    stylesheet.id = stylesheetId;
    stylesheet.rel = "stylesheet";
    stylesheet.href = "./verification.css";

    document.head.appendChild(stylesheet);
})();


/* ============================================================
   2. CONFIGURATION
============================================================ */

const API_BASE =
    "https://iqranix-reels-api.athmanbilal16.workers.dev";

const ACTIONS_API_BASE =
    "https://iqranix-community-actions.athmanbilal16.workers.dev";

const BUNNY_LIBRARY_ID = "839780";
const BUNNY_CDN_HOSTNAME = "vz-3f008782-3df.b-cdn.net";

const MAX_REELS = 50;
const REELS_FETCH_MULTIPLIER = 3;

const PRELOAD_AHEAD = 2;
const PRELOAD_BEHIND = 1;

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const MAX_VIDEO_DURATION = 180;
const MAX_CAPTION_LENGTH = 1000;

const VIDEO_METADATA_TIMEOUT = 15000;

const REEL_COLLECTION = "reels";
const USER_COLLECTION = "users";

const SHUFFLE_STORAGE_KEY =
    "iqranix_reels_previous_first";

const REPORT_PAGE = "reel-report.html";


/* ============================================================
   3. DOM REFERENCES
============================================================ */

const feed = document.getElementById("reelsFeed");
const addReelBtn = document.getElementById("addReelBtn");

const reelsTab = document.getElementById("reelsTab");
const friendsTab = document.getElementById("friendsTab");

const notificationsBtn =
    document.getElementById("reelsNotificationsBtn");

const backBtn = document.getElementById("backBtn");


/* ============================================================
   4. APPLICATION STATE
============================================================ */

let currentUser = null;
let currentUserProfile = null;
let reelsData = [];
let activeCommentsReel = null;
let commentsBusy = false;
let activeReelId = null;

let activeVideoObserver = null;
let preloadObserver = null;

let toastTimeout = null;

let currentShareReel = null;
let currentShareLink = null;

let reelUploadInput = null;
let reelUploadBusy = false;

let initialized = false;
let followingIds = new Set();
let stopFollowingList = null;
let selectedUploadFile = null;

let activeMoreMenu = null;
let activeMoreReel = null;

const removingReels = new Set();

const videoElements = new Map();
const reelElements = new Map();
const loadedVideoIds = new Set();


/* ============================================================
   5. CUSTOM IQRANIX SVG ICON SYSTEM
============================================================ */

const ICON_PATHS = {
    heart: `
        <path d="M20.8 4.8a5.5 5.5 0 0 0-7.8 0L12 5.9l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.3 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"/>
    `,

    comment: `
        <path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5Z"/>
    `,

    share: `
        <path d="M22 2 11 13"/>
        <path d="m22 2-7 20-4-9-9-4 20-7Z"/>
    `,

    bookmark: `
        <path d="M6 4.8A1.8 1.8 0 0 1 7.8 3h8.4A1.8 1.8 0 0 1 18 4.8V21l-6-4-6 4V4.8Z"/>
    `,

    more: `
        <circle cx="5" cy="12" r="1"/>
        <circle cx="12" cy="12" r="1"/>
        <circle cx="19" cy="12" r="1"/>
    `,

    volume: `
        <path d="M11 5 6 9H3v6h3l5 4V5Z"/>
        <path d="M15.5 8.5a5 5 0 0 1 0 7"/>
        <path d="M19 5a10 10 0 0 1 0 14"/>
    `,

    mute: `
        <path d="M11 5 6 9H3v6h3l5 4V5Z"/>
        <path d="m16 9 5 6"/>
        <path d="m21 9-5 6"/>
    `,

    copy: `
        <rect x="8" y="8" width="13" height="13" rx="2"/>
        <path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>
    `,

    flag: `
        <path d="M4 22V5"/>
        <path d="M4 5c5-4 9 4 16 0v11c-7 4-11-4-16 0"/>
    `,

    trash: `
        <path d="M3 6h18"/>
        <path d="M8 6V4h8v2"/>
        <path d="m19 6-1 14H6L5 6"/>
        <path d="M10 11v5M14 11v5"/>
    `,

    download: `
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
        <path d="m7 10 5 5 5-5"/>
        <path d="M12 15V3"/>
    `,

    close: `
        <path d="m18 6-12 12M6 6l12 12"/>
    `,

    search: `
        <circle cx="11" cy="11" r="7"/>
        <path d="m20 20-4-4"/>
    `,

    send: `
        <path d="m22 2-7 20-4-9-9-4 20-7Z"/>
        <path d="M22 2 11 13"/>
    `,

    film: `
        <rect x="3" y="3" width="18" height="18" rx="3"/>
        <path d="M7 3v18M17 3v18M3 8h4M3 16h4M17 8h4M17 16h4"/>
    `,

    info: `
        <circle cx="12" cy="12" r="9"/>
        <path d="M12 11v5M12 8h.01"/>
    `,

    arrow: `
        <path d="M5 12h14M13 6l6 6-6 6"/>
    `,

    play: `
        <path d="m8 5 12 7-12 7V5Z"/>
    `,

    check: `
        <path d="m5 12 4 4L19 6"/>
    `,

    lock: `
        <rect x="4" y="10" width="16" height="11" rx="2"/>
        <path d="M8 10V7a4 4 0 0 1 8 0v3"/>
    `,

    sparkle: `
        <path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3Z"/>
        <path d="m19 14 1 2.5 2 1-2 1L19 21l-1-2.5-2-1 2-1 1-2.5Z"/>
    `
};


function icon(name, className = "") {
    const paths = ICON_PATHS[name] || ICON_PATHS.info;

    return `
        <svg
            class="iqranix-icon ${escapeHTML(className)}"
            viewBox="0 0 24 24"
            width="24"
            height="24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
            focusable="false">
            ${paths}
        </svg>
    `;
}


function injectIconStyles() {
    if (document.getElementById("iqranixSignatureIconStyles")) {
        return;
    }

    const style = document.createElement("style");

    style.id = "iqranixSignatureIconStyles";

    style.textContent = `
        .iqranix-icon {
            display: block;
            width: 23px;
            height: 23px;
            flex: 0 0 auto;
            color: #E8CC91;
            overflow: visible;
        }

        .reel-action .iqranix-icon {
            width: 25px;
            height: 25px;
            filter: drop-shadow(0 2px 5px rgba(0,0,0,.35));
        }

        .reel-action.liked .iqranix-icon {
            color: #F2C5C5;
            fill: rgba(242,197,197,.22);
        }

        .reel-action.saved .iqranix-icon {
            color: #F7E8C4;
            fill: rgba(232,204,145,.2);
        }

        .sound-hint .iqranix-icon {
            width: 20px;
            height: 20px;
        }

        #iqranixMoreMenu .iqranix-icon {
            width: 18px;
            height: 18px;
        }

        #iqranixSharePanel .iqranix-icon {
            width: 19px;
            height: 19px;
        }

        #iqranixUploadDialog .iqranix-icon {
            width: 19px;
            height: 19px;
        }

        .iqranix-icon-spin {
            animation: iqranixIconSpin 1s linear infinite;
        }

        @keyframes iqranixIconSpin {
            to { transform: rotate(360deg); }
        }

        @media (prefers-reduced-motion: reduce) {
            .iqranix-icon-spin {
                animation: none;
            }
        }
    `;

    document.head.appendChild(style);
}


/* ============================================================
   6. GENERAL HELPERS
============================================================ */

function escapeHTML(value = "") {
    return String(value).replace(/[&<>"']/g, character => {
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


function getReelId(reel) {
    return reel?.id || reel?.reelId || "";
}


function getCreatorName(reel) {
    return reel?.displayName || reel?.username || "IQRANIX Member";
}


function getCreatorPhoto(reel) {
    return reel?.photoURL || reel?.profilePhoto || "";
}


function getVideoId(reel) {
    return reel?.videoId || "";
}


function getVideoURL(reel) {
    if (reel?.videoUrl) return reel.videoUrl;

    const videoId = getVideoId(reel);

    if (!videoId) return "";

    const hostname = reel.cdnHostname || BUNNY_CDN_HOSTNAME;

    return `https://${hostname}/${videoId}/play_720p.mp4`;
}


function getBunnyEmbedURL(videoId, reel = {}) {
    const libraryId = reel.libraryId || BUNNY_LIBRARY_ID;

    return (
        `https://iframe.mediadelivery.net/embed/` +
        `${libraryId}/${videoId}` +
        `?autoplay=true&loop=true&muted=false&preload=true`
    );
}


function getReelShareURL(reel) {
    const url = new URL(window.location.href);

    url.searchParams.set("reel", getReelId(reel));

    return url.toString();
}


function getSafeNumber(value) {
    const number = Number(value || 0);

    return Number.isFinite(number) ? number : 0;
}


function formatCount(value) {
    const number = getSafeNumber(value);

    if (number >= 1000000) {
        return (
            (number / 1000000)
                .toFixed(1)
                .replace(/\.0$/, "") + "M"
        );
    }

    if (number >= 1000) {
        return (
            (number / 1000)
                .toFixed(1)
                .replace(/\.0$/, "") + "K"
        );
    }

    return String(number);
}


function createAvatar(name = "Member") {
    const initial = escapeHTML(
        String(name).trim().charAt(0).toUpperCase() || "M"
    );

    const svg = `
        <svg xmlns="http://www.w3.org/2000/svg"
             width="100" height="100" viewBox="0 0 100 100">
            <defs>
                <linearGradient id="avatarGradient"
                    x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stop-color="#183D70"/>
                    <stop offset="100%" stop-color="#07172F"/>
                </linearGradient>
            </defs>

            <rect width="100" height="100"
                rx="50" fill="url(#avatarGradient)"/>

            <circle cx="50" cy="50" r="46"
                fill="none"
                stroke="#E8CC91"
                stroke-width="2"/>

            <text x="50" y="62"
                text-anchor="middle"
                font-size="43"
                font-family="Arial"
                font-weight="600"
                fill="#F7E8C4">${initial}</text>
        </svg>
    `;

    return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}


/* ============================================================
   7. LOAD CURRENT USER PROFILE
============================================================ */

async function getCurrentUserProfile(user) {
    const fallbackName =
        user.displayName ||
        user.email?.split("@")[0] ||
        "IQRANIX Member";

    const fallbackUsername =
        user.email?.split("@")[0] || "member";

    const fallbackPhoto = user.photoURL || "";

    const fallbackProfile = {
        uid: user.uid,
        displayName: fallbackName,
        username: fallbackUsername,
        photoURL: fallbackPhoto
    };

    try {
        const profileRef = doc(db, USER_COLLECTION, user.uid);

        const profileSnapshot = await getDoc(profileRef);

        if (!profileSnapshot.exists()) {
            return fallbackProfile;
        }

        const data = profileSnapshot.data();

        const username = String(
            data.username ||
            data.userName ||
            fallbackUsername
        ).replace(/^@/, "").trim();

        return {
            uid: user.uid,

            displayName:
                data.displayName ||
                data.name ||
                fallbackName,

            username: username || fallbackUsername,

            photoURL:
                data.photoURL ||
                data.profilePhoto ||
                data.photoUrl ||
                fallbackPhoto
        };

    } catch (error) {
        console.warn("Unable to retrieve user profile:", error);

        return fallbackProfile;
    }
}


/* ============================================================
   8. TOAST NOTIFICATIONS
============================================================ */

function showToast(message) {
    let toast = document.getElementById("reelsToast");

    if (!toast) {
        toast = document.createElement("div");

        toast.id = "reelsToast";
        toast.className = "reels-toast";

        document.body.appendChild(toast);
    }

    toast.textContent = message;

    toast.classList.add("show");

    clearTimeout(toastTimeout);

    toastTimeout = setTimeout(() => {
        toast.classList.remove("show");
    }, 2600);
}


/* ============================================================
   9. PAGE STATES
============================================================ */

function showPageState(title, message, iconName = "info") {
    if (!feed) return;

    feed.innerHTML = `
        <div class="state">
            <div class="state-icon">
                ${icon(iconName)}
            </div>

            <h2>${escapeHTML(title)}</h2>

            <p>${escapeHTML(message)}</p>
        </div>
    `;
}


function showLoadingState() {
    showPageState(
        "Discover",
        "Loading your Reels experience...",
        "sparkle"
    );
}


/* ============================================================
   10. FEED SHUFFLING
============================================================ */

function shuffleArray(items) {
    const shuffled = [...items];

    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));

        [shuffled[i], shuffled[j]] =
            [shuffled[j], shuffled[i]];
    }

    return shuffled;
}


function shuffleForNewVisit(items) {
    const shuffled = shuffleArray(items);

    if (shuffled.length < 2) return shuffled;

    let previousFirst = null;

    try {
        previousFirst = localStorage.getItem(SHUFFLE_STORAGE_KEY);
    } catch (error) {
        console.warn("Shuffle storage unavailable:", error);
    }

    const newFirst = getReelId(shuffled[0]);

    if (newFirst && previousFirst === newFirst) {
        const swapIndex =
            1 + Math.floor(Math.random() * (shuffled.length - 1));

        [shuffled[0], shuffled[swapIndex]] =
            [shuffled[swapIndex], shuffled[0]];
    }

    try {
        localStorage.setItem(
            SHUFFLE_STORAGE_KEY,
            getReelId(shuffled[0])
        );
    } catch (error) {
        console.warn("Unable to save previous Reel:", error);
    }

    return shuffled;
}


/* ============================================================
   11. FIRESTORE REELS

   IMPORTANT:
   Fetch up to 150 recent records so hidden records do not
   unnecessarily reduce the number of Reels available.

   Records with feedHidden === true are excluded.
   Their Firestore records and Bunny videos are NOT deleted.

   Only the first 50 visible records are displayed.
============================================================ */

async function loadReels() {
    if (!feed) {
        console.error("Reels feed element not found.");
        return;
    }

    closeMoreMenu();

    showLoadingState();

    try {
        const reelsQuery = query(
            collection(db, REEL_COLLECTION),
            orderBy("createdAt", "desc"),
            limit(MAX_REELS * REELS_FETCH_MULTIPLIER)
        );

        const snapshot = await getDocs(reelsQuery);

        const results = [];

        snapshot.forEach(documentSnapshot => {
            const data = documentSnapshot.data();

            if (!data) return;

            // Hide records explicitly marked as hidden.
            if (data.feedHidden === true) return;

            // Ignore records without a usable video reference.
            if (!data.videoId && !data.videoUrl) return;

            results.push({
                ...data,
                id: documentSnapshot.id
            });
        });

        // Keep the public feed limited to 50 visible Reels.
        const visibleResults = results.slice(0, MAX_REELS);

        if (!visibleResults.length) {
            reelsData = [];

            showPageState(
                "Your Reels Space",
                "There are no Reels to discover yet. Check back soon.",
                "film"
            );

            return;
        }

        reelsData = shuffleForNewVisit(visibleResults);

        renderReels(reelsData);

        loadReelInteractionStates();

        setupObservers();

        preloadNearbyVideos();

        openRequestedReel();

    } catch (error) {
        console.error("IQRANIX Reels loading error:", error);

        showPageState(
            "Unable to load Reels",
            "Please check your connection and try again.",
            "info"
        );
    }
}


/* ============================================================
   12. REEL CARD CREATION
============================================================ */

function createReelCard(reel, index) {
    const reelId = getReelId(reel);

    const creatorName = getCreatorName(reel);
    const creatorPhoto = getCreatorPhoto(reel);
    const creatorUid = reel?.uid || reel?.userId || "";

    const videoURL = getVideoURL(reel);
    const videoId = getVideoId(reel);

    const caption = reel.caption || "";

    const likes = getSafeNumber(reel.likes);
    const comments = getSafeNumber(reel.commentsCount);

    const avatar =
        creatorPhoto || createAvatar(creatorName);

    const card = document.createElement("article");

    card.className = "reel-card";

    card.dataset.reelId = reelId;
    card.dataset.reelIndex = String(index);
    card.dataset.videoUrl = videoURL;
    card.dataset.videoId = videoId;
    card.dataset.creatorUid = creatorUid;

    card.innerHTML = `
        <video
            class="reel-video"
            playsinline
            webkit-playsinline
            loop
            preload="none"
            poster="${escapeHTML(reel.thumbnail || "")}"
            aria-label="Reel by ${escapeHTML(creatorName)}">
        </video>

        <iframe
            class="bunny-player"
            title="Bunny video player"
            allow="autoplay; fullscreen; picture-in-picture"
            allowfullscreen
            loading="lazy">
        </iframe>

        <div class="video-shade"></div>

        <div class="reel-info">
            <div class="reel-user">
                <img
                    class="reel-avatar"
                    src="${escapeHTML(avatar)}"
                    alt="${escapeHTML(creatorName)}"
                    loading="${index === 0 ? "eager" : "lazy"}"
                    decoding="async">

                <div class="reel-user-details">
                    <span
                        class="reel-user-name"
                        data-iqranix-user-uid="${escapeHTML(creatorUid)}">
                        ${escapeHTML(creatorName)}
                    </span>
                </div>

                ${creatorUid && creatorUid !== currentUser?.uid ? `
                    <button
                        class="follow-btn ${followingIds.has(creatorUid) ? "following" : ""}"
                        type="button"
                        data-action="follow"
                        data-creator-uid="${escapeHTML(creatorUid)}"
                        aria-pressed="${followingIds.has(creatorUid) ? "true" : "false"}">
                        ${followingIds.has(creatorUid) ? "Following" : "Follow"}
                    </button>
                ` : ""}
            </div>

            ${
                caption
                    ? `
                        <div class="reel-caption">
                            ${escapeHTML(caption)}
                        </div>
                    `
                    : ""
            }
        </div>

        <div class="reel-actions">
            <div class="action-group">
                <button class="reel-action"
                    type="button"
                    aria-label="Like Reel"
                    data-action="like">
                    ${icon("heart")}
                </button>

                <span class="action-count"
                    data-base-count="${likes}">
                    ${formatCount(likes)}
                </span>
            </div>

            <div class="action-group">
                <button class="reel-action"
                    type="button"
                    aria-label="Comments"
                    data-action="comment">
                    ${icon("comment")}
                </button>

                <span class="action-count comment-count"
                    data-base-count="${comments}">
                    ${formatCount(comments)}
                </span>
            </div>

            <div class="action-group">
                <button class="reel-action"
                    type="button"
                    aria-label="Share Reel"
                    data-action="share">
                    ${icon("share")}
                </button>

                <span class="action-count">Share</span>
            </div>

            <div class="action-group">
                <button class="reel-action"
                    type="button"
                    aria-label="Save Reel"
                    data-action="save">
                    ${icon("bookmark")}
                </button>

                <span class="action-count">Save</span>
            </div>

            <div class="action-group">
                <button class="reel-action"
                    type="button"
                    aria-label="More options"
                    data-action="more">
                    ${icon("more")}
                </button>
            </div>
        </div>

        <div class="sound-hint">
            ${icon("mute")}
        </div>
    `;

    reelElements.set(reelId, card);

    const video = card.querySelector(".reel-video");

    videoElements.set(reelId, video);

    return card;
}


/* ============================================================
   13. RENDER REELS
============================================================ */

function renderReels(items) {
    if (!feed) return;

    closeMoreMenu();

    if (activeVideoObserver) {
        activeVideoObserver.disconnect();
    }

    if (preloadObserver) {
        preloadObserver.disconnect();
    }

    feed.innerHTML = "";

    reelElements.clear();
    videoElements.clear();
    loadedVideoIds.clear();

    const fragment = document.createDocumentFragment();

    items.forEach((reel, index) => {
        fragment.appendChild(
            createReelCard(reel, index)
        );
    });

    feed.appendChild(fragment);

    feed.scrollTop = 0;

    activeReelId = null;
}


/* ============================================================
   14. LAZY VIDEO LOADING
============================================================ */

function loadVideo(card) {
    if (!card) return;

    const reelId = card.dataset.reelId;

    if (!reelId || loadedVideoIds.has(reelId)) {
        return;
    }

    const video = card.querySelector(".reel-video");
    const source = card.dataset.videoUrl;

    if (!video || !source) return;

    loadedVideoIds.add(reelId);

    video.addEventListener("error", () => {
        /*
         * A browser video error is not proof of an HTTP 404.
         * It can also be caused by decoding, network, or
         * browser playback issues.
         *
         * Keep the existing Bunny iframe fallback.
         */
        activateBunnyFallback(card);
    }, { once: true });

    video.src = source;

    video.load();
}


function activateBunnyFallback(card) {
    if (!card) return;

    const reelId = card.dataset.reelId;

    // A preloaded, off-screen video may fail. Never start its Bunny
    // iframe in the background; defer fallback until this Reel is active.
    if (activeReelId !== reelId) {
        card.dataset.pendingBunnyFallback = "true";
        return;
    }

    const iframe = card.querySelector(".bunny-player");
    const video = card.querySelector(".reel-video");
    const videoId = card.dataset.videoId;

    if (!iframe || !videoId) return;
    if (iframe.dataset.loaded === "true") return;

    const reel = reelsData.find(item =>
        getReelId(item) === reelId
    );

    if (video) {
        video.pause();
        video.muted = true;
        video.style.visibility = "hidden";
    }

    iframe.src = getBunnyEmbedURL(videoId, reel || {});
    iframe.dataset.loaded = "true";
    iframe.classList.add("bunny-fallback");
    card.dataset.pendingBunnyFallback = "false";
}

function preloadNearbyVideos() {
    if (!feed || !reelElements.size) return;

    const cards = [
        ...feed.querySelectorAll(".reel-card")
    ];

    if (!cards.length) return;

    loadVideo(cards[0]);

    for (let i = 1; i <= PRELOAD_AHEAD; i++) {
        if (cards[i]) {
            loadVideo(cards[i]);
        }
    }
}


/* ============================================================
   15. VIDEO PRELOAD OBSERVER
============================================================ */

function setupPreloadObserver() {
    if (!feed) return;

    if (preloadObserver) {
        preloadObserver.disconnect();
    }

    preloadObserver = new IntersectionObserver(entries => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                loadVideo(entry.target);
            }
        });
    }, {
        root: feed,
        rootMargin: "120% 0px 120% 0px",
        threshold: 0.01
    });

    feed.querySelectorAll(".reel-card").forEach(card => {
        preloadObserver.observe(card);
    });
}


/* ============================================================
   16. ACTIVE VIDEO PLAYBACK
============================================================ */

function setupVideoObserver() {
    if (!feed) return;

    if (activeVideoObserver) {
        activeVideoObserver.disconnect();
    }

    activeVideoObserver = new IntersectionObserver(() => {
        // Do not activate cards in the order of stale observer entries.
        // Select the one currently most visible in the feed instead.
        const feedRect = feed.getBoundingClientRect();
        let bestCard = null;
        let bestRatio = 0;

        feed.querySelectorAll(".reel-card").forEach(card => {
            const rect = card.getBoundingClientRect();
            const visibleTop = Math.max(rect.top, feedRect.top);
            const visibleBottom = Math.min(rect.bottom, feedRect.bottom);
            const visibleHeight = Math.max(0, visibleBottom - visibleTop);
            const ratio = rect.height > 0 ? visibleHeight / rect.height : 0;

            if (ratio > bestRatio) {
                bestRatio = ratio;
                bestCard = card;
            }
        });

        if (bestCard && bestRatio >= 0.65) {
            activateReel(bestCard);
        } else {
            stopAllReelAudio();
            activeReelId = null;
        }
    }, {
        root: feed,
        threshold: [0, 0.35, 0.65, 0.85, 1]
    });

    feed.querySelectorAll(".reel-card").forEach(card => {
        activeVideoObserver.observe(card);
    });
}


function setupObservers() {
    setupPreloadObserver();
    setupVideoObserver();
}


function stopBunnyIframe(iframe) {
    if (!iframe) return;

    try {
        iframe.contentWindow?.postMessage(
            JSON.stringify({ event: "pause" }),
            "*"
        );
    } catch (error) {
        console.warn("Unable to pause Bunny iframe:", error);
    }

    // Removing the source destroys the embedded player, rather than
    // relying on a pause message that may not reach the player in time.
    iframe.removeAttribute("src");
    iframe.dataset.loaded = "false";
    iframe.classList.remove("bunny-fallback");
}


function stopAllReelAudio(exceptCard = null) {
    document.querySelectorAll("#reelsFeed .reel-card").forEach(card => {
        if (card === exceptCard) return;

        const video = card.querySelector(".reel-video");
        const iframe = card.querySelector(".bunny-player");

        if (video) {
            video.pause();
            video.muted = true;
        }

        // Stop every iframe with a source, not only those whose CSS
        // fallback class is present. This also catches late/racing loads.
        if (iframe && iframe.hasAttribute("src")) {
            stopBunnyIframe(iframe);
        }
    });
}


function activateReel(card) {
    if (!card || document.hidden) return;

    const reelId = card.dataset.reelId;
    if (!reelId) return;

    // Always enforce exclusivity, even when the observer reports the
    // already-active card again.
    stopAllReelAudio(card);
    activeReelId = reelId;

    const video = card.querySelector(".reel-video");
    const iframe = card.querySelector(".bunny-player");

    if (
        card.dataset.pendingBunnyFallback === "true" ||
        (video && video.error)
    ) {
        activateBunnyFallback(card);
    } else {
        loadVideo(card);
    }

    // The active Reel is the only one allowed to be audible.
    if (iframe && iframe.classList.contains("bunny-fallback")) {
        if (video) {
            video.pause();
            video.muted = true;
        }

        // Its URL is only assigned when this Reel becomes active.
        // Reloading the active fallback is unnecessary.
        preloadAdjacentCards(card);
        return;
    }

    if (!video) return;

    video.muted = false;

    const playPromise = video.play();

    if (playPromise?.then) {
        playPromise.then(() => {
            // A delayed play() resolution must never revive an old Reel.
            if (activeReelId !== reelId || document.hidden) {
                video.pause();
                video.muted = true;
            }
        }).catch(error => {
            console.warn("Reel autoplay with sound was blocked:", error);
        });
    }

    preloadAdjacentCards(card);
}

function preloadAdjacentCards(card) {
    if (!feed) return;

    const index = Number(card.dataset.reelIndex);

    const cards = [
        ...feed.querySelectorAll(".reel-card")
    ];

    for (
        let i = Math.max(0, index - PRELOAD_BEHIND);
        i <= Math.min(cards.length - 1, index + PRELOAD_AHEAD);
        i++
    ) {
        loadVideo(cards[i]);
    }
}


/* ============================================================
   17. SOUND CONTROL
============================================================ */

function toggleReelSound(card) {
    if (!card) return;

    const video = card.querySelector(".reel-video");

    if (!video) return;

    video.muted = !video.muted;

    const hint = card.querySelector(".sound-hint");

    if (hint) {
        hint.innerHTML = video.muted
            ? icon("mute")
            : icon("volume");

        hint.classList.remove("show");

        void hint.offsetWidth;

        hint.classList.add("show");
    }
}


/* ============================================================
   18. REEL CARD CLICK HANDLING
============================================================ */

if (feed) {
    feed.addEventListener("click", event => {
        const actionButton =
            event.target.closest("[data-action]");

        if (actionButton) {
            event.preventDefault();
            event.stopPropagation();

            handleReelAction(
                actionButton.dataset.action,
                actionButton.closest(".reel-card"),
                actionButton
            );

            return;
        }

        const card = event.target.closest(".reel-card");

        if (card) {
            toggleReelSound(card);
        }
    });
}


/* ============================================================
   19. REEL ACTION ROUTER
============================================================ */

function handleReelAction(action, card, button) {
    if (!card) return;

    const reel = reelsData.find(item =>
        getReelId(item) === card.dataset.reelId
    );

    if (!reel) return;

    switch (action) {
        case "like":
            toggleLike(button);
            break;

        case "comment":
            openReelComments(reel);
            break;

        case "share":
            openSharePanel(reel);
            break;

        case "save":
            toggleSave(button);
            break;

        case "more":
            openMoreMenu(reel, button);
            break;

        case "follow":
            toggleFollow(button);
            break;
    }
}


/* ============================================================
   20. LIKE INTERFACE
============================================================ */

async function workerRequest(path, payload) {
    if (!currentUser) {
        throw new Error("Please sign in to continue.");
    }

    const token = await currentUser.getIdToken();

    const response = await fetch(`${ACTIONS_API_BASE}${path}`, {
        method: "POST",
        mode: "cors",
        credentials: "omit",
        cache: "no-store",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
    });

    let result = {};
    try { result = await response.json(); }
    catch (_) { throw new Error("The server returned an unreadable response."); }

    if (!response.ok || result.success === false) {
        throw new Error(result.error || result.message || `Request failed (${response.status}).`);
    }

    return result;
}


async function loadReelInteractionStates() {
    if (!currentUser) return;

    await Promise.all(reelsData.map(async reel => {
        const reelId = getReelId(reel);
        const card = reelElements.get(reelId);
        if (!card) return;

        const likeButton = card.querySelector('[data-action="like"]');
        if (!likeButton) return;

        try {
            const likeRef = doc(db, REEL_COLLECTION, reelId, "likes", currentUser.uid);
            const likeSnapshot = await getDoc(likeRef);
            const liked = likeSnapshot.exists();
            likeButton.classList.toggle("liked", liked);
            likeButton.setAttribute("aria-label", liked ? "Unlike Reel" : "Like Reel");
        } catch (error) {
            console.warn(`Could not load like state for Reel ${reelId}:`, error);
        }
    }));
}


async function toggleLike(button) {
    if (!currentUser) {
        showToast("Sign in to like this Reel.");
        return;
    }

    const card = button.closest(".reel-card");
    const reelId = card?.dataset.reelId;
    const count = button.closest(".action-group")?.querySelector(".action-count");
    if (!reelId || !count || button.dataset.busy === "true") return;

    const wasLiked = button.classList.contains("liked");
    const previousCount = Number(count.dataset.baseCount || 0);
    button.dataset.busy = "true";
    button.disabled = true;

    // Optimistic feedback; server response becomes the source of truth.
    button.classList.toggle("liked", !wasLiked);
    count.textContent = formatCount(Math.max(0, previousCount + (wasLiked ? -1 : 1)));
    button.setAttribute("aria-label", wasLiked ? "Like Reel" : "Unlike Reel");

    try {
        const result = await workerRequest("/api/reel-like", { reelId });
        const likes = getSafeNumber(result.likes ?? result.likeCount);
        button.classList.toggle("liked", Boolean(result.liked));
        count.dataset.baseCount = String(likes);
        count.textContent = formatCount(likes);
        button.setAttribute("aria-label", result.liked ? "Unlike Reel" : "Like Reel");

        const reel = reelsData.find(item => getReelId(item) === reelId);
        if (reel) reel.likes = likes;
    } catch (error) {
        button.classList.toggle("liked", wasLiked);
        count.dataset.baseCount = String(previousCount);
        count.textContent = formatCount(previousCount);
        button.setAttribute("aria-label", wasLiked ? "Unlike Reel" : "Like Reel");
        showToast(error.message || "Unable to update your like.");
        console.error("Reel like failed:", error);
    } finally {
        button.dataset.busy = "false";
        button.disabled = false;
    }
}


/* ============================================================
   21. REEL COMMENTS — FIRESTORE READ + WORKER WRITES
============================================================ */

function injectCommentsStyles() {
    if (document.getElementById("iqranixReelCommentsStyles")) return;
    const style = document.createElement("style");
    style.id = "iqranixReelCommentsStyles";
    style.textContent = `
      #iqranixReelComments { position:fixed; inset:0; z-index:12000; display:flex; align-items:flex-end; justify-content:center; padding:12px; background:rgba(0,0,0,.68); opacity:0; visibility:hidden; transition:.2s ease; }
      #iqranixReelComments.show { opacity:1; visibility:visible; }
      #iqranixReelComments .comments-sheet { width:min(560px,100%); max-height:min(78dvh,760px); display:flex; flex-direction:column; overflow:hidden; border:1px solid rgba(232,204,145,.42); border-radius:22px 22px 16px 16px; background:linear-gradient(155deg,#102B59,#07172F 78%); color:#fff; box-shadow:0 -12px 45px rgba(0,0,0,.4); }
      #iqranixReelComments .comments-head { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:17px 18px; border-bottom:1px solid rgba(232,204,145,.2); }
      #iqranixReelComments .comments-head strong { color:#F7E8C4; font:600 18px 'Playfair Display',serif; }
      #iqranixReelComments .comments-close { width:36px; height:36px; border:1px solid rgba(232,204,145,.35); border-radius:50%; background:rgba(255,255,255,.06); color:#F7E8C4; font-size:22px; }
      #iqranixReelComments .comments-list { min-height:120px; overflow-y:auto; overscroll-behavior:contain; padding:8px 16px 14px; }
      #iqranixReelComments .comment-row { display:flex; gap:10px; padding:12px 0; border-bottom:1px solid rgba(255,255,255,.09); }
      #iqranixReelComments .comment-avatar { width:36px; height:36px; flex:0 0 36px; border-radius:50%; object-fit:cover; border:1px solid rgba(232,204,145,.55); }
      #iqranixReelComments .comment-main { min-width:0; flex:1; }
      #iqranixReelComments .comment-meta { display:flex; flex-wrap:wrap; align-items:center; gap:7px; margin-bottom:4px; }
      #iqranixReelComments .comment-meta b { color:#F7E8C4; font-size:12px; }
      #iqranixReelComments .comment-meta time { color:rgba(255,255,255,.55); font-size:10px; }
      #iqranixReelComments .comment-text { margin:0; color:rgba(255,255,255,.94); font-size:13px; line-height:1.5; overflow-wrap:anywhere; white-space:pre-wrap; }
      #iqranixReelComments .comment-delete { margin-top:6px; padding:3px 0; border:0; background:none; color:#E8CC91; font-size:11px; }
      #iqranixReelComments .comments-empty { padding:35px 12px; color:rgba(255,255,255,.7); text-align:center; font-size:13px; }
      #iqranixReelComments .comments-form { display:flex; align-items:flex-end; gap:9px; padding:12px; padding-bottom:calc(12px + env(safe-area-inset-bottom)); border-top:1px solid rgba(232,204,145,.2); background:rgba(0,0,0,.14); }
      #iqranixReelComments .comments-input { min-height:42px; max-height:110px; flex:1; resize:vertical; padding:11px 13px; border:1px solid rgba(232,204,145,.38); border-radius:15px; outline:none; background:rgba(255,255,255,.08); color:#fff; font:13px 'DM Sans',sans-serif; }
      #iqranixReelComments .comments-input::placeholder { color:rgba(255,255,255,.58); }
      #iqranixReelComments .comments-send { min-width:70px; height:42px; border:1px solid #E8CC91; border-radius:14px; background:linear-gradient(145deg,#E8CC91,#C7A96C); color:#07172F; font-weight:700; }
      #iqranixReelComments button:disabled { opacity:.55; }
      @media(max-width:380px) { #iqranixReelComments { padding:6px; } #iqranixReelComments .comments-sheet { max-height:82dvh; } }
    `;
    document.head.appendChild(style);
}

function createCommentsModal() {
    let modal = document.getElementById("iqranixReelComments");
    if (modal) return modal;
    modal = document.createElement("section");
    modal.id = "iqranixReelComments";
    modal.innerHTML = `
      <div class="comments-sheet" role="dialog" aria-modal="true" aria-label="Reel comments">
        <div class="comments-head"><strong>Comments</strong><button class="comments-close" type="button" aria-label="Close comments">×</button></div>
        <div class="comments-list" id="reelCommentsList"><div class="comments-empty">Loading comments…</div></div>
        <form class="comments-form" id="reelCommentsForm"><textarea class="comments-input" id="reelCommentInput" maxlength="1000" rows="1" placeholder="Write a comment…" aria-label="Write a comment"></textarea><button class="comments-send" id="reelCommentSend" type="submit">Send</button></form>
      </div>`;
    document.body.appendChild(modal);
    modal.addEventListener("click", event => {
        if (event.target === modal || event.target.closest(".comments-close")) closeReelComments();
        const deleteButton = event.target.closest("[data-delete-comment]");
        if (deleteButton) deleteReelComment(deleteButton.dataset.deleteComment);
    });
    modal.querySelector("#reelCommentsForm").addEventListener("submit", submitReelComment);
    return modal;
}

function formatCommentTime(value) {
    let date = null;
    if (value?.toDate) date = value.toDate();
    else if (value?.seconds) date = new Date(value.seconds * 1000);
    else if (value) date = new Date(value);
    if (!date || Number.isNaN(date.getTime())) return "Just now";
    return date.toLocaleString([], { month:"short", day:"numeric", hour:"numeric", minute:"2-digit" });
}

async function openReelComments(reel) {
    if (!currentUser) { showToast("Sign in to view and comment."); return; }
    activeCommentsReel = reel;
    injectCommentsStyles();
    const modal = createCommentsModal();
    modal.classList.add("show");
    document.body.style.overflow = "hidden";
    modal.querySelector(".comments-head strong").textContent = `Comments · ${formatCount(reel.commentsCount || 0)}`;
    modal.querySelector("#reelCommentsList").innerHTML = '<div class="comments-empty">Loading comments…</div>';
    await loadReelComments(reel);
}

function closeReelComments() {
    const modal = document.getElementById("iqranixReelComments");
    if (modal) modal.classList.remove("show");
    activeCommentsReel = null;
    document.body.style.overflow = "";
}

async function loadReelComments(reel) {
    const list = document.getElementById("reelCommentsList");
    if (!list || !reel) return;
    try {
        const commentsQuery = query(
            collection(db, REEL_COLLECTION, getReelId(reel), "comments"),
            orderBy("createdAt", "asc"),
            limit(150)
        );
        const snapshot = await getDocs(commentsQuery);
        if (!snapshot.size) {
            list.innerHTML = '<div class="comments-empty">No comments yet. Start the conversation.</div>';
            return;
        }
        list.innerHTML = snapshot.docs.map(commentDoc => {
            const data = commentDoc.data();
            const avatar = data.avatar || createAvatar(data.authorName || "Member");
            const owner = data.uid === currentUser?.uid;
            return `<article class="comment-row" data-comment-row="${escapeHTML(commentDoc.id)}">
              <img class="comment-avatar" src="${escapeHTML(avatar)}" alt="" loading="lazy">
              <div class="comment-main"><div class="comment-meta"><b data-iqranix-user-uid="${escapeHTML(data.uid || "")}">${escapeHTML(data.authorName || "IQRANIX Member")}</b><time>${escapeHTML(formatCommentTime(data.createdAt))}</time></div>
              <p class="comment-text">${escapeHTML(data.text || "")}</p>
              ${owner ? `<button class="comment-delete" type="button" data-delete-comment="${escapeHTML(commentDoc.id)}">Delete</button>` : ""}</div></article>`;
        }).join("");
        list.scrollTop = list.scrollHeight;
    } catch (error) {
        console.error("Could not load Reel comments:", error);
        list.innerHTML = '<div class="comments-empty">Comments could not be loaded. Check your Firestore read permissions for reels/{reelId}/comments.</div>';
    }
}

async function submitReelComment(event) {
    event.preventDefault();
    const input = document.getElementById("reelCommentInput");
    const send = document.getElementById("reelCommentSend");
    const textValue = input?.value.trim();
    if (!activeCommentsReel || !textValue || commentsBusy) return;
    if (!currentUser) { showToast("Sign in to comment."); return; }
    commentsBusy = true;
    send.disabled = true;
    try {
        const profile = currentUserProfile || await getCurrentUserProfile(currentUser);
        const commentId = (crypto.randomUUID ? crypto.randomUUID() : `c_${Date.now()}_${Math.random().toString(36).slice(2,10)}`).replace(/[^A-Za-z0-9_-]/g, "");
        await workerRequest("/api/reel-comment", {
            reelId: getReelId(activeCommentsReel),
            commentId,
            text: textValue,
            authorName: profile.displayName || "IQRANIX Member",
            username: profile.username || "",
            avatar: profile.photoURL || ""
        });
        input.value = "";
        await loadReelComments(activeCommentsReel);
        updateReelCommentCount(getReelId(activeCommentsReel), 1);
    } catch (error) {
        showToast(error.message || "Unable to post your comment.");
        console.error("Reel comment failed:", error);
    } finally {
        commentsBusy = false;
        send.disabled = false;
    }
}

async function deleteReelComment(commentId) {
    if (!activeCommentsReel || !commentId || commentsBusy) return;
    if (!window.confirm("Delete your comment?")) return;
    commentsBusy = true;
    try {
        await workerRequest("/api/reel-comment-delete", { reelId: getReelId(activeCommentsReel), commentId });
        document.querySelector(`[data-comment-row="${CSS.escape(commentId)}"]`)?.remove();
        updateReelCommentCount(getReelId(activeCommentsReel), -1);
        const list = document.getElementById("reelCommentsList");
        if (list && !list.querySelector(".comment-row")) list.innerHTML = '<div class="comments-empty">No comments yet. Start the conversation.</div>';
        showToast("Comment deleted.");
    } catch (error) {
        showToast(error.message || "Unable to delete this comment.");
        console.error("Reel comment deletion failed:", error);
    } finally { commentsBusy = false; }
}

function updateReelCommentCount(reelId, change) {
    const card = reelElements.get(reelId);
    const count = card?.querySelector(".comment-count");
    const reel = reelsData.find(item => getReelId(item) === reelId);
    if (!count) return;
    const next = Math.max(0, Number(count.dataset.baseCount || 0) + change);
    count.dataset.baseCount = String(next);
    count.textContent = formatCount(next);
    if (reel) reel.commentsCount = next;
    const title = document.querySelector("#iqranixReelComments .comments-head strong");
    if (title && activeCommentsReel && getReelId(activeCommentsReel) === reelId) title.textContent = `Comments · ${formatCount(next)}`;
}


/* ============================================================
   22. SAVE INTERFACE
============================================================ */

function toggleSave(button) {
    const saved = button.classList.toggle("saved");

    button.innerHTML = icon("bookmark");

    button.setAttribute(
        "aria-label",
        saved
            ? "Remove from My Collection"
            : "Save to My Collection"
    );

    showToast(
        saved
            ? "Added to My Collection."
            : "Removed from My Collection."
    );
}


/* ============================================================
   22. FOLLOW INTERFACE
============================================================ */

function toggleFollow(button) {
    const following = button.classList.toggle("following");

    button.textContent = following
        ? "Following"
        : "Follow";

    showToast(
        following
            ? "You are now following this member."
            : "You unfollowed this member."
    );
}


/* ============================================================
   23. MORE OPTIONS MENU STYLES
============================================================ */

function injectMoreMenuStyles() {
    if (document.getElementById("iqranixMoreMenuStyles")) {
        return;
    }

    const style = document.createElement("style");

    style.id = "iqranixMoreMenuStyles";

    style.textContent = `
        #iqranixMoreMenu {
            position: fixed;
            z-index: 10050;
            width: min(265px, calc(100vw - 28px));
            padding: 9px;
            border: 1px solid rgba(232,204,145,.36);
            border-radius: 18px;
            background:
                radial-gradient(
                    circle at 100% 0%,
                    rgba(57,91,143,.24),
                    transparent 48%
                ),
                linear-gradient(155deg,#142F5B,#07172F);
            box-shadow: 0 18px 55px rgba(0,0,0,.42);
            color: #fff;
            opacity: 0;
            visibility: hidden;
            transform: translateY(7px) scale(.98);
            transform-origin: top right;
            transition:
                opacity .18s ease,
                transform .18s ease,
                visibility .18s ease;
        }

        #iqranixMoreMenu.show {
            opacity: 1;
            visibility: visible;
            transform: translateY(0) scale(1);
        }

        #iqranixMoreMenu .more-menu-heading {
            padding: 9px 11px 11px;
            color: #E8CC91;
            font-size: 10px;
            font-weight: 800;
            letter-spacing: 1.7px;
            text-transform: uppercase;
        }

        #iqranixMoreMenu .more-menu-item {
            display: flex;
            align-items: center;
            gap: 12px;
            width: 100%;
            min-height: 45px;
            padding: 10px 11px;
            border: 0;
            border-radius: 11px;
            background: transparent;
            color: rgba(255,255,255,.92);
            font: inherit;
            font-size: 12px;
            font-weight: 600;
            text-align: left;
            cursor: pointer;
            transition: background .16s ease;
        }

        #iqranixMoreMenu .more-menu-item:hover,
        #iqranixMoreMenu .more-menu-item:focus-visible {
            outline: none;
            background: rgba(232,204,145,.11);
        }

        #iqranixMoreMenu .more-menu-item .iqranix-icon {
            color: #E8CC91;
        }

        #iqranixMoreMenu .more-menu-divider {
            height: 1px;
            margin: 6px 8px;
            background: rgba(232,204,145,.17);
        }

        #iqranixMoreMenu .more-menu-item.remove-item {
            color: #F0A6A6;
        }

        #iqranixMoreMenu .more-menu-item.remove-item .iqranix-icon {
            color: #F0A6A6;
        }

        @media (prefers-reduced-motion: reduce) {
            #iqranixMoreMenu {
                transition: none;
            }
        }
    `;

    document.head.appendChild(style);
}


/* ============================================================
   24. CREATE MORE OPTIONS MENU
============================================================ */

function createMoreMenu() {
    let menu = document.getElementById("iqranixMoreMenu");

    if (menu) return menu;

    injectMoreMenuStyles();

    menu = document.createElement("div");

    menu.id = "iqranixMoreMenu";

    menu.setAttribute("role", "menu");

    menu.setAttribute(
        "aria-label",
        "IQRANIX Reel options"
    );

    menu.innerHTML = `
        <div class="more-menu-heading">
            IQRANIX Reel Options
        </div>

        <button type="button"
            class="more-menu-item"
            data-more-action="share"
            role="menuitem">
            ${icon("send")}
            <span>Share with the Ummah</span>
        </button>

        <button type="button"
            class="more-menu-item"
            data-more-action="copy"
            role="menuitem">
            ${icon("copy")}
            <span>Copy Reel Link</span>
        </button>

        <button type="button"
            class="more-menu-item"
            data-more-action="save"
            role="menuitem">
            ${icon("bookmark")}
            <span>Save to My Collection</span>
        </button>

        <button type="button"
            class="more-menu-item"
            data-more-action="download"
            role="menuitem">
            ${icon("download")}
            <span>Download Reel</span>
        </button>

        <div class="more-menu-divider"></div>

        <button type="button"
            class="more-menu-item report-item"
            data-more-action="report"
            role="menuitem">
            ${icon("flag")}
            <span>Report to IQRANIX</span>
        </button>
    `;

    document.body.appendChild(menu);

    menu.addEventListener("click", event => {
        const actionButton =
            event.target.closest("[data-more-action]");

        if (!actionButton || !activeMoreReel) return;

        event.preventDefault();
        event.stopPropagation();

        handleMoreMenuAction(
            actionButton.dataset.moreAction,
            activeMoreReel
        );
    });

    return menu;
}


/* ============================================================
   25. POSITION MORE OPTIONS MENU
============================================================ */

function positionMoreMenu(menu, button) {
    if (!menu || !button) return;

    const buttonRect = button.getBoundingClientRect();

    const menuWidth = Math.min(
        265,
        window.innerWidth - 28
    );

    menu.style.width = `${menuWidth}px`;

    menu.style.left = "0px";
    menu.style.top = "0px";

    const menuHeight = menu.offsetHeight || 300;

    const margin = 14;

    let left = buttonRect.right - menuWidth;
    let top = buttonRect.bottom + 8;

    if (left < margin) {
        left = margin;
    }

    if (left + menuWidth > window.innerWidth - margin) {
        left = window.innerWidth - menuWidth - margin;
    }

    if (top + menuHeight > window.innerHeight - margin) {
        top = buttonRect.top - menuHeight - 8;
    }

    if (top < margin) {
        top = margin;
    }

    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
}


/* ============================================================
   26. OPEN AND CLOSE MORE OPTIONS MENU
============================================================ */

function openMoreMenu(reel, button) {
    if (!reel || !button) return;

    if (
        activeMoreMenu &&
        activeMoreReel &&
        getReelId(activeMoreReel) === getReelId(reel)
    ) {
        closeMoreMenu();
        return;
    }

    closeMoreMenu();

    activeMoreReel = reel;

    const menu = createMoreMenu();

    const ownerUid = reel.uid || reel.userId || "";

    const isOwner = Boolean(
        currentUser &&
        ownerUid === currentUser.uid
    );

    const divider =
        menu.querySelector(".more-menu-divider");

    let reportButton =
        menu.querySelector('[data-more-action="report"]');

    let removeButton =
        menu.querySelector('[data-more-action="remove"]');

    if (isOwner) {
        reportButton?.remove();

        if (!removeButton) {
            removeButton = document.createElement("button");

            removeButton.type = "button";

            removeButton.className =
                "more-menu-item remove-item";

            removeButton.dataset.moreAction = "remove";

            removeButton.setAttribute(
                "role",
                "menuitem"
            );

            removeButton.innerHTML = `
                ${icon("trash")}
                <span>Remove My Reel</span>
            `;
        }

        if (divider) {
            divider.insertAdjacentElement(
                "afterend",
                removeButton
            );
        } else {
            menu.appendChild(removeButton);
        }

    } else {
        removeButton?.remove();

        if (!reportButton) {
            reportButton = document.createElement("button");

            reportButton.type = "button";

            reportButton.className =
                "more-menu-item report-item";

            reportButton.dataset.moreAction = "report";

            reportButton.setAttribute(
                "role",
                "menuitem"
            );

            reportButton.innerHTML = `
                ${icon("flag")}
                <span>Report to IQRANIX</span>
            `;
        }

        if (divider) {
            divider.insertAdjacentElement(
                "afterend",
                reportButton
            );
        } else {
            menu.appendChild(reportButton);
        }
    }

    activeMoreMenu = menu;

    menu.classList.add("show");

    positionMoreMenu(menu, button);
}


/* ============================================================
   27. CLOSE MORE OPTIONS MENU
============================================================ */

function closeMoreMenu() {
    const menu = document.getElementById("iqranixMoreMenu");

    if (menu) {
        menu.classList.remove("show");
    }

    activeMoreMenu = null;
    activeMoreReel = null;
}


/* ============================================================
   28. MORE OPTIONS ACTIONS
============================================================ */

async function handleMoreMenuAction(action, reel) {
    if (!reel) return;

    closeMoreMenu();

    switch (action) {
        case "share":
            openSharePanel(reel);
            break;

        case "copy":
            await copyReelLink(reel);
            break;

        case "save": {
            const card = reelElements.get(getReelId(reel));

            const saveButton =
                card?.querySelector('[data-action="save"]');

            if (saveButton) {
                toggleSave(saveButton);
            }

            break;
        }

        case "download":
            downloadReel(reel);
            break;

        case "report":
            openReelReportPage(reel);
            break;

        case "remove":
            await removeOwnReel(reel);
            break;
    }
}


/* ============================================================
   29. COPY REEL LINK
============================================================ */

async function copyReelLink(reel) {
    const link = getReelShareURL(reel);

    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(link);

            showToast("Reel link copied.");

        } else {
            fallbackCopy(link);
        }

    } catch (error) {
        fallbackCopy(link);
    }
}


/* ============================================================
   30. REPORT TO IQRANIX
============================================================ */

function openReelReportPage(reel) {
    const reelId = getReelId(reel);

    if (!reelId) {
        showToast("This Reel could not be identified.");
        return;
    }

    const reportURL = new URL(
        REPORT_PAGE,
        window.location.href
    );

    reportURL.searchParams.set("reel", reelId);

    reportURL.searchParams.set(
        "return",
        window.location.href
    );

    window.location.href = reportURL.toString();
}


/* ============================================================
   31. REMOVE MY REEL
============================================================ */

async function removeOwnReel(reel) {
    if (!currentUser) {
        showToast("Please sign in to manage your Reel.");
        return;
    }

    const reelId = getReelId(reel);

    const ownerUid = reel.uid || reel.userId || "";

    if (!reelId || ownerUid !== currentUser.uid) {
        showToast("You can only remove your own Reel.");
        return;
    }

    if (removingReels.has(reelId)) return;

    const confirmed = window.confirm(
        "Remove this Reel from IQRANIX? Its Firestore record will be deleted."
    );

    if (!confirmed) return;

    removingReels.add(reelId);

    try {
        await deleteDoc(
            doc(db, REEL_COLLECTION, reelId)
        );

        const card = reelElements.get(reelId);

        if (card) {
            card.remove();
        }

        reelsData = reelsData.filter(item =>
            getReelId(item) !== reelId
        );

        reelElements.delete(reelId);
        videoElements.delete(reelId);
        loadedVideoIds.delete(reelId);

        if (activeReelId === reelId) {
            activeReelId = null;
        }

        showToast(
            "Your Reel has been removed from IQRANIX."
        );

        if (!reelsData.length) {
            showPageState(
                "Your Reels Space",
                "There are no Reels to discover yet.",
                "film"
            );
        }

    } catch (error) {
        console.error("Unable to remove Reel:", error);

        showToast(
            "Unable to remove this Reel. Please try again."
        );

    } finally {
        removingReels.delete(reelId);
    }
}


/* ============================================================
   32. MORE MENU OUTSIDE CLICK / CLOSE EVENTS
============================================================ */

document.addEventListener("click", event => {
    if (!activeMoreMenu) return;

    if (
        event.target.closest("#iqranixMoreMenu") ||
        event.target.closest('[data-action="more"]')
    ) {
        return;
    }

    closeMoreMenu();
});


document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
        closeMoreMenu();
    }
});


window.addEventListener("resize", closeMoreMenu);


if (feed) {
    feed.addEventListener("scroll", () => {
        if (activeMoreMenu) {
            closeMoreMenu();
        }
    }, { passive: true });
}


/* ============================================================
   33. SHARE PANEL CREATION
============================================================ */

function createSharePanel() {
    let panel = document.getElementById("iqranixSharePanel");

    if (panel) return panel;

    panel = document.createElement("div");

    panel.id = "iqranixSharePanel";
    panel.className = "share-sheet";

    panel.innerHTML = `
        <div class="share-sheet-content">
            <div class="share-panel-handle"></div>

            <div class="share-panel-header">
                <h3>Share with the Ummah</h3>

                <button type="button"
                    class="share-close-btn"
                    aria-label="Close share panel">
                    ${icon("close")}
                </button>
            </div>

            <div class="share-contact-search">
                ${icon("search")}

                <input type="search"
                    id="shareContactSearch"
                    placeholder="Search conversations..."
                    autocomplete="off">
            </div>

            <div class="share-contact-heading">
                Send to your community
            </div>

            <div class="share-contacts" id="shareContacts">
                <div class="share-loading">
                    Loading conversations...
                </div>
            </div>

            <div class="share-divider"></div>

            <div class="share-external-actions">
                <button type="button"
                    class="share-external-btn"
                    data-share-action="whatsapp">
                    <span class="share-external-icon whatsapp">
                        <span class="share-whatsapp-mark">W</span>
                    </span>

                    <span>WhatsApp</span>
                </button>

                <button type="button"
                    class="share-external-btn"
                    data-share-action="copy">
                    <span class="share-external-icon">
                        ${icon("copy")}
                    </span>

                    <span>Copy link</span>
                </button>

                <button type="button"
                    class="share-external-btn"
                    data-share-action="download">
                    <span class="share-external-icon">
                        ${icon("download")}
                    </span>

                    <span>Download</span>
                </button>
            </div>
        </div>
    `;

    document.body.appendChild(panel);

    panel.addEventListener("click", event => {
        if (
            event.target === panel ||
            event.target.closest(".share-close-btn")
        ) {
            closeSharePanel();
            return;
        }

        const externalButton =
            event.target.closest("[data-share-action]");

        if (externalButton) {
            handleExternalShare(
                externalButton.dataset.shareAction
            );

            return;
        }

        const contactButton =
            event.target.closest("[data-contact-uid]");

        if (contactButton) {
            shareToConversation(
                contactButton.dataset.contactUid,
                contactButton.dataset.conversationId
            );
        }
    });

    panel.querySelector("#shareContactSearch")
        ?.addEventListener("input", event => {
            filterShareContacts(event.target.value);
        });

    return panel;
}


/* ============================================================
   34. SHARE PANEL STYLES
============================================================ */

function injectShareStyles() {
    if (document.getElementById("iqranixShareStyles")) {
        return;
    }

    const style = document.createElement("style");

    style.id = "iqranixShareStyles";

    style.textContent = `
        #iqranixSharePanel {
            z-index: 9999;
        }

        #iqranixSharePanel .share-sheet-content {
            padding: 20px;
            background: linear-gradient(155deg, #102B59, #07172F);
            border: 1px solid rgba(232,204,145,.35);
            border-radius: 24px 24px 16px 16px;
            color: #fff;
        }

        #iqranixSharePanel .share-panel-handle {
            width: 38px;
            height: 4px;
            margin: 0 auto 18px;
            border-radius: 20px;
            background: rgba(232,204,145,.6);
        }

        #iqranixSharePanel .share-panel-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            margin-bottom: 18px;
        }

        #iqranixSharePanel .share-panel-header h3 {
            margin: 0;
            color: #F7E8C4;
            font-family: "Playfair Display", serif;
            font-size: 20px;
        }

        #iqranixSharePanel .share-close-btn {
            width: 36px;
            height: 36px;
            display: grid;
            place-items: center;
            border: 1px solid rgba(232,204,145,.35);
            border-radius: 50%;
            background: rgba(255,255,255,.06);
            color: #E8CC91;
            cursor: pointer;
        }

        #iqranixSharePanel .share-contact-search {
            display: flex;
            align-items: center;
            gap: 10px;
            padding: 12px 14px;
            border: 1px solid rgba(232,204,145,.24);
            border-radius: 13px;
            background: rgba(255,255,255,.06);
            color: #E8CC91;
        }

        #iqranixSharePanel .share-contact-search input {
            width: 100%;
            min-width: 0;
            border: 0;
            outline: 0;
            background: transparent;
            color: #fff;
            font: inherit;
            font-size: 13px;
        }

        #iqranixSharePanel .share-contact-search input::placeholder {
            color: rgba(255,255,255,.55);
        }

        #iqranixSharePanel .share-contact-heading {
            margin: 20px 0 12px;
            color: #E8CC91;
            font-size: 12px;
            font-weight: 700;
        }

        #iqranixSharePanel .share-contacts {
            display: flex;
            flex-direction: column;
            gap: 4px;
            max-height: 230px;
            overflow-y: auto;
        }

        #iqranixSharePanel .share-contact-item {
            display: flex;
            align-items: center;
            gap: 11px;
            width: 100%;
            padding: 9px;
            border: 0;
            border-radius: 12px;
            background: transparent;
            color: #fff;
            text-align: left;
            cursor: pointer;
        }

        #iqranixSharePanel .share-contact-item:hover {
            background: rgba(232,204,145,.09);
        }

        #iqranixSharePanel .share-contact-item img {
            width: 40px;
            height: 40px;
            flex-shrink: 0;
            border: 1px solid rgba(232,204,145,.65);
            border-radius: 50%;
            object-fit: cover;
        }

        #iqranixSharePanel .share-contact-name {
            display: block;
            overflow: hidden;
            color: #fff;
            font-size: 13px;
            font-weight: 600;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        #iqranixSharePanel .share-contact-username {
            display: block;
            margin-top: 3px;
            color: rgba(255,255,255,.58);
            font-size: 11px;
        }

        #iqranixSharePanel .share-contact-send {
            margin-left: auto;
            color: #E8CC91;
        }

        #iqranixSharePanel .share-loading,
        #iqranixSharePanel .share-empty {
            padding: 22px 8px;
            color: rgba(255,255,255,.65);
            font-size: 12px;
            text-align: center;
        }

        #iqranixSharePanel .share-divider {
            height: 1px;
            margin: 17px 0;
            background: rgba(232,204,145,.2);
        }

        #iqranixSharePanel .share-external-actions {
            display: flex;
            align-items: flex-start;
            justify-content: space-between;
            gap: 10px;
        }

        #iqranixSharePanel .share-external-btn {
            display: flex;
            flex: 1;
            flex-direction: column;
            align-items: center;
            gap: 8px;
            padding: 7px 2px;
            border: 0;
            background: transparent;
            color: #fff;
            font-size: 11px;
            cursor: pointer;
        }

        #iqranixSharePanel .share-external-icon {
            width: 45px;
            height: 45px;
            display: flex;
            align-items: center;
            justify-content: center;
            border: 1px solid rgba(232,204,145,.42);
            border-radius: 50%;
            background: rgba(255,255,255,.06);
            color: #E8CC91;
        }

        #iqranixSharePanel .share-whatsapp-mark {
            font-size: 18px;
            font-weight: 800;
        }
    `;

    document.head.appendChild(style);
}


/* ============================================================
   35. OPEN SHARE PANEL
============================================================ */

async function openSharePanel(reel) {
    currentShareReel = reel;

    currentShareLink = getReelShareURL(reel);

    injectShareStyles();

    const panel = createSharePanel();

    panel.classList.add("show");

    document.body.style.overflow = "hidden";

    await loadShareContacts();
}


function closeSharePanel() {
    const panel =
        document.getElementById("iqranixSharePanel");

    if (panel) {
        panel.classList.remove("show");
    }

    document.body.style.overflow = "";
}


/* ============================================================
   36. LOAD EXISTING CONVERSATIONS
============================================================ */

async function loadShareContacts() {
    const container =
        document.getElementById("shareContacts");

    if (!container || !currentUser) return;

    container.innerHTML = `
        <div class="share-loading">
            Loading conversations...
        </div>
    `;

    try {
        const conversationsQuery = query(
            collection(db, "conversations"),
            where(
                "participants",
                "array-contains",
                currentUser.uid
            ),
            limit(50)
        );

        const snapshot = await getDocs(conversationsQuery);

        const contacts = [];

        snapshot.forEach(conversationSnapshot => {
            const data = conversationSnapshot.data();

            const participants = data.participants || [];

            const otherUid = participants.find(uid =>
                uid !== currentUser.uid
            );

            if (!otherUid) return;

            const index = participants.indexOf(otherUid);

            const names = data.participantNames || [];
            const usernames = data.participantUsernames || [];
            const photos = data.participantPhotos || [];

            contacts.push({
                uid: otherUid,

                conversationId: conversationSnapshot.id,

                name: names[index] || "IQRANIX Member",

                username: usernames[index] || "",

                photo: photos[index] || ""
            });
        });

        renderShareContacts(contacts);

    } catch (error) {
        console.error(
            "Unable to load share contacts:",
            error
        );

        container.innerHTML = `
            <div class="share-empty">
                Unable to load your conversations.
            </div>
        `;
    }
}


/* ============================================================
   37. RENDER SHARE CONTACTS
============================================================ */

function renderShareContacts(contacts) {
    const container =
        document.getElementById("shareContacts");

    if (!container) return;

    if (!contacts.length) {
        container.innerHTML = `
            <div class="share-empty">
                No conversations available yet.
            </div>
        `;

        return;
    }

    container.innerHTML = "";

    contacts.forEach(contact => {
        const button = document.createElement("button");

        button.type = "button";

        button.className = "share-contact-item";

        button.dataset.contactUid = contact.uid;

        button.dataset.conversationId =
            contact.conversationId;

        const avatar =
            contact.photo || createAvatar(contact.name);

        button.innerHTML = `
            <img src="${escapeHTML(avatar)}"
                alt=""
                loading="lazy"
                decoding="async">

            <span>
                <span
                    class="share-contact-name"
                    data-iqranix-user-uid="${escapeHTML(contact.uid || "")}">
                    ${escapeHTML(contact.name)}
                </span>

                <span class="share-contact-username">
                    ${
                        contact.username
                            ? "@" + escapeHTML(contact.username)
                            : "IQRANIX member"
                    }
                </span>
            </span>

            <span class="share-contact-send">
                ${icon("send")}
            </span>
        `;

        container.appendChild(button);
    });
}


/* ============================================================
   38. FILTER SHARE CONTACTS
============================================================ */

function filterShareContacts(searchValue) {
    const search = String(searchValue || "")
        .trim()
        .toLowerCase();

    const items = document.querySelectorAll(
        "#shareContacts .share-contact-item"
    );

    items.forEach(item => {
        const name =
            item.querySelector(".share-contact-name")
                ?.textContent.toLowerCase() || "";

        const username =
            item.querySelector(".share-contact-username")
                ?.textContent.toLowerCase() || "";

        item.style.display =
            name.includes(search) ||
            username.includes(search)
                ? "flex"
                : "none";
    });
}


/* ============================================================
   39. SHARE REEL TO EXISTING CONVERSATION
============================================================ */

async function shareToConversation(uid, conversationId) {
    if (!currentUser || !currentShareReel) return;

    if (!uid || !conversationId) return;

    const reelLink = currentShareLink;

    const reelCaption =
        currentShareReel.caption ||
        "Watch this Reel on IQRANIX.";

    const messageText =
        `${reelCaption}\n\n${reelLink}`;

    try {
        const messagesRef = collection(
            db,
            "conversations",
            conversationId,
            "messages"
        );

        await addDoc(messagesRef, {
            senderId: currentUser.uid,
            receiverId: uid,
            text: messageText,
            type: "text",
            createdAt: serverTimestamp()
        });

        await updateDoc(
            doc(db, "conversations", conversationId),
            {
                lastMessage: messageText,
                lastMessageAt: serverTimestamp()
            }
        );

        closeSharePanel();

        showToast("Reel shared with your community.");

    } catch (error) {
        console.error("Reel sharing error:", error);

        showToast(
            "Unable to share this Reel. Please try again."
        );
    }
}


/* ============================================================
   40. EXTERNAL SHARE ACTIONS
============================================================ */

async function handleExternalShare(action) {
    if (!currentShareReel) return;

    const link = currentShareLink;

    const caption =
        currentShareReel.caption ||
        "Watch this Reel on IQRANIX.";

    switch (action) {
        case "whatsapp": {
            const whatsappURL =
                "https://wa.me/?text=" +
                encodeURIComponent(`${caption}\n${link}`);

            window.open(
                whatsappURL,
                "_blank",
                "noopener,noreferrer"
            );

            break;
        }

        case "copy":
            await copyReelLink(currentShareReel);
            break;

        case "download":
            downloadReel(currentShareReel);
            break;
    }
}


/* ============================================================
   41. COPY FALLBACK
============================================================ */

function fallbackCopy(text) {
    const textarea = document.createElement("textarea");

    textarea.value = text;

    textarea.style.position = "fixed";
    textarea.style.opacity = "0";

    document.body.appendChild(textarea);

    textarea.select();

    try {
        const copied = document.execCommand("copy");

        showToast(
            copied
                ? "Reel link copied."
                : "Unable to copy link."
        );

    } catch (error) {
        showToast("Unable to copy link.");
    }

    textarea.remove();
}


/* ============================================================
   42. DOWNLOAD REEL
============================================================ */

async function downloadReel(reel) {
    const url = getVideoURL(reel);

    if (!url) {
        showToast("Video unavailable for download.");
        return;
    }

    try {
        const response = await fetch(url);

        if (!response.ok) {
            throw new Error("Video download failed.");
        }

        const blob = await response.blob();

        const objectURL = URL.createObjectURL(blob);

        const anchor = document.createElement("a");

        anchor.href = objectURL;

        anchor.download =
            `iqranix-reel-${getReelId(reel) || "video"}.mp4`;

        document.body.appendChild(anchor);

        anchor.click();

        anchor.remove();

        setTimeout(() => {
            URL.revokeObjectURL(objectURL);
        }, 1500);

        showToast("Your Reel download has started.");

    } catch (error) {
        console.error("Reel download error:", error);

        showToast(
            "Direct download is unavailable for this video."
        );
    }
}


/* ============================================================
   43. UPLOAD DIALOG STYLES
============================================================ */

function injectUploadDialogStyles() {
    if (
        document.getElementById("iqranixUploadDialogStyles")
    ) {
        return;
    }

    const style = document.createElement("style");

    style.id = "iqranixUploadDialogStyles";

    style.textContent = `
        #iqranixUploadOverlay {
            position: fixed;
            inset: 0;
            z-index: 10020;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 20px;
            background: rgba(3, 10, 24, .78);
            backdrop-filter: blur(12px);
            -webkit-backdrop-filter: blur(12px);
            opacity: 0;
            visibility: hidden;
            transition:
                opacity .25s ease,
                visibility .25s ease;
        }

        #iqranixUploadOverlay.show {
            opacity: 1;
            visibility: visible;
        }

        #iqranixUploadDialog {
            position: relative;
            width: min(100%, 430px);
            padding: 26px 22px 22px;
            overflow: hidden;
            border: 1px solid rgba(232,204,145,.48);
            border-radius: 25px;
            background:
                radial-gradient(
                    circle at 100% 0%,
                    rgba(56,91,145,.32),
                    transparent 42%
                ),
                linear-gradient(150deg,#142F5B,#07172F 75%);
            box-shadow:
                0 25px 80px rgba(0,0,0,.45),
                inset 0 1px 0 rgba(255,255,255,.08);
            color: #fff;
            transform: translateY(18px) scale(.97);
            transition: transform .25s ease;
        }

        #iqranixUploadOverlay.show #iqranixUploadDialog {
            transform: translateY(0) scale(1);
        }

        #iqranixUploadDialog .upload-dialog-top {
            display: flex;
            align-items: center;
            justify-content: space-between;
            margin-bottom: 20px;
        }

        #iqranixUploadDialog .upload-brand {
            display: flex;
            align-items: center;
            gap: 10px;
            color: #F7E8C4;
            font-size: 11px;
            font-weight: 800;
            letter-spacing: 2px;
        }

        #iqranixUploadDialog .upload-brand-mark {
            display: flex;
            align-items: center;
            justify-content: center;
            width: 34px;
            height: 34px;
            border: 1px solid rgba(232,204,145,.55);
            border-radius: 11px;
            background: rgba(232,204,145,.09);
            color: #E8CC91;
        }

        #iqranixUploadDialog .upload-dialog-close {
            display: flex;
            align-items: center;
            justify-content: center;
            width: 34px;
            height: 34px;
            border: 1px solid rgba(255,255,255,.14);
            border-radius: 50%;
            background: rgba(255,255,255,.06);
            color: rgba(255,255,255,.8);
            cursor: pointer;
        }

        #iqranixUploadDialog .upload-dialog-close:disabled {
            opacity: .35;
            cursor: not-allowed;
        }

        #iqranixUploadDialog .upload-heading {
            margin: 0 0 7px;
            color: #F7E8C4;
            font-family: "Playfair Display", Georgia, serif;
            font-size: 25px;
            font-weight: 600;
            line-height: 1.25;
        }

        #iqranixUploadDialog .upload-description {
            margin: 0 0 20px;
            color: rgba(255,255,255,.68);
            font-size: 13px;
            line-height: 1.6;
        }

        #iqranixUploadDialog .upload-file-card {
            display: flex;
            align-items: center;
            gap: 12px;
            min-width: 0;
            margin-bottom: 19px;
            padding: 13px;
            border: 1px solid rgba(232,204,145,.24);
            border-radius: 15px;
            background: rgba(255,255,255,.055);
        }

        #iqranixUploadDialog .upload-file-icon {
            display: flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
            width: 43px;
            height: 43px;
            border-radius: 12px;
            background: rgba(232,204,145,.12);
            color: #E8CC91;
        }

        #iqranixUploadDialog .upload-file-details {
            min-width: 0;
            flex: 1;
        }

        #iqranixUploadDialog .upload-file-name {
            display: block;
            overflow: hidden;
            color: #fff;
            font-size: 12px;
            font-weight: 700;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        #iqranixUploadDialog .upload-file-meta {
            display: block;
            margin-top: 5px;
            color: rgba(255,255,255,.55);
            font-size: 11px;
        }

        #iqranixUploadDialog .upload-label {
            display: block;
            margin-bottom: 9px;
            color: #F7E8C4;
            font-size: 12px;
            font-weight: 700;
        }

        #iqranixUploadDialog textarea {
            display: block;
            width: 100%;
            min-height: 112px;
            max-height: 180px;
            resize: vertical;
            box-sizing: border-box;
            padding: 14px;
            border: 1px solid rgba(232,204,145,.35);
            border-radius: 14px;
            outline: none;
            background: rgba(3,13,31,.48);
            color: #fff;
            font: inherit;
            font-size: 13px;
            line-height: 1.6;
        }

        #iqranixUploadDialog textarea:focus {
            border-color: #E8CC91;
            box-shadow: 0 0 0 3px rgba(232,204,145,.10);
        }

        #iqranixUploadDialog textarea::placeholder {
            color: rgba(255,255,255,.42);
        }

        #iqranixUploadDialog .upload-caption-footer {
            display: flex;
            justify-content: space-between;
            gap: 10px;
            margin-top: 8px;
            color: rgba(255,255,255,.48);
            font-size: 10px;
        }

        #iqranixUploadDialog .upload-guideline {
            display: flex;
            align-items: flex-start;
            gap: 9px;
            margin: 17px 0 20px;
            padding: 11px 12px;
            border: 1px solid rgba(232,204,145,.15);
            border-radius: 12px;
            background: rgba(232,204,145,.055);
            color: rgba(255,255,255,.68);
            font-size: 11px;
            line-height: 1.5;
        }

        #iqranixUploadDialog .upload-guideline .iqranix-icon {
            margin-top: 1px;
            color: #E8CC91;
        }

        #iqranixUploadDialog .upload-dialog-actions {
            display: flex;
            gap: 10px;
        }

        #iqranixUploadDialog .upload-cancel-btn,
        #iqranixUploadDialog .upload-continue-btn {
            min-height: 47px;
            border-radius: 13px;
            font: inherit;
            font-size: 12px;
            font-weight: 800;
            cursor: pointer;
        }

        #iqranixUploadDialog .upload-cancel-btn {
            flex: .85;
            border: 1px solid rgba(255,255,255,.17);
            background: rgba(255,255,255,.055);
            color: rgba(255,255,255,.82);
        }

        #iqranixUploadDialog .upload-continue-btn {
            flex: 1.4;
            border: 1px solid #F0D9A9;
            background: linear-gradient(135deg,#F2DDAF,#D5B675);
            color: #102443;
            box-shadow: 0 7px 20px rgba(0,0,0,.18);
        }

        #iqranixUploadDialog button:disabled {
            opacity: .55;
            cursor: not-allowed;
        }

        @media (max-width: 420px) {
            #iqranixUploadOverlay {
                padding: 14px;
            }

            #iqranixUploadDialog {
                padding: 22px 18px 18px;
                border-radius: 22px;
            }

            #iqranixUploadDialog .upload-heading {
                font-size: 23px;
            }
        }

        @media (prefers-reduced-motion: reduce) {
            #iqranixUploadOverlay,
            #iqranixUploadDialog {
                transition: none;
            }
        }
    `;

    document.head.appendChild(style);
}


/* ============================================================
   44. CREATE CUSTOM UPLOAD DIALOG
============================================================ */

function createUploadDialog() {
    let overlay =
        document.getElementById("iqranixUploadOverlay");

    if (overlay) return overlay;

    injectUploadDialogStyles();

    overlay = document.createElement("div");

    overlay.id = "iqranixUploadOverlay";

    overlay.innerHTML = `
        <section id="iqranixUploadDialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="iqranixUploadHeading">

            <div class="upload-dialog-top">
                <div class="upload-brand">
                    <span class="upload-brand-mark">
                        ${icon("film")}
                    </span>

                    <span>IQRANIX REELS</span>
                </div>

                <button type="button"
                    class="upload-dialog-close"
                    data-upload-cancel
                    aria-label="Close upload dialog">
                    ${icon("close")}
                </button>
            </div>

            <h2 class="upload-heading"
                id="iqranixUploadHeading">
                Share your moment.
            </h2>

            <p class="upload-description">
                Add a caption to your video and share it
                with the IQRANIX community.
            </p>

            <div class="upload-file-card">
                <span class="upload-file-icon">
                    ${icon("film")}
                </span>

                <span class="upload-file-details">
                    <span class="upload-file-name"
                        id="iqranixUploadFileName">
                        Selected video
                    </span>

                    <span class="upload-file-meta"
                        id="iqranixUploadFileMeta">
                        Ready to prepare
                    </span>
                </span>
            </div>

            <label class="upload-label"
                for="iqranixUploadCaption">
                Caption
            </label>

            <textarea
                id="iqranixUploadCaption"
                maxlength="${MAX_CAPTION_LENGTH}"
                placeholder="Write something meaningful..."
                autocomplete="off"></textarea>

            <div class="upload-caption-footer">
                <span>Make your caption count.</span>

                <span>
                    <b id="iqranixCaptionCount">0</b>
                    / ${MAX_CAPTION_LENGTH}
                </span>
            </div>

            <div class="upload-guideline">
                ${icon("info")}

                <span>
                    Videos must be 180 seconds or shorter
                    and no larger than 50 MB.
                </span>
            </div>

            <div class="upload-dialog-actions">
                <button type="button"
                    class="upload-cancel-btn"
                    data-upload-cancel>
                    Cancel
                </button>

                <button type="button"
                    class="upload-continue-btn"
                    id="iqranixUploadContinue">
                    Continue Upload
                    ${icon("arrow")}
                </button>
            </div>
        </section>
    `;

    document.body.appendChild(overlay);

    const captionInput =
        overlay.querySelector("#iqranixUploadCaption");

    const counter =
        overlay.querySelector("#iqranixCaptionCount");

    captionInput.addEventListener("input", () => {
        counter.textContent = String(
            captionInput.value.length
        );
    });

    overlay.addEventListener("click", event => {
        if (
            event.target === overlay ||
            event.target.closest("[data-upload-cancel]")
        ) {
            closeUploadDialog();
        }
    });

    overlay.querySelector("#iqranixUploadContinue")
        .addEventListener("click", confirmUploadDialog);

    document.addEventListener(
        "keydown",
        handleUploadDialogKeydown
    );

    return overlay;
}


/* ============================================================
   45. OPEN AND CLOSE UPLOAD DIALOG
============================================================ */

function openUploadDialog(file) {
    selectedUploadFile = file;

    const overlay = createUploadDialog();

    const fileName =
        overlay.querySelector("#iqranixUploadFileName");

    const fileMeta =
        overlay.querySelector("#iqranixUploadFileMeta");

    const caption =
        overlay.querySelector("#iqranixUploadCaption");

    const counter =
        overlay.querySelector("#iqranixCaptionCount");

    fileName.textContent = file.name;

    fileMeta.textContent =
        `${(file.size / (1024 * 1024)).toFixed(1)} MB · Video selected`;

    caption.value = "";

    counter.textContent = "0";

    overlay.classList.add("show");

    document.body.style.overflow = "hidden";

    setTimeout(() => {
        caption.focus();
    }, 180);
}


function closeUploadDialog() {
    const overlay =
        document.getElementById("iqranixUploadOverlay");

    if (!overlay || reelUploadBusy) return;

    overlay.classList.remove("show");

    document.body.style.overflow = "";

    selectedUploadFile = null;
}


function handleUploadDialogKeydown(event) {
    const overlay =
        document.getElementById("iqranixUploadOverlay");

    if (!overlay?.classList.contains("show")) return;

    if (event.key === "Escape" && !reelUploadBusy) {
        closeUploadDialog();
    }
}


/* ============================================================
   46. CONFIRM CUSTOM UPLOAD DIALOG
============================================================ */

async function confirmUploadDialog() {
    if (!selectedUploadFile || reelUploadBusy) return;

    const overlay =
        document.getElementById("iqranixUploadOverlay");

    const captionInput =
        overlay.querySelector("#iqranixUploadCaption");

    const continueButton =
        overlay.querySelector("#iqranixUploadContinue");

    const caption = captionInput.value
        .trim()
        .slice(0, MAX_CAPTION_LENGTH);

    const file = selectedUploadFile;

    continueButton.disabled = true;

    continueButton.textContent = "Preparing...";

    overlay.querySelectorAll("[data-upload-cancel]")
        .forEach(button => {
            button.disabled = true;
        });

    overlay.classList.remove("show");

    document.body.style.overflow = "";

    selectedUploadFile = null;

    try {
        await uploadNewReel(file, caption);

    } finally {
        continueButton.disabled = false;

        continueButton.innerHTML =
            `Continue Upload ${icon("arrow")}`;

        overlay.querySelectorAll("[data-upload-cancel]")
            .forEach(button => {
                button.disabled = false;
            });
    }
}


/* ============================================================
   47. FILE INPUT
============================================================ */

function createReelUploadInput() {
    if (reelUploadInput) {
        return reelUploadInput;
    }

    reelUploadInput = document.createElement("input");

    reelUploadInput.type = "file";

    reelUploadInput.accept =
        "video/mp4,video/webm,video/quicktime";

    reelUploadInput.hidden = true;

    document.body.appendChild(reelUploadInput);

    reelUploadInput.addEventListener("change", () => {
        const file = reelUploadInput.files?.[0];

        reelUploadInput.value = "";

        if (!file) return;

        if (!currentUser) {
            showToast("Please sign in before uploading.");
            return;
        }

        if (file.size > MAX_UPLOAD_BYTES) {
            showToast("Your video must be 50 MB or smaller.");
            return;
        }

        if (file.size === 0) {
            showToast("This video file is empty.");
            return;
        }

        const allowedTypes = [
            "video/mp4",
            "video/webm",
            "video/quicktime"
        ];

        const extension = String(file.name || "")
            .split(".")
            .pop()
            .toLowerCase();

        const inferredType = ({
            mp4: "video/mp4",
            m4v: "video/mp4",
            webm: "video/webm",
            mov: "video/quicktime"
        })[extension] || "";

        // Some Android document providers leave File.type empty.
        // Re-wrap only when the extension maps to a Worker-approved type.
        let uploadFile = file;

        if (!allowedTypes.includes(file.type)) {
            if (!file.type && inferredType) {
                try {
                    uploadFile = new File(
                        [file],
                        file.name || `iqranix-video.${extension}`,
                        { type: inferredType, lastModified: file.lastModified || Date.now() }
                    );
                } catch (error) {
                    showToast("Choose an MP4, WebM or MOV video.");
                    return;
                }
            } else {
                showToast("Choose an MP4, WebM or MOV video.");
                return;
            }
        }

        openUploadDialog(uploadFile);
    });

    return reelUploadInput;
}


/* ============================================================
   48. IMPROVED VIDEO DURATION DETECTION
   Android / Chrome / WebView / Safari

   Improvements:
   - Multiple metadata events are checked.
   - Temporary NaN / Infinity values are ignored.
   - Retry uses requestAnimationFrame when available.
   - Falls back to setTimeout when unavailable.
   - Existing 180-second limit remains enforced later.
============================================================ */

function getVideoDuration(file) {
    return new Promise((resolve, reject) => {
        if (!(file instanceof Blob) || file.size <= 0) {
            reject(new Error("The selected video file is empty or unavailable."));
            return;
        }

        const video = document.createElement("video");

        let objectURL = null;
        let completed = false;
        let timeoutId = null;
        let pollId = null;
        let errorSeen = false;

        // Android Chrome and some embedded browsers are more reliable
        // when the metadata element is attached to the document.
        video.muted = true;
        video.defaultMuted = true;
        video.preload = "auto";
        video.playsInline = true;
        video.setAttribute("playsinline", "");
        video.setAttribute("webkit-playsinline", "");
        video.setAttribute("aria-hidden", "true");
        video.tabIndex = -1;

        Object.assign(video.style, {
            position: "fixed",
            width: "2px",
            height: "2px",
            left: "-10000px",
            top: "0",
            opacity: "0",
            pointerEvents: "none"
        });

        function cleanup() {
            if (timeoutId !== null) {
                clearTimeout(timeoutId);
                timeoutId = null;
            }

            if (pollId !== null) {
                clearInterval(pollId);
                pollId = null;
            }

            [
                "loadedmetadata",
                "durationchange",
                "loadeddata",
                "canplay",
                "canplaythrough",
                "error",
                "abort",
                "emptied"
            ].forEach(type => {
                video.removeEventListener(type, inspectDuration);
                video.removeEventListener(type, handleMediaError);
            });

            try {
                video.pause();
                video.removeAttribute("src");
                video.srcObject = null;
                video.load();
            } catch (error) {
                // Cleanup is best-effort across mobile browsers.
            }

            if (objectURL) {
                try {
                    URL.revokeObjectURL(objectURL);
                } catch (error) {
                    // Ignore URL cleanup failures.
                }
                objectURL = null;
            }

            video.remove();
        }

        function finish(callback, value) {
            if (completed) return;
            completed = true;
            cleanup();
            callback(value);
        }

        function inspectDuration() {
            if (completed) return;

            const duration = Number(video.duration);

            if (
                Number.isFinite(duration) &&
                duration > 0 &&
                duration !== Infinity
            ) {
                finish(resolve, duration);
            }
        }

        function handleMediaError() {
            if (completed) return;

            errorSeen = true;

            const mediaError = video.error;

            console.warn(
                "IQRANIX video metadata error:",
                mediaError?.code || "unknown",
                mediaError?.message || "No browser error message"
            );

            // Do not reject immediately: some Android providers emit an
            // early media error while the file URL is still resolving.
            // The polling/timeout path below gets the final say.
            inspectDuration();
        }

        [
            "loadedmetadata",
            "durationchange",
            "loadeddata",
            "canplay",
            "canplaythrough"
        ].forEach(type => {
            video.addEventListener(type, inspectDuration);
        });

        ["error", "abort", "emptied"].forEach(type => {
            video.addEventListener(type, handleMediaError);
        });

        document.body.appendChild(video);

        timeoutId = setTimeout(() => {
            inspectDuration();

            if (!completed) {
                const message = errorSeen
                    ? "Your phone could not read this video's information. Try opening the original video in your Gallery and exporting it as a standard MP4, then select the exported copy."
                    : "Your phone took too long to read this video's information. Please try again with a standard MP4 video.";

                finish(reject, new Error(message));
            }
        }, Math.max(VIDEO_METADATA_TIMEOUT, 30000));

        // Polling supplements media events because some Android file
        // providers do not reliably dispatch loadedmetadata.
        pollId = setInterval(inspectDuration, 200);

        try {
            objectURL = URL.createObjectURL(file);
            video.src = objectURL;
            video.load();

            // A second load request can help browsers that initially
            // report HAVE_NOTHING for a local content-provider URI.
            setTimeout(() => {
                if (completed) return;
                inspectDuration();

                if (
                    video.readyState === 0 &&
                    video.networkState !== HTMLMediaElement.NETWORK_NO_SOURCE
                ) {
                    try {
                        video.load();
                    } catch (error) {
                        // The main timeout will report a readable error.
                    }
                }
            }, 700);

        } catch (error) {
            finish(
                reject,
                new Error(
                    "Your phone could not open this video file. Please choose another video."
                )
            );
        }
    });
}

/* ============================================================
   49. LAMHAAT UPLOAD BUTTON

   Cinematic upload button:
   - Rounded rectangular frame
   - Champagne-gold play triangle
   - LAMHAAT title
   - Create a moment subtitle
============================================================ */

function injectLamhaatStyles() {
    if (document.getElementById("iqranixLamhaatStyles")) {
        return;
    }

    const style = document.createElement("style");

    style.id = "iqranixLamhaatStyles";

    style.textContent = `
        #addReelBtn.iqranix-lamhaat {
            position: relative;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 11px;
            min-width: 150px;
            min-height: 54px;
            padding: 8px 15px;
            overflow: hidden;
            border: 1px solid rgba(232,204,145,.72);
            border-radius: 15px;
            background:
                radial-gradient(
                    circle at 0% 0%,
                    rgba(232,204,145,.16),
                    transparent 55%
                ),
                linear-gradient(135deg,#173765,#07172F);
            color: #F7E8C4;
            box-shadow:
                0 7px 20px rgba(0,0,0,.18),
                inset 0 1px 0 rgba(255,255,255,.09);
            cursor: pointer;
            transition:
                transform .2s ease,
                border-color .2s ease,
                box-shadow .2s ease;
            -webkit-tap-highlight-color: transparent;
        }

        #addReelBtn.iqranix-lamhaat::before {
            content: "";
            position: absolute;
            inset: 4px;
            border: 1px solid rgba(232,204,145,.15);
            border-radius: 11px;
            pointer-events: none;
        }

        #addReelBtn.iqranix-lamhaat:active {
            transform: scale(.97);
        }

        #addReelBtn.iqranix-lamhaat:focus-visible {
            outline: 2px solid #F2DDAF;
            outline-offset: 3px;
        }

        #addReelBtn.iqranix-lamhaat:disabled {
            opacity: .65;
            cursor: wait;
            transform: none;
        }

        #addReelBtn .lamhaat-play-frame {
            position: relative;
            z-index: 1;
            display: flex;
            align-items: center;
            justify-content: center;
            width: 35px;
            height: 35px;
            flex: 0 0 35px;
            border: 1px solid rgba(240,217,169,.88);
            border-radius: 11px;
            background: linear-gradient(
                145deg,
                rgba(242,221,175,.22),
                rgba(213,182,117,.08)
            );
            box-shadow:
                inset 0 1px 0 rgba(255,255,255,.2),
                0 3px 10px rgba(0,0,0,.18);
        }

        #addReelBtn .lamhaat-play-triangle {
            width: 0;
            height: 0;
            margin-left: 3px;
            border-top: 7px solid transparent;
            border-bottom: 7px solid transparent;
            border-left: 11px solid #F2DDAF;
            filter: drop-shadow(0 1px 3px rgba(0,0,0,.35));
        }

        #addReelBtn .lamhaat-copy {
            position: relative;
            z-index: 1;
            display: flex;
            flex-direction: column;
            align-items: flex-start;
            gap: 3px;
            min-width: 0;
            text-align: left;
        }

        #addReelBtn .lamhaat-title {
            color: #F7E8C4;
            font-family: "DM Sans", Arial, sans-serif;
            font-size: 11px;
            font-weight: 900;
            letter-spacing: 2px;
            line-height: 1.1;
        }

        #addReelBtn .lamhaat-subtitle {
            color: rgba(255,255,255,.7);
            font-family: "DM Sans", Arial, sans-serif;
            font-size: 9px;
            font-weight: 500;
            letter-spacing: .25px;
            line-height: 1.2;
            white-space: nowrap;
        }

        #addReelBtn.iqranix-lamhaat:hover:not(:disabled) {
            border-color: #F2DDAF;
            box-shadow:
                0 9px 25px rgba(0,0,0,.24),
                0 0 0 3px rgba(232,204,145,.08),
                inset 0 1px 0 rgba(255,255,255,.12);
        }

        #addReelBtn.iqranix-lamhaat.is-uploading {
            min-width: 150px;
        }

        #addReelBtn.iqranix-lamhaat.is-uploading
        .lamhaat-play-triangle {
            width: 15px;
            height: 15px;
            margin: 0;
            border: 2px solid rgba(242,221,175,.35);
            border-top-color: #F2DDAF;
            border-radius: 50%;
            animation: lamhaatSpin .8s linear infinite;
        }

        @keyframes lamhaatSpin {
            to { transform: rotate(360deg); }
        }

        @media (max-width: 380px) {
            #addReelBtn.iqranix-lamhaat {
                min-width: 132px;
                min-height: 49px;
                gap: 8px;
                padding: 7px 10px;
            }

            #addReelBtn .lamhaat-play-frame {
                width: 31px;
                height: 31px;
                flex-basis: 31px;
            }

            #addReelBtn .lamhaat-title {
                font-size: 10px;
                letter-spacing: 1.7px;
            }

            #addReelBtn .lamhaat-subtitle {
                font-size: 8px;
            }
        }

        @media (prefers-reduced-motion: reduce) {
            #addReelBtn.iqranix-lamhaat {
                transition: none;
            }

            #addReelBtn .lamhaat-play-triangle {
                animation: none !important;
            }
        }
    `;

    document.head.appendChild(style);
}


function setLamhaatButton() {
    if (!addReelBtn) return;

    injectLamhaatStyles();

    addReelBtn.classList.add("iqranix-lamhaat");

    addReelBtn.setAttribute(
        "aria-label",
        "Create a moment"
    );

    addReelBtn.innerHTML = `
        <span class="lamhaat-play-frame"
            aria-hidden="true">
            <span class="lamhaat-play-triangle"></span>
        </span>

        <span class="lamhaat-copy">
            <span class="lamhaat-title">
                LAMHAAT
            </span>

            <span class="lamhaat-subtitle">
                Create a moment
            </span>
        </span>
    `;
}


function setUploadButtonState(isUploading) {
    if (!addReelBtn) return;

    if (isUploading) {
        addReelBtn.disabled = true;

        addReelBtn.classList.add("is-uploading");

        addReelBtn.setAttribute("aria-busy", "true");

        addReelBtn.innerHTML = `
            <span class="lamhaat-play-frame"
                aria-hidden="true">
                <span class="lamhaat-play-triangle"></span>
            </span>

            <span class="lamhaat-copy">
                <span class="lamhaat-title">
                    UPLOADING
                </span>

                <span class="lamhaat-subtitle">
                    Preparing your moment
                </span>
            </span>
        `;

        return;
    }

    addReelBtn.disabled = false;

    addReelBtn.classList.remove("is-uploading");

    addReelBtn.removeAttribute("aria-busy");

    setLamhaatButton();
}


/* ============================================================
   50. UPLOAD REEL TO BUNNY THROUGH WORKER
============================================================ */

async function uploadNewReel(file, caption = "") {
    if (!currentUser) {
        showToast("Please sign in before uploading.");
        return;
    }

    if (reelUploadBusy) return;

    const allowedTypes = [
        "video/mp4",
        "video/webm",
        "video/quicktime"
    ];

    const extension = String(file.name || "")
        .split(".")
        .pop()
        .toLowerCase();

    const inferredType = ({
        mp4: "video/mp4",
        m4v: "video/mp4",
        webm: "video/webm",
        mov: "video/quicktime"
    })[extension] || "";

    /*
     * Android file pickers sometimes report application/octet-stream
     * or an empty MIME type even when the selected file is a valid
     * MP4, WebM or MOV. The Worker validates the MIME type, so
     * normalize it from the filename extension when necessary.
     */
    if (!allowedTypes.includes(file.type)) {
        if (!inferredType) {
            showToast("Choose an MP4, WebM or MOV video.");
            return;
        }

        try {
            file = new File(
                [file],
                file.name || `iqranix-video.${extension}`,
                {
                    type: inferredType,
                    lastModified: file.lastModified || Date.now()
                }
            );
        } catch (error) {
            console.error("Unable to normalize video MIME type:", error);
            showToast("This video format could not be prepared. Choose MP4, WebM or MOV.");
            return;
        }
    }

    if (file.size > MAX_UPLOAD_BYTES) {
        showToast("Your video must be 50 MB or smaller.");
        return;
    }

    if (file.size === 0) {
        showToast("This video file is empty.");
        return;
    }

    let duration;

    try {
        showToast("Checking your video...");

        duration = await getVideoDuration(file);

    } catch (error) {
        console.error("Video duration error:", error);

        showToast(
            error.message || "Unable to read video duration."
        );

        return;
    }

    if (
        !Number.isFinite(duration) ||
        duration <= 0
    ) {
        showToast(
            "Unable to verify this video's duration."
        );

        return;
    }

    if (duration > MAX_VIDEO_DURATION) {
        showToast(
            "Your Reel must be 180 seconds or shorter."
        );

        return;
    }

    const uploadUser = currentUser;

    reelUploadBusy = true;

    setUploadButtonState(true);

    let bunnyUploadSucceeded = false;

    try {
        showToast("Preparing your Reel...");

        const idToken = await uploadUser.getIdToken();

        if (!idToken) {
            throw new Error(
                "Unable to verify your account."
            );
        }

        const profile =
            await getCurrentUserProfile(uploadUser);

        const formData = new FormData();

        formData.append(
            "video",
            file,
            file.name
        );

        formData.append(
            "title",
            caption || "IQRANIX Reel"
        );

        formData.append(
            "duration",
            String(duration)
        );

        showToast("Uploading your video...");

        let response;

        try {
            response = await fetch(
                `${API_BASE}/upload`,
                {
                    method: "POST",
                    mode: "cors",
                    credentials: "omit",
                    cache: "no-store",
                    headers: {
                        Authorization: `Bearer ${idToken}`
                    },
                    /*
                     * Do not set Content-Type here.
                     * The browser must add the multipart boundary
                     * for FormData. The Worker reads request.formData().
                     */
                    body: formData
                }
            );
        } catch (networkError) {
            console.error("Reels Worker network/CORS failure:", networkError);

            throw new Error(
                "The browser could not receive a response from the Reels upload server. " +
                "Check your connection or the Worker request logs, then try again."
            );
        }

        let result;

        try {
            result = await response.json();
        } catch (parseError) {
            console.error("Invalid Reels Worker response:", parseError);

            throw new Error(
                `The upload server returned an unreadable response (${response.status}).`
            );
        }

        if (
            !response.ok ||
            !result.success ||
            !result.videoId
        ) {
            throw new Error(
                result.error ||
                result.message ||
                `Video upload failed (${response.status}).`
            );
        }

        bunnyUploadSucceeded = true;

        if (
            !currentUser ||
            currentUser.uid !== uploadUser.uid
        ) {
            throw new Error(
                "Your account session changed during upload. " +
                "The video reached Bunny, but its Reel record was not saved."
            );
        }

        const reelDocument = {
            uid: uploadUser.uid,

            userId: uploadUser.uid,

            displayName: profile.displayName,

            username: profile.username,

            photoURL: profile.photoURL,

            caption,

            videoId: result.videoId,

            videoUrl:
                result.videoUrl ||
                `https://${BUNNY_CDN_HOSTNAME}/${result.videoId}/play_720p.mp4`,

            iframeUrl:
                result.iframeUrl ||
                `https://iframe.mediadelivery.net/embed/${BUNNY_LIBRARY_ID}/${result.videoId}`,

            libraryId:
                result.libraryId || BUNNY_LIBRARY_ID,

            cdnHostname:
                result.cdnHostname || BUNNY_CDN_HOSTNAME,

            videoDuration: duration,

            videoSize: file.size,

            videoStatus: "processing",

            // New Reels are visible by default.
            feedHidden: false,

            likes: 0,

            commentsCount: 0,

            createdAt: serverTimestamp()
        };

        showToast("Saving your Reel...");

        const savedReel = await addDoc(
            collection(db, REEL_COLLECTION),
            reelDocument
        );

        console.log(
            "IQRANIX Reel saved successfully:",
            savedReel.id
        );

        showToast(
            "Your Reel is now part of IQRANIX."
        );

        await loadReels();

    } catch (error) {
        console.error(
            "IQRANIX Reel upload error:",
            error
        );

        if (bunnyUploadSucceeded) {
            showToast(
                "Video reached Bunny, but its Firestore Reel " +
                "record could not be saved. Please check Firestore."
            );

        } else {
            showToast(
                error.message || "Unable to upload your Reel."
            );
        }

    } finally {
        reelUploadBusy = false;

        setUploadButtonState(false);
    }
}


/* ============================================================
   51. OPEN REEL UPLOAD
============================================================ */

function openReelUpload() {
    if (!currentUser) {
        showToast("Please sign in before uploading.");
        return;
    }

    if (reelUploadBusy) {
        showToast("A Reel is already uploading.");
        return;
    }

    createReelUploadInput().click();
}


/* ============================================================
   52. REQUESTED REEL
============================================================ */

function openRequestedReel() {
    const params =
        new URLSearchParams(window.location.search);

    const requestedId = params.get("reel");

    if (!requestedId) return;

    const card = reelElements.get(requestedId);

    if (!card) return;

    card.scrollIntoView({
        behavior: "instant",
        block: "start"
    });

    loadVideo(card);
}


/* ============================================================
   53. TOP NAVIGATION
============================================================ */

function setupTopNavigation() {
    addReelBtn?.addEventListener(
        "click",
        openReelUpload
    );

    reelsTab?.addEventListener("click", () => {
        reelsTab.classList.add("active");

        friendsTab?.classList.remove("active");

        if (feed) {
            feed.scrollTop = 0;
        }
    });

    friendsTab?.addEventListener("click", () => {
        friendsTab.classList.add("active");

        reelsTab?.classList.remove("active");

        showToast("Friends Reels are coming soon.");
    });

    notificationsBtn?.addEventListener("click", () => {
        showToast(
            "Reels notifications are coming soon."
        );
    });

    backBtn?.addEventListener("click", () => {
        if (window.history.length > 1) {
            window.history.back();

        } else {
            window.location.href = "community.html";
        }
    });
}


/* ============================================================
   54. PAGE VISIBILITY
============================================================ */

document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
        stopAllReelAudio();
        activeReelId = null;

        closeMoreMenu();

        return;
    }

    if (!feed) return;

    const activeCard = [
        ...feed.querySelectorAll(".reel-card")
    ].find(card => {
        const rect = card.getBoundingClientRect();

        return (
            rect.top >= -10 &&
            rect.top < window.innerHeight * 0.5
        );
    });

    if (activeCard) {
        activateReel(activeCard);
    }
});


/* ============================================================
   55. CLEANUP
============================================================ */

window.addEventListener("pagehide", () => {
    stopAllReelAudio();
    activeReelId = null;

    closeReelComments();
    closeMoreMenu();

    if (activeVideoObserver) {
        activeVideoObserver.disconnect();
    }

    if (preloadObserver) {
        preloadObserver.disconnect();
    }
});


/* ============================================================
   56. AUTHENTICATION
============================================================ */

onAuthStateChanged(auth, async user => {
    if (!user) {
        currentUser = null;
        currentUserProfile = null;

        if (stopFollowingList) {
            stopFollowingList();
            stopFollowingList = null;
        }
        followingIds.clear();
        updateReelFollowButtons();

        initialized = false;

        showPageState(
            "Join the IQRANIX Community",
            "Sign in to discover and share Reels.",
            "lock"
        );

        return;
    }

    currentUser = user;
    startFollowingSync(user);

    if (initialized) return;

    initialized = true;

    currentUserProfile = await getCurrentUserProfile(user);

    await loadReels();
});


/* ============================================================
   57. INITIALISE
============================================================ */

injectIconStyles();

injectLamhaatStyles();

setLamhaatButton();

setupTopNavigation();

console.log("IQRANIX Reels initialised.");

console.log("Bunny Library:", BUNNY_LIBRARY_ID);

console.log("Bunny CDN:", BUNNY_CDN_HOSTNAME);

console.log("Reels Upload Worker:", API_BASE);
console.log("Community Actions Worker:", ACTIONS_API_BASE);

console.log(
    "Reel upload: Cloudflare Worker + Firestore metadata"
);

console.log(
    "Hidden Reel filtering: feedHidden === true"
);

console.log(
    "Reel reporting page:",
    REPORT_PAGE
);


/* ============================================================
   END OF IQRANIX REELS JAVASCRIPT
============================================================ */
