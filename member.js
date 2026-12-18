
/* =========================================================
   IQRANIX — PUBLIC MEMBER PROFILE
   Complete replacement | Firebase SDK 12.17.1

   FEATURES:
   - Shared follow-service.js relationship source
   - Live followers and following totals
   - Visible Firestore count diagnostics
   - Counts remain visible if a listener fails
   - Followers and Following account navigation
   - Community posts use mediaUrl / mediaType / videoId
   - Bunny Stream Reels use iframeUrl / libraryId / videoId
   - Posts and Reels open in an in-page viewer
========================================================= */

import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    doc, getDoc, getDocs, collection, collectionGroup,
    query, where, limit, onSnapshot
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

import { auth, db } from "./firebase-config.js";
import { setFollowing, subscribeToFollowing } from "./follow-service.js";

const $ = id => document.getElementById(id);

const elements = {
    backButton: $("memberBackButton"),
    moreButton: $("memberMoreButton"),
    moreMenu: $("memberMoreMenu"),
    shareButton: $("shareMemberButton"),
    reportButton: $("reportMemberButton"),
    avatar: $("memberAvatar"),
    avatarFallback: $("memberAvatarFallback"),
    name: $("memberName"),
    username: $("memberUsername"),
    bio: $("memberBio"),
    postsCount: $("memberPostsCount"),
    followersCount: $("memberFollowersCount"),
    followingCount: $("memberFollowingCount"),
    followButton: $("memberFollowButton"),
    messageButton: $("memberMessageButton"),
    actionStatus: $("memberActionStatus"),
    tabs: document.querySelectorAll(".member-content-tab"),
    postsPanel: $("memberPostsPanel"),
    reelsPanel: $("memberReelsPanel"),
    postsGrid: $("memberPostsGrid"),
    reelsGrid: $("memberReelsGrid"),
    pageStatus: $("memberPageStatus"),
    statusIcon: $("memberStatusIcon"),
    statusText: $("memberStatusText"),
    retryButton: $("memberRetryButton")
};

const params = new URLSearchParams(location.search);
const memberUid = params.get("uid");

let currentUser = null;
let memberData = null;
let memberIsFollowing = false;
let memberIsPrivate = false;

let memberPosts = [];
let memberReels = [];

let memberFollowersTotal = null;
let memberFollowingTotal = null;

let memberFollowersError = "";
let memberFollowingError = "";

let stopFollowStatus = null;
let stopFollowersCount = null;
let stopFollowingCount = null;

let followRequestRunning = false;
let loadingProfile = false;
let profileLoadVersion = 0;

let profilePictureLoader = null;
let contentAccessState = null;


/* =========================================================
   GENERAL HELPERS
========================================================= */

function setText(el, value) {
    if (el) el.textContent = value ?? "";
}

function formatCount(value) {
    const n = Number(value) || 0;

    if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
    if (n >= 1e3) return (n / 1e3).toFixed(1) + "K";

    return n.toLocaleString();
}

function safeURL(value) {
    if (typeof value !== "string" || !value.trim()) return "";

    try {
        const u = new URL(value.trim());

        return ["https:", "http:"].includes(u.protocol)
            ? u.href
            : "";
    } catch {
        return "";
    }
}

function showActionMessage(message) {
    setText(elements.actionStatus, message);
}

function showPageStatus(message, type = "loading") {
    elements.pageStatus?.classList.remove("hidden");

    setText(elements.statusText, message);

    elements.retryButton?.classList.toggle(
        "hidden",
        type === "loading"
    );

    if (elements.statusIcon) {
        elements.statusIcon.className = type === "loading"
            ? "fa-solid fa-circle-notch fa-spin"
            : "fa-solid fa-circle-exclamation";
    }
}

function hidePageStatus() {
    elements.pageStatus?.classList.add("hidden");
}

function stopFollowListeners() {
    [
        stopFollowStatus,
        stopFollowersCount,
        stopFollowingCount
    ].forEach(fn => {
        if (typeof fn === "function") fn();
    });

    stopFollowStatus = null;
    stopFollowersCount = null;
    stopFollowingCount = null;
}


/* =========================================================
   AVATAR AND PROFILE INFORMATION
========================================================= */

function showAvatarFallback() {
    if (elements.avatar) {
        elements.avatar.hidden = true;
        elements.avatar.removeAttribute("src");
    }

    if (elements.avatarFallback) {
        elements.avatarFallback.hidden = false;
    }
}

function preloadMemberAvatar(value) {
    const url = safeURL(value);

    if (!url) return showAvatarFallback();

    if (profilePictureLoader) {
        profilePictureLoader.onload = null;
        profilePictureLoader.onerror = null;
    }

    const loader = new Image();
    profilePictureLoader = loader;

    loader.fetchPriority = "high";
    loader.decoding = "async";

    loader.onload = async () => {
        if (profilePictureLoader !== loader) return;

        try {
            await loader.decode?.();
        } catch {}

        if (profilePictureLoader !== loader || !elements.avatar) return;

        elements.avatar.src = url;
        elements.avatar.hidden = false;
        elements.avatar.style.display = "block";

        if (elements.avatarFallback) {
            elements.avatarFallback.hidden = true;
        }
    };

    loader.onerror = () => {
        if (profilePictureLoader === loader) {
            showAvatarFallback();
        }
    };

    loader.src = url;
}

