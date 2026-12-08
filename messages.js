
// ============================================================
// IQRANIX MESSAGES
// Complete Messages JavaScript
// Firebase JS SDK 12.17.1 + Private Cloudflare R2 media
//
// Preserves:
// - Existing Firestore conversations and text messages
// - Inbox, people search and chat navigation
// - Replies, reactions, edit, delete and recall
// - Forwarding, selection and conversation options
// - Private R2 image, video, audio and document uploads
// - Private R2 downloads with authenticated access
// - Voice notes
// - Legacy fileURL media compatibility
// ============================================================

import { auth, db } from "./firebase-config.js";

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
    orderBy,
    limit,
    onSnapshot,
    serverTimestamp,
    increment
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

const ALLOWED_DOCUMENT_TYPES = [
    "application/pdf",
    "text/plain",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
];

const REACTIONS = ["❤️", "😂", "😮", "😢", "👍", "🤲"];

const $ = id => document.getElementById(id);

let currentUser = null;
let currentProfile = null;

let activeConversationId = null;
let activeContact = null;

let inboxUnsubscribe = null;
let messagesUnsubscribe = null;

let inboxConversations = [];
let currentMessages = [];

let activeFilter = "all";
let activeReply = null;
let selectedMessageIds = new Set();
let activeActionMessage = null;

let peopleResults = [];
let forwardTargets = [];
let selectedForwardTarget = null;

let mediaRecorder = null;
let recordedChunks = [];
let recordingTimer = null;
let recordingStartedAt = 0;

let isSending = false;
let isLoadingMessages = false;

const mediaObjectURLs = new Map();
const loadingMedia = new Set();

let currentMessageSearch = "";
let currentPeopleSearch = "";

// ============================================================
// DOM HELPERS
// ============================================================

function on(id, event, callback) {
    const element = $(id);
    if (element) element.addEventListener(event, callback);
}

function show(element) {
    if (element) element.classList.remove("hidden");
}

function hide(element) {
    if (element) element.classList.add("hidden");
}

function setText(id, value) {
    const element = $(id);
    if (element) element.textContent = value ?? "";
}

function setHTML(id, value) {
    const element = $(id);
    if (element) element.innerHTML = value;
}

function escapeHTML(value = "") {
    return String(value).replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    }[character]));
}

function formatTime(timestamp) {
    if (!timestamp) return "";

    const date = timestamp.toDate
        ? timestamp.toDate()
        : new Date(timestamp);

    if (Number.isNaN(date.getTime())) return "";

    return date.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit"
    });
}

function formatDate(timestamp) {
    if (!timestamp) return "";

    const date = timestamp.toDate
        ? timestamp.toDate()
        : new Date(timestamp);

    if (Number.isNaN(date.getTime())) return "";

    return date.toLocaleDateString([], {
        day: "numeric",
        month: "short"
    });
}

function formatFileSize(bytes = 0) {
    if (!bytes) return "";

    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) {
        return `${(bytes / 1024).toFixed(1)} KB`;
    }

    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getInitials(name = "User") {
    return String(name)
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map(part => part[0] || "")
        .join("")
        .toUpperCase();
}

function avatarHTML(name, photo, className = "") {
    if (photo) {
        return `
            <img
                class="${className}"
                src="${escapeHTML(photo)}"
                alt=""
                loading="lazy"
                onerror="this.style.display='none'"
            >
        `;
    }

    return `
        <span class="${className} avatar-fallback">
            ${escapeHTML(getInitials(name))}
        </span>
    `;
}

function showToast(message, duration = 3000) {
    const toast = $("messageToast");

    if (!toast) {
        console.log(message);
        return;
    }

    toast.textContent = message;
    toast.classList.add("show");

    clearTimeout(showToast.timer);

    showToast.timer = setTimeout(() => {
        toast.classList.remove("show");
    }, duration);
}

function setButtonLoading(button, loading, originalText = "") {
    if (!button) return;

    button.disabled = loading;

    if (loading) {
        button.dataset.originalText = button.textContent;
        button.textContent = "Please wait…";
    } else if (button.dataset.originalText) {
        button.textContent = button.dataset.originalText;
        delete button.dataset.originalText;
    } else if (originalText) {
        button.textContent = originalText;
    }
}

function getConversationId(uidA, uidB) {
    return [uidA, uidB].sort().join("_");
}

function getMessageCollection(conversationId) {
    return collection(
        db,
        "conversations",
        conversationId,
        "messages"
    );
}

function getConversationRef(conversationId) {
    return doc(db, "conversations", conversationId);
}

function getUserRef(uid) {
    return doc(db, "users", uid);
}

function getContactName(profile = {}) {
    return (
        profile.displayName ||
        profile.fullName ||
        profile.name ||
        profile.username ||
        "User"
    );
}

function getContactPhoto(profile = {}) {
    return (
        profile.photoURL ||
        profile.photoUrl ||
        profile.profilePhoto ||
        profile.avatar ||
        ""
    );
}

// ============================================================
// SCREEN NAVIGATION
// ============================================================

function showScreen(screenId) {
    document.querySelectorAll(".screen").forEach(screen => {
        screen.classList.remove("active");
    });

    const screen = $(screenId);

    if (screen) screen.classList.add("active");
}

function showInbox() {
    closeChatListener();
    activeConversationId = null;
    activeContact = null;
    activeReply = null;

    clearMediaObjectURLs();
    clearReplyPreview();

    showScreen("inboxScreen");
    renderInbox();
}

function showPeople() {
    showScreen("peopleScreen");

    const search = $("peopleSearch");
    if (search) search.focus();

    loadPeople();
}

function closeChatListener() {
    if (messagesUnsubscribe) {
        messagesUnsubscribe();
        messagesUnsubscribe = null;
    }
}

function clearMediaObjectURLs() {
    for (const url of mediaObjectURLs.values()) {
        URL.revokeObjectURL(url);
    }

    mediaObjectURLs.clear();
    loadingMedia.clear();
}

// ============================================================
// AUTHENTICATION AND PROFILE
// ============================================================

onAuthStateChanged(auth, async user => {
    if (!user) {
        window.location.href = "login.html";
        return;
    }

    currentUser = user;

    try {
        const profileSnapshot = await getDoc(getUserRef(user.uid));

        if (!profileSnapshot.exists()) {
            window.location.href = "create-username.html";
            return;
        }

        currentProfile = {
            uid: user.uid,
            ...profileSnapshot.data()
        };

        if (!currentProfile.username) {
            window.location.href = "create-username.html";
            return;
        }

        startInboxListener();
        updateOwnProfileUI();

    } catch (error) {
        console.error("Profile loading error:", error);
        showToast("Unable to load your profile.");
    }
});

