
// ============================================================
// IQRANIX REELS
// Instagram-inspired full-screen Reels feed
// Firebase JS SDK 12.17.1
// Bunny Stream playback preserved
// Cloudflare Worker configuration preserved
// Custom IQRANIX Share Panel
// Repost removed
// ============================================================

import { auth, db } from "./firebase-config.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    collection,
    getDocs,
    query,
    orderBy,
    limit,
    where,
    doc,
    addDoc,
    updateDoc,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


// ============================================================
// CONFIGURATION
// ============================================================

const API_BASE =
    "https://iqranix-reels-api.athmanbilal16.workers.dev";

const BUNNY_LIBRARY_ID = "728760";

const BUNNY_CDN_HOSTNAME =
    "vz-6b8c98ef-d07c-cdn.net";


// ============================================================
// ELEMENTS
// ============================================================

const feed = document.getElementById("reelsFeed");
const addReelBtn = document.getElementById("addReelBtn");
const reelsTab = document.getElementById("reelsTab");
const friendsTab = document.getElementById("friendsTab");

const notificationsBtn =
    document.getElementById("reelsNotificationsBtn");


// ============================================================
// STATE
// ============================================================

let currentUser = null;
let shareModal = null;
let activeShareReel = null;


// ============================================================
// ICONS
// ============================================================

const ICONS = {

    video: `
        <svg viewBox="0 0 24 24">
            <rect x="3" y="3" width="18" height="18" rx="5"/>
            <path d="m10 8 6 4-6 4z"/>
        </svg>
    `,

    heart: `
        <svg viewBox="0 0 24 24">
            <path d="M20.8 8.8c0 5.2-8.8 10.1-8.8 10.1S3.2 14 3.2 8.8A4.8 4.8 0 0 1 12 6.1a4.8 4.8 0 0 1 8.8 2.7Z"/>
        </svg>
    `,

    heartFilled: `
        <svg viewBox="0 0 24 24">
            <path
                d="M12 20.2S3.2 15 3.2 8.8A4.8 4.8 0 0 1 12 6.1a4.8 4.8 0 0 1 8.8 2.7C20.8 15 12 20.2 12 20.2Z"
                fill="currentColor"
                stroke="currentColor"
            />
        </svg>
    `,

    comment: `
        <svg viewBox="0 0 24 24">
            <path d="M21 11.5a8.4 8.4 0 0 1-9 8.5 9.5 9.5 0 0 1-4-.9L3 21l1.8-4.5A8 8 0 0 1 3 11.5 8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5Z"/>
            <path d="M8 11.5h.01M12 11.5h.01M16 11.5h.01"/>
        </svg>
    `,

    share: `
        <svg viewBox="0 0 24 24">
            <path d="m22 2-7 20-4-9-9-4Z"/>
            <path d="M22 2 11 13"/>
        </svg>
    `,

    save: `
        <svg viewBox="0 0 24 24">
            <path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z"/>
        </svg>
    `,

    more: `
        <svg viewBox="0 0 24 24">
            <circle cx="5" cy="12" r="1.5" fill="currentColor"/>
            <circle cx="12" cy="12" r="1.5" fill="currentColor"/>
            <circle cx="19" cy="12" r="1.5" fill="currentColor"/>
        </svg>
    `
};


// ============================================================
// TOAST
// ============================================================

function showToast(message) {

    let toast = document.getElementById("reelsToast");

    if (!toast) {

        toast = document.createElement("div");

        toast.id = "reelsToast";

        toast.style.cssText = `
            position:fixed;
            left:50%;
            bottom:100px;
            transform:translateX(-50%);
            z-index:99999;
            background:rgba(20,20,24,.97);
            color:white;
            padding:12px 18px;
            border-radius:30px;
            font-size:13px;
            font-weight:600;
            max-width:85%;
            text-align:center;
            border:1px solid rgba(255,255,255,.15);
            opacity:0;
            transition:opacity .2s ease;
            pointer-events:none;
        `;

        document.body.appendChild(toast);
    }

    toast.textContent = message;
    toast.style.opacity = "1";

    clearTimeout(toast.hideTimer);

    toast.hideTimer = setTimeout(() => {
        toast.style.opacity = "0";
    }, 2600);
}


// ============================================================
// SHARE PANEL STYLES
// Created dynamically - no HTML replacement required
// ============================================================

