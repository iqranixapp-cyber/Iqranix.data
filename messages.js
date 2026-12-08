// ============================================================
// IQRANIX MESSAGES
// Complete messaging system for the supplied messages.html
// Firebase JS SDK 12.17.1
//
// Includes:
// - Authentication and profile loading
// - Real-time conversation inbox
// - People search and new conversations
// - Text, image, video, document and audio messages
// - Voice notes
// - Reply, edit, delete, recall and reactions
// - Forward messages
// - Pin, mute, hide and block conversations
// - Chat themes
// - WebRTC audio and video calls
// - Cloudflare TURN credentials
//
// NOTE:
// Attachments currently use Firebase Storage.
// Cloudflare R2 will be integrated after testing.
// ============================================================

import { app, auth, db } from "./firebase-config.js";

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
addDoc,
updateDoc,
deleteDoc,
query,
where,
orderBy,
limit,
onSnapshot,
serverTimestamp,
arrayUnion,
arrayRemove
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

const TURN_WORKER_URL =
"https://iqranix-turn-auth.athmanbilal16.workers.dev/";

const MAX_IMAGE_SIZE = 15 * 1024 * 1024;
const MAX_FILE_SIZE = 100 * 1024 * 1024;
const MAX_MESSAGE_LENGTH = 2000;
const MAX_VOICE_DURATION = 120;

const DEFAULT_AVATAR =
"https://placehold.co/100x100?text=IQ";

const INCOMING_RINGTONE =
"./iqranix-incoming-islamic.wav";

const OUTGOING_RINGTONE =
"./iqranix-outgoing-islamic-ringback-v2.wav";

// ============================================================
// DOM HELPERS
// ============================================================

const $ = (id) => document.getElementById(id);

const show = (element) => {
if (element) element.classList.remove("hidden");
};

const hide = (element) => {
if (element) element.classList.add("hidden");
};

