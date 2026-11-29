
/* ============================================================
   IQRANIX COMMUNITY — COMMUNITY JAVASCRIPT
   Firebase Authentication + Cloud Firestore
   Firebase SDK 12.17.1
============================================================ */

import { auth, db } from "./firebase-config.js";

import {
    onAuthStateChanged,
    signOut
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    doc,
    getDoc,
    setDoc,
    updateDoc,
    addDoc,
    collection,
    getDocs,
    query,
    where,
    orderBy,
    limit,
    serverTimestamp,
    arrayUnion,
    arrayRemove,
    increment,
    runTransaction,
    Timestamp
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


/* ============================================================
   DOM HELPERS
============================================================ */

const $ = (id) => document.getElementById(id);

const show = (element) => {
    if (element) element.hidden = false;
};

const hide = (element) => {
    if (element) element.hidden = true;
};

const setText = (id, value) => {
    const element = $(id);
    if (element) element.textContent = value ?? "";
};

const setImage = (id, url) => {
    const element = $(id);
    if (!element) return;

    element.src = safeImageUrl(url);
};

function escapeHTML(value = "") {
    return String(value).replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[character]);
}

function safeImageUrl(value) {
    if (!value) {
        return "https://placehold.co/120x120/142536/d6b36a?text=IQ";
    }

    try {
        const url = new URL(value);

        if (url.protocol === "https:" || url.protocol === "http:") {
            return url.href;
        }
    } catch {
        // Invalid image URL.
    }

    return "https://placehold.co/120x120/142536/d6b36a?text=IQ";
}

function timestampToDate(value) {
    if (!value) return new Date();

    if (typeof value.toDate === "function") {
        return value.toDate();
    }

    if (value instanceof Date) {
        return value;
    }

    return new Date(value);
}

function timeAgo(value) {
    const date = timestampToDate(value);
    const seconds = Math.floor((Date.now() - date.getTime()) / 1000);

    if (!Number.isFinite(seconds) || seconds < 60) {
        return "Just now";
    }

    const minutes = Math.floor(seconds / 60);

    if (minutes < 60) return `${minutes}m ago`;

    const hours = Math.floor(minutes / 60);

    if (hours < 24) return `${hours}h ago`;

    const days = Math.floor(hours / 24);

    if (days < 7) return `${days}d ago`;

    return date.toLocaleDateString();
}


/* ============================================================
   APPLICATION STATE
============================================================ */

let currentUser = null;
let currentProfile = null;

let posts = [];
let stories = [];
let groups = [];
let leaderboard = [];

let currentFilter = "all";
let currentPage = "home";
let currentCreateType = "post";

let searchTerm = "";

const POSTS_LIMIT = 50;

let communityInitialized = false;


/* ============================================================
   NOTIFICATIONS
============================================================ */

let toastTimeout;

function showToast(message, type = "success") {
    const toast = $("communityToast");
    const messageElement = $("toastMessage");

    if (!toast || !messageElement) return;

    messageElement.textContent = message;

    const icon = toast.querySelector("i");

    if (icon) {
        icon.className = type === "error"
            ? "fa-solid fa-circle-exclamation"
            : "fa-solid fa-circle-check";

        icon.style.color = type === "error"
            ? "#ed7777"
            : "#55c99a";
    }

    toast.classList.add("show");

    clearTimeout(toastTimeout);

    toastTimeout = setTimeout(() => {
        toast.classList.remove("show");
    }, 3500);
}


/* ============================================================
   AUTHENTICATION
============================================================ */

function showAuthenticationScreen() {
    hide($("communityAccessLoader"));
    hide($("communityApp"));
    show($("authRequired"));
}

function showCommunityScreen() {
    hide($("communityAccessLoader"));
    hide($("authRequired"));
    show($("communityApp"));
}

onAuthStateChanged(auth, async (user) => {
    try {
        if (!user) {
            currentUser = null;
            currentProfile = null;
            communityInitialized = false;

            showAuthenticationScreen();
            return;
        }

        currentUser = user;

        const userRef = doc(db, "users", user.uid);
        const userSnapshot = await getDoc(userRef);

        if (!userSnapshot.exists()) {
            await setDoc(userRef, {
                uid: user.uid,
                email: user.email || "",
                displayName: user.displayName || "IQRANIX Member",
                avatar: user.photoURL || "",
                username: "",
                bio: "",
                followers: [],
                following: [],
                points: 0,
                createdAt: serverTimestamp()
            });

            currentProfile = (await getDoc(userRef)).data();

        } else {
            currentProfile = userSnapshot.data();

            // Preserve existing profile information.
            // Only fill missing basic account fields.
            const updates = {};

            if (!currentProfile.uid) {
                updates.uid = user.uid;
            }

            if (!currentProfile.email && user.email) {
                updates.email = user.email;
            }

            if (!currentProfile.displayName && user.displayName) {
                updates.displayName = user.displayName;
            }

            if (!currentProfile.avatar && user.photoURL) {
                updates.avatar = user.photoURL;
            }

            if (Object.keys(updates).length > 0) {
                await updateDoc(userRef, updates);
                currentProfile = {
                    ...currentProfile,
                    ...updates
                };
            }
        }

        showCommunityScreen();

        if (!currentProfile.username) {
            openUsernameModal();
            return;
        }

        hide($("usernameModal"));

        await initializeCommunity();

    } catch (error) {
        console.error("Authentication error:", error);

        hide($("communityAccessLoader"));
        show($("authRequired"));

        const paragraph = $("authRequired")?.querySelector("p");

        if (paragraph) {
            paragraph.textContent =
                "We could not load your community account. Please check your connection and try again.";
        }
    }
});


