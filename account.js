
import { auth, db } from "./firebase-config.js";

import {
    onAuthStateChanged,
    updateProfile
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    doc,
    getDoc,
    setDoc,
    collection,
    query,
    where,
    getDocs,
    deleteDoc
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


const avatarElement = document.getElementById("account-avatar");
const nameElement = document.getElementById("account-name");
const usernameElement = document.getElementById("account-username");
const bioElement = document.getElementById("account-bio");

const postsCountElement = document.getElementById("posts-count");
const reelsCountElement = document.getElementById("reels-count");
const followersCountElement = document.getElementById("followers-count");
const followingCountElement = document.getElementById("following-count");

const contentGrid = document.getElementById("account-content-grid");

const editModal = document.getElementById("edit-modal");
const editButton = document.getElementById("edit-account-button");
const closeEditButton = document.getElementById("close-edit-modal");
const accountForm = document.getElementById("account-form");

const editName = document.getElementById("edit-name");
const editUsername = document.getElementById("edit-username");
const editBio = document.getElementById("edit-bio");

const saveButton = document.getElementById("save-account-button");
const formMessage = document.getElementById("form-message");

const toast = document.getElementById("account-toast");

let currentUser = null;
let currentUserData = {};
let activeTab = "posts";

let userPosts = [];
let userReels = [];


function showToast(message) {
    toast.textContent = message;
    toast.classList.add("show");

    setTimeout(() => {
        toast.classList.remove("show");
    }, 2500);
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


function getInitials(name = "IQRANIX") {
    return name.trim().slice(0, 1).toUpperCase() || "I";
}


function setDefaultAvatar(name) {
    const initials = getInitials(name);

    const svg = `
        <svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">
            <rect width="100%" height="100%" fill="#123326"/>
            <text x="50%" y="54%" dominant-baseline="middle"
                text-anchor="middle" font-size="85"
                font-family="Arial" fill="#19b982">${initials}</text>
        </svg>
    `;

    return "data:image/svg+xml;charset=UTF-8," +
        encodeURIComponent(svg);
}


function formatCount(value) {
    const number = Number(value || 0);
    return number.toLocaleString();
}


function getVideoUrl(reel) {
    if (reel.videoUrl) {
        return reel.videoUrl;
    }

    if (reel.videoId) {
        return `https://vz-6b8c98ef-d07c-cdn.net/${encodeURIComponent(reel.videoId)}/play_720p.mp4`;
    }

    return "";
}


// AUTHENTICATION

onAuthStateChanged(auth, async (user) => {

    if (!user) {
        window.location.href = "login.html";
        return;
    }

    currentUser = user;

    try {
        await loadAccount();
        await loadPosts();
        await loadReels();

        renderContent();

    } catch (error) {
        console.error("Account loading error:", error);
        contentGrid.innerHTML =
            '<p class="empty-message">Could not load your account. Please refresh.</p>';
    }

});


// LOAD ACCOUNT DETAILS

async function loadAccount() {

    const userRef = doc(db, "users", currentUser.uid);
    const userSnapshot = await getDoc(userRef);

    if (userSnapshot.exists()) {
        currentUserData = userSnapshot.data();
    } else {
        currentUserData = {
            uid: currentUser.uid,
            displayName: currentUser.displayName || "IQRANIX User",
            email: currentUser.email || "",
            username: ""
        };

        await setDoc(userRef, currentUserData, { merge: true });
    }

    const displayName =
        currentUserData.displayName ||
        currentUserData.name ||
        currentUser.displayName ||
        "IQRANIX User";

    const username = currentUserData.username || "username";

    const avatar =
        currentUserData.avatar ||
        currentUserData.photoURL ||
        currentUser.photoURL ||
        setDefaultAvatar(displayName);

    nameElement.textContent = displayName;
    usernameElement.textContent = "@" + username;
    bioElement.textContent =
        currentUserData.bio || "Welcome to my IQRANIX account.";

    avatarElement.src = avatar;

    avatarElement.onerror = () => {
        avatarElement.src = setDefaultAvatar(displayName);
    };

    followersCountElement.textContent =
        formatCount(currentUserData.followers);

    followingCountElement.textContent =
        formatCount(currentUserData.following);

    editName.value = displayName;
    editUsername.value = username;
    editBio.value = currentUserData.bio || "";
}


// LOAD POSTS

async function loadPosts() {

    const postsQuery = query(
        collection(db, "posts"),
        where("uid", "==", currentUser.uid)
    );

    const snapshot = await getDocs(postsQuery);

    userPosts = snapshot.docs.map(item => ({
        id: item.id,
        ...item.data()
    }));

    userPosts.sort((a, b) => {
        const aTime = a.createdAt?.toMillis?.() || 0;
        const bTime = b.createdAt?.toMillis?.() || 0;
        return bTime - aTime;
    });

    postsCountElement.textContent = formatCount(userPosts.length);
}


// LOAD REELS

async function loadReels() {

    const reelsQuery = query(
        collection(db, "reels"),
        where("uid", "==", currentUser.uid)
    );

    const snapshot = await getDocs(reelsQuery);

    userReels = snapshot.docs.map(item => ({
        id: item.id,
        ...item.data()
    }));

    userReels.sort((a, b) => {
        const aTime = a.createdAt?.toMillis?.() || 0;
        const bTime = b.createdAt?.toMillis?.() || 0;
        return bTime - aTime;
    });

    reelsCountElement.textContent = formatCount(userReels.length);
}


// CONTENT TABS

document.querySelectorAll(".content-tab").forEach(button => {

    button.addEventListener("click", () => {

        document.querySelectorAll(".content-tab").forEach(tab => {
            tab.classList.remove("active");
        });

        button.classList.add("active");

        activeTab = button.dataset.tab;

        renderContent();

    });

});


// RENDER POSTS AND REELS

function renderContent() {

    contentGrid.innerHTML = "";

    const items = activeTab === "posts" ? userPosts : userReels;

    if (!items.length) {
        contentGrid.innerHTML = `
            <p class="empty-message">
                ${activeTab === "posts"
                    ? "You have not shared any posts yet."
                    : "You have not uploaded any Reels yet."}
            </p>
        `;
        return;
    }

    items.forEach(item => {

        const card = document.createElement("div");
        card.className = "content-card";

        if (activeTab === "posts") {

            const image = item.imageUrl || item.image || "";

            if (image) {
                const img = document.createElement("img");
                img.src = image;
                img.alt = "Community post";
                img.loading = "lazy";
                card.appendChild(img);
            } else {
                const text = document.createElement("div");
                text.className = "post-text";
                text.textContent = item.text || item.caption || "Post";
                card.appendChild(text);
            }

        } else {

            const videoUrl = getVideoUrl(item);

            if (videoUrl) {
                const video = document.createElement("video");
                video.src = videoUrl;
                video.muted = true;
                video.playsInline = true;
                video.preload = "metadata";
                video.controls = false;
                card.appendChild(video);
            } else {
                const text = document.createElement("div");
                text.className = "post-text";
                text.textContent = item.caption || "IQRANIX Reel";
                card.appendChild(text);
            }

            const label = document.createElement("span");
            label.className = "reel-label";
            label.textContent = "REEL";
            card.appendChild(label);

            const deleteButton = document.createElement("button");
            deleteButton.className = "delete-reel-button";
            deleteButton.textContent = "Delete";

            deleteButton.addEventListener("click", async (event) => {
                event.stopPropagation();
                await deleteOwnReel(item.id);
            });

            card.appendChild(deleteButton);
        }

        contentGrid.appendChild(card);

    });

}


// DELETE OWN REEL

async function deleteOwnReel(reelId) {

    const confirmed = window.confirm(
        "Are you sure you want to delete this Reel from your account?"
    );

    if (!confirmed) return;

    try {

        const reelRef = doc(db, "reels", reelId);
        const reelSnapshot = await getDoc(reelRef);

        if (!reelSnapshot.exists()) {
            showToast("This Reel no longer exists.");
            await loadReels();
            renderContent();
            return;
        }

        const reelData = reelSnapshot.data();

        if (reelData.uid !== currentUser.uid) {
            showToast("You cannot delete someone else's Reel.");
            return;
        }

        await deleteDoc(reelRef);

        userReels = userReels.filter(reel => reel.id !== reelId);

        reelsCountElement.textContent = formatCount(userReels.length);

        renderContent();

        showToast("Reel removed from your account.");

    } catch (error) {
        console.error("Reel deletion error:", error);
        showToast("Could not delete this Reel.");
    }

}


// OPEN EDIT MODAL

editButton.addEventListener("click", () => {
    formMessage.textContent = "";
    editModal.classList.add("show");
});


// CLOSE EDIT MODAL

closeEditButton.addEventListener("click", () => {
    editModal.classList.remove("show");
});

editModal.addEventListener("click", event => {
    if (event.target === editModal) {
        editModal.classList.remove("show");
    }
});


// SAVE ACCOUNT DETAILS

accountForm.addEventListener("submit", async (event) => {

    event.preventDefault();

    const displayName = editName.value.trim();
    const bio = editBio.value.trim();

    if (!displayName) {
        formMessage.textContent = "Please enter your display name.";
        return;
    }

    if (displayName.length > 40 || bio.length > 160) {
        formMessage.textContent = "Please check the length of your details.";
        return;
    }

    saveButton.disabled = true;
    saveButton.textContent = "Saving...";
    formMessage.textContent = "";

    try {

        await setDoc(
            doc(db, "users", currentUser.uid),
            {
                displayName,
                bio
            },
            { merge: true }
        );

        await updateProfile(currentUser, {
            displayName
        });

        currentUserData.displayName = displayName;
        currentUserData.bio = bio;

        nameElement.textContent = displayName;
        bioElement.textContent = bio || "Welcome to my IQRANIX account.";

        if (!currentUserData.avatar && !currentUser.photoURL) {
            avatarElement.src = setDefaultAvatar(displayName);
        }

        editModal.classList.remove("show");

        showToast("Account updated successfully.");

    } catch (error) {

        console.error("Account update error:", error);
        formMessage.textContent =
            "Could not save your changes. Please try again.";

    } finally {

        saveButton.disabled = false;
        saveButton.textContent = "Save changes";

    }

});


// SETTINGS BUTTON

document.getElementById("settings-button").addEventListener("click", () => {
    showToast("Account settings will be added here.");
});
