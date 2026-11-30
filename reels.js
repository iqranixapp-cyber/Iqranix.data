
// ============================================================
// IQRANIX REELS
// Bunny Stream playback + Cloudflare Worker configuration
// Instagram-style vertical reels feed
// Firebase JS SDK 12.17.1
// ============================================================

import {
    auth,
    db
} from "./firebase-config.js";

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
// LIMITS
// ============================================================

const MAX_FILE_SIZE =
    50 * 1024 * 1024;

const MAX_DURATION_SECONDS =
    180;


// ============================================================
// ELEMENTS
// ============================================================

const feed =
    document.getElementById("reelsFeed");

const backBtn =
    document.getElementById("backBtn");


// ============================================================
// STATE
// ============================================================

let currentUser = null;
let reelObserver = null;


// ============================================================
// SVG ICONS
// ============================================================

const ICONS = {

    video: `
        <svg viewBox="0 0 24 24">
            <rect x="3" y="5" width="18" height="14" rx="3"/>
            <path d="M8 5l2-3h4l2 3"/>
            <path d="M10 9.5l5 3.5-5 3.5z"/>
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
            <path d="M20 11.5a7.5 7.5 0 0 1-8 7.5 9.2 9.2 0 0 1-3.2-.6L4 20l1.6-3.5A7.2 7.2 0 0 1 4 11.5 7.5 7.5 0 0 1 12 4a7.5 7.5 0 0 1 8 7.5Z"/>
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
            <path d="M21 3 10.5 13.5"/>
            <path d="m21 3-7 18-3.5-7.5L3 10.5 21 3Z"/>
        </svg>
    `,

    save: `
        <svg viewBox="0 0 24 24">
            <path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z"/>
        </svg>
    `,

    more: `
        <svg viewBox="0 0 24 24">
            <circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none"/>
            <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/>
            <circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none"/>
        </svg>
    `,

    play: `
        <svg viewBox="0 0 24 24">
            <path d="m8 5 12 7-12 7z"/>
        </svg>
    `,

    volume: `
        <svg viewBox="0 0 24 24">
            <path d="M11 5 6 9H3v6h3l5 4z"/>
            <path d="M15 9a5 5 0 0 1 0 6"/>
            <path d="M18 6a9 9 0 0 1 0 12"/>
        </svg>
    `,

    mute: `
        <svg viewBox="0 0 24 24">
            <path d="M11 5 6 9H3v6h3l5 4z"/>
            <path d="m16 9 5 6m0-6-5 6"/>
        </svg>
    `,

    plus: `
        <svg viewBox="0 0 24 24">
            <path d="M12 5v14M5 12h14"/>
        </svg>
    `,

    flag: `
        <svg viewBox="0 0 24 24">
            <path d="M5 21V4"/>
            <path d="M5 5c4-3 7 3 14 0v9c-7 3-10-3-14 0"/>
        </svg>
    `
};


// ============================================================
// AUTHENTICATION
// ============================================================

onAuthStateChanged(auth, async user => {

    currentUser = user || null;

    if (!currentUser) {

        // Let the Community page handle authentication.
        window.location.replace("community.html");

        return;
    }

    await loadReels();

});


// ============================================================
// LOADING STATE
// ============================================================

function showLoading() {

    feed.innerHTML = `
        <div class="state">

            <div class="state-icon">
                ${ICONS.video}
            </div>

            <h2>Discover Khayr...</h2>

            <p>Loading IQRANIX Reels</p>

        </div>
    `;
}


// ============================================================
// EMPTY STATE
// ============================================================

function showEmptyState() {

    feed.innerHTML = `
        <div class="state">

            <div class="state-icon">
                ${ICONS.video}
            </div>

            <h2>No Reels yet</h2>

            <p>
                Be the first to share something beneficial
                with the IQRANIX community.
            </p>

        </div>
    `;
}


// ============================================================
// ERROR STATE
// ============================================================

function showErrorState(message) {

    feed.innerHTML = `
        <div class="state">

            <div class="state-icon">
                ${ICONS.video}
            </div>

            <h2>Couldn't load Reels</h2>

            <p>${escapeHTML(message)}</p>

        </div>
    `;
}


