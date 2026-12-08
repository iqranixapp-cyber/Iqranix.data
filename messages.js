// ============================================================
// IQRANIX MESSAGES
// Royal Sapphire + Champagne Gold
// Firebase SDK 12.17.1
// Text, image and voice messages
// People search and blocking
// Personal conversation themes
// WebRTC audio/video calling with Cloudflare TURN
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
    orderBy,
    limit,
    onSnapshot,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

import {
    getStorage,
    ref as storageRef,
    uploadBytes,
    getDownloadURL
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-storage.js";


// ============================================================
// CONFIGURATION
// ============================================================

const storage = getStorage(app);

const TURN_WORKER =
    "https://iqranix-turn-auth.athmanbilal16.workers.dev/";

const INCOMING_RINGTONE =
    "./iqranix-incoming-islamic.wav";

const OUTGOING_RINGTONE =
    "./iqranix-outgoing-islamic-ringback-v2.wav";

const MAX_IMAGE_SIZE = 15 * 1024 * 1024;
const MAX_MESSAGE_LENGTH = 2000;
const MAX_VOICE_LENGTH = 120 * 1000;

const THEMES = {
    white: {
        background: "#ffffff",
        foreground: "#17243b",
        label: "White"
    },
    sapphire: {
        background: "#10213d",
        foreground: "#ffffff",
        label: "Sapphire"
    },
    cream: {
        background: "#f4eee3",
        foreground: "#26334a",
        label: "Cream"
    },
    midnight: {
        background: "#080f1d",
        foreground: "#ffffff",
        label: "Midnight"
    }
};


// ============================================================
// DOM HELPERS
// ============================================================

const $ = id => document.getElementById(id);

const show = element => {
    if (element) element.hidden = false;
};

const hide = element => {
    if (element) element.hidden = true;
};

const setText = (element, value) => {
    if (element) element.textContent = value ?? "";
};

const setImage = (element, url) => {
    if (!element) return;

    element.src = url || "https://placehold.co/100x100?text=I";
};

const escapeHTML = value => {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[character]);
};

const formatTime = timestamp => {
    if (!timestamp) return "";

    const date = timestamp.toDate
        ? timestamp.toDate()
        : new Date(timestamp);

    return date.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit"
    });
};

const formatDate = timestamp => {
    if (!timestamp) return "";

    const date = timestamp.toDate
        ? timestamp.toDate()
        : new Date(timestamp);

    const today = new Date();

    if (date.toDateString() === today.toDateString()) {
        return formatTime(date);
    }

    return date.toLocaleDateString([], {
        day: "numeric",
        month: "short"
    });
};

const makeConversationId = (uid1, uid2) => {
    return [uid1, uid2].sort().join("_");
};


// ============================================================
// APPLICATION STATE
// ============================================================

let currentUser = null;
let currentProfile = {};

let activeConversationId = null;
let activeOtherUser = null;
let activeConversation = null;

let conversationsUnsubscribe = null;
let messagesUnsubscribe = null;
let incomingCallsUnsubscribe = null;
let activeCallUnsubscribe = null;

let peopleCache = [];
let blockedUsersCache = [];

let currentCallId = null;
let currentCallRef = null;
let peerConnection = null;
let localStream = null;
let remoteStream = null;

let callerCandidateUnsubscribe = null;
let calleeCandidateUnsubscribe = null;
let callDocumentUnsubscribe = null;

let callGeneration = 0;
let isCaller = false;
let currentCallType = "audio";

let mediaRecorder = null;
let recordedChunks = [];
let recordingStartedAt = 0;
let recordingInterval = null;

let toastTimeout = null;
let ringtone = null;
let ringback = null;

let isChangingConversation = false;


// ============================================================
// TOAST
// ============================================================

function toast(message) {
    const element = $("messagesToast");

    if (!element) return;

    element.textContent = message;
    element.classList.add("show");

    clearTimeout(toastTimeout);

    toastTimeout = setTimeout(() => {
        element.classList.remove("show");
    }, 2600);
}


// ============================================================
// SCREEN MANAGEMENT
// ============================================================

function showInbox() {
    show($("inboxView"));
    hide($("chatView"));
    hide($("newMessageView"));
    hide($("blockedUsersScreen"));

    closeDrawer();
    stopMessageListener();

    activeConversationId = null;
    activeOtherUser = null;
    activeConversation = null;

    stopCallPreparationScreen();
}

function showChat() {
    hide($("inboxView"));
    show($("chatView"));

    hide($("newMessageView"));
    hide($("blockedUsersScreen"));

    closeDrawer();
}

function showPeopleScreen() {
    hide($("inboxView"));
    hide($("chatView"));
    show($("newMessageView"));

    hide($("blockedUsersScreen"));

    closeDrawer();

    $("peopleSearchInput")?.focus();
}

function showBlockedScreen() {
    hide($("inboxView"));
    hide($("chatView"));
    hide($("newMessageView"));

    show($("blockedUsersScreen"));

    closeDrawer();

    loadBlockedUsers();
}


// ============================================================
// PROFILE
// ============================================================

async function loadCurrentProfile(user) {
    const snapshot = await getDoc(doc(db, "users", user.uid));

    currentProfile = snapshot.exists()
        ? snapshot.data()
        : {};

    if (!currentProfile.username) {
        window.location.href = "create-username.html";
        return false;
    }

    return true;
}

function profileName(profile = {}) {
    return (
        profile.displayName ||
        profile.name ||
        profile.username ||
        "IQRANIX User"
    );
}

function profileAvatar(profile = {}) {
    return (
        profile.avatar ||
        profile.photoURL ||
        profile.photoUrl ||
        ""
    );
}


// ============================================================
// AUTHENTICATION
// ============================================================

onAuthStateChanged(auth, async user => {
    if (!user) {
        window.location.href = "login.html";
        return;
    }

    currentUser = user;

    try {
        const valid = await loadCurrentProfile(user);

        if (!valid) return;

        startConversationListener();
        startIncomingCallListener();
        loadPeople();

    } catch (error) {
        console.error("Messages initialization:", error);
        toast("Unable to load your messages.");
    }
});


// ============================================================
// CONVERSATION LISTENER
// ============================================================

