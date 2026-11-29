
/* ============================================================
   IQRANIX COMMUNITY
   Complete Community JavaScript
   Firebase JS SDK 12.17.1

   Requires:
   - community.html
   - community.css
   - firebase-config.js

   Existing Firebase exports:
   - auth
   - db
============================================================ */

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
    onSnapshot,
    serverTimestamp,
    runTransaction,
    arrayUnion,
    arrayRemove,
    increment,
    Timestamp
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


// ============================================================
// ELEMENT HELPERS
// ============================================================

const $ = id => document.getElementById(id);

const loader = $("communityAccessLoader");
const authRequired = $("authRequired");
const communityApp = $("communityApp");

const usernameModal = $("usernameModal");
const usernameForm = $("usernameForm");

const createModal = $("createModal");
const createForm = $("createForm");

const editProfileModal = $("editProfileModal");
const editProfileForm = $("editProfileForm");

const storyModal = $("storyModal");


// ============================================================
// APPLICATION STATE
// ============================================================

let currentUser = null;
let currentProfile = null;

let allPosts = [];
let allStories = [];
let allGroups = [];
let allUsers = [];

let activeCreateType = "post";
let activePage = "home";

let unsubscribeFunctions = [];
let toastTimer = null;


// ============================================================
// GENERAL HELPERS
// ============================================================

function show(element) {
    if (element) element.hidden = false;
}

function hide(element) {
    if (element) element.hidden = true;
}

function escapeHTML(value = "") {
    return String(value).replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[character]);
}

function getInitials(name = "Member") {
    return String(name)
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map(part => part[0] || "")
        .join("")
        .toUpperCase() || "IQ";
}

function safeImageURL(value) {
    if (!value) return "";

    try {
        const url = new URL(value);

        return ["https:", "http:"].includes(url.protocol)
            ? url.href
            : "";
    } catch {
        return "";
    }
}

