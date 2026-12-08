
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
   Phone-first interface
   Firebase SDK 12.17.1

   Text • Images • Voice notes
   Audio calls • Video calls
   Edit • Recall • Block • Private inbox state
========================================================= */

const storage = getStorage(app);

const TURN_WORKER_URL =
    "https://iqranix-turn-auth.athmanbilal16.workers.dev/";

const $ = id => document.getElementById(id);

const DEFAULT_AVATAR =
    "https://ui-avatars.com/api/?name=User&background=101d35&color=d9bd83";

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
let releaseSignalGate = null;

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
let incomingCallBusy = false;

const incomingCallSeen = new Set();

let cachedTurnIceServers = null;
let cachedTurnExpiry = 0;
let turnRequestPromise = null;

let currentFilter = "all";
let pendingMediaFile = null;
let editingMessageId = null;
let editingOriginalText = "";

let currentBlockStatus = {
    blockedByMe: false,
    blockedByThem: false,
    blocked: false
};

/* =========================================================
   GENERAL HELPERS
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

    if (error?.code === "permission-denied") {
        toast("Permission denied. Check Firebase rules.");
    } else if (error?.code === "unavailable") {
        toast("Connection unavailable. Please try again.");
    } else {
        toast(error?.message || "Something went wrong.");
    }
}

function safeText(value) {
    return String(value || "").trim();
}

function userName(data = {}) {
    return (
        data.name ||
        data.displayName ||
        data.username ||
        "IQRANIX User"
    );
}

function userUsername(data = {}) {
    const username = data.username || "";
    return username.startsWith("@")
        ? username
        : `@${username}`;
}

function userAvatar(data = {}) {
    return (
        data.avatar ||
        data.photoURL ||
        data.photoUrl ||
        DEFAULT_AVATAR
    );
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

function isCurrentCall(callId, generation = callGeneration) {
    return (
        activeCallId === callId &&
        callGeneration === generation
    );
}

/* =========================================================
   CALL SOUNDS
========================================================= */

function stopIncomingRingtone() {
    incomingRingtone.pause();
    incomingRingtone.currentTime = 0;
}

function stopOutgoingRingback() {
    outgoingRingback.pause();
    outgoingRingback.currentTime = 0;
}

function stopAllCallSounds() {
    stopIncomingRingtone();
    stopOutgoingRingback();
}

function playIncomingRingtone() {
    stopOutgoingRingback();

    incomingRingtone.currentTime = 0;

    incomingRingtone.play().catch(error => {
        console.warn("Incoming ringtone blocked:", error);
    });
}

function playOutgoingRingback() {
    stopIncomingRingtone();

    outgoingRingback.currentTime = 0;

    outgoingRingback.play().catch(error => {
        console.warn("Outgoing ringback blocked:", error);
    });
}

/* =========================================================
   SIGNAL GATE
========================================================= */

function createSignalGate() {
    releaseSignalGate = null;

    signalReady = new Promise(resolve => {
        releaseSignalGate = resolve;
    });
}

function releaseSignal() {
    if (!releaseSignalGate) return;

    const release = releaseSignalGate;
    releaseSignalGate = null;

    release();
}

function resetSignalGate() {
    releaseSignal();
    signalReady = Promise.resolve();
}

/* =========================================================
   VIEW MANAGEMENT
========================================================= */

function setHidden(element, hidden) {
    if (!element) return;

    element.hidden = hidden;
    element.classList.toggle("hidden", hidden);
}

function showInbox() {
    setHidden($("inboxView"), false);
    setHidden($("chatView"), true);

    setHidden($("newMessagePanel"), true);

    activeConversationId = null;
    activeOtherUser = null;
    isBlocked = false;

    unsubscribeMessages?.();
    unsubscribeMessages = null;

    stopBlockListener();

    setHidden($("communityNavMount"), false);

    document.body.classList.remove("chat-keyboard-open");

    closeDrawer();
    closeChatDetails();
    cancelEditing();
}

function showChat() {
    setHidden($("inboxView"), true);
    setHidden($("newMessagePanel"), true);
    setHidden($("chatView"), false);

    setHidden($("communityNavMount"), true);

    updateChatAvailability();
    closeDrawer();

    requestAnimationFrame(() => {
        const list = $("messageList");
        if (list) list.scrollTop = list.scrollHeight;
    });
}

function showNewMessage() {
    setHidden($("inboxView"), true);
    setHidden($("chatView"), true);
    setHidden($("newMessagePanel"), false);

    const input = $("usernameSearch");

    if (input) input.value = "";

    if ($("usernameResults")) {
        $("usernameResults").innerHTML =
            '<p class="subtle-message">Search for someone to start a conversation.</p>';
    }

    setHidden($("communityNavMount"), true);

    closeDrawer();
    input?.focus();
}

/* =========================================================
   NAVIGATION DRAWER
========================================================= */

function openDrawer() {
    const drawer = $("navigationDrawer");
    const backdrop = $("drawerBackdrop");

    if (!drawer || !backdrop) return;

    setHidden(backdrop, false);

    drawer.classList.add("open");
    drawer.setAttribute("aria-hidden", "false");

    document.body.classList.add("drawer-open");
}

function closeDrawer() {
    const drawer = $("navigationDrawer");
    const backdrop = $("drawerBackdrop");

    drawer?.classList.remove("open");
    drawer?.setAttribute("aria-hidden", "true");

    setHidden(backdrop, true);

    document.body.classList.remove("drawer-open");
}

$("menuButton")?.addEventListener("click", openDrawer);
$("closeDrawerBtn")?.addEventListener("click", closeDrawer);
$("drawerBackdrop")?.addEventListener("click", closeDrawer);

document.querySelectorAll(".drawer-link").forEach(button => {
    button.addEventListener("click", () => {
        const destination = button.dataset.destination;

        if (destination === "messages") {
            showInbox();
            return;
        }

        if (destination === "people") {
            showNewMessage();
            return;
        }

        closeDrawer();

        if (destination === "moments") {
            toast("Moments is not connected to this Messages page yet.");
        } else if (destination === "privacy") {
            toast("Privacy controls are not yet connected to this screen.");
        } else if (destination === "more") {
            toast("More features will be connected here.");
        }
    });
});

/* =========================================================
   HELP CENTRE
========================================================= */

function openHelp() {
    setHidden($("helpOverlay"), false);
}

function closeHelp() {
    setHidden($("helpOverlay"), true);
}

$("helpButton")?.addEventListener("click", openHelp);
$("closeHelpBtn")?.addEventListener("click", closeHelp);
$("closeHelpDoneBtn")?.addEventListener("click", closeHelp);

/* =========================================================
   CHAT DETAILS MENU
========================================================= */

function closeChatDetails() {
    setHidden($("chatDetailsMenu"), true);
}