function updateOwnProfileUI() {
    const name = getContactName(currentProfile);
    document.querySelectorAll("[data-current-user-name]").forEach(el => {
        el.textContent = name;
    });
}

// ============================================================
// INBOX
// ============================================================

function startInboxListener() {
    if (inboxUnsubscribe) inboxUnsubscribe();

    const conversationsQuery = query(
        collection(db, "conversations"),
        where("participants", "array-contains", currentUser.uid)
    );

    inboxUnsubscribe = onSnapshot(
        conversationsQuery,
        snapshot => {
            inboxConversations = snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }));

            inboxConversations.sort((a, b) => {
                const timeA = a.lastMessageAt?.toMillis?.() || 0;
                const timeB = b.lastMessageAt?.toMillis?.() || 0;
                return timeB - timeA;
            });

            updateInboxCounts();
            renderInbox();
        },
        error => {
            console.error("Inbox listener error:", error);
            showToast("Could not load conversations.");
        }
    );
}

function getUnreadCount(conversation) {
    return Number(
        conversation.unreadCounts?.[currentUser.uid] || 0
    );
}

function isPinned(conversation) {
    return Array.isArray(conversation.pinnedBy)
        ? conversation.pinnedBy.includes(currentUser.uid)
        : false;
}

function isMuted(conversation) {
    return Array.isArray(conversation.mutedBy)
        ? conversation.mutedBy.includes(currentUser.uid)
        : false;
}

function isHidden(conversation) {
    return Array.isArray(conversation.hiddenBy)
        ? conversation.hiddenBy.includes(currentUser.uid)
        : false;
}

function isBlocked(conversation) {
    return Array.isArray(conversation.blockedBy)
        ? conversation.blockedBy.includes(currentUser.uid)
        : false;
}

function getConversationContact(conversation) {
    const participants = conversation.participants || [];

    const otherUid = participants.find(
        uid => uid !== currentUser.uid
    );

    const names = conversation.participantNames || {};
    const usernames = conversation.participantUsernames || {};
    const photos = conversation.participantPhotos || {};

    return {
        uid: otherUid,
        displayName: names[otherUid] || usernames[otherUid] || "User",
        username: usernames[otherUid] || "",
        photoURL: photos[otherUid] || ""
    };
}

function updateInboxCounts() {
    const visible = inboxConversations.filter(item => !isHidden(item));

    setText("allCount", visible.length);

    setText(
        "unreadCount",
        visible.filter(item => getUnreadCount(item) > 0).length
    );

    setText(
        "pinnedCount",
        visible.filter(item => isPinned(item)).length
    );
}

function renderInbox() {
    const list = $("conversationList");
    if (!list) return;

    const visible = inboxConversations.filter(conversation => {
        if (isHidden(conversation)) return false;

        if (activeFilter === "unread" &&
            getUnreadCount(conversation) === 0) return false;

        if (activeFilter === "pinned" &&
            !isPinned(conversation)) return false;

        const contact = getConversationContact(conversation);
        const searchText = (
            contact.displayName + " " +
            contact.username + " " +
            (conversation.lastMessage || "")
        ).toLowerCase();

        if (currentMessageSearch &&
            !searchText.includes(currentMessageSearch)) return false;

        return true;
    });

    const loading = $("messagesLoading");
    if (loading) loading.classList.add("hidden");

    const empty = $("emptyInboxState");

    if (!visible.length) {
        list.innerHTML = "";

        if (empty) empty.classList.remove("hidden");
        return;
    }

    if (empty) empty.classList.add("hidden");

    list.innerHTML = visible.map(conversation => {
        const contact = getConversationContact(conversation);
        const unread = getUnreadCount(conversation);
        const pinned = isPinned(conversation);

        const preview = conversation.lastMessage || "Start a conversation";

        return `
            <button
                type="button"
                class="conversation-item"
                data-conversation-id="${escapeHTML(conversation.id)}"
            >
                <span class="conversation-avatar">
                    ${avatarHTML(
                        contact.displayName,
                        contact.photoURL
                    )}
                </span>

                <span class="conversation-content">
                    <span class="conversation-topline">
                        <strong>${escapeHTML(contact.displayName)}</strong>
                        <time>${escapeHTML(formatTime(conversation.lastMessageAt))}</time>
                    </span>

                    <span class="conversation-bottomline">
                        <span class="conversation-preview">
                            ${escapeHTML(preview)}
                        </span>

                        <span class="conversation-indicators">
                            ${pinned ? '<span class="pin-indicator">⌖</span>' : ""}
                            ${unread ? `<span class="unread-badge">${unread}</span>` : ""}
                        </span>
                    </span>
                </span>
            </button>
        `;
    }).join("");

    list.querySelectorAll("[data-conversation-id]").forEach(button => {
        button.addEventListener("click", () => {
            const conversation = inboxConversations.find(
                item => item.id === button.dataset.conversationId
            );

            if (conversation) {
                openConversation(
                    conversation.id,
                    getConversationContact(conversation)
                );
            }
        });
    });
}

// ============================================================
// PEOPLE SEARCH
// ============================================================

async function loadPeople(searchTerm = "") {
    const list = $("peopleList");
    if (!list || !currentUser) return;

    list.innerHTML = `
        <div class="list-loading">Loading people…</div>
    `;

    try {
        const usersQuery = query(
            collection(db, "users"),
            limit(100)
        );

        const snapshot = await getDocs(usersQuery);

        peopleResults = snapshot.docs
            .map(item => ({
                uid: item.id,
                ...item.data()
            }))
            .filter(profile => profile.uid !== currentUser.uid);

        renderPeople(searchTerm);

    } catch (error) {
        console.error("People loading error:", error);
        list.innerHTML = `
            <p class="empty-message">Unable to load people.</p>
        `;
    }
}

function renderPeople(searchTerm = "") {
    const list = $("peopleList");
    if (!list) return;

    const term = searchTerm.toLowerCase().trim();

    const results = peopleResults.filter(profile => {
        const name = getContactName(profile).toLowerCase();
        const username = String(profile.username || "").toLowerCase();

        return !term ||
            name.includes(term) ||
            username.includes(term);
    });

    setText("peopleResultsCount", results.length);

    const empty = $("peopleEmptyState");

    if (!results.length) {
        list.innerHTML = "";
        if (empty) empty.classList.remove("hidden");
        return;
    }

    if (empty) empty.classList.add("hidden");

    list.innerHTML = results.map(profile => `
        <button
            type="button"
            class="people-item"
            data-person-uid="${escapeHTML(profile.uid)}"
        >
            <span class="people-avatar">
                ${avatarHTML(
                    getContactName(profile),
                    getContactPhoto(profile)
                )}
            </span>

            <span class="people-info">
                <strong>${escapeHTML(getContactName(profile))}</strong>
                <small>@${escapeHTML(profile.username || "user")}</small>
            </span>

            <span class="people-action">Message</span>
        </button>
    `).join("");

    list.querySelectorAll("[data-person-uid]").forEach(button => {
        button.addEventListener("click", async () => {
            const profile = peopleResults.find(
                item => item.uid === button.dataset.personUid
            );

            if (profile) await startConversation(profile);
        });
    });
}

