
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
    serverTimestamp,
    writeBatch
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

import {
    getStorage,
    ref,
    uploadBytes,
    getDownloadURL
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-storage.js";

/* =========================================================
   IQRANIX MESSAGES
   Firebase SDK 12.17.1
   Text • Images • Voice • Audio • Video
========================================================= */

const storage = getStorage(app);

const TURN_WORKER_URL =
    "https://iqranix-turn-auth.athmanbilal16.workers.dev/";

const $ = id => document.getElementById(id);

const DEFAULT_AVATAR =
    "https://ui-avatars.com/api/?name=User&background=eaf3ed&color=27865b";

/* =========================================================
   IQRANIX SIGNATURE CALLING SOUNDS
========================================================= */

const incomingRingtone = new Audio(
    "./iqranix-incoming-islamic.wav"
);

const outgoingRingback = new Audio(
    "./iqranix-outgoing-islamic-ringback-v2.wav"
);

incomingRingtone.loop = true;
outgoingRingback.loop = true;

incomingRingtone.preload = "auto";
outgoingRingback.preload = "auto";

incomingRingtone.volume = 0.85;
outgoingRingback.volume = 0.75;

function playIncomingRingtone() {
    stopOutgoingRingback();

    incomingRingtone.currentTime = 0;

    incomingRingtone.play().catch(error => {
        console.warn(
            "Incoming ringtone playback blocked:",
            error
        );
    });
}

function stopIncomingRingtone() {
    incomingRingtone.pause();
    incomingRingtone.currentTime = 0;
}

function playOutgoingRingback() {
    stopIncomingRingtone();

    outgoingRingback.currentTime = 0;

    outgoingRingback.play().catch(error => {
        console.warn(
            "Outgoing ringback playback blocked:",
            error
        );
    });
}

function stopOutgoingRingback() {
    outgoingRingback.pause();
    outgoingRingback.currentTime = 0;
}

function stopAllCallSounds() {
    stopIncomingRingtone();
    stopOutgoingRingback();
}

/* =========================================================
   GLOBAL STATE
========================================================= */

let currentUser = null;
let currentUserData = {};

let activeConversationId = null;
let activeOtherUser = null;

let unsubscribeConversations = null;
let unsubscribeMessages = null;
let unsubscribeIncomingCalls = null;
let unsubscribeCall = null;
let unsubscribeCandidates = null;
let unsubscribeBlockStatus = null;

let conversationSnapshot = null;

let activeCallId = null;
let activeCallRole = null;
let activeCallData = null;

let peerConnection = null;
let localStream = null;
let remoteStream = null;

let candidateQueue = [];
let remoteDescriptionReady = false;
let signalReady = Promise.resolve();

let mediaRecorder = null;
let recordingStream = null;
let recordedChunks = [];
let recordingInterval = null;
let recordingCancelled = false;

let isMuted = false;
let isRemoteAudioMuted = false;

let isBlocked = false;
let callPreparing = false;
let callGeneration = 0;

let peopleSearchTimer = null;

let currentBlockStatus = {
    blockedByMe: false,
    blockedByThem: false,
    blocked: false
};

/* =========================================================
   HELPERS
========================================================= */

function toast(message) {
    const element = $("messagesToast");
    if (!element) return;

    element.textContent = message;
    element.classList.add("show");

    clearTimeout(toast.timer);

    toast.timer = setTimeout(() => {
        element.classList.remove("show");
    }, 3000);
}

function showError(prefix, error) {
    console.error(prefix, error);

    const code = error?.code || "";

    if (code === "permission-denied") {
        toast("Permission denied. Check the Firestore operation and rules.");
    } else if (code === "unavailable") {
        toast("Connection unavailable. Please try again.");
    } else {
        toast(error?.message || "Something went wrong.");
    }
}

function safeText(value) {
    return String(value || "").trim();
}

function userName(data = {}) {
    return data.name ||
        data.displayName ||
        data.username ||
        "IQRANIX User";
}

function userUsername(data = {}) {
    const username = data.username || "";
    return username.startsWith("@") ? username : `@${username}`;
}

function userAvatar(data = {}) {
    return data.avatar ||
        data.photoURL ||
        data.photoUrl ||
        DEFAULT_AVATAR;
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

function conversationIdFor(uidA, uidB) {
    return [uidA, uidB].sort().join("_");
}

function hiddenConversationRef(conversationId) {
    return doc(
        db,
        "users",
        currentUser.uid,
        "hiddenConversations",
        conversationId
    );
}

function conversationStateRef(uid, conversationId) {
    return doc(
        db,
        "users",
        uid,
        "conversationStates",
        conversationId
    );
}

function blockRef(blockerUid, blockedUid) {
    return doc(
        db,
        "blocks",
        blockerUid,
        "users",
        blockedUid
    );
}

function stopBlockListener() {
    unsubscribeBlockStatus?.();
    unsubscribeBlockStatus = null;
}

/* =========================================================
   BLOCK STATUS
========================================================= */

async function checkBlockStatus(otherUid) {
    const mine = await getDoc(
        blockRef(currentUser.uid, otherUid)
    );

    return {
        blockedByMe: mine.exists(),
        blockedByThem: false,
        blocked: mine.exists()
    };
}

function updateChatAvailability() {
    const form = $("messageForm");
    const audio = $("audioCallButton");
    const video = $("videoCallButton");

    if (form) {
        form.classList.toggle("blocked-composer", isBlocked);

        form.querySelectorAll("input,button").forEach(element => {
            element.disabled = isBlocked;
        });
    }

    if (audio) audio.disabled = isBlocked;
    if (video) video.disabled = isBlocked;

    let notice = $("blockedChatNotice");

    if (isBlocked) {
        if (!notice && $("chatView")) {
            notice = document.createElement("div");
            notice.id = "blockedChatNotice";
            notice.className = "blocked-chat-notice";
            notice.textContent =
                "You have blocked this user. Messaging and calling are unavailable.";
            $("chatView").appendChild(notice);
        }

        notice?.classList.remove("hidden");
    } else {
        notice?.classList.add("hidden");
    }
}

async function refreshBlockStatus() {
    if (!activeOtherUser) return;

    try {
        currentBlockStatus =
            await checkBlockStatus(activeOtherUser.uid);

        isBlocked = currentBlockStatus.blocked;

        updateChatAvailability();

    } catch (error) {
        showError("Block status error:", error);

        isBlocked = true;
        updateChatAvailability();
    }
}

function listenForBlockChanges(otherUid) {
    stopBlockListener();

    unsubscribeBlockStatus = onSnapshot(
        blockRef(currentUser.uid, otherUid),
        snapshot => {
            currentBlockStatus.blockedByMe = snapshot.exists();
            currentBlockStatus.blocked =
                currentBlockStatus.blockedByMe;

            isBlocked = currentBlockStatus.blocked;

            updateChatAvailability();
        },
        error => {
            console.error("Block listener error:", error);
        }
    );
}

/* =========================================================
   VIEW MANAGEMENT
========================================================= */

function showInbox() {
    $("inboxView")?.classList.remove("hidden");
    $("chatView")?.classList.add("hidden");
    $("newMessageView")?.classList.add("hidden");
    $("blockedUsersScreen")?.classList.add("hidden");

    activeConversationId = null;
    activeOtherUser = null;
    isBlocked = false;

    unsubscribeMessages?.();
    unsubscribeMessages = null;

    stopBlockListener();

    $("communityNavMount")?.classList.remove("hidden");

    document.body.classList.remove("chat-keyboard-open");
}

function showChat() {
    $("inboxView")?.classList.add("hidden");
    $("newMessageView")?.classList.add("hidden");
    $("blockedUsersScreen")?.classList.add("hidden");
    $("chatView")?.classList.remove("hidden");

    $("communityNavMount")?.classList.add("hidden");

    updateChatAvailability();
}

function showNewMessage() {
    $("inboxView")?.classList.add("hidden");
    $("chatView")?.classList.add("hidden");
    $("newMessageView")?.classList.remove("hidden");

    if ($("peopleSearchInput")) {
        $("peopleSearchInput").value = "";
    }

    if ($("peopleResults")) {
        $("peopleResults").innerHTML =
            '<p class="subtle-message">Search for someone to start a conversation.</p>';
    }

    $("communityNavMount")?.classList.add("hidden");

    $("peopleSearchInput")?.focus();
}

/* =========================================================
   AUTHENTICATION
========================================================= */

onAuthStateChanged(auth, async user => {
    if (!user) {
        unsubscribeConversations?.();
        unsubscribeIncomingCalls?.();
        stopBlockListener();
        stopAllCallSounds();

        toast("Please sign in to use Messages.");

        setTimeout(() => {
            location.href = "login.html";
        }, 1000);

        return;
    }

    currentUser = user;

    try {
        const userSnap = await getDoc(
            doc(db, "users", user.uid)
        );

        if (!userSnap.exists() || !userSnap.data().username) {
            toast("Complete your profile first.");

            setTimeout(() => {
                location.href = "create-username.html";
            }, 1000);

            return;
        }

        currentUserData = userSnap.data();

        listenForConversations();
        listenForIncomingCalls();

    } catch (error) {
        showError("Authentication error:", error);
        toast("Could not load your account.");
    }
});

/* =========================================================
   CONVERSATIONS
========================================================= */

function listenForConversations() {
    unsubscribeConversations?.();

    const conversationsQuery = query(
        collection(db, "conversations"),
        where("participants", "array-contains", currentUser.uid),
        orderBy("lastMessageAt", "desc")
    );

    unsubscribeConversations = onSnapshot(
        conversationsQuery,
        snapshot => {
            conversationSnapshot = snapshot;
            renderConversationList();
        },
        error => {
            showError("Conversation listener error:", error);
            toast("Could not load conversations.");
        }
    );
}

async function renderConversationList() {
    if (!conversationSnapshot || !currentUser) return;

    const list = $("conversationList");
    if (!list) return;

    list.innerHTML = "";

    const search = safeText(
        $("conversationSearch")?.value
    ).toLowerCase();

    const hiddenIds = new Set();
    const unreadIds = new Set();

    try {
        const [hiddenSnap, stateSnap] = await Promise.all([
            getDocs(
                collection(
                    db,
                    "users",
                    currentUser.uid,
                    "hiddenConversations"
                )
            ),
            getDocs(
                collection(
                    db,
                    "users",
                    currentUser.uid,
                    "conversationStates"
                )
            )
        ]);

        hiddenSnap.forEach(item => hiddenIds.add(item.id));

        stateSnap.forEach(item => {
            if (item.data().unread === true) {
                unreadIds.add(item.id);
            }
        });

    } catch (error) {
        console.warn("Private states could not be loaded:", error);
    }

    let visibleCount = 0;

    for (const conversationDoc of conversationSnapshot.docs) {
        if (hiddenIds.has(conversationDoc.id)) continue;

        const data = conversationDoc.data();

        const otherUid = (data.participants || [])
            .find(uid => uid !== currentUser.uid);

        if (!otherUid) continue;

        const names = data.participantNames || {};
        const usernames = data.participantUsernames || {};
        const photos = data.participantPhotos || {};

        const name =
            names[otherUid] ||
            usernames[otherUid] ||
            "IQRANIX User";

        const username = usernames[otherUid] || "";
        const avatar = photos[otherUid] || DEFAULT_AVATAR;
        const preview = data.lastMessage || "Start a conversation";

        if (
            search &&
            !`${name} ${username} ${preview}`.toLowerCase().includes(search)
        ) {
            continue;
        }

        visibleCount++;

        const item = document.createElement("button");
        item.className = "conversation-item";
        item.type = "button";

        if (unreadIds.has(conversationDoc.id)) {
            item.classList.add("unread");
        }

        const image = document.createElement("img");
        image.className = "conversation-avatar";
        image.src = avatar;
        image.alt = "";

        const details = document.createElement("div");
        details.className = "conversation-details";

        const top = document.createElement("div");
        top.className = "conversation-topline";

        const nameElement = document.createElement("span");
        nameElement.className = "conversation-name";
        nameElement.textContent = name;

        const time = document.createElement("span");
        time.className = "conversation-time";
        time.textContent = formatTime(data.lastMessageAt);

        top.append(nameElement, time);

        const bottom = document.createElement("div");
        bottom.className = "conversation-bottomline";

        const previewElement = document.createElement("span");
        previewElement.className = "conversation-preview";
        previewElement.textContent = preview;

        bottom.appendChild(previewElement);

        if (unreadIds.has(conversationDoc.id)) {
            const unreadDot = document.createElement("span");
            unreadDot.className = "conversation-unread-dot";
            unreadDot.setAttribute("aria-label", "Unread");
            bottom.appendChild(unreadDot);
        }

        details.append(top, bottom);
        item.append(image, details);

        item.addEventListener("click", () => {
            openConversation(conversationDoc.id, otherUid);
        });

        installConversationLongPress(
            item,
            conversationDoc.id,
            otherUid
        );

        list.appendChild(item);
    }

    if ($("conversationCount")) {
        $("conversationCount").textContent = visibleCount;
    }

    if (!visibleCount) {
        list.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">
                    <i class="fa-regular fa-paper-plane"></i>
                </div>
                <h3>${search ? "No results" : "Your messages"}</h3>
                <p>${search
                    ? "No conversations match your search."
                    : "Start a conversation with someone."}</p>
            </div>
        `;
    }
}

$("conversationSearch")?.addEventListener(
    "input",
    renderConversationList
);

/* =========================================================
   LONG-PRESS CONVERSATION MENU
========================================================= */

function installConversationLongPress(element, conversationId, otherUid) {
    let timer = null;
    let longPressed = false;

    const start = () => {
        longPressed = false;

        timer = setTimeout(() => {
            longPressed = true;
            showConversationMenu(conversationId, otherUid);
        }, 550);
    };

    const cancel = () => clearTimeout(timer);

    element.addEventListener("touchstart", start, { passive: true });
    element.addEventListener("touchend", cancel);
    element.addEventListener("touchmove", cancel);
    element.addEventListener("touchcancel", cancel);

    element.addEventListener("contextmenu", event => {
        event.preventDefault();
        longPressed = true;
        showConversationMenu(conversationId, otherUid);
    });

    element.addEventListener("click", event => {
        if (longPressed) {
            event.preventDefault();
            event.stopPropagation();
            longPressed = false;
        }
    }, true);
}

function showConversationMenu(conversationId, otherUid) {
    document.getElementById("conversationActionMenu")?.remove();

    const menu = document.createElement("div");
    menu.id = "conversationActionMenu";
    menu.className = "conversation-action-overlay";

    const panel = document.createElement("div");
    panel.className = "conversation-action-panel";

    const actions = [
        ["Open chat", "fa-comment",
            () => openConversation(conversationId, otherUid)],
        ["Mark as unread", "fa-envelope",
            () => markConversationUnread(conversationId)],
        ["Block user", "fa-ban",
            () => blockUser(otherUid)],
        ["Delete conversation", "fa-trash",
            () => hideConversation(conversationId)]
    ];

    actions.forEach(([label, icon, action]) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "conversation-action-button";

        if (
            label === "Block user" ||
            label === "Delete conversation"
        ) {
            button.classList.add("danger");
        }

        button.innerHTML =
            `<i class="fa-solid ${icon}"></i><span></span>`;

        button.querySelector("span").textContent = label;

        button.addEventListener("click", async () => {
            menu.remove();
            await action();
        });

        panel.appendChild(button);
    });

    const cancel = document.createElement("button");
    cancel.className = "conversation-action-cancel";
    cancel.textContent = "Cancel";
    cancel.addEventListener("click", () => menu.remove());

    panel.appendChild(cancel);
    menu.appendChild(panel);

    menu.addEventListener("click", event => {
        if (event.target === menu) menu.remove();
    });

    document.body.appendChild(menu);
}

/* =========================================================
   PRIVATE UNREAD STATE
========================================================= */

async function markConversationUnread(conversationId) {
    try {
        await setDoc(
            conversationStateRef(currentUser.uid, conversationId),
            {
                unread: true,
                updatedAt: serverTimestamp()
            },
            { merge: true }
        );

        toast("Marked as unread.");
        renderConversationList();

    } catch (error) {
        showError("Mark unread error:", error);
    }
}

async function clearConversationUnread(conversationId) {
    await setDoc(
        conversationStateRef(currentUser.uid, conversationId),
        {
            unread: false,
            updatedAt: serverTimestamp()
        },
        { merge: true }
    );
}

/* =========================================================
   HIDE CONVERSATION
========================================================= */

async function hideConversation(conversationId) {
    if (!confirm(
        "Delete this conversation from your inbox? The other person will still have their copy."
    )) {
        return;
    }

    try {
        await setDoc(hiddenConversationRef(conversationId), {
            hiddenAt: serverTimestamp()
        });

        toast("Conversation removed from your inbox.");
        renderConversationList();

    } catch (error) {
        showError("Hide conversation error:", error);
    }
}

/* =========================================================
   BLOCK / UNBLOCK USERS
========================================================= */

async function blockUser(otherUid) {
    if (!confirm(
        "Block this user? They will not be able to message or call you."
    )) {
        return;
    }

    try {
        await setDoc(blockRef(currentUser.uid, otherUid), {
            blockerUid: currentUser.uid,
            blockedUid: otherUid,
            createdAt: serverTimestamp()
        });

        if (activeOtherUser?.uid === otherUid) {
            currentBlockStatus.blockedByMe = true;
            currentBlockStatus.blocked = true;
            isBlocked = true;
            updateChatAvailability();
        }

        toast("User blocked.");
        renderConversationList();

    } catch (error) {
        showError("Block user error:", error);
    }
}

async function unblockUser(otherUid) {
    if (!confirm("Unblock this user?")) return;

    try {
        await deleteDoc(blockRef(currentUser.uid, otherUid));

        if (activeOtherUser?.uid === otherUid) {
            await refreshBlockStatus();
        }

        toast("User unblocked.");
        renderBlockedUsers();

    } catch (error) {
        showError("Unblock error:", error);
    }
}

async function renderBlockedUsers() {
    const container = $("blockedUsersList");
    if (!container) return;

    container.innerHTML =
        '<p class="subtle-message">Loading blocked users…</p>';

    try {
        const snapshot = await getDocs(
            collection(db, "blocks", currentUser.uid, "users")
        );

        container.innerHTML = "";

        if (snapshot.empty) {
            container.innerHTML =
                '<p class="subtle-message">You have not blocked anyone.</p>';
            return;
        }

        for (const blockedDoc of snapshot.docs) {
            const userSnap = await getDoc(
                doc(db, "users", blockedDoc.id)
            );

            const data = userSnap.exists() ? userSnap.data() : {};

            const row = document.createElement("div");
            row.className = "blocked-user-row";

            const image = document.createElement("img");
            image.src = userAvatar(data);
            image.alt = "";

            const name = document.createElement("strong");
            name.textContent = userName(data);

            const button = document.createElement("button");
            button.type = "button";
            button.textContent = "Unblock";
            button.addEventListener(
                "click",
                () => unblockUser(blockedDoc.id)
            );

            row.append(image, name, button);
            container.appendChild(row);
        }

    } catch (error) {
        showError("Blocked users error:", error);

        container.innerHTML =
            '<p class="subtle-message">Could not load blocked users.</p>';
    }
}

/* =========================================================
   OPEN CONVERSATION
========================================================= */

async function openConversation(conversationId, otherUid) {
    try {
        const otherSnap = await getDoc(
            doc(db, "users", otherUid)
        );

        if (!otherSnap.exists()) {
            toast("This user profile is unavailable.");
            return;
        }

        activeOtherUser = {
            uid: otherUid,
            ...otherSnap.data()
        };

        activeConversationId = conversationId;

        $("chatName").textContent = userName(activeOtherUser);
        $("chatUsername").textContent = userUsername(activeOtherUser);
        $("chatAvatar").src = userAvatar(activeOtherUser);

        showChat();

        await refreshBlockStatus();
        listenForBlockChanges(otherUid);

        await clearConversationUnread(conversationId);

        listenForMessages(conversationId);

    } catch (error) {
        showError("Open conversation error:", error);
        toast("Could not open this conversation.");
    }
}

/* =========================================================
   MESSAGE LIST
========================================================= */

function listenForMessages(conversationId) {
    unsubscribeMessages?.();

    const messagesQuery = query(
        collection(db, "conversations", conversationId, "messages"),
        orderBy("createdAt", "asc"),
        limit(200)
    );

    unsubscribeMessages = onSnapshot(
        messagesQuery,
        snapshot => {
            const list = $("messageList");
            if (!list) return;

            list.innerHTML = "";

            if (snapshot.empty) {
                list.innerHTML = `
                    <div class="chat-start-note">
                        <i class="fa-regular fa-comments"></i>
                        <p>This is the beginning of your conversation.</p>
                    </div>
                `;
                return;
            }

            snapshot.forEach(messageDoc => {
                renderMessage(messageDoc.id, messageDoc.data());
            });

            list.scrollTop = list.scrollHeight;
        },
        error => {
            showError("Messages listener error:", error);
            toast("Could not load messages.");
        }
    );
}

function renderMessage(messageId, data) {
    const mine = data.senderId === currentUser.uid;

    const row = document.createElement("div");
    row.className = `message-row ${mine ? "mine" : "theirs"}`;

    const bubble = document.createElement("div");
    bubble.className = "message-bubble";

    if (data.unsent) {
        bubble.classList.add("unsent-message");
        bubble.textContent = "This message was unsent.";

    } else if (data.type === "image" && data.mediaUrl) {
        const image = document.createElement("img");

        image.className = "message-image";
        image.src = data.mediaUrl;
        image.alt = "Shared image";
        image.loading = "lazy";

        image.addEventListener("click", () => {
            window.open(data.mediaUrl, "_blank", "noopener");
        });

        bubble.appendChild(image);

    } else if (data.type === "voice" && data.mediaUrl) {
        const voice = document.createElement("div");
        voice.className = "voice-message";

        const audio = document.createElement("audio");
        audio.controls = true;
        audio.preload = "none";
        audio.src = data.mediaUrl;

        voice.appendChild(audio);
        bubble.appendChild(voice);

    } else {
        bubble.textContent = data.text || "";
    }

    const time = document.createElement("div");
    time.className = "message-time";
    time.textContent = formatTime(data.createdAt);

    bubble.appendChild(time);

    if (mine && !data.unsent) {
        const unsend = document.createElement("button");
        unsend.className = "unsend-message-button";
        unsend.type = "button";
        unsend.textContent = "Unsend";

        unsend.addEventListener("click", () => {
            unsendMessage(messageId);
        });

        bubble.appendChild(unsend);
    }

    row.appendChild(bubble);
    $("messageList").appendChild(row);
}

/* =========================================================
   UNSEND MESSAGE
========================================================= */

async function unsendMessage(messageId) {
    if (!confirm(
        "Unsend this message for everyone in the conversation?"
    )) {
        return;
    }

    try {
        if (!activeConversationId) return;

        const messageRef = doc(
            db,
            "conversations",
            activeConversationId,
            "messages",
            messageId
        );

        const messageSnap = await getDoc(messageRef);

        if (!messageSnap.exists()) return;

        if (messageSnap.data().senderId !== currentUser.uid) {
            toast("You can only unsend your own messages.");
            return;
        }

        await deleteDoc(messageRef);

        toast("Message unsent for everyone.");

    } catch (error) {
        showError("Unsend error:", error);
    }
}

/* =========================================================
   SAVE MESSAGE
========================================================= */

async function saveMessage(messageData) {
    if (!activeConversationId || !activeOtherUser) {
        throw new Error("No conversation is open.");
    }

    const status = await checkBlockStatus(activeOtherUser.uid);

    if (status.blocked) {
        isBlocked = true;
        updateChatAvailability();

        throw new Error("You have blocked this user.");
    }

    const conversationRef = doc(
        db,
        "conversations",
        activeConversationId
    );

    const messageRef = doc(
        collection(conversationRef, "messages")
    );

    const batch = writeBatch(db);

    batch.set(messageRef, {
        ...messageData,
        senderId: currentUser.uid,
        receiverId: activeOtherUser.uid,
        createdAt: serverTimestamp()
    });

    batch.update(conversationRef, {
        lastMessage:
            messageData.type === "text"
                ? messageData.text
                : messageData.type === "image"
                    ? "Photo"
                    : "Voice message",

        lastMessageAt: serverTimestamp(),

        participantNames: {
            [currentUser.uid]: userName(currentUserData),
            [activeOtherUser.uid]: userName(activeOtherUser)
        },

        participantUsernames: {
            [currentUser.uid]: currentUserData.username || "",
            [activeOtherUser.uid]: activeOtherUser.username || ""
        },

        participantPhotos: {
            [currentUser.uid]: userAvatar(currentUserData),
            [activeOtherUser.uid]: userAvatar(activeOtherUser)
        }
    });

    await batch.commit();
}

/* =========================================================
   TEXT MESSAGE
========================================================= */

$("messageForm")?.addEventListener("submit", async event => {
    event.preventDefault();

    if (isBlocked) {
        toast("Messaging is unavailable.");
        return;
    }

    const input = $("messageInput");
    const message = safeText(input?.value);

    if (!message) return;

    if (message.length > 2000) {
        toast("Messages must be 2,000 characters or fewer.");
        return;
    }

    input.value = "";

    try {
        await saveMessage({
            type: "text",
            text: message
        });

    } catch (error) {
        console.error("Send message error:", error);

        input.value = message;

        if (error?.code === "permission-denied") {
            toast("Message denied by Firestore rules. Check the console error.");
        } else {
            toast(error.message || "Message could not be sent.");
        }
    }
});

/* =========================================================
   IMAGE MESSAGE
========================================================= */

$("attachImageButton")?.addEventListener("click", () => {
    if (isBlocked) return;
    $("imageInput")?.click();
});

$("imageInput")?.addEventListener("change", async event => {
    const file = event.target.files[0];

    if (!file) return;

    if (isBlocked) {
        toast("Messaging is unavailable.");
        event.target.value = "";
        return;
    }

    if (!file.type.startsWith("image/")) {
        toast("Please select an image.");
        event.target.value = "";
        return;
    }

    if (file.size > 15 * 1024 * 1024) {
        toast("Image must be smaller than 15 MB.");
        event.target.value = "";
        return;
    }

    try {
        toast("Uploading image…");

        const fileId = crypto.randomUUID();
        const path = `chat-media/${currentUser.uid}/${fileId}`;
        const fileRef = ref(storage, path);

        await uploadBytes(fileRef, file, {
            contentType: file.type
        });

        const mediaUrl = await getDownloadURL(fileRef);

        await saveMessage({
            type: "image",
            mediaUrl,
            storagePath: path,
            text: "Photo"
        });

        toast("Photo sent.");

    } catch (error) {
        showError("Image upload error:", error);
        toast("Photo upload failed. Check Firebase Storage and Firestore.");
    }

    event.target.value = "";
});

/* =========================================================
   VOICE NOTES
========================================================= */

$("voiceNoteButton")?.addEventListener("click", async () => {
    if (isBlocked) {
        toast("Messaging is unavailable.");
        return;
    }

    if (mediaRecorder && mediaRecorder.state === "recording") {
        stopVoiceRecording();
        return;
    }

    try {
        recordingStream = await navigator.mediaDevices.getUserMedia({
            audio: true
        });

        recordedChunks = [];
        recordingCancelled = false;

        const mimeType =
            MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
                ? "audio/webm;codecs=opus"
                : "audio/webm";

        mediaRecorder = new MediaRecorder(recordingStream, { mimeType });

        mediaRecorder.ondataavailable = event => {
            if (event.data.size > 0) {
                recordedChunks.push(event.data);
            }
        };

        mediaRecorder.onstop = async () => {
            recordingStream?.getTracks().forEach(track => track.stop());
            recordingStream = null;

            if (recordingCancelled || !recordedChunks.length) return;

            const blob = new Blob(recordedChunks, { type: mimeType });

            try {
                toast("Uploading voice message…");

                const fileId = crypto.randomUUID();
                const path =
                    `voice-notes/${currentUser.uid}/${fileId}.webm`;

                const fileRef = ref(storage, path);

                await uploadBytes(fileRef, blob, {
                    contentType: mimeType
                });

                const mediaUrl = await getDownloadURL(fileRef);

                await saveMessage({
                    type: "voice",
                    mediaUrl,
                    storagePath: path,
                    text: "Voice message"
                });

                toast("Voice message sent.");

            } catch (error) {
                showError("Voice note error:", error);
                toast("Voice message upload failed.");
            }
        };

        mediaRecorder.start();

        $("recordingNotice")?.classList.remove("hidden");

        $("voiceNoteButton").innerHTML =
            '<i class="fa-solid fa-stop"></i>';

        const startedAt = Date.now();

        recordingInterval = setInterval(() => {
            const seconds = Math.floor(
                (Date.now() - startedAt) / 1000
            );

            if ($("recordingTimer")) {
                $("recordingTimer").textContent =
                    `Recording voice message… ${seconds}s`;
            }
        }, 500);

    } catch (error) {
        showError("Microphone error:", error);
        toast("Microphone permission is required.");
    }
});

function stopVoiceRecording() {
    clearInterval(recordingInterval);

    $("recordingNotice")?.classList.add("hidden");

    if ($("voiceNoteButton")) {
        $("voiceNoteButton").innerHTML =
            '<i class="fa-solid fa-microphone"></i>';
    }

    if (mediaRecorder && mediaRecorder.state !== "inactive") {
        mediaRecorder.stop();
    }
}

$("cancelRecordingButton")?.addEventListener("click", () => {
    recordingCancelled = true;
    stopVoiceRecording();
    toast("Recording cancelled.");
});

/* =========================================================
   NEW MESSAGE / PEOPLE SEARCH
========================================================= */

$("newMessageButton")?.addEventListener("click", showNewMessage);
$("closeNewMessage")?.addEventListener("click", showInbox);
$("backToInbox")?.addEventListener("click", showInbox);
$("chatBackButton")?.addEventListener("click", showInbox);

$("peopleSearchInput")?.addEventListener("input", () => {
    clearTimeout(peopleSearchTimer);
    peopleSearchTimer = setTimeout(searchPeople, 350);
});

async function searchPeople() {
    const term = safeText(
        $("peopleSearchInput")?.value
    ).toLowerCase();

    if (term.length < 2) {
        $("peopleResults").innerHTML =
            '<p class="subtle-message">Type at least two characters.</p>';
        return;
    }

    $("peopleResults").innerHTML =
        '<p class="subtle-message">Searching…</p>';

    try {
        const usersSnapshot = await getDocs(
            query(collection(db, "users"), limit(100))
        );

        const results = $("peopleResults");
        results.innerHTML = "";

        let matches = 0;

        for (const userDoc of usersSnapshot.docs) {
            if (userDoc.id === currentUser.uid) continue;

            const data = userDoc.data();
            const name = userName(data);
            const username = data.username || "";

            if (
                !name.toLowerCase().includes(term) &&
                !username.toLowerCase().includes(term)
            ) {
                continue;
            }

            const status = await checkBlockStatus(userDoc.id);
            if (status.blocked) continue;

            matches++;

            const button = document.createElement("button");
            button.className = "person-result";
            button.type = "button";

            const image = document.createElement("img");
            image.src = userAvatar(data);
            image.alt = "";

            const details = document.createElement("div");

            const strong = document.createElement("strong");
            strong.textContent = name;

            const span = document.createElement("span");
            span.textContent =
                `@${username.replace(/^@/, "")}`;

            details.append(strong, span);
            button.append(image, details);

            button.addEventListener("click", () => {
                startConversation(userDoc.id, data);
            });

            results.appendChild(button);
        }

        if (!matches) {
            results.innerHTML =
                '<p class="subtle-message">No users found.</p>';
        }

    } catch (error) {
        showError("People search error:", error);

        $("peopleResults").innerHTML =
            '<p class="subtle-message">Could not search users.</p>';
    }
}

/* =========================================================
   CREATE CONVERSATION
========================================================= */

async function startConversation(otherUid, otherData) {
    try {
        const status = await checkBlockStatus(otherUid);

        if (status.blocked) {
            toast("You have blocked this user.");
            return;
        }

        const conversationId =
            conversationIdFor(currentUser.uid, otherUid);

        const conversationRef =
            doc(db, "conversations", conversationId);

        await setDoc(conversationRef, {
            participants: [currentUser.uid, otherUid],

            participantNames: {
                [currentUser.uid]: userName(currentUserData),
                [otherUid]: userName(otherData)
            },

            participantUsernames: {
                [currentUser.uid]: currentUserData.username || "",
                [otherUid]: otherData.username || ""
            },

            participantPhotos: {
                [currentUser.uid]: userAvatar(currentUserData),
                [otherUid]: userAvatar(otherData)
            },

            lastMessage: "",
            lastMessageAt: serverTimestamp(),
            createdAt: serverTimestamp()
        }, { merge: true });

        await openConversation(conversationId, otherUid);

    } catch (error) {
        showError("Create conversation error:", error);
        toast("Could not start conversation.");
    }
}

/* =========================================================
   CLOUDFLARE TURN CREDENTIALS
========================================================= */

async function getTurnIceServers() {
    const token = await currentUser.getIdToken(true);

    const response = await fetch(TURN_WORKER_URL, {
        method: "POST",
        headers: {
            "Authorization": `Bearer ${token}`,
            "Content-Type": "application/json"
        },
        body: "{}"
    });

    const data = await response.json();

    if (
        !response.ok ||
        !Array.isArray(data.iceServers) ||
        !data.iceServers.length
    ) {
        throw new Error(
            data.error || "TURN server configuration unavailable."
        );
    }

    return data.iceServers;
}

/* =========================================================
   CALL PREPARATION UI
========================================================= */

function showPreparingCall(type) {
    const screen = $("callPreparingScreen");

    if (!screen) {
        toast("Preparing call…");
        return;
    }

    $("preparingCallName").textContent = userName(activeOtherUser);
    $("preparingCallAvatar").src = userAvatar(activeOtherUser);

    $("preparingCallStatus").textContent =
        type === "video"
            ? "Preparing video call…"
            : "Preparing audio call…";

    screen.classList.remove("hidden");
}

function hidePreparingCall() {
    $("callPreparingScreen")?.classList.add("hidden");
}

$("cancelPreparingCallButton")?.addEventListener(
    "click",
    async () => {
        callGeneration++;
        callPreparing = false;
        hidePreparingCall();
        await cleanupCall(true);
    }
);

/* =========================================================
   CALL UI
========================================================= */

function showIncomingCall(data, callerData) {
    $("incomingCallerName").textContent = userName(callerData);
    $("incomingCallerAvatar").src = userAvatar(callerData);

    $("incomingCallType").textContent =
        data.type === "video"
            ? "Incoming video call"
            : "Incoming audio call";

    $("incomingCallScreen").classList.remove("hidden");
}

function showActiveCall(name, avatar, status = "Connecting") {
    $("activeCallName").textContent = name;
    $("activeCallAvatar").src = avatar;
    $("activeCallStatus").textContent = status;

    $("activeCallScreen").classList.remove("hidden");
    $("incomingCallScreen").classList.add("hidden");

    const videoCall = activeCallData?.type === "video";

    $("remoteVideo").classList.toggle("hidden", !videoCall);
    $("localVideo").classList.toggle("hidden", !videoCall);
}

function hideCallScreens() {
    $("incomingCallScreen")?.classList.add("hidden");
    $("activeCallScreen")?.classList.add("hidden");
    hidePreparingCall();

    if ($("remoteVideo")) $("remoteVideo").srcObject = null;
    if ($("localVideo")) $("localVideo").srcObject = null;
    if ($("remoteAudio")) $("remoteAudio").srcObject = null;
}

/* =========================================================
   INCOMING CALL LISTENER
========================================================= */

function listenForIncomingCalls() {
    unsubscribeIncomingCalls?.();

    const incomingQuery = query(
        collection(db, "calls"),
        where("calleeId", "==", currentUser.uid),
        where("status", "==", "ringing")
    );

    unsubscribeIncomingCalls = onSnapshot(
        incomingQuery,
        async snapshot => {
            if (activeCallId || callPreparing) return;

            for (const callDoc of snapshot.docs) {
                if (activeCallId || callPreparing) return;

                const data = callDoc.data();

                if (data.calleeId !== currentUser.uid) continue;

                let blockStatus;

                try {
                    blockStatus = await checkBlockStatus(data.callerId);
                } catch (error) {
                    console.error("Incoming call block check:", error);
                    continue;
                }

                if (blockStatus.blocked) {
                    try {
                        await updateDoc(
                            doc(db, "calls", callDoc.id),
                            {
                                status: "rejected",
                                endedAt: serverTimestamp()
                            }
                        );
                    } catch (error) {
                        console.warn("Could not reject blocked call:", error);
                    }

                    continue;
                }

                const callerSnap = await getDoc(
                    doc(db, "users", data.callerId)
                );

                const callerData = callerSnap.exists()
                    ? callerSnap.data()
                    : {};

                activeCallId = callDoc.id;
                activeCallRole = "callee";
                activeCallData = data;

                showIncomingCall(data, callerData);

                // Play the receiver's own ringtone.
                playIncomingRingtone();

                // Monitor the call in case the caller cancels or ends it.
                listenForCallChanges(activeCallId, "callee");

                break;
            }
        },
        error => {
            showError("Incoming call listener error:", error);
        }
    );
}

/* =========================================================
   WEBRTC PEER CONNECTION
========================================================= */

async function createPeerConnection(callId, role) {
    const iceServers = await getTurnIceServers();

    peerConnection = new RTCPeerConnection({
        iceServers,
        iceCandidatePoolSize: 10
    });

    remoteStream = new MediaStream();

    peerConnection.ontrack = event => {
        const tracks =
            event.streams[0]?.getTracks() || [event.track];

        tracks.forEach(track => {
            if (
                !remoteStream.getTracks().some(
                    existing => existing.id === track.id
                )
            ) {
                remoteStream.addTrack(track);
            }
        });

        if (activeCallData?.type === "video") {
            $("remoteVideo").srcObject = remoteStream;
        } else {
            $("remoteAudio").srcObject = remoteStream;
        }
    };

    peerConnection.oniceconnectionstatechange = () => {
        const state = peerConnection?.iceConnectionState;

        if (state === "connected" || state === "completed") {
            $("activeCallStatus").textContent = "Connected";
        } else if (state === "disconnected") {
            $("activeCallStatus").textContent = "Reconnecting…";
        } else if (state === "failed") {
            $("activeCallStatus").textContent = "Connection failed";
        }
    };

    const ownCandidateCollection =
        role === "caller"
            ? "callerCandidates"
            : "calleeCandidates";

    peerConnection.onicecandidate = async event => {
        if (!event.candidate) return;

        try {
            await signalReady;

            await addDoc(
                collection(
                    db,
                    "calls",
                    callId,
                    ownCandidateCollection
                ),
                event.candidate.toJSON()
            );

        } catch (error) {
            showError("ICE candidate write error:", error);
        }
    };

    if (localStream) {
        localStream.getTracks().forEach(track => {
            peerConnection.addTrack(track, localStream);
        });
    }

    return peerConnection;
}

/* =========================================================
   REMOTE ICE CANDIDATES
========================================================= */

async function addRemoteCandidate(candidateData) {
    if (!peerConnection || !candidateData) return;

    const candidate = new RTCIceCandidate(candidateData);

    if (!remoteDescriptionReady) {
        candidateQueue.push(candidate);
        return;
    }

    try {
        await peerConnection.addIceCandidate(candidate);
    } catch (error) {
        console.warn("Could not add ICE candidate:", error);
    }
}

async function flushCandidateQueue() {
    remoteDescriptionReady = true;

    const queued = [...candidateQueue];
    candidateQueue = [];

    for (const candidate of queued) {
        try {
            await peerConnection.addIceCandidate(candidate);
        } catch (error) {
            console.warn("Queued candidate error:", error);
        }
    }
}

function listenForRemoteCandidates(callId, remoteRole) {
    unsubscribeCandidates?.();

    const remoteCandidateCollection =
        remoteRole === "caller"
            ? "callerCandidates"
            : "calleeCandidates";

    unsubscribeCandidates = onSnapshot(
        collection(
            db,
            "calls",
            callId,
            remoteCandidateCollection
        ),
        snapshot => {
            snapshot.docChanges().forEach(change => {
                if (change.type === "added") {
                    addRemoteCandidate(change.doc.data());
                }
            });
        },
        error => {
            showError("Remote candidate listener error:", error);
        }
    );
}

/* =========================================================
   CALL DOCUMENT LISTENER
========================================================= */

function listenForCallChanges(callId, role) {
    unsubscribeCall?.();

    unsubscribeCall = onSnapshot(
        doc(db, "calls", callId),
        async snapshot => {
            if (!snapshot.exists()) return;

            const data = snapshot.data();

            // Caller stops hearing ringback once the receiver answers.
            if (
                role === "caller" &&
                data.status === "answered"
            ) {
                stopOutgoingRingback();
            }

            // Both sides stop ringing when the call is rejected.
            if (data.status === "rejected") {
                stopAllCallSounds();
                toast("Call declined.");
                await cleanupCall(false);
                return;
            }

            // Both sides stop ringing when the call ends.
            if (data.status === "ended") {
                stopAllCallSounds();
                toast("Call ended.");
                await cleanupCall(false);
                return;
            }

            if (
                role === "caller" &&
                data.status === "answered" &&
                data.answer &&
                peerConnection &&
                !peerConnection.currentRemoteDescription
            ) {
                try {
                    await peerConnection.setRemoteDescription(
                        new RTCSessionDescription(data.answer)
                    );

                    await flushCandidateQueue();

                    $("activeCallStatus").textContent = "Connecting…";

                } catch (error) {
                    showError("Apply answer error:", error);
                    toast("Could not connect the call.");
                    await cleanupCall(true);
                }
            }
        },
        error => {
            showError("Call listener error:", error);
        }
    );
}

/* =========================================================
   START CALL
========================================================= */

async function startCall(type) {
    if (!activeConversationId || !activeOtherUser) {
        toast("Open a conversation first.");
        return;
    }

    if (isBlocked) {
        toast("You cannot call this user.");
        return;
    }

    if (activeCallId || callPreparing) {
        toast("A call is already active or preparing.");
        return;
    }

    const thisGeneration = ++callGeneration;
    callPreparing = true;

    stopAllCallSounds();
    showPreparingCall(type);

    try {
        const blockStatus =
            await checkBlockStatus(activeOtherUser.uid);

        if (blockStatus.blocked) {
            throw new Error("You have blocked this user.");
        }

        localStream = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: type === "video"
                ? { facingMode: "user" }
                : false
        });

        if (thisGeneration !== callGeneration) {
            localStream.getTracks().forEach(track => track.stop());
            localStream = null;
            return;
        }

        activeCallData = {
            type,
            callerId: currentUser.uid,
            calleeId: activeOtherUser.uid
        };

        const callRef = doc(collection(db, "calls"));

        activeCallId = callRef.id;
        activeCallRole = "caller";

        let releaseSignal;

        signalReady = new Promise(resolve => {
            releaseSignal = resolve;
        });

        await createPeerConnection(activeCallId, "caller");

        const offer = await peerConnection.createOffer();

        await peerConnection.setLocalDescription(offer);

        if (thisGeneration !== callGeneration) {
            await cleanupCall(false);
            return;
        }

        await setDoc(callRef, {
            callerId: currentUser.uid,
            calleeId: activeOtherUser.uid,
            type,
            status: "ringing",
            conversationId: activeConversationId,

            offer: {
                type: peerConnection.localDescription.type,
                sdp: peerConnection.localDescription.sdp
            },

            createdAt: serverTimestamp()
        });

        releaseSignal();

        if (type === "video") {
            $("localVideo").srcObject = localStream;
        }

        hidePreparingCall();
        callPreparing = false;

        showActiveCall(
            userName(activeOtherUser),
            userAvatar(activeOtherUser),
            "Calling…"
        );

        // Play the caller's separate outgoing ringback.
        playOutgoingRingback();

        listenForRemoteCandidates(activeCallId, "callee");
        listenForCallChanges(activeCallId, "caller");

    } catch (error) {
        showError("Start call error:", error);

        callPreparing = false;
        hidePreparingCall();

        stopAllCallSounds();

        if (error.name === "NotAllowedError") {
            toast("Allow microphone and camera permissions.");
        } else if (error.code === "permission-denied") {
            toast("Call denied by Firestore rules. Check the console error.");
        } else {
            toast(error.message || "Could not start the call.");
        }

        await cleanupCall(false);
    }
}

/* =========================================================
   ACCEPT INCOMING CALL
========================================================= */

$("acceptCallButton")?.addEventListener(
    "click",
    async () => {
        if (!activeCallId || !activeCallData) return;

        // Stop the receiver's ringtone immediately on answer.
        stopIncomingRingtone();

        try {
            const status =
                await checkBlockStatus(activeCallData.callerId);

            if (status.blocked) {
                toast("This call is unavailable.");
                await cleanupCall(true);
                return;
            }

            localStream =
                await navigator.mediaDevices.getUserMedia({
                    audio: true,
                    video: activeCallData.type === "video"
                        ? { facingMode: "user" }
                        : false
                });

            let releaseSignal;

            signalReady = new Promise(resolve => {
                releaseSignal = resolve;
            });

            await createPeerConnection(activeCallId, "callee");

            const callRef = doc(db, "calls", activeCallId);
            const callSnap = await getDoc(callRef);

            if (!callSnap.exists()) {
                throw new Error("This call is no longer available.");
            }

            const data = callSnap.data();

            if (data.status !== "ringing") {
                throw new Error("This call is no longer ringing.");
            }

            await peerConnection.setRemoteDescription(
                new RTCSessionDescription(data.offer)
            );

            await flushCandidateQueue();

            const answer = await peerConnection.createAnswer();

            await peerConnection.setLocalDescription(answer);

            await updateDoc(callRef, {
                status: "answered",
                answer: {
                    type: peerConnection.localDescription.type,
                    sdp: peerConnection.localDescription.sdp
                },
                answeredAt: serverTimestamp()
            });

            releaseSignal();

            const callerSnap = await getDoc(
                doc(db, "users", data.callerId)
            );

            const callerData = callerSnap.exists()
                ? callerSnap.data()
                : {};

            if (data.type === "video") {
                $("localVideo").srcObject = localStream;
            }

            showActiveCall(
                userName(callerData),
                userAvatar(callerData),
                "Connecting…"
            );

            listenForRemoteCandidates(activeCallId, "caller");
            listenForCallChanges(activeCallId, "callee");

        } catch (error) {
            showError("Accept call error:", error);
            toast(error.message || "Could not answer the call.");
            await cleanupCall(true);
        }
    }
);

/* =========================================================
   DECLINE INCOMING CALL
========================================================= */

$("declineCallButton")?.addEventListener(
    "click",
    async () => {
        if (!activeCallId) return;

        stopIncomingRingtone();

        try {
            await updateDoc(
                doc(db, "calls", activeCallId),
                {
                    status: "rejected",
                    endedAt: serverTimestamp()
                }
            );
        } catch (error) {
            showError("Decline call error:", error);
        }

        await cleanupCall(false);
    }
);

/* =========================================================
   CALL CONTROLS
========================================================= */

$("muteCallButton")?.addEventListener("click", () => {
    if (!localStream) return;

    isMuted = !isMuted;

    localStream.getAudioTracks().forEach(track => {
        track.enabled = !isMuted;
    });

    $("muteCallButton").innerHTML = isMuted
        ? '<i class="fa-solid fa-microphone-slash"></i><span>Unmute</span>'
        : '<i class="fa-solid fa-microphone"></i><span>Mute</span>';
});

$("speakerCallButton")?.addEventListener("click", () => {
    isRemoteAudioMuted = !isRemoteAudioMuted;

    $("remoteAudio").muted = isRemoteAudioMuted;
    $("remoteVideo").muted = isRemoteAudioMuted;

    $("speakerCallButton").innerHTML = isRemoteAudioMuted
        ? '<i class="fa-solid fa-volume-xmark"></i><span>Unmute audio</span>'
        : '<i class="fa-solid fa-volume-high"></i><span>Audio</span>';
});

$("endCallButton")?.addEventListener(
    "click",
    async () => {
        await cleanupCall(true);
    }
);

$("audioCallButton")?.addEventListener(
    "click",
    () => startCall("audio")
);

$("videoCallButton")?.addEventListener(
    "click",
    () => startCall("video")
);

/* =========================================================
   CALL CLEANUP
========================================================= */

async function cleanupCall(notifyOtherUser) {
    // Always stop both signature sounds.
    stopAllCallSounds();

    const callId = activeCallId;

    if (notifyOtherUser && callId) {
        try {
            const callRef = doc(db, "calls", callId);
            const snap = await getDoc(callRef);

            if (snap.exists()) {
                const status = snap.data().status;

                if (
                    status === "ringing" ||
                    status === "answered"
                ) {
                    await updateDoc(callRef, {
                        status: "ended",
                        endedAt: serverTimestamp()
                    });
                }
            }
        } catch (error) {
            showError("Call end update error:", error);
        }
    }

    unsubscribeCall?.();
    unsubscribeCandidates?.();

    unsubscribeCall = null;
    unsubscribeCandidates = null;

    if (peerConnection) {
        peerConnection.onicecandidate = null;
        peerConnection.ontrack = null;
        peerConnection.close();
        peerConnection = null;
    }

    localStream?.getTracks().forEach(track => track.stop());
    remoteStream?.getTracks().forEach(track => track.stop());

    localStream = null;
    remoteStream = null;

    if ($("remoteAudio")) $("remoteAudio").srcObject = null;
    if ($("remoteVideo")) $("remoteVideo").srcObject = null;
    if ($("localVideo")) $("localVideo").srcObject = null;

    activeCallId = null;
    activeCallRole = null;
    activeCallData = null;

    candidateQueue = [];
    remoteDescriptionReady = false;
    signalReady = Promise.resolve();

    isMuted = false;
    isRemoteAudioMuted = false;

    callPreparing = false;

    if ($("muteCallButton")) {
        $("muteCallButton").innerHTML =
            '<i class="fa-solid fa-microphone"></i><span>Mute</span>';
    }

    if ($("speakerCallButton")) {
        $("speakerCallButton").innerHTML =
            '<i class="fa-solid fa-volume-high"></i><span>Audio</span>';
    }

    hideCallScreens();
}

/* =========================================================
   ANDROID KEYBOARD VIEWPORT
========================================================= */

function setupKeyboardViewport() {
    const viewport = window.visualViewport;

    if (!viewport) return;

    const update = () => {
        const keyboardHeight = Math.max(
            0,
            window.innerHeight -
            viewport.height -
            viewport.offsetTop
        );

        document.documentElement.style.setProperty(
            "--keyboard-height",
            `${keyboardHeight}px`
        );

        document.documentElement.style.setProperty(
            "--visual-height",
            `${viewport.height}px`
        );

        document.body.classList.toggle(
            "chat-keyboard-open",
            keyboardHeight > 100 &&
            !$("chatView")?.classList.contains("hidden")
        );
    };

    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    window.addEventListener("resize", update);

    update();
}

setupKeyboardViewport();

/* =========================================================
   BLOCKED USERS SCREEN
========================================================= */

$("blockedUsersButton")?.addEventListener("click", () => {
    const screen = $("blockedUsersScreen");

    if (!screen) {
        toast("Blocked users screen is missing from the HTML.");
        return;
    }

    $("inboxView")?.classList.add("hidden");
    $("chatView")?.classList.add("hidden");
    $("newMessageView")?.classList.add("hidden");

    screen.classList.remove("hidden");

    $("communityNavMount")?.classList.add("hidden");

    renderBlockedUsers();
});

$("closeBlockedUsers")?.addEventListener("click", () => {
    $("blockedUsersScreen")?.classList.add("hidden");
    $("inboxView")?.classList.remove("hidden");

    $("communityNavMount")?.classList.remove("hidden");

    renderConversationList();
});

/* =========================================================
   PAGE CLEANUP
========================================================= */

window.addEventListener("beforeunload", () => {
    stopAllCallSounds();

    unsubscribeConversations?.();
    unsubscribeMessages?.();
    unsubscribeIncomingCalls?.();
    unsubscribeCall?.();
    unsubscribeCandidates?.();
    stopBlockListener();

    peerConnection?.close();

    localStream?.getTracks().forEach(track => track.stop());
    remoteStream?.getTracks().forEach(track => track.stop());
    recordingStream?.getTracks().forEach(track => track.stop());

    clearInterval(recordingInterval);
});

/* =========================================================
   END IQRANIX MESSAGES
========================================================= */
