
// ============================================================
// IQRANIX COMMUNITY
// Complete Community JavaScript
// Firebase JS SDK 12.17.1
// ============================================================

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
    collection,
    addDoc,
    query,
    orderBy,
    limit,
    getDocs,
    onSnapshot,
    serverTimestamp,
    increment,
    where,
    arrayUnion,
    arrayRemove,
    runTransaction,
    deleteDoc
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

// ============================================================
// ELEMENT HELPERS
// ============================================================

const $ = id => document.getElementById(id);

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

const safeImageURL = value => {
    if (!value) return "";

    try {
        const url = new URL(value);
        return ["https:", "http:"].includes(url.protocol) ? url.href : "";
    } catch {
        return "";
    }
};

const escapeHTML = value => {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
};

const formatDate = timestamp => {
    if (!timestamp) return "Just now";

    const date = timestamp.toDate
        ? timestamp.toDate()
        : new Date(timestamp);

    return date.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric"
    });
};

const avatarHTML = (url, name = "User", className = "") => {
    const safeURL = safeImageURL(url);
    const initial = escapeHTML((name || "U").charAt(0).toUpperCase());

    return safeURL
        ? `<img class="${className}" src="${escapeHTML(safeURL)}" alt="${escapeHTML(name)}" loading="lazy">`
        : `<div class="${className} avatar-fallback">${initial}</div>`;
};

const showToast = message => {
    const toast = $("communityToast");

    if (!toast) {
        console.info(message);
        return;
    }

    setText("toastMessage", message);
    toast.classList.add("show");

    clearTimeout(showToast.timer);

    showToast.timer = setTimeout(() => {
        toast.classList.remove("show");
    }, 3000);
};

const setButtonLoading = (button, loading, originalText = "Save") => {
    if (!button) return;

    button.disabled = loading;
    button.textContent = loading ? "Please wait..." : originalText;
};

// ============================================================
// APPLICATION STATE
// ============================================================

let currentUser = null;
let currentProfile = null;
let currentUsername = "";
let currentDisplayName = "";

let postsCache = [];
let storiesCache = [];
let groupsCache = [];

let unsubscribePosts = null;
let unsubscribeStories = null;
let unsubscribeGroups = null;

let activeFilter = "all";
let activePage = "home";
let searchTerm = "";

// ============================================================
// AUTHENTICATION
// ============================================================

hide($("communityApp"));
hide($("authRequired"));
show($("communityAccessLoader"));

onAuthStateChanged(auth, async user => {
    if (!user) {
        currentUser = null;

        hide($("communityAccessLoader"));
        hide($("communityApp"));
        show($("authRequired"));

        stopCommunityListeners();
        return;
    }

    currentUser = user;

    hide($("authRequired"));
    show($("communityAccessLoader"));

    try {
        await loadCurrentProfile();

        hide($("communityAccessLoader"));
        show($("communityApp"));

        if (!currentUsername) {
            openUsernameModal();
            return;
        }

        await initializeCommunity();

    } catch (error) {
        console.error("Community initialization error:", error);
        showToast("Unable to load your community profile.");
        hide($("communityAccessLoader"));
    }
});

// ============================================================
// USER PROFILE
// ============================================================

async function loadCurrentProfile() {
    const userRef = doc(db, "users", currentUser.uid);
    const userSnapshot = await getDoc(userRef);

    if (!userSnapshot.exists()) {
        currentProfile = {
            uid: currentUser.uid,
            email: currentUser.email || "",
            displayName: currentUser.displayName || "IQRANIX Member",
            avatar: currentUser.photoURL || "",
            username: "",
            bio: "",
            followers: [],
            following: [],
            points: 0,
            createdAt: serverTimestamp()
        };

        await setDoc(userRef, currentProfile);

    } else {
        currentProfile = userSnapshot.data();

        // Keep profile identity synchronized with Firebase Auth.
        const updates = {};

        if (!currentProfile.email && currentUser.email) {
            updates.email = currentUser.email;
        }

        if (!currentProfile.avatar && currentUser.photoURL) {
            updates.avatar = currentUser.photoURL;
        }

        if (!currentProfile.displayName && currentUser.displayName) {
            updates.displayName = currentUser.displayName;
        }

        if (Object.keys(updates).length) {
            await updateDoc(userRef, updates);
            currentProfile = { ...currentProfile, ...updates };
        }
    }

    currentUsername = currentProfile.username || "";
    currentDisplayName =
        currentProfile.displayName ||
        currentUser.displayName ||
        "IQRANIX Member";

    updateProfileInterface();
}

