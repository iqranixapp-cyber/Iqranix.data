
/* =========================================================
   IQRANIX — PREMIUM PUBLIC MEMBER PROFILE
   Complete JavaScript
   Firebase SDK: 12.17.1

   Features:
   - Public member profile
   - Fast profile picture preloading
   - Follow / Unfollow
   - Duplicate-follow protection
   - Relationship-based statistics
   - Posts and Reels
   - Private profile handling
   - Share and report
   - Retry and error handling

   Follow relationship:
   follows/{followerUid}/following/{targetUid}

========================================================= */

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    doc,
    getDoc,
    getDocs,
    getCountFromServer,
    collection,
    collectionGroup,
    query,
    where,
    limit,
    runTransaction,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

import {
    auth,
    db
} from "./firebase-config.js";


/* =========================================================
   1. PAGE ELEMENTS
========================================================= */

const elements = {

    backButton:
        document.getElementById("memberBackButton"),

    moreButton:
        document.getElementById("memberMoreButton"),

    moreMenu:
        document.getElementById("memberMoreMenu"),

    shareButton:
        document.getElementById("shareMemberButton"),

    reportButton:
        document.getElementById("reportMemberButton"),

    avatar:
        document.getElementById("memberAvatar"),

    avatarFallback:
        document.getElementById("memberAvatarFallback"),

    name:
        document.getElementById("memberName"),

    username:
        document.getElementById("memberUsername"),

    bio:
        document.getElementById("memberBio"),

    postsCount:
        document.getElementById("memberPostsCount"),

    followersCount:
        document.getElementById("memberFollowersCount"),

    followingCount:
        document.getElementById("memberFollowingCount"),

    followButton:
        document.getElementById("memberFollowButton"),

    messageButton:
        document.getElementById("memberMessageButton"),

    actionStatus:
        document.getElementById("memberActionStatus"),

    tabs:
        document.querySelectorAll(".member-content-tab"),

    postsPanel:
        document.getElementById("memberPostsPanel"),

    reelsPanel:
        document.getElementById("memberReelsPanel"),

    postsGrid:
        document.getElementById("memberPostsGrid"),

    reelsGrid:
        document.getElementById("memberReelsGrid"),

    pageStatus:
        document.getElementById("memberPageStatus"),

    statusIcon:
        document.getElementById("memberStatusIcon"),

    statusText:
        document.getElementById("memberStatusText"),

    retryButton:
        document.getElementById("memberRetryButton")

};


/* =========================================================
   2. PAGE STATE
========================================================= */

const params = new URLSearchParams(
    window.location.search
);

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


/* =========================================================
   3. GENERAL HELPERS
========================================================= */

function setText(element, value) {

    if (!element) return;

    element.textContent = value ?? "";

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

        if (
            parsed.protocol === "https:" ||
            parsed.protocol === "http:"
        ) {

            return url;

        }

    } catch {

        return "";

    }

    return "";

}


function showActionMessage(message) {

    setText(elements.actionStatus, message);

}


