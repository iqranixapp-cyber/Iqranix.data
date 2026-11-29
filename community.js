
// ============================================================
// IQRANIX COMMUNITY — MAIN JAVASCRIPT
// Firebase JS SDK 12.17.1
//
// Features:
// - Firebase authentication state
// - Username registration and uniqueness
// - Community posts and images
// - Likes and comments
// - Moments / Stories
// - Community groups
// - Leaderboard
// - User profiles and profile editing
// - Search, filters, navigation and logout
//
// Requires firebase-config.js to export: auth, db
// ============================================================

import { auth, db } from "./firebase-config.js";

import {
    onAuthStateChanged,
    signOut
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    collection,
    doc,
    getDoc,
    getDocs,
    addDoc,
    setDoc,
    updateDoc,
    deleteDoc,
    query,
    orderBy,
    limit,
    where,
    onSnapshot,
    serverTimestamp,
    increment,
    runTransaction,
    arrayUnion,
    arrayRemove
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


// ============================================================
// 1. ELEMENT HELPERS
// ============================================================

const $ = id => document.getElementById(id);

const $$ = selector => [...document.querySelectorAll(selector)];

const show = element => {
    if (element) element.hidden = false;
};

const hide = element => {
    if (element) element.hidden = true;
};

const setText = (id, value) => {
    const element = $(id);
    if (element) element.textContent = value ?? "";
};

const setValue = (id, value) => {
    const element = $(id);
    if (element) element.value = value ?? "";
};

const escapeHTML = value => {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[character]);
};

const safeImageURL = value => {
    if (!value) return "";

    try {
        const url = new URL(value);
        return ["https:", "http:"].includes(url.protocol)
            ? url.href
            : "";
    } catch {
        return "";
    }
};

const avatarHTML = (url, name, className = "") => {
    const safeURL = safeImageURL(url);
    const initial = escapeHTML(
        (name || "I").trim().charAt(0).toUpperCase()
    );

    if (safeURL) {
        return `
            <img
                class="${className}"
                src="${escapeHTML(safeURL)}"
                alt="${escapeHTML(name || "User")}"
                loading="lazy"
                onerror="this.style.display='none'"
            >
        `;
    }

    return `
        <div class="${className} avatar-fallback">
            ${initial}
        </div>
    `;
};


// ============================================================
// 2. APPLICATION STATE
// ============================================================

let currentUser = null;
let currentProfile = null;

let postsCache = [];
let storiesCache = [];
let groupsCache = [];

let unsubscribePosts = null;
let unsubscribeStories = null;
let unsubscribeGroups = null;

let activeFilter = "all";
let activePage = "home";
let activeCreateType = "post";

let searchTerm = "";

const POSTS_PER_LOAD = 15;


// ============================================================
// 3. TOAST NOTIFICATIONS
// ============================================================

function toast(message, duration = 3000) {
    const toastElement = $("communityToast");
    const messageElement = $("toastMessage");

    if (!toastElement || !messageElement) {
        console.log(message);
        return;
    }

    messageElement.textContent = message;
    toastElement.classList.add("show");

    clearTimeout(toast.timeout);

    toast.timeout = setTimeout(() => {
        toastElement.classList.remove("show");
    }, duration);
}


// ============================================================
// 4. LOADING AND PAGE VISIBILITY
// ============================================================

function showCommunityLoader() {
    show($("communityAccessLoader"));
    hide($("authRequired"));
    hide($("communityApp"));
}

function showCommunityApp() {
    hide($("communityAccessLoader"));
    hide($("authRequired"));
    show($("communityApp"));
}

function showAuthenticationRequired() {
    hide($("communityAccessLoader"));
    hide($("communityApp"));
    show($("authRequired"));
}

function hideCommunityPages() {
    [
        "mainContent",
        "groupsPage",
        "leaderboardPage",
        "profilePage"
    ].forEach(id => hide($(id)));
}

function showUsernameSetup() {
    hideCommunityPages();
    show($("usernameModal"));
}


// ============================================================
// 5. USER PROFILE
// ============================================================

async function loadUserProfile(user) {
    const userRef = doc(db, "users", user.uid);
    const userSnap = await getDoc(userRef);

    if (userSnap.exists()) {
        currentProfile = userSnap.data();
    } else {
        currentProfile = {
            uid: user.uid,
            email: user.email || "",
            displayName: user.displayName || "IQRANIX Member",
            username: "",
            avatar: user.photoURL || "",
            bio: "",
            followers: [],
            following: [],
            points: 0,
            postCount: 0,
            createdAt: serverTimestamp()
        };

        await setDoc(userRef, currentProfile);
    }

    return currentProfile;
}