function getDateValue(value) {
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

function formatTime(value) {
    const timestamp = getDateValue(value);

    if (!timestamp) return "Just now";

    const minutes = Math.floor(
        (Date.now() - timestamp) / 60000
    );

    if (minutes < 1) return "Just now";
    if (minutes < 60) return `${minutes}m ago`;

    const hours = Math.floor(minutes / 60);

    if (hours < 24) return `${hours}h ago`;

    const days = Math.floor(hours / 24);

    if (days < 7) return `${days}d ago`;

    return new Date(timestamp).toLocaleDateString();
}

function showToast(message) {
    const toast = $("toast");
    if (!toast) return;

    toast.textContent = message;
    toast.classList.add("show");

    clearTimeout(toastTimer);

    toastTimer = setTimeout(() => {
        toast.classList.remove("show");
    }, 3000);
}

function showError(element, message) {
    if (!element) return;

    element.textContent = message;
    show(element);
}

function clearError(element) {
    if (!element) return;

    element.textContent = "";
    hide(element);
}

function setLoading(button, loading, text = "Please wait...") {
    if (!button) return;

    if (loading) {
        button.dataset.originalText = button.textContent;
        button.disabled = true;
        button.textContent = text;
    } else {
        button.disabled = false;

        if (button.dataset.originalText) {
            button.textContent = button.dataset.originalText;
            delete button.dataset.originalText;
        }
    }
}

function profileName() {
    return currentProfile?.displayName ||
        currentUser?.displayName ||
        "IQRANIX Member";
}

function profileUsername() {
    return currentProfile?.username || "member";
}

function profileAvatar() {
    return currentProfile?.avatar ||
        currentProfile?.photoURL ||
        currentUser?.photoURL ||
        "";
}

function avatarHTML(name, image, extra = "") {
    const url = safeImageURL(image);

    if (url) {
        return `
            <div class="avatar ${extra}">
                <img
                    src="${escapeHTML(url)}"
                    alt="${escapeHTML(name || "Member")}"
                    loading="lazy"
                    referrerpolicy="no-referrer"
                >
            </div>
        `;
    }

    return `
        <div class="avatar ${extra}">
            ${escapeHTML(getInitials(name))}
        </div>
    `;
}

function updateAvatar(element, name, image) {
    if (!element) return;

    const url = safeImageURL(image);

    if (url) {
        element.innerHTML = `
            <img
                src="${escapeHTML(url)}"
                alt="${escapeHTML(name)}"
                loading="lazy"
                referrerpolicy="no-referrer"
            >
        `;
    } else {
        element.textContent = getInitials(name);
    }
}


// ============================================================
// AUTHENTICATION
// ============================================================

onAuthStateChanged(auth, async user => {
    stopListeners();

    currentUser = user;
    currentProfile = null;

    if (!user) {
        hide(loader);
        hide(communityApp);
        hide(usernameModal);
        show(authRequired);
        return;
    }

    hide(authRequired);
    hide(communityApp);
    show(loader);

    try {
        await loadProfile(user);

        hide(loader);

        if (!currentProfile.username) {
            show(usernameModal);
            return;
        }

        hide(usernameModal);
        show(communityApp);

        updateProfileUI();
        startListeners();

    } catch (error) {
        console.error("Authentication/profile error:", error);

        hide(loader);
        hide(communityApp);

        showToast(
            "Could not load your profile. Check your connection and Firebase permissions."
        );
    }
});


// ============================================================
// LOAD USER PROFILE
// ============================================================

async function loadProfile(user) {
    const userRef = doc(db, "users", user.uid);
    const snapshot = await getDoc(userRef);

    if (snapshot.exists()) {
        currentProfile = {
            ...snapshot.data(),
            uid: user.uid
        };

        return;
    }

    const newProfile = {
        uid: user.uid,
        displayName: user.displayName || "IQRANIX Member",
        email: user.email || "",
        avatar: user.photoURL || "",
        photoURL: user.photoURL || "",
        bio: "Welcome to my IQRANIX profile.",
        username: "",
        usernameLower: "",
        followers: [],
        following: [],
        points: 0,
        postCount: 0,
        createdAt: serverTimestamp()
    };

    await setDoc(userRef, newProfile);

    currentProfile = {
        ...newProfile,
        uid: user.uid
    };
}


// ============================================================
// USERNAME REGISTRATION
// ============================================================

usernameForm?.addEventListener("submit", async event => {
    event.preventDefault();

    if (!currentUser) return;

    const errorElement = $("usernameError");
    const button = $("saveUsernameBtn");

    clearError(errorElement);

    const username = $("usernameInput")
        .value
        .trim()
        .replace(/^@/, "")
        .toLowerCase();

    if (!/^[a-z0-9._]{3,20}$/.test(username)) {
        showError(
            errorElement,
            "Use 3–20 characters: letters, numbers, dots or underscores."
        );
        return;
    }

    setLoading(button, true, "Checking username...");

    try {
        const userRef = doc(db, "users", currentUser.uid);
        const usernameRef = doc(db, "usernames", username);

        await runTransaction(db, async transaction => {
            const userSnapshot = await transaction.get(userRef);
            const usernameSnapshot = await transaction.get(usernameRef);

            if (usernameSnapshot.exists()) {
                if (usernameSnapshot.data().uid !== currentUser.uid) {
                    throw new Error("USERNAME_TAKEN");
                }
            }

            const existing = userSnapshot.exists()
                ? userSnapshot.data()
                : {};

            transaction.set(usernameRef, {
                uid: currentUser.uid,
                username,
                createdAt: serverTimestamp()
            });

            transaction.set(userRef, {
                ...existing,
                uid: currentUser.uid,
                displayName:
                    existing.displayName ||
                    currentUser.displayName ||
                    "IQRANIX Member",
                email: currentUser.email || "",
                avatar: existing.avatar || currentUser.photoURL || "",
                username,
                usernameLower: username,
                followers: existing.followers || [],
                following: existing.following || [],
                points: existing.points || 0,
                postCount: existing.postCount || 0
            }, { merge: true });
        });

        currentProfile = {
            ...currentProfile,
            username,
            usernameLower: username
        };

        hide(usernameModal);
        show(communityApp);

        updateProfileUI();
        startListeners();

        showToast("Welcome to IQRANIX Community!");

    } catch (error) {
        console.error("Username registration error:", error);

        if (error.message === "USERNAME_TAKEN") {
            showError(errorElement, "That username is already taken.");
        } else {
            showError(
                errorElement,
                "Could not save username. Check your Firestore rules."
            );
        }
    } finally {
        setLoading(button, false);
    }
});


// ============================================================
// UPDATE PROFILE DISPLAY
// ============================================================

function updateProfileUI() {
    if (!currentProfile) return;

    const name = profileName();
    const username = profileUsername();
    const avatar = profileAvatar();

    const followers = currentProfile.followers?.length || 0;
    const following = currentProfile.following?.length || 0;
    const posts = Number(currentProfile.postCount || 0);

    const values = {
        welcomeName: name,
        sidebarName: name,
        sidebarUsername: `@${username}`,
        summaryName: name,
        summaryUsername: `@${username}`,
        profileName: name,
        profileUsername: `@${username}`,
        profileBio: currentProfile.bio || "Welcome to my IQRANIX profile.",
        summaryPosts: posts,
        summaryFollowers: followers,
        summaryFollowing: following,
        profilePostCount: posts,
        profileFollowerCount: followers,
        profileFollowingCount: following
    };

    Object.entries(values).forEach(([id, value]) => {
        const element = $(id);
        if (element) element.textContent = value;
    });

    updateAvatar($("sidebarAvatar"), name, avatar);
    updateAvatar($("composerAvatar"), name, avatar);
    updateAvatar($("summaryAvatar"), name, avatar);
    updateAvatar($("profileAvatar"), name, avatar);
    updateAvatar($("mobileProfileBtn"), name, avatar);
}


// ============================================================
// REAL-TIME FIRESTORE LISTENERS
// ============================================================

function stopListeners() {
    unsubscribeFunctions.forEach(unsubscribe => {
        try {
            unsubscribe();
        } catch (error) {
            console.warn(error);
        }
    });

    unsubscribeFunctions = [];
}

function startListeners() {
    stopListeners();

    listenPosts();
    listenStories();
    listenGroups();
    listenUsers();
}

function listenPosts() {
    const unsubscribe = onSnapshot(
        collection(db, "posts"),

        snapshot => {
            allPosts = snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }));

            allPosts.sort((a, b) =>
                getDateValue(b.createdAt) -
                getDateValue(a.createdAt)
            );

            renderFeed();
            renderExplore();
            renderProfilePosts();
        },

        error => {
            console.error("Posts listener:", error);

            $("feedContainer").innerHTML =
                `<div class="empty-state">Unable to load posts. Check Firestore permissions.</div>`;
        }
    );

    unsubscribeFunctions.push(unsubscribe);
}