function startConversationListener() {
    if (!currentUser) return;

    conversationsUnsubscribe?.();

    const conversationsQuery = query(
        collection(db, "conversations"),
        where("participants", "array-contains", currentUser.uid)
    );

    conversationsUnsubscribe = onSnapshot(
        conversationsQuery,
        snapshot => {
            renderConversationList(snapshot.docs);
        },
        error => {
            console.error("Conversation listener:", error);
            toast("Unable to load conversations.");
        }
    );
}

async function renderConversationList(documents) {
    const list = $("conversationList");
    if (!list) return;

    const hiddenIds = await getHiddenConversationIds();

    const conversations = documents
        .map(item => ({
            id: item.id,
            ...item.data()
        }))
        .filter(item => !hiddenIds.includes(item.id))
        .sort((a, b) => {
            const first = a.lastMessageAt?.toMillis?.() || 0;
            const second = b.lastMessageAt?.toMillis?.() || 0;
            return second - first;
        });

    list.innerHTML = "";

    const searchTerm = (
        $("conversationSearch")?.value || ""
    ).trim().toLowerCase();

    const filtered = conversations.filter(conversation => {
        const otherUid = conversation.participants?.find(
            uid => uid !== currentUser.uid
        );

        const name =
            conversation.participantNames?.[otherUid] || "";

        const username =
            conversation.participantUsernames?.[otherUid] || "";

        return (
            name.toLowerCase().includes(searchTerm) ||
            username.toLowerCase().includes(searchTerm) ||
            (conversation.lastMessage || "")
                .toLowerCase()
                .includes(searchTerm)
        );
    });

    hide($("inboxEmpty"));

    if (!filtered.length) {
        show($("inboxEmpty"));
        return;
    }

    filtered.forEach(conversation => {
        const otherUid = conversation.participants?.find(
            uid => uid !== currentUser.uid
        );

        const name =
            conversation.participantNames?.[otherUid] ||
            "IQRANIX User";

        const username =
            conversation.participantUsernames?.[otherUid] || "";

        const avatar =
            conversation.participantPhotos?.[otherUid] || "";

        const unread =
            conversation.unreadCount?.[currentUser.uid] || 0;

        const item = document.createElement("button");

        item.type = "button";
        item.className = "conversation-item";

        item.innerHTML = `
            <img
                class="conversation-avatar"
                src="${escapeHTML(avatar || "https://placehold.co/100x100?text=I")}"
                alt=""
            >

            <span class="conversation-details">
                <span class="conversation-name">
                    ${escapeHTML(name)}
                </span>

                <span class="conversation-preview">
                    ${escapeHTML(conversation.lastMessage || "Start a conversation")}
                </span>
            </span>

            <span class="conversation-meta">
                <span class="conversation-time">
                    ${escapeHTML(formatDate(conversation.lastMessageAt))}
                </span>

                ${
                    unread
                        ? `<span class="conversation-unread">${unread}</span>`
                        : ""
                }
            </span>
        `;

        item.addEventListener("click", () => {
            openConversation(conversation, otherUid);
        });

        item.addEventListener("contextmenu", event => {
            event.preventDefault();
            conversationActions(conversation, otherUid);
        });

        list.appendChild(item);
    });
}

async function getHiddenConversationIds() {
    if (!currentUser) return [];

    try {
        const snapshot = await getDocs(
            collection(
                db,
                "users",
                currentUser.uid,
                "hiddenConversations"
            )
        );

        return snapshot.docs.map(item => item.id);

    } catch (error) {
        console.warn("Hidden conversations:", error);
        return [];
    }
}


// ============================================================
// CONVERSATION ACTIONS
// ============================================================

async function conversationActions(conversation, otherUid) {
    const action = window.prompt(
        "Conversation options:\n\n1. Open chat\n2. Mark unread\n3. Block user\n4. Hide conversation\n\nEnter a number:"
    );

    if (action === "1") {
        openConversation(conversation, otherUid);
    }

    if (action === "2") {
        try {
            await setDoc(
                doc(
                    db,
                    "users",
                    currentUser.uid,
                    "conversationStates",
                    conversation.id
                ),
                {
                    unread: true,
                    updatedAt: serverTimestamp()
                },
                { merge: true }
            );

            toast("Conversation marked unread.");

        } catch (error) {
            console.error(error);
            toast("Unable to update conversation.");
        }
    }

    if (action === "3") {
        await blockUser(otherUid);
    }

    if (action === "4") {
        try {
            await setDoc(
                doc(
                    db,
                    "users",
                    currentUser.uid,
                    "hiddenConversations",
                    conversation.id
                ),
                {
                    hidden: true,
                    updatedAt: serverTimestamp()
                }
            );

            toast("Conversation hidden.");

        } catch (error) {
            console.error(error);
            toast("Unable to hide conversation.");
        }
    }
}


// ============================================================
// OPEN CONVERSATION
// ============================================================

async function openConversation(conversation, otherUid) {
    if (!otherUid || isChangingConversation) return;

    isChangingConversation = true;

    try {
        const otherSnapshot = await getDoc(
            doc(db, "users", otherUid)
        );

        if (!otherSnapshot.exists()) {
            toast("This user is unavailable.");
            return;
        }

        const otherProfile = otherSnapshot.data();

        const blocked = await isBlocked(otherUid);

        if (blocked) {
            toast("This conversation is unavailable.");
            return;
        }

        activeConversationId = conversation.id;
        activeOtherUser = {
            uid: otherUid,
            ...otherProfile
        };

        activeConversation = conversation;

        setText($("chatName"), profileName(otherProfile));

        setText(
            $("chatUsername"),
            otherProfile.username
                ? "@" + otherProfile.username
                : ""
        );

        setImage($("chatAvatar"), profileAvatar(otherProfile));

        applyConversationTheme(conversation.id);

        showChat();

        startMessageListener(conversation.id);

        await updateDoc(
            doc(db, "conversations", conversation.id),
            {
                [`unreadCount.${currentUser.uid}`]: 0
            }
        ).catch(() => {});

    } catch (error) {
        console.error("Open conversation:", error);
        toast("Unable to open this conversation.");

    } finally {
        isChangingConversation = false;
    }
}


