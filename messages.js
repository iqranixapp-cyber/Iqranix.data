
import { auth, db } from "./firebase-config.js";
import "./verification.js";

(function loadIqranixVerificationStyles() {
    const stylesheetId = "iqranix-global-verification-css";
    if (document.getElementById(stylesheetId)) return;

    const stylesheet = document.createElement("link");
    stylesheet.id = stylesheetId;
    stylesheet.rel = "stylesheet";
    stylesheet.href = "./verification.css";
    document.head.appendChild(stylesheet);
})();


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
    orderBy,
    limit,
    onSnapshot,
    serverTimestamp,
    increment,
    arrayUnion
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

/* =========================================================
   IQRANIX MESSAGES
   Firebase + Cloudflare R2
   Calling is handled exclusively by messages-livekit.js
========================================================= */

const MEDIA_WORKER_URL =
    "https://iqranix-messages-media.athmanbilal16.workers.dev";

const NOTIFICATION_WORKER_URL =
    "https://iqranix-fcm-notifications.athmanbilal16.workers.dev";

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
    pendingMessages: [],
    mediaCache: new Map(),
    mediaLoads: new Map(),

    conversationUnsubscribe: null,
    messageUnsubscribe: null,

    selectedMessage: null,
    replyMessage: null,

    objectUrls: [],
    renderVersion: 0,

    recorder: null,
    recorderChunks: [],
    recordingStream: null,
    recordingStartedAt: 0,
    voicePressHeld: false,
    voiceAudioContext: null,
    voiceAnalyser: null,
    voiceWaveFrame: 0,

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
    return window.matchMedia("(max-width: 899px)").matches;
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

/* =========================================================
   PUSH NOTIFICATIONS
========================================================= */

async function requestMessageNotification(conversationId, messageId) {
    if (!state.user || !conversationId || !messageId) return false;

    try {
        const idToken = await state.user.getIdToken();

        const response = await fetch(NOTIFICATION_WORKER_URL, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${idToken}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                conversationId,
                messageId
            })
        });

        let result = null;

        try {
            result = await response.json();
        } catch {
            result = null;
        }

        if (!response.ok || result?.success !== true) {
            console.warn(
                "[IQRANIX] Message notification was not confirmed:",
                result?.error || `HTTP ${response.status}`
            );
            return false;
        }

        console.log(
            "[IQRANIX] Message notification request completed:",
            result
        );

        return true;

    } catch (error) {
        // A push failure must never turn a successfully saved message
        // into a failed message or cause the user to resend it.
        console.warn(
            "[IQRANIX] Message notification request failed:",
            error?.message || error
        );
        return false;
    }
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
   Supports direct chat links from member profiles
========================================================= */

onAuthStateChanged(auth, async user => {
    if (!user) {
        window.location.href = "login.html";
        return;
    }

    state.user = user;

    initializeApplication();

    await loadUserProfile(user);

    if (!state.user || state.user.uid !== user.uid) return;
    if (!state.profile) return;

    await openConversationFromUrl();
    await consumePendingNotificationReply();
});

async function loadUserProfile(user) {
    try {
        const profileSnapshot = await getDoc(
            doc(db, "users", user.uid)
        );

        if (!state.user || state.user.uid !== user.uid) return;

        if (!profileSnapshot.exists()) {
            console.warn("IQRANIX profile document was not found.");
            toast("Your profile could not be found.");
            return;
        }

        state.profile = profileSnapshot.data();
        if (IQ_THEMES.includes(state.profile.messagesThemeV2)) {
            applyIqranixTheme(state.profile.messagesThemeV2);
            try { localStorage.setItem(IQ_THEME_KEY, state.profile.messagesThemeV2); } catch {}
        }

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
   PERSISTENT IQRANIX COLOUR THEMES
========================================================= */
const IQ_THEME_KEY = "iqranix_messages_colour_theme_v2";
const IQ_THEMES = ["midnight", "sapphire", "emerald", "white"];

function applyIqranixTheme(theme, persist = false) {
    const selected = "white";
    document.body.dataset.iqTheme = selected;
    document.querySelectorAll("[data-theme-choice]").forEach(button => {
        const active = button.dataset.themeChoice === selected;
        button.classList.toggle("selected", active);
        button.setAttribute("aria-pressed", String(active));
    });
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = selected === "sapphire" ? "#07152d" :
        selected === "emerald" ? "#061713" :
        selected === "white" ? "#f7f8fb" : "#071326";

    if (persist) {
        try { localStorage.setItem(IQ_THEME_KEY, selected); } catch (error) {
            console.warn("Unable to save IQRANIX colour preference locally:", error);
        }
        if (state.user) {
            state.profile = { ...(state.profile || {}), messagesThemeV2: selected };
            updateDoc(doc(db, "users", state.user.uid), {
                messagesThemeV2: selected
            }).catch(error => console.warn("Cloud theme preference could not be saved:", error));
        }
    }
}

function initializeIqranixThemePicker() {
    let saved = "white";
    try { saved = localStorage.getItem(IQ_THEME_KEY) || "white"; } catch {}
    applyIqranixTheme(saved);

    $("themePickerButton")?.addEventListener("click", () => {
        const picker = $("themePicker");
        if (!picker) return;
        picker.hidden = !picker.hidden;
        $("themePickerButton").setAttribute("aria-expanded", String(!picker.hidden));
    });
    document.querySelectorAll("[data-theme-choice]").forEach(button => {
        button.addEventListener("click", () => {
            applyIqranixTheme(button.dataset.themeChoice, true);
            $("themePicker").hidden = true;
            $("themePickerButton")?.setAttribute("aria-expanded", "false");
        });
    });
    document.addEventListener("click", event => {
        const picker = $("themePicker");
        if (picker && !picker.hidden && !picker.contains(event.target) &&
            !$("themePickerButton")?.contains(event.target)) {
            picker.hidden = true;
            $("themePickerButton")?.setAttribute("aria-expanded", "false");
        }
    });
}

/* =========================================================
   INITIALIZATION
========================================================= */

function initializeApplication() {
    initializeIqranixThemePicker();
    bindEvents();

    hide("conversationEmpty");

    setText("contactStatus", "Available");

    hide("activeChat");
    show("welcomeScreen");
    hide("conversationOptionsOverlay");

    listenToConversations();

    console.log("IQRANIX Messages interface opened.");
}


/* =========================================================
   CONVERSATION LIST
========================================================= */

function listenToConversations() {
    state.conversationUnsubscribe?.();
    hide("conversationEmpty");

    const loading = $("conversationLoading");
    let initialSnapshotReceived = false;
    let timeoutId = null;

    if (loading && !state.conversationsLoaded) {
        loading.innerHTML = '<span class="sync-dot" aria-hidden="true"></span><span>Syncing conversations</span>';
        show(loading);
        timeoutId = window.setTimeout(() => {
            if (initialSnapshotReceived || !loading.isConnected) return;
            loading.innerHTML = '<span class="sync-dot" aria-hidden="true"></span><span>Connection is taking longer than expected.</span><button class="sync-retry-button" type="button">Retry</button>';
            show(loading);
            loading.querySelector(".sync-retry-button")?.addEventListener("click", () => {
                loading.querySelector(".sync-retry-button").disabled = true;
                listenToConversations();
            }, { once: true });
        }, 9000);
    }

    const q = query(
        collection(db, "conversations"),
        where("participants", "array-contains", state.user.uid)
    );

    state.conversationUnsubscribe = onSnapshot(q, snapshot => {
        initialSnapshotReceived = true;
        if (timeoutId) window.clearTimeout(timeoutId);
        state.conversationsError = false;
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
        initialSnapshotReceived = true;
        if (timeoutId) window.clearTimeout(timeoutId);
        console.error("Conversation listener:", error);

        state.conversations = [];
        state.conversationsLoaded = true;
        state.conversationsError = true;

        hide("conversationLoading");
        renderConversationList();

        toast("Unable to sync conversations. Check your connection and retry.");
    });
}

function renderConversationList() {
    const container = $("conversationList");
    if (!container) return;

    container.dataset.loaded = state.conversationsLoaded ? "true" : "false";
    if (state.conversationsLoaded) hide("conversationLoading");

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
            if (state.conversationsError) {
                const title = $("conversationEmpty")?.querySelector("strong");
                const description = $("conversationEmpty")?.querySelector("p");
                const action = $("startConversationButton");
                if (title) title.textContent = "Couldn't sync conversations";
                if (description) description.textContent = "Check your internet connection, then retry. Your conversations have not been deleted.";
                if (action) action.textContent = "Retry connection";
            } else {
                const title = $("conversationEmpty")?.querySelector("strong");
                const description = $("conversationEmpty")?.querySelector("p");
                const action = $("startConversationButton");
                if (title) title.textContent = "Your space is quiet";
                if (description) description.textContent = "Start a thoughtful conversation with someone in the IQRANIX community.";
                if (action) action.innerHTML = 'Start a conversation <span>↗</span>';
            }
        } else {
            hide("conversationEmpty");
        }
        return;
    }

    hide("conversationEmpty");
    state.conversationsError = false;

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
        if (conversation.id === state.activeConversationId) item.classList.add("active");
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
                    <strong data-iqranix-user-uid="${escapeHTML(otherUid)}">${escapeHTML(name)}</strong>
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
        return false;
    }

    const otherUid = getOtherParticipant(conversation);

    if (!otherUid) {
        toast("Invalid conversation.");
        return false;
    }

    state.activeConversationId = conversationId;
    state.activeConversation = conversation;

    document.querySelectorAll(".conversation-item").forEach(item => {
        item.classList.toggle("active", item.dataset.conversationId === conversationId);
        if (item.dataset.conversationId === conversationId) item.setAttribute("aria-current", "true");
        else item.removeAttribute("aria-current");
    });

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

    window.IQRANIX_ACTIVE_CONTACT = state.activeContact;
    window.IQRANIX_ACTIVE_CONVERSATION_ID = conversationId;

    setText("contactName", name);

    const contactNameElement = $("contactName");
    if (contactNameElement) {
        contactNameElement.setAttribute("data-iqranix-user-uid", otherUid);
    }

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
        $("messagingApp")?.classList.add("chat-open");
        document.body.classList.add("chat-open");
    }

    renderPinnedMessage(conversation);
    updateConversationOptionsLabels(conversation);
    hideConversationOptions();

    state.messageUnsubscribe?.();
    state.messageUnsubscribe = null;
    if (state.messageSyncTimeout) {
        window.clearTimeout(state.messageSyncTimeout);
        state.messageSyncTimeout = null;
    }

    // Never leave the previous conversation's messages on screen while
    // the next Firestore snapshot is being established.
    state.renderVersion++;
    state.messages = [];
    state.pendingMessages = [];
    $("messageList")?.replaceChildren();
    clearMessageMediaCache();

    show("messageLoading");

    state.messageSyncTimeout = window.setTimeout(() => {
        if (state.activeConversationId !== conversationId) return;
        const list = $("messageList");
        if (!list || list.children.length) return;

        const note = document.createElement("div");
        note.className = "chat-empty-note chat-retry-note";
        note.innerHTML = "<span>◌</span><strong>Still connecting</strong><small>Your messages are safe. Check your connection or retry the conversation.</small>";

        const retry = document.createElement("button");
        retry.type = "button";
        retry.className = "chat-retry-button";
        retry.textContent = "Retry";
        retry.addEventListener("click", () => openConversation(conversationId));

        note.appendChild(retry);
        list.replaceChildren(note);
    }, 10000);

    const messagesRef = collection(
        db,
        "conversations",
        conversationId,
        "messages"
    );

    state.messageUnsubscribe = onSnapshot(
        query(messagesRef, orderBy("createdAt", "desc"), limit(200)),
        snapshot => {
            if (state.activeConversationId !== conversationId) return;
            if (state.messageSyncTimeout) {
                window.clearTimeout(state.messageSyncTimeout);
                state.messageSyncTimeout = null;
            }

            state.messages = snapshot.docs
                .map(item => ({
                    id: item.id,
                    ...item.data()
                }))
                .reverse();

            const confirmedIds = new Set(state.messages.map(item => item.id));
            state.pendingMessages = state.pendingMessages.filter(item =>
                !item.serverId || !confirmedIds.has(item.serverId)
            );

            renderMessages();
            hide("messageLoading");
            markConversationRead();
        },
        error => {
            console.error("Message listener:", error);
            if (state.messageSyncTimeout) {
                window.clearTimeout(state.messageSyncTimeout);
                state.messageSyncTimeout = null;
            }
            hide("messageLoading");

            if (state.activeConversationId !== conversationId) return;

            const container = $("messageList");
            if (container) {
                container.replaceChildren();
                const stateNote = document.createElement("div");
                stateNote.className = "chat-empty-note chat-retry-note";
                stateNote.innerHTML = "<span>↻</span><strong>Messages could not sync</strong><small>Check your connection and try again.</small>";
                const retry = document.createElement("button");
                retry.type = "button";
                retry.className = "chat-retry-button";
                retry.textContent = "Try again";
                retry.addEventListener("click", () => openConversation(conversationId));
                stateNote.appendChild(retry);
                container.appendChild(stateNote);
            }

            toast("Unable to sync messages. You can try again.");
        }
    );

    return true;
}