function getMemberAvatarURL(d) {
    return d.photoURL ||
        d.photoUrl ||
        d.avatar ||
        d.avatarURL ||
        d.profilePicture ||
        d.profileImage ||
        d.imageURL ||
        d.image ||
        "";
}

function getMemberName(d) {
    return d.displayName ||
        d.fullName ||
        d.name ||
        d.username ||
        "IQRANIX Member";
}

function getMemberUsername(d) {
    return "@" + String(
        d.username || d.userName || "member"
    ).replace(/^@/, "");
}


/* =========================================================
   FOLLOW BUTTON
========================================================= */

function updateFollowButton() {
    const b = elements.followButton;

    if (!b) return;

    b.classList.toggle("following", memberIsFollowing);

    b.innerHTML = memberIsFollowing
        ? '<i class="fa-solid fa-user-check"></i><span>Following</span>'
        : '<i class="fa-solid fa-user-plus"></i><span>Follow</span>';

    b.setAttribute("aria-pressed", String(memberIsFollowing));
    b.disabled = followRequestRunning;
}


/* =========================================================
   COUNT DIAGNOSTICS
========================================================= */

function ensureStatsDiagnostic() {
    let panel = $("memberStatsDiagnostic");

    if (panel) return panel;

    panel = document.createElement("div");
    panel.id = "memberStatsDiagnostic";
    panel.setAttribute("role", "status");
    panel.setAttribute("aria-live", "polite");

    panel.style.cssText = `
        display:none;
        width:100%;
        box-sizing:border-box;
        margin:10px 0;
        padding:10px 12px;
        border-radius:10px;
        background:#fff4e8;
        border:1px solid #e7c99c;
        color:#714b21;
        font-size:12px;
        line-height:1.5;
        overflow-wrap:anywhere;
    `;

    const statsItem = elements.followersCount?.closest(".member-stat-item");
    const statsContainer = statsItem?.parentElement;

    if (statsContainer?.parentElement) {
        statsContainer.parentElement.insertBefore(
            panel,
            statsContainer.nextSibling
        );
    } else {
        document.body.appendChild(panel);
    }

    return panel;
}

function updateStatsDiagnostic() {
    const panel = ensureStatsDiagnostic();

    const errors = [];

    if (memberFollowersError) {
        errors.push("Followers: " + memberFollowersError);
    }

    if (memberFollowingError) {
        errors.push("Following: " + memberFollowingError);
    }

    if (!errors.length) {
        panel.style.display = "none";
        panel.textContent = "";
        return;
    }

    panel.style.display = "block";
    panel.textContent = "Statistics loading issue — " + errors.join(" | ");
}

function describeFirestoreError(error) {
    const code = error?.code || "unknown";
    const message = error?.message || "No additional error message.";

    return `${code}: ${message}`;
}

function updateMemberStatistics() {
    if (!memberData) return;

    setText(
        elements.followersCount,
        memberFollowersTotal === null
            ? "—"
            : formatCount(memberFollowersTotal)
    );

    setText(
        elements.followingCount,
        memberFollowingTotal === null
            ? "—"
            : formatCount(memberFollowingTotal)
    );

    setText(
        elements.postsCount,
        formatCount(memberPosts.length)
    );

    updateStatsDiagnostic();
}


/* =========================================================
   LIVE FOLLOW STATUS
========================================================= */

function startFollowStatusSync() {
    if (
        !currentUser ||
        !memberUid ||
        currentUser.uid === memberUid
    ) return;

    stopFollowStatus?.();

    stopFollowStatus = subscribeToFollowing(
        currentUser.uid,
        memberUid,

        async state => {
            const changed =
                memberIsFollowing !== Boolean(state);

            memberIsFollowing = Boolean(state);

            updateFollowButton();

            if (memberIsPrivate && changed && memberData) {
                if (memberIsFollowing) {
                    if (contentAccessState !== "open") {
                        contentAccessState = "open";
                        await loadMemberContent();
                    }
                } else {
                    contentAccessState = "closed";
                    showPrivateProfile();
                }
            }
        },

        error => {
            console.error("Follow status listener:", error);
        }
    );
}


/* =========================================================
   LIVE FOLLOWERS AND FOLLOWING COUNTS

   Followers:
   Search every following subcollection for documents
   whose followingUid matches this member.

   Following:
   Read this member's own following subcollection.

   IMPORTANT:
   Errors no longer erase the last successful count.
========================================================= */