// ============================================================
// CREATE OR OPEN A CONVERSATION
// ============================================================

async function openOrCreateConversation(otherUid) {
    if (!currentUser || !otherUid) return;

    if (otherUid === currentUser.uid) {
        toast("You cannot message yourself.");
        return;
    }

    try {
        const blocked = await isBlocked(otherUid);

        if (blocked) {
            toast("This user is blocked.");
            return;
        }

        const otherSnapshot = await getDoc(
            doc(db, "users", otherUid)
        );

        if (!otherSnapshot.exists()) {
            toast("User not found.");
            return;
        }

        const otherProfile = otherSnapshot.data();

        const conversationId = makeConversationId(
            currentUser.uid,
            otherUid
        );

        const conversationRef = doc(
            db,
            "conversations",
            conversationId
        );

        const existing = await getDoc(conversationRef);

        if (!existing.exists()) {
            const names = {};
            const usernames = {};
            const photos = {};

            names[currentUser.uid] = profileName(currentProfile);
            names[otherUid] = profileName(otherProfile);

            usernames[currentUser.uid] =
                currentProfile.username || "";

            usernames[otherUid] =
                otherProfile.username || "";

            photos[currentUser.uid] =
                profileAvatar(currentProfile);

            photos[otherUid] =
                profileAvatar(otherProfile);

            await setDoc(conversationRef, {
                participants: [
                    currentUser.uid,
                    otherUid
                ].sort(),

                participantNames: names,
                participantUsernames: usernames,
                participantPhotos: photos,

                lastMessage: "",
                lastMessageAt: serverTimestamp(),

                unreadCount: {
                    [currentUser.uid]: 0,
                    [otherUid]: 0
                },

                createdAt: serverTimestamp()
            });
        }

        const latest = await getDoc(conversationRef);

        await deleteDoc(
            doc(
                db,
                "users",
                currentUser.uid,
                "hiddenConversations",
                conversationId
            )
        ).catch(() => {});

        await openConversation(
            {
                id: conversationId,
                ...latest.data()
            },
            otherUid
        );

    } catch (error) {
        console.error("Create conversation:", error);
        toast("Unable to start conversation.");
    }
}


// ============================================================
// MESSAGE LISTENER
// ============================================================

function stopMessageListener() {
    messagesUnsubscribe?.();
    messagesUnsubscribe = null;
}

function startMessageListener(conversationId) {
    stopMessageListener();

    const messagesQuery = query(
        collection(
            db,
            "conversations",
            conversationId,
            "messages"
        ),
        orderBy("createdAt", "asc"),
        limit(200)
    );

    messagesUnsubscribe = onSnapshot(
        messagesQuery,
        snapshot => {
            renderMessages(snapshot.docs);
        },
        error => {
            console.error("Messages listener:", error);
            toast("Unable to load messages.");
        }
    );
}

function renderMessages(documents) {
    const list = $("messageList");
    if (!list) return;

    list.innerHTML = "";

    documents.forEach(messageDocument => {
        const message = {
            id: messageDocument.id,
            ...messageDocument.data()
        };

        const mine = message.senderId === currentUser.uid;

        const row = document.createElement("div");
        row.className = mine
            ? "message-row message-row-mine"
            : "message-row message-row-theirs";

        const bubble = document.createElement("div");
        bubble.className = "message-bubble";

        if (message.type === "image" && message.mediaUrl) {
            const image = document.createElement("img");

            image.src = message.mediaUrl;
            image.alt = "Shared image";
            image.className = "message-image";

            image.addEventListener("click", () => {
                window.open(message.mediaUrl, "_blank");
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

        const time = document.createElement("span");

        time.className = "message-time";
        time.textContent = formatTime(message.createdAt);

        bubble.appendChild(time);
        row.appendChild(bubble);
        list.appendChild(row);
    });

    list.scrollTop = list.scrollHeight;
}


// ============================================================
// SEND TEXT MESSAGE
// ============================================================

$("messageForm")?.addEventListener("submit", async event => {
    event.preventDefault();

    const input = $("messageInput");

    const text = input?.value.trim();

    if (!text || !activeConversationId || !activeOtherUser) {
        return;
    }

    if (text.length > MAX_MESSAGE_LENGTH) {
        toast("Message is too long.");
        return;
    }

    input.value = "";

    await sendMessage({
        type: "text",
        text
    });
});

async function sendMessage(data) {
    if (!activeConversationId || !activeOtherUser) return;

    try {
        const conversationRef = doc(
            db,
            "conversations",
            activeConversationId
        );

        const messageRef = collection(
            db,
            "conversations",
            activeConversationId,
            "messages"
        );

        await addDoc(messageRef, {
            senderId: currentUser.uid,
            receiverId: activeOtherUser.uid,

            type: data.type,
            text: data.text || "",
            mediaUrl: data.mediaUrl || "",
            storagePath: data.storagePath || "",

            createdAt: serverTimestamp()
        });

        // Do not rewrite participants here.
        // Existing Firestore rules expect the participants
        // field to remain unchanged during message sending.

        await updateDoc(conversationRef, {
            lastMessage: data.type === "text"
                ? data.text
                : data.type === "image"
                    ? "Photo"
                    : "Voice message",

            lastMessageAt: serverTimestamp(),

            [`unreadCount.${activeOtherUser.uid}`]:
                (activeConversation?.unreadCount?.[activeOtherUser.uid] || 0) + 1
        });

    } catch (error) {
        console.error("Send message:", error);
        toast("Message could not be sent.");
    }
}


// ============================================================
// IMAGE MESSAGES
// ============================================================

$("attachImageButton")?.addEventListener("click", () => {
    $("imageInput")?.click();
});

$("imageInput")?.addEventListener("change", async event => {
    const file = event.target.files?.[0];

    if (!file) return;

    event.target.value = "";

    if (!file.type.startsWith("image/")) {
        toast("Choose an image file.");
        return;
    }

    if (file.size > MAX_IMAGE_SIZE) {
        toast("Image must be 15 MB or smaller.");
        return;
    }

    if (!activeConversationId) {
        toast("Open a conversation first.");
        return;
    }

    try {
        toast("Uploading image…");

        const id = crypto.randomUUID();

        const path = `chat-media/${currentUser.uid}/${id}`;

        const fileRef = storageRef(storage, path);

        await uploadBytes(fileRef, file, {
            contentType: file.type
        });

        const url = await getDownloadURL(fileRef);

        await sendMessage({
            type: "image",
            mediaUrl: url,
            storagePath: path
        });

        toast("Image sent.");

    } catch (error) {
        console.error("Image upload:", error);
        toast("Image upload failed. Check Firebase Storage.");
    }
});


// ============================================================
// VOICE NOTES
// ============================================================

$("voiceNoteButton")?.addEventListener("click", async () => {
    if (mediaRecorder?.state === "recording") {
        mediaRecorder.stop();
        return;
    }

    await startVoiceRecording();
});

async function startVoiceRecording() {
    if (!activeConversationId) {
        toast("Open a conversation first.");
        return;
    }

    if (!navigator.mediaDevices?.getUserMedia ||
        !window.MediaRecorder) {
        toast("Voice recording is not supported here.");
        return;
    }

    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            audio: true
        });

        recordedChunks = [];

        const mimeType = MediaRecorder.isTypeSupported(
            "audio/webm;codecs=opus"
        )
            ? "audio/webm;codecs=opus"
            : "audio/webm";

        mediaRecorder = new MediaRecorder(stream, {
            mimeType
        });

        mediaRecorder.ondataavailable = event => {
            if (event.data.size) {
                recordedChunks.push(event.data);
            }
        };

        mediaRecorder.onstop = async () => {
            stream.getTracks().forEach(track => track.stop());

            clearInterval(recordingInterval);

            hide($("recordingNotice"));

            const blob = new Blob(recordedChunks, {
                type: mimeType
            });

            if (!blob.size) return;

            await uploadVoiceNote(blob);
        };

        mediaRecorder.start();

        recordingStartedAt = Date.now();

        show($("recordingNotice"));

        updateRecordingTimer();

        recordingInterval = setInterval(
            updateRecordingTimer,
            1000
        );

    } catch (error) {
        console.error("Voice recording:", error);
        toast("Microphone permission is required.");
    }
}