$("chatMoreButton")?.addEventListener("click", () => {
    const menu = $("chatDetailsMenu");

    if (!menu) return;

    setHidden(menu, !menu.hidden);
});

$("viewChatProfileBtn")?.addEventListener("click", () => {
    closeChatDetails();

    if (!activeOtherUser) return;

    openProfilePopup(activeOtherUser);
});

$("searchInChatBtn")?.addEventListener("click", () => {
    closeChatDetails();

    const term = prompt("Search this conversation:");

    if (!term || !activeConversationId) return;

    const messages = document.querySelectorAll(".message-bubble");
    let found = false;

    messages.forEach(message => {
        const match = message.textContent
            .toLowerCase()
            .includes(term.toLowerCase());

        message.classList.toggle("search-match", match);

        if (match) {
            found = true;
            message.scrollIntoView({
                behavior: "smooth",
                block: "center"
            });
        }
    });

    toast(found ? "Matching messages highlighted." : "No matching messages found.");
});

$("saveChatBtn")?.addEventListener("click", () => {
    closeChatDetails();

    if (!activeConversationId) return;

    toast("This conversation is already preserved in your inbox.");
});

$("blockUserBtn")?.addEventListener("click", () => {
    closeChatDetails();

    if (activeOtherUser) {
        blockUser(activeOtherUser.uid);
    }
});

/* =========================================================
   PROFILE POPUP
========================================================= */

function openProfilePopup(data) {
    $("popupAvatar").src = userAvatar(data);
    $("popupName").textContent = userName(data);
    $("popupUsername").textContent = userUsername(data);

    setHidden($("profilePopup"), false);

    $("popupMessageBtn").onclick = () => {
        setHidden($("profilePopup"), true);
    };

    $("popupBlockBtn").onclick = () => {
        setHidden($("profilePopup"), true);

        if (data.uid) {
            blockUser(data.uid);
        }
    };
}

$("chatProfileButton")?.addEventListener("click", () => {
    if (activeOtherUser) openProfilePopup(activeOtherUser);
});

$("closeProfilePopupBtn")?.addEventListener("click", () => {
    setHidden($("profilePopup"), true);
});

/* =========================================================
   BLOCK STATUS
========================================================= */

function stopBlockListener() {
    unsubscribeBlockStatus?.();
    unsubscribeBlockStatus = null;
}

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

        form.querySelectorAll("input, button, textarea").forEach(element => {
            element.disabled = isBlocked;
        });
    }

    if (audio) audio.disabled = isBlocked;
    if (video) video.disabled = isBlocked;

    const notice = $("blockedChatNotice");

    if (isBlocked) {
        if (!notice && $("chatView")) {
            const element = document.createElement("div");

            element.id = "blockedChatNotice";
            element.className = "blocked-chat-notice";
            element.textContent =
                "You have blocked this user. Messaging and calling are unavailable.";

            $("chatView").appendChild(element);
        }

        $("blockedChatNotice")?.classList.remove("hidden");
    } else {
        $("blockedChatNotice")?.classList.add("hidden");
    }
}

async function refreshBlockStatus() {
    if (!activeOtherUser) return;

    try {
        currentBlockStatus = await checkBlockStatus(activeOtherUser.uid);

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
            currentBlockStatus.blocked = snapshot.exists();

            isBlocked = currentBlockStatus.blocked;

            updateChatAvailability();
        },
        error => {
            console.error("Block listener error:", error);
        }
    );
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

        if ($("drawerUserName")) {
            $("drawerUserName").textContent =
                userName(currentUserData);
        }

        if ($("drawerUserStatus")) {
            $("drawerUserStatus").textContent =
                userUsername(currentUserData);
        }

        if ($("drawerUserAvatar")) {
            $("drawerUserAvatar").src =
                userAvatar(currentUserData);
        }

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

async function getPrivateConversationStates() {
    const hiddenIds = new Set();
    const unreadIds = new Set();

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

    return { hiddenIds, unreadIds };
}