function closeChatListener() {
    state.messageUnsubscribe?.();
    state.messageUnsubscribe = null;
    if (state.messageSyncTimeout) {
        window.clearTimeout(state.messageSyncTimeout);
        state.messageSyncTimeout = null;
    }

    state.activeConversationId = null;
    state.activeContact = null;
    state.activeConversation = null;

    window.IQRANIX_ACTIVE_CONTACT = null;
    window.IQRANIX_ACTIVE_CONVERSATION_ID = null;

    state.messages = [];
    state.pendingMessages = [];
    state.replyMessage = null;

    state.renderVersion++;
    clearMessageMediaCache();

    hide("activeChat");
    show("welcomeScreen");

    $("messagingApp")?.classList.remove("chat-open");
    document.body.classList.remove("chat-open");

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

function renderMessages() {
    const container = $("messageList");
    if (!container) return;

    const version = ++state.renderVersion;
    const wasNearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 180;

    const confirmed = state.messages;
    const confirmedIds = new Set(confirmed.map(message => message.id));
    const combined = [
        ...confirmed,
        ...state.pendingMessages.filter(message =>
            !message.serverId || !confirmedIds.has(message.serverId)
        )
    ];

    const visibleMessages = combined.filter(message =>
        !message.recalled &&
        !(message.hiddenFor || []).includes(state.user.uid)
    );

    container.innerHTML = "";

    if (!visibleMessages.length) {
        const empty = document.createElement("div");
        empty.className = "chat-empty-note";
        empty.innerHTML = "<span>✦</span><strong>This is the beginning</strong><small>Send a thoughtful message to start the conversation.</small>";
        container.appendChild(empty);
    }

    for (const message of visibleMessages) {
        if (version !== state.renderVersion) return;

        const row = document.createElement("div");
        const sent = message.senderId === state.user.uid;
        row.className = `message-row ${sent ? "sent" : "received"}`;
        row.dataset.messageId = message.id;

        const bubble = document.createElement("div");
        bubble.className = "message-bubble";

        renderMessageContent(bubble, message, version);

        const time = document.createElement("span");
        time.className = "message-time";
        time.textContent = message.pending ? "Sending…" : formatTime(message.createdAt);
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
            if (message.pending) return;
            event.preventDefault();
            openMessageMenu(message, event.clientX, event.clientY);
        });
        row.addEventListener("dblclick", () => {
            if (!message.pending) showReactionPicker(message);
        });

        container.appendChild(row);
    }

    if (wasNearBottom || visibleMessages.length <= 1) {
        requestAnimationFrame(() => {
            if (version === state.renderVersion) scrollToBottom();
        });
    }

    observeMessageMedia(container, version);
}

function renderMessageContent(bubble, message, version) {
    if (message.replyTo) {
        const reply = document.createElement("div");
        reply.className = "message-reply-reference";
        reply.textContent = message.replyTo.text || "Replied message";
        bubble.appendChild(reply);
    }

    if (message.type === "text") {
        const text = document.createElement("div");
        text.textContent = message.text || "";
        bubble.appendChild(text);
        return;
    }

    if (message.pending && !message.mediaKey) {
        const pending = document.createElement("div");
        pending.className = "message-media-pending";
        pending.textContent = message.pendingLabel || "Sending attachment…";
        bubble.appendChild(pending);
        return;
    }

    if (!message.mediaKey) {
        const legacy = document.createElement("div");
        legacy.textContent = message.fileName || "Attachment unavailable";
        bubble.appendChild(legacy);
        return;
    }

    const cachedUrl = state.mediaCache.get(message.id);
    if (cachedUrl) {
        appendLoadedMedia(bubble, message, cachedUrl);
        return;
    }

    const placeholder = document.createElement("div");
    placeholder.className = "message-media-placeholder";
    placeholder.textContent = message.type === "image" ? "Loading image…" :
        message.type === "video" ? "Loading video…" :
        message.type === "voice" ? "Loading voice message…" : "Loading attachment…";
    placeholder.dataset.mediaPlaceholder = message.id;
    bubble.appendChild(placeholder);

    // Actual transfer is deferred until the message approaches the viewport.
}

function appendLoadedMedia(bubble, message, objectURL) {
    if (message.type === "image") {
        const image = document.createElement("img");
        image.src = objectURL;
        image.alt = message.fileName || "Shared image";
        image.className = "message-image";
        image.loading = "lazy";
        image.decoding = "async";
        image.style.display = "block";
        image.style.width = "auto";
        image.style.height = "auto";
        image.style.maxWidth = "min(260px, 70vw)";
        image.style.maxHeight = "320px";
        image.style.objectFit = "contain";
        image.style.borderRadius = "12px";
        bubble.appendChild(image);
    } else if (message.type === "video") {
        const video = document.createElement("video");
        video.src = objectURL;
        video.controls = true;
        video.playsInline = true;
        video.preload = "metadata";
        video.className = "message-video";
        video.style.display = "block";
        video.style.width = "min(280px, 70vw)";
        video.style.maxHeight = "320px";
        video.style.objectFit = "contain";
        video.style.borderRadius = "12px";
        bubble.appendChild(video);
    } else if (message.type === "audio" || message.type === "voice") {
        bubble.appendChild(createCustomAudioPlayer(
            objectURL,
            message.type === "voice" ? "Voice message" : "Audio"
        ));
    } else {
        const link = document.createElement("a");
        link.href = objectURL;
        link.download = message.fileName || "attachment";
        link.textContent = `📄 ${message.fileName || "Download document"}`;
        link.className = "message-document";
        bubble.appendChild(link);
    }
}

let messageMediaObserver = null;

function observeMessageMedia(container, version) {
    messageMediaObserver?.disconnect();

    const placeholders = [...container.querySelectorAll("[data-media-placeholder]")];
    if (!placeholders.length) return;

    const startDownload = placeholder => {
        const messageId = placeholder.dataset.mediaPlaceholder;
        const message = [...state.messages, ...state.pendingMessages].find(item => item.id === messageId);
        if (!message || !message.mediaKey) return;

        if (state.mediaCache.has(messageId)) {
            const bubble = placeholder.closest(".message-bubble");
            placeholder.remove();
            if (bubble) appendLoadedMedia(bubble, message, state.mediaCache.get(messageId));
            return;
        }

        if (state.mediaLoads.has(messageId)) {
            state.mediaLoads.get(messageId).then(url => {
                if (!url || !placeholder.isConnected || version !== state.renderVersion) return;
                placeholder.remove();
                const bubble = placeholder.closest(".message-bubble");
                if (bubble) appendLoadedMedia(bubble, message, url);
            });
            return;
        }

        const task = downloadR2Media(message)
            .then(blob => {
                const url = URL.createObjectURL(blob);
                state.objectUrls.push(url);
                state.mediaCache.set(messageId, url);
                return url;
            })
            .catch(error => {
                console.warn("Media download:", error);
                return null;
            })
            .finally(() => state.mediaLoads.delete(messageId));

        state.mediaLoads.set(messageId, task);
        task.then(url => {
            if (!url || !placeholder.isConnected || version !== state.renderVersion) return;
            const bubble = placeholder.closest(".message-bubble");
            placeholder.remove();
            if (bubble) appendLoadedMedia(bubble, message, url);
        });
    };

    if ("IntersectionObserver" in window) {
        messageMediaObserver = new IntersectionObserver(entries => {
            entries.forEach(entry => {
                if (!entry.isIntersecting) return;
                messageMediaObserver.unobserve(entry.target);
                startDownload(entry.target);
            });
        }, { root: container, rootMargin: "500px 0px" });

        placeholders.forEach(item => messageMediaObserver.observe(item));
    } else {
        // Fallback for older WebViews: small batches, not a serial render lock.
        placeholders.slice(-8).forEach(startDownload);
    }
}

function clearMessageMediaCache() {
    messageMediaObserver?.disconnect();
    messageMediaObserver = null;
    state.mediaLoads.clear();
    state.mediaCache.clear();
    revokeObjectUrls();
}

/* =========================================================
   CUSTOM AUDIO PLAYER
========================================================= */

