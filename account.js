
/* =========================================================
   IQRANIX COMMUNITY ACCOUNT
   Redesigned Account Screen
   Firebase JS SDK 12.17.1

   Preserves:
   - Firebase Authentication
   - Firestore user profiles
   - Followers and following
   - Posts and Reels
   - Edit profile
   - Share profile
   - Suggested users
   - Community navigation

   MEDIA STORAGE:
   Media URLs may point to Cloudflare R2 through your
   Cloudflare Worker/CDN. Firestore remains responsible
   for account data and media metadata.
========================================================= */

import { auth, db } from "./firebase-config.js";

import {
    onAuthStateChanged,
    signOut,
    updateProfile
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    collection,
    doc,
    getDoc,
    getDocs,
    query,
    where,
    limit,
    setDoc,
    deleteDoc,
    arrayUnion,
    arrayRemove,
    writeBatch
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


/* =========================================================
   ELEMENT HELPERS
========================================================= */

const $ = id => document.getElementById(id);

const select = selector => document.querySelector(selector);

const selectAll = selector =>
    [...document.querySelectorAll(selector)];


/* =========================================================
   ELEMENTS
========================================================= */

const el = {
    backButton: $("backButton"),

    headerUsername: $("headerUsername"),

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
   OPTIONAL REDESIGNED SCREEN ELEMENTS

   These selectors allow the JS to support additional
   sections in the redesigned HTML without breaking when
   an optional element is absent.
========================================================= */

const redesigned = {
    impactCard: select("#communityImpact"),
    impactMembers: select("#impactMembers"),

    quranProgress: select("#quranProgress"),
    quranPages: select("#quranPages"),
    quranProgressBar: select("#quranProgressBar"),

    achievements: select("#achievementsGrid"),

    faithJourney: select("#faithJourney")
};


/* =========================================================
   STATE
========================================================= */

let currentUser = null;
let currentUserData = {};

let postsData = [];
let reelsData = [];

let followingIds = [];

let eventsInitialized = false;
let accountLoadVersion = 0;

const BUNNY_CDN_HOSTNAME =
    "vz-6b8c98ef-d07c-cdn.net";


/* =========================================================
   GENERAL HELPERS
========================================================= */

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


function displayName(user = currentUserData) {

    return (
        user.displayName ||
        user.name ||
        user.username ||
        "IQRANIX Member"
    );
}


function username(user = currentUserData) {

    return String(
        user.username || "member"
    ).replace(/^@/, "");
}


function avatarUrl(user = currentUserData) {

    return (
        user.avatar ||
        user.photoURL ||
        user.profileImage ||
        ""
    );
}


function postImage(post) {

    return (
        post.imageUrl ||
        post.mediaUrl ||
        post.image ||
        post.photoURL ||
        post.media?.url ||
        ""
    );
}


function reelThumbnail(reel) {

    return (
        reel.thumbnailUrl ||
        reel.thumbnail ||
        reel.coverUrl ||
        reel.posterUrl ||
        ""
    );
}


function reelVideoUrl(reel) {

    if (reel.videoUrl) {
        return reel.videoUrl;
    }

    if (reel.videoId) {

        return (
            `https://${BUNNY_CDN_HOSTNAME}/` +
            `${encodeURIComponent(reel.videoId)}/play_720p.mp4`
        );
    }

    return "";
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

    return [...items].sort((a, b) =>
        timestampValue(b.createdAt) -
        timestampValue(a.createdAt)
    );
}


function formatCount(value) {

    const number = Number(value) || 0;

    if (number >= 1000000) {
        return `${(number / 1000000).toFixed(1)}M`;
    }

    if (number >= 10000) {
        return `${(number / 1000).toFixed(1)}K`;
    }

    if (number >= 1000) {
        return `${(number / 1000).toFixed(1)}K`;
    }

    return number.toLocaleString();
}


function safeImageUrl(value) {

    if (!value || typeof value !== "string") {
        return "";
    }

    try {

        const url = new URL(value);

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


/* =========================================================
   IMAGE PRELOADING

   The main header image should ALSO have a preload link
   in account.html. This function warms up the profile
   picture and first visible media images.
========================================================= */

function preloadImage(url) {

    const safeUrl = safeImageUrl(url);

    if (!safeUrl) return;

    const image = new Image();

    image.decoding = "async";
    image.src = safeUrl;
}


function preloadVisibleImages() {

    preloadImage(avatarUrl());

    postsData
        .slice(0, 3)
        .forEach(post => preloadImage(postImage(post)));

    reelsData
        .slice(0, 2)
        .forEach(reel => preloadImage(reelThumbnail(reel)));
}


/* =========================================================
   EMPTY STATES
========================================================= */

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
   AUTHENTICATION
========================================================= */

onAuthStateChanged(auth, async user => {

    if (!user) {

        window.location.replace("login.html");

        return;
    }

    currentUser = user;

    const loadVersion = ++accountLoadVersion;

    try {

        await loadAccount();

        if (loadVersion !== accountLoadVersion) return;

        const results = await Promise.allSettled([
            loadPosts(),
            loadReels(),
            loadSuggestedUsers()
        ]);

        if (loadVersion !== accountLoadVersion) return;

        results.forEach((result, index) => {

            if (result.status === "rejected") {

                console.error(
                    `Account section ${index + 1} failed:`,
                    result.reason
                );
            }
        });

        preloadVisibleImages();

        renderRedesignedSections();

        if (!eventsInitialized) {

            setupEvents();

            eventsInitialized = true;
        }

    } catch (error) {

        console.error(
            "Account loading error:",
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

    followingIds = safeArray(
        currentUserData.following
    );

    renderAccount();
}


/* =========================================================
   RENDER PROFILE
========================================================= */

function renderAccount() {

    const name = displayName();
    const userName = username();
    const photo = avatarUrl();

    setText(el.accountName, name);

    setText(
        el.accountUsername,
        `@${userName}`
    );

    setText(
        el.headerUsername,
        userName
    );

    setText(
        el.accountBio,
        currentUserData.bio || ""
    );

    /* PROFILE PICTURE */

    if (el.accountAvatar) {

        el.accountAvatar.onerror = () => {

            el.accountAvatar.hidden = true;

            if (el.avatarFallback) {

                el.avatarFallback.textContent =
                    name.charAt(0).toUpperCase();

                el.avatarFallback.hidden = false;
            }
        };

        const safePhoto = safeImageUrl(photo);

        if (safePhoto) {

            el.accountAvatar.src = safePhoto;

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

    setText(
        el.postsCount,
        formatCount(postsData.length)
    );

    setText(
        el.followersCount,
        formatCount(
            safeArray(currentUserData.followers).length
        )
    );

    setText(
        el.followingCount,
        formatCount(
            safeArray(currentUserData.following).length
        )
    );

    renderRedesignedSections();
}


/* =========================================================
   REDESIGNED ACCOUNT SECTIONS

   These sections use values that actually exist in the
   user's Firestore document. No invented progress or
   achievement totals are displayed.
========================================================= */

function renderRedesignedSections() {

    renderCommunityImpact();

    renderQuranProgress();

    renderAchievements();
}


function renderCommunityImpact() {

    const followers = safeArray(
        currentUserData.followers
    ).length;

    const members = currentUserData.communityMembers;

    if (redesigned.impactMembers) {

        setText(
            redesigned.impactMembers,
            formatCount(
                Number(members) || followers
            )
        );
    }

    if (redesigned.impactCard) {

        redesigned.impactCard.setAttribute(
            "aria-label",
            "Your IQRANIX community impact"
        );
    }
}


function renderQuranProgress() {

    const progress =
        currentUserData.quranProgress || {};

    const pagesRead = Math.max(
        0,
        Number(
            progress.pagesRead ??
            currentUserData.quranPagesRead ??
            0
        )
    );

    const totalPages = 604;

    const safePages = Math.min(
        pagesRead,
        totalPages
    );

    const percentage =
        (safePages / totalPages) * 100;

    if (redesigned.quranPages) {

        setText(
            redesigned.quranPages,
            `${safePages} / ${totalPages} pages`
        );
    }

    if (redesigned.quranProgress) {

        setText(
            redesigned.quranProgress,
            `${Math.round(percentage)}%`
        );
    }

    if (redesigned.quranProgressBar) {

        redesigned.quranProgressBar.style.width =
            `${percentage}%`;

        redesigned.quranProgressBar.setAttribute(
            "aria-valuenow",
            String(Math.round(percentage))
        );
    }
}


function renderAchievements() {

    const container = redesigned.achievements;

    if (!container) return;

    const achievements = [
        {
            id: "active-member",
            icon: "🏅",
            title: "Active Member",
            description: "Part of the IQRANIX community",
            unlocked: true
        },
        {
            id: "quran-learner",
            icon: "📖",
            title: "Quran Learner",
            description: "Your Quran journey",
            unlocked:
                Number(
                    currentUserData.quranProgress?.pagesRead ||
                    currentUserData.quranPagesRead ||
                    0
                ) > 0
        },
        {
            id: "community-helper",
            icon: "⭐",
            title: "Community Helper",
            description: "Building positive connections",
            unlocked:
                safeArray(currentUserData.following).length > 0
        },
        {
            id: "ummah-builder",
            icon: "🤝",
            title: "Ummah Builder",
            description: "Growing your community",
            unlocked:
                safeArray(currentUserData.followers).length > 0
        }
    ];

    container.replaceChildren();

    achievements.forEach(item => {

        const card = makeElement(
            "div",
            `achievement-card${item.unlocked ? " unlocked" : " locked"}`
        );

        const icon = makeElement(
            "div",
            "achievement-icon",
            item.icon
        );

        const title = makeElement(
            "strong",
            "achievement-title",
            item.title
        );

        const description = makeElement(
            "span",
            "achievement-description",
            item.description
        );

        card.append(
            icon,
            title,
            description
        );

        card.dataset.achievement = item.id;

        container.appendChild(card);
    });
}


/* =========================================================
   LOAD POSTS
========================================================= */

async function loadPosts() {

    if (!el.postsGrid) return;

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
        formatCount(postsData.length)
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

        const imageUrl = safeImageUrl(
            postImage(post)
        );

        if (imageUrl) {

            const image = makeElement("img");

            image.src = imageUrl;

            image.alt = "Your IQRANIX post";

            image.loading = "lazy";

            image.decoding = "async";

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

        grid.appendChild(tile);
    });
}


/* =========================================================
   LOAD REELS
========================================================= */

async function loadReels() {

    if (!el.reelsGrid) return;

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

        const thumbnail = safeImageUrl(
            reelThumbnail(reel)
        );

        const videoUrl = safeImageUrl(
            reelVideoUrl(reel)
        );

        if (thumbnail) {

            const image = makeElement("img");

            image.src = thumbnail;

            image.alt = "Your IQRANIX Reel";

            image.loading = "lazy";

            image.decoding = "async";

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

            tile.addEventListener(
                "click",
                () => {

                    window.open(
                        videoUrl,
                        "_blank",
                        "noopener,noreferrer"
                    );
                }
            );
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

        if (
            snapshot.data().uid !== currentUser.uid
        ) {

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
   LOAD SUGGESTED USERS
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
   SUGGESTED USER CARD
========================================================= */

function createSuggestionCard(user) {

    const card = makeElement(
        "article",
        "suggestion-card"
    );

    const name = displayName(user);

    const userName = username(user);

    const photo = safeImageUrl(
        avatarUrl(user)
    );

    if (photo) {

        const image = makeElement(
            "img",
            "suggestion-avatar"
        );

        image.src = photo;

        image.alt = name;

        image.loading = "lazy";

        image.decoding = "async";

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

    card.appendChild(
        makeElement(
            "div",
            "suggestion-name",
            name
        )
    );

    card.appendChild(
        makeElement(
            "div",
            "suggestion-username",
            `@${userName}`
        )
    );

    const button = makeElement(
        "button",
        "follow-button",
        "Follow"
    );

    button.type = "button";

    button.addEventListener(
        "click",
        async () => {

            button.disabled = true;

            button.textContent = "Following...";

            try {

                await followUser(user.id);

                card.remove();

                if (!containerHasSuggestions()) {

                    await loadSuggestedUsers();
                }

            } catch (error) {

                console.error(
                    "Follow error:",
                    error
                );

                button.disabled = false;

                button.textContent = "Follow";

                alert(
                    "Unable to follow this account."
                );
            }
        }
    );

    card.appendChild(button);

    return card;
}


function containerHasSuggestions() {

    return !!el.suggestedUsers?.querySelector(
        ".suggestion-card"
    );
}


/* =========================================================
   FOLLOW USER
========================================================= */

async function followUser(targetUid) {

    if (
        !targetUid ||
        targetUid === currentUser.uid
    ) {
        return;
    }

    if (followingIds.includes(targetUid)) {
        return;
    }

    const myRef = doc(
        db,
        "users",
        currentUser.uid
    );

    const targetRef = doc(
        db,
        "users",
        targetUid
    );

    const [
        mySnapshot,
        targetSnapshot
    ] = await Promise.all([
        getDoc(myRef),
        getDoc(targetRef)
    ]);

    if (
        !mySnapshot.exists() ||
        !targetSnapshot.exists()
    ) {

        throw new Error(
            "User account not found."
        );
    }

    const batch = writeBatch(db);

    batch.update(myRef, {
        following: arrayUnion(targetUid)
    });

    batch.update(targetRef, {
        followers: arrayUnion(currentUser.uid)
    });

    await batch.commit();

    followingIds = [
        ...new Set([
            ...followingIds,
            targetUid
        ])
    ];

    currentUserData.following = followingIds;

    renderAccount();
}


/* =========================================================
   UNFOLLOW USER
========================================================= */

async function unfollowUser(targetUid) {

    if (
        !targetUid ||
        targetUid === currentUser.uid
    ) {
        return;
    }

    const myRef = doc(
        db,
        "users",
        currentUser.uid
    );

    const targetRef = doc(
        db,
        "users",
        targetUid
    );

    const batch = writeBatch(db);

    batch.update(myRef, {
        following: arrayRemove(targetUid)
    });

    batch.update(targetRef, {
        followers: arrayRemove(currentUser.uid)
    });

    await batch.commit();

    followingIds = followingIds.filter(
        id => id !== targetUid
    );

    currentUserData.following = followingIds;

    renderAccount();
}


/* =========================================================
   EDIT PROFILE
========================================================= */

function openEditModal() {

    if (!el.editModal) return;

    if (el.editName) {
        el.editName.value = displayName();
    }

    if (el.editBio) {
        el.editBio.value =
            currentUserData.bio || "";
    }

    setText(
        el.editStatus,
        ""
    );

    show(el.editModal);
}


async function saveAccount() {

    if (
        !el.editName ||
        !el.editBio ||
        !el.saveAccountButton
    ) {
        return;
    }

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

    if (!el.shareModal) return;

    const userName = username();

    const link =
        `${window.location.origin}` +
        `${window.location.pathname}` +
        `?username=${encodeURIComponent(userName)}`;

    setText(
        el.shareProfileLink,
        link
    );

    if (el.copyProfileLink) {
        el.copyProfileLink.textContent = "Copy";
    }

    show(el.shareModal);
}


/* =========================================================
   COPY PROFILE LINK
========================================================= */

async function copyProfileLink() {

    if (!el.shareProfileLink) return;

    const link =
        el.shareProfileLink.textContent;

    try {

        await navigator.clipboard.writeText(link);

        if (el.copyProfileLink) {
            el.copyProfileLink.textContent =
                "Copied!";
        }

    } catch (error) {

        console.error(
            "Copy error:",
            error
        );

        const temporaryInput =
            document.createElement("textarea");

        temporaryInput.value = link;

        temporaryInput.style.position = "fixed";

        temporaryInput.style.opacity = "0";

        document.body.appendChild(temporaryInput);

        temporaryInput.select();

        try {

            document.execCommand("copy");

            if (el.copyProfileLink) {
                el.copyProfileLink.textContent =
                    "Copied!";
            }

        } catch {

            alert(
                "Unable to copy the profile link."
            );

        } finally {

            temporaryInput.remove();
        }
    }
}


/* =========================================================
   POSTS AND REELS TABS
========================================================= */

function setupTabs() {

    const tabs = selectAll(".content-tab");

    tabs.forEach(tab => {

        tab.addEventListener(
            "click",
            () => {

                const selected = tab.dataset.tab;

                tabs.forEach(item => {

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
            }
        );
    });
}


/* =========================================================
   MODAL HELPERS
========================================================= */

function closeAllModals() {

    hide(el.editModal);

    hide(el.shareModal);
}


/* =========================================================
   EVENT LISTENERS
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


    /* CLOSE MODALS BY TAPPING OUTSIDE */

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


    /* CLOSE SETTINGS MENU */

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


    /* ESCAPE KEY */

    document.addEventListener(
        "keydown",
        event => {

            if (event.key === "Escape") {

                closeAllModals();

                hide(el.settingsMenu);
            }
        }
    );


    setupTabs();
}


/* =========================================================
   END OF IQRANIX ACCOUNT
========================================================= */