function updateProfileInterface() {
    if (!currentProfile) return;

    const username = currentProfile.username || "";
    const displayName = currentProfile.displayName || "IQRANIX Member";
    const avatar = currentProfile.avatar || currentUser?.photoURL || "";

    setText("welcomeName", displayName);
    setText("menuName", displayName);
    setText("menuUsername", username ? `@${username}` : "");

    setText("profileDisplayName", displayName);
    setText("profileHandle", username ? `@${username}` : "@newmember");
    setText("profileBio", currentProfile.bio || "Welcome to my IQRANIX profile.");

    setText(
        "profileFollowersCount",
        (currentProfile.followers || []).length
    );

    setText(
        "profileFollowingCount",
        (currentProfile.following || []).length
    );

    const avatarElements = [
        "headerAvatar",
        "menuAvatar",
        "composerAvatar",
        "profileAvatar"
    ];

    avatarElements.forEach(id => {
        const element = $(id);
        if (element && avatar) element.src = safeImageURL(avatar);
    });

    if ($("editDisplayName")) {
        $("editDisplayName").value = displayName;
    }

    if ($("editAvatar")) {
        $("editAvatar").value = avatar;
    }

    if ($("editBio")) {
        $("editBio").value = currentProfile.bio || "";
    }
}

// ============================================================
// USERNAME ONBOARDING
// ============================================================

function openUsernameModal() {
    show($("usernameModal"));

    hide($("mainContent"));
    hide($("groupsPage"));
    hide($("leaderboardPage"));
    hide($("profilePage"));
}

function closeUsernameModal() {
    hide($("usernameModal"));
}

$("usernameForm")?.addEventListener("submit", async event => {
    event.preventDefault();

    const input = $("newUsername");
    const error = $("usernameError");
    const button = $("saveUsernameBtn");

    if (!input || !currentUser) return;

    const username = input.value
        .trim()
        .toLowerCase()
        .replace(/^@/, "");

    if (error) error.textContent = "";

    if (!/^[a-z0-9_]{3,20}$/.test(username)) {
        if (error) {
            error.textContent =
                "Use 3–20 characters: letters, numbers or underscores.";
        }
        return;
    }

    setButtonLoading(button, true, "Create username");

    try {
        await runTransaction(db, async transaction => {
            const usernameRef = doc(db, "usernames", username);
            const usernameSnapshot = await transaction.get(usernameRef);

            if (usernameSnapshot.exists()) {
                throw new Error("That username is already taken.");
            }

            const userRef = doc(db, "users", currentUser.uid);
            const userSnapshot = await transaction.get(userRef);

            if (userSnapshot.exists() && userSnapshot.data().username) {
                throw new Error("Your account already has a username.");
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
                    currentProfile?.displayName ||
                    currentUser.displayName ||
                    "IQRANIX Member",
                avatar:
                    currentProfile?.avatar ||
                    currentUser.photoURL ||
                    "",
                username,
                bio: currentProfile?.bio || "",
                followers: currentProfile?.followers || [],
                following: currentProfile?.following || [],
                points: currentProfile?.points || 0,
                createdAt: currentProfile?.createdAt || serverTimestamp()
            }, { merge: true });
        });

        currentUsername = username;

        await loadCurrentProfile();

        closeUsernameModal();
        await initializeCommunity();

        showToast("Your IQRANIX username is ready!");

    } catch (error) {
        console.error(error);

        if (error.message.includes("already taken")) {
            if (error) $("usernameError").textContent = error.message;
        } else {
            if ($("usernameError")) {
                $("usernameError").textContent =
                    error.message || "Unable to create username.";
            }
        }

    } finally {
        setButtonLoading(button, false, "Create username");
    }
});

// ============================================================
// INITIALIZE COMMUNITY
// ============================================================

async function initializeCommunity() {
    if (!currentUser || !currentUsername) return;

    updateProfileInterface();

    startPostsListener();
    startStoriesListener();
    startGroupsListener();

    await loadLeaderboard();
    await loadProfilePosts();

    navigateTo("home");
}

// ============================================================
// REAL-TIME POSTS
// ============================================================