function updateRecordingTimer() {
    const elapsed = Math.floor(
        (Date.now() - recordingStartedAt) / 1000
    );

    const minutes = String(
        Math.floor(elapsed / 60)
    ).padStart(2, "0");

    const seconds = String(
        elapsed % 60
    ).padStart(2, "0");

    setText(
        $("recordingTimer"),
        `${minutes}:${seconds}`
    );

    if (elapsed * 1000 >= MAX_VOICE_LENGTH) {
        if (mediaRecorder?.state === "recording") {
            mediaRecorder.stop();
        }
    }
}

$("cancelRecordingButton")?.addEventListener("click", () => {
    if (!mediaRecorder) return;

    recordedChunks = [];

    if (mediaRecorder.state === "recording") {
        mediaRecorder.onstop = () => {
            mediaRecorder.stream
                ?.getTracks()
                .forEach(track => track.stop());

            clearInterval(recordingInterval);
            hide($("recordingNotice"));
        };

        mediaRecorder.stop();
    }
});

async function uploadVoiceNote(blob) {
    try {
        toast("Sending voice message…");

        const id = crypto.randomUUID();

        const path =
            `voice-notes/${currentUser.uid}/${id}.webm`;

        const fileRef = storageRef(storage, path);

        await uploadBytes(fileRef, blob, {
            contentType: "audio/webm"
        });

        const url = await getDownloadURL(fileRef);

        await sendMessage({
            type: "voice",
            mediaUrl: url,
            storagePath: path
        });

        toast("Voice message sent.");

    } catch (error) {
        console.error("Voice upload:", error);
        toast("Voice message could not be uploaded.");
    }
}


// ============================================================
// PEOPLE SEARCH
// ============================================================

async function loadPeople() {
    try {
        const snapshot = await getDocs(
            collection(db, "users")
        );

        peopleCache = snapshot.docs
            .filter(item => item.id !== currentUser.uid)
            .map(item => ({
                uid: item.id,
                ...item.data()
            }));

    } catch (error) {
        console.error("People loading:", error);
    }
}

$("newMessageButton")?.addEventListener("click", () => {
    showPeopleScreen();
    renderPeople("");
});

$("drawerPeopleButton")?.addEventListener("click", () => {
    showPeopleScreen();
    renderPeople("");
});

$("closeNewMessage")?.addEventListener("click", showInbox);

$("peopleSearchInput")?.addEventListener("input", event => {
    renderPeople(event.target.value);
});

function renderPeople(searchTerm) {
    const results = $("peopleResults");
    if (!results) return;

    results.innerHTML = "";

    const term = searchTerm.trim().toLowerCase();

    const matches = peopleCache.filter(person => {
        const name = profileName(person).toLowerCase();
        const username = (person.username || "").toLowerCase();

        return name.includes(term) || username.includes(term);
    });

    if (!matches.length) {
        results.innerHTML = `
            <p class="people-empty">
                No people found.
            </p>
        `;
        return;
    }

    matches.slice(0, 40).forEach(person => {
        const button = document.createElement("button");

        button.type = "button";
        button.className = "person-result";

        button.innerHTML = `
            <img
                class="person-avatar"
                src="${escapeHTML(profileAvatar(person) || "https://placehold.co/100x100?text=I")}"
                alt=""
            >

            <span class="person-details">
                <span class="person-name">
                    ${escapeHTML(profileName(person))}
                </span>

                <span class="person-username">
                    ${escapeHTML(person.username ? "@" + person.username : "")}
                </span>
            </span>
        `;

        button.addEventListener("click", () => {
            openOrCreateConversation(person.uid);
        });

        results.appendChild(button);
    });
}


// ============================================================
// BLOCKING
// ============================================================

async function isBlocked(otherUid) {
    if (!currentUser || !otherUid) return false;

    const [outgoing, incoming] = await Promise.all([
        getDoc(
            doc(
                db,
                "blocks",
                currentUser.uid,
                "users",
                otherUid
            )
        ),

        getDoc(
            doc(
                db,
                "blocks",
                otherUid,
                "users",
                currentUser.uid
            )
        )
    ]);

    return outgoing.exists() || incoming.exists();
}