async function renderConversationList() {
    if (!conversationSnapshot || !currentUser) return;

    const list = $("conversationList");
    if (!list) return;

    list.innerHTML = "";

    const search = safeText(
        $("conversationSearch")?.value
    ).toLowerCase();

    let hiddenIds = new Set();
    let unreadIds = new Set();

    try {
        const states = await getPrivateConversationStates();

        hiddenIds = states.hiddenIds;
        unreadIds = states.unreadIds;
    } catch (error) {
        console.warn("Private states could not be loaded:", error);
    }

    let visibleCount = 0;
    let unreadCount = 0;
    let groupCount = 0;

    const fragment = document.createDocumentFragment();

    for (const conversationDoc of conversationSnapshot.docs) {
        if (hiddenIds.has(conversationDoc.id)) continue;

        const data = conversationDoc.data();

        const participants = data.participants || [];

        const otherUid = participants.find(
            uid => uid !== currentUser.uid
        );

        if (!otherUid) continue;

        const isGroup = participants.length > 2;

        if (isGroup) groupCount++;

        if (unreadIds.has(conversationDoc.id)) {
            unreadCount++;
        }

        if (currentFilter === "unread" &&
            !unreadIds.has(conversationDoc.id)) {
            continue;
        }

        if (currentFilter === "groups" && !isGroup) {
            continue;
        }

        const names = data.participantNames || {};
        const usernames = data.participantUsernames || {};
        const photos = data.participantPhotos || {};

        const name = names[otherUid] ||
            usernames[otherUid] ||
            "IQRANIX User";

        const username = usernames[otherUid] || "";
        const avatar = photos[otherUid] || DEFAULT_AVATAR;

        const preview = data.lastMessage || "Start a conversation";

        if (
            search &&
            !`${name} ${username} ${preview}`
                .toLowerCase()
                .includes(search)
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
            const dot = document.createElement("span");
            dot.className = "conversation-unread-dot";
            dot.setAttribute("aria-label", "Unread");
            bottom.appendChild(dot);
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

        fragment.appendChild(item);
    }

    list.appendChild(fragment);

    if ($("allCount")) {
        $("allCount").textContent =
            conversationSnapshot.size - hiddenIds.size;
    }

    if ($("unreadCount")) {
        $("unreadCount").textContent = unreadCount;
    }

    if ($("groupsCount")) {
        $("groupsCount").textContent = groupCount;
    }

    if ($("emptyConversations")) {
        setHidden(
            $("emptyConversations"),
            visibleCount !== 0
        );
    }

    if ($("searchStatus")) {
        $("searchStatus").textContent =
            visibleCount
                ? `${visibleCount} conversation${visibleCount === 1 ? "" : "s"}`
                : "";
    }

    if ($("conversationCount")) {
        $("conversationCount").textContent = visibleCount;
    }
}

$("conversationSearch")?.addEventListener(
    "input",
    renderConversationList
);

$("clearSearchBtn")?.addEventListener("click", () => {
    $("conversationSearch").value = "";
    $("clearSearchBtn").hidden = true;
    renderConversationList();
});

$("conversationSearch")?.addEventListener("input", () => {
    if ($("clearSearchBtn")) {
        $("clearSearchBtn").hidden =
            !$("conversationSearch").value;
    }
});

$("refreshMessagesBtn")?.addEventListener("click", () => {
    renderConversationList();
    toast("Conversation list refreshed.");
});

$("emptyNewMessageBtn")?.addEventListener(
    "click",
    showNewMessage
);

$("newMessageBtn")?.addEventListener(
    "click",
    showNewMessage
);

/* =========================================================
   CONVERSATION FILTERS
========================================================= */

document.querySelectorAll(".filter-button").forEach(button => {
    button.addEventListener("click", () => {
        currentFilter = button.dataset.filter || "all";

        document.querySelectorAll(".filter-button").forEach(item => {
            item.classList.toggle("active", item === button);
        });

        renderConversationList();
    });
});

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

    element.addEventListener("touchstart", start, {
        passive: true
    });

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
    $("conversationActionMenu")?.remove();

    const overlay = document.createElement("div");
    overlay.id = "conversationActionMenu";
    overlay.className = "conversation-action-overlay";

    const panel = document.createElement("div");
    panel.className = "conversation-action-panel";

    const actions = [
        ["Open chat", () => openConversation(conversationId, otherUid)],
        ["Mark as unread", () => markConversationUnread(conversationId)],
        ["Block user", () => blockUser(otherUid)],
        ["Delete from inbox", () => hideConversation(conversationId)]
    ];

    actions.forEach(([label, action]) => {
        const button = document.createElement("button");

        button.type = "button";
        button.className = "conversation-action-button";
        button.textContent = label;

        if (
            label === "Block user" ||
            label === "Delete from inbox"
        ) {
            button.classList.add("danger");
        }

        button.addEventListener("click", async () => {
            overlay.remove();
            await action();
        });

        panel.appendChild(button);
    });

    const cancel = document.createElement("button");

    cancel.type = "button";
    cancel.className = "conversation-action-cancel";
    cancel.textContent = "Cancel";
    cancel.addEventListener("click", () => overlay.remove());

    panel.appendChild(cancel);
    overlay.appendChild(panel);

    overlay.addEventListener("click", event => {
        if (event.target === overlay) overlay.remove();
    });

    document.body.appendChild(overlay);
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
        "Remove this conversation from your inbox? The other person will still have their copy."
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
   BLOCK / UNBLOCK
========================================================= */

async function blockUser(otherUid) {
    if (!confirm(
        "Block this user? Messaging and calling will be unavailable."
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
    } catch (error) {
        showError("Unblock error:", error);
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

        $("chatAvatar").onerror = () => {
            $("chatAvatar").src = DEFAULT_AVATAR;
        };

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
                const note = document.createElement("div");

                note.className = "chat-start-note";
                note.textContent =
                    "This is the beginning of your conversation.";

                list.appendChild(note);
                return;
            }

            snapshot.forEach(messageDoc => {
                renderMessage(
                    messageDoc.id,
                    messageDoc.data()
                );
            });

            list.scrollTop = list.scrollHeight;
        },
        error => {
            showError("Messages listener error:", error);
            toast("Could not load messages.");
        }
    );
}

/* =========================================================
   MESSAGE RENDERING
========================================================= */

function renderMessage(messageId, data) {
    const mine = data.senderId === currentUser.uid;

    const row = document.createElement("div");
    row.className = `message-row ${mine ? "mine" : "theirs"}`;
    row.dataset.messageId = messageId;

    const bubble = document.createElement("div");
    bubble.className = "message-bubble";

    if (data.unsent) {
        bubble.classList.add("unsent-message");
        bubble.textContent = "This message was recalled.";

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
        const messageText = document.createElement("span");
        messageText.className = "message-text";
        messageText.textContent = data.text || "";

        bubble.appendChild(messageText);
    }

    if (data.edited && !data.unsent) {
        const edited = document.createElement("span");
        edited.className = "message-edited";
        edited.textContent = "Edited";
        bubble.appendChild(edited);
    }

    const time = document.createElement("div");
    time.className = "message-time";
    time.textContent = formatTime(data.createdAt);

    bubble.appendChild(time);

    row.appendChild(bubble);

    if (mine && !data.unsent) {
        installMessageLongPress(
            row,
            messageId,
            data
        );
    }

    $("messageList")?.appendChild(row);
}

/* =========================================================
   MESSAGE LONG-PRESS MENU
========================================================= */

function installMessageLongPress(row, messageId, data) {
    let timer = null;
    let longPressed = false;

    const start = () => {
        longPressed = false;

        timer = setTimeout(() => {
            longPressed = true;
            showMessageMenu(messageId, data);
        }, 500);
    };

    const cancel = () => clearTimeout(timer);

    row.addEventListener("touchstart", start, {
        passive: true
    });

    row.addEventListener("touchend", cancel);
    row.addEventListener("touchmove", cancel);
    row.addEventListener("touchcancel", cancel);

    row.addEventListener("contextmenu", event => {
        event.preventDefault();
        longPressed = true;
        showMessageMenu(messageId, data);
    });

    row.addEventListener("click", event => {
        if (longPressed) {
            event.preventDefault();
            event.stopPropagation();
            longPressed = false;
        }
    }, true);
}

function showMessageMenu(messageId, data) {
    $("messageActionMenu")?.remove();

    const overlay = document.createElement("div");
    overlay.id = "messageActionMenu";
    overlay.className = "conversation-action-overlay";

    const panel = document.createElement("div");
    panel.className = "conversation-action-panel";

    const actions = [];

    if (data.type === "text" && !data.unsent) {
        actions.push([
            "Edit message",
            () => editMessage(messageId, data)
        ]);
    }

    actions.push([
        "Recall for everyone",
        () => recallMessage(messageId)
    ]);

    actions.forEach(([label, action]) => {
        const button = document.createElement("button");

        button.type = "button";
        button.className = "conversation-action-button";
        button.textContent = label;

        if (label.includes("Recall")) {
            button.classList.add("danger");
        }

        button.addEventListener("click", async () => {
            overlay.remove();
            await action();
        });

        panel.appendChild(button);
    });

    const cancel = document.createElement("button");

    cancel.type = "button";
    cancel.className = "conversation-action-cancel";
    cancel.textContent = "Cancel";
    cancel.addEventListener("click", () => overlay.remove());

    panel.appendChild(cancel);
    overlay.appendChild(panel);

    overlay.addEventListener("click", event => {
        if (event.target === overlay) overlay.remove();
    });

    document.body.appendChild(overlay);
}