function startPostsListener() {
    if (unsubscribePosts) unsubscribePosts();

    const postsQuery = query(
        collection(db, "posts"),
        orderBy("createdAt", "desc"),
        limit(30)
    );

    unsubscribePosts = onSnapshot(postsQuery, snapshot => {
        postsCache = snapshot.docs.map(item => ({
            id: item.id,
            ...item.data()
        }));

        renderPosts();
    }, error => {
        console.error("Posts listener:", error);
        showToast("Unable to load posts.");
    });
}

function renderPosts() {
    const container = $("feedContainer");
    if (!container) return;

    let posts = [...postsCache];

    if (activeFilter === "following") {
        const following = currentProfile?.following || [];

        posts = posts.filter(post =>
            following.includes(post.uid) ||
            post.uid === currentUser.uid
        );
    }

    if (activeFilter === "popular") {
        posts.sort((a, b) =>
            (b.likes || []).length - (a.likes || []).length
        );
    }

    if (searchTerm) {
        posts = posts.filter(post => {
            const text = [
                post.content,
                post.username,
                post.displayName
            ].join(" ").toLowerCase();

            return text.includes(searchTerm);
        });
    }

    if (!posts.length) {
        container.innerHTML = `
            <div class="empty-state">
                <h3>No posts yet</h3>
                <p>Be the first to share something with the community.</p>
            </div>
        `;
        return;
    }

    container.innerHTML = posts.map(renderPost).join("");
}

function renderPost(post) {
    const likes = Array.isArray(post.likes) ? post.likes : [];
    const liked = likes.includes(currentUser.uid);

    const name = post.displayName || post.username || "IQRANIX Member";
    const avatar = post.avatar || "";
    const image = safeImageURL(post.image);

    return `
        <article class="post-card" data-post-id="${escapeHTML(post.id)}">

            <div class="post-header">

                ${avatarHTML(avatar, name, "post-avatar")}

                <div class="post-author-info">
                    <strong>${escapeHTML(name)}</strong>
                    <span>@${escapeHTML(post.username || "member")}</span>
                    <small>${formatDate(post.createdAt)}</small>
                </div>

                ${post.uid === currentUser.uid ? `
                    <button class="post-more"
                        data-action="delete-post"
                        data-id="${escapeHTML(post.id)}"
                        aria-label="Delete post">
                        ⋯
                    </button>
                ` : ""}

            </div>

            ${post.content ? `
                <div class="post-content">
                    ${escapeHTML(post.content).replace(/\n/g, "<br>")}
                </div>
            ` : ""}

            ${image ? `
                <img class="post-image"
                    src="${escapeHTML(image)}"
                    alt="Post image"
                    loading="lazy">
            ` : ""}

            <div class="post-stats">
                <span>${likes.length} likes</span>
                <span>${post.commentsCount || 0} comments</span>
            </div>

            <div class="post-actions">

                <button class="post-action ${liked ? "liked" : ""}"
                    data-action="like"
                    data-id="${escapeHTML(post.id)}">
                    ${liked ? "♥ Liked" : "♡ Like"}
                </button>

                <button class="post-action"
                    data-action="comment"
                    data-id="${escapeHTML(post.id)}">
                    ◯ Comment
                </button>

                <button class="post-action"
                    data-action="share"
                    data-id="${escapeHTML(post.id)}">
                    ↗ Share
                </button>

            </div>

        </article>
    `;
}

// ============================================================
// CREATE POSTS
// ============================================================

async function createPost() {
    const content = $("postContent")?.value.trim() || "";
    const image = safeImageURL($("postImage")?.value.trim() || "");

    if (!content && !image) {
        showToast("Write something or add an image first.");
        return;
    }

    await addDoc(collection(db, "posts"), {
        uid: currentUser.uid,
        username: currentUsername,
        displayName: currentDisplayName,
        avatar: currentProfile.avatar || currentUser.photoURL || "",
        content,
        image,
        likes: [],
        commentsCount: 0,
        shares: 0,
        createdAt: serverTimestamp()
    });

    await updateDoc(doc(db, "users", currentUser.uid), {
        points: increment(5)
    });

    if ($("postContent")) $("postContent").value = "";
    if ($("postImage")) $("postImage").value = "";

    closeCreateModal();
    showToast("Your post has been published!");
}

// ============================================================
// POST LIKES
// ============================================================

