// ============================================================
// IQRANIX MESSAGES
// Complete messaging and calling system
// Firebase JS SDK 12.17.1
//
// Features:
// - Firebase authentication
// - Real-time conversations
// - Text messages
// - Image sharing
// - Voice notes
// - People search
// - Blocked users
// - Conversation themes
// - Audio and video calls
// - Firebase WebRTC signaling
// - Cloudflare TURN credentials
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
    serverTimestamp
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
const MAX_MESSAGE_LENGTH = 2000;
const MAX_VOICE_DURATION = 120;

const INCOMING_RINGTONE =
    "./iqranix-incoming-islamic.wav";

const OUTGOING_RINGTONE =
    "./iqranix-outgoing-islamic-ringback-v2.wav";

const DEFAULT_AVATAR =
    "https://placehold.co/100x100?text=IQ";


// ============================================================
// DOM
// ============================================================

const $ = id => document.getElementById(id);

const inboxView = $("inboxView");
const chatView = $("chatView");

const openMessagesMenu = $("openMessagesMenu");
const newMessageButton = $("newMessageButton");
const emptyNewMessageButton = $("emptyNewMessageButton");

const conversationSearch = $("conversationSearch");
const conversationList = $("conversationList");
const inboxEmpty = $("inboxEmpty");

const chatBackButton = $("chatBackButton");
const chatAvatar = $("chatAvatar");
const chatName = $("chatName");
const chatUsername = $("chatUsername");

const audioCallButton = $("audioCallButton");
const videoCallButton = $("videoCallButton");
const conversationThemeButton = $("conversationThemeButton");

const messageList = $("messageList");
const messageForm = $("messageForm");
const messageInput = $("messageInput");

const imageInput = $("imageInput");
const attachImageButton = $("attachImageButton");

const voiceNoteButton = $("voiceNoteButton");
const recordingNotice = $("recordingNotice");
const recordingTimer = $("recordingTimer");
const cancelRecordingButton = $("cancelRecordingButton");

const messagesMenuOverlay = $("messagesMenuOverlay");
const messagesDrawer = $("messagesDrawer");
const closeMessagesMenu = $("closeMessagesMenu");

const drawerPeopleButton = $("drawerPeopleButton");
const blockedUsersButton = $("blockedUsersButton");
const messagesHelpButton = $("messagesHelpButton");

const newMessageView = $("newMessageView");
const closeNewMessage = $("closeNewMessage");
const peopleSearchInput = $("peopleSearchInput");
const peopleResults = $("peopleResults");

const blockedUsersScreen = $("blockedUsersScreen");
const closeBlockedUsers = $("closeBlockedUsers");
const blockedUsersList = $("blockedUsersList");

const callPreparingScreen = $("callPreparingScreen");
const preparingCallAvatar = $("preparingCallAvatar");
const preparingCallName = $("preparingCallName");
const preparingCallStatus = $("preparingCallStatus");
const cancelPreparingCallButton = $("cancelPreparingCallButton");

const incomingCallScreen = $("incomingCallScreen");
const incomingCallerAvatar = $("incomingCallerAvatar");
const incomingCallerName = $("incomingCallerName");
const incomingCallType = $("incomingCallType");
const declineCallButton = $("declineCallButton");
const acceptCallButton = $("acceptCallButton");

const activeCallScreen = $("activeCallScreen");
const remoteVideo = $("remoteVideo");
const localVideo = $("localVideo");
const remoteAudio = $("remoteAudio");

const activeCallAvatar = $("activeCallAvatar");
const activeCallName = $("activeCallName");
const activeCallStatus = $("activeCallStatus");

const muteCallButton = $("muteCallButton");
const speakerCallButton = $("speakerCallButton");
const endCallButton = $("endCallButton");

const themeModal = $("themeModal");
const closeThemeModal = $("closeThemeModal");

const messagesHelpModal = $("messagesHelpModal");
const closeMessagesHelp = $("closeMessagesHelp");

const messagesToast = $("messagesToast");


// ============================================================
// APPLICATION STATE
// ============================================================

let currentUser = null;
let currentProfile = null;

let currentConversationId = null;
let currentContact = null;

let conversationsUnsubscribe = null;
let messagesUnsubscribe = null;
let incomingCallsUnsubscribe = null;
let activeCallUnsubscribe = null;

let currentMessages = [];

let blockedUserIds = new Set();
let hiddenConversationIds = new Set();

let recorder = null;
let recordingStream = null;
let recordingChunks = [];
let recordingInterval = null;
let recordingStartedAt = 0;

let currentCallId = null;
let currentCallType = null;
let currentCallPeer = null;

let peerConnection = null;
let localStream = null;

let callerCandidatesUnsubscribe = null;
let calleeCandidatesUnsubscribe = null;

let callGeneration = 0;
let callStarting = false;
let callConnected = false;

let isMuted = false;
let isSpeakerEnabled = false;

let incomingCallData = null;

let outgoingAudio = null;
let incomingAudio = null;

let toastTimeout = null;


// ============================================================
// UTILITIES
// ============================================================

function showToast(message) {
    if (!messagesToast) return;

    messagesToast.textContent = message;
    messagesToast.classList.add("show");

    clearTimeout(toastTimeout);

    toastTimeout = setTimeout(() => {
        messagesToast.classList.remove("show");
    }, 2800);
}


function getDisplayName(user) {
    return (
        user?.displayName ||
        user?.name ||
        user?.username ||
        "IQRANIX Member"
    );
}


function getUsername(user) {
    return user?.username
        ? "@" + user.username
        : "@member";
}


function getAvatar(user) {
    return (
        user?.avatar ||
        user?.photoURL ||
        user?.photoUrl ||
        DEFAULT_AVATAR
    );
}


function conversationIdFor(uid1, uid2) {
    return [uid1, uid2].sort().join("_");
}


function escapeText(value) {
    return String(value ?? "");
}


function formatTime(timestamp) {
    if (!timestamp) return "";

    const date = timestamp.toDate
        ? timestamp.toDate()
        : new Date(timestamp);

    if (Number.isNaN(date.getTime())) return "";

    const now = new Date();

    const sameDay =
        date.toDateString() === now.toDateString();

    if (sameDay) {
        return date.toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit"
        });
    }

    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);

    if (date.toDateString() === yesterday.toDateString()) {
        return "Yesterday";
    }

    return date.toLocaleDateString([], {
        day: "numeric",
        month: "short"
    });
}


function formatMessageDate(timestamp) {
    if (!timestamp) return "";

    const date = timestamp.toDate
        ? timestamp.toDate()
        : new Date(timestamp);

    if (Number.isNaN(date.getTime())) return "";

    return date.toLocaleDateString([], {
        day: "numeric",
        month: "long",
        year: "numeric"
    });
}


function formatDuration(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;

    return (
        String(mins).padStart(2, "0") +
        ":" +
        String(secs).padStart(2, "0")
    );
}


function setScreen(screen) {
    inboxView.hidden = screen !== "inbox";
    chatView.hidden = screen !== "chat";

    newMessageView.hidden = screen !== "people";
    blockedUsersScreen.hidden = screen !== "blocked";

    if (screen === "chat") {
        chatView.style.display = "flex";
    }
}