function setButtonLoading(button, loading) {

    if (!button) return;

    button.disabled = loading;

    if (loading) {

        if (!button.dataset.originalHTML) {

            button.dataset.originalHTML =
                button.innerHTML;

        }

        button.innerHTML =
            '<i class="fa-solid fa-circle-notch fa-spin"></i>' +
            '<span>Please wait...</span>';

    } else if (button.dataset.originalHTML) {

        button.innerHTML = button.dataset.originalHTML;

        delete button.dataset.originalHTML;

    }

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

        if (type === "loading") {

            elements.statusIcon.className =
                "fa-solid fa-circle-notch fa-spin";

        } else {

            elements.statusIcon.className =
                "fa-solid fa-circle-exclamation";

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

    if (!safeURL) {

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

    loader.onload = async function () {

        if (profilePictureLoader !== loader) return;

        try {

            if (typeof loader.decode === "function") {

                await loader.decode();

            }

        } catch {

            // Image may already be decoded.

        }

        if (profilePictureLoader !== loader) return;

        if (!elements.avatar) return;

        elements.avatar.src = safeURL;

        elements.avatar.hidden = false;

        elements.avatar.style.display = "block";

        if (elements.avatarFallback) {

            elements.avatarFallback.hidden = true;

        }

    };

    loader.onerror = function () {

        if (profilePictureLoader !== loader) return;

        showAvatarFallback();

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
   6. PROFILE AVATAR FIELD DETECTION
========================================================= */

function getMemberAvatarURL(data) {

    return (

        data.photoURL ||

        data.photoUrl ||

        data.avatar ||

        data.avatarURL ||

        data.profilePicture ||

        data.profileImage ||

        data.imageURL ||

        data.image ||

        ""

    );

}


/* =========================================================
   7. PROFILE NAME AND USERNAME
========================================================= */

function getMemberName(data) {

    return (

        data.displayName ||

        data.fullName ||

        data.name ||

        data.username ||

        "IQRANIX Member"

    );

}


function getMemberUsername(data) {

    let username =

        data.username ||

        data.userName ||

        "member";

    username = String(username).replace(/^@/, "");

    return "@" + username;

}


/* =========================================================
   8. FOLLOW RELATIONSHIP REFERENCES

   This path must match Firestore rules exactly.
========================================================= */

function getFollowingRef(followerUid, targetUid) {

    return doc(

        db,

        "follows",

        followerUid,

        "following",

        targetUid

    );

}


/* =========================================================
   9. LOAD FOLLOW STATUS

   The relationship document is the source of truth.
========================================================= */

async function loadFollowStatus() {

    if (!currentUser || !memberUid) return;

    const relationshipRef = getFollowingRef(

        currentUser.uid,

        memberUid

    );

    const relationshipSnapshot = await getDoc(
        relationshipRef
    );

    memberIsFollowing = relationshipSnapshot.exists();

    updateFollowButton();

}


/* =========================================================
   10. LOAD MEMBER STATISTICS

   The two counts are loaded independently.

   IMPORTANT:
   A failed statistics query must never undo a follow.

   The followers count uses a collection-group query.
   That query requires suitable Firestore collection-group
   read permissions.
========================================================= */

async function loadMemberStatistics() {

    if (!memberUid) return;

    const memberFollowingRef = collection(

        db,

        "follows",

        memberUid,

        "following"

    );

    const memberFollowersQuery = query(

        collectionGroup(db, "following"),

        where(
            "followingUid",
            "==",
            memberUid
        )

    );

    const results = await Promise.allSettled([

        getCountFromServer(memberFollowersQuery),

        getCountFromServer(memberFollowingRef)

    ]);


    // Followers count.

    if (results[0].status === "fulfilled") {

        memberFollowersTotal =
            results[0].value.data().count;

    } else {

        console.error(
            "Followers count query failed:",
            results[0].reason
        );

        memberFollowersTotal = null;

    }


    // Following count.

    if (results[1].status === "fulfilled") {

        memberFollowingTotal =
            results[1].value.data().count;

    } else {

        console.error(
            "Following count query failed:",
            results[1].reason
        );

        memberFollowingTotal = null;

    }

    updateMemberStatistics();

}


/* =========================================================
   11. MEMBER STATISTICS DISPLAY
========================================================= */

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
   12. FOLLOW BUTTON DISPLAY
========================================================= */

function updateFollowButton() {

    if (!elements.followButton) return;

    if (memberIsFollowing) {

        elements.followButton.classList.add("following");

        elements.followButton.innerHTML =

            '<i class="fa-solid fa-user-check"></i>' +

            '<span>Followed</span>';

        elements.followButton.setAttribute(
            "aria-label",
            "Followed"
        );

        elements.followButton.setAttribute(
            "aria-pressed",
            "true"
        );

    } else {

        elements.followButton.classList.remove("following");

        elements.followButton.innerHTML =

            '<i class="fa-solid fa-user-plus"></i>' +

            '<span>Follow</span>';

        elements.followButton.setAttribute(
            "aria-label",
            "Follow"
        );

        elements.followButton.setAttribute(
            "aria-pressed",
            "false"
        );

    }

}


/* =========================================================
   13. LOAD MEMBER PROFILE
========================================================= */

async function loadMemberProfile() {

    if (!memberUid) {

        throw new Error("No member ID was provided.");

    }

    showPageStatus("Loading member profile...");

    const memberRef = doc(

        db,

        "users",

        memberUid

    );

    const memberSnapshot = await getDoc(memberRef);

    if (!memberSnapshot.exists()) {

        throw new Error(
            "This member account could not be found."
        );

    }

    memberData = memberSnapshot.data();

    if (
        memberData.disabled === true ||
        memberData.deleted === true
    ) {

        throw new Error(
            "This member profile is unavailable."
        );

    }

    // Own profile should use the Account page.

    if (memberUid === currentUser.uid) {

        window.location.replace("account.html");

        return;

    }

    memberIsPrivate =

        memberData.isPrivate === true ||

        memberData.private === true ||

        memberData.privateAccount === true;


    // Load the real relationship document.

    await loadFollowStatus();


    // Begin avatar loading immediately.

    preloadMemberAvatar(

        getMemberAvatarURL(memberData)

    );


    setText(

        elements.name,

        getMemberName(memberData)

    );

    setText(

        elements.username,

        getMemberUsername(memberData)

    );

    setText(

        elements.bio,

        memberData.bio ||

        memberData.about ||

        ""

    );

    if (elements.messageButton) {

        elements.messageButton.disabled = false;

    }


    // Load statistics without blocking profile display.

    try {

        await loadMemberStatistics();

    } catch (error) {

        console.error(
            "Member statistics error:",
            error
        );

    }

    hidePageStatus();

    if (memberIsPrivate && !memberIsFollowing) {

        showPrivateProfile();

        return;

    }

    await loadMemberContent();

}


/* =========================================================
   14. PRIVATE PROFILE
========================================================= */

function showPrivateProfile() {

    memberPosts = [];

    memberReels = [];

    if (elements.postsGrid) {

        elements.postsGrid.innerHTML = `

            <div class="member-empty-state">

                <i class="fa-solid fa-lock"></i>

                <h3>Private profile</h3>

                <p>

                    Follow this member to request access

                    to their posts and Reels.

                </p>

            </div>

        `;

    }

    if (elements.reelsGrid) {

        elements.reelsGrid.innerHTML = `

            <div class="member-empty-state">

                <i class="fa-solid fa-lock"></i>

                <h3>Private content</h3>

                <p>

                    This member's Reels are available

                    to approved followers.

                </p>

            </div>

        `;

    }

    updateMemberStatistics();

}


/* =========================================================
   15. LOAD POSTS
========================================================= */

async function loadMemberPosts() {

    const postsRef = collection(db, "posts");

    const postsQuery = query(

        postsRef,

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

        );

    renderMemberPosts();

}


/* =========================================================
   16. LOAD REELS
========================================================= */

async function loadMemberReels() {

    const reelsRef = collection(db, "reels");

    const reelsQuery = query(

        reelsRef,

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

            reel.private !== true

        );

    renderMemberReels();

}


/* =========================================================
   17. GET POST IMAGE
========================================================= */

function getPostImage(post) {

    return (

        post.imageUrl ||

        post.imageURL ||

        post.mediaUrl ||

        post.image ||

        post.photoURL ||

        post.photoUrl ||

        ""

    );

}


/* =========================================================
   18. GET REEL THUMBNAIL
========================================================= */

function getReelThumbnail(reel) {

    return (

        reel.thumbnailUrl ||

        reel.thumbnail ||

        reel.coverUrl ||

        reel.posterUrl ||

        reel.imageUrl ||

        reel.mediaUrl ||

        ""

    );

}


/* =========================================================
   19. CREATE CONTENT CARD
========================================================= */

function createContentCard(item, type) {

    const imageURL = safeImageURL(

        type === "post"

            ? getPostImage(item)

            : getReelThumbnail(item)

    );

    if (!imageURL) return null;

    const card = document.createElement("div");

    card.className =

        type === "post"

            ? "member-post-item"

            : "member-reel-item";

    card.dataset.contentId = item.id;

    const image = document.createElement("img");

    image.src = imageURL;

    image.alt =

        type === "post"

            ? "Member post"

            : "Member Reel thumbnail";

    image.loading = "lazy";

    image.decoding = "async";

    card.appendChild(image);

    return card;

}


/* =========================================================
   20. EMPTY CONTENT DISPLAY
========================================================= */

function renderEmptyContent(grid, type) {

    if (!grid) return;

    grid.innerHTML = "";

    const empty = document.createElement("div");

    empty.className = "member-empty-state";

    const icon = document.createElement("i");

    icon.className =

        type === "posts"

            ? "fa-regular fa-images"

            : "fa-solid fa-clapperboard";

    const heading = document.createElement("h3");

    heading.textContent =

        type === "posts"

            ? "No posts yet"

            : "No Reels yet";

    const description = document.createElement("p");

    description.textContent =

        type === "posts"

            ? "This member has not shared any posts yet."

            : "This member has not shared any Reels yet.";

    empty.append(icon, heading, description);

    grid.appendChild(empty);

}


/* =========================================================
   21. RENDER POSTS
========================================================= */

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

        renderEmptyContent(grid, "posts");

        return;

    }

    grid.appendChild(fragment);

}


/* =========================================================
   22. RENDER REELS
========================================================= */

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

        renderEmptyContent(grid, "reels");

        return;

    }

    grid.appendChild(fragment);

}