function listenStories() {
    const unsubscribe = onSnapshot(
        collection(db, "stories"),

        snapshot => {
            const now = Date.now();

            allStories = snapshot.docs
                .map(item => ({
                    id: item.id,
                    ...item.data()
                }))
                .filter(story => {
                    const expiry = getDateValue(story.expiresAt);
                    return !expiry || expiry > now;
                });

            allStories.sort((a, b) =>
                getDateValue(b.createdAt) -
                getDateValue(a.createdAt)
            );

            renderStories();
        },

        error => {
            console.error("Stories listener:", error);

            $("storiesContainer").innerHTML =
                `<p class="muted">Stories are unavailable.</p>`;
        }
    );

    unsubscribeFunctions.push(unsubscribe);
}

function listenGroups() {
    const unsubscribe = onSnapshot(
        collection(db, "groups"),

        snapshot => {
            allGroups = snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }));

            allGroups.sort((a, b) =>
                getDateValue(b.createdAt) -
                getDateValue(a.createdAt)
            );

            renderGroups();
        },

        error => {
            console.error("Groups listener:", error);

            $("groupsContainer").innerHTML =
                `<div class="empty-state">Unable to load groups.</div>`;
        }
    );

    unsubscribeFunctions.push(unsubscribe);
}

function listenUsers() {
    const unsubscribe = onSnapshot(
        collection(db, "users"),

        snapshot => {
            allUsers = snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }));

            renderLeaderboard();
            renderExplore();
        },

        error => {
            console.error("Users listener:", error);
        }
    );

    unsubscribeFunctions.push(unsubscribe);
}


// ============================================================
// NAVIGATION
// ============================================================

const pageTitles = {
    home: "Community",
    explore: "Explore",
    groups: "Groups",
    leaderboard: "Leaderboard",
    profile: "My profile"
};

function navigateTo(page) {
    const pages = [
        "home",
        "explore",
        "groups",
        "leaderboard",
        "profile"
    ];

    if (!pages.includes(page)) return;

    activePage = page;

    pages.forEach(name => {
        const section = $(`${name}Page`);

        if (section) {
            section.hidden = name !== page;
        }
    });

    document.querySelectorAll("[data-page]").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.page === page
        );
    });

    $("pageHeading").textContent = pageTitles[page];

    window.scrollTo({
        top: 0,
        behavior: "smooth"
    });

    if (page === "home") renderFeed();
    if (page === "explore") renderExplore();
    if (page === "groups") renderGroups();
    if (page === "leaderboard") renderLeaderboard();
    if (page === "profile") renderProfilePosts();
}

document.addEventListener("click", event => {
    const button = event.target.closest("[data-page]");

    if (!button) return;

    event.preventDefault();
    navigateTo(button.dataset.page);
});


// ============================================================
// COMMUNITY FEED
// ============================================================