function createCustomAudioPlayer(url, label) {
    const isVoice = label === "Voice message";
    const wrapper = document.createElement("div");
    wrapper.className = `iq-audio-player${isVoice ? " voice-note-player" : ""}`;

    const audio = document.createElement("audio");
    audio.src = url;
    audio.preload = "metadata";
    audio.setAttribute("playsinline", "");

    const play = document.createElement("button");
    play.type = "button";
    play.className = "iq-audio-play";
    play.textContent = "▶";
    play.setAttribute("aria-label", "Play voice message");

    const content = document.createElement("div");
    content.className = "iq-audio-content";

    const title = document.createElement("span");
    title.className = "iq-audio-title";
    title.textContent = label || "Audio message";

    const waveform = document.createElement("button");
    waveform.type = "button";
    waveform.className = "iq-audio-waveform";
    waveform.setAttribute("role", "slider");
    waveform.tabIndex = 0;
    waveform.setAttribute("aria-label", `Seek within ${label || "audio message"}`);
    waveform.setAttribute("aria-valuemin", "0");
    waveform.setAttribute("aria-valuemax", "100");
    waveform.setAttribute("aria-valuenow", "0");

    const heights = [8,13,17,10,21,15,9,19,24,13,17,10,22,15,25,12,18,9,22,14,19,11,24,15,8,20,13,22,11,17,9,20,14,18];
    heights.forEach(height => {
        const bar = document.createElement("span");
        bar.style.setProperty("--bar-height", `${height}px`);
        waveform.appendChild(bar);
    });

    const meta = document.createElement("div");
    meta.className = "iq-audio-meta";
    const elapsed = document.createElement("span");
    const duration = document.createElement("span");
    elapsed.textContent = "0:00";
    duration.textContent = "0:00";
    meta.append(elapsed, duration);

    content.append(title, waveform, meta);

    let speed = null;
    if (isVoice) {
        speed = document.createElement("button");
        speed.type = "button";
        speed.className = "iq-audio-speed";
        speed.textContent = "1×";
        speed.setAttribute("aria-label", "Voice playback speed: normal");
        speed.setAttribute("aria-pressed", "false");
    }

    wrapper.append(play, content);
    if (speed) wrapper.appendChild(speed);
    wrapper.appendChild(audio);

    const timeLabel = seconds => Number.isFinite(seconds)
        ? `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`
        : "0:00";

    const update = () => {
        const ratio = audio.duration ? audio.currentTime / audio.duration : 0;
        const active = Math.round(ratio * heights.length);
        [...waveform.children].forEach((bar, index) =>
            bar.classList.toggle("played", index < active)
        );
        waveform.setAttribute("aria-valuenow", String(Math.round(ratio * 100)));
        elapsed.textContent = timeLabel(audio.currentTime);
    };

    play.addEventListener("click", () => {
        if (audio.paused) {
            document.querySelectorAll(".iq-audio-player audio").forEach(other => {
                if (other !== audio) other.pause();
            });
            audio.play().catch(() => toast("Unable to play this audio."));
        } else {
            audio.pause();
        }
    });

    if (speed) {
        const speeds = [1, 1.25, 1.5, 2];
        let speedIndex = 0;
        speed.addEventListener("click", () => {
            speedIndex = (speedIndex + 1) % speeds.length;
            audio.playbackRate = speeds[speedIndex];
            const labelText = speeds[speedIndex] === 1 ? "1×" : `${speeds[speedIndex]}×`;
            speed.textContent = labelText;
            speed.setAttribute("aria-label", `Voice playback speed: ${speeds[speedIndex]} times`);
            speed.setAttribute("aria-pressed", String(speedIndex !== 0));
        });
    }

    audio.addEventListener("play", () => {
        play.textContent = "Ⅱ";
        play.setAttribute("aria-label", "Pause voice message");
        wrapper.classList.add("playing");
    });
    audio.addEventListener("pause", () => {
        play.textContent = "▶";
        play.setAttribute("aria-label", "Play voice message");
        wrapper.classList.remove("playing");
    });
    audio.addEventListener("timeupdate", update);
    audio.addEventListener("error", () => {
        wrapper.classList.add("audio-error");
        play.disabled = true;
        play.setAttribute("aria-label", "Audio unavailable");
        title.textContent = "Audio unavailable";
    });
    audio.addEventListener("loadedmetadata", () => {
        duration.textContent = timeLabel(audio.duration);
        update();
    });
    audio.addEventListener("ended", () => {
        audio.currentTime = 0;
        update();
    });

    waveform.addEventListener("click", event => {
        if (!audio.duration) return;
        const rect = waveform.getBoundingClientRect();
        audio.currentTime = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * audio.duration;
        update();
    });
    waveform.addEventListener("keydown", event => {
        if (!audio.duration || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        audio.currentTime = event.key === "Home" ? 0 : event.key === "End" ? audio.duration :
            Math.max(0, Math.min(audio.duration, audio.currentTime + (event.key === "ArrowRight" ? 2 : -2)));
        update();
    });

    return wrapper;
}import { auth, db } from "./firebase-config.js";
import "./verification.js";

(function loadIqranixVerificationStyles() {
    const stylesheetId = "iqranix-global-verification-css";
    if (document.getElementById(stylesheetId)) return;

    const stylesheet = document.createElement("link");
    stylesheet.id = stylesheetId;
    stylesheet.rel = "stylesheet";
    stylesheet.href = "./verification.css";
    document.head.appendChild(stylesheet);
})();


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
    orderBy,
    limit,
    onSnapshot,
    serverTimestamp,
    increment,
    arrayUnion
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

/* =========================================================
   IQRANIX MESSAGES
   Firebase + Cloudflare R2
   Calling is handled exclusively by messages-livekit.js
========================================================= */

const MEDIA_WORKER_URL =
    "https://iqranix-messages-media.athmanbilal16.workers.dev";

const NOTIFICATION_WORKER_URL =
    "https://iqranix-fcm-notifications.athmanbilal16.workers.dev";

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
    pendingMessages: [],
    mediaCache: new Map(),
    mediaLoads: new Map(),

    conversationUnsubscribe: null,
    messageUnsubscribe: null,

    selectedMessage: null,
    replyMessage: null,

    objectUrls: [],
    renderVersion: 0,

    recorder: null,
    recorderChunks: [],
    recordingStream: null,
    recordingStartedAt: 0,
    voicePressHeld: false,
    voiceAudioContext: null,
    voiceAnalyser: null,
    voiceWaveFrame: 0,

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
    return window.matchMedia("(max-width: 899px)").matches;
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

/* =========================================================
   PUSH NOTIFICATIONS
========================================================= */

async function requestMessageNotification(conversationId, messageId) {
    if (!state.user || !conversationId || !messageId) return false;

    try {
        const idToken = await state.user.getIdToken();

        const response = await fetch(NOTIFICATION_WORKER_URL, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${idToken}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                conversationId,
                messageId
            })
        });

        let result = null;

        try {
            result = await response.json();
        } catch {
            result = null;
        }

        if (!response.ok || result?.success !== true) {
            console.warn(
                "[IQRANIX] Message notification was not confirmed:",
                result?.error || `HTTP ${response.status}`
            );
            return false;
        }

        console.log(
            "[IQRANIX] Message notification request completed:",
            result
        );

        return true;

    } catch (error) {
        // A push failure must never turn a successfully saved message
        // into a failed message or cause the user to resend it.
        console.warn(
            "[IQRANIX] Message notification request failed:",
            error?.message || error
        );
        return false;
    }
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
   Supports direct chat links from member profiles
========================================================= */

onAuthStateChanged(auth, async user => {
    if (!user) {
        window.location.href = "login.html";
        return;
    }

    state.user = user;

    initializeApplication();

    await loadUserProfile(user);

    if (!state.user || state.user.uid !== user.uid) return;
    if (!state.profile) return;

    await openConversationFromUrl();
    await consumePendingNotificationReply();
});

async function loadUserProfile(user) {
    try {
        const profileSnapshot = await getDoc(
            doc(db, "users", user.uid)
        );

        if (!state.user || state.user.uid !== user.uid) return;

        if (!profileSnapshot.exists()) {
            console.warn("IQRANIX profile document was not found.");
            toast("Your profile could not be found.");
            return;
        }

        state.profile = profileSnapshot.data();
        if (IQ_THEMES.includes(state.profile.messagesThemeV2)) {
            applyIqranixTheme(state.profile.messagesThemeV2);
            try { localStorage.setItem(IQ_THEME_KEY, state.profile.messagesThemeV2); } catch {}
        }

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
   PERSISTENT IQRANIX COLOUR THEMES
========================================================= */
const IQ_THEME_KEY = "iqranix_messages_colour_theme_v2";
const IQ_THEMES = ["midnight", "sapphire", "emerald", "white"];

function applyIqranixTheme(theme, persist = false) {
    const selected = "white";
    document.body.dataset.iqTheme = selected;
    document.querySelectorAll("[data-theme-choice]").forEach(button => {
        const active = button.dataset.themeChoice === selected;
        button.classList.toggle("selected", active);
        button.setAttribute("aria-pressed", String(active));
    });
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = selected === "sapphire" ? "#07152d" :
        selected === "emerald" ? "#061713" :
        selected === "white" ? "#f7f8fb" : "#071326";

    if (persist) {
        try { localStorage.setItem(IQ_THEME_KEY, selected); } catch (error) {
            console.warn("Unable to save IQRANIX colour preference locally:", error);
        }
        if (state.user) {
            state.profile = { ...(state.profile || {}), messagesThemeV2: selected };
            updateDoc(doc(db, "users", state.user.uid), {
                messagesThemeV2: selected
            }).catch(error => console.warn("Cloud theme preference could not be saved:", error));
        }
    }
}

function initializeIqranixThemePicker() {
    let saved = "white";
    try { saved = localStorage.getItem(IQ_THEME_KEY) || "white"; } catch {}
    applyIqranixTheme(saved);

    $("themePickerButton")?.addEventListener("click", () => {
        const picker = $("themePicker");
        if (!picker) return;
        picker.hidden = !picker.hidden;
        $("themePickerButton").setAttribute("aria-expanded", String(!picker.hidden));
    });
    document.querySelectorAll("[data-theme-choice]").forEach(button => {
        button.addEventListener("click", () => {
            applyIqranixTheme(button.dataset.themeChoice, true);
            $("themePicker").hidden = true;
            $("themePickerButton")?.setAttribute("aria-expanded", "false");
        });
    });
    document.addEventListener("click", event => {
        const picker = $("themePicker");
        if (picker && !picker.hidden && !picker.contains(event.target) &&
            !$("themePickerButton")?.contains(event.target)) {
            picker.hidden = true;
            $("themePickerButton")?.setAttribute("aria-expanded", "false");
        }
    });
}

/* =========================================================
   INITIALIZATION
========================================================= */

function initializeApplication() {
    initializeIqranixThemePicker();
    bindEvents();

    hide("conversationEmpty");

    setText("contactStatus", "Available");

    hide("activeChat");
    show("welcomeScreen");
    hide("conversationOptionsOverlay");

    listenToConversations();

    console.log("IQRANIX Messages interface opened.");
}


/* =========================================================
   CONVERSATION LIST
========================================================= */

function listenToConversations() {
    state.conversationUnsubscribe?.();
    hide("conversationEmpty");

    const loading = $("conversationLoading");
    let initialSnapshotReceived = false;
    let timeoutId = null;

    if (loading && !state.conversationsLoaded) {
        loading.innerHTML = '<span class="sync-dot" aria-hidden="true"></span><span>Syncing conversations</span>';
        show(loading);
        timeoutId = window.setTimeout(() => {
            if (initialSnapshotReceived || !loading.isConnected) return;
            loading.innerHTML = '<span class="sync-dot" aria-hidden="true"></span><span>Connection is taking longer than expected.</span><button class="sync-retry-button" type="button">Retry</button>';
            show(loading);
            loading.querySelector(".sync-retry-button")?.addEventListener("click", () => {
                loading.querySelector(".sync-retry-button").disabled = true;
                listenToConversations();
            }, { once: true });
        }, 9000);
    }

    const q = query(
        collection(db, "conversations"),
        where("participants", "array-contains", state.user.uid)
    );

    state.conversationUnsubscribe = onSnapshot(q, snapshot => {
        initialSnapshotReceived = true;
        if (timeoutId) window.clearTimeout(timeoutId);
        state.conversationsError = false;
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
        initialSnapshotReceived = true;
        if (timeoutId) window.clearTimeout(timeoutId);
        console.error("Conversation listener:", error);

        state.conversations = [];
        state.conversationsLoaded = true;
        state.conversationsError = true;

        hide("conversationLoading");
        renderConversationList();

        toast("Unable to sync conversations. Check your connection and retry.");
    });
}

function renderConversationList() {
    const container = $("conversationList");
    if (!container) return;

    container.dataset.loaded = state.conversationsLoaded ? "true" : "false";
    if (state.conversationsLoaded) hide("conversationLoading");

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
            if (state.conversationsError) {
                const title = $("conversationEmpty")?.querySelector("strong");
                const description = $("conversationEmpty")?.querySelector("p");
                const action = $("startConversationButton");
                if (title) title.textContent = "Couldn't sync conversations";
                if (description) description.textContent = "Check your internet connection, then retry. Your conversations have not been deleted.";
                if (action) action.textContent = "Retry connection";
            } else {
                const title = $("conversationEmpty")?.querySelector("strong");
                const description = $("conversationEmpty")?.querySelector("p");
                const action = $("startConversationButton");
                if (title) title.textContent = "Your space is quiet";
                if (description) description.textContent = "Start a thoughtful conversation with someone in the IQRANIX community.";
                if (action) action.innerHTML = 'Start a conversation <span>↗</span>';
            }
        } else {
            hide("conversationEmpty");
        }
        return;
    }

    hide("conversationEmpty");
    state.conversationsError = false;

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
        if (conversation.id === state.activeConversationId) item.classList.add("active");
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
                    <strong data-iqranix-user-uid="${escapeHTML(otherUid)}">${escapeHTML(name)}</strong>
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
        return false;
    }

    const otherUid = getOtherParticipant(conversation);

    if (!otherUid) {
        toast("Invalid conversation.");
        return false;
    }

    state.activeConversationId = conversationId;
    state.activeConversation = conversation;

    document.querySelectorAll(".conversation-item").forEach(item => {
        item.classList.toggle("active", item.dataset.conversationId === conversationId);
        if (item.dataset.conversationId === conversationId) item.setAttribute("aria-current", "true");
        else item.removeAttribute("aria-current");
    });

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

    window.IQRANIX_ACTIVE_CONTACT = state.activeContact;
    window.IQRANIX_ACTIVE_CONVERSATION_ID = conversationId;

    setText("contactName", name);

    const contactNameElement = $("contactName");
    if (contactNameElement) {
        contactNameElement.setAttribute("data-iqranix-user-uid", otherUid);
    }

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
        $("messagingApp")?.classList.add("chat-open");
        document.body.classList.add("chat-open");
    }

    renderPinnedMessage(conversation);
    updateConversationOptionsLabels(conversation);
    hideConversationOptions();

    state.messageUnsubscribe?.();
    state.messageUnsubscribe = null;
    if (state.messageSyncTimeout) {
        window.clearTimeout(state.messageSyncTimeout);
        state.messageSyncTimeout = null;
    }

    // Never leave the previous conversation's messages on screen while
    // the next Firestore snapshot is being established.
    state.renderVersion++;
    state.messages = [];
    state.pendingMessages = [];
    $("messageList")?.replaceChildren();
    clearMessageMediaCache();

    show("messageLoading");

    state.messageSyncTimeout = window.setTimeout(() => {
        if (state.activeConversationId !== conversationId) return;
        const list = $("messageList");
        if (!list || list.children.length) return;

        const note = document.createElement("div");
        note.className = "chat-empty-note chat-retry-note";
        note.innerHTML = "<span>◌</span><strong>Still connecting</strong><small>Your messages are safe. Check your connection or retry the conversation.</small>";

        const retry = document.createElement("button");
        retry.type = "button";
        retry.className = "chat-retry-button";
        retry.textContent = "Retry";
        retry.addEventListener("click", () => openConversation(conversationId));

        note.appendChild(retry);
        list.replaceChildren(note);
    }, 10000);

    const messagesRef = collection(
        db,
        "conversations",
        conversationId,
        "messages"
    );

    state.messageUnsubscribe = onSnapshot(
        query(messagesRef, orderBy("createdAt", "desc"), limit(200)),
        snapshot => {
            if (state.activeConversationId !== conversationId) return;
            if (state.messageSyncTimeout) {
                window.clearTimeout(state.messageSyncTimeout);
                state.messageSyncTimeout = null;
            }

            state.messages = snapshot.docs
                .map(item => ({
                    id: item.id,
                    ...item.data()
                }))
                .reverse();

            const confirmedIds = new Set(state.messages.map(item => item.id));
            state.pendingMessages = state.pendingMessages.filter(item =>
                !item.serverId || !confirmedIds.has(item.serverId)
            );

            renderMessages();
            hide("messageLoading");
            markConversationRead();
        },
        error => {
            console.error("Message listener:", error);
            if (state.messageSyncTimeout) {
                window.clearTimeout(state.messageSyncTimeout);
                state.messageSyncTimeout = null;
            }
            hide("messageLoading");

            if (state.activeConversationId !== conversationId) return;

            const container = $("messageList");
            if (container) {
                container.replaceChildren();
                const stateNote = document.createElement("div");
                stateNote.className = "chat-empty-note chat-retry-note";
                stateNote.innerHTML = "<span>↻</span><strong>Messages could not sync</strong><small>Check your connection and try again.</small>";
                const retry = document.createElement("button");
                retry.type = "button";
                retry.className = "chat-retry-button";
                retry.textContent = "Try again";
                retry.addEventListener("click", () => openConversation(conversationId));
                stateNote.appendChild(retry);
                container.appendChild(stateNote);
            }

            toast("Unable to sync messages. You can try again.");
        }
    );

    return true;
}