const escapeHTML = (value = "") => {
return String(value).replace(/[&<>"']/g, char => ({
"&": "&",
"<": "<",
">": ">",
'"': """,
"'": "'"
})[char]);
};

const formatTime = (timestamp) => {
if (!timestamp) return "";

const date = timestamp.toDate
    ? timestamp.toDate()
    : new Date(timestamp);

return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit"
});

};

const formatDate = (timestamp) => {
if (!timestamp) return "";

const date = timestamp.toDate
    ? timestamp.toDate()
    : new Date(timestamp);

return date.toLocaleDateString([], {
    day: "numeric",
    month: "short"
});

};

const getTimestamp = (timestamp) => {
if (!timestamp) return 0;

return timestamp.toDate
    ? timestamp.toDate().getTime()
    : new Date(timestamp).getTime();

};

const conversationIdFor = (uid1, uid2) => {
return [uid1, uid2].sort().join("_");
};

// ============================================================
// DOM ELEMENTS
// ============================================================

const inboxScreen = $("inboxScreen");
const peopleScreen = $("peopleScreen");
const chatScreen = $("chatScreen");

const conversationList = $("conversationList");
const emptyInboxState = $("emptyInboxState");

const peopleList = $("peopleList");
const peopleEmptyState = $("peopleEmptyState");

const chatMessageList = $("chatMessageList");
const chatEmptyState = $("chatEmptyState");

const conversationSearch = $("conversationSearch");
const peopleSearch = $("peopleSearch");

const messageInput = $("messageInput");
const sendMessageButton = $("sendMessageButton");

const messageToast = $("messageToast");
const messagesLoading = $("messagesLoading");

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
let activeConversation = null;
let activeContact = null;

let currentMessages = [];
let selectedMessage = null;
let selectedMessages = new Set();

let activeFilter = "all";
let activeSort = "recent";

let conversationUnsubscribe = null;
let messageUnsubscribe = null;
let incomingCallUnsubscribe = null;
let outgoingCallUnsubscribe = null;

let pendingConfirmation = null;
let forwardMessageIds = [];

let editingMessageId = null;
let replyingTo = null;

let toastTimer = null;

// ============================================================
// CALL STATE
// ============================================================

let peerConnection = null;
let localStream = null;
let remoteStream = null;

let activeCallId = null;
let activeCallType = null;
let activeCallRole = null;

let callerCandidatesUnsubscribe = null;
let calleeCandidatesUnsubscribe = null;
let callStatusUnsubscribe = null;

let callStarting = false;
let callGeneration = 0;

let incomingRingtone = null;
let outgoingRingtone = null;

let callOverlay = null;
let callStatusElement = null;
let callRemoteVideo = null;
let callLocalVideo = null;
let callEndButton = null;
let callMuteButton = null;
let callCameraButton = null;

let voiceRecorder = null;
let voiceChunks = [];
let voiceStartedAt = 0;
let voiceTimer = null;

// ============================================================
// TOASTS
// ============================================================

function toast(message, duration = 3000) {
if (!messageToast) return;

messageToast.textContent = message;
show(messageToast);

clearTimeout(toastTimer);

toastTimer = setTimeout(() => {
    hide(messageToast);
}, duration);

}

// ============================================================
// SCREEN NAVIGATION
// ============================================================

function showScreen(screen) {
[inboxScreen, peopleScreen, chatScreen].forEach(item => {
item?.classList.remove("active");
});

screen?.classList.add("active");

}

function openInbox() {
closeConversationListeners();
activeConversationId = null;
activeConversation = null;
activeContact = null;

showScreen(inboxScreen);
renderConversations();

}

function openPeopleScreen() {
showScreen(peopleScreen);

if (people.length === 0) {
    loadPeople();
}

peopleSearch?.focus();

}

function closeConversationListeners() {
if (messageUnsubscribe) {
messageUnsubscribe();
messageUnsubscribe = null;
}
}

// ============================================================
// AUTHENTICATION
// ============================================================

onAuthStateChanged(auth, async (user) => {
if (!user) {
window.location.href = "login.html";
return;
}

currentUser = user;

try {
    const profileSnapshot = await getDoc(
        doc(db, "users", user.uid)
    );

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

    await loadBlockedUsers();
    await loadHiddenConversations();

    listenForConversations();
    listenForIncomingCalls();

    hide(messagesLoading);

} catch (error) {
    console.error("IQRANIX Messages authentication:", error);
    toast("Unable to load your messages. Please refresh.");
    hide(messagesLoading);
}

});

// ============================================================
// BLOCKED USERS
// ============================================================

async function loadBlockedUsers() {
blockedUsers.clear();

const snapshot = await getDocs(
    collection(db, "blocks", currentUser.uid, "users")
);

snapshot.forEach(item => {
    blockedUsers.add(item.id);
});

}

async function isBlocked(uid) {
if (blockedUsers.has(uid)) return true;

const snapshot = await getDoc(
    doc(db, "blocks", currentUser.uid, "users", uid)
);

return snapshot.exists();

}

async function blockContact() {
if (!activeContact) return;

const uid = activeContact.uid;

const confirmed = await askConfirmation(
    "Block contact?",
    "This person will no longer be able to contact you through IQRANIX Messages.",
    "Block"
);

if (!confirmed) return;

try {
    await setDoc(
        doc(db, "blocks", currentUser.uid, "users", uid),
        {
            uid,
            username: activeContact.username || "",
            createdAt: serverTimestamp()
        }
    );

    blockedUsers.add(uid);

    toast("Contact blocked.");
    openInbox();

} catch (error) {
    console.error(error);
    toast("Could not block this contact.");
}

}

async function unblockContact(uid) {
try {
await deleteDoc(
doc(db, "blocks", currentUser.uid, "users", uid)
);

    blockedUsers.delete(uid);
    toast("Contact unblocked.");

} catch (error) {
    console.error(error);
    toast("Could not unblock contact.");
}

}

// ============================================================
// HIDDEN CONVERSATIONS
// ============================================================

async function loadHiddenConversations() {
hiddenConversations.clear();

const snapshot = await getDocs(
    collection(
        db,
        "users",
        currentUser.uid,
        "hiddenConversations"
    )
);

snapshot.forEach(item => {
    hiddenConversations.add(item.id);
});

}

async function hideConversation() {
if (!activeConversationId) return;

const confirmed = await askConfirmation(
    "Hide conversation?",
    "This conversation will disappear from your inbox.",
    "Hide"
);

if (!confirmed) return;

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
            conversationId: activeConversationId,
            hiddenAt: serverTimestamp()
        }
    );

    hiddenConversations.add(activeConversationId);

    toast("Conversation hidden.");
    openInbox();

} catch (error) {
    console.error(error);
    toast("Could not hide conversation.");
}

}

// ============================================================
// CONVERSATION LISTENER
// ============================================================

function listenForConversations() {
if (conversationUnsubscribe) {
conversationUnsubscribe();
}

const q = query(
    collection(db, "conversations"),
    where("participants", "array-contains", currentUser.uid)
);

conversationUnsubscribe = onSnapshot(q, snapshot => {
    conversations = [];

    snapshot.forEach(item => {
        const data = item.data();

        if (!hiddenConversations.has(item.id)) {
            conversations.push({
                id: item.id,
                ...data
            });
        }
    });

    renderConversations();

}, error => {
    console.error("Conversation listener:", error);
    toast("Unable to update conversations.");
});

}

// ============================================================
// CONVERSATION HELPERS
// ============================================================

function getOtherParticipant(conversation) {
const participants = conversation.participants || [];

return participants.find(uid => uid !== currentUser.uid);

}

function getParticipantInfo(conversation, uid) {
const names = conversation.participantNames || {};
const usernames = conversation.participantUsernames || {};
const photos = conversation.participantPhotos || {};

return {
    uid,
    name: names[uid] || usernames[uid] || "IQRANIX member",
    username: usernames[uid] || "",
    photo: photos[uid] || DEFAULT_AVATAR
};

}

function getLastMessageText(conversation) {
const last = conversation.lastMessage || {};

if (last.type === "image") return "📷 Photo";
if (last.type === "video") return "🎬 Video";
if (last.type === "document") return "📄 Document";
if (last.type === "audio") return "🎵 Audio";
if (last.type === "voice") return "🎙 Voice message";

return last.text || "Start a conversation";

}

function isConversationUnread(conversation) {
const last = conversation.lastMessage || {};

return (
    last.senderId !== currentUser.uid &&
    conversation.lastMessageAt &&
    getTimestamp(conversation.lastMessageAt) >
    getTimestamp(conversation.lastReadAt?.[currentUser.uid])
);

}

function isConversationPinned(conversation) {
return (conversation.pinnedBy || []).includes(currentUser.uid);
}

// ============================================================
// RENDER CONVERSATIONS
// ============================================================

function renderConversations() {
if (!conversationList || !currentUser) return;

let filtered = [...conversations];

filtered = filtered.filter(conversation => {
    const otherUid = getOtherParticipant(conversation);

    return otherUid && !blockedUsers.has(otherUid);
});

if (activeFilter === "unread") {
    filtered = filtered.filter(isConversationUnread);
}

if (activeFilter === "pinned") {
    filtered = filtered.filter(isConversationPinned);
}

const search = (conversationSearch?.value || "")
    .trim()
    .toLowerCase();

if (search) {
    filtered = filtered.filter(conversation => {
        const uid = getOtherParticipant(conversation);
        const person = getParticipantInfo(conversation, uid);

        return (
            person.name.toLowerCase().includes(search) ||
            person.username.toLowerCase().includes(search)
        );
    });
}

filtered.sort((a, b) => {
    if (activeSort === "pinned") {
        const pinDifference =
            Number(isConversationPinned(b)) -
            Number(isConversationPinned(a));

        if (pinDifference !== 0) return pinDifference;
    }

    return (
        getTimestamp(b.lastMessageAt) -
        getTimestamp(a.lastMessageAt)
    );
});

const unreadCount = conversations.filter(
    isConversationUnread
).length;

const pinnedCount = conversations.filter(
    isConversationPinned
).length;

$("allCount").textContent = conversations.length;
$("unreadCount").textContent = unreadCount;
$("pinnedCount").textContent = pinnedCount;

conversationList.innerHTML = "";

filtered.forEach(conversation => {
    const uid = getOtherParticipant(conversation);
    const person = getParticipantInfo(conversation, uid);

    const unread = isConversationUnread(conversation);
    const pinned = isConversationPinned(conversation);

    const row = document.createElement("button");

    row.type = "button";
    row.className = "conversation-item";

    row.innerHTML = `
        <div class="conversation-avatar">
            <img
                src="${escapeHTML(person.photo)}"
                alt=""
                onerror="this.src='${DEFAULT_AVATAR}'"
            >
        </div>

        <div class="conversation-info">
            <div class="conversation-top-line">
                <strong>${escapeHTML(person.name)}</strong>
                <span class="conversation-time">
                    ${escapeHTML(formatTime(conversation.lastMessageAt))}
                </span>
            </div>

            <div class="conversation-bottom-line">
                <span class="conversation-preview">
                    ${escapeHTML(getLastMessageText(conversation))}
                </span>

                <span class="conversation-indicators">
                    ${pinned ? "✦" : ""}
                    ${unread ? '<i class="unread-dot"></i>' : ""}
                </span>
            </div>
        </div>
    `;

    row.addEventListener("click", () => {
        openConversation(conversation, person);
    });

    conversationList.appendChild(row);
});

if (filtered.length === 0) {
    show(emptyInboxState);
} else {
    hide(emptyInboxState);
}

}

// ============================================================
// FILTERS AND SORTING
// ============================================================

$("inboxFilters")?.addEventListener("click", event => {
const button = event.target.closest("[data-filter]");
if (!button) return;

activeFilter = button.dataset.filter;

document.querySelectorAll(".filter-tab").forEach(tab => {
    tab.classList.toggle("active", tab === button);
});

renderConversations();

});

$("sortConversationsButton")?.addEventListener("click", () => {
activeSort = activeSort === "recent" ? "pinned" : "recent";

$("sortConversationsButton").innerHTML =
    activeSort === "recent"
        ? "Recent <span>⌄</span>"
        : "Pinned <span>⌄</span>";

renderConversations();

});

conversationSearch?.addEventListener("input", () => {
renderConversations();

if (conversationSearch.value) {
    show($("clearConversationSearch"));
} else {
    hide($("clearConversationSearch"));
}

});

$("clearConversationSearch")?.addEventListener("click", () => {
conversationSearch.value = "";
hide($("clearConversationSearch"));
renderConversations();
});

// ============================================================
// PEOPLE SEARCH
// ============================================================

async function loadPeople() {
if (!currentUser) return;

peopleList.innerHTML = `
    <div class="loading-people">Finding IQRANIX members...</div>
`;

try {
    const snapshot = await getDocs(
        query(
            collection(db, "users"),
            limit(100)
        )
    );

    people = [];

    snapshot.forEach(item => {
        if (item.id === currentUser.uid) return;

        const data = item.data();

        if (!data.username) return;
        if (blockedUsers.has(item.id)) return;

        people.push({
            uid: item.id,
            ...data
        });
    });

    renderPeople();

} catch (error) {
    console.error("People search:", error);
    peopleList.innerHTML = "";
    toast("Could not load people.");
}

}

function renderPeople() {
const search = (peopleSearch?.value || "")
.trim()
.toLowerCase();

const filtered = people.filter(person => {
    return (
        (person.username || "").toLowerCase().includes(search) ||
        (person.displayName || "").toLowerCase().includes(search) ||
        (person.name || "").toLowerCase().includes(search)
    );
});

peopleList.innerHTML = "";

$("peopleResultsCount").textContent =
    `${filtered.length} people`;

filtered.forEach(person => {
    const name =
        person.displayName ||
        person.name ||
        person.username;

    const photo =
        person.photoURL ||
        person.photo ||
        DEFAULT_AVATAR;

    const row = document.createElement("button");

    row.type = "button";
    row.className = "person-item";

    row.innerHTML = `
        <img
            class="person-avatar"
            src="${escapeHTML(photo)}"
            alt=""
            onerror="this.src='${DEFAULT_AVATAR}'"
        >

        <span class="person-info">
            <strong>${escapeHTML(name)}</strong>
            <small>@${escapeHTML(person.username)}</small>
        </span>

        <span class="person-open-icon">›</span>
    `;

    row.addEventListener("click", () => {
        startConversation(person);
    });

    peopleList.appendChild(row);
});

if (filtered.length === 0) {
    show(peopleEmptyState);
} else {
    hide(peopleEmptyState);
}

}

peopleSearch?.addEventListener("input", () => {
renderPeople();

if (peopleSearch.value) {
    show($("clearPeopleSearch"));
} else {
    hide($("clearPeopleSearch"));
}

});

$("clearPeopleSearch")?.addEventListener("click", () => {
peopleSearch.value = "";
hide($("clearPeopleSearch"));
renderPeople();
});

// ============================================================
// START A CONVERSATION
// ============================================================

async function startConversation(person) {
if (!person?.uid) return;

if (await isBlocked(person.uid)) {
    toast("You cannot message this person.");
    return;
}

const conversationId = conversationIdFor(
    currentUser.uid,
    person.uid
);

const conversationRef = doc(
    db,
    "conversations",
    conversationId
);

try {
    const snapshot = await getDoc(conversationRef);

    const myName =
        currentProfile.displayName ||
        currentProfile.name ||
        currentProfile.username;

    const theirName =
        person.displayName ||
        person.name ||
        person.username;

    const names = {
        [currentUser.uid]: myName,
        [person.uid]: theirName
    };

    const usernames = {
        [currentUser.uid]: currentProfile.username,
        [person.uid]: person.username
    };

    const photos = {
        [currentUser.uid]:
            currentProfile.photoURL ||
            currentProfile.photo ||
            DEFAULT_AVATAR,

        [person.uid]:
            person.photoURL ||
            person.photo ||
            DEFAULT_AVATAR
    };

    if (!snapshot.exists()) {
        await setDoc(conversationRef, {
            participants: [
                currentUser.uid,
                person.uid
            ].sort(),

            participantNames: names,
            participantUsernames: usernames,
            participantPhotos: photos,

            createdAt: serverTimestamp(),
            lastMessageAt: serverTimestamp(),
            lastMessage: {
                text: "",
                type: "text",
                senderId: ""
            },

            pinnedBy: [],
            mutedBy: []
        });
    } else {
        await updateDoc(conversationRef, {
            participantNames: names,
            participantUsernames: usernames,
            participantPhotos: photos
        });
    }

    const conversationSnapshot = await getDoc(
        conversationRef
    );

    await openConversation(
        {
            id: conversationId,
            ...conversationSnapshot.data()
        },
        {
            uid: person.uid,
            name: theirName,
            username: person.username,
            photo: photos[person.uid]
        }
    );

} catch (error) {
    console.error("Start conversation:", error);
    toast("Could not start conversation.");
}

}

// ============================================================
// OPEN CONVERSATION
// ============================================================

async function openConversation(conversation, person) {
if (!conversation || !person) return;

closeConversationListeners();

activeConversationId = conversation.id;
activeConversation = conversation;
activeContact = person;

replyingTo = null;
editingMessageId = null;
selectedMessages.clear();

hide($("replyPreview"));
hide($("selectionToolbar"));

$("chatHeaderName").textContent =
    person.name || person.username || "Conversation";

$("chatHeaderAvatar").src =
    person.photo || DEFAULT_AVATAR;

$("chatHeaderStatus").textContent =
    person.username
        ? `@${person.username}`
        : "IQRANIX Messages";

showScreen(chatScreen);

applyChatTheme();

const conversationRef = doc(
    db,
    "conversations",
    activeConversationId
);

await updateDoc(conversationRef, {
    [`lastReadAt.${currentUser.uid}`]: serverTimestamp()
}).catch(() => {});

listenForMessages();

}

// ============================================================
// MESSAGE LISTENER
// ============================================================

function listenForMessages() {
closeConversationListeners();

const messagesRef = collection(
    db,
    "conversations",
    activeConversationId,
    "messages"
);

const q = query(
    messagesRef,
    orderBy("createdAt", "asc"),
    limit(200)
);

messageUnsubscribe = onSnapshot(q, snapshot => {
    currentMessages = snapshot.docs.map(item => ({
        id: item.id,
        ...item.data()
    }));

    renderMessages();

    updateDoc(
        doc(db, "conversations", activeConversationId),
        {
            [`lastReadAt.${currentUser.uid}`]:
                serverTimestamp()
        }
    ).catch(() => {});

}, error => {
    console.error("Message listener:", error);
    toast("Unable to load messages.");
});

}

// ============================================================
// RENDER MESSAGES
// ============================================================

function renderMessages() {
if (!chatMessageList) return;

chatMessageList.innerHTML = "";

currentMessages.forEach(message => {
    if (message.deletedFor?.includes(currentUser.uid)) {
        return;
    }

    const mine = message.senderId === currentUser.uid;

    const wrapper = document.createElement("div");

    wrapper.className = mine
        ? "message-row sent-message"
        : "message-row received-message";

    wrapper.dataset.messageId = message.id;

    const selected = selectedMessages.has(message.id);

    if (selected) {
        wrapper.classList.add("message-selected");
    }

    let content = "";

    if (message.type === "image") {
        content = `
            <img
                class="message-image"
                src="${escapeHTML(message.fileURL || "")}"
                alt="Shared image"
                loading="lazy"
            >
        `;
    } else if (message.type === "video") {
        content = `
            <video
                class="message-video"
                src="${escapeHTML(message.fileURL || "")}"
                controls
                playsinline
            ></video>
        `;
    } else if (
        message.type === "audio" ||
        message.type === "voice"
    ) {
        content = `
            <audio
                class="message-audio"
                src="${escapeHTML(message.fileURL || "")}"
                controls
            ></audio>
        `;
    } else if (message.type === "document") {
        content = `
            <a
                class="message-document"
                href="${escapeHTML(message.fileURL || "")}"
                target="_blank"
                rel="noopener noreferrer"
            >
                📄 ${escapeHTML(message.fileName || "Document")}
            </a>
        `;
    } else {
        content = `
            <p class="message-text">
                ${escapeHTML(message.text || "")}
            </p>
        `;
    }

    let replyHTML = "";

    if (message.replyTo) {
        replyHTML = `
            <div class="message-reply-reference">
                <strong>${escapeHTML(message.replyTo.name || "Reply")}</strong>
                <span>${escapeHTML(message.replyTo.text || "Message")}</span>
            </div>
        `;
    }

    const reactions = message.reactions || {};

    const reactionHTML = Object.entries(reactions)
        .filter(([, users]) => Array.isArray(users) && users.length)
        .map(([reaction, users]) => `
            <button
                class="message-reaction"
                data-reaction="${escapeHTML(reaction)}"
            >
                ${escapeHTML(reaction)}
                <small>${users.length}</small>
            </button>
        `)
        .join("");

    wrapper.innerHTML = `
        <div class="message-bubble">
            ${replyHTML}
            ${content}

            <div class="message-meta">
                <time>${escapeHTML(formatTime(message.createdAt))}</time>
                ${mine ? '<span class="message-status">✓</span>' : ""}
                ${message.edited ? "<small>edited</small>" : ""}
            </div>

            ${reactionHTML
                ? `<div class="message-reactions">${reactionHTML}</div>`
                : ""}
        </div>
    `;

    wrapper.addEventListener("click", event => {
        if (event.target.closest(".message-reaction")) {
            return;
        }

        if (selectedMessages.size > 0) {
            toggleMessageSelection(message.id);
            return;
        }

        openMessageActions(message);
    });

    wrapper.querySelectorAll(".message-reaction").forEach(button => {
        button.addEventListener("click", event => {
            event.stopPropagation();

            toggleReaction(
                message.id,
                button.dataset.reaction
            );
        });
    });

    chatMessageList.appendChild(wrapper);
});

if (currentMessages.length === 0) {
    show(chatEmptyState);
} else {
    hide(chatEmptyState);
}

const chatArea = $("chatMessages");

if (chatArea) {
    chatArea.scrollTop = chatArea.scrollHeight;
}

}

// ============================================================
// SEND TEXT MESSAGE
// ============================================================

async function sendTextMessage(text) {
if (!activeConversationId || !currentUser) return;

text = String(text || "").trim();

if (!text) return;

if (text.length > MAX_MESSAGE_LENGTH) {
    toast("Message is too long.");
    return;
}

if (await isBlocked(activeContact.uid)) {
    toast("You cannot message this person.");
    return;
}

const messagesRef = collection(
    db,
    "conversations",
    activeConversationId,
    "messages"
);

const messageData = {
    senderId: currentUser.uid,
    senderName:
        currentProfile.displayName ||
        currentProfile.name ||
        currentProfile.username,

    text,
    type: "text",
    createdAt: serverTimestamp(),
    deletedFor: [],
    reactions: {}
};

if (replyingTo) {
    messageData.replyTo = {
        id: replyingTo.id,
        name: replyingTo.senderName || "Message",
        text: replyingTo.text || "Attachment"
    };
}

try {
    if (editingMessageId) {
        await updateDoc(
            doc(
                db,
                "conversations",
                activeConversationId,
                "messages",
                editingMessageId
            ),
            {
                text,
                edited: true,
                editedAt: serverTimestamp()
            }
        );

        editingMessageId = null;
        toast("Message updated.");

    } else {
        await addDoc(messagesRef, messageData);

        await updateConversationLastMessage({
            text,
            type: "text",
            senderId: currentUser.uid
        });
    }

    messageInput.value = "";
    resizeMessageInput();

    cancelReply();

} catch (error) {
    console.error("Send message:", error);
    toast("Message could not be sent.");
}

}

async function updateConversationLastMessage(lastMessage) {
if (!activeConversationId) return;

await updateDoc(
    doc(db, "conversations", activeConversationId),
    {
        lastMessage,
        lastMessageAt: serverTimestamp()
    }
);

}

sendMessageButton?.addEventListener("click", () => {
sendTextMessage(messageInput.value);
});

messageInput?.addEventListener("keydown", event => {
if (
event.key === "Enter" &&
!event.shiftKey
) {
event.preventDefault();
sendTextMessage(messageInput.value);
}
});

messageInput?.addEventListener("input", resizeMessageInput);

function resizeMessageInput() {
if (!messageInput) return;

messageInput.style.height = "auto";
messageInput.style.height =
    Math.min(messageInput.scrollHeight, 120) + "px";

}

// ============================================================
// REPLY TO MESSAGE
// ============================================================

function setReply(message) {
replyingTo = message;

$("replyAuthor").textContent =
    message.senderName || "Message";

$("replyMessageText").textContent =
    message.text ||
    (message.type === "image" ? "Photo" : "Attachment");

show($("replyPreview"));

}

function cancelReply() {
replyingTo = null;
hide($("replyPreview"));
}

$("cancelReplyButton")?.addEventListener("click", cancelReply);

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
const button = event.target.closest("[data-action]");
if (!button || !selectedMessage) return;

const action = button.dataset.action;
const message = selectedMessage;

closeMessageActions();

switch (action) {
    case "reply":
        setReply(message);
        break;

    case "copy":
        await copyMessage(message);
        break;

    case "forward":
        openForwardPanel([message.id]);
        break;

    case "edit":
        editMessage(message);
        break;

    case "recall":
        await recallMessage(message);
        break;

    case "delete":
        await deleteMessageForMe(message);
        break;

    case "select":
        toggleMessageSelection(message.id);
        break;
}

});

async function copyMessage(message) {
const text = message.text || message.fileURL || "";

try {
    await navigator.clipboard.writeText(text);
    toast("Copied.");
} catch {
    toast("Could not copy this message.");
}

}

function editMessage(message) {
if (message.senderId !== currentUser.uid) {
toast("You can only edit your own messages.");
return;
}

if (message.type !== "text") {
    toast("Only text messages can be edited.");
    return;
}

editingMessageId = message.id;
messageInput.value = message.text || "";
messageInput.focus();

resizeMessageInput();
toast("Edit your message, then press send.");

}

async function recallMessage(message) {
if (message.senderId !== currentUser.uid) {
toast("You can only recall your own messages.");
return;
}

const confirmed = await askConfirmation(
    "Recall message?",
    "This will remove the message for everyone in the conversation.",
    "Recall"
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
            text: "",
            fileURL: "",
            fileName: "",
            type: "text",
            recalled: true,
            recalledAt: serverTimestamp()
        }
    );

    toast("Message recalled.");

} catch (error) {
    console.error(error);
    toast("Could not recall message.");
}

}

async function deleteMessageForMe(message) {
const confirmed = await askConfirmation(
"Delete message?",
"This message will be removed from your view.",
"Delete"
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
            deletedFor: arrayUnion(currentUser.uid)
        }
    );

    toast("Message deleted.");

} catch (error) {
    console.error(error);
    toast("Could not delete message.");
}

}

// ============================================================
// REACTIONS
// ============================================================

async function toggleReaction(messageId, reaction) {
const message = currentMessages.find(
item => item.id === messageId
);

if (!message) return;

const users = message.reactions?.[reaction] || [];

const alreadyReacted = users.includes(currentUser.uid);

const messageRef = doc(
    db,
    "conversations",
    activeConversationId,
    "messages",
    messageId
);

try {
    await updateDoc(messageRef, {
        [`reactions.${reaction}`]: alreadyReacted
            ? arrayRemove(currentUser.uid)
            : arrayUnion(currentUser.uid)
    });

} catch (error) {
    console.error(error);
    toast("Could not add reaction.");
}

}

$("reactionPicker")?.addEventListener("click", event => {
const button = event.target.closest("[data-reaction]");

if (!button || !selectedMessage) return;

toggleReaction(
    selectedMessage.id,
    button.dataset.reaction
);

closeMessageActions();

});

// ============================================================
// MESSAGE SELECTION
// ============================================================

function toggleMessageSelection(messageId) {
if (selectedMessages.has(messageId)) {
selectedMessages.delete(messageId);
} else {
selectedMessages.add(messageId);
}

$("selectedMessageCount").textContent =
    selectedMessages.size;

if (selectedMessages.size === 0) {
    hide($("selectionToolbar"));
} else {
    show($("selectionToolbar"));
}

renderMessages();

}

$("cancelSelectionButton")?.addEventListener("click", () => {
selectedMessages.clear();
hide($("selectionToolbar"));
renderMessages();
});

$("deleteSelectedButton")?.addEventListener("click", async () => {
if (!selectedMessages.size) return;

const confirmed = await askConfirmation(
    "Delete selected messages?",
    "Selected messages will be removed from your view.",
    "Delete"
);

if (!confirmed) return;

try {
    for (const id of selectedMessages) {
        await updateDoc(
            doc(
                db,
                "conversations",
                activeConversationId,
                "messages",
                id
            ),
            {
                deletedFor: arrayUnion(currentUser.uid)
            }
        );
    }

    selectedMessages.clear();
    hide($("selectionToolbar"));
    toast("Selected messages deleted.");

} catch (error) {
    console.error(error);
    toast("Could not delete all selected messages.");
}

});

$("forwardSelectedButton")?.addEventListener("click", () => {
openForwardPanel([...selectedMessages]);
});

$("selectionMoreButton")?.addEventListener("click", () => {
toast("Select messages to forward or delete.");
});

// ============================================================
// FORWARD MESSAGES
// ============================================================

function openForwardPanel(messageIds) {
forwardMessageIds = messageIds || [];

renderForwardDestinations();

$("confirmForwardButton").disabled = true;
show($("forwardOverlay"));

}

function renderForwardDestinations() {
const list = $("forwardList");
if (!list) return;

list.innerHTML = "";

conversations.forEach(conversation => {
    const uid = getOtherParticipant(conversation);
    const person = getParticipantInfo(conversation, uid);

    const row = document.createElement("button");

    row.type = "button";
    row.className = "forward-destination";

    row.innerHTML = `
        <img src="${escapeHTML(person.photo)}" alt="">
        <span>${escapeHTML(person.name)}</span>
        <input type="checkbox" aria-label="Select ${escapeHTML(person.name)}">
    `;

    row.addEventListener("click", () => {
        row.classList.toggle("selected");

        const checkbox = row.querySelector("input");
        checkbox.checked = row.classList.contains("selected");

        $("confirmForwardButton").disabled =
            !list.querySelector(".selected");
    });

    list.appendChild(row);
});

}

$("forwardSearch")?.addEventListener("input", () => {
const value = $("forwardSearch").value.toLowerCase();

document.querySelectorAll(".forward-destination").forEach(row => {
    row.hidden = !row.textContent.toLowerCase().includes(value);
});

});

$("closeForwardButton")?.addEventListener("click", () => {
hide($("forwardOverlay"));
});

$("confirmForwardButton")?.addEventListener("click", async () => {
const selectedRows = [
...document.querySelectorAll(".forward-destination.selected")
];

if (!selectedRows.length || !forwardMessageIds.length) return;

try {
    for (const row of selectedRows) {
        const index = [...row.parentElement.children].indexOf(row);
        const destination = conversations[index];

        if (!destination) continue;

        for (const messageId of forwardMessageIds) {
            const original = currentMessages.find(
                item => item.id === messageId
            );

            if (!original) continue;

            const forwarded = {
                ...original,
                senderId: currentUser.uid,
                senderName:
                    currentProfile.displayName ||
                    currentProfile.username,
                forwarded: true,
                createdAt: serverTimestamp(),
                deletedFor: [],
                reactions: {}
            };

            delete forwarded.id;

            await addDoc(
                collection(
                    db,
                    "conversations",
                    destination.id,
                    "messages"
                ),
                forwarded
            );

            await updateDoc(
                doc(db, "conversations", destination.id),
                {
                    lastMessage: {
                        text: original.text || "Forwarded attachment",
                        type: original.type || "text",
                        senderId: currentUser.uid
                    },
                    lastMessageAt: serverTimestamp()
                }
            );
        }
    }

    hide($("forwardOverlay"));
    selectedMessages.clear();
    hide($("selectionToolbar"));

    toast("Message forwarded.");

} catch (error) {
    console.error(error);
    toast("Could not forward message.");
}

});

// ============================================================
// ATTACHMENT PANEL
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

document.querySelectorAll("[data-attachment]").forEach(button => {
button.addEventListener("click", () => {
const type = button.dataset.attachment;

    hide($("attachmentOverlay"));

    if (type === "location" || type === "poll") {
        toast(`${type === "location" ? "Location sharing" : "Polls"} will be added in a later update.`);
        return;
    }

    const inputs = {
        image: $("imageFileInput"),
        video: $("videoFileInput"),
        document: $("documentFileInput"),
        audio: $("audioFileInput")
    };

    inputs[type]?.click();
});

});

// ============================================================
// FILE UPLOADS
// ============================================================

async function uploadMessageFile(file, type) {
if (!file || !activeConversationId) return;

if (type === "image" && file.size > MAX_IMAGE_SIZE) {
    toast("Images must be 15 MB or smaller.");
    return;
}

if (file.size > MAX_FILE_SIZE) {
    toast("This file is too large.");
    return;
}

const allowedTypes = {
    image: file.type.startsWith("image/"),
    video: file.type.startsWith("video/"),
    audio: file.type.startsWith("audio/"),
    document: true
};

if (!allowedTypes[type]) {
    toast("Unsupported file type.");
    return;
}

toast("Uploading attachment...", 10000);

try {
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");

    const filePath =
        `chat-media/${currentUser.uid}/${Date.now()}_${safeName}`;

    const fileRef = ref(storage, filePath);

    await uploadBytes(fileRef, file, {
        contentType: file.type || "application/octet-stream"
    });

    const fileURL = await getDownloadURL(fileRef);

    await addDoc(
        collection(
            db,
            "conversations",
            activeConversationId,
            "messages"
        ),
        {
            senderId: currentUser.uid,
            senderName:
                currentProfile.displayName ||
                currentProfile.username,

            type,
            fileURL,
            fileName: file.name,
            fileSize: file.size,
            mimeType: file.type || "",
            createdAt: serverTimestamp(),
            deletedFor: [],
            reactions: {}
        }
    );

    await updateConversationLastMessage({
        text: file.name,
        type,
        senderId: currentUser.uid
    });

    toast("Attachment sent.");

} catch (error) {
    console.error("File upload:", error);
    toast("Attachment upload failed.");
}

}

$("imageFileInput")?.addEventListener("change", event => {
uploadMessageFile(event.target.files[0], "image");
event.target.value = "";
});

$("videoFileInput")?.addEventListener("change", event => {
uploadMessageFile(event.target.files[0], "video");
event.target.value = "";
});

$("documentFileInput")?.addEventListener("change", event => {
uploadMessageFile(event.target.files[0], "document");
event.target.value = "";
});

$("audioFileInput")?.addEventListener("change", event => {
uploadMessageFile(event.target.files[0], "audio");
event.target.value = "";
});

// ============================================================
// VOICE NOTES
// ============================================================

$("recordVoiceButton")?.addEventListener("click", async () => {
if (voiceRecorder?.state === "recording") {
voiceRecorder.stop();
return;
}

try {
    const stream = await navigator.mediaDevices.getUserMedia({
        audio: true
    });

    voiceChunks = [];

    voiceRecorder = new MediaRecorder(stream);

    voiceRecorder.ondataavailable = event => {
        if (event.data.size > 0) {
            voiceChunks.push(event.data);
        }
    };

    voiceRecorder.onstop = async () => {
        clearTimeout(voiceTimer);

        stream.getTracks().forEach(track => track.stop());

        const blob = new Blob(voiceChunks, {
            type: voiceRecorder.mimeType || "audio/webm"
        });

        if (blob.size > 0) {
            const file = new File(
                [blob],
                `voice-${Date.now()}.webm`,
                { type: blob.type }
            );

            await uploadMessageFile(file, "voice");
        }

        $("recordVoiceButton").classList.remove("recording");
        toast("Voice note ready.");
    };

    voiceRecorder.start();

    voiceStartedAt = Date.now();

    $("recordVoiceButton").classList.add("recording");
    toast("Recording voice note. Tap again to finish.");

    voiceTimer = setTimeout(() => {
        if (voiceRecorder?.state === "recording") {
            voiceRecorder.stop();
            toast("Maximum voice note length reached.");
        }
    }, MAX_VOICE_DURATION * 1000);

} catch (error) {
    console.error(error);
    toast("Microphone permission is required.");
}

});

// ============================================================
// CHAT THEMES
// ============================================================

function applyChatTheme() {
if (!activeConversationId || !chatScreen) return;

const theme = localStorage.getItem(
    `iqranix-message-theme-${activeConversationId}`
) || "midnight";

chatScreen.dataset.theme = theme;

document.querySelectorAll(".theme-option").forEach(button => {
    button.classList.toggle(
        "selected",
        button.dataset.theme === theme
    );
});

}

$("changeThemeButton")?.addEventListener("click", () => {
hide($("conversationOptionsOverlay"));
show($("themeOverlay"));
applyChatTheme();
});

$("closeThemeButton")?.addEventListener("click", () => {
hide($("themeOverlay"));
});

document.querySelectorAll(".theme-option").forEach(button => {
button.addEventListener("click", () => {
const theme = button.dataset.theme;

    if (!["midnight", "sapphire", "cream", "white"].includes(theme)) {
        return;
    }

    localStorage.setItem(
        `iqranix-message-theme-${activeConversationId}`,
        theme
    );

    applyChatTheme();
});

});

// ============================================================
// CONVERSATION OPTIONS
// ============================================================

$("chatMoreButton")?.addEventListener("click", () => {
show($("conversationOptionsOverlay"));
});

$("closeConversationOptionsButton")?.addEventListener("click", () => {
hide($("conversationOptionsOverlay"));
});

$("conversationOptionsOverlay")?.addEventListener("click", event => {
if (event.target === $("conversationOptionsOverlay")) {
hide($("conversationOptionsOverlay"));
}
});

$("pinConversationButton")?.addEventListener("click", async () => {
if (!activeConversationId) return;

const pinned = isConversationPinned(activeConversation);

try {
    await updateDoc(
        doc(db, "conversations", activeConversationId),
        {
            pinnedBy: pinned
                ? arrayRemove(currentUser.uid)
                : arrayUnion(currentUser.uid)
        }
    );

    toast(pinned ? "Conversation unpinned." : "Conversation pinned.");
    hide($("conversationOptionsOverlay"));

} catch (error) {
    console.error(error);
    toast("Could not update pin.");
}

});

$("muteConversationButton")?.addEventListener("click", async () => {
if (!activeConversationId) return;

const muted = (
    activeConversation.mutedBy || []
).includes(currentUser.uid);

try {
    await updateDoc(
        doc(db, "conversations", activeConversationId),
        {
            mutedBy: muted
                ? arrayRemove(currentUser.uid)
                : arrayUnion(currentUser.uid)
        }
    );

    toast(muted ? "Notifications unmuted." : "Notifications muted.");
    hide($("conversationOptionsOverlay"));

} catch (error) {
    console.error(error);
    toast("Could not update notification settings.");
}

});

$("hideConversationButton")?.addEventListener("click", () => {
hide($("conversationOptionsOverlay"));
hideConversation();
});

$("blockContactButton")?.addEventListener("click", () => {
hide($("conversationOptionsOverlay"));
blockContact();
});

// ============================================================
// CONFIRMATION DIALOG
// ============================================================

function askConfirmation(title, message, confirmText = "Confirm") {
return new Promise(resolve => {
pendingConfirmation = resolve;

    $("confirmationTitle").textContent = title;
    $("confirmationMessage").textContent = message;
    $("confirmActionButton").textContent = confirmText;

    show($("confirmationOverlay"));
});

}

function finishConfirmation(value) {
hide($("confirmationOverlay"));

if (pendingConfirmation) {
    pendingConfirmation(value);
    pendingConfirmation = null;
}

}

$("cancelConfirmationButton")?.addEventListener("click", () => {
finishConfirmation(false);
});

$("confirmActionButton")?.addEventListener("click", () => {
finishConfirmation(true);
});

// ============================================================
// BASIC NAVIGATION BUTTONS
// ============================================================

$("newMessageButton")?.addEventListener("click", openPeopleScreen);
$("emptyInboxNewMessage")?.addEventListener("click", openPeopleScreen);

$("peopleBackButton")?.addEventListener("click", openInbox);
$("chatBackButton")?.addEventListener("click", openInbox);

$("chatContactDetails")?.addEventListener("click", () => {
if (!activeContact) return;

toast(
    activeContact.username
        ? `@${activeContact.username}`
        : "IQRANIX member"
);

});

$("notificationsButton")?.addEventListener("click", () => {
toast("Your message notifications will appear here.");
});

$("messagesMenuButton")?.addEventListener("click", () => {
toast("IQRANIX Messages");
});

$("emojiButton")?.addEventListener("click", () => {
const emojis = ["😊", "❤️", "👍", "😂", "✨", "🤲", "🌙"];

const emoji = emojis[
    Math.floor(Math.random() * emojis.length)
];

messageInput.value += emoji;
messageInput.focus();

});

// ============================================================
// CLOUDflare TURN CREDENTIALS
// ============================================================

async function getIceServers() {
if (!auth.currentUser) {
throw new Error("Please sign in again before calling.");
}

const token = await auth.currentUser.getIdToken();

const response = await fetch(TURN_WORKER_URL, {
    method: "POST",
    headers: {
        "Authorization": `Bearer ${token}`,
        "Content-Type": "application/json"
    },
    body: JSON.stringify({})
});

let data = {};

try {
    data = await response.json();
} catch {
    throw new Error("TURN service returned an invalid response.");
}

if (!response.ok) {
    console.error(
        "TURN worker response:",
        response.status,
        data
    );

    throw new Error(
        data.error ||
        `TURN service error: ${response.status}`
    );
}

if (
    !Array.isArray(data.iceServers) ||
    data.iceServers.length === 0
) {
    throw new Error("TURN credentials were not returned.");
}

return data.iceServers;

}

// ============================================================
// CALL INTERFACE
// ============================================================

function createCallInterface() {
if (callOverlay) return;

callOverlay = document.createElement("div");

callOverlay.className = "iqranix-call-overlay";

callOverlay.innerHTML = `
    <div class="iqranix-call-card">
        <button class="iqranix-call-close" aria-label="Close call screen">×</button>

        <div class="iqranix-call-avatar">
            <img src="${DEFAULT_AVATAR}" alt="">
        </div>

        <h2 class="iqranix-call-name">IQRANIX Contact</h2>
        <p class="iqranix-call-status">Connecting securely...</p>

        <div class="iqranix-call-videos">
            <video class="iqranix-remote-video" autoplay playsinline></video>
            <video class="iqranix-local-video" autoplay muted playsinline></video>
        </div>

        <div class="iqranix-call-controls">
            <button class="iqranix-call-mute">Mute</button>
            <button class="iqranix-call-camera">Camera</button>
            <button class="iqranix-call-end">End</button>
        </div>
    </div>
`;

document.body.appendChild(callOverlay);

callStatusElement =
    callOverlay.querySelector(".iqranix-call-status");

callRemoteVideo =
    callOverlay.querySelector(".iqranix-remote-video");

callLocalVideo =
    callOverlay.querySelector(".iqranix-local-video");

callEndButton =
    callOverlay.querySelector(".iqranix-call-end");

callMuteButton =
    callOverlay.querySelector(".iqranix-call-mute");

callCameraButton =
    callOverlay.querySelector(".iqranix-call-camera");

callOverlay.querySelector(".iqranix-call-name").textContent =
    activeContact?.name || "IQRANIX Contact";

callOverlay.querySelector(".iqranix-call-avatar img").src =
    activeContact?.photo || DEFAULT_AVATAR;

callEndButton.addEventListener("click", () => {
    endCall(true);
});

callMuteButton.addEventListener("click", toggleCallMute);

callCameraButton.addEventListener("click", toggleCallCamera);

callOverlay.querySelector(".iqranix-call-close")
    .addEventListener("click", () => {
        if (activeCallId) {
            endCall(true);
        } else {
            removeCallInterface();
        }
    });

callOverlay.style.display = "flex";

}

function setCallStatus(message) {
if (callStatusElement) {
callStatusElement.textContent = message;
}
}

function removeCallInterface() {
if (callOverlay) {
callOverlay.remove();
callOverlay = null;
}

callStatusElement = null;
callRemoteVideo = null;
callLocalVideo = null;
callEndButton = null;
callMuteButton = null;
callCameraButton = null;

}

// ============================================================
// CALL RINGTONES
// ============================================================

function stopRingtones() {
[incomingRingtone, outgoingRingtone].forEach(audio => {
if (!audio) return;

    audio.pause();
    audio.currentTime = 0;
});

}

function playIncomingRingtone() {
stopRingtones();

incomingRingtone = new Audio(INCOMING_RINGTONE);
incomingRingtone.loop = true;

incomingRingtone.play().catch(() => {});

}

function playOutgoingRingtone() {
stopRingtones();

outgoingRingtone = new Audio(OUTGOING_RINGTONE);
outgoingRingtone.loop = true;

outgoingRingtone.play().catch(() => {});

}

// ============================================================
// WEBRTC PEER CONNECTION
// ============================================================

function createPeerConnection(iceServers) {
peerConnection = new RTCPeerConnection({
iceServers
});

remoteStream = new MediaStream();

peerConnection.ontrack = event => {
    event.streams[0]?.getTracks().forEach(track => {
        remoteStream.addTrack(track);
    });

    if (activeCallType === "video" && callRemoteVideo) {
        callRemoteVideo.srcObject = remoteStream;
        callRemoteVideo.style.display = "block";
    } else {
        let audio = document.getElementById(
            "iqranixRemoteCallAudio"
        );

        if (!audio) {
            audio = document.createElement("audio");
            audio.id = "iqranixRemoteCallAudio";
            audio.autoplay = true;
            audio.playsInline = true;
            document.body.appendChild(audio);
        }

        audio.srcObject = remoteStream;
        audio.play().catch(() => {});
    }
};

peerConnection.onconnectionstatechange = () => {
    const state = peerConnection?.connectionState;

    if (state === "connected") {
        stopRingtones();
        setCallStatus("Connected");
    }

    if (state === "disconnected") {
        setCallStatus("Reconnecting...");
    }

    if (state === "failed") {
        setCallStatus("Connection failed");
        endCall(true);
    }
};

peerConnection.oniceconnectionstatechange = () => {
    if (peerConnection?.iceConnectionState === "failed") {
        console.error("ICE connection failed.");
    }
};

return peerConnection;

}

async function getLocalMedia(type) {
const constraints = {
audio: true,
video: type === "video"
? {
facingMode: "user"
}
: false
};

localStream = await navigator.mediaDevices.getUserMedia(
    constraints
);

if (type === "video" && callLocalVideo) {
    callLocalVideo.srcObject = localStream;
    callLocalVideo.style.display = "block";
}

return localStream;

}

// ============================================================
// START OUTGOING CALL
// ============================================================

async function startCall(type) {
if (!activeConversationId || !activeContact) {
toast("Open a conversation before calling.");
return;
}

if (callStarting || activeCallId) {
    toast("A call is already in progress.");
    return;
}

callStarting = true;

const thisGeneration = ++callGeneration;

activeCallType = type;
activeCallRole = "caller";

createCallInterface();
setCallStatus("Preparing secure connection...");

try {
    const iceServers = await getIceServers();

    if (thisGeneration !== callGeneration) return;

    const stream = await getLocalMedia(type);

    if (thisGeneration !== callGeneration) {
        stream.getTracks().forEach(track => track.stop());
        return;
    }

    createPeerConnection(iceServers);

    stream.getTracks().forEach(track => {
        peerConnection.addTrack(track, stream);
    });

    const callRef = await addDoc(
        collection(db, "calls"),
        {
            callerId: currentUser.uid,
            calleeId: activeContact.uid,
            type,
            status: "ringing",
            conversationId: activeConversationId,
            participants: [
                currentUser.uid,
                activeContact.uid
            ],
            createdAt: serverTimestamp()
        }
    );

    activeCallId = callRef.id;

    const offer = await peerConnection.createOffer();

    await peerConnection.setLocalDescription(offer);

    await updateDoc(callRef, {
        offer: {
            type: offer.type,
            sdp: offer.sdp
        }
    });

    peerConnection.onicecandidate = async event => {
        if (!event.candidate || !activeCallId) return;

        await addDoc(
            collection(
                db,
                "calls",
                activeCallId,
                "callerCandidates"
            ),
            event.candidate.toJSON()
        ).catch(console.error);
    };

    listenForCallStatus(callRef.id);
    listenForAnswer(callRef.id);

    playOutgoingRingtone();
    setCallStatus("Calling...");

} catch (error) {
    console.error("Start call:", error);

    toast(
        error.message ||
        "Could not start the call."
    );

    await cleanupCall();

} finally {
    if (thisGeneration === callGeneration) {
        callStarting = false;
    }
}

}

$("audioCallButton")?.addEventListener("click", () => {
startCall("audio");
});

$("videoCallButton")?.addEventListener("click", () => {
startCall("video");
});

// ============================================================
// CALL STATUS LISTENER
// ============================================================

function listenForCallStatus(callId) {
if (callStatusUnsubscribe) {
callStatusUnsubscribe();
}

callStatusUnsubscribe = onSnapshot(
    doc(db, "calls", callId),
    async snapshot => {
        if (!snapshot.exists()) {
            await cleanupCall();
            return;
        }

        const data = snapshot.data();

        if (data.status === "answered") {
            stopRingtones();
            setCallStatus("Connecting...");
        }

        if (
            data.status === "declined" ||
            data.status === "ended" ||
            data.status === "missed"
        ) {
            setCallStatus(
                data.status === "declined"
                    ? "Call declined"
                    : "Call ended"
            );

            await cleanupCall();
        }
    }
);

}

// ============================================================
// LISTEN FOR ANSWER AND REMOTE ICE
// ============================================================

function listenForAnswer(callId) {
const callRef = doc(db, "calls", callId);

outgoingCallUnsubscribe = onSnapshot(
    callRef,
    async snapshot => {
        if (!snapshot.exists() || !peerConnection) return;

        const data = snapshot.data();

        if (
            data.status === "answered" &&
            data.answer &&
            !peerConnection.currentRemoteDescription
        ) {
            try {
                await peerConnection.setRemoteDescription(
                    new RTCSessionDescription(data.answer)
                );

                listenForRemoteCandidates(
                    callId,
                    "calleeCandidates"
                );

            } catch (error) {
                console.error("Set remote answer:", error);
            }
        }
    }
);

}

function listenForRemoteCandidates(callId, subcollection) {
const candidateRef = collection(
db,
"calls",
callId,
subcollection
);

const unsubscribe = onSnapshot(candidateRef, snapshot => {
    snapshot.docChanges().forEach(async change => {
        if (change.type !== "added") return;
        if (!peerConnection) return;

        try {
            await peerConnection.addIceCandidate(
                new RTCIceCandidate(change.doc.data())
            );
        } catch (error) {
            console.error("Add remote ICE candidate:", error);
        }
    });
});

if (subcollection === "callerCandidates") {
    callerCandidatesUnsubscribe = unsubscribe;
} else {
    calleeCandidatesUnsubscribe = unsubscribe;
}

}

// ============================================================
// INCOMING CALL LISTENER
// ============================================================

function listenForIncomingCalls() {
if (incomingCallUnsubscribe) {
incomingCallUnsubscribe();
}

const q = query(
    collection(db, "calls"),
    where("calleeId", "==", currentUser.uid),
    where("status", "==", "ringing")
);

incomingCallUnsubscribe = onSnapshot(q, snapshot => {
    snapshot.docChanges().forEach(change => {
        if (change.type !== "added") return;

        const call = {
            id: change.doc.id,
            ...change.doc.data()
        };

        handleIncomingCall(call);
    });
}, error => {
    console.error("Incoming call listener:", error);
});

}

// ============================================================
// HANDLE INCOMING CALL
// ============================================================

async function handleIncomingCall(call) {
if (activeCallId || callStarting) {
await updateDoc(
doc(db, "calls", call.id),
{
status: "missed"
}
).catch(() => {});

    return;
}

const callerSnapshot = await getDoc(
    doc(db, "users", call.callerId)
);

const caller = callerSnapshot.exists()
    ? callerSnapshot.data()
    : {};

const callerName =
    caller.displayName ||
    caller.name ||
    caller.username ||
    "IQRANIX member";

playIncomingRingtone();

const accept = window.confirm(
    `${callerName} is calling you.\n\n` +
    `${call.type === "video" ? "Video call" : "Audio call"}\n\n` +
    "Accept this call?"
);

stopRingtones();

if (!accept) {
    await updateDoc(
        doc(db, "calls", call.id),
        {
            status: "declined",
            endedAt: serverTimestamp()
        }
    ).catch(console.error);

    return;
}

await acceptIncomingCall(call, caller);

}

// ============================================================
// ACCEPT INCOMING CALL
// ============================================================

async function acceptIncomingCall(call, caller) {
if (callStarting || activeCallId) return;

callStarting = true;

const thisGeneration = ++callGeneration;

activeCallId = call.id;
activeCallType = call.type;
activeCallRole = "callee";

activeContact = {
    uid: call.callerId,
    name:
        caller.displayName ||
        caller.name ||
        caller.username ||
        "IQRANIX member",
    username: caller.username || "",
    photo:
        caller.photoURL ||
        caller.photo ||
        DEFAULT_AVATAR
};

activeConversationId = call.conversationId || null;

createCallInterface();
setCallStatus("Joining call...");

try {
    const iceServers = await getIceServers();

    if (thisGeneration !== callGeneration) return;

    const stream = await getLocalMedia(call.type);

    if (thisGeneration !== callGeneration) {
        stream.getTracks().forEach(track => track.stop());
        return;
    }

    createPeerConnection(iceServers);

    stream.getTracks().forEach(track => {
        peerConnection.addTrack(track, stream);
    });

    peerConnection.onicecandidate = async event => {
        if (!event.candidate || !activeCallId) return;

        await addDoc(
            collection(
                db,
                "calls",
                activeCallId,
                "calleeCandidates"
            ),
            event.candidate.toJSON()
        ).catch(console.error);
    };

    const callRef = doc(db, "calls", call.id);
    const snapshot = await getDoc(callRef);

    if (!snapshot.exists()) {
        throw new Error("This call is no longer available.");
    }

    const data = snapshot.data();

    await peerConnection.setRemoteDescription(
        new RTCSessionDescription(data.offer)
    );

    const answer = await peerConnection.createAnswer();

    await peerConnection.setLocalDescription(answer);

    await updateDoc(callRef, {
        answer: {
            type: answer.type,
            sdp: answer.sdp
        },
        status: "answered",
        answeredAt: serverTimestamp()
    });

    listenForRemoteCandidates(
        call.id,
        "callerCandidates"
    );

    listenForCallStatus(call.id);

    setCallStatus("Connecting...");

} catch (error) {
    console.error("Accept call:", error);

    toast(
        error.message ||
        "Could not answer the call."
    );

    await updateDoc(
        doc(db, "calls", call.id),
        {
            status: "ended",
            endedAt: serverTimestamp()
        }
    ).catch(() => {});

    await cleanupCall();

} finally {
    if (thisGeneration === callGeneration) {
        callStarting = false;
    }
}

}

// ============================================================
// CALL CONTROLS
// ============================================================

function toggleCallMute() {
if (!localStream) return;

const audioTracks = localStream.getAudioTracks();

if (!audioTracks.length) return;

const currentlyEnabled = audioTracks[0].enabled;

audioTracks.forEach(track => {
    track.enabled = !currentlyEnabled;
});

callMuteButton.textContent =
    currentlyEnabled ? "Unmute" : "Mute";

}

function toggleCallCamera() {
if (!localStream) return;

const videoTracks = localStream.getVideoTracks();

if (!videoTracks.length) {
    toast("Camera is not available in this audio call.");
    return;
}

const currentlyEnabled = videoTracks[0].enabled;

videoTracks.forEach(track => {
    track.enabled = !currentlyEnabled;
});

callCameraButton.textContent =
    currentlyEnabled ? "Camera on" : "Camera off";

}

// ============================================================
// END CALL
// ============================================================

async function endCall(updateServer = true) {
const callId = activeCallId;

if (updateServer && callId) {
    await updateDoc(
        doc(db, "calls", callId),
        {
            status: "ended",
            endedAt: serverTimestamp()
        }
    ).catch(error => {
        console.error("End call update:", error);
    });
}

await cleanupCall();

}

// ============================================================
// CLEANUP CALL
// ============================================================

async function cleanupCall() {
callGeneration++;

callStarting = false;

stopRingtones();

if (callerCandidatesUnsubscribe) {
    callerCandidatesUnsubscribe();
    callerCandidatesUnsubscribe = null;
}

if (calleeCandidatesUnsubscribe) {
    calleeCandidatesUnsubscribe();
    calleeCandidatesUnsubscribe = null;
}

if (callStatusUnsubscribe) {
    callStatusUnsubscribe();
    callStatusUnsubscribe = null;
}

if (outgoingCallUnsubscribe) {
    outgoingCallUnsubscribe();
    outgoingCallUnsubscribe = null;
}

if (localStream) {
    localStream.getTracks().forEach(track => {
        track.stop();
    });

    localStream = null;
}

if (remoteStream) {
    remoteStream.getTracks().forEach(track => {
        track.stop();
    });

    remoteStream = null;
}

if (peerConnection) {
    peerConnection.ontrack = null;
    peerConnection.onicecandidate = null;
    peerConnection.close();
    peerConnection = null;
}

const remoteAudio = $("iqranixRemoteCallAudio");

if (remoteAudio) {
    remoteAudio.pause();
    remoteAudio.srcObject = null;
    remoteAudio.remove();
}

activeCallId = null;
activeCallType = null;
activeCallRole = null;

removeCallInterface();

}

// ============================================================
// PAGE VISIBILITY / CLEANUP
// ============================================================

document.addEventListener("visibilitychange", () => {
if (!document.hidden && activeConversationId) {
updateDoc(
doc(db, "conversations", activeConversationId),
{
["lastReadAt.${currentUser.uid}"]:
serverTimestamp()
}
).catch(() => {});
}
});

window.addEventListener("beforeunload", () => {
closeConversationListeners();

if (conversationUnsubscribe) {
    conversationUnsubscribe();
}

if (incomingCallUnsubscribe) {
    incomingCallUnsubscribe();
}

stopRingtones();

});

// ============================================================
// INITIAL STATE
// ============================================================

hide(peopleScreen);
hide(chatScreen);

console.log("IQRANIX Messages initialized.");