function injectShareStyles() {

    if (document.getElementById("iqranixShareStyles")) {
        return;
    }

    const style = document.createElement("style");

    style.id = "iqranixShareStyles";

    style.textContent = `

        .iq-share-overlay {
            position:fixed;
            inset:0;
            z-index:99990;
            display:none;
            align-items:flex-end;
            justify-content:center;
            background:rgba(0,0,0,.72);
            backdrop-filter:blur(5px);
        }

        .iq-share-overlay.open {
            display:flex;
        }

        .iq-share-panel {
            width:100%;
            max-width:540px;
            max-height:82dvh;
            overflow-y:auto;
            background:#101116;
            color:#fff;
            border-radius:24px 24px 0 0;
            padding:12px 20px 28px;
            border:1px solid rgba(255,255,255,.1);
            animation:iqShareUp .22s ease;
        }

        @keyframes iqShareUp {
            from {
                transform:translateY(35px);
                opacity:.5;
            }
            to {
                transform:translateY(0);
                opacity:1;
            }
        }

        .iq-share-handle {
            width:42px;
            height:4px;
            border-radius:20px;
            background:#555;
            margin:0 auto 20px;
        }

        .iq-share-heading {
            display:flex;
            align-items:center;
            justify-content:space-between;
            margin-bottom:8px;
        }

        .iq-share-heading h3 {
            font-size:19px;
            font-weight:800;
        }

        .iq-share-close {
            width:35px;
            height:35px;
            border-radius:50%;
            background:#25262d;
            color:#fff;
            font-size:22px;
        }

        .iq-share-subtitle {
            color:#aaa;
            font-size:13px;
            margin-bottom:18px;
        }

        .iq-share-section-title {
            font-size:14px;
            font-weight:750;
            margin:18px 0 13px;
        }

        .iq-share-contacts {
            display:flex;
            gap:16px;
            overflow-x:auto;
            padding:2px 0 12px;
            scrollbar-width:none;
        }

        .iq-share-contacts::-webkit-scrollbar {
            display:none;
        }

        .iq-share-contact {
            flex:0 0 70px;
            display:flex;
            flex-direction:column;
            align-items:center;
            gap:8px;
            background:transparent;
            color:#fff;
            min-width:0;
        }

        .iq-share-contact img {
            width:58px;
            height:58px;
            border-radius:50%;
            object-fit:cover;
            background:#24252c;
            border:2px solid rgba(19,184,135,.65);
        }

        .iq-share-contact span {
            width:70px;
            overflow:hidden;
            text-overflow:ellipsis;
            white-space:nowrap;
            text-align:center;
            font-size:11px;
            color:#eee;
        }

        .iq-share-contact:disabled {
            opacity:.5;
        }

        .iq-share-empty {
            color:#aaa;
            font-size:13px;
            padding:12px 0;
        }

        .iq-share-options {
            display:grid;
            grid-template-columns:repeat(3,1fr);
            gap:12px;
            margin-top:8px;
        }

        .iq-share-option {
            min-height:88px;
            display:flex;
            flex-direction:column;
            align-items:center;
            justify-content:center;
            gap:9px;
            border-radius:15px;
            background:#1b1d24;
            color:#fff;
            font-size:12px;
            font-weight:650;
        }

        .iq-share-option-icon {
            width:43px;
            height:43px;
            display:flex;
            align-items:center;
            justify-content:center;
            border-radius:50%;
            background:#292c34;
            font-size:21px;
        }

        .iq-share-option.whatsapp .iq-share-option-icon {
            background:rgba(37,211,102,.16);
        }

        .iq-share-option:active,
        .iq-share-contact:active {
            transform:scale(.96);
        }

        .iq-share-loading {
            color:#aaa;
            font-size:13px;
            padding:15px 0;
        }

        body.iq-share-open {
            overflow:hidden;
        }

        @media(min-width:600px) {
            .iq-share-overlay {
                align-items:center;
                padding:20px;
            }

            .iq-share-panel {
                border-radius:24px;
                max-height:75dvh;
            }
        }
    `;

    document.head.appendChild(style);
}


// ============================================================
// CREATE SHARE PANEL
// ============================================================