/* ============================================================
   USER PROFILE DISPLAY
============================================================ */

function updateProfileInterface() {
    if (!currentProfile) return;

    const displayName =
        currentProfile.displayName ||
        currentUser?.displayName ||
        "IQRANIX Member";

    const username = currentProfile.username || "username";

    const avatar =
        currentProfile.avatar ||
        currentUser?.photoURL ||
        "";

    setText("welcomeName", displayName);
    setText("menuName", displayName);
    setText("menuUsername", `@${username}`);

    setText("profileDisplayName", displayName);
    setText("profileHandle", `@${username}`);
    setText("profileBio", currentProfile.bio || "Welcome to my IQRANIX profile.");

    setImage("headerAvatar", avatar);
    setImage("menuAvatar", avatar);
    setImage("profileAvatar", avatar);
    setImage("composerAvatar", avatar);

    setText("profileFollowersCount", (currentProfile.followers || []).length);
    setText("profileFollowingCount", (currentProfile.following || []).length);

    $("editDisplayName").value = displayName;
    $("editAvatar").value = currentProfile.avatar || "";
    $("editBio").value = currentProfile.bio || "";
}


/* ============================================================
   USERNAME REGISTRATION
============================================================ */

function openUsernameModal() {
    show($("usernameModal"));

    $("newUsername")?.focus();

    // Prevent users from accessing unfinished community features.
    hide($("mainContent"));
    hide($("groupsPage"));
    hide($("leaderboardPage"));
    hide($("profilePage"));
}

function closeUsernameModal() {
    hide($("usernameModal"));
    show($("mainContent"));
}

function normalizeUsername(value) {
    return value.trim().toLowerCase();
}

function validUsername(value) {
    return /^[a-zA-Z0-9_]{3,20}$/.test(value);
}

$("usernameForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (!currentUser) return;

    const usernameInput = $("newUsername");
    const errorElement = $("usernameError");
    const saveButton = $("saveUsernameBtn");

    const username = normalizeUsername(usernameInput.value);

    hide(errorElement);

    if (!validUsername(username)) {
        errorElement.textContent =
            "Username must contain 3–20 letters, numbers or underscores.";

        show(errorElement);
        return;
    }

    saveButton.disabled = true;
    saveButton.textContent = "Creating your profile...";

    try {
        const usernameRef = doc(db, "usernames", username);
        const userRef = doc(db, "users", currentUser.uid);

        await runTransaction(db, async (transaction) => {

            const usernameSnapshot = await transaction.get(usernameRef);
            const userSnapshot = await transaction.get(userRef);

            if (!userSnapshot.exists()) {
                throw new Error("Your user profile could not be found.");
            }

            if (usernameSnapshot.exists()) {
                const reservedBy = usernameSnapshot.data().uid;

                if (reservedBy !== currentUser.uid) {
                    throw new Error("That username is already taken. Try another one.");
                }
            }

            const existingProfile = userSnapshot.data();

            if (
                existingProfile.username &&
                existingProfile.username !== username
            ) {
                throw new Error("Your account already has a username.");
            }

            transaction.set(usernameRef, {
                uid: currentUser.uid,
                username,
                createdAt: serverTimestamp()
            });

            transaction.update(userRef, {
                username,
                displayName:
                    existingProfile.displayName ||
                    currentUser.displayName ||
                    "IQRANIX Member"
            });
        });

        const updatedSnapshot = await getDoc(userRef);

        currentProfile = updatedSnapshot.data();

        closeUsernameModal();

        updateProfileInterface();

        communityInitialized = false;

        await initializeCommunity();

        showToast("Your IQRANIX profile has been created!");

    } catch (error) {
        console.error("Username registration error:", error);

        errorElement.textContent =
            error.message || "Could not create your username. Please try again.";

        show(errorElement);

    } finally {
        saveButton.disabled = false;
        saveButton.innerHTML =
            'Create My Profile <i class="fa-solid fa-arrow-right"></i>';
    }
});


/* ============================================================
   INITIALIZE COMMUNITY
============================================================ */

async function initializeCommunity() {
    if (!currentUser || !currentProfile?.username) return;

    if (communityInitialized) return;

    communityInitialized = true;

    updateProfileInterface();

    await Promise.allSettled([
        loadPosts(),
        loadStories(),
        loadGroups(),
        loadLeaderboard(),
        loadProfilePosts()
    ]);
}