// ============================================================
// LOAD REELS FROM FIRESTORE
// ============================================================

async function loadReels() {

    showLoading();

    try {

        const reelsQuery = query(
            collection(db, "reels"),
            orderBy("createdAt", "desc"),
            limit(50)
        );

        const snapshot =
            await getDocs(reelsQuery);

        if (snapshot.empty) {

            showEmptyState();

            return;
        }

        feed.innerHTML = "";

        snapshot.forEach(item => {

            const reel = {
                id: item.id,
                ...item.data()
            };

            feed.appendChild(
                createReelCard(reel)
            );

        });

        setupAutoplay();

    } catch (error) {

        console.error(
            "Firestore reels error:",
            error
        );

        showErrorState(error.message);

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

        return buildBunnyPlaybackUrl(
            reel.videoId
        );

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

    const card =
        document.createElement("article");

    card.className = "reel-card";


    // ========================================================
    // VIDEO
    // ========================================================

    const video =
        document.createElement("video");

    video.className = "reel-video";

    video.src = getReelVideoUrl(reel);

    video.muted = true;
    video.defaultMuted = true;
    video.loop = true;
    video.playsInline = true;
    video.preload = "auto";

    video.setAttribute("playsinline", "");
    video.setAttribute("webkit-playsinline", "");


    // ========================================================
    // BUNNY IFRAME FALLBACK
    // ========================================================

    const bunnyPlayer =
        document.createElement("iframe");

    bunnyPlayer.className = "bunny-player";

    bunnyPlayer.allow =
        "autoplay; fullscreen; picture-in-picture";

    bunnyPlayer.setAttribute(
        "allowfullscreen",
        ""
    );

    bunnyPlayer.title = "IQRANIX Reel";


    // ========================================================
    // VIDEO SHADE
    // ========================================================

    const shade =
        document.createElement("div");

    shade.className = "video-shade";


    // ========================================================
    // SOUND HINT
    // ========================================================

    const soundHint =
        document.createElement("div");

    soundHint.className = "sound-hint";

    soundHint.innerHTML = `
        ${ICONS.volume}
        <span>Tap for sound</span>
    `;


    // ========================================================
    // PROCESSING STATE
    // ========================================================

    const processing =
        document.createElement("div");

    processing.className = "processing-state";

    processing.innerHTML = `
        <div class="processing-icon">
            ${ICONS.video}
        </div>

        <span>Preparing video...</span>
    `;


    // ========================================================
    // ERROR STATE
    // ========================================================

    const errorState =
        document.createElement("div");

    errorState.className =
        "video-error-state";

    errorState.innerHTML = `
        <strong>Video unavailable</strong>

        <span>
            This Reel could not be played right now.
        </span>
    `;


    // ========================================================
    // REEL INFORMATION
    // ========================================================

    const info =
        document.createElement("div");

    info.className = "reel-info";


    const user =
        document.createElement("div");

    user.className = "reel-user";


    const avatar =
        document.createElement("img");

    avatar.className = "reel-avatar";

    avatar.src =
        reel.photoURL ||
        createAvatar(reel.displayName || "I");

    avatar.alt = "Creator profile";

    avatar.onerror = () => {

        avatar.src =
            createAvatar(reel.displayName || "I");

    };


    const userDetails =
        document.createElement("div");

    userDetails.className =
        "reel-user-details";


    const username =
        document.createElement("span");

    username.className = "reel-user-name";

    username.textContent =
        reel.displayName ||
        reel.username ||
        "IQRANIX Member";


    const followBtn =
        document.createElement("button");

    followBtn.className = "follow-btn";

    followBtn.type = "button";

    followBtn.textContent = "Follow";

    followBtn.setAttribute(
        "aria-label",
        `Follow ${reel.displayName || "creator"}`
    );

    followBtn.addEventListener("click", event => {

        event.stopPropagation();

        toggleFollow(
            followBtn,
            reel.uid
        );

    });


    userDetails.append(
        username,
        followBtn
    );

    user.append(
        avatar,
        userDetails
    );

    info.appendChild(user);


    // ========================================================
    // CAPTION
    // ========================================================

    if (reel.caption) {

        const caption =
            document.createElement("div");

        caption.className = "reel-caption";

        caption.textContent = reel.caption;

        info.appendChild(caption);

    }


    // ========================================================
    // ACTION COLUMN
    // ========================================================

    const actions =
        document.createElement("div");

    actions.className = "reel-actions";


    // LIKE
    const likeGroup = createAction(
        ICONS.heart,
        formatCount(reel.likes || 0),
        "Like Reel"
    );

    likeGroup.button.addEventListener("click", event => {

        event.stopPropagation();

        const active =
            likeGroup.button.classList.toggle("active");

        likeGroup.button.innerHTML =
            active
                ? ICONS.heartFilled
                : ICONS.heart;

        const currentLikes =
            Number(reel.likes || 0);

        const nextLikes =
            Math.max(0, currentLikes + (active ? 1 : -1));

        reel.likes = nextLikes;

        likeGroup.count.textContent =
            formatCount(nextLikes);

    });


    // COMMENTS
    const commentGroup = createAction(
        ICONS.comment,
        formatCount(reel.commentsCount || 0),
        "Comments"
    );

    commentGroup.button.addEventListener("click", event => {

        event.stopPropagation();

        alert("Reel comments will be available soon.");

    });


    // REPOST
    const repostGroup = createAction(
        ICONS.repost,
        formatCount(reel.reposts || 0),
        "Repost"
    );

    repostGroup.button.addEventListener("click", event => {

        event.stopPropagation();

        const active =
            repostGroup.button.classList.toggle("active");

        repostGroup.count.textContent =
            active ? "1" : formatCount(reel.reposts || 0);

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

        const active =
            saveGroup.button.classList.toggle("active");

        saveGroup.button.innerHTML =
            active ? ICONS.save : ICONS.save;

        alert(
            active
                ? "Reel saved on this screen."
                : "Reel removed from saved state."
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

        showMoreOptions(reel);

    });


    actions.append(
        likeGroup.wrapper,
        commentGroup.wrapper,
        repostGroup.wrapper,
        shareGroup.wrapper,
        saveGroup.wrapper,
        moreGroup.wrapper
    );


    // ========================================================
    // APPEND ELEMENTS
    // ========================================================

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
    // VIDEO ERROR - BUNNY FALLBACK
    // ========================================================

    video.addEventListener("error", () => {

        console.warn(
            "Direct Bunny playback failed:",
            getReelVideoUrl(reel)
        );

        if (reel.videoId) {

            card.classList.add("bunny-fallback");

            bunnyPlayer.src =
                buildBunnyEmbedUrl(reel.videoId);

            processing.classList.remove("visible");

            errorState.classList.remove("visible");

            return;
        }

        processing.classList.remove("visible");

        errorState.classList.add("visible");

    });


    // ========================================================
    // SOUND CONTROL
    // ========================================================

    let soundEnabled = false;

    card.addEventListener("click", event => {

        if (
            event.target.closest(".reel-action") ||
            event.target.closest(".follow-btn")
        ) {
            return;
        }

        if (
            card.classList.contains("bunny-fallback")
        ) {
            return;
        }

        soundEnabled = !soundEnabled;

        video.muted = !soundEnabled;
        video.defaultMuted = !soundEnabled;

        if (soundEnabled) {

            video.play().catch(() => {});

            soundHint.innerHTML = `
                ${ICONS.volume}
                <span>Sound on</span>
            `;

        } else {

            soundHint.innerHTML = `
                ${ICONS.mute}
                <span>Sound off</span>
            `;

        }

        soundHint.classList.add("visible");

        setTimeout(() => {

            soundHint.classList.remove("visible");

        }, 1200);

    });


    // ========================================================
    // INITIAL SOUND MESSAGE
    // ========================================================

    video.addEventListener("playing", () => {

        if (!soundEnabled) {

            soundHint.classList.add("visible");

            setTimeout(() => {

                soundHint.classList.remove("visible");

            }, 2200);

        }

    });


    return card;

}


// ============================================================
// ACTION CREATOR
// ============================================================

function createAction(icon, count, label) {

    const wrapper =
        document.createElement("div");

    wrapper.className = "action-group";


    const button =
        document.createElement("button");

    button.type = "button";

    button.className = "reel-action";

    button.innerHTML = icon;

    button.setAttribute("aria-label", label);


    const countElement =
        document.createElement("span");

    countElement.className = "action-count";


    if (count !== null && count !== undefined) {

        countElement.textContent = count;

    } else {

        countElement.style.display = "none";

    }


    wrapper.append(
        button,
        countElement
    );

    return {
        wrapper,
        button,
        count: countElement
    };

}


// ============================================================
// AUTOPLAY - PLAY THE VISIBLE REEL
// ============================================================

function setupAutoplay() {

    const cards =
        document.querySelectorAll(".reel-card");

    if (!("IntersectionObserver" in window)) {
        return;
    }

    if (reelObserver) {
        reelObserver.disconnect();
    }

    reelObserver = new IntersectionObserver(entries => {

        entries.forEach(entry => {

            const card = entry.target;

            const video =
                card.querySelector(".reel-video");

            if (!video) return;

            if (card.classList.contains("bunny-fallback")) {
                return;
            }

            if (
                entry.isIntersecting &&
                entry.intersectionRatio >= 0.65
            ) {

                video.play().catch(error => {

                    console.log(
                        "Autoplay blocked:",
                        error
                    );

                });

            } else {

                video.pause();

                video.currentTime = 0;

            }

        });

    }, {
        threshold: [0, 0.65, 1]
    });


    cards.forEach(card => {

        reelObserver.observe(card);

    });

}


// ============================================================
// FOLLOW
// ============================================================

function toggleFollow(button, uid) {

    if (!currentUser) return;

    if (!uid || uid === currentUser.uid) return;

    const following =
        button.classList.toggle("following");

    button.textContent =
        following ? "Following" : "Follow";

    // UI only for now.
    // Connect to your Firestore follow system later.

}


// ============================================================
// SHARE REEL
// ============================================================

async function shareReel(reel) {

    const shareUrl =
        window.location.href;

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
                console.warn("Share failed:", error);
            }

        }

        return;

    }


    try {

        await navigator.clipboard.writeText(shareUrl);

        alert("Reel link copied.");

    } catch {

        alert(shareUrl);

    }

}