async function toggleLike(postId) {
    const postRef = doc(db, "posts", postId);
    const snapshot = await getDoc(postRef);

    if (!snapshot.exists()) return;

    const likes = snapshot.data().likes || [];
    const alreadyLiked = likes.includes(currentUser.uid);

    await updateDoc(postRef, {
        likes: alreadyLiked
            ? arrayRemove(currentUser.uid)
            : arrayUnion(currentUser.uid)
    });
}

// ============================================================
// COMMENTS
// ============================================================

async function addComment(postId) {
    const text = prompt("Write your comment:");

    if (!text || !text.trim()) return;

    const cleanText = text.trim().slice(0, 1000);

    const commentRef = collection(
        db,
        "posts",
        postId,
        "comments"
    );

    await addDoc(commentRef, {
        uid: currentUser.uid,
        username: currentUsername,
        displayName: currentDisplayName,
        avatar: currentProfile.avatar || currentUser.photoURL || "",
        text: cleanText,
        createdAt: serverTimestamp()
    });

    await updateDoc(doc(db, "posts", postId), {
        commentsCount: increment(1)
    });

    showToast("Comment added.");
}

// ============================================================
// DELETE POST
// ============================================================

async function deletePost(postId) {
    const postRef = doc(db, "posts", postId);
    const snapshot = await getDoc(postRef);

    if (!snapshot.exists()) return;

    if (snapshot.data().uid !== currentUser.uid) {
        showToast("You cannot delete this post.");
        return;
    }

    if (!confirm("Delete this post?")) return;

    await deleteDoc(postRef);

    showToast("Post deleted.");
}

// ============================================================
// SHARE POSTS
// ============================================================

async function sharePost(postId) {
    const url = `${window.location.origin}${window.location.pathname}#post-${postId}`;

    try {
        if (navigator.share) {
            await navigator.share({
                title: "IQRANIX Community",
                text: "Check out this community post.",
                url
            });
        } else if (navigator.clipboard) {
            await navigator.clipboard.writeText(url);
            showToast("Post link copied.");
        } else {
            prompt("Copy this post link:", url);
        }

        await updateDoc(doc(db, "posts", postId), {
            shares: increment(1)
        });

    } catch (error) {
        if (error.name !== "AbortError") {
            console.error(error);
            showToast("Unable to share this post.");
        }
    }
}

// ============================================================
// STORIES
// ============================================================

function startStoriesListener() {
    if (unsubscribeStories) unsubscribeStories();

    const storiesQuery = query(
        collection(db, "stories"),
        orderBy("createdAt", "desc"),
        limit(40)
    );

    unsubscribeStories = onSnapshot(storiesQuery, snapshot => {
        const now = Date.now();

        storiesCache = snapshot.docs
            .map(item => ({
                id: item.id,
                ...item.data()
            }))
            .filter(story => {
                if (!story.expiresAt) return true;

                const expiry = story.expiresAt.toDate
                    ? story.expiresAt.toDate().getTime()
                    : new Date(story.expiresAt).getTime();

                return expiry > now;
            });

        renderStories();

    }, error => {
        console.error("Stories listener:", error);
    });
}

function renderStories() {
    const container = $("storiesContainer");
    if (!container) return;

    const ownStory = storiesCache.find(
        story => story.uid === currentUser.uid
    );

    const otherStories = storiesCache.filter(
        story => story.uid !== currentUser.uid
    );

    container.innerHTML = `
        <button class="story-item story-add" data-action="create-story">
            ${avatarHTML(
                currentProfile.avatar || currentUser.photoURL,
                currentDisplayName,
                "story-avatar"
            )}
            <span>Your story</span>
        </button>

        ${ownStory ? renderStoryItem(ownStory, true) : ""}

        ${otherStories.map(story => renderStoryItem(story)).join("")}
    `;
}

function renderStoryItem(story, own = false) {
    return `
        <button class="story-item ${own ? "own-story" : ""}"
            data-action="view-story"
            data-id="${escapeHTML(story.id)}">

            ${avatarHTML(
                story.avatar,
                story.displayName || story.username,
                "story-avatar"
            )}

            <span>${escapeHTML(story.username || "Member")}</span>

        </button>
    `;
}