function createSharePanel() {

    if (shareModal) return;

    injectShareStyles();

    shareModal = document.createElement("div");

    shareModal.className = "iq-share-overlay";

    shareModal.innerHTML = `

        <section
            class="iq-share-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="iqShareTitle"
        >

            <div class="iq-share-handle"></div>

            <div class="iq-share-heading">

                <h3 id="iqShareTitle">Share Reel</h3>

                <button
                    type="button"
                    class="iq-share-close"
                    aria-label="Close sharing panel"
                >×</button>

            </div>

            <p class="iq-share-subtitle">
                Share beneficial content with your community.
            </p>

            <h4 class="iq-share-section-title">
                Send to people
            </h4>

            <div
                class="iq-share-contacts"
                id="iqShareContacts"
            >
                <p class="iq-share-loading">
                    Loading your conversations...
                </p>
            </div>

            <h4 class="iq-share-section-title">
                Share another way
            </h4>

            <div class="iq-share-options">

                <button
                    type="button"
                    class="iq-share-option whatsapp"
                    data-share-action="whatsapp"
                >
                    <span class="iq-share-option-icon">◉</span>
                    WhatsApp
                </button>

                <button
                    type="button"
                    class="iq-share-option"
                    data-share-action="copy"
                >
                    <span class="iq-share-option-icon">↗</span>
                    Copy link
                </button>

                <button
                    type="button"
                    class="iq-share-option"
                    data-share-action="download"
                >
                    <span class="iq-share-option-icon">↓</span>
                    Download
                </button>

            </div>

        </section>
    `;

    document.body.appendChild(shareModal);

    shareModal.querySelector(".iq-share-close")
        .addEventListener("click", closeSharePanel);

    shareModal.addEventListener("click", event => {

        if (event.target === shareModal) {
            closeSharePanel();
        }
    });

    shareModal.querySelectorAll("[data-share-action]")
        .forEach(button => {

            button.addEventListener("click", () => {

                const action = button.dataset.shareAction;

                if (action === "whatsapp") {
                    shareToWhatsApp();
                }

                if (action === "copy") {
                    copyReelLink();
                }

                if (action === "download") {
                    downloadReel();
                }
            });
        });

    document.addEventListener("keydown", event => {

        if (
            event.key === "Escape" &&
            shareModal?.classList.contains("open")
        ) {
            closeSharePanel();
        }
    });
}


// ============================================================
// REEL SHARE URL
// ============================================================

function getReelShareUrl(reel) {

    const url = new URL(window.location.href);

    url.searchParams.set("reel", reel.id);

    return url.toString();
}


// ============================================================
// OPEN SHARE PANEL
// ============================================================

async function shareReel(reel) {

    if (!currentUser) {
        showToast("Please sign in first.");
        return;
    }

    activeShareReel = reel;

    createSharePanel();

    shareModal.classList.add("open");

    document.body.classList.add("iq-share-open");

    await loadShareContacts();
}


// ============================================================
// CLOSE SHARE PANEL
// ============================================================

function closeSharePanel() {

    if (!shareModal) return;

    shareModal.classList.remove("open");

    document.body.classList.remove("iq-share-open");

    activeShareReel = null;
}


// ============================================================
// LOAD RECENT CONVERSATIONS
// ============================================================

async function loadShareContacts() {

    const container =
        document.getElementById("iqShareContacts");

    if (!container || !currentUser) return;

    container.innerHTML = `
        <p class="iq-share-loading">
            Loading your conversations...
        </p>
    `;

    try {

        const conversationsQuery = query(
            collection(db, "conversations"),
            where("participants", "array-contains", currentUser.uid),
            limit(30)
        );

        const snapshot = await getDocs(conversationsQuery);

        const contacts = [];

        snapshot.forEach(item => {

            const data = item.data();

            const participants = data.participants || [];

            const otherUid = participants.find(
                uid => uid !== currentUser.uid
            );

            if (!otherUid) return;

            const names = data.participantNames || {};
            const usernames = data.participantUsernames || {};
            const photos = data.participantPhotos || {};

            contacts.push({

                uid: otherUid,

                name:
                    names[otherUid] ||
                    usernames[otherUid] ||
                    "IQRANIX Member",

                username:
                    usernames[otherUid] || "",

                photo:
                    photos[otherUid] || "",

                lastMessageAt:
                    data.lastMessageAt || null,

                conversationId: item.id
            });
        });

        contacts.sort((a, b) => {

            const timeA =
                a.lastMessageAt?.toMillis?.() || 0;

            const timeB =
                b.lastMessageAt?.toMillis?.() || 0;

            return timeB - timeA;
        });

        container.innerHTML = "";

        if (!contacts.length) {

            container.innerHTML = `
                <p class="iq-share-empty">
                    Your recent conversations will appear here.
                </p>
            `;

            return;
        }

        contacts.slice(0, 15).forEach(contact => {

            const button = document.createElement("button");

            button.type = "button";

            button.className = "iq-share-contact";

            const avatar = document.createElement("img");

            avatar.src =
                contact.photo ||
                createAvatar(contact.name);

            avatar.alt = "";

            avatar.onerror = () => {
                avatar.src = createAvatar(contact.name);
            };

            const name = document.createElement("span");

            name.textContent = contact.name;

            button.append(avatar, name);

            button.addEventListener("click", async () => {

                await sendReelToContact(contact, button);
            });

            container.appendChild(button);
        });

    } catch (error) {

        console.error("Share contacts error:", error);

        container.innerHTML = `
            <p class="iq-share-empty">
                Could not load conversations. You can still use the other sharing options.
            </p>
        `;
    }
}


