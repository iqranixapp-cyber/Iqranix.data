
/* =========================================================
   IQRANIX COMMUNITY ACCOUNT
   Firebase JS SDK 12.17.1
   Original Account Design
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
   ELEMENTS
========================================================= */

const $ = id => document.getElementById(id);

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

    quranPagesRead: $("quranPagesRead"),
    quranProgressBar: $("quranProgressBar"),
    quranProgressText: $("quranProgressText"),

    achievementsGrid: $("achievementsGrid"),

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

let eventsInitialized = false;

const BUNNY_CDN_HOSTNAME = "vz-6b8c98ef-d07c-cdn.net";


/* =========================================================
   HELPERS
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
    return String(user.username || "member").replace(/^@/, "");
}


function avatarUrl(user = currentUserData) {
    return user.avatar || user.photoURL || "";
}


function safeArray(value) {
    return Array.isArray(value) ? value : [];
}


function setText(element, value) {
    if (element) element.textContent = value ?? "";
}


function show(element) {
    element?.classList.remove("hidden");
}


function hide(element) {
    element?.classList.add("hidden");
}


function makeElement(tag, className, text) {
    const node = document.createElement(tag);

    if (className) node.className = className;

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
    return [...items].sort((a, b) =>
        timestampValue(b.createdAt) -
        timestampValue(a.createdAt)
    );
}


function postImage(post) {
    return (
        post.imageUrl ||
        post.mediaUrl ||
        post.image ||
        post.photoURL ||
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
    if (reel.videoUrl) return reel.videoUrl;

    if (reel.videoId) {
        return `https://${BUNNY_CDN_HOSTNAME}/${encodeURIComponent(reel.videoId)}/play_720p.mp4`;
    }

    return "";
}


function emptyState(container, symbol, message) {
    if (!container) return;

    container.replaceChildren();

    const wrapper = makeElement("div", "empty-content");
    const icon = makeElement("div", "empty-icon", symbol);
    const text = makeElement("p", "", message);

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

    try {

        await loadAccount();

        await Promise.all([
            loadPosts(),
            loadReels(),
            loadSuggestedUsers()
        ]);

        if (!eventsInitialized) {
            setupEvents();
            eventsInitialized = true;
        }

    } catch (error) {

        console.error("Account loading error:", error);

        alert(
            "Unable to load your account. Please refresh the page."
        );
    }

});


/* =========================================================
   LOAD ACCOUNT
========================================================= */

async function loadAccount() {

    const userRef = doc(db, "users", currentUser.uid);
    const snapshot = await getDoc(userRef);

    if (snapshot.exists()) {

        currentUserData = snapshot.data();

    } else {

        currentUserData = {
            uid: currentUser.uid,
            name: currentUser.displayName || "IQRANIX Member",
            displayName: currentUser.displayName || "IQRANIX Member",
            username: currentUser.email?.split("@")[0] || "member",
            avatar: currentUser.photoURL || "",
            bio: "",
            followers: [],
            following: []
        };

        await setDoc(userRef, currentUserData, {
            merge: true
        });
    }

    followingIds = safeArray(currentUserData.following);

    renderAccount();
    renderFaithJourney();
    renderAchievements();
}


/* =========================================================
   RENDER ACCOUNT
========================================================= */