function closeChatListener() {
    state.messageUnsubscribe?.();
    state.messageUnsubscribe = null;
    if (state.messageSyncTimeout) {
        window.clearTimeout(state.messageSyncTimeout);
        state.messageSyncTimeout = null;
    }

    state.activeConversationId = null;
    state.activeContact = null;
    state.activeConversation = null;

    window.IQRANIX_ACTIVE_CONTACT = null;
    window.IQRANIX_ACTIVE_CONVERSATION_ID = null;

    state.messages = [];
    state.pendingMessages = [];
    state.replyMessage = null;

    state.renderVersion++;
    clearMessageMediaCache();

    hide("activeChat");
    show("welcomeScreen");

    $("messagingApp")?.classList.remove("chat-open");
    document.body.classList.remove("chat-open");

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

function renderMessages() {
    const container = $("messageList");
    if (!container) return;

    const version = ++state.renderVersion;
    const wasNearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 180;

    const confirmed = state.messages;
    const confirmedIds = new Set(confirmed.map(message => message.id));
    const combined = [
        ...confirmed,
        ...state.pendingMessages.filter(message =>
            !message.serverId || !confirmedIds.has(message.serverId)
        )
    ];

    const visibleMessages = combined.filter(message =>
        !message.recalled &&
        !(message.hiddenFor || []).includes(state.user.uid)
    );

    container.innerHTML = "";

    if (!visibleMessages.length) {
        const empty = document.createElement("div");
        empty.className = "chat-empty-note";
        empty.innerHTML = "<span>✦</span><strong>This is the beginning</strong><small>Send a thoughtful message to start the conversation.</small>";
        container.appendChild(empty);
    }

    for (const message of visibleMessages) {
        if (version !== state.renderVersion) return;

        const row = document.createElement("div");
        const sent = message.senderId === state.user.uid;
        row.className = `message-row ${sent ? "sent" : "received"}`;
        row.dataset.messageId = message.id;

        const bubble = document.createElement("div");
        bubble.className = "message-bubble";

        renderMessageContent(bubble, message, version);

        const time = document.createElement("span");
        time.className = "message-time";
        time.textContent = message.pending ? "Sending…" : formatTime(message.createdAt);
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
            if (message.pending) return;
            event.preventDefault();
            openMessageMenu(message, event.clientX, event.clientY);
        });
        row.addEventListener("dblclick", () => {
            if (!message.pending) showReactionPicker(message);
        });

        container.appendChild(row);
    }

    if (wasNearBottom || visibleMessages.length <= 1) {
        requestAnimationFrame(() => {
            if (version === state.renderVersion) scrollToBottom();
        });
    }

    observeMessageMedia(container, version);
}

function renderMessageContent(bubble, message, version) {
    if (message.replyTo) {
        const reply = document.createElement("div");
        reply.className = "message-reply-reference";
        reply.textContent = message.replyTo.text || "Replied message";
        bubble.appendChild(reply);
    }

    if (message.type === "text") {
        const text = document.createElement("div");
        text.textContent = message.text || "";
        bubble.appendChild(text);
        return;
    }

    if (message.pending && !message.mediaKey) {
        const pending = document.createElement("div");
        pending.className = "message-media-pending";
        pending.textContent = message.pendingLabel || "Sending attachment…";
        bubble.appendChild(pending);
        return;
    }

    if (!message.mediaKey) {
        const legacy = document.createElement("div");
        legacy.textContent = message.fileName || "Attachment unavailable";
        bubble.appendChild(legacy);
        return;
    }

    const cachedUrl = state.mediaCache.get(message.id);
    if (cachedUrl) {
        appendLoadedMedia(bubble, message, cachedUrl);
        return;
    }

    const placeholder = document.createElement("div");
    placeholder.className = "message-media-placeholder";
    placeholder.textContent = message.type === "image" ? "Loading image…" :
        message.type === "video" ? "Loading video…" :
        message.type === "voice" ? "Loading voice message…" : "Loading attachment…";
    placeholder.dataset.mediaPlaceholder = message.id;
    bubble.appendChild(placeholder);

    // Actual transfer is deferred until the message approaches the viewport.
}

function appendLoadedMedia(bubble, message, objectURL) {
    if (message.type === "image") {
        const image = document.createElement("img");
        image.src = objectURL;
        image.alt = message.fileName || "Shared image";
        image.className = "message-image";
        image.loading = "lazy";
        image.decoding = "async";
        image.style.display = "block";
        image.style.width = "auto";
        image.style.height = "auto";
        image.style.maxWidth = "min(260px, 70vw)";
        image.style.maxHeight = "320px";
        image.style.objectFit = "contain";
        image.style.borderRadius = "12px";
        bubble.appendChild(image);
    } else if (message.type === "video") {
        const video = document.createElement("video");
        video.src = objectURL;
        video.controls = true;
        video.playsInline = true;
        video.preload = "metadata";
        video.className = "message-video";
        video.style.display = "block";
        video.style.width = "min(280px, 70vw)";
        video.style.maxHeight = "320px";
        video.style.objectFit = "contain";
        video.style.borderRadius = "12px";
        bubble.appendChild(video);
    } else if (message.type === "audio" || message.type === "voice") {
        bubble.appendChild(createCustomAudioPlayer(
            objectURL,
            message.type === "voice" ? "Voice message" : "Audio"
        ));
    } else {
        const link = document.createElement("a");
        link.href = objectURL;
        link.download = message.fileName || "attachment";
        link.textContent = `📄 ${message.fileName || "Download document"}`;
        link.className = "message-document";
        bubble.appendChild(link);
    }
}

let messageMediaObserver = null;

function observeMessageMedia(container, version) {
    messageMediaObserver?.disconnect();

    const placeholders = [...container.querySelectorAll("[data-media-placeholder]")];
    if (!placeholders.length) return;

    const startDownload = placeholder => {
        const messageId = placeholder.dataset.mediaPlaceholder;
        const message = [...state.messages, ...state.pendingMessages].find(item => item.id === messageId);
        if (!message || !message.mediaKey) return;

        if (state.mediaCache.has(messageId)) {
            const bubble = placeholder.closest(".message-bubble");
            placeholder.remove();
            if (bubble) appendLoadedMedia(bubble, message, state.mediaCache.get(messageId));
            return;
        }

        if (state.mediaLoads.has(messageId)) {
            state.mediaLoads.get(messageId).then(url => {
                if (!url || !placeholder.isConnected || version !== state.renderVersion) return;
                placeholder.remove();
                const bubble = placeholder.closest(".message-bubble");
                if (bubble) appendLoadedMedia(bubble, message, url);
            });
            return;
        }

        const task = downloadR2Media(message)
            .then(blob => {
                const url = URL.createObjectURL(blob);
                state.objectUrls.push(url);
                state.mediaCache.set(messageId, url);
                return url;
            })
            .catch(error => {
                console.warn("Media download:", error);
                return null;
            })
            .finally(() => state.mediaLoads.delete(messageId));

        state.mediaLoads.set(messageId, task);
        task.then(url => {
            if (!url || !placeholder.isConnected || version !== state.renderVersion) return;
            const bubble = placeholder.closest(".message-bubble");
            placeholder.remove();
            if (bubble) appendLoadedMedia(bubble, message, url);
        });
    };

    if ("IntersectionObserver" in window) {
        messageMediaObserver = new IntersectionObserver(entries => {
            entries.forEach(entry => {
                if (!entry.isIntersecting) return;
                messageMediaObserver.unobserve(entry.target);
                startDownload(entry.target);
            });
        }, { root: container, rootMargin: "500px 0px" });

        placeholders.forEach(item => messageMediaObserver.observe(item));
    } else {
        // Fallback for older WebViews: small batches, not a serial render lock.
        placeholders.slice(-8).forEach(startDownload);
    }
}

function clearMessageMediaCache() {
    messageMediaObserver?.disconnect();
    messageMediaObserver = null;
    state.mediaLoads.clear();
    state.mediaCache.clear();
    revokeObjectUrls();
}

/* =========================================================
   CUSTOM AUDIO PLAYER
========================================================= */

