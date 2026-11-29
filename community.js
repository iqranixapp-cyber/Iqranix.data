
// ============================================================
// IQRANIX COMMUNITY
// Instagram-inspired community interface
// Firebase JS SDK 12.17.1
//
// Uses existing firebase-config.js
// Does not modify authentication configuration.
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
    runTransaction,
    arrayUnion,
    arrayRemove,
    deleteDoc
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


// ============================================================
// 01. CONFIGURATION
// ============================================================

const COLLECTIONS = {
    users: "users",
    usernames: "usernames",
    posts: "posts",
    stories: "stories",
    groups: "groups"
};

const MAX_POSTS = 30;
const MAX_STORIES = 30;
const MAX_GROUPS = 30;

let currentUser = null;
let currentProfile = null;

let currentPosts = [];
let currentStories = [];
let currentGroups = [];

let currentFilter = "all";
let currentPage = "home";

let unsubscribePosts = null;
let unsubscribeStories = null;
let unsubscribeUser = null;

let activeCreateType = "post";
let isSubmitting = false;


// ============================================================
// 02. DOM HELPERS
// ============================================================

const $ = (id) => document.getElementById(id);

const show = (element) => {
    if (element) element.hidden = false;
};

const hide = (element) => {
    if (element) element.hidden = true;
};

const setText = (id, value) => {
    const element = $(id);

    if (element) {
        element.textContent = value ?? "";
    }
};

const escapeHTML = (value = "") => {
    return String(value).replace(/[&<>"']/g, character => {
        const entities = {
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#039;"
        };

        return entities[character];
    });
};

const safeImageURL = (value) => {
    if (!value || typeof value !== "string") return "";

    try {
        const url = new URL(value);

        if (url.protocol !== "https:" && url.protocol !== "http:") {
            return "";
        }

        return url.href;

    } catch {
        return "";
    }
};

const formatCount = (number = 0) => {
    const value = Number(number) || 0;

    if (value >= 1000000) {
        return (value / 1000000).toFixed(1).replace(/\.0$/, "") + "m";
    }

    if (value >= 1000) {
        return (value / 1000).toFixed(1).replace(/\.0$/, "") + "k";
    }

    return String(value);
};

const formatTime = (timestamp) => {
    if (!timestamp) return "Just now";

    const date = timestamp.toDate
        ? timestamp.toDate()
        : new Date(timestamp);

    if (Number.isNaN(date.getTime())) return "Recently";

    const difference = Date.now() - date.getTime();

    const minutes = Math.floor(difference / 60000);
    const hours = Math.floor(difference / 3600000);
    const days = Math.floor(difference / 86400000);

    if (minutes < 1) return "Just now";
    if (minutes < 60) return `${minutes}m`;
    if (hours < 24) return `${hours}h`;
    if (days < 7) return `${days}d`;

    return date.toLocaleDateString();
};

const getAvatar = (profile) => {
    return safeImageURL(
        profile?.avatar ||
        profile?.photoURL ||
        profile?.authorAvatar ||
        profile?.ownerAvatar ||
        profile?.creatorAvatar
    );
};

const initials = (name = "I") => {
    return String(name).trim().charAt(0).toUpperCase() || "I";
};

const avatarHTML = (url, name, className = "") => {
    const safeURL = safeImageURL(url);

    if (safeURL) {
        return `
            <img
                class="${className}"
                src="${escapeHTML(safeURL)}"
                alt="${escapeHTML(name || "Profile")}"
                loading="lazy"
                onerror="this.style.display='none';this.nextElementSibling.style.display='grid';"
            >
            <span class="avatar-placeholder" style="display:none">
                ${escapeHTML(initials(name))}
            </span>
        `;
    }

    return `
        <span class="avatar-placeholder ${className}">
            ${escapeHTML(initials(name))}
        </span>
    `;
};


// ============================================================
// 03. TOAST NOTIFICATIONS
// ============================================================

let toastTimeout;

function showToast(message) {
    const toast = $("communityToast");

    if (!toast) return;

    setText("toastMessage", message);

    toast.classList.add("show");

    clearTimeout(toastTimeout);

    toastTimeout = setTimeout(() => {
        toast.classList.remove("show");
    }, 3000);
}


// ============================================================
// 04. PROFILE DATA
// ============================================================

async function loadUserProfile(user) {
    const userRef = doc(db, COLLECTIONS.users, user.uid);
    const snapshot = await getDoc(userRef);

    if (snapshot.exists()) {
        currentProfile = {
            uid: user.uid,
            ...snapshot.data()
        };

    } else {
        currentProfile = {
            uid: user.uid,
            email: user.email || "",
            displayName: user.displayName || "IQRANIX Member",
            avatar: user.photoURL || "",
            bio: "",
            followers: [],
            following: [],
            points: 0,
            postCount: 0
        };

        await setDoc(userRef, {
            ...currentProfile,
            createdAt: serverTimestamp()
        });
    }

    return currentProfile;
}


// ============================================================
// 05. USERNAME ONBOARDING
// ============================================================

function usernameIsValid(username) {
    return /^[a-zA-Z0-9._]{3,20}$/.test(username);
}

