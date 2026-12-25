/* ============================================================
   IQRANIX — GROUP MESSAGE PUSH BRIDGE
   Phase 1: Group notifications

   Purpose:
   - Watch groups the signed-in user belongs to.
   - Detect newly saved messages sent by this user.
   - Ask the FCM Worker to notify the other group members.
   - Never interrupt or undo a message if push delivery fails.
   - Ignore the initial snapshot so old messages are not re-notified.

   Firebase SDK: 12.17.1
   Worker: iqranix-fcm-notifications.athmanbilal16.workers.dev

   Load once from group.html as a module:
   <script type="module" src="./group-push-notifications.js"></script>
============================================================ */

import { auth, db } from "./firebase-config.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    collection,
    query,
    where,
    orderBy,
    limit,
    onSnapshot
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


/* ============================================================
   CONFIGURATION
============================================================ */

const FCM_WORKER_URL =
    "https://iqranix-fcm-notifications.athmanbilal16.workers.dev";

const RECENT_MESSAGES_LIMIT = 20;
const MAX_PROCESSED_MESSAGE_IDS = 500;

const NOTIFIABLE_TYPES = new Set([
    "text",
    "image",
    "video",
    "voice",
    "audio",
    "document"
]);


/* ============================================================
   STATE
============================================================ */

const state = {
    uid: null,
    groupsUnsubscribe: null,
    messageListeners: new Map(),
    initializedGroups: new Set(),
    processedMessageIds: new Set(),
    authGeneration: 0
};


/* ============================================================
   DIAGNOSTICS
============================================================ */

function logInfo(message, details = {}) {
    console.info("[IQRANIX Group Push]", message, details);
}

function logError(message, error, details = {}) {
    console.error(
        "[IQRANIX Group Push]",
        message,
        {
            ...details,
            error: error?.message || String(error || "Unknown error")
        }
    );
}


/* ============================================================
   RESET
============================================================ */

function stopAllListeners() {
    if (state.groupsUnsubscribe) {
        state.groupsUnsubscribe();
        state.groupsUnsubscribe = null;
    }

    for (const unsubscribe of state.messageListeners.values()) {
        try {
            unsubscribe();
        } catch (error) {
            logError("Unable to stop a group message listener.", error);
        }
    }

    state.messageListeners.clear();
    state.initializedGroups.clear();
}

function resetForUser(uid = null) {
    state.authGeneration += 1;
    stopAllListeners();

    state.uid = uid;
    state.processedMessageIds.clear();
}


/* ============================================================
   SEND NOTIFICATION REQUEST
============================================================ */

async function requestGroupMessageNotification(groupId, messageId) {
    const user = auth.currentUser;

    if (!user || user.uid !== state.uid) {
        return;
    }

    if (!groupId || !messageId) {
        return;
    }

    const token = await user.getIdToken();

    const response = await fetch(FCM_WORKER_URL, {
        method: "POST",
        headers: {
            "Authorization": `Bearer ${token}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            type: "group_message",
            groupId,
            messageId
        })
    });

    let result = {};

    try {
        result = await response.json();
    } catch {
        throw new Error(
            `Notification worker returned an invalid response (${response.status}).`
        );
    }

    if (!response.ok || result.success !== true) {
        throw new Error(
            result.error ||
            `Notification worker rejected the request (${response.status}).`
        );
    }

    logInfo("Group notification request completed.", {
        groupId,
        messageId,
        sent: Number(result.sent || 0),
        failed: Number(result.failed || 0),
        stale: Number(result.stale || 0),
        skipped: Number(result.skipped || 0)
    });

    return result;
}


/* ============================================================
   MESSAGE EVENT HANDLING
============================================================ */

function rememberMessageId(messageId) {
    if (state.processedMessageIds.has(messageId)) {
        return false;
    }

    state.processedMessageIds.add(messageId);

    if (state.processedMessageIds.size > MAX_PROCESSED_MESSAGE_IDS) {
        const oldest = state.processedMessageIds.values().next().value;

        if (oldest) {
            state.processedMessageIds.delete(oldest);
        }
    }

    return true;
}

function handleNewMessage(groupId, messageDocument) {
    const messageId = messageDocument.id;
    const message = messageDocument.data();

    if (!messageId || !message) return;

    if (message.senderId !== state.uid) return;
    if (!NOTIFIABLE_TYPES.has(message.type)) return;
    if (message.recalled === true) return;

    if (!rememberMessageId(`${groupId}:${messageId}`)) {
        return;
    }

    requestGroupMessageNotification(groupId, messageId)
        .catch(error => {
            // The message is already saved. Push failure must not affect it.
            logError(
                "Group message was saved, but push delivery could not be requested.",
                error,
                { groupId, messageId }
            );
        });
}


/* ============================================================
   PER-GROUP MESSAGE LISTENER
============================================================ */

function listenToGroupMessages(groupId, generation) {
    if (!groupId || state.messageListeners.has(groupId)) {
        return;
    }

    const messagesQuery = query(
        collection(db, "groups", groupId, "messages"),
        orderBy("createdAt", "desc"),
        limit(RECENT_MESSAGES_LIMIT)
    );

    let firstSnapshot = true;

    const unsubscribe = onSnapshot(
        messagesQuery,
        snapshot => {
            if (
                generation !== state.authGeneration ||
                state.uid !== auth.currentUser?.uid
            ) {
                return;
            }

            if (firstSnapshot) {
                firstSnapshot = false;
                state.initializedGroups.add(groupId);
                return;
            }

            for (const change of snapshot.docChanges()) {
                if (change.type !== "added") continue;

                handleNewMessage(groupId, change.doc);
            }
        },
        error => {
            logError(
                "Group message listener failed.",
                error,
                { groupId }
            );

            state.messageListeners.delete(groupId);
            state.initializedGroups.delete(groupId);
        }
    );

    state.messageListeners.set(groupId, unsubscribe);
}


/* ============================================================
   GROUP MEMBERSHIP LISTENER
============================================================ */

function listenToUserGroups(user, generation) {
    const groupsQuery = query(
        collection(db, "groups"),
        where("memberIds", "array-contains", user.uid)
    );

    state.groupsUnsubscribe = onSnapshot(
        groupsQuery,
        snapshot => {
            if (
                generation !== state.authGeneration ||
                state.uid !== user.uid
            ) {
                return;
            }

            const activeGroupIds = new Set();

            for (const groupDocument of snapshot.docs) {
                activeGroupIds.add(groupDocument.id);

                listenToGroupMessages(
                    groupDocument.id,
                    generation
                );
            }

            // Stop listening to groups the user has left.
            for (const [groupId, unsubscribe] of state.messageListeners) {
                if (activeGroupIds.has(groupId)) continue;

                unsubscribe();
                state.messageListeners.delete(groupId);
                state.initializedGroups.delete(groupId);
            }
        },
        error => {
            logError("Group membership listener failed.", error);
        }
    );
}


/* ============================================================
   AUTHENTICATION
============================================================ */

onAuthStateChanged(auth, user => {
    resetForUser(user?.uid || null);

    if (!user) {
        logInfo("Signed out; group push listeners stopped.");
        return;
    }

    const generation = state.authGeneration;

    listenToUserGroups(user, generation);

    logInfo("Group push bridge started.", {
        uid: user.uid
    });
});


/* ============================================================
   PAGE CLEANUP
============================================================ */

window.addEventListener("beforeunload", () => {
    stopAllListeners();
});


/* ============================================================
   END
============================================================ */