function stopListener(listener) {
    if (typeof listener === "function") {
        listener();
    }

    return null;
}


function isBlocked(uid) {
    return blockedUserIds.has(uid);
}


function getConversationOtherUser(conversation) {
    const participants = conversation.participants || [];

    return participants.find(uid => uid !== currentUser.uid);
}


function getParticipantValue(data, field, uid) {
    return data?.[field]?.[uid] || "";
}


function getLastMessageText(message) {
    if (!message) return "";

    if (message.type === "image") {
        return "Photo";
    }

    if (message.type === "voice") {
        return "Voice message";
    }

    return message.text || "";
}


function makeImage(src, alt = "") {
    const image = document.createElement("img");

    image.src = src || DEFAULT_AVATAR;
    image.alt = alt;
    image.loading = "lazy";

    image.onerror = () => {
        image.src = DEFAULT_AVATAR;
    };

    return image;
}


// ============================================================
// AUDIO
// ============================================================

function playRing(path, loop = true) {
    stopRing();

    try {
        const audio = new Audio(path);

        audio.loop = loop;
        audio.volume = 0.65;

        audio.play().catch(() => {});

        if (path === INCOMING_RINGTONE) {
            incomingAudio = audio;
        } else {
            outgoingAudio = audio;
        }
    } catch (error) {
        console.warn("Ringtone unavailable:", error);
    }
}


function stopRing() {
    [incomingAudio, outgoingAudio].forEach(audio => {
        if (!audio) return;

        audio.pause();
        audio.currentTime = 0;
    });

    incomingAudio = null;
    outgoingAudio = null;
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
        const profileRef = doc(db, "users", user.uid);
        const profileSnapshot = await getDoc(profileRef);

        if (!profileSnapshot.exists()) {
            showToast("Your profile could not be loaded.");
            return;
        }

        currentProfile = profileSnapshot.data();

        if (!currentProfile.username) {
            window.location.replace("create-username.html");
            return;
        }

        await loadBlockedUsers();
        await loadHiddenConversations();

        startConversationListener();
        startIncomingCallListener();

    } catch (error) {
        console.error("Authentication setup error:", error);
        showToast("Unable to load your messages.");
    }
});


// ============================================================
// BLOCKED USERS
// ============================================================

async function loadBlockedUsers() {
    if (!currentUser) return;

    try {
        const blockedRef = collection(
            db,
            "blocks",
            currentUser.uid,
            "users"
        );

        const snapshot = await getDocs(blockedRef);

        blockedUserIds.clear();

        snapshot.forEach(item => {
            blockedUserIds.add(item.id);
        });

    } catch (error) {
        console.error("Blocked users error:", error);
    }
}


async function blockUser(uid) {
    if (!uid || uid === currentUser.uid) return;

    const confirmed = confirm(
        "Block this person? They will no longer be able to communicate with you."
    );

    if (!confirmed) return;

    try {
        await setDoc(
            doc(db, "blocks", currentUser.uid, "users", uid),
            {
                blockedAt: serverTimestamp()
            }
        );

        blockedUserIds.add(uid);

        if (currentContact?.uid === uid) {
            closeChat();
        }

        await loadBlockedUsers();

        showToast("User blocked.");

    } catch (error) {
        console.error("Block error:", error);
        showToast("Could not block this user.");
    }
}


async function unblockUser(uid) {
    try {
        await deleteDoc(
            doc(db, "blocks", currentUser.uid, "users", uid)
        );

        blockedUserIds.delete(uid);

        renderBlockedUsers();

        showToast("User unblocked.");

    } catch (error) {
        console.error("Unblock error:", error);
        showToast("Could not unblock this user.");
    }
}


async function openBlockedUsers() {
    closeDrawer();

    blockedUsersScreen.hidden = false;
    inboxView.hidden = true;
    chatView.hidden = true;
    newMessageView.hidden = true;

    await loadBlockedUsers();
    renderBlockedUsers();
}


async function renderBlockedUsers() {
    blockedUsersList.replaceChildren();

    if (!blockedUserIds.size) {
        const empty = document.createElement("p");
        empty.textContent = "You have not blocked anyone.";
        empty.style.cssText =
            "text-align:center;color:#8994a3;font-size:12px;padding:35px 10px;";

        blockedUsersList.appendChild(empty);
        return;
    }

    for (const uid of blockedUserIds) {
        try {
            const userSnapshot = await getDoc(
                doc(db, "users", uid)
            );

            const data = userSnapshot.exists()
                ? userSnapshot.data()
                : {};

            const row = document.createElement("div");
            row.className = "blocked-user-item";

            row.appendChild(makeImage(getAvatar(data)));

            const info = document.createElement("div");
            info.className = "blocked-user-info";

            const name = document.createElement("strong");
            name.textContent = getDisplayName(data);

            const username = document.createElement("small");
            username.textContent = getUsername(data);

            info.append(name, username);

            const button = document.createElement("button");
            button.className = "people-result-action";
            button.type = "button";
            button.textContent = "Unblock";

            button.addEventListener("click", () => {
                unblockUser(uid);
            });

            row.append(info, button);
            blockedUsersList.appendChild(row);

        } catch (error) {
            console.error("Blocked profile error:", error);
        }
    }
}


// ============================================================
// HIDDEN CONVERSATIONS
// ============================================================

async function loadHiddenConversations() {
    try {
        const hiddenRef = collection(
            db,
            "users",
            currentUser.uid,
            "hiddenConversations"
        );

        const snapshot = await getDocs(hiddenRef);

        hiddenConversationIds.clear();

        snapshot.forEach(item => {
            hiddenConversationIds.add(item.id);
        });

    } catch (error) {
        console.error("Hidden conversations error:", error);
    }
}


async function hideConversation(conversationId) {
    try {
        await setDoc(
            doc(
                db,
                "users",
                currentUser.uid,
                "hiddenConversations",
                conversationId
            ),
            {
                hiddenAt: serverTimestamp()
            }
        );

        hiddenConversationIds.add(conversationId);

        if (currentConversationId === conversationId) {
            closeChat();
        }

        showToast("Conversation hidden.");

    } catch (error) {
        console.error("Hide conversation error:", error);
        showToast("Could not hide conversation.");
    }
}


// ============================================================
// CONVERSATION LISTENER
// ============================================================

function startConversationListener() {
    conversationsUnsubscribe = stopListener(
        conversationsUnsubscribe
    );

    const conversationsRef = collection(db, "conversations");

    const conversationsQuery = query(
        conversationsRef,
        where("participants", "array-contains", currentUser.uid)
    );

    conversationsUnsubscribe = onSnapshot(
        conversationsQuery,
        snapshot => {
            const conversations = [];

            snapshot.forEach(item => {
                const data = item.data();

                if (hiddenConversationIds.has(item.id)) return;

                const otherUid = getConversationOtherUser(data);

                if (!otherUid) return;
                if (isBlocked(otherUid)) return;

                conversations.push({
                    id: item.id,
                    ...data,
                    otherUid
                });
            });

            conversations.sort((a, b) => {
                const aTime = a.lastMessageAt?.toMillis?.() || 0;
                const bTime = b.lastMessageAt?.toMillis?.() || 0;

                return bTime - aTime;
            });

            renderConversations(conversations);
        },
        error => {
            console.error("Conversation listener error:", error);
            showToast("Unable to load conversations.");
        }
    );
}