async function saveUsername(username) {
    const cleaned = username.trim().toLowerCase();

    if (!usernameIsValid(cleaned)) {
        throw new Error(
            "Use 3–20 characters: letters, numbers, dots or underscores."
        );
    }

    const usernameRef = doc(db, COLLECTIONS.usernames, cleaned);
    const userRef = doc(db, COLLECTIONS.users, currentUser.uid);

    await runTransaction(db, async (transaction) => {
        const usernameSnapshot = await transaction.get(usernameRef);

        if (usernameSnapshot.exists()) {
            const owner = usernameSnapshot.data().uid;

            if (owner !== currentUser.uid) {
                throw new Error("That username is already taken.");
            }
        }

        transaction.set(usernameRef, {
            uid: currentUser.uid,
            username: cleaned,
            createdAt: serverTimestamp()
        });

        transaction.set(userRef, {
            username: cleaned,
            usernameLower: cleaned
        }, { merge: true });
    });

    currentProfile.username = cleaned;
    currentProfile.usernameLower = cleaned;

    hide($("usernameModal"));

    updateProfileInterface();

    showToast("Your username has been created!");

    await initializeCommunity();
}

function showUsernameModal() {
    show($("usernameModal"));

    hide($("mainContent"));
    hide($("clipsPage"));
    hide($("messagesPage"));
    hide($("searchPage"));
    hide($("groupsPage"));
    hide($("leaderboardPage"));
    hide($("profilePage"));

    const input = $("newUsername");

    if (input) {
        input.value = "";
        input.focus();
    }
}


// ============================================================
// 06. UPDATE PROFILE INTERFACE
// ============================================================

function updateImage(element, url) {
    if (!element) return;

    const safeURL = safeImageURL(url);

    if (safeURL) {
        element.src = safeURL;
        show(element);
    } else {
        element.removeAttribute("src");
        hide(element);
    }
}

function updateProfileInterface() {
    if (!currentProfile) return;

    const displayName =
        currentProfile.displayName ||
        currentProfile.name ||
        "IQRANIX Member";

    const username = currentProfile.username || "";

    const avatar = getAvatar(currentProfile);

    setText("welcomeName", displayName);

    setText("menuName", displayName);
    setText("menuUsername", username ? `@${username}` : "@member");

    setText("profileDisplayName", displayName);
    setText("profileHandle", username ? `@${username}` : "@member");

    setText("profileBio", currentProfile.bio || "Welcome to my IQRANIX profile.");

    setText(
        "profileFollowersCount",
        formatCount(currentProfile.followers?.length || 0)
    );

    setText(
        "profileFollowingCount",
        formatCount(currentProfile.following?.length || 0)
    );

    setText(
        "profilePostsCount",
        formatCount(currentProfile.postCount || 0)
    );

    updateImage($("headerAvatar"), avatar);
    updateImage($("menuAvatar"), avatar);
    updateImage($("profileAvatar"), avatar);
    updateImage($("composerAvatar"), avatar);

    const bottomAvatar = $("bottomProfileAvatar");

    if (bottomAvatar) {
        bottomAvatar.innerHTML = avatar
            ? `<img src="${escapeHTML(avatar)}" alt="Profile" style="width:100%;height:100%;object-fit:cover;border-radius:50%">`
            : escapeHTML(initials(displayName));

        show(bottomAvatar);
    }

    const composerName = $("composerName");

    if (composerName) {
        composerName.textContent = displayName;
    }

    const fallbackElements = [
        $("headerAvatarFallback"),
        $("profileAvatar")?.nextElementSibling,
        $("composerAvatar")?.nextElementSibling
    ];

    fallbackElements.forEach(element => {
        if (!element) return;

        element.style.display = avatar ? "none" : "grid";
    });
}


// ============================================================
// 07. INITIALIZE COMMUNITY
// ============================================================

async function initializeCommunity() {
    if (!currentUser || !currentProfile) return;

    if (!currentProfile.username) {
        showUsernameModal();
        return;
    }

    hide($("usernameModal"));

    show($("communityApp"));

    updateProfileInterface();

    await Promise.allSettled([
        loadPosts(),
        loadStories(),
        loadGroups(),
        loadLeaderboard(),
        loadProfilePosts()
    ]);

    navigateTo("home");
}


// ============================================================
// 08. CREATE POST
// ============================================================

async function createPost() {
    const content = $("postContent")?.value.trim() || "";
    const image = safeImageURL($("postImage")?.value.trim() || "");

    if (!content && !image) {
        throw new Error("Write something or add an image first.");
    }

    const postData = {
        authorId: currentUser.uid,
        authorName: currentProfile.displayName || "IQRANIX Member",
        authorUsername: currentProfile.username || "",
        authorAvatar: getAvatar(currentProfile),

        content,
        imageUrl: image,

        likes: [],
        commentCount: 0,

        createdAt: serverTimestamp()
    };

    await addDoc(collection(db, COLLECTIONS.posts), postData);

    await updateDoc(
        doc(db, COLLECTIONS.users, currentUser.uid),
        {
            postCount: increment(1),
            points: increment(5)
        }
    );

    currentProfile.postCount = (currentProfile.postCount || 0) + 1;
    currentProfile.points = (currentProfile.points || 0) + 5;

    $("postContent").value = "";
    $("postImage").value = "";

    updateProfileInterface();

    await loadPosts();
    await loadProfilePosts();

    showToast("Your post has been published!");
}