/* =========================================================
   EDIT MESSAGE
========================================================= */

function editMessage(messageId, data) {
    if (data.senderId !== currentUser.uid) {
        toast("You can only edit your own messages.");
        return;
    }

    if (data.type !== "text") {
        toast("Only text messages can be edited.");
        return;
    }

    editingMessageId = messageId;
    editingOriginalText = data.text || "";

    const input = $("messageInput");
    const sendButton = $("sendMessageBtn");

    if (!input || !sendButton) return;

    input.value = editingOriginalText;
    input.focus();

    sendButton.classList.add("editing-message");

    toast("Edit your message, then press Send.");

    let cancelButton = $("cancelEditMessageBtn");

    if (!cancelButton) {
        cancelButton = document.createElement("button");

        cancelButton.id = "cancelEditMessageBtn";
        cancelButton.type = "button";
        cancelButton.className = "cancel-edit-message";
        cancelButton.textContent = "Cancel edit";

        $("messageForm")?.prepend(cancelButton);

        cancelButton.addEventListener("click", cancelEditing);
    }

    cancelButton.hidden = false;
}

function cancelEditing() {
    editingMessageId = null;
    editingOriginalText = "";

    if ($("messageInput")) {
        $("messageInput").value = "";
    }

    $("sendMessageBtn")?.classList.remove("editing-message");

    if ($("cancelEditMessageBtn")) {
        $("cancelEditMessageBtn").hidden = true;
    }
}

async function saveEditedMessage(messageId, newText) {
    if (!activeConversationId) return;

    const messageRef = doc(
        db,
        "conversations",
        activeConversationId,
        "messages",
        messageId
    );

    const snapshot = await getDoc(messageRef);

    if (!snapshot.exists()) {
        throw new Error("This message is no longer available.");
    }

    if (snapshot.data().senderId !== currentUser.uid) {
        throw new Error("You can only edit your own messages.");
    }

    await updateDoc(messageRef, {
        text: newText,
        edited: true,
        editedAt: serverTimestamp()
    });

    const conversationRef = doc(
        db,
        "conversations",
        activeConversationId
    );

    await updateDoc(conversationRef, {
        lastMessage: newText,
        lastMessageAt: serverTimestamp()
    });

    toast("Message updated.");
}

/* =========================================================
   RECALL MESSAGE
========================================================= */

async function recallMessage(messageId) {
    if (!confirm(
        "Recall this message for everyone in the conversation?"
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
            toast("You can only recall your own messages.");
            return;
        }

        await deleteDoc(messageRef);

        toast("Message recalled for everyone.");

    } catch (error) {
        showError("Recall message error:", error);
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

        throw new Error("Messaging is unavailable.");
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
   TEXT MESSAGE COMPOSER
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

    if (editingMessageId) {
        const messageId = editingMessageId;

        try {
            await saveEditedMessage(messageId, message);
            cancelEditing();

        } catch (error) {
            showError("Edit message error:", error);
        }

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
            toast("Message denied by Firestore rules.");
        } else {
            toast(error.message || "Message could not be sent.");
        }
    }
});

/* =========================================================
   ATTACHMENT PREVIEW
========================================================= */

$("plusBtn")?.addEventListener("click", () => {
    if (isBlocked) return;
    $("imageInput")?.click();
});

$("removeMediaPreviewBtn")?.addEventListener("click", () => {
    pendingMediaFile = null;

    if ($("imageInput")) {
        $("imageInput").value = "";
    }

    setHidden($("mediaPreview"), true);

    if ($("mediaPreviewContent")) {
        $("mediaPreviewContent").innerHTML = "";
    }
});

$("imageInput")?.addEventListener("change", event => {
    const file = event.target.files?.[0];

    if (!file) return;

    if (isBlocked) {
        toast("Messaging is unavailable.");
        event.target.value = "";
        return;
    }

    if (!file.type.startsWith("image/")) {
        toast("Only image attachments are supported currently.");
        event.target.value = "";
        return;
    }

    if (file.size > 15 * 1024 * 1024) {
        toast("Image must be smaller than 15 MB.");
        event.target.value = "";
        return;
    }

    pendingMediaFile = file;

    const preview = $("mediaPreviewContent");
    if (preview) {
        preview.innerHTML = "";

        const image = document.createElement("img");
        image.alt = "Image preview";
        image.src = URL.createObjectURL(file);

        preview.appendChild(image);
    }

    setHidden($("mediaPreview"), false);
});

/* =========================================================
   SEND ATTACHED IMAGE
========================================================= */

async function sendPendingImage() {
    if (!pendingMediaFile || isBlocked) return;

    const file = pendingMediaFile;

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

        pendingMediaFile = null;

        if ($("imageInput")) {
            $("imageInput").value = "";
        }

        setHidden($("mediaPreview"), true);

        if ($("mediaPreviewContent")) {
            $("mediaPreviewContent").innerHTML = "";
        }

        toast("Photo sent.");

    } catch (error) {
        showError("Image upload error:", error);
        toast("Photo upload failed. Check Firebase Storage.");
    }
}

/* =========================================================
   IMAGE SEND BUTTON
========================================================= */

$("sendMessageBtn")?.addEventListener("click", event => {
    if (!pendingMediaFile) return;

    event.preventDefault();
    sendPendingImage();
});

/* =========================================================
   VOICE NOTES
========================================================= */

