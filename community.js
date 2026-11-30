
/* ============================================================
   IQRANIX COMMUNITY
   Instagram-inspired community
   Firebase JS SDK 12.17.1

   Files:
   - firebase-config.js
   - community.html
   - community.css
   - community.js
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

const $ = id => document.getElementById(id);

const loader = $("communityAccessLoader");
const authRequired = $("authRequired");
const communityApp = $("communityApp");

const usernameModal = $("usernameModal");
const createModal = $("createModal");
const editProfileModal = $("editProfileModal");
const storyModal = $("storyModal");


/* ============================================================
   APPLICATION STATE
============================================================ */

let currentUser = null;
let currentProfile = null;

let posts = [];
let stories = [];
let users = [];

let listeners = [];

let currentCreateType = "post";
let activeProfileTab = "posts";

let initialized = false;


/* ============================================================
   GENERAL HELPERS
============================================================ */

function escapeHTML(value = "") {
    return String(value).replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
}


function getAvatar(profile) {
    return profile?.avatar ||
        profile?.photoURL ||
        "https://ui-avatars.com/api/?name=IQRANIX&background=123d2b&color=ffffff";
}


function showToast(message) {
    const toast = $("toast");

    if (!toast) return;

    toast.textContent = message;
    toast.classList.add("show");

    clearTimeout(showToast.timer);

    showToast.timer = setTimeout(() => {
        toast.classList.remove("show");
    }, 2800);
}


function openModal(modal) {
    if (modal) modal.hidden = false;
}


function closeModal(modal) {
    if (modal) modal.hidden = true;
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


function stopListeners() {
    listeners.forEach(unsubscribe => unsubscribe());
    listeners = [];
}


/* ============================================================
   AUTHENTICATION
============================================================ */

onAuthStateChanged(auth, async user => {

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

        console.error("Community loading error:", error);

        loader.hidden = true;

        showToast("Unable to load your community.");

    }

});


/* ============================================================
   LOAD PROFILE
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

    form.addEventListener("submit", async event => {

        event.preventDefault();

        const username = $("usernameInput").value
            .trim()
            .toLowerCase()
            .replace(/^@/, "");

        const error = $("usernameError");
        const button = $("saveUsernameBtn");

        error.textContent = "";

        if (!/^[a-z0-9_]{3,20}$/.test(username)) {

            error.textContent =
                "Use 3–20 letters, numbers or underscores.";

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

            const taken = result.docs.some(
                item => item.id !== currentUser.uid
            );

            if (taken) {

                error.textContent = "This username is already taken.";
                return;

            }

            await updateDoc(
                doc(db, "users", currentUser.uid),
                {
                    username
                }
            );

            currentProfile.username = username;

            closeModal(usernameModal);

            communityApp.hidden = false;

            initializeCommunity();

            showToast("Welcome to IQRANIX Community!");

        } catch (err) {

            console.error(err);

            error.textContent =
                "Unable to save username. Please try again.";

        } finally {

            button.disabled = false;
            button.textContent = "Continue";

        }

    });

}


/* ============================================================
   INITIALIZE
============================================================ */

function initializeCommunity() {

    if (initialized) {
        updateProfileUI();
        return;
    }

    initialized = true;

    updateProfileUI();

    setupNavigation();
    setupCreateButtons();
    setupModals();
    setupProfileEditor();
    setupSearchNavigation();
    setupProfileActions();
    setupProfileTabs();
    setupLogout();

    startListeners();

}


/* ============================================================
   PROFILE DISPLAY
============================================================ */

function updateProfileUI() {

    if (!currentProfile) return;

    const name = currentProfile.name || "IQRANIX Member";
    const username = currentProfile.username || "username";
    const avatar = getAvatar(currentProfile);

    const profileAvatar = $("profileAvatar");
    const composerAvatar = $("composerAvatar");
    const bottomAvatar = $("bottomNavAvatar");

    if ($("profileName")) {
        $("profileName").textContent = name;
    }

    if ($("profileUsernameHeading")) {
        $("profileUsernameHeading").textContent = username;
    }

    if ($("profileBio")) {
        $("profileBio").textContent =
            currentProfile.bio || "Welcome to my IQRANIX profile.";
    }

    if (profileAvatar) profileAvatar.src = avatar;
    if (composerAvatar) composerAvatar.src = avatar;
    if (bottomAvatar) bottomAvatar.src = avatar;

    updateProfileStats();

}


