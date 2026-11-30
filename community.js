
/* ============================================================
   IQRANIX COMMUNITY
   Simple Instagram-inspired community
   Firebase JS SDK 12.17.1

   Requires:
   - firebase-config.js
   - community.html
   - community.css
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
    setDoc,
    updateDoc,
    addDoc,
    deleteDoc,
    query,
    where,
    orderBy,
    limit,
    onSnapshot,
    serverTimestamp,
    arrayUnion,
    arrayRemove,
    increment
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


/* ============================================================
   ELEMENTS
============================================================ */

const $ = (id) => document.getElementById(id);

const loader = $("communityAccessLoader");
const authRequired = $("authRequired");
const communityApp = $("communityApp");

const usernameModal = $("usernameModal");
const createModal = $("createModal");
const editProfileModal = $("editProfileModal");
const storyModal = $("storyModal");

const toastElement = $("toast");


/* ============================================================
   STATE
============================================================ */

let currentUser = null;
let currentProfile = null;

let currentCreateType = "post";

let posts = [];
let stories = [];
let groups = [];
let users = [];

let listeners = [];

let activePage = "home";


/* ============================================================
   HELPERS
============================================================ */

function showToast(message) {
    toastElement.textContent = message;
    toastElement.classList.add("show");

    clearTimeout(showToast.timer);

    showToast.timer = setTimeout(() => {
        toastElement.classList.remove("show");
    }, 2800);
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


function getAvatar(profile) {
    return profile?.avatar ||
        profile?.photoURL ||
        "https://ui-avatars.com/api/?name=User&background=123d2b&color=ffffff";
}


function getTimeAgo(timestamp) {
    if (!timestamp) return "Just now";

    const date = timestamp.toDate
        ? timestamp.toDate()
        : new Date(timestamp);

    const seconds = Math.floor((Date.now() - date.getTime()) / 1000);

    if (seconds < 60) return "Just now";

    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;

    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;

    const days = Math.floor(hours / 24);
    if (days < 7) return `${days}d ago`;

    return date.toLocaleDateString();
}


function openModal(modal) {
    if (modal) modal.hidden = false;
}


function closeModal(modal) {
    if (modal) modal.hidden = true;
}


function stopListeners() {
    listeners.forEach(unsubscribe => unsubscribe());
    listeners = [];
}


/* ============================================================
   AUTHENTICATION
============================================================ */

onAuthStateChanged(auth, async (user) => {

    stopListeners();

    currentUser = user;
    currentProfile = null;

    if (!user) {
        loader.hidden = true;
        communityApp.hidden = true;
        authRequired.hidden = false;
        return;
    }

    authRequired.hidden = true;
    loader.hidden = false;

    try {
        await loadUserProfile();

        if (!currentProfile.username) {
            communityApp.hidden = true;
            loader.hidden = true;

            setupUsernameForm();
            openModal(usernameModal);

            return;
        }

        closeModal(usernameModal);

        communityApp.hidden = false;
        loader.hidden = true;

        initializeCommunity();

    } catch (error) {
        console.error("Community authentication error:", error);

        loader.hidden = true;
        showToast("Unable to load your community profile.");
    }

});


/* ============================================================
   LOAD USER PROFILE
============================================================ */

async function loadUserProfile() {

    const userRef = doc(db, "users", currentUser.uid);
    const snapshot = await getDoc(userRef);

    if (snapshot.exists()) {
        currentProfile = snapshot.data();
    } else {

        currentProfile = {
            uid: currentUser.uid,
            name: currentUser.displayName || "IQRANIX Member",
            username: "",
            email: currentUser.email || "",
            avatar: currentUser.photoURL || "",
            bio: "",
            followers: [],
            following: [],
            points: 0,
            postCount: 0,
            createdAt: serverTimestamp()
        };

        await setDoc(userRef, currentProfile);
    }

    currentProfile.uid = currentUser.uid;

}


/* ============================================================
   USERNAME SETUP
============================================================ */

function setupUsernameForm() {

    const form = $("usernameForm");
    if (form.dataset.initialized) return;

    form.dataset.initialized = "true";

    form.addEventListener("submit", async (event) => {

        event.preventDefault();

        const username = $("usernameInput").value
            .trim()
            .toLowerCase()
            .replace(/^@/, "");

        const errorElement = $("usernameError");
        const button = $("saveUsernameBtn");

        errorElement.textContent = "";

        if (!/^[a-z0-9_]{3,20}$/.test(username)) {
            errorElement.textContent =
                "Use 3–20 characters: letters, numbers or underscores.";
            return;
        }

        button.disabled = true;
        button.textContent = "Checking...";

        try {

            const usernameQuery = query(
                collection(db, "users"),
                where("username", "==", username),
                limit(1)
            );

            const result = await getDocs(usernameQuery);

            const alreadyTaken = result.docs.some(
                item => item.id !== currentUser.uid
            );

            if (alreadyTaken) {
                errorElement.textContent =
                    "This username is already taken.";
                return;
            }

            await updateDoc(
                doc(db, "users", currentUser.uid),
                {
                    username,
                    name: currentProfile.name ||
                        currentUser.displayName ||
                        "IQRANIX Member"
                }
            );

            currentProfile.username = username;

            closeModal(usernameModal);

            communityApp.hidden = false;

            initializeCommunity();

            showToast("Welcome to IQRANIX Community!");

        } catch (error) {

            console.error(error);

            errorElement.textContent =
                "Could not save username. Please try again.";

        } finally {

            button.disabled = false;
            button.textContent = "Continue";

        }

    });

}


/* ============================================================
   INITIALIZE COMMUNITY
============================================================ */

function initializeCommunity() {

    updateProfileUI();

    setupNavigation();
    setupCreateButtons();
    setupModals();
    setupProfileEditor();
    setupFeedFilter();
    setupSearch();

    startCommunityListeners();

    showPage("home");

}


/* ============================================================
   PROFILE UI
============================================================ */

function updateProfileUI() {

    if (!currentProfile) return;

    const name = currentProfile.name || "IQRANIX Member";
    const username = "@" + (currentProfile.username || "username");
    const avatar = getAvatar(currentProfile);

    $("sidebarAvatar").src = avatar;
    $("sidebarName").textContent = name;
    $("sidebarUsername").textContent = username;

    $("composerAvatar").src = avatar;

    $("welcomeName").textContent = name;

    $("summaryAvatar").src = avatar;
    $("summaryName").textContent = name;
    $("summaryUsername").textContent = username;

    $("profileAvatar").src = avatar;
    $("profileName").textContent = name;
    $("profileUsername").textContent = username;
    $("profileBio").textContent =
        currentProfile.bio || "Welcome to my IQRANIX profile.";

    updateProfileStats();

}


function updateProfileStats() {

    if (!currentProfile) return;

    const myPosts = posts.filter(
        post => post.uid === currentUser.uid
    );

    const followers = currentProfile.followers || [];
    const following = currentProfile.following || [];

    $("profilePostCount").textContent = myPosts.length;
    $("profileFollowerCount").textContent = followers.length;
    $("profileFollowingCount").textContent = following.length;

    $("summaryPosts").textContent = myPosts.length;
    $("summaryFollowers").textContent = followers.length;
    $("summaryFollowing").textContent = following.length;

}


/* ============================================================
   NAVIGATION
============================================================ */

function setupNavigation() {

    document.querySelectorAll("[data-page]").forEach(button => {

        if (button.dataset.initialized) return;
        button.dataset.initialized = "true";

        button.addEventListener("click", () => {
            showPage(button.dataset.page);
        });

    });

}


function showPage(page) {

    activePage = page;

    document.querySelectorAll(".page").forEach(section => {
        section.classList.remove("active");
    });

    const selectedPage = $(page + "Page");

    if (selectedPage) {
        selectedPage.classList.add("active");
    }

    const headings = {
        home: "Home",
        explore: "Explore",
        groups: "Groups",
        leaderboard: "Leaderboard",
        profile: "My Profile"
    };

    $("pageHeading").textContent = headings[page] || "Community";

    document.querySelectorAll(".nav-item").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.page === page
        );
    });

    document.querySelectorAll(".mobile-bottom-nav button[data-page]")
        .forEach(button => {
            button.classList.toggle(
                "active",
                button.dataset.page === page
            );
        });

    if (page === "profile") renderProfilePosts();
    if (page === "groups") renderGroups();
    if (page === "leaderboard") renderLeaderboard();
    if (page === "explore") renderExplore(users);

}