function updateProfileInterface() {
    if (!currentUser || !currentProfile) return;

    const displayName =
        currentProfile.displayName ||
        currentUser.displayName ||
        "IQRANIX Member";

    const username = currentProfile.username || "";

    const avatar =
        currentProfile.avatar ||
        currentUser.photoURL ||
        "";

    const bio = currentProfile.bio || "";

    const followers = Array.isArray(currentProfile.followers)
        ? currentProfile.followers.length
        : 0;

    const following = Array.isArray(currentProfile.following)
        ? currentProfile.following.length
        : 0;

    setText("welcomeName", displayName);
    setText("menuName", displayName);
    setText("menuUsername", username ? `@${username}` : "");
    setText("profileDisplayName", displayName);
    setText("profileHandle", username ? `@${username}` : "");
    setText("profileBio", bio);

    setText("profileFollowersCount", followers);
    setText("profileFollowingCount", following);
    setText("profilePostsCount", currentProfile.postCount || 0);

    const avatarIDs = [
        "headerAvatar",
        "menuAvatar",
        "composerAvatar",
        "profileAvatar"
    ];

    avatarIDs.forEach(id => {
        const element = $(id);
        if (!element) return;

        if (element.tagName === "IMG") {
            element.src = safeImageURL(avatar) || "";
            element.alt = displayName;
        } else {
            element.innerHTML = avatarHTML(
                avatar,
                displayName
            );
        }
    });

    // Populate the profile editing form.
    setValue("editDisplayName", displayName);
    setValue("editAvatar", avatar);
    setValue("editBio", bio);
}


// ============================================================
// 6. USERNAME REGISTRATION
// ============================================================

function normalizeUsername(value) {
    return String(value || "")
        .trim()
        .toLowerCase()
        .replace(/^@/, "");
}

function validUsername(username) {
    return /^[a-z0-9_]{3,20}$/.test(username);
}


async function registerUsername(event) {
    event.preventDefault();

    if (!currentUser) {
        toast("Please sign in first.");
        return;
    }

    const usernameInput = $("newUsername");
    const errorElement = $("usernameError");
    const saveButton = $("saveUsernameBtn");

    const username = normalizeUsername(
        usernameInput?.value
    );

    if (errorElement) errorElement.textContent = "";

    if (!validUsername(username)) {
        if (errorElement) {
            errorElement.textContent =
                "Use 3–20 characters: letters, numbers or underscores.";
        }
        return;
    }

    if (saveButton) {
        saveButton.disabled = true;
        saveButton.textContent = "Creating account...";
    }

    try {
        const userRef = doc(db, "users", currentUser.uid);
        const usernameRef = doc(db, "usernames", username);

        await runTransaction(db, async transaction => {
            const usernameSnap = await transaction.get(usernameRef);

            if (usernameSnap.exists()) {
                throw new Error("USERNAME_TAKEN");
            }

            const userSnap = await transaction.get(userRef);

            if (
                userSnap.exists() &&
                userSnap.data().username
            ) {
                throw new Error("USERNAME_EXISTS");
            }

            transaction.set(usernameRef, {
                uid: currentUser.uid,
                username,
                createdAt: serverTimestamp()
            });

            transaction.set(userRef, {
                uid: currentUser.uid,
                email: currentUser.email || "",
                displayName:
                    currentUser.displayName ||
                    "IQRANIX Member",
                username,
                avatar: currentUser.photoURL || "",
                bio: "",
                followers: [],
                following: [],
                points: 0,
                postCount: 0,
                createdAt: serverTimestamp()
            }, { merge: true });
        });

        currentProfile = await loadUserProfile(currentUser);

        hide($("usernameModal"));
        await initializeCommunity();

        toast("Welcome to IQRANIX!");

    } catch (error) {
        console.error("Username registration error:", error);

        if (error.message === "USERNAME_TAKEN") {
            if (errorElement) {
                errorElement.textContent =
                    "That username is already taken. Try another one.";
            }
        } else if (error.message === "USERNAME_EXISTS") {
            currentProfile = await loadUserProfile(currentUser);
            hide($("usernameModal"));
            await initializeCommunity();
        } else {
            if (errorElement) {
                errorElement.textContent =
                    "Unable to create your username. Please try again.";
            }
        }

    } finally {
        if (saveButton) {
            saveButton.disabled = false;
            saveButton.textContent = "Continue";
        }
    }
}


// ============================================================
// 7. AUTHENTICATION STATE
// ============================================================

onAuthStateChanged(auth, async user => {
    showCommunityLoader();

    if (!user) {
        currentUser = null;
        currentProfile = null;

        stopLiveListeners();

        showAuthenticationRequired();
        return;
    }

    currentUser = user;

    try {
        currentProfile = await loadUserProfile(user);

        if (!currentProfile.username) {
            showCommunityApp();
            showUsernameSetup();
            return;
        }

        showCommunityApp();
        hide($("usernameModal"));

        await initializeCommunity();

    } catch (error) {
        console.error("Authentication initialization error:", error);
        toast("Unable to load your community account.");
        showAuthenticationRequired();
    }
});


// ============================================================
// 8. INITIALIZE COMMUNITY
// ============================================================