async function startConversation(profile) {
    const conversationId = getConversationId(
        currentUser.uid,
        profile.uid
    );

    const conversationRef = getConversationRef(conversationId);
    const snapshot = await getDoc(conversationRef);

    if (!snapshot.exists()) {
        const names = {};
        const usernames = {};
        const photos = {};

        names[currentUser.uid] = getContactName(currentProfile);
        names[profile.uid] = getContactName(profile);

        usernames[currentUser.uid] = currentProfile.username || "";
        usernames[profile.uid] = profile.username || "";

        photos[currentUser.uid] = getContactPhoto(currentProfile);
        photos[profile.uid] = getContactPhoto(profile);

        await setDoc(conversationRef, {
            participants: [currentUser.uid, profile.uid].sort(),
            participantNames: names,
            participantUsernames: usernames,
            participantPhotos: photos,
            lastMessage: "",
            lastMessageAt: serverTimestamp(),
            unreadCounts: {
                [currentUser.uid]: 0,
                [profile.uid]: 0
            },
            createdAt: serverTimestamp()
        });
    }

    openConversation(conversationId, profile);
}

// ============================================================
// CHAT OPEN / CLOSE
// ============================================================

function openConversation(conversationId, contact) {
    closeChatListener();
    clearMediaObjectURLs();

    activeConversationId = conversationId;
    activeContact = contact;
    activeReply = null;

    selectedMessageIds.clear();

    setText("chatHeaderName", getContactName(contact));
    setText(
        "chatHeaderStatus",
        contact.username ? `@${contact.username}` : "Conversation"
    );

    const avatar = $("chatHeaderAvatar");

    if (avatar) {
        avatar.innerHTML = avatarHTML(
            getContactName(contact),
            getContactPhoto(contact)
        );
    }

    const online = $("chatHeaderOnline");
    if (online) online.classList.add("hidden");

    clearReplyPreview();

    showScreen("chatScreen");

    loadMessages(conversationId);
    markConversationRead(conversationId);

    const input = $("messageInput");
    if (input) input.focus();
}

async function markConversationRead(conversationId) {
    try {
        await updateDoc(getConversationRef(conversationId), {
            [`unreadCounts.${currentUser.uid}`]: 0
        });
    } catch (error) {
        console.warn("Could not mark conversation read:", error);
    }
}

on("chatBackButton", "click", showInbox);
on("peopleBackButton", "click", showInbox);

// ============================================================
// MESSAGE LISTENER
// ============================================================

function loadMessages(conversationId) {
    isLoadingMessages = true;

    const messageList = $("chatMessageList");
    if (messageList) messageList.innerHTML = "";

    const messagesQuery = query(
        getMessageCollection(conversationId),
        orderBy("createdAt", "asc"),
        limit(200)
    );

    messagesUnsubscribe = onSnapshot(
        messagesQuery,
        snapshot => {
            currentMessages = snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }));

            renderMessages();

            isLoadingMessages = false;

            markConversationRead(conversationId);
        },
        error => {
            console.error("Message listener error:", error);
            showToast("Unable to load messages.");
            isLoadingMessages = false;
        }
    );
}

// ============================================================
// MESSAGE RENDERING
// ============================================================

function renderMessages() {
    const list = $("chatMessageList");
    if (!list) return;

    const empty = $("chatEmptyState");

    if (!currentMessages.length) {
        list.innerHTML = "";
        if (empty) empty.classList.remove("hidden");
        return;
    }

    if (empty) empty.classList.add("hidden");

    list.innerHTML = currentMessages.map(message => {
        const own = message.senderId === currentUser.uid;
        const selected = selectedMessageIds.has(message.id);

        const body = renderMessageBody(message);
        const reactions = renderReactions(message);

        const reply = message.replyTo
            ? `
                <div class="message-reply-reference">
                    <strong>${escapeHTML(message.replyTo.author || "Message")}</strong>
                    <span>${escapeHTML(message.replyTo.text || "")}</span>
                </div>
            `
            : "";

        const edited = message.edited
            ? '<small class="message-edited">Edited</small>'
            : "";

        const recalled = message.recalled;

        return `
            <article
                class="message-row ${own ? "message-own" : "message-other"} ${selected ? "selected" : ""}"
                data-message-id="${escapeHTML(message.id)}"
            >
                <div class="message-bubble">
                    ${reply}

                    ${
                        recalled
                            ? '<p class="recalled-message">This message was recalled</p>'
                            : body
                    }

                    ${edited}

                    <div class="message-meta">
                        <time>${escapeHTML(formatTime(message.createdAt))}</time>
                        ${own ? '<span class="message-status">✓</span>' : ""}
                    </div>

                    ${reactions}
                </div>
            </article>
        `;
    }).join("");

    list.querySelectorAll("[data-message-id]").forEach(element => {
        const id = element.dataset.messageId;

        element.addEventListener("click", event => {
            if (selectedMessageIds.size) {
                event.stopPropagation();
                toggleMessageSelection(id);
            }
        });

        element.addEventListener("contextmenu", event => {
            event.preventDefault();
            openMessageActions(id);
        });

        element.addEventListener("dblclick", () => {
            openMessageActions(id);
        });
    });

    loadVisibleR2Media();
    scrollMessagesToBottom();
}

function renderMessageBody(message) {
    if (message.recalled) return "";

    const type = message.type || "text";

    if (type === "text") {
        return `
            <p class="message-text">
                ${escapeHTML(message.text || "")}
            </p>
        `;
    }

    if (message.mediaKey) {
        return renderR2MediaPlaceholder(message);
    }

    // Compatibility with messages uploaded before R2 setup.
    if (message.fileURL) {
        return renderLegacyMedia(message);
    }

    return `
        <p class="message-text">
            ${escapeHTML(message.text || "Attachment unavailable")}
        </p>
    `;
}