/* ============================================================
   CREATE BUTTONS
============================================================ */

function setupCreateButtons() {

    $("mobileCreateBtn").addEventListener("click", () => {
        openCreateModal("post");
    });

    $("mobileNavCreate").addEventListener("click", () => {
        openCreateModal("post");
    });

    $("composerOpenBtn").addEventListener("click", () => {
        openCreateModal("post");
    });

    $("composerPostBtn").addEventListener("click", () => {
        openCreateModal("post");
    });

    $("createStoryBtn").addEventListener("click", () => {
        openCreateModal("story");
    });

    $("createGroupBtn").addEventListener("click", () => {
        openCreateModal("group");
    });

}


/* ============================================================
   MODALS
============================================================ */

function setupModals() {

    document.querySelectorAll("[data-close]").forEach(button => {

        if (button.dataset.initialized) return;
        button.dataset.initialized = "true";

        button.addEventListener("click", () => {
            closeModal($(button.dataset.close));
        });

    });

    [createModal, editProfileModal, storyModal].forEach(modal => {

        modal.addEventListener("click", event => {
            if (event.target === modal) closeModal(modal);
        });

    });

    document.querySelectorAll("[data-create-type]").forEach(button => {

        if (button.dataset.initialized) return;
        button.dataset.initialized = "true";

        button.addEventListener("click", () => {
            setCreateType(button.dataset.createType);
        });

    });

    $("createForm").addEventListener("submit", publishContent);

}