// ============================================================
// SEND REEL THROUGH IQRANIX MESSAGES
// ============================================================

async function sendReelToContact(contact, button) {

    if (!currentUser || !activeShareReel) return;

    button.disabled = true;

    const reel = activeShareReel;

    const shareUrl = getReelShareUrl(reel);

    const messageText =
        `🎬 Shared a Reel with you:\n${shareUrl}`;

    try {

        const messageCollection = collection(
            db,
            "conversations",
            contact.conversationId,
            "messages"
        );

        await addDoc(messageCollection, {

            senderId: currentUser.uid,

            receiverId: contact.uid,

            text: messageText,

            type: "text",

            createdAt: serverTimestamp()
        });

        await updateDoc(
            doc(db, "conversations", contact.conversationId),
            {
                lastMessage: "🎬 Shared a Reel",
                lastMessageAt: serverTimestamp()
            }
        );

        closeSharePanel();

        showToast(`Reel shared with ${contact.name}.`);

    } catch (error) {

        console.error("IQRANIX Reel message error:", error);

        button.disabled = false;

        showToast(
            "Couldn't send the Reel. Check your Messages permissions and try again."
        );
    }
}


// ============================================================
// WHATSAPP
// ============================================================

function shareToWhatsApp() {

    if (!activeShareReel) return;

    const shareUrl = getReelShareUrl(activeShareReel);

    const message =
        `${activeShareReel.caption || "Watch this Reel on IQRANIX."}\n\n${shareUrl}`;

    const whatsappUrl =
        `https://wa.me/?text=${encodeURIComponent(message)}`;

    window.open(whatsappUrl, "_blank", "noopener,noreferrer");
}


// ============================================================
// COPY REEL LINK
// ============================================================

async function copyReelLink() {

    if (!activeShareReel) return;

    const shareUrl = getReelShareUrl(activeShareReel);

    try {

        await navigator.clipboard.writeText(shareUrl);

        closeSharePanel();

        showToast("Reel link copied.");

    } catch (error) {

        console.error("Clipboard error:", error);

        showToast("Could not copy the link on this device.");
    }
}


// ============================================================
// DOWNLOAD REEL
// ============================================================

function downloadReel() {

    if (!activeShareReel) return;

    const videoUrl = getReelVideoUrl(activeShareReel);

    if (!videoUrl) {

        showToast("Video download is unavailable.");

        return;
    }

    const link = document.createElement("a");

    link.href = videoUrl;

    link.download = `iqranix-reel-${activeShareReel.id}.mp4`;

    link.target = "_blank";

    link.rel = "noopener noreferrer";

    document.body.appendChild(link);

    link.click();

    link.remove();

    showToast(
        "If the download doesn't start, use the video player's download or save option."
    );
}


// ============================================================
// TOP NAVIGATION
// ============================================================

function setupTopNavigation() {

    if (reelsTab) {

        reelsTab.addEventListener("click", () => {

            reelsTab.classList.add("active");

            friendsTab?.classList.remove("active");

            showToast("Showing all Reels");
        });
    }

    if (friendsTab) {

        friendsTab.addEventListener("click", () => {

            friendsTab.classList.add("active");

            reelsTab?.classList.remove("active");

            showToast("Friends Reels will be available soon.");
        });
    }

    if (addReelBtn) {

        addReelBtn.addEventListener("click", () => {

            if (!currentUser) {

                showToast("Please sign in first.");

                return;
            }

            showToast(
                "Reel upload will be connected to your existing Worker."
            );
        });
    }

    if (notificationsBtn) {

        notificationsBtn.addEventListener("click", () => {

            showToast("Reel notifications will be available soon.");
        });
    }
}


