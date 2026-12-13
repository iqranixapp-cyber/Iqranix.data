/* ============================================================
   IQRANIX — SIGNATURE REELS EXPERIENCE
   Complete Reels JavaScript
   Firebase JS SDK 12.17.1

   BUNNY STREAM:
   Library: 839780
   CDN: vz-3f008782-3df.b-cdn.net

   CLOUDFLARE WORKER:
   https://iqranix-reels-api.athmanbilal16.workers.dev

   FEATURES:
   - Latest 50 Reels, shuffled on each visit
   - Bunny MP4 playback with iframe fallback
   - Lazy loading and automatic playback
   - Like, save and follow interfaces
   - Custom share panel
   - Share to existing conversations
   - WhatsApp, copy link and download
   - Actual video upload through Cloudflare Worker
   - Firebase-authenticated uploads
   - Custom IQRANIX upload caption dialog
   - IQRANIX More Options menu
   - Dedicated Reel reporting page navigation
   - Owner-only Reel removal
   - 50 MB maximum upload
   - 180-second maximum duration

   REPORT PAGE:
   reel-report.html?reel=REEL_ID

   UPLOAD FLOW:
   Browser -> Cloudflare Worker -> Bunny Stream
   Browser -> Firestore Reel metadata
============================================================ */


/* ============================================================
   01. FIREBASE IMPORTS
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


/* ============================================================
   02. CONFIGURATION
============================================================ */

const API_BASE =
    "https://iqranix-reels-api.athmanbilal16.workers.dev";

const BUNNY_LIBRARY_ID = "839780";

const BUNNY_CDN_HOSTNAME =
    "vz-3f008782-3df.b-cdn.net";

const MAX_REELS = 50;
const PRELOAD_AHEAD = 2;
const PRELOAD_BEHIND = 1;

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const MAX_VIDEO_DURATION = 180;
const MAX_CAPTION_LENGTH = 1000;

const REEL_COLLECTION = "reels";
const USER_COLLECTION = "users";

const SHUFFLE_STORAGE_KEY =
    "iqranix_reels_previous_first";

const REPORT_PAGE = "reel-report.html";


/* ============================================================
   03. DOM REFERENCES
============================================================ */

const feed = document.getElementById("reelsFeed");
const addReelBtn = document.getElementById("addReelBtn");
const reelsTab = document.getElementById("reelsTab");
const friendsTab = document.getElementById("friendsTab");

const notificationsBtn =
    document.getElementById("reelsNotificationsBtn");

const backBtn = document.getElementById("backBtn");


/* ============================================================
   04. APPLICATION STATE
============================================================ */

let currentUser = null;
let reelsData = [];
let activeReelId = null;

let activeVideoObserver = null;
let preloadObserver = null;

let toastTimeout = null;

let currentShareReel = null;
let currentShareLink = null;

let reelUploadInput = null;
let reelUploadBusy = false;

let initialized = false;
let selectedUploadFile = null;

let activeMoreMenu = null;
let activeMoreReel = null;

const videoElements = new Map();
const reelElements = new Map();
const loadedVideoIds = new Set();


/* ============================================================
   05. GENERAL HELPERS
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

    return (
        reel.displayName ||
        reel.username ||
        "IQRANIX Member"
    );

}


function getCreatorPhoto(reel) {

    return (
        reel.photoURL ||
        reel.profilePhoto ||
        ""
    );

}


function getVideoId(reel) {
    return reel?.videoId || "";
}


function getVideoURL(reel) {

    if (reel.videoUrl) return reel.videoUrl;

    const videoId = getVideoId(reel);

    if (!videoId) return "";

    const hostname =
        reel.cdnHostname || BUNNY_CDN_HOSTNAME;

    return `https://${hostname}/${videoId}/play_720p.mp4`;

}


function getBunnyEmbedURL(videoId, reel = {}) {

    const libraryId =
        reel.libraryId || BUNNY_LIBRARY_ID;

    return (
        `https://iframe.mediadelivery.net/embed/` +
        `${libraryId}/${videoId}` +
        `?autoplay=true&loop=true&muted=true&preload=true`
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
        return (number / 1000000)
            .toFixed(1).replace(/\.0$/, "") + "M";
    }

    if (number >= 1000) {
        return (number / 1000)
            .toFixed(1).replace(/\.0$/, "") + "K";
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
                fill="none" stroke="#E8CC91" stroke-width="2"/>
            <text x="50" y="62" text-anchor="middle"
                font-size="43" font-family="Arial"
                font-weight="600" fill="#F7E8C4">${initial}</text>
        </svg>
    `;

    return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;

}


/* ============================================================
   06. LOAD CURRENT USER PROFILE
============================================================ */