/* ============================================================
   LOAD POSTS
============================================================ */

async function loadPosts() {
    const container = $("feedContainer");

    try {
        const postsQuery = query(
            collection(db, "posts"),
            orderBy("createdAt", "desc"),
            limit(POSTS_LIMIT)
        );

        const snapshot = await getDocs(postsQuery);

        posts = snapshot.docs.map(document => ({
            id: document.id,
            ...document.data()
        }));

        posts.sort((a, b) => {
            return timestampToDate(b.createdAt) -
                timestampToDate(a.createdAt);
        });

        renderPosts();

    } catch (error) {
        console.error("Loading posts failed:", error);

        container.innerHTML = `
            <div class="empty-state">
                <i class="fa-solid fa-circle-exclamation"></i>
                <h3>Unable to load posts</h3>
                <p>Please check your connection and try again.</p>
            </div>
        `;
    }
}


/* ============================================================
   RENDER POSTS
============================================================ */

function renderPosts() {
    const container = $("feedContainer");

    if (!container) return;

    let visiblePosts = [...posts];

    if (currentFilter === "popular") {
        visiblePosts.sort((a, b) => {
            return (b.likes?.length || 0) -
                (a.likes?.length || 0);
        });
    }

    if (currentFilter === "following") {
        const following = currentProfile?.following || [];

        visiblePosts = visiblePosts.filter(post =>
            following.includes(post.uid)
        );
    }

    if (searchTerm) {
        const term = searchTerm.toLowerCase();

        visiblePosts = visiblePosts.filter(post =>
            (post.content || "").toLowerCase().includes(term) ||
            (post.displayName || "").toLowerCase().includes(term) ||
            (post.username || "").toLowerCase().includes(term)
        );
    }

    if (visiblePosts.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fa-regular fa-comments"></i>
                <h3>No posts found</h3>
                <p>Be the first to share something with the community.</p>
            </div>
        `;

        return;
    }

    container.innerHTML = visiblePosts.map(post => {

        const likes = Array.isArray(post.likes) ? post.likes : [];

        const liked = likes.includes(currentUser.uid);

        const commentsCount = post.commentsCount || 0;

        const avatar = safeImageUrl(post.avatar);

        const image = post.image
            ? `<img class="post-image" src="${escapeHTML(safeImageUrl(post.image))}" alt="Post image" loading="lazy">`
            : "";

        return `
            <article class="post-card" data-post-id="${escapeHTML(post.id)}">

                <div class="post-header">

                    <img
                        class="post-avatar"
                        src="${escapeHTML(avatar)}"
                        alt=""
                        loading="lazy"
                    >

                    <div class="post-author-info">
                        <strong>${escapeHTML(post.displayName || "IQRANIX Member")}</strong>
                        <span>@${escapeHTML(post.username || "member")} · ${escapeHTML(timeAgo(post.createdAt))}</span>
                    </div>

                    <button
                        type="button"
                        class="post-more"
                        data-post-action="more"
                        aria-label="Post options"
                    >
                        <i class="fa-solid fa-ellipsis"></i>
                    </button>

                </div>

                ${post.content ? `
                    <div class="post-content">${escapeHTML(post.content).replace(/\n/g, "<br>")}</div>
                ` : ""}

                ${image}

                <div class="post-stats">
                    <span>
                        <i class="fa-solid fa-heart"></i>
                        ${likes.length} likes
                    </span>

                    <span>${commentsCount} comments</span>
                </div>

                <div class="post-actions">

                    <button
                        type="button"
                        class="post-action ${liked ? "liked" : ""}"
                        data-post-action="like"
                    >
                        <i class="${liked ? "fa-solid" : "fa-regular"} fa-heart"></i>
                        ${liked ? "Liked" : "Like"}
                    </button>

                    <button
                        type="button"
                        class="post-action"
                        data-post-action="comment"
                    >
                        <i class="fa-regular fa-comment"></i>
                        Comment
                    </button>

                    <button
                        type="button"
                        class="post-action"
                        data-post-action="share"
                    >
                        <i class="fa-solid fa-share"></i>
                        Share
                    </button>

                </div>

            </article>
        `;
    }).join("");
}


/* ============================================================
   LIKE POSTS
============================================================ */

async function toggleLike(postId) {
    try {
        const postRef = doc(db, "posts", postId);

        const snapshot = await getDoc(postRef);

        if (!snapshot.exists()) {
            showToast("This post no longer exists.", "error");
            return;
        }

        const postData = snapshot.data();

        const likes = postData.likes || [];

        const alreadyLiked = likes.includes(currentUser.uid);

        await updateDoc(postRef, {
            likes: alreadyLiked
                ? arrayRemove(currentUser.uid)
                : arrayUnion(currentUser.uid)
        });

        if (alreadyLiked) {
            showToast("Like removed.");
        } else {
            showToast("You liked this post.");
        }

        await loadPosts();

    } catch (error) {
        console.error("Like error:", error);
        showToast("Could not update your like.", "error");
    }
}


/* ============================================================
   COMMENTS
============================================================ */

async function addComment(postId) {
    const comment = prompt("Write your comment:");

    if (!comment || !comment.trim()) return;

    const cleanComment = comment.trim();

    if (cleanComment.length > 1000) {
        showToast("Your comment is too long.", "error");
        return;
    }

    try {
        const postRef = doc(db, "posts", postId);

        await addDoc(collection(db, "posts", postId, "comments"), {
            uid: currentUser.uid,
            username: currentProfile.username,
            displayName: currentProfile.displayName,
            avatar: currentProfile.avatar || "",
            text: cleanComment,
            createdAt: serverTimestamp()
        });

        await updateDoc(postRef, {
            commentsCount: increment(1)
        });

        showToast("Comment published.");

        await loadPosts();

    } catch (error) {
        console.error("Comment error:", error);
        showToast("Could not publish your comment.", "error");
    }
}


/* ============================================================
   POST ACTION DELEGATION
============================================================ */

$("feedContainer")?.addEventListener("click", async (event) => {

    const button = event.target.closest("[data-post-action]");

    if (!button) return;

    const card = button.closest("[data-post-id]");

    if (!card) return;

    const postId = card.dataset.postId;

    const action = button.dataset.postAction;

    if (action === "like") {
        await toggleLike(postId);
    }

    if (action === "comment") {
        await addComment(postId);
    }

    if (action === "share") {
        const shareUrl = `${location.origin}${location.pathname}#post-${postId}`;

        try {
            if (navigator.share) {
                await navigator.share({
                    title: "IQRANIX Community",
                    text: "Check out this community post.",
                    url: shareUrl
                });
            } else if (navigator.clipboard) {
                await navigator.clipboard.writeText(shareUrl);
                showToast("Post link copied.");
            } else {
                showToast("Sharing is not available on this device.", "error");
            }
        } catch (error) {
            if (error.name !== "AbortError") {
                console.error("Share error:", error);
            }
        }
    }

    if (action === "more") {
        const post = posts.find(item => item.id === postId);

        if (post?.uid === currentUser.uid) {
            const shouldDelete = confirm("Delete this post?");

            if (shouldDelete) {
                await deleteOwnPost(postId);
            }
        } else {
            showToast("This post belongs to another member.");
        }
    }
});


