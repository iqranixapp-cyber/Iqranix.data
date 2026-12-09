
/* =========================================================
   IQRANIX COMMUNITY ACCOUNT
   Complete Account JavaScript
   Firebase SDK 12.17.1

   Features:
   - Account profile
   - TRUE profile image preloading
   - Preload first four suggested-member avatars
   - Lazy loading for remaining images
   - Profile picture gallery upload
   - Posts and Reels
   - Suggested members
   - Tappable member cards
   - Public member account navigation
   - Follow / Unfollow
   - Duplicate-follow protection
   - Relationship-based follower/following counts
   - Community member count
   - Profile editing
   - Share profile
   - Account settings
========================================================= */

import { app, auth, db } from "./firebase-config.js";

import {
    onAuthStateChanged,
    signOut,
    updateProfile
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    collection,
    collectionGroup,
    doc,
    getDoc,
    getDocs,
    getCountFromServer,
    query,
    where,
    limit,
    setDoc,
    deleteDoc,
    runTransaction,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

import {
    getStorage,
    ref,
    uploadBytes,
    getDownloadURL,
    deleteObject
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-storage.js";


/* =========================================================
   FIREBASE STORAGE
========================================================= */

const storage = getStorage(app);


/* =========================================================
   ELEMENTS
========================================================= */

const $ = id => document.getElementById(id);

const el = {

    backButton: $("backButton"),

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

    communityMembersCount: $("communityMembersCount"),

    quranPagesRead: $("quranPagesRead"),
    quranTotalPages: $("quranTotalPages"),
    quranProgressBar: $("quranProgressBar"),
    quranProgressCard: $("quranProgressCard"),

    faithJourneyView: $("faithJourneyView"),
    achievementsView: $("achievementsView"),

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

let followersTotal = 0;

let followingTotal = 0;

let eventsInitialized = false;

let avatarUploadRunning = false;

let avatarFileInput = null;

let avatarCameraButton = null;

/*
   Stores image preload promises.

   This prevents the same image from being downloaded
   repeatedly when it is preloaded and then displayed.
*/

const preloadedImages = new Map();

/*
   Number of suggested-member avatars to preload
   before displaying the suggestion cards.
*/

const SUGGESTION_PRELOAD_LIMIT = 4;

const BUNNY_CDN_HOSTNAME =
    "vz-6b8c98ef-d07c-cdn.net";

const TOTAL_QURAN_PAGES = 604;

const MAX_AVATAR_SIZE = 15 * 1024 * 1024;


/* =========================================================
   GENERAL HELPERS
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

    return String(user.username || "member")
        .replace(/^@/, "");
}


function avatarUrl(user = currentUserData) {

    return (
        user.avatar ||
        user.photoURL ||
        ""
    );
}


function safeArray(value) {

    return Array.isArray(value) ? value : [];
}


function setText(element, value) {

    if (element) {
        element.textContent = value ?? "";
    }
}


function show(element) {

    element?.classList.remove("hidden");
}


function hide(element) {

    element?.classList.add("hidden");
}


function makeElement(tag, className = "", text) {

    const node = document.createElement(tag);

    if (className) {
        node.className = className;
    }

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

    return [...items].sort((a, b) => {

        return (
            timestampValue(b.createdAt) -
            timestampValue(a.createdAt)
        );

    });
}


function validMediaUrl(value) {

    if (
        typeof value !== "string" ||
        !value.trim()
    ) {
        return "";
    }

    try {

        const url = new URL(value);

        if (
            url.protocol === "https:" ||
            url.protocol === "http:"
        ) {
            return url.href;
        }

    } catch {

        return "";

    }

    return "";
}


function postImage(post) {

    return validMediaUrl(

        post.imageUrl ||
        post.mediaUrl ||
        post.image ||
        post.photoURL ||
        ""

    );
}


function reelThumbnail(reel) {

    return validMediaUrl(

        reel.thumbnailUrl ||
        reel.thumbnail ||
        reel.coverUrl ||
        reel.posterUrl ||
        ""

    );
}


function reelVideoUrl(reel) {

    const savedUrl = validMediaUrl(
        reel.videoUrl
    );

    if (savedUrl) {
        return savedUrl;
    }

    if (reel.videoId) {

        const videoId = encodeURIComponent(
            reel.videoId
        );

        return (
            `https://${BUNNY_CDN_HOSTNAME}/` +
            `${videoId}/play_720p.mp4`
        );
    }

    return "";
}


function emptyState(container, symbol, message) {

    if (!container) return;

    container.replaceChildren();

    const wrapper = makeElement(
        "div",
        "empty-content"
    );

    const icon = makeElement(
        "div",
        "empty-icon",
        symbol
    );

    const text = makeElement(
        "p",
        "",
        message
    );

    wrapper.append(icon, text);

    container.appendChild(wrapper);
}


/* =========================================================
   TRUE IMAGE PRELOADING

   Downloads and decodes an image before it is displayed.

   The browser can then reuse the loaded image when the
   actual <img> element is created.
========================================================= */

function preloadImage(url) {

    const safeUrl = validMediaUrl(url);

    if (!safeUrl) {
        return Promise.resolve(false);
    }

    /*
       Reuse an existing preload request.
    */

    if (preloadedImages.has(safeUrl)) {
        return preloadedImages.get(safeUrl);
    }

    const preloadPromise = new Promise(resolve => {

        const image = new Image();

        image.decoding = "async";

        image.fetchPriority = "high";

        image.onload = async () => {

            try {

                if (typeof image.decode === "function") {
                    await image.decode();
                }

                resolve(true);

            } catch {

                /*
                   The image has loaded even if decode()
                   is unavailable or rejects.
                */

                resolve(true);
            }
        };

        image.onerror = () => {

            resolve(false);
        };

        image.src = safeUrl;

    });

    preloadedImages.set(
        safeUrl,
        preloadPromise
    );

    return preloadPromise;
}


/*
   Preload several images together.

   Failed images do not prevent the rest from loading.
*/

async function preloadImages(urls) {

    const uniqueUrls = [
        ...new Set(
            urls
                .map(validMediaUrl)
                .filter(Boolean)
        )
    ];

    if (!uniqueUrls.length) return;

    await Promise.allSettled(

        uniqueUrls.map(url => preloadImage(url))

    );
}


/* =========================================================
   OPTIMIZED IMAGE CREATION
========================================================= */

function createOptimizedImage({

    url,
    alt,
    className = "",
    priority = false

}) {

    const safeUrl = validMediaUrl(url);

    if (!safeUrl) return null;

    const image = makeElement(
        "img",
        className
    );

    image.alt = alt || "";

    image.decoding = "async";

    /*
       Priority images are already preloaded where possible.
       Other images remain lazy-loaded.
    */

    image.loading = priority
        ? "eager"
        : "lazy";

    if (priority) {

        image.fetchPriority = "high";

    } else {

        image.fetchPriority = "auto";
    }

    image.src = safeUrl;

    return image;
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

        /*
           Load account data first.
        */

        await loadAccount();

        /*
           Load saved relationships before suggestions.

           This prevents followed members from appearing
           as new suggestions after refreshing.
        */

        await loadFollowStats();

        /*
           Load content and suggestions.

           Suggested images are preloaded inside
           loadSuggestedUsers() before their cards appear.
        */

        await Promise.allSettled([

            loadPosts(),

            loadReels(),

            loadSuggestedUsers(),

            loadCommunityMembers()

        ]);

        loadFaithProgress();

        setupAvatarUploader();

        if (!eventsInitialized) {

            setupEvents();

            eventsInitialized = true;
        }

    } catch (error) {

        console.error(
            "IQRANIX account loading error:",
            error
        );

        alert(
            "Unable to load your account. Please refresh the page."
        );
    }

});


/* =========================================================
   LOAD ACCOUNT
========================================================= */

async function loadAccount() {

    const userRef = doc(
        db,
        "users",
        currentUser.uid
    );

    const snapshot = await getDoc(userRef);

    if (snapshot.exists()) {

        currentUserData = snapshot.data();

    } else {

        currentUserData = {

            uid: currentUser.uid,

            name:
                currentUser.displayName ||
                "IQRANIX Member",

            displayName:
                currentUser.displayName ||
                "IQRANIX Member",

            username:
                currentUser.email?.split("@")[0] ||
                "member",

            avatar:
                currentUser.photoURL || "",

            bio: "",

            followers: [],

            following: []

        };

        await setDoc(
            userRef,
            currentUserData,
            { merge: true }
        );
    }

    followingIds = [];

    followersTotal = 0;

    followingTotal = 0;

    /*
       PRELOAD ACCOUNT AVATAR BEFORE RENDERING.

       This gives the account picture a chance to load
       and decode before it is placed on the page.
    */

    const accountPhoto = validMediaUrl(
        avatarUrl()
    );

    if (accountPhoto) {

        await preloadImage(accountPhoto);
    }

    renderAccount();
}


/* =========================================================
   LOAD FOLLOW RELATIONSHIPS AND COUNTS

   Source of truth:
   follows/{followerUid}/following/{targetUid}
========================================================= */

async function loadFollowStats() {

    if (!currentUser) return;

    const myFollowingRef = collection(
        db,
        "follows",
        currentUser.uid,
        "following"
    );

    const followersQuery = query(

        collectionGroup(db, "following"),

        where(
            "followingUid",
            "==",
            currentUser.uid
        )

    );

    try {

        const [
            followingSnapshot,
            followersSnapshot
        ] = await Promise.all([

            getDocs(myFollowingRef),

            getCountFromServer(followersQuery)

        ]);

        followingIds = followingSnapshot.docs.map(
            item => item.id
        );

        followingTotal = followingIds.length;

        followersTotal =
            followersSnapshot.data().count;

        renderAccount();

    } catch (error) {

        console.error(
            "Follow statistics loading error:",
            error
        );

        setText(el.followersCount, "—");

        setText(el.followingCount, "—");

        throw error;
    }
}


/* =========================================================
   RENDER ACCOUNT
========================================================= */

function renderAccount() {

    const name = displayName();

    const userName = username();

    const photo = avatarUrl();

    setText(
        el.accountName,
        name
    );

    setText(
        el.accountUsername,
        `@${userName}`
    );

    setText(
        el.accountBio,
        currentUserData.bio || ""
    );


    /* PROFILE AVATAR */

    if (el.accountAvatar) {

        el.accountAvatar.onerror = () => {

            el.accountAvatar.hidden = true;

            if (el.avatarFallback) {

                el.avatarFallback.textContent =
                    name.charAt(0).toUpperCase();

                el.avatarFallback.hidden = false;
            }
        };

        const safePhoto = validMediaUrl(photo);

        if (safePhoto) {

            el.accountAvatar.src = safePhoto;

            el.accountAvatar.loading = "eager";

            el.accountAvatar.decoding = "async";

            el.accountAvatar.fetchPriority = "high";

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


    /* PROFILE STATISTICS */

    setText(
        el.postsCount,
        postsData.length
    );

    setText(
        el.followersCount,
        Number(followersTotal).toLocaleString()
    );

    setText(
        el.followingCount,
        Number(followingTotal).toLocaleString()
    );
}


/* =========================================================
   PROFILE PICTURE GALLERY UPLOADER
========================================================= */

function setupAvatarUploader() {

    if (!el.accountAvatar) {

        console.warn(
            "Account avatar element was not found."
        );

        return;
    }

    if (avatarFileInput) return;


    /* HIDDEN PHONE GALLERY INPUT */

    avatarFileInput = document.createElement("input");

    avatarFileInput.type = "file";

    avatarFileInput.accept = "image/*";

    avatarFileInput.hidden = true;

    avatarFileInput.setAttribute(
        "aria-label",
        "Choose a profile picture"
    );

    document.body.appendChild(avatarFileInput);


    /* CAMERA BUTTON */

    avatarCameraButton = document.createElement("button");

    avatarCameraButton.type = "button";

    avatarCameraButton.className =
        "account-avatar-camera";

    avatarCameraButton.setAttribute(
        "aria-label",
        "Change profile picture"
    );

    avatarCameraButton.title =
        "Change profile picture";


    /* CAMERA ICON */

    const cameraSvg = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "svg"
    );

    cameraSvg.setAttribute("viewBox", "0 0 24 24");

    cameraSvg.setAttribute("width", "19");

    cameraSvg.setAttribute("height", "19");

    cameraSvg.setAttribute("fill", "none");

    cameraSvg.setAttribute("stroke", "currentColor");

    cameraSvg.setAttribute("stroke-width", "2");

    cameraSvg.setAttribute(
        "stroke-linecap",
        "round"
    );

    cameraSvg.setAttribute(
        "stroke-linejoin",
        "round"
    );

    const cameraBody = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "path"
    );

    cameraBody.setAttribute(
        "d",
        "M14 4H10L8 7H4C2.9 7 2 7.9 2 9V18C2 19.1 2.9 20 4 20H20C21.1 20 22 19.1 22 18V9C22 7.9 21.1 7 20 7H16L14 4Z"
    );

    const cameraLens = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "circle"
    );

    cameraLens.setAttribute("cx", "12");

    cameraLens.setAttribute("cy", "13");

    cameraLens.setAttribute("r", "3");

    cameraSvg.append(
        cameraBody,
        cameraLens
    );

    avatarCameraButton.appendChild(cameraSvg);


    /* BUTTON POSITIONING */

    const avatarContainer =
        el.accountAvatar.parentElement;

    if (!avatarContainer) return;

    if (
        getComputedStyle(avatarContainer).position === "static"
    ) {
        avatarContainer.style.position = "relative";
    }

    avatarCameraButton.style.cssText = `
        position: absolute;
        right: 2px;
        bottom: 2px;
        width: 38px;
        height: 38px;
        border-radius: 50%;
        border: 2px solid #ffffff;
        background: #d8bd83;
        color: #061329;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0;
        cursor: pointer;
        z-index: 20;
        box-shadow: 0 3px 12px rgba(0,0,0,0.22);
    `;

    avatarContainer.appendChild(
        avatarCameraButton
    );


    /* OPEN PHONE GALLERY */

    avatarCameraButton.addEventListener(
        "click",
        () => {

            if (avatarUploadRunning) return;

            avatarFileInput.click();
        }
    );


    /* HANDLE SELECTED IMAGE */

    avatarFileInput.addEventListener(
        "change",
        async () => {

            const file = avatarFileInput.files?.[0];

            if (!file) return;

            await uploadProfilePicture(file);

            avatarFileInput.value = "";
        }
    );
}