function openCreateModal(type) {

    setCreateType(type);

    $("createError").textContent = "";

    openModal(createModal);

}


function setCreateType(type) {

    currentCreateType = type;

    document.querySelectorAll("[data-create-type]").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.createType === type
        );
    });

    $("postFields").hidden = type !== "post";
    $("storyFields").hidden = type !== "story";
    $("groupFields").hidden = type !== "group";

    const titles = {
        post: "Create Post",
        story: "Create Story",
        group: "Create Group"
    };

    $("createModalTitle").textContent = titles[type];
    $("publishBtn").textContent =
        type === "group" ? "Create Group" : "Publish";

}


/* ============================================================
   PUBLISH CONTENT
============================================================ */

async function publishContent(event) {

    event.preventDefault();

    const errorElement = $("createError");
    const button = $("publishBtn");

    errorElement.textContent = "";

    button.disabled = true;
    button.textContent = "Publishing...";

    try {

        if (currentCreateType === "post") {

            const text = $("postText").value.trim();

            if (!text) {
                throw new Error("Please write something first.");
            }

            await addDoc(collection(db, "posts"), {

                uid: currentUser.uid,
                authorName: currentProfile.name,
                username: currentProfile.username,
                avatar: getAvatar(currentProfile),

                text,

                likes: [],
                likeCount: 0,
                commentCount: 0,

                createdAt: serverTimestamp()

            });

            $("postText").value = "";

            showToast("Your post has been published!");

        }


        else if (currentCreateType === "story") {

            const text = $("storyText").value.trim();

            if (!text) {
                throw new Error("Please write your story.");
            }

            await addDoc(collection(db, "stories"), {

                uid: currentUser.uid,
                authorName: currentProfile.name,
                username: currentProfile.username,
                avatar: getAvatar(currentProfile),

                text,

                createdAt: serverTimestamp(),
                expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000)

            });

            $("storyText").value = "";

            showToast("Your story has been shared!");

        }


        else if (currentCreateType === "group") {

            const name = $("groupName").value.trim();
            const description = $("groupDescription").value.trim();
            const category = $("groupCategory").value;

            if (!name || !description) {
                throw new Error("Please complete the group details.");
            }

            await addDoc(collection(db, "groups"), {

                name,
                description,
                category,

                creatorId: currentUser.uid,
                creatorName: currentProfile.name,

                members: [currentUser.uid],
                memberCount: 1,

                createdAt: serverTimestamp()

            });

            $("groupName").value = "";
            $("groupDescription").value = "";

            showToast("Your group has been created!");

        }

        closeModal(createModal);

        $("createForm").reset();

    } catch (error) {

        console.error(error);

        errorElement.textContent =
            error.message || "Something went wrong. Please try again.";

    } finally {

        button.disabled = false;

        button.textContent =
            currentCreateType === "group" ? "Create Group" : "Publish";

    }

}