/* ============================================================
   DELETE OWN POST
============================================================ */

async function deleteOwnPost(postId) {
    try {
        const postRef = doc(db, "posts", postId);
        const snapshot = await getDoc(postRef);

        if (!snapshot.exists()) return;

        if (snapshot.data().uid !== currentUser.uid) {
            showToast("You cannot delete another member's post.", "error");
            return;
        }

        const { deleteDoc } = await import(
            "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js"
        );

        await deleteDoc(postRef);

        showToast("Post deleted.");

        await loadPosts();
        await loadProfilePosts();

    } catch (error) {
        console.error("Delete post error:", error);
        showToast("Could not delete the post.", "error");
    }
}


/* ============================================================
   LOAD STORIES
============================================================ */

async function loadStories() {
    const container = $("storiesContainer");

    try {
        const snapshot = await getDocs(
            query(
                collection(db, "stories"),
                orderBy("createdAt", "desc"),
                limit(50)
            )
        );

        const now = Date.now();

        stories = snapshot.docs
            .map(document => ({
                id: document.id,
                ...document.data()
            }))
            .filter(story => {
                if (!story.expiresAt) return true;

                return timestampToDate(story.expiresAt).getTime() > now;
            });

        renderStories();

    } catch (error) {
        console.error("Loading stories failed:", error);

        container.innerHTML = `
            <div class="empty-state">
                <p>Stories are currently unavailable.</p>
            </div>
        `;
    }
}


/* ============================================================
   RENDER STORIES
============================================================ */

function renderStories() {
    const container = $("storiesContainer");

    if (!container) return;

    const ownStory = stories.find(story =>
        story.uid === currentUser.uid
    );

    const addStory = `
        <div class="story-item story-add" data-action="story">
            <div class="story-avatar">
                <i class="fa-solid fa-plus"></i>
            </div>
            <span>Your Story</span>
        </div>
    `;

    const storyHTML = stories.map(story => `
        <div class="story-item" data-story-id="${escapeHTML(story.id)}">
            <div class="story-avatar">
                <img
                    src="${escapeHTML(safeImageUrl(story.avatar))}"
                    alt=""
                    loading="lazy"
                >
            </div>
            <span>${escapeHTML(story.displayName || "Member")}</span>
        </div>
    `).join("");

    container.innerHTML = addStory + storyHTML;

    if (ownStory) {
        const ownElement = container.querySelector(
            `[data-story-id="${CSS.escape(ownStory.id)}"]`
        );

        if (ownElement) {
            ownElement.classList.add("own-story");
        }
    }
}


/* ============================================================
   VIEW STORY
============================================================ */