function startMemberStatisticsSync() {
    if (!memberUid) return;

    stopFollowersCount?.();
    stopFollowingCount?.();

    memberFollowersError = "";
    memberFollowingError = "";

    updateStatsDiagnostic();

    const incoming = query(
        collectionGroup(db, "following"),
        where("followingUid", "==", memberUid)
    );

    const outgoing = collection(
        db,
        "follows",
        memberUid,
        "following"
    );

    stopFollowersCount = onSnapshot(
        incoming,

        snap => {
            memberFollowersTotal = snap.size;
            memberFollowersError = "";

            updateMemberStatistics();

            console.log(
                "IQRANIX followers count:",
                memberFollowersTotal
            );
        },

        error => {
            console.error(
                "Followers count query failed:",
                error.code,
                error.message,
                error
            );

            memberFollowersError =
                describeFirestoreError(error);

            // Preserve the last successfully received count.
            updateMemberStatistics();
        }
    );

    stopFollowingCount = onSnapshot(
        outgoing,

        snap => {
            memberFollowingTotal = snap.size;
            memberFollowingError = "";

            updateMemberStatistics();

            console.log(
                "IQRANIX following count:",
                memberFollowingTotal
            );
        },

        error => {
            console.error(
                "Following count query failed:",
                error.code,
                error.message,
                error
            );

            memberFollowingError =
                describeFirestoreError(error);

            // Preserve the last successfully received count.
            updateMemberStatistics();
        }
    );
}


/* =========================================================
   LOAD MEMBER PROFILE
========================================================= */

async function loadMemberProfile() {
    if (!memberUid) {
        throw new Error("No member ID was provided.");
    }

    const version = ++profileLoadVersion;

    showPageStatus("Loading member profile...");

    const snap = await getDoc(
        doc(db, "users", memberUid)
    );

    if (version !== profileLoadVersion) return;

    if (!snap.exists()) {
        throw new Error("This member account could not be found.");
    }

    memberData = snap.data();

    if (
        memberData.disabled === true ||
        memberData.deleted === true
    ) {
        throw new Error("This member profile is unavailable.");
    }

    if (memberUid === currentUser.uid) {
        location.replace("account.html");
        return;
    }

    memberIsPrivate =
        memberData.isPrivate === true ||
        memberData.private === true ||
        memberData.privateAccount === true;

    contentAccessState = null;

    preloadMemberAvatar(getMemberAvatarURL(memberData));

    setText(elements.name, getMemberName(memberData));
    setText(elements.username, getMemberUsername(memberData));

    setText(
        elements.bio,
        memberData.bio || memberData.about || ""
    );

    if (elements.messageButton) {
        elements.messageButton.disabled = false;
    }

    // Resolve initial follow state.
    const relationship = await getDoc(
        doc(
            db,
            "follows",
            currentUser.uid,
            "following",
            memberUid
        )
    );

    if (version !== profileLoadVersion) return;

    memberIsFollowing = relationship.exists();

    updateFollowButton();

    startFollowStatusSync();
    startMemberStatisticsSync();

    hidePageStatus();

    if (memberIsPrivate && !memberIsFollowing) {
        contentAccessState = "closed";
        showPrivateProfile();
        return;
    }

    contentAccessState = "open";

    await loadMemberContent();
}


/* =========================================================
   PRIVATE PROFILE
========================================================= */

function showPrivateProfile() {
    memberPosts = [];
    memberReels = [];

    renderMessage(
        elements.postsGrid,
        "fa-solid fa-lock",
        "Private profile",
        "Follow this member to request access to their posts and Reels."
    );

    renderMessage(
        elements.reelsGrid,
        "fa-solid fa-lock",
        "Private content",
        "This member's Reels are available to approved followers."
    );

    updateMemberStatistics();
}

function renderMessage(
    grid,
    iconClass,
    headingText,
    descriptionText
) {
    if (!grid) return;

    grid.innerHTML = "";

    const box = document.createElement("div");
    box.className = "member-empty-state";

    const icon = document.createElement("i");
    icon.className = iconClass;

    const heading = document.createElement("h3");
    heading.textContent = headingText;

    const p = document.createElement("p");
    p.textContent = descriptionText;

    box.append(icon, heading, p);
    grid.appendChild(box);
}

function renderEmptyContent(grid, type) {
    renderMessage(
        grid,

        type === "posts"
            ? "fa-regular fa-images"
            : "fa-solid fa-clapperboard",

        type === "posts"
            ? "No posts yet"
            : "No Reels yet",

        type === "posts"
            ? "This member has not shared any posts yet."
            : "This member has not shared any Reels yet."
    );
}


/* =========================================================
   LOAD POSTS AND REELS
========================================================= */

async function loadMemberPosts() {
    const q = query(
        collection(db, "posts"),
        where("uid", "==", memberUid),
        limit(100)
    );

    const snap = await getDocs(q);

    memberPosts = snap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter(p =>
            p.isPrivate !== true &&
            p.private !== true
        )
        .sort((a, b) =>
            toMillis(b.createdAt) - toMillis(a.createdAt)
        );

    renderMemberPosts();
}

