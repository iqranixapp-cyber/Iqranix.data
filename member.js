
/* =========================================================
   IQRANIX — PREMIUM PUBLIC MEMBER PROFILE
   Complete JavaScript | Firebase SDK 12.17.1

   GLOBAL FOLLOW SYNC:
   - Uses the shared follow-service.js
   - Live follow status from Firestore onSnapshot
   - Live follower and following totals
   - Same relationship path used by Account and Reels
========================================================= */

import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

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

import { auth, db } from "./firebase-config.js";

import {
    setFollowing,
    subscribeToFollowing
} from "./follow-service.js";


/* =========================================================
   1. PAGE ELEMENTS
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
   2. PAGE STATE
========================================================= */

const params = new URLSearchParams(window.location.search);
const memberUid = params.get("uid");

let currentUser = null;
let memberData = null;
let memberIsFollowing = false;
let memberIsPrivate = false;
let memberPosts = [];
let memberReels = [];
let loadingProfile = false;
let followRequestRunning = false;
let profilePictureLoader = null;

let memberFollowersTotal = null;
let memberFollowingTotal = null;

let stopFollowStatus = null;
let stopFollowersCount = null;
let stopFollowingCount = null;

let contentAccessState = null;
let profileLoadVersion = 0;


/* =========================================================
   3. GENERAL HELPERS
========================================================= */