$("voiceMessageBtn")?.addEventListener("click", async () => {
    if (isBlocked) {
        toast("Messaging is unavailable.");
        return;
    }

    if (mediaRecorder && mediaRecorder.state === "recording") {
        stopVoiceRecording();
        return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
        toast("Voice recording is not supported in this browser.");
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

        mediaRecorder = new MediaRecorder(recordingStream, {
            mimeType
        });

        mediaRecorder.ondataavailable = event => {
            if (event.data.size > 0) {
                recordedChunks.push(event.data);
            }
        };

        mediaRecorder.onstop = async () => {
            recordingStream?.getTracks().forEach(track => track.stop());
            recordingStream = null;

            if (recordingCancelled || !recordedChunks.length) return;

            const blob = new Blob(recordedChunks, {
                type: mimeType
            });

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

        const startedAt = Date.now();

        const button = $("voiceMessageBtn");

        button?.classList.add("recording");

        if ($("recordingNotice")) {
            $("recordingNotice").classList.remove("hidden");
        }

        recordingInterval = setInterval(() => {
            const seconds = Math.floor(
                (Date.now() - startedAt) / 1000
            );

            if ($("recordingTimer")) {
                $("recordingTimer").textContent =
                    `Recording voice message… ${seconds}s`;
            }
        }, 500);

        toast("Recording started. Tap the microphone to stop.");

    } catch (error) {
        showError("Microphone error:", error);
        toast("Microphone permission is required.");
    }
});

function stopVoiceRecording() {
    clearInterval(recordingInterval);

    $("recordingNotice")?.classList.add("hidden");
    $("voiceMessageBtn")?.classList.remove("recording");

    if (mediaRecorder && mediaRecorder.state !== "inactive") {
        mediaRecorder.stop();
    }
}

$("cancelRecordingBtn")?.addEventListener("click", () => {
    recordingCancelled = true;
    stopVoiceRecording();
    toast("Recording cancelled.");
});

/* =========================================================
   NEW MESSAGE / PEOPLE SEARCH
========================================================= */

$("closeNewMessageBtn")?.addEventListener("click", showInbox);

$("usernameSearch")?.addEventListener("input", () => {
    clearTimeout(peopleSearchTimer);

    peopleSearchTimer = setTimeout(searchPeople, 350);
});

async function searchPeople() {
    const term = safeText(
        $("usernameSearch")?.value
    ).toLowerCase();

    const results = $("usernameResults");

    if (!results) return;

    if (term.length < 2) {
        results.innerHTML =
            '<p class="subtle-message">Type at least two characters.</p>';
        return;
    }

    results.innerHTML =
        '<p class="subtle-message">Searching…</p>';

    try {
        const usersSnapshot = await getDocs(
            query(collection(db, "users"), limit(100))
        );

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

        results.innerHTML =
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

        const conversationId = conversationIdFor(
            currentUser.uid,
            otherUid
        );

        const conversationRef = doc(
            db,
            "conversations",
            conversationId
        );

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
        }, {
            merge: true
        });

        await openConversation(conversationId, otherUid);

    } catch (error) {
        showError("Create conversation error:", error);
        toast("Could not start conversation.");
    }
}

/* =========================================================
   TURN CREDENTIAL CACHE
========================================================= */

async function getTurnIceServers() {
    const now = Date.now();

    if (
        cachedTurnIceServers &&
        now < cachedTurnExpiry
    ) {
        return cachedTurnIceServers;
    }

    if (turnRequestPromise) {
        return turnRequestPromise;
    }

    turnRequestPromise = (async () => {
        const token = await currentUser.getIdToken();

        const response = await fetch(TURN_WORKER_URL, {
            method: "POST",
            headers: {
                "Authorization": `Bearer ${token}`,
                "Content-Type": "application/json"
            },
            body: "{}",
            cache: "no-store"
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

        const expiresIn = Number(data.expiresIn) || 3600;

        const safeLifetime = Math.max(
            60,
            expiresIn - 300
        );

        cachedTurnIceServers = data.iceServers;

        cachedTurnExpiry =
            Date.now() + safeLifetime * 1000;

        return cachedTurnIceServers;
    })();

    try {
        return await turnRequestPromise;
    } finally {
        turnRequestPromise = null;
    }
}

/* =========================================================
   CALL RESOURCE PREPARATION
========================================================= */

async function prepareCallResources(type, callId, generation) {
    const mediaPromise = navigator.mediaDevices.getUserMedia({
        audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
        },

        video: type === "video"
            ? {
                facingMode: "user",
                width: { ideal: 1280 },
                height: { ideal: 720 },
                frameRate: { ideal: 30, max: 30 }
            }
            : false
    });

    const turnPromise = getTurnIceServers();

    const [mediaResult, turnResult] = await Promise.allSettled([
        mediaPromise,
        turnPromise
    ]);

    if (mediaResult.status === "rejected") {
        throw mediaResult.reason;
    }

    const stream = mediaResult.value;

    if (turnResult.status === "rejected") {
        stream.getTracks().forEach(track => track.stop());
        throw turnResult.reason;
    }

    if (!isCurrentCall(callId, generation)) {
        stream.getTracks().forEach(track => track.stop());
        throw new Error("Call preparation was cancelled.");
    }

    return {
        stream,
        iceServers: turnResult.value
    };
}

/* =========================================================
   CALL UI HELPERS
========================================================= */

function setCallStatus(status) {
    if ($("callStatus")) {
        $("callStatus").textContent = status;
    }
}

function showPreparingCall(type) {
    toast(
        type === "video"
            ? "Preparing video call…"
            : "Preparing audio call…"
    );
}

function hidePreparingCall() {
    // The current HTML does not have a separate preparing screen.
}

function showIncomingCall(data, callerData) {
    $("incomingCallerName").textContent = userName(callerData);

    $("incomingCallerAvatar").src = userAvatar(callerData);

    $("incomingCallType").textContent =
        data.type === "video"
            ? "Incoming video call"
            : "Incoming audio call";

    setHidden($("incomingCall"), false);
}

function showActiveCall(name, avatar, status = "Connecting…") {
    $("activeCallName").textContent = name;
    $("activeCallerAvatar").src = avatar;

    setCallStatus(status);

    setHidden($("incomingCall"), true);
    setHidden($("callScreen"), false);

    const videoCall = activeCallData?.type === "video";

    setHidden($("remoteVideo"), !videoCall);
    setHidden($("localVideo"), !videoCall);

    setHidden($("audioCallBackground"), videoCall);
}

function hideCallScreens() {
    setHidden($("incomingCall"), true);
    setHidden($("callScreen"), true);

    if ($("remoteVideo")) {
        $("remoteVideo").srcObject = null;
    }

    if ($("localVideo")) {
        $("localVideo").srcObject = null;
    }

    if ($("remoteAudio")) {
        $("remoteAudio").srcObject = null;
    }
}

/* Create the audio playback element missing from the HTML. */
function ensureRemoteAudio() {
    let audio = $("remoteAudio");

    if (!audio) {
        audio = document.createElement("audio");

        audio.id = "remoteAudio";
        audio.autoplay = true;
        audio.playsInline = true;

        audio.style.display = "none";

        $("messagesPage")?.appendChild(audio);
    }

    return audio;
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
            if (
                activeCallId ||
                callPreparing ||
                incomingCallBusy
            ) {
                return;
            }

            for (const callDoc of snapshot.docs) {
                if (
                    activeCallId ||
                    callPreparing ||
                    incomingCallBusy
                ) {
                    return;
                }

                if (incomingCallSeen.has(callDoc.id)) continue;

                const data = callDoc.data();

                if (data.calleeId !== currentUser.uid) continue;

                if (
                    !data.callerId ||
                    data.callerId === currentUser.uid
                ) {
                    continue;
                }

                incomingCallBusy = true;

                try {
                    const blockStatus =
                        await checkBlockStatus(data.callerId);

                    if (blockStatus.blocked) {
                        await updateDoc(
                            doc(db, "calls", callDoc.id),
                            {
                                status: "rejected",
                                endedAt: serverTimestamp()
                            }
                        );

                        continue;
                    }

                    const callerSnap = await getDoc(
                        doc(db, "users", data.callerId)
                    );

                    const callerData = callerSnap.exists()
                        ? callerSnap.data()
                        : {};

                    const latestCall = await getDoc(
                        doc(db, "calls", callDoc.id)
                    );

                    if (
                        !latestCall.exists() ||
                        latestCall.data().status !== "ringing"
                    ) {
                        continue;
                    }

                    activeCallId = callDoc.id;
                    activeCallRole = "callee";
                    activeCallData = latestCall.data();

                    incomingCallSeen.add(callDoc.id);

                    showIncomingCall(activeCallData, callerData);
                    playIncomingRingtone();

                    listenForCallChanges(callDoc.id, "callee");

                    break;

                } catch (error) {
                    showError("Incoming call error:", error);

                } finally {
                    incomingCallBusy = false;
                }
            }
        },
        error => {
            incomingCallBusy = false;
            showError("Incoming call listener error:", error);
        }
    );
}

