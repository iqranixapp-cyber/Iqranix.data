
/* =========================================================
   IQRANIX — PUBLIC MEMBER PROFILE
   Complete Member JavaScript
   Firebase SDK 12.17.1

   File: member.js

   Features:
   - Load public member profiles
   - Display profile information and statistics
   - Load member posts and reels
   - Follow / unfollow members
   - Posts and reels tabs
   - Share member profile
   - Report member profile
   - Open messaging page
   - Loading, error and retry handling

   Firestore:
   - users/{uid}
   - posts
   - reels

   IMPORTANT:
   - Does not display private account information.
   - Does not modify the member's profile information.
========================================================= */

import { auth, db } from "./firebase-config.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    doc,
    getDoc,
    getDocs,
    collection,
    query,
    where,
    limit,
    writeBatch,
    arrayUnion,
    arrayRemove
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


/* =========================================================
   CONFIGURATION
========================================================= */

const MEMBER_CONFIG = {
    maxPosts: 100,
    maxReels: 100,

    loginPage: "login.html",
    communityPage: "community.html",
    messagesPage: "messages.html",

    contactEmail: "iqranix.app@gmail.com",

    bunnyHostname: "vz-6b8c98ef-d07c-cdn.net"
};


/* =========================================================
   DOM ELEMENTS
========================================================= */

const elements = {
    backButton: document.getElementById("memberBackButton"),
    moreButton: document.getElementById("memberMoreButton"),
    moreMenu: document.getElementById("memberMoreMenu"),

    shareButton: document.getElementById("shareMemberButton"),
    reportButton: document.getElementById("reportMemberButton"),

    avatar: document.getElementById("memberAvatar"),
    avatarFallback: document.getElementById("memberAvatarFallback"),

    name: document.getElementById("memberName"),
    username: document.getElementById("memberUsername"),
    bio: document.getElementById("memberBio"),

    postsCount: document.getElementById("memberPostsCount"),
    followersCount: document.getElementById("memberFollowersCount"),
    followingCount: document.getElementById("memberFollowingCount"),

    followButton: document.getElementById("memberFollowButton"),
    messageButton: document.getElementById("memberMessageButton"),
    actionStatus: document.getElementById("memberActionStatus"),

    tabs: document.querySelectorAll(".member-content-tab"),

    postsPanel: document.getElementById("memberPostsPanel"),
    reelsPanel: document.getElementById("memberReelsPanel"),

    postsGrid: document.getElementById("memberPostsGrid"),
    reelsGrid: document.getElementById("memberReelsGrid"),

    pageStatus: document.getElementById("memberPageStatus"),
    statusIcon: document.getElementById("memberStatusIcon"),
    statusText: document.getElementById("memberStatusText"),
    retryButton: document.getElementById("memberRetryButton")
};


/* =========================================================
   PAGE STATE
========================================================= */

const memberParams = new URLSearchParams(window.location.search);

const memberUid = memberParams.get("uid");

let currentUser = null;
let currentMember = null;

let currentMemberData = null;

let isFollowing = false;
let isProcessingFollow = false;

let memberPosts = [];
let memberReels = [];

let currentProfileUrl = "";

let memberIsPrivate = false;


/* =========================================================
   GENERAL HELPERS
========================================================= */

function safeText(value, fallback = "") {
    if (typeof value !== "string") {
        return fallback;
    }

    return value.trim() || fallback;
}