function updateProfileStats() {

    if (!currentProfile || !currentUser) return;

    const myPosts = posts.filter(
        post => post.uid === currentUser.uid
    );

    const followers = currentProfile.followers || [];
    const following = currentProfile.following || [];

    $("profilePostCount").textContent = myPosts.length;
    $("profileFollowerCount").textContent = followers.length;
    $("profileFollowingCount").textContent = following.length;

}


/* ============================================================
   NAVIGATION
============================================================ */

function setupNavigation() {

    document.querySelectorAll("[data-page]").forEach(button => {

        button.addEventListener("click", () => {

            showPage(button.dataset.page);

        });

    });

}


function showPage(page) {

    document.querySelectorAll(".page").forEach(section => {
        section.classList.remove("active");
    });

    const target = $(page + "Page");

    if (target) {
        target.classList.add("active");
    }

    document.querySelectorAll(".mobile-bottom-nav [data-page]")
        .forEach(button => {

            button.classList.toggle(
                "active",
                button.dataset.page === page
            );

        });

    if (page === "profile") {
        renderProfilePosts();
    }

    window.scrollTo({
        top: 0,
        behavior: "smooth"
    });

}


/* ============================================================
   CREATE BUTTONS
============================================================ */

function setupCreateButtons() {

    $("mobileCreateBtn").addEventListener("click", () => {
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

    $("profileCreateBtn").addEventListener("click", () => {
        openCreateModal("post");
    });

    $("createHighlightBtn").addEventListener("click", () => {
        openCreateModal("story");
    });

}


/* ============================================================
   MODALS
============================================================ */

function setupModals() {

    document.querySelectorAll("[data-close]").forEach(button => {

        button.addEventListener("click", () => {

            closeModal($(button.dataset.close));

        });

    });

    [createModal, editProfileModal, storyModal].forEach(modal => {

        modal.addEventListener("click", event => {

            if (event.target === modal) {
                closeModal(modal);
            }

        });

    });

    document.querySelectorAll("[data-create-type]").forEach(button => {

        button.addEventListener("click", () => {

            setCreateType(button.dataset.createType);

        });

    });

    $("createForm").addEventListener("submit", publishContent);

}


function openCreateModal(type) {

    $("createForm").reset();

    $("createError").textContent = "";

    setCreateType(type);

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

    $("createModalTitle").textContent = titles[type] || "Create";

    $("publishBtn").textContent =
        type === "group" ? "Create Group" : "Publish";

}


/* ============================================================
   PUBLISH CONTENT
============================================================ */

async function publishContent(event) {

    event.preventDefault();

    const error = $("createError");
    const button = $("publishBtn");

    error.textContent = "";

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

                expiresAt: new Date(
                    Date.now() + 24 * 60 * 60 * 1000
                )

            });

            showToast("Your story has been shared!");

        }


        else if (currentCreateType === "group") {

            const name = $("groupName").value.trim();
            const description = $("groupDescription").value.trim();
            const category = $("groupCategory").value;

            if (!name || !description) {
                throw new Error("Complete all group details.");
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

            showToast("Your group has been created!");

        }

        closeModal(createModal);

        $("createForm").reset();

    } catch (err) {

        console.error(err);

        error.textContent =
            err.message || "Unable to publish. Please try again.";

    } finally {

        button.disabled = false;

        button.textContent =
            currentCreateType === "group" ? "Create Group" : "Publish";

    }

}


/* ============================================================
   FIRESTORE LISTENERS
============================================================ */

function startListeners() {

    stopListeners();

    listenToPosts();
    listenToStories();
    listenToUsers();
    listenToOwnProfile();

}


/* ============================================================
   POSTS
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

        console.error("Posts listener:", error);

        $("feedContainer").innerHTML = `
            <div class="empty-state">
                Unable to load posts. Please try again.
            </div>
        `;

    });

    listeners.push(unsubscribe);

}


/* ============================================================
   RENDER FEED
============================================================ */

function renderFeed() {

    const container = $("feedContainer");

    if (!container) return;

    let displayed = [...posts];

    const filter = $("feedFilter").value;

    if (filter === "popular") {

        displayed.sort((a, b) =>
            (b.likeCount || 0) - (a.likeCount || 0)
        );

    }

    if (filter === "following") {

        const following = currentProfile.following || [];

        displayed = displayed.filter(post =>
            following.includes(post.uid) ||
            post.uid === currentUser.uid
        );

    }

    if (!displayed.length) {

        container.innerHTML = `
            <div class="empty-state">
                <p>No posts yet.</p>
                <p>Be the first to share something with the community!</p>
            </div>
        `;

        return;
    }

    container.innerHTML = displayed
        .map(renderPost)
        .join("");

    attachPostActions(container);

}