async function loadMemberReels() {
    const q = query(
        collection(db, "reels"),
        where("uid", "==", memberUid),
        limit(100)
    );

    const snap = await getDocs(q);

    memberReels = snap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter(r =>
            r.isPrivate !== true &&
            r.private !== true &&
            r.feedHidden !== true
        )
        .sort((a, b) =>
            toMillis(b.createdAt) - toMillis(a.createdAt)
        );

    renderMemberReels();
}

function toMillis(value) {
    if (!value) return 0;

    if (typeof value.toMillis === "function") {
        return value.toMillis();
    }

    if (value.seconds) {
        return value.seconds * 1000;
    }

    const parsed = new Date(value).getTime();

    return Number.isFinite(parsed) ? parsed : 0;
}


/* =========================================================
   POST AND REEL MEDIA
========================================================= */

function getPostImage(post) {
    return post.mediaUrl ||
        post.imageUrl ||
        post.imageURL ||
        post.image ||
        post.photoURL ||
        post.photoUrl ||
        post.thumbnailUrl ||
        "";
}

function getPostVideoURL(post) {
    if (post.videoId && post.libraryId) {
        return `https://iframe.mediadelivery.net/embed/${encodeURIComponent(post.libraryId)}/${encodeURIComponent(post.videoId)}`;
    }

    return safeURL(post.videoUrl || post.mediaUrl || "");
}

