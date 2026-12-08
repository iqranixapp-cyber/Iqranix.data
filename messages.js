
import { app, auth, db } from "./firebase-config.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    collection,
    doc,
    getDoc,
    getDocs,
    setDoc,
    addDoc,
    updateDoc,
    deleteDoc,
    query,
    where,
    limit,
    onSnapshot,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

// ============================================================
// CONFIGURATION
// ============================================================

const MEDIA_WORKER_URL =
    "https://iqranix-messages-media.athmanbilal16.workers.dev";

const MAX_MESSAGE_LENGTH = 2000;
const MAX_IMAGE_SIZE = 15 * 1024 * 1024;
const MAX_VIDEO_SIZE = 50 * 1024 * 1024;
const MAX_DOCUMENT_SIZE = 20 * 1024 * 1024;
const MAX_AUDIO_SIZE = 20 * 1024 * 1024;
const MAX_VOICE_DURATION = 120;

const $ = id => document.getElementById(id);

// ============================================================
// DOM HELPERS
// ============================================================

const show = element => {
    if (element) element.hidden = false;
};

const hide = element => {
    if (element) element.hidden = true;
};

function escapeHTML(value = "") {
    return String(value).replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[character]);
}

function toast(message) {
    const element = $("messageToast");
    if (!element) return;

    element.textContent = message;
    element.classList.add("show");

    clearTimeout(toast.timer);

    toast.timer = setTimeout(() => {
        element.classList.remove("show");
    }, 2800);
}

function initials(name = "?") {
    return String(name)
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map(part => part[0] || "")
        .join("")
        .toUpperCase() || "?";
}

function formatTime(timestamp) {
    if (!timestamp) return "";

    const date = timestamp.toDate
        ? timestamp.toDate()
        : new Date(timestamp);

    if (Number.isNaN(date.getTime())) return "";

    const now = new Date();

    if (date.toDateString() === now.toDateString()) {
        return date.toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit"
        });
    }

    return date.toLocaleDateString([], {
        day: "numeric",
        month: "short"
    });
}

function getTimestampValue(timestamp) {
    if (!timestamp) return 0;

    if (typeof timestamp.toMillis === "function") {
        return timestamp.toMillis();
    }

    if (timestamp instanceof Date) {
        return timestamp.getTime();
    }

    return new Date(timestamp).getTime() || 0;
}

function safeAvatar(photo, name) {
    if (photo) {
        return `
            <img
                src="${escapeHTML(photo)}"
                alt="${escapeHTML(name)}"
                loading="lazy"
                onerror="this.style.display='none'"
            >
        `;
    }

    return `<span>${escapeHTML(initials(name))}</span>`;
}

function setScreen(screenId) {
    document.querySelectorAll(".screen").forEach(screen => {
        screen.classList.toggle("active", screen.id === screenId);
    });
}

function showInbox() {
    setScreen("inboxScreen");
}

function showPeople() {
    setScreen("peopleScreen");
    $("peopleSearch")?.focus();
}

function showChat() {
    setScreen("chatScreen");
}

// ============================================================
// APPLICATION STATE
// ============================================================

let currentUser = null;
let currentProfile = null;

let conversations = [];
let people = [];

let blockedUsers = new Set();
let hiddenConversations = new Set();

let activeConversationId = null;
let activeContact = null;
let activeConversation = null;

let currentMessages = [];

let selectedMessage = null;
let selectedMessages = new Set();
let selectedForwardIds = new Set();

let activeFilter = "all";
let oldestFirst = false;

let unsubscribeConversations = null;
let unsubscribeMessages = null;
let unsubscribeBlocks = null;
let unsubscribeHidden = null;

let mediaRecorder = null;
let recordingChunks = [];
let recordingTimer = null;
let recordingStartedAt = 0;
let recordingStream = null;

let replyingTo = null;

let forwardingMessage = null;
let forwardingSourceConversationId = null;

// Cache authenticated media downloads while a chat is open.
const mediaURLCache = new Map();

// ============================================================
// MEDIA CACHE
// ============================================================

function clearMediaURLCache() {
    for (const value of mediaURLCache.values()) {
        if (value.url) URL.revokeObjectURL(value.url);
    }

    mediaURLCache.clear();
}

async function getFirebaseToken() {
    if (!currentUser) {
        throw new Error("You are not signed in.");
    }

    return currentUser.getIdToken();
}