$("storiesContainer")?.addEventListener("click", (event) => {

    const addButton = event.target.closest('[data-action="story"]');

    if (addButton) {
        openCreateModal("story");
        return;
    }

    const storyElement = event.target.closest("[data-story-id]");

    if (!storyElement) return;

    const story = stories.find(item =>
        item.id === storyElement.dataset.storyId
    );

    if (!story) return;

    const storyContent = story.text
        ? escapeHTML(story.text)
        : "";

    const storyImage = story.image
        ? `<img src="${escapeHTML(safeImageUrl(story.image))}" alt="Story image" style="width:100%;max-height:55vh;object-fit:contain;border-radius:12px;margin-top:15px;">`
        : "";

    const storyWindow = window.open("", "_blank");

    if (!storyWindow) {
        showToast("Please allow pop-ups to view this story.", "error");
        return;
    }

    storyWindow.document.write(`
        <!DOCTYPE html>
        <html lang="en">
        <head>
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <title>IQRANIX Story</title>
            <style>
                body {
                    margin: 0;
                    min-height: 100vh;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    background: #07131f;
                    color: #f4f1e9;
                    font-family: sans-serif;
                    padding: 20px;
                    box-sizing: border-box;
                }
                main {
                    width: 100%;
                    max-width: 480px;
                    text-align: center;
                    padding: 25px;
                    background: #102437;
                    border: 1px solid #493e29;
                    border-radius: 20px;
                }
                h2 { color: #d6b36a; }
                p { line-height: 1.7; }
                img { max-width: 100%; }
            </style>
        </head>
        <body>
            <main>
                <h2>${escapeHTML(story.displayName || "IQRANIX Member")}</h2>
                <p>${storyContent}</p>
                ${storyImage}
            </main>
        </body>
        </html>
    `);

    storyWindow.document.close();
});


/* ============================================================
   LOAD GROUPS
============================================================ */

async function loadGroups() {
    try {
        const snapshot = await getDocs(
            query(
                collection(db, "groups"),
                orderBy("createdAt", "desc"),
                limit(50)
            )
        );

        groups = snapshot.docs.map(document => ({
            id: document.id,
            ...document.data()
        }));

        renderGroups();

    } catch (error) {
        console.error("Loading groups failed:", error);

        $("groupsContainer").innerHTML = `
            <div class="empty-state">
                <p>Unable to load groups right now.</p>
            </div>
        `;
    }
}


/* ============================================================
   RENDER GROUPS
============================================================ */

function groupCardHTML(group) {
    const members = group.members || [];

    const joined = members.includes(currentUser.uid);

    return `
        <article class="group-card" data-group-id="${escapeHTML(group.id)}">

            <div class="group-icon">
                <i class="fa-solid fa-users"></i>
            </div>

            <h3>${escapeHTML(group.name || "Community Group")}</h3>

            <p>${escapeHTML(group.description || "A place to learn and connect.")}</p>

            <div class="group-meta">
                <span>
                    <i class="fa-solid fa-user-group"></i>
                    ${members.length} members
                </span>

                <button
                    type="button"
                    class="group-join-btn"
                    data-group-action="join"
                >
                    ${joined ? "Joined" : "Join"}
                </button>
            </div>

        </article>
    `;
}

function renderGroups() {
    const featured = $("groupsContainer");
    const all = $("allGroupsContainer");

    if (groups.length === 0) {
        const empty = `
            <div class="empty-state">
                <i class="fa-solid fa-users"></i>
                <h3>No groups yet</h3>
                <p>Create the first IQRANIX community group.</p>
            </div>
        `;

        featured.innerHTML = empty;
        all.innerHTML = empty;

        return;
    }

    featured.innerHTML = groups
        .slice(0, 3)
        .map(groupCardHTML)
        .join("");

    all.innerHTML = groups
        .map(groupCardHTML)
        .join("");
}


/* ============================================================
   JOIN / LEAVE GROUP
============================================================ */

document.addEventListener("click", async (event) => {

    const button = event.target.closest("[data-group-action]");

    if (!button) return;

    const card = button.closest("[data-group-id]");

    if (!card) return;

    const groupId = card.dataset.groupId;

    try {
        const groupRef = doc(db, "groups", groupId);

        const snapshot = await getDoc(groupRef);

        if (!snapshot.exists()) {
            showToast("This group no longer exists.", "error");
            return;
        }

        const members = snapshot.data().members || [];

        const alreadyJoined = members.includes(currentUser.uid);

        await updateDoc(groupRef, {
            members: alreadyJoined
                ? arrayRemove(currentUser.uid)
                : arrayUnion(currentUser.uid)
        });

        showToast(alreadyJoined ? "You left the group." : "You joined the group.");

        await loadGroups();

    } catch (error) {
        console.error("Group membership error:", error);
        showToast("Could not update group membership.", "error");
    }
});


/* ============================================================
   LOAD LEADERBOARD
============================================================ */