// ============================================================
// AUTHENTICATION
// ============================================================

onAuthStateChanged(auth, async user => {

    currentUser = user || null;

    if (!currentUser) {

        showPageState(
            "Sign in required",
            "Please sign in through IQRANIX Community to view Reels."
        );

        return;
    }

    await loadReels();
});


// ============================================================
// PAGE STATE
// ============================================================

function showPageState(title, message) {

    if (!feed) return;

    feed.innerHTML = "";

    const state = document.createElement("div");

    state.className = "state";

    const icon = document.createElement("div");

    icon.className = "state-icon";

    icon.innerHTML = ICONS.video;

    const heading = document.createElement("h2");

    heading.textContent = title;

    const paragraph = document.createElement("p");

    paragraph.textContent = message;

    state.append(icon, heading, paragraph);

    feed.appendChild(state);
}


// ============================================================
// LOAD REELS
// ============================================================

async function loadReels() {

    showPageState(
        "Discover Khayr...",
        "Loading IQRANIX Reels"
    );

    try {

        const reelsQuery = query(
            collection(db, "reels"),
            orderBy("createdAt", "desc"),
            limit(50)
        );

        const snapshot = await getDocs(reelsQuery);

        if (snapshot.empty) {

            showPageState(
                "No Reels yet",
                "Be the first to share something beneficial."
            );

            return;
        }

        feed.innerHTML = "";

        snapshot.forEach(item => {

            const reel = {
                id: item.id,
                ...item.data()
            };

            feed.appendChild(createReelCard(reel));
        });

        setupAutoplay();

    } catch (error) {

        console.error("Firestore Reels error:", error);

        showPageState(
            "Couldn't load Reels",
            "Please check your connection and try again."
        );
    }
}


// ============================================================
// BUNNY PLAYBACK URL
// ============================================================

function buildBunnyPlaybackUrl(videoId) {

    if (!videoId) return "";

    return (
        `https://${BUNNY_CDN_HOSTNAME}/` +
        `${videoId}/play_720p.mp4`
    );
}


// ============================================================
// BUNNY EMBED URL
// ============================================================

function buildBunnyEmbedUrl(videoId) {

    if (!videoId) return "";

    return (
        `https://iframe.mediadelivery.net/embed/` +
        `${BUNNY_LIBRARY_ID}/` +
        `${videoId}` +
        `?autoplay=true&loop=true&muted=true&preload=true`
    );
}


// ============================================================
// GET VIDEO URL
// ============================================================

function getReelVideoUrl(reel) {

    if (reel.videoId) {

        return buildBunnyPlaybackUrl(reel.videoId);
    }

    if (reel.videoUrl) {

        return reel.videoUrl;
    }

    return "";
}


// ============================================================
// CREATE REEL CARD
// ============================================================