function renderFeed() {
    const container = $("feedContainer");
    if (!container) return;

    const filter = $("feedFilter")?.value || "latest";

    let posts = [...allPosts];

    if (filter === "popular") {
        posts.sort((a, b) =>
            (b.likes?.length || 0) -
            (a.likes?.length || 0)
        );
    }

    if (filter === "following") {
        const following = currentProfile?.following || [];

        posts = posts.filter(post =>
            following.includes(post.authorId) ||
            post.authorId === currentUser?.uid
        );
    }

    if (!posts.length) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-symbol">✦</div>
                <h3>No posts yet</h3>
                <p>Be the first to share something beneficial.</p>
                <button class="primary-button" id="emptyCreatePost">
                    Create a post
                </button>
            </div>
        `;
        return;
    }

    container.innerHTML = posts.map(postHTML).join("");
}

$("feedFilter")?.addEventListener("change", renderFeed);


// ============================================================
// POST CARD
// ============================================================

function postHTML(post) {
    const name = post.authorName || "IQRANIX Member";
    const username = post.authorUsername || "member";
    const likes = post.likes || [];
    const liked = likes.includes(currentUser?.uid);
    const isOwner = post.authorId === currentUser?.uid;

    const comments = Number(
        post.commentCount ?? post.commentsCount ?? 0
    );

    return `
        <article class="panel post-card"
            data-post-id="${escapeHTML(post.id)}">

            <div class="post-header">
                ${avatarHTML(name, post.authorAvatar)}

                <div class="post-author">
                    <strong>${escapeHTML(name)}</strong>
                    <span>@${escapeHTML(username)} · ${formatTime(post.createdAt)}</span>
                </div>

                ${isOwner ? `
                    <button
                        class="post-menu-button"
                        data-action="delete"
                        data-id="${escapeHTML(post.id)}"
                        aria-label="Delete post"
                    >⋯</button>
                ` : ""}
            </div>

            <div class="post-content">${escapeHTML(post.content || "").replace(/\n/g, "<br>")}</div>

            <div class="post-stats">
                <span>${likes.length} likes</span>
                <span>${comments} comments</span>
            </div>

            <div class="post-actions">
                <button
                    class="post-action ${liked ? "liked" : ""}"
                    data-action="like"
                    data-id="${escapeHTML(post.id)}"
                >
                    ${liked ? "♥ Liked" : "♡ Like"}
                </button>

                <button
                    class="post-action"
                    data-action="comments"
                    data-id="${escapeHTML(post.id)}"
                >
                    ◯ Comment
                </button>

                <button
                    class="post-action"
                    data-action="share"
                    data-id="${escapeHTML(post.id)}"
                >
                    ↗ Share
                </button>
            </div>

            <div class="comment-area"
                id="comments-${escapeHTML(post.id)}"
                hidden>

                <div class="comment-list"
                    id="commentList-${escapeHTML(post.id)}">
                </div>

                <form class="comment-form"
                    data-comment-form="${escapeHTML(post.id)}">

                    <input
                        name="comment"
                        type="text"
                        maxlength="1000"
                        placeholder="Write a comment..."
                        required
                    >

                    <button type="submit">Send</button>
                </form>
            </div>
        </article>
    `;
}


// ============================================================
// OPEN CREATE MODAL
// ============================================================

function openCreateModal(type = "post") {
    activeCreateType = type;

    clearError($("createError"));
    createForm?.reset();

    show(createModal);

    document.querySelectorAll("[data-create-type]").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.createType === type
        );
    });

    hide($("postFields"));
    hide($("storyFields"));
    hide($("groupFields"));

    if (type === "post") {
        show($("postFields"));
        $("createModalTitle").textContent = "Create a post";
        $("publishBtn").textContent = "Publish post";
    }

    if (type === "story") {
        show($("storyFields"));
        $("createModalTitle").textContent = "Share a story";
        $("publishBtn").textContent = "Publish story";
    }

    if (type === "group") {
        show($("groupFields"));
        $("createModalTitle").textContent = "Create a group";
        $("publishBtn").textContent = "Create group";
    }
}


// ============================================================
// CREATE BUTTONS
// ============================================================

$("composerOpenBtn")?.addEventListener("click", () =>
    openCreateModal("post")
);

$("composerPostBtn")?.addEventListener("click", () =>
    openCreateModal("post")
);

$("mobileCreateBtn")?.addEventListener("click", () =>
    openCreateModal("post")
);

$("mobileNavCreate")?.addEventListener("click", () =>
    openCreateModal("post")
);

$("createStoryBtn")?.addEventListener("click", () =>
    openCreateModal("story")
);

$("createGroupBtn")?.addEventListener("click", () =>
    openCreateModal("group")
);

document.querySelectorAll("[data-create-type]").forEach(button => {
    button.addEventListener("click", () => {
        openCreateModal(button.dataset.createType);
    });
});


// ============================================================
// CREATE FORM SUBMISSION
// ============================================================

createForm?.addEventListener("submit", async event => {
    event.preventDefault();

    if (!currentUser || !currentProfile?.username) {
        showToast("Complete your username setup first.");
        return;
    }

    const button = $("publishBtn");

    clearError($("createError"));
    setLoading(button, true, "Publishing...");

    try {
        if (activeCreateType === "post") {
            await createPost();
        } else if (activeCreateType === "story") {
            await createStory();
        } else if (activeCreateType === "group") {
            await createGroup();
        }

        hide(createModal);
        createForm.reset();

    } catch (error) {
        console.error("Create content error:", error);

        showError(
            $("createError"),
            error.message || "Could not publish. Please try again."
        );
    } finally {
        setLoading(button, false);
    }
});


// ============================================================
// CREATE POST
// ============================================================

async function createPost() {
    const content = $("postText").value.trim();

    if (!content) {
        throw new Error("Write something before publishing.");
    }

    if (content.length > 3000) {
        throw new Error("Your post is too long.");
    }

    await addDoc(collection(db, "posts"), {
        authorId: currentUser.uid,
        authorName: profileName(),
        authorUsername: profileUsername(),
        authorAvatar: profileAvatar(),
        content,
        likes: [],
        commentCount: 0,
        createdAt: serverTimestamp()
    });

    await updateDoc(doc(db, "users", currentUser.uid), {
        postCount: increment(1),
        points: increment(5)
    });

    currentProfile.postCount =
        Number(currentProfile.postCount || 0) + 1;

    currentProfile.points =
        Number(currentProfile.points || 0) + 5;

    updateProfileUI();

    showToast("Your post has been published!");
}


// ============================================================
// CREATE STORY
// ============================================================

async function createStory() {
    const text = $("storyText").value.trim();

    if (!text) {
        throw new Error("Write something for your story.");
    }

    if (text.length > 500) {
        throw new Error("Your story is too long.");
    }

    await addDoc(collection(db, "stories"), {
        ownerId: currentUser.uid,
        ownerName: profileName(),
        ownerUsername: profileUsername(),
        ownerAvatar: profileAvatar(),
        text,
        viewers: [],
        createdAt: serverTimestamp(),
        expiresAt: Timestamp.fromDate(
            new Date(Date.now() + 24 * 60 * 60 * 1000)
        )
    });

    showToast("Your story has been shared!");
}


// ============================================================
// CREATE GROUP
// ============================================================

async function createGroup() {
    const name = $("groupName").value.trim();
    const description = $("groupDescription").value.trim();
    const category = $("groupCategory").value;

    if (name.length < 3) {
        throw new Error("Group name must have at least 3 characters.");
    }

    await addDoc(collection(db, "groups"), {
        name,
        description,
        category,
        creatorId: currentUser.uid,
        creatorName: profileName(),
        creatorUsername: profileUsername(),
        members: [currentUser.uid],
        memberCount: 1,
        createdAt: serverTimestamp()
    });

    showToast("Your group has been created!");

    navigateTo("groups");
}


// ============================================================
// STORIES DISPLAY
// ============================================================

function renderStories() {
    const container = $("storiesContainer");
    if (!container) return;

    const myStories = allStories.filter(
        story => story.ownerId === currentUser?.uid
    );

    const otherStories = allStories.filter(
        story => story.ownerId !== currentUser?.uid
    );

    container.innerHTML = `
        <button class="story-item" id="storyAddButton">
            <div class="story-ring">
                <div class="story-ring-inner">
                    <span class="story-add-icon">＋</span>
                </div>
            </div>
            <span class="story-name">Your story</span>
        </button>

        ${myStories.map(storyCardHTML).join("")}
        ${otherStories.map(storyCardHTML).join("")}
    `;

    $("storyAddButton")?.addEventListener("click", () =>
        openCreateModal("story")
    );

    container.querySelectorAll("[data-story-id]").forEach(button => {
        button.addEventListener("click", () => {
            openStory(button.dataset.storyId);
        });
    });
}

function storyCardHTML(story) {
    const name = story.ownerName || "Member";

    return `
        <button class="story-item"
            data-story-id="${escapeHTML(story.id)}">

            <div class="story-ring">
                <div class="story-ring-inner">
                    ${avatarHTML(name, story.ownerAvatar)}
                </div>
            </div>

            <span class="story-name">${escapeHTML(name)}</span>
        </button>
    `;
}

function openStory(storyId) {
    const story = allStories.find(item => item.id === storyId);

    if (!story) return;

    $("storyViewerContent").innerHTML = `
        <div class="story-viewer-header">
            ${avatarHTML(story.ownerName, story.ownerAvatar)}
            <div>
                <strong>${escapeHTML(story.ownerName || "Member")}</strong>
                <p>@${escapeHTML(story.ownerUsername || "member")} · ${formatTime(story.createdAt)}</p>
            </div>
        </div>

        <div class="story-viewer-text">
            ${escapeHTML(story.text || "").replace(/\n/g, "<br>")}
        </div>
    `;

    show(storyModal);

    if (
        story.ownerId !== currentUser.uid &&
        !(story.viewers || []).includes(currentUser.uid)
    ) {
        updateDoc(doc(db, "stories", storyId), {
            viewers: arrayUnion(currentUser.uid)
        }).catch(error => {
            console.warn("Story view update:", error);
        });
    }
}


// ============================================================
// POST ACTIONS
// ============================================================

document.addEventListener("click", async event => {
    const button = event.target.closest("[data-action]");

    if (!button) return;

    const action = button.dataset.action;
    const id = button.dataset.id;

    if (action === "like") await toggleLike(id);
    if (action === "comments") await toggleComments(id);
    if (action === "delete") await deletePost(id);
    if (action === "share") await sharePost(id);
});

async function toggleLike(postId) {
    const post = allPosts.find(item => item.id === postId);

    if (!post || !currentUser) return;

    const liked = (post.likes || []).includes(currentUser.uid);

    try {
        await updateDoc(doc(db, "posts", postId), {
            likes: liked
                ? arrayRemove(currentUser.uid)
                : arrayUnion(currentUser.uid)
        });
    } catch (error) {
        console.error("Like error:", error);
        showToast("Could not update like.");
    }
}

async function deletePost(postId) {
    const post = allPosts.find(item => item.id === postId);

    if (!post || post.authorId !== currentUser.uid) {
        showToast("You cannot delete this post.");
        return;
    }

    if (!confirm("Are you sure you want to delete this post?")) {
        return;
    }

    try {
        await deleteDoc(doc(db, "posts", postId));

        await updateDoc(doc(db, "users", currentUser.uid), {
            postCount: increment(-1)
        });

        currentProfile.postCount = Math.max(
            0,
            Number(currentProfile.postCount || 0) - 1
        );

        updateProfileUI();

        showToast("Post deleted.");

    } catch (error) {
        console.error("Delete post error:", error);
        showToast("Could not delete post.");
    }
}

async function sharePost(postId) {
    const post = allPosts.find(item => item.id === postId);

    if (!post) return;

    const text =
        `${post.authorName || "Member"} shared on IQRANIX Community:\n\n` +
        `${post.content || ""}`;

    try {
        if (navigator.share) {
            await navigator.share({
                title: "IQRANIX Community",
                text,
                url: window.location.href
            });
        } else if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(
                `${text}\n\n${window.location.href}`
            );

            showToast("Post copied.");
        } else {
            showToast("Sharing is unavailable in this browser.");
        }
    } catch (error) {
        if (error.name !== "AbortError") {
            console.error("Share error:", error);
            showToast("Could not share post.");
        }
    }
}


// ============================================================
// COMMENTS
// ============================================================

async function toggleComments(postId) {
    const area = $(`comments-${postId}`);

    if (!area) return;

    if (!area.hidden) {
        hide(area);
        return;
    }

    show(area);
    await loadComments(postId);
}

async function loadComments(postId) {
    const container = $(`commentList-${postId}`);

    if (!container) return;

    container.innerHTML = `<p class="muted">Loading comments...</p>`;

    try {
        const snapshot = await getDocs(
            collection(db, "posts", postId, "comments")
        );

        const comments = snapshot.docs.map(item => ({
            id: item.id,
            ...item.data()
        }));

        comments.sort((a, b) =>
            getDateValue(a.createdAt) -
            getDateValue(b.createdAt)
        );

        if (!comments.length) {
            container.innerHTML =
                `<p class="muted">No comments yet. Start the conversation.</p>`;
            return;
        }

        container.innerHTML = comments.map(comment => `
            <div class="comment">
                ${avatarHTML(
                    comment.displayName || comment.username || "Member",
                    comment.avatar
                )}

                <div class="comment-content">
                    <strong>${escapeHTML(
                        comment.displayName || comment.username || "Member"
                    )}</strong>

                    <p>${escapeHTML(comment.content || "")}</p>
                    <small>${formatTime(comment.createdAt)}</small>
                </div>
            </div>
        `).join("");

    } catch (error) {
        console.error("Comments error:", error);

        container.innerHTML =
            `<p class="muted">Could not load comments.</p>`;
    }
}

document.addEventListener("submit", async event => {
    const form = event.target.closest("[data-comment-form]");

    if (!form) return;

    event.preventDefault();

    const postId = form.dataset.commentForm;
    const input = form.querySelector('[name="comment"]');
    const content = input.value.trim();

    if (!content) return;

    const button = form.querySelector("button");
    button.disabled = true;

    try {
        await addDoc(
            collection(db, "posts", postId, "comments"),
            {
                uid: currentUser.uid,
                username: profileUsername(),
                displayName: profileName(),
                avatar: profileAvatar(),
                content,
                createdAt: serverTimestamp()
            }
        );

        await updateDoc(doc(db, "posts", postId), {
            commentCount: increment(1)
        });

        input.value = "";

        await loadComments(postId);

        showToast("Comment added.");

    } catch (error) {
        console.error("Comment submission error:", error);
        showToast("Could not add comment.");
    } finally {
        button.disabled = false;
    }
});


// ============================================================
// EXPLORE
// ============================================================

function renderExplore() {
    const container = $("exploreResults");
    if (!container) return;

    const search = $("exploreSearch")
        ?.value
        .trim()
        .toLowerCase() || "";

    const matchingPosts = allPosts.filter(post => {
        const content = (post.content || "").toLowerCase();
        const name = (post.authorName || "").toLowerCase();
        const username = (post.authorUsername || "").toLowerCase();

        return !search ||
            content.includes(search) ||
            name.includes(search) ||
            username.includes(search);
    });

    const matchingUsers = search
        ? allUsers.filter(user => {
            const name = (user.displayName || "").toLowerCase();
            const username = (user.username || "").toLowerCase();

            return user.uid !== currentUser?.uid &&
                (name.includes(search) || username.includes(search));
        })
        : [];

    let html = "";

    if (matchingUsers.length) {
        html += `
            <div class="explore-section-heading">
                <h3>People</h3>
            </div>

            <div class="explore-people-list">
                ${matchingUsers.slice(0, 10).map(user => `
                    <div class="panel explore-person">
                        ${avatarHTML(
                            user.displayName || "Member",
                            user.avatar || user.photoURL
                        )}

                        <div>
                            <strong>${escapeHTML(user.displayName || "Member")}</strong>
                            <p>@${escapeHTML(user.username || "member")}</p>
                        </div>
                    </div>
                `).join("")}
            </div>
        `;
    }

    html += `
        <div class="explore-section-heading">
            <h3>Posts</h3>
        </div>
    `;

    html += matchingPosts.length
        ? matchingPosts.map(postHTML).join("")
        : `<div class="empty-state"><h3>No matching posts</h3><p>Try another search.</p></div>`;

    container.innerHTML = html;
}

$("exploreSearchBtn")?.addEventListener("click", renderExplore);

$("exploreSearch")?.addEventListener("input", renderExplore);

$("exploreSearch")?.addEventListener("keydown", event => {
    if (event.key === "Enter") {
        event.preventDefault();
        renderExplore();
    }
});


// ============================================================
// GROUPS DISPLAY
// ============================================================

function renderGroups() {
    const container = $("groupsContainer");
    if (!container) return;

    if (!allGroups.length) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-symbol">◉</div>
                <h3>No groups yet</h3>
                <p>Create the first community group.</p>
                <button class="primary-button" id="emptyCreateGroup">
                    Create a group
                </button>
            </div>
        `;
        return;
    }

    container.innerHTML = allGroups.map(group => {
        const members = group.members || [];
        const joined = members.includes(currentUser?.uid);

        return `
            <article class="panel group-card">
                <div class="group-icon">✦</div>

                <div class="group-meta">
                    <span>${escapeHTML(group.category || "Community")}</span>
                </div>

                <h3>${escapeHTML(group.name || "Community group")}</h3>

                <p>${escapeHTML(
                    group.description || "A place to connect and learn."
                )}</p>

                <div class="group-footer">
                    <span>${members.length} members</span>

                    <button
                        class="${joined ? "outline-button" : "primary-button"}"
                        data-group-action="${joined ? "leave" : "join"}"
                        data-group-id="${escapeHTML(group.id)}"
                    >
                        ${joined ? "Joined" : "Join group"}
                    </button>
                </div>
            </article>
        `;
    }).join("");
}


