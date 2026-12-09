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
    query,
    where,
    limit,
    onSnapshot,
    serverTimestamp,
    increment,
    arrayUnion
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

/* =========================================================
   IQRANIX MESSAGES
   Firebase + Cloudflare R2 + WebRTC
========================================================= */

const MEDIA_WORKER_URL =
    "https://iqranix-messages-media.athmanbilal16.workers.dev";

const TURN_WORKER_URL =
    "https://iqranix-turn-auth.athmanbilal16.workers.dev";

const MAX_MESSAGE_LENGTH = 2000;
const MAX_IMAGE_SIZE = 15 * 1024 * 1024;
const MAX_VIDEO_SIZE = 50 * 1024 * 1024;
const MAX_AUDIO_SIZE = 20 * 1024 * 1024;
const MAX_DOCUMENT_SIZE = 20 * 1024 * 1024;

const ALLOWED_DOCUMENTS = [
    "application/pdf",
    "text/plain",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
];

const REACTIONS = ["❤️", "😂", "😮", "😢", "👍", "🤲"];

const $ = id => document.getElementById(id);

const state = {
    user: null,
    profile: null,

    conversations: [],
    conversationsLoaded: false,
    people: [],

    activeConversationId: null,
    activeContact: null,
    activeConversation: null,

    messages: [],

    conversationUnsubscribe: null,
    messageUnsubscribe: null,
    incomingCallUnsubscribe: null,
    callUnsubscribe: null,
    candidateUnsubscribes: [],

    callPeer: null,
    callStream: null,
    remoteStream: null,
    activeCallId: null,
    activeCallType: null,
    activeCallRole: null,
    activeCallContact: null,
    pendingIncomingCall: null,

    selectedMessage: null,
    replyMessage: null,

    objectUrls: [],
    renderVersion: 0,

    recorder: null,
    recorderChunks: [],
    recordingStream: null,
    recordingStartedAt: 0,

    callTimer: null,
    callStartedAt: 0,

    muted: false,
    cameraEnabled: true,
    speakerEnabled: true,

    peopleModal: null,

    pendingIceCandidates: [],
    remoteDescriptionReady: false
};


/* =========================================================
   BASIC HELPERS
========================================================= */

function show(id) {
    const element = $(id);
    if (element) element.hidden = false;
}

function hide(id) {
    const element = $(id);
    if (element) element.hidden = true;
}

function setText(id, value) {
    const element = $(id);
    if (element) element.textContent = value ?? "";
}

function escapeHTML(value = "") {
    return String(value).replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
}

function initials(name = "User") {
    return String(name)
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map(part => part.charAt(0).toUpperCase())
        .join("") || "?";
}

function getTimestampValue(timestamp) {
    if (!timestamp) return 0;

    if (typeof timestamp.toMillis === "function") {
        return timestamp.toMillis();
    }

    if (typeof timestamp.seconds === "number") {
        return timestamp.seconds * 1000;
    }

    if (timestamp instanceof Date) {
        return timestamp.getTime();
    }

    return Number(timestamp) || 0;
}

function formatTime(timestamp) {
    const value = getTimestampValue(timestamp);
    if (!value) return "";

    return new Date(value).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit"
    });
}