async function blockUser(otherUid) {
    if (!otherUid) return;

    const confirmed = window.confirm(
        "Block this person from contacting you?"
    );

    if (!confirmed) return;

    try {
        await setDoc(
            doc(
                db,
                "blocks",
                currentUser.uid,
                "users",
                otherUid
            ),
            {
                blockedAt: serverTimestamp()
            }
        );

        toast("User blocked.");

        if (activeOtherUser?.uid === otherUid) {
            showInbox();
        }

    } catch (error) {
        console.error("Block user:", error);
        toast("Unable to block this user.");
    }
}

$("blockedUsersButton")?.addEventListener(
    "click",
    showBlockedScreen
);

$("closeBlockedUsers")?.addEventListener(
    "click",
    showInbox
);

async function loadBlockedUsers() {
    const list = $("blockedUsersList");
    if (!list) return;

    list.innerHTML = "";

    try {
        const snapshot = await getDocs(
            collection(
                db,
                "blocks",
                currentUser.uid,
                "users"
            )
        );

        blockedUsersCache = [];

        if (snapshot.empty) {
            list.innerHTML = `
                <p class="blocked-empty">
                    You have not blocked anyone.
                </p>
            `;
            return;
        }

        for (const blockedDocument of snapshot.docs) {
            const userSnapshot = await getDoc(
                doc(db, "users", blockedDocument.id)
            );

            if (!userSnapshot.exists()) continue;

            const person = {
                uid: blockedDocument.id,
                ...userSnapshot.data()
            };

            blockedUsersCache.push(person);

            const row = document.createElement("div");

            row.className = "blocked-user-row";

            row.innerHTML = `
                <img
                    class="person-avatar"
                    src="${escapeHTML(profileAvatar(person) || "https://placehold.co/100x100?text=I")}"
                    alt=""
                >

                <span class="person-details">
                    <span class="person-name">
                        ${escapeHTML(profileName(person))}
                    </span>

                    <span class="person-username">
                        ${escapeHTML(person.username ? "@" + person.username : "")}
                    </span>
                </span>

                <button
                    type="button"
                    class="unblock-user-button"
                >
                    Unblock
                </button>
            `;

            row.querySelector("button").addEventListener(
                "click",
                () => unblockUser(person.uid)
            );

            list.appendChild(row);
        }

    } catch (error) {
        console.error("Blocked users:", error);
        toast("Unable to load blocked users.");
    }
}

async function unblockUser(otherUid) {
    try {
        await deleteDoc(
            doc(
                db,
                "blocks",
                currentUser.uid,
                "users",
                otherUid
            )
        );

        toast("User unblocked.");
        loadBlockedUsers();

    } catch (error) {
        console.error("Unblock user:", error);
        toast("Unable to unblock user.");
    }
}


// ============================================================
// CONVERSATION THEMES
// ============================================================

$("conversationThemeButton")?.addEventListener("click", () => {
    if (!activeConversationId) return;
    show($("themeModal"));
});

$("closeThemeModal")?.addEventListener("click", () => {
    hide($("themeModal"));
});

document.querySelectorAll(".theme-option").forEach(option => {
    option.addEventListener("click", async () => {
        const theme = option.dataset.theme;

        if (!THEMES[theme] || !activeConversationId) {
            return;
        }

        try {
            await setDoc(
                doc(
                    db,
                    "users",
                    currentUser.uid,
                    "conversationStates",
                    activeConversationId
                ),
                {
                    theme,
                    updatedAt: serverTimestamp()
                },
                { merge: true }
            );

            applyTheme(theme);

            hide($("themeModal"));

        } catch (error) {
            console.error("Theme update:", error);
            toast("Unable to change theme.");
        }
    });
});

async function applyConversationTheme(conversationId) {
    try {
        const snapshot = await getDoc(
            doc(
                db,
                "users",
                currentUser.uid,
                "conversationStates",
                conversationId
            )
        );

        const theme = snapshot.exists()
            ? snapshot.data().theme || "white"
            : "white";

        applyTheme(theme);

    } catch (error) {
        applyTheme("white");
    }
}

function applyTheme(theme) {
    const selected = THEMES[theme] ? theme : "white";

    const chat = $("chatView");
    if (!chat) return;

    chat.dataset.theme = selected;

    chat.style.setProperty(
        "--conversation-background",
        THEMES[selected].background
    );

    chat.style.setProperty(
        "--conversation-foreground",
        THEMES[selected].foreground
    );

    document.querySelectorAll(".theme-option").forEach(option => {
        option.classList.toggle(
            "selected",
            option.dataset.theme === selected
        );
    });
}


// ============================================================
// DRAWER
// ============================================================

$("openMessagesMenu")?.addEventListener("click", openDrawer);

$("closeMessagesMenu")?.addEventListener("click", closeDrawer);

$("messagesMenuOverlay")?.addEventListener(
    "click",
    closeDrawer
);

function openDrawer() {
    show($("messagesMenuOverlay"));
    show($("messagesDrawer"));

    $("messagesDrawer")?.classList.add("drawer-open");
}

function closeDrawer() {
    hide($("messagesMenuOverlay"));

    $("messagesDrawer")?.classList.remove("drawer-open");

    hide($("messagesDrawer"));
}


// ============================================================
// HELP
// ============================================================

$("messagesHelpButton")?.addEventListener("click", () => {
    closeDrawer();
    show($("messagesHelpModal"));
});

$("closeMessagesHelp")?.addEventListener("click", () => {
    hide($("messagesHelpModal"));
});


// ============================================================
// BACK BUTTONS
// ============================================================

$("chatBackButton")?.addEventListener("click", showInbox);


// ============================================================
// CALL AUDIO HELPERS
// ============================================================

function playRingtone(url, loop = true) {
    stopRingtones();

    ringtone = new Audio(url);
    ringtone.loop = loop;
    ringtone.volume = 0.8;

    ringtone.play().catch(error => {
        console.warn("Ringtone playback:", error);
    });
}

function playRingback() {
    stopRingtones();

    ringback = new Audio(OUTGOING_RINGTONE);
    ringback.loop = true;
    ringback.volume = 0.65;

    ringback.play().catch(error => {
        console.warn("Ringback playback:", error);
    });
}