// ============================================================
// MORE OPTIONS
// ============================================================

function showMoreOptions(reel) {

    const choice = prompt(
        "IQRANIX REELS\n\n" +
        "1. Copy Reel link\n" +
        "2. Report Reel\n" +
        "3. Cancel"
    );

    if (choice === "1") {

        shareReel(reel);

    } else if (choice === "2") {

        alert(
            "Thank you. The reporting feature will be connected soon."
        );

    }

}


// ============================================================
// AVATAR FALLBACK
// ============================================================

function createAvatar(name) {

    const letter =
        String(name || "I")
            .trim()
            .charAt(0)
            .toUpperCase();

    const svg = `
        <svg
            xmlns="http://www.w3.org/2000/svg"
            width="100"
            height="100"
            viewBox="0 0 100 100"
        >

            <rect
                width="100"
                height="100"
                rx="50"
                fill="#101014"
            />

            <circle
                cx="50"
                cy="50"
                r="46"
                fill="none"
                stroke="#e6bd62"
                stroke-width="2"
            />

            <text
                x="50"
                y="63"
                text-anchor="middle"
                font-family="Arial"
                font-size="43"
                font-weight="700"
                fill="#f8d987"
            >
                ${letter}
            </text>

        </svg>
    `;

    return (
        "data:image/svg+xml;charset=UTF-8," +
        encodeURIComponent(svg)
    );

}


// ============================================================
// FORMAT COUNTS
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
// ESCAPE HTML
// ============================================================

function escapeHTML(value) {

    const div =
        document.createElement("div");

    div.textContent = String(value);

    return div.innerHTML;

}


// ============================================================
// BACK BUTTON
// ============================================================

backBtn.addEventListener("click", () => {

    window.location.href = "community.html";

});


// ============================================================
// INITIALIZATION
// ============================================================

console.log("IQRANIX Reels initialized.");

console.log(
    "Cloudflare Worker:",
    `${API_BASE}/upload`
);

console.log(
    "Bunny Library:",
    BUNNY_LIBRARY_ID
);

console.log(
    "Bunny CDN:",
    BUNNY_CDN_HOSTNAME
);