/* =========================================================
   WEBRTC PEER CONNECTION
========================================================= */

async function createPeerConnection(callId, role, iceServers) {
    if (!isCurrentCall(callId)) {
        throw new Error("This call is no longer active.");
    }

    const pc = new RTCPeerConnection({
        iceServers,
        iceCandidatePoolSize: 10,
        bundlePolicy: "max-bundle",
        rtcpMuxPolicy: "require"
    });

    peerConnection = pc;
    remoteStream = new MediaStream();

    pc.ontrack = event => {
        if (
            !isCurrentCall(callId) ||
            peerConnection !== pc
        ) {
            return;
        }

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
            const video = $("remoteVideo");

            video.srcObject = remoteStream;
            video.play().catch(() => {});
        } else {
            const audio = ensureRemoteAudio();

            audio.srcObject = remoteStream;
            audio.muted = isRemoteAudioMuted;
            audio.play().catch(() => {});
        }
    };

    pc.oniceconnectionstatechange = () => {
        if (
            !isCurrentCall(callId) ||
            peerConnection !== pc
        ) {
            return;
        }

        const state = pc.iceConnectionState;

        if (state === "connected" || state === "completed") {
            setCallStatus("Connected");
        } else if (state === "checking") {
            setCallStatus("Connecting…");
        } else if (state === "disconnected") {
            setCallStatus("Reconnecting…");
        } else if (state === "failed") {
            setCallStatus("Connection failed");

            toast("The network connection failed. You may need to call again.");
        }
    };

    pc.onconnectionstatechange = () => {
        if (
            !isCurrentCall(callId) ||
            peerConnection !== pc
        ) {
            return;
        }

        const state = pc.connectionState;

        if (state === "connected") {
            setCallStatus("Connected");
        } else if (state === "connecting") {
            setCallStatus("Connecting…");
        } else if (state === "disconnected") {
            setCallStatus("Reconnecting…");
        } else if (state === "failed") {
            setCallStatus("Connection failed");
        }
    };

    pc.onicecandidate = async event => {
        if (!event.candidate) return;

        if (
            !isCurrentCall(callId) ||
            peerConnection !== pc
        ) {
            return;
        }

        try {
            await signalReady;

            if (
                !isCurrentCall(callId) ||
                peerConnection !== pc
            ) {
                return;
            }

            const ownCollection =
                role === "caller"
                    ? "callerCandidates"
                    : "calleeCandidates";

            await addDoc(
                collection(
                    db,
                    "calls",
                    callId,
                    ownCollection
                ),
                event.candidate.toJSON()
            );

        } catch (error) {
            if (isCurrentCall(callId)) {
                showError("ICE candidate write error:", error);
            }
        }
    };

    if (localStream) {
        localStream.getTracks().forEach(track => {
            pc.addTrack(track, localStream);
        });
    }

    return pc;
}

/* =========================================================
   REMOTE ICE CANDIDATES
========================================================= */

async function addRemoteCandidate(candidateData, callId) {
    if (
        !candidateData ||
        !isCurrentCall(callId) ||
        !peerConnection
    ) {
        return;
    }

    const candidate = new RTCIceCandidate(candidateData);

    if (!remoteDescriptionReady) {
        candidateQueue.push(candidate);
        return;
    }

    const pc = peerConnection;

    try {
        await pc.addIceCandidate(candidate);
    } catch (error) {
        if (isCurrentCall(callId)) {
            console.warn("Could not add ICE candidate:", error);
        }
    }
}

async function flushCandidateQueue(callId) {
    if (!isCurrentCall(callId) || !peerConnection) return;

    remoteDescriptionReady = true;

    const queued = [...candidateQueue];
    candidateQueue = [];

    const pc = peerConnection;

    for (const candidate of queued) {
        if (
            !isCurrentCall(callId) ||
            peerConnection !== pc
        ) {
            return;
        }

        try {
            await pc.addIceCandidate(candidate);
        } catch (error) {
            console.warn("Queued ICE candidate error:", error);
        }
    }
}

function listenForRemoteCandidates(callId, remoteRole) {
    unsubscribeCandidates?.();

    const remoteCollection =
        remoteRole === "caller"
            ? "callerCandidates"
            : "calleeCandidates";

    unsubscribeCandidates = onSnapshot(
        collection(
            db,
            "calls",
            callId,
            remoteCollection
        ),
        snapshot => {
            if (!isCurrentCall(callId)) return;

            snapshot.docChanges().forEach(change => {
                if (change.type === "added") {
                    addRemoteCandidate(
                        change.doc.data(),
                        callId
                    );
                }
            });
        },
        error => {
            if (isCurrentCall(callId)) {
                showError("Remote ICE listener error:", error);
            }
        }
    );
}

/* =========================================================
   WAIT FOR CALL OFFER
========================================================= */

function waitForCallOffer(callId, generation, timeoutMs = 25000) {
    return new Promise((resolve, reject) => {
        let finished = false;
        let unsubscribe = null;

        const timeout = setTimeout(() => {
            finish(
                new Error("The caller is taking too long to prepare the call.")
            );
        }, timeoutMs);

        function finish(error, data) {
            if (finished) return;

            finished = true;

            clearTimeout(timeout);
            unsubscribe?.();

            if (error) reject(error);
            else resolve(data);
        }

        unsubscribe = onSnapshot(
            doc(db, "calls", callId),
            snapshot => {
                if (
                    finished ||
                    !isCurrentCall(callId, generation)
                ) {
                    finish(new Error("This call is no longer active."));
                    return;
                }

                if (!snapshot.exists()) {
                    finish(new Error("This call is no longer available."));
                    return;
                }

                const data = snapshot.data();

                if (
                    data.status === "ended" ||
                    data.status === "rejected"
                ) {
                    finish(new Error("The caller cancelled the call."));
                    return;
                }

                if (data.offer?.type && data.offer?.sdp) {
                    finish(null, data);
                }
            },
            error => finish(error)
        );
    });
}