// ============================================================
// 09. CREATE STORY
// ============================================================

async function createStory() {
    const text = $("storyText")?.value.trim() || "";
    const image = safeImageURL($("storyImage")?.value.trim() || "");

    if (!text && !image) {
        throw new Error("Add some text or an image to your story.");
    }

    const expiresAt = new Date(
        Date.now() + 24 * 60 * 60 * 1000
    );

    await addDoc(collection(db, COLLECTIONS.stories), {
        ownerId: currentUser.uid,
        ownerName: currentProfile.displayName || "IQRANIX Member",
        ownerUsername: currentProfile.username || "",
        ownerAvatar: getAvatar(currentProfile),

        text,
        imageUrl: image,

        viewers: [],

        createdAt: serverTimestamp(),
        expiresAt
    });

    $("storyText").value = "";
    $("storyImage").value = "";

    await loadStories();

    showToast("Your story has been shared!");
}


// ============================================================
// 10. CREATE GROUP
// ============================================================

async function createGroup() {
    const name = $("groupName")?.value.trim() || "";
    const description = $("groupDescription")?.value.trim() || "";
    const category = $("groupCategory")?.value || "General";

    if (name.length < 3) {
        throw new Error("Community name must have at least 3 characters.");
    }

    if (!description) {
        throw new Error("Please add a community description.");
    }

    await addDoc(collection(db, COLLECTIONS.groups), {
        name,
        description,
        category,

        creatorId: currentUser.uid,
        creatorName: currentProfile.displayName || "IQRANIX Member",
        creatorUsername: currentProfile.username || "",

        members: [currentUser.uid],

        createdAt: serverTimestamp()
    });

    $("groupName").value = "";
    $("groupDescription").value = "";
    $("groupCategory").value = "General";

    await loadGroups();

    showToast("Your community has been created!");
}


// ============================================================
// 11. LOAD POSTS
// ============================================================

async function loadPosts() {
    const container = $("feedContainer");

    if (!container) return;

    container.innerHTML = `
        <div class="feed-loading">
            <div class="loader-spinner"></div>
            <p>Loading posts...</p>
        </div>
    `;

    try {
        const postsQuery = query(
            collection(db, COLLECTIONS.posts),
            orderBy("createdAt", "desc"),
            limit(MAX_POSTS)
        );

        const snapshot = await getDocs(postsQuery);

        currentPosts = snapshot.docs.map(document => ({
            id: document.id,
            ...document.data()
        }));

        renderPosts();

    } catch (error) {
        console.error("Post loading error:", error);

        container.innerHTML = `
            <div class="empty-state">
                <h3>Unable to load posts</h3>
                <p>Please check your connection and try again.</p>
            </div>
        `;
    }
}


// ============================================================
// 12. RENDER POSTS
// ============================================================

function renderPosts() {
    const container = $("feedContainer");

    if (!container) return;

    let posts = [...currentPosts];

    if (currentFilter === "following") {
        const following = currentProfile?.following || [];

        posts = posts.filter(post =>
            following.includes(post.authorId)
        );
    }

    if (currentFilter === "popular") {
        posts.sort((a, b) =>
            (b.likes?.length || 0) - (a.likes?.length || 0)
        );
    }

    if (!posts.length) {
        container.innerHTML = `
            <div class="empty-state">
                <h3>No posts yet</h3>
                <p>Be the first to share something with IQRANIX.</p>
            </div>
        `;
        return;
    }

    container.innerHTML = posts.map(post => {
        const authorName = post.authorName || "IQRANIX Member";
        const avatar = safeImageURL(post.authorAvatar);
        const image = safeImageURL(post.imageUrl);

        const likes = Array.isArray(post.likes) ? post.likes : [];

        const liked = likes.includes(currentUser.uid);

        const isOwner = post.authorId === currentUser.uid;

        const username = post.authorUsername
            ? `@${escapeHTML(post.authorUsername)}`
            : "";

        const time = formatTime(post.createdAt);

        return `
            <article class="post-card" data-post-id="${escapeHTML(post.id)}">

                <div class="post-header">

                    ${avatarHTML(avatar, authorName, "post-avatar")}

                    <div class="post-author-info">
                        <strong>${escapeHTML(authorName)}</strong>
                        <span>${username}</span>
                        <small>${escapeHTML(time)}</small>
                    </div>

                    <button
                        type="button"
                        class="post-more"
                        data-post-action="${isOwner ? "delete" : "report"}"
                        data-id="${escapeHTML(post.id)}"
                        aria-label="Post options">
                        ···
                    </button>

                </div>

                ${
                    post.content
                        ? `<div class="post-content">${escapeHTML(post.content)}</div>`
                        : ""
                }

                ${
                    image
                        ? `
                            <img
                                class="post-image"
                                src="${escapeHTML(image)}"
                                alt="Post image"
                                loading="lazy"
                            >
                        `
                        : ""
                }

                <div class="post-stats">
                    <span>${formatCount(likes.length)} likes</span>
                    <span>${formatCount(post.commentCount || 0)} comments</span>
                </div>

                <div class="post-actions">

                    <button
                        type="button"
                        class="post-action ${liked ? "liked" : ""}"
                        data-post-action="like"
                        data-id="${escapeHTML(post.id)}">

                        ${liked ? "♥" : "♡"}
                        <span>Like</span>

                    </button>

                    <button
                        type="button"
                        class="post-action"
                        data-post-action="comment"
                        data-id="${escapeHTML(post.id)}">

                        ♧
                        <span>Comment</span>

                    </button>

                    <button
                        type="button"
                        class="post-action"
                        data-post-action="share"
                        data-id="${escapeHTML(post.id)}">

                        ↗
                        <span>Share</span>

                    </button>

                </div>

            </article>
        `;
    }).join("");
}