async function initializeCommunity() {
    if (!currentUser || !currentProfile?.username) return;

    updateProfileInterface();

    hide($("usernameModal"));

    showCommunityApp();

    navigateTo("home");

    startPostsListener();
    startStoriesListener();
    startGroupsListener();

    await Promise.allSettled([
        loadLeaderboard(),
        loadProfilePosts()
    ]);
}


// ============================================================
// 9. LIVE POSTS
// ============================================================

function startPostsListener() {
    if (unsubscribePosts) unsubscribePosts();

    const postsQuery = query(
        collection(db, "posts"),
        orderBy("createdAt", "desc"),
        limit(100)
    );

    unsubscribePosts = onSnapshot(
        postsQuery,
        snapshot => {
            postsCache = snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }));

            renderPosts();
        },
        error => {
            console.error("Posts listener error:", error);
            toast("Unable to load community posts.");
        }
    );
}


function renderPosts() {
    const container = $("feedContainer");
    if (!container) return;

    let filteredPosts = [...postsCache];

    if (activeFilter === "following") {
        const following = currentProfile?.following || [];

        filteredPosts = filteredPosts.filter(post =>
            following.includes(post.authorId) ||
            post.authorId === currentUser?.uid
        );
    }

    if (activeFilter === "popular") {
        filteredPosts.sort((a, b) =>
            (b.likes?.length || 0) -
            (a.likes?.length || 0)
        );
    }

    if (searchTerm) {
        filteredPosts = filteredPosts.filter(post => {
            const content = post.content || "";
            const author = post.authorName || "";
            const username = post.authorUsername || "";

            const searchable =
                `${content} ${author} ${username}`.toLowerCase();

            return searchable.includes(searchTerm);
        });
    }

    if (filteredPosts.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-state-icon">✦</div>
                <h3>No posts found</h3>
                <p>Be the first to share something with the community.</p>
            </div>
        `;
        return;
    }

    container.innerHTML = filteredPosts
        .map(post => renderPostCard(post))
        .join("");
}


function renderPostCard(post) {
    const authorName = post.authorName || "IQRANIX Member";
    const username = post.authorUsername || "member";
    const avatar = post.authorAvatar || "";

    const likes = Array.isArray(post.likes)
        ? post.likes
        : [];

    const isLiked = likes.includes(currentUser?.uid);

    const image = safeImageURL(post.imageUrl);

    const timestamp = formatDate(post.createdAt);

    const isOwner = post.authorId === currentUser?.uid;

    return `
        <article class="post-card" data-post-id="${escapeHTML(post.id)}">

            <div class="post-header">

                <div class="post-avatar">
                    ${avatarHTML(avatar, authorName)}
                </div>

                <div class="post-author-info">
                    <strong>${escapeHTML(authorName)}</strong>
                    <span>@${escapeHTML(username)} · ${timestamp}</span>
                </div>

                ${
                    isOwner
                    ? `
                        <button
                            class="post-more"
                            type="button"
                            data-delete-post="${escapeHTML(post.id)}"
                            aria-label="Delete post"
                        >•••</button>
                    `
                    : ""
                }

            </div>

            ${
                post.content
                ? `
                    <div class="post-content">
                        ${escapeHTML(post.content).replace(/\n/g, "<br>")}
                    </div>
                `
                : ""
            }

            ${
                image
                ? `
                    <div class="post-image">
                        <img
                            src="${escapeHTML(image)}"
                            alt="Community post"
                            loading="lazy"
                        >
                    </div>
                `
                : ""
            }

            <div class="post-stats">
                <span>${likes.length} likes</span>
                <span>${post.commentCount || 0} comments</span>
            </div>

            <div class="post-actions">

                <button
                    class="post-action ${isLiked ? "liked" : ""}"
                    type="button"
                    data-like-post="${escapeHTML(post.id)}"
                >
                    ${isLiked ? "♥ Liked" : "♡ Like"}
                </button>

                <button
                    class="post-action"
                    type="button"
                    data-comment-post="${escapeHTML(post.id)}"
                >
                    ◯ Comment
                </button>

                <button
                    class="post-action"
                    type="button"
                    data-share-post="${escapeHTML(post.id)}"
                >
                    ↗ Share
                </button>

            </div>

        </article>
    `;
}


// ============================================================
// 10. CREATE A POST
// ============================================================

async function createPost() {
    const content = $("postContent")?.value.trim() || "";
    const imageFile = $("postImage")?.files?.[0];

    if (!content && !imageFile) {
        toast("Write something or select an image first.");
        return;
    }

    let imageUrl = "";

    if (imageFile) {
        if (!imageFile.type.startsWith("image/")) {
            toast("Please select a valid image.");
            return;
        }

        if (imageFile.size > 5 * 1024 * 1024) {
            toast("Images must be smaller than 5 MB.");
            return;
        }

        toast("Image uploads need a configured Firebase Storage upload.");
        return;
    }

    const submitButton = $("submitCreate");

    try {
        if (submitButton) submitButton.disabled = true;

        await addDoc(collection(db, "posts"), {
            authorId: currentUser.uid,
            authorName: currentProfile.displayName || "IQRANIX Member",
            authorUsername: currentProfile.username,
            authorAvatar: currentProfile.avatar || "",
            content,
            imageUrl,
            likes: [],
            commentCount: 0,
            createdAt: serverTimestamp()
        });

        await updateDoc(
            doc(db, "users", currentUser.uid),
            {
                postCount: increment(1),
                points: increment(5)
            }
        );

        currentProfile.postCount =
            (currentProfile.postCount || 0) + 1;

        currentProfile.points =
            (currentProfile.points || 0) + 5;

        updateProfileInterface();

        $("createForm")?.reset();

        closeCreateModal();

        toast("Your post has been published!");

    } catch (error) {
        console.error("Post creation error:", error);
        setText("createError", "Unable to publish your post. Please try again.");

    } finally {
        if (submitButton) submitButton.disabled = false;
    }
}


// ============================================================
// 11. LIKE AND UNLIKE POSTS
// ============================================================

async function toggleLike(postId) {
    if (!currentUser) return;

    const postRef = doc(db, "posts", postId);

    try {
        await runTransaction(db, async transaction => {
            const snapshot = await transaction.get(postRef);

            if (!snapshot.exists()) {
                throw new Error("Post not found.");
            }

            const likes = snapshot.data().likes || [];
            const alreadyLiked = likes.includes(currentUser.uid);

            transaction.update(postRef, {
                likes: alreadyLiked
                    ? arrayRemove(currentUser.uid)
                    : arrayUnion(currentUser.uid)
            });
        });

    } catch (error) {
        console.error("Like error:", error);
        toast("Unable to update your like.");
    }
}


// ============================================================
// 12. COMMENTS
// ============================================================

async function addComment(postId) {
    const comment = prompt("Write your comment:");

    if (!comment || !comment.trim()) return;

    const cleanComment = comment.trim();

    if (cleanComment.length > 1000) {
        toast("Your comment is too long.");
        return;
    }

    try {
        await addDoc(
            collection(db, "posts", postId, "comments"),
            {
                authorId: currentUser.uid,
                authorName: currentProfile.displayName || "IQRANIX Member",
                authorUsername: currentProfile.username,
                authorAvatar: currentProfile.avatar || "",
                content: cleanComment,
                createdAt: serverTimestamp()
            }
        );

        await updateDoc(doc(db, "posts", postId), {
            commentCount: increment(1)
        });

        toast("Comment added.");

    } catch (error) {
        console.error("Comment error:", error);
        toast("Unable to add your comment.");
    }
}


// ============================================================
// 13. DELETE POSTS
// ============================================================

async function deletePost(postId) {
    const post = postsCache.find(item => item.id === postId);

    if (!post || post.authorId !== currentUser.uid) {
        toast("You cannot delete this post.");
        return;
    }

    if (!confirm("Delete this post?")) return;

    try {
        await deleteDoc(doc(db, "posts", postId));

        await updateDoc(doc(db, "users", currentUser.uid), {
            postCount: increment(-1)
        });

        currentProfile.postCount = Math.max(
            0,
            (currentProfile.postCount || 0) - 1
        );

        updateProfileInterface();

        toast("Post deleted.");

    } catch (error) {
        console.error("Delete post error:", error);
        toast("Unable to delete this post.");
    }
}


// ============================================================
// 14. STORIES / MOMENTS
// ============================================================

function startStoriesListener() {
    if (unsubscribeStories) unsubscribeStories();

    const storiesQuery = query(
        collection(db, "stories"),
        orderBy("createdAt", "desc"),
        limit(50)
    );

    unsubscribeStories = onSnapshot(
        storiesQuery,
        snapshot => {
            const now = Date.now();

            storiesCache = snapshot.docs
                .map(item => ({
                    id: item.id,
                    ...item.data()
                }))
                .filter(story => {
                    const expiresAt = story.expiresAt?.toDate
                        ? story.expiresAt.toDate().getTime()
                        : 0;

                    return !expiresAt || expiresAt > now;
                });

            renderStories();
        },
        error => {
            console.error("Stories listener error:", error);
        }
    );
}


function renderStories() {
    const container = $("storiesContainer");
    if (!container) return;

    const ownStory = storiesCache.find(
        story => story.ownerId === currentUser?.uid
    );

    const otherStories = storiesCache.filter(
        story => story.ownerId !== currentUser?.uid
    );

    container.innerHTML = `
        <button class="story-item story-add" type="button" data-open-story-create>
            <div class="story-avatar">
                ${avatarHTML(
                    currentProfile?.avatar,
                    currentProfile?.displayName
                )}
                <span>+</span>
            </div>
            <span>Your moment</span>
        </button>

        ${
            ownStory
            ? `
                <button
                    class="story-item own-story"
                    type="button"
                    data-view-story="${escapeHTML(ownStory.id)}"
                >
                    <div class="story-avatar">
                        ${avatarHTML(ownStory.ownerAvatar, ownStory.ownerName)}
                    </div>
                    <span>Your story</span>
                </button>
            `
            : ""
        }

        ${
            otherStories.map(story => `
                <button
                    class="story-item"
                    type="button"
                    data-view-story="${escapeHTML(story.id)}"
                >
                    <div class="story-avatar">
                        ${avatarHTML(story.ownerAvatar, story.ownerName)}
                    </div>
                    <span>${escapeHTML(story.ownerName || "Member")}</span>
                </button>
            `).join("")
        }
    `;
}


async function createStory() {
    const text = $("storyText")?.value.trim() || "";
    const imageFile = $("storyImage")?.files?.[0];

    if (!text && !imageFile) {
        toast("Add text or an image to your moment.");
        return;
    }

    if (imageFile) {
        toast("Image uploads need a configured Firebase Storage upload.");
        return;
    }

    try {
        await addDoc(collection(db, "stories"), {
            ownerId: currentUser.uid,
            ownerName: currentProfile.displayName || "IQRANIX Member",
            ownerUsername: currentProfile.username,
            ownerAvatar: currentProfile.avatar || "",
            text,
            imageUrl: "",
            createdAt: serverTimestamp(),
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000)
        });

        await updateDoc(doc(db, "users", currentUser.uid), {
            points: increment(2)
        });

        currentProfile.points =
            (currentProfile.points || 0) + 2;

        $("createForm")?.reset();
        closeCreateModal();

        toast("Your moment has been shared!");

    } catch (error) {
        console.error("Story creation error:", error);
        setText("createError", "Unable to share your moment.");
    }
}


function viewStory(storyId) {
    const story = storiesCache.find(item => item.id === storyId);
    if (!story) return;

    const image = safeImageURL(story.imageUrl);

    const message = [
        story.ownerName || "IQRANIX Member",
        story.text || "",
        image ? `Image: ${image}` : ""
    ].filter(Boolean).join("\n\n");

    alert(message);
}


// ============================================================
// 15. GROUPS
// ============================================================

function startGroupsListener() {
    if (unsubscribeGroups) unsubscribeGroups();

    const groupsQuery = query(
        collection(db, "groups"),
        orderBy("createdAt", "desc"),
        limit(100)
    );

    unsubscribeGroups = onSnapshot(
        groupsQuery,
        snapshot => {
            groupsCache = snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }));

            renderGroups();
        },
        error => {
            console.error("Groups listener error:", error);
        }
    );
}


function renderGroups() {
    const containers = [
        $("groupsContainer"),
        $("allGroupsContainer")
    ].filter(Boolean);

    if (!containers.length) return;

    const html = groupsCache.length
        ? groupsCache.map(group => {
            const members = Array.isArray(group.members)
                ? group.members
                : [];

            const joined = members.includes(currentUser?.uid);

            return `
                <article class="group-card" data-group-id="${escapeHTML(group.id)}">

                    <div class="group-icon">✦</div>

                    <div class="group-info">
                        <h3>${escapeHTML(group.name || "Community Group")}</h3>
                        <p>${escapeHTML(group.description || "")}</p>

                        <div class="group-meta">
                            ${escapeHTML(group.category || "Community")}
                            · ${members.length} members
                        </div>
                    </div>

                    <button
                        class="group-join-btn"
                        type="button"
                        data-join-group="${escapeHTML(group.id)}"
                    >
                        ${joined ? "Joined" : "Join"}
                    </button>

                </article>
            `;
        }).join("")
        : `
            <div class="empty-state">
                <h3>No groups yet</h3>
                <p>Create a group and bring people together.</p>
            </div>
        `;

    containers.forEach(container => {
        container.innerHTML = html;
    });
}


async function createGroup() {
    const name = $("groupName")?.value.trim() || "";
    const description = $("groupDescription")?.value.trim() || "";
    const category = $("groupCategory")?.value || "General";

    if (name.length < 3) {
        setText("createError", "Group name must contain at least 3 characters.");
        return;
    }

    try {
        await addDoc(collection(db, "groups"), {
            name,
            description,
            category,
            creatorId: currentUser.uid,
            creatorName: currentProfile.displayName,
            members: [currentUser.uid],
            createdAt: serverTimestamp()
        });

        await updateDoc(doc(db, "users", currentUser.uid), {
            points: increment(10)
        });

        currentProfile.points =
            (currentProfile.points || 0) + 10;

        $("createForm")?.reset();
        closeCreateModal();

        toast("Your group has been created!");

    } catch (error) {
        console.error("Group creation error:", error);
        setText("createError", "Unable to create your group.");
    }
}


async function toggleGroupMembership(groupId) {
    const groupRef = doc(db, "groups", groupId);

    try {
        await runTransaction(db, async transaction => {
            const snapshot = await transaction.get(groupRef);

            if (!snapshot.exists()) {
                throw new Error("Group not found.");
            }

            const members = snapshot.data().members || [];
            const alreadyJoined = members.includes(currentUser.uid);

            transaction.update(groupRef, {
                members: alreadyJoined
                    ? arrayRemove(currentUser.uid)
                    : arrayUnion(currentUser.uid)
            });
        });

        toast("Group membership updated.");

    } catch (error) {
        console.error("Group membership error:", error);
        toast("Unable to update group membership.");
    }
}


// ============================================================
// 16. LEADERBOARD
// ============================================================

async function loadLeaderboard() {
    const containers = [
        $("leaderboardContainer"),
        $("fullLeaderboardContainer")
    ].filter(Boolean);

    if (!containers.length) return;

    try {
        const usersQuery = query(
            collection(db, "users"),
            orderBy("points", "desc"),
            limit(20)
        );

        const snapshot = await getDocs(usersQuery);

        const users = snapshot.docs.map(item => ({
            id: item.id,
            ...item.data()
        }));

        const html = users.length
            ? users.map((user, index) => `
                <div class="leaderboard-item">

                    <span class="leaderboard-rank">
                        ${index + 1}
                    </span>

                    <div class="leaderboard-user">
                        ${avatarHTML(user.avatar, user.displayName)}
                        <div>
                            <strong>${escapeHTML(user.displayName || "Member")}</strong>
                            <span>@${escapeHTML(user.username || "member")}</span>
                        </div>
                    </div>

                    <span class="leaderboard-points">
                        ${Number(user.points || 0)} pts
                    </span>

                </div>
            `).join("")
            : `
                <div class="empty-state">
                    <p>No leaderboard entries yet.</p>
                </div>
            `;

        containers.forEach(container => {
            container.innerHTML = html;
        });

    } catch (error) {
        console.error("Leaderboard error:", error);
    }
}


// ============================================================
// 17. PROFILE POSTS
// ============================================================

async function loadProfilePosts() {
    const container = $("profilePosts");
    if (!container || !currentUser) return;

    try {
        const postsQuery = query(
            collection(db, "posts"),
            where("authorId", "==", currentUser.uid),
            limit(50)
        );

        const snapshot = await getDocs(postsQuery);

        const posts = snapshot.docs
            .map(item => ({
                id: item.id,
                ...item.data()
            }))
            .sort((a, b) => {
                const dateA = a.createdAt?.toDate?.() || new Date(0);
                const dateB = b.createdAt?.toDate?.() || new Date(0);
                return dateB - dateA;
            });

        container.innerHTML = posts.length
            ? posts.map(post => renderPostCard(post)).join("")
            : `
                <div class="empty-state">
                    <h3>Your posts will appear here</h3>
                    <p>Share your first post with the community.</p>
                </div>
            `;

    } catch (error) {
        console.error("Profile posts error:", error);
    }
}


// ============================================================
// 18. EDIT PROFILE
// ============================================================

function openEditProfile() {
    if (!currentProfile) return;

    setValue("editDisplayName", currentProfile.displayName || "");
    setValue("editAvatar", currentProfile.avatar || "");
    setValue("editBio", currentProfile.bio || "");

    setText("editProfileError", "");

    show($("editProfileModal"));
}


function closeEditProfileModal() {
    hide($("editProfileModal"));
}


async function saveProfile(event) {
    event.preventDefault();

    const displayName = $("editDisplayName")?.value.trim() || "";
    const avatar = $("editAvatar")?.value.trim() || "";
    const bio = $("editBio")?.value.trim() || "";

    if (displayName.length < 2) {
        setText("editProfileError", "Please enter a valid display name.");
        return;
    }

    if (displayName.length > 50 || bio.length > 250) {
        setText("editProfileError", "Please shorten your profile information.");
        return;
    }

    if (avatar && !safeImageURL(avatar)) {
        setText("editProfileError", "Please enter a valid image URL.");
        return;
    }

    try {
        await updateDoc(doc(db, "users", currentUser.uid), {
            displayName,
            avatar,
            bio,
            updatedAt: serverTimestamp()
        });

        currentProfile.displayName = displayName;
        currentProfile.avatar = avatar;
        currentProfile.bio = bio;

        updateProfileInterface();

        closeEditProfileModal();

        toast("Your profile has been updated.");

    } catch (error) {
        console.error("Profile update error:", error);
        setText("editProfileError", "Unable to update your profile.");
    }
}


// ============================================================
// 19. NAVIGATION
// ============================================================

function navigateTo(page) {
    const pages = {
        home: "mainContent",
        groups: "groupsPage",
        leaderboard: "leaderboardPage",
        profile: "profilePage"
    };

    if (!pages[page]) return;

    activePage = page;

    Object.values(pages).forEach(id => hide($(id)));

    show($(pages[page]));

    $$(".nav-item").forEach(item => {
        const isActive = item.dataset.page === page;

        item.classList.toggle("active", isActive);

        if (isActive) {
            item.setAttribute("aria-current", "page");
        } else {
            item.removeAttribute("aria-current");
        }
    });

    if (page === "profile") {
        loadProfilePosts();
    }

    if (page === "leaderboard") {
        loadLeaderboard();
    }

    if (page === "groups") {
        renderGroups();
    }

    window.scrollTo({
        top: 0,
        behavior: "smooth"
    });
}


// ============================================================
// 20. CREATE MODAL
// ============================================================

function openCreateModal(type = "post") {
    activeCreateType = type;

    const modal = $("createModal");
    if (!modal) return;

    const title = {
        post: "Create a post",
        story: "Share a moment",
        group: "Create a group"
    };

    setText("modalTitle", title[type] || "Create");

    hide($("createError"));

    ["postFields", "storyFields", "groupFields"].forEach(id => {
        hide($(id));
    });

    const fields = {
        post: "postFields",
        story: "storyFields",
        group: "groupFields"
    };

    show($(fields[type] || "postFields"));
    show(modal);
}


function closeCreateModal() {
    hide($("createModal"));
    setText("createError", "");
}


function setCreateType(type) {
    activeCreateType = type;

    $$("[data-action]").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.action === type
        );
    });

    const title = {
        post: "Create a post",
        story: "Share a moment",
        group: "Create a group"
    };

    setText("modalTitle", title[type] || "Create");

    ["postFields", "storyFields", "groupFields"].forEach(id => {
        hide($(id));
    });

    const fields = {
        post: "postFields",
        story: "storyFields",
        group: "groupFields"
    };

    show($(fields[type] || "postFields"));
}


// ============================================================
// 21. CREATE FORM SUBMISSION
// ============================================================

async function handleCreateSubmit(event) {
    event.preventDefault();

    if (activeCreateType === "post") {
        await createPost();
    } else if (activeCreateType === "story") {
        await createStory();
    } else if (activeCreateType === "group") {
        await createGroup();
    }
}


// ============================================================
// 22. SEARCH
// ============================================================

function toggleSearch() {
    const panel = $("searchPanel");
    if (!panel) return;

    panel.hidden = !panel.hidden;

    if (!panel.hidden) {
        $("communitySearch")?.focus();
    } else {
        searchTerm = "";
        if ($("communitySearch")) {
            $("communitySearch").value = "";
        }
        renderPosts();
    }
}


function handleSearch(value) {
    searchTerm = String(value || "").trim().toLowerCase();
    renderPosts();
}


// ============================================================
// 23. FEED FILTERS
// ============================================================

function setFeedFilter(filter) {
    activeFilter = filter || "all";

    $$("[data-filter]").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.filter === activeFilter
        );
    });

    renderPosts();
}


// ============================================================
// 24. ACCOUNT MENU
// ============================================================

function toggleAccountMenu() {
    const menu = $("accountMenu");
    if (!menu) return;

    menu.hidden = !menu.hidden;
}


function closeAccountMenu() {
    hide($("accountMenu"));
}


// ============================================================
// 25. LOGOUT
// ============================================================

async function logout() {
    try {
        stopLiveListeners();

        await signOut(auth);

        window.location.href = "index.html";

    } catch (error) {
        console.error("Logout error:", error);
        toast("Unable to sign out. Please try again.");
    }
}


// ============================================================
// 26. STOP FIRESTORE LISTENERS
// ============================================================

function stopLiveListeners() {
    if (unsubscribePosts) {
        unsubscribePosts();
        unsubscribePosts = null;
    }

    if (unsubscribeStories) {
        unsubscribeStories();
        unsubscribeStories = null;
    }

    if (unsubscribeGroups) {
        unsubscribeGroups();
        unsubscribeGroups = null;
    }
}


// ============================================================
// 27. DATE FORMATTING
// ============================================================

function formatDate(timestamp) {
    if (!timestamp) return "Just now";

    const date = timestamp.toDate
        ? timestamp.toDate()
        : new Date(timestamp);

    if (Number.isNaN(date.getTime())) return "Just now";

    const difference = Date.now() - date.getTime();

    const minutes = Math.floor(difference / 60000);
    const hours = Math.floor(difference / 3600000);
    const days = Math.floor(difference / 86400000);

    if (minutes < 1) return "Just now";
    if (minutes < 60) return `${minutes}m ago`;
    if (hours < 24) return `${hours}h ago`;
    if (days < 7) return `${days}d ago`;

    return date.toLocaleDateString();
}


// ============================================================
// 28. EVENT LISTENERS
// ============================================================

// Username form
$("usernameForm")?.addEventListener(
    "submit",
    registerUsername
);

// Create form
$("createForm")?.addEventListener(
    "submit",
    handleCreateSubmit
);

// Profile editing
$("editProfileForm")?.addEventListener(
    "submit",
    saveProfile
);

// Open create modal
$("openComposer")?.addEventListener("click", () => {
    openCreateModal("post");
});

// Close create modal
$("closeCreateModal")?.addEventListener(
    "click",
    closeCreateModal
);

// Close edit profile modal
$("closeEditProfile")?.addEventListener(
    "click",
    closeEditProfileModal
);

// Edit profile
$("editProfileBtn")?.addEventListener(
    "click",
    openEditProfile
);

// Account menu
$("accountToggle")?.addEventListener(
    "click",
    toggleAccountMenu
);

// Profile menu button
$("profileMenuBtn")?.addEventListener("click", () => {
    closeAccountMenu();
    navigateTo("profile");
});

// Settings button
$("settingsBtn")?.addEventListener("click", () => {
    closeAccountMenu();
    openEditProfile();
});

// Logout
$("logoutBtn")?.addEventListener("click", logout);

// Search
$("searchToggle")?.addEventListener("click", toggleSearch);

$("closeSearch")?.addEventListener("click", toggleSearch);

$("communitySearch")?.addEventListener("input", event => {
    handleSearch(event.target.value);
});

// Feed filters
$("feedFilters")?.addEventListener("click", event => {
    const button = event.target.closest("[data-filter]");
    if (!button) return;

    setFeedFilter(button.dataset.filter);
});

// Navigation
$$(".nav-item[data-page]").forEach(item => {
    item.addEventListener("click", () => {
        navigateTo(item.dataset.page);
    });
});

// Create type buttons
$$("[data-action]").forEach(button => {
    button.addEventListener("click", () => {
        setCreateType(button.dataset.action);
    });
});

// Story create shortcut
$("viewStories")?.addEventListener("click", () => {
    openCreateModal("story");
});

// Filter toggle
$("filterToggle")?.addEventListener("click", () => {
    const filters = $("feedFilters");
    if (filters) {
        filters.hidden = !filters.hidden;
    }
});

// Load more
$("loadMorePosts")?.addEventListener("click", () => {
    toast("You're viewing the latest community posts.");
});

// Close modals when clicking outside
$("createModal")?.addEventListener("click", event => {
    if (event.target === $("createModal")) {
        closeCreateModal();
    }
});

$("editProfileModal")?.addEventListener("click", event => {
    if (event.target === $("editProfileModal")) {
        closeEditProfileModal();
    }
});

// Close account menu when clicking elsewhere
document.addEventListener("click", event => {
    const menu = $("accountMenu");
    const toggle = $("accountToggle");

    if (
        menu &&
        !menu.hidden &&
        !menu.contains(event.target) &&
        !toggle?.contains(event.target)
    ) {
        closeAccountMenu();
    }
});


// ============================================================
// 29. DYNAMIC FEED AND STORY EVENTS
// ============================================================

document.addEventListener("click", async event => {

    // Like post
    const likeButton = event.target.closest("[data-like-post]");

    if (likeButton) {
        await toggleLike(likeButton.dataset.likePost);
        return;
    }

    // Comment on post
    const commentButton = event.target.closest("[data-comment-post]");

    if (commentButton) {
        await addComment(commentButton.dataset.commentPost);
        return;
    }

    // Delete post
    const deleteButton = event.target.closest("[data-delete-post]");

    if (deleteButton) {
        await deletePost(deleteButton.dataset.deletePost);
        return;
    }

    // Share post
    const shareButton = event.target.closest("[data-share-post]");

    if (shareButton) {
        const postId = shareButton.dataset.sharePost;
        const shareURL = `${window.location.origin}${window.location.pathname}#post-${postId}`;

        try {
            if (navigator.share) {
                await navigator.share({
                    title: "IQRANIX Community",
                    text: "Check out this community post.",
                    url: shareURL
                });
            } else if (navigator.clipboard) {
                await navigator.clipboard.writeText(shareURL);
                toast("Post link copied.");
            } else {
                toast("Sharing is unavailable on this device.");
            }
        } catch (error) {
            if (error.name !== "AbortError") {
                console.error("Share error:", error);
            }
        }

        return;
    }

    // Join or leave group
    const joinButton = event.target.closest("[data-join-group]");

    if (joinButton) {
        await toggleGroupMembership(joinButton.dataset.joinGroup);
        return;
    }

    // View story
    const storyButton = event.target.closest("[data-view-story]");

    if (storyButton) {
        viewStory(storyButton.dataset.viewStory);
        return;
    }

    // Create story shortcut
    const createStoryButton = event.target.closest("[data-open-story-create]");

    if (createStoryButton) {
        openCreateModal("story");
    }
});


// ============================================================
// 30. INITIAL PAGE STATE
// ============================================================

showCommunityLoader();

console.log("IQRANIX Community JavaScript loaded successfully.");
