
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

    selectedMessage: null,
    replyMessage: null,
    selectedFile: null,

    objectUrls: [],

    recorder: null,
    recorderChunks: [],
    recordingStream: null,
    recordingStartedAt: 0,
    recordingTimer: null,

    callTimer: null,
    callStartedAt: 0,

    muted: false,
    cameraEnabled: true,
    speakerEnabled: true,

    peopleModal: null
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

function formatDate(timestamp) {
    const value = getTimestampValue(timestamp);
    if (!value) return "";

    return new Date(value).toLocaleDateString([], {
        day: "numeric",
        month: "short"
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

function safeAvatar(profile, size = "") {
    const name = profile?.displayName ||
        profile?.name ||
        profile?.username ||
        "User";

    const photo = profile?.photoURL ||
        profile?.photoUrl ||
        profile?.avatar ||
        "";

    if (photo) {
        return `
            <img
                src="${escapeHTML(photo)}"
                alt=""
                class="${size}"
                loading="lazy"
                onerror="this.style.display='none'"
            >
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

function isMobile() {
    return window.matchMedia("(max-width: 650px)").matches;
}

function scrollToBottom() {
    requestAnimationFrame(() => {
        $("chatArea")?.scrollTo({
            top: $("chatArea").scrollHeight,
            behavior: "smooth"
        });
    });
}

function getMessageText(message) {
    if (message.recalled) return "This message was recalled";
    return message.text || "";
}

function currentUserName() {
    return getContactName(state.profile);
}


/* =========================================================
   AUTHENTICATION
========================================================= */

onAuthStateChanged(auth, async user => {
    if (!user) {
        window.location.href = "login.html";
        return;
    }

    state.user = user;

    try {
        const profileSnapshot = await getDoc(
            doc(db, "users", user.uid)
        );

        if (!profileSnapshot.exists()) {
            toast("Your profile could not be found.");
            return;
        }

        state.profile = profileSnapshot.data();

        if (!state.profile.username) {
            window.location.href = "create-username.html";
            return;
        }

        initializeApplication();

    } catch (error) {
        console.error("Authentication/profile error:", error);
        toast("Unable to load your profile.");
    }
});


/* =========================================================
   APPLICATION INITIALIZATION
========================================================= */

function initializeApplication() {
    bindEvents();
    listenToConversations();
    listenForIncomingCalls();

    setText("contactStatus", "Available");

    hide("welcomeScreen");
    show("welcomeScreen");

    console.log("IQRANIX Messages initialized.");
}


/* =========================================================
   CONVERSATION LIST
========================================================= */

function listenToConversations() {
    if (state.conversationUnsubscribe) {
        state.conversationUnsubscribe();
    }

    const conversationsRef = collection(db, "conversations");

    const q = query(
        conversationsRef,
        where("participants", "array-contains", state.user.uid)
    );

    state.conversationUnsubscribe = onSnapshot(q, snapshot => {
        state.conversations = snapshot.docs.map(item => ({
            id: item.id,
            ...item.data()
        }));

        state.conversations.sort((a, b) =>
            getTimestampValue(b.lastMessageAt) -
            getTimestampValue(a.lastMessageAt)
        );

        renderConversationList();

    }, error => {
        console.error("Conversation listener:", error);
        toast("Unable to load conversations.");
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
        show("conversationEmpty");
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
   OPEN AND CLOSE CHAT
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

    if (state.messageUnsubscribe) {
        state.messageUnsubscribe();
        state.messageUnsubscribe = null;
    }

    show("messageLoading");

    const messagesRef = collection(
        db,
        "conversations",
        conversationId,
        "messages"
    );

    const q = query(messagesRef, limit(200));

    state.messageUnsubscribe = onSnapshot(q, snapshot => {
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

    }, error => {
        console.error("Message listener:", error);
        hide("messageLoading");
        toast("Unable to load messages.");
    });
}

function closeChatListener() {
    if (state.messageUnsubscribe) {
        state.messageUnsubscribe();
        state.messageUnsubscribe = null;
    }

    state.activeConversationId = null;
    state.activeContact = null;
    state.activeConversation = null;
    state.messages = [];

    state.replyMessage = null;

    hide("activeChat");
    show("welcomeScreen");

    $("chatPanel")?.classList.remove("mobile-open");

    hide("replyPreview");
    hide("attachmentPreview");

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

    state.objectUrls.forEach(url => URL.revokeObjectURL(url));
    state.objectUrls = [];

    container.innerHTML = "";

    const visibleMessages = state.messages.filter(message =>
        !(message.hiddenFor || []).includes(state.user.uid)
    );

    for (const message of visibleMessages) {
        const row = document.createElement("div");

        const sent = message.senderId === state.user.uid;

        row.className = `message-row ${sent ? "sent" : "received"}`;
        row.dataset.messageId = message.id;

        const bubble = document.createElement("div");
        bubble.className = "message-bubble";

        if (message.recalled) {
            bubble.textContent = "This message was recalled.";
        } else {
            await renderMessageContent(bubble, message);
        }

        const time = document.createElement("span");
        time.className = "message-time";
        time.textContent = formatTime(message.createdAt);

        bubble.appendChild(time);

        if (message.edited && !message.recalled) {
            const edited = document.createElement("small");
            edited.textContent = " · edited";
            time.appendChild(edited);
        }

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

        row.addEventListener("click", event => {
            if (event.detail === 2) {
                openMessageMenu(message, event.clientX, event.clientY);
            }
        });

        container.appendChild(row);
    }

    scrollToBottom();
}

async function renderMessageContent(bubble, message) {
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

    if (!message.mediaKey) {
        const legacy = document.createElement("div");
        legacy.textContent =
            message.fileName || "Attachment unavailable";
        bubble.appendChild(legacy);
        return;
    }

    try {
        const blob = await downloadR2Media(message);

        const objectURL = URL.createObjectURL(blob);
        state.objectUrls.push(objectURL);

        if (message.type === "image") {
            const image = document.createElement("img");
            image.src = objectURL;
            image.alt = message.fileName || "Shared image";
            image.className = "message-image";
            image.loading = "lazy";
            bubble.appendChild(image);

        } else if (message.type === "video") {
            const video = document.createElement("video");
            video.src = objectURL;
            video.controls = true;
            video.playsInline = true;
            video.className = "message-video";
            bubble.appendChild(video);

        } else if (
            message.type === "audio" ||
            message.type === "voice"
        ) {
            const audio = document.createElement("audio");
            audio.src = objectURL;
            audio.controls = true;
            audio.className = "message-audio";
            bubble.appendChild(audio);

        } else {
            const link = document.createElement("a");
            link.href = objectURL;
            link.download = message.fileName || "attachment";
            link.textContent = `📄 ${message.fileName || "Download document"}`;
            link.className = "message-document";
            bubble.appendChild(link);
        }

    } catch (error) {
        console.error("Media rendering error:", error);

        const unavailable = document.createElement("div");
        unavailable.textContent = "Unable to load this attachment.";
        bubble.appendChild(unavailable);
    }
}


/* =========================================================
   CLOUDFLARE R2
========================================================= */

async function uploadToR2(file, conversationId) {
    const token = await state.user.getIdToken();

    const formData = new FormData();
    formData.append("file", file);
    formData.append("conversationId", conversationId);

    const response = await fetch(
        `${MEDIA_WORKER_URL}/upload`,
        {
            method: "POST",
            headers: {
                Authorization: `Bearer ${token}`
            },
            body: formData
        }
    );

    const result = await response.json();

    if (!response.ok || !result.success || !result.key) {
        throw new Error(
            result.error || "Media upload failed."
        );
    }

    return result;
}

async function downloadR2Media(message) {
    const token = await state.user.getIdToken();

    const url =
        `${MEDIA_WORKER_URL}/download` +
        `?conversationId=${encodeURIComponent(message.conversationId)}` +
        `&key=${encodeURIComponent(message.mediaKey)}`;

    const response = await fetch(url, {
        headers: {
            Authorization: `Bearer ${token}`
        }
    });

    if (!response.ok) {
        throw new Error("Media download failed.");
    }

    return response.blob();
}

async function deleteR2Media(message) {
    if (!message.mediaKey) return;

    const token = await state.user.getIdToken();

    const response = await fetch(
        `${MEDIA_WORKER_URL}/delete`,
        {
            method: "DELETE",
            headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                conversationId: message.conversationId,
                key: message.mediaKey
            })
        }
    );

    if (!response.ok) {
        throw new Error("Unable to delete media.");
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

    await sendMessage({
        type: "text",
        text
    });

    input.value = "";
    input.style.height = "auto";
}

async function sendMessage(data) {
    if (!state.activeConversationId || !state.activeContact) {
        toast("Open a conversation first.");
        return;
    }

    const conversationId = state.activeConversationId;

    const messageData = {
        senderId: state.user.uid,
        receiverId: state.activeContact.uid,
        conversationId,
        type: data.type,
        text: data.text || "",
        createdAt: serverTimestamp(),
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

    try {
        await addDoc(
            collection(
                db,
                "conversations",
                conversationId,
                "messages"
            ),
            messageData
        );

        const preview = {
            text: data.text || "",
            image: "[image]",
            video: "[video]",
            audio: "[audio]",
            voice: "[voice]",
            document: "[document]"
        }[data.type] || "New message";

        await updateDoc(
            doc(db, "conversations", conversationId),
            {
                lastMessage: preview,
                lastMessageAt: serverTimestamp(),
                lastSenderId: state.user.uid,
                [`unreadCounts.${state.activeContact.uid}`]:
                    increment(1)
            }
        );

        state.replyMessage = null;
        hide("replyPreview");

    } catch (error) {
        console.error("Send message error:", error);
        toast("Message could not be sent.");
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
    if (type === "audio") maximum = MAX_AUDIO_SIZE;

    if (file.size > maximum) {
        toast(`This file is too large. Maximum: ${formatFileSize(maximum)}.`);
        return;
    }

    if (type === "document" && !ALLOWED_DOCUMENTS.includes(file.type)) {
        toast("This document format is not supported.");
        return;
    }

    try {
        toast("Uploading attachment...");

        const result = await uploadToR2(
            file,
            state.activeConversationId
        );

        await sendMessage({
            type,
            mediaKey: result.key,
            fileName: file.name,
            fileSize: file.size,
            mimeType: file.type
        });

        hide("attachmentOverlay");
        hide("attachmentPreview");

        toast("Attachment sent.");

    } catch (error) {
        console.error("Attachment upload:", error);
        toast(error.message || "Attachment upload failed.");
    }
}


/* =========================================================
   VOICE NOTES
========================================================= */

async function startVoiceRecording() {
    if (!navigator.mediaDevices?.getUserMedia) {
        toast("Voice recording is not supported here.");
        return;
    }

    try {
        state.recordingStream =
            await navigator.mediaDevices.getUserMedia({
                audio: true
            });

        state.recorderChunks = [];

        state.recorder = new MediaRecorder(
            state.recordingStream
        );

        state.recorder.ondataavailable = event => {
            if (event.data.size > 0) {
                state.recorderChunks.push(event.data);
            }
        };

        state.recorder.onstop = async () => {
            const blob = new Blob(
                state.recorderChunks,
                {
                    type: state.recorder.mimeType || "audio/webm"
                }
            );

            stopRecordingStream();

            if (!blob.size) return;

            const file = new File(
                [blob],
                `voice-${Date.now()}.webm`,
                { type: blob.type }
            );

            await sendAttachment(file, "voice");
        };

        state.recorder.start();
        state.recordingStartedAt = Date.now();

        setText("contactStatus", "Recording voice message...");
        toast("Recording started. Tap the microphone again to finish.");

    } catch (error) {
        console.error(error);
        toast("Microphone permission was not granted.");
    }
}

function stopVoiceRecording() {
    if (state.recorder && state.recorder.state !== "inactive") {
        state.recorder.stop();
    }

    setText("contactStatus", "Connected");
}

function stopRecordingStream() {
    if (state.recordingStream) {
        state.recordingStream.getTracks().forEach(track => track.stop());
        state.recordingStream = null;
    }

    state.recorder = null;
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
   MESSAGE CONTEXT MENU
========================================================= */

function openMessageMenu(message, x, y) {
    state.selectedMessage = message;

    const menu = $("messageOptions");
    if (!menu) return;

    const width = 230;
    const height = 340;

    menu.style.left = `${Math.max(10, Math.min(x, innerWidth - width - 10))}px`;
    menu.style.top = `${Math.max(10, Math.min(y, innerHeight - height - 10))}px`;

    const editButton = menu.querySelector('[data-action="edit"]');
    const recallButton = menu.querySelector('[data-action="recall"]');

    const isMine = message.senderId === state.user.uid;

    if (editButton) editButton.hidden = !isMine || message.type !== "text";
    if (recallButton) recallButton.hidden = !isMine || message.recalled;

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

    await updateDoc(
        doc(
            db,
            "conversations",
            state.activeConversationId,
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
}

async function recallMessage(message) {
    if (!confirm("Recall this message for everyone?")) return;

    if (message.senderId !== state.user.uid) {
        toast("You can only recall your own messages.");
        return;
    }

    await updateDoc(
        doc(
            db,
            "conversations",
            state.activeConversationId,
            "messages",
            message.id
        ),
        {
            recalled: true,
            text: "",
            mediaKey: null,
            recalledAt: serverTimestamp()
        }
    );

    toast("Message recalled.");
}

async function deleteMessageForMe(message) {
    if (!confirm("Hide this message from your chat?")) return;

    await updateDoc(
        doc(
            db,
            "conversations",
            state.activeConversationId,
            "messages",
            message.id
        ),
        {
            hiddenFor: arrayUnion(state.user.uid)
        }
    );

    toast("Message hidden from your view.");
}


/* =========================================================
   REACTIONS
========================================================= */

async function addReaction(message, emoji) {
    const messageRef = doc(
        db,
        "conversations",
        state.activeConversationId,
        "messages",
        message.id
    );

    try {
        await updateDoc(messageRef, {
            [`reactions.${state.user.uid}`]: emoji
        });
    } catch (error) {
        console.error(error);
        toast("Unable to add reaction.");
    }
}

function showReactionPicker(message) {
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
        document.addEventListener("click", function closePicker(event) {
            if (!picker.contains(event.target)) {
                picker.remove();
                document.removeEventListener("click", closePicker);
            }
        }, { once: true });
    }, 100);
}


/* =========================================================
   FORWARD MESSAGE
========================================================= */

async function forwardMessage(message) {
    const targetId = prompt(
        "Enter the conversation ID to forward this message to:"
    );

    if (!targetId) return;

    const targetSnapshot = await getDoc(
        doc(db, "conversations", targetId.trim())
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

        const uploaded = await uploadToR2(file, targetId.trim());
        mediaKey = uploaded.key;
    }

    const otherUid = (target.participants || [])
        .find(uid => uid !== state.user.uid);

    const forwarded = {
        senderId: state.user.uid,
        receiverId: otherUid,
        conversationId: targetId.trim(),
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

    await addDoc(
        collection(db, "conversations", targetId.trim(), "messages"),
        forwarded
    );

    await updateDoc(
        doc(db, "conversations", targetId.trim()),
        {
            lastMessage: message.text || `[${message.type}]`,
            lastMessageAt: serverTimestamp(),
            lastSenderId: state.user.uid,
            [`unreadCounts.${otherUid}`]: increment(1)
        }
    );

    toast("Message forwarded.");
}


/* =========================================================
   PEOPLE SEARCH
========================================================= */

function createPeopleModal() {
    if (state.peopleModal) return state.peopleModal;

    const modal = document.createElement("div");
    modal.id = "peopleModal";
    modal.className = "overlay";

    modal.innerHTML = `
        <section class="attachment-sheet people-sheet">
            <div class="sheet-heading">
                <h2>New conversation</h2>
                <button type="button" class="icon-button" id="closePeopleModal">
                    ✕
                </button>
            </div>

            <input
                id="peopleSearchInput"
                type="search"
                placeholder="Search usernames..."
                autocomplete="off"
                style="
                    width:100%;
                    padding:14px;
                    border:1px solid rgba(216,182,110,.35);
                    border-radius:12px;
                    background:#020c1c;
                    color:white;
                    margin-bottom:15px;
                "
            >

            <div id="peopleResults"
                style="max-height:55vh;overflow:auto;">
            </div>
        </section>
    `;

    document.body.appendChild(modal);

    state.peopleModal = modal;

    $("closePeopleModal").addEventListener("click", () => {
        modal.remove();
        state.peopleModal = null;
    });

    $("peopleSearchInput").addEventListener("input", event => {
        renderPeopleResults(event.target.value);
    });

    return modal;
}

async function openPeopleSearch() {
    createPeopleModal();

    $("peopleSearchInput").value = "";
    $("peopleResults").innerHTML =
        `<p style="color:#9ba9c1;padding:15px">Loading people...</p>`;

    try {
        const snapshot = await getDocs(
            query(collection(db, "users"), limit(100))
        );

        state.people = snapshot.docs
            .map(item => ({
                uid: item.id,
                ...item.data()
            }))
            .filter(person =>
                person.uid !== state.user.uid
            );

        renderPeopleResults("");

    } catch (error) {
        console.error(error);
        $("peopleResults").textContent =
            "Unable to load people.";
    }
}

function renderPeopleResults(search) {
    const container = $("peopleResults");
    if (!container) return;

    const term = search.toLowerCase().replace(/^@/, "").trim();

    const results = state.people.filter(person => {
        const username = (person.username || "").toLowerCase();
        const name = getContactName(person).toLowerCase();

        return !term ||
            username.includes(term) ||
            name.includes(term);
    });

    container.innerHTML = "";

    if (!results.length) {
        container.textContent = "No matching users found.";
        return;
    }

    results.forEach(person => {
        const button = document.createElement("button");

        button.type = "button";
        button.style.cssText = `
            width:100%;
            display:flex;
            align-items:center;
            gap:12px;
            padding:13px;
            margin-bottom:7px;
            border:1px solid rgba(216,182,110,.16);
            border-radius:12px;
            background:rgba(255,255,255,.035);
            color:white;
            text-align:left;
        `;

        button.innerHTML = `
            <span style="
                width:42px;height:42px;border-radius:50%;
                display:grid;place-items:center;
                overflow:hidden;background:#18385f;
                border:1px solid #d8b66e;
            ">
                ${safeAvatar(person)}
            </span>

            <span>
                <strong>${escapeHTML(getContactName(person))}</strong>
                <small style="display:block;color:#9ba9c1;margin-top:4px">
                    @${escapeHTML(person.username || "")}
                </small>
            </span>
        `;

        button.addEventListener("click", () => {
            startConversation(person);
        });

        container.appendChild(button);
    });
}

async function startConversation(person) {
    try {
        const ids = [
            state.user.uid,
            person.uid
        ].sort();

        const conversationId = ids.join("_");

        const conversationRef = doc(
            db,
            "conversations",
            conversationId
        );

        const existing = await getDoc(conversationRef);

        if (!existing.exists()) {
            const names = {
                [state.user.uid]: currentUserName(),
                [person.uid]: getContactName(person)
            };

            const usernames = {
                [state.user.uid]: state.profile.username || "",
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
        }

        state.peopleModal?.remove();
        state.peopleModal = null;

        const updated = await getDoc(conversationRef);

        if (updated.exists()) {
            const conversation = {
                id: conversationId,
                ...updated.data()
            };

            const index = state.conversations.findIndex(
                item => item.id === conversationId
            );

            if (index === -1) {
                state.conversations.unshift(conversation);
            } else {
                state.conversations[index] = conversation;
            }

            await openConversation(conversationId);
        }

    } catch (error) {
        console.error("Start conversation:", error);
        toast("Unable to start this conversation.");
    }
}


/* =========================================================
   CONVERSATION OPTIONS
========================================================= */

async function showConversationOptions() {
    if (!state.activeConversationId) return;

    const choice = prompt(
        "Conversation options:\n\n" +
        "1. Pin or unpin conversation\n" +
        "2. Hide conversation\n" +
        "3. Mute or unmute conversation\n\n" +
        "Enter 1, 2 or 3:"
    );

    if (!choice) return;

    const conversationRef = doc(
        db,
        "conversations",
        state.activeConversationId
    );

    const conversation = state.activeConversation;
    const uid = state.user.uid;

    try {
        if (choice === "1") {
            const pinned = (conversation.pinnedBy || []).includes(uid);

            await updateDoc(conversationRef, {
                pinnedBy: pinned
                    ? (conversation.pinnedBy || []).filter(id => id !== uid)
                    : arrayUnion(uid)
            });

            toast(pinned ? "Conversation unpinned." : "Conversation pinned.");

        } else if (choice === "2") {
            await updateDoc(conversationRef, {
                hiddenBy: arrayUnion(uid)
            });

            toast("Conversation hidden.");
            closeChatListener();

        } else if (choice === "3") {
            const muted = (conversation.mutedBy || []).includes(uid);

            await updateDoc(conversationRef, {
                mutedBy: muted
                    ? (conversation.mutedBy || []).filter(id => id !== uid)
                    : arrayUnion(uid)
            });

            toast(muted ? "Notifications unmuted." : "Conversation muted.");
        }

    } catch (error) {
        console.error(error);
        toast("Unable to update conversation.");
    }
}


/* =========================================================
   SEARCH AND TABS
========================================================= */

function handleTabs(tab) {
    if (tab === "chats") {
        setText("listTitle", "Messages");
        renderConversationList();
        return;
    }

    if (tab === "groups") {
        toast("Group conversations are not enabled in this version.");
        return;
    }

    if (tab === "calls") {
        toast("Call history will be available when call-history records are added.");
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
   CALLING: TURN CREDENTIALS
========================================================= */

async function getTurnIceServers() {
    const token = await state.user.getIdToken();

    const response = await fetch(TURN_WORKER_URL, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({})
    });

    const result = await response.json();

    if (!response.ok || !Array.isArray(result.iceServers)) {
        throw new Error(
            result.error || "Unable to obtain call connection credentials."
        );
    }

    return result.iceServers;
}


/* =========================================================
   CALLING: START OUTGOING CALL
========================================================= */

async function startCall(type) {
    if (!state.activeConversationId || !state.activeContact) {
        toast("Open a conversation first.");
        return;
    }

    if (state.activeCallId) {
        toast("A call is already active.");
        return;
    }

    try {
        state.activeCallType = type;
        state.activeCallRole = "caller";
        state.activeCallContact = state.activeContact;

        setText(
            "callParticipantName",
            state.activeContact.displayName
        );

        setText(
            "callAvatar",
            initials(state.activeContact.displayName)
        );

        setText("callStatus", "Preparing secure connection...");

        show("callOverlay");

        state.callStream =
            await navigator.mediaDevices.getUserMedia({
                audio: true,
                video: type === "video"
            });

        if (type === "video") {
            $("localVideo").srcObject = state.callStream;
            show("localVideoWrap");
        } else {
            hide("localVideoWrap");
        }

        const iceServers = await getTurnIceServers();

        state.callPeer = new RTCPeerConnection({ iceServers });

        state.callStream.getTracks().forEach(track => {
            state.callPeer.addTrack(track, state.callStream);
        });

        state.remoteStream = new MediaStream();

        $("remoteVideo").srcObject = state.remoteStream;

        state.callPeer.ontrack = event => {
            event.streams[0].getTracks().forEach(track => {
                state.remoteStream.addTrack(track);
            });

            $("remoteVideo").play().catch(() => {});
        };

        state.callPeer.onicecandidate = async event => {
            if (!event.candidate || !state.activeCallId) return;

            try {
                await addDoc(
                    collection(
                        db,
                        "calls",
                        state.activeCallId,
                        "callerCandidates"
                    ),
                    event.candidate.toJSON()
                );
            } catch (error) {
                console.error("Caller ICE candidate:", error);
            }
        };

        const callRef = doc(collection(db, "calls"));

        state.activeCallId = callRef.id;

        await setDoc(callRef, {
            callerId: state.user.uid,
            calleeId: state.activeContact.uid,
            type,
            status: "ringing",
            conversationId: state.activeConversationId,
            createdAt: serverTimestamp()
        });

        const offer = await state.callPeer.createOffer();

        await state.callPeer.setLocalDescription(offer);

        await updateDoc(callRef, {
            offer: {
                type: offer.type,
                sdp: offer.sdp
            }
        });

        listenToOutgoingCall(callRef.id);
        listenForCandidates(callRef.id, "calleeCandidates");

        setText("callStatus", "Calling...");
        startCallTimer(false);

    } catch (error) {
        console.error("Start call error:", error);
        toast(error.message || "Unable to start the call.");
        await cleanupCall();
    }
}


/* =========================================================
   CALLING: OUTGOING CALL LISTENER
========================================================= */

function listenToOutgoingCall(callId) {
    const callRef = doc(db, "calls", callId);

    if (state.callUnsubscribe) {
        state.callUnsubscribe();
    }

    state.callUnsubscribe = onSnapshot(callRef, async snapshot => {
        if (!snapshot.exists()) {
            await cleanupCall();
            return;
        }

        const call = snapshot.data();

        if (call.status === "answered" && call.answer) {
            if (
                state.callPeer &&
                !state.callPeer.currentRemoteDescription
            ) {
                await state.callPeer.setRemoteDescription(
                    new RTCSessionDescription(call.answer)
                );

                setText("callStatus", "Connected");
                startCallTimer(true);
            }
        }

        if (call.status === "rejected") {
            toast("The call was declined.");
            await cleanupCall();
        }

        if (call.status === "ended") {
            toast("Call ended.");
            await cleanupCall();
        }
    });
}


/* =========================================================
   CALLING: INCOMING CALL LISTENER
========================================================= */

function listenForIncomingCalls() {
    const q = query(
        collection(db, "calls"),
        where("calleeId", "==", state.user.uid),
        where("status", "==", "ringing"),
        limit(5)
    );

    state.incomingCallUnsubscribe = onSnapshot(q, async snapshot => {
        for (const change of snapshot.docChanges()) {
            if (change.type !== "added") continue;

            const call = {
                id: change.doc.id,
                ...change.doc.data()
            };

            if (state.activeCallId) continue;

            await showIncomingCall(call);
        }
    }, error => {
        console.error("Incoming call listener:", error);
    });
}

async function showIncomingCall(call) {
    state.pendingIncomingCall = call;

    const callerSnapshot = await getDoc(
        doc(db, "users", call.callerId)
    );

    const caller = callerSnapshot.exists()
        ? callerSnapshot.data()
        : {};

    const name = getContactName(caller);

    setText("incomingCallerName", name);

    setText(
        "incomingCallType",
        call.type === "video" ? "Video call" : "Voice call"
    );

    show("incomingCallOverlay");
}


/* =========================================================
   CALLING: ACCEPT INCOMING CALL
========================================================= */

async function acceptIncomingCall() {
    const call = state.pendingIncomingCall;

    if (!call) return;

    try {
        hide("incomingCallOverlay");
        show("callOverlay");

        state.activeCallId = call.id;
        state.activeCallType = call.type;
        state.activeCallRole = "callee";

        state.activeCallContact = {
            uid: call.callerId,
            displayName: $("incomingCallerName").textContent
        };

        setText(
            "callParticipantName",
            state.activeCallContact.displayName
        );

        setText("callStatus", "Connecting...");

        state.callStream =
            await navigator.mediaDevices.getUserMedia({
                audio: true,
                video: call.type === "video"
            });

        if (call.type === "video") {
            $("localVideo").srcObject = state.callStream;
            show("localVideoWrap");
        } else {
            hide("localVideoWrap");
        }

        const iceServers = await getTurnIceServers();

        state.callPeer = new RTCPeerConnection({ iceServers });

        state.callStream.getTracks().forEach(track => {
            state.callPeer.addTrack(track, state.callStream);
        });

        state.remoteStream = new MediaStream();
        $("remoteVideo").srcObject = state.remoteStream;

        state.callPeer.ontrack = event => {
            event.streams[0].getTracks().forEach(track => {
                state.remoteStream.addTrack(track);
            });

            $("remoteVideo").play().catch(() => {});
        };

        state.callPeer.onicecandidate = async event => {
            if (!event.candidate || !state.activeCallId) return;

            try {
                await addDoc(
                    collection(
                        db,
                        "calls",
                        state.activeCallId,
                        "calleeCandidates"
                    ),
                    event.candidate.toJSON()
                );
            } catch (error) {
                console.error("Callee ICE candidate:", error);
            }
        };

        await state.callPeer.setRemoteDescription(
            new RTCSessionDescription(call.offer)
        );

        listenForCandidates(call.id, "callerCandidates");

        const answer = await state.callPeer.createAnswer();

        await state.callPeer.setLocalDescription(answer);

        await updateDoc(
            doc(db, "calls", call.id),
            {
                status: "answered",
                answer: {
                    type: answer.type,
                    sdp: answer.sdp
                }
            }
        );

        listenToIncomingActiveCall(call.id);

        setText("callStatus", "Connected");
        startCallTimer(true);

    } catch (error) {
        console.error("Accept call error:", error);
        toast(error.message || "Unable to answer the call.");
        await cleanupCall();
    }
}


/* =========================================================
   CALLING: DECLINE
========================================================= */

async function declineIncomingCall() {
    const call = state.pendingIncomingCall;

    hide("incomingCallOverlay");

    if (!call) return;

    try {
        await updateDoc(
            doc(db, "calls", call.id),
            {
                status: "rejected",
                rejectedAt: serverTimestamp()
            }
        );
    } catch (error) {
        console.error(error);
        toast("Unable to decline call.");
    }

    state.pendingIncomingCall = null;
}


/* =========================================================
   CALLING: ACTIVE CALLEE LISTENER
========================================================= */

function listenToIncomingActiveCall(callId) {
    const callRef = doc(db, "calls", callId);

    if (state.callUnsubscribe) {
        state.callUnsubscribe();
    }

    state.callUnsubscribe = onSnapshot(callRef, async snapshot => {
        if (!snapshot.exists()) {
            await cleanupCall();
            return;
        }

        const call = snapshot.data();

        if (call.status === "ended" || call.status === "rejected") {
            toast("Call ended.");
            await cleanupCall();
        }
    });
}


/* =========================================================
   CALLING: ICE CANDIDATES
========================================================= */

function listenForCandidates(callId, collectionName) {
    const candidateQuery = collection(
        db,
        "calls",
        callId,
        collectionName
    );

    const unsubscribe = onSnapshot(candidateQuery, snapshot => {
        snapshot.docChanges().forEach(async change => {
            if (change.type !== "added") return;
            if (!state.callPeer) return;

            try {
                await state.callPeer.addIceCandidate(
                    new RTCIceCandidate(change.doc.data())
                );
            } catch (error) {
                console.warn("ICE candidate:", error);
            }
        });
    }, error => {
        console.error("Candidate listener:", error);
    });

    state.candidateUnsubscribes.push(unsubscribe);
}


/* =========================================================
   CALLING: CONTROLS
========================================================= */

function toggleCallMute() {
    if (!state.callStream) return;

    state.muted = !state.muted;

    state.callStream.getAudioTracks().forEach(track => {
        track.enabled = !state.muted;
    });

    const button = $("muteCallButton");
    if (button) {
        const label = button.querySelector("span");
        if (label) label.textContent = state.muted ? "Unmute" : "Mute";
    }
}

function toggleCallCamera() {
    if (!state.callStream) return;

    const videoTracks = state.callStream.getVideoTracks();

    if (!videoTracks.length) {
        toast("Camera is not available in this voice call.");
        return;
    }

    state.cameraEnabled = !state.cameraEnabled;

    videoTracks.forEach(track => {
        track.enabled = state.cameraEnabled;
    });

    const label = $("cameraCallButton")?.querySelector("span");
    if (label) {
        label.textContent = state.cameraEnabled ? "Camera" : "Camera off";
    }
}

function toggleCallSpeaker() {
    state.speakerEnabled = !state.speakerEnabled;

    const remoteVideo = $("remoteVideo");
    if (remoteVideo) {
        remoteVideo.volume = state.speakerEnabled ? 1 : 0;
    }

    const label = $("speakerCallButton")?.querySelector("span");
    if (label) {
        label.textContent = state.speakerEnabled ? "Speaker" : "Muted";
    }
}

function startCallTimer(started) {
    if (!started) return;

    if (state.callTimer) {
        clearInterval(state.callTimer);
    }

    state.callStartedAt = Date.now();

    state.callTimer = setInterval(() => {
        const elapsed = Math.floor(
            (Date.now() - state.callStartedAt) / 1000
        );

        const minutes = String(Math.floor(elapsed / 60)).padStart(2, "0");
        const seconds = String(elapsed % 60).padStart(2, "0");

        setText("callDuration", `${minutes}:${seconds}`);
    }, 1000);
}


/* =========================================================
   CALLING: END CALL
========================================================= */

async function endCall() {
    const callId = state.activeCallId;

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
            console.warn("End call update:", error);
        }
    }

    await cleanupCall();
}

async function cleanupCall() {
    if (state.callUnsubscribe) {
        state.callUnsubscribe();
        state.callUnsubscribe = null;
    }

    state.candidateUnsubscribes.forEach(unsubscribe => unsubscribe());
    state.candidateUnsubscribes = [];

    if (state.callTimer) {
        clearInterval(state.callTimer);
        state.callTimer = null;
    }

    if (state.callPeer) {
        state.callPeer.ontrack = null;
        state.callPeer.onicecandidate = null;
        state.callPeer.close();
        state.callPeer = null;
    }

    if (state.callStream) {
        state.callStream.getTracks().forEach(track => track.stop());
        state.callStream = null;
    }

    if (state.remoteStream) {
        state.remoteStream.getTracks().forEach(track => track.stop());
        state.remoteStream = null;
    }

    if ($("localVideo")) $("localVideo").srcObject = null;
    if ($("remoteVideo")) $("remoteVideo").srcObject = null;

    hide("localVideoWrap");
    hide("remoteVideoWrap");
    hide("callOverlay");
    hide("incomingCallOverlay");

    setText("callDuration", "00:00");
    setText("callStatus", "Connecting...");

    state.activeCallId = null;
    state.activeCallType = null;
    state.activeCallRole = null;
    state.activeCallContact = null;
    state.pendingIncomingCall = null;

    state.muted = false;
    state.cameraEnabled = true;
    state.speakerEnabled = true;
}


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

    $("sendMessageButton")?.addEventListener("click", sendTextMessage);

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

    $("startConversationButton")?.addEventListener(
        "click",
        openPeopleSearch
    );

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

    $("voiceNoteButton")?.addEventListener("click", () => {
        if (state.recorder && state.recorder.state !== "inactive") {
            stopVoiceRecording();
        } else {
            startVoiceRecording();
        }
    });

    $("cancelReply")?.addEventListener("click", () => {
        state.replyMessage = null;
        hide("replyPreview");
    });

    $("chatMoreButton")?.addEventListener(
        "click",
        showConversationOptions
    );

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

        if (event.target.closest("img, video, audio, a")) return;

        if (event.target.closest(".message-bubble")) {
            const message = state.messages.find(
                item => item.id === row.dataset.messageId
            );

            if (message && event.detail === 1) {
                state.selectedMessage = message;
            }
        }
    });

    $("messageList")?.addEventListener("dblclick", event => {
        const row = event.target.closest(".message-row");
        if (!row) return;

        const message = state.messages.find(
            item => item.id === row.dataset.messageId
        );

        if (message) showReactionPicker(message);
    });

    $("voiceCallButton")?.addEventListener(
        "click",
        () => startCall("audio")
    );

    $("videoCallButton")?.addEventListener(
        "click",
        () => startCall("video")
    );

    $("endCallButton")?.addEventListener("click", endCall);

    $("muteCallButton")?.addEventListener(
        "click",
        toggleCallMute
    );

    $("speakerCallButton")?.addEventListener(
        "click",
        toggleCallSpeaker
    );

    $("cameraCallButton")?.addEventListener(
        "click",
        toggleCallCamera
    );

    $("acceptCallButton")?.addEventListener(
        "click",
        acceptIncomingCall
    );

    $("declineCallButton")?.addEventListener(
        "click",
        declineIncomingCall
    );

    $("minimizeCallButton")?.addEventListener("click", () => {
        toast("Your call is still active.");
    });

    $("profileButton")?.addEventListener("click", () => {
        window.location.href = "profile.html";
    });

    $("notificationsButton")?.addEventListener("click", () => {
        window.location.href = "notifications.html";
    });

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
        }
    });

    window.addEventListener("beforeunload", () => {
        if (state.conversationUnsubscribe) {
            state.conversationUnsubscribe();
        }

        if (state.messageUnsubscribe) {
            state.messageUnsubscribe();
        }

        if (state.incomingCallUnsubscribe) {
            state.incomingCallUnsubscribe();
        }

        if (state.callPeer) {
            state.callPeer.close();
        }

        if (state.callStream) {
            state.callStream.getTracks().forEach(track => track.stop());
        }

        if (state.recordingStream) {
            state.recordingStream.getTracks().forEach(track => track.stop());
        }

        state.objectUrls.forEach(url => URL.revokeObjectURL(url));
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