function createCustomAudioPlayer(url, label) {
    const wrapper = document.createElement("div");
    wrapper.className = "iq-audio-player";
    const audio = document.createElement("audio");
    audio.src = url;
    audio.preload = "metadata";

    const play = document.createElement("button");
    play.type = "button";
    play.className = "iq-audio-play";
    play.textContent = "▶";
    play.setAttribute("aria-label", "Play voice message");

    const content = document.createElement("div");
    content.className = "iq-audio-content";

    const title = document.createElement("span");
    title.className = "iq-audio-title";
    title.textContent = label || "Audio message";

    const waveform = document.createElement("button");
    waveform.type = "button";
    waveform.className = "iq-audio-waveform";
    waveform.setAttribute("role", "slider");
    waveform.tabIndex = 0;
    waveform.setAttribute("aria-label", `Seek within ${label || "audio message"}`);
    waveform.setAttribute("aria-valuemin", "0");
    waveform.setAttribute("aria-valuemax", "100");
    waveform.setAttribute("aria-valuenow", "0");

    const heights = [8,13,17,10,21,15,9,19,24,13,17,10,22,15,25,12,18,9,22,14,19,11,24,15,8,20,13,22,11,17,9,20,14,18];
    heights.forEach(height => {
        const bar = document.createElement("span");
        bar.style.setProperty("--bar-height", `${height}px`);
        waveform.appendChild(bar);
    });

    const meta = document.createElement("div");
    meta.className = "iq-audio-meta";
    const elapsed = document.createElement("span");
    const duration = document.createElement("span");
    elapsed.textContent = "0:00";
    duration.textContent = "0:00";
    meta.append(elapsed, duration);

    content.append(title, waveform, meta);
    wrapper.append(play, content, audio);

    const timeLabel = seconds => Number.isFinite(seconds)
        ? `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}` : "0:00";

    const update = () => {
        const ratio = audio.duration ? audio.currentTime / audio.duration : 0;
        const active = Math.round(ratio * heights.length);
        [...waveform.children].forEach((bar, index) => bar.classList.toggle("played", index < active));
        waveform.setAttribute("aria-valuenow", String(Math.round(ratio * 100)));
        elapsed.textContent = timeLabel(audio.currentTime);
    };

    play.addEventListener("click", () => {
        if (audio.paused) {
            document.querySelectorAll(".iq-audio-player audio").forEach(other => {
                if (other !== audio) other.pause();
            });
            audio.play().catch(() => toast("Unable to play this audio."));
        } else audio.pause();
    });

    audio.addEventListener("play", () => {
        play.textContent = "Ⅱ";
        play.setAttribute("aria-label", "Pause voice message");
        wrapper.classList.add("playing");
    });
    audio.addEventListener("pause", () => {
        play.textContent = "▶";
        play.setAttribute("aria-label", "Play voice message");
        wrapper.classList.remove("playing");
    });
    audio.addEventListener("timeupdate", update);
    audio.addEventListener("error", () => {
        wrapper.classList.add("audio-error");
        play.disabled = true;
        play.setAttribute("aria-label", "Audio unavailable");
        title.textContent = "Audio unavailable";
    });
    audio.addEventListener("loadedmetadata", () => duration.textContent = timeLabel(audio.duration));
    audio.addEventListener("ended", () => { audio.currentTime = 0; update(); });

    waveform.addEventListener("click", event => {
        if (!audio.duration) return;
        const rect = waveform.getBoundingClientRect();
        audio.currentTime = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * audio.duration;
        update();
    });
    waveform.addEventListener("keydown", event => {
        if (!audio.duration || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        audio.currentTime = event.key === "Home" ? 0 : event.key === "End" ? audio.duration :
            Math.max(0, Math.min(audio.duration, audio.currentTime + (event.key === "ArrowRight" ? 2 : -2)));
        update();
    });

    return wrapper;
}

/* =========================================================
   CLOUDFLARE R2
========================================================= */

async function fetchMessageMediaWorker(url, options = {}, timeoutMs = 120000) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
        return await fetch(url, {
            ...options,
            cache: "no-store",
            signal: controller.signal
        });
    } catch (error) {
        if (error?.name === "AbortError") {
            throw new Error("The media server took too long to respond. Please try again.");
        }
        throw new Error("Could not reach the media server. Check your connection and try again.");
    } finally {
        clearTimeout(timeoutId);
    }
}

async function readMessageMediaWorkerResponse(response) {
    const responseText = await response.text();

    if (!responseText) return {};

    try {
        return JSON.parse(responseText);
    } catch {
        // Preserve safe server diagnostics such as a missing R2 binding or
        // rejected Android origin instead of hiding them behind a generic error.
        const detail = responseText.trim().replace(/\s+/g, " ").slice(0, 180);
        throw new Error(
            `Media service returned HTTP ${response.status}${detail ? `: ${detail}` : "."}`
        );
    }
}

async function uploadToR2(file, conversationId) {
    if (!state.user) throw new Error("Please sign in again before uploading media.");
    if (!conversationId) throw new Error("The conversation identifier is missing.");

    const token = await state.user.getIdToken();
    const formData = new FormData();
    formData.append("file", file);
    // Keep the Worker-compatible field name used by existing R2 objects.
    formData.append("conversationId", conversationId);

    const response = await fetchMessageMediaWorker(`${MEDIA_WORKER_URL}/upload`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formData
    });

    const result = await readMessageMediaWorkerResponse(response);
    if (!response.ok || result.success !== true || !result.key) {
        throw new Error(result.error || `Media upload failed (HTTP ${response.status}).`);
    }
    return result;
}

async function downloadR2Media(message) {
    if (!state.user) throw new Error("Please sign in again to view this attachment.");
    if (!message?.mediaKey) throw new Error("The attachment key is missing.");

    const token = await state.user.getIdToken();
    const conversationId = message.conversationId || state.activeConversationId;
    if (!conversationId) throw new Error("The conversation identifier is missing.");

    const params = new URLSearchParams({
        conversationId,
        key: message.mediaKey
    });

    const response = await fetchMessageMediaWorker(
        `${MEDIA_WORKER_URL}/download?${params.toString()}`,
        { headers: { Authorization: `Bearer ${token}` } }
    );

    if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || `Media download failed (HTTP ${response.status}).`);
    }
    return response.blob();
}

async function deleteR2Media(message) {
    if (!message?.mediaKey) return;
    if (!state.user) throw new Error("Please sign in again before deleting media.");

    const token = await state.user.getIdToken();
    const conversationId = message.conversationId || state.activeConversationId;
    if (!conversationId) throw new Error("The conversation identifier is missing.");

    const response = await fetchMessageMediaWorker(`${MEDIA_WORKER_URL}/delete`, {
        method: "DELETE",
        headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            conversationId,
            key: message.mediaKey
        })
    });

    const result = await readMessageMediaWorkerResponse(response);
    if (!response.ok || result.success === false) {
        throw new Error(result.error || `Unable to delete media (HTTP ${response.status}).`);
    }
}


/* =========================================================
   SEND MESSAGE
========================================================= */

async function sendTextMessage() {
    const input = $("messageInput");
    const text = input?.value.trim();
    if (!text) return;

    if (text.length > MAX_MESSAGE_LENGTH) {
        toast(`Messages are limited to ${MAX_MESSAGE_LENGTH} characters.`);
        return;
    }

    // Clear the composer immediately; the optimistic bubble appears without waiting for Firestore.
    if (input) {
        input.value = "";
        input.style.height = "auto";
    }

    const sent = await sendMessage({ type: "text", text });
    if (!sent && input && !input.value) {
        input.value = text;
        input.style.height = "auto";
    }
}

async function sendMessage(data, existingPendingId = null) {
    if (!state.activeConversationId || !state.activeContact) {
        toast("Open a conversation first.");
        return false;
    }

    const conversationId = state.activeConversationId;
    const receiverId = state.activeContact.uid;
    const pendingId = existingPendingId || `local-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    let pending = state.pendingMessages.find(item => item.id === pendingId);

    const messageData = {
        senderId: state.user.uid,
        receiverId,
        conversationId,
        type: data.type,
        text: data.text || "",
        createdAt: new Date(),
        pending: true,
        replyTo: state.replyMessage
            ? {
                id: state.replyMessage.id,
                text: state.replyMessage.text || "",
                senderId: state.replyMessage.senderId
            }
            : null
    };

    if (data.mediaKey) {
        messageData.mediaKey = data.mediaKey;
        messageData.fileName = data.fileName || "";
        messageData.fileSize = data.fileSize || 0;
        messageData.mimeType = data.mimeType || "";
    }

    if (pending) {
        Object.assign(pending, messageData, { pending: true });
    } else {
        pending = { id: pendingId, ...messageData };
        state.pendingMessages.push(pending);
    }

    renderMessages();

    try {
        const firestoreData = { ...messageData };
        delete firestoreData.pending;

        const messageReference = await addDoc(
            collection(db, "conversations", conversationId, "messages"),
            {
                ...firestoreData,
                createdAt: serverTimestamp()
            }
        );

        pending.serverId = messageReference.id;
        pending.pending = false;

        // Update preview and unread count without delaying the sender's UI.
        updateDoc(doc(db, "conversations", conversationId), {
            lastMessage: getPreviewForMessage(data),
            lastMessageAt: serverTimestamp(),
            lastSenderId: state.user.uid,
            [`unreadCounts.${receiverId}`]: increment(1)
        }).catch(error => console.warn("Conversation preview update:", error));

        // Push delivery is deliberately fire-and-forget.
        requestMessageNotification(conversationId, messageReference.id)
            .catch(error => console.warn("Push request:", error));

        state.replyMessage = null;
        hide("replyPreview");

        // Keep the local bubble until the listener confirms the saved document.
        if (state.messages.some(item => item.id === messageReference.id)) {
            state.pendingMessages = state.pendingMessages.filter(item => item.id !== pendingId);
        } else {
            pending.id = `local-confirming-${messageReference.id}`;
        }
        renderMessages();
        return true;

    } catch (error) {
        console.error("Send message error:", error);
        state.pendingMessages = state.pendingMessages.filter(item => item.id !== pendingId);
        renderMessages();
        toast("Message could not be sent. Please try again.");
        return false;
    }
}

/* =========================================================
   FILE ATTACHMENTS
========================================================= */

async function sendAttachment(file, type) {
    if (!file) return;

    if (!state.activeConversationId) {
        toast("Open a conversation first.");
        return;
    }

    let maximum = MAX_DOCUMENT_SIZE;

    if (type === "image") maximum = MAX_IMAGE_SIZE;
    if (type === "video") maximum = MAX_VIDEO_SIZE;
    if (type === "audio" || type === "voice") {
        maximum = MAX_AUDIO_SIZE;
    }

    if (file.size > maximum) {
        toast(`This file is too large. Maximum: ${formatFileSize(maximum)}.`);
        return;
    }

    if (
        type === "document" &&
        !ALLOWED_DOCUMENTS.includes(file.type)
    ) {
        toast("This document format is not supported.");
        return;
    }

    const conversationId = state.activeConversationId;
    let uploadedKey = null;
    const pendingId = `local-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const pendingLabel = type === "image" ? "Sending photo…" :
        type === "video" ? "Sending video…" :
        type === "voice" ? "Sending voice message…" :
        type === "audio" ? "Sending audio…" : "Sending document…";

    state.pendingMessages.push({
        id: pendingId,
        senderId: state.user.uid,
        receiverId: state.activeContact?.uid,
        conversationId,
        type,
        text: "",
        pending: true,
        pendingLabel,
        createdAt: new Date()
    });
    renderMessages();

    try {
        const result = await uploadToR2(file, conversationId);
        uploadedKey = result.key;

        const sent = await sendMessage({
            type,
            mediaKey: result.key,
            fileName: file.name,
            fileSize: file.size,
            mimeType: file.type
        }, pendingId);

        if (!sent) {
            try {
                await deleteR2Media({
                    conversationId,
                    mediaKey: uploadedKey
                });
            } catch (cleanupError) {
                console.error("R2 cleanup after failed send:", cleanupError);
            }

            return;
        }

        hide("attachmentOverlay");
        hide("attachmentPreview");

        toast("Attachment sent.");

    } catch (error) {
        console.error("Attachment upload:", error);

        state.pendingMessages = state.pendingMessages.filter(item => item.id !== pendingId);
        renderMessages();

        if (uploadedKey) {
            try {
                await deleteR2Media({
                    conversationId,
                    mediaKey: uploadedKey
                });
            } catch (cleanupError) {
                console.error("R2 cleanup error:", cleanupError);
            }
        }

        toast(error.message || "Attachment upload failed.");
    }
}


/* =========================================================
   VOICE NOTES
========================================================= */