/* =========================================================
   UPLOAD PROFILE PICTURE
========================================================= */

async function uploadProfilePicture(file) {

    if (!currentUser || avatarUploadRunning) return;

    if (!file.type.startsWith("image/")) {

        alert(
            "Please choose an image file."
        );

        return;
    }

    if (file.size > MAX_AVATAR_SIZE) {

        alert(
            "Your profile picture must be 15 MB or smaller."
        );

        return;
    }

    avatarUploadRunning = true;

    if (avatarCameraButton) {

        avatarCameraButton.disabled = true;

        avatarCameraButton.style.opacity = "0.6";
    }

    const previousPath =
        currentUserData.avatarStoragePath || "";

    const extension = (
        file.name.split(".").pop() || "jpg"
    ).toLowerCase().replace(/[^a-z0-9]/g, "");

    const storagePath =
        `profile-avatars/${currentUser.uid}/` +
        `avatar_${Date.now()}.${extension || "jpg"}`;

    const storageRef = ref(
        storage,
        storagePath
    );

    try {

        if (avatarCameraButton) {

            avatarCameraButton.title =
                "Uploading profile picture...";
        }

        const uploadResult = await uploadBytes(
            storageRef,
            file,
            {
                contentType: file.type,

                customMetadata: {
                    uid: currentUser.uid,
                    purpose: "profile-avatar"
                }
            }
        );

        const downloadUrl = await getDownloadURL(
            uploadResult.ref
        );


        /*
           PRELOAD NEW IMAGE BEFORE DISPLAYING IT.
        */

        await preloadImage(downloadUrl);


        /* SAVE PROFILE IMAGE TO FIRESTORE */

        await setDoc(

            doc(db, "users", currentUser.uid),

            {
                avatar: downloadUrl,

                photoURL: downloadUrl,

                avatarStoragePath: storagePath,

                avatarUpdatedAt: serverTimestamp()
            },

            {
                merge: true
            }

        );


        /* UPDATE LOCAL PROFILE DATA */

        currentUserData.avatar = downloadUrl;

        currentUserData.photoURL = downloadUrl;

        currentUserData.avatarStoragePath = storagePath;

        renderAccount();


        /* UPDATE FIREBASE AUTH PROFILE */

        try {

            await updateProfile(
                currentUser,
                {
                    photoURL: downloadUrl
                }
            );

        } catch (authError) {

            console.warn(
                "Firebase Auth photo update unavailable:",
                authError
            );
        }


        /* REMOVE OLD STORAGE IMAGE IF AVAILABLE */

        if (
            previousPath &&
            previousPath !== storagePath
        ) {

            try {

                await deleteObject(
                    ref(storage, previousPath)
                );

            } catch (deleteError) {

                console.warn(
                    "Old profile picture cleanup skipped:",
                    deleteError
                );
            }
        }

        alert(
            "Your profile picture has been updated."
        );

    } catch (error) {

        console.error(
            "Profile picture upload error:",
            error
        );

        alert(
            "Unable to upload your profile picture. Please check your connection and Firebase Storage rules."
        );

    } finally {

        avatarUploadRunning = false;

        if (avatarCameraButton) {

            avatarCameraButton.disabled = false;

            avatarCameraButton.style.opacity = "1";

            avatarCameraButton.title =
                "Change profile picture";
        }
    }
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

    setText(
        el.postsCount,
        postsData.length
    );
}