/* =========================================================
   23. LOAD MEMBER CONTENT
========================================================= */

async function loadMemberContent() {

    if (memberIsPrivate && !memberIsFollowing) {

        showPrivateProfile();

        return;

    }

    if (elements.postsGrid) {

        elements.postsGrid.innerHTML = `

            <div class="member-loading">

                <i class="fa-solid fa-circle-notch fa-spin"></i>

                <p>Loading posts...</p>

            </div>

        `;

    }

    if (elements.reelsGrid) {

        elements.reelsGrid.innerHTML = `

            <div class="member-loading">

                <i class="fa-solid fa-circle-notch fa-spin"></i>

                <p>Loading Reels...</p>

            </div>

        `;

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
   24. FOLLOW / UNFOLLOW

   Uses:
   follows/{followerUid}/following/{targetUid}

   No user arrays or user counters are modified.

   The relationship document is the source of truth.
========================================================= */

async function toggleFollow() {

    if (!currentUser || !memberUid) return;

    if (followRequestRunning) return;

    if (memberUid === currentUser.uid) return;

    followRequestRunning = true;

    const wasFollowing = memberIsFollowing;

    const nextFollowingState = !wasFollowing;

    let relationshipUpdated = false;

    setButtonLoading(elements.followButton, true);

    showActionMessage("");

    try {

        const relationshipRef = getFollowingRef(

            currentUser.uid,

            memberUid

        );

        const currentUserRef = doc(

            db,

            "users",

            currentUser.uid

        );

        const memberRef = doc(

            db,

            "users",

            memberUid

        );


        const transactionResult = await runTransaction(

            db,

            async transaction => {

                const relationshipSnapshot =
                    await transaction.get(relationshipRef);


                // FOLLOW

                if (nextFollowingState) {

                    // Prevent duplicate follow creation.

                    if (relationshipSnapshot.exists()) {

                        return "already-followed";

                    }

                    const [

                        currentUserSnapshot,

                        memberSnapshot

                    ] = await Promise.all([

                        transaction.get(currentUserRef),

                        transaction.get(memberRef)

                    ]);

                    if (
                        !currentUserSnapshot.exists() ||
                        !memberSnapshot.exists()
                    ) {

                        throw new Error(
                            "One of these accounts no longer exists."
                        );

                    }

                    transaction.set(

                        relationshipRef,

                        {

                            followerUid: currentUser.uid,

                            followingUid: memberUid,

                            createdAt: serverTimestamp()

                        }

                    );

                    return "followed";

                }


                // UNFOLLOW

                if (!relationshipSnapshot.exists()) {

                    return "already-unfollowed";

                }

                transaction.delete(relationshipRef);

                return "unfollowed";

            }

        );


        // The transaction completed successfully.
        // Update the button using the confirmed result.

        memberIsFollowing =

            transactionResult === "followed" ||

            transactionResult === "already-followed";

        relationshipUpdated = true;

        updateFollowButton();


        // Show the relationship result immediately.

        showActionMessage(

            memberIsFollowing

                ? "You are now following this member."

                : "You unfollowed this member."

        );


        // Refresh counts separately.
        // A count-query error cannot reverse the relationship.

        try {

            await loadMemberStatistics();

        } catch (statisticsError) {

            console.error(

                "Follow saved, but statistics could not refresh:",

                statisticsError

            );

        }


        // Handle private profile access.

        if (memberIsPrivate) {

            if (memberIsFollowing) {

                await loadMemberContent();

            } else {

                showPrivateProfile();

            }

        }

    } catch (error) {

        console.error(

            "Follow operation failed:",

            error

        );


        // Only restore the previous state if the
        // relationship transaction itself failed.

        if (!relationshipUpdated) {

            memberIsFollowing = wasFollowing;

        }

        updateFollowButton();


        showActionMessage(

            error.code === "permission-denied"

                ? "Firestore denied the follow request. Please check your follow permissions."

                : error.message ||

                  "Unable to update your follow status. Please try again."

        );

    } finally {

        followRequestRunning = false;

        setButtonLoading(elements.followButton, false);

        updateFollowButton();

    }

}


/* =========================================================
   25. CONTENT TAB SWITCHING
========================================================= */

function activateTab(tabName) {

    elements.tabs.forEach(tab => {

        const active = tab.dataset.tab === tabName;

        tab.classList.toggle("active", active);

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
   26. MESSAGE MEMBER
========================================================= */

function messageMember() {

    if (!memberUid) return;

    window.location.href =

        "messages.html?uid=" +

        encodeURIComponent(memberUid);

}


/* =========================================================
   27. SHARE MEMBER PROFILE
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
   28. REPORT MEMBER
========================================================= */

function reportMember() {

    if (!memberUid) return;

    const subject = encodeURIComponent(

        "IQRANIX Community Account Report"

    );

    const body = encodeURIComponent(

        "I would like to report an IQRANIX community account.\n\n" +

        "Member UID: " + memberUid + "\n" +

        "Username: " +

        (memberData?.username || "Unknown") +

        "\n\nReason for report:\n"

    );

    window.location.href =

        "mailto:iqranix.app@gmail.com" +

        "?subject=" + subject +

        "&body=" + body;

}


/* =========================================================
   29. MORE MENU
========================================================= */

function toggleMoreMenu() {

    elements.moreMenu?.classList.toggle("hidden");

}


function closeMoreMenu() {

    elements.moreMenu?.classList.add("hidden");

}


/* =========================================================
   30. BACK BUTTON
========================================================= */

function goBack() {

    if (window.history.length > 1) {

        window.history.back();

    } else {

        window.location.href = "account.html";

    }

}


/* =========================================================
   31. RETRY PROFILE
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
   32. EVENT LISTENERS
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

    }

});


/* =========================================================
   33. FIREBASE AUTHENTICATION
========================================================= */

onAuthStateChanged(auth, async user => {

    if (!user) {

        const redirect =

            "member.html?uid=" +

            encodeURIComponent(memberUid || "");

        window.location.replace(

            "login.html?redirect=" +

            encodeURIComponent(redirect)

        );

        return;

    }

    currentUser = user;

    await retryProfile();

});


/* =========================================================
   END — IQRANIX PUBLIC MEMBER PROFILE
========================================================= */