// ============================================================
// 13. LIKE POSTS
// ============================================================

async function toggleLike(postId) {
    const postRef = doc(db, COLLECTIONS.posts, postId);

    const post = currentPosts.find(item => item.id === postId);

    if (!post) return;

    const likes = Array.isArray(post.likes) ? post.likes : [];

    const alreadyLiked = likes.includes(currentUser.uid);

    try {
        await updateDoc(postRef, {
            likes: alreadyLiked
                ? arrayRemove(currentUser.uid)
                : arrayUnion(currentUser.uid)
        });

        post.likes = alreadyLiked
            ? likes.filter(uid => uid !== currentUser.uid)
            : [...likes, currentUser.uid];

        renderPosts();

    } catch (error) {
        console.error("Like error:", error);
        showToast("Unable to update like.");
    }
}


// ============================================================
// 14. COMMENTS
// ============================================================

async function addComment(postId) {
    const comment = prompt("Write your comment:");

    if (!comment || !comment.trim()) return;

    const cleanedComment = comment.trim();

    if (cleanedComment.length > 1000) {
        showToast("Your comment is too long.");
        return;
    }

    try {
        const commentsRef = collection(
            db,
            COLLECTIONS.posts,
            postId,
            "comments"
        );

        await addDoc(commentsRef, {
            uid: currentUser.uid,
            username: currentProfile.username || "",
            displayName: currentProfile.displayName || "IQRANIX Member",
            avatar: getAvatar(currentProfile),
            content: cleanedComment,
            createdAt: serverTimestamp()
        });

        await updateDoc(
            doc(db, COLLECTIONS.posts, postId),
            {
                commentCount: increment(1)
            }
        );

        const post = currentPosts.find(item => item.id === postId);

        if (post) {
            post.commentCount = (post.commentCount || 0) + 1;
        }

        renderPosts();

        showToast("Comment added!");

    } catch (error) {
        console.error("Comment error:", error);
        showToast("Unable to add comment.");
    }
}


// ============================================================
// 15. SHARE POSTS
// ============================================================

async function sharePost(postId) {
    const url = `${window.location.origin}${window.location.pathname}#post-${encodeURIComponent(postId)}`;

    try {
        if (navigator.share) {
            await navigator.share({
                title: "IQRANIX Community",
                text: "Check out this IQRANIX post.",
                url
            });

        } else if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(url);
            showToast("Post link copied!");

        } else {
            showToast("Sharing is unavailable on this browser.");
        }

    } catch (error) {
        if (error.name !== "AbortError") {
            console.error("Share error:", error);
            showToast("Unable to share this post.");
        }
    }
}


// ============================================================
// 16. DELETE OWN POST
// ============================================================

async function deletePost(postId) {
    const post = currentPosts.find(item => item.id === postId);

    if (!post || post.authorId !== currentUser.uid) {
        showToast("You cannot delete this post.");
        return;
    }

    if (!confirm("Delete this post?")) return;

    try {
        await deleteDoc(doc(db, COLLECTIONS.posts, postId));

        await updateDoc(
            doc(db, COLLECTIONS.users, currentUser.uid),
            {
                postCount: increment(-1)
            }
        );

        currentProfile.postCount = Math.max(
            0,
            (currentProfile.postCount || 0) - 1
        );

        currentPosts = currentPosts.filter(item => item.id !== postId);

        renderPosts();
        updateProfileInterface();
        await loadProfilePosts();

        showToast("Post deleted.");

    } catch (error) {
        console.error("Delete post error:", error);
        showToast("Unable to delete post.");
    }
}


// ============================================================
// 17. LOAD STORIES
// ============================================================

async function loadStories() {
    const container = $("storiesContainer");

    if (!container) return;

    try {
        const storiesQuery = query(
            collection(db, COLLECTIONS.stories),
            orderBy("createdAt", "desc"),
            limit(MAX_STORIES)
        );

        const snapshot = await getDocs(storiesQuery);

        const now = Date.now();

        currentStories = snapshot.docs
            .map(document => ({
                id: document.id,
                ...document.data()
            }))
            .filter(story => {
                if (!story.expiresAt) return true;

                const expires = story.expiresAt.toDate
                    ? story.expiresAt.toDate().getTime()
                    : new Date(story.expiresAt).getTime();

                return expires > now;
            });

        renderStories();

    } catch (error) {
        console.error("Stories loading error:", error);
    }
}


// ============================================================
// 18. RENDER STORIES
// ============================================================