/* =========================================================
   RENDER POSTS
========================================================= */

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

        const tile = makeElement(
            "div",
            "content-tile"
        );

        const imageUrl = postImage(post);

        if (imageUrl) {

            const image = createOptimizedImage({

                url: imageUrl,

                alt: "Your IQRANIX post",

                priority: false

            });

            if (image) {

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


/* =========================================================
   RENDER REELS
========================================================= */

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

        const tile = makeElement(
            "div",
            "content-tile"
        );

        const thumbnail = reelThumbnail(reel);

        const videoUrl = reelVideoUrl(reel);

        if (thumbnail) {

            const image = createOptimizedImage({

                url: thumbnail,

                alt: "Your IQRANIX Reel",

                priority: false

            });

            if (image) {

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

        deleteButton.addEventListener(
            "click",
            event => {

                event.stopPropagation();

                deleteOwnReel(reel.id);
            }
        );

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

        const reelRef = doc(
            db,
            "reels",
            reelId
        );

        const snapshot = await getDoc(reelRef);

        if (!snapshot.exists()) {

            alert("This Reel no longer exists.");

            await loadReels();

            return;
        }

        if (snapshot.data().uid !== currentUser.uid) {

            alert(
                "You can only delete your own Reels."
            );

            return;
        }

        await deleteDoc(reelRef);

        await loadReels();

        alert("Reel deleted successfully.");

    } catch (error) {

        console.error(
            "Reel deletion error:",
            error
        );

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


    /*
       PRELOAD FIRST FOUR SUGGESTED AVATARS.

       Wait for these images to load before creating
       and displaying the suggestion cards.

       Members without profile pictures are skipped.
    */

    const priorityUsers = users.slice(
        0,
        SUGGESTION_PRELOAD_LIMIT
    );

    const priorityAvatarUrls = priorityUsers

        .map(user => avatarUrl(user))

        .map(validMediaUrl)

        .filter(Boolean);

    await preloadImages(priorityAvatarUrls);


    /*
       DISPLAY SUGGESTIONS AFTER PRIORITY PRELOADING.
    */

    users.forEach((user, index) => {

        container.appendChild(
            createSuggestionCard(
                user,
                index < SUGGESTION_PRELOAD_LIMIT
            )
        );

    });
}


/* =========================================================
   CREATE TAPPABLE MEMBER CARD
========================================================= */

function createSuggestionCard(user, priority = false) {

    const card = makeElement(
        "article",
        "suggestion-card"
    );

    const name = displayName(user);

    const userName = username(user);

    const photo = avatarUrl(user);

    const safePhoto = validMediaUrl(photo);


    /* CARD ACCESSIBILITY */

    card.setAttribute(
        "role",
        "link"
    );

    card.setAttribute(
        "aria-label",
        `View ${name}'s IQRANIX account`
    );

    card.tabIndex = 0;

    card.style.cursor = "pointer";


    /* OPEN PUBLIC MEMBER ACCOUNT */

    function openMemberAccount() {

        if (
            !user.id ||
            user.id === currentUser.uid
        ) {
            return;
        }

        window.location.href =
            `member.html?uid=${encodeURIComponent(user.id)}`;
    }


    /* CARD CLICK */

    card.addEventListener("click", event => {

        if (event.target.closest("button")) {
            return;
        }

        openMemberAccount();
    });


    /* KEYBOARD ACCESS */

    card.addEventListener("keydown", event => {

        if (
            event.key === "Enter" ||
            event.key === " "
        ) {

            event.preventDefault();

            openMemberAccount();
        }
    });


    /* MEMBER AVATAR */

    if (safePhoto) {

        const image = createOptimizedImage({

            url: safePhoto,

            alt: `${name}'s profile picture`,

            className: "suggestion-avatar",

            priority

        });

        if (image) {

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

    } else {

        card.appendChild(
            makeElement(
                "div",
                "suggestion-fallback",
                name.charAt(0).toUpperCase()
            )
        );
    }


    /* MEMBER NAME */

    card.appendChild(
        makeElement(
            "div",
            "suggestion-name",
            name
        )
    );


    /* USERNAME */

    card.appendChild(
        makeElement(
            "div",
            "suggestion-username",
            `@${userName}`
        )
    );


    /* FOLLOW BUTTON */

    const alreadyFollowed =
        followingIds.includes(user.id);

    const button = makeElement(
        "button",
        "follow-button",
        alreadyFollowed ? "Followed" : "Follow"
    );

    button.type = "button";

    button.disabled = alreadyFollowed;

    button.setAttribute(
        "aria-label",
        alreadyFollowed
            ? `Followed ${name}`
            : `Follow ${name}`
    );

    button.addEventListener(
        "click",
        async event => {

            event.stopPropagation();

            if (
                followingIds.includes(user.id) ||
                button.disabled
            ) {

                button.textContent = "Followed";

                button.disabled = true;

                return;
            }

            button.disabled = true;

            button.textContent = "Following...";

            try {

                await followUser(user.id);

                button.textContent = "Followed";

                button.disabled = true;

                button.setAttribute(
                    "aria-label",
                    `Followed ${name}`
                );

            } catch (error) {

                console.error(
                    "Follow error:",
                    error
                );

                button.disabled = false;

                button.textContent = "Follow";

                alert(
                    "Unable to follow this account. Please try again."
                );
            }
        }
    );

    card.appendChild(button);

    return card;
}


/* =========================================================
   FOLLOW USER

   Relationship document:
   follows/{followerUid}/following/{targetUid}
========================================================= */

async function followUser(targetUid) {

    if (
        !currentUser ||
        !targetUid ||
        targetUid === currentUser.uid
    ) {
        return false;
    }

    const myUserRef = doc(
        db,
        "users",
        currentUser.uid
    );

    const targetUserRef = doc(
        db,
        "users",
        targetUid
    );

    const relationshipRef = doc(
        db,
        "follows",
        currentUser.uid,
        "following",
        targetUid
    );

    const result = await runTransaction(
        db,
        async transaction => {

            const relationshipSnapshot =
                await transaction.get(relationshipRef);

            if (relationshipSnapshot.exists()) {

                return "already-followed";
            }

            const [
                myUserSnapshot,
                targetUserSnapshot
            ] = await Promise.all([

                transaction.get(myUserRef),

                transaction.get(targetUserRef)

            ]);

            if (
                !myUserSnapshot.exists() ||
                !targetUserSnapshot.exists()
            ) {

                throw new Error(
                    "User account not found."
                );
            }

            transaction.set(
                relationshipRef,
                {

                    followerUid: currentUser.uid,

                    followingUid: targetUid,

                    createdAt: serverTimestamp()

                }
            );

            return "followed";
        }
    );

    if (
        result === "followed" ||
        result === "already-followed"
    ) {

        if (!followingIds.includes(targetUid)) {

            followingIds.push(targetUid);
        }

        followingTotal = followingIds.length;

        renderAccount();

        await loadFollowStats();

        return true;
    }

    return false;
}


/* =========================================================
   UNFOLLOW USER
========================================================= */

async function unfollowUser(targetUid) {

    if (
        !currentUser ||
        !targetUid ||
        targetUid === currentUser.uid
    ) {
        return false;
    }

    const relationshipRef = doc(
        db,
        "follows",
        currentUser.uid,
        "following",
        targetUid
    );

    const result = await runTransaction(
        db,
        async transaction => {

            const relationshipSnapshot =
                await transaction.get(relationshipRef);

            if (!relationshipSnapshot.exists()) {

                return false;
            }

            transaction.delete(relationshipRef);

            return true;
        }
    );

    followingIds = followingIds.filter(
        id => id !== targetUid
    );

    followingTotal = followingIds.length;

    renderAccount();

    await loadFollowStats();

    return result;
}


/* =========================================================
   COMMUNITY MEMBER COUNT
========================================================= */

async function loadCommunityMembers() {

    if (!el.communityMembersCount) return;

    try {

        const result = await getCountFromServer(
            collection(db, "users")
        );

        const total = result.data().count;

        setText(
            el.communityMembersCount,
            Number(total).toLocaleString()
        );

    } catch (error) {

        console.warn(
            "Community member count unavailable:",
            error
        );

        setText(
            el.communityMembersCount,
            "—"
        );
    }
}


/* =========================================================
   QURAN / FAITH PROGRESS
========================================================= */

function loadFaithProgress() {

    /*
       Expected optional Firestore field:

       users/{uid}.quranPagesRead

       This does not create or modify Quran progress.
       It only displays a value if one is already saved.
    */

    const savedPages = Number(
        currentUserData.quranPagesRead || 0
    );

    const pages = Math.max(
        0,
        Math.min(
            TOTAL_QURAN_PAGES,
            Math.floor(savedPages)
        )
    );

    const percentage = (
        pages / TOTAL_QURAN_PAGES
    ) * 100;

    setText(
        el.quranPagesRead,
        pages
    );

    setText(
        el.quranTotalPages,
        TOTAL_QURAN_PAGES
    );

    if (el.quranProgressBar) {

        el.quranProgressBar.style.width =
            `${percentage}%`;
    }
}


/* =========================================================
   EDIT PROFILE
========================================================= */

function openEditModal() {

    if (!el.editName || !el.editBio) return;

    el.editName.value = displayName();

    el.editBio.value =
        currentUserData.bio || "";

    setText(
        el.editStatus,
        ""
    );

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

    if (
        name.length > 50 ||
        bio.length > 180
    ) {

        setText(
            el.editStatus,
            "Please shorten your information."
        );

        return;
    }

    el.saveAccountButton.disabled = true;

    el.saveAccountButton.textContent =
        "Saving...";

    setText(
        el.editStatus,
        ""
    );

    try {

        const userRef = doc(
            db,
            "users",
            currentUser.uid
        );

        await setDoc(
            userRef,
            {

                displayName: name,

                name: name,

                bio: bio

            },
            {
                merge: true
            }
        );

        await updateProfile(
            currentUser,
            {
                displayName: name
            }
        );

        currentUserData.displayName = name;

        currentUserData.name = name;

        currentUserData.bio = bio;

        renderAccount();

        hide(el.editModal);

    } catch (error) {

        console.error(
            "Profile update error:",
            error
        );

        setText(
            el.editStatus,
            "Could not save changes. Please try again."
        );

    } finally {

        el.saveAccountButton.disabled = false;

        el.saveAccountButton.textContent =
            "Save changes";
    }
}


/* =========================================================
   SHARE PROFILE
========================================================= */

function openShareModal() {

    const userName = username();

    const link =
        `${window.location.origin}` +
        `${window.location.pathname}` +
        `?username=${encodeURIComponent(userName)}`;

    setText(
        el.shareProfileLink,
        link
    );

    el.copyProfileLink.textContent = "Copy";

    show(el.shareModal);
}


async function copyProfileLink() {

    const link =
        el.shareProfileLink?.textContent;

    if (!link) return;

    try {

        await navigator.clipboard.writeText(link);

        el.copyProfileLink.textContent =
            "Copied!";

    } catch (error) {

        console.warn(
            "Clipboard API unavailable:",
            error
        );

        const temporaryInput =
            document.createElement("textarea");

        temporaryInput.value = link;

        temporaryInput.style.position = "fixed";

        temporaryInput.style.opacity = "0";

        document.body.appendChild(
            temporaryInput
        );

        temporaryInput.select();

        try {

            const copied =
                document.execCommand("copy");

            if (!copied) {
                throw new Error("Copy command failed.");
            }

            el.copyProfileLink.textContent =
                "Copied!";

        } catch {

            alert(
                "Unable to copy the profile link."
            );

        }

        temporaryInput.remove();
    }
}


/* =========================================================
   POSTS / REELS TABS
========================================================= */

function setupTabs() {

    document.querySelectorAll(
        ".content-tab"
    ).forEach(tab => {

        tab.addEventListener("click", () => {

            const selected = tab.dataset.tab;

            document.querySelectorAll(
                ".content-tab"
            ).forEach(item => {

                item.classList.toggle(
                    "active",
                    item === tab
                );
            });

            el.postsPanel?.classList.toggle(
                "active",
                selected === "posts"
            );

            el.reelsPanel?.classList.toggle(
                "active",
                selected === "reels"
            );
        });
    });
}


/* =========================================================
   ACCOUNT EVENTS
========================================================= */

function setupEvents() {


    /* BACK BUTTON */

    el.backButton?.addEventListener(
        "click",
        () => {

            if (window.history.length > 1) {

                window.history.back();

            } else {

                window.location.href =
                    "community.html";
            }
        }
    );


    /* SETTINGS MENU */

    el.settingsButton?.addEventListener(
        "click",
        event => {

            event.stopPropagation();

            el.settingsMenu?.classList.toggle(
                "hidden"
            );
        }
    );


    el.settingsEditButton?.addEventListener(
        "click",
        () => {

            hide(el.settingsMenu);

            openEditModal();
        }
    );


    /* EDIT PROFILE */

    el.editAccountButton?.addEventListener(
        "click",
        openEditModal
    );


    el.closeEditModal?.addEventListener(
        "click",
        () => hide(el.editModal)
    );


    el.saveAccountButton?.addEventListener(
        "click",
        saveAccount
    );


    /* SHARE PROFILE */

    el.shareProfileButton?.addEventListener(
        "click",
        openShareModal
    );


    el.closeShareModal?.addEventListener(
        "click",
        () => hide(el.shareModal)
    );


    el.copyProfileLink?.addEventListener(
        "click",
        copyProfileLink
    );


    /* SIGN OUT */

    el.signOutButton?.addEventListener(
        "click",
        async () => {

            const confirmed = confirm(
                "Are you sure you want to sign out?"
            );

            if (!confirmed) return;

            try {

                await signOut(auth);

                window.location.replace(
                    "login.html"
                );

            } catch (error) {

                console.error(
                    "Sign out error:",
                    error
                );

                alert(
                    "Unable to sign out. Please try again."
                );
            }
        }
    );


    /* CLOSE MODALS WHEN BACKGROUND IS TAPPED */

    el.editModal?.addEventListener(
        "click",
        event => {

            if (event.target === el.editModal) {

                hide(el.editModal);
            }
        }
    );


    el.shareModal?.addEventListener(
        "click",
        event => {

            if (event.target === el.shareModal) {

                hide(el.shareModal);
            }
        }
    );


    /* CLOSE SETTINGS WHEN OUTSIDE IS TAPPED */

    document.addEventListener(
        "click",
        event => {

            if (

                !el.settingsMenu?.contains(event.target) &&

                !el.settingsButton?.contains(event.target)

            ) {

                hide(el.settingsMenu);
            }
        }
    );


    /* POSTS AND REELS */

    setupTabs();


    /* ESCAPE KEY */

    document.addEventListener(
        "keydown",
        event => {

            if (event.key === "Escape") {

                hide(el.editModal);

                hide(el.shareModal);

                hide(el.settingsMenu);
            }
        }
    );

}


/* =========================================================
   END — IQRANIX ACCOUNT
========================================================= */