function getReelThumbnail(reel) {
    const explicit =
        reel.thumbnailUrl ||
        reel.thumbnail ||
        reel.coverUrl ||
        reel.posterUrl ||
        reel.imageUrl ||
        "";

    if (explicit) return safeURL(explicit);

    const host = String(
        reel.cdnHostname || ""
    ).replace(/^https?:\/\//, "").replace(/\/$/, "");

    if (host && reel.videoId) {
        return safeURL(
            `https://${host}/${encodeURIComponent(reel.videoId)}/thumbnail.jpg`
        );
    }

    return "";
}

function getReelEmbedURL(reel) {
    if (reel.iframeUrl) {
        return safeURL(reel.iframeUrl);
    }

    if (reel.videoId && reel.libraryId) {
        return `https://iframe.mediadelivery.net/embed/${encodeURIComponent(reel.libraryId)}/${encodeURIComponent(reel.videoId)}`;
    }

    return safeURL(reel.videoUrl || "");
}


/* =========================================================
   CONTENT CARDS
========================================================= */

function createCard(item, type) {
    const card = document.createElement("button");

    card.type = "button";

    card.className = type === "post"
        ? "member-post-item"
        : "member-reel-item";

    card.dataset.contentId = item.id;

    card.setAttribute(
        "aria-label",
        type === "post" ? "Open post" : "Play Reel"
    );

    card.addEventListener("click", () => {
        openContentViewer(item, type);
    });

    const imageURL = type === "post"
        ? safeURL(getPostImage(item))
        : getReelThumbnail(item);

    const isVideo =
        type === "reel" ||
        item.mediaType === "video" ||
        Boolean(item.videoId);

    if (imageURL) {
        const image = document.createElement("img");

        image.src = imageURL;
        image.alt = type === "post"
            ? "Post media"
            : "Reel thumbnail";

        image.loading = "lazy";
        image.decoding = "async";

        image.onerror = () => {
            image.remove();
            card.classList.add("media-unavailable");
        };

        card.appendChild(image);
    } else {
        const placeholder = document.createElement("div");
        placeholder.className = "member-card-placeholder";

        const icon = document.createElement("i");

        icon.className = isVideo
            ? "fa-solid fa-circle-play"
            : "fa-regular fa-file-lines";

        placeholder.appendChild(icon);

        const label = document.createElement("span");

        label.textContent = type === "reel"
            ? "Play Reel"
            : (
                item.text
                    ? item.text.slice(0, 90)
                    : isVideo
                        ? "Video post"
                        : "View post"
            );

        placeholder.appendChild(label);
        card.appendChild(placeholder);
    }

    if (isVideo) {
        const play = document.createElement("span");

        play.className = "member-card-play";
        play.innerHTML = '<i class="fa-solid fa-play"></i>';

        card.appendChild(play);
    }

    return card;
}

function renderMemberPosts() {
    const grid = elements.postsGrid;

    if (!grid) return;

    grid.innerHTML = "";

    if (!memberPosts.length) {
        return renderEmptyContent(grid, "posts");
    }

    const fragment = document.createDocumentFragment();

    memberPosts.forEach(post => {
        fragment.appendChild(createCard(post, "post"));
    });

    grid.appendChild(fragment);
}

function renderMemberReels() {
    const grid = elements.reelsGrid;

    if (!grid) return;

    grid.innerHTML = "";

    if (!memberReels.length) {
        return renderEmptyContent(grid, "reels");
    }

    const fragment = document.createDocumentFragment();

    memberReels.forEach(reel => {
        fragment.appendChild(createCard(reel, "reel"));
    });

    grid.appendChild(fragment);
}

async function loadMemberContent() {
    if (memberIsPrivate && !memberIsFollowing) {
        contentAccessState = "closed";
        return showPrivateProfile();
    }

    renderMessage(
        elements.postsGrid,
        "fa-solid fa-circle-notch fa-spin",
        "Loading posts",
        "Please wait..."
    );

    renderMessage(
        elements.reelsGrid,
        "fa-solid fa-circle-notch fa-spin",
        "Loading Reels",
        "Please wait..."
    );

    const results = await Promise.allSettled([
        loadMemberPosts(),
        loadMemberReels()
    ]);

    results.forEach((r, i) => {
        if (r.status === "rejected") {
            console.error(
                i ? "Reels load failed:" : "Posts load failed:",
                r.reason
            );
        }
    });

    updateMemberStatistics();
}


/* =========================================================
   IN-PAGE POST / REEL VIEWER
========================================================= */

function ensureViewer() {
    let modal = $("memberContentViewer");

    if (modal) return modal;

    modal = document.createElement("div");

    modal.id = "memberContentViewer";
    modal.className = "member-overlay";

    modal.innerHTML = `
        <div class="member-viewer"
             role="dialog"
             aria-modal="true"
             aria-label="Community content">

            <button type="button"
                    class="member-overlay-close"
                    aria-label="Close">

                <i class="fa-solid fa-xmark"></i>
            </button>

            <div class="member-viewer-body"></div>
        </div>
    `;

    document.body.appendChild(modal);

    modal.addEventListener("click", e => {
        if (
            e.target === modal ||
            e.target.closest(".member-overlay-close")
        ) {
            closeViewer();
        }
    });

    return modal;
}

function openContentViewer(item, type) {
    const modal = ensureViewer();

    const body = modal.querySelector(".member-viewer-body");

    body.innerHTML = "";

    const heading = document.createElement("h3");

    heading.textContent = type === "reel"
        ? "Reel"
        : "Post";

    body.appendChild(heading);

    const text = String(
        item.caption || item.text || ""
    ).trim();

    if (type === "reel") {
        const src = getReelEmbedURL(item);

        if (src) {
            const frame = document.createElement("iframe");

            frame.src = src;
            frame.title = "IQRANIX Reel";

            frame.allow =
                "accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen";

            frame.allowFullscreen = true;

            body.appendChild(frame);
        } else {
            const p = document.createElement("p");

            p.textContent =
                "This Reel is still processing or its video is unavailable.";

            body.appendChild(p);
        }
    } else if (
        item.mediaType === "video" ||
        item.videoId
    ) {
        const src = getPostVideoURL(item);

        if (src && src.includes("iframe.mediadelivery.net")) {
            const frame = document.createElement("iframe");

            frame.src = src;
            frame.title = "IQRANIX video post";

            frame.allow =
                "autoplay; encrypted-media; picture-in-picture; fullscreen";

            frame.allowFullscreen = true;

            body.appendChild(frame);
        } else if (src) {
            const video = document.createElement("video");

            video.src = src;
            video.controls = true;
            video.playsInline = true;

            body.appendChild(video);
        } else {
            const p = document.createElement("p");

            p.textContent = "This video is unavailable.";

            body.appendChild(p);
        }
    } else {
        const src = safeURL(getPostImage(item));

        if (src) {
            const img = document.createElement("img");

            img.src = src;
            img.alt = "Post image";

            body.appendChild(img);
        }
    }

    if (text) {
        const caption = document.createElement("p");

        caption.className = "member-viewer-caption";
        caption.textContent = text;

        body.appendChild(caption);
    }

    modal.classList.add("open");

    document.body.classList.add("member-modal-open");
}

function closeViewer() {
    $("memberContentViewer")?.classList.remove("open");

    document.body.classList.remove("member-modal-open");

    const body = $("memberContentViewer")
        ?.querySelector(".member-viewer-body");

    if (body) body.innerHTML = "";
}


/* =========================================================
   FOLLOWERS AND FOLLOWING LISTS
========================================================= */

function ensurePeopleModal() {
    let modal = $("memberPeopleModal");

    if (modal) return modal;

    modal = document.createElement("div");

    modal.id = "memberPeopleModal";
    modal.className = "member-overlay";

    modal.innerHTML = `
        <div class="member-people-dialog"
             role="dialog"
             aria-modal="true">

            <div class="member-people-head">

                <h3></h3>

                <button type="button"
                        class="member-overlay-close"
                        aria-label="Close">

                    <i class="fa-solid fa-xmark"></i>
                </button>

            </div>

            <div class="member-people-list">
                <p class="member-list-loading">
                    Loading members...
                </p>
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    modal.addEventListener("click", e => {
        if (
            e.target === modal ||
            e.target.closest(".member-overlay-close")
        ) {
            modal.classList.remove("open");
        }
    });

    return modal;
}


/* =========================================================
   OPEN A PARTICULAR MEMBER PROFILE

   Own account:
   account.html

   Other account:
   member.html?uid=THEIR_UID
========================================================= */

function openPersonProfile(uid) {
    if (!uid) return;

    const modal = $("memberPeopleModal");

    modal?.classList.remove("open");

    if (currentUser && uid === currentUser.uid) {
        location.href = "account.html";
        return;
    }

    location.href =
        "member.html?uid=" + encodeURIComponent(uid);
}


/* =========================================================
   LOAD FOLLOWERS / FOLLOWING PEOPLE
========================================================= */

async function openPeopleList(kind) {
    if (!currentUser || !memberUid) return;

    const modal = ensurePeopleModal();

    const heading = modal.querySelector("h3");
    const list = modal.querySelector(".member-people-list");

    heading.textContent =
        kind === "followers"
            ? "Followers"
            : "Following";

    list.innerHTML = `
        <p class="member-list-loading">
            Loading members...
        </p>
    `;

    modal.classList.add("open");

    try {
        let ids = [];

        if (kind === "following") {
            const snap = await getDocs(
                collection(
                    db,
                    "follows",
                    memberUid,
                    "following"
                )
            );

            ids = snap.docs.map(d => d.id);

        } else {
            const q = query(
                collectionGroup(db, "following"),
                where("followingUid", "==", memberUid),
                limit(300)
            );

            const snap = await getDocs(q);

            ids = [
                ...new Set(
                    snap.docs
                        .map(d =>
                            d.data().followerUid ||
                            d.ref.parent.parent?.id
                        )
                        .filter(Boolean)
                )
            ];
        }

        if (!modal.classList.contains("open")) return;

        if (!ids.length) {
            list.innerHTML = `
                <p class="member-list-empty">
                    No members to show yet.
                </p>
            `;

            return;
        }

        list.innerHTML = "";

        const profiles = await Promise.all(
            ids.map(async uid => {
                try {
                    const s = await getDoc(
                        doc(db, "users", uid)
                    );

                    return s.exists()
                        ? { uid, ...s.data() }
                        : { uid, username: "Member" };

                } catch (e) {
                    console.warn(
                        "Could not load member",
                        uid,
                        e
                    );

                    return {
                        uid,
                        username: "Member"
                    };
                }
            })
        );

        if (!modal.classList.contains("open")) return;

        profiles.forEach(profile => {
            const row = document.createElement("button");

            row.type = "button";
            row.className = "member-person-row";

            row.setAttribute(
                "aria-label",
                "Open " + getMemberName(profile) + " profile"
            );

            const avatar = document.createElement("span");

            avatar.className = "member-person-avatar";

            const photo = safeURL(
                getMemberAvatarURL(profile)
            );

            if (photo) {
                const img = document.createElement("img");

                img.src = photo;
                img.alt = "";
                img.loading = "lazy";

                img.onerror = () => {
                    img.remove();
                    avatar.textContent = "✦";
                };

                avatar.appendChild(img);

            } else {
                avatar.textContent = "✦";
            }

            const info = document.createElement("span");

            info.className = "member-person-info";

            const name = document.createElement("strong");

            name.textContent = getMemberName(profile);

            const username = document.createElement("small");

            username.textContent =
                getMemberUsername(profile);

            info.append(name, username);

            row.append(avatar, info);

            // Every account row opens that person's own profile.
            row.addEventListener("click", () => {
                openPersonProfile(profile.uid);
            });

            list.appendChild(row);
        });

    } catch (error) {
        console.error(
            "Could not load member list:",
            error
        );

        list.innerHTML = `
            <p class="member-list-empty">
                Unable to load this list.
                Please try again.
            </p>
        `;
    }
}


/* =========================================================
   FOLLOW / UNFOLLOW
========================================================= */

async function toggleFollow() {
    if (
        !currentUser ||
        !memberUid ||
        memberUid === currentUser.uid ||
        followRequestRunning
    ) return;

    followRequestRunning = true;

    updateFollowButton();
    showActionMessage("");

    const next = !memberIsFollowing;

    try {
        await setFollowing(
            currentUser.uid,
            memberUid,
            next
        );

        showActionMessage(
            next
                ? "You are now following this member."
                : "You unfollowed this member."
        );

    } catch (error) {
        console.error(
            "Follow operation failed:",
            error
        );

        showActionMessage(
            error.code === "permission-denied"
                ? "Firestore denied this follow request. Check the follow rules."
                : error.message || "Unable to update follow status."
        );

    } finally {
        followRequestRunning = false;
        updateFollowButton();
    }
}


/* =========================================================
   TABS AND MESSAGING
========================================================= */

function activateTab(name) {
    elements.tabs.forEach(tab => {
        tab.classList.toggle(
            "active",
            tab.dataset.tab === name
        );
    });

    elements.postsPanel?.classList.toggle(
        "active",
        name === "posts"
    );

    elements.reelsPanel?.classList.toggle(
        "active",
        name === "reels"
    );
}

function messageMember() {
    if (memberUid) {
        location.href =
            "messages.html?uid=" + encodeURIComponent(memberUid);
    }
}


/* =========================================================
   SHARE AND REPORT
========================================================= */

async function shareMemberProfile() {
    const data = {
        title: getMemberName(memberData || {}),
        text: "View this member's IQRANIX profile.",
        url: location.href
    };

    try {
        if (navigator.share) {
            await navigator.share(data);

        } else if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(location.href);

            showActionMessage("Profile link copied.");

        } else {
            prompt(
                "Copy this profile link:",
                location.href
            );
        }

    } catch (e) {
        if (e.name !== "AbortError") {
            showActionMessage(
                "Unable to share this profile."
            );
        }
    }
}

function reportMember() {
    const subject = encodeURIComponent(
        "IQRANIX Community Account Report"
    );

    const body = encodeURIComponent(
        `I would like to report an IQRANIX community account.\n\nMember UID: ${memberUid}\nUsername: ${memberData?.username || "Unknown"}\n\nReason for report:\n`
    );

    location.href =
        `mailto:iqranix.app@gmail.com?subject=${subject}&body=${body}`;
}


/* =========================================================
   MENU AND NAVIGATION
========================================================= */

function toggleMoreMenu() {
    elements.moreMenu?.classList.toggle("hidden");
}

function closeMoreMenu() {
    elements.moreMenu?.classList.add("hidden");
}

function goBack() {
    if (history.length > 1) {
        history.back();
    } else {
        location.href = "account.html";
    }
}


/* =========================================================
   RETRY PROFILE
========================================================= */

async function retryProfile() {
    if (loadingProfile) return;

    loadingProfile = true;

    try {
        await loadMemberProfile();

    } catch (error) {
        console.error(
            "Member profile loading failed:",
            error
        );

        showPageStatus(
            error.code === "permission-denied"
                ? "You do not have permission to view this profile."
                : error.message || "Unable to load this member profile.",
            "error"
        );

    } finally {
        loadingProfile = false;
    }
}


/* =========================================================
   ACCESSIBLE TAP TARGETS AND OVERLAY STYLES
========================================================= */

function installMemberEnhancements() {
    const style = document.createElement("style");

    style.textContent = `
      .member-stat-item[data-open-list] {
        cursor:pointer;
        user-select:none;
        border-radius:12px;
        transition:background .18s;
      }

      .member-stat-item[data-open-list]:active {
        background:rgba(232,204,145,.18);
      }

      .member-stat-item[data-open-list]:focus-visible {
        outline:2px solid #b99a5b;
        outline-offset:3px;
      }

      .member-content-grid .member-post-item,
      .member-content-grid .member-reel-item {
        position:relative;
        display:block;
        width:100%;
        padding:0;
        border:0;
        overflow:hidden;
        cursor:pointer;
        background:#e9e5dc;
        aspect-ratio:1/1;
        border-radius:12px;
        color:#07172f;
        text-align:left;
      }

      .member-content-grid .member-post-item img,
      .member-content-grid .member-reel-item img {
        display:block;
        width:100%;
        height:100%;
        object-fit:cover;
      }

      .member-card-placeholder {
        width:100%;
        height:100%;
        display:flex;
        flex-direction:column;
        align-items:center;
        justify-content:center;
        gap:10px;
        padding:14px;
        text-align:center;
        color:#07172f;
        background:linear-gradient(145deg,#f4f0e6,#e7e1d3);
        overflow:hidden;
      }

      .member-card-placeholder i {
        font-size:30px;
        color:#b39450;
      }

      .member-card-placeholder span {
        font-size:13px;
        line-height:1.4;
        display:-webkit-box;
        -webkit-line-clamp:4;
        -webkit-box-orient:vertical;
        overflow:hidden;
      }

      .member-card-play {
        position:absolute;
        right:10px;
        top:10px;
        color:#fff;
        background:#07172fcc;
        border-radius:50%;
        width:34px;
        height:34px;
        display:grid;
        place-items:center;
      }

      .member-overlay {
        position:fixed;
        inset:0;
        z-index:9999;
        background:#061329d9;
        display:none;
        align-items:center;
        justify-content:center;
        padding:16px;
      }

      .member-overlay.open {
        display:flex;
      }

      .member-viewer,
      .member-people-dialog {
        position:relative;
        width:min(100%,620px);
        max-height:90dvh;
        overflow:auto;
        background:#fffdf8;
        border-radius:18px;
        padding:18px;
        color:#07172f;
      }

      .member-viewer-body {
        display:flex;
        flex-direction:column;
        align-items:center;
        gap:14px;
      }

      .member-viewer-body h3 {
        align-self:flex-start;
        margin:0;
        font-family:'Playfair Display',serif;
      }

      .member-viewer-body img,
      .member-viewer-body video,
      .member-viewer-body iframe {
        width:100%;
        max-height:72dvh;
        aspect-ratio:9/16;
        object-fit:contain;
        background:#07172f;
        border:0;
        border-radius:12px;
      }

      .member-viewer-body img {
        aspect-ratio:auto;
        max-height:72dvh;
        object-fit:contain;
      }

      .member-viewer-caption {
        align-self:stretch;
        white-space:pre-wrap;
        line-height:1.55;
      }

      .member-overlay-close {
        border:0;
        background:#f1eadc;
        color:#07172f;
        border-radius:50%;
        width:38px;
        height:38px;
        font-size:18px;
        cursor:pointer;
        display:grid;
        place-items:center;
        flex-shrink:0;
      }

      .member-viewer>.member-overlay-close {
        position:sticky;
        top:0;
        margin-left:auto;
        z-index:2;
      }

      .member-people-head {
        display:flex;
        align-items:center;
        justify-content:space-between;
        gap:12px;
        border-bottom:1px solid #e8e1d4;
        padding-bottom:12px;
      }

      .member-people-head h3 {
        margin:0;
        font-family:'Playfair Display',serif;
        font-size:22px;
      }

      .member-people-list {
        padding-top:8px;
        max-height:70dvh;
        overflow:auto;
      }

      .member-person-row {
        width:100%;
        display:flex;
        align-items:center;
        gap:12px;
        padding:11px 4px;
        border:0;
        border-bottom:1px solid #eee8dd;
        background:transparent;
        text-align:left;
        cursor:pointer;
        color:#07172f;
      }

      .member-person-row:active {
        background:#f5f0e6;
      }

      .member-person-avatar {
        width:46px;
        height:46px;
        border-radius:50%;
        overflow:hidden;
        display:grid;
        place-items:center;
        background:#eee5d1;
        color:#9c7d3d;
        flex-shrink:0;
      }

      .member-person-avatar img {
        width:100%;
        height:100%;
        object-fit:cover;
      }

      .member-person-info {
        display:flex;
        flex-direction:column;
        gap:3px;
      }

      .member-person-info small {
        color:#777;
      }

      .member-list-loading,
      .member-list-empty {
        padding:22px;
        text-align:center;
        color:#777;
      }

      body.member-modal-open {
        overflow:hidden;
      }
    `;

    document.head.appendChild(style);

    const statItems = document.querySelectorAll(
        ".member-stat-item"
    );

    statItems.forEach((item, index) => {
        if (index === 1 || index === 2) {
            item.dataset.openList =
                index === 1 ? "followers" : "following";

            item.setAttribute("role", "button");
            item.tabIndex = 0;

            const open = () => {
                openPeopleList(item.dataset.openList);
            };

            item.addEventListener("click", open);

            item.addEventListener("keydown", e => {
                if (
                    e.key === "Enter" ||
                    e.key === " "
                ) {
                    e.preventDefault();
                    open();
                }
            });
        }
    });

    ensureStatsDiagnostic();
}


/* =========================================================
   EVENT LISTENERS
========================================================= */

elements.backButton?.addEventListener(
    "click",
    goBack
);

elements.moreButton?.addEventListener(
    "click",
    toggleMoreMenu
);

elements.shareButton?.addEventListener(
    "click",
    () => {
        closeMoreMenu();
        shareMemberProfile();
    }
);

elements.reportButton?.addEventListener(
    "click",
    () => {
        closeMoreMenu();
        reportMember();
    }
);

elements.followButton?.addEventListener(
    "click",
    toggleFollow
);

elements.messageButton?.addEventListener(
    "click",
    messageMember
);

elements.retryButton?.addEventListener(
    "click",
    retryProfile
);

elements.tabs.forEach(tab => {
    tab.addEventListener("click", () => {
        activateTab(tab.dataset.tab);
    });
});

document.addEventListener("click", event => {
    if (
        elements.moreMenu &&
        !elements.moreMenu.classList.contains("hidden") &&
        !elements.moreMenu.contains(event.target) &&
        !elements.moreButton?.contains(event.target)
    ) {
        closeMoreMenu();
    }
});

document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
        closeMoreMenu();
        closeViewer();

        $("memberPeopleModal")?.classList.remove("open");
    }
});


/* =========================================================
   INITIALIZE
========================================================= */

installMemberEnhancements();

onAuthStateChanged(auth, async user => {
    if (!user) {
        stopFollowListeners();

        const redirect =
            "member.html?uid=" + encodeURIComponent(memberUid || "");

        location.replace(
            "login.html?redirect=" + encodeURIComponent(redirect)
        );

        return;
    }

    if (
        currentUser &&
        currentUser.uid !== user.uid
    ) {
        stopFollowListeners();
    }

    currentUser = user;

    await retryProfile();
});

window.addEventListener(
    "pagehide",
    stopFollowListeners
);