function renderPost(post) {

    const liked = (post.likes || []).includes(currentUser.uid);

    const ownPost = post.uid === currentUser.uid;

    return `

        <article class="post-card" data-post-id="${escapeHTML(post.id)}">

            <div class="post-header">

                <img
                    src="${escapeHTML(post.avatar || "")}"
                    alt="Profile"
                >

                <div class="post-user-info">

                    <h4>${escapeHTML(post.authorName || "IQRANIX Member")}</h4>

                    <p>
                        @${escapeHTML(post.username || "member")}
                        · ${getTimeAgo(post.createdAt)}
                    </p>

                </div>

                ${ownPost ? `
                    <button class="post-menu" data-action="delete">
                        <i class="fa-solid fa-ellipsis"></i>
                    </button>
                ` : ""}

            </div>

            <div class="post-content">${escapeHTML(post.text || "")}</div>

            <div class="post-actions">

                <button
                    data-action="like"
                    class="${liked ? "liked" : ""}"
                    aria-label="Like post"
                >
                    <i class="${liked ? "fa-solid" : "fa-regular"} fa-heart"></i>
                    <span>${post.likeCount || 0}</span>
                </button>

                <button data-action="comment" aria-label="Comments">
                    <i class="fa-regular fa-comment"></i>
                    <span>${post.commentCount || 0}</span>
                </button>

                <button data-action="share" aria-label="Share post">
                    <i class="fa-solid fa-paper-plane"></i>
                </button>

            </div>

        </article>

    `;

}


/* ============================================================
   POST ACTIONS
============================================================ */

function attachPostActions(container) {

    container.querySelectorAll(".post-card").forEach(card => {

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
                showToast("Comments will be implemented separately.");
            }

        });

    });

}


/* ============================================================
   LIKE
============================================================ */

async function toggleLike(postId) {

    const post = posts.find(item => item.id === postId);

    if (!post) return;

    const liked = (post.likes || []).includes(currentUser.uid);

    try {

        const postRef = doc(db, "posts", postId);

        await updateDoc(postRef, {

            likes: liked
                ? arrayRemove(currentUser.uid)
                : arrayUnion(currentUser.uid),

            likeCount: increment(liked ? -1 : 1)

        });

    } catch (error) {

        console.error(error);

        showToast("Unable to update like.");

    }

}


/* ============================================================
   DELETE POST
============================================================ */