function renderR2MediaPlaceholder(message) {
    const id = escapeHTML(message.id);
    const name = escapeHTML(message.fileName || "Attachment");
    const size = escapeHTML(formatFileSize(message.fileSize));

    if (message.type === "image") {
        return `
            <div class="message-media r2-media" data-media-id="${id}">
                <div class="media-loading">Loading image…</div>
            </div>
        `;
    }

    if (message.type === "video") {
        return `
            <div class="message-media r2-media" data-media-id="${id}">
                <div class="media-loading">Loading video…</div>
            </div>
        `;
    }

    if (message.type === "audio" || message.type === "voice") {
        return `
            <div class="message-audio r2-media" data-media-id="${id}">
                <span>${name}</span>
                <div class="media-loading">Loading audio…</div>
            </div>
        `;
    }

    return `
        <div class="message-document r2-media" data-media-id="${id}">
            <span class="document-icon">▤</span>
            <span class="document-details">
                <strong>${name}</strong>
                <small>${size}</small>
            </span>
            <span class="document-download">Loading…</span>
        </div>
    `;
}

function renderLegacyMedia(message) {
    const url = escapeHTML(message.fileURL);
    const name = escapeHTML(message.fileName || "Attachment");

    if (message.type === "image") {
        return `
            <img
                class="message-image"
                src="${url}"
                alt="${name}"
                loading="lazy"
            >
        `;
    }

    if (message.type === "video") {
        return `
            <video class="message-video" controls preload="metadata">
                <source src="${url}" type="${escapeHTML(message.mimeType || "video/mp4")}">
            </video>
        `;
    }

    if (message.type === "audio" || message.type === "voice") {
        return `
            <audio controls preload="metadata">
                <source src="${url}" type="${escapeHTML(message.mimeType || "audio/webm")}">
            </audio>
        `;
    }

    return `
        <a class="message-document" href="${url}" target="_blank" rel="noopener">
            <span>▤</span>
            <strong>${name}</strong>
        </a>
    `;
}

function renderReactions(message) {
    const reactions = message.reactions || {};

    const entries = Object.entries(reactions)
        .filter(([, users]) => Array.isArray(users) && users.length);

    if (!entries.length) return "";

    return `
        <div class="message-reactions">
            ${entries.map(([emoji, users]) => `
                <button
                    type="button"
                    class="reaction-chip ${users.includes(currentUser.uid) ? "reaction-active" : ""}"
                    data-message-reaction="${escapeHTML(message.id)}"
                    data-reaction-value="${escapeHTML(emoji)}"
                >
                    ${escapeHTML(emoji)} ${users.length}
                </button>
            `).join("")}
        </div>
    `;
}

function scrollMessagesToBottom() {
    const container = $("chatMessages");

    if (container) {
        requestAnimationFrame(() => {
            container.scrollTop = container.scrollHeight;
        });
    }
}

// ============================================================
// PRIVATE R2 UPLOAD AND DOWNLOAD
// ============================================================

