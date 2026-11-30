
// ============================================================
// IQRANIX REELS
// Instagram-inspired full-screen Reels feed
// Firebase JS SDK 12.17.1
// Bunny Stream playback preserved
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
    limit
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


// ============================================================
// CONFIGURATION
// ============================================================

const API_BASE =
    "https://iqranix-reels-api.athmanbilal16.workers.dev";

const BUNNY_LIBRARY_ID =
    "728760";

const BUNNY_CDN_HOSTNAME =
    "vz-6b8c98ef-d07c-cdn.net";


// ============================================================
// ELEMENTS
// ============================================================

const feed = document.getElementById("reelsFeed");

const addReelBtn =
    document.getElementById("addReelBtn");

const reelsTab =
    document.getElementById("reelsTab");

const friendsTab =
    document.getElementById("friendsTab");

const notificationsBtn =
    document.getElementById("reelsNotificationsBtn");


// ============================================================
// STATE
// ============================================================

let currentUser = null;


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

    repost: `
        <svg viewBox="0 0 24 24">
            <path d="m17 3 4 4-4 4"/>
            <path d="M3 11V9a2 2 0 0 1 2-2h16"/>
            <path d="m7 21-4-4 4-4"/>
            <path d="M21 13v2a2 2 0 0 1-2 2H3"/>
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
            z-index:9999;
            background:rgba(20,20,24,.95);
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

    feed.innerHTML = "";

    const state = document.createElement("div");

    state.className = "state";

    state.innerHTML = `
        <div class="state-icon">
            ${ICONS.video}
        </div>
    `;

    const heading = document.createElement("h2");

    heading.textContent = title;

    const paragraph = document.createElement("p");

    paragraph.textContent = message;

    state.append(heading, paragraph);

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
            error.message || "Please try again later."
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


    // ========================================================
    // USER INFORMATION
    // ========================================================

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


    // ========================================================
    // ACTION COLUMN
    // ========================================================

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


    // REPOST

    const repostGroup = createAction(
        ICONS.repost,
        reel.reposts || 0,
        "Repost"
    );

    repostGroup.button.addEventListener("click", event => {

        event.stopPropagation();

        const active =
            repostGroup.button.classList.toggle("active");

        showToast(
            active ? "Repost selected." : "Repost cancelled."
        );
    });


    // SHARE

    const shareGroup = createAction(
        ICONS.share,
        null,
        "Share Reel"
    );

    shareGroup.button.addEventListener("click", async event => {

        event.stopPropagation();

        await shareReel(reel);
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


    actions.append(
        likeGroup.wrapper,
        commentGroup.wrapper,
        repostGroup.wrapper,
        shareGroup.wrapper,
        saveGroup.wrapper,
        moreGroup.wrapper
    );


    // APPEND ALL ELEMENTS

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


    // ========================================================
    // VIDEO READY
    // ========================================================

    video.addEventListener("loadeddata", () => {

        processing.classList.remove("visible");

        errorState.classList.remove("visible");
    });

    video.addEventListener("canplay", () => {

        processing.classList.remove("visible");
    });


    // ========================================================
    // VIDEO ERROR
    // ========================================================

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


    // ========================================================
    // SOUND CONTROL
    // ========================================================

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
// SHARE REEL
// ============================================================

async function shareReel(reel) {

    const url = new URL(window.location.href);

    url.searchParams.set("reel", reel.id);

    const shareUrl = url.toString();

    const shareData = {
        title: "IQRANIX Reel",
        text:
            reel.caption ||
            "Watch this beneficial Reel on IQRANIX.",
        url: shareUrl
    };

    if (navigator.share) {

        try {

            await navigator.share(shareData);

        } catch (error) {

            if (error.name !== "AbortError") {
                console.error("Share failed:", error);
            }
        }

        return;
    }

    try {

        await navigator.clipboard.writeText(shareUrl);

        showToast("Reel link copied.");

    } catch {

        showToast(shareUrl);
    }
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