function stopRingtones() {
    [ringtone, ringback].forEach(audio => {
        if (!audio) return;

        audio.pause();
        audio.currentTime = 0;
    });

    ringtone = null;
    ringback = null;
}


// ============================================================
// TURN CREDENTIALS
// ============================================================

async function getTurnConfiguration() {
    const token = await currentUser.getIdToken(true);

    const response = await fetch(TURN_WORKER, {
        method: "GET",
        headers: {
            Authorization: `Bearer ${token}`
        },
        cache: "no-store"
    });

    if (!response.ok) {
        throw new Error(
            `TURN credentials unavailable (${response.status})`
        );
    }

    const data = await response.json();

    if (!data.iceServers) {
        throw new Error("Invalid TURN response.");
    }

    return {
        iceServers: [
            {
                urls: [
                    "stun:stun.l.google.com:19302",
                    "stun:stun1.l.google.com:19302"
                ]
            },
            ...data.iceServers
        ],

        iceCandidatePoolSize: 10
    };
}


// ============================================================
// CALL SCREEN HELPERS
// ============================================================

function showCallPreparing(person, type) {
    show($("callPreparingScreen"));

    setImage(
        $("preparingCallAvatar"),
        profileAvatar(person)
    );

    setText(
        $("preparingCallName"),
        profileName(person)
    );

    setText(
        $("preparingCallStatus"),
        type === "video"
            ? "Preparing video call…"
            : "Preparing audio call…"
    );
}

function stopCallPreparationScreen() {
    hide($("callPreparingScreen"));
}

function showActiveCall(person, type) {
    hide($("incomingCallScreen"));
    hide($("callPreparingScreen"));

    show($("activeCallScreen"));

    setImage(
        $("activeCallAvatar"),
        profileAvatar(person)
    );

    setText(
        $("activeCallName"),
        profileName(person)
    );

    setText(
        $("activeCallStatus"),
        type === "video"
            ? "Connecting video…"
            : "Connecting audio…"
    );

    const videoMode = type === "video";

    if ($("remoteVideo")) {
        $("remoteVideo").hidden = !videoMode;
    }

    if ($("localVideo")) {
        $("localVideo").hidden = !videoMode;
    }

    if ($("remoteAudio")) {
        $("remoteAudio").hidden = true;
    }
}

function hideCallScreens() {
    hide($("callPreparingScreen"));
    hide($("incomingCallScreen"));
    hide($("activeCallScreen"));
}


// ============================================================
// START AUDIO / VIDEO CALL
// ============================================================

$("audioCallButton")?.addEventListener("click", () => {
    startOutgoingCall("audio");
});

$("videoCallButton")?.addEventListener("click", () => {
    startOutgoingCall("video");
});

async function startOutgoingCall(type) {
    if (!activeOtherUser || !activeConversationId) {
        toast("Open a conversation first.");
        return;
    }

    if (currentCallId) {
        toast("A call is already active.");
        return;
    }

    const generation = ++callGeneration;

    isCaller = true;
    currentCallType = type;

    showCallPreparing(activeOtherUser, type);

    try {
        // Ask for microphone/camera permission first.
        localStream = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: type === "video"
                ? {
                    facingMode: "user"
                }
                : false
        });

        if (generation !== callGeneration) {
            localStream.getTracks().forEach(track => track.stop());
            return;
        }

        const configuration = await getTurnConfiguration();

        if (generation !== callGeneration) {
            localStream.getTracks().forEach(track => track.stop());
            return;
        }

        peerConnection = new RTCPeerConnection(configuration);

        setupPeerConnection(type);

        localStream.getTracks().forEach(track => {
            peerConnection.addTrack(track, localStream);
        });

        const offer = await peerConnection.createOffer();

        await peerConnection.setLocalDescription(offer);

        if (generation !== callGeneration) {
            cleanupCall();
            return;
        }

        const callRef = doc(collection(db, "calls"));

        currentCallRef = callRef;
        currentCallId = callRef.id;

        await setDoc(callRef, {
            callerId: currentUser.uid,
            calleeId: activeOtherUser.uid,

            callerName: profileName(currentProfile),
            callerAvatar: profileAvatar(currentProfile),

            calleeName: profileName(activeOtherUser),
            calleeAvatar: profileAvatar(activeOtherUser),

            conversationId: activeConversationId,

            type,
            status: "ringing",

            offer: {
                type: peerConnection.localDescription.type,
                sdp: peerConnection.localDescription.sdp
            },

            createdAt: serverTimestamp()
        });

        if (generation !== callGeneration) {
            await updateDoc(callRef, {
                status: "ended",
                endedAt: serverTimestamp()
            }).catch(() => {});

            cleanupCall();
            return;
        }

        listenForCallUpdates(callRef, true);

        playRingback();

        showActiveCall(activeOtherUser, type);

        setText(
            $("activeCallStatus"),
            "Calling…"
        );

    } catch (error) {
        console.error("Outgoing call:", error);

        toast(
            error.name === "NotAllowedError"
                ? "Allow microphone and camera access to call."
                : "Unable to start the call."
        );

        cleanupCall();
    }
}


// ============================================================
// PEER CONNECTION
// ============================================================