// ============================================================
// RENDER CONVERSATIONS
// ============================================================

function renderConversations(conversations) {
    conversationList.replaceChildren();

    const searchTerm =
        (conversationSearch.value || "").trim().toLowerCase();

    const filtered = conversations.filter(conversation => {
        const name = getParticipantValue(
            conversation,
            "participantNames",
            conversation.otherUid
        ).toLowerCase();

        const username = getParticipantValue(
            conversation,
            "participantUsernames",
            conversation.otherUid
        ).toLowerCase();

        return (
            name.includes(searchTerm) ||
            username.includes(searchTerm)
        );
    });

    inboxEmpty.hidden = filtered.length > 0;

    filtered.forEach(conversation => {
        const uid = conversation.otherUid;

        const name =
            getParticipantValue(
                conversation,
                "participantNames",
                uid
            ) || "IQRANIX Member";

        const username =
            getParticipantValue(
                conversation,
                "participantUsernames",
                uid
            );

        const photo =
            getParticipantValue(
                conversation,
                "participantPhotos",
                uid
            ) || DEFAULT_AVATAR;

        const item = document.createElement("button");
        item.type = "button";
        item.className = "conversation-item";

        const avatarWrap = document.createElement("div");
        avatarWrap.className = "conversation-avatar-wrap";

        const avatar = makeImage(photo, name);
        avatar.className = "conversation-avatar";

        avatarWrap.appendChild(avatar);

        const details = document.createElement("div");
        details.className = "conversation-details";

        const nameRow = document.createElement("div");
        nameRow.className = "conversation-name-row";

        const nameElement = document.createElement("h3");
        nameElement.className = "conversation-name";
        nameElement.textContent = name;

        const time = document.createElement("span");
        time.className = "conversation-time";
        time.textContent = formatTime(conversation.lastMessageAt);

        nameRow.append(nameElement, time);

        const previewRow = document.createElement("div");
        previewRow.className = "conversation-preview-row";

        const preview = document.createElement("p");
        preview.className = "conversation-preview";

        const lastMessage = conversation.lastMessage || {};

        preview.textContent = getLastMessageText(lastMessage);

        if (!lastMessage.text && !lastMessage.type) {
            preview.textContent = username
                ? "Start a conversation"
                : "Open conversation";
        }

        previewRow.appendChild(preview);

        const unread = Number(
            conversation.unreadCounts?.[currentUser.uid] || 0
        );

        if (unread > 0) {
            item.classList.add("unread");

            const unreadBadge = document.createElement("span");
            unreadBadge.className = "conversation-unread";
            unreadBadge.textContent = unread > 99 ? "99+" : unread;

            previewRow.appendChild(unreadBadge);
        }

        details.append(nameRow, previewRow);
        item.append(avatarWrap, details);

        item.addEventListener("click", () => {
            openConversation(conversation);
        });

        item.addEventListener("contextmenu", event => {
            event.preventDefault();

            const choice = prompt(
                "Conversation options:\n1. Hide conversation\n2. Block user\n\nEnter 1 or 2"
            );

            if (choice === "1") {
                hideConversation(conversation.id);
            }

            if (choice === "2") {
                blockUser(uid);
            }
        });

        conversationList.appendChild(item);
    });
}


// ============================================================
// OPEN OR CREATE CONVERSATION
// ============================================================

async function openConversation(conversation) {
    if (!conversation?.otherUid) return;

    if (isBlocked(conversation.otherUid)) {
        showToast("This user is blocked.");
        return;
    }

    const uid = conversation.otherUid;

    const contact = {
        uid,
        name:
            getParticipantValue(
                conversation,
                "participantNames",
                uid
            ) || "IQRANIX Member",

        username:
            getParticipantValue(
                conversation,
                "participantUsernames",
                uid
            ),

        avatar:
            getParticipantValue(
                conversation,
                "participantPhotos",
                uid
            ) || DEFAULT_AVATAR
    };

    await openChat(
        conversation.id,
        contact
    );
}


async function createConversationWithUser(uid, userData) {
    if (!uid || uid === currentUser.uid) return;

    if (isBlocked(uid)) {
        showToast("You have blocked this user.");
        return;
    }

    try {
        const conversationId = conversationIdFor(
            currentUser.uid,
            uid
        );

        const conversationRef = doc(
            db,
            "conversations",
            conversationId
        );

        const existing = await getDoc(conversationRef);

        if (!existing.exists()) {
            const participants = [
                currentUser.uid,
                uid
            ].sort();

            const participantNames = {
                [currentUser.uid]: getDisplayName(currentProfile),
                [uid]: getDisplayName(userData)
            };

            const participantUsernames = {
                [currentUser.uid]: currentProfile.username || "",
                [uid]: userData.username || ""
            };

            const participantPhotos = {
                [currentUser.uid]: getAvatar(currentProfile),
                [uid]: getAvatar(userData)
            };

            await setDoc(conversationRef, {
                participants,
                participantNames,
                participantUsernames,
                participantPhotos,
                lastMessage: null,
                lastMessageAt: serverTimestamp()
            });
        }

        hiddenConversationIds.delete(conversationId);

        const contact = {
            uid,
            name: getDisplayName(userData),
            username: userData.username || "",
            avatar: getAvatar(userData)
        };

        closeNewMessageScreen();

        await openChat(conversationId, contact);

    } catch (error) {
        console.error("Create conversation error:", error);
        showToast("Could not start conversation.");
    }
}


// ============================================================
// OPEN CHAT
// ============================================================

async function openChat(conversationId, contact) {
    currentConversationId = conversationId;
    currentContact = contact;

    inboxView.hidden = true;
    newMessageView.hidden = true;
    blockedUsersScreen.hidden = true;

    chatView.hidden = false;
    chatView.style.display = "flex";

    chatName.textContent = contact.name;
    chatUsername.textContent = contact.username
        ? "@" + contact.username
        : "@member";

    chatAvatar.src = contact.avatar || DEFAULT_AVATAR;
    chatAvatar.onerror = () => {
        chatAvatar.src = DEFAULT_AVATAR;
    };

    messageList.replaceChildren();

    const theme = getConversationTheme(conversationId);
    applyConversationTheme(theme);

    messagesUnsubscribe = stopListener(messagesUnsubscribe);

    const messagesRef = collection(
        db,
        "conversations",
        conversationId,
        "messages"
    );

    const messagesQuery = query(
        messagesRef,
        orderBy("createdAt", "asc"),
        limit(200)
    );

    messagesUnsubscribe = onSnapshot(
        messagesQuery,
        async snapshot => {
            if (currentConversationId !== conversationId) return;

            currentMessages = snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }));

            renderMessages(currentMessages);

            markConversationRead(conversationId);
        },
        error => {
            console.error("Message listener error:", error);
            showToast("Unable to load messages.");
        }
    );

    markConversationRead(conversationId);

    messageInput.focus();
}