// ============================================================
// JOIN / LEAVE GROUP
// ============================================================

document.addEventListener("click", async event => {
    const button = event.target.closest("[data-group-action]");

    if (!button) return;

    const groupId = button.dataset.groupId;
    const action = button.dataset.groupAction;

    const group = allGroups.find(item => item.id === groupId);

    if (!group || !currentUser) return;

    const joined = (group.members || []).includes(currentUser.uid);

    if (action === "join" && joined) return;
    if (action === "leave" && !joined) return;

    button.disabled = true;

    try {
        await updateDoc(doc(db, "groups", groupId), {
            members: action === "join"
                ? arrayUnion(currentUser.uid)
                : arrayRemove(currentUser.uid),

            memberCount: increment(action === "join" ? 1 : -1)
        });

        showToast(
            action === "join"
                ? "You joined the group."
                : "You left the group."
        );

    } catch (error) {
        console.error("Group membership error:", error);
        showToast("Could not update group membership.");
    } finally {
        button.disabled = false;
    }
});


// ============================================================
// LEADERBOARD
// ============================================================

function renderLeaderboard() {
    const container = $("leaderboardContainer");
    if (!container) return;

    const ranked = [...allUsers]
        .sort((a, b) =>
            Number(b.points || 0) - Number(a.points || 0)
        )
        .slice(0, 50);

    if (!ranked.length) {
        container.innerHTML =
            `<div class="empty-state">No leaderboard members yet.</div>`;
        return;
    }

    container.innerHTML = ranked.map((user, index) => `
        <div class="leaderboard-row">
            <div class="rank-number">${index + 1}</div>

            ${avatarHTML(
                user.displayName || "Member",
                user.avatar || user.photoURL
            )}

            <div class="leaderboard-person">
                <strong>${escapeHTML(user.displayName || "Member")}</strong>
                <span>@${escapeHTML(user.username || "member")}</span>
            </div>

            <div class="points">
                ${Number(user.points || 0)} pts
            </div>
        </div>
    `).join("");
}