function renderAccount() {

    const name = displayName();
    const userName = username();
    const photo = avatarUrl();

    setText(el.accountName, name);
    setText(el.accountUsername, `@${userName}`);

    setText(el.headerUsername, userName);

    setText(
        el.accountBio,
        currentUserData.bio || "Together for a Better Ummah"
    );

    /* PROFILE IMAGE */

    if (el.accountAvatar) {

        el.accountAvatar.onerror = () => {

            el.accountAvatar.hidden = true;

            if (el.avatarFallback) {
                el.avatarFallback.textContent =
                    name.charAt(0).toUpperCase();

                el.avatarFallback.hidden = false;
            }
        };

        if (photo) {

            el.accountAvatar.src = photo;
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

    setText(el.postsCount, postsData.length);

    setText(
        el.followersCount,
        safeArray(currentUserData.followers).length
    );

    setText(
        el.followingCount,
        safeArray(currentUserData.following).length
    );
}


/* =========================================================
   FAITH JOURNEY
========================================================= */

function renderFaithJourney() {

    /*
       Reads actual account data if available.

       Supported fields:
       users/{uid}.quranPagesRead
       users/{uid}.quranProgress.pagesRead

       If neither exists, progress remains zero.
    */

    const progressObject = currentUserData.quranProgress || {};

    const rawPages =
        currentUserData.quranPagesRead ??
        progressObject.pagesRead ??
        0;

    const pages = Math.min(
        604,
        Math.max(0, Number(rawPages) || 0)
    );

    const percentage = (pages / 604) * 100;

    setText(el.quranPagesRead, pages);

    if (el.quranProgressBar) {
        el.quranProgressBar.style.width = `${percentage}%`;
    }

    if (el.quranProgressText) {

        if (pages === 0) {
            el.quranProgressText.textContent =
                "Your Quran journey starts here";
        } else if (pages === 604) {
            el.quranProgressText.textContent =
                "You have completed all 604 pages";
        } else {
            el.quranProgressText.textContent =
                `${Math.round(percentage)}% of your reading journey`;
        }
    }
}


/* =========================================================
   ACHIEVEMENTS
========================================================= */

function renderAchievements() {

    const grid = el.achievementsGrid;
    if (!grid) return;

    grid.replaceChildren();

    const achievements = [
        {
            id: "active_member",
            title: "Active Member",
            icon: "🏅"
        },
        {
            id: "quran_learner",
            title: "Quran Learner",
            icon: "📖"
        },
        {
            id: "community_helper",
            title: "Community Helper",
            icon: "⭐"
        },
        {
            id: "ummah_builder",
            title: "Ummah Builder",
            icon: "🤝"
        }
    ];

    const earned = currentUserData.achievements || [];

    achievements.forEach(item => {

        const unlocked =
            Array.isArray(earned)
                ? earned.includes(item.id)
                : earned[item.id] === true;

        const card = makeElement(
            "article",
            unlocked
                ? "achievement-card unlocked"
                : "achievement-card"
        );

        const icon = makeElement("span", "", item.icon);

        const title = makeElement(
            "strong",
            "",
            item.title
        );

        const status = makeElement(
            "small",
            "",
            unlocked ? "Unlocked" : "Milestone"
        );

        card.append(icon, title, status);

        grid.appendChild(card);
    });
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

    setText(el.postsCount, postsData.length);
}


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

        const tile = makeElement("div", "content-tile");
        const imageUrl = postImage(post);

        if (imageUrl) {

            const image = makeElement("img");

            image.src = imageUrl;
            image.alt = "Your post";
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

        const tile = makeElement("div", "content-tile");

        const thumbnail = reelThumbnail(reel);
        const videoUrl = reelVideoUrl(reel);

        if (thumbnail) {

            const image = makeElement("img");

            image.src = thumbnail;
            image.alt = "Your Reel";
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

        deleteButton.addEventListener("click", event => {

            event.stopPropagation();

            deleteOwnReel(reel.id);
        });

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

        const reelRef = doc(db, "reels", reelId);
        const snapshot = await getDoc(reelRef);

        if (!snapshot.exists()) {

            alert("This Reel no longer exists.");

            await loadReels();

            return;
        }

        if (snapshot.data().uid !== currentUser.uid) {

            alert("You can only delete your own Reels.");

            return;
        }

        await deleteDoc(reelRef);

        await loadReels();

        alert("Reel deleted successfully.");

    } catch (error) {

        console.error("Reel deletion error:", error);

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


function createSuggestionCard(user) {

    const card = makeElement(
        "article",
        "suggestion-card"
    );

    const name = displayName(user);
    const userName = username(user);
    const photo = avatarUrl(user);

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
        makeElement("div", "suggestion-name", name)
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

    button.addEventListener("click", async () => {

        button.disabled = true;
        button.textContent = "Following...";

        try {

            await followUser(user.id);

            card.remove();

            if (!containerHasSuggestions()) {
                await loadSuggestedUsers();
            }

        } catch (error) {

            console.error("Follow error:", error);

            button.disabled = false;
            button.textContent = "Follow";

            alert("Unable to follow this account.");
        }
    });

    card.appendChild(button);

    return card;
}


function containerHasSuggestions() {
    return !!el.suggestedUsers?.querySelector(
        ".suggestion-card"
    );
}


/* =========================================================
   FOLLOW
========================================================= */

async function followUser(targetUid) {

    if (!targetUid || targetUid === currentUser.uid) {
        return;
    }

    const myRef = doc(db, "users", currentUser.uid);
    const targetRef = doc(db, "users", targetUid);

    const [mySnapshot, targetSnapshot] = await Promise.all([
        getDoc(myRef),
        getDoc(targetRef)
    ]);

    if (!mySnapshot.exists() || !targetSnapshot.exists()) {
        throw new Error("User account not found.");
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
        ...new Set([...followingIds, targetUid])
    ];

    currentUserData.following = followingIds;

    renderAccount();
}


/* =========================================================
   UNFOLLOW
========================================================= */

async function unfollowUser(targetUid) {

    if (!targetUid || targetUid === currentUser.uid) {
        return;
    }

    const myRef = doc(db, "users", currentUser.uid);
    const targetRef = doc(db, "users", targetUid);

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

    el.editName.value = displayName();
    el.editBio.value = currentUserData.bio || "";

    setText(el.editStatus, "");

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

    if (name.length > 50 || bio.length > 180) {

        setText(
            el.editStatus,
            "Please shorten your information."
        );

        return;
    }

    el.saveAccountButton.disabled = true;
    el.saveAccountButton.textContent = "Saving...";

    try {

        const userRef = doc(
            db,
            "users",
            currentUser.uid
        );

        await setDoc(userRef, {
            displayName: name,
            name: name,
            bio: bio
        }, {
            merge: true
        });

        await updateProfile(currentUser, {
            displayName: name
        });

        currentUserData.displayName = name;
        currentUserData.name = name;
        currentUserData.bio = bio;

        renderAccount();

        hide(el.editModal);

    } catch (error) {

        console.error("Profile update error:", error);

        setText(
            el.editStatus,
            "Could not save changes. Please try again."
        );

    } finally {

        el.saveAccountButton.disabled = false;
        el.saveAccountButton.textContent = "Save changes";
    }
}


/* =========================================================
   SHARE PROFILE
========================================================= */

function openShareModal() {

    const userName = username();

    const link =
        `${window.location.origin}${window.location.pathname}?username=${encodeURIComponent(userName)}`;

    setText(el.shareProfileLink, link);

    el.copyProfileLink.textContent = "Copy";

    show(el.shareModal);
}


async function copyProfileLink() {

    const link = el.shareProfileLink.textContent;

    try {

        await navigator.clipboard.writeText(link);

        el.copyProfileLink.textContent = "Copied!";

    } catch (error) {

        console.error("Copy error:", error);

        const temporaryInput =
            document.createElement("textarea");

        temporaryInput.value = link;
        temporaryInput.style.position = "fixed";
        temporaryInput.style.opacity = "0";

        document.body.appendChild(temporaryInput);

        temporaryInput.select();

        try {

            document.execCommand("copy");

            el.copyProfileLink.textContent = "Copied!";

        } catch {

            alert("Unable to copy the profile link.");
        }

        temporaryInput.remove();
    }
}


/* =========================================================
   POSTS / REELS TABS
========================================================= */

function setupTabs() {

    document.querySelectorAll(".content-tab").forEach(tab => {

        tab.addEventListener("click", () => {

            const selected = tab.dataset.tab;

            document.querySelectorAll(".content-tab").forEach(item => {

                item.classList.toggle(
                    "active",
                    item === tab
                );
            });

            el.postsPanel.classList.toggle(
                "active",
                selected === "posts"
            );

            el.reelsPanel.classList.toggle(
                "active",
                selected === "reels"
            );
        });
    });
}


/* =========================================================
   EVENTS
========================================================= */

function setupEvents() {

    el.backButton?.addEventListener("click", () => {

        if (window.history.length > 1) {

            window.history.back();

        } else {

            window.location.href = "community.html";
        }
    });


    el.settingsButton?.addEventListener("click", () => {

        el.settingsMenu?.classList.toggle("hidden");
    });


    el.settingsEditButton?.addEventListener("click", () => {

        hide(el.settingsMenu);

        openEditModal();
    });


    el.editAccountButton?.addEventListener(
        "click",
        openEditModal
    );


    el.closeEditModal?.addEventListener("click", () => {

        hide(el.editModal);
    });


    el.saveAccountButton?.addEventListener(
        "click",
        saveAccount
    );


    el.shareProfileButton?.addEventListener(
        "click",
        openShareModal
    );


    el.closeShareModal?.addEventListener("click", () => {

        hide(el.shareModal);
    });


    el.copyProfileLink?.addEventListener(
        "click",
        copyProfileLink
    );


    el.signOutButton?.addEventListener("click", async () => {

        const confirmed = confirm(
            "Are you sure you want to sign out?"
        );

        if (!confirmed) return;

        try {

            await signOut(auth);

            window.location.replace("login.html");

        } catch (error) {

            console.error("Sign out error:", error);

            alert("Unable to sign out. Please try again.");
        }
    });


    el.editModal?.addEventListener("click", event => {

        if (event.target === el.editModal) {
            hide(el.editModal);
        }
    });


    el.shareModal?.addEventListener("click", event => {

        if (event.target === el.shareModal) {
            hide(el.shareModal);
        }
    });


    document.addEventListener("click", event => {

        if (
            !el.settingsMenu?.contains(event.target) &&
            !el.settingsButton?.contains(event.target)
        ) {
            hide(el.settingsMenu);
        }
    });


    setupTabs();
}


/* =========================================================
   END
========================================================= */