function closeChat() {
    messagesUnsubscribe = stopListener(messagesUnsubscribe);

    currentConversationId = null;
    currentContact = null;
    currentMessages = [];

    messageList.replaceChildren();

    chatView.hidden = true;
    chatView.style.display = "none";

    inboxView.hidden = false;
}


// ============================================================
// MARK CONVERSATION READ
// ============================================================

async function markConversationRead(conversationId) {
    try {
        const stateRef = doc(
            db,
            "users",
            currentUser.uid,
            "conversationStates",
            conversationId
        );

        await setDoc(stateRef, {
            lastReadAt: serverTimestamp()
        }, {
            merge: true
        });

    } catch (error) {
        console.warn("Could not mark conversation read:", error);
    }
}


// ============================================================
// RENDER MESSAGES
// ============================================================

function renderMessages(messages) {
    messageList.replaceChildren();

    let previousDate = "";

    messages.forEach(message => {
        const messageDate = formatMessageDate(message.createdAt);

        if (messageDate && messageDate !== previousDate) {
            const divider = document.createElement("div");
            divider.className = "message-date-divider";

            const label = document.createElement("span");
            label.textContent = messageDate;

            divider.appendChild(label);
            messageList.appendChild(divider);

            previousDate = messageDate;
        }

        const sent = message.senderId === currentUser.uid;

        const row = document.createElement("div");
        row.className = "message-row " +
            (sent ? "sent" : "received");

        const bubble = document.createElement("div");
        bubble.className = "message-bubble";

        if (message.type === "image" && message.mediaUrl) {
            const image = document.createElement("img");

            image.src = message.mediaUrl;
            image.alt = "Shared image";
            image.className = "message-image";
            image.loading = "lazy";

            image.addEventListener("click", () => {
                window.open(message.mediaUrl, "_blank", "noopener");
            });

            bubble.appendChild(image);

        } else if (message.type === "voice" && message.mediaUrl) {
            const audio = document.createElement("audio");

            audio.controls = true;
            audio.preload = "metadata";
            audio.src = message.mediaUrl;
            audio.className = "message-audio";

            bubble.appendChild(audio);

        } else {
            const text = document.createElement("p");

            text.className = "message-text";
            text.textContent = message.text || "";

            bubble.appendChild(text);
        }

        const meta = document.createElement("div");
        meta.className = "message-meta";

        const time = document.createElement("span");
        time.textContent = formatTime(message.createdAt);

        meta.appendChild(time);

        if (sent) {
            const ticks = document.createElement("span");
            ticks.textContent = "✓";
            meta.appendChild(ticks);
        }

        bubble.appendChild(meta);
        row.appendChild(bubble);

        messageList.appendChild(row);
    });

    requestAnimationFrame(() => {
        const area = $("chatMessageArea");

        if (area) {
            area.scrollTop = area.scrollHeight;
        }
    });
}


// ============================================================
// SEND TEXT MESSAGE
// ============================================================

messageForm.addEventListener("submit", async event => {
    event.preventDefault();

    const text = messageInput.value.trim();

    if (!text) return;

    if (text.length > MAX_MESSAGE_LENGTH) {
        showToast("Message is too long.");
        return;
    }

    if (!currentConversationId || !currentContact) return;

    if (isBlocked(currentContact.uid)) {
        showToast("This user is blocked.");
        return;
    }

    messageInput.value = "";

    try {
        await sendMessage({
            type: "text",
            text
        });

    } catch (error) {
        console.error("Send message error:", error);

        messageInput.value = text;
        showToast("Message could not be sent.");
    }
});


async function sendMessage(payload) {
    if (!currentConversationId || !currentContact) {
        throw new Error("No active conversation.");
    }

    const conversationId = currentConversationId;
    const contact = currentContact;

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

    const messageData = {
        senderId: currentUser.uid,
        receiverId: contact.uid,
        type: payload.type,
        text: payload.text || "",
        mediaUrl: payload.mediaUrl || "",
        storagePath: payload.storagePath || "",
        createdAt: serverTimestamp()
    };

    await addDoc(messagesRef, messageData);

    await updateDoc(conversationRef, {
        lastMessage: {
            senderId: currentUser.uid,
            text: payload.text || "",
            type: payload.type,
            createdAt: serverTimestamp()
        },
        lastMessageAt: serverTimestamp()
    });
}


// ============================================================
// IMAGE SHARING
// ============================================================

attachImageButton.addEventListener("click", () => {
    imageInput.click();
});


imageInput.addEventListener("change", async () => {
    const file = imageInput.files?.[0];

    if (!file) return;

    if (!file.type.startsWith("image/")) {
        showToast("Please choose an image.");
        imageInput.value = "";
        return;
    }

    if (file.size > MAX_IMAGE_SIZE) {
        showToast("Image must be smaller than 15 MB.");
        imageInput.value = "";
        return;
    }

    if (!currentConversationId || !currentContact) {
        imageInput.value = "";
        return;
    }

    try {
        showToast("Uploading image...");

        const fileId = crypto.randomUUID();

        const storagePath =
            `chat-media/${currentUser.uid}/${fileId}`;

        const imageRef = ref(storage, storagePath);

        await uploadBytes(imageRef, file, {
            contentType: file.type
        });

        const mediaUrl = await getDownloadURL(imageRef);

        await sendMessage({
            type: "image",
            mediaUrl,
            storagePath
        });

        showToast("Image sent.");

    } catch (error) {
        console.error("Image upload error:", error);

        showToast(
            "Image upload failed. Check Firebase Storage permissions."
        );

    } finally {
        imageInput.value = "";
    }
});


// ============================================================
// VOICE NOTES
// ============================================================

voiceNoteButton.addEventListener("click", async () => {
    if (recorder && recorder.state === "recording") {
        stopRecording();
        return;
    }

    await startRecording();
});


async function startRecording() {
    if (!currentConversationId || !currentContact) {
        showToast("Open a conversation first.");
        return;
    }

    if (!navigator.mediaDevices?.getUserMedia ||
        !window.MediaRecorder) {
        showToast("Voice recording is not supported here.");
        return;
    }

    try {
        recordingStream = await navigator.mediaDevices.getUserMedia({
            audio: true
        });

        recordingChunks = [];

        const options = {};

        if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) {
            options.mimeType = "audio/webm;codecs=opus";
        }

        recorder = new MediaRecorder(recordingStream, options);

        recorder.ondataavailable = event => {
            if (event.data?.size) {
                recordingChunks.push(event.data);
            }
        };

        recorder.onstop = async () => {
            const blob = new Blob(recordingChunks, {
                type: recorder.mimeType || "audio/webm"
            });

            await uploadVoiceNote(blob);
            releaseRecordingStream();
        };

        recorder.start();

        recordingStartedAt = Date.now();

        recordingNotice.hidden = false;
        voiceNoteButton.classList.add("recording");

        recordingTimer.textContent = "00:00";

        recordingInterval = setInterval(() => {
            const seconds = Math.floor(
                (Date.now() - recordingStartedAt) / 1000
            );

            recordingTimer.textContent = formatDuration(seconds);

            if (seconds >= MAX_VOICE_DURATION) {
                stopRecording();
            }
        }, 500);

        showToast("Recording started.");

    } catch (error) {
        console.error("Microphone error:", error);
        showToast("Microphone permission is required.");
        releaseRecordingStream();
    }
}


