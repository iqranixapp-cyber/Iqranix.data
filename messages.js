// ============================================================
// IQRANIX MESSAGES — REBUILT
// Firebase JS SDK 12.17.1
//
// Core features:
// - Firebase authentication
// - Real-time conversation inbox
// - New conversation / people search
// - Firestore text messaging
// - Image, video, document and audio attachments
// - Voice notes
// - Replies, reactions, editing and deletion
// - Forward messages
// - Pin, mute, hide and block
// - Conversation themes
// - Unread and pinned filters
//
// Storage: Firebase Storage (temporary)
// Calls: disabled in this rebuild
// ============================================================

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
    serverTimestamp,
    arrayUnion
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

import {
    getStorage,
    ref,
    uploadBytes,
    getDownloadURL
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-storage.js";


// ============================================================
// CONFIGURATION
// ============================================================

const storage = getStorage(app);

const MAX_MESSAGE_LENGTH = 2000;
const MAX_IMAGE_SIZE = 15 * 1024 * 1024;
const MAX_VIDEO_SIZE = 50 * 1024 * 1024;
const MAX_DOCUMENT_SIZE = 20 * 1024 * 1024;
const MAX_AUDIO_SIZE = 20 * 1024 * 1024;
const MAX_VOICE_DURATION = 120;

const TURN_WORKER_URL =
    "https://iqranix-turn-auth.athmanbilal16.workers.dev/";


// ============================================================
// DOM HELPERS
// ============================================================

const $ = (id) => document.getElementById(id);

const show = (element) => {
    if (element) element.hidden = false;
};

const hide = (element) => {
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

    const index = participants.indexOf(uid);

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

    const pinnedTotal = conversations.filter(
        isPinned
    ).length;

    $("allCount").textContent = conversations.length;
    $("unreadCount").textContent = unreadTotal;
    $("pinnedCount").textContent = pinnedTotal;

    let filtered = conversations.filter(conversation => {
        if (hiddenConversations.has(conversation.id)) {
            return false;
        }

        const contact = getOtherParticipant(conversation);

        if (!contact) return false;
        if (blockedUsers.has(contact.uid)) return false;

        if (
            activeFilter === "unread" &&
            getUnreadCount(conversation) === 0
        ) return false;

        if (
            activeFilter === "pinned" &&
            !isPinned(conversation)
        ) return false;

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

    $("emptyInboxState").classList.toggle(
        "visible",
        filtered.length === 0
    );

    list.style.display = filtered.length === 0
        ? "none"
        : "block";

    if (!filtered.length) {
        $("emptyInboxNewMessage").onclick = showPeople;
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
                            : ''
                        }

                        ${unread
                            ? `<span class="unread-badge">${unread}</span>`
                            : ''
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

    $("clearConversationSearch").hidden = !value;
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

    $("clearPeopleSearch").hidden = !value;

    if (!value) {
        $("peopleList").innerHTML = "";
        $("peopleResultsCount").textContent = "";
        $("peopleEmptyState").classList.add("visible");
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
                    if (profile.uid === currentUser.uid) {
                        return false;
                    }

                    if (!profile.username) return false;

                    if (blockedUsers.has(profile.uid)) {
                        return false;
                    }

                    const name = profileName(profile).toLowerCase();
                    const username = profileUsername(profile).toLowerCase();

                    return name.includes(term) ||
                        username.includes(term);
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

    $("peopleResultsCount").textContent =
        `${people.length} found`;

    $("peopleEmptyState").classList.toggle(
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

    $("chatHeaderName").textContent = contact.name;
    $("chatHeaderStatus").textContent =
        contact.username ? `@${contact.username}` : "IQRANIX member";

    $("chatHeaderAvatar").src = contact.photo || "";
    $("chatHeaderAvatar").alt = contact.name;

    $("chatHeaderOnline").style.display = "none";

    $("chatMessageList").innerHTML = "";
    $("chatEmptyState").classList.add("visible");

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
                if (activeConversationId !== conversation.id) {
                    return;
                }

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

    list.innerHTML = "";

    $("chatEmptyState").classList.toggle(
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

        if (message.type === "image" && message.fileURL) {
            content = `
                <img
                    class="message-media message-image"
                    src="${escapeHTML(message.fileURL)}"
                    alt="Shared image"
                    loading="lazy"
                >
            `;
        } else if (message.type === "video" && message.fileURL) {
            content = `
                <video
                    class="message-media message-video"
                    src="${escapeHTML(message.fileURL)}"
                    controls
                    preload="metadata"
                ></video>
            `;
        } else if (
            ["document", "audio", "voice"].includes(message.type) &&
            message.fileURL
        ) {
            if (message.type === "audio" || message.type === "voice") {
                content = `
                    <audio
                        src="${escapeHTML(message.fileURL)}"
                        controls
                        preload="metadata"
                    ></audio>
                `;
            } else {
                content = `
                    <a
                        class="message-file-card"
                        href="${escapeHTML(message.fileURL)}"
                        target="_blank"
                        rel="noopener noreferrer"
                    >
                        <span class="message-file-icon">📄</span>
                        <span class="message-file-info">
                            <strong>${escapeHTML(message.fileName || "Document")}</strong>
                            <span>Open attachment</span>
                        </span>
                    </a>
                `;
            }
        } else {
            content = `
                <div class="message-text">
                    ${escapeHTML(message.text || "")}
                </div>
            `;
        }

        let reply = "";

        if (message.replyTo) {
            reply = `
                <div class="message-reply-quote">
                    <strong>${escapeHTML(message.replyTo.author || "Message")}</strong>
                    <span>${escapeHTML(message.replyTo.text || "")}</span>
                </div>
            `;
        }

        const time = formatTime(message.createdAt);

        const edited = message.edited
            ? " · edited"
            : "";

        const reactionEntries = Object.values(
            message.reactions || {}
        );

        const reaction = reactionEntries.length
            ? `<span class="message-reaction">${escapeHTML(reactionEntries[0])}</span>`
            : "";

        row.innerHTML = `
            <div class="message-bubble">
                ${reply}
                ${content}

                <div class="message-time">
                    ${escapeHTML(time + edited)}
                    ${sent ? '<span class="message-status">✓</span>' : ""}
                </div>

                ${reaction}
            </div>
        `;

        row.addEventListener("contextmenu", event => {
            event.preventDefault();
            openMessageActions(message);
        });

        row.addEventListener("click", event => {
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
    if (!activeConversationId || !currentUser) {
        throw new Error("No active conversation.");
    }

    const conversationId = activeConversationId;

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

    if (replyingTo) {
        message.replyTo = {
            id: replyingTo.id,
            author: replyingTo.senderId === currentUser.uid
                ? "You"
                : activeContact.name,
            text: replyingTo.text || "Attachment"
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
        [`unreadCounts.${activeContact.uid}`]: 1
    });

    replyingTo = null;
}


// ============================================================
// REPLIES
// ============================================================

let replyingTo = null;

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

    const confirmed = window.confirm(
        "Delete this message?"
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

let forwardingMessage = null;

function openForwardSheet(message) {
    forwardingMessage = message;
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
        if (conversation.id === activeConversationId) return false;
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

$("confirmForwardButton")?.addEventListener("click", async () => {
    if (!forwardingMessage || !selectedForwardIds.size) return;

    try {
        for (const conversationId of selectedForwardIds) {
            await addDoc(
                collection(
                    db,
                    "conversations",
                    conversationId,
                    "messages"
                ),
                {
                    type: forwardingMessage.type || "text",
                    text: forwardingMessage.text || "",
                    fileURL: forwardingMessage.fileURL || "",
                    fileName: forwardingMessage.fileName || "",
                    forwarded: true,
                    senderId: currentUser.uid,
                    createdAt: serverTimestamp()
                }
            );

            await updateDoc(
                doc(db, "conversations", conversationId),
                {
                    lastMessage: {
                        type: forwardingMessage.type || "text",
                        text: forwardingMessage.text || "Forwarded message"
                    },
                    lastMessageAt: serverTimestamp(),
                    lastSenderId: currentUser.uid
                }
            );
        }

        hide($("forwardOverlay"));
        toast("Message forwarded.");

        selectedMessages.clear();
        $("selectionToolbar").hidden = true;

    } catch (error) {
        console.error(error);
        toast("Could not forward message.");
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
        $(inputMap[type]).click();
        return;
    }

    toast(
        type === "location"
            ? "Location sharing is not enabled yet."
            : "Poll creation is not enabled yet."
    );
});


// ============================================================
// FILE UPLOADS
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
    if (!activeConversationId) {
        toast("Open a conversation first.");
        return;
    }

    const limits = {
        image: MAX_IMAGE_SIZE,
        video: MAX_VIDEO_SIZE,
        document: MAX_DOCUMENT_SIZE,
        audio: MAX_AUDIO_SIZE
    };

    if (file.size > limits[type]) {
        toast("This file is too large.");
        return;
    }

    if (type === "image" && !file.type.startsWith("image/")) {
        toast("Choose an image file.");
        return;
    }

    if (type === "video" && !file.type.startsWith("video/")) {
        toast("Choose a video file.");
        return;
    }

    if (type === "audio" && !file.type.startsWith("audio/")) {
        toast("Choose an audio file.");
        return;
    }

    const conversationId = activeConversationId;

    try {
        toast("Uploading attachment...");

        const fileId =
            Date.now() + "_" +
            Math.random().toString(36).slice(2);

        const path =
            `chat-media/${currentUser.uid}/${fileId}_${file.name}`;

        const fileRef = ref(storage, path);

        await uploadBytes(fileRef, file, {
            contentType: file.type
        });

        const fileURL = await getDownloadURL(fileRef);

        if (activeConversationId !== conversationId) {
            toast("Upload finished. Reopen the conversation to continue.");
            return;
        }

        await sendMessage({
            type,
            fileURL,
            fileName: file.name,
            fileSize: file.size,
            mimeType: file.type
        });

        toast("Attachment sent.");

    } catch (error) {
        console.error("Attachment upload:", error);
        toast("Upload failed. Check Firebase Storage permissions.");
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
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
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

        mediaRecorder.onstop = async () => {
            const blob = new Blob(recordingChunks, {
                type: mediaRecorder.mimeType || "audio/webm"
            });

            recordingStream?.getTracks().forEach(track => track.stop());
            recordingStream = null;

            if (blob.size > 0) {
                const file = new File(
                    [blob],
                    `voice-${Date.now()}.webm`,
                    { type: blob.type }
                );

                await uploadVoiceNote(file);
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

    $("recordVoiceButton").style.background = "";
    $("recordVoiceButton").style.color = "";
}

async function uploadVoiceNote(file) {
    if (!activeConversationId) {
        toast("No active conversation.");
        return;
    }

    const conversationId = activeConversationId;

    try {
        toast("Sending voice note...");

        const path =
            `voice-notes/${currentUser.uid}/${Date.now()}.webm`;

        const fileRef = ref(storage, path);

        await uploadBytes(fileRef, file, {
            contentType: file.type
        });

        const fileURL = await getDownloadURL(fileRef);

        if (activeConversationId !== conversationId) {
            toast("Voice note uploaded.");
            return;
        }

        await sendMessage({
            type: "voice",
            fileURL,
            fileName: file.name,
            fileSize: file.size
        });

        toast("Voice note sent.");

    } catch (error) {
        console.error("Voice note:", error);
        toast("Could not send voice note.");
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

        toast(currentlyPinned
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

        toast(currentlyMuted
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
// CALL BUTTONS
// Calls are intentionally disabled in this first rebuild.
// This avoids showing a fake call experience.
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

    if (recordingStream) {
        recordingStream.getTracks().forEach(track => track.stop());
    }
});


// ============================================================
// STARTUP
// ============================================================

console.log("IQRANIX Messages initialized.");