function renderStories() {
    const container = $("storiesContainer");

    if (!container) return;

    const ownStoryButton = `
        <button
            type="button"
            class="story-item story-add"
            data-action="story">

            <div class="story-avatar-wrap own-story-ring">
                <div class="story-avatar-inner">
                    <span class="avatar-placeholder">+</span>
                </div>
            </div>

            <span>Your story</span>

        </button>
    `;

    const otherStories = currentStories
        .filter(story => story.ownerId !== currentUser.uid)
        .map(story => {
            const name = story.ownerName || "Member";

            return `
                <button
                    type="button"
                    class="story-item"
                    data-story-id="${escapeHTML(story.id)}">

                    <div class="story-avatar-wrap">
                        <div class="story-avatar-inner">

                            ${avatarHTML(
                                story.ownerAvatar,
                                name,
                                "story-avatar"
                            )}

                        </div>
                    </div>

                    <span>${escapeHTML(story.ownerUsername || name)}</span>

                </button>
            `;
        }).join("");

    const ownStories = currentStories
        .filter(story => story.ownerId === currentUser.uid);

    const ownStoryHTML = ownStories.length
        ? `
            <button
                type="button"
                class="story-item"
                data-story-id="${escapeHTML(ownStories[0].id)}">

                <div class="story-avatar-wrap">
                    <div class="story-avatar-inner">
                        ${avatarHTML(
                            getAvatar(currentProfile),
                            currentProfile.displayName,
                            "story-avatar"
                        )}
                    </div>
                </div>

                <span>Your story</span>

            </button>
        `
        : ownStoryButton;

    container.innerHTML = ownStoryHTML + otherStories;
}


// ============================================================
// 19. VIEW STORY
// ============================================================

async function viewStory(storyId) {
    const story = currentStories.find(item => item.id === storyId);

    if (!story) return;

    try {
        if (story.ownerId !== currentUser.uid) {
            await updateDoc(
                doc(db, COLLECTIONS.stories, storyId),
                {
                    viewers: arrayUnion(currentUser.uid)
                }
            );
        }

        const content = [
            story.ownerName || "IQRANIX Member",
            story.text || "",
            safeImageURL(story.imageUrl) || ""
        ].filter(Boolean).join("\n\n");

        if (safeImageURL(story.imageUrl)) {
            const imageWindow = window.open("", "_blank");

            if (imageWindow) {
                const image = imageWindow.document.createElement("img");

                image.src = safeImageURL(story.imageUrl);
                image.alt = "IQRANIX story";
                image.style.cssText =
                    "max-width:100%;max-height:85vh;object-fit:contain;";

                imageWindow.document.body.style.cssText =
                    "margin:0;background:#000;display:grid;place-items:center;min-height:100vh;";

                imageWindow.document.body.appendChild(image);
            } else {
                alert(content);
            }

        } else {
            alert(content);
        }

    } catch (error) {
        console.error("Story view error:", error);
        showToast("Unable to open this story.");
    }
}


// ============================================================
// 20. LOAD GROUPS
// ============================================================

async function loadGroups() {
    const container = $("allGroupsContainer");

    if (!container) return;

    try {
        const groupsQuery = query(
            collection(db, COLLECTIONS.groups),
            orderBy("createdAt", "desc"),
            limit(MAX_GROUPS)
        );

        const snapshot = await getDocs(groupsQuery);

        currentGroups = snapshot.docs.map(document => ({
            id: document.id,
            ...document.data()
        }));

        renderGroups();

    } catch (error) {
        console.error("Groups loading error:", error);

        container.innerHTML = `
            <div class="empty-state">
                <h3>Unable to load communities</h3>
                <p>Please try again later.</p>
            </div>
        `;
    }
}


// ============================================================
// 21. RENDER GROUPS
// ============================================================

function renderGroups() {
    const container = $("allGroupsContainer");

    if (!container) return;

    if (!currentGroups.length) {
        container.innerHTML = `
            <div class="empty-state">
                <h3>No communities yet</h3>
                <p>Create the first IQRANIX community.</p>
            </div>
        `;
        return;
    }

    container.innerHTML = currentGroups.map(group => {
        const members = Array.isArray(group.members)
            ? group.members
            : [];

        const joined = members.includes(currentUser.uid);

        return `
            <article class="group-card" data-group-id="${escapeHTML(group.id)}">

                <div class="group-icon">✦</div>

                <h3>${escapeHTML(group.name || "Community")}</h3>

                <p>${escapeHTML(group.description || "")}</p>

                <div class="group-meta">
                    <span>${escapeHTML(group.category || "General")}</span>
                    <span>${formatCount(members.length)} members</span>
                </div>

                <button
                    type="button"
                    class="group-join-btn"
                    data-group-action="${joined ? "leave" : "join"}"
                    data-id="${escapeHTML(group.id)}">

                    ${joined ? "Joined" : "Join community"}

                </button>

            </article>
        `;
    }).join("");
}


// ============================================================
// 22. JOIN OR LEAVE GROUP
// ============================================================

async function toggleGroupMembership(groupId, action) {
    const group = currentGroups.find(item => item.id === groupId);

    if (!group) return;

    const groupRef = doc(db, COLLECTIONS.groups, groupId);

    try {
        await updateDoc(groupRef, {
            members: action === "join"
                ? arrayUnion(currentUser.uid)
                : arrayRemove(currentUser.uid)
        });

        group.members = action === "join"
            ? [...(group.members || []), currentUser.uid]
            : (group.members || []).filter(
                uid => uid !== currentUser.uid
            );

        renderGroups();

        showToast(
            action === "join"
                ? "You joined the community!"
                : "You left the community."
        );

    } catch (error) {
        console.error("Group membership error:", error);
        showToast("Unable to update membership.");
    }
}