function getSafeUrl(value) {
    if (typeof value !== "string" || !value.trim()) {
        return "";
    }

    try {
        const url = new URL(value.trim());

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


function formatCount(value) {
    const number = Number(value) || 0;

    if (number >= 1000000) {
        return `${(number / 1000000).toFixed(1).replace(/\.0$/, "")}M`;
    }

    if (number >= 1000) {
        return `${(number / 1000).toFixed(1).replace(/\.0$/, "")}K`;
    }

    return number.toLocaleString();
}


function getMemberInitial(name) {
    const cleanName = safeText(name, "M");

    return Array.from(cleanName)[0].toUpperCase();
}


function setActionStatus(message, isError = false) {
    if (!elements.actionStatus) return;

    elements.actionStatus.textContent = message || "";

    elements.actionStatus.style.color = isError
        ? "#B64A4A"
        : "#7B8493";
}


/* =========================================================
   PAGE STATUS
========================================================= */

function showPageStatus(message, type = "loading") {
    if (!elements.pageStatus) return;

    elements.pageStatus.classList.remove("hidden");

    if (elements.statusText) {
        elements.statusText.textContent = message;
    }

    if (elements.retryButton) {
        elements.retryButton.classList.toggle(
            "hidden",
            type !== "error"
        );
    }

    if (elements.statusIcon) {
        elements.statusIcon.innerHTML = "";

        if (type === "loading") {
            const spinner = document.createElement("div");

            spinner.className = "member-loading-spinner";

            elements.statusIcon.appendChild(spinner);

        } else if (type === "error") {
            elements.statusIcon.textContent = "!";

        } else {
            elements.statusIcon.textContent = "✓";
        }
    }
}


function hidePageStatus() {
    if (!elements.pageStatus) return;

    elements.pageStatus.classList.add("hidden");
}


function showPageError(message) {
    showPageStatus(message, "error");
}


/* =========================================================
   PROFILE URL
========================================================= */

function buildMemberProfileUrl(uid) {
    const url = new URL("member.html", window.location.href);

    url.searchParams.set("uid", uid);

    return url.href;
}


/* =========================================================
   BACK BUTTON
========================================================= */

function setupBackButton() {
    if (!elements.backButton) return;

    elements.backButton.addEventListener("click", () => {
        if (window.history.length > 1) {
            window.history.back();
        } else {
            window.location.href = MEMBER_CONFIG.communityPage;
        }
    });
}


/* =========================================================
   MORE MENU
========================================================= */

function setupMoreMenu() {
    if (elements.moreButton && elements.moreMenu) {
        elements.moreButton.addEventListener("click", (event) => {
            event.stopPropagation();

            elements.moreMenu.classList.toggle("hidden");
        });

        elements.moreMenu.addEventListener("click", (event) => {
            event.stopPropagation();
        });

        document.addEventListener("click", () => {
            elements.moreMenu.classList.add("hidden");
        });
    }
}


/* =========================================================
   LOAD MEMBER PROFILE
========================================================= */

async function loadMemberProfile() {
    if (!memberUid) {
        throw new Error("This member profile link is incomplete.");
    }

    if (memberUid === currentUser.uid) {
        window.location.replace("account.html");
        return;
    }

    const memberRef = doc(db, "users", memberUid);

    const memberSnapshot = await getDoc(memberRef);

    if (!memberSnapshot.exists()) {
        throw new Error("This member profile could not be found.");
    }

    currentMember = memberRef;

    currentMemberData = memberSnapshot.data();

    memberIsPrivate = (
        currentMemberData.isPrivate === true ||
        currentMemberData.privateAccount === true
    );

    const username = safeText(
        currentMemberData.username
    );

    const displayName = safeText(
        currentMemberData.displayName
    ) || safeText(
        currentMemberData.name
    ) || (username ? `@${username}` : "IQRANIX Member");

    const avatarUrl = getSafeUrl(
        currentMemberData.avatar
    ) || getSafeUrl(
        currentMemberData.photoURL
    );

    const bio = safeText(currentMemberData.bio);

    const followers = Array.isArray(currentMemberData.followers)
        ? currentMemberData.followers
        : [];

    const following = Array.isArray(currentMemberData.following)
        ? currentMemberData.following
        : [];

    isFollowing = following.includes(currentUser.uid) ||
        followers.includes(currentUser.uid);

    /*
       The member's followers array is authoritative
       for the viewer's follow relationship.
    */

    isFollowing = followers.includes(currentUser.uid);

    renderMemberIdentity({
        displayName,
        username,
        avatarUrl,
        bio
    });

    renderMemberStatistics({
        followers: followers.length,
        following: following.length
    });

    updateFollowButton();

    currentProfileUrl = buildMemberProfileUrl(memberUid);
}


/* =========================================================
   RENDER MEMBER IDENTITY
========================================================= */

function renderMemberIdentity(profile) {
    if (elements.name) {
        elements.name.textContent = profile.displayName;
    }

    if (elements.username) {
        elements.username.textContent = profile.username
            ? `@${profile.username}`
            : "";
    }

    if (elements.bio) {
        elements.bio.textContent = profile.bio;

        elements.bio.classList.toggle(
            "hidden",
            !profile.bio
        );
    }

    renderMemberAvatar(
        profile.avatarUrl,
        profile.displayName
    );
}


/* =========================================================
   MEMBER AVATAR
========================================================= */

function renderMemberAvatar(url, name) {
    if (!elements.avatar) return;

    const fallback = elements.avatarFallback;

    if (fallback) {
        fallback.textContent = getMemberInitial(name);
    }

    if (!url) {
        elements.avatar.classList.add("hidden");

        if (fallback) {
            fallback.classList.remove("hidden");
        }

        return;
    }

    elements.avatar.onload = () => {
        elements.avatar.classList.remove("hidden");

        if (fallback) {
            fallback.classList.add("hidden");
        }
    };

    elements.avatar.onerror = () => {
        elements.avatar.classList.add("hidden");

        if (fallback) {
            fallback.classList.remove("hidden");
        }
    };

    elements.avatar.src = url;
    elements.avatar.alt = `${name} profile picture`;
}


/* =========================================================
   PROFILE STATISTICS
========================================================= */

function renderMemberStatistics(stats) {
    if (elements.followersCount) {
        elements.followersCount.textContent =
            formatCount(stats.followers);
    }

    if (elements.followingCount) {
        elements.followingCount.textContent =
            formatCount(stats.following);
    }
}


/* =========================================================
   FOLLOW BUTTON
========================================================= */

function updateFollowButton() {
    if (!elements.followButton) return;

    const button = elements.followButton;

    button.disabled = isProcessingFollow;

    if (isProcessingFollow) {
        button.textContent = "Please wait...";
        return;
    }

    if (isFollowing) {
        button.textContent = "Following";
        button.classList.add("is-following");
        button.setAttribute("aria-label", "Unfollow member");

    } else {
        button.textContent = "Follow";
        button.classList.remove("is-following");
        button.setAttribute("aria-label", "Follow member");
    }

    button.classList.remove("hidden");
}


/* =========================================================
   FOLLOW / UNFOLLOW MEMBER
========================================================= */

async function toggleFollowMember() {
    if (!currentUser || !memberUid || !currentMember) {
        return;
    }

    if (isProcessingFollow) return;

    if (currentUser.uid === memberUid) {
        return;
    }

    const previousFollowingState = isFollowing;

    isProcessingFollow = true;

    updateFollowButton();

    setActionStatus("");

    try {
        const currentUserRef = doc(
            db,
            "users",
            currentUser.uid
        );

        const targetUserRef = doc(
            db,
            "users",
            memberUid
        );

        const batch = writeBatch(db);

        if (previousFollowingState) {
            batch.update(currentUserRef, {
                following: arrayRemove(memberUid)
            });

            batch.update(targetUserRef, {
                followers: arrayRemove(currentUser.uid)
            });

        } else {
            batch.update(currentUserRef, {
                following: arrayUnion(memberUid)
            });

            batch.update(targetUserRef, {
                followers: arrayUnion(currentUser.uid)
            });
        }

        await batch.commit();

        isFollowing = !previousFollowingState;

        if (!currentMemberData) {
            currentMemberData = {};
        }

        let followers = Array.isArray(
            currentMemberData.followers
        )
            ? [...currentMemberData.followers]
            : [];

        if (isFollowing) {
            if (!followers.includes(currentUser.uid)) {
                followers.push(currentUser.uid);
            }

        } else {
            followers = followers.filter(
                uid => uid !== currentUser.uid
            );
        }

        currentMemberData.followers = followers;

        if (elements.followersCount) {
            elements.followersCount.textContent =
                formatCount(followers.length);
        }

        setActionStatus(
            isFollowing
                ? "You are now following this member."
                : "You have unfollowed this member."
        );

    } catch (error) {
        console.error("IQRANIX follow error:", error);

        setActionStatus(
            "Unable to update your follow status. Please try again.",
            true
        );

    } finally {
        isProcessingFollow = false;

        updateFollowButton();
    }
}


/* =========================================================
   LOAD MEMBER POSTS
========================================================= */

async function loadMemberPosts() {
    if (!memberUid) return [];

    const postsQuery = query(
        collection(db, "posts"),
        where("uid", "==", memberUid),
        limit(MEMBER_CONFIG.maxPosts)
    );

    const snapshot = await getDocs(postsQuery);

    const posts = [];

    snapshot.forEach((postDocument) => {
        const data = postDocument.data();

        /*
           Skip records explicitly marked private.
        */

        if (
            data.isPrivate === true ||
            data.private === true
        ) {
            return;
        }

        posts.push({
            id: postDocument.id,
            ...data
        });
    });

    return posts;
}


/* =========================================================
   LOAD MEMBER REELS
========================================================= */

async function loadMemberReels() {
    if (!memberUid) return [];

    const reelsQuery = query(
        collection(db, "reels"),
        where("uid", "==", memberUid),
        limit(MEMBER_CONFIG.maxReels)
    );

    const snapshot = await getDocs(reelsQuery);

    const reels = [];

    snapshot.forEach((reelDocument) => {
        const data = reelDocument.data();

        if (
            data.isPrivate === true ||
            data.private === true
        ) {
            return;
        }

        reels.push({
            id: reelDocument.id,
            ...data
        });
    });

    return reels;
}


/* =========================================================
   LOAD MEMBER CONTENT
========================================================= */

async function loadMemberContent() {
    if (memberIsPrivate && !isFollowing) {
        memberPosts = [];
        memberReels = [];

        renderPrivateProfileContent();

        return;
    }

    const [posts, reels] = await Promise.all([
        loadMemberPosts(),
        loadMemberReels()
    ]);

    memberPosts = posts;
    memberReels = reels;

    if (elements.postsCount) {
        elements.postsCount.textContent =
            formatCount(memberPosts.length);
    }

    renderMemberPosts();
    renderMemberReels();
}


/* =========================================================
   PRIVATE PROFILE CONTENT
========================================================= */

function renderPrivateProfileContent() {
    if (elements.postsCount) {
        elements.postsCount.textContent = "—";
    }

    renderEmptyState(
        elements.postsGrid,
        "This account is private",
        "Follow this member to view their posts.",
        "posts"
    );

    renderEmptyState(
        elements.reelsGrid,
        "Content is private",
        "Follow this member to view their reels.",
        "reels"
    );
}


/* =========================================================
   CREATE EMPTY STATE
========================================================= */

function renderEmptyState(container, title, description, type) {
    if (!container) return;

    container.innerHTML = "";

    const state = document.createElement("div");

    state.className = "member-empty-state";

    const icon = document.createElement("div");

    icon.className = "member-empty-state-icon";

    const iconText = document.createElement("span");

    iconText.textContent = type === "reels" ? "▶" : "✧";

    icon.appendChild(iconText);

    const heading = document.createElement("h3");

    heading.textContent = title;

    const paragraph = document.createElement("p");

    paragraph.textContent = description;

    state.appendChild(icon);
    state.appendChild(heading);
    state.appendChild(paragraph);

    container.appendChild(state);
}


/* =========================================================
   CREATE MEDIA PLACEHOLDER
========================================================= */

function createMediaPlaceholder(label, type) {
    const placeholder = document.createElement("div");

    placeholder.className = "member-media-placeholder";

    const icon = document.createElement("div");

    icon.textContent = type === "reel" ? "▶" : "✧";

    const text = document.createElement("span");

    text.textContent = label || (
        type === "reel"
            ? "IQRANIX Reel"
            : "IQRANIX Post"
    );

    placeholder.appendChild(icon);
    placeholder.appendChild(text);

    return placeholder;
}


/* =========================================================
   CREATE MEDIA TILE
========================================================= */

function createMediaTile({
    imageUrl,
    title,
    type
}) {
    const tile = document.createElement("div");

    tile.className = "member-media-item";

    const safeImage = getSafeUrl(imageUrl);

    if (safeImage) {
        const image = document.createElement("img");

        image.src = safeImage;
        image.alt = title || "Member content";
        image.loading = "lazy";
        image.decoding = "async";

        image.onerror = () => {
            image.remove();

            if (!tile.querySelector(".member-media-placeholder")) {
                tile.appendChild(
                    createMediaPlaceholder(title, type)
                );
            }
        };

        tile.appendChild(image);

    } else {
        tile.appendChild(
            createMediaPlaceholder(title, type)
        );
    }

    return tile;
}


/* =========================================================
   RENDER MEMBER POSTS
========================================================= */

function renderMemberPosts() {
    const container = elements.postsGrid;

    if (!container) return;

    container.innerHTML = "";

    if (!memberPosts.length) {
        renderEmptyState(
            container,
            "No posts yet",
            "This member has not shared any posts.",
            "posts"
        );

        return;
    }

    memberPosts.forEach((post) => {
        const imageUrl =
            getSafeUrl(post.imageUrl) ||
            getSafeUrl(post.mediaUrl) ||
            getSafeUrl(post.image) ||
            getSafeUrl(post.photoURL);

        const title = safeText(post.text, "IQRANIX Post");

        const tile = createMediaTile({
            imageUrl,
            title,
            type: "post"
        });

        container.appendChild(tile);
    });
}


/* =========================================================
   RENDER MEMBER REELS
========================================================= */

function renderMemberReels() {
    const container = elements.reelsGrid;

    if (!container) return;

    container.innerHTML = "";

    if (!memberReels.length) {
        renderEmptyState(
            container,
            "No reels yet",
            "This member has not shared any reels.",
            "reels"
        );

        return;
    }

    memberReels.forEach((reel) => {
        const thumbnail =
            getSafeUrl(reel.thumbnailUrl) ||
            getSafeUrl(reel.thumbnail) ||
            getSafeUrl(reel.coverUrl) ||
            getSafeUrl(reel.posterUrl);

        const tile = createMediaTile({
            imageUrl: thumbnail,
            title: "IQRANIX Reel",
            type: "reel"
        });

        const overlay = document.createElement("div");

        overlay.className = "member-media-overlay";
        overlay.textContent = "▶ Reel";

        tile.appendChild(overlay);

        container.appendChild(tile);
    });
}


/* =========================================================
   POSTS / REELS TABS
========================================================= */

function switchMemberTab(tabName) {
    const isPosts = tabName === "posts";

    elements.tabs.forEach((tab) => {
        const active = tab.dataset.tab === tabName;

        tab.classList.toggle("active", active);

        tab.setAttribute(
            "aria-selected",
            active ? "true" : "false"
        );
    });

    if (elements.postsPanel) {
        elements.postsPanel.classList.toggle(
            "active",
            isPosts
        );
    }

    if (elements.reelsPanel) {
        elements.reelsPanel.classList.toggle(
            "active",
            !isPosts
        );
    }
}


function setupMemberTabs() {
    elements.tabs.forEach((tab) => {
        tab.addEventListener("click", () => {
            switchMemberTab(tab.dataset.tab);
        });
    });

    switchMemberTab("posts");
}


/* =========================================================
   SHARE MEMBER PROFILE
========================================================= */

async function shareMemberProfile() {
    if (!currentProfileUrl) return;

    const username = safeText(
        currentMemberData?.username
    );

    const displayName = safeText(
        currentMemberData?.displayName
    ) || safeText(
        currentMemberData?.name
    ) || "IQRANIX Member";

    const shareData = {
        title: `${displayName} • IQRANIX`,
        text: username
            ? `View @${username}'s IQRANIX profile.`
            : `View this IQRANIX member profile.`,
        url: currentProfileUrl
    };

    try {
        if (navigator.share) {
            await navigator.share(shareData);

        } else if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(
                currentProfileUrl
            );

            setActionStatus("Profile link copied.");

        } else {
            window.prompt(
                "Copy this profile link:",
                currentProfileUrl
            );
        }

    } catch (error) {
        if (error.name !== "AbortError") {
            console.error("Profile sharing error:", error);

            setActionStatus(
                "Unable to share this profile.",
                true
            );
        }
    }
}


/* =========================================================
   REPORT MEMBER
========================================================= */

function reportMember() {
    if (!currentMemberData) return;

    const username = safeText(
        currentMemberData.username,
        "Unknown username"
    );

    const subject = encodeURIComponent(
        `IQRANIX Community Account Report: @${username}`
    );

    const body = encodeURIComponent(
        [
            "Hello IQRANIX Support,",
            "",
            "I would like to report a community account.",
            "",
            `Username: @${username}`,
            `Profile: ${currentProfileUrl}`,
            "",
            "Reason for reporting:",
            "",
            "Thank you."
        ].join("\n")
    );

    const emailUrl =
        `mailto:${MEMBER_CONFIG.contactEmail}` +
        `?subject=${subject}&body=${body}`;

    window.location.href = emailUrl;

    if (elements.moreMenu) {
        elements.moreMenu.classList.add("hidden");
    }
}


/* =========================================================
   OPEN MESSAGES
========================================================= */

function openMemberMessages() {
    if (!memberUid || !currentUser) return;

    /*
       Pass the member UID to the existing messages page.
       The messages page must support the ?uid= parameter
       to open the intended conversation directly.
    */

    const messageUrl = new URL(
        MEMBER_CONFIG.messagesPage,
        window.location.href
    );

    messageUrl.searchParams.set("uid", memberUid);

    window.location.href = messageUrl.href;
}


/* =========================================================
   SETUP PROFILE ACTIONS
========================================================= */

function setupProfileActions() {
    if (elements.followButton) {
        elements.followButton.addEventListener(
            "click",
            toggleFollowMember
        );
    }

    if (elements.messageButton) {
        elements.messageButton.addEventListener(
            "click",
            openMemberMessages
        );
    }

    if (elements.shareButton) {
        elements.shareButton.addEventListener(
            "click",
            shareMemberProfile
        );
    }

    if (elements.reportButton) {
        elements.reportButton.addEventListener(
            "click",
            reportMember
        );
    }
}


/* =========================================================
   LOAD COMPLETE MEMBER PAGE
========================================================= */

async function initializeMemberPage() {
    showPageStatus("Loading member profile...", "loading");

    try {
        await loadMemberProfile();

        if (!currentMemberData) {
            throw new Error("Member information is unavailable.");
        }

        await loadMemberContent();

        hidePageStatus();

    } catch (error) {
        console.error("IQRANIX member page error:", error);

        showPageError(
            error.message ||
            "Unable to load this member profile. Please try again."
        );
    }
}


/* =========================================================
   RETRY BUTTON
========================================================= */

function setupRetryButton() {
    if (!elements.retryButton) return;

    elements.retryButton.addEventListener("click", () => {
        initializeMemberPage();
    });
}


/* =========================================================
   AUTHENTICATION
========================================================= */

onAuthStateChanged(auth, async (user) => {
    if (!user) {
        const redirectUrl = encodeURIComponent(
            window.location.href
        );

        window.location.href =
            `${MEMBER_CONFIG.loginPage}?redirect=${redirectUrl}`;

        return;
    }

    currentUser = user;

    if (!memberUid) {
        showPageError(
            "No member profile was selected. Return to Discover and choose a member."
        );

        return;
    }

    if (memberUid === currentUser.uid) {
        window.location.replace("account.html");
        return;
    }

    await initializeMemberPage();
});


/* =========================================================
   INITIAL EVENT SETUP
========================================================= */

setupBackButton();

setupMoreMenu();

setupMemberTabs();

setupProfileActions();

setupRetryButton();


/* =========================================================
   END — IQRANIX PUBLIC MEMBER PROFILE
========================================================= */
