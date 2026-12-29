/* =========================================================
   IQRANIX — PREMIUM PUBLIC MEMBER PROFILE
   Complete replacement | Firebase SDK 12.17.1

   FEATURES:
   - Live IQRANIX verification badge
   - Firestore verified field as source of truth
   - Live profile updates without refreshing
   - Shared follow-service.js relationship source
   - Live followers and following totals
   - Visible Firestore count diagnostics
   - Followers and Following account navigation
   - Private profile access handling
   - Community posts
   - Bunny Stream Reels
   - In-page posts and Reels viewer
   - Messaging, sharing and reporting
   - Responsive HTML compatibility

   VERIFICATION:
   users/{uid}.verified === true

   IMPORTANT:
   This page only READS verification status.
   It cannot grant or revoke verification.
========================================================= */


import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";


import {
    doc,
    getDoc,
    getDocs,
    collection,
    collectionGroup,
    query,
    where,
    limit,
    onSnapshot
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


import {
    auth,
    db
} from "./firebase-config.js";


import {
    setFollowing,
    subscribeToFollowing
} from "./follow-service.js";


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


/* =========================================================
   1. ELEMENT HELPERS
========================================================= */

const $ = id => document.getElementById(id);

const elements = {

    backButton: $("memberBackButton"),

    moreButton: $("memberMoreButton"),

    moreMenu: $("memberMoreMenu"),

    shareButton:
        $("memberShareButton") ||
        $("shareMemberButton"),

    reportButton:
        $("memberReportButton") ||
        $("reportMemberButton"),

    avatar: $("memberAvatar"),

    avatarFallback: $("memberAvatarFallback"),

    name: $("memberName"),

    username: $("memberUsername"),

    verifiedBadge: $("memberVerifiedBadge"),

    bio: $("memberBio"),

    postsCount: $("memberPostsCount"),

    followersCount: $("memberFollowersCount"),

    followingCount: $("memberFollowingCount"),

    followersStat: $("memberFollowersStat"),

    followingStat: $("memberFollowingStat"),

    followButton: $("memberFollowButton"),

    messageButton: $("memberMessageButton"),

    actionStatus: $("memberActionStatus"),

    tabs: document.querySelectorAll(
        ".member-tab, .member-content-tab"
    ),

    postsTab: $("memberPostsTab"),

    reelsTab: $("memberReelsTab"),

    postsPanel: $("memberPostsPanel"),

    reelsPanel: $("memberReelsPanel"),

    postsGrid: $("memberPostsGrid"),

    reelsGrid: $("memberReelsGrid"),

    statusOverlay: $("memberStatusOverlay"),

    statusLoader: $("memberStatusLoader"),

    statusMessage:
        $("memberStatusMessage") ||
        $("memberStatusText"),

    retryButton: $("memberRetryButton")

};


const params = new URLSearchParams(location.search);

const memberUid = params.get("uid");


/* =========================================================
   2. APPLICATION STATE
========================================================= */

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

let stopMemberProfile = null;

let followRequestRunning = false;

let loadingProfile = false;

let profileLoadVersion = 0;

let profilePictureLoader = null;

let contentAccessState = null;

let memberContentLoading = false;


/* =========================================================
   3. GENERAL HELPERS
========================================================= */

function setText(element, value) {

    if (element) {
        element.textContent = value ?? "";
    }

}


function formatCount(value) {

    const number = Number(value) || 0;

    if (number >= 1000000) {
        return (number / 1000000).toFixed(1) + "M";
    }

    if (number >= 1000) {
        return (number / 1000).toFixed(1) + "K";
    }

    return number.toLocaleString();

}


function safeURL(value) {

    if (
        typeof value !== "string" ||
        !value.trim()
    ) {
        return "";
    }

    try {

        const url = new URL(value.trim());

        return ["https:", "http:"].includes(url.protocol)
            ? url.href
            : "";

    } catch {

        return "";

    }

}


function showActionMessage(message) {

    setText(elements.actionStatus, message);

}


function showPageStatus(message, type = "loading") {

    if (elements.statusOverlay) {
        elements.statusOverlay.hidden = false;
    }

    setText(elements.statusMessage, message);

    elements.retryButton?.toggleAttribute(
        "hidden",
        type === "loading"
    );

    if (elements.statusLoader) {
        elements.statusLoader.hidden =
            type !== "loading";
    }

}


function hidePageStatus() {

    if (elements.statusOverlay) {
        elements.statusOverlay.hidden = true;
    }

}


function describeFirestoreError(error) {

    const code = error?.code || "unknown";

    const message =
        error?.message || "No additional error message.";

    return `${code}: ${message}`;

}


function stopListener(listener) {

    if (typeof listener === "function") {
        listener();
    }

}


function stopFollowListeners() {

    stopListener(stopFollowStatus);

    stopListener(stopFollowersCount);

    stopListener(stopFollowingCount);

    stopListener(stopMemberProfile);

    stopFollowStatus = null;

    stopFollowersCount = null;

    stopFollowingCount = null;

    stopMemberProfile = null;

}


/* =========================================================
   4. VERIFICATION BADGE

   Firestore is the source of truth.

   true:
   Show the official IQRANIX badge.

   false / missing:
   Hide the badge.

   This page never writes verification status.
========================================================= */

function updateVerificationBadge(data) {

    const badge = elements.verifiedBadge;

    if (!badge) return;

    const isVerified = data?.verified === true;

    badge.hidden = !isVerified;

    if (isVerified) {

        badge.setAttribute(
            "aria-label",
            "IQRANIX Verified account"
        );

        badge.title = "IQRANIX Verified";

    }

}


/* =========================================================
   5. PROFILE INFORMATION
========================================================= */

function getMemberAvatarURL(data) {

    return data.photoURL ||
        data.photoUrl ||
        data.avatar ||
        data.avatarURL ||
        data.profilePicture ||
        data.profileImage ||
        data.imageURL ||
        data.image ||
        "";

}


function getMemberName(data) {

    return data.displayName ||
        data.fullName ||
        data.name ||
        data.username ||
        "IQRANIX Member";

}


function getMemberUsername(data) {

    return "@" + String(
        data.username ||
        data.userName ||
        "member"
    ).replace(/^@/, "");

}


function updateProfileInformation(data) {

    if (!data) return;

    setText(
        elements.name,
        getMemberName(data)
    );

    if (elements.name && memberUid) {
        elements.name.setAttribute(
            "data-iqranix-user-uid",
            memberUid
        );
    }

    setText(
        elements.username,
        getMemberUsername(data)
    );

    setText(
        elements.bio,
        data.bio || data.about || ""
    );

    updateVerificationBadge(data);

}


/* =========================================================
   6. AVATAR
========================================================= */

function showAvatarFallback() {

    if (elements.avatar) {

        elements.avatar
            .querySelector("img")
            ?.remove();

    }

    if (elements.avatarFallback) {

        elements.avatarFallback.hidden = false;

    }

}


function preloadMemberAvatar(value) {

    const url = safeURL(value);

    if (!url) {
        showAvatarFallback();
        return;
    }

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

        if (
            profilePictureLoader !== loader ||
            !elements.avatar
        ) {
            return;
        }

        let image = elements.avatar.querySelector("img");

        if (!image) {

            image = document.createElement("img");

            image.alt = "Member profile photo";

            elements.avatar.appendChild(image);

        }

        image.src = url;

        image.hidden = false;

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


/* =========================================================
   7. FOLLOW BUTTON
========================================================= */

function updateFollowButton() {

    const button = elements.followButton;

    if (!button) return;

    button.classList.toggle(
        "following",
        memberIsFollowing
    );

    button.innerHTML = memberIsFollowing

        ? '<i class="fa-solid fa-user-check"></i><span>Following</span>'

        : '<i class="fa-solid fa-user-plus"></i><span>Follow</span>';

    button.setAttribute(
        "aria-pressed",
        String(memberIsFollowing)
    );

    button.disabled = followRequestRunning;

}


/* =========================================================
   8. STATISTICS DIAGNOSTICS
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

    const statsContainer =
        elements.followersCount?.closest(".member-stats") ||
        elements.followersCount?.closest(".member-stat-item")?.parentElement;

    if (statsContainer?.parentElement) {

        statsContainer.parentElement.insertBefore(
            panel,
            statsContainer.nextSibling
        );

    } else {

        elements.postsGrid?.parentElement?.prepend(panel);

    }

    return panel;

}


function updateStatsDiagnostic() {

    const panel = ensureStatsDiagnostic();

    const errors = [];

    if (memberFollowersError) {

        errors.push(
            "Followers: " + memberFollowersError
        );

    }

    if (memberFollowingError) {

        errors.push(
            "Following: " + memberFollowingError
        );

    }

    if (!errors.length) {

        panel.style.display = "none";

        panel.textContent = "";

        return;

    }

    panel.style.display = "block";

    panel.textContent =
        "Statistics loading issue — " + errors.join(" | ");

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
   9. LIVE FOLLOW STATUS
========================================================= */

function startFollowStatusSync() {

    if (
        !currentUser ||
        !memberUid ||
        currentUser.uid === memberUid
    ) {
        return;
    }

    stopListener(stopFollowStatus);

    stopFollowStatus = subscribeToFollowing(

        currentUser.uid,

        memberUid,

        async state => {

            const changed =
                memberIsFollowing !== Boolean(state);

            memberIsFollowing = Boolean(state);

            updateFollowButton();

            if (
                memberIsPrivate &&
                changed &&
                memberData
            ) {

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

            console.error(
                "IQRANIX follow status listener:",
                error
            );

        }

    );

}


/* =========================================================
   10. LIVE FOLLOWERS AND FOLLOWING COUNTS
========================================================= */

function startMemberStatisticsSync() {

    if (!memberUid) return;

    stopListener(stopFollowersCount);

    stopListener(stopFollowingCount);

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

        snapshot => {

            memberFollowersTotal = snapshot.size;

            memberFollowersError = "";

            updateMemberStatistics();

            console.log(
                "IQRANIX followers:",
                memberFollowersTotal
            );

        },

        error => {

            console.error(
                "Followers count query failed:",
                error
            );

            memberFollowersError =
                describeFirestoreError(error);

            updateMemberStatistics();

        }

    );


    stopFollowingCount = onSnapshot(

        outgoing,

        snapshot => {

            memberFollowingTotal = snapshot.size;

            memberFollowingError = "";

            updateMemberStatistics();

            console.log(
                "IQRANIX following:",
                memberFollowingTotal
            );

        },

        error => {

            console.error(
                "Following count query failed:",
                error
            );

            memberFollowingError =
                describeFirestoreError(error);

            updateMemberStatistics();

        }

    );

}


/* =========================================================
   11. LIVE MEMBER PROFILE LISTENER

   This is important for verification.

   When an administrator changes:

   users/{uid}.verified

   Firestore automatically sends the new document
   to this page.

   No manual refresh is needed.
========================================================= */

function startMemberProfileSync() {

    stopListener(stopMemberProfile);

    if (!memberUid) return;

    stopMemberProfile = onSnapshot(

        doc(db, "publicProfiles", memberUid),

        snapshot => {

            if (!snapshot.exists()) return;

            const updatedData = snapshot.data();

            if (
                updatedData.disabled === true ||
                updatedData.deleted === true
            ) {
                return;
            }

            memberData = updatedData;

            updateProfileInformation(memberData);

            const newPrivacy =
                memberData.isPrivate === true ||
                memberData.private === true ||
                memberData.privateAccount === true;

            const privacyChanged =
                memberIsPrivate !== newPrivacy;

            memberIsPrivate = newPrivacy;

            const newAvatar =
                getMemberAvatarURL(memberData);

            const currentAvatar =
                elements.avatar?.querySelector("img")?.src || "";

            if (
                newAvatar &&
                safeURL(newAvatar) !== currentAvatar
            ) {
                preloadMemberAvatar(newAvatar);
            }

            if (privacyChanged && currentUser) {

                if (
                    memberIsPrivate &&
                    !memberIsFollowing
                ) {

                    contentAccessState = "closed";

                    showPrivateProfile();

                } else if (
                    contentAccessState !== "open"
                ) {

                    contentAccessState = "open";

                    loadMemberContent();

                }

            }

        },

        error => {

            console.error(
                "Live member profile listener failed:",
                error
            );

        }

    );

}


/* =========================================================
   12. LOAD MEMBER PROFILE
========================================================= */

async function loadMemberProfile() {

    if (!memberUid) {

        throw new Error(
            "No member ID was provided."
        );

    }

    const version = ++profileLoadVersion;

    showPageStatus("Loading member profile...");


    const snapshot = await getDoc(
        doc(db, "publicProfiles", memberUid)
    );


    if (version !== profileLoadVersion) return;

    if (!snapshot.exists()) {

        throw new Error(
            "This member account could not be found."
        );

    }


    memberData = snapshot.data();


    if (
        memberData.disabled === true ||
        memberData.deleted === true
    ) {

        throw new Error(
            "This member profile is unavailable."
        );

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


    updateProfileInformation(memberData);

    preloadMemberAvatar(
        getMemberAvatarURL(memberData)
    );


    if (elements.messageButton) {
        elements.messageButton.disabled = false;
    }


    /* Initial relationship check */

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


    /* Start live listeners */

    startFollowStatusSync();

    startMemberStatisticsSync();

    startMemberProfileSync();


    hidePageStatus();


    /* Private account gate */

    if (
        memberIsPrivate &&
        !memberIsFollowing
    ) {

        contentAccessState = "closed";

        showPrivateProfile();

        return;

    }


    contentAccessState = "open";

    await loadMemberContent();

}


/* =========================================================
   13. PRIVATE PROFILE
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

    const paragraph = document.createElement("p");

    paragraph.textContent = descriptionText;

    box.append(
        icon,
        heading,
        paragraph
    );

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
   14. DATE HELPERS
========================================================= */

function toMillis(value) {

    if (!value) return 0;

    if (typeof value.toMillis === "function") {

        return value.toMillis();

    }

    if (value.seconds) {

        return value.seconds * 1000;

    }

    const parsed = new Date(value).getTime();

    return Number.isFinite(parsed)
        ? parsed
        : 0;

}


/* =========================================================
   15. LOAD POSTS
========================================================= */

async function loadMemberPosts() {

    const postsQuery = query(

        collection(db, "posts"),

        where("uid", "==", memberUid),

        limit(100)

    );


    const snapshot = await getDocs(postsQuery);


    memberPosts = snapshot.docs

        .map(document => ({
            id: document.id,
            ...document.data()
        }))

        .filter(post =>

            post.isPrivate !== true &&
            post.private !== true

        )

        .sort((a, b) =>

            toMillis(b.createdAt) -
            toMillis(a.createdAt)

        );


    renderMemberPosts();

}


/* =========================================================
   16. LOAD REELS
========================================================= */

async function loadMemberReels() {

    const reelsQuery = query(

        collection(db, "reels"),

        where("uid", "==", memberUid),

        limit(100)

    );


    const snapshot = await getDocs(reelsQuery);


    memberReels = snapshot.docs

        .map(document => ({
            id: document.id,
            ...document.data()
        }))

        .filter(reel =>

            reel.isPrivate !== true &&
            reel.private !== true &&
            reel.feedHidden !== true

        )

        .sort((a, b) =>

            toMillis(b.createdAt) -
            toMillis(a.createdAt)

        );


    renderMemberReels();

}


/* =========================================================
   17. MEDIA HELPERS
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

    return safeURL(
        post.videoUrl ||
        post.mediaUrl ||
        ""
    );

}


function getReelThumbnail(reel) {

    const explicit =
        reel.thumbnailUrl ||
        reel.thumbnail ||
        reel.coverUrl ||
        reel.posterUrl ||
        reel.imageUrl ||
        "";


    if (explicit) {
        return safeURL(explicit);
    }


    const host = String(

        reel.cdnHostname || ""

    )
        .replace(/^https?:\/\//, "")
        .replace(/\/$/, "");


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
   18. CONTENT CARDS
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

        type === "post"
            ? "Open post"
            : "Play Reel"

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

        const placeholder =
            document.createElement("div");

        placeholder.className =
            "member-card-placeholder";


        const icon = document.createElement("i");

        icon.className = isVideo
            ? "fa-solid fa-circle-play"
            : "fa-regular fa-file-lines";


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


        placeholder.append(icon, label);

        card.appendChild(placeholder);

    }


    if (isVideo) {

        const play = document.createElement("span");

        play.className = "member-card-play";

        play.innerHTML =
            '<i class="fa-solid fa-play"></i>';

        card.appendChild(play);

    }


    return card;

}


/* =========================================================
   19. RENDER POSTS
========================================================= */

function renderMemberPosts() {

    const grid = elements.postsGrid;

    if (!grid) return;

    grid.innerHTML = "";


    if (!memberPosts.length) {

        renderEmptyContent(grid, "posts");

        return;

    }


    const fragment = document.createDocumentFragment();


    memberPosts.forEach(post => {

        fragment.appendChild(
            createCard(post, "post")
        );

    });


    grid.appendChild(fragment);

}


/* =========================================================
   20. RENDER REELS
========================================================= */

function renderMemberReels() {

    const grid = elements.reelsGrid;

    if (!grid) return;

    grid.innerHTML = "";


    if (!memberReels.length) {

        renderEmptyContent(grid, "reels");

        return;

    }


    const fragment = document.createDocumentFragment();


    memberReels.forEach(reel => {

        fragment.appendChild(
            createCard(reel, "reel")
        );

    });


    grid.appendChild(fragment);

}


/* =========================================================
   21. LOAD MEMBER CONTENT
========================================================= */

async function loadMemberContent() {

    if (memberContentLoading) return;

    if (
        memberIsPrivate &&
        !memberIsFollowing
    ) {

        contentAccessState = "closed";

        showPrivateProfile();

        return;

    }


    memberContentLoading = true;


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


    try {

        const results = await Promise.allSettled([

            loadMemberPosts(),

            loadMemberReels()

        ]);


        results.forEach((result, index) => {

            if (result.status === "rejected") {

                console.error(

                    index === 0
                        ? "Posts load failed:"
                        : "Reels load failed:",

                    result.reason

                );


                renderMessage(

                    index === 0
                        ? elements.postsGrid
                        : elements.reelsGrid,

                    "fa-solid fa-circle-exclamation",

                    "Unable to load content",

                    "Please try again later."

                );

            }

        });


        updateMemberStatistics();

    } finally {

        memberContentLoading = false;

    }

}


/* =========================================================
   22. CONTENT VIEWER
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


    modal.addEventListener("click", event => {

        if (

            event.target === modal ||

            event.target.closest(".member-overlay-close")

        ) {

            closeViewer();

        }

    });


    return modal;

}


function openContentViewer(item, type) {

    const modal = ensureViewer();

    const body = modal.querySelector(
        ".member-viewer-body"
    );


    body.innerHTML = "";


    const heading = document.createElement("h3");

    heading.textContent = type === "reel"
        ? "Reel"
        : "Post";

    body.appendChild(heading);


    const captionText = String(

        item.caption ||
        item.text ||
        ""

    ).trim();


    if (type === "reel") {

        const source = getReelEmbedURL(item);


        if (source) {

            const frame = document.createElement("iframe");

            frame.src = source;

            frame.title = "IQRANIX Reel";

            frame.allow =
                "accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen";

            frame.allowFullscreen = true;

            body.appendChild(frame);

        } else {

            const paragraph =
                document.createElement("p");

            paragraph.textContent =
                "This Reel is still processing or its video is unavailable.";

            body.appendChild(paragraph);

        }

    } else if (

        item.mediaType === "video" ||
        item.videoId

    ) {

        const source = getPostVideoURL(item);


        if (
            source &&
            source.includes("iframe.mediadelivery.net")
        ) {

            const frame = document.createElement("iframe");

            frame.src = source;

            frame.title = "IQRANIX video post";

            frame.allow =
                "autoplay; encrypted-media; picture-in-picture; fullscreen";

            frame.allowFullscreen = true;

            body.appendChild(frame);

        } else if (source) {

            const video = document.createElement("video");

            video.src = source;

            video.controls = true;

            video.playsInline = true;

            body.appendChild(video);

        } else {

            const paragraph =
                document.createElement("p");

            paragraph.textContent =
                "This video is unavailable.";

            body.appendChild(paragraph);

        }

    } else {

        const source = safeURL(getPostImage(item));

        if (source) {

            const image = document.createElement("img");

            image.src = source;

            image.alt = "Post image";

            body.appendChild(image);

        }

    }


    if (captionText) {

        const caption = document.createElement("p");

        caption.className = "member-viewer-caption";

        caption.textContent = captionText;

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


    if (body) {
        body.innerHTML = "";
    }

}


/* =========================================================
   23. FOLLOWERS / FOLLOWING MODAL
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


    modal.addEventListener("click", event => {

        if (

            event.target === modal ||

            event.target.closest(".member-overlay-close")

        ) {

            modal.classList.remove("open");

        }

    });


    return modal;

}


/* =========================================================
   24. OPEN MEMBER PROFILE
========================================================= */

function openPersonProfile(uid) {

    if (!uid) return;


    $("memberPeopleModal")?.classList.remove("open");


    if (
        currentUser &&
        uid === currentUser.uid
    ) {

        location.href = "account.html";

        return;

    }


    location.href =
        "member.html?uid=" + encodeURIComponent(uid);

}


/* =========================================================
   25. LOAD FOLLOWERS / FOLLOWING
========================================================= */

async function openPeopleList(kind) {

    if (!currentUser || !memberUid) return;


    const modal = ensurePeopleModal();

    const heading = modal.querySelector("h3");

    const list = modal.querySelector(
        ".member-people-list"
    );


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

            const snapshot = await getDocs(

                collection(
                    db,
                    "follows",
                    memberUid,
                    "following"
                )

            );


            ids = snapshot.docs.map(
                document => document.id
            );

        } else {

            const followersQuery = query(

                collectionGroup(db, "following"),

                where("followingUid", "==", memberUid),

                limit(300)

            );


            const snapshot = await getDocs(
                followersQuery
            );


            ids = [

                ...new Set(

                    snapshot.docs

                        .map(document =>

                            document.data().followerUid ||

                            document.ref.parent.parent?.id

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

                    const snapshot = await getDoc(
                        doc(db, "publicProfiles", uid)
                    );


                    return snapshot.exists()

                        ? {
                            uid,
                            ...snapshot.data()
                        }

                        : {
                            uid,
                            username: "Member"
                        };

                } catch (error) {

                    console.warn(
                        "Could not load member:",
                        uid,
                        error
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

                const image = document.createElement("img");

                image.src = photo;

                image.alt = "";

                image.loading = "lazy";


                image.onerror = () => {

                    image.remove();

                    avatar.textContent = "✦";

                };


                avatar.appendChild(image);

            } else {

                avatar.textContent = "✦";

            }


            const info = document.createElement("span");

            info.className = "member-person-info";


            const name = document.createElement("strong");

            name.textContent = getMemberName(profile);

            name.setAttribute(
                "data-iqranix-user-uid",
                profile.uid
            );


            const username = document.createElement("small");

            username.textContent =
                getMemberUsername(profile);


            info.append(name, username);

            row.append(avatar, info);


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
   26. FOLLOW / UNFOLLOW
========================================================= */

async function toggleFollow() {

    if (

        !currentUser ||

        !memberUid ||

        memberUid === currentUser.uid ||

        followRequestRunning

    ) {
        return;
    }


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

                : error.message ||
                    "Unable to update follow status."

        );


    } finally {

        followRequestRunning = false;

        updateFollowButton();

    }

}


/* =========================================================
   27. TABS
========================================================= */

function activateTab(name) {

    const isPosts = name === "posts";


    elements.postsTab?.classList.toggle(
        "active",
        isPosts
    );


    elements.reelsTab?.classList.toggle(
        "active",
        !isPosts
    );


    elements.postsTab?.setAttribute(
        "aria-selected",
        String(isPosts)
    );


    elements.reelsTab?.setAttribute(
        "aria-selected",
        String(!isPosts)
    );


    if (elements.postsPanel) {

        elements.postsPanel.hidden = !isPosts;

        elements.postsPanel.classList.toggle(
            "active",
            isPosts
        );

    }


    if (elements.reelsPanel) {

        elements.reelsPanel.hidden = isPosts;

        elements.reelsPanel.classList.toggle(
            "active",
            !isPosts
        );

    }

}


/* =========================================================
   28. MESSAGING
========================================================= */

function messageMember() {

    if (!memberUid) return;


    location.href =
        "messages.html?uid=" +
        encodeURIComponent(memberUid);

}


/* =========================================================
   29. SHARE PROFILE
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

            await navigator.clipboard.writeText(
                location.href
            );

            showActionMessage(
                "Profile link copied."
            );

        } else {

            prompt(
                "Copy this profile link:",
                location.href
            );

        }

    } catch (error) {

        if (error.name !== "AbortError") {

            showActionMessage(
                "Unable to share this profile."
            );

        }

    }

}


/* =========================================================
   30. REPORT PROFILE
========================================================= */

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
   31. MENU AND NAVIGATION
========================================================= */

function toggleMoreMenu() {

    if (!elements.moreMenu) return;

    const isHidden =
        elements.moreMenu.hidden ||
        elements.moreMenu.classList.contains("hidden");


    elements.moreMenu.hidden = !isHidden;

    elements.moreMenu.classList.toggle(
        "hidden",
        !isHidden
    );


    elements.moreButton?.setAttribute(
        "aria-expanded",
        String(isHidden)
    );

}


function closeMoreMenu() {

    if (!elements.moreMenu) return;

    elements.moreMenu.hidden = true;

    elements.moreMenu.classList.add("hidden");

    elements.moreButton?.setAttribute(
        "aria-expanded",
        "false"
    );

}


function goBack() {

    if (history.length > 1) {

        history.back();

    } else {

        location.href = "community.html";

    }

}


/* =========================================================
   32. RETRY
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

                : error.message ||
                    "Unable to load this member profile.",

            "error"

        );


    } finally {

        loadingProfile = false;

    }

}


/* =========================================================
   33. PROFILE ENHANCEMENTS
========================================================= */

function installMemberEnhancements() {

    const style = document.createElement("style");


    style.textContent = `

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
        border-radius:8px;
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


      .member-viewer > .member-overlay-close {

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


    /* Support the existing statistics markup too. */

    const statItems = document.querySelectorAll(
        ".member-stat-item"
    );


    statItems.forEach((item, index) => {

        if (index === 1 || index === 2) {

            item.dataset.openList =
                index === 1
                    ? "followers"
                    : "following";


            item.setAttribute("role", "button");

            item.tabIndex = 0;


            const open = () => {

                openPeopleList(item.dataset.openList);

            };


            item.addEventListener("click", open);


            item.addEventListener("keydown", event => {

                if (

                    event.key === "Enter" ||

                    event.key === " "

                ) {

                    event.preventDefault();

                    open();

                }

            });

        }

    });


    ensureStatsDiagnostic();

}


/* =========================================================
   34. EVENT LISTENERS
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


elements.followersStat?.addEventListener(
    "click",
    () => openPeopleList("followers")
);


elements.followingStat?.addEventListener(
    "click",
    () => openPeopleList("following")
);


elements.tabs.forEach(tab => {

    tab.addEventListener("click", () => {

        const name =

            tab.dataset.tab ||

            (
                tab.id === "memberReelsTab"
                    ? "reels"
                    : "posts"
            );


        activateTab(name);

    });

});


document.addEventListener("click", event => {

    if (

        elements.moreMenu &&

        !elements.moreMenu.hidden &&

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
   35. INITIALIZE
========================================================= */

installMemberEnhancements();


/* Default tab */

activateTab("posts");


/* Authentication */

onAuthStateChanged(auth, async user => {

    if (!user) {

        stopFollowListeners();


        const redirect =

            "member.html?uid=" +
            encodeURIComponent(memberUid || "");


        location.replace(

            "login.html?redirect=" +
            encodeURIComponent(redirect)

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


/* Clean up live listeners when leaving */

window.addEventListener(

    "pagehide",

    stopFollowListeners

);


/* =========================================================
   END — IQRANIX PUBLIC MEMBER PROFILE
========================================================= */