function stopVoiceWaveAnimation() {
    if (state.voiceWaveFrame) {
        cancelAnimationFrame(state.voiceWaveFrame);
        state.voiceWaveFrame = 0;
    }
    if (state.voiceAudioContext) {
        const context = state.voiceAudioContext;
        state.voiceAudioContext = null;
        state.voiceAnalyser = null;
        context.close().catch(() => {});
    }
}

function resetVoiceRecordingUI(status = "Connected") {
    stopVoiceWaveAnimation();
    $("voiceNoteButton")?.classList.remove("recording");
    $("recordVoiceButton")?.classList.remove("recording");
    $("voiceRecordingIndicator")?.remove();
    setText("contactStatus", status);
}

function showVoiceRecordingWave() {
    const button = $("voiceNoteButton");
    const composer = document.querySelector(".composer-area");
    if (!composer) return;

    let indicator = $("voiceRecordingIndicator");
    if (!indicator) {
        indicator = document.createElement("div");
        indicator.id = "voiceRecordingIndicator";
        indicator.className = "voice-recording-indicator";
        indicator.setAttribute("role", "status");
        indicator.innerHTML = `
            <span class="recording-live-dot"></span>
            <strong>Recording</strong>
            <span class="recording-wave" aria-label="Live audio waveform">${Array.from({length:28}, () => "<i></i>").join("")}</span>
            <small class="recording-duration">0:00</small>
            <small class="recording-hint">Release to send</small>
        `;
        composer.insertBefore(indicator, composer.firstChild);
    }

    indicator.classList.add("visible");
    button?.classList.add("recording");
    $("recordVoiceButton")?.classList.add("recording");
    setText("contactStatus", "Recording…");

    const bars = [...indicator.querySelectorAll(".recording-wave i")];
    const duration = indicator.querySelector(".recording-duration");
    const startedAt = state.recordingStartedAt || Date.now();

    const tick = () => {
        if (!state.recorder || state.recorder.state !== "recording") return;

        if (duration) {
            const seconds = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
            duration.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
        }

        const analyser = state.voiceAnalyser;
        if (analyser) {
            const samples = new Uint8Array(analyser.fftSize);
            analyser.getByteTimeDomainData(samples);
            const step = Math.max(1, Math.floor(samples.length / bars.length));
            bars.forEach((bar, index) => {
                let energy = 0;
                for (let j = index * step; j < Math.min(samples.length, (index + 1) * step); j++) {
                    energy += Math.abs(samples[j] - 128);
                }
                const level = energy / step / 128;
                const height = Math.max(4, Math.min(28, 4 + level * 90));
                bar.style.height = `${height}px`;
                bar.style.opacity = String(.48 + Math.min(.52, level));
            });
        }
        state.voiceWaveFrame = requestAnimationFrame(tick);
    };
    stopVoiceWaveAnimation();
    tick();
}

function stopRecordingStream() {
    stopVoiceWaveAnimation();
    if (state.recordingStream) {
        state.recordingStream.getTracks().forEach(track => track.stop());
        state.recordingStream = null;
    }
    $("voiceNoteButton")?.classList.remove("recording");
    $("recordVoiceButton")?.classList.remove("recording");
}

async function startVoiceRecording() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        resetVoiceRecordingUI("Connected");
        toast("Voice recording is not supported here.");
        return;
    }

    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true
            }
        });

        // The user may have released while the microphone permission prompt was open.
        if (!state.voicePressHeld) {
            stream.getTracks().forEach(track => track.stop());
            resetVoiceRecordingUI("Connected");
            return;
        }

        state.recordingStream = stream;
        state.recorderChunks = [];

        const options = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
            ? { mimeType: "audio/webm;codecs=opus" }
            : undefined;

        const recorder = new MediaRecorder(stream, options);
        state.recorder = recorder;

        recorder.ondataavailable = event => {
            if (event.data?.size > 0) state.recorderChunks.push(event.data);
        };

        recorder.onerror = event => {
            console.error("Voice recorder error:", event.error || event);
            resetVoiceRecordingUI("Connected");
            stopRecordingStream();
            toast("Voice recording encountered a problem.");
        };

        recorder.onstop = async () => {
            const blob = new Blob(state.recorderChunks, {
                type: recorder.mimeType || "audio/webm"
            });

            stopRecordingStream();

            try {
                if (!blob.size) return;

                const file = new File(
                    [blob],
                    `voice-${Date.now()}.webm`,
                    { type: blob.type }
                );
                await sendAttachment(file, "voice");
            } finally {
                state.recorderChunks = [];
                state.recorder = null;
                resetVoiceRecordingUI("Connected");
            }
        };

        recorder.start(120);
        state.recordingStartedAt = Date.now();

        // Use the live microphone signal to drive the waveform where Web Audio is available.
        try {
            const AudioContextClass = window.AudioContext || window.webkitAudioContext;
            if (AudioContextClass) {
                const context = new AudioContextClass();
                const source = context.createMediaStreamSource(stream);
                const analyser = context.createAnalyser();
                analyser.fftSize = 256;
                analyser.smoothingTimeConstant = 0.72;
                source.connect(analyser);
                state.voiceAudioContext = context;
                state.voiceAnalyser = analyser;
            }
        } catch (audioError) {
            console.warn("Live waveform analyser unavailable:", audioError);
        }

        showVoiceRecordingWave();

        // Covers a very quick release while getUserMedia/MediaRecorder was initializing.
        if (!state.voicePressHeld && recorder.state === "recording") {
            stopVoiceRecording();
        }

    } catch (error) {
        console.error(error);
        stopRecordingStream();
        state.recorder = null;
        resetVoiceRecordingUI("Connected");
        toast("Microphone permission was not granted.");
    }
}

function stopVoiceRecording() {
    state.voicePressHeld = false;

    // Remove the recording UI immediately on release, not after the upload completes.
    $("voiceRecordingIndicator")?.remove();
    $("voiceNoteButton")?.classList.remove("recording");
    $("recordVoiceButton")?.classList.remove("recording");
    setText("contactStatus", "Sending voice message…");
    stopVoiceWaveAnimation();

    if (state.recorder && state.recorder.state !== "inactive") {
        state.recorder.stop();
    } else {
        stopRecordingStream();
        resetVoiceRecordingUI("Connected");
    }
}

/* =========================================================
   REPLY
========================================================= */

function replyToMessage(message) {
    state.replyMessage = message;

    setText(
        "replySender",
        message.senderId === state.user.uid
            ? "You"
            : state.activeContact?.displayName || "Contact"
    );

    setText(
        "replyText",
        message.text || message.fileName || "Attachment"
    );

    show("replyPreview");
    hide("messageOptions");

    $("messageInput")?.focus();
}


/* =========================================================
   MESSAGE MENU
========================================================= */

function openMessageMenu(message, x, y) {
    if (message.recalled) return;

    state.selectedMessage = message;

    const menu = $("messageOptions");
    if (!menu) return;

    const width = 230;
    const height = 340;

    menu.style.left =
        `${Math.max(10, Math.min(x, innerWidth - width - 10))}px`;

    menu.style.top =
        `${Math.max(10, Math.min(y, innerHeight - height - 10))}px`;

    const isMine = message.senderId === state.user.uid;

    const editButton = menu.querySelector('[data-action="edit"]');
    const recallButton = menu.querySelector('[data-action="recall"]');

    if (editButton) {
        editButton.hidden = !isMine || message.type !== "text";
    }

    if (recallButton) {
        recallButton.hidden = !isMine;
    }

    show("messageOptions");
}

async function handleMessageAction(action) {
    const message = state.selectedMessage;
    if (!message) return;

    hide("messageOptions");

    try {
        switch (action) {
            case "reply":
                replyToMessage(message);
                break;

            case "copy":
                await navigator.clipboard.writeText(
                    message.text || message.fileName || ""
                );
                toast("Copied.");
                break;

            case "pin":
                await pinMessage(message);
                break;

            case "edit":
                await editMessage(message);
                break;

            case "recall":
                await recallMessage(message);
                break;

            case "delete":
                await deleteMessageForMe(message);
                break;

            case "forward":
                await forwardMessage(message);
                break;
        }
    } catch (error) {
        console.error("Message action:", error);
        toast("That action could not be completed.");
    }
}

async function editMessage(message) {
    if (message.senderId !== state.user.uid || message.type !== "text") {
        return;
    }

    const updated = prompt(
        "Edit your message:",
        message.text || ""
    );

    if (updated === null) return;

    const text = updated.trim();

    if (!text || text.length > MAX_MESSAGE_LENGTH) {
        toast("Please enter a valid message.");
        return;
    }

    await updateDoc(getMessageDocumentRef(message), {
        text,
        edited: true,
        editedAt: serverTimestamp()
    });

    toast("Message updated.");
}


/* =========================================================
   RECALL MESSAGE FOR EVERYONE
========================================================= */

async function recallMessage(message) {
    if (!confirm("Recall this message for everyone?")) return;

    if (message.senderId !== state.user.uid) {
        toast("You can only recall your own messages.");
        return;
    }

    if (message.recalled) return;

    const mediaKey = message.mediaKey || null;
    const conversationId =
        message.conversationId || state.activeConversationId;

    try {
        await updateDoc(getMessageDocumentRef(message), {
            recalled: true,
            text: "",
            mediaKey: null,
            recalledAt: serverTimestamp()
        });

        const remaining = state.messages.filter(item =>
            item.id !== message.id &&
            !item.recalled &&
            !(item.hiddenFor || []).includes(state.user.uid)
        );

        const latest = remaining.length
            ? remaining[remaining.length - 1]
            : null;

        try {
            await updateDoc(
                doc(db, "conversations", conversationId),
                {
                    lastMessage: getPreviewForMessage(latest),
                    lastMessageAt:
                        latest?.createdAt || serverTimestamp(),
                    lastSenderId: latest?.senderId || ""
                }
            );
        } catch (previewError) {
            console.warn(
                "Conversation preview update:",
                previewError
            );
        }

        if (mediaKey) {
            try {
                await deleteR2Media({
                    conversationId,
                    mediaKey
                });
            } catch (storageError) {
                console.error(
                    "Recalled media cleanup failed:",
                    storageError
                );

                toast("Message recalled, but media cleanup failed.");
                return;
            }
        }

        toast("Message recalled.");

    } catch (error) {
        console.error("RECALL FIRESTORE ERROR:", error);

        toast(
            "Recall failed: " +
            (error.code || error.message || "Unknown error")
        );
    }
}


/* =========================================================
   DELETE FOR ME
========================================================= */

async function deleteMessageForMe(message) {
    if (!confirm("Hide this message from your chat?")) return;

    await updateDoc(getMessageDocumentRef(message), {
        hiddenFor: arrayUnion(state.user.uid)
    });

    toast("Message hidden from your view.");
}


/* =========================================================
   REACTIONS
========================================================= */

async function addReaction(message, emoji) {
    try {
        await updateDoc(getMessageDocumentRef(message), {
            [`reactions.${state.user.uid}`]: emoji
        });
    } catch (error) {
        console.error(error);
        toast("Unable to add reaction.");
    }
}

function showReactionPicker(message) {
    const existing = document.querySelector(".reaction-picker");
    existing?.remove();

    const picker = document.createElement("div");
    picker.className = "reaction-picker";

    picker.innerHTML = REACTIONS.map(emoji => `
        <button type="button" data-emoji="${emoji}">
            ${emoji}
        </button>
    `).join("");

    document.body.appendChild(picker);

    picker.style.position = "fixed";
    picker.style.left = "50%";
    picker.style.top = "50%";
    picker.style.transform = "translate(-50%,-50%)";
    picker.style.zIndex = "300";
    picker.style.padding = "12px";
    picker.style.borderRadius = "15px";
    picker.style.background = "#102443";
    picker.style.border = "1px solid #d8b66e";
    picker.style.display = "flex";
    picker.style.gap = "8px";

    picker.querySelectorAll("button").forEach(button => {
        button.addEventListener("click", async () => {
            await addReaction(message, button.dataset.emoji);
            picker.remove();
        });
    });

    setTimeout(() => {
        const closePicker = event => {
            if (!picker.contains(event.target)) {
                picker.remove();
                document.removeEventListener("click", closePicker);
            }
        };

        document.addEventListener("click", closePicker);
    }, 100);
}