async function getCurrentUserProfile(user) {

    const fallbackName =
        user.displayName ||
        user.email?.split("@")[0] ||
        "IQRANIX Member";

    const fallbackUsername =
        user.email?.split("@")[0] || "member";

    const fallbackPhoto = user.photoURL || "";

    const profile = {
        uid: user.uid,
        displayName: fallbackName,
        username: fallbackUsername,
        photoURL: fallbackPhoto
    };

    try {

        const profileRef = doc(
            db,
            USER_COLLECTION,
            user.uid
        );

        const profileSnapshot = await getDoc(profileRef);

        if (!profileSnapshot.exists()) return profile;

        const data = profileSnapshot.data();

        const username = String(
            data.username ||
            data.userName ||
            fallbackUsername
        ).replace(/^@/, "").trim();

        return {
            uid: user.uid,
            displayName:
                data.displayName || data.name || fallbackName,
            username: username || fallbackUsername,
            photoURL:
                data.photoURL ||
                data.profilePhoto ||
                data.photoUrl ||
                fallbackPhoto
        };

    } catch (error) {

        console.warn(
            "Unable to retrieve user profile:",
            error
        );

        return profile;

    }

}


/* ============================================================
   07. TOAST NOTIFICATIONS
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
   08. PAGE STATES
============================================================ */

