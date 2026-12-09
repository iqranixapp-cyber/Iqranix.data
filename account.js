
/* =========================================================
   IQRANIX COMMUNITY ACCOUNT
   Complete Account JavaScript
   Firebase SDK 12.17.1

   Features:
   - Account profile
   - Posts and Reels
   - Suggested members
   - Tappable member cards
   - Public member account navigation
   - Follow / Unfollow
   - Duplicate-follow protection
   - Live follower/following counts
   - Community member count
   - Profile editing
   - Share profile
   - Account settings
========================================================= */

import { auth, db } from "./firebase-config.js";

import {
    onAuthStateChanged,
    signOut,
    updateProfile
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    collection,
    collectionGroup,
    doc,
    getDoc,
    getDocs,
    getCountFromServer,
    query,
    where,
    limit,
    setDoc,
    deleteDoc,
    runTransaction,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


/* =========================================================
   ELEMENTS
========================================================= */

const $ = id => document.getElementById(id);

const el = {

    backButton: $("backButton"),

    settingsButton: $("settingsButton"),
    settingsMenu: $("settingsMenu"),
    settingsEditButton: $("settingsEditButton"),
    signOutButton: $("signOutButton"),

    accountAvatar: $("accountAvatar"),
    avatarFallback: $("avatarFallback"),

    accountName: $("accountName"),
    accountUsername: $("accountUsername"),
    accountBio: $("accountBio"),

    postsCount: $("postsCount"),
    followersCount: $("followersCount"),
    followingCount: $("followingCount"),

    editAccountButton: $("editAccountButton"),
    shareProfileButton: $("shareProfileButton"),

    suggestedUsers: $("suggestedUsers"),

    postsGrid: $("postsGrid"),
    reelsGrid: $("reelsGrid"),

    postsPanel: $("postsPanel"),
    reelsPanel: $("reelsPanel"),

    communityMembersCount: $("communityMembersCount"),

    quranPagesRead: $("quranPagesRead"),
    quranTotalPages: $("quranTotalPages"),
    quranProgressBar: $("quranProgressBar"),
    quranProgressCard: $("quranProgressCard"),

    faithJourneyView: $("faithJourneyView"),
    achievementsView: $("achievementsView"),

    editModal: $("editModal"),
    closeEditModal: $("closeEditModal"),
    editName: $("editName"),
    editBio: $("editBio"),
    saveAccountButton: $("saveAccountButton"),
    editStatus: $("editStatus"),

    shareModal: $("shareModal"),
    closeShareModal: $("closeShareModal"),
    shareProfileLink: $("shareProfileLink"),
    copyProfileLink: $("copyProfileLink")

};


/* =========================================================
   STATE
========================================================= */

let currentUser = null;

let currentUserData = {};

let postsData = [];

let reelsData = [];

let followingIds = [];

let followersTotal = 0;

let followingTotal = 0;

let eventsInitialized = false;

const BUNNY_CDN_HOSTNAME =
    "vz-6b8c98ef-d07c-cdn.net";

const TOTAL_QURAN_PAGES = 604;


/* =========================================================
   GENERAL HELPERS
========================================================= */

function displayName(user = currentUserData) {

    return (
        user.displayName ||
        user.name ||
        user.username ||
        "IQRANIX Member"
    );
}


function username(user = currentUserData) {

    return String(user.username || "member")
        .replace(/^@/, "");
}


function avatarUrl(user = currentUserData) {

    return (
        user.avatar ||
        user.photoURL ||
        ""
    );
}


function safeArray(value) {

    return Array.isArray(value) ? value : [];
}


function setText(element, value) {

    if (element) {
        element.textContent = value ?? "";
    }
}


function show(element) {

    element?.classList.remove("hidden");
}


function hide(element) {

    element?.classList.add("hidden");
}


function makeElement(tag, className = "", text) {

    const node = document.createElement(tag);

    if (className) {
        node.className = className;
    }

    if (text !== undefined) {
        node.textContent = text;
    }

    return node;
}


function timestampValue(value) {

    if (!value) return 0;

    if (typeof value.toMillis === "function") {
        return value.toMillis();
    }

    if (value instanceof Date) {
        return value.getTime();
    }

    if (typeof value === "number") {
        return value;
    }

    return 0;
}


function newestFirst(items) {

    return [...items].sort((a, b) => {

        return (
            timestampValue(b.createdAt) -
            timestampValue(a.createdAt)
        );

    });
}


function validMediaUrl(value) {

    if (
        typeof value !== "string" ||
        !value.trim()
    ) {
        return "";
    }

    try {

        const url = new URL(value);

        if (
            url.protocol === "https:" ||
            url.protocol === "http:"
        ) {
            return url.href;
        }

    } catch {

        return "";

    }

    return "";
}


function postImage(post) {

    return validMediaUrl(

        post.imageUrl ||
        post.mediaUrl ||
        post.image ||
        post.photoURL ||
        ""

    );
}


function reelThumbnail(reel) {

    return validMediaUrl(

        reel.thumbnailUrl ||
        reel.thumbnail ||
        reel.coverUrl ||
        reel.posterUrl ||
        ""

    );
}


function reelVideoUrl(reel) {

    const savedUrl = validMediaUrl(
        reel.videoUrl
    );

    if (savedUrl) {
        return savedUrl;
    }

    if (reel.videoId) {

        const videoId = encodeURIComponent(
            reel.videoId
        );

        return (
            `https://${BUNNY_CDN_HOSTNAME}/` +
            `${videoId}/play_720p.mp4`
        );
    }

    return "";
}


function emptyState(container, symbol, message) {

    if (!container) return;

    container.replaceChildren();

    const wrapper = makeElement(
        "div",
        "empty-content"
    );

    const icon = makeElement(
        "div",
        "empty-icon",
        symbol
    );

    const text = makeElement(
        "p",
        "",
        message
    );

    wrapper.append(icon, text);

    container.appendChild(wrapper);
}


/* =========================================================
   IMAGE LOADING
========================================================= */

function createOptimizedImage({

    url,
    alt,
    className = "",
    priority = false

}) {

    const safeUrl = validMediaUrl(url);

    if (!safeUrl) return null;

    const image = makeElement(
        "img",
        className
    );

    image.alt = alt || "";

    image.decoding = "async";

    image.loading = priority
        ? "eager"
        : "lazy";

    if (priority) {
        image.fetchPriority = "high";
    }

    image.src = safeUrl;

    return image;
}


/* =========================================================
   AUTHENTICATION
========================================================= */

onAuthStateChanged(auth, async user => {

    if (!user) {

        window.location.replace("login.html");

        return;
    }

    currentUser = user;

    try {

        await loadAccount();

        await Promise.allSettled([

            loadPosts(),

            loadReels(),

            loadSuggestedUsers(),

            loadCommunityMembers(),

            loadFollowStats()

        ]);

        loadFaithProgress();

        if (!eventsInitialized) {

            setupEvents();

            eventsInitialized = true;
        }

    } catch (error) {

        console.error(
            "IQRANIX account loading error:",
            error
        );

        alert(
            "Unable to load your account. Please refresh the page."
        );
    }

});


/* =========================================================
   LOAD ACCOUNT
========================================================= */

async function loadAccount() {

    const userRef = doc(
        db,
        "users",
        currentUser.uid
    );

    const snapshot = await getDoc(userRef);

    if (snapshot.exists()) {

        currentUserData = snapshot.data();

    } else {

        currentUserData = {

            uid: currentUser.uid,

            name:
                currentUser.displayName ||
                "IQRANIX Member",

            displayName:
                currentUser.displayName ||
                "IQRANIX Member",

            username:
                currentUser.email?.split("@")[0] ||
                "member",

            avatar:
                currentUser.photoURL || "",

            bio: "",

            followers: [],

            following: []

        };

        await setDoc(
            userRef,
            currentUserData,
            { merge: true }
        );
    }

    followingIds = [];

    followersTotal = 0;

    followingTotal = 0;

    renderAccount();
}


/* =========================================================
   LOAD FOLLOW RELATIONSHIPS AND COUNTS
========================================================= */

async function loadFollowStats() {

    if (!currentUser) return;

    const myFollowingRef = collection(
        db,
        "follows",
        currentUser.uid,
        "following"
    );

    const followersQuery = query(

        collectionGroup(db, "following"),

        where(
            "followingUid",
            "==",
            currentUser.uid
        )

    );

    try {

        const [
            followingSnapshot,
            followersCountSnapshot,
            followingCountSnapshot
        ] = await Promise.all([

            getDocs(myFollowingRef),

            getCountFromServer(followersQuery),

            getCountFromServer(myFollowingRef)

        ]);

        followingIds = followingSnapshot.docs.map(
            item => item.id
        );

        followersTotal =
            followersCountSnapshot.data().count;

        followingTotal =
            followingCountSnapshot.data().count;

        renderAccount();

    } catch (error) {

        console.error(
            "Follow statistics loading error:",
            error
        );

        setText(el.followersCount, "—");

        setText(el.followingCount, "—");
    }
}


/* =========================================================
   RENDER ACCOUNT
========================================================= */

function renderAccount() {

    const name = displayName();

    const userName = username();

    const photo = avatarUrl();

    setText(
        el.accountName,
        name
    );

    setText(
        el.accountUsername,
        `@${userName}`
    );

    setText(
        el.accountBio,
        currentUserData.bio || ""
    );


    /* PROFILE AVATAR */

    if (el.accountAvatar) {

        el.accountAvatar.onerror = () => {

            el.accountAvatar.hidden = true;

            if (el.avatarFallback) {

                el.avatarFallback.textContent =
                    name.charAt(0).toUpperCase();

                el.avatarFallback.hidden = false;
            }
        };

        const safePhoto = validMediaUrl(photo);

        if (safePhoto) {

            el.accountAvatar.src = safePhoto;

            el.accountAvatar.loading = "eager";

            el.accountAvatar.decoding = "async";

            el.accountAvatar.fetchPriority = "high";

            el.accountAvatar.hidden = false;

            if (el.avatarFallback) {
                el.avatarFallback.hidden = true;
            }

        } else {

            el.accountAvatar.removeAttribute("src");

            el.accountAvatar.hidden = true;

            if (el.avatarFallback) {

                el.avatarFallback.textContent =
                    name.charAt(0).toUpperCase();

                el.avatarFallback.hidden = false;
            }
        }
    }


    /* PROFILE STATISTICS */

    setText(
        el.postsCount,
        postsData.length
    );

    setText(
        el.followersCount,
        Number(followersTotal).toLocaleString()
    );

    setText(
        el.followingCount,
        Number(followingTotal).toLocaleString()
    );
}


/* =========================================================
   LOAD POSTS
========================================================= */

async function loadPosts() {

    const postsQuery = query(

        collection(db, "posts"),

        where("uid", "==", currentUser.uid),

        limit(100)

    );

    const snapshot = await getDocs(postsQuery);

    postsData = newestFirst(

        snapshot.docs.map(item => ({

            id: item.id,

            ...item.data()

        }))

    );

    renderPosts();

    setText(
        el.postsCount,
        postsData.length
    );
}


/* =========================================================
   RENDER POSTS
========================================================= */

function renderPosts() {

    const grid = el.postsGrid;

    if (!grid) return;

    grid.replaceChildren();

    if (!postsData.length) {

        emptyState(
            grid,
            "▧",
            "You have not shared any posts yet."
        );

        return;
    }

    postsData.forEach(post => {

        const tile = makeElement(
            "div",
            "content-tile"
        );

        const imageUrl = postImage(post);

        if (imageUrl) {

            const image = createOptimizedImage({

                url: imageUrl,

                alt: "Your IQRANIX post",

                priority: false

            });

            if (image) {

                image.onerror = () => {

                    image.remove();

                    tile.appendChild(
                        makeElement(
                            "div",
                            "tile-text",
                            post.text || "IQRANIX Post"
                        )
                    );
                };

                tile.appendChild(image);

            } else {

                tile.appendChild(
                    makeElement(
                        "div",
                        "tile-text",
                        post.text || "IQRANIX Post"
                    )
                );
            }

        } else {

            tile.appendChild(
                makeElement(
                    "div",
                    "tile-text",
                    post.text || "IQRANIX Post"
                )
            );
        }

        grid.appendChild(tile);

    });
}


/* =========================================================
   LOAD REELS
========================================================= */

async function loadReels() {

    const reelsQuery = query(

        collection(db, "reels"),

        where("uid", "==", currentUser.uid),

        limit(100)

    );

    const snapshot = await getDocs(reelsQuery);

    reelsData = newestFirst(

        snapshot.docs.map(item => ({

            id: item.id,

            ...item.data()

        }))

    );

    renderReels();
}


/* =========================================================
   RENDER REELS
========================================================= */

function renderReels() {

    const grid = el.reelsGrid;

    if (!grid) return;

    grid.replaceChildren();

    if (!reelsData.length) {

        emptyState(
            grid,
            "▷",
            "You have not shared any Reels yet."
        );

        return;
    }

    reelsData.forEach(reel => {

        const tile = makeElement(
            "div",
            "content-tile"
        );

        const thumbnail = reelThumbnail(reel);

        const videoUrl = reelVideoUrl(reel);

        if (thumbnail) {

            const image = createOptimizedImage({

                url: thumbnail,

                alt: "Your IQRANIX Reel",

                priority: false

            });

            if (image) {

                image.onerror = () => {

                    image.remove();

                    tile.appendChild(
                        makeElement(
                            "div",
                            "tile-text",
                            reel.caption || "IQRANIX Reel"
                        )
                    );
                };

                tile.appendChild(image);

            } else {

                tile.appendChild(
                    makeElement(
                        "div",
                        "tile-text",
                        reel.caption || "IQRANIX Reel"
                    )
                );
            }

        } else {

            tile.appendChild(
                makeElement(
                    "div",
                    "tile-text",
                    reel.caption || "IQRANIX Reel"
                )
            );
        }

        const play = makeElement(
            "span",
            "reel-play",
            "▶"
        );

        tile.appendChild(play);

        const deleteButton = makeElement(
            "button",
            "delete-reel",
            "Delete"
        );

        deleteButton.type = "button";

        deleteButton.addEventListener(
            "click",
            event => {

                event.stopPropagation();

                deleteOwnReel(reel.id);
            }
        );

        tile.appendChild(deleteButton);

        if (videoUrl) {

            tile.addEventListener("click", () => {

                window.open(
                    videoUrl,
                    "_blank",
                    "noopener,noreferrer"
                );

            });
        }

        grid.appendChild(tile);

    });
}


/* =========================================================
   DELETE OWN REEL
========================================================= */

async function deleteOwnReel(reelId) {

    const confirmed = confirm(
        "Are you sure you want to delete this Reel?"
    );

    if (!confirmed) return;

    try {

        const reelRef = doc(
            db,
            "reels",
            reelId
        );

        const snapshot = await getDoc(reelRef);

        if (!snapshot.exists()) {

            alert("This Reel no longer exists.");

            await loadReels();

            return;
        }

        if (snapshot.data().uid !== currentUser.uid) {

            alert(
                "You can only delete your own Reels."
            );

            return;
        }

        await deleteDoc(reelRef);

        await loadReels();

        alert("Reel deleted successfully.");

    } catch (error) {

        console.error(
            "Reel deletion error:",
            error
        );

        alert(
            "Unable to delete this Reel. Please try again."
        );
    }
}


/* =========================================================
   SUGGESTED USERS
========================================================= */

async function loadSuggestedUsers() {

    const container = el.suggestedUsers;

    if (!container) return;

    container.replaceChildren();

    const usersQuery = query(

        collection(db, "users"),

        limit(40)

    );

    const snapshot = await getDocs(usersQuery);

    const users = snapshot.docs

        .map(item => ({

            id: item.id,

            ...item.data()

        }))

        .filter(user =>

            user.id !== currentUser.uid &&

            !followingIds.includes(user.id)

        )

        .slice(0, 12);

    if (!users.length) {

        container.appendChild(
            makeElement(
                "p",
                "suggestion-empty",
                "No new people to suggest right now."
            )
        );

        return;
    }

    users.forEach(user => {

        container.appendChild(
            createSuggestionCard(user)
        );

    });
}


/* =========================================================
   CREATE TAPPABLE MEMBER CARD
========================================================= */

function createSuggestionCard(user) {

    const card = makeElement(
        "article",
        "suggestion-card"
    );

    const name = displayName(user);

    const userName = username(user);

    const photo = avatarUrl(user);

    const safePhoto = validMediaUrl(photo);


    /* CARD ACCESSIBILITY */

    card.setAttribute(
        "role",
        "link"
    );

    card.setAttribute(
        "aria-label",
        `View ${name}'s IQRANIX account`
    );

    card.tabIndex = 0;

    card.style.cursor = "pointer";


    /* OPEN PUBLIC MEMBER ACCOUNT */

    function openMemberAccount() {

        if (
            !user.id ||
            user.id === currentUser.uid
        ) {
            return;
        }

        window.location.href =
            `member.html?uid=${encodeURIComponent(user.id)}`;
    }


    /* CARD CLICK */

    card.addEventListener("click", event => {

        if (event.target.closest("button")) {
            return;
        }

        openMemberAccount();
    });


    /* KEYBOARD ACCESS */

    card.addEventListener("keydown", event => {

        if (
            event.key === "Enter" ||
            event.key === " "
        ) {

            event.preventDefault();

            openMemberAccount();
        }
    });


    /* MEMBER AVATAR */

    if (safePhoto) {

        const image = createOptimizedImage({

            url: safePhoto,

            alt: `${name}'s profile picture`,

            className: "suggestion-avatar"

        });

        if (image) {

            image.onerror = () => {

                image.replaceWith(
                    makeElement(
                        "div",
                        "suggestion-fallback",
                        name.charAt(0).toUpperCase()
                    )
                );
            };

            card.appendChild(image);

        } else {

            card.appendChild(
                makeElement(
                    "div",
                    "suggestion-fallback",
                    name.charAt(0).toUpperCase()
                )
            );
        }

    } else {

        card.appendChild(
            makeElement(
                "div",
                "suggestion-fallback",
                name.charAt(0).toUpperCase()
            )
        );
    }


    /* MEMBER NAME */

    card.appendChild(
        makeElement(
            "div",
            "suggestion-name",
            name
        )
    );


    /* USERNAME */

    card.appendChild(
        makeElement(
            "div",
            "suggestion-username",
            `@${userName}`
        )
    );


    /* FOLLOW BUTTON */

    const button = makeElement(
        "button",
        "follow-button",
        "Follow"
    );

    button.type = "button";

    button.setAttribute(
        "aria-label",
        `Follow ${name}`
    );

    button.addEventListener(
        "click",
        async event => {

            event.stopPropagation();

            if (followingIds.includes(user.id)) {

                button.textContent = "Followed";

                button.disabled = true;

                return;
            }

            button.disabled = true;

            button.textContent = "Following...";

            try {

                await followUser(user.id);

                button.textContent = "Followed";

                button.setAttribute(
                    "aria-label",
                    `Followed ${name}`
                );

            } catch (error) {

                console.error(
                    "Follow error:",
                    error
                );

                button.disabled = false;

                button.textContent = "Follow";

                alert(
                    "Unable to follow this account. Please try again."
                );
            }
        }
    );

    card.appendChild(button);

    return card;
}


/* =========================================================
   CHECK SUGGESTION CARDS
========================================================= */

function containerHasSuggestions() {

    return !!el.suggestedUsers?.querySelector(
        ".suggestion-card"
    );
}


/* =========================================================
   FOLLOW USER
   Relationship document:
   follows/{followerUid}/following/{targetUid}
========================================================= */

async function followUser(targetUid) {

    if (
        !currentUser ||
        !targetUid ||
        targetUid === currentUser.uid
    ) {
        return;
    }

    const myUserRef = doc(
        db,
        "users",
        currentUser.uid
    );

    const targetUserRef = doc(
        db,
        "users",
        targetUid
    );

    const relationshipRef = doc(
        db,
        "follows",
        currentUser.uid,
        "following",
        targetUid
    );

    const result = await runTransaction(
        db,
        async transaction => {

            const relationshipSnapshot =
                await transaction.get(relationshipRef);

            if (relationshipSnapshot.exists()) {

                return "already-followed";
            }

            const [
                myUserSnapshot,
                targetUserSnapshot
            ] = await Promise.all([

                transaction.get(myUserRef),

                transaction.get(targetUserRef)

            ]);

            if (
                !myUserSnapshot.exists() ||
                !targetUserSnapshot.exists()
            ) {

                throw new Error(
                    "User account not found."
                );
            }

            transaction.set(
                relationshipRef,
                {

                    followerUid: currentUser.uid,

                    followingUid: targetUid,

                    createdAt: serverTimestamp()

                }
            );

            return "followed";
        }
    );

    if (
        result === "followed" ||
        result === "already-followed"
    ) {

        if (!followingIds.includes(targetUid)) {

            followingIds.push(targetUid);
        }

        followingTotal = followingIds.length;

        currentUserData.following = followingIds;

        renderAccount();

        await loadFollowStats();
    }
}


/* =========================================================
   UNFOLLOW USER
========================================================= */

async function unfollowUser(targetUid) {

    if (
        !currentUser ||
        !targetUid ||
        targetUid === currentUser.uid
    ) {
        return;
    }

    const relationshipRef = doc(
        db,
        "follows",
        currentUser.uid,
        "following",
        targetUid
    );

    await runTransaction(
        db,
        async transaction => {

            const relationshipSnapshot =
                await transaction.get(relationshipRef);

            if (!relationshipSnapshot.exists()) {

                return;
            }

            transaction.delete(relationshipRef);
        }
    );

    followingIds = followingIds.filter(
        id => id !== targetUid
    );

    followingTotal = followingIds.length;

    currentUserData.following = followingIds;

    renderAccount();

    await loadFollowStats();
}


/* =========================================================
   COMMUNITY MEMBER COUNT
========================================================= */

async function loadCommunityMembers() {

    if (!el.communityMembersCount) return;

    try {

        const result = await getCountFromServer(
            collection(db, "users")
        );

        const total = result.data().count;

        setText(
            el.communityMembersCount,
            Number(total).toLocaleString()
        );

    } catch (error) {

        console.warn(
            "Community member count unavailable:",
            error
        );

        setText(
            el.communityMembersCount,
            "—"
        );
    }
}


/* =========================================================
   QURAN / FAITH PROGRESS
========================================================= */

function loadFaithProgress() {

    /*
       Expected optional Firestore field:

       users/{uid}.quranPagesRead

       This does not create or modify Quran progress.
       It only displays a value if one is already saved.
    */

    const savedPages = Number(
        currentUserData.quranPagesRead || 0
    );

    const pages = Math.max(
        0,
        Math.min(
            TOTAL_QURAN_PAGES,
            Math.floor(savedPages)
        )
    );

    const percentage = (
        pages / TOTAL_QURAN_PAGES
    ) * 100;

    setText(
        el.quranPagesRead,
        pages
    );

    setText(
        el.quranTotalPages,
        TOTAL_QURAN_PAGES
    );

    if (el.quranProgressBar) {

        el.quranProgressBar.style.width =
            `${percentage}%`;
    }
}


/* =========================================================
   EDIT PROFILE
========================================================= */

function openEditModal() {

    if (!el.editName || !el.editBio) return;

    el.editName.value = displayName();

    el.editBio.value =
        currentUserData.bio || "";

    setText(
        el.editStatus,
        ""
    );

    show(el.editModal);
}


async function saveAccount() {

    const name = el.editName.value.trim();

    const bio = el.editBio.value.trim();

    if (!name) {

        setText(
            el.editStatus,
            "Please enter your display name."
        );

        return;
    }

    if (
        name.length > 50 ||
        bio.length > 180
    ) {

        setText(
            el.editStatus,
            "Please shorten your information."
        );

        return;
    }

    el.saveAccountButton.disabled = true;

    el.saveAccountButton.textContent =
        "Saving...";

    setText(
        el.editStatus,
        ""
    );

    try {

        const userRef = doc(
            db,
            "users",
            currentUser.uid
        );

        await setDoc(
            userRef,
            {

                displayName: name,

                name: name,

                bio: bio

            },
            {
                merge: true
            }
        );

        await updateProfile(
            currentUser,
            {
                displayName: name
            }
        );

        currentUserData.displayName = name;

        currentUserData.name = name;

        currentUserData.bio = bio;

        renderAccount();

        hide(el.editModal);

    } catch (error) {

        console.error(
            "Profile update error:",
            error
        );

        setText(
            el.editStatus,
            "Could not save changes. Please try again."
        );

    } finally {

        el.saveAccountButton.disabled = false;

        el.saveAccountButton.textContent =
            "Save changes";
    }
}


/* =========================================================
   SHARE PROFILE
========================================================= */

function openShareModal() {

    const userName = username();

    const link =
        `${window.location.origin}` +
        `${window.location.pathname}` +
        `?username=${encodeURIComponent(userName)}`;

    setText(
        el.shareProfileLink,
        link
    );

    el.copyProfileLink.textContent = "Copy";

    show(el.shareModal);
}


async function copyProfileLink() {

    const link =
        el.shareProfileLink?.textContent;

    if (!link) return;

    try {

        await navigator.clipboard.writeText(link);

        el.copyProfileLink.textContent =
            "Copied!";

    } catch (error) {

        console.warn(
            "Clipboard API unavailable:",
            error
        );

        const temporaryInput =
            document.createElement("textarea");

        temporaryInput.value = link;

        temporaryInput.style.position = "fixed";

        temporaryInput.style.opacity = "0";

        document.body.appendChild(
            temporaryInput
        );

        temporaryInput.select();

        try {

            const copied =
                document.execCommand("copy");

            if (!copied) {
                throw new Error("Copy command failed.");
            }

            el.copyProfileLink.textContent =
                "Copied!";

        } catch {

            alert(
                "Unable to copy the profile link."
            );

        }

        temporaryInput.remove();
    }
}


/* =========================================================
   POSTS / REELS TABS
========================================================= */

function setupTabs() {

    document.querySelectorAll(
        ".content-tab"
    ).forEach(tab => {

        tab.addEventListener("click", () => {

            const selected = tab.dataset.tab;

            document.querySelectorAll(
                ".content-tab"
            ).forEach(item => {

                item.classList.toggle(
                    "active",
                    item === tab
                );
            });

            el.postsPanel?.classList.toggle(
                "active",
                selected === "posts"
            );

            el.reelsPanel?.classList.toggle(
                "active",
                selected === "reels"
            );
        });
    });
}


/* =========================================================
   ACCOUNT EVENTS
========================================================= */

function setupEvents() {


    /* BACK BUTTON */

    el.backButton?.addEventListener(
        "click",
        () => {

            if (window.history.length > 1) {

                window.history.back();

            } else {

                window.location.href =
                    "community.html";
            }
        }
    );


    /* SETTINGS MENU */

    el.settingsButton?.addEventListener(
        "click",
        event => {

            event.stopPropagation();

            el.settingsMenu?.classList.toggle(
                "hidden"
            );
        }
    );


    el.settingsEditButton?.addEventListener(
        "click",
        () => {

            hide(el.settingsMenu);

            openEditModal();
        }
    );


    /* EDIT PROFILE */

    el.editAccountButton?.addEventListener(
        "click",
        openEditModal
    );


    el.closeEditModal?.addEventListener(
        "click",
        () => hide(el.editModal)
    );


    el.saveAccountButton?.addEventListener(
        "click",
        saveAccount
    );


    /* SHARE PROFILE */

    el.shareProfileButton?.addEventListener(
        "click",
        openShareModal
    );


    el.closeShareModal?.addEventListener(
        "click",
        () => hide(el.shareModal)
    );


    el.copyProfileLink?.addEventListener(
        "click",
        copyProfileLink
    );


    /* SIGN OUT */

    el.signOutButton?.addEventListener(
        "click",
        async () => {

            const confirmed = confirm(
                "Are you sure you want to sign out?"
            );

            if (!confirmed) return;

            try {

                await signOut(auth);

                window.location.replace(
                    "login.html"
                );

            } catch (error) {

                console.error(
                    "Sign out error:",
                    error
                );

                alert(
                    "Unable to sign out. Please try again."
                );
            }
        }
    );


    /* CLOSE MODALS WHEN BACKGROUND IS TAPPED */

    el.editModal?.addEventListener(
        "click",
        event => {

            if (event.target === el.editModal) {

                hide(el.editModal);
            }
        }
    );


    el.shareModal?.addEventListener(
        "click",
        event => {

            if (event.target === el.shareModal) {

                hide(el.shareModal);
            }
        }
    );


    /* CLOSE SETTINGS WHEN OUTSIDE IS TAPPED */

    document.addEventListener(
        "click",
        event => {

            if (

                !el.settingsMenu?.contains(event.target) &&

                !el.settingsButton?.contains(event.target)

            ) {

                hide(el.settingsMenu);
            }
        }
    );


    /* POSTS AND REELS */

    setupTabs();


    /* ESCAPE KEY */

    document.addEventListener(
        "keydown",
        event => {

            if (event.key === "Escape") {

                hide(el.editModal);

                hide(el.shareModal);

                hide(el.settingsMenu);
            }
        }
    );

}


/* =========================================================
   END — IQRANIX ACCOUNT
========================================================= */