function createReelCard(reel) {

    const card = document.createElement("article");

    card.className = "reel-card";


    // VIDEO

    const video = document.createElement("video");

    video.className = "reel-video";

    video.src = getReelVideoUrl(reel);

    video.muted = true;
    video.defaultMuted = true;
    video.loop = true;
    video.playsInline = true;
    video.preload = "auto";

    video.setAttribute("playsinline", "");
    video.setAttribute("webkit-playsinline", "");


    // BUNNY FALLBACK

    const bunnyPlayer = document.createElement("iframe");

    bunnyPlayer.className = "bunny-player";

    bunnyPlayer.allow =
        "autoplay; fullscreen; picture-in-picture";

    bunnyPlayer.setAttribute("allowfullscreen", "");

    bunnyPlayer.title = "IQRANIX Reel";

    if (reel.videoId) {

        bunnyPlayer.src = buildBunnyEmbedUrl(reel.videoId);
    }


    // PROCESSING

    const processing = document.createElement("div");

    processing.className = "processing-state visible";

    processing.innerHTML = `
        <div class="processing-icon">
            ${ICONS.video}
        </div>
        <span>Loading Reel...</span>
    `;


    // ERROR

    const errorState = document.createElement("div");

    errorState.className = "video-error-state";

    errorState.innerHTML = `
        <strong>Video unavailable</strong>
        <span>This Reel could not be played right now.</span>
    `;


    // SHADE

    const shade = document.createElement("div");

    shade.className = "video-shade";


    // SOUND HINT

    const soundHint = document.createElement("div");

    soundHint.className = "sound-hint";

    soundHint.textContent = "Tap to turn sound on";


    // USER INFORMATION

    const info = document.createElement("div");

    info.className = "reel-info";

    const user = document.createElement("div");

    user.className = "reel-user";

    const avatar = document.createElement("img");

    avatar.className = "reel-avatar";

    avatar.src =
        reel.photoURL ||
        createAvatar(reel.displayName || "I");

    avatar.alt = "Profile picture";

    avatar.onerror = () => {
        avatar.src = createAvatar(reel.displayName || "I");
    };

    const userDetails = document.createElement("div");

    userDetails.className = "reel-user-details";

    const username = document.createElement("span");

    username.className = "reel-user-name";

    username.textContent =
        reel.displayName || "IQRANIX Member";

    const followBtn = document.createElement("button");

    followBtn.className = "follow-btn";

    followBtn.type = "button";

    followBtn.textContent = "Follow";

    followBtn.setAttribute(
        "aria-label",
        `Follow ${reel.displayName || "user"}`
    );

    followBtn.addEventListener("click", event => {

        event.stopPropagation();

        toggleFollow(followBtn, reel.uid);
    });

    userDetails.append(username, followBtn);

    user.append(avatar, userDetails);

    info.appendChild(user);

    if (reel.caption) {

        const caption = document.createElement("div");

        caption.className = "reel-caption";

        caption.textContent = reel.caption;

        info.appendChild(caption);
    }


    // ACTION COLUMN

    const actions = document.createElement("div");

    actions.className = "reel-actions";


    // LIKE

    const likeGroup = createAction(
        ICONS.heart,
        reel.likes || 0,
        "Like Reel"
    );

    likeGroup.button.addEventListener("click", event => {

        event.stopPropagation();

        const liked =
            likeGroup.button.classList.toggle("active");

        if (liked) {

            likeGroup.button.innerHTML = ICONS.heartFilled;

            likeGroup.count.textContent =
                formatCount(Number(reel.likes || 0) + 1);

        } else {

            likeGroup.button.innerHTML = ICONS.heart;

            likeGroup.count.textContent =
                formatCount(reel.likes || 0);
        }
    });


    // COMMENTS

    const commentGroup = createAction(
        ICONS.comment,
        reel.commentsCount || 0,
        "Comments"
    );

    commentGroup.button.addEventListener("click", event => {

        event.stopPropagation();

        showToast("Reel comments will be connected next.");
    });


    // SHARE

    const shareGroup = createAction(
        ICONS.share,
        null,
        "Share Reel"
    );

    shareGroup.button.addEventListener("click", event => {

        event.stopPropagation();

        shareReel(reel);
    });


    // SAVE

    const saveGroup = createAction(
        ICONS.save,
        null,
        "Save Reel"
    );

    saveGroup.button.addEventListener("click", event => {

        event.stopPropagation();

        const saved =
            saveGroup.button.classList.toggle("active");

        showToast(
            saved ? "Reel saved." : "Reel removed from saved."
        );
    });


    // MORE

    const moreGroup = createAction(
        ICONS.more,
        null,
        "More options"
    );

    moreGroup.button.addEventListener("click", event => {

        event.stopPropagation();

        showToast("More Reel options will be available soon.");
    });


    // REPOST REMOVED

    actions.append(
        likeGroup.wrapper,
        commentGroup.wrapper,
        shareGroup.wrapper,
        saveGroup.wrapper,
        moreGroup.wrapper
    );


    // APPEND ELEMENTS

    card.append(
        video,
        bunnyPlayer,
        processing,
        errorState,
        shade,
        soundHint,
        info,
        actions
    );


    // VIDEO READY

    video.addEventListener("loadeddata", () => {

        processing.classList.remove("visible");

        errorState.classList.remove("visible");
    });

    video.addEventListener("canplay", () => {

        processing.classList.remove("visible");
    });


    // VIDEO ERROR

    video.addEventListener("error", () => {

        console.warn(
            "Direct Bunny video unavailable.",
            video.src
        );

        if (reel.videoId) {

            card.classList.add("bunny-fallback");

            processing.classList.remove("visible");

            errorState.classList.remove("visible");

        } else {

            processing.classList.remove("visible");

            errorState.classList.add("visible");
        }
    });


    // SOUND CONTROL

    video.addEventListener("playing", () => {

        if (video.muted) {

            soundHint.classList.add("visible");

            setTimeout(() => {
                soundHint.classList.remove("visible");
            }, 2200);
        }
    });


    card.addEventListener("click", event => {

        if (
            event.target.closest(".reel-action") ||
            event.target.closest(".follow-btn")
        ) {
            return;
        }

        if (card.classList.contains("bunny-fallback")) {
            return;
        }

        video.muted = !video.muted;

        video.defaultMuted = video.muted;

        if (!video.muted) {

            video.play().catch(() => {});

            soundHint.textContent = "Sound on";

        } else {

            soundHint.textContent = "Sound off";
        }

        soundHint.classList.add("visible");

        setTimeout(() => {
            soundHint.classList.remove("visible");
        }, 1200);
    });


    return card;
}