async function deletePost(postId) {

    const confirmed = confirm("Delete this post?");

    if (!confirmed) return;

    try {

        const post = posts.find(item => item.id === postId);

        if (!post || post.uid !== currentUser.uid) {
            showToast("You can only delete your own posts.");
            return;
        }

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

    const text =
        `${post.authorName} on IQRANIX:\n\n${post.text}`;

    try {

        if (navigator.share) {

            await navigator.share({
                title: "IQRANIX Community",
                text
            });

        } else if (navigator.clipboard) {

            await navigator.clipboard.writeText(text);

            showToast("Post copied.");

        } else {

            showToast("Sharing is unavailable.");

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

$("feedFilter").addEventListener("change", renderFeed);


/* ============================================================
   STORIES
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

        console.error("Stories listener:", error);

    });

    listeners.push(unsubscribe);

}


/* ============================================================
   RENDER STORIES
============================================================ */

function renderStories() {

    const container = $("storiesContainer");

    const myStory = stories.find(
        story => story.uid === currentUser.uid
    );

    const otherStories = new Map();

    stories.forEach(story => {

        if (
            story.uid !== currentUser.uid &&
            !otherStories.has(story.uid)
        ) {
            otherStories.set(story.uid, story);
        }

    });

    container.innerHTML = `

        <div class="story-item" data-my-story>

            <div class="story-add-avatar">

                <img
                    src="${escapeHTML(getAvatar(currentProfile))}"
                    alt="Your story"
                >

            </div>

            <p>Your story</p>

        </div>

        ${Array.from(otherStories.values()).map(story => `

            <div class="story-item" data-story-id="${escapeHTML(story.id)}">

                <div class="story-avatar">

                    <img
                        src="${escapeHTML(story.avatar || "")}"
                        alt=""
                    >

                </div>

                <p>${escapeHTML(story.username || story.authorName || "Member")}</p>

            </div>

        `).join("")}

    `;

    container.querySelector("[data-my-story]")
        .addEventListener("click", () => {

            if (myStory) {
                showStory(myStory);
            } else {
                openCreateModal("story");
            }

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

        <div class="story-author">

            <img
                src="${escapeHTML(story.avatar || "")}"
                alt=""
                style="width:55px;height:55px;border-radius:50%;object-fit:cover;margin:0 auto 12px;"
            >

            <h3>${escapeHTML(story.authorName || "Member")}</h3>

            <p>${getTimeAgo(story.createdAt)}</p>

        </div>

        <p class="story-text">
            ${escapeHTML(story.text || "")}
        </p>

    `;

    openModal(storyModal);

}


/* ============================================================
   USERS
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

        renderDiscoverPeople(users);

    }, error => {

        console.error("Users listener:", error);

    });

    listeners.push(unsubscribe);

}


/* ============================================================
   DISCOVER PEOPLE
============================================================ */

function renderDiscoverPeople(userList) {

    const container = $("exploreResults");

    if (!container) return;

    const suggestions = userList.filter(user =>
        user.uid !== currentUser.uid
    );

    if (!suggestions.length) {

        container.innerHTML = `
            <div class="empty-state">
                Discover people will appear here.
            </div>
        `;

        return;
    }

    container.innerHTML = suggestions.slice(0, 15).map(user => `

        <div class="explore-user-card">

            <img
                src="${escapeHTML(getAvatar(user))}"
                alt=""
            >

            <h4>${escapeHTML(user.name || "IQRANIX Member")}</h4>

            <p>@${escapeHTML(user.username || "member")}</p>

        </div>

    `).join("");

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

        },

        error => {
            console.error("Profile listener:", error);
        }
    );

    listeners.push(unsubscribe);

}


/* ============================================================
   PROFILE EDITING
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

    const error = $("editProfileError");

    const name = $("editName").value.trim();
    const avatar = $("editAvatar").value.trim();
    const bio = $("editBio").value.trim();

    error.textContent = "";

    if (!name) {
        error.textContent = "Please enter your name.";
        return;
    }

    if (avatar && !/^https?:\/\/\S+$/i.test(avatar)) {
        error.textContent = "Enter a valid image URL.";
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

        $("editProfileError").textContent =
            "Unable to update your profile.";

    }

}


/* ============================================================
   PROFILE ACTIONS
============================================================ */

function setupProfileActions() {

    $("shareProfileBtn").addEventListener("click", async () => {

        const profileLink =
            `${window.location.origin}${window.location.pathname}?user=${encodeURIComponent(currentProfile.username)}`;

        try {

            if (navigator.share) {

                await navigator.share({
                    title: "IQRANIX Profile",
                    text: `Connect with ${currentProfile.name} on IQRANIX.`,
                    url: profileLink
                });

            } else if (navigator.clipboard) {

                await navigator.clipboard.writeText(profileLink);

                showToast("Profile link copied.");

            } else {

                showToast("Sharing is unavailable.");

            }

        } catch (error) {

            if (error.name !== "AbortError") {
                console.error(error);
            }

        }

    });


    $("profileAddPeopleBtn").addEventListener("click", () => {

        document.querySelector(".discover-section")
            .scrollIntoView({ behavior: "smooth" });

    });


    $("profileMenuBtn").addEventListener("click", () => {

        showToast("Profile settings will be added separately.");

    });


    $("notificationBtn").addEventListener("click", () => {

        showToast("Notifications will be implemented separately.");

    });

}


/* ============================================================
   PROFILE TABS
============================================================ */

function setupProfileTabs() {

    document.querySelectorAll("[data-profile-tab]").forEach(button => {

        button.addEventListener("click", () => {

            const tab = button.dataset.profileTab;

            activeProfileTab = tab;

            document.querySelectorAll("[data-profile-tab]").forEach(item => {
                item.classList.toggle("active", item === button);
            });

            if (tab === "posts") {

                renderProfilePosts();

            } else if (tab === "reels") {

                window.location.href = "reels.html";

            } else {

                showToast("Tagged posts will be added later.");

            }

        });

    });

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
                <p>No posts yet.</p>
                <p>Share your first post with the community.</p>
            </div>
        `;

        return;
    }

    container.innerHTML = myPosts
        .map(renderPost)
        .join("");

    attachPostActions(container);

}


/* ============================================================
   SEARCH NAVIGATION
============================================================ */

function setupSearchNavigation() {

    const searchLink = document.querySelector(
        '.mobile-bottom-nav a[aria-label="Search"]'
    );

    if (searchLink) {
        searchLink.href = "search.html";
    }

}


/* ============================================================
   LOGOUT
============================================================ */

function setupLogout() {

    // Logout can also be added to the profile menu later.

}


/* ============================================================
   CLEANUP
============================================================ */

window.addEventListener("beforeunload", () => {
    stopListeners();
});


/* ============================================================
   END OF IQRANIX COMMUNITY
============================================================ */