async function uploadToR2(file, conversationId) {
    const token = await getFirebaseToken();

    const formData = new FormData();

    formData.append("file", file, file.name);
    formData.append("conversationId", conversationId);

    const response = await fetch(`${MEDIA_WORKER_URL}/upload`, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${token}`
        },
        body: formData
    });

    let result;

    try {
        result = await response.json();
    } catch {
        throw new Error("The media server returned an invalid response.");
    }

    if (!response.ok || !result.success || !result.key) {
        throw new Error(
            result.error || `Upload failed (${response.status}).`
        );
    }

    return result;
}

async function downloadR2Media(conversationId, key) {
    const token = await getFirebaseToken();

    const url =
        `${MEDIA_WORKER_URL}/download` +
        `?conversationId=${encodeURIComponent(conversationId)}` +
        `&key=${encodeURIComponent(key)}`;

    const response = await fetch(url, {
        method: "GET",
        headers: {
            Authorization: `Bearer ${token}`
        }
    });

    if (!response.ok) {
        let errorMessage = "Could not download this attachment.";

        try {
            const result = await response.json();
            errorMessage = result.error || errorMessage;
        } catch {
            // Keep the default message.
        }

        throw new Error(errorMessage);
    }

    return response.blob();
}

async function getR2ObjectURL(conversationId, key) {
    const cacheKey = `${conversationId}|${key}`;

    if (mediaURLCache.has(cacheKey)) {
        return mediaURLCache.get(cacheKey).promise;
    }

    const entry = {
        url: null,
        promise: null
    };

    entry.promise = downloadR2Media(conversationId, key)
        .then(blob => {
            const objectURL = URL.createObjectURL(blob);

            entry.url = objectURL;

            return objectURL;
        })
        .catch(error => {
            mediaURLCache.delete(cacheKey);
            throw error;
        });

    mediaURLCache.set(cacheKey, entry);

    return entry.promise;
}

function attachR2Media(element, message, conversationId) {
    if (!element || !message.mediaKey) return;

    element.dataset.loading = "true";

    getR2ObjectURL(conversationId, message.mediaKey)
        .then(objectURL => {
            if (!element.isConnected) return;

            if (activeConversationId !== conversationId) return;

            if (message.type === "document") {
                element.href = objectURL;
                element.download = message.fileName || "attachment";
            } else {
                element.src = objectURL;
            }

            element.dataset.loading = "false";
        })
        .catch(error => {
            console.error("Media download:", error);

            if (!element.isConnected) return;

            element.dataset.loading = "false";

            if (message.type === "document") {
                element.textContent = "Attachment unavailable";
            } else {
                element.alt = "Attachment unavailable";
                element.poster = "";
            }

            toast("Unable to load an attachment.");
        });
}

// ============================================================
// FILE TYPE VALIDATION
// ============================================================

function getFileExtension(filename = "") {
    return filename.includes(".")
        ? filename.split(".").pop().toLowerCase()
        : "";
}

function isAllowedDocument(file) {
    const extension = getFileExtension(file.name);

    const allowedExtensions = [
        "pdf",
        "txt",
        "doc",
        "docx"
    ];

    const allowedTypes = [
        "application/pdf",
        "text/plain",
        "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    ];

    return (
        allowedExtensions.includes(extension) &&
        allowedTypes.includes(file.type)
    );
}

function validateAttachment(file, type) {
    const limits = {
        image: MAX_IMAGE_SIZE,
        video: MAX_VIDEO_SIZE,
        document: MAX_DOCUMENT_SIZE,
        audio: MAX_AUDIO_SIZE
    };

    if (!limits[type]) {
        throw new Error("Unsupported attachment type.");
    }

    if (file.size > limits[type]) {
        throw new Error("This file is too large.");
    }

    if (type === "image" && !file.type.startsWith("image/")) {
        throw new Error("Choose an image file.");
    }

    if (type === "video" && !file.type.startsWith("video/")) {
        throw new Error("Choose a video file.");
    }

    if (type === "audio" && !file.type.startsWith("audio/")) {
        throw new Error("Choose an audio file.");
    }

    if (type === "document" && !isAllowedDocument(file)) {
        throw new Error(
            "Only PDF, TXT, DOC and DOCX files are supported currently."
        );
    }
}

// ============================================================
// INITIAL SCREEN
// ============================================================

showInbox();

hide($("messagesLoading"));
hide($("emptyInboxState"));
hide($("peopleEmptyState"));
hide($("chatEmptyState"));

// ============================================================
// PROFILE HELPERS
// ============================================================

function profileName(profile) {
    return (
        profile?.displayName ||
        profile?.fullName ||
        profile?.name ||
        profile?.username ||
        "IQRANIX Member"
    );
}

function profilePhoto(profile) {
    return (
        profile?.photoURL ||
        profile?.photoUrl ||
        profile?.avatar ||
        profile?.profilePicture ||
        ""
    );
}

function profileUsername(profile) {
    return String(profile?.username || "").replace(/^@/, "");
}

async function loadCurrentProfile(user) {
    const snapshot = await getDoc(doc(db, "users", user.uid));

    if (!snapshot.exists()) {
        window.location.replace("create-username.html");
        return null;
    }

    const profile = snapshot.data();

    if (!profile.username) {
        window.location.replace("create-username.html");
        return null;
    }

    return {
        uid: user.uid,
        ...profile
    };
}

// ============================================================
// AUTHENTICATION
// ============================================================

onAuthStateChanged(auth, async user => {
    if (!user) {
        window.location.replace("login.html");
        return;
    }

    currentUser = user;

    try {
        currentProfile = await loadCurrentProfile(user);

        if (!currentProfile) return;

        startInboxListeners();
        startBlockListener();
        startHiddenListener();

    } catch (error) {
        console.error("IQRANIX profile error:", error);
        toast("Unable to load your profile. Please refresh.");
    }
});

// ============================================================
// BLOCKED USERS
// ============================================================

function startBlockListener() {
    if (unsubscribeBlocks) unsubscribeBlocks();

    const blocksRef = collection(
        db,
        "blocks",
        currentUser.uid,
        "users"
    );

    unsubscribeBlocks = onSnapshot(blocksRef, snapshot => {
        blockedUsers = new Set(
            snapshot.docs.map(item => item.id)
        );

        renderConversations();
    }, error => {
        console.error("Block listener:", error);
    });
}

async function blockContact(uid) {
    if (!uid || uid === currentUser.uid) return;

    try {
        await setDoc(
            doc(db, "blocks", currentUser.uid, "users", uid),
            {
                blockedAt: serverTimestamp()
            }
        );

        toast("Contact blocked.");
        closeConversationOptions();
        closeChatListener();
        showInbox();

    } catch (error) {
        console.error(error);
        toast("Could not block this contact.");
    }
}

// ============================================================
// HIDDEN CONVERSATIONS
// ============================================================

function startHiddenListener() {
    if (unsubscribeHidden) unsubscribeHidden();

    const hiddenRef = collection(
        db,
        "users",
        currentUser.uid,
        "hiddenConversations"
    );

    unsubscribeHidden = onSnapshot(hiddenRef, snapshot => {
        hiddenConversations = new Set(
            snapshot.docs.map(item => item.id)
        );

        renderConversations();
    }, error => {
        console.error("Hidden conversations:", error);
    });
}

async function hideConversation() {
    if (!activeConversationId) return;

    try {
        await setDoc(
            doc(
                db,
                "users",
                currentUser.uid,
                "hiddenConversations",
                activeConversationId
            ),
            {
                hiddenAt: serverTimestamp()
            }
        );

        toast("Conversation hidden.");
        closeConversationOptions();
        closeChatListener();
        showInbox();

    } catch (error) {
        console.error(error);
        toast("Could not hide conversation.");
    }
}

// ============================================================
// INBOX LISTENER
// ============================================================

function startInboxListeners() {
    if (unsubscribeConversations) {
        unsubscribeConversations();
    }

    const conversationsRef = query(
        collection(db, "conversations"),
        where("participants", "array-contains", currentUser.uid)
    );

    unsubscribeConversations = onSnapshot(
        conversationsRef,
        snapshot => {
            conversations = snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }));

            renderConversations();

            if (activeConversationId) {
                activeConversation = conversations.find(
                    item => item.id === activeConversationId
                ) || activeConversation;
            }
        },
        error => {
            console.error("Inbox listener:", error);
            toast("Could not load conversations.");
        }
    );
}

// ============================================================
// CONVERSATION HELPERS
// ============================================================

function getOtherParticipant(conversation) {
    const participants = conversation?.participants || [];

    const uid = participants.find(
        participant => participant !== currentUser.uid
    );

    if (!uid) return null;

    const names = conversation.participantNames || {};
    const usernames = conversation.participantUsernames || {};
    const photos = conversation.participantPhotos || {};

    return {
        uid,
        name: names[uid] || "IQRANIX Member",
        username: usernames[uid] || "",
        photo: photos[uid] || ""
    };
}

function getUnreadCount(conversation) {
    return Number(
        conversation?.unreadCounts?.[currentUser.uid] || 0
    );
}

function isPinned(conversation) {
    return Boolean(
        conversation?.pinned?.[currentUser.uid] ||
        conversation?.states?.[currentUser.uid]?.pinned
    );
}

function isMuted(conversation) {
    return Boolean(
        conversation?.muted?.[currentUser.uid]
    );
}

function getLastMessageText(conversation) {
    const message = conversation?.lastMessage;

    if (!message) return "Start a conversation";
    if (typeof message === "string") return message;

    if (message.type === "image") return "📷 Photo";
    if (message.type === "video") return "🎥 Video";
    if (message.type === "document") return "📄 Document";
    if (message.type === "audio") return "♫ Audio";
    if (message.type === "voice") return "🎙 Voice note";

    return message.text || "Message";
}

// ============================================================
// RENDER INBOX
// ============================================================

function renderConversations() {
    const list = $("conversationList");
    if (!list || !currentUser) return;

    const search = (
        $("conversationSearch")?.value || ""
    ).trim().toLowerCase();

    const unreadTotal = conversations.reduce(
        (total, conversation) =>
            total + getUnreadCount(conversation),
        0
    );

    const pinnedTotal = conversations.filter(isPinned).length;

    if ($("allCount")) $("allCount").textContent = conversations.length;
    if ($("unreadCount")) $("unreadCount").textContent = unreadTotal;
    if ($("pinnedCount")) $("pinnedCount").textContent = pinnedTotal;

    let filtered = conversations.filter(conversation => {
        if (hiddenConversations.has(conversation.id)) return false;

        const contact = getOtherParticipant(conversation);

        if (!contact) return false;
        if (blockedUsers.has(contact.uid)) return false;

        if (
            activeFilter === "unread" &&
            getUnreadCount(conversation) === 0
        ) return false;

        if (activeFilter === "pinned" && !isPinned(conversation)) {
            return false;
        }

        if (search) {
            const searchable = [
                contact.name,
                contact.username,
                getLastMessageText(conversation)
            ].join(" ").toLowerCase();

            if (!searchable.includes(search)) return false;
        }

        return true;
    });

    filtered.sort((a, b) => {
        if (isPinned(a) !== isPinned(b)) {
            return isPinned(a) ? -1 : 1;
        }

        const aTime = getTimestampValue(a.lastMessageAt);
        const bTime = getTimestampValue(b.lastMessageAt);

        return oldestFirst
            ? aTime - bTime
            : bTime - aTime;
    });

    list.innerHTML = "";

    $("emptyInboxState")?.classList.toggle(
        "visible",
        filtered.length === 0
    );

    list.style.display = filtered.length === 0 ? "none" : "block";

    if (!filtered.length) {
        if ($("emptyInboxNewMessage")) {
            $("emptyInboxNewMessage").onclick = showPeople;
        }
        return;
    }

    filtered.forEach(conversation => {
        const contact = getOtherParticipant(conversation);
        const unread = getUnreadCount(conversation);

        const row = document.createElement("button");

        row.type = "button";
        row.className = "conversation-item" +
            (unread ? " unread" : "");

        row.dataset.conversationId = conversation.id;

        row.innerHTML = `
            <div class="conversation-avatar">
                ${safeAvatar(contact.photo, contact.name)}
            </div>

            <div class="conversation-content">
                <div class="conversation-topline">
                    <span class="conversation-name">
                        ${escapeHTML(contact.name)}
                    </span>

                    <span class="conversation-time">
                        ${escapeHTML(formatTime(conversation.lastMessageAt))}
                    </span>
                </div>

                <div class="conversation-bottomline">
                    <span class="conversation-preview">
                        ${escapeHTML(getLastMessageText(conversation))}
                    </span>

                    <span class="conversation-meta">
                        ${isPinned(conversation)
                            ? '<span class="pinned-indicator">⌖</span>'
                            : ""
                        }

                        ${unread
                            ? `<span class="unread-badge">${unread}</span>`
                            : ""
                        }
                    </span>
                </div>
            </div>
        `;

        row.addEventListener("click", () => {
            openConversation(conversation, contact);
        });

        list.appendChild(row);
    });
}

// ============================================================
// INBOX FILTERS AND SEARCH
// ============================================================

$("inboxFilters")?.addEventListener("click", event => {
    const button = event.target.closest("[data-filter]");
    if (!button) return;

    activeFilter = button.dataset.filter;

    document.querySelectorAll("[data-filter]").forEach(item => {
        item.classList.toggle(
            "active",
            item.dataset.filter === activeFilter
        );
    });

    renderConversations();
});

$("conversationSearch")?.addEventListener("input", () => {
    const value = $("conversationSearch").value;

    if ($("clearConversationSearch")) {
        $("clearConversationSearch").hidden = !value;
    }

    renderConversations();
});

$("clearConversationSearch")?.addEventListener("click", () => {
    $("conversationSearch").value = "";
    $("clearConversationSearch").hidden = true;
    renderConversations();
});

$("sortConversationsButton")?.addEventListener("click", () => {
    oldestFirst = !oldestFirst;

    $("sortConversationsButton").innerHTML =
        (oldestFirst ? "Oldest" : "Recent") +
        `<svg viewBox="0 0 24 24" fill="none">
            <path d="m7 10 5 5 5-5"
            stroke="currentColor" stroke-width="1.8"
            stroke-linecap="round" stroke-linejoin="round"/>
        </svg>`;

    renderConversations();
});

// ============================================================
// NEW CONVERSATION
// ============================================================

$("newMessageButton")?.addEventListener("click", showPeople);
$("emptyInboxNewMessage")?.addEventListener("click", showPeople);
$("peopleBackButton")?.addEventListener("click", showInbox);

$("peopleSearch")?.addEventListener("input", event => {
    const value = event.target.value.trim();

    if ($("clearPeopleSearch")) {
        $("clearPeopleSearch").hidden = !value;
    }

    if (!value) {
        $("peopleList").innerHTML = "";
        $("peopleResultsCount").textContent = "";
        $("peopleEmptyState")?.classList.add("visible");
        return;
    }

    searchPeople(value);
});

$("clearPeopleSearch")?.addEventListener("click", () => {
    $("peopleSearch").value = "";
    $("peopleSearch").dispatchEvent(new Event("input"));
    $("peopleSearch").focus();
});

// ============================================================
// SEARCH REGISTERED USERS
// ============================================================

let peopleSearchTimer = null;
let peopleSearchSequence = 0;

function searchPeople(searchTerm) {
    clearTimeout(peopleSearchTimer);

    peopleSearchTimer = setTimeout(async () => {
        const sequence = ++peopleSearchSequence;

        try {
            const usersQuery = query(
                collection(db, "users"),
                limit(100)
            );

            const snapshot = await getDocs(usersQuery);

            if (sequence !== peopleSearchSequence) return;

            const term = searchTerm.toLowerCase();

            people = snapshot.docs
                .map(item => ({
                    uid: item.id,
                    ...item.data()
                }))
                .filter(profile => {
                    if (profile.uid === currentUser.uid) return false;
                    if (!profile.username) return false;
                    if (blockedUsers.has(profile.uid)) return false;

                    const name = profileName(profile).toLowerCase();
                    const username = profileUsername(profile).toLowerCase();

                    return name.includes(term) || username.includes(term);
                });

            renderPeople();

        } catch (error) {
            console.error("People search:", error);
            toast("Unable to search members.");
        }
    }, 300);
}

function renderPeople() {
    const list = $("peopleList");
    if (!list) return;

    list.innerHTML = "";

    $("peopleResultsCount").textContent = `${people.length} found`;

    $("peopleEmptyState")?.classList.toggle(
        "visible",
        people.length === 0
    );

    people.forEach(profile => {
        const name = profileName(profile);
        const username = profileUsername(profile);
        const photo = profilePhoto(profile);

        const row = document.createElement("button");

        row.type = "button";
        row.className = "person-item";

        row.innerHTML = `
            <div class="person-avatar">
                ${safeAvatar(photo, name)}
            </div>

            <div class="person-info">
                <span class="person-name">
                    ${escapeHTML(name)}
                </span>

                <span class="person-username">
                    @${escapeHTML(username)}
                </span>
            </div>

            <span class="person-message-action">
                <svg viewBox="0 0 24 24" fill="none">
                    <path d="M21 11.5a8.5 8.5 0 0 1-9 8.5
                    9.4 9.4 0 0 1-4-.9L3 21l1.9-4.5
                    A8.5 8.5 0 1 1 21 11.5Z"
                    stroke="currentColor" stroke-width="1.7"
                    stroke-linejoin="round"/>
                </svg>
            </span>
        `;

        row.addEventListener("click", () => {
            startConversation(profile);
        });

        list.appendChild(row);
    });
}

// ============================================================
// CREATE OR OPEN CONVERSATION
// ============================================================

async function startConversation(profile) {
    if (!currentUser || !profile?.uid) return;

    if (blockedUsers.has(profile.uid)) {
        toast("This contact is blocked.");
        return;
    }

    const participants = [
        currentUser.uid,
        profile.uid
    ].sort();

    const conversationId = participants.join("_");

    const conversationRef = doc(
        db,
        "conversations",
        conversationId
    );

    try {
        const existing = await getDoc(conversationRef);

        const names = {
            [currentUser.uid]: profileName(currentProfile),
            [profile.uid]: profileName(profile)
        };

        const usernames = {
            [currentUser.uid]: profileUsername(currentProfile),
            [profile.uid]: profileUsername(profile)
        };

        const photos = {
            [currentUser.uid]: profilePhoto(currentProfile),
            [profile.uid]: profilePhoto(profile)
        };

        if (!existing.exists()) {
            await setDoc(conversationRef, {
                participants,
                participantNames: names,
                participantUsernames: usernames,
                participantPhotos: photos,
                lastMessage: {
                    type: "text",
                    text: ""
                },
                lastMessageAt: serverTimestamp(),
                lastSenderId: "",
                unreadCounts: {
                    [currentUser.uid]: 0,
                    [profile.uid]: 0
                },
                createdAt: serverTimestamp()
            });
        }

        const conversation = {
            id: conversationId,
            ...(existing.exists() ? existing.data() : {
                participants,
                participantNames: names,
                participantUsernames: usernames,
                participantPhotos: photos
            })
        };

        const contact = {
            uid: profile.uid,
            name: profileName(profile),
            username: profileUsername(profile),
            photo: profilePhoto(profile)
        };

        await openConversation(conversation, contact);

    } catch (error) {
        console.error("Create conversation:", error);
        toast("Could not start this conversation.");
    }
}

// ============================================================
// OPEN CHAT
// ============================================================

async function openConversation(conversation, contact) {
    if (!conversation?.id || !contact?.uid) return;

    if (blockedUsers.has(contact.uid)) {
        toast("This contact is blocked.");
        return;
    }

    closeChatListener();

    activeConversationId = conversation.id;
    activeConversation = conversation;
    activeContact = contact;

    selectedMessage = null;
    selectedMessages.clear();
    replyingTo = null;

    $("chatHeaderName").textContent = contact.name;

    $("chatHeaderStatus").textContent =
        contact.username
            ? `@${contact.username}`
            : "IQRANIX member";

    $("chatHeaderAvatar").src = contact.photo || "";
    $("chatHeaderAvatar").alt = contact.name;

    $("chatHeaderOnline").style.display = "none";

    $("chatMessageList").innerHTML = "";
    $("chatEmptyState")?.classList.add("visible");

    $("messageInput").value = "";
    hide($("replyPreview"));

    $("selectionToolbar").hidden = true;

    applyChatTheme(conversation.id);

    showChat();

    try {
        const conversationRef = doc(
            db,
            "conversations",
            conversation.id
        );

        await updateDoc(conversationRef, {
            [`unreadCounts.${currentUser.uid}`]: 0
        }).catch(() => {});

        const messagesRef = collection(
            db,
            "conversations",
            conversation.id,
            "messages"
        );

        const messagesQuery = query(
            messagesRef,
            limit(200)
        );

        unsubscribeMessages = onSnapshot(
            messagesQuery,
            snapshot => {
                if (activeConversationId !== conversation.id) return;

                currentMessages = snapshot.docs
                    .map(item => ({
                        id: item.id,
                        ...item.data()
                    }))
                    .sort((a, b) =>
                        getTimestampValue(a.createdAt) -
                        getTimestampValue(b.createdAt)
                    );

                renderMessages();
            },
            error => {
                console.error("Messages listener:", error);
                toast("Unable to load messages.");
            }
        );

    } catch (error) {
        console.error("Open conversation:", error);
        toast("Could not open conversation.");
    }
}

function closeChatListener() {
    if (unsubscribeMessages) {
        unsubscribeMessages();
        unsubscribeMessages = null;
    }

    clearMediaURLCache();

    activeConversationId = null;
    activeConversation = null;
    activeContact = null;

    currentMessages = [];
}

// ============================================================
// RENDER MESSAGES
// ============================================================

function renderMessages() {
    const list = $("chatMessageList");
    if (!list) return;

    const conversationId = activeConversationId;

    list.innerHTML = "";

    $("chatEmptyState")?.classList.toggle(
        "visible",
        currentMessages.length === 0
    );

    currentMessages.forEach(message => {
        const sent = message.senderId === currentUser.uid;

        const row = document.createElement("div");

        row.className =
            "message-row " +
            (sent ? "sent" : "received");

        if (selectedMessages.has(message.id)) {
            row.classList.add("selected");
        }

        row.dataset.messageId = message.id;

        let content = "";

        const hasR2Media = Boolean(message.mediaKey);
        const hasLegacyMedia = Boolean(message.fileURL);
        const hasMedia = hasR2Media || hasLegacyMedia;

        const mediaSource = hasLegacyMedia
            ? `src="${escapeHTML(message.fileURL)}"`
            : "";

        if (message.type === "image" && hasMedia) {
            content = `
                <img
                    class="message-media message-image"
                    ${mediaSource}
                    alt="Shared image"
                    loading="lazy"
                >
            `;
        } else if (message.type === "video" && hasMedia) {
            content = `
                <video
                    class="message-media message-video"
                    ${mediaSource}
                    controls
                    preload="metadata"
                    playsinline
                ></video>
            `;
        } else if (
            ["document", "audio", "voice"].includes(message.type) &&
            hasMedia
        ) {
            if (message.type === "audio" || message.type === "voice") {
                content = `
                    <audio
                        ${mediaSource}
                        controls
                        preload="metadata"
                    ></audio>
                `;
            } else {
                content = `
                    <a
                        class="message-file-card"
                        ${hasLegacyMedia
                            ? `href="${escapeHTML(message.fileURL)}"`
                            : ""
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                    >
                        <span class="message-file-icon">📄</span>
                        <span class="message-file-info">
                            <strong>
                                ${escapeHTML(message.fileName || "Document")}
                            </strong>
                            <span>Open attachment</span>
                        </span>
                    </a>
                `;
            }
        } else {
            content = `
                <div class="message-text">
                    ${escapeHTML(message.recalled
                        ? "This message was recalled."
                        : message.text || ""
                    )}
                </div>
            `;
        }

        let reply = "";

        if (message.replyTo) {
            reply = `
                <div class="message-reply-quote">
                    <strong>
                        ${escapeHTML(message.replyTo.author || "Message")}
                    </strong>
                    <span>
                        ${escapeHTML(message.replyTo.text || "")}
                    </span>
                </div>
            `;
        }

        const time = formatTime(message.createdAt);

        const edited = message.edited ? " · edited" : "";

        const reactionEntries = Object.values(
            message.reactions || {}
        );

        const reaction = reactionEntries.length
            ? `<span class="message-reaction">
                    ${escapeHTML(reactionEntries[0])}
               </span>`
            : "";

        row.innerHTML = `
            <div class="message-bubble">
                ${reply}
                ${content}

                <div class="message-time">
                    ${escapeHTML(time + edited)}
                    ${sent
                        ? '<span class="message-status">✓</span>'
                        : ""
                    }
                </div>

                ${reaction}
            </div>
        `;

        if (hasR2Media && hasMedia) {
            const mediaElement =
                row.querySelector(
                    message.type === "document"
                        ? ".message-file-card"
                        : message.type === "image"
                            ? ".message-image"
                            : message.type === "video"
                                ? ".message-video"
                                : "audio"
                );

            attachR2Media(
                mediaElement,
                message,
                conversationId
            );
        }

        row.addEventListener("contextmenu", event => {
            event.preventDefault();
            openMessageActions(message);
        });

        row.addEventListener("click", () => {
            if (selectedMessages.size > 0) {
                toggleMessageSelection(message.id);
            }
        });

        list.appendChild(row);
    });

    requestAnimationFrame(() => {
        const area = $("chatMessages");

        if (area) {
            area.scrollTop = area.scrollHeight;
        }
    });
}

// ============================================================
// SEND TEXT MESSAGE
// ============================================================

$("sendMessageButton")?.addEventListener("click", sendTextMessage);

$("messageInput")?.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        sendTextMessage();
    }
});

$("messageInput")?.addEventListener("input", event => {
    const textarea = event.target;

    textarea.style.height = "auto";
    textarea.style.height =
        Math.min(textarea.scrollHeight, 110) + "px";
});

async function sendTextMessage() {
    const input = $("messageInput");
    const text = input.value.trim();

    if (!text) return;

    if (text.length > MAX_MESSAGE_LENGTH) {
        toast("Your message is too long.");
        return;
    }

    if (!activeConversationId || !activeContact) {
        toast("Open a conversation first.");
        return;
    }

    input.value = "";
    input.style.height = "auto";

    try {
        await sendMessage({
            type: "text",
            text
        });

        hide($("replyPreview"));

    } catch (error) {
        console.error("Send message:", error);
        input.value = text;
        toast("Message could not be sent.");
    }
}

// ============================================================
// SAVE MESSAGE TO FIRESTORE
// ============================================================

async function sendMessage(messageData) {
    if (!activeConversationId || !activeContact || !currentUser) {
        throw new Error("No active conversation.");
    }

    const conversationId = activeConversationId;
    const contactUid = activeContact.uid;
    const replyContext = replyingTo;

    await sendMessageToConversation(
        conversationId,
        contactUid,
        messageData,
        replyContext
    );

    replyingTo = null;
}

async function sendMessageToConversation(
    conversationId,
    contactUid,
    messageData,
    replyContext = null
) {
    if (!currentUser) {
        throw new Error("You are not signed in.");
    }

    const conversationRef = doc(
        db,
        "conversations",
        conversationId
    );

    const messagesRef = collection(
        db,
        "conversations",
        conversationId,
        "messages"
    );

    const message = {
        ...messageData,
        senderId: currentUser.uid,
        createdAt: serverTimestamp()
    };

    if (replyContext) {
        message.replyTo = {
            id: replyContext.id,
            author: replyContext.senderId === currentUser.uid
                ? "You"
                : "Member",
            text: replyContext.text || "Attachment"
        };
    }

    await addDoc(messagesRef, message);

    const preview = {
        type: messageData.type,
        text: messageData.text || messageData.fileName || ""
    };

    await updateDoc(conversationRef, {
        lastMessage: preview,
        lastMessageAt: serverTimestamp(),
        lastSenderId: currentUser.uid,
        [`unreadCounts.${contactUid}`]: 1
    });
}

// ============================================================
// REPLIES
// ============================================================

$("cancelReplyButton")?.addEventListener("click", () => {
    replyingTo = null;
    hide($("replyPreview"));
});

function setReply(message) {
    replyingTo = message;

    $("replyAuthor").textContent =
        message.senderId === currentUser.uid
            ? "You"
            : activeContact?.name || "Member";

    $("replyMessageText").textContent =
        message.text || "Attachment";

    show($("replyPreview"));
    $("messageInput").focus();
}

// ============================================================
// MESSAGE ACTION MENU
// ============================================================

function openMessageActions(message) {
    selectedMessage = message;
    show($("messageActionOverlay"));
}

function closeMessageActions() {
    hide($("messageActionOverlay"));
}

$("messageActionOverlay")?.addEventListener("click", event => {
    if (event.target === $("messageActionOverlay")) {
        closeMessageActions();
    }
});

$("messageActionMenu")?.addEventListener("click", async event => {
    const reactionButton = event.target.closest("[data-reaction]");

    if (reactionButton) {
        await reactToMessage(reactionButton.dataset.reaction);
        closeMessageActions();
        return;
    }

    const actionButton = event.target.closest("[data-action]");

    if (!actionButton || !selectedMessage) return;

    const action = actionButton.dataset.action;
    const message = selectedMessage;

    closeMessageActions();

    if (action === "reply") {
        setReply(message);
    }

    if (action === "copy") {
        const text = message.text || message.fileURL || "";

        if (text) {
            try {
                await navigator.clipboard.writeText(text);
                toast("Copied.");
            } catch {
                toast("Copy is not available here.");
            }
        }
    }

    if (action === "edit") {
        await editMessage(message);
    }

    if (action === "recall") {
        await recallMessage(message);
    }

    if (action === "delete") {
        await deleteMessage(message);
    }

    if (action === "forward") {
        openForwardSheet(message);
    }

    if (action === "select") {
        toggleMessageSelection(message.id);
    }
});

// ============================================================
// REACTIONS
// ============================================================

async function reactToMessage(reaction) {
    if (!selectedMessage || !activeConversationId) return;

    try {
        const messageRef = doc(
            db,
            "conversations",
            activeConversationId,
            "messages",
            selectedMessage.id
        );

        await updateDoc(messageRef, {
            [`reactions.${currentUser.uid}`]: reaction
        });

        toast("Reaction added.");

    } catch (error) {
        console.error(error);
        toast("Could not add reaction.");
    }
}

// ============================================================
// EDIT MESSAGE
// ============================================================

async function editMessage(message) {
    if (message.senderId !== currentUser.uid) {
        toast("You can only edit your own messages.");
        return;
    }

    if (message.type !== "text") {
        toast("Only text messages can be edited.");
        return;
    }

    const updatedText = window.prompt(
        "Edit your message:",
        message.text || ""
    );

    if (updatedText === null) return;

    const text = updatedText.trim();

    if (!text || text.length > MAX_MESSAGE_LENGTH) {
        toast("Enter a valid message.");
        return;
    }

    try {
        await updateDoc(
            doc(
                db,
                "conversations",
                activeConversationId,
                "messages",
                message.id
            ),
            {
                text,
                edited: true,
                editedAt: serverTimestamp()
            }
        );

        toast("Message updated.");

    } catch (error) {
        console.error(error);
        toast("Could not edit message.");
    }
}

// ============================================================
// RECALL MESSAGE
// ============================================================

async function recallMessage(message) {
    if (message.senderId !== currentUser.uid) {
        toast("You can only recall your own messages.");
        return;
    }

    try {
        await updateDoc(
            doc(
                db,
                "conversations",
                activeConversationId,
                "messages",
                message.id
            ),
            {
                text: "",
                type: "text",
                recalled: true,
                fileURL: "",
                mediaKey: "",
                recalledAt: serverTimestamp()
            }
        );

        toast("Message recalled.");

    } catch (error) {
        console.error(error);
        toast("Could not recall message.");
    }
}

// ============================================================
// DELETE MESSAGE
// ============================================================

async function deleteMessage(message) {
    if (message.senderId !== currentUser.uid) {
        toast("You can only delete your own messages.");
        return;
    }

    const confirmed = window.confirm("Delete this message?");
    if (!confirmed) return;

    try {
        await deleteDoc(
            doc(
                db,
                "conversations",
                activeConversationId,
                "messages",
                message.id
            )
        );

        toast("Message deleted.");

    } catch (error) {
        console.error(error);
        toast("Could not delete message.");
    }
}

// ============================================================
// MULTI-MESSAGE SELECTION
// ============================================================

function toggleMessageSelection(messageId) {
    if (selectedMessages.has(messageId)) {
        selectedMessages.delete(messageId);
    } else {
        selectedMessages.add(messageId);
    }

    $("selectedMessageCount").textContent =
        `${selectedMessages.size} selected`;

    $("selectionToolbar").hidden =
        selectedMessages.size === 0;

    renderMessages();
}

$("cancelSelectionButton")?.addEventListener("click", () => {
    selectedMessages.clear();
    $("selectionToolbar").hidden = true;
    renderMessages();
});

$("deleteSelectedButton")?.addEventListener("click", async () => {
    if (!selectedMessages.size) return;

    const confirmed = window.confirm(
        `Delete ${selectedMessages.size} selected message(s)?`
    );

    if (!confirmed) return;

    try {
        for (const id of selectedMessages) {
            const message = currentMessages.find(
                item => item.id === id
            );

            if (!message || message.senderId !== currentUser.uid) {
                continue;
            }

            await deleteDoc(
                doc(
                    db,
                    "conversations",
                    activeConversationId,
                    "messages",
                    id
                )
            );
        }

        selectedMessages.clear();
        $("selectionToolbar").hidden = true;

        toast("Selected messages deleted.");

    } catch (error) {
        console.error(error);
        toast("Some messages could not be deleted.");
    }
});

$("forwardSelectedButton")?.addEventListener("click", () => {
    if (!selectedMessages.size) return;

    const message = currentMessages.find(
        item => selectedMessages.has(item.id)
    );

    if (message) openForwardSheet(message);
});

// ============================================================
// FORWARD MESSAGES
// ============================================================

function openForwardSheet(message) {
    forwardingMessage = message;
    forwardingSourceConversationId = activeConversationId;

    selectedForwardIds.clear();

    renderForwardList();

    show($("forwardOverlay"));
    $("confirmForwardButton").disabled = true;
}

function renderForwardList() {
    const list = $("forwardList");
    if (!list) return;

    const search = (
        $("forwardSearch")?.value || ""
    ).toLowerCase();

    list.innerHTML = "";

    const available = conversations.filter(conversation => {
        if (conversation.id === forwardingSourceConversationId) return false;
        if (hiddenConversations.has(conversation.id)) return false;

        const contact = getOtherParticipant(conversation);

        if (!contact || blockedUsers.has(contact.uid)) return false;

        return contact.name.toLowerCase().includes(search);
    });

    available.forEach(conversation => {
        const contact = getOtherParticipant(conversation);

        const row = document.createElement("label");

        row.className = "forward-item";
        row.dataset.conversationId = conversation.id;

        row.innerHTML = `
            <input
                type="checkbox"
                ${selectedForwardIds.has(conversation.id) ? "checked" : ""}
            >

            <span class="person-avatar">
                ${safeAvatar(contact.photo, contact.name)}
            </span>

            <strong>${escapeHTML(contact.name)}</strong>
        `;

        const checkbox = row.querySelector("input");

        checkbox.addEventListener("change", () => {
            if (checkbox.checked) {
                selectedForwardIds.add(conversation.id);
            } else {
                selectedForwardIds.delete(conversation.id);
            }

            $("confirmForwardButton").disabled =
                selectedForwardIds.size === 0;
        });

        list.appendChild(row);
    });
}

$("forwardSearch")?.addEventListener("input", renderForwardList);

$("closeForwardButton")?.addEventListener("click", () => {
    hide($("forwardOverlay"));
});

async function forwardMessageToConversation(
    message,
    sourceConversationId,
    destinationConversationId
) {
    let mediaData = {};

    if (message.mediaKey) {
        const blob = await downloadR2Media(
            sourceConversationId,
            message.mediaKey
        );

        const filename = message.fileName || "attachment";

        const file = new File(
            [blob],
            filename,
            {
                type: message.mimeType || blob.type || "application/octet-stream"
            }
        );

        const uploaded = await uploadToR2(
            file,
            destinationConversationId
        );

        mediaData = {
            mediaKey: uploaded.key,
            conversationId: destinationConversationId,
            fileName: message.fileName || filename,
            fileSize: message.fileSize || file.size,
            mimeType: message.mimeType || file.type
        };

    } else if (message.fileURL) {
        // Keep compatibility with older Firebase Storage messages.
        mediaData = {
            fileURL: message.fileURL,
            fileName: message.fileName || "",
            fileSize: message.fileSize || 0,
            mimeType: message.mimeType || ""
        };
    }

    const targetConversation = conversations.find(
        item => item.id === destinationConversationId
    );

    const contact = getOtherParticipant(targetConversation);

    if (!contact) {
        throw new Error("The destination conversation is unavailable.");
    }

    const forwardedMessage = {
        type: message.type || "text",
        text: message.text || "",
        ...mediaData,
        forwarded: true,
        senderId: currentUser.uid,
        createdAt: serverTimestamp()
    };

    await addDoc(
        collection(
            db,
            "conversations",
            destinationConversationId,
            "messages"
        ),
        forwardedMessage
    );

    await updateDoc(
        doc(db, "conversations", destinationConversationId),
        {
            lastMessage: {
                type: message.type || "text",
                text: message.text || message.fileName || "Forwarded message"
            },
            lastMessageAt: serverTimestamp(),
            lastSenderId: currentUser.uid,
            [`unreadCounts.${contact.uid}`]: 1
        }
    );
}

$("confirmForwardButton")?.addEventListener("click", async () => {
    if (!forwardingMessage || !selectedForwardIds.size) return;

    const targets = [...selectedForwardIds];

    const button = $("confirmForwardButton");
    button.disabled = true;

    try {
        for (const conversationId of targets) {
            await forwardMessageToConversation(
                forwardingMessage,
                forwardingSourceConversationId,
                conversationId
            );
        }

        hide($("forwardOverlay"));
        toast("Message forwarded.");

        selectedMessages.clear();
        $("selectionToolbar").hidden = true;

    } catch (error) {
        console.error("Forward message:", error);
        toast(error.message || "Could not forward message.");
    } finally {
        button.disabled = selectedForwardIds.size === 0;
    }
});

// ============================================================
// ATTACHMENT SHEET
// ============================================================

$("attachmentButton")?.addEventListener("click", () => {
    show($("attachmentOverlay"));
});

$("closeAttachmentButton")?.addEventListener("click", () => {
    hide($("attachmentOverlay"));
});

$("attachmentOverlay")?.addEventListener("click", event => {
    if (event.target === $("attachmentOverlay")) {
        hide($("attachmentOverlay"));
    }
});

$("attachmentOverlay")?.addEventListener("click", event => {
    const button = event.target.closest("[data-attachment]");
    if (!button) return;

    const type = button.dataset.attachment;

    hide($("attachmentOverlay"));

    const inputMap = {
        image: "imageFileInput",
        video: "videoFileInput",
        document: "documentFileInput",
        audio: "audioFileInput"
    };

    if (inputMap[type]) {
        $(inputMap[type])?.click();
        return;
    }

    toast(
        type === "location"
            ? "Location sharing is not enabled yet."
            : "Poll creation is not enabled yet."
    );
});

// ============================================================
// FILE UPLOADS — CLOUDFLARE R2
// ============================================================

const fileInputs = [
    ["imageFileInput", "image"],
    ["videoFileInput", "video"],
    ["documentFileInput", "document"],
    ["audioFileInput", "audio"]
];

fileInputs.forEach(([inputId, type]) => {
    $(inputId)?.addEventListener("change", async event => {
        const file = event.target.files?.[0];

        if (!file) return;

        event.target.value = "";

        await uploadMessageFile(file, type);
    });
});

async function uploadMessageFile(file, type) {
    if (!activeConversationId || !activeContact) {
        toast("Open a conversation first.");
        return;
    }

    try {
        validateAttachment(file, type);
    } catch (error) {
        toast(error.message);
        return;
    }

    const conversationId = activeConversationId;
    const contactUid = activeContact.uid;
    const replyContext = replyingTo;

    try {
        toast("Uploading attachment...");

        const uploaded = await uploadToR2(
            file,
            conversationId
        );

        await sendMessageToConversation(
            conversationId,
            contactUid,
            {
                type,
                mediaKey: uploaded.key,
                conversationId,
                fileName: file.name,
                fileSize: file.size,
                mimeType: file.type
            },
            replyContext
        );

        if (activeConversationId === conversationId) {
            replyingTo = null;
            hide($("replyPreview"));
        }

        toast("Attachment sent.");

    } catch (error) {
        console.error("Attachment upload:", error);
        toast(error.message || "Upload failed.");
    }
}

// ============================================================
// VOICE NOTES
// ============================================================

$("recordVoiceButton")?.addEventListener("click", async () => {
    if (mediaRecorder && mediaRecorder.state === "recording") {
        stopVoiceRecording();
        return;
    }

    await startVoiceRecording();
});

async function startVoiceRecording() {
    if (!activeConversationId || !activeContact) {
        toast("Open a conversation first.");
        return;
    }

    if (
        !navigator.mediaDevices?.getUserMedia ||
        !window.MediaRecorder
    ) {
        toast("Voice recording is not supported by this browser.");
        return;
    }

    try {
        recordingStream = await navigator.mediaDevices.getUserMedia({
            audio: true
        });

        recordingChunks = [];

        const mimeType = MediaRecorder.isTypeSupported(
            "audio/webm;codecs=opus"
        )
            ? "audio/webm;codecs=opus"
            : "";

        mediaRecorder = new MediaRecorder(
            recordingStream,
            mimeType ? { mimeType } : undefined
        );

        mediaRecorder.ondataavailable = event => {
            if (event.data.size > 0) {
                recordingChunks.push(event.data);
            }
        };

        const recordingConversationId = activeConversationId;
        const recordingContactUid = activeContact.uid;
        const recordingReplyContext = replyingTo;

        mediaRecorder.onstop = async () => {
            const blob = new Blob(recordingChunks, {
                type: mediaRecorder?.mimeType || "audio/webm"
            });

            recordingStream?.getTracks().forEach(track => track.stop());
            recordingStream = null;

            if (blob.size > 0) {
                const file = new File(
                    [blob],
                    `voice-${Date.now()}.webm`,
                    { type: blob.type }
                );

                await uploadVoiceNote(
                    file,
                    recordingConversationId,
                    recordingContactUid,
                    recordingReplyContext
                );
            }

            mediaRecorder = null;
        };

        mediaRecorder.start();

        recordingStartedAt = Date.now();

        $("recordVoiceButton").style.background = "#fce9e9";
        $("recordVoiceButton").style.color = "#d9535d";

        toast("Recording voice note. Tap the microphone to finish.");

        recordingTimer = setTimeout(() => {
            if (mediaRecorder?.state === "recording") {
                stopVoiceRecording();
                toast("Maximum recording time reached.");
            }
        }, MAX_VOICE_DURATION * 1000);

    } catch (error) {
        console.error("Microphone:", error);
        toast("Microphone permission was not granted.");
    }
}

function stopVoiceRecording() {
    clearTimeout(recordingTimer);

    if (mediaRecorder?.state === "recording") {
        mediaRecorder.stop();
    }

    if ($("recordVoiceButton")) {
        $("recordVoiceButton").style.background = "";
        $("recordVoiceButton").style.color = "";
    }
}

async function uploadVoiceNote(
    file,
    conversationId,
    contactUid,
    replyContext
) {
    if (!conversationId || !contactUid) {
        toast("No conversation was selected.");
        return;
    }

    if (file.size > MAX_AUDIO_SIZE) {
        toast("Voice note is too large.");
        return;
    }

    try {
        toast("Sending voice note...");

        const uploaded = await uploadToR2(
            file,
            conversationId
        );

        await sendMessageToConversation(
            conversationId,
            contactUid,
            {
                type: "voice",
                mediaKey: uploaded.key,
                conversationId,
                fileName: file.name,
                fileSize: file.size,
                mimeType: file.type
            },
            replyContext
        );

        if (activeConversationId === conversationId) {
            replyingTo = null;
            hide($("replyPreview"));
        }

        toast("Voice note sent.");

    } catch (error) {
        console.error("Voice note:", error);
        toast(error.message || "Could not send voice note.");
    }
}

// ============================================================
// EMOJI BUTTON
// ============================================================

$("emojiButton")?.addEventListener("click", () => {
    const input = $("messageInput");
    if (!input) return;

    input.value += " 😊";
    input.focus();
    input.dispatchEvent(new Event("input"));
});

// ============================================================
// CHAT NAVIGATION
// ============================================================

$("chatBackButton")?.addEventListener("click", () => {
    closeChatListener();
    showInbox();
});

// ============================================================
// CONVERSATION OPTIONS
// ============================================================

$("chatMoreButton")?.addEventListener("click", () => {
    show($("conversationOptionsOverlay"));
});

function closeConversationOptions() {
    hide($("conversationOptionsOverlay"));
}

$("closeConversationOptionsButton")?.addEventListener(
    "click",
    closeConversationOptions
);

$("conversationOptionsOverlay")?.addEventListener("click", event => {
    if (event.target === $("conversationOptionsOverlay")) {
        closeConversationOptions();
    }
});

$("pinConversationButton")?.addEventListener("click", async () => {
    if (!activeConversationId) return;

    const currentlyPinned = isPinned(activeConversation);

    try {
        await updateDoc(
            doc(db, "conversations", activeConversationId),
            {
                [`pinned.${currentUser.uid}`]: !currentlyPinned
            }
        );

        toast(
            currentlyPinned
                ? "Conversation unpinned."
                : "Conversation pinned."
        );

        closeConversationOptions();

    } catch (error) {
        console.error(error);
        toast("Could not update pin.");
    }
});

$("muteConversationButton")?.addEventListener("click", async () => {
    if (!activeConversationId) return;

    const currentlyMuted = isMuted(activeConversation);

    try {
        await updateDoc(
            doc(db, "conversations", activeConversationId),
            {
                [`muted.${currentUser.uid}`]: !currentlyMuted
            }
        );

        toast(
            currentlyMuted
                ? "Notifications unmuted."
                : "Conversation muted."
        );

        closeConversationOptions();

    } catch (error) {
        console.error(error);
        toast("Could not update notification settings.");
    }
});

$("hideConversationButton")?.addEventListener(
    "click",
    hideConversation
);

$("blockContactButton")?.addEventListener("click", async () => {
    if (!activeContact) return;

    const confirmed = window.confirm(
        `Block ${activeContact.name}?`
    );

    if (confirmed) {
        await blockContact(activeContact.uid);
    }
});

// ============================================================
// CHAT THEMES
// ============================================================

$("changeThemeButton")?.addEventListener("click", () => {
    closeConversationOptions();
    show($("themeOverlay"));
});

$("closeThemeButton")?.addEventListener("click", () => {
    hide($("themeOverlay"));
});

$("themeOverlay")?.addEventListener("click", event => {
    if (event.target === $("themeOverlay")) {
        hide($("themeOverlay"));
    }
});

function applyChatTheme(conversationId) {
    const theme = localStorage.getItem(
        `iqranix-message-theme-${conversationId}`
    ) || "white";

    $("chatScreen").dataset.theme = theme;

    document.querySelectorAll("[data-theme]").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.theme === theme
        );
    });
}

document.querySelectorAll("[data-theme]").forEach(button => {
    button.addEventListener("click", () => {
        if (!activeConversationId) return;

        const theme = button.dataset.theme;

        localStorage.setItem(
            `iqranix-message-theme-${activeConversationId}`,
            theme
        );

        applyChatTheme(activeConversationId);
        hide($("themeOverlay"));

        toast("Chat appearance updated.");
    });
});

// ============================================================
// CALL BUTTONS — DISABLED
// ============================================================

$("audioCallButton")?.addEventListener("click", () => {
    toast("Audio calling will be connected in the next stage.");
});

$("videoCallButton")?.addEventListener("click", () => {
    toast("Video calling will be connected in the next stage.");
});

// ============================================================
// HEADER ACTIONS
// ============================================================

$("notificationsButton")?.addEventListener("click", () => {
    toast("Message notifications will appear here.");
});

$("messagesMenuButton")?.addEventListener("click", () => {
    toast("IQRANIX Messages settings are coming in a later stage.");
});

$("chatContactDetails")?.addEventListener("click", () => {
    if (activeContact) {
        toast(
            activeContact.username
                ? `@${activeContact.username}`
                : activeContact.name
        );
    }
});

// ============================================================
// PAGE VISIBILITY — MARK CONVERSATION READ
// ============================================================

document.addEventListener("visibilitychange", async () => {
    if (
        document.visibilityState !== "visible" ||
        !activeConversationId ||
        !currentUser
    ) return;

    try {
        await updateDoc(
            doc(db, "conversations", activeConversationId),
            {
                [`unreadCounts.${currentUser.uid}`]: 0
            }
        );
    } catch (error) {
        console.warn("Read status update:", error);
    }
});

// ============================================================
// CLEANUP
// ============================================================

window.addEventListener("beforeunload", () => {
    unsubscribeConversations?.();
    unsubscribeMessages?.();
    unsubscribeBlocks?.();
    unsubscribeHidden?.();

    clearMediaURLCache();

    if (recordingStream) {
        recordingStream.getTracks().forEach(track => track.stop());
    }
});

// ============================================================
// STARTUP
// ============================================================

console.log("IQRANIX Messages initialized with Cloudflare R2.");