/* =========================================================
   CALL DOCUMENT LISTENER
========================================================= */

function listenForCallChanges(callId, role) {
    unsubscribeCall?.();

    unsubscribeCall = onSnapshot(
        doc(db, "calls", callId),
        async snapshot => {
            if (!isCurrentCall(callId)) return;

            if (!snapshot.exists()) {
                toast("Call is no longer available.");
                await cleanupCall(false);
                return;
            }

            const data = snapshot.data();

            if (data.status === "answered") {
                if (role === "caller") {
                    stopOutgoingRingback();
                }
            }

            if (data.status === "rejected") {
                stopAllCallSounds();
                toast("Call declined.");

                await cleanupCall(false);
                return;
            }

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
                    const pc = peerConnection;

                    await pc.setRemoteDescription(
                        new RTCSessionDescription(data.answer)
                    );

                    if (!isCurrentCall(callId)) return;

                    await flushCandidateQueue(callId);

                    if (isCurrentCall(callId)) {
                        setCallStatus("Connecting…");
                    }

                } catch (error) {
                    if (isCurrentCall(callId)) {
                        showError("Apply answer error:", error);
                        toast("Could not connect the call.");

                        await cleanupCall(true);
                    }
                }
            }
        },
        error => {
            if (isCurrentCall(callId)) {
                showError("Call listener error:", error);
            }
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

    if (!navigator.mediaDevices?.getUserMedia) {
        toast("This browser does not support calling.");
        return;
    }

    const generation = ++callGeneration;

    callPreparing = true;

    stopAllCallSounds();
    showPreparingCall(type);

    let callRef = null;

    try {
        const blockStatus =
            await checkBlockStatus(activeOtherUser.uid);

        if (generation !== callGeneration) return;

        if (blockStatus.blocked) {
            throw new Error("You have blocked this user.");
        }

        callRef = doc(collection(db, "calls"));

        activeCallId = callRef.id;
        activeCallRole = "caller";

        activeCallData = {
            callerId: currentUser.uid,
            calleeId: activeOtherUser.uid,
            type,
            status: "ringing",
            conversationId: activeConversationId
        };

        await setDoc(callRef, {
            callerId: currentUser.uid,
            calleeId: activeOtherUser.uid,
            type,
            status: "ringing",
            conversationId: activeConversationId,
            createdAt: serverTimestamp()
        });

        if (!isCurrentCall(callRef.id, generation)) {
            try {
                await updateDoc(callRef, {
                    status: "ended",
                    endedAt: serverTimestamp()
                });
            } catch (error) {
                console.warn(
                    "Could not close cancelled invitation:",
                    error
                );
            }

            return;
        }

        listenForCallChanges(callRef.id, "caller");
        playOutgoingRingback();

        const resources = await prepareCallResources(
            type,
            callRef.id,
            generation
        );

        if (!isCurrentCall(callRef.id, generation)) {
            resources.stream.getTracks().forEach(track => track.stop());
            return;
        }

        localStream = resources.stream;

        createSignalGate();

        const pc = await createPeerConnection(
            callRef.id,
            "caller",
            resources.iceServers
        );

        if (!isCurrentCall(callRef.id, generation)) return;

        if (type === "video") {
            $("localVideo").srcObject = localStream;
            $("localVideo").muted = true;
            $("localVideo").play().catch(() => {});
        }

        const offer = await pc.createOffer({
            offerToReceiveAudio: true,
            offerToReceiveVideo: type === "video"
        });

        if (!isCurrentCall(callRef.id, generation)) return;

        await pc.setLocalDescription(offer);

        if (!isCurrentCall(callRef.id, generation)) return;

        /*
         IMPORTANT:
         Firestore rules permit the caller to change ONLY
         the "offer" field in this update.
         Do not add extra fields here.
        */

        await updateDoc(callRef, {
            offer: {
                type: pc.localDescription.type,
                sdp: pc.localDescription.sdp
            }
        });

        releaseSignal();

        if (!isCurrentCall(callRef.id, generation)) return;

        callPreparing = false;

        showActiveCall(
            userName(activeOtherUser),
            userAvatar(activeOtherUser),
            "Calling…"
        );

        listenForRemoteCandidates(callRef.id, "callee");

    } catch (error) {
        if (generation !== callGeneration) return;

        showError("Start call error:", error);

        if (error.name === "NotAllowedError") {
            toast("Allow microphone and camera permissions.");
        } else if (error.name === "NotFoundError") {
            toast("A required microphone or camera was not found.");
        } else if (error.code === "permission-denied") {
            toast("Call denied by Firestore rules.");
        } else {
            toast(error.message || "Could not start the call.");
        }

        await cleanupCall(true);

    } finally {
        if (generation === callGeneration) {
            callPreparing = false;
        }
    }
}

/* =========================================================
   ACCEPT INCOMING CALL
========================================================= */

$("acceptCallBtn")?.addEventListener("click", async () => {
    if (
        !activeCallId ||
        !activeCallData ||
        activeCallRole !== "callee"
    ) {
        return;
    }

    const callId = activeCallId;
    const generation = callGeneration;

    stopIncomingRingtone();

    $("acceptCallBtn").disabled = true;
    $("declineCallBtn").disabled = true;

    try {
        const status =
            await checkBlockStatus(activeCallData.callerId);

        if (!isCurrentCall(callId, generation)) return;

        if (status.blocked) {
            toast("This call is unavailable.");
            await cleanupCall(true);
            return;
        }

        setCallStatus("Preparing secure connection…");

        const resources = await prepareCallResources(
            activeCallData.type,
            callId,
            generation
        );

        if (!isCurrentCall(callId, generation)) {
            resources.stream.getTracks().forEach(track => track.stop());
            return;
        }

        localStream = resources.stream;

        createSignalGate();

        const pc = await createPeerConnection(
            callId,
            "callee",
            resources.iceServers
        );

        if (!isCurrentCall(callId, generation)) return;

        listenForRemoteCandidates(callId, "caller");

        setCallStatus("Waiting for caller…");

        const data = await waitForCallOffer(
            callId,
            generation,
            25000
        );

        if (!isCurrentCall(callId, generation)) return;

        if (data.status !== "ringing") {
            throw new Error("This call is no longer ringing.");
        }

        await pc.setRemoteDescription(
            new RTCSessionDescription(data.offer)
        );

        if (!isCurrentCall(callId, generation)) return;

        await flushCandidateQueue(callId);

        const answer = await pc.createAnswer();

        await pc.setLocalDescription(answer);

        if (!isCurrentCall(callId, generation)) return;

        await updateDoc(
            doc(db, "calls", callId),
            {
                status: "answered",
                answer: {
                    type: pc.localDescription.type,
                    sdp: pc.localDescription.sdp
                },
                answeredAt: serverTimestamp()
            }
        );

        releaseSignal();

        if (!isCurrentCall(callId, generation)) return;

        const callerSnap = await getDoc(
            doc(db, "users", data.callerId)
        );

        if (!isCurrentCall(callId, generation)) return;

        const callerData = callerSnap.exists()
            ? callerSnap.data()
            : {};

        if (data.type === "video") {
            $("localVideo").srcObject = localStream;
            $("localVideo").muted = true;
            $("localVideo").play().catch(() => {});
        }

        showActiveCall(
            userName(callerData),
            userAvatar(callerData),
            "Connecting…"
        );

    } catch (error) {
        if (isCurrentCall(callId, generation)) {
            showError("Accept call error:", error);
            toast(error.message || "Could not answer the call.");

            await cleanupCall(true);
        }

    } finally {
        if ($("acceptCallBtn")) {
            $("acceptCallBtn").disabled = false;
        }

        if ($("declineCallBtn")) {
            $("declineCallBtn").disabled = false;
        }
    }
});