/* ============================================================
   FIRESTORE LISTENERS
============================================================ */

function startCommunityListeners() {

    stopListeners();

    listenToPosts();
    listenToStories();
    listenToGroups();
    listenToUsers();
    listenToOwnProfile();

}


/* ============================================================
   POSTS LISTENER
============================================================ */

function listenToPosts() {

    const postsQuery = query(
        collection(db, "posts"),
        orderBy("createdAt", "desc"),
        limit(60)
    );

    const unsubscribe = onSnapshot(postsQuery, snapshot => {

        posts = snapshot.docs.map(item => ({
            id: item.id,
            ...item.data()
        }));

        renderFeed();
        renderProfilePosts();
        updateProfileStats();

    }, error => {

        console.error("Posts error:", error);
        $("feedContainer").innerHTML =
            `<div class="empty-state">Unable to load posts.</div>`;

    });

    listeners.push(unsubscribe);

}


/* ============================================================
   RENDER FEED
============================================================ */

function renderFeed() {

    const container = $("feedContainer");

    let displayedPosts = [...posts];

    const filter = $("feedFilter").value;

    if (filter === "popular") {

        displayedPosts.sort((a, b) =>
            (b.likeCount || 0) - (a.likeCount || 0)
        );

    }

    if (filter === "following") {

        const following = currentProfile.following || [];

        displayedPosts = displayedPosts.filter(post =>
            following.includes(post.uid) ||
            post.uid === currentUser.uid
        );

    }

    if (!displayedPosts.length) {

        container.innerHTML = `
            <div class="empty-state">
                <p>No posts to show yet.</p>
                <p>Be the first to share something!</p>
            </div>
        `;

        return;
    }

    container.innerHTML = displayedPosts
        .map(renderPostCard)
        .join("");

    attachPostActions();

}


function renderPostCard(post) {

    const liked = (post.likes || []).includes(currentUser.uid);

    const ownPost = post.uid === currentUser.uid;

    return `

        <article class="post-card" data-post-id="${escapeHTML(post.id)}">

            <div class="post-header">

                <img
                    src="${escapeHTML(post.avatar || "")}"
                    alt=""
                    onerror="this.src='https://ui-avatars.com/api/?name=User&background=123d2b&color=fff'"
                >

                <div class="post-user-info">

                    <h4>${escapeHTML(post.authorName || "IQRANIX Member")}</h4>

                    <p>
                        @${escapeHTML(post.username || "member")}
                        · ${getTimeAgo(post.createdAt)}
                    </p>

                </div>

                ${ownPost ? `
                    <button class="post-menu" data-action="delete" title="Delete post">
                        <i class="fa-solid fa-trash"></i>
                    </button>
                ` : ""}

            </div>

            <div class="post-content">${escapeHTML(post.text || "")}</div>

            <div class="post-actions">

                <button
                    data-action="like"
                    class="${liked ? "liked" : ""}"
                >
                    <i class="${liked ? "fa-solid" : "fa-regular"} fa-heart"></i>
                    <span>${post.likeCount || 0}</span>
                </button>

                <button data-action="comment">
                    <i class="fa-regular fa-comment"></i>
                    <span>${post.commentCount || 0}</span>
                </button>

                <button data-action="share">
                    <i class="fa-solid fa-share"></i>
                    <span>Share</span>
                </button>

            </div>

        </article>

    `;

}


/* ============================================================
   POST ACTIONS
============================================================ */

function attachPostActions() {

    document.querySelectorAll(".post-card").forEach(card => {

        if (card.dataset.initialized) return;
        card.dataset.initialized = "true";

        card.addEventListener("click", async event => {

            const button = event.target.closest("[data-action]");

            if (!button) return;

            const action = button.dataset.action;
            const postId = card.dataset.postId;

            if (action === "like") {
                await toggleLike(postId);
            }

            if (action === "delete") {
                await deletePost(postId);
            }

            if (action === "share") {
                await sharePost(postId);
            }

            if (action === "comment") {
                showToast("Comments will be added in a future update.");
            }

        });

    });

}


/* ============================================================
   LIKE POST
============================================================ */