async function createStory() {
    const text = $("storyText")?.value.trim() || "";
    const image = safeImageURL($("storyImage")?.value.trim() || "");

    if (!text && !image) {
        showToast("Add text or an image to your story.");
        return;
    }

    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await addDoc(collection(db, "stories"), {
        uid: currentUser.uid,
        username: currentUsername,
        displayName: currentDisplayName,
        avatar: currentProfile.avatar || currentUser.photoURL || "",
        text,
        image,
        viewers: [],
        createdAt: serverTimestamp(),
        expiresAt
    });

    if ($("storyText")) $("storyText").value = "";
    if ($("storyImage")) $("storyImage").value = "";

    closeCreateModal();
    showToast("Your story is live!");
}

async function viewStory(storyId) {
    const story = storiesCache.find(item => item.id === storyId);
    if (!story) return;

    if (story.uid !== currentUser.uid) {
        try {
            await updateDoc(doc(db, "stories", storyId), {
                viewers: arrayUnion(currentUser.uid)
            });
        } catch (error) {
            console.warn("Could not record story view:", error);
        }
    }

    const image = safeImageURL(story.image);

    const content = story.text
        ? escapeHTML(story.text)
        : "";

    const storyWindow = window.open("", "_blank");

    if (!storyWindow) {
        alert(`${story.username || "Member"}'s story\n\n${content}`);
        return;
    }

    storyWindow.document.write(`
        <!DOCTYPE html>
        <html lang="en">
        <head>
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <title>IQRANIX Story</title>
            <style>
                *{box-sizing:border-box}
                body{
                    margin:0;
                    min-height:100vh;
                    display:flex;
                    align-items:center;
                    justify-content:center;
                    background:#071A15;
                    color:#F3F5F1;
                    font-family:Arial,sans-serif;
                    padding:20px;
                }
                .story{
                    width:min(420px,100%);
                    min-height:70vh;
                    display:flex;
                    flex-direction:column;
                    justify-content:center;
                    align-items:center;
                    gap:20px;
                    text-align:center;
                }
                img{
                    max-width:100%;
                    max-height:65vh;
                    border-radius:18px;
                    object-fit:contain;
                }
                p{font-size:20px;line-height:1.6}
                button{
                    padding:12px 24px;
                    border:0;
                    border-radius:30px;
                    background:#16A36A;
                    color:white;
                }
            </style>
        </head>
        <body>
            <div class="story">
                <h2>${escapeHTML(story.username || "IQRANIX Member")}</h2>
                ${image ? `<img src="${escapeHTML(image)}" alt="Story">` : ""}
                <p>${content}</p>
                <button onclick="window.close()">Close story</button>
            </div>
        </body>
        </html>
    `);

    storyWindow.document.close();
}

// ============================================================
// GROUPS
// ============================================================

function startGroupsListener() {
    if (unsubscribeGroups) unsubscribeGroups();

    const groupsQuery = query(
        collection(db, "groups"),
        orderBy("createdAt", "desc"),
        limit(50)
    );

    unsubscribeGroups = onSnapshot(groupsQuery, snapshot => {
        groupsCache = snapshot.docs.map(item => ({
            id: item.id,
            ...item.data()
        }));

        renderGroups();

    }, error => {
        console.error("Groups listener:", error);
    });
}

function renderGroups() {
    const containers = [
        $("groupsContainer"),
        $("allGroupsContainer")
    ].filter(Boolean);

    if (!containers.length) return;

    if (!groupsCache.length) {
        containers.forEach(container => {
            container.innerHTML = `
                <div class="empty-state">
                    <h3>No groups yet</h3>
                    <p>Create a group and bring people together.</p>
                </div>
            `;
        });
        return;
    }

    const html = groupsCache.map(group => {
        const members = group.members || [];
        const joined = members.includes(currentUser.uid);

        return `
            <article class="group-card" data-group-id="${escapeHTML(group.id)}">

                <div class="group-icon">✦</div>

                <h3>${escapeHTML(group.name || "Community Group")}</h3>

                <p>${escapeHTML(group.description || "")}</p>

                <div class="group-meta">
                    <span>${escapeHTML(group.category || "General")}</span>
                    <span>${group.memberCount ?? members.length} members</span>
                </div>

                <button class="group-join-btn"
                    data-action="toggle-group"
                    data-id="${escapeHTML(group.id)}">
                    ${joined ? "Leave group" : "Join group"}
                </button>

            </article>
        `;
    }).join("");

    containers.forEach(container => {
        container.innerHTML = html;
    });
}