// ============================================================
// CREATE ACTION BUTTON
// ============================================================

function createAction(icon, count, label) {

    const wrapper = document.createElement("div");

    wrapper.className = "action-group";

    const button = document.createElement("button");

    button.type = "button";

    button.className = "reel-action";

    button.innerHTML = icon;

    button.setAttribute("aria-label", label);

    const countElement = document.createElement("span");

    countElement.className = "action-count";

    if (count !== null && count !== undefined) {

        countElement.textContent = formatCount(count);

    } else {

        countElement.style.display = "none";
    }

    wrapper.append(button, countElement);

    return {
        wrapper,
        button,
        count: countElement
    };
}


// ============================================================
// COUNT FORMAT
// ============================================================

function formatCount(value) {

    const number = Number(value) || 0;

    if (number >= 1000000) {
        return (number / 1000000).toFixed(1) + "M";
    }

    if (number >= 1000) {
        return (number / 1000).toFixed(1) + "K";
    }

    return String(number);
}


// ============================================================
// AUTOPLAY
// ============================================================

function setupAutoplay() {

    const cards = document.querySelectorAll(".reel-card");

    if (!("IntersectionObserver" in window)) {
        return;
    }

    const observer = new IntersectionObserver(entries => {

        entries.forEach(entry => {

            const card = entry.target;

            const video = card.querySelector(".reel-video");

            if (
                !video ||
                card.classList.contains("bunny-fallback")
            ) {
                return;
            }

            if (
                entry.isIntersecting &&
                entry.intersectionRatio >= 0.65
            ) {

                video.play().catch(error => {

                    console.log("Autoplay blocked:", error);
                });

            } else {

                video.pause();

                video.currentTime = 0;
            }
        });

    }, {
        threshold: [0, 0.65, 1]
    });

    cards.forEach(card => observer.observe(card));
}


// ============================================================
// FOLLOW BUTTON
// UI ONLY FOR NOW
// ============================================================

function toggleFollow(button, uid) {

    if (!currentUser) {

        showToast("Please sign in to follow users.");

        return;
    }

    if (uid === currentUser.uid) {
        return;
    }

    const following =
        button.classList.toggle("following");

    button.textContent =
        following ? "Following" : "Follow";

    showToast(
        following
            ? "Following selected."
            : "Follow cancelled."
    );
}


// ============================================================
// AVATAR
// ============================================================

function createAvatar(name) {

    const letter = String(name || "I")
        .trim()
        .charAt(0)
        .toUpperCase();

    const svg = `
        <svg xmlns="http://www.w3.org/2000/svg"
             width="100"
             height="100"
             viewBox="0 0 100 100">

            <rect width="100" height="100"
                  rx="50" fill="#101014"/>

            <circle cx="50" cy="50" r="46"
                    fill="none"
                    stroke="#e6bd62"
                    stroke-width="2"/>

            <text x="50" y="63"
                  text-anchor="middle"
                  font-family="Arial"
                  font-size="43"
                  font-weight="700"
                  fill="#f8d987">${letter}</text>
        </svg>
    `;

    return (
        "data:image/svg+xml;charset=UTF-8," +
        encodeURIComponent(svg)
    );
}


// ============================================================
// INITIALIZE
// ============================================================

setupTopNavigation();

console.log("IQRANIX Reels initialized.");

console.log("Cloudflare Worker:", `${API_BASE}/upload`);

console.log("Bunny Library:", BUNNY_LIBRARY_ID);

console.log("Bunny CDN:", BUNNY_CDN_HOSTNAME);