// ============================================================
// PROFILE POSTS
// ============================================================

function renderProfilePosts() {
    const container = $("profilePosts");
    if (!container || !currentUser) return;

    const posts = allPosts.filter(
        post => post.authorId === currentUser.uid
    );

    if (!posts.length) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-symbol">✦</div>
                <h3>You haven't posted yet</h3>
                <p>Your contributions will appear here.</p>
                <button class="primary-button" id="profileCreatePost">
                    Create your first post
                </button>
            </div>
        `;
        return;
    }

    container.innerHTML = posts.map(postHTML).join("");
}


// ============================================================
// EDIT PROFILE
// ============================================================

$("editProfileBtn")?.addEventListener("click", () => {
    if (!currentProfile) return;

    $("editName").value = currentProfile.displayName || "";

    $("editAvatar").value =
        currentProfile.avatar ||
        currentProfile.photoURL ||
        "";

    $("editBio").value = currentProfile.bio || "";

    clearError($("editProfileError"));

    show(editProfileModal);
});

editProfileForm?.addEventListener("submit", async event => {
    event.preventDefault();

    if (!currentUser) return;

    const name = $("editName").value.trim();
    const avatar = $("editAvatar").value.trim();
    const bio = $("editBio").value.trim();

    clearError($("editProfileError"));

    if (!name) {
        showError($("editProfileError"), "Enter your display name.");
        return;
    }

    if (name.length > 40 || bio.length > 160) {
        showError($("editProfileError"), "Your details are too long.");
        return;
    }

    if (avatar && !safeImageURL(avatar)) {
        showError(
            $("editProfileError"),
            "Enter a valid HTTP or HTTPS image URL."
        );
        return;
    }

    const button = editProfileForm.querySelector(
        'button[type="submit"]'
    );

    setLoading(button, true, "Saving...");

    try {
        await updateDoc(doc(db, "users", currentUser.uid), {
            displayName: name,
            avatar,
            photoURL: avatar,
            bio
        });

        currentProfile = {
            ...currentProfile,
            displayName: name,
            avatar,
            photoURL: avatar,
            bio
        };

        updateProfileUI();

        hide(editProfileModal);

        showToast("Profile updated successfully.");

    } catch (error) {
        console.error("Profile update error:", error);

        showError(
            $("editProfileError"),
            "Could not update profile. Check Firestore permissions."
        );
    } finally {
        setLoading(button, false);
    }
});


// ============================================================
// MODAL CLOSING
// ============================================================

document.addEventListener("click", event => {
    const closeButton = event.target.closest("[data-close]");

    if (closeButton) {
        hide($(closeButton.dataset.close));
    }

    if (event.target.classList.contains("modal")) {
        hide(event.target);
    }
});

document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
        hide(createModal);
        hide(editProfileModal);
        hide(storyModal);
    }
});


// ============================================================
// EMPTY STATE BUTTONS
// ============================================================

document.addEventListener("click", event => {
    if (event.target.closest("#emptyCreatePost")) {
        openCreateModal("post");
    }

    if (event.target.closest("#emptyCreateGroup")) {
        openCreateModal("group");
    }

    if (event.target.closest("#profileCreatePost")) {
        openCreateModal("post");
    }
});


// ============================================================
// LOGOUT
// ============================================================

$("logoutBtn")?.addEventListener("click", async () => {
    if (!confirm("Are you sure you want to sign out?")) return;

    try {
        stopListeners();
        await signOut(auth);

    } catch (error) {
        console.error("Logout error:", error);
        showToast("Could not sign out.");
    }
});


// ============================================================
// INITIAL STATE
// ============================================================

hide(communityApp);
hide(authRequired);
hide(usernameModal);
hide(createModal);
hide(editProfileModal);
hide(storyModal);

console.log("IQRANIX Community initialized.");