function setupPeerConnection(type) {
    if (!peerConnection) return;

    remoteStream = new MediaStream();

    peerConnection.ontrack = event => {
        event.streams[0]?.getTracks().forEach(track => {
            remoteStream.addTrack(track);
        });

        if (type === "video" && $("remoteVideo")) {
            $("remoteVideo").srcObject = remoteStream;
        }

        if (type === "audio" && $("remoteAudio")) {
            $("remoteAudio").srcObject = remoteStream;
        }
    };

    if ($("localVideo") && type === "video") {
        $("localVideo").srcObject = localStream;
        $("localVideo").muted = true;
    }

    peerConnection.oniceconnectionstatechange = () => {
        const state = peerConnection?.iceConnectionState;

        if (state === "connected" || state === "completed") {
            stopRingtones();

            setText(
                $("activeCallStatus"),
                "Connected"
            );
        }

        if (state === "failed") {
            setText(
                $("activeCallStatus"),
                "Connection failed"
            );
        }

        if (state === "disconnected") {
            setText(
                $("activeCallStatus"),
                "Reconnecting…"
            );
        }
    };

    peerConnection.onconnectionstatechange = () => {
        const state = peerConnection?.connectionState;

        if (state === "connected") {
            stopRingtones();
        }

        if (state === "failed" || state === "closed") {
            setText(
                $("activeCallStatus"),
                state === "failed"
                    ? "Connection failed"
                    : "Call ended"
            );
        }
    };

    peerConnection.onicecandidate = async event => {
        if (!event.candidate || !currentCallRef) return;

        const candidateCollection = collection(
            currentCallRef,
            isCaller
                ? "callerCandidates"
                : "calleeCandidates"
        );

        try {
            await addDoc(candidateCollection, {
                candidate: event.candidate.toJSON(),
                createdAt: serverTimestamp()
            });

        } catch (error) {
            console.error("ICE candidate:", error);
        }
    };
}


// ============================================================
// INCOMING CALL LISTENER
// ============================================================

function startIncomingCallListener() {
    incomingCallsUnsubscribe?.();

    const incomingQuery = query(
        collection(db, "calls"),
        where("calleeId", "==", currentUser.uid),
        where("status", "==", "ringing")
    );

    incomingCallsUnsubscribe = onSnapshot(
        incomingQuery,
        snapshot => {
            snapshot.docChanges().forEach(change => {
                if (change.type !== "added") return;

                const call = {
                    id: change.doc.id,
                    ...change.doc.data()
                };

                if (currentCallId) return;

                showIncomingCall(call);
            });
        },
        error => {
            console.error("Incoming call listener:", error);
        }
    );
}

function showIncomingCall(call) {
    currentCallId = call.id;
    currentCallRef = doc(db, "calls", call.id);

    currentCallType = call.type || "audio";
    isCaller = false;

    activeOtherUser = {
        uid: call.callerId,
        name: call.callerName,
        displayName: call.callerName,
        avatar: call.callerAvatar
    };

    setImage(
        $("incomingCallerAvatar"),
        call.callerAvatar
    );

    setText(
        $("incomingCallerName"),
        call.callerName || "IQRANIX User"
    );

    setText(
        $("incomingCallType"),
        call.type === "video"
            ? "Incoming video call"
            : "Incoming audio call"
    );

    show($("incomingCallScreen"));

    playRingtone(INCOMING_RINGTONE);
}


// ============================================================
// ACCEPT INCOMING CALL
// ============================================================

$("acceptCallButton")?.addEventListener(
    "click",
    acceptIncomingCall
);

async function acceptIncomingCall() {
    if (!currentCallRef || !currentCallId) return;

    const generation = callGeneration;

    try {
        stopRingtones();

        setText(
            $("incomingCallType"),
            "Connecting…"
        );

        localStream = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: currentCallType === "video"
                ? {
                    facingMode: "user"
                }
                : false
        });

        const configuration = await getTurnConfiguration();

        if (generation !== callGeneration) {
            localStream.getTracks().forEach(track => track.stop());
            return;
        }

        peerConnection = new RTCPeerConnection(configuration);

        setupPeerConnection(currentCallType);

        localStream.getTracks().forEach(track => {
            peerConnection.addTrack(track, localStream);
        });

        const callSnapshot = await getDoc(currentCallRef);

        if (!callSnapshot.exists()) {
            throw new Error("Call no longer exists.");
        }

        const call = callSnapshot.data();

        if (call.status !== "ringing") {
            throw new Error("This call is no longer available.");
        }

        await peerConnection.setRemoteDescription(
            new RTCSessionDescription(call.offer)
        );

        const answer = await peerConnection.createAnswer();

        await peerConnection.setLocalDescription(answer);

        // Only update the answer field here.
        await updateDoc(currentCallRef, {
            answer: {
                type: peerConnection.localDescription.type,
                sdp: peerConnection.localDescription.sdp
            }
        });

        await updateDoc(currentCallRef, {
            status: "answered",
            answeredAt: serverTimestamp()
        });

        showActiveCall(activeOtherUser, currentCallType);

        listenForCallUpdates(currentCallRef, false);

    } catch (error) {
        console.error("Accept call:", error);

        toast("Unable to answer this call.");

        cleanupCall();
    }
}


// ============================================================
// CALL SIGNALING LISTENERS
// ============================================================

function listenForCallUpdates(callRef, caller) {
    callDocumentUnsubscribe?.();

    callDocumentUnsubscribe = onSnapshot(
        callRef,
        async snapshot => {
            if (!snapshot.exists()) {
                cleanupCall();
                return;
            }

            const call = snapshot.data();

            if (
                call.status === "rejected" ||
                call.status === "ended"
            ) {
                toast(
                    call.status === "rejected"
                        ? "Call declined."
                        : "Call ended."
                );

                cleanupCall();
                return;
            }

            if (
                caller &&
                call.status === "answered" &&
                call.answer &&
                peerConnection &&
                !peerConnection.currentRemoteDescription
            ) {
                try {
                    await peerConnection.setRemoteDescription(
                        new RTCSessionDescription(call.answer)
                    );

                } catch (error) {
                    console.error("Set remote answer:", error);
                }
            }

            if (call.status === "answered") {
                stopRingtones();
            }
        }
    );

    listenForCandidates(callRef, caller);
}