function stopRecording() {
    clearInterval(recordingInterval);

    if (recorder && recorder.state !== "inactive") {
        recorder.stop();
    }

    recordingNotice.hidden = true;
    voiceNoteButton.classList.remove("recording");
}


function cancelRecording() {
    clearInterval(recordingInterval);

    if (recorder && recorder.state !== "inactive") {
        recorder.onstop = null;
        recorder.stop();
    }

    recordingChunks = [];

    recordingNotice.hidden = true;
    voiceNoteButton.classList.remove("recording");

    releaseRecordingStream();

    showToast("Recording cancelled.");
}


function releaseRecordingStream() {
    if (recordingStream) {
        recordingStream.getTracks().forEach(track => track.stop());
    }

    recordingStream = null;
    recorder = null;
}


cancelRecordingButton.addEventListener("click", cancelRecording);


async function uploadVoiceNote(blob) {
    if (!blob.size || !currentConversationId || !currentContact) {
        return;
    }

    try {
        showToast("Sending voice note...");

        const fileId = crypto.randomUUID();

        const storagePath =
            `voice-notes/${currentUser.uid}/${fileId}.webm`;

        const audioRef = ref(storage, storagePath);

        await uploadBytes(audioRef, blob, {
            contentType: blob.type || "audio/webm"
        });

        const mediaUrl = await getDownloadURL(audioRef);

        await sendMessage({
            type: "voice",
            mediaUrl,
            storagePath
        });

        showToast("Voice note sent.");

    } catch (error) {
        console.error("Voice note upload error:", error);

        showToast(
            "Voice note upload failed. Check Firebase Storage permissions."
        );
    }
}


// ============================================================
// PEOPLE SEARCH
// ============================================================

function openNewMessageScreen() {
    closeDrawer();

    inboxView.hidden = true;
    chatView.hidden = true;
    blockedUsersScreen.hidden = true;

    newMessageView.hidden = false;

    peopleSearchInput.value = "";
    peopleResults.replaceChildren();

    peopleSearchInput.focus();
}


function closeNewMessageScreen() {
    newMessageView.hidden = true;
    inboxView.hidden = false;
}


async function searchPeople(term) {
    peopleResults.replaceChildren();

    const searchTerm = term.trim().toLowerCase();

    if (searchTerm.length < 2) {
        return;
    }

    try {
        const usersQuery = query(
            collection(db, "users"),
            limit(100)
        );

        const snapshot = await getDocs(usersQuery);

        const matches = [];

        snapshot.forEach(item => {
            if (item.id === currentUser.uid) return;

            const data = item.data();

            const name = getDisplayName(data).toLowerCase();
            const username = (data.username || "").toLowerCase();

            if (
                name.includes(searchTerm) ||
                username.includes(searchTerm)
            ) {
                matches.push({
                    uid: item.id,
                    ...data
                });
            }
        });

        matches.sort((a, b) => {
            const aMatch = (a.username || "").toLowerCase()
                .startsWith(searchTerm);

            const bMatch = (b.username || "").toLowerCase()
                .startsWith(searchTerm);

            return Number(bMatch) - Number(aMatch);
        });

        if (!matches.length) {
            const empty = document.createElement("p");

            empty.textContent = "No matching people found.";
            empty.style.cssText =
                "text-align:center;color:#8994a3;font-size:12px;padding:30px 10px;";

            peopleResults.appendChild(empty);
            return;
        }

        matches.forEach(user => {
            if (isBlocked(user.uid)) return;

            const row = document.createElement("button");
            row.type = "button";
            row.className = "people-result";

            row.appendChild(
                makeImage(getAvatar(user), getDisplayName(user))
            );

            const info = document.createElement("div");
            info.className = "people-result-info";

            const name = document.createElement("strong");
            name.textContent = getDisplayName(user);

            const username = document.createElement("small");
            username.textContent = getUsername(user);

            info.append(name, username);

            const action = document.createElement("span");
            action.className = "people-result-action";
            action.textContent = "Message";

            row.append(info, action);

            row.addEventListener("click", () => {
                createConversationWithUser(user.uid, user);
            });

            peopleResults.appendChild(row);
        });

    } catch (error) {
        console.error("People search error:", error);

        showToast("Could not search community members.");
    }
}


let peopleSearchTimeout = null;

peopleSearchInput.addEventListener("input", () => {
    clearTimeout(peopleSearchTimeout);

    peopleSearchTimeout = setTimeout(() => {
        searchPeople(peopleSearchInput.value);
    }, 350);
});


// ============================================================
// CONVERSATION THEMES
// ============================================================

function getConversationTheme(conversationId) {
    try {
        return localStorage.getItem(
            `iqranix-message-theme-${conversationId}`
        ) || "white";
    } catch {
        return "white";
    }
}


function applyConversationTheme(theme) {
    const allowed = [
        "white",
        "sapphire",
        "cream",
        "midnight"
    ];

    const selected = allowed.includes(theme)
        ? theme
        : "white";

    chatView.dataset.theme = selected;

    document.querySelectorAll(".theme-option").forEach(option => {
        option.classList.toggle(
            "selected",
            option.dataset.theme === selected
        );
    });
}


function openThemeModal() {
    if (!currentConversationId) return;

    themeModal.hidden = false;

    applyConversationTheme(
        getConversationTheme(currentConversationId)
    );
}


function closeTheme() {
    themeModal.hidden = true;
}


document.querySelectorAll(".theme-option").forEach(option => {
    option.addEventListener("click", () => {
        if (!currentConversationId) return;

        const theme = option.dataset.theme;

        try {
            localStorage.setItem(
                `iqranix-message-theme-${currentConversationId}`,
                theme
            );
        } catch (error) {
            console.warn("Could not save theme:", error);
        }

        applyConversationTheme(theme);
        closeTheme();
    });
});


// ============================================================
// DRAWER AND NAVIGATION
// ============================================================

function openDrawer() {
    messagesDrawer.classList.add("open");
    messagesMenuOverlay.classList.add("open");
}


function closeDrawer() {
    messagesDrawer.classList.remove("open");
    messagesMenuOverlay.classList.remove("open");
}


openMessagesMenu.addEventListener("click", openDrawer);

closeMessagesMenu.addEventListener("click", closeDrawer);

messagesMenuOverlay.addEventListener("click", closeDrawer);


newMessageButton.addEventListener(
    "click",
    openNewMessageScreen
);

emptyNewMessageButton?.addEventListener(
    "click",
    openNewMessageScreen
);


drawerPeopleButton.addEventListener("click", () => {
    openNewMessageScreen();
});


blockedUsersButton.addEventListener("click", openBlockedUsers);


messagesHelpButton.addEventListener("click", () => {
    closeDrawer();
    messagesHelpModal.hidden = false;
});


closeMessagesHelp.addEventListener("click", () => {
    messagesHelpModal.hidden = true;
});


closeNewMessage.addEventListener(
    "click",
    closeNewMessageScreen
);