async function createGroup() {
    const name = $("groupName")?.value.trim() || "";
    const description = $("groupDescription")?.value.trim() || "";
    const category = $("groupCategory")?.value || "General";

    if (name.length < 3) {
        showToast("Group name must have at least 3 characters.");
        return;
    }

    await addDoc(collection(db, "groups"), {
        name,
        description,
        category,
        ownerId: currentUser.uid,
        ownerUsername: currentUsername,
        members: [currentUser.uid],
        memberCount: 1,
        createdAt: serverTimestamp()
    });

    if ($("groupName")) $("groupName").value = "";
    if ($("groupDescription")) $("groupDescription").value = "";

    closeCreateModal();
    showToast("Your group has been created!");
}

async function toggleGroupMembership(groupId) {
    const groupRef = doc(db, "groups", groupId);

    await runTransaction(db, async transaction => {
        const snapshot = await transaction.get(groupRef);

        if (!snapshot.exists()) {
            throw new Error("This group no longer exists.");
        }

        const group = snapshot.data();
        const members = group.members || [];

        const joined = members.includes(currentUser.uid);

        transaction.update(groupRef, {
            members: joined
                ? arrayRemove(currentUser.uid)
                : arrayUnion(currentUser.uid),

            memberCount: increment(joined ? -1 : 1)
        });
    });

    showToast("Group membership updated.");
}

// ============================================================
// LEADERBOARD
// ============================================================

async function loadLeaderboard() {
    const containers = [
        $("leaderboardContainer"),
        $("fullLeaderboardContainer")
    ].filter(Boolean);

    if (!containers.length) return;

    try {
        const leaderboardQuery = query(
            collection(db, "users"),
            orderBy("points", "desc"),
            limit(20)
        );

        const snapshot = await getDocs(leaderboardQuery);

        if (snapshot.empty) {
            containers.forEach(container => {
                container.innerHTML = `
                    <div class="empty-state">
                        <p>The leaderboard is waiting for its first entries.</p>
                    </div>
                `;
            });
            return;
        }

        const users = snapshot.docs.map(item => ({
            id: item.id,
            ...item.data()
        }));

        const html = users.map((user, index) => `
            <div class="leaderboard-item">

                <span class="leaderboard-rank">
                    ${index + 1}
                </span>

                <div class="leaderboard-user">
                    ${avatarHTML(
                        user.avatar,
                        user.displayName || user.username,
                        "post-avatar"
                    )}

                    <div>
                        <strong>${escapeHTML(user.displayName || "Member")}</strong>
                        <small>@${escapeHTML(user.username || "member")}</small>
                    </div>
                </div>

                <span class="leaderboard-points">
                    ${Number(user.points || 0)} pts
                </span>

            </div>
        `).join("");

        containers.forEach(container => {
            container.innerHTML = html;
        });

    } catch (error) {
        console.error("Leaderboard error:", error);

        containers.forEach(container => {
            container.innerHTML = `
                <div class="empty-state">
                    <p>Leaderboard could not be loaded.</p>
                </div>
            `;
        });
    }
}

// ============================================================
// PROFILE POSTS
// ============================================================

async function loadProfilePosts() {
    const container = $("profilePosts");
    if (!container || !currentUser) return;

    try {
        const postsQuery = query(
            collection(db, "posts"),
            where("uid", "==", currentUser.uid),
            limit(50)
        );

        const snapshot = await getDocs(postsQuery);

        const posts = snapshot.docs.map(item => ({
            id: item.id,
            ...item.data()
        }));

        posts.sort((a, b) => {
            const aTime = a.createdAt?.toMillis?.() || 0;
            const bTime = b.createdAt?.toMillis?.() || 0;
            return bTime - aTime;
        });

        setText("profilePostsCount", posts.length);

        if (!posts.length) {
            container.innerHTML = `
                <div class="empty-state">
                    <h3>No posts yet</h3>
                    <p>Your published posts will appear here.</p>
                </div>
            `;
            return;
        }

        container.innerHTML = posts.map(post => {
            const image = safeImageURL(post.image);

            return `
                <article class="profile-post-item">
                    ${image
                        ? `<img src="${escapeHTML(image)}" alt="Your post" loading="lazy">`
                        : `<div class="profile-post-text">${escapeHTML(post.content || "")}</div>`
                    }
                </article>
            `;
        }).join("");

    } catch (error) {
        console.error("Profile posts:", error);
    }
}