function listenForCandidates(callRef, caller) {
    callerCandidateUnsubscribe?.();
    calleeCandidateUnsubscribe?.();

    const remoteCollection = collection(
        callRef,
        caller
            ? "calleeCandidates"
            : "callerCandidates"
    );

    let remoteDescriptionReady = false;
    const queuedCandidates = [];

    const applyCandidate = async candidateData => {
        try {
            if (!peerConnection) return;

            const candidate = new RTCIceCandidate(
                candidateData
            );

            if (!remoteDescriptionReady) {
                queuedCandidates.push(candidate);
                return;
            }

            await peerConnection.addIceCandidate(candidate);

        } catch (error) {
            console.warn("ICE candidate could not be added:", error);
        }
    };

    const candidateUnsubscribe = onSnapshot(
        remoteCollection,
        snapshot => {
            snapshot.docChanges().forEach(change => {
                if (change.type !== "added") return;

                const data = change.doc.data();

                if (data.candidate) {
                    applyCandidate(data.candidate);
                }
            });
        },
        error => {
            console.error("Candidate listener:", error);
        }
    );

    if (caller) {
        calleeCandidateUnsubscribe = candidateUnsubscribe;
    } else {
        callerCandidateUnsubscribe = candidateUnsubscribe;
    }

    // Candidate listener is active before remote SDP is applied.
    // Queue candidates until the remote description is ready.
    const originalSetRemoteDescription =
        peerConnection.setRemoteDescription.bind(peerConnection);

    peerConnection.setRemoteDescription = async description => {
        const result = await originalSetRemoteDescription(description);

        remoteDescriptionReady = true;

        while (queuedCandidates.length) {
            const candidate = queuedCandidates.shift();

            try {
                await peerConnection.addIceCandidate(candidate);
            } catch (error) {
                console.warn("Queued candidate:", error);
            }
        }

        return result;
    };
}


// ============================================================
// DECLINE INCOMING CALL
// ============================================================

$("declineCallButton")?.addEventListener(
    "click",
    declineIncomingCall
);

async function declineIncomingCall() {
    if (!currentCallRef) return;

    try {
        stopRingtones();

        await updateDoc(currentCallRef, {
            status: "rejected",
            rejectedAt: serverTimestamp()
        });

    } catch (error) {
        console.error("Decline call:", error);

    } finally {
        cleanupCall();
    }
}


// ============================================================
// END ACTIVE CALL
// ============================================================

$("endCallButton")?.addEventListener(
    "click",
    endActiveCall
);

async function endActiveCall() {
    const callRef = currentCallRef;

    try {
        if (callRef) {
            await updateDoc(callRef, {
                status: "ended",
                endedAt: serverTimestamp()
            });
        }

    } catch (error) {
        console.error("End call:", error);

    } finally {
        cleanupCall();
    }
}


// ============================================================
// CALL CONTROLS
// ============================================================

$("muteCallButton")?.addEventListener("click", () => {
    if (!localStream) return;

    const audioTracks = localStream.getAudioTracks();

    if (!audioTracks.length) return;

    const enabled = !audioTracks[0].enabled;

    audioTracks.forEach(track => {
        track.enabled = enabled;
    });

    $("muteCallButton").classList.toggle(
        "control-active",
        !enabled
    );

    setText(
        $("muteCallButton"),
        enabled ? "Mute" : "Unmute"
    );
});

$("speakerCallButton")?.addEventListener("click", () => {
    const audioElement = $("remoteAudio");
    const videoElement = $("remoteVideo");

    const activeElement =
        currentCallType === "video"
            ? videoElement
            : audioElement;

    if (!activeElement) return;

    activeElement.muted = !activeElement.muted;

    $("speakerCallButton").classList.toggle(
        "control-active",
        activeElement.muted
    );
});


// ============================================================
// CLEANUP
// ============================================================

function cleanupCall() {
    callGeneration++;

    stopRingtones();

    callDocumentUnsubscribe?.();
    callerCandidateUnsubscribe?.();
    calleeCandidateUnsubscribe?.();

    callDocumentUnsubscribe = null;
    callerCandidateUnsubscribe = null;
    calleeCandidateUnsubscribe = null;

    if (peerConnection) {
        peerConnection.ontrack = null;
        peerConnection.onicecandidate = null;
        peerConnection.onconnectionstatechange = null;
        peerConnection.oniceconnectionstatechange = null;

        peerConnection.close();
        peerConnection = null;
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

    if ($("remoteVideo")) {
        $("remoteVideo").srcObject = null;
    }

    if ($("localVideo")) {
        $("localVideo").srcObject = null;
    }

    if ($("remoteAudio")) {
        $("remoteAudio").srcObject = null;
    }

    currentCallId = null;
    currentCallRef = null;

    hideCallScreens();
}


// ============================================================
// CANCEL OUTGOING CALL PREPARATION
// ============================================================

$("cancelPreparingCallButton")?.addEventListener(
    "click",
    async () => {
        const callRef = currentCallRef;

        callGeneration++;

        if (callRef) {
            await updateDoc(callRef, {
                status: "ended",
                endedAt: serverTimestamp()
            }).catch(() => {});
        }

        cleanupCall();
    }
);


// ============================================================
// SEARCH AND UI EVENTS
// ============================================================

$("conversationSearch")?.addEventListener(
    "input",
    () => {
        // The live listener will render the filtered list
        // when the next snapshot arrives. Re-read the
        // latest snapshot through the search field.
        startConversationListener();
    }
);


// ============================================================
// THEME MODAL BACKGROUND CLICK
// ============================================================

$("themeModal")?.addEventListener("click", event => {
    if (event.target === $("themeModal")) {
        hide($("themeModal"));
    }
});

$("messagesHelpModal")?.addEventListener("click", event => {
    if (event.target === $("messagesHelpModal")) {
        hide($("messagesHelpModal"));
    }
});


// ============================================================
// ANDROID KEYBOARD / VIEWPORT SUPPORT
// ============================================================

function adjustChatForKeyboard() {
    if (!window.visualViewport) return;

    const viewport = window.visualViewport;

    document.documentElement.style.setProperty(
        "--keyboard-height",
        `${Math.max(
            0,
            window.innerHeight - viewport.height - viewport.offsetTop
        )}px`
    );
}

if (window.visualViewport) {
    window.visualViewport.addEventListener(
        "resize",
        adjustChatForKeyboard
    );

    window.visualViewport.addEventListener(
        "scroll",
        adjustChatForKeyboard
    );
}


// ============================================================
// INITIAL UI STATE
// ============================================================

hide($("chatView"));
hide($("newMessageView"));
hide($("blockedUsersScreen"));
hide($("messagesMenuOverlay"));
hide($("messagesDrawer"));
hide($("themeModal"));
hide($("messagesHelpModal"));
hide($("callPreparingScreen"));
hide($("incomingCallScreen"));
hide($("activeCallScreen"));
hide($("recordingNotice"));

applyTheme("white");

console.log("IQRANIX Messages initialized.");