async function uploadToR2(file, conversationId) {
    if (!currentUser) throw new Error("You are not signed in.");

    const token = await currentUser.getIdToken();

    const form = new FormData();
    form.append("file", file);
    form.append("conversationId", conversationId);

    const response = await fetch(`${MEDIA_WORKER_URL}/upload`, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${token}`
        },
        body: form
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok || !result.success || !result.key) {
        throw new Error(
            result.error || `Media upload failed (${response.status})`
        );
    }

    return result;
}

async function downloadR2Media(conversationId, key) {
    if (!currentUser) throw new Error("You are not signed in.");

    const token = await currentUser.getIdToken();

    const url = new URL(`${MEDIA_WORKER_URL}/download`);

    url.searchParams.set("conversationId", conversationId);
    url.searchParams.set("key", key);

    const response = await fetch(url.toString(), {
        method: "GET",
        headers: {
            Authorization: `Bearer ${token}`
        }
    });

    if (!response.ok) {
        const error = await response.json().catch(() => ({}));

        throw new Error(
            error.error || `Media download failed (${response.status})`
        );
    }

    return response.blob();
}

async function deleteR2Media(conversationId, key) {
    const token = await currentUser.getIdToken();

    const response = await fetch(`${MEDIA_WORKER_URL}/delete`, {
        method: "DELETE",
        headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            conversationId,
            key
        })
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok || !result.success) {
        throw new Error(result.error || "Media deletion failed.");
    }

    return result;
}

// ============================================================
// LOAD AUTHENTICATED MEDIA
// ============================================================

async function loadVisibleR2Media() {
    if (!activeConversationId) return;

    const placeholders = document.querySelectorAll(
        ".r2-media[data-media-id]"
    );

    for (const element of placeholders) {
        const messageId = element.dataset.mediaId;

        const message = currentMessages.find(
            item => item.id === messageId
        );

        if (!message?.mediaKey) continue;

        const cacheKey =
            `${message.conversationId || activeConversationId}|${message.mediaKey}`;

        if (mediaObjectURLs.has(cacheKey)) {
            displayR2Media(element, message, mediaObjectURLs.get(cacheKey));
            continue;
        }

        if (loadingMedia.has(cacheKey)) continue;

        loadingMedia.add(cacheKey);

        try {
            const blob = await downloadR2Media(
                message.conversationId || activeConversationId,
                message.mediaKey
            );

            const objectURL = URL.createObjectURL(blob);

            mediaObjectURLs.set(cacheKey, objectURL);

            const currentElement = document.querySelector(
                `[data-media-id="${CSS.escape(messageId)}"]`
            );

            if (currentElement) {
                displayR2Media(currentElement, message, objectURL);
            }

        } catch (error) {
            console.error("Media loading error:", error);

            const currentElement = document.querySelector(
                `[data-media-id="${CSS.escape(messageId)}"]`
            );

            if (currentElement) {
                currentElement.innerHTML = `
                    <span class="media-error">
                        Attachment could not be loaded.
                    </span>
                    <button
                        type="button"
                        class="media-retry"
                        data-retry-media="${escapeHTML(messageId)}"
                    >Retry</button>
                `;

                currentElement.querySelector("[data-retry-media]")
                    ?.addEventListener("click", () => {
                        loadingMedia.delete(cacheKey);
                        loadVisibleR2Media();
                    });
            }
        } finally {
            loadingMedia.delete(cacheKey);
        }
    }
}

function displayR2Media(element, message, objectURL) {
    if (!element) return;

    const name = escapeHTML(message.fileName || "Attachment");

    if (message.type === "image") {
        element.innerHTML = `
            <img
                class="message-image"
                src="${objectURL}"
                alt="${name}"
                loading="lazy"
            >
        `;
        return;
    }

    if (message.type === "video") {
        element.innerHTML = `
            <video class="message-video" controls preload="metadata">
                <source
                    src="${objectURL}"
                    type="${escapeHTML(message.mimeType || "video/mp4")}"
                >
            </video>
        `;
        return;
    }

    if (message.type === "audio" || message.type === "voice") {
        element.innerHTML = `
            <audio controls preload="metadata">
                <source
                    src="${objectURL}"
                    type="${escapeHTML(message.mimeType || "audio/webm")}"
                >
            </audio>
        `;
        return;
    }

    element.innerHTML = `
        <span class="document-icon">▤</span>
        <span class="document-details">
            <strong>${name}</strong>
            <small>${escapeHTML(formatFileSize(message.fileSize))}</small>
        </span>
        <a
            class="document-download"
            href="${objectURL}"
            download="${name}"
        >Download</a>
    `;
}

// ============================================================
// SEND MESSAGE
// ============================================================

async function sendMessage(messageData, targetConversationId = null) {
    const conversationId =
        targetConversationId || activeConversationId;

    if (!conversationId || !currentUser) {
        throw new Error("No active conversation.");
    }

    const data = {
        ...messageData,
        senderId: currentUser.uid,
        createdAt: serverTimestamp()
    };

    if (activeReply && !targetConversationId) {
        data.replyTo = {
            messageId: activeReply.id,
            author: activeReply.author,
            text: activeReply.text
        };
    }

    const messageRef = await addDoc(
        getMessageCollection(conversationId),
        data
    );

    const preview = getMessagePreview(data);

    const conversationRef = getConversationRef(conversationId);

    const conversationSnapshot = await getDoc(conversationRef);

    if (conversationSnapshot.exists()) {
        const conversation = conversationSnapshot.data();
        const participants = conversation.participants || [];

        const updates = {
            lastMessage: preview,
            lastMessageAt: serverTimestamp(),
            lastSenderId: currentUser.uid
        };

        participants.forEach(uid => {
            if (uid !== currentUser.uid) {
                updates[`unreadCounts.${uid}`] = increment(1);
            }
        });

        await updateDoc(conversationRef, updates);
    }

    if (!targetConversationId) {
        clearReplyPreview();
    }

    return messageRef;
}

function getMessagePreview(message) {
    if (message.type === "image") return "📷 Photo";
    if (message.type === "video") return "🎥 Video";
    if (message.type === "audio" || message.type === "voice") {
        return "🎵 Audio message";
    }
    if (message.type === "document") return "📄 Document";

    return String(message.text || "").slice(0, 120);
}

async function sendTextMessage() {
    const input = $("messageInput");
    if (!input || isSending) return;

    const text = input.value.trim();

    if (!text) return;

    if (text.length > MAX_MESSAGE_LENGTH) {
        showToast(`Messages must be ${MAX_MESSAGE_LENGTH} characters or fewer.`);
        return;
    }

    if (!activeConversationId) return;

    isSending = true;

    const sendButton = $("sendMessageButton");
    if (sendButton) sendButton.disabled = true;

    const conversationId = activeConversationId;

    try {
        await sendMessage({
            type: "text",
            text
        }, conversationId);

        if (activeConversationId === conversationId) {
            input.value = "";
            input.style.height = "auto";
        }

    } catch (error) {
        console.error("Send message error:", error);
        showToast("Message could not be sent.");
    } finally {
        isSending = false;
        if (sendButton) sendButton.disabled = false;
    }
}

on("sendMessageButton", "click", sendTextMessage);

on("messageInput", "keydown", event => {
    if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        sendTextMessage();
    }
});

on("messageInput", "input", event => {
    const input = event.target;
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
});

// ============================================================
// ATTACHMENT VALIDATION AND UPLOAD
// ============================================================

function getAttachmentType(file) {
    const type = file.type || "";

    if (type.startsWith("image/")) return "image";
    if (type.startsWith("video/")) return "video";
    if (type.startsWith("audio/")) return "audio";

    if (
        ALLOWED_DOCUMENT_TYPES.includes(type) ||
        /\.(pdf|txt|doc|docx)$/i.test(file.name)
    ) {
        return "document";
    }

    return null;
}

function validateAttachment(file, type) {
    if (!file) return "No file selected.";

    if (type === "image" && !file.type.startsWith("image/")) {
        return "Please select an image file.";
    }

    if (type === "video" && !file.type.startsWith("video/")) {
        return "Please select a video file.";
    }

    if (type === "audio" && !file.type.startsWith("audio/")) {
        return "Please select an audio file.";
    }

    if (type === "document") {
        const valid =
            ALLOWED_DOCUMENT_TYPES.includes(file.type) ||
            /\.(pdf|txt|doc|docx)$/i.test(file.name);

        if (!valid) {
            return "Only PDF, TXT, DOC and DOCX files are supported.";
        }
    }

    const limits = {
        image: MAX_IMAGE_SIZE,
        video: MAX_VIDEO_SIZE,
        document: MAX_DOCUMENT_SIZE,
        audio: MAX_AUDIO_SIZE
    };

    if (file.size > limits[type]) {
        return `This file is too large. Maximum size: ${formatFileSize(limits[type])}.`;
    }

    return null;
}

async function uploadMessageFile(file, type) {
    if (!activeConversationId || !activeContact) {
        showToast("Open a conversation first.");
        return;
    }

    const validationError = validateAttachment(file, type);

    if (validationError) {
        showToast(validationError);
        return;
    }

    // Capture the destination before the upload starts.
    // This prevents an upload completing in a different open chat.
    const conversationId = activeConversationId;

    showToast("Uploading attachment…", 60000);

    try {
        const result = await uploadToR2(file, conversationId);

        await sendMessage({
            type,
            mediaKey: result.key,
            conversationId,
            fileName: file.name,
            fileSize: file.size,
            mimeType: file.type || result.type
        }, conversationId);

        showToast("Attachment sent.");

    } catch (error) {
        console.error("Attachment upload error:", error);
        showToast(error.message || "Attachment upload failed.");
    }
}

function openAttachmentPicker(type) {
    const inputIds = {
        image: "imageFileInput",
        video: "videoFileInput",
        document: "documentFileInput",
        audio: "audioFileInput"
    };

    const input = $(inputIds[type]);

    if (input) input.click();
}

function bindFileInput(id, type) {
    on(id, "change", async event => {
        const file = event.target.files?.[0];

        if (file) {
            await uploadMessageFile(file, type);
        }

        event.target.value = "";
        closeAttachmentSheet();
    });
}

bindFileInput("imageFileInput", "image");
bindFileInput("videoFileInput", "video");
bindFileInput("documentFileInput", "document");
bindFileInput("audioFileInput", "audio");

// ============================================================
// ATTACHMENT SHEET
// ============================================================

function openAttachmentSheet() {
    show($("attachmentOverlay"));
}

function closeAttachmentSheet() {
    hide($("attachmentOverlay"));
}

on("attachmentButton", "click", openAttachmentSheet);
on("closeAttachmentButton", "click", closeAttachmentSheet);

document.querySelectorAll("[data-attachment]").forEach(button => {
    button.addEventListener("click", () => {
        const type = button.dataset.attachment;

        if (["image", "video", "document", "audio"].includes(type)) {
            openAttachmentPicker(type);
            return;
        }

        if (type === "location") {
            showToast("Location sharing is not available yet.");
            return;
        }

        if (type === "poll") {
            showToast("Polls are not available yet.");
        }
    });
});

// ============================================================
// VOICE NOTES
// ============================================================

async function startVoiceRecording() {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
        showToast("Voice recording is not supported on this device.");
        return;
    }

    if (!activeConversationId) {
        showToast("Open a conversation first.");
        return;
    }

    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            audio: true
        });

        recordedChunks = [];

        const options = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
            ? { mimeType: "audio/webm;codecs=opus" }
            : {};

        mediaRecorder = new MediaRecorder(stream, options);

        mediaRecorder.addEventListener("dataavailable", event => {
            if (event.data.size > 0) {
                recordedChunks.push(event.data);
            }
        });

        mediaRecorder.addEventListener("stop", async () => {
            stream.getTracks().forEach(track => track.stop());

            const duration =
                (Date.now() - recordingStartedAt) / 1000;

            if (duration < 1 || !recordedChunks.length) {
                showToast("Recording was too short.");
                return;
            }

            const blob = new Blob(recordedChunks, {
                type: mediaRecorder.mimeType || "audio/webm"
            });

            const extension = blob.type.includes("mp4")
                ? "m4a"
                : "webm";

            const file = new File(
                [blob],
                `voice-note-${Date.now()}.${extension}`,
                { type: blob.type }
            );

            await uploadVoiceNote(file);
        });

        recordingStartedAt = Date.now();
        mediaRecorder.start();

        showToast("Recording… Tap the microphone again to finish.", 60000);

        clearTimeout(recordingTimer);

        recordingTimer = setTimeout(() => {
            stopVoiceRecording();
        }, MAX_VOICE_DURATION * 1000);

        const button = $("recordVoiceButton");
        if (button) button.classList.add("recording");

    } catch (error) {
        console.error("Microphone error:", error);
        showToast("Microphone permission was not granted.");
    }
}

function stopVoiceRecording() {
    clearTimeout(recordingTimer);

    if (mediaRecorder && mediaRecorder.state !== "inactive") {
        mediaRecorder.stop();
    }

    const button = $("recordVoiceButton");
    if (button) button.classList.remove("recording");
}

async function uploadVoiceNote(file) {
    const conversationId = activeConversationId;

    if (!conversationId) return;

    showToast("Sending voice note…", 60000);

    try {
        const result = await uploadToR2(file, conversationId);

        await sendMessage({
            type: "voice",
            mediaKey: result.key,
            conversationId,
            fileName: file.name,
            fileSize: file.size,
            mimeType: file.type
        }, conversationId);

        showToast("Voice note sent.");

    } catch (error) {
        console.error("Voice note upload error:", error);
        showToast(error.message || "Voice note could not be sent.");
    }
}

on("recordVoiceButton", "click", () => {
    if (mediaRecorder && mediaRecorder.state === "recording") {
        stopVoiceRecording();
    } else {
        startVoiceRecording();
    }
});

// ============================================================
// REPLIES
// ============================================================

function setReply(message) {
    if (!message || message.recalled) return;

    activeReply = {
        id: message.id,
        author: message.senderId === currentUser.uid
            ? "You"
            : getContactName(activeContact),
        text: message.text || getMessagePreview(message)
    };

    setText("replyAuthor", activeReply.author);
    setText("replyMessageText", activeReply.text);

    show($("replyPreview"));

    const input = $("messageInput");
    if (input) input.focus();
}

function clearReplyPreview() {
    activeReply = null;
    hide($("replyPreview"));
}

on("cancelReplyButton", "click", clearReplyPreview);

// ============================================================
// MESSAGE ACTION MENU
// ============================================================

function openMessageActions(messageId) {
    const message = currentMessages.find(item => item.id === messageId);

    if (!message) return;

    activeActionMessage = message;

    const overlay = $("messageActionOverlay");
    const menu = $("messageActionMenu");

    if (overlay) show(overlay);
    if (menu) show(menu);

    const editButton = document.querySelector('[data-action="edit"]');
    const recallButton = document.querySelector('[data-action="recall"]');

    const own = message.senderId === currentUser.uid;

    if (editButton) {
        editButton.style.display =
            own && message.type === "text" && !message.recalled
                ? ""
                : "none";
    }

    if (recallButton) {
        recallButton.style.display = own ? "" : "none";
    }
}

function closeMessageActions() {
    hide($("messageActionOverlay"));
    hide($("messageActionMenu"));
    activeActionMessage = null;
}

on("messageActionOverlay", "click", closeMessageActions);

document.querySelectorAll("[data-action]").forEach(button => {
    button.addEventListener("click", async () => {
        const action = button.dataset.action;
        const message = activeActionMessage;

        if (!message) return;

        closeMessageActions();

        if (action === "reply") {
            setReply(message);
        }

        if (action === "copy") {
            const value = message.text || message.fileName || "";

            try {
                await navigator.clipboard.writeText(value);
                showToast("Copied.");
            } catch {
                showToast("Could not copy.");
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
});

// ============================================================
// REACTIONS
// ============================================================

async function toggleReaction(messageId, emoji) {
    const message = currentMessages.find(item => item.id === messageId);
    if (!message) return;

    const reactions = { ...(message.reactions || {}) };

    const users = Array.isArray(reactions[emoji])
        ? [...reactions[emoji]]
        : [];

    const index = users.indexOf(currentUser.uid);

    if (index >= 0) {
        users.splice(index, 1);
    } else {
        users.push(currentUser.uid);
    }

    if (users.length) {
        reactions[emoji] = users;
    } else {
        delete reactions[emoji];
    }

    try {
        await updateDoc(
            doc(
                db,
                "conversations",
                activeConversationId,
                "messages",
                messageId
            ),
            { reactions }
        );
    } catch (error) {
        console.error("Reaction error:", error);
        showToast("Could not add reaction.");
    }
}

document.querySelectorAll("[data-reaction]").forEach(button => {
    button.addEventListener("click", () => {
        if (!activeActionMessage) return;

        const messageId = activeActionMessage.id;
        const emoji = button.dataset.reaction;

        closeMessageActions();
        toggleReaction(messageId, emoji);
    });
});

document.addEventListener("click", event => {
    const reaction = event.target.closest("[data-message-reaction]");

    if (reaction) {
        toggleReaction(
            reaction.dataset.messageReaction,
            reaction.dataset.reactionValue
        );
    }
});

// ============================================================
// EDIT, RECALL AND DELETE
// ============================================================

async function editMessage(message) {
    if (message.senderId !== currentUser.uid) return;

    const updatedText = window.prompt(
        "Edit your message:",
        message.text || ""
    );

    if (updatedText === null) return;

    const text = updatedText.trim();

    if (!text) {
        showToast("Message cannot be empty.");
        return;
    }

    if (text.length > MAX_MESSAGE_LENGTH) {
        showToast("Message is too long.");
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

        showToast("Message updated.");

    } catch (error) {
        console.error("Edit message error:", error);
        showToast("Could not edit message.");
    }
}

async function recallMessage(message) {
    if (message.senderId !== currentUser.uid) return;

    const confirmed = window.confirm(
        "Recall this message for everyone?"
    );

    if (!confirmed) return;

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
                recalled: true,
                text: "",
                fileURL: null,
                mediaKey: null,
                recalledAt: serverTimestamp()
            }
        );

        showToast("Message recalled.");

    } catch (error) {
        console.error("Recall error:", error);
        showToast("Could not recall message.");
    }
}

async function deleteMessage(message) {
    const confirmed = window.confirm(
        "Delete this message from your conversation?"
    );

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

        // R2 media is intentionally not deleted here.
        // The other participant may still need the attachment.
        showToast("Message deleted.");

    } catch (error) {
        console.error("Delete message error:", error);
        showToast("Could not delete message.");
    }
}

// ============================================================
// MESSAGE SELECTION
// ============================================================

function toggleMessageSelection(messageId) {
    if (selectedMessageIds.has(messageId)) {
        selectedMessageIds.delete(messageId);
    } else {
        selectedMessageIds.add(messageId);
    }

    updateSelectionUI();
    renderMessages();
}

function updateSelectionUI() {
    const toolbar = $("selectionToolbar");

    if (!selectedMessageIds.size) {
        hide(toolbar);
    } else {
        show(toolbar);
    }

    setText("selectedMessageCount", selectedMessageIds.size);
}

function clearSelection() {
    selectedMessageIds.clear();
    updateSelectionUI();
    renderMessages();
}

on("cancelSelectionButton", "click", clearSelection);

on("deleteSelectedButton", "click", async () => {
    if (!selectedMessageIds.size) return;

    const confirmed = window.confirm(
        `Delete ${selectedMessageIds.size} selected messages?`
    );

    if (!confirmed) return;

    const ids = [...selectedMessageIds];

    try {
        for (const id of ids) {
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

        clearSelection();
        showToast("Selected messages deleted.");

    } catch (error) {
        console.error(error);
        showToast("Some messages could not be deleted.");
    }
});

on("forwardSelectedButton", "click", () => {
    const messages = currentMessages.filter(
        item => selectedMessageIds.has(item.id)
    );

    if (!messages.length) return;

    openForwardSheet(messages[0], messages);
});

// ============================================================
// FORWARDING
// ============================================================

function openForwardSheet(message, multipleMessages = null) {
    forwardTargets = multipleMessages || [message];
    selectedForwardTarget = null;

    show($("forwardOverlay"));
    loadForwardTargets();
}

function closeForwardSheet() {
    hide($("forwardOverlay"));
    selectedForwardTarget = null;
}

on("closeForwardButton", "click", closeForwardSheet);

async function loadForwardTargets(searchTerm = "") {
    const list = $("forwardList");
    if (!list) return;

    const term = searchTerm.toLowerCase();

    const targets = inboxConversations
        .filter(conversation => !isHidden(conversation))
        .filter(conversation => {
            const contact = getConversationContact(conversation);

            return (
                contact.displayName.toLowerCase().includes(term) ||
                contact.username.toLowerCase().includes(term)
            );
        });

    list.innerHTML = targets.map(conversation => {
        const contact = getConversationContact(conversation);

        return `
            <button
                type="button"
                class="forward-person"
                data-forward-id="${escapeHTML(conversation.id)}"
            >
                ${avatarHTML(contact.displayName, contact.photoURL)}
                <span>${escapeHTML(contact.displayName)}</span>
                <span class="forward-check">○</span>
            </button>
        `;
    }).join("");

    list.querySelectorAll("[data-forward-id]").forEach(button => {
        button.addEventListener("click", () => {
            selectedForwardTarget = button.dataset.forwardId;

            list.querySelectorAll(".forward-person").forEach(item => {
                item.classList.toggle(
                    "selected",
                    item.dataset.forwardId === selectedForwardTarget
                );
            });
        });
    });
}

on("forwardSearch", "input", event => {
    loadForwardTargets(event.target.value);
});

async function forwardOneMessage(message, targetConversationId) {
    const newMessage = {
        ...message
    };

    delete newMessage.id;
    delete newMessage.createdAt;
    delete newMessage.edited;
    delete newMessage.editedAt;
    delete newMessage.recalled;
    delete newMessage.recalledAt;
    delete newMessage.reactions;
    delete newMessage.senderId;

    if (message.mediaKey) {
        const sourceConversationId =
            message.conversationId || activeConversationId;

        const blob = await downloadR2Media(
            sourceConversationId,
            message.mediaKey
        );

        const file = new File(
            [blob],
            message.fileName || "forwarded-attachment",
            {
                type: message.mimeType || blob.type || "application/octet-stream"
            }
        );

        const uploaded = await uploadToR2(
            file,
            targetConversationId
        );

        newMessage.mediaKey = uploaded.key;
        newMessage.conversationId = targetConversationId;
    }

    // Legacy fileURL messages remain compatible.
    await sendMessage(newMessage, targetConversationId);
}

on("confirmForwardButton", "click", async () => {
    if (!selectedForwardTarget || !forwardTargets.length) {
        showToast("Choose a conversation first.");
        return;
    }

    const button = $("confirmForwardButton");
    setButtonLoading(button, true);

    try {
        for (const message of forwardTargets) {
            await forwardOneMessage(
                message,
                selectedForwardTarget
            );
        }

        closeForwardSheet();
        clearSelection();
        showToast("Message forwarded.");

    } catch (error) {
        console.error("Forward error:", error);
        showToast(error.message || "Could not forward message.");
    } finally {
        setButtonLoading(button, false);
    }
});

// ============================================================
// CONVERSATION OPTIONS
// ============================================================

function openConversationOptions() {
    show($("conversationOptionsOverlay"));
}

function closeConversationOptions() {
    hide($("conversationOptionsOverlay"));
}

on("chatMoreButton", "click", openConversationOptions);
on("closeConversationOptionsButton", "click", closeConversationOptions);

async function updateConversationArray(field, shouldAdd) {
    if (!activeConversationId) return;

    const ref = getConversationRef(activeConversationId);
    const snapshot = await getDoc(ref);

    if (!snapshot.exists()) return;

    const data = snapshot.data();
    const current = Array.isArray(data[field])
        ? [...data[field]]
        : [];

    const hasUser = current.includes(currentUser.uid);

    if (shouldAdd && !hasUser) {
        current.push(currentUser.uid);
    }

    if (!shouldAdd && hasUser) {
        const index = current.indexOf(currentUser.uid);
        current.splice(index, 1);
    }

    await updateDoc(ref, { [field]: current });
}

on("pinConversationButton", "click", async () => {
    try {
        const conversation = inboxConversations.find(
            item => item.id === activeConversationId
        );

        await updateConversationArray(
            "pinnedBy",
            !isPinned(conversation || {})
        );

        closeConversationOptions();
        showToast("Pin setting updated.");

    } catch (error) {
        console.error(error);
        showToast("Could not update pin.");
    }
});

on("muteConversationButton", "click", async () => {
    try {
        const conversation = inboxConversations.find(
            item => item.id === activeConversationId
        );

        await updateConversationArray(
            "mutedBy",
            !isMuted(conversation || {})
        );

        closeConversationOptions();
        showToast("Mute setting updated.");

    } catch (error) {
        console.error(error);
        showToast("Could not update mute setting.");
    }
});

on("hideConversationButton", "click", async () => {
    try {
        await updateConversationArray("hiddenBy", true);
        closeConversationOptions();
        showInbox();
        showToast("Conversation hidden from your inbox.");

    } catch (error) {
        console.error(error);
        showToast("Could not hide conversation.");
    }
});

on("blockContactButton", "click", async () => {
    if (!activeConversationId) return;

    const confirmed = window.confirm(
        "Block this contact?"
    );

    if (!confirmed) return;

    try {
        await updateConversationArray("blockedBy", true);

        closeConversationOptions();
        showInbox();

        showToast("Contact blocked.");

    } catch (error) {
        console.error(error);
        showToast("Could not block contact.");
    }
});

// ============================================================
// THEME
// ============================================================

function applyTheme(theme) {
    const allowed = ["navy", "white", "gold", "midnight"];

    if (!allowed.includes(theme)) theme = "navy";

    document.documentElement.dataset.messagesTheme = theme;

    localStorage.setItem("iqranixMessagesTheme", theme);

    document.querySelectorAll("[data-theme]").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.theme === theme
        );
    });
}

function openThemeSheet() {
    show($("themeOverlay"));
}

function closeThemeSheet() {
    hide($("themeOverlay"));
}

on("changeThemeButton", "click", () => {
    closeConversationOptions();
    openThemeSheet();
});

on("closeThemeButton", "click", closeThemeSheet);

document.querySelectorAll("[data-theme]").forEach(button => {
    button.addEventListener("click", () => {
        applyTheme(button.dataset.theme);
        closeThemeSheet();
    });
});

applyTheme(localStorage.getItem("iqranixMessagesTheme") || "navy");

// ============================================================
// SEARCH AND FILTERS
// ============================================================

on("conversationSearch", "input", event => {
    currentMessageSearch = event.target.value.toLowerCase().trim();
    renderInbox();

    const clear = $("clearConversationSearch");
    if (clear) clear.classList.toggle("hidden", !event.target.value);
});

on("clearConversationSearch", "click", () => {
    const input = $("conversationSearch");

    if (input) input.value = "";

    currentMessageSearch = "";
    renderInbox();

    hide($("clearConversationSearch"));
});

on("peopleSearch", "input", event => {
    currentPeopleSearch = event.target.value;
    renderPeople(currentPeopleSearch);

    const clear = $("clearPeopleSearch");
    if (clear) clear.classList.toggle("hidden", !event.target.value);
});

on("clearPeopleSearch", "click", () => {
    const input = $("peopleSearch");

    if (input) input.value = "";

    currentPeopleSearch = "";
    renderPeople("");

    hide($("clearPeopleSearch"));
});

document.querySelectorAll("#inboxFilters [data-filter]").forEach(button => {
    button.addEventListener("click", () => {
        activeFilter = button.dataset.filter;

        document.querySelectorAll("#inboxFilters [data-filter]")
            .forEach(item => {
                item.classList.toggle("active", item === button);
            });

        renderInbox();
    });
});

on("sortConversationsButton", "click", () => {
    inboxConversations.reverse();
    renderInbox();
});

// ============================================================
// TOP-LEVEL NAVIGATION
// ============================================================

on("newMessageButton", "click", showPeople);
on("emptyInboxNewMessage", "click", showPeople);

on("notificationsButton", "click", () => {
    showToast("Notifications will be available soon.");
});

on("messagesMenuButton", "click", () => {
    showToast("Messages settings will be available soon.");
});

on("audioCallButton", "click", () => {
    showToast("Audio calling is not available yet.");
});

on("videoCallButton", "click", () => {
    showToast("Video calling is not available yet.");
});

on("chatContactDetails", "click", () => {
    if (activeContact?.username) {
        showToast(`@${activeContact.username}`);
    }
});

// ============================================================
// VISIBILITY / CLEANUP
// ============================================================

document.addEventListener("visibilitychange", () => {
    if (!document.hidden && activeConversationId) {
        markConversationRead(activeConversationId);
    }
});

window.addEventListener("beforeunload", () => {
    if (inboxUnsubscribe) inboxUnsubscribe();
    if (messagesUnsubscribe) messagesUnsubscribe();

    clearMediaObjectURLs();

    if (mediaRecorder && mediaRecorder.state !== "inactive") {
        mediaRecorder.stop();
    }
});

// ============================================================
// INITIAL UI STATE
// ============================================================

hide($("replyPreview"));
hide($("selectionToolbar"));
hide($("forwardOverlay"));
hide($("attachmentOverlay"));
hide($("conversationOptionsOverlay"));
hide($("themeOverlay"));
hide($("messageActionOverlay"));
hide($("messageActionMenu"));

console.log("IQRANIX Messages initialized.");