async function toggleLike(postId) {

    const post = posts.find(item => item.id === postId);

    if (!post) return;

    const likes = post.likes || [];

    const liked = likes.includes(currentUser.uid);

    const postRef = doc(db, "posts", postId);

    try {

        if (liked) {

            await updateDoc(postRef, {
                likes: arrayRemove(currentUser.uid),
                likeCount: increment(-1)
            });

        } else {

            await updateDoc(postRef, {
                likes: arrayUnion(currentUser.uid),
                likeCount: increment(1)
            });

        }

    } catch (error) {

        console.error(error);
        showToast("Could not update like.");

    }

}


/* ============================================================
   DELETE POST
============================================================ */

async function deletePost(postId) {

    if (!confirm("Are you sure you want to delete this post?")) {
        return;
    }

    try {

        await deleteDoc(doc(db, "posts", postId));

        showToast("Post deleted.");

    } catch (error) {

        console.error(error);
        showToast("Unable to delete post.");

    }

}


/* ============================================================
   SHARE POST
============================================================ */

async function sharePost(postId) {

    const post = posts.find(item => item.id === postId);

    if (!post) return;

    const shareText =
        `${post.authorName} on IQRANIX:\n\n${post.text}`;

    try {

        if (navigator.share) {

            await navigator.share({
                title: "IQRANIX Community",
                text: shareText
            });

        } else if (navigator.clipboard) {

            await navigator.clipboard.writeText(shareText);

            showToast("Post copied to clipboard.");

        } else {

            showToast("Sharing is not available on this device.");

        }

    } catch (error) {

        if (error.name !== "AbortError") {
            console.error(error);
        }

    }

}


/* ============================================================
   FEED FILTER
============================================================ */

function setupFeedFilter() {

    $("feedFilter").addEventListener("change", renderFeed);

}


/* ============================================================
   STORIES LISTENER
============================================================ */

function listenToStories() {

    const storiesQuery = query(
        collection(db, "stories"),
        orderBy("createdAt", "desc"),
        limit(100)
    );

    const unsubscribe = onSnapshot(storiesQuery, snapshot => {

        const now = Date.now();

        stories = snapshot.docs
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

        console.error("Stories error:", error);

    });

    listeners.push(unsubscribe);

}


/* ============================================================
   RENDER STORIES
============================================================ */

function renderStories() {

    const container = $("storiesContainer");

    const myStories = stories.filter(
        story => story.uid === currentUser.uid
    );

    const otherStories = stories.filter(
        story => story.uid !== currentUser.uid
    );

    const uniqueStories = new Map();

    otherStories.forEach(story => {

        if (!uniqueStories.has(story.uid)) {
            uniqueStories.set(story.uid, story);
        }

    });

    const firstStory = myStories[0];

    container.innerHTML = `

        <div class="story-item" data-my-story="true">

            <div class="story-add-avatar">
                <img
                    src="${escapeHTML(getAvatar(currentProfile))}"
                    alt="Your story"
                >
            </div>

            <p>Your Story</p>

        </div>

        ${Array.from(uniqueStories.values()).map(story => `

            <div
                class="story-item"
                data-story-id="${escapeHTML(story.id)}"
            >

                <div class="story-avatar">
                    <img
                        src="${escapeHTML(story.avatar || "")}"
                        alt=""
                    >
                </div>

                <p>${escapeHTML(story.authorName || "Member")}</p>

            </div>

        `).join("")}

    `;

    container.querySelectorAll("[data-my-story]").forEach(item => {

        item.addEventListener("click", () => {

            if (firstStory) {
                showStory(firstStory);
            } else {
                openCreateModal("story");
            }

        });

    });

    container.querySelectorAll("[data-story-id]").forEach(item => {

        item.addEventListener("click", () => {

            const story = stories.find(
                entry => entry.id === item.dataset.storyId
            );

            if (story) showStory(story);

        });

    });

}


/* ============================================================
   STORY VIEWER
============================================================ */

function showStory(story) {

    $("storyViewerContent").innerHTML = `

        <div style="margin-bottom:25px;">

            <img
                src="${escapeHTML(story.avatar || "")}"
                alt=""
                style="width:55px;height:55px;border-radius:50%;object-fit:cover;margin:auto auto 12px;"
            >

            <h3 style="font-size:15px;margin-bottom:7px;">
                ${escapeHTML(story.authorName || "Member")}
            </h3>

            <p style="font-size:10px;color:#91a79a;">
                ${getTimeAgo(story.createdAt)}
            </p>

        </div>

        <p style="font-size:19px;line-height:1.8;">
            ${escapeHTML(story.text || "")}
        </p>

    `;

    openModal(storyModal);

}