// ============================================================
// 23. LEADERBOARD
// ============================================================

async function loadLeaderboard() {
    const container = $("fullLeaderboardContainer");

    if (!container) return;

    try {
        const usersQuery = query(
            collection(db, COLLECTIONS.users),
            orderBy("points", "desc"),
            limit(20)
        );

        const snapshot = await getDocs(usersQuery);

        const users = snapshot.docs.map(document => ({
            id: document.id,
            ...document.data()
        }));

        if (!users.length) {
            container.innerHTML = `
                <div class="empty-state">
                    <h3>Leaderboard is empty</h3>
                    <p>Start participating to appear here.</p>
                </div>
            `;
            return;
        }

        container.innerHTML = users.map((user, index) => `
            <div class="leaderboard-item">

                <div class="leaderboard-rank">
                    ${index + 1}
                </div>

                <div class="leaderboard-user">

                    ${avatarHTML(
                        getAvatar(user),
                        user.displayName || "Member"
                    )}

                    <div>
                        <strong>${escapeHTML(user.displayName || "Member")}</strong>
                        <small>@${escapeHTML(user.username || "member")}</small>
                    </div>

                </div>

                <div class="leaderboard-points">
                    ${formatCount(user.points || 0)} pts
                </div>

            </div>
        `).join("");

    } catch (error) {
        console.error("Leaderboard error:", error);

        container.innerHTML = `
            <div class="empty-state">
                <h3>Leaderboard unavailable</h3>
                <p>Please try again later.</p>
            </div>
        `;
    }
}


// ============================================================
// 24. PROFILE POSTS
// ============================================================

async function loadProfilePosts() {
    const container = $("profilePosts");

    if (!container) return;

    try {
        const postsQuery = query(
            collection(db, COLLECTIONS.posts),
            where("authorId", "==", currentUser.uid),
            orderBy("createdAt", "desc"),
            limit(30)
        );

        const snapshot = await getDocs(postsQuery);

        const posts = snapshot.docs.map(document => ({
            id: document.id,
            ...document.data()
        }));

        if (!posts.length) {
            container.innerHTML = `
                <div class="empty-state" style="grid-column:1/-1">
                    <h3>No posts yet</h3>
                    <p>Your posts will appear here.</p>
                </div>
            `;
            return;
        }

        container.innerHTML = posts.map(post => {
            const image = safeImageURL(post.imageUrl);

            return `
                <div class="profile-post-item">

                    ${
                        image
                            ? `<img src="${escapeHTML(image)}" alt="Post" loading="lazy">`
                            : `<div class="profile-post-text">${escapeHTML(post.content || "Post")}</div>`
                    }

                </div>
            `;
        }).join("");

    } catch (error) {
        console.error("Profile posts error:", error);
    }
}


// ============================================================
// 25. EDIT PROFILE
// ============================================================

function openEditProfile() {
    if (!currentProfile) return;

    $("editDisplayName").value =
        currentProfile.displayName || "";

    $("editAvatar").value =
        currentProfile.avatar ||
        currentProfile.photoURL ||
        "";

    $("editBio").value =
        currentProfile.bio || "";

    setText("editProfileError", "");

    show($("editProfileModal"));
}

function closeEditProfile() {
    hide($("editProfileModal"));
}

async function saveProfileChanges(event) {
    event.preventDefault();

    const displayName = $("editDisplayName").value.trim();
    const avatar = $("editAvatar").value.trim();
    const bio = $("editBio").value.trim();

    const errorElement = $("editProfileError");

    if (!displayName) {
        errorElement.textContent = "Please enter a display name.";
        return;
    }

    if (avatar && !safeImageURL(avatar)) {
        errorElement.textContent = "Please enter a valid image URL.";
        return;
    }

    try {
        await updateDoc(
            doc(db, COLLECTIONS.users, currentUser.uid),
            {
                displayName,
                avatar: safeImageURL(avatar),
                bio
            }
        );

        currentProfile.displayName = displayName;
        currentProfile.avatar = safeImageURL(avatar);
        currentProfile.bio = bio;

        updateProfileInterface();

        closeEditProfile();

        await loadPosts();
        await loadStories();
        await loadProfilePosts();

        showToast("Profile updated!");

    } catch (error) {
        console.error("Profile update error:", error);
        errorElement.textContent = "Unable to update your profile.";
    }
}


// ============================================================
// 26. CREATE MODAL
// ============================================================

function openCreateModal(type = "post") {
    activeCreateType = type;

    const modal = $("createModal");

    if (!modal) return;

    show(modal);

    updateCreateModalType(type);
}

function closeCreateModal() {
    hide($("createModal"));

    setText("createError", "");
}