closeBlockedUsers.addEventListener("click", () => {
    blockedUsersScreen.hidden = true;
    inboxView.hidden = false;
});


chatBackButton.addEventListener("click", closeChat);


conversationSearch.addEventListener("input", () => {
    // Search filtering is applied during each conversation render.
});


conversationThemeButton.addEventListener(
    "click",
    openThemeModal
);


closeThemeModal.addEventListener("click", closeTheme);


themeModal.addEventListener("click", event => {
    if (event.target === themeModal) {
        closeTheme();
    }
});


messagesHelpModal.addEventListener("click", event => {
    if (event.target === messagesHelpModal) {
        messagesHelpModal.hidden = true;
    }
});


// ============================================================
// WEBRTC CONFIGURATION
// ============================================================

async function getIceServers() {
    if (!auth.currentUser) {
        throw new Error("You must be signed in to make a call.");
    }

    const token = await auth.currentUser.getIdToken(true);

    // IMPORTANT:
    // The Cloudflare Worker expects POST, not GET.
    // Its OPTIONS handler allows POST and Authorization.
    const response = await fetch(TURN_WORKER_URL, {
        method: "POST",
        headers: {
            "Authorization": `Bearer ${token}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({})
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        console.error("TURN service response:", data);

        throw new Error(
            data.error ||
            `TURN service error: ${response.status}`
        );
    }

    if (!Array.isArray(data.iceServers) || !data.iceServers.length) {
        console.error("Invalid TURN response:", data);

        throw new Error(
            "TURN credentials were not returned correctly."
        );
    }

    return data.iceServers;
}


function createPeerConnection(iceServers) {
    const pc = new RTCPeerConnection({
        iceServers,
        iceCandidatePoolSize: 10
    });

    pc.ontrack = event => {
        const stream = event.streams?.[0];

        if (!stream) return;

        if (currentCallType === "video") {
            remoteVideo.srcObject = stream;

            remoteVideo.play().catch(() => {});
        } else {
            remoteAudio.srcObject = stream;

            remoteAudio.play().catch(() => {});
        }
    };

    pc.onconnectionstatechange = () => {
        if (!peerConnection || pc !== peerConnection) return;

        const state = pc.connectionState;

        if (state === "connected") {
            callConnected = true;

            stopRing();

            activeCallStatus.textContent = "Connected";
        }

        if (state === "connecting") {
            activeCallStatus.textContent = "Connecting...";
        }

        if (state === "disconnected") {
            activeCallStatus.textContent = "Connection interrupted...";
        }

        if (state === "failed") {
            activeCallStatus.textContent = "Connection failed";
            showToast("Call connection failed.");
        }
    };

    pc.oniceconnectionstatechange = () => {
        if (!peerConnection || pc !== peerConnection) return;

        if (pc.iceConnectionState === "failed") {
            console.warn("ICE connection failed.");
        }
    };

    return pc;
}


async function getLocalMedia(type) {
    if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Camera and microphone are unavailable.");
    }

    const constraints = {
        audio: true,
        video: type === "video"
            ? {
                facingMode: "user",
                width: { ideal: 640 },
                height: { ideal: 480 }
            }
            : false
    };

    return navigator.mediaDevices.getUserMedia(constraints);
}


// ============================================================
// CALL UI
// ============================================================

function showPreparingCall(contact, status = "Preparing secure connection...") {
    callPreparingScreen.hidden = false;

    preparingCallAvatar.src = contact.avatar || DEFAULT_AVATAR;
    preparingCallName.textContent = contact.name;
    preparingCallStatus.textContent = status;
}


function showActiveCall(contact) {
    callPreparingScreen.hidden = true;
    incomingCallScreen.hidden = true;
    activeCallScreen.hidden = false;

    activeCallName.textContent = contact.name;
    activeCallAvatar.src = contact.avatar || DEFAULT_AVATAR;

    activeCallStatus.textContent = "Connecting...";
}


function hideCallScreens() {
    callPreparingScreen.hidden = true;
    incomingCallScreen.hidden = true;
    activeCallScreen.hidden = true;
}


// ============================================================
// OUTGOING CALL
// ============================================================

async function startOutgoingCall(type) {
    if (!currentUser || !currentContact || !currentConversationId) {
        showToast("Open a conversation first.");
        return;
    }

    if (callStarting || currentCallId) {
        showToast("A call is already active.");
        return;
    }

    if (isBlocked(currentContact.uid)) {
        showToast("This user is blocked.");
        return;
    }

    const generation = ++callGeneration;

    callStarting = true;
    callConnected = false;

    currentCallType = type;
    currentCallPeer = currentContact;

    showPreparingCall(currentContact);

    playRing(OUTGOING_RINGTONE);

    let createdCallRef = null;

    try {
        const iceServers = await getIceServers();

        if (generation !== callGeneration) {
            return;
        }

        localStream = await getLocalMedia(type);

        if (generation !== callGeneration) {
            localStream.getTracks().forEach(track => track.stop());
            localStream = null;
            return;
        }

        const callsRef = collection(db, "calls");

        createdCallRef = doc(callsRef);

        currentCallId = createdCallRef.id;

        const pc = createPeerConnection(iceServers);

        peerConnection = pc;

        localStream.getTracks().forEach(track => {
            pc.addTrack(track, localStream);
        });

        if (type === "video") {
            localVideo.srcObject = localStream;
            localVideo.play().catch(() => {});
        }

        const callerCandidates = collection(
            db,
            "calls",
            currentCallId,
            "callerCandidates"
        );

        pc.onicecandidate = async event => {
            if (!event.candidate) return;

            try {
                await addDoc(callerCandidates, event.candidate.toJSON());
            } catch (error) {
                console.error("Caller candidate error:", error);
            }
        };

        const participants = [
            currentUser.uid,
            currentContact.uid
        ].sort();

        await setDoc(createdCallRef, {
            callerId: currentUser.uid,
            calleeId: currentContact.uid,
            type,
            status: "ringing",
            conversationId: currentConversationId,
            participants,
            createdAt: serverTimestamp()
        });

        if (generation !== callGeneration) {
            await updateDoc(createdCallRef, {
                status: "ended",
                endedAt: serverTimestamp()
            }).catch(() => {});

            return;
        }

        showPreparingCall(
            currentContact,
            "Calling " + currentContact.name + "..."
        );

        const offer = await pc.createOffer();

        await pc.setLocalDescription(offer);

        await updateDoc(createdCallRef, {
            offer: {
                type: pc.localDescription.type,
                sdp: pc.localDescription.sdp
            }
        });

        if (generation !== callGeneration) return;

        listenForCallAnswer(currentCallId);
        listenForCalleeCandidates(currentCallId);

        listenForOutgoingCallStatus(currentCallId);

    } catch (error) {
        console.error("Outgoing call error:", error);

        stopRing();

        if (createdCallRef) {
            await updateDoc(createdCallRef, {
                status: "ended",
                endedAt: serverTimestamp()
            }).catch(() => {});
        }

        await cleanupCall(false);

        showToast(
            error.message || "Could not start the call."
        );

    } finally {
        if (generation === callGeneration) {
            callStarting = false;
        }
    }
}


audioCallButton.addEventListener("click", () => {
    startOutgoingCall("audio");
});


videoCallButton.addEventListener("click", () => {
    startOutgoingCall("video");
});


// ============================================================
// CALL ANSWER LISTENER
// ============================================================

function listenForCallAnswer(callId) {
    const callRef = doc(db, "calls", callId);

    activeCallUnsubscribe = stopListener(activeCallUnsubscribe);

    activeCallUnsubscribe = onSnapshot(
        callRef,
        async snapshot => {
            if (!snapshot.exists()) return;
            if (currentCallId !== callId) return;

            const data = snapshot.data();

            if (data.status === "answered" && data.answer) {
                if (!peerConnection) return;

                if (!peerConnection.currentRemoteDescription) {
                    try {
                        await peerConnection.setRemoteDescription(
                            new RTCSessionDescription(data.answer)
                        );

                        stopRing();

                        showActiveCall(currentCallPeer);

                    } catch (error) {
                        console.error("Remote answer error:", error);
                    }
                }
            }

            if (
                data.status === "rejected" ||
                data.status === "ended"
            ) {
                stopRing();

                await cleanupCall(false);

                showToast(
                    data.status === "rejected"
                        ? "Call declined."
                        : "Call ended."
                );
            }
        },
        error => {
            console.error("Call status listener error:", error);
        }
    );
}


// ============================================================
// OUTGOING CALL STATUS
// ============================================================

function listenForOutgoingCallStatus(callId) {
    const callRef = doc(db, "calls", callId);

    // The answer listener also observes the status.
    // This listener is intentionally not duplicated.
}


// ============================================================
// ICE CANDIDATES - CALLEE
// ============================================================

function listenForCalleeCandidates(callId) {
    const candidatesRef = collection(
        db,
        "calls",
        callId,
        "calleeCandidates"
    );

    calleeCandidatesUnsubscribe = onSnapshot(
        candidatesRef,
        snapshot => {
            snapshot.docChanges().forEach(change => {
                if (change.type !== "added") return;
                if (!peerConnection) return;

                peerConnection.addIceCandidate(
                    new RTCIceCandidate(change.doc.data())
                ).catch(error => {
                    console.warn("Callee ICE candidate error:", error);
                });
            });
        },
        error => {
            console.error("Callee candidates listener error:", error);
        }
    );
}


// ============================================================
// INCOMING CALL LISTENER
// ============================================================

function startIncomingCallListener() {
    incomingCallsUnsubscribe = stopListener(
        incomingCallsUnsubscribe
    );

    const callsRef = collection(db, "calls");

    const incomingQuery = query(
        callsRef,
        where("calleeId", "==", currentUser.uid),
        where("status", "==", "ringing")
    );

    incomingCallsUnsubscribe = onSnapshot(
        incomingQuery,
        async snapshot => {
            if (currentCallId || callStarting) return;

            for (const change of snapshot.docChanges()) {
                if (change.type !== "added") continue;

                const callId = change.doc.id;
                const data = change.doc.data();

                if (data.callerId === currentUser.uid) continue;

                if (isBlocked(data.callerId)) {
                    await updateDoc(
                        doc(db, "calls", callId),
                        {
                            status: "rejected",
                            rejectedAt: serverTimestamp()
                        }
                    ).catch(() => {});

                    continue;
                }

                await showIncomingCall(callId, data);
                break;
            }
        },
        error => {
            console.error("Incoming call listener error:", error);
        }
    );
}


async function showIncomingCall(callId, data) {
    if (currentCallId) return;

    try {
        const callerSnapshot = await getDoc(
            doc(db, "users", data.callerId)
        );

        const caller = callerSnapshot.exists()
            ? callerSnapshot.data()
            : {};

        incomingCallData = {
            callId,
            data,
            caller: {
                uid: data.callerId,
                name: getDisplayName(caller),
                username: caller.username || "",
                avatar: getAvatar(caller)
            }
        };

        incomingCallerName.textContent =
            incomingCallData.caller.name;

        incomingCallerAvatar.src =
            incomingCallData.caller.avatar;

        incomingCallType.textContent =
            data.type === "video"
                ? "Incoming video call"
                : "Incoming audio call";

        incomingCallScreen.hidden = false;

        playRing(INCOMING_RINGTONE);

    } catch (error) {
        console.error("Incoming call profile error:", error);
    }
}


// ============================================================
// ACCEPT INCOMING CALL
// ============================================================

async function acceptIncomingCall() {
    if (!incomingCallData || callStarting || currentCallId) {
        return;
    }

    const { callId, data, caller } = incomingCallData;

    const generation = ++callGeneration;

    callStarting = true;
    callConnected = false;

    currentCallId = callId;
    currentCallType = data.type;
    currentCallPeer = caller;

    stopRing();

    showPreparingCall(caller, "Joining secure call...");

    try {
        const iceServers = await getIceServers();

        if (generation !== callGeneration) return;

        localStream = await getLocalMedia(data.type);

        if (generation !== callGeneration) {
            localStream.getTracks().forEach(track => track.stop());
            localStream = null;
            return;
        }

        const pc = createPeerConnection(iceServers);

        peerConnection = pc;

        localStream.getTracks().forEach(track => {
            pc.addTrack(track, localStream);
        });

        if (data.type === "video") {
            localVideo.srcObject = localStream;
            localVideo.play().catch(() => {});
        }

        const calleeCandidates = collection(
            db,
            "calls",
            callId,
            "calleeCandidates"
        );

        pc.onicecandidate = async event => {
            if (!event.candidate) return;

            try {
                await addDoc(
                    calleeCandidates,
                    event.candidate.toJSON()
                );
            } catch (error) {
                console.error("Callee candidate error:", error);
            }
        };

        const callRef = doc(db, "calls", callId);

        const callSnapshot = await getDoc(callRef);

        if (!callSnapshot.exists()) {
            throw new Error("This call is no longer available.");
        }

        const latestCall = callSnapshot.data();

        if (latestCall.status !== "ringing") {
            throw new Error("This call has already ended.");
        }

        await pc.setRemoteDescription(
            new RTCSessionDescription(latestCall.offer)
        );

        const answer = await pc.createAnswer();

        await pc.setLocalDescription(answer);

        await updateDoc(callRef, {
            answer: {
                type: pc.localDescription.type,
                sdp: pc.localDescription.sdp
            },
            status: "answered",
            answeredAt: serverTimestamp()
        });

        if (generation !== callGeneration) return;

        incomingCallScreen.hidden = true;

        showActiveCall(caller);

        listenForCallerCandidates(callId);
        listenForIncomingCallStatus(callId);

        incomingCallData = null;

    } catch (error) {
        console.error("Accept call error:", error);

        showToast(
            error.message || "Could not answer call."
        );

        await cleanupCall(true);

    } finally {
        callStarting = false;
    }
}


acceptCallButton.addEventListener(
    "click",
    acceptIncomingCall
);


// ============================================================
// ICE CANDIDATES - CALLER
// ============================================================

function listenForCallerCandidates(callId) {
    const candidatesRef = collection(
        db,
        "calls",
        callId,
        "callerCandidates"
    );

    callerCandidatesUnsubscribe = onSnapshot(
        candidatesRef,
        snapshot => {
            snapshot.docChanges().forEach(change => {
                if (change.type !== "added") return;
                if (!peerConnection) return;

                peerConnection.addIceCandidate(
                    new RTCIceCandidate(change.doc.data())
                ).catch(error => {
                    console.warn("Caller ICE candidate error:", error);
                });
            });
        },
        error => {
            console.error("Caller candidates listener error:", error);
        }
    );
}


// ============================================================
// INCOMING CALL STATUS
// ============================================================

function listenForIncomingCallStatus(callId) {
    const callRef = doc(db, "calls", callId);

    activeCallUnsubscribe = stopListener(activeCallUnsubscribe);

    activeCallUnsubscribe = onSnapshot(
        callRef,
        async snapshot => {
            if (!snapshot.exists()) return;
            if (currentCallId !== callId) return;

            const data = snapshot.data();

            if (
                data.status === "ended" ||
                data.status === "rejected"
            ) {
                await cleanupCall(false);

                showToast("Call ended.");
            }
        },
        error => {
            console.error("Incoming call status error:", error);
        }
    );
}


// ============================================================
// DECLINE INCOMING CALL
// ============================================================

async function declineIncomingCall() {
    if (!incomingCallData) return;

    const callId = incomingCallData.callId;

    stopRing();

    try {
        await updateDoc(
            doc(db, "calls", callId),
            {
                status: "rejected",
                rejectedAt: serverTimestamp()
            }
        );
    } catch (error) {
        console.error("Decline call error:", error);
    }

    incomingCallData = null;
    incomingCallScreen.hidden = true;
}


declineCallButton.addEventListener(
    "click",
    declineIncomingCall
);


// ============================================================
// CANCEL OUTGOING CALL
// ============================================================

cancelPreparingCallButton.addEventListener("click", async () => {
    if (currentCallId) {
        try {
            await updateDoc(
                doc(db, "calls", currentCallId),
                {
                    status: "ended",
                    endedAt: serverTimestamp()
                }
            );
        } catch (error) {
            console.warn("Cancel call update error:", error);
        }
    }

    callGeneration++;

    stopRing();

    await cleanupCall(false);

    showToast("Call cancelled.");
});


// ============================================================
// END ACTIVE CALL
// ============================================================

endCallButton.addEventListener("click", async () => {
    const callId = currentCallId;

    if (callId) {
        try {
            await updateDoc(
                doc(db, "calls", callId),
                {
                    status: "ended",
                    endedAt: serverTimestamp()
                }
            );
        } catch (error) {
            console.warn("End call update error:", error);
        }
    }

    await cleanupCall(false);

    showToast("Call ended.");
});


// ============================================================
// MUTE
// ============================================================

muteCallButton.addEventListener("click", () => {
    if (!localStream) return;

    isMuted = !isMuted;

    localStream.getAudioTracks().forEach(track => {
        track.enabled = !isMuted;
    });

    muteCallButton.classList.toggle("active", isMuted);

    const label = muteCallButton.querySelector("small");

    if (label) {
        label.textContent = isMuted ? "Unmute" : "Mute";
    }

    showToast(isMuted ? "Microphone muted." : "Microphone on.");
});


// ============================================================
// SPEAKER
// ============================================================

speakerCallButton.addEventListener("click", () => {
    isSpeakerEnabled = !isSpeakerEnabled;

    const mediaElement =
        currentCallType === "video"
            ? remoteVideo
            : remoteAudio;

    if (mediaElement) {
        mediaElement.volume = isSpeakerEnabled ? 1 : 0.75;
    }

    speakerCallButton.classList.toggle(
        "active",
        isSpeakerEnabled
    );

    const label = speakerCallButton.querySelector("small");

    if (label) {
        label.textContent = isSpeakerEnabled
            ? "Speaker on"
            : "Speaker";
    }
});


// ============================================================
// CALL CLEANUP
// ============================================================

async function cleanupCall(updateStatus = false) {
    callGeneration++;

    stopRing();

    activeCallUnsubscribe = stopListener(activeCallUnsubscribe);

    callerCandidatesUnsubscribe =
        stopListener(callerCandidatesUnsubscribe);

    calleeCandidatesUnsubscribe =
        stopListener(calleeCandidatesUnsubscribe);

    if (updateStatus && currentCallId) {
        await updateDoc(
            doc(db, "calls", currentCallId),
            {
                status: "ended",
                endedAt: serverTimestamp()
            }
        ).catch(() => {});
    }

    if (peerConnection) {
        peerConnection.ontrack = null;
        peerConnection.onicecandidate = null;
        peerConnection.onconnectionstatechange = null;

        peerConnection.close();
        peerConnection = null;
    }

    if (localStream) {
        localStream.getTracks().forEach(track => {
            track.stop();
        });

        localStream = null;
    }

    if (remoteVideo) {
        remoteVideo.srcObject = null;
    }

    if (localVideo) {
        localVideo.srcObject = null;
    }

    if (remoteAudio) {
        remoteAudio.srcObject = null;
    }

    currentCallId = null;
    currentCallType = null;
    currentCallPeer = null;

    callStarting = false;
    callConnected = false;

    isMuted = false;
    isSpeakerEnabled = false;

    muteCallButton.classList.remove("active");
    speakerCallButton.classList.remove("active");

    const muteLabel = muteCallButton.querySelector("small");
    const speakerLabel = speakerCallButton.querySelector("small");

    if (muteLabel) muteLabel.textContent = "Mute";
    if (speakerLabel) speakerLabel.textContent = "Speaker";

    incomingCallData = null;

    hideCallScreens();
}


// ============================================================
// KEYBOARD AND MOBILE VIEWPORT
// ============================================================

if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", () => {
        if (!chatView.hidden) {
            requestAnimationFrame(() => {
                const area = $("chatMessageArea");

                if (area) {
                    area.scrollTop = area.scrollHeight;
                }
            });
        }
    });
}


// ============================================================
// PAGE VISIBILITY
// ============================================================

document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
        if (currentConversationId) {
            markConversationRead(currentConversationId);
        }
    }
});


// ============================================================
// CLEANUP
// ============================================================

window.addEventListener("beforeunload", () => {
    conversationsUnsubscribe =
        stopListener(conversationsUnsubscribe);

    messagesUnsubscribe =
        stopListener(messagesUnsubscribe);

    incomingCallsUnsubscribe =
        stopListener(incomingCallsUnsubscribe);

    activeCallUnsubscribe =
        stopListener(activeCallUnsubscribe);

    callerCandidatesUnsubscribe =
        stopListener(callerCandidatesUnsubscribe);

    calleeCandidatesUnsubscribe =
        stopListener(calleeCandidatesUnsubscribe);

    stopRing();

    if (localStream) {
        localStream.getTracks().forEach(track => track.stop());
    }

    if (peerConnection) {
        peerConnection.close();
    }

    if (recordingStream) {
        recordingStream.getTracks().forEach(track => track.stop());
    }
});


// ============================================================
// END IQRANIX MESSAGES
// ============================================================