// ============================================================
// PROFILE EDITING
// ============================================================

function openEditProfile() {
    if (!currentProfile) return;

    if ($("editDisplayName")) {
        $("editDisplayName").value = currentProfile.displayName || "";
    }

    if ($("editAvatar")) {
        $("editAvatar").value = currentProfile.avatar || "";
    }

    if ($("editBio")) {
        $("editBio").value = currentProfile.bio || "";
    }

    show($("editProfileModal"));
}

function closeEditProfileModal() {
    hide($("editProfileModal"));
}

$("editProfileBtn")?.addEventListener("click", openEditProfile);
$("closeEditProfile")?.addEventListener("click", closeEditProfileModal);

$("editProfileForm")?.addEventListener("submit", async event => {
    event.preventDefault();

    const displayName = $("editDisplayName")?.value.trim() || "";
    const avatar = safeImageURL($("editAvatar")?.value.trim() || "");
    const bio = $("editBio")?.value.trim() || "";

    if (!displayName) {
        if ($("editProfileError")) {
            $("editProfileError").textContent =
                "Please enter a display name.";
        }
        return;
    }

    const button = $("editProfileForm").querySelector(
        'button[type="submit"]'
    );

    setButtonLoading(button, true, "Save changes");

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

        currentDisplayName = displayName;

        updateProfileInterface();
        closeEditProfileModal();

        showToast("Profile updated.");

    } catch (error) {
        console.error(error);

        if ($("editProfileError")) {
            $("editProfileError").textContent =
                "Unable to update your profile.";
        }

    } finally {
        setButtonLoading(button, false, "Save changes");
    }
});

// ============================================================
// CREATE MODAL
// ============================================================

function openCreateModal(type = "post") {
    show($("createModal"));

    const title = {
        post: "Create a post",
        story: "Create a story",
        group: "Create a group"
    };

    setText("modalTitle", title[type] || "Create");

    show($("postFields"));
    hide($("storyFields"));
    hide($("groupFields"));

    if (type === "story") {
        hide($("postFields"));
        show($("storyFields"));
    }

    if (type === "group") {
        hide($("postFields"));
        show($("groupFields"));
    }

    document.querySelectorAll("[data-action]").forEach(button => {
        if (button.dataset.action === type) {
            button.classList.add("active");
        } else if (["post", "story", "group"].includes(button.dataset.action)) {
            button.classList.remove("active");
        }
    });
}

function closeCreateModal() {
    hide($("createModal"));
}

$("closeCreateModal")?.addEventListener("click", closeCreateModal);

$("createModal")?.addEventListener("click", event => {
    if (event.target === $("createModal")) {
        closeCreateModal();
    }
});

function openComposer() {
    openCreateModal("post");
}

$("openComposer")?.addEventListener("click", openComposer);
$("quickComposer")?.addEventListener("click", openComposer);

// ============================================================
// CREATE FORM
// ============================================================

$("createForm")?.addEventListener("submit", async event => {
    event.preventDefault();

    const activeFields = [
        $("postFields"),
        $("storyFields"),
        $("groupFields")
    ];

    let type = "post";

    if ($("storyFields") && !$("storyFields").hidden) {
        type = "story";
    }

    if ($("groupFields") && !$("groupFields").hidden) {
        type = "group";
    }

    const button = $("submitCreate");
    const originalText = button?.textContent || "Publish";

    setButtonLoading(button, true, originalText);

    try {
        if (type === "post") await createPost();
        if (type === "story") await createStory();
        if (type === "group") await createGroup();

    } catch (error) {
        console.error("Create error:", error);

        if ($("createError")) {
            $("createError").textContent =
                error.message || "Something went wrong. Please try again.";
        } else {
            showToast("Unable to publish. Please try again.");
        }

    } finally {
        setButtonLoading(button, false, originalText);
    }
});

// ============================================================
// NAVIGATION
// ============================================================

