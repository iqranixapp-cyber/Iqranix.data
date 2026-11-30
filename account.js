
/* =========================================================
   IQRANIX ACCOUNT
   Community Account Page
   Firebase JS SDK 12.17.1

   Uses existing firebase-config.js
   Does not modify Firebase authentication configuration.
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
    updateDoc,
    arrayUnion,
    arrayRemove,
    deleteDoc,
    writeBatch
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


/* =========================================================
   ELEMENTS
========================================================= */

const $ = (id) => document.getElementById(id);

const elements = {
    backButton: $("backButton"),
    settingsButton: $("settingsButton"),
    settingsMenu: $("settingsMenu"),
    settingsEditButton: $("settingsEditButton"),
    signOutButton: $("signOutButton"),

    headerUsername: $("headerUsername"),

    accountAvatar: $("accountAvatar"),
    avatarFallback: $("avatarFallback"),
    accountName: $("accountName"),
    accountUsername: $("accountUsername"),
    accountBio: $("accountBio"),

    postsCount: $("postsCount"),
    reelsCount: $("reelsCount"),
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
   STATE
========================================================= */

let currentUser = null;
let currentUserData = {};

let postsData = [];
let reelsData = [];

let followingIds = [];

const BUNNY_CDN_HOSTNAME = "vz-6b8c98ef-d07c-cdn.net";


/* =========================================================
   HELPERS
========================================================= */

function getDisplayName(user = currentUserData) {
    return (
        user.displayName ||
        user.name ||
        user.username ||
        "IQRANIX Member"
    );
}


function getUsername(user = currentUserData) {
    return String(user.username || "member").replace(/^@/, "");
}


function getAvatar(user = currentUserData) {
    return (
        user.avatar ||
        user.photoURL ||
        ""
    );
}


function getInitial(name) {
    return String(name || "I").trim().charAt(0).toUpperCase() || "I";
}


function getArray(value) {
    return Array.isArray(value) ? value : [];
}


function setText(element, value) {
    if (element) {
        element.textContent = value ?? "";
    }
}


function showModal(element) {
    element?.classList.remove("hidden");
}


function hideModal(element) {
    element?.classList.add("hidden");
}


function timestampToNumber(value) {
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


function sortNewest(items) {
    return [...items].sort((a, b) => {
        return timestampToNumber(b.createdAt) -
               timestampToNumber(a.createdAt);
    });
}


function createElement(tag, className, text) {
    const element = document.createElement(tag);

    if (className) {
        element.className = className;
    }

    if (text !== undefined) {
        element.textContent = text;
    }

    return element;
}


function getPostImage(post) {
    return (
        post.imageUrl ||
        post.mediaUrl ||
        post.image ||
        post.photoURL ||
        ""
    );
}


function getReelThumbnail(reel) {
    return (
        reel.thumbnailUrl ||
        reel.thumbnail ||
        reel.coverUrl ||
        reel.posterUrl ||
        ""
    );
}


function getReelVideoUrl(reel) {
    if (reel.videoUrl) {
        return reel.videoUrl;
    }

    if (reel.videoId) {
        return `https://${BUNNY_CDN_HOSTNAME}/${encodeURIComponent(reel.videoId)}/play_720p.mp4`;
    }

    return "";
}


function showEmptyState(container, icon, message) {
    if (!container) return;

    container.replaceChildren();

    const empty = createElement("div", "empty-content");

    const symbol = createElement("div", "empty-icon", icon);
    const text = createElement("p", "", message);

    empty.append(symbol, text);
    container.appendChild(empty);
}


/* =========================================================
   AUTHENTICATION
========================================================= */

onAuthStateChanged(auth, async (user) => {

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

        setupAccountEvents();

    } catch (error) {
        console.error("Account loading error:", error);
        alert("Unable to load your account. Please refresh the page.");
    }

});


/* =========================================================
   LOAD ACCOUNT
========================================================= */

async function loadAccount() {

    const userRef = doc(db, "users", currentUser.uid);
    const userSnap = await getDoc(userRef);

    if (!userSnap.exists()) {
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

        await setDoc(userRef, currentUserData, { merge: true });

    } else {
        currentUserData = userSnap.data();
    }

    followingIds = getArray(currentUserData.following);

    renderAccount();
}


function renderAccount() {

    const name = getDisplayName();
    const username = getUsername();
    const avatar = getAvatar();

    setText(elements.accountName, name);
    setText(elements.accountUsername, `@${username}`);
    setText(elements.headerUsername, username);
    setText(
        elements.accountBio,
        currentUserData.bio || "Welcome to my IQRANIX account."
    );

    if (elements.accountAvatar && elements.avatarFallback) {

        if (avatar) {
            elements.accountAvatar.src = avatar;
            elements.accountAvatar.hidden = false;
            elements.avatarFallback.hidden = true;

            elements.accountAvatar.onerror = () => {
                elements.accountAvatar.hidden = true;
                elements.avatarFallback.hidden = false;
            };

        } else {
            elements.accountAvatar.hidden = true;
            elements.avatarFallback.hidden = false;
        }

        setText(elements.avatarFallback, getInitial(name));
    }

    setText(
        elements.followersCount,
        getArray(currentUserData.followers).length
    );

    setText(
        elements.followingCount,
        getArray(currentUserData.following).length
    );

    setText(elements.postsCount, postsData.length);
    setText(elements.reelsCount, reelsData.length);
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

    postsData = sortNewest(
        snapshot.docs.map(item => ({
            id: item.id,
            ...item.data()
        }))
    );

    renderPosts();

    setText(elements.postsCount, postsData.length);
}


function renderPosts() {

    const grid = elements.postsGrid;

    if (!grid) return;

    grid.replaceChildren();

    if (postsData.length === 0) {
        showEmptyState(
            grid,
            "▧",
            "You have not shared any posts yet."
        );
        return;
    }

    postsData.forEach(post => {

        const tile = createElement("div", "content-tile");

        const imageUrl = getPostImage(post);

        if (imageUrl) {

            const image = createElement("img");

            image.src = imageUrl;
            image.alt = "Your post";
            image.loading = "lazy";

            image.onerror = () => {
                image.remove();

                const fallback = createElement(
                    "div",
                    "tile-text",
                    post.text || "IQRANIX Post"
                );

                tile.appendChild(fallback);
            };

            tile.appendChild(image);

        } else {

            const text = createElement(
                "div",
                "tile-text",
                post.text || "IQRANIX Post"
            );

            tile.appendChild(text);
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

    reelsData = sortNewest(
        snapshot.docs.map(item => ({
            id: item.id,
            ...item.data()
        }))
    );

    renderReels();

    setText(elements.reelsCount, reelsData.length);
}


function renderReels() {

    const grid = elements.reelsGrid;

    if (!grid) return;

    grid.replaceChildren();

    if (reelsData.length === 0) {
        showEmptyState(
            grid,
            "▷",
            "You have not shared any Reels yet."
        );
        return;
    }

    reelsData.forEach(reel => {

        const tile = createElement("div", "content-tile");

        const thumbnail = getReelThumbnail(reel);
        const videoUrl = getReelVideoUrl(reel);

        if (thumbnail) {

            const image = createElement("img");

            image.src = thumbnail;
            image.alt = "Your Reel";
            image.loading = "lazy";

            image.onerror = () => {
                image.remove();

                const fallback = createElement(
                    "div",
                    "tile-text",
                    reel.caption || "IQRANIX Reel"
                );

                tile.appendChild(fallback);
            };

            tile.appendChild(image);

        } else {

            const fallback = createElement(
                "div",
                "tile-text",
                reel.caption || "IQRANIX Reel"
            );

            tile.appendChild(fallback);
        }

        const play = createElement("span", "reel-play", "▶");
        tile.appendChild(play);

        const deleteButton = createElement(
            "button",
            "delete-reel",
            "Delete"
        );

        deleteButton.type = "button";

        deleteButton.addEventListener("click", (event) => {
            event.stopPropagation();
            deleteOwnReel(reel.id);
        });

        tile.appendChild(deleteButton);

        if (videoUrl) {
            tile.addEventListener("click", () => {
                window.open(videoUrl, "_blank", "noopener,noreferrer");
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
        const reelSnap = await getDoc(reelRef);

        if (!reelSnap.exists()) {
            alert("This Reel no longer exists.");
            await loadReels();
            return;
        }

        const reelData = reelSnap.data();

        if (reelData.uid !== currentUser.uid) {
            alert("You can only delete your own Reels.");
            return;
        }

        await deleteDoc(reelRef);

        await loadReels();
        renderAccount();

        alert("Reel deleted successfully.");

    } catch (error) {

        console.error("Reel deletion error:", error);
        alert("Unable to delete this Reel. Please try again.");

    }

}


/* =========================================================
   LOAD SUGGESTED USERS
========================================================= */

async function loadSuggestedUsers() {

    const container = elements.suggestedUsers;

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
        .filter(user => {
            return (
                user.id !== currentUser.uid &&
                !followingIds.includes(user.id)
            );
        })
        .slice(0, 12);

    if (users.length === 0) {
        container.appendChild(
            createElement(
                "p",
                "suggestion-empty",
                "No new people to suggest right now."
            )
        );
        return;
    }

    users.forEach(user => {
        container.appendChild(createSuggestionCard(user));
    });

}


function createSuggestionCard(user) {

    const card = createElement("article", "suggestion-card");

    const name = getDisplayName(user);
    const username = getUsername(user);
    const avatar = getAvatar(user);

    if (avatar) {

        const image = createElement("img", "suggestion-avatar");

        image.src = avatar;
        image.alt = name;
        image.loading = "lazy";

        image.onerror = () => {
            const fallback = createElement(
                "div",
                "suggestion-fallback",
                getInitial(name)
            );

            image.replaceWith(fallback);
        };

        card.appendChild(image);

    } else {

        const fallback = createElement(
            "div",
            "suggestion-fallback",
            getInitial(name)
        );

        card.appendChild(fallback);
    }

    const nameElement = createElement(
        "div",
        "suggestion-name",
        name
    );

    const usernameElement = createElement(
        "div",
        "suggestion-username",
        `@${username}`
    );

    const followButton = createElement(
        "button",
        "follow-button",
        "Follow"
    );

    followButton.type = "button";

    followButton.addEventListener("click", async () => {

        followButton.disabled = true;

        try {

            await followUser(user.id);

            card.remove();

            if (!containerHasSuggestions()) {
                await loadSuggestedUsers();
            }

        } catch (error) {

            console.error("Follow error:", error);
            alert("Unable to follow this account.");

            followButton.disabled = false;
        }

    });

    card.append(
        nameElement,
        usernameElement,
        followButton
    );

    return card;
}


function containerHasSuggestions() {
    return elements.suggestedUsers?.querySelector(".suggestion-card");
}


/* =========================================================
   FOLLOW / UNFOLLOW
========================================================= */

async function followUser(targetUid) {

    if (!targetUid || targetUid === currentUser.uid) {
        return;
    }

    const myRef = doc(db, "users", currentUser.uid);
    const targetRef = doc(db, "users", targetUid);

    const [mySnap, targetSnap] = await Promise.all([
        getDoc(myRef),
        getDoc(targetRef)
    ]);

    if (!mySnap.exists() || !targetSnap.exists()) {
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

    followingIds = [...new Set([...followingIds, targetUid])];

    currentUserData.following = followingIds;

    renderAccount();
}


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

    followingIds = followingIds.filter(id => id !== targetUid);

    currentUserData.following = followingIds;

    renderAccount();
}


/* =========================================================
   EDIT ACCOUNT
========================================================= */

function openEditModal() {

    elements.editName.value = getDisplayName();
    elements.editBio.value = currentUserData.bio || "";

    setText(elements.editStatus, "");

    showModal(elements.editModal);
}


async function saveAccount() {

    const name = elements.editName.value.trim();
    const bio = elements.editBio.value.trim();

    if (!name) {
        setText(elements.editStatus, "Please enter your display name.");
        return;
    }

    if (name.length > 50 || bio.length > 180) {
        setText(elements.editStatus, "Please shorten your information.");
        return;
    }

    elements.saveAccountButton.disabled = true;
    elements.saveAccountButton.textContent = "Saving...";

    try {

        const userRef = doc(db, "users", currentUser.uid);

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

        hideModal(elements.editModal);

    } catch (error) {

        console.error("Profile update error:", error);

        setText(
            elements.editStatus,
            "Could not save changes. Please try again."
        );

    } finally {

        elements.saveAccountButton.disabled = false;
        elements.saveAccountButton.textContent = "Save changes";

    }

}


/* =========================================================
   SHARE PROFILE
========================================================= */

function openShareModal() {

    const username = getUsername();

    const profileLink =
        `${window.location.origin}${window.location.pathname}?username=${encodeURIComponent(username)}`;

    setText(elements.shareProfileLink, profileLink);

    showModal(elements.shareModal);
}


async function copyProfileLink() {

    const link = elements.shareProfileLink.textContent;

    try {

        await navigator.clipboard.writeText(link);

        elements.copyProfileLink.textContent = "Copied!";

        setTimeout(() => {
            elements.copyProfileLink.textContent = "Copy";
        }, 1800);

    } catch (error) {

        console.error("Copy error:", error);

        const temporaryInput = document.createElement("textarea");

        temporaryInput.value = link;
        temporaryInput.style.position = "fixed";
        temporaryInput.style.opacity = "0";

        document.body.appendChild(temporaryInput);

        temporaryInput.select();

        try {
            document.execCommand("copy");
            elements.copyProfileLink.textContent = "Copied!";
        } catch {
            alert("Unable to copy the profile link.");
        }

        temporaryInput.remove();
    }

}


/* =========================================================
   CONTENT TABS
========================================================= */

function setupTabs() {

    const tabs = document.querySelectorAll(".content-tab");

    tabs.forEach(tab => {

        tab.addEventListener("click", () => {

            const selected = tab.dataset.tab;

            tabs.forEach(item => {
                item.classList.toggle("active", item === tab);
            });

            elements.postsPanel?.classList.toggle(
                "active",
                selected === "posts"
            );

            elements.reelsPanel?.classList.toggle(
                "active",
                selected === "reels"
            );

        });

    });

}


/* =========================================================
   ACCOUNT EVENTS
========================================================= */

function setupAccountEvents() {

    elements.backButton?.addEventListener("click", () => {

        if (window.history.length > 1) {
            window.history.back();
        } else {
            window.location.href = "community.html";
        }

    });


    elements.settingsButton?.addEventListener("click", () => {
        elements.settingsMenu?.classList.toggle("hidden");
    });


    elements.settingsEditButton?.addEventListener("click", () => {

        elements.settingsMenu?.classList.add("hidden");

        openEditModal();

    });


    elements.editAccountButton?.addEventListener(
        "click",
        openEditModal
    );


    elements.closeEditModal?.addEventListener("click", () => {
        hideModal(elements.editModal);
    });


    elements.saveAccountButton?.addEventListener(
        "click",
        saveAccount
    );


    elements.shareProfileButton?.addEventListener(
        "click",
        openShareModal
    );


    elements.closeShareModal?.addEventListener("click", () => {
        hideModal(elements.shareModal);
    });


    elements.copyProfileLink?.addEventListener(
        "click",
        copyProfileLink
    );


    elements.signOutButton?.addEventListener("click", async () => {

        const confirmed = confirm("Are you sure you want to sign out?");

        if (!confirmed) return;

        try {
            await signOut(auth);
            window.location.replace("login.html");
        } catch (error) {
            console.error("Sign out error:", error);
            alert("Unable to sign out. Please try again.");
        }

    });


    elements.editModal?.addEventListener("click", event => {

        if (event.target === elements.editModal) {
            hideModal(elements.editModal);
        }

    });


    elements.shareModal?.addEventListener("click", event => {

        if (event.target === elements.shareModal) {
            hideModal(elements.shareModal);
        }

    });


    document.addEventListener("click", event => {

        if (
            !elements.settingsMenu?.contains(event.target) &&
            !elements.settingsButton?.contains(event.target)
        ) {
            elements.settingsMenu?.classList.add("hidden");
        }

    });


    setupTabs();

}


/* =========================================================
   END
========================================================= */