/* =========================================================
   FORWARD MESSAGE
========================================================= */

async function forwardMessage(message) {
    if (message.recalled) {
        toast("This message is no longer available.");
        return;
    }

    const targetId = prompt(
        "Enter the conversation ID to forward this message to:"
    );

    if (!targetId) return;

    const cleanTargetId = targetId.trim();

    const targetSnapshot = await getDoc(
        doc(db, "conversations", cleanTargetId)
    );

    if (!targetSnapshot.exists()) {
        toast("That conversation was not found.");
        return;
    }

    const target = targetSnapshot.data();

    if (!(target.participants || []).includes(state.user.uid)) {
        toast("You are not a participant in that conversation.");
        return;
    }

    let mediaKey = null;

    if (message.mediaKey) {
        const blob = await downloadR2Media(message);

        const file = new File(
            [blob],
            message.fileName || "forwarded-file",
            { type: message.mimeType || blob.type }
        );

        const uploaded = await uploadToR2(file, cleanTargetId);
        mediaKey = uploaded.key;
    }

    const otherUid = (target.participants || [])
        .find(uid => uid !== state.user.uid);

    const forwarded = {
        senderId: state.user.uid,
        receiverId: otherUid,
        conversationId: cleanTargetId,
        type: message.type,
        text: message.text || "",
        createdAt: serverTimestamp(),
        forwarded: true,
        replyTo: null
    };

    if (mediaKey) {
        forwarded.mediaKey = mediaKey;
        forwarded.fileName = message.fileName || "";
        forwarded.fileSize = message.fileSize || 0;
        forwarded.mimeType = message.mimeType || "";
    }

    const forwardedReference = await addDoc(
        collection(db, "conversations", cleanTargetId, "messages"),
        forwarded
    );

    await updateDoc(
        doc(db, "conversations", cleanTargetId),
        {
            lastMessage: getPreviewForMessage(message),
            lastMessageAt: serverTimestamp(),
            lastSenderId: state.user.uid,
            [`unreadCounts.${otherUid}`]: increment(1)
        }
    );

    await requestMessageNotification(
        cleanTargetId,
        forwardedReference.id
    );

    toast("Message forwarded.");
}


/* =========================================================
   PEOPLE SEARCH
========================================================= */

async function openPeopleSearch() {
    // New conversations now use a dedicated full-page member finder.
    window.location.href = "./new-conversation.html";
}


/* =========================================================
   START OR REUSE CONVERSATION
========================================================= */

async function startConversation(person) {
    if (!person?.uid || !state.user) {
        toast("Unable to identify this user.");
        return false;
    }

    if (person.uid === state.user.uid) {
        toast("You cannot start a conversation with yourself.");
        return false;
    }

    const ids = [state.user.uid, person.uid].sort();
    const conversationId = ids.join("_");

    const conversationRef = doc(
        db,
        "conversations",
        conversationId
    );

    try {
        let conversationSnapshot = await getDoc(conversationRef);

        if (!conversationSnapshot.exists()) {
            const names = {
                [state.user.uid]: currentUserName(),
                [person.uid]: getContactName(person)
            };

            const usernames = {
                [state.user.uid]: state.profile?.username || "",
                [person.uid]: person.username || ""
            };

            const photos = {
                [state.user.uid]: getContactPhoto(state.profile),
                [person.uid]: getContactPhoto(person)
            };

            await setDoc(conversationRef, {
                participants: ids,

                participantNames: names,
                participantUsernames: usernames,
                participantPhotos: photos,

                lastMessage: "",
                lastMessageAt: serverTimestamp(),

                unreadCounts: {
                    [state.user.uid]: 0,
                    [person.uid]: 0
                },

                createdAt: serverTimestamp(),

                hiddenBy: [],
                pinnedBy: [],
                mutedBy: []
            });

            conversationSnapshot = await getDoc(conversationRef);
        }

        if (!conversationSnapshot.exists()) {
            throw new Error("Conversation document was not created.");
        }

        const conversation = {
            id: conversationId,
            ...conversationSnapshot.data()
        };

        const index = state.conversations.findIndex(
            item => item.id === conversationId
        );

        if (index === -1) {
            state.conversations.unshift(conversation);
        } else {
            state.conversations[index] = conversation;
        }

        const opened = await openConversation(conversationId);

        return opened;

    } catch (error) {
        console.error("Start conversation:", error);
        console.error("Error code:", error.code);

        if (error.code === "permission-denied") {
            toast("Permission denied. Check your Firestore conversation rules.");
        } else {
            toast("Unable to start this conversation. Please try again.");
        }

        return false;
    }
}


/* =========================================================
   ANDROID NOTIFICATION INLINE REPLY
========================================================= */

async function consumePendingNotificationReply() {
    if (consumePendingNotificationReply.busy || !state.user) return false;

    const bridge = window.Capacitor?.Plugins?.IqranixCallBridge;
    if (!bridge || typeof bridge.getPendingMessageReply !== "function") return false;

    consumePendingNotificationReply.busy = true;

    try {
        if (typeof bridge.peekPendingMessageReply === "function") {
            const pending = await bridge.peekPendingMessageReply();
            if (pending?.pending && pending.groupId) {
                const target = new URL("./group.html", window.location.href);
                target.searchParams.set("iqranixNotificationReply", "1");
                target.searchParams.set("iqranixGroupId", pending.groupId);
                window.location.replace(target.toString());
                return false;
            }
        }

        const reply = await bridge.getPendingMessageReply();
        if (!reply?.pending || !reply.conversationId || !reply.text) return false;

        const conversationId = String(reply.conversationId);
        let conversation = state.conversations.find(item => item.id === conversationId);

        if (!conversation) {
            const snapshot = await getDoc(doc(db, "conversations", conversationId));
            if (!snapshot.exists()) throw new Error("This conversation is no longer available.");

            conversation = { id: snapshot.id, ...snapshot.data() };
            if (!Array.isArray(conversation.participants) ||
                !conversation.participants.includes(state.user.uid)) {
                throw new Error("You no longer have access to this conversation.");
            }

            state.conversations.unshift(conversation);
        }

        if (!Array.isArray(conversation.participants) ||
            !conversation.participants.includes(state.user.uid)) {
            throw new Error("You no longer have access to this conversation.");
        }

        const opened = await openConversation(conversationId);
        if (!opened) throw new Error("Could not open the conversation.");

        const text = String(reply.text).trim().slice(0, MAX_MESSAGE_LENGTH);
        const sent = await sendMessage({ type: "text", text });

        if (!sent) {
            const input = $("messageInput");
            if (input) {
                input.value = text;
                input.focus();
            }
            toast("Your reply is ready in the composer. Tap Send when your connection is restored.");
        }

        const url = new URL(window.location.href);
        url.searchParams.delete("iqranixNotificationReply");
        url.searchParams.delete("iqranixConversationId");
        window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
        return sent;

    } catch (error) {
        console.error("[IQRANIX] Notification reply:", error);
        toast(error?.message || "Unable to send the notification reply.");
        return false;

    } finally {
        consumePendingNotificationReply.busy = false;
    }
}

window.addEventListener("focus", consumePendingNotificationReply);
document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") consumePendingNotificationReply();
});


/* =========================================================
   DIRECT CHAT FROM MEMBER PROFILE
   Supports messages.html?uid=USER_ID
========================================================= */

async function openConversationFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const targetUid = params.get("uid");

    // No UID means this is a normal Messages page visit.
    if (!targetUid) return;

    if (targetUid === state.user.uid) {
        toast("You cannot message yourself.");
        return;
    }

    try {
        const personSnapshot = await getDoc(
            doc(db, "users", targetUid)
        );

        if (!personSnapshot.exists()) {
            toast("This member could not be found.");
            return;
        }

        const person = {
            uid: personSnapshot.id,
            ...personSnapshot.data()
        };

        // Create or retrieve the conversation and open it.
        const opened = await startConversation(person);

        // Only remove the URL parameter after the chat opens successfully.
        if (!opened) return;

        const currentUrl = new URL(window.location.href);
        currentUrl.searchParams.delete("uid");

        window.history.replaceState(
            {},
            document.title,
            currentUrl.pathname +
            currentUrl.search +
            currentUrl.hash
        );

    } catch (error) {
        console.error("Direct member chat error:", error);
        toast("Unable to open this member's conversation.");
    }
}


/* =========================================================
   CONVERSATION OPTIONS SHEET
========================================================= */

function showConversationOptions() {
    if (!state.activeConversationId || !state.activeConversation) {
        toast("Open a conversation first.");
        return;
    }

    updateConversationOptionsLabels(state.activeConversation);
    show("conversationOptionsOverlay");

    $("closeConversationOptions")?.focus();
}

function hideConversationOptions() {
    hide("conversationOptionsOverlay");
}

function updateConversationOptionsLabels(conversation) {
    if (!conversation || !state.user) return;

    const uid = state.user.uid;

    const pinned = (conversation.pinnedBy || []).includes(uid);
    const muted = (conversation.mutedBy || []).includes(uid);

    setText(
        "pinConversationLabel",
        pinned ? "Unpin conversation" : "Pin conversation"
    );

    setText(
        "muteConversationLabel",
        muted ? "Unmute notifications" : "Mute notifications"
    );
}

async function handleConversationOption(action) {
    if (!state.activeConversationId || !state.activeConversation) {
        hideConversationOptions();
        return;
    }

    const conversationId = state.activeConversationId;
    const conversation = state.activeConversation;
    const uid = state.user.uid;

    const conversationRef = doc(
        db,
        "conversations",
        conversationId
    );

    try {
        if (action === "pin") {
            const pinned = (conversation.pinnedBy || []).includes(uid);

            await updateDoc(conversationRef, {
                pinnedBy: pinned
                    ? (conversation.pinnedBy || []).filter(id => id !== uid)
                    : arrayUnion(uid)
            });

            const updated = {
                ...conversation,
                pinnedBy: pinned
                    ? (conversation.pinnedBy || []).filter(id => id !== uid)
                    : [...(conversation.pinnedBy || []), uid]
            };

            state.activeConversation = updated;
            updateConversationOptionsLabels(updated);

            toast(pinned
                ? "Conversation unpinned."
                : "Conversation pinned."
            );

            return;
        }

        if (action === "mute") {
            const muted = (conversation.mutedBy || []).includes(uid);

            await updateDoc(conversationRef, {
                mutedBy: muted
                    ? (conversation.mutedBy || []).filter(id => id !== uid)
                    : arrayUnion(uid)
            });

            const updated = {
                ...conversation,
                mutedBy: muted
                    ? (conversation.mutedBy || []).filter(id => id !== uid)
                    : [...(conversation.mutedBy || []), uid]
            };

            state.activeConversation = updated;
            updateConversationOptionsLabels(updated);

            toast(muted
                ? "Notifications unmuted."
                : "Conversation muted."
            );

            return;
        }

        if (action === "hide") {
            const confirmed = confirm(
                "Hide this conversation from your messages list?"
            );

            if (!confirmed) return;

            await updateDoc(conversationRef, {
                hiddenBy: arrayUnion(uid)
            });

            hideConversationOptions();
            toast("Conversation hidden.");
            closeChatListener();

            return;
        }

    } catch (error) {
        console.error("Conversation option error:", error);
        toast("Unable to update conversation.");
    }
}


/* =========================================================
   TABS
========================================================= */

function handleTabs(tab) {
    if (tab === "chats") {
        setText("listTitle", "Messages");
        setText("conversationSectionLabel", "RECENT CONVERSATIONS");
        renderConversationList();
        return;
    }
    if (tab === "groups") {
        window.location.href = "group.html";
        return;
    }
    if (tab === "blocked") {
        setText("listTitle", "Blocked");
        setText("conversationSectionLabel", "BLOCKED MEMBERS");
        renderBlockedMembers();
    }
}