async function loadLeaderboard() {
    try {
        const snapshot = await getDocs(
            query(
                collection(db, "users"),
                orderBy("points", "desc"),
                limit(20)
            )
        );

        leaderboard = snapshot.docs.map(document => ({
            id: document.id,
            ...document.data()
        }));

        renderLeaderboard();

    } catch (error) {
        console.error("Leaderboard error:", error);

        $("leaderboardContainer").innerHTML = `
            <div class="empty-state">
                <p>Leaderboard is currently unavailable.</p>
            </div>
        `;
    }
}


/* ============================================================
   RENDER LEADERBOARD
============================================================ */

function leaderboardHTML(user, index) {
    return `
        <div class="leaderboard-item">

            <span class="leaderboard-rank">#${index + 1}</span>

            <img
                src="${escapeHTML(safeImageUrl(user.avatar))}"
                alt=""
                loading="lazy"
            >

            <div class="leaderboard-user">
                <strong>${escapeHTML(user.displayName || "IQRANIX Member")}</strong>
                <span>@${escapeHTML(user.username || "member")}</span>
            </div>

            <span class="leaderboard-points">
                ${Number(user.points || 0)} pts
            </span>

        </div>
    `;
}

function renderLeaderboard() {
    const featured = $("leaderboardContainer");
    const full = $("fullLeaderboardContainer");

    if (leaderboard.length === 0) {
        const empty = `
            <div class="empty-state">
                <i class="fa-solid fa-trophy"></i>
                <h3>No rankings yet</h3>
                <p>Community contributions will appear here.</p>
            </div>
        `;

        featured.innerHTML = empty;
        full.innerHTML = empty;

        return;
    }

    featured.innerHTML = leaderboard
        .slice(0, 5)
        .map(leaderboardHTML)
        .join("");

    full.innerHTML = leaderboard
        .map(leaderboardHTML)
        .join("");
}


/* ============================================================
   LOAD PROFILE POSTS
============================================================ */

async function loadProfilePosts() {
    if (!currentUser) return;

    try {
        const snapshot = await getDocs(
            query(
                collection(db, "posts"),
                where("uid", "==", currentUser.uid),
                limit(50)
            )
        );

        const profilePosts = snapshot.docs.map(document => ({
            id: document.id,
            ...document.data()
        }));

        profilePosts.sort((a, b) =>
            timestampToDate(b.createdAt) -
            timestampToDate(a.createdAt)
        );

        setText("profilePostsCount", profilePosts.length);

        const container = $("profilePosts");

        if (profilePosts.length === 0) {
            container.innerHTML = `
                <div class="empty-state">
                    <i class="fa-regular fa-pen-to-square"></i>
                    <h3>No posts yet</h3>
                    <p>Your published posts will appear here.</p>
                </div>
            `;

            return;
        }

        container.innerHTML = profilePosts.map(post => `
            <article class="post-card">

                <div class="post-header">
                    <img
                        class="post-avatar"
                        src="${escapeHTML(safeImageUrl(post.avatar))}"
                        alt=""
                    >

                    <div class="post-author-info">
                        <strong>${escapeHTML(post.displayName || "Member")}</strong>
                        <span>${escapeHTML(timeAgo(post.createdAt))}</span>
                    </div>
                </div>

                <div class="post-content">
                    ${escapeHTML(post.content || "").replace(/\n/g, "<br>")}
                </div>

                ${post.image ? `
                    <img
                        class="post-image"
                        src="${escapeHTML(safeImageUrl(post.image))}"
                        alt="Post image"
                        loading="lazy"
                    >
                ` : ""}

                <div class="post-stats">
                    <span>${(post.likes || []).length} likes</span>
                    <span>${post.commentsCount || 0} comments</span>
                </div>

            </article>
        `).join("");

    } catch (error) {
        console.error("Profile posts error:", error);
    }
}


/* ============================================================
   CREATE MODAL
============================================================ */

function openCreateModal(type = "post") {
    currentCreateType = type;

    const modal = $("createModal");

    hide($("postFields"));
    hide($("storyFields"));
    hide($("groupFields"));
    hide($("createError"));

    if (type === "post") {
        setText("modalTitle", "Create Post");
        show($("postFields"));
    }

    if (type === "story") {
        setText("modalTitle", "Create Story");
        show($("storyFields"));
    }

    if (type === "group") {
        setText("modalTitle", "Create Group");
        show($("groupFields"));
    }

    $("createForm")?.reset();

    show(modal);
}

function closeCreateModal() {
    hide($("createModal"));
    $("createForm")?.reset();
    hide($("createError"));
}

$("closeCreateModal")?.addEventListener("click", closeCreateModal);


/* ============================================================
   OPEN CREATE MODAL ACTIONS
============================================================ */

document.addEventListener("click", (event) => {

    const button = event.target.closest("[data-action]");

    if (!button) return;

    const action = button.dataset.action;

    if (["post", "story", "group"].includes(action)) {
        openCreateModal(action);
    }
});

$("openComposer")?.addEventListener("click", () => {
    openCreateModal("post");
});


/* ============================================================
   CREATE POST
============================================================ */