/* =========================================================
   DECLINE INCOMING CALL
========================================================= */

$("declineCallBtn")?.addEventListener("click", async () => {
    if (!activeCallId) return;

    const callId = activeCallId;

    stopIncomingRingtone();

    try {
        await updateDoc(
            doc(db, "calls", callId),
            {
                status: "rejected",
                endedAt: serverTimestamp()
            }
        );
    } catch (error) {
        showError("Decline call error:", error);
    }

    await cleanupCall(false);
});

/* =========================================================
   CALL CONTROLS
========================================================= */

$("muteCallBtn")?.addEventListener("click", () => {
    if (!localStream) return;

    isMuted = !isMuted;

    localStream.getAudioTracks().forEach(track => {
        track.enabled = !isMuted;
    });

    $("muteCallBtn").classList.toggle("active", isMuted);
});

$("speakerCallBtn")?.addEventListener("click", () => {
    isRemoteAudioMuted = !isRemoteAudioMuted;

    const audio = $("remoteAudio");
    const video = $("remoteVideo");

    if (audio) audio.muted = isRemoteAudioMuted;
    if (video) video.muted = isRemoteAudioMuted;

    $("speakerCallBtn").classList.toggle(
        "active",
        isRemoteAudioMuted
    );
});

$("switchCameraBtn")?.addEventListener("click", async () => {
    if (!localStream || activeCallData?.type !== "video") {
        return;
    }

    try {
        const currentTrack = localStream.getVideoTracks()[0];

        if (!currentTrack) return;

        const currentFacing =
            currentTrack.getSettings().facingMode;

        const nextFacing =
            currentFacing === "environment"
                ? "user"
                : "environment";

        const newStream = await navigator.mediaDevices.getUserMedia({
            video: {
                facingMode: { ideal: nextFacing }
            },
            audio: false
        });

        const newTrack = newStream.getVideoTracks()[0];

        const sender = peerConnection
            ?.getSenders()
            .find(item => item.track?.kind === "video");

        if (sender) {
            await sender.replaceTrack(newTrack);
        }

        localStream.removeTrack(currentTrack);
        currentTrack.stop();

        localStream.addTrack(newTrack);

        $("localVideo").srcObject = localStream;

    } catch (error) {
        showError("Camera switch error:", error);
        toast("Could not switch camera.");
    }
});

$("endCallBtn")?.addEventListener("click", async () => {
    await cleanupCall(true);
});

$("audioCallButton")?.addEventListener("click", () => {
    startCall("audio");
});

$("videoCallButton")?.addEventListener("click", () => {
    startCall("video");
});

/* =========================================================
   CALL CLEANUP
========================================================= */

async function cleanupCall(notifyOtherUser) {
    stopAllCallSounds();

    const callId = activeCallId;

    /*
     Invalidate pending asynchronous work immediately.
     Cleanup increments the generation exactly once.
    */

    callGeneration++;
    callPreparing = false;

    resetSignalGate();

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

    const pc = peerConnection;

    peerConnection = null;

    if (pc) {
        pc.onicecandidate = null;
        pc.ontrack = null;
        pc.oniceconnectionstatechange = null;
        pc.onconnectionstatechange = null;

        pc.close();
    }

    localStream?.getTracks().forEach(track => track.stop());
    remoteStream?.getTracks().forEach(track => track.stop());

    localStream = null;
    remoteStream = null;

    if ($("remoteAudio")) {
        $("remoteAudio").srcObject = null;
    }

    if ($("remoteVideo")) {
        $("remoteVideo").srcObject = null;
    }

    if ($("localVideo")) {
        $("localVideo").srcObject = null;
    }

    activeCallId = null;
    activeCallRole = null;
    activeCallData = null;

    candidateQueue = [];
    remoteDescriptionReady = false;

    isMuted = false;
    isRemoteAudioMuted = false;

    incomingCallBusy = false;

    if (callId) {
        incomingCallSeen.delete(callId);
    }

    $("muteCallBtn")?.classList.remove("active");
    $("speakerCallBtn")?.classList.remove("active");

    if ($("acceptCallBtn")) {
        $("acceptCallBtn").disabled = false;
    }

    if ($("declineCallBtn")) {
        $("declineCallBtn").disabled = false;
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
            !$("chatView")?.hidden
        );
    };

    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    window.addEventListener("resize", update);

    update();
}

setupKeyboardViewport();

/* =========================================================
   MESSAGE INPUT BEHAVIOUR
========================================================= */

$("messageInput")?.addEventListener("input", () => {
    const input = $("messageInput");

    input.style.height = "auto";
    input.style.height =
        `${Math.min(input.scrollHeight, 120)}px`;
});

$("messageInput")?.addEventListener("keydown", event => {
    if (
        event.key === "Enter" &&
        !event.shiftKey &&
        window.innerWidth > 600
    ) {
        event.preventDefault();
        $("messageForm")?.requestSubmit();
    }
});

/* =========================================================
   COMMUNITY NAVIGATION MOUNT
========================================================= */

function hideCommunityNavigationForChat() {
    const mount = $("communityNavMount");

    if (!mount) return;

    mount.classList.toggle(
        "hidden",
        !$("chatView")?.hidden
    );
}

/* =========================================================
   GLOBAL ESCAPE / OVERLAY CLOSING
========================================================= */

document.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;

    closeDrawer();
    closeChatDetails();
    closeHelp();

    setHidden($("profilePopup"), true);

    $("conversationActionMenu")?.remove();
    $("messageActionMenu")?.remove();
});

/* =========================================================
   PAGE CLEANUP
========================================================= */

window.addEventListener("beforeunload", () => {
    stopAllCallSounds();

    resetSignalGate();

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
    clearTimeout(peopleSearchTimer);
});

/* =========================================================
   END IQRANIX MESSAGES
========================================================= */