/* ============================================================
   GROUPS LISTENER
============================================================ */

function listenToGroups() {

    const groupsQuery = query(
        collection(db, "groups"),
        orderBy("createdAt", "desc"),
        limit(50)
    );

    const unsubscribe = onSnapshot(groupsQuery, snapshot => {

        groups = snapshot.docs.map(item => ({
            id: item.id,
            ...item.data()
        }));

        renderGroups();

    }, error => {

        console.error("Groups error:", error);

    });

    listeners.push(unsubscribe);

}


/* ============================================================
   RENDER GROUPS
============================================================ */

function renderGroups() {

    const container = $("groupsContainer");

    if (!groups.length) {

        container.innerHTML = `
            <div class="empty-state">
                No groups available yet. Create the first one!
            </div>
        `;

        return;
    }

    container.innerHTML = groups.map(group => {

        const members = group.members || [];

        const joined = members.includes(currentUser.uid);

        return `

            <div class="group-card" data-group-id="${escapeHTML(group.id)}">

                <h3>${escapeHTML(group.name)}</h3>

                <p>${escapeHTML(group.description)}</p>

                <p style="margin-top:10px;">
                    ${escapeHTML(group.category || "General")}
                    · ${group.memberCount || members.length} members
                </p>

                <button data-group-action="${joined ? "leave" : "join"}">
                    ${joined ? "Leave Group" : "Join Group"}
                </button>

            </div>

        `;

    }).join("");

    container.querySelectorAll(".group-card").forEach(card => {

        card.querySelector("button").addEventListener("click", async () => {

            const group = groups.find(
                item => item.id === card.dataset.groupId
            );

            if (!group) return;

            await toggleGroupMembership(group);

        });

    });

}


/* ============================================================
   JOIN / LEAVE GROUP
============================================================ */

async function toggleGroupMembership(group) {

    const members = group.members || [];

    const joined = members.includes(currentUser.uid);

    try {

        const groupRef = doc(db, "groups", group.id);

        if (joined) {

            await updateDoc(groupRef, {
                members: arrayRemove(currentUser.uid),
                memberCount: increment(-1)
            });

            showToast("You left the group.");

        } else {

            await updateDoc(groupRef, {
                members: arrayUnion(currentUser.uid),
                memberCount: increment(1)
            });

            showToast("You joined the group!");

        }

    } catch (error) {

        console.error(error);
        showToast("Unable to update group membership.");

    }

}


/* ============================================================
   USERS LISTENER
============================================================ */

function listenToUsers() {

    const usersQuery = query(
        collection(db, "users"),
        limit(100)
    );

    const unsubscribe = onSnapshot(usersQuery, snapshot => {

        users = snapshot.docs.map(item => ({
            uid: item.id,
            ...item.data()
        }));

        renderExplore(users);

        renderLeaderboard();

    }, error => {

        console.error("Users error:", error);

    });

    listeners.push(unsubscribe);

}


/* ============================================================
   EXPLORE SEARCH
============================================================ */

function setupSearch() {

    const searchInputs = [
        $("exploreSearch"),
        $("exploreSearchInput")
    ];

    searchInputs.forEach(input => {

        input.addEventListener("input", () => {

            renderExplore(users, input.value);

        });

    });

    $("exploreSearchBtn").addEventListener("click", () => {

        renderExplore(users, $("exploreSearchInput").value);

        showPage("explore");

    });

}


function renderExplore(userList, search = "") {

    const container = $("exploreResults");

    if (!container) return;

    const term = search.trim().toLowerCase();

    let results = userList.filter(user =>
        user.uid !== currentUser.uid
    );

    if (term) {

        results = results.filter(user =>

            (user.name || "").toLowerCase().includes(term) ||
            (user.username || "").toLowerCase().includes(term)

        );

    }

    if (!results.length) {

        container.innerHTML = `
            <div class="empty-state">
                No community members found.
            </div>
        `;

        return;
    }

    container.innerHTML = results.map(user => `

        <div class="explore-user-card">

            <img
                src="${escapeHTML(getAvatar(user))}"
                alt=""
            >

            <div>
                <h4>${escapeHTML(user.name || "IQRANIX Member")}</h4>
                <p>@${escapeHTML(user.username || "member")}</p>
            </div>

        </div>

    `).join("");

}