function showPageState(title, message, icon = "fa-circle-info") {

    if (!feed) return;

    feed.innerHTML = `
        <div class="state">
            <div class="state-icon">
                <i class="fa-solid ${icon}"></i>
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
        "fa-circle-notch"
    );

}


/* ============================================================
   09. FEED SHUFFLING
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
        previousFirst =
            localStorage.getItem(SHUFFLE_STORAGE_KEY);
    } catch (error) {
        console.warn("Shuffle storage unavailable:", error);
    }

    const newFirst = getReelId(shuffled[0]);

    if (newFirst && previousFirst === newFirst) {

        const swapIndex =
            1 + Math.floor(
                Math.random() * (shuffled.length - 1)
            );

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
   10. FIRESTORE REELS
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
            limit(MAX_REELS)
        );

        const snapshot = await getDocs(reelsQuery);

        const results = [];

        snapshot.forEach(documentSnapshot => {

            const data = documentSnapshot.data();

            if (!data) return;

            if (!data.videoId && !data.videoUrl) return;

            results.push({
                ...data,
                id: documentSnapshot.id
            });

        });

        if (!results.length) {

            reelsData = [];

            showPageState(
                "Your Reels Space",
                "There are no Reels to discover yet. Check back soon.",
                "fa-film"
            );

            return;

        }

        reelsData = shuffleForNewVisit(results);

        renderReels(reelsData);
        setupObservers();
        preloadNearbyVideos();
        openRequestedReel();

    } catch (error) {

        console.error("IQRANIX Reels loading error:", error);

        showPageState(
            "Unable to load Reels",
            "Please check your connection and try again.",
            "fa-triangle-exclamation"
        );

    }

}


/* ============================================================
   11. REEL CARD CREATION
============================================================ */

function createReelCard(reel, index) {

    const reelId = getReelId(reel);
    const creatorName = getCreatorName(reel);
    const creatorPhoto = getCreatorPhoto(reel);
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

    card.innerHTML = `

        <video
            class="reel-video"
            playsinline
            webkit-playsinline
            loop
            muted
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
                    <span class="reel-user-name">
                        ${escapeHTML(creatorName)}
                    </span>
                </div>

                <button
                    class="follow-btn"
                    type="button"
                    data-action="follow">
                    Follow
                </button>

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
                    type="button" aria-label="Like Reel"
                    data-action="like">
                    <i class="fa-regular fa-heart"></i>
                </button>
                <span class="action-count">
                    ${formatCount(likes)}
                </span>
            </div>

            <div class="action-group">
                <button class="reel-action"
                    type="button" aria-label="Comments"
                    data-action="comment">
                    <i class="fa-regular fa-comment"></i>
                </button>
                <span class="action-count">
                    ${formatCount(comments)}
                </span>
            </div>

            <div class="action-group">
                <button class="reel-action"
                    type="button" aria-label="Share Reel"
                    data-action="share">
                    <i class="fa-solid fa-paper-plane"></i>
                </button>
                <span class="action-count">Share</span>
            </div>

            <div class="action-group">
                <button class="reel-action"
                    type="button" aria-label="Save Reel"
                    data-action="save">
                    <i class="fa-regular fa-bookmark"></i>
                </button>
                <span class="action-count">Save</span>
            </div>

            <div class="action-group">
                <button class="reel-action"
                    type="button" aria-label="More options"
                    data-action="more">
                    <i class="fa-solid fa-ellipsis"></i>
                </button>
            </div>

        </div>

        <div class="sound-hint">
            <i class="fa-solid fa-volume-high"></i>
        </div>
    `;

    reelElements.set(reelId, card);

    const video = card.querySelector(".reel-video");

    videoElements.set(reelId, video);

    return card;

}


/* ============================================================
   12. RENDER REELS
============================================================ */

function renderReels(items) {

    if (!feed) return;

    closeMoreMenu();

    feed.innerHTML = "";

    reelElements.clear();
    videoElements.clear();
    loadedVideoIds.clear();

    const fragment = document.createDocumentFragment();

    items.forEach((reel, index) => {
        fragment.appendChild(createReelCard(reel, index));
    });

    feed.appendChild(fragment);

    feed.scrollTop = 0;
    activeReelId = null;

}


/* ============================================================
   13. LAZY VIDEO LOADING
============================================================ */

function loadVideo(card) {

    if (!card) return;

    const reelId = card.dataset.reelId;

    if (!reelId || loadedVideoIds.has(reelId)) return;

    const video = card.querySelector(".reel-video");

    if (!video) return;

    const source = card.dataset.videoUrl;

    if (!source) return;

    loadedVideoIds.add(reelId);

    video.src = source;
    video.load();

    video.addEventListener("error", () => {
        activateBunnyFallback(card);
    }, { once: true });

}


function activateBunnyFallback(card) {

    if (!card) return;

    const iframe = card.querySelector(".bunny-player");
    const video = card.querySelector(".reel-video");
    const videoId = card.dataset.videoId;

    if (!iframe || !videoId) return;

    if (iframe.dataset.loaded === "true") return;

    const reel = reelsData.find(item =>
        getReelId(item) === card.dataset.reelId
    );

    iframe.src = getBunnyEmbedURL(videoId, reel || {});
    iframe.dataset.loaded = "true";
    iframe.classList.add("bunny-fallback");

    if (video) {
        video.pause();
        video.style.visibility = "hidden";
    }

}


function preloadNearbyVideos() {

    if (!feed || !reelElements.size) return;

    const cards = [...feed.querySelectorAll(".reel-card")];

    if (!cards.length) return;

    loadVideo(cards[0]);

    for (let i = 1; i <= PRELOAD_AHEAD; i++) {
        if (cards[i]) loadVideo(cards[i]);
    }

}


/* ============================================================
   14. VIDEO PRELOAD OBSERVER
============================================================ */

function setupPreloadObserver() {

    if (preloadObserver) {
        preloadObserver.disconnect();
    }

    preloadObserver = new IntersectionObserver(entries => {

        entries.forEach(entry => {

            if (!entry.isIntersecting) return;

            loadVideo(entry.target);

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
   15. ACTIVE VIDEO PLAYBACK
============================================================ */

function setupVideoObserver() {

    if (activeVideoObserver) {
        activeVideoObserver.disconnect();
    }

    activeVideoObserver = new IntersectionObserver(entries => {

        entries.forEach(entry => {

            const card = entry.target;
            const video = card.querySelector(".reel-video");
            const iframe = card.querySelector(".bunny-player");

            if (
                entry.isIntersecting &&
                entry.intersectionRatio >= 0.65
            ) {

                activateReel(card);

            } else {

                if (video) video.pause();

                if (
                    iframe &&
                    iframe.classList.contains("bunny-fallback")
                ) {

                    iframe.contentWindow?.postMessage(
                        JSON.stringify({ event: "pause" }),
                        "*"
                    );

                }

            }

        });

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


function activateReel(card) {

    if (!card) return;

    const reelId = card.dataset.reelId;

    if (activeReelId === reelId) return;

    activeReelId = reelId;

    loadVideo(card);

    const video = card.querySelector(".reel-video");
    const iframe = card.querySelector(".bunny-player");

    document.querySelectorAll(".reel-video").forEach(otherVideo => {
        if (otherVideo !== video) otherVideo.pause();
    });

    if (
        iframe &&
        iframe.classList.contains("bunny-fallback")
    ) {
        return;
    }

    if (!video) return;

    video.muted = true;

    const playPromise = video.play();

    if (playPromise?.catch) {
        playPromise.catch(error => {
            console.warn("Reel autoplay was blocked:", error);
        });
    }

    preloadAdjacentCards(card);

}


function preloadAdjacentCards(card) {

    const index = Number(card.dataset.reelIndex);

    const cards = [...feed.querySelectorAll(".reel-card")];

    for (
        let i = Math.max(0, index - PRELOAD_BEHIND);
        i <= Math.min(cards.length - 1, index + PRELOAD_AHEAD);
        i++
    ) {
        loadVideo(cards[i]);
    }

}


/* ============================================================
   16. SOUND CONTROL
============================================================ */

function toggleReelSound(card) {

    if (!card) return;

    const video = card.querySelector(".reel-video");

    if (!video) return;

    video.muted = !video.muted;

    const hint = card.querySelector(".sound-hint");

    if (hint) {

        const icon = hint.querySelector("i");

        if (icon) {
            icon.className = video.muted
                ? "fa-solid fa-volume-xmark"
                : "fa-solid fa-volume-high";
        }

        hint.classList.remove("show");
        void hint.offsetWidth;
        hint.classList.add("show");

    }

}


/* ============================================================
   17. REEL CARD CLICK HANDLING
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

        if (card) toggleReelSound(card);

    });

}


/* ============================================================
   18. REEL ACTION ROUTER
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
            showToast("The conversation space for this Reel is coming soon.");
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
   19. LIKE INTERFACE
============================================================ */

function toggleLike(button) {

    const icon = button.querySelector("i");

    const count = button
        .closest(".action-group")
        ?.querySelector(".action-count");

    if (!icon || !count) return;

    const liked = button.classList.toggle("liked");

    icon.className = liked
        ? "fa-solid fa-heart"
        : "fa-regular fa-heart";

    const currentCount = Number(
        count.dataset.baseCount || count.textContent || 0
    );

    if (!count.dataset.baseCount) {
        count.dataset.baseCount = String(currentCount);
    }

    const baseCount = Number(count.dataset.baseCount);

    count.textContent = formatCount(
        Math.max(0, baseCount + (liked ? 1 : 0))
    );

    button.setAttribute(
        "aria-label",
        liked ? "Unlike Reel" : "Like Reel"
    );

}


/* ============================================================
   20. SAVE INTERFACE
============================================================ */

function toggleSave(button) {

    const icon = button.querySelector("i");

    if (!icon) return;

    const saved = button.classList.toggle("saved");

    icon.className = saved
        ? "fa-solid fa-bookmark"
        : "fa-regular fa-bookmark";

    button.setAttribute(
        "aria-label",
        saved ? "Remove from My Collection" : "Save to My Collection"
    );

    showToast(
        saved
            ? "Added to My Collection."
            : "Removed from My Collection."
    );

}


/* ============================================================
   21. FOLLOW INTERFACE
============================================================ */

function toggleFollow(button) {

    const following = button.classList.toggle("following");

    button.textContent = following ? "Following" : "Follow";

    showToast(
        following
            ? "You are now following this member."
            : "You unfollowed this member."
    );

}


/* ============================================================
   22. IQRANIX MORE OPTIONS — STYLES
============================================================ */

function injectMoreMenuStyles() {

    if (document.getElementById("iqranixMoreMenuStyles")) return;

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

        #iqranixMoreMenu .more-menu-item i {
            display: flex;
            align-items: center;
            justify-content: center;
            width: 19px;
            color: #E8CC91;
            font-size: 14px;
        }

        #iqranixMoreMenu .more-menu-divider {
            height: 1px;
            margin: 6px 8px;
            background: rgba(232,204,145,.17);
        }

        #iqranixMoreMenu .more-menu-item.report-item i {
            color: #E8CC91;
        }

        #iqranixMoreMenu .more-menu-item.remove-item {
            color: #F0A6A6;
        }

        #iqranixMoreMenu .more-menu-item.remove-item i {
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
   23. CREATE IQRANIX MORE OPTIONS MENU
============================================================ */

function createMoreMenu() {

    let menu = document.getElementById("iqranixMoreMenu");

    if (menu) return menu;

    injectMoreMenuStyles();

    menu = document.createElement("div");

    menu.id = "iqranixMoreMenu";

    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "IQRANIX Reel options");

    menu.innerHTML = `
        <div class="more-menu-heading">
            IQRANIX Reel Options
        </div>

        <button type="button"
            class="more-menu-item"
            data-more-action="share"
            role="menuitem">
            <i class="fa-solid fa-paper-plane"></i>
            <span>Share with the Ummah</span>
        </button>

        <button type="button"
            class="more-menu-item"
            data-more-action="copy"
            role="menuitem">
            <i class="fa-regular fa-copy"></i>
            <span>Copy Reel Link</span>
        </button>

        <button type="button"
            class="more-menu-item"
            data-more-action="save"
            role="menuitem">
            <i class="fa-regular fa-bookmark"></i>
            <span>Save to My Collection</span>
        </button>

        <button type="button"
            class="more-menu-item"
            data-more-action="download"
            role="menuitem">
            <i class="fa-solid fa-download"></i>
            <span>Download Reel</span>
        </button>

        <div class="more-menu-divider"></div>

        <button type="button"
            class="more-menu-item report-item"
            data-more-action="report"
            role="menuitem">
            <i class="fa-solid fa-flag"></i>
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
   24. POSITION MORE OPTIONS MENU
============================================================ */

function positionMoreMenu(menu, button) {

    if (!menu || !button) return;

    const buttonRect = button.getBoundingClientRect();

    const menuWidth = Math.min(265, window.innerWidth - 28);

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
   25. OPEN AND CLOSE MORE OPTIONS MENU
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

    const isOwner =
        Boolean(currentUser && ownerUid === currentUser.uid);

    const reportButton =
        menu.querySelector('[data-more-action="report"]');

    let removeButton =
        menu.querySelector('[data-more-action="remove"]');

    if (isOwner) {

        reportButton?.remove();

        if (!removeButton) {

            const divider = menu.querySelector(".more-menu-divider");

            removeButton = document.createElement("button");

            removeButton.type = "button";
            removeButton.className =
                "more-menu-item remove-item";

            removeButton.dataset.moreAction = "remove";
            removeButton.setAttribute("role", "menuitem");

            removeButton.innerHTML = `
                <i class="fa-solid fa-trash-can"></i>
                <span>Remove My Reel</span>
            `;

            menu.appendChild(removeButton);

            if (divider) {
                menu.insertBefore(removeButton, divider.nextSibling);
            }

        }

    } else {

        removeButton?.remove();

        if (!reportButton) {

            const divider = menu.querySelector(".more-menu-divider");

            const newReportButton = document.createElement("button");

            newReportButton.type = "button";
            newReportButton.className =
                "more-menu-item report-item";

            newReportButton.dataset.moreAction = "report";
            newReportButton.setAttribute("role", "menuitem");

            newReportButton.innerHTML = `
                <i class="fa-solid fa-flag"></i>
                <span>Report to IQRANIX</span>
            `;

            if (divider) {
                menu.appendChild(newReportButton);
            }

        }

    }

    activeMoreMenu = menu;

    menu.classList.add("show");

    positionMoreMenu(menu, button);

    requestAnimationFrame(() => {
        menu.classList.add("show");
    });

}


function closeMoreMenu() {

    const menu = document.getElementById("iqranixMoreMenu");

    if (menu) {
        menu.classList.remove("show");
    }

    activeMoreMenu = null;
    activeMoreReel = null;

}


/* ============================================================
   26. MORE OPTIONS ACTIONS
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
   27. COPY REEL LINK
============================================================ */

async function copyReelLink(reel) {

    const link = getReelShareURL(reel);

    try {

        if (navigator.clipboard?.writeText) {

            await navigator.clipboard.writeText(link);

        } else {

            fallbackCopy(link);
            return;

        }

        showToast("Reel link copied.");

    } catch (error) {

        fallbackCopy(link);

    }

}


/* ============================================================
   28. REPORT TO IQRANIX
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
   29. REMOVE MY REEL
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

    const confirmed = window.confirm(
        "Remove this Reel from IQRANIX? " +
        "Its Firestore record will be deleted."
    );

    if (!confirmed) return;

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

        showToast("Your Reel has been removed from IQRANIX.");

        if (!reelsData.length) {

            showPageState(
                "Your Reels Space",
                "There are no Reels to discover yet.",
                "fa-film"
            );

        }

    } catch (error) {

        console.error("Unable to remove Reel:", error);

        showToast(
            "Unable to remove this Reel. Please try again."
        );

    }

}


/* ============================================================
   30. MORE MENU OUTSIDE CLICK / CLOSE EVENTS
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
        if (activeMoreMenu) closeMoreMenu();
    }, { passive: true });

}


/* ============================================================
   31. SHARE PANEL CREATION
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
                    <i class="fa-solid fa-xmark"></i>
                </button>
            </div>

            <div class="share-contact-search">
                <i class="fa-solid fa-magnifying-glass"></i>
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
                        <i class="fa-brands fa-whatsapp"></i>
                    </span>
                    <span>WhatsApp</span>
                </button>

                <button type="button"
                    class="share-external-btn"
                    data-share-action="copy">
                    <span class="share-external-icon">
                        <i class="fa-regular fa-copy"></i>
                    </span>
                    <span>Copy link</span>
                </button>

                <button type="button"
                    class="share-external-btn"
                    data-share-action="download">
                    <span class="share-external-icon">
                        <i class="fa-solid fa-download"></i>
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
            handleExternalShare(externalButton.dataset.shareAction);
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
   32. SHARE PANEL STYLES
============================================================ */

function injectShareStyles() {

    if (document.getElementById("iqranixShareStyles")) return;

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
            width: 34px;
            height: 34px;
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
            font-size: 16px;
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
            font-size: 18px;
        }

        #iqranixSharePanel .share-external-icon.whatsapp {
            color: #E8CC91;
        }

    `;

    document.head.appendChild(style);

}


/* ============================================================
   33. OPEN SHARE PANEL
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

    const panel = document.getElementById("iqranixSharePanel");

    if (panel) panel.classList.remove("show");

    document.body.style.overflow = "";

}


/* ============================================================
   34. LOAD EXISTING CONVERSATIONS
============================================================ */

async function loadShareContacts() {

    const container = document.getElementById("shareContacts");

    if (!container || !currentUser) return;

    container.innerHTML = `
        <div class="share-loading">
            Loading conversations...
        </div>
    `;

    try {

        const conversationsQuery = query(
            collection(db, "conversations"),
            where("participants", "array-contains", currentUser.uid),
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

        console.error("Unable to load share contacts:", error);

        container.innerHTML = `
            <div class="share-empty">
                Unable to load your conversations.
            </div>
        `;

    }

}


/* ============================================================
   35. RENDER SHARE CONTACTS
============================================================ */

function renderShareContacts(contacts) {

    const container = document.getElementById("shareContacts");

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
        button.dataset.conversationId = contact.conversationId;

        const avatar =
            contact.photo || createAvatar(contact.name);

        button.innerHTML = `

            <img src="${escapeHTML(avatar)}"
                alt="" loading="lazy" decoding="async">

            <span>
                <span class="share-contact-name">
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
                <i class="fa-solid fa-paper-plane"></i>
            </span>

        `;

        container.appendChild(button);

    });

}


/* ============================================================
   36. FILTER SHARE CONTACTS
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
            name.includes(search) || username.includes(search)
                ? "flex"
                : "none";

    });

}


/* ============================================================
   37. SHARE REEL TO EXISTING CONVERSATION
============================================================ */

async function shareToConversation(uid, conversationId) {

    if (!currentUser || !currentShareReel) return;

    if (!uid || !conversationId) return;

    const reelLink = currentShareLink;

    const reelCaption =
        currentShareReel.caption ||
        "Watch this Reel on IQRANIX.";

    const messageText = `${reelCaption}\n\n${reelLink}`;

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
   38. EXTERNAL SHARE ACTIONS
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

        case "copy": {
            await copyReelLink(currentShareReel);
            break;
        }

        case "download": {
            downloadReel(currentShareReel);
            break;
        }

    }

}


/* ============================================================
   39. COPY FALLBACK
============================================================ */

function fallbackCopy(text) {

    const textarea = document.createElement("textarea");

    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";

    document.body.appendChild(textarea);

    textarea.select();

    try {

        document.execCommand("copy");

        showToast("Reel link copied.");

    } catch (error) {

        showToast("Unable to copy link.");

    }

    textarea.remove();

}


/* ============================================================
   40. DOWNLOAD REEL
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
   41. UPLOAD DIALOG STYLES
============================================================ */

function injectUploadDialogStyles() {

    if (document.getElementById("iqranixUploadDialogStyles")) {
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
            transition: opacity .25s ease, visibility .25s ease;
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
            border: 1px solid rgba(232, 204, 145, .48);
            border-radius: 25px;
            background:
                radial-gradient(
                    circle at 100% 0%,
                    rgba(56, 91, 145, .32),
                    transparent 42%
                ),
                linear-gradient(150deg, #142F5B, #07172F 75%);
            box-shadow:
                0 25px 80px rgba(0, 0, 0, .45),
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
            font-size: 15px;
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
            font-size: 17px;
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

        #iqranixUploadDialog .upload-caption-wrap {
            position: relative;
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
            transition: border-color .2s, box-shadow .2s;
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

        #iqranixUploadDialog .upload-guideline i {
            margin-top: 2px;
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
            transition: transform .15s, opacity .15s;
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
            background: linear-gradient(135deg, #F2DDAF, #D5B675);
            color: #102443;
            box-shadow: 0 7px 20px rgba(0,0,0,.18);
        }

        #iqranixUploadDialog .upload-cancel-btn:active,
        #iqranixUploadDialog .upload-continue-btn:active {
            transform: scale(.98);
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
   42. CREATE CUSTOM UPLOAD DIALOG
============================================================ */

function createUploadDialog() {

    let overlay = document.getElementById("iqranixUploadOverlay");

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
                        <i class="fa-solid fa-film"></i>
                    </span>
                    <span>IQRANIX REELS</span>
                </div>

                <button type="button"
                    class="upload-dialog-close"
                    data-upload-cancel
                    aria-label="Close upload dialog">
                    <i class="fa-solid fa-xmark"></i>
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
                    <i class="fa-solid fa-video"></i>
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

            <div class="upload-caption-wrap">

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

            </div>

            <div class="upload-guideline">
                <i class="fa-solid fa-circle-info"></i>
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
                    <i class="fa-solid fa-arrow-right"></i>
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
        counter.textContent = String(captionInput.value.length);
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

    document.addEventListener("keydown", handleUploadDialogKeydown);

    return overlay;

}


/* ============================================================
   43. OPEN AND CLOSE UPLOAD DIALOG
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

    setTimeout(() => caption.focus(), 180);

}


function closeUploadDialog() {

    const overlay =
        document.getElementById("iqranixUploadOverlay");

    if (!overlay) return;

    if (reelUploadBusy) return;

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
   44. CONFIRM CUSTOM UPLOAD DIALOG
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
    continueButton.innerHTML =
        '<i class="fa-solid fa-circle-notch fa-spin"></i> Preparing...';

    overlay.querySelectorAll(
        "[data-upload-cancel]"
    ).forEach(button => {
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
            'Continue Upload <i class="fa-solid fa-arrow-right"></i>';

        overlay.querySelectorAll(
            "[data-upload-cancel]"
        ).forEach(button => {
            button.disabled = false;
        });

    }

}


/* ============================================================
   45. FILE INPUT
============================================================ */

function createReelUploadInput() {

    if (reelUploadInput) return reelUploadInput;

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

        if (!allowedTypes.includes(file.type)) {
            showToast("Choose an MP4, WebM or MOV video.");
            return;
        }

        openUploadDialog(file);

    });

    return reelUploadInput;

}


/* ============================================================
   46. READ VIDEO DURATION
============================================================ */

function getVideoDuration(file) {

    return new Promise((resolve, reject) => {

        const video = document.createElement("video");

        const objectURL = URL.createObjectURL(file);

        let completed = false;

        function cleanup() {

            video.onloadedmetadata = null;
            video.onerror = null;

            video.removeAttribute("src");
            video.load();

            URL.revokeObjectURL(objectURL);

            video.remove();

        }

        function finish(callback, value) {

            if (completed) return;

            completed = true;

            cleanup();

            callback(value);

        }

        video.preload = "metadata";

        video.onloadedmetadata = () => {

            const duration = video.duration;

            if (!Number.isFinite(duration)) {

                finish(
                    reject,
                    new Error("Unable to read video duration.")
                );

                return;

            }

            finish(resolve, duration);

        };

        video.onerror = () => {

            finish(
                reject,
                new Error("Unable to read this video file.")
            );

        };

        video.src = objectURL;

    });

}


/* ============================================================
   47. UPLOAD BUTTON STATE
============================================================ */

function setUploadButtonState(isUploading) {

    if (!addReelBtn) return;

    if (isUploading) {

        if (!addReelBtn.dataset.originalContent) {
            addReelBtn.dataset.originalContent =
                addReelBtn.innerHTML;
        }

        addReelBtn.disabled = true;
        addReelBtn.textContent = "Uploading...";

        addReelBtn.setAttribute("aria-busy", "true");

        return;

    }

    addReelBtn.disabled = false;

    addReelBtn.removeAttribute("aria-busy");

    if (addReelBtn.dataset.originalContent) {

        addReelBtn.innerHTML =
            addReelBtn.dataset.originalContent;

        delete addReelBtn.dataset.originalContent;

    }

}


/* ============================================================
   48. UPLOAD REEL TO BUNNY THROUGH WORKER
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

    if (!allowedTypes.includes(file.type)) {
        showToast("Choose an MP4, WebM or MOV video.");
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

    let duration;

    try {

        showToast("Checking your video...");

        duration = await getVideoDuration(file);

    } catch (error) {

        console.error("Video duration error:", error);

        showToast("Unable to read video duration.");

        return;

    }

    if (
        !Number.isFinite(duration) ||
        duration <= 0 ||
        duration > MAX_VIDEO_DURATION
    ) {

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
            throw new Error("Unable to verify your account.");
        }

        const profile =
            await getCurrentUserProfile(uploadUser);

        const formData = new FormData();

        formData.append("video", file, file.name);

        formData.append(
            "title",
            caption || "IQRANIX Reel"
        );

        formData.append("duration", String(duration));

        showToast("Uploading your video...");

        const response = await fetch(
            `${API_BASE}/upload`,
            {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${idToken}`
                },
                body: formData
            }
        );

        let result;

        try {

            result = await response.json();

        } catch {

            throw new Error(
                "The upload server returned an invalid response."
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

        showToast("Your Reel is now part of IQRANIX.");

        await loadReels();

    } catch (error) {

        console.error("IQRANIX Reel upload error:", error);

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
   49. OPEN REEL UPLOAD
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
   50. REQUESTED REEL
============================================================ */

function openRequestedReel() {

    const params = new URLSearchParams(
        window.location.search
    );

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
   51. TOP NAVIGATION
============================================================ */

function setupTopNavigation() {

    addReelBtn?.addEventListener(
        "click",
        openReelUpload
    );

    reelsTab?.addEventListener("click", () => {

        reelsTab.classList.add("active");

        friendsTab?.classList.remove("active");

        if (feed) feed.scrollTop = 0;

    });

    friendsTab?.addEventListener("click", () => {

        friendsTab.classList.add("active");

        reelsTab?.classList.remove("active");

        showToast("Friends Reels are coming soon.");

    });

    notificationsBtn?.addEventListener("click", () => {

        showToast("Reels notifications are coming soon.");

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
   52. PAGE VISIBILITY
============================================================ */

document.addEventListener("visibilitychange", () => {

    if (document.hidden) {

        document.querySelectorAll(".reel-video").forEach(video => {
            video.pause();
        });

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

    if (activeCard) activateReel(activeCard);

});


/* ============================================================
   53. CLEANUP
============================================================ */

window.addEventListener("pagehide", () => {

    document.querySelectorAll(".reel-video").forEach(video => {
        video.pause();
    });

    closeMoreMenu();

    if (activeVideoObserver) {
        activeVideoObserver.disconnect();
    }

    if (preloadObserver) {
        preloadObserver.disconnect();
    }

});


/* ============================================================
   54. AUTHENTICATION
============================================================ */

onAuthStateChanged(auth, async user => {

    if (!user) {

        currentUser = null;
        initialized = false;

        showPageState(
            "Join the IQRANIX Community",
            "Sign in to discover and share Reels.",
            "fa-user-lock"
        );

        return;

    }

    currentUser = user;

    if (initialized) return;

    initialized = true;

    await loadReels();

});


/* ============================================================
   55. INITIALISE
============================================================ */

setupTopNavigation();

console.log("IQRANIX Reels initialised.");

console.log("Bunny Library:", BUNNY_LIBRARY_ID);

console.log("Bunny CDN:", BUNNY_CDN_HOSTNAME);

console.log("Reels Worker:", API_BASE);

console.log(
    "Reel upload: Cloudflare Worker + Firestore metadata"
);

console.log(
    "Reel reporting page:",
    REPORT_PAGE
);


/* ============================================================
   END OF IQRANIX REELS JAVASCRIPT
============================================================ */