function setText(element, value) {
    if (element) element.textContent = value ?? "";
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


function safeImageURL(value) {
    if (typeof value !== "string") return "";

    const url = value.trim();

    if (!url) return "";

    try {
        const parsed = new URL(url);

        return parsed.protocol === "https:" ||
            parsed.protocol === "http:"
            ? url
            : "";

    } catch {
        return "";
    }
}


function showActionMessage(message) {
    setText(elements.actionStatus, message);
}


function setButtonLoading(button, loading) {
    if (!button) return;

    button.disabled = loading;

    if (loading) {
        if (!button.dataset.originalHTML) {
            button.dataset.originalHTML = button.innerHTML;
        }

        button.innerHTML =
            '<i class="fa-solid fa-circle-notch fa-spin"></i>' +
            '<span>Please wait...</span>';

    } else if (button.dataset.originalHTML) {
        button.innerHTML = button.dataset.originalHTML;
        delete button.dataset.originalHTML;
    }
}


function stopFollowListeners() {
    [
        stopFollowStatus,
        stopFollowersCount,
        stopFollowingCount
    ].forEach(stop => {
        if (typeof stop === "function") stop();
    });

    stopFollowStatus = null;
    stopFollowersCount = null;
    stopFollowingCount = null;
}


/* =========================================================
   4. PAGE STATUS
========================================================= */

function showPageStatus(message, type = "loading") {
    if (!elements.pageStatus) return;

    elements.pageStatus.classList.remove("hidden");

    setText(elements.statusText, message);

    elements.retryButton?.classList.add("hidden");

    if (elements.statusIcon) {
        elements.statusIcon.className = type === "loading"
            ? "fa-solid fa-circle-notch fa-spin"
            : "fa-solid fa-circle-exclamation";

        if (type !== "loading") {
            elements.retryButton?.classList.remove("hidden");
        }
    }
}


function hidePageStatus() {
    elements.pageStatus?.classList.add("hidden");
}


/* =========================================================
   5. PROFILE PICTURE PRELOADER
========================================================= */

function preloadMemberAvatar(imageURL) {
    const safeURL = safeImageURL(imageURL);

    if (!safeURL) return showAvatarFallback();

    if (profilePictureLoader) {
        profilePictureLoader.onload = null;
        profilePictureLoader.onerror = null;
    }

    const loader = new Image();

    profilePictureLoader = loader;

    loader.fetchPriority = "high";
    loader.decoding = "async";

    loader.onload = async function () {
        if (profilePictureLoader !== loader) return;

        try {
            if (typeof loader.decode === "function") {
                await loader.decode();
            }
        } catch {
            // Image may already be decoded.
        }

        if (profilePictureLoader !== loader || !elements.avatar) return;

        elements.avatar.src = safeURL;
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

    loader.src = safeURL;
}


function showAvatarFallback() {
    if (elements.avatar) {
        elements.avatar.hidden = true;
        elements.avatar.removeAttribute("src");
    }

    if (elements.avatarFallback) {
        elements.avatarFallback.hidden = false;
    }
}


/* =========================================================
   6. PROFILE FIELD HELPERS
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
    const username = String(
        data.username || data.userName || "member"
    ).replace(/^@/, "");

    return "@" + username;
}


/* =========================================================
   7. FOLLOW BUTTON DISPLAY
========================================================= */

function updateFollowButton() {
    const button = elements.followButton;

    if (!button) return;

    button.classList.toggle("following", memberIsFollowing);

    button.innerHTML = memberIsFollowing
        ? '<i class="fa-solid fa-user-check"></i><span>Followed</span>'
        : '<i class="fa-solid fa-user-plus"></i><span>Follow</span>';

    button.setAttribute(
        "aria-label",
        memberIsFollowing ? "Followed" : "Follow"
    );

    button.setAttribute(
        "aria-pressed",
        memberIsFollowing ? "true" : "false"
    );

    button.disabled = followRequestRunning;
}


/* =========================================================
   8. LIVE FOLLOW RELATIONSHIP

   The shared service watches the exact relationship document:

   follows/{currentUserUid}/following/{memberUid}

   Account, Reels and Member all use this same document.
========================================================= */

function startFollowStatusSync() {
    if (!currentUser || !memberUid || memberUid === currentUser.uid) {
        return;
    }

    if (stopFollowStatus) stopFollowStatus();

    stopFollowStatus = subscribeToFollowing(
        currentUser.uid,
        memberUid,

        async isFollowing => {
            const previousState = memberIsFollowing;

            memberIsFollowing = Boolean(isFollowing);

            updateFollowButton();

            // If a private profile's access changed in another page,
            // update the visible content without requiring a refresh.

            if (
                memberIsPrivate &&
                previousState !== memberIsFollowing &&
                memberData
            ) {
                if (memberIsFollowing) {
                    if (contentAccessState !== "open") {
                        contentAccessState = "open";

                        try {
                            await loadMemberContent();
                        } catch (error) {
                            console.error(
                                "Private member content refresh failed:",
                                error
                            );
                        }
                    }
                } else {
                    contentAccessState = "closed";
                    showPrivateProfile();
                }
            }
        },

        error => {
            console.error(
                "Live follow-status listener failed:",
                error
            );

            showActionMessage(
                "Follow status could not be synchronized. Please refresh the page."
            );
        }
    );
}


/* =========================================================
   9. LIVE MEMBER STATISTICS

   Snapshots keep counts current when relationships are added
   or removed from Account, Reels, or another Member page.
========================================================= */

function startMemberStatisticsSync() {
    if (!memberUid) return;

    if (stopFollowersCount) stopFollowersCount();
    if (stopFollowingCount) stopFollowingCount();

    const followersQuery = query(
        collectionGroup(db, "following"),
        where("followingUid", "==", memberUid)
    );

    const followingCollection = collection(
        db,
        "follows",
        memberUid,
        "following"
    );

    stopFollowersCount = onSnapshot(
        followersQuery,

        snapshot => {
            memberFollowersTotal = snapshot.size;
            updateMemberStatistics();
        },

        error => {
            console.error(
                "Live followers count listener failed:",
                error
            );

            memberFollowersTotal = null;
            updateMemberStatistics();
        }
    );

    stopFollowingCount = onSnapshot(
        followingCollection,

        snapshot => {
            memberFollowingTotal = snapshot.size;
            updateMemberStatistics();
        },

        error => {
            console.error(
                "Live following count listener failed:",
                error
            );

            memberFollowingTotal = null;
            updateMemberStatistics();
        }
    );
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
}


/* =========================================================
   10. LOAD MEMBER PROFILE
========================================================= */

async function loadMemberProfile() {
    if (!memberUid) {
        throw new Error("No member ID was provided.");
    }

    const thisLoad = ++profileLoadVersion;

    showPageStatus("Loading member profile...");

    const memberSnapshot = await getDoc(
        doc(db, "users", memberUid)
    );

    if (thisLoad !== profileLoadVersion) return;

    if (!memberSnapshot.exists()) {
        throw new Error("This member account could not be found.");
    }

    memberData = memberSnapshot.data();

    if (
        memberData.disabled === true ||
        memberData.deleted === true
    ) {
        throw new Error("This member profile is unavailable.");
    }

    if (memberUid === currentUser.uid) {
        window.location.replace("account.html");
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
    setText(elements.bio, memberData.bio || memberData.about || "");

    if (elements.messageButton) {
        elements.messageButton.disabled = false;
    }

    // Start listeners before hiding the loader so initial state is
    // populated by Firestore and remains live afterward.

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
   11. PRIVATE PROFILE
========================================================= */

function showPrivateProfile() {
    memberPosts = [];
    memberReels = [];

    if (elements.postsGrid) {
        elements.postsGrid.innerHTML = `
            <div class="member-empty-state">
                <i class="fa-solid fa-lock"></i>
                <h3>Private profile</h3>
                <p>Follow this member to request access to their posts and Reels.</p>
            </div>`;
    }

    if (elements.reelsGrid) {
        elements.reelsGrid.innerHTML = `
            <div class="member-empty-state">
                <i class="fa-solid fa-lock"></i>
                <h3>Private content</h3>
                <p>This member's Reels are available to approved followers.</p>
            </div>`;
    }

    updateMemberStatistics();
}


/* =========================================================
   12. LOAD POSTS
========================================================= */

async function loadMemberPosts() {
    const postsQuery = query(
        collection(db, "posts"),
        where("uid", "==", memberUid),
        limit(100)
    );

    const snapshot = await getDocs(postsQuery);

    memberPosts = snapshot.docs
        .map(item => ({
            id: item.id,
            ...item.data()
        }))
        .filter(post =>
            post.isPrivate !== true &&
            post.private !== true
        );

    renderMemberPosts();
}


/* =========================================================
   13. LOAD REELS
========================================================= */

async function loadMemberReels() {
    const reelsQuery = query(
        collection(db, "reels"),
        where("uid", "==", memberUid),
        limit(100)
    );

    const snapshot = await getDocs(reelsQuery);

    memberReels = snapshot.docs
        .map(item => ({
            id: item.id,
            ...item.data()
        }))
        .filter(reel =>
            reel.isPrivate !== true &&
            reel.private !== true
        );

    renderMemberReels();
}


/* =========================================================
   14. CONTENT MEDIA HELPERS
========================================================= */

function getPostImage(post) {
    return post.imageUrl ||
        post.imageURL ||
        post.mediaUrl ||
        post.image ||
        post.photoURL ||
        post.photoUrl ||
        "";
}


function getReelThumbnail(reel) {
    return reel.thumbnailUrl ||
        reel.thumbnail ||
        reel.coverUrl ||
        reel.posterUrl ||
        reel.imageUrl ||
        reel.mediaUrl ||
        "";
}


function createContentCard(item, type) {
    const imageURL = safeImageURL(
        type === "post"
            ? getPostImage(item)
            : getReelThumbnail(item)
    );

    if (!imageURL) return null;

    const card = document.createElement("div");

    card.className = type === "post"
        ? "member-post-item"
        : "member-reel-item";

    card.dataset.contentId = item.id;

    const image = document.createElement("img");

    image.src = imageURL;

    image.alt = type === "post"
        ? "Member post"
        : "Member Reel thumbnail";

    image.loading = "lazy";
    image.decoding = "async";

    card.appendChild(image);

    return card;
}


function renderEmptyContent(grid, type) {
    if (!grid) return;

    grid.innerHTML = "";

    const empty = document.createElement("div");
    empty.className = "member-empty-state";

    const icon = document.createElement("i");

    icon.className = type === "posts"
        ? "fa-regular fa-images"
        : "fa-solid fa-clapperboard";

    const heading = document.createElement("h3");

    heading.textContent = type === "posts"
        ? "No posts yet"
        : "No Reels yet";

    const description = document.createElement("p");

    description.textContent = type === "posts"
        ? "This member has not shared any posts yet."
        : "This member has not shared any Reels yet.";

    empty.append(icon, heading, description);

    grid.appendChild(empty);
}


function renderMemberPosts() {
    const grid = elements.postsGrid;

    if (!grid) return;

    grid.innerHTML = "";

    const fragment = document.createDocumentFragment();

    let visibleCount = 0;

    memberPosts.forEach(post => {
        const card = createContentCard(post, "post");

        if (!card) return;

        fragment.appendChild(card);
        visibleCount++;
    });

    if (!visibleCount) {
        return renderEmptyContent(grid, "posts");
    }

    grid.appendChild(fragment);
}


function renderMemberReels() {
    const grid = elements.reelsGrid;

    if (!grid) return;

    grid.innerHTML = "";

    const fragment = document.createDocumentFragment();

    let visibleCount = 0;

    memberReels.forEach(reel => {
        const card = createContentCard(reel, "reel");

        if (!card) return;

        fragment.appendChild(card);
        visibleCount++;
    });

    if (!visibleCount) {
        return renderEmptyContent(grid, "reels");
    }

    grid.appendChild(fragment);
}


async function loadMemberContent() {
    if (memberIsPrivate && !memberIsFollowing) {
        contentAccessState = "closed";
        showPrivateProfile();
        return;
    }

    if (elements.postsGrid) {
        elements.postsGrid.innerHTML = `
            <div class="member-loading">
                <i class="fa-solid fa-circle-notch fa-spin"></i>
                <p>Loading posts...</p>
            </div>`;
    }

    if (elements.reelsGrid) {
        elements.reelsGrid.innerHTML = `
            <div class="member-loading">
                <i class="fa-solid fa-circle-notch fa-spin"></i>
                <p>Loading Reels...</p>
            </div>`;
    }

    const results = await Promise.allSettled([
        loadMemberPosts(),
        loadMemberReels()
    ]);

    const failed = results.some(
        result => result.status === "rejected"
    );

    if (failed) {
        console.error(
            "Some member content could not be loaded:",
            results.filter(
                result => result.status === "rejected"
            )
        );
    }

    updateMemberStatistics();
}


/* =========================================================
   15. FOLLOW / UNFOLLOW

   All pages call setFollowing() from follow-service.js.
   Do not create a separate relationship format here.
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

    const nextFollowingState = !memberIsFollowing;

    setButtonLoading(elements.followButton, true);

    showActionMessage("");

    try {
        await setFollowing(
            currentUser.uid,
            memberUid,
            nextFollowingState
        );

        // The onSnapshot listener is authoritative and updates the
        // button and private-profile access when Firestore confirms.

        showActionMessage(
            nextFollowingState
                ? "You are now following this member."
                : "You unfollowed this member."
        );

    } catch (error) {
        console.error("Follow operation failed:", error);

        showActionMessage(
            error.code === "permission-denied"
                ? "Firestore denied the follow request. Please check your follow permissions."
                : error.message ||
                  "Unable to update your follow status. Please try again."
        );

    } finally {
        followRequestRunning = false;
        updateFollowButton();
    }
}


/* =========================================================
   16. CONTENT TAB SWITCHING
========================================================= */

function activateTab(tabName) {
    elements.tabs.forEach(tab => {
        tab.classList.toggle(
            "active",
            tab.dataset.tab === tabName
        );
    });

    elements.postsPanel?.classList.toggle(
        "active",
        tabName === "posts"
    );

    elements.reelsPanel?.classList.toggle(
        "active",
        tabName === "reels"
    );
}


/* =========================================================
   17. MESSAGE MEMBER
========================================================= */

function messageMember() {
    if (!memberUid) return;

    window.location.href =
        "messages.html?uid=" +
        encodeURIComponent(memberUid);
}


/* =========================================================
   18. SHARE MEMBER PROFILE
========================================================= */

async function shareMemberProfile() {
    const profileURL = window.location.href;

    const shareData = {
        title: getMemberName(memberData || {}),
        text: "View this member's IQRANIX profile.",
        url: profileURL
    };

    try {
        if (navigator.share) {
            await navigator.share(shareData);

        } else if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(profileURL);

            showActionMessage("Profile link copied.");

        } else {
            window.prompt(
                "Copy this profile link:",
                profileURL
            );
        }

    } catch (error) {
        if (error.name !== "AbortError") {
            console.error("Share failed:", error);

            showActionMessage(
                "Unable to share this profile."
            );
        }
    }
}


/* =========================================================
   19. REPORT MEMBER
========================================================= */

function reportMember() {
    if (!memberUid) return;

    const subject = encodeURIComponent(
        "IQRANIX Community Account Report"
    );

    const body = encodeURIComponent(
        "I would like to report an IQRANIX community account.\n\n" +
        "Member UID: " + memberUid + "\n" +
        "Username: " + (memberData?.username || "Unknown") +
        "\n\nReason for report:\n"
    );

    window.location.href =
        "mailto:iqranix.app@gmail.com?subject=" +
        subject +
        "&body=" +
        body;
}


/* =========================================================
   20. MORE MENU AND NAVIGATION
========================================================= */

function toggleMoreMenu() {
    elements.moreMenu?.classList.toggle("hidden");
}


function closeMoreMenu() {
    elements.moreMenu?.classList.add("hidden");
}


function goBack() {
    if (window.history.length > 1) {
        window.history.back();
    } else {
        window.location.href = "account.html";
    }
}


/* =========================================================
   21. RETRY PROFILE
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
   22. EVENT LISTENERS
========================================================= */

elements.backButton?.addEventListener(
    "click",
    goBack
);

elements.moreButton?.addEventListener(
    "click",
    toggleMoreMenu
);

elements.shareButton?.addEventListener("click", () => {
    closeMoreMenu();
    shareMemberProfile();
});

elements.reportButton?.addEventListener("click", () => {
    closeMoreMenu();
    reportMember();
});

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
    }
});


/* =========================================================
   23. FIREBASE AUTHENTICATION
========================================================= */

onAuthStateChanged(auth, async user => {
    if (!user) {
        stopFollowListeners();

        const redirect =
            "member.html?uid=" +
            encodeURIComponent(memberUid || "");

        window.location.replace(
            "login.html?redirect=" +
            encodeURIComponent(redirect)
        );

        return;
    }

    // If the authenticated account changes, discard old listeners.

    if (currentUser && currentUser.uid !== user.uid) {
        stopFollowListeners();
    }

    currentUser = user;

    await retryProfile();
});


/* Clean up listeners when the page is being left. */

window.addEventListener(
    "pagehide",
    stopFollowListeners
);


/* =========================================================
   END — IQRANIX PUBLIC MEMBER PROFILE
========================================================= */