function updateCreateModalType(type) {
    activeCreateType = type;

    hide($("postFields"));
    hide($("storyFields"));
    hide($("groupFields"));

    show($(type + "Fields"));

    document.querySelectorAll(".create-type-tabs button").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.action === type
        );
    });

    const titles = {
        post: "Create post",
        story: "Create story",
        group: "Create community"
    };

    setText("modalTitle", titles[type] || "Create");

    const submitButton = $("submitCreate");

    if (submitButton) {
        submitButton.textContent =
            type === "post"
                ? "Publish"
                : type === "story"
                    ? "Share story"
                    : "Create community";
    }

    setText("createError", "");
}

async function handleCreateSubmit(event) {
    event.preventDefault();

    if (isSubmitting) return;

    const submitButton = $("submitCreate");
    const errorElement = $("createError");

    isSubmitting = true;

    if (submitButton) {
        submitButton.disabled = true;
        submitButton.textContent = "Publishing...";
    }

    errorElement.textContent = "";

    try {
        if (activeCreateType === "post") {
            await createPost();
        }

        if (activeCreateType === "story") {
            await createStory();
        }

        if (activeCreateType === "group") {
            await createGroup();
        }

        closeCreateModal();

    } catch (error) {
        console.error("Create error:", error);

        errorElement.textContent =
            error.message || "Something went wrong.";

    } finally {
        isSubmitting = false;

        if (submitButton) {
            submitButton.disabled = false;

            submitButton.textContent =
                activeCreateType === "post"
                    ? "Publish"
                    : activeCreateType === "story"
                        ? "Share story"
                        : "Create community";
        }
    }
}


// ============================================================
// 27. NAVIGATION
// ============================================================

function navigateTo(page) {
    const pages = {
        home: $("mainContent"),
        clips: $("clipsPage"),
        messages: $("messagesPage"),
        search: $("searchPage"),
        groups: $("groupsPage"),
        leaderboard: $("leaderboardPage"),
        profile: $("profilePage")
    };

    Object.values(pages).forEach(hide);

    if (!pages[page]) {
        page = "home";
    }

    show(pages[page]);

    currentPage = page;

    document.querySelectorAll(".nav-item").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.page === page
        );
    });

    hide($("accountMenu"));
    hide($("searchPanel"));

    if (page === "profile") {
        loadProfilePosts();
    }

    if (page === "groups") {
        loadGroups();
    }

    if (page === "leaderboard") {
        loadLeaderboard();
    }

    window.scrollTo({
        top: 0,
        behavior: "smooth"
    });
}


// ============================================================
// 28. SEARCH
// ============================================================

function openSearch() {
    show($("searchPanel"));

    const input = $("communitySearch");

    if (input) {
        input.focus();
    }
}

function closeSearch() {
    hide($("searchPanel"));
}

function searchCommunity(value) {
    const term = value.trim().toLowerCase();

    if (!term) {
        renderPosts();
        return;
    }

    const results = currentPosts.filter(post => {
        const content = (post.content || "").toLowerCase();
        const name = (post.authorName || "").toLowerCase();
        const username = (post.authorUsername || "").toLowerCase();

        return (
            content.includes(term) ||
            name.includes(term) ||
            username.includes(term)
        );
    });

    const originalPosts = currentPosts;

    currentPosts = results;
    renderPosts();

    currentPosts = originalPosts;
}


// ============================================================
// 29. FILTERS
// ============================================================

function setFeedFilter(filter) {
    currentFilter = filter;

    document.querySelectorAll("[data-filter]").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.filter === filter
        );
    });

    renderPosts();
}


// ============================================================
// 30. ACCOUNT MENU
// ============================================================

function toggleAccountMenu() {
    const menu = $("accountMenu");

    if (!menu) return;

    if (menu.hidden) {
        show(menu);
    } else {
        hide(menu);
    }
}


// ============================================================
// 31. LOGOUT
// ============================================================

async function logout() {
    const confirmed = confirm("Are you sure you want to sign out?");

    if (!confirmed) return;

    try {
        await signOut(auth);

        showToast("Signing out...");

    } catch (error) {
        console.error("Logout error:", error);
        showToast("Unable to sign out.");
    }
}


// ============================================================
// 32. DELEGATED POST ACTIONS
// ============================================================

document.addEventListener("click", async (event) => {
    const postButton = event.target.closest("[data-post-action]");

    if (!postButton) return;

    const action = postButton.dataset.postAction;
    const postId = postButton.dataset.id;

    if (!postId) return;

    if (action === "like") {
        await toggleLike(postId);
    }

    if (action === "comment") {
        await addComment(postId);
    }

    if (action === "share") {
        await sharePost(postId);
    }

    if (action === "delete") {
        await deletePost(postId);
    }

    if (action === "report") {
        showToast("Thank you. Reporting will be available soon.");
    }
});


// ============================================================
// 33. DELEGATED STORY ACTIONS
// ============================================================

document.addEventListener("click", async (event) => {
    const storyButton = event.target.closest("[data-story-id]");

    if (!storyButton) return;

    await viewStory(storyButton.dataset.storyId);
});


// ============================================================
// 34. DELEGATED GROUP ACTIONS
// ============================================================

document.addEventListener("click", async (event) => {
    const groupButton = event.target.closest("[data-group-action]");

    if (!groupButton) return;

    await toggleGroupMembership(
        groupButton.dataset.id,
        groupButton.dataset.groupAction
    );
});


// ============================================================
// 35. CREATE BUTTON ACTIONS
// ============================================================

