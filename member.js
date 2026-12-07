
/* =========================================================
   IQRANIX — PREMIUM PUBLIC MEMBER PROFILE
   Complete JavaScript

   File: member.js
   Firebase SDK: 12.17.1

   Features:
   - Public member profile
   - Fast profile picture preloading
   - Follow / Unfollow
   - Followers and following statistics
   - Posts and Reels
   - Private profile handling
   - Share and report
   - Retry and error handling

   Collections:
   - users
   - posts
   - reels

========================================================= */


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


function getArray(value) {

    return Array.isArray(value) ? value : [];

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


function setButtonLoading(button, loading, originalText) {

    if (!button) return;

    button.disabled = loading;

    if (loading) {

        button.dataset.originalHTML = button.innerHTML;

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


    if (type === "loading") {

        elements.statusIcon.className =
            "fa-solid fa-circle-notch fa-spin";

    } else {

        elements.statusIcon.className =
            "fa-solid fa-circle-exclamation";

        elements.retryButton?.classList.remove("hidden");

    }

}


function hidePageStatus() {

    elements.pageStatus?.classList.add("hidden");

}



/* =========================================================
   5. PROFILE PICTURE PRELOADER

   Starts downloading the image immediately after its
   URL is retrieved.

   The image is displayed only after loading succeeds.

   This prevents the profile from showing a broken image.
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
   8. MEMBER STATISTICS
========================================================= */

function updateMemberStatistics() {

    if (!memberData) return;


    const followers = getArray(memberData.followers);

    const following = getArray(memberData.following);


    const followerCount =

        typeof memberData.followersCount === "number"

            ? memberData.followersCount

            : followers.length;


    const followingCount =

        typeof memberData.followingCount === "number"

            ? memberData.followingCount

            : following.length;


    setText(

        elements.followersCount,

        formatCount(followerCount)

    );


    setText(

        elements.followingCount,

        formatCount(followingCount)

    );


    setText(

        elements.postsCount,

        formatCount(memberPosts.length)

    );

}



/* =========================================================
   9. FOLLOW BUTTON DISPLAY
========================================================= */

function updateFollowButton() {

    if (!elements.followButton) return;


    if (memberIsFollowing) {

        elements.followButton.classList.add("following");

        elements.followButton.innerHTML =

            '<i class="fa-solid fa-user-check"></i>' +

            '<span>Following</span>';

    } else {

        elements.followButton.classList.remove("following");

        elements.followButton.innerHTML =

            '<i class="fa-solid fa-user-plus"></i>' +

            '<span>Follow</span>';

    }

}



/* =========================================================
   10. LOAD MEMBER PROFILE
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


    memberIsPrivate =

        memberData.isPrivate === true ||

        memberData.private === true ||

        memberData.privateAccount === true;


    const followers = getArray(memberData.followers);


    memberIsFollowing =

        followers.includes(currentUser.uid);


    // Own profile should use the Account page.

    if (memberUid === currentUser.uid) {

        window.location.replace("account.html");

        return;

    }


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


    updateFollowButton();


    if (elements.messageButton) {

        elements.messageButton.disabled = false;

    }


    updateMemberStatistics();


    hidePageStatus();


    if (memberIsPrivate && !memberIsFollowing) {

        showPrivateProfile();

        return;

    }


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
   12. LOAD POSTS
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
   13. LOAD REELS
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
   14. GET POST IMAGE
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
   15. GET REEL THUMBNAIL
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
   16. CREATE CONTENT CARD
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
   17. EMPTY CONTENT DISPLAY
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
   18. RENDER POSTS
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
   19. RENDER REELS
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
   20. LOAD MEMBER CONTENT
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
   21. FOLLOW / UNFOLLOW

   Uses the existing followers and following arrays.

   Firestore security rules must permit the authenticated
   user to update their own following array and the target
   user's followers array.

========================================================= */

async function toggleFollow() {

    if (!currentUser || !memberUid) return;


    if (followRequestRunning) return;


    if (memberIsPrivate && !memberIsFollowing) {

        showActionMessage(

            "Follow this member to request access."

        );

    }


    followRequestRunning = true;


    const wasFollowing = memberIsFollowing;

    const nextFollowingState = !wasFollowing;


    setButtonLoading(elements.followButton, true);


    try {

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


        const batch = writeBatch(db);


        if (nextFollowingState) {

            batch.update(

                currentUserRef,

                {

                    following: arrayUnion(memberUid)

                }

            );


            batch.update(

                memberRef,

                {

                    followers: arrayUnion(currentUser.uid)

                }

            );

        } else {

            batch.update(

                currentUserRef,

                {

                    following: arrayRemove(memberUid)

                }

            );


            batch.update(

                memberRef,

                {

                    followers: arrayRemove(currentUser.uid)

                }

            );

        }


        await batch.commit();


        memberIsFollowing = nextFollowingState;


        // Keep the locally displayed profile data in sync.

        const followers = getArray(memberData.followers);


        if (memberIsFollowing) {

            if (!followers.includes(currentUser.uid)) {

                followers.push(currentUser.uid);

            }

        } else {

            memberData.followers = followers.filter(

                uid => uid !== currentUser.uid

            );

        }


        if (memberIsFollowing) {

            memberData.followers = followers;

        }


        updateFollowButton();


        const updatedFollowers = getArray(

            memberData.followers

        );


        setText(

            elements.followersCount,

            formatCount(updatedFollowers.length)

        );


        showActionMessage(

            memberIsFollowing

                ? "You are now following this member."

                : "You unfollowed this member."

        );


        if (memberIsPrivate) {

            if (memberIsFollowing) {

                await loadMemberContent();

            } else {

                showPrivateProfile();

            }

        }

    } catch (error) {

        console.error("Follow operation failed:", error);


        showActionMessage(

            error.code === "permission-denied"

                ? "Your account does not have permission to complete this action."

                : "Unable to update your follow status. Please try again."

        );

    } finally {

        followRequestRunning = false;

        setButtonLoading(elements.followButton, false);

        updateFollowButton();

    }

}



/* =========================================================
   22. CONTENT TAB SWITCHING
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
   23. MESSAGE MEMBER
========================================================= */

function messageMember() {

    if (!memberUid) return;


    window.location.href =

        "messages.html?uid=" +

        encodeURIComponent(memberUid);

}



/* =========================================================
   24. SHARE MEMBER PROFILE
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
   25. REPORT MEMBER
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
   26. MORE MENU
========================================================= */

function toggleMoreMenu() {

    elements.moreMenu?.classList.toggle("hidden");

}


function closeMoreMenu() {

    elements.moreMenu?.classList.add("hidden");

}



/* =========================================================
   27. BACK BUTTON
========================================================= */

function goBack() {

    if (window.history.length > 1) {

        window.history.back();

    } else {

        window.location.href = "account.html";

    }

}



/* =========================================================
   28. RETRY PROFILE
========================================================= */

async function retryProfile() {

    if (loadingProfile) return;


    loadingProfile = true;


    try {

        await loadMemberProfile();

    } catch (error) {

        console.error("Member profile loading failed:", error);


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
   29. EVENT LISTENERS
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
   30. FIREBASE AUTHENTICATION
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