async function createPost() {
    const content = $("postContent").value.trim();
    const image = $("postImage").value.trim();

    if (!content && !image) {
        throw new Error("Write something or add an image before publishing.");
    }

    if (image && !safeImageUrl(image).startsWith("http")) {
        throw new Error("Please enter a valid image URL.");
    }

    await addDoc(collection(db, "posts"), {
        uid: currentUser.uid,
        username: currentProfile.username,
        displayName: currentProfile.displayName,
        avatar: currentProfile.avatar || currentUser.photoURL || "",
        content,
        image,
        likes: [],
        commentsCount: 0,
        shares: 0,
        createdAt: serverTimestamp()
    });

    await updateDoc(doc(db, "users", currentUser.uid), {
        points: increment(1)
    });

    currentProfile.points = (currentProfile.points || 0) + 1;

    showToast("Your post has been published.");

    closeCreateModal();

    await Promise.all([
        loadPosts(),
        loadProfilePosts(),
        loadLeaderboard()
    ]);
}


/* ============================================================
   CREATE STORY
============================================================ */

async function createStory() {
    const text = $("storyText").value.trim();
    const image = $("storyImage").value.trim();

    if (!text && !image) {
        throw new Error("Write a story or add an image.");
    }

    if (image && !safeImageUrl(image).startsWith("http")) {
        throw new Error("Please enter a valid image URL.");
    }

    const expiresAt = Timestamp.fromDate(
        new Date(Date.now() + 24 * 60 * 60 * 1000)
    );

    await addDoc(collection(db, "stories"), {
        uid: currentUser.uid,
        username: currentProfile.username,
        displayName: currentProfile.displayName,
        avatar: currentProfile.avatar || currentUser.photoURL || "",
        text,
        image,
        viewers: [],
        createdAt: serverTimestamp(),
        expiresAt
    });

    await updateDoc(doc(db, "users", currentUser.uid), {
        points: increment(1)
    });

    currentProfile.points = (currentProfile.points || 0) + 1;

    showToast("Your story has been shared.");

    closeCreateModal();

    await Promise.all([
        loadStories(),
        loadLeaderboard()
    ]);
}


/* ============================================================
   CREATE GROUP
============================================================ */

async function createGroup() {
    const name = $("groupName").value.trim();
    const description = $("groupDescription").value.trim();
    const category = $("groupCategory").value;

    if (name.length < 3) {
        throw new Error("Group name must contain at least 3 characters.");
    }

    if (!description) {
        throw new Error("Please provide a group description.");
    }

    if (!category) {
        throw new Error("Please select a group category.");
    }

    await addDoc(collection(db, "groups"), {
        name,
        description,
        category,
        ownerId: currentUser.uid,
        ownerUsername: currentProfile.username,
        members: [currentUser.uid],
        memberCount: 1,
        createdAt: serverTimestamp()
    });

    await updateDoc(doc(db, "users", currentUser.uid), {
        points: increment(3)
    });

    currentProfile.points = (currentProfile.points || 0) + 3;

    showToast("Your group has been created.");

    closeCreateModal();

    await Promise.all([
        loadGroups(),
        loadLeaderboard()
    ]);
}


/* ============================================================
   CREATE FORM SUBMISSION
============================================================ */

$("createForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();

    const submitButton = $("submitCreate");
    const errorElement = $("createError");

    hide(errorElement);

    submitButton.disabled = true;
    submitButton.textContent = "Publishing...";

    try {
        if (currentCreateType === "post") {
            await createPost();
        }

        if (currentCreateType === "story") {
            await createStory();
        }

        if (currentCreateType === "group") {
            await createGroup();
        }

    } catch (error) {
        console.error("Publishing error:", error);

        errorElement.textContent =
            error.message || "Something went wrong. Please try again.";

        show(errorElement);

    } finally {
        submitButton.disabled = false;

        submitButton.innerHTML =
            '<i class="fa-solid fa-paper-plane"></i> Publish';
    }
});


/* ============================================================
   EDIT PROFILE
============================================================ */

$("editProfileBtn")?.addEventListener("click", () => {
    if (!currentProfile) return;

    $("editDisplayName").value = currentProfile.displayName || "";
    $("editAvatar").value = currentProfile.avatar || "";
    $("editBio").value = currentProfile.bio || "";

    hide($("editProfileError"));

    show($("editProfileModal"));
});

$("closeEditProfile")?.addEventListener("click", () => {
    hide($("editProfileModal"));
});


$("editProfileForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();

    const displayName = $("editDisplayName").value.trim();
    const avatar = $("editAvatar").value.trim();
    const bio = $("editBio").value.trim();

    const errorElement = $("editProfileError");

    hide(errorElement);

    if (displayName.length < 2) {
        errorElement.textContent =
            "Display name must contain at least 2 characters.";

        show(errorElement);
        return;
    }

    if (avatar && !safeImageUrl(avatar).startsWith("http")) {
        errorElement.textContent = "Please enter a valid image URL.";
        show(errorElement);
        return;
    }

    try {
        await updateDoc(doc(db, "users", currentUser.uid), {
            displayName,
            avatar,
            bio
        });

        currentProfile = {
            ...currentProfile,
            displayName,
            avatar,
            bio
        };

        updateProfileInterface();

        hide($("editProfileModal"));

        showToast("Your profile has been updated.");

    } catch (error) {
        console.error("Profile update error:", error);

        errorElement.textContent =
            "Could not update your profile. Please try again.";

        show(errorElement);
    }
});