document.addEventListener("click", (event) => {
    const actionButton = event.target.closest("[data-action]");

    if (!actionButton) return;

    const action = actionButton.dataset.action;

    if (["post", "story", "group"].includes(action)) {
        event.preventDefault();

        openCreateModal(action);
    }
});


// ============================================================
// 36. EVENT LISTENERS
// ============================================================

function attachEventListeners() {

    // Header create button
    $("openComposer")?.addEventListener("click", () => {
        openCreateModal("post");
    });


    // Header search
    $("searchToggle")?.addEventListener("click", openSearch);

    $("closeSearch")?.addEventListener("click", closeSearch);

    $("exploreSearchButton")?.addEventListener("click", () => {
        navigateTo("search");
        openSearch();
    });


    // Search input
    $("communitySearch")?.addEventListener("input", event => {
        searchCommunity(event.target.value);
    });


    // Account menu
    $("accountToggle")?.addEventListener("click", toggleAccountMenu);

    $("profileMenuBtn")?.addEventListener("click", () => {
        hide($("accountMenu"));
        navigateTo("profile");
    });

    $("settingsBtn")?.addEventListener("click", () => {
        hide($("accountMenu"));
        openEditProfile();
    });

    $("logoutBtn")?.addEventListener("click", logout);


    // Profile editing
    $("editProfileBtn")?.addEventListener("click", openEditProfile);

    $("closeEditProfile")?.addEventListener("click", closeEditProfile);

    $("editProfileForm")?.addEventListener(
        "submit",
        saveProfileChanges
    );


    // Create modal
    $("closeCreateModal")?.addEventListener(
        "click",
        closeCreateModal
    );

    $("createForm")?.addEventListener(
        "submit",
        handleCreateSubmit
    );


    // Close create modal by clicking backdrop
    $("createModal")?.addEventListener("click", event => {
        if (event.target.classList.contains("create-modal-backdrop")) {
            closeCreateModal();
        }
    });


    // Username form
    $("usernameForm")?.addEventListener("submit", async event => {
        event.preventDefault();

        const input = $("newUsername");
        const errorElement = $("usernameError");
        const button = $("saveUsernameBtn");

        const username = input.value.trim();

        errorElement.textContent = "";

        if (!usernameIsValid(username)) {
            errorElement.textContent =
                "Use 3–20 letters, numbers, dots or underscores.";
            return;
        }

        button.disabled = true;
        button.textContent = "Creating...";

        try {
            await saveUsername(username);

        } catch (error) {
            console.error("Username error:", error);

            errorElement.textContent =
                error.message || "Unable to create username.";

        } finally {
            button.disabled = false;
            button.textContent = "Create username";
        }
    });


    // Feed filters
    document.querySelectorAll("[data-filter]").forEach(button => {
        button.addEventListener("click", () => {
            setFeedFilter(button.dataset.filter);
        });
    });


    // Filter toggle
    $("filterToggle")?.addEventListener("click", () => {
        const filters = $("feedFilters");

        if (filters) {
            filters.hidden = !filters.hidden;
        }
    });


    // Main navigation
    document.querySelectorAll(".nav-item").forEach(button => {
        button.addEventListener("click", () => {
            navigateTo(button.dataset.page);
        });
    });


    // Load more
    $("loadMorePosts")?.addEventListener("click", () => {
        showToast("You've reached the available posts.");
    });


    // Notifications
    $("notificationBtn")?.addEventListener("click", () => {
        showToast("Notifications will be available soon.");
    });


    // Escape key
    document.addEventListener("keydown", event => {
        if (event.key === "Escape") {
            closeCreateModal();
            closeEditProfile();
            closeSearch();
            hide($("accountMenu"));
        }
    });


    // Outside click closes account menu
    document.addEventListener("click", event => {
        const menu = $("accountMenu");
        const toggle = $("accountToggle");

        if (
            menu &&
            !menu.hidden &&
            !menu.contains(event.target) &&
            !toggle?.contains(event.target)
        ) {
            hide(menu);
        }
    });
}


// ============================================================
// 37. AUTHENTICATION STATE
// ============================================================

function startAuthentication() {
    onAuthStateChanged(auth, async (user) => {

        currentUser = user;

        hide($("communityApp"));
        hide($("authRequired"));
        show($("communityAccessLoader"));

        if (!user) {
            currentProfile = null;

            if (unsubscribePosts) unsubscribePosts();
            if (unsubscribeStories) unsubscribeStories();
            if (unsubscribeUser) unsubscribeUser();

            hide($("communityAccessLoader"));
            show($("authRequired"));

            return;
        }

        try {
            await loadUserProfile(user);

            hide($("communityAccessLoader"));

            if (!currentProfile.username) {
                show($("communityApp"));
                showUsernameModal();

                return;
            }

            show($("communityApp"));

            await initializeCommunity();

        } catch (error) {
            console.error("Community initialization error:", error);

            hide($("communityAccessLoader"));
            show($("communityApp"));

            showToast(
                "There was a problem loading your community profile."
            );
        }
    });
}


// ============================================================
// 38. START APPLICATION
// ============================================================

attachEventListeners();

startAuthentication();


// ============================================================
// END OF IQRANIX COMMUNITY JAVASCRIPT
// ============================================================