/* ============================================================
   LEADERBOARD
============================================================ */

function renderLeaderboard() {

    const container = $("leaderboardContainer");

    if (!container) return;

    const sortedUsers = [...users]
        .sort((a, b) => (b.points || 0) - (a.points || 0))
        .slice(0, 30);

    if (!sortedUsers.length) {

        container.innerHTML = `
            <div class="empty-state">
                No leaderboard data yet.
            </div>
        `;

        return;
    }

    container.innerHTML = sortedUsers.map((user, index) => `

        <div class="leaderboard-item">

            <div class="leaderboard-rank">
                ${index + 1}
            </div>

            <img
                src="${escapeHTML(getAvatar(user))}"
                alt=""
            >

            <div class="leaderboard-user">

                <h4>${escapeHTML(user.name || "Member")}</h4>

                <p>@${escapeHTML(user.username || "member")}</p>

            </div>

            <div class="leaderboard-points">
                ${user.points || 0} pts
            </div>

        </div>

    `).join("");

}


/* ============================================================
   PROFILE POSTS
============================================================ */

function renderProfilePosts() {

    const container = $("profilePosts");

    if (!container || !currentUser) return;

    const myPosts = posts.filter(
        post => post.uid === currentUser.uid
    );

    if (!myPosts.length) {

        container.innerHTML = `
            <div class="empty-state">
                You haven't published any posts yet.
            </div>
        `;

        return;
    }

    container.innerHTML = myPosts
        .map(renderPostCard)
        .join("");

    attachPostActions();

}


/* ============================================================
   OWN PROFILE LISTENER
============================================================ */

function listenToOwnProfile() {

    const unsubscribe = onSnapshot(
        doc(db, "users", currentUser.uid),
        snapshot => {

            if (!snapshot.exists()) return;

            currentProfile = {
                ...snapshot.data(),
                uid: currentUser.uid
            };

            updateProfileUI();
            renderFeed();

        },
        error => {
            console.error("Profile listener error:", error);
        }
    );

    listeners.push(unsubscribe);

}


/* ============================================================
   EDIT PROFILE
============================================================ */

function setupProfileEditor() {

    $("editProfileBtn").addEventListener("click", () => {

        $("editName").value = currentProfile.name || "";
        $("editAvatar").value = currentProfile.avatar || "";
        $("editBio").value = currentProfile.bio || "";

        $("editProfileError").textContent = "";

        openModal(editProfileModal);

    });

    $("editProfileForm").addEventListener("submit", saveProfile);

}


async function saveProfile(event) {

    event.preventDefault();

    const errorElement = $("editProfileError");

    const name = $("editName").value.trim();
    const avatar = $("editAvatar").value.trim();
    const bio = $("editBio").value.trim();

    errorElement.textContent = "";

    if (!name) {
        errorElement.textContent = "Please enter your name.";
        return;
    }

    if (avatar && !/^https?:\/\/\S+$/i.test(avatar)) {
        errorElement.textContent = "Enter a valid image URL.";
        return;
    }

    try {

        await updateDoc(
            doc(db, "users", currentUser.uid),
            {
                name,
                avatar,
                bio
            }
        );

        currentProfile.name = name;
        currentProfile.avatar = avatar;
        currentProfile.bio = bio;

        updateProfileUI();

        closeModal(editProfileModal);

        showToast("Profile updated!");

    } catch (error) {

        console.error(error);

        errorElement.textContent =
            "Unable to update your profile.";

    }

}


/* ============================================================
   LOGOUT
============================================================ */

$("logoutBtn").addEventListener("click", async () => {

    const confirmed = confirm("Are you sure you want to log out?");

    if (!confirmed) return;

    try {

        stopListeners();

        await signOut(auth);

        window.location.href = "login.html";

    } catch (error) {

        console.error(error);
        showToast("Unable to log out.");

    }

});


/* ============================================================
   END OF IQRANIX COMMUNITY
============================================================ */