async function renderBlockedMembers() {
    const container = $("conversationList");
    if (!container || !state.user) return;
    hide("conversationLoading");
    hide("conversationEmpty");
    container.innerHTML = "";
    setText("conversationCount", "…");
    try {
        const snapshot = await getDocs(collection(db, "blocks", state.user.uid, "users"));
        if (!document.querySelector('[data-tab="blocked"]')?.classList.contains("active")) return;
        const people = await Promise.all(snapshot.docs.map(async item => {
            const userSnapshot = await getDoc(doc(db, "users", item.id));
            const profile = userSnapshot.exists() ? userSnapshot.data() : {};
            return { name: getContactName(profile), photo: getContactPhoto(profile) };
        }));
        setText("conversationCount", people.length);
        if (!people.length) {
            container.innerHTML = '<div class="blocked-empty"><span>◎</span><strong>No blocked members</strong><small>Members you block will appear here.</small></div>';
            return;
        }
        people.forEach(person => {
            const row = document.createElement("div");
            row.className = "conversation-item blocked-member-item";
            row.innerHTML = `<div class="conversation-avatar">${person.photo ? `<img src="${escapeHTML(person.photo)}" alt="">` : `<span>${escapeHTML(initials(person.name))}</span>`}</div><div class="conversation-info"><div class="conversation-topline"><strong>${escapeHTML(person.name)}</strong><span>Blocked</span></div><div class="conversation-bottomline"><p>This member is blocked</p></div></div>`;
            container.appendChild(row);
        });
    } catch (error) {
        console.error("Blocked members error:", error);
        setText("conversationCount", "0");
        container.innerHTML = '<div class="blocked-empty"><strong>Unable to load blocked members</strong><small>Please check your connection and try again.</small></div>';
    }
}
function bindTabButtons() {
    document.querySelectorAll("[data-tab]").forEach(button => {
        button.addEventListener("click", () => {
            document.querySelectorAll("[data-tab]").forEach(item => {
                item.classList.remove("active");
            });

            button.classList.add("active");
            handleTabs(button.dataset.tab);
        });
    });
}


/* =========================================================
   CALLING
   All calling is handled exclusively by messages-livekit.js.
========================================================= */


/* =========================================================
   ATTACHMENT MENU
========================================================= */

function openAttachmentMenu() {
    show("attachmentOverlay");
}

function closeAttachmentMenu() {
    hide("attachmentOverlay");
}

function openFilePicker(inputId) {
    closeAttachmentMenu();
    $(inputId)?.click();
}


/* =========================================================
   EVENT HANDLERS
========================================================= */

function bindEvents() {
    bindTabButtons();

    $("sendMessageButton")?.addEventListener(
        "click",
        sendTextMessage
    );

    $("messageInput")?.addEventListener("keydown", event => {
        if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            sendTextMessage();
        }
    });

    $("messageInput")?.addEventListener("input", event => {
        event.target.style.height = "auto";
        event.target.style.height =
            `${Math.min(event.target.scrollHeight, 120)}px`;
    });

    $("backToConversations")?.addEventListener(
        "click",
        closeChatListener
    );

    $("newMessageButton")?.addEventListener(
        "click",
        openPeopleSearch
    );

    $("startConversationButton")?.addEventListener("click", () => {
        if (state.conversationsError) {
            state.conversationsError = false;
            state.conversationsLoaded = false;
            listenToConversations();
            return;
        }
        openPeopleSearch();
    });

    $("conversationSearch")?.addEventListener(
        "input",
        renderConversationList
    );

    $("attachmentButton")?.addEventListener(
        "click",
        openAttachmentMenu
    );

    $("closeAttachmentSheet")?.addEventListener(
        "click",
        closeAttachmentMenu
    );

    $("attachmentOverlay")?.addEventListener("click", event => {
        if (event.target === $("attachmentOverlay")) {
            closeAttachmentMenu();
        }
    });

    $("selectImageButton")?.addEventListener(
        "click",
        () => openFilePicker("imageInput")
    );

    $("selectVideoButton")?.addEventListener(
        "click",
        () => openFilePicker("videoInput")
    );

    $("selectDocumentButton")?.addEventListener(
        "click",
        () => openFilePicker("documentInput")
    );

    $("selectAudioButton")?.addEventListener(
        "click",
        () => openFilePicker("audioInput")
    );

    $("imageInput")?.addEventListener("change", event => {
        sendAttachment(event.target.files[0], "image");
        event.target.value = "";
    });

    $("videoInput")?.addEventListener("change", event => {
        sendAttachment(event.target.files[0], "video");
        event.target.value = "";
    });

    $("documentInput")?.addEventListener("change", event => {
        sendAttachment(event.target.files[0], "document");
        event.target.value = "";
    });

    $("audioInput")?.addEventListener("change", event => {
        sendAttachment(event.target.files[0], "audio");
        event.target.value = "";
    });

    const voiceButton = $("voiceNoteButton");
    if (voiceButton) {
        const beginHold = event => {
            if (event.type === "keydown" && ![" ", "Enter"].includes(event.key)) return;
            if (event.type === "keydown" && event.repeat) return;
            if (state.voicePressHeld) return;
            event.preventDefault();
            state.voicePressHeld = true;
            if (event.type === "pointerdown" && voiceButton.setPointerCapture) {
                try { voiceButton.setPointerCapture(event.pointerId); } catch {}
            }
            voiceButton.classList.add("recording");
            setText("contactStatus", "Recording voice message… release to send");
            startVoiceRecording();
        };

        const finishHold = event => {
            if (event.type === "keyup" && ![" ", "Enter"].includes(event.key)) return;
            if (!state.voicePressHeld) return;
            event.preventDefault();
            state.voicePressHeld = false;
            stopVoiceRecording();
        };

        voiceButton.addEventListener("pointerdown", beginHold);
        voiceButton.addEventListener("pointerup", finishHold);
        voiceButton.addEventListener("pointercancel", finishHold);
        voiceButton.addEventListener("lostpointercapture", finishHold);
        voiceButton.addEventListener("keydown", beginHold);
        voiceButton.addEventListener("keyup", finishHold);
        voiceButton.addEventListener("contextmenu", event => event.preventDefault());
    }

    $("cancelReply")?.addEventListener("click", () => {
        state.replyMessage = null;
        hide("replyPreview");
    });

    $("chatMoreButton")?.addEventListener(
        "click",
        showConversationOptions
    );

    $("closeConversationOptions")?.addEventListener(
        "click",
        hideConversationOptions
    );

    $("conversationOptionsOverlay")?.addEventListener("click", event => {
        if (event.target === $("conversationOptionsOverlay")) {
            hideConversationOptions();
        }
    });

    $("conversationOptionsSheet")?.addEventListener("click", event => {
        event.stopPropagation();
    });

    document.querySelectorAll("[data-conversation-action]").forEach(button => {
        button.addEventListener("click", () => {
            handleConversationOption(
                button.dataset.conversationAction
            );
        });
    });

    $("closePinnedMessage")?.addEventListener("click", () => {
        hide("pinnedMessage");
    });

    $("messageOptions")?.addEventListener("click", event => {
        const button = event.target.closest("[data-action]");
        if (!button) return;

        handleMessageAction(button.dataset.action);
    });

    $("messageList")?.addEventListener("click", event => {
        const row = event.target.closest(".message-row");
        if (!row) return;

        if (event.target.closest("img, video, audio, a, button, input")) {
            return;
        }

        const message = state.messages.find(
            item => item.id === row.dataset.messageId
        );

        if (message) {
            state.selectedMessage = message;
        }
    });

    // Call audio-output menu. Existing LiveKit speaker control remains bound by messages-livekit.js.
    const callAudioMenu = $("callAudioMenu");
    const callAudioMenuButton = $("callAudioMenuButton");
    callAudioMenuButton?.addEventListener("click", () => {
        if (!callAudioMenu) return;
        callAudioMenu.hidden = !callAudioMenu.hidden;
        callAudioMenuButton.setAttribute("aria-expanded", String(!callAudioMenu.hidden));
    });

    $("bluetoothAudioButton")?.addEventListener("click", async () => {
        try {
            if (!navigator.mediaDevices?.selectAudioOutput) {
                toast("Connect your Bluetooth headset in your phone's Bluetooth settings, then choose it as the call audio device.");
                return;
            }
            const device = await navigator.mediaDevices.selectAudioOutput();
            const mediaElements = [
                ...document.querySelectorAll("#callRemoteAudioContainer audio, #remoteVideo")
            ];
            let applied = 0;
            for (const media of mediaElements) {
                if (typeof media.setSinkId === "function") {
                    await media.setSinkId(device.deviceId);
                    applied++;
                }
            }
            toast(applied ? `Audio output set to ${device.label || "selected device"}.` :
                "This browser does not allow changing the call audio output directly. Use your phone's audio routing controls.");
        } catch (error) {
            if (error?.name !== "NotAllowedError") console.warn("Audio output selection:", error);
            if (error?.name === "NotAllowedError") toast("Audio device selection was cancelled.");
        }
        if (callAudioMenu) callAudioMenu.hidden = true;
        callAudioMenuButton?.setAttribute("aria-expanded", "false");
    });

    document.addEventListener("click", event => {
        if (callAudioMenu && !callAudioMenu.hidden &&
            !callAudioMenu.contains(event.target) &&
            !callAudioMenuButton?.contains(event.target)) {
            callAudioMenu.hidden = true;
            callAudioMenuButton?.setAttribute("aria-expanded", "false");
        }
    });

    // Call buttons and call controls are bound by messages-livekit.js.

    $("searchFilterButton")?.addEventListener("click", () => {
        toast("Search currently filters conversation names.");
    });

    document.addEventListener("click", event => {
        const menu = $("messageOptions");

        if (
            menu &&
            !menu.hidden &&
            !menu.contains(event.target) &&
            !event.target.closest(".message-row")
        ) {
            hide("messageOptions");
        }
    });

    document.addEventListener("keydown", event => {
        if (event.key === "Escape") {
            hide("messageOptions");
            hide("attachmentOverlay");
            hide("incomingCallOverlay");
            hideConversationOptions();
        }
    });

    document.addEventListener("visibilitychange", () => {
        if (document.hidden && state.voicePressHeld) {
            state.voicePressHeld = false;
            stopVoiceRecording();
        }
    });

    window.addEventListener("beforeunload", () => {
        stopVoiceWaveAnimation();
        state.conversationUnsubscribe?.();
        state.messageUnsubscribe?.();

        if (state.recordingStream) {
            state.recordingStream.getTracks().forEach(track => track.stop());
        }

        revokeObjectUrls();
    });
}


/* =========================================================
   INITIAL UI STATE
========================================================= */

hide("activeChat");
show("welcomeScreen");

hide("attachmentOverlay");
hide("callOverlay");
hide("incomingCallOverlay");
hide("messageOptions");
hide("replyPreview");
hide("attachmentPreview");
hide("pinnedMessage");
hide("messageLoading");
hide("conversationEmpty");
hide("conversationOptionsOverlay");


/* =====================================================
   IQRANIX — VOICE RECORDING WAVE ANIMATION
===================================================== */

function setupVoiceWaveAnimation() {
    const button = document.getElementById("recordVoiceButton");

    if (!button || button.dataset.waveReady === "true") return;

    button.dataset.waveReady = "true";

    const wave = document.createElement("div");
    wave.className = "iq-voice-wave";
    wave.hidden = true;
    wave.setAttribute("aria-label", "Voice recording in progress");

    for (let i = 0; i < 8; i++) {
        wave.appendChild(document.createElement("span"));
    }

    button.insertAdjacentElement("afterend", wave);

    function updateWave() {
        const recording = button.classList.contains("recording");

        wave.hidden = !recording;
        button.setAttribute("aria-pressed", String(recording));
    }

    const observer = new MutationObserver(updateWave);

    observer.observe(button, {
        attributes: true,
        attributeFilter: ["class"]
    });

    updateWave();
}

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", setupVoiceWaveAnimation, {
        once: true
    });
} else {
    setupVoiceWaveAnimation();
}

/* IQRANIX MESSAGES — paired with the complete redesigned messages.html/css. */