/* ============================================================
   NAVIGATION
============================================================ */

function navigateTo(page) {
    currentPage = page;

    const main = $("mainContent");
    const groupsPage = $("groupsPage");
    const leaderboardPage = $("leaderboardPage");
    const profilePage = $("profilePage");

    hide(main);
    hide(groupsPage);
    hide(leaderboardPage);
    hide(profilePage);

    if (page === "home") {
        show(main);
    }

    if (page === "groups") {
        show(groupsPage);
        renderGroups();
    }

    if (page === "leaderboard") {
        show(leaderboardPage);
        renderLeaderboard();
    }

    if (page === "profile") {
        show(profilePage);
        updateProfileInterface();
        loadProfilePosts();
    }

    document.querySelectorAll(".nav-item").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.page === page
        );
    });

    window.scrollTo({
        top: 0,
        behavior: "smooth"
    });
}


/* ============================================================
   NAVIGATION EVENT DELEGATION
============================================================ */

document.addEventListener("click", (event) => {

    const button = event.target.closest("[data-page]");

    if (!button) return;

    const page = button.dataset.page;

    if (["home", "groups", "leaderboard", "profile"].includes(page)) {
        navigateTo(page);
    }
});


/* ============================================================
   FEED FILTERS
============================================================ */

document.querySelectorAll("[data-filter]").forEach(button => {

    button.addEventListener("click", () => {

        currentFilter = button.dataset.filter;

        document.querySelectorAll("[data-filter]").forEach(item => {
            item.classList.toggle("active", item === button);
        });

        renderPosts();
    });
});


/* ============================================================
   FILTER TOGGLE
============================================================ */

$("filterToggle")?.addEventListener("click", () => {
    const filters = $("feedFilters");

    filters.hidden = !filters.hidden;
});


/* ============================================================
   SEARCH
============================================================ */

$("searchToggle")?.addEventListener("click", () => {
    const panel = $("searchPanel");

    show(panel);
    $("accountMenu").hidden = true;

    $("communitySearch")?.focus();
});

$("closeSearch")?.addEventListener("click", () => {
    hide($("searchPanel"));

    $("communitySearch").value = "";

    searchTerm = "";

    renderPosts();
});

$("communitySearch")?.addEventListener("input", (event) => {
    searchTerm = event.target.value.trim();

    renderPosts();
});


/* ============================================================
   ACCOUNT MENU
============================================================ */

$("accountToggle")?.addEventListener("click", () => {
    const menu = $("accountMenu");

    menu.hidden = !menu.hidden;

    hide($("searchPanel"));
});

$("profileMenuBtn")?.addEventListener("click", () => {
    hide($("accountMenu"));
    navigateTo("profile");
});

$("settingsBtn")?.addEventListener("click", () => {
    hide($("accountMenu"));

    showToast("Account settings are coming soon.");
});


/* ============================================================
   VIEW STORIES BUTTON
============================================================ */

$("viewStories")?.addEventListener("click", () => {
    $("storiesContainer")?.scrollIntoView({
        behavior: "smooth",
        block: "center"
    });
});


/* ============================================================
   LOAD MORE POSTS
============================================================ */

$("loadMorePosts")?.addEventListener("click", () => {
    showToast("You are viewing the latest available posts.");
});


/* ============================================================
   SIGN OUT
============================================================ */

$("logoutBtn")?.addEventListener("click", async () => {

    const confirmed = confirm("Are you sure you want to sign out?");

    if (!confirmed) return;

    try {
        await signOut(auth);

        currentUser = null;
        currentProfile = null;
        communityInitialized = false;

        showToast("You have signed out.");

        window.location.href = "./index.html";

    } catch (error) {
        console.error("Sign-out error:", error);
        showToast("Could not sign out. Please try again.", "error");
    }
});


/* ============================================================
   CLOSE MODALS WHEN CLICKING OUTSIDE
============================================================ */

["createModal", "editProfileModal"].forEach(id => {

    $(id)?.addEventListener("click", (event) => {

        if (event.target.id === id) {
            hide($(id));
        }
    });
});


/* ============================================================
   ESCAPE KEY
============================================================ */

document.addEventListener("keydown", (event) => {

    if (event.key !== "Escape") return;

    hide($("searchPanel"));
    hide($("accountMenu"));

    if (!$("usernameModal").hidden) return;

    hide($("createModal"));
    hide($("editProfileModal"));
});


/* ============================================================
   INITIAL PAGE STATE
============================================================ */

hide($("communityApp"));
hide($("authRequired"));
show($("communityAccessLoader"));

console.log("IQRANIX Community JavaScript loaded successfully.");