function formatFileSize(bytes = 0) {
    if (bytes < 1024) return `${bytes} B`;

    if (bytes < 1024 * 1024) {
        return `${(bytes / 1024).toFixed(1)} KB`;
    }

    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function toast(message, duration = 3000) {
    const container = $("toastContainer");
    if (!container) return;

    const element = document.createElement("div");
    element.className = "toast";
    element.textContent = message;

    container.appendChild(element);
    setTimeout(() => element.remove(), duration);
}

function safeAvatar(profile) {
    const name =
        profile?.displayName ||
        profile?.name ||
        profile?.username ||
        "User";

    const photo =
        profile?.photoURL ||
        profile?.photoUrl ||
        profile?.avatar ||
        "";

    if (photo) {
        return `
            <img src="${escapeHTML(photo)}"
                 alt=""
                 loading="lazy"
                 onerror="this.style.display='none'">
        `;
    }

    return `<span>${escapeHTML(initials(name))}</span>`;
}

function getContactName(profile) {
    return profile?.displayName ||
        profile?.name ||
        profile?.username ||
        "User";
}

function getContactPhoto(profile) {
    return profile?.photoURL ||
        profile?.photoUrl ||
        profile?.avatar ||
        "";
}

function getOtherParticipant(conversation) {
    return (conversation.participants || [])
        .find(uid => uid !== state.user.uid);
}

function isMobile() {
    return window.matchMedia("(max-width: 650px)").matches;
}

function scrollToBottom() {
    requestAnimationFrame(() => {
        const area = $("chatArea");

        if (area) {
            area.scrollTo({
                top: area.scrollHeight,
                behavior: "smooth"
            });
        }
    });
}

function currentUserName() {
    return getContactName(state.profile);
}

function getPreviewForMessage(message) {
    if (!message) return "Start a conversation";

    if (message.type === "image") return "[image]";
    if (message.type === "video") return "[video]";
    if (message.type === "voice") return "[voice]";
    if (message.type === "audio") return "[audio]";
    if (message.type === "document") return "[document]";

    return message.text || "Start a conversation";
}

function getConversationPreview(conversation) {
    const lastMessage = conversation.lastMessage || "";

    if (!lastMessage) return "Start a conversation";

    if (lastMessage === "[image]") return "📷 Photo";
    if (lastMessage === "[video]") return "🎥 Video";
    if (lastMessage === "[voice]") return "🎙 Voice message";
    if (lastMessage === "[audio]") return "🎵 Audio";
    if (lastMessage === "[document]") return "📄 Document";

    return lastMessage;
}

function getMessageDocumentRef(message) {
    return doc(
        db,
        "conversations",
        message.conversationId || state.activeConversationId,
        "messages",
        message.id
    );
}

function revokeObjectUrls() {
    state.objectUrls.forEach(url => URL.revokeObjectURL(url));
    state.objectUrls = [];
}


/* =========================================================
   AUTHENTICATION
========================================================= */

onAuthStateChanged(auth, user => {
    if (!user) {
        window.location.href = "login.html";
        return;
    }

    // Open the Messages interface as soon as Firebase confirms the user.
    // Profile and conversation data are loaded separately in the background.
    state.user = user;
    initializeApplication();
    loadUserProfile(user);
});

async function loadUserProfile(user) {
    try {
        const profileSnapshot = await getDoc(
            doc(db, "users", user.uid)
        );

        // Ignore a late profile response if the signed-in account changed.
        if (!state.user || state.user.uid !== user.uid) return;

        if (!profileSnapshot.exists()) {
            console.warn("IQRANIX profile document was not found.");
            toast("Your profile could not be found.");
            return;
        }

        state.profile = profileSnapshot.data();

        if (!state.profile.username) {
            window.location.href = "create-username.html";
            return;
        }

    } catch (error) {
        console.error("Authentication/profile error:", error);
        toast("Unable to load your profile. Some profile details may be unavailable.");
    }
}


/* =========================================================
   INITIALIZATION
========================================================= */

function initializeApplication() {
    bindEvents();

    // Never make the whole page wait for Firestore conversation data.
    // Keep the list area clean while its live listener connects.
    hide("conversationLoading");
    hide("conversationEmpty");

    setText("contactStatus", "Available");

    hide("activeChat");
    show("welcomeScreen");
    hide("conversationOptionsOverlay");

    // These listeners connect after the interface is already ready.
    listenToConversations();
    listenForIncomingCalls();

    console.log("IQRANIX Messages interface opened.");
}


/* =========================================================
   CONVERSATION LIST
========================================================= */

function listenToConversations() {
    state.conversationUnsubscribe?.();

    const q = query(
        collection(db, "conversations"),
        where("participants", "array-contains", state.user.uid)
    );

    state.conversationUnsubscribe = onSnapshot(q, snapshot => {
        state.conversations = snapshot.docs.map(item => ({
            id: item.id,
            ...item.data()
        }));
        state.conversationsLoaded = true;

        state.conversations.sort((a, b) => {
            const aPinned = (a.pinnedBy || []).includes(state.user.uid);
            const bPinned = (b.pinnedBy || []).includes(state.user.uid);

            if (aPinned !== bPinned) {
                return Number(bPinned) - Number(aPinned);
            }

            return getTimestampValue(b.lastMessageAt) -
                getTimestampValue(a.lastMessageAt);
        });

        if (state.activeConversationId) {
            const updated = state.conversations.find(
                item => item.id === state.activeConversationId
            );

            if (updated) {
                state.activeConversation = updated;
                renderPinnedMessage(updated);
                updateConversationOptionsLabels(updated);
            }
        }

        renderConversationList();

    }, error => {
        console.error("Conversation listener:", error);

        // Clear the loading state even when Firestore denies or fails the read.
        state.conversations = [];
        state.conversationsLoaded = true;
        hide("conversationLoading");
        renderConversationList();
        toast("Unable to load conversations. Please check your connection and try again.");
    });
}
function renderConversationList() {
    const container = $("conversationList");
    if (!container) return;

    hide("conversationLoading");

    const search = (
        $("conversationSearch")?.value || ""
    ).toLowerCase().trim();

    const conversations = state.conversations.filter(conversation => {
        const otherUid = getOtherParticipant(conversation);
        if (!otherUid) return false;

        if ((conversation.hiddenBy || []).includes(state.user.uid)) {
            return false;
        }

        const name =
            conversation.participantNames?.[otherUid] ||
            conversation.participantUsernames?.[otherUid] ||
            "User";

        return name.toLowerCase().includes(search);
    });

    setText("conversationCount", conversations.length);

    container.querySelectorAll(".conversation-item").forEach(item => {
        item.remove();
    });

    if (!conversations.length) {
        if (state.conversationsLoaded) {
            show("conversationEmpty");
        } else {
            hide("conversationEmpty");
        }
        return;
    }

    hide("conversationEmpty");

    conversations.forEach(conversation => {
        const otherUid = getOtherParticipant(conversation);

        const name =
            conversation.participantNames?.[otherUid] ||
            conversation.participantUsernames?.[otherUid] ||
            "User";

        const photo =
            conversation.participantPhotos?.[otherUid] || "";

        const isPinned = (conversation.pinnedBy || [])
            .includes(state.user.uid);

        const unread = Number(
            conversation.unreadCounts?.[state.user.uid] || 0
        );

        const item = document.createElement("button");
        item.type = "button";
        item.className = "conversation-item";
        item.dataset.conversationId = conversation.id;

        item.innerHTML = `
            <div class="conversation-avatar">
                ${photo
                    ? `<img src="${escapeHTML(photo)}" alt="">`
                    : `<span>${escapeHTML(initials(name))}</span>`
                }
            </div>

            <div class="conversation-info">
                <div class="conversation-topline">
                    <strong>${escapeHTML(name)}</strong>
                    <span>${escapeHTML(formatTime(conversation.lastMessageAt))}</span>
                </div>

                <div class="conversation-bottomline">
                    <p>${escapeHTML(getConversationPreview(conversation))}</p>
                    ${unread ? `<span class="unread-count">${unread}</span>` : ""}
                    ${isPinned ? `<span class="conversation-pin">📌</span>` : ""}
                </div>
            </div>
        `;

        item.addEventListener("click", () => {
            openConversation(conversation.id);
        });

        container.appendChild(item);
    });
}


/* =========================================================
   OPEN CHAT
========================================================= */

async function openConversation(conversationId) {
    const conversation = state.conversations.find(
        item => item.id === conversationId
    );

    if (!conversation) {
        toast("Conversation not found.");
        return;
    }

    const otherUid = getOtherParticipant(conversation);

    if (!otherUid) {
        toast("Invalid conversation.");
        return;
    }

    state.activeConversationId = conversationId;
    state.activeConversation = conversation;

    const name =
        conversation.participantNames?.[otherUid] ||
        conversation.participantUsernames?.[otherUid] ||
        "User";

    const photo =
        conversation.participantPhotos?.[otherUid] || "";

    state.activeContact = {
        uid: otherUid,
        displayName: name,
        username: conversation.participantUsernames?.[otherUid] || "",
        photoURL: photo
    };

    setText("contactName", name);
    setText("contactInitial", initials(name));
    setText("contactStatus", "Connected");

    const contactPhoto = $("contactPhoto");

    if (contactPhoto) {
        if (photo) {
            contactPhoto.src = photo;
            contactPhoto.hidden = false;
            hide("contactInitial");
        } else {
            contactPhoto.hidden = true;
            show("contactInitial");
        }
    }

    hide("welcomeScreen");
    show("activeChat");

    if (isMobile()) {
        $("chatPanel")?.classList.add("mobile-open");
    }

    renderPinnedMessage(conversation);
    updateConversationOptionsLabels(conversation);
    hideConversationOptions();

    state.messageUnsubscribe?.();
    state.messageUnsubscribe = null;

    show("messageLoading");

    const messagesRef = collection(
        db,
        "conversations",
        conversationId,
        "messages"
    );

    state.messageUnsubscribe = onSnapshot(
        query(messagesRef, limit(200)),
        snapshot => {
            if (state.activeConversationId !== conversationId) return;

            state.messages = snapshot.docs
                .map(item => ({
                    id: item.id,
                    ...item.data()
                }))
                .sort((a, b) =>
                    getTimestampValue(a.createdAt) -
                    getTimestampValue(b.createdAt)
                );

            renderMessages();
            hide("messageLoading");
            markConversationRead();
        },
        error => {
            console.error("Message listener:", error);
            hide("messageLoading");
            toast("Unable to load messages.");
        }
    );
}

function closeChatListener() {
    state.messageUnsubscribe?.();
    state.messageUnsubscribe = null;

    state.activeConversationId = null;
    state.activeContact = null;
    state.activeConversation = null;
    state.messages = [];
    state.replyMessage = null;

    state.renderVersion++;
    revokeObjectUrls();

    hide("activeChat");
    show("welcomeScreen");

    $("chatPanel")?.classList.remove("mobile-open");

    hide("replyPreview");
    hide("attachmentPreview");
    hideConversationOptions();

    renderConversationList();
}

async function markConversationRead() {
    if (!state.activeConversationId) return;

    try {
        await updateDoc(
            doc(db, "conversations", state.activeConversationId),
            {
                [`unreadCounts.${state.user.uid}`]: 0
            }
        );
    } catch (error) {
        console.warn("Unable to mark conversation read:", error);
    }
}


/* =========================================================
   PINNED MESSAGE
========================================================= */

function renderPinnedMessage(conversation) {
    const pinned = conversation?.pinnedMessage;

    if (!pinned) {
        hide("pinnedMessage");
        return;
    }

    setText(
        "pinnedMessageText",
        pinned.text || "Pinned message"
    );

    show("pinnedMessage");
}

async function pinMessage(message) {
    if (!state.activeConversationId) return;

    try {
        await updateDoc(
            doc(db, "conversations", state.activeConversationId),
            {
                pinnedMessage: {
                    id: message.id,
                    text: message.text || message.fileName || "Attachment",
                    senderId: message.senderId
                }
            }
        );

        toast("Message pinned.");

    } catch (error) {
        console.error(error);
        toast("Unable to pin this message.");
    }
}


/* =========================================================
   MESSAGE RENDERING
========================================================= */

async function renderMessages() {
    const container = $("messageList");
    if (!container) return;

    const version = ++state.renderVersion;

    revokeObjectUrls();
    container.innerHTML = "";

    const visibleMessages = state.messages.filter(message =>
        !message.recalled &&
        !(message.hiddenFor || []).includes(state.user.uid)
    );

    for (const message of visibleMessages) {
        if (version !== state.renderVersion) return;

        const row = document.createElement("div");
        const sent = message.senderId === state.user.uid;

        row.className = `message-row ${sent ? "sent" : "received"}`;
        row.dataset.messageId = message.id;

        const bubble = document.createElement("div");
        bubble.className = "message-bubble";

        await renderMessageContent(bubble, message, version);

        if (version !== state.renderVersion) return;

        const latest = state.messages.find(item => item.id === message.id);
        if (!latest || latest.recalled) continue;

        const time = document.createElement("span");
        time.className = "message-time";
        time.textContent = formatTime(message.createdAt);

        if (message.edited) {
            const edited = document.createElement("small");
            edited.textContent = " · edited";
            time.appendChild(edited);
        }

        bubble.appendChild(time);

        const reactionList = document.createElement("div");
        reactionList.className = "message-reactions";

        if (message.reactions) {
            Object.entries(message.reactions).forEach(([uid, emoji]) => {
                if (!emoji) return;

                const reaction = document.createElement("span");
                reaction.textContent = emoji;
                reactionList.appendChild(reaction);
            });
        }

        bubble.appendChild(reactionList);
        row.appendChild(bubble);

        row.addEventListener("contextmenu", event => {
            event.preventDefault();
            openMessageMenu(message, event.clientX, event.clientY);
        });

        row.addEventListener("dblclick", () => {
            showReactionPicker(message);
        });

        container.appendChild(row);
    }

    if (version === state.renderVersion) {
        scrollToBottom();
    }
}