function navigateTo(page) {
    activePage = page;

    const pages = {
        home: $("mainContent"),
        groups: $("groupsPage"),
        leaderboard: $("leaderboardPage"),
        profile: $("profilePage")
    };

    Object.entries(pages).forEach(([name, element]) => {
        if (!element) return;

        if (name === page) show(element);
        else hide(element);
    });

    document.querySelectorAll(".nav-item").forEach(item => {
        item.classList.toggle(
            "active",
            item.dataset.page === page
        );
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

document.querySelectorAll(".nav-item[data-page]").forEach(item => {
    item.addEventListener("click", () => {
        navigateTo(item.dataset.page);
    });
});

// ============================================================
// FEED FILTERS
// ============================================================

document.querySelectorAll("[data-filter]").forEach(button => {
    button.addEventListener("click", () => {
        activeFilter = button.dataset.filter || "all";

        document.querySelectorAll("[data-filter]").forEach(item => {
            item.classList.toggle("active", item === button);
        });

        renderPosts();
    });
});

// ============================================================
// DELEGATED COMMUNITY ACTIONS
// ============================================================

document.addEventListener("click", async event => {
    const button = event.target.closest("[data-action]");
    if (!button) return;

    const action = button.dataset.action;
    const id = button.dataset.id;

    try {
        switch (action) {
            case "post":
                openCreateModal("post");
                break;

            case "story":
            case "create-story":
                openCreateModal("story");
                break;

            case "group":
                openCreateModal("group");
                break;

            case "like":
                if (id) await toggleLike(id);
                break;

            case "comment":
                if (id) await addComment(id);
                break;

            case "share":
                if (id) await sharePost(id);
                break;

            case "delete-post":
                if (id) await deletePost(id);
                break;

            case "view-story":
                if (id) await viewStory(id);
                break;

            case "toggle-group":
                if (id) await toggleGroupMembership(id);
                break;
        }

    } catch (error) {
        console.error("Community action error:", error);
        showToast(error.message || "Action could not be completed.");
    }
});

// ============================================================
// SEARCH
// ============================================================

$("searchToggle")?.addEventListener("click", () => {
    const panel = $("searchPanel");

    if (panel) {
        panel.hidden = !panel.hidden;

        if (!panel.hidden) {
            $("communitySearch")?.focus();
        }
    }
});

$("closeSearch")?.addEventListener("click", () => {
    hide($("searchPanel"));
});

$("communitySearch")?.addEventListener("input", event => {
    searchTerm = event.target.value.trim().toLowerCase();
    renderPosts();
});

// ============================================================
// ACCOUNT MENU
// ============================================================

$("accountToggle")?.addEventListener("click", () => {
    const menu = $("accountMenu");

    if (menu) menu.hidden = !menu.hidden;
});

$("profileMenuBtn")?.addEventListener("click", () => {
    hide($("accountMenu"));
    navigateTo("profile");
});

$("settingsBtn")?.addEventListener("click", () => {
    hide($("accountMenu"));
    openEditProfile();
});

// ============================================================
// VIEW STORIES
// ============================================================

$("viewStories")?.addEventListener("click", () => {
    if (storiesCache.length) {
        const firstStory = storiesCache[0];
        viewStory(firstStory.id);
    } else {
        openCreateModal("story");
    }
});

// ============================================================
// LOAD MORE
// ============================================================

$("loadMorePosts")?.addEventListener("click", () => {
    showToast("You're viewing the latest available posts.");
});

// ============================================================
// LOGOUT
// ============================================================

$("logoutBtn")?.addEventListener("click", async () => {
    const confirmed = confirm("Are you sure you want to sign out?");

    if (!confirmed) return;

    try {
        await signOut(auth);
        showToast("Signed out successfully.");
    } catch (error) {
        console.error("Logout error:", error);
        showToast("Unable to sign out.");
    }
});

// ============================================================
// STOP REAL-TIME LISTENERS
// ============================================================

function stopCommunityListeners() {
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

    postsCache = [];
    storiesCache = [];
    groupsCache = [];
}

// ============================================================
// CLOSE MENUS WHEN CLICKING OUTSIDE
// ============================================================

document.addEventListener("click", event => {
    const accountMenu = $("accountMenu");
    const accountToggle = $("accountToggle");

    if (
        accountMenu &&
        accountToggle &&
        !accountMenu.contains(event.target) &&
        !accountToggle.contains(event.target)
    ) {
        hide(accountMenu);
    }
});

// ============================================================
// INITIAL PAGE STATE
// ============================================================

hide($("createModal"));
hide($("editProfileModal"));
hide($("usernameModal"));
hide($("searchPanel"));

console.log("IQRANIX Community JavaScript loaded.");
