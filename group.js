
/* ============================================================
   IQRANIX GROUPS
   Complete JavaScript
   Firebase SDK: 12.17.1

   Firebase:
   - Group information
   - Group messages
   - Members and administrators

   Cloudflare R2:
   - Group photos
   - Image attachments
   - Video attachments

   Group calls:
   - Uses window.IQRANIXCalls.startGroupCall()
   - Uses the current groupCallView HTML

   File: group.js
============================================================ */

import { auth, db } from "./firebase-config.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    collection,
    doc,
    getDoc,
    getDocs,
    addDoc,
    setDoc,
    updateDoc,
    deleteDoc,
    query,
    where,
    orderBy,
    limit,
    onSnapshot,
    serverTimestamp,
    arrayUnion,
    arrayRemove,
    writeBatch
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


/* ============================================================
   CONFIGURATION
============================================================ */

const R2_WORKER_URL =
    "https://iqranix-messages-media.athmanbilal16.workers.dev";

const MAX_GROUP_MEMBERS = 100;
const MAX_GROUP_CALL_PARTICIPANTS = 10;

const MAX_ATTACHMENT_SIZE = 50 * 1024 * 1024;
const MAX_GROUP_AUDIO_SIZE = 20 * 1024 * 1024;
const MAX_GROUP_PHOTO_SIZE = 8 * 1024 * 1024;

const MAX_MESSAGES = 150;

const LONG_PRESS_DURATION = 550;


/* ============================================================
   DOM HELPERS
============================================================ */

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

const escapeHTML = value => {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
};

const formatTime = value => {
    if (!value) return "";

    const date = value.toDate
        ? value.toDate()
        : new Date(value);

    if (Number.isNaN(date.getTime())) return "";

    return date.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit"
    });
};

const formatDate = value => {
    if (!value) return "";

    const date = value.toDate
        ? value.toDate()
        : new Date(value);

    if (Number.isNaN(date.getTime())) return "";

    return date.toLocaleDateString([], {
        day: "numeric",
        month: "short"
    });
};

const formatFileSize = bytes => {
    if (!bytes) return "";

    if (bytes < 1024) return `${bytes} B`;

    if (bytes < 1024 * 1024) {
        return `${(bytes / 1024).toFixed(1)} KB`;
    }

    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};


/* ============================================================
   STATE
============================================================ */

const groupState = {
    user: null,
    profile: null,

    groups: [],
    currentGroup: null,
    currentGroupId: null,

    groupMembers: [],
    selectedMembers: [],

    users: [],
    filteredUsers: [],

    groupUnsubscribe: null,
    messageUnsubscribe: null,

    groupRequestId: 0,
    memberSearchRequestId: 0,

    mediaCache: new Map(),
    mediaLoaders: new Map(),

    addingMembersMode: false,
    activeCall: false,
    voicePressHeld: false,
    voiceRecorder: null,
    voiceStream: null,
    voiceChunks: [],
    voiceGroupId: null,

    bound: false,
    initialized: false
};


/* ============================================================
   NOTIFICATIONS
============================================================ */

function notify(message, duration = 3000) {
    let container = document.querySelector(".toast-container");

    if (!container) {
        container = document.createElement("div");
        container.className = "toast-container";
        document.body.appendChild(container);
    }

    const toast = document.createElement("div");
    toast.className = "toast";
    toast.textContent = message;

    container.appendChild(toast);

    setTimeout(() => {
        toast.remove();
    }, duration);
}


/* ============================================================
   USER PROFILE
============================================================ */

async function getGroupPublicProfile(uid) {
    const publicSnapshot = await getDoc(doc(db, "publicProfiles", uid));
    if (publicSnapshot.exists()) return publicSnapshot;
    return getDoc(doc(db, "users", uid));
}

async function loadCurrentProfile() {
    const user = groupState.user;

    if (!user) return null;

    try {
        const snap = await getDoc(doc(db, "users", user.uid));

        if (snap.exists()) {
            groupState.profile = snap.data();
        } else {
            groupState.profile = {};
        }

        return groupState.profile;

    } catch (error) {
        console.error("Profile loading error:", error);
        groupState.profile = {};
        return null;
    }
}

function getCurrentUserName() {
    const profile = groupState.profile || {};

    return (
        profile.displayName ||
        profile.fullName ||
        profile.name ||
        profile.username ||
        groupState.user?.displayName ||
        "IQRANIX Member"
    );
}

function getCurrentUsername() {
    const profile = groupState.profile || {};

    return (
        profile.username ||
        ""
    );
}

function getCurrentPhoto() {
    const profile = groupState.profile || {};

    return (
        profile.photoURL ||
        profile.photoUrl ||
        profile.profilePicture ||
        profile.profileImage ||
        groupState.user?.photoURL ||
        ""
    );
}


/* ============================================================
   AVATARS
============================================================ */

function getInitials(name) {
    const words = String(name || "I")
        .trim()
        .split(/\s+/)
        .filter(Boolean);

    if (!words.length) return "I";

    return words
        .slice(0, 2)
        .map(word => word[0].toUpperCase())
        .join("");
}

function setAvatarContent(container, name, imageURL = "") {
    if (!container) return;

    container.replaceChildren();

    if (imageURL) {
        const image = document.createElement("img");

        image.src = imageURL;
        image.alt = name || "Profile";
        image.loading = "lazy";

        image.onerror = () => {
            image.remove();

            const initials = document.createElement("span");
            initials.className = "avatar-initials";
            initials.textContent = getInitials(name);

            container.appendChild(initials);
        };

        container.appendChild(image);

    } else {
        const initials = document.createElement("span");

        initials.className = "avatar-initials";
        initials.textContent = getInitials(name);

        container.appendChild(initials);
    }
}


/* ============================================================
   FIREBASE ID TOKEN
============================================================ */

async function getAuthToken() {
    const user = auth.currentUser;

    if (!user) {
        throw new Error("You must sign in first.");
    }

    return await user.getIdToken();
}


/* ============================================================
   CLOUDFLARE R2 UPLOAD
============================================================ */

async function fetchGroupMediaWorker(url, options = {}, timeoutMs = 120000) {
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

async function readGroupMediaWorkerResponse(response) {
    try {
        return await response.json();
    } catch {
        throw new Error(`The media server returned an invalid response (HTTP ${response.status}).`);
    }
}

async function uploadGroupFile(file, groupId) {
    if (!file) throw new Error("No file selected.");
    if (!groupId) throw new Error("The group identifier is missing.");

    const token = await getAuthToken();
    const formData = new FormData();
    formData.append("file", file);
    // The Worker keeps this legacy field name for both direct and group media.
    formData.append("conversationId", groupId);

    const response = await fetchGroupMediaWorker(`${R2_WORKER_URL}/upload`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formData
    });

    const result = await readGroupMediaWorkerResponse(response);
    if (!response.ok || result.success !== true || !result.key) {
        throw new Error(result.error || result.message || `Unable to upload this file (HTTP ${response.status}).`);
    }
    return result.key;
}

async function deleteGroupMedia(groupId, mediaKey) {
    if (!groupId || !mediaKey) return false;

    const token = await getAuthToken();
    const response = await fetchGroupMediaWorker(`${R2_WORKER_URL}/delete`, {
        method: "DELETE",
        headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({ conversationId: groupId, key: mediaKey })
    });

    const result = await readGroupMediaWorkerResponse(response);
    if (!response.ok || result.success === false) {
        throw new Error(result.error || `Unable to remove uploaded media (HTTP ${response.status}).`);
    }
    return true;
}


/* ============================================================
   CLOUDFLARE R2 DOWNLOAD
============================================================ */

async function downloadGroupMedia(groupId, mediaKey) {
    if (!groupId || !mediaKey) {
        throw new Error("Media information is missing.");
    }

    const cacheKey = `${groupId}:${mediaKey}`;

    if (groupState.mediaCache.has(cacheKey)) {
        return groupState.mediaCache.get(cacheKey);
    }

    if (groupState.mediaLoaders.has(cacheKey)) {
        return await groupState.mediaLoaders.get(cacheKey);
    }

    const loader = (async () => {
        const token = await getAuthToken();

        const params = new URLSearchParams({
            conversationId: groupId,
            key: mediaKey
        });

        const response = await fetchGroupMediaWorker(
            `${R2_WORKER_URL}/download?${params.toString()}`,
            {
                method: "GET",
                headers: { Authorization: `Bearer ${token}` }
            }
        );

        if (!response.ok) {
            throw new Error("Unable to load this media.");
        }

        const blob = await response.blob();
        const objectURL = URL.createObjectURL(blob);

        groupState.mediaCache.set(cacheKey, objectURL);

        return objectURL;
    })();

    groupState.mediaLoaders.set(cacheKey, loader);

    try {
        return await loader;
    } finally {
        groupState.mediaLoaders.delete(cacheKey);
    }
}


/* ============================================================
   CLEAR MEDIA CACHE
============================================================ */

function clearGroupMediaCache() {
    for (const url of groupState.mediaCache.values()) {
        URL.revokeObjectURL(url);
    }

    groupState.mediaCache.clear();
    groupState.mediaLoaders.clear();
}


/* ============================================================
   GROUP PERMISSIONS
============================================================ */

function isGroupAdmin(group = groupState.currentGroup) {
    if (!group || !groupState.user) return false;

    return Array.isArray(group.adminIds) &&
        group.adminIds.includes(groupState.user.uid);
}

function isGroupMember(group = groupState.currentGroup) {
    if (!group || !groupState.user) return false;

    return Array.isArray(group.memberIds) &&
        group.memberIds.includes(groupState.user.uid);
}


/* ============================================================
   GROUP LISTENER
============================================================ */

function listenToGroups() {
    if (!groupState.user) return;

    if (groupState.groupUnsubscribe) {
        groupState.groupUnsubscribe();
        groupState.groupUnsubscribe = null;
    }

    const loading = $("groupsLoading");
    const list = $("groupsList");

    show(loading);

    const groupsQuery = query(
        collection(db, "groups"),
        where("memberIds", "array-contains", groupState.user.uid)
    );

    groupState.groupUnsubscribe = onSnapshot(
        groupsQuery,
        snapshot => {
            groupState.groups = snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }));

            groupState.groups.sort((a, b) => {
                const first = a.lastMessageAt?.toMillis?.() || 0;
                const second = b.lastMessageAt?.toMillis?.() || 0;

                return second - first;
            });

            hide(loading);

            renderGroups();

        },
        error => {
            console.error("Group listener error:", error);

            hide(loading);

            if (list) list.replaceChildren();

            notify("Unable to load your groups. Check your access permissions.");
            renderGroupsEmptyState();
        }
    );
}


/* ============================================================
   GROUP LIST RENDERING
============================================================ */

function renderGroups() {
    const list = $("groupsList");

    if (!list) return;

    list.replaceChildren();

    const search = $("groupSearchInput")?.value
        ?.trim()
        .toLowerCase() || "";

    const filtered = groupState.groups.filter(group => {
        return String(group.name || "")
            .toLowerCase()
            .includes(search);
    });

    if (!filtered.length) {
        const empty = $("groupsEmptyState");

        if (search && groupState.groups.length) {
            show(empty);
            setText($("groupsEmptyTitle"), "No matching groups");
            setText($("groupsEmptyDescription"), "Try another group name or clear your search.");
            hide($("emptyCreateGroupBtn"));
        } else {
            show($("emptyCreateGroupBtn"));
            renderGroupsEmptyState();
        }
        return;
    }

    hide($("groupsEmptyState"));
    show($("emptyCreateGroupBtn"));

    filtered.forEach(group => {
        const card = document.createElement("button");

        card.type = "button";
        card.className = "group-list-card";
        card.dataset.groupId = group.id;

        const avatar = document.createElement("div");
        avatar.className = "group-list-avatar";

        const content = document.createElement("div");
        content.className = "group-list-content";

        const top = document.createElement("div");
        top.className = "group-list-top";

        const name = document.createElement("strong");
        name.className = "group-list-name";
        name.textContent = group.name || "Unnamed group";

        const date = document.createElement("span");
        date.className = "group-list-date";
        date.textContent = formatDate(group.lastMessageAt);

        top.append(name, date);

        const bottom = document.createElement("div");
        bottom.className = "group-list-bottom";

        const preview = document.createElement("span");
        preview.className = "group-list-preview";
        preview.textContent = group.lastMessage || group.description || "Start a conversation with your group";

        const memberCount = document.createElement("span");
        memberCount.className = "group-list-member-count";
        memberCount.textContent = `${(group.memberIds || []).length} members`;

        bottom.append(preview, memberCount);

        content.append(top, bottom);
        card.append(avatar, content);

        list.appendChild(card);

        if (group.photoKey) {
            downloadGroupMedia(group.id, group.photoKey)
                .then(url => {
                    setAvatarContent(
                        avatar,
                        group.name,
                        url
                    );
                })
                .catch(() => {
                    setAvatarContent(avatar, group.name);
                });
        } else {
            setAvatarContent(avatar, group.name);
        }
    });
}

function renderGroupsEmptyState() {
    const empty = $("groupsEmptyState");
    const title = $("groupsEmptyTitle");
    const description = $("groupsEmptyDescription");

    const hasGroups = groupState.groups.length > 0;

    if (hasGroups) {
        hide(empty);
        return;
    }

    show(empty);

    setText(title, "No groups yet");

    setText(
        description,
        "Create a group and bring your community together."
    );
}


/* ============================================================
   OPEN GROUP CONVERSATION
============================================================ */

async function openGroupConversation(groupId) {
    const group = groupState.groups.find(item => item.id === groupId);

    if (!group) {
        notify("This group could not be found.");
        return;
    }

    if (!group.memberIds?.includes(groupState.user.uid)) {
        notify("You are no longer a member of this group.");
        return;
    }

    groupState.currentGroup = group;
    groupState.currentGroupId = groupId;
    if (!groupState.activeCall) callReturnGroupId = groupId;

    if (groupState.messageUnsubscribe) {
        groupState.messageUnsubscribe();
        groupState.messageUnsubscribe = null;
    }

    hide($("groupsView"));
    show($("groupChatView"));

    setText($("conversationGroupName"), group.name || "Group");

    setText(
        $("conversationMemberCount"),
        `${(group.memberIds || []).length} members`
    );

    const image = $("conversationGroupImage");

    if (image) {
        image.replaceChildren();

        setAvatarContent(image, group.name);
    }

    if (group.photoKey && image) {
        downloadGroupMedia(groupId, group.photoKey)
            .then(url => {
                // A slow image response must not overwrite the avatar after
                // the user has opened a different group.
                if (groupState.currentGroupId !== groupId || !image.isConnected) return;
                setAvatarContent(image, group.name, url);
            })
            .catch(error => {
                console.warn("Group photo could not be loaded:", error);
            });
    }

    listenToGroupMessages(groupId);
}


/* ============================================================
   BACK TO GROUP LIST
============================================================ */

function backToGroups() {
    if (groupState.voicePressHeld || groupState.voiceRecorder || groupState.voiceStream) {
        stopGroupVoiceRecording();
    }

    if (groupState.messageUnsubscribe) {
        groupState.messageUnsubscribe();
        groupState.messageUnsubscribe = null;
    }

    groupState.currentGroup = null;
    groupState.currentGroupId = null;

    hide($("groupChatView"));
    show($("groupsView"));

    clearGroupMediaCache();
}


/* ============================================================
   RETURN TO MESSAGES — EDGE SWIPE
   A right-swipe beginning at the left screen edge returns to the
   main Messages page. Vertical scrolling and controls are ignored.
============================================================ */
function bindGroupBackSwipe() {
    let start = null;

    document.addEventListener("touchstart", event => {
        if (event.touches.length !== 1) {
            start = null;
            return;
        }

        const touch = event.touches[0];
        const target = event.target instanceof Element ? event.target : null;
        if (touch.clientX > 34 || target?.closest("input, textarea, select, button, a, [role='dialog']")) {
            start = null;
            return;
        }

        start = { x: touch.clientX, y: touch.clientY };
    }, { passive: true });

    document.addEventListener("touchend", event => {
        if (!start || event.changedTouches.length !== 1) {
            start = null;
            return;
        }

        const touch = event.changedTouches[0];
        const dx = touch.clientX - start.x;
        const dy = Math.abs(touch.clientY - start.y);
        start = null;

        if (dx < 105 || dy > 65) return;
        if ($("callOverlay") && !$("callOverlay").hidden) return;
        if ($("incomingCallOverlay") && !$("incomingCallOverlay").hidden) return;

        window.location.assign("./messages.html");
    }, { passive: true });

    document.addEventListener("touchcancel", () => { start = null; }, { passive: true });
}

/* ============================================================
   GROUP MESSAGE LISTENER
============================================================ */

function listenToGroupMessages(groupId) {
    const container = $("groupMessages");

    if (!container) return;

    const loadingState = $("groupMessagesLoading");
    show(loadingState);

    // Keep the loader node mounted. Replacing all children here used to
    // detach it permanently, so reopening another group could not show its
    // first-paint state consistently.
    container.replaceChildren();
    if (loadingState) container.appendChild(loadingState);

    const messagesQuery = query(
        collection(db, "groups", groupId, "messages"),
        orderBy("createdAt", "desc"),
        limit(MAX_MESSAGES)
    );

    groupState.messageUnsubscribe = onSnapshot(
        messagesQuery,
        snapshot => {
            // Ignore a late snapshot from a group that is no longer open.
            if (groupState.currentGroupId !== groupId) return;

            hide($("groupMessagesLoading"));
            container.querySelectorAll(".group-message").forEach(node => node.remove());

            if (!snapshot.docs.length) {
                const empty = document.createElement("div");
                empty.className = "group-message group-empty-note";
                empty.innerHTML = "<span>✦</span><strong>A new chapter begins here</strong><small>Send the first message to your group.</small>";
                container.appendChild(empty);
            }

            snapshot.docs.slice().reverse().forEach(messageDoc => {
                renderGroupMessage({
                    id: messageDoc.id,
                    ...messageDoc.data()
                }, groupId);
            });

            container.scrollTop = container.scrollHeight;
        },
        error => {
            console.error("Group messages error:", error);

            hide($("groupMessagesLoading"));
            if (groupState.currentGroupId !== groupId) return;

            container.querySelectorAll(".group-message").forEach(node => node.remove());
            const stateNote = document.createElement("div");
            stateNote.className = "group-message group-empty-note group-retry-note";
            stateNote.innerHTML = "<span>↻</span><strong>Messages could not sync</strong><small>Check your connection and try again.</small>";
            const retry = document.createElement("button");
            retry.type = "button";
            retry.className = "group-retry-button";
            retry.textContent = "Try again";
            retry.addEventListener("click", () => listenToGroupMessages(groupId));
            stateNote.appendChild(retry);
            container.appendChild(stateNote);

            notify("Unable to sync group messages. You can try again.");
        }
    );
}


/* ============================================================
   RENDER GROUP MESSAGE
============================================================ */

function renderGroupMessage(message, groupId = groupState.currentGroupId) {
    const container = $("groupMessages");

    if (!container) return;

    const ownMessage =
        message.senderId === groupState.user?.uid;

    const wrapper = document.createElement("div");

    wrapper.className = ownMessage
        ? "group-message group-message-wrapper own-message"
        : "group-message group-message-wrapper";

    wrapper.dataset.messageId = message.id;

    if (message.type === "system") {
        wrapper.classList.add("group-message-system");

        const systemText = document.createElement("span");

        systemText.textContent = message.text || "";

        wrapper.appendChild(systemText);
        container.appendChild(wrapper);

        return;
    }

    const bubble = document.createElement("div");
    bubble.className = "group-message-bubble";

    if (!ownMessage) {
        const sender = document.createElement("div");

        sender.className = "group-message-sender";
        sender.textContent =
            message.senderName ||
            message.senderUsername ||
            "Member";

        bubble.appendChild(sender);
    }

    if (message.recalled) {
        const recalled = document.createElement("div");

        recalled.className = "group-message-recalled";
        recalled.textContent = "This message was recalled.";

        bubble.appendChild(recalled);

    } else {
        if (message.text) {
            const text = document.createElement("div");

            text.className = "group-message-text";
            text.textContent = message.text;

            bubble.appendChild(text);
        }

        if (
            (message.type === "image" || message.type === "video" || message.type === "audio" || message.type === "voice") &&
            message.mediaKey
        ) {
            renderMessageMedia(bubble, message, groupId);
        }
    }

    const meta = document.createElement("div");
    meta.className = "group-message-meta";

    const time = document.createElement("time");
    time.textContent = formatTime(message.createdAt);

    meta.appendChild(time);
    bubble.appendChild(meta);

    wrapper.appendChild(bubble);

    container.appendChild(wrapper);

    bindMessageLongPress(wrapper, message);
}


/* ============================================================
   MESSAGE MEDIA
============================================================ */

async function renderMessageMedia(bubble, message, groupId) {
    const loading = document.createElement("div");

    loading.className = "group-message-media-loading";
    loading.textContent = "Loading media…";

    bubble.appendChild(loading);

    try {
        const url = await downloadGroupMedia(
            groupId,
            message.mediaKey
        );

        if (!bubble.isConnected) return;

        loading.remove();

        if (message.type === "image") {
            const image = document.createElement("img");

            image.className = "group-message-media";
            image.src = url;
            image.alt = message.fileName || "Group image";
            image.loading = "lazy";

            bubble.insertBefore(
                image,
                bubble.querySelector(".group-message-meta")
            );

        } else if (message.type === "audio" || message.type === "voice") {
            const player = document.createElement("div");
            player.className = "group-voice-player";
            const label = document.createElement("strong");
            label.textContent = message.type === "voice" ? "Voice message" : (message.fileName || "Audio message");
            const audio = document.createElement("audio");
            audio.className = "group-message-audio";
            audio.src = url;
            audio.controls = true;
            audio.preload = "metadata";
            audio.setAttribute("aria-label", label.textContent);
            player.append(label, audio);
            bubble.insertBefore(player, bubble.querySelector(".group-message-meta"));

        } else {
            const video = document.createElement("video");

            video.className = "group-message-video";
            video.src = url;
            video.controls = true;
            video.playsInline = true;
            video.preload = "metadata";

            bubble.insertBefore(
                video,
                bubble.querySelector(".group-message-meta")
            );
        }

    } catch (error) {
        console.error("Media rendering error:", error);

        loading.textContent = "Unable to load media.";
    }
}


/* ============================================================
   SEND GROUP TEXT MESSAGE
============================================================ */

async function sendGroupMessage() {
    const input = $("groupMessageInput");

    if (!input || !groupState.currentGroup) return;

    const text = input.value.trim();

    if (!text) return;

    if (!isGroupMember()) {
        notify("You are not a member of this group.");
        return;
    }

    input.value = "";

    const groupId = groupState.currentGroupId;

    try {
        const message = {
            senderId: groupState.user.uid,
            senderName: getCurrentUserName(),
            senderUsername: getCurrentUsername(),
            senderPhoto: getCurrentPhoto(),

            type: "text",
            text,

            createdAt: serverTimestamp()
        };

        await addDoc(
            collection(db, "groups", groupId, "messages"),
            message
        );

        // Saving the message is the delivery-critical operation. Updating the
        // group preview is secondary and must not make a successfully saved
        // message appear unsent or encourage duplicate retries.
        updateDoc(
            doc(db, "groups", groupId),
            {
                lastMessage: text,
                lastMessageAt: serverTimestamp(),
                lastSenderId: groupState.user.uid,
                updatedAt: serverTimestamp()
            }
        ).catch(error => {
            console.warn("Group preview update will retry on the next message:", error);
        });

        return true;

    } catch (error) {
        console.error("Send group message error:", error);
        input.value = text;
        notify("Unable to send your message.");
        return false;
    }
}


/* ============================================================
   SEND GROUP ATTACHMENT
============================================================ */

async function sendGroupAttachment(file, forcedType = null) {
    if (!file || !groupState.currentGroup) return;

    if (!isGroupMember()) {
        notify("You are not a member of this group.");
        return;
    }

    if (file.size > MAX_ATTACHMENT_SIZE) {
        notify("This file is larger than the 50 MB limit.");
        return;
    }

    const isImage = file.type.startsWith("image/");
    const isVideo = file.type.startsWith("video/");
    const isAudio = file.type.startsWith("audio/") || forcedType === "voice";

    if (!isImage && !isVideo && !isAudio) {
        notify("Please select an image, video or audio file.");
        return;
    }

    if (isAudio && file.size > MAX_GROUP_AUDIO_SIZE) {
        notify("Voice and audio messages must be 20 MB or smaller.");
        return;
    }

    const groupId = groupState.currentGroupId;

    let uploadedKey = "";
    let messageSaved = false;
    let messageRef = null;

    try {
        notify("Uploading media…");

        uploadedKey = await uploadGroupFile(file, groupId);
        const type = forcedType || (isImage ? "image" : isVideo ? "video" : "audio");
        messageRef = doc(collection(db, "groups", groupId, "messages"));

        await setDoc(messageRef, {
            senderId: groupState.user.uid,
            senderName: getCurrentUserName(),
            senderUsername: getCurrentUsername(),
            senderPhoto: getCurrentPhoto(),
            type,
            text: "",
            mediaKey: uploadedKey,
            fileName: file.name,
            fileSize: file.size,
            mimeType: file.type,
            createdAt: serverTimestamp()
        });
        messageSaved = true;

        await updateDoc(
            doc(db, "groups", groupId),
            {
                lastMessage: type === "voice" ? "Voice message" : type === "audio" ? "Audio" : isImage ? "Photo" : "Video",
                lastMessageAt: serverTimestamp(),
                lastSenderId: groupState.user.uid,
                updatedAt: serverTimestamp()
            }
        );

        notify("Media sent.");

    } catch (error) {
        console.error("Attachment upload error:", error);

        // Remove an uploaded object only when its Firestore message was not saved.
        if (uploadedKey && !messageSaved) {
            // Do not delete media if Firestore committed the message but the
            // acknowledgement was lost during a connection interruption.
            let confirmedUnreferenced = false;
            try {
                const latestMessage = await getDoc(messageRef);
                confirmedUnreferenced = !latestMessage.exists();
            } catch (verificationError) {
                console.warn("Could not verify group message reference; leaving the R2 object untouched.", verificationError);
            }

            if (confirmedUnreferenced) {
                try {
                    await deleteGroupMedia(groupId, uploadedKey);
                } catch (cleanupError) {
                    console.error("Group media cleanup error:", cleanupError);
                }
            }
        }

        notify(error.message || "Unable to send this attachment.");
    }
}


/* ============================================================
   GROUP PHOTO UPLOAD
============================================================ */

async function uploadGroupPhoto(file) {
    if (!file) return null;

    if (!file.type.startsWith("image/")) {
        throw new Error("Please choose an image.");
    }

    if (file.size > MAX_GROUP_PHOTO_SIZE) {
        throw new Error("Group photos must be 8 MB or smaller.");
    }

    return await uploadGroupFile(
        file,
        groupState.currentGroupId || `new-group-${groupState.user.uid}`
    );
}


/* ============================================================
   LOAD USERS FOR MEMBER SEARCH
============================================================ */

async function loadUsers() {
    try {
        const [publicSnapshot, legacySnapshot] = await Promise.all([
            getDocs(query(collection(db, "publicProfiles"), limit(100))),
            getDocs(query(collection(db, "users"), limit(100)))
        ]);

        const merged = new Map();
        legacySnapshot.docs.forEach(item => merged.set(item.id, {
            uid: item.id,
            ...item.data()
        }));
        publicSnapshot.docs.forEach(item => merged.set(item.id, {
            uid: item.id,
            ...item.data()
        }));

        groupState.users = [...merged.values()]
            .filter(user => user.uid !== groupState.user.uid);

    } catch (error) {
        console.error("Users loading error:", error);

        notify("Unable to load members.");
    }
}


/* ============================================================
   MEMBER SEARCH
============================================================ */

async function searchGroupMembers(value) {
    const requestId = ++groupState.memberSearchRequestId;

    const term = String(value || "")
        .trim()
        .toLowerCase();

    const results = $("memberSearchResults");

    if (!results) return;

    results.replaceChildren();

    if (!term) {
        renderMemberSearchResults([]);
        return;
    }

    const matches = groupState.users.filter(user => {
        const username = String(user.username || "").toLowerCase();

        const name = String(
            user.displayName ||
            user.fullName ||
            user.name ||
            ""
        ).toLowerCase();

        return username.includes(term) || name.includes(term);
    });

    if (requestId !== groupState.memberSearchRequestId) return;

    groupState.filteredUsers = matches;

    renderMemberSearchResults(matches);
}


/* ============================================================
   MEMBER SEARCH RESULTS
============================================================ */

function renderMemberSearchResults(users) {
    const container = $("memberSearchResults");

    if (!container) return;

    container.replaceChildren();

    if (!users.length) {
        const empty = document.createElement("div");

        empty.className = "member-search-empty";
        empty.textContent = "No matching members found.";

        container.appendChild(empty);
        return;
    }

    users.forEach(user => {
        const selected = groupState.selectedMembers.some(
            item => item.uid === user.uid
        );

        const row = document.createElement("button");

        row.type = "button";
        row.className = "member-search-result";
        row.dataset.uid = user.uid;

        const avatar = document.createElement("div");
        avatar.className = "member-result-avatar";

        setAvatarContent(
            avatar,
            user.displayName || user.username || user.name,
            user.photoURL || user.photoUrl || user.profilePicture || ""
        );

        const info = document.createElement("div");
        info.className = "member-result-info";

        const name = document.createElement("strong");
        name.textContent =
            user.displayName ||
            user.fullName ||
            user.name ||
            user.username ||
            "Member";

        const username = document.createElement("span");
        username.textContent = user.username
            ? `@${user.username}`
            : "";

        info.append(name, username);

        const icon = document.createElement("span");

        icon.className = "member-add-icon";
        icon.textContent = selected ? "✓" : "+";

        row.append(avatar, info, icon);

        if (selected) {
            row.classList.add("selected");
        }

        container.appendChild(row);
    });
}


/* ============================================================
   SELECT MEMBER
============================================================ */

function toggleSelectedMember(uid) {
    const user = groupState.users.find(item => item.uid === uid);

    if (!user) return;

    const index = groupState.selectedMembers.findIndex(
        item => item.uid === uid
    );

    if (index >= 0) {
        groupState.selectedMembers.splice(index, 1);

    } else {
        const currentCount = groupState.addingMembersMode
            ? (groupState.currentGroup?.memberIds || []).length
            : 1;

        if (
            currentCount + groupState.selectedMembers.length >=
            MAX_GROUP_MEMBERS
        ) {
            notify("This group has reached its 100-member limit.");
            return;
        }

        groupState.selectedMembers.push(user);
    }

    renderSelectedMembers();

    renderMemberSearchResults(groupState.filteredUsers);

    updateCreateGroupButton();
}


/* ============================================================
   SELECTED MEMBER CHIPS
============================================================ */

function renderSelectedMembers() {
    const container = $("selectedMembersList");

    if (!container) return;

    container.replaceChildren();

    groupState.selectedMembers.forEach(user => {
        const chip = document.createElement("button");

        chip.type = "button";
        chip.className = "selected-member-chip";
        chip.dataset.uid = user.uid;

        const name = document.createElement("span");

        name.textContent =
            user.displayName ||
            user.username ||
            user.name ||
            "Member";

        const remove = document.createElement("span");
        remove.textContent = "×";

        chip.append(name, remove);

        container.appendChild(chip);
    });

    setText(
        $("selectedMembersCount"),
        `${groupState.selectedMembers.length} selected`
    );

    show($("selectedMembersSection"));

    if (!groupState.selectedMembers.length) {
        hide($("selectedMembersSection"));
    }
}


/* ============================================================
   CREATE GROUP MODAL
============================================================ */

function resetCreateGroupModal() {
    groupState.selectedMembers = [];

    const name = $("newGroupName");
    const search = $("groupMemberSearch");

    if (name && !groupState.addingMembersMode) {
        name.value = "";
    }

    if (search) search.value = "";

    const photoInput = $("groupPhotoInput");

    if (photoInput) photoInput.value = "";

    const preview = $("groupPhotoPreview");

    if (preview) {
        preview.replaceChildren();
    }

    renderSelectedMembers();
    renderMemberSearchResults([]);

    updateCreateGroupButton();
}

function openCreateGroupModal() {
    groupState.addingMembersMode = false;

    resetCreateGroupModal();

    const title = $("createGroupTitle");
    const name = $("newGroupName");
    const button = $("confirmCreateGroupBtn");

    setText(title, "Create a group");

    if (name) {
        name.readOnly = false;
        name.placeholder = "Enter group name";
    }

    setText(button, "Create group");

    show($("createGroupModal"));
}

function closeCreateGroupModal() {
    hide($("createGroupModal"));

    groupState.addingMembersMode = false;

    const name = $("newGroupName");

    if (name) {
        name.readOnly = false;
    }

    resetCreateGroupModal();
}


/* ============================================================
   CREATE GROUP BUTTON STATE
============================================================ */

function updateCreateGroupButton() {
    const button = $("confirmCreateGroupBtn");

    if (!button) return;

    if (groupState.addingMembersMode) {
        button.disabled = groupState.selectedMembers.length === 0;
        return;
    }

    const name = $("newGroupName")?.value.trim() || "";

    button.disabled = !name;
}


/* ============================================================
   CREATE GROUP
============================================================ */

async function createGroup() {
    if (groupState.addingMembersMode) {
        await saveAddedMembers();
        return;
    }

    const name = $("newGroupName")?.value.trim();

    if (!name) {
        notify("Enter a group name.");
        return;
    }

    const photoFile = $("groupPhotoInput")?.files?.[0] || null;
    if (photoFile && !photoFile.type.startsWith("image/")) {
        notify("Please choose an image for the group photo.");
        return;
    }
    if (photoFile && photoFile.size > MAX_GROUP_PHOTO_SIZE) {
        notify("Group photos must be 8 MB or smaller.");
        return;
    }

    const selectedIds = groupState.selectedMembers.map(
        user => user.uid
    );

    const memberIds = [
        groupState.user.uid,
        ...selectedIds
    ];

    if (memberIds.length > MAX_GROUP_MEMBERS) {
        notify("This group cannot have more than 100 members.");
        return;
    }

    const button = $("confirmCreateGroupBtn");

    if (button) {
        button.disabled = true;
        button.textContent = "Creating…";
    }

    try {
        const groupRef = doc(collection(db, "groups"));

        const groupData = {
            name,

            // Create the membership document before uploading media.
            // The Media Worker validates group membership at upload time.
            photoKey: "",

            createdBy: groupState.user.uid,

            adminIds: [groupState.user.uid],

            memberIds,

            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),

            lastMessage: "Group created",
            lastMessageAt: serverTimestamp(),
            lastSenderId: groupState.user.uid
        };

        // Step 1: Persist the group and its members first.
        await setDoc(groupRef, groupData);

        // Step 2: Upload the optional photo only after membership exists.
        let photoUploadFailed = false;

        if (photoFile) {
            let uploadedPhotoKey = "";

            try {
                uploadedPhotoKey = await uploadGroupFile(
                    photoFile,
                    groupRef.id
                );

                // Step 3: Save the uploaded object key on the group.
                await updateDoc(groupRef, {
                    photoKey: uploadedPhotoKey,
                    updatedAt: serverTimestamp()
                });

                uploadedPhotoKey = "";

            } catch (photoError) {
                photoUploadFailed = true;
                console.error("Group photo upload error:", photoError);

                // Avoid leaving an unreferenced R2 object if the Firestore
                // photoKey update failed after the upload succeeded.
                if (uploadedPhotoKey) {
                    // A timed-out Firestore write may still have committed.
                    // Delete only after confirming the key is not referenced.
                    let confirmedUnreferenced = false;
                    try {
                        const latestGroup = await getDoc(groupRef);
                        confirmedUnreferenced =
                            latestGroup.exists() &&
                            latestGroup.data().photoKey !== uploadedPhotoKey;
                    } catch (verificationError) {
                        console.warn("Could not verify group photo reference; leaving the R2 object untouched.", verificationError);
                    }

                    if (confirmedUnreferenced) {
                        try {
                            await deleteGroupMedia(groupRef.id, uploadedPhotoKey);
                        } catch (cleanupError) {
                            console.error("Group photo cleanup error:", cleanupError);
                        }
                    }
                }
            }
        }

        await addDoc(
            collection(db, "groups", groupRef.id, "messages"),
            {
                senderId: groupState.user.uid,
                senderName: getCurrentUserName(),
                senderUsername: getCurrentUsername(),

                type: "system",
                text: `${getCurrentUserName()} created the group.`,

                createdAt: serverTimestamp()
            }
        );

        closeCreateGroupModal();

        if (photoUploadFailed) {
            notify("Group created, but its photo could not be uploaded. You can add it later.");
        } else {
            notify("Group created successfully.");
        }

    } catch (error) {
        console.error("Create group error:", error);

        notify(error.message || "Unable to create group.");

    } finally {
        if (button) {
            button.disabled = false;
            button.textContent = "Create group";
        }
    }
}

/* ============================================================
   GROUP PHOTO PREVIEW
============================================================ */

function previewGroupPhoto(file) {
    const preview = $("groupPhotoPreview");

    if (!preview || !file) return;

    if (!file.type.startsWith("image/")) {
        notify("Please choose an image.");
        return;
    }

    if (file.size > MAX_GROUP_PHOTO_SIZE) {
        notify("Group photos must be 8 MB or smaller.");
        return;
    }

    const url = URL.createObjectURL(file);

    preview.replaceChildren();

    const image = document.createElement("img");

    image.src = url;
    image.alt = "Group photo preview";

    preview.appendChild(image);
}


/* ============================================================
   GROUP DETAILS
============================================================ */

async function openGroupDetails() {
    if (!groupState.currentGroup) return;

    const group = groupState.currentGroup;

    setText($("detailsGroupName"), group.name);

    setText(
        $("detailsGroupMemberCount"),
        `${(group.memberIds || []).length} members`
    );

    const image = $("detailsGroupImage");

    if (image) {
        setAvatarContent(image, group.name);
    }

    if (group.photoKey && image) {
        downloadGroupMedia(group.id, group.photoKey)
            .then(url => setAvatarContent(image, group.name, url))
            .catch(() => {});
    }

    const adminActions = $("groupAdminActions");

    if (adminActions) {
        if (isGroupAdmin()) show(adminActions);
        else hide(adminActions);
    }

    show($("groupDetailsModal"));

    await loadGroupMembers();
}

function closeGroupDetails() {
    hide($("groupDetailsModal"));
}


/* ============================================================
   LOAD GROUP MEMBERS
============================================================ */

async function loadGroupMembers() {
    const container = $("groupMembersList");

    if (!container || !groupState.currentGroup) return;

    container.replaceChildren();

    const group = groupState.currentGroup;

    const memberIds = group.memberIds || [];

    const members = await Promise.all(
        memberIds.map(async uid => {
            try {
                const snap = await getGroupPublicProfile(uid);

                return {
                    uid,
                    ...(snap.exists() ? snap.data() : {})
                };

            } catch (error) {
                console.error("Member profile error:", error);

                return {
                    uid,
                    username: "Member"
                };
            }
        })
    );

    groupState.groupMembers = members;

    members.forEach(member => {
        const row = document.createElement("div");

        row.className = "group-member-row";

        const avatar = document.createElement("div");
        avatar.className = "group-member-avatar";

        const nameValue =
            member.displayName ||
            member.fullName ||
            member.name ||
            member.username ||
            "Member";

        setAvatarContent(
            avatar,
            nameValue,
            member.photoURL ||
            member.photoUrl ||
            member.profilePicture ||
            ""
        );

        const info = document.createElement("div");
        info.className = "group-member-info";

        const name = document.createElement("strong");
        name.textContent = nameValue;

        const username = document.createElement("span");

        username.textContent = member.username
            ? `@${member.username}`
            : "";

        info.append(name, username);

        row.append(avatar, info);

        if (group.adminIds?.includes(member.uid)) {
            const admin = document.createElement("span");

            admin.className = "group-member-admin";
            admin.textContent = "Admin";

            row.appendChild(admin);
        }

        if (
            isGroupAdmin() &&
            member.uid !== group.createdBy &&
            member.uid !== groupState.user.uid
        ) {
            const remove = document.createElement("button");

            remove.type = "button";
            remove.className = "remove-group-member-btn";
            remove.textContent = "Remove";
            remove.dataset.uid = member.uid;

            row.appendChild(remove);
        }

        container.appendChild(row);
    });
}


/* ============================================================
   ADD MEMBERS TO EXISTING GROUP
============================================================ */

async function addMembersToExistingGroup() {
    if (!groupState.currentGroup) return;

    if (!isGroupAdmin()) {
        notify("Only group admins can add members.");
        return;
    }

    groupState.addingMembersMode = true;

    resetCreateGroupModal();

    const name = $("newGroupName");

    if (name) {
        name.value = groupState.currentGroup.name || "";
        name.readOnly = true;
    }

    setText($("createGroupTitle"), "Add members");

    setText($("confirmCreateGroupBtn"), "Add members");

    show($("createGroupModal"));
}


/* ============================================================
   SAVE ADDED MEMBERS
============================================================ */

async function saveAddedMembers() {
    const group = groupState.currentGroup;

    if (!group || !isGroupAdmin()) {
        notify("You do not have permission to add members.");
        return;
    }

    const newMembers = groupState.selectedMembers
        .map(user => user.uid)
        .filter(uid => !group.memberIds.includes(uid));

    if (!newMembers.length) {
        notify("Select at least one new member.");
        return;
    }

    if (group.memberIds.length + newMembers.length > MAX_GROUP_MEMBERS) {
        notify("This group cannot have more than 100 members.");
        return;
    }

    const button = $("confirmCreateGroupBtn");

    if (button) {
        button.disabled = true;
        button.textContent = "Adding…";
    }

    try {
        await updateDoc(
            doc(db, "groups", group.id),
            {
                memberIds: arrayUnion(...newMembers),
                updatedAt: serverTimestamp()
            }
        );

        group.memberIds = [
            ...group.memberIds,
            ...newMembers
        ];

        closeCreateGroupModal();

        closeGroupDetails();

        notify("Members added successfully.");

        try {
            await addDoc(
                collection(db, "groups", group.id, "messages"),
                {
                    senderId: groupState.user.uid,
                    senderName: getCurrentUserName(),

                    type: "system",
                    text: `${getCurrentUserName()} added ${newMembers.length} member(s).`,

                    createdAt: serverTimestamp()
                }
            );
        } catch (messageError) {
            console.error(
                "Member-added notification error:",
                messageError
            );
        }

        await loadGroupMembers();

        setText(
            $("conversationMemberCount"),
            `${group.memberIds.length} members`
        );

    } catch (error) {
        console.error("Add members error:", error);

        notify(error.message || "Unable to add members.");

    } finally {
        if (button) {
            button.disabled = false;
            button.textContent = "Add members";
        }
    }
}


/* ============================================================
   REMOVE GROUP MEMBER
============================================================ */

async function removeGroupMember(uid) {
    const group = groupState.currentGroup;

    if (!group || !isGroupAdmin()) {
        notify("Only group admins can remove members.");
        return;
    }

    if (uid === group.createdBy) {
        notify("The group creator cannot be removed.");
        return;
    }

    if (uid === groupState.user.uid) {
        notify("You cannot remove yourself here.");
        return;
    }

    const confirmed = window.confirm(
        "Remove this member from the group?"
    );

    if (!confirmed) return;

    try {
        await updateDoc(
            doc(db, "groups", group.id),
            {
                memberIds: arrayRemove(uid),
                updatedAt: serverTimestamp()
            }
        );

        group.memberIds = group.memberIds.filter(
            memberId => memberId !== uid
        );

        notify("Member removed.");

        await loadGroupMembers();

        setText(
            $("conversationMemberCount"),
            `${group.memberIds.length} members`
        );

        try {
            await addDoc(
                collection(db, "groups", group.id, "messages"),
                {
                    senderId: groupState.user.uid,
                    senderName: getCurrentUserName(),

                    type: "system",
                    text: "A member was removed from the group.",

                    createdAt: serverTimestamp()
                }
            );
        } catch (messageError) {
            console.error("System message error:", messageError);
        }

    } catch (error) {
        console.error("Remove member error:", error);

        notify("Unable to remove this member.");
    }
}


/* ============================================================
   EDIT GROUP NAME
============================================================ */

async function editGroupName() {
    const group = groupState.currentGroup;

    if (!group || !isGroupAdmin()) return;

    const newName = window.prompt(
        "Enter the new group name:",
        group.name || ""
    );

    if (newName === null) return;

    const trimmed = newName.trim();

    if (!trimmed) {
        notify("Group name cannot be empty.");
        return;
    }

    try {
        await updateDoc(
            doc(db, "groups", group.id),
            {
                name: trimmed,
                updatedAt: serverTimestamp()
            }
        );

        group.name = trimmed;

        setText($("conversationGroupName"), trimmed);
        setText($("detailsGroupName"), trimmed);

        notify("Group name updated.");

    } catch (error) {
        console.error("Edit group name error:", error);

        notify("Unable to update group name.");
    }
}


/* ============================================================
   EDIT GROUP PHOTO
============================================================ */

async function editGroupPhoto() {
    const group = groupState.currentGroup;

    if (!group || !isGroupAdmin()) return;

    const input = document.createElement("input");

    input.type = "file";
    input.accept = "image/*";

    input.addEventListener("change", async () => {
        const file = input.files?.[0];

        if (!file) return;

        try {
            if (file.size > MAX_GROUP_PHOTO_SIZE) {
                notify("Group photos must be 8 MB or smaller.");
                return;
            }

            const photoKey = await uploadGroupFile(file, group.id);

            await updateDoc(
                doc(db, "groups", group.id),
                {
                    photoKey,
                    updatedAt: serverTimestamp()
                }
            );

            group.photoKey = photoKey;

            notify("Group photo updated.");

            await openGroupDetails();

        } catch (error) {
            console.error("Group photo update error:", error);

            notify(error.message || "Unable to update group photo.");
        }
    });

    input.click();
}


/* ============================================================
   RECALL OWN MESSAGE
============================================================ */

async function recallOwnMessage(messageId) {
    if (!groupState.currentGroupId) return;

    try {
        const messageRef = doc(
            db,
            "groups",
            groupState.currentGroupId,
            "messages",
            messageId
        );

        const snap = await getDoc(messageRef);

        if (!snap.exists()) return;

        const message = snap.data();

        if (message.senderId !== groupState.user.uid) {
            notify("You can only recall your own messages.");
            return;
        }

        await updateDoc(messageRef, {
            recalled: true,
            text: "",
            mediaKey: "",
            recalledAt: serverTimestamp()
        });

        notify("Message recalled.");

    } catch (error) {
        console.error("Recall message error:", error);

        notify("Unable to recall this message.");
    }
}


/* ============================================================
   DELETE ALL GROUP MESSAGES
============================================================ */

async function deleteAllGroupMessages() {
    const group = groupState.currentGroup;

    if (!group || !isGroupAdmin()) {
        notify("Only group admins can clear group messages.");
        return;
    }

    const confirmed = window.confirm(
        "Delete all messages in this group? This cannot be undone."
    );

    if (!confirmed) return;

    try {
        const messagesRef = collection(
            db,
            "groups",
            group.id,
            "messages"
        );

        const snapshot = await getDocs(messagesRef);

        let batch = writeBatch(db);
        let count = 0;

        for (const message of snapshot.docs) {
            batch.delete(message.ref);
            count++;

            if (count === 400) {
                await batch.commit();

                batch = writeBatch(db);
                count = 0;
            }
        }

        if (count > 0) {
            await batch.commit();
        }

        notify("Group messages cleared.");

    } catch (error) {
        console.error("Delete messages error:", error);

        notify("Unable to clear group messages.");
    }
}


/* ============================================================
   MESSAGE LONG PRESS
============================================================ */

function bindMessageLongPress(element, message) {
    let pressTimer = null;

    const start = () => {
        pressTimer = setTimeout(() => {
            if (message.senderId === groupState.user.uid) {
                showMessageActions(message);
            }
        }, LONG_PRESS_DURATION);
    };

    const cancel = () => {
        clearTimeout(pressTimer);
        pressTimer = null;
    };

    element.addEventListener("touchstart", start, {
        passive: true
    });

    element.addEventListener("touchend", cancel);
    element.addEventListener("touchmove", cancel);
    element.addEventListener("touchcancel", cancel);

    element.addEventListener("contextmenu", event => {
        event.preventDefault();

        if (message.senderId === groupState.user.uid) {
            showMessageActions(message);
        }
    });
}


/* ============================================================
   MESSAGE ACTIONS
============================================================ */

function showMessageActions(message) {
    document.querySelector(
        ".group-message-action-sheet"
    )?.remove();

    const sheet = document.createElement("div");

    sheet.className = "group-message-action-sheet";

    const panel = document.createElement("div");

    panel.className = "group-message-action-panel";

    const title = document.createElement("strong");

    title.textContent = "Message options";

    const recall = document.createElement("button");

    recall.type = "button";
    recall.textContent = "Recall message";

    recall.addEventListener("click", async () => {
        sheet.remove();

        await recallOwnMessage(message.id);
    });

    const cancel = document.createElement("button");

    cancel.type = "button";
    cancel.textContent = "Cancel";

    cancel.addEventListener("click", () => sheet.remove());

    panel.append(title, recall, cancel);
    sheet.appendChild(panel);

    sheet.addEventListener("click", event => {
        if (event.target === sheet) {
            sheet.remove();
        }
    });

    document.body.appendChild(sheet);
}


/* ============================================================
   GROUP CALLS — LiveKit integration
   messages-livekit.js remains the owner of media tracks,
   participant rendering, mute/camera/speaker and call cleanup.
============================================================ */

let callViewObserver = null;
let callWasLaunchedFromThisGroup = false;
let callReturnGroupId = null;

function setCallScreenVisible(visible) {
    const callView = $("groupCallView");
    const chatView = $("groupChatView");

    if (visible) {
        show(callView);
        hide(chatView);
        groupState.activeCall = true;
        return;
    }

    hide(callView);
    groupState.activeCall = false;

    // Restore the exact conversation the user called from.
    if (callReturnGroupId && groupState.currentGroupId === callReturnGroupId) {
        show(chatView);
        hide($("groupsView"));
    } else if (groupState.currentGroupId) {
        show(chatView);
        hide($("groupsView"));
    } else {
        hide(chatView);
        show($("groupsView"));
    }

    callWasLaunchedFromThisGroup = false;
    callReturnGroupId = null;
}

function installLiveKitViewObserver() {
    const callOverlay = $("callOverlay");
    const incomingOverlay = $("incomingCallOverlay");
    if (!callOverlay || !incomingOverlay || callViewObserver) return;

    const sync = () => {
        const callVisible = !callOverlay.hidden;
        const incomingVisible = !incomingOverlay.hidden;

        if (callVisible) {
            // A recipient may accept while the group chat was still open.
            setCallScreenVisible(true);
        } else if (!incomingVisible && groupState.activeCall) {
            // LiveKit hides callOverlay as part of its normal cleanup.
            setCallScreenVisible(false);
        }
    };

    callViewObserver = new MutationObserver(sync);
    callViewObserver.observe(callOverlay, { attributes: true, attributeFilter: ["hidden", "class", "style"] });
    callViewObserver.observe(incomingOverlay, { attributes: true, attributeFilter: ["hidden", "class", "style"] });

    // Also handle a call UI that was already opened before this observer ran.
    sync();
}

async function startGroupCall(type) {
    const group = groupState.currentGroup;

    if (!group) {
        notify("Open a group first.");
        return;
    }

    if (!isGroupMember()) {
        notify("You are not a member of this group.");
        return;
    }

    const callService = window.IQRANIXCalls;
    if (!callService || typeof callService.startGroupCall !== "function") {
        notify("The group calling service is not available. Refresh and try again.");
        return;
    }

    if (callService.getActiveCallId?.() || groupState.activeCall) {
        notify("You already have a call in progress.");
        return;
    }

    const participantIds = (group.memberIds || [])
        .filter(uid => uid !== groupState.user.uid);

    if (participantIds.length + 1 > MAX_GROUP_CALL_PARTICIPANTS) {
        notify("Group calls support a maximum of 10 participants.");
        return;
    }

    if (!$("callOverlay")) {
        notify("The LiveKit call interface is missing from this page.");
        return;
    }

    callWasLaunchedFromThisGroup = true;
    callReturnGroupId = group.id;
    setText($("callParticipantName"), group.name || "Group call");
    setText($("callTypeLabel"), type === "video" ? "GROUP VIDEO CALL" : "GROUP AUDIO CALL");

    try {
        const callId = await callService.startGroupCall({
            participantIds,
            type,
            groupId: group.id
        });

        // This API returns null on an internal failure rather than throwing.
        if (!callId) {
            groupState.activeCall = false;
            setCallScreenVisible(false);
            return;
        }

        groupState.activeCall = true;
        setCallScreenVisible(true);
    } catch (error) {
        console.error("Group call error:", error);
        groupState.activeCall = false;
        setCallScreenVisible(false);
        notify(error?.message || "Unable to start the group call.");
    }
}

async function endGroupCall() {
    const callService = window.IQRANIXCalls;
    try {
        if (callService && typeof callService.endCall === "function") {
            await callService.endCall();
        }
    } catch (error) {
        console.error("End group call error:", error);
        notify("The call could not be closed cleanly. Returning to chat.");
    } finally {
        setCallScreenVisible(false);
    }
}

function groupCallControlNotice() {
    notify("Use the call controls displayed in the LiveKit call panel.");
}

/* ============================================================
   SEARCH GROUP LIST
============================================================ */

function bindGroupSearch() {
    $("groupSearchInput")?.addEventListener("input", event => {
        const hasQuery = !!event.target.value.trim();
        const clearButton = $("clearGroupSearch");
        if (clearButton) clearButton.hidden = !hasQuery;
        renderGroups();
    });

    $("clearGroupSearch")?.addEventListener("click", () => {
        const input = $("groupSearchInput");

        if (input) {
            input.value = "";
            const clearButton = $("clearGroupSearch");
            if (clearButton) clearButton.hidden = true;
            renderGroups();
            input.focus();
        }
    });
}


/* ============================================================
   GROUP LIST EVENTS
============================================================ */

function bindGroupListEvents() {
    $("groupsList")?.addEventListener("click", event => {
        const card = event.target.closest(".group-list-card");

        if (!card) return;

        openGroupConversation(card.dataset.groupId);
    });

    $("createGroupBtn")?.addEventListener(
        "click",
        openCreateGroupModal
    );

    $("emptyCreateGroupBtn")?.addEventListener(
        "click",
        openCreateGroupModal
    );
}


/* ============================================================
   CREATE GROUP EVENTS
============================================================ */

function bindCreateGroupEvents() {
    $("closeCreateGroupBtn")?.addEventListener(
        "click",
        closeCreateGroupModal
    );

    $("confirmCreateGroupBtn")?.addEventListener(
        "click",
        createGroup
    );

    $("newGroupName")?.addEventListener(
        "input",
        updateCreateGroupButton
    );

    $("groupMemberSearch")?.addEventListener(
        "input",
        event => searchGroupMembers(event.target.value)
    );

    $("memberSearchResults")?.addEventListener(
        "click",
        event => {
            const row = event.target.closest(
                ".member-search-result"
            );

            if (!row) return;

            toggleSelectedMember(row.dataset.uid);
        }
    );

    $("selectedMembersList")?.addEventListener(
        "click",
        event => {
            const chip = event.target.closest(
                ".selected-member-chip"
            );

            if (!chip) return;

            toggleSelectedMember(chip.dataset.uid);
        }
    );

    $("groupPhotoPickerBtn")?.addEventListener(
        "click",
        () => $("groupPhotoInput")?.click()
    );

    $("groupPhotoInput")?.addEventListener(
        "change",
        event => previewGroupPhoto(event.target.files?.[0])
    );
}


/* ============================================================
   GROUP DETAILS EVENTS
============================================================ */

function bindGroupDetailsControls() {
    $("groupDetailsBtn")?.addEventListener(
        "click",
        openGroupDetails
    );

    $("closeGroupDetailsBtn")?.addEventListener(
        "click",
        closeGroupDetails
    );

    $("addGroupMembersBtn")?.addEventListener(
        "click",
        addMembersToExistingGroup
    );

    $("editGroupNameBtn")?.addEventListener(
        "click",
        editGroupName
    );

    $("editGroupPhotoBtn")?.addEventListener(
        "click",
        editGroupPhoto
    );

    $("groupMembersList")?.addEventListener(
        "click",
        event => {
            const button = event.target.closest(
                ".remove-group-member-btn"
            );

            if (!button) return;

            removeGroupMember(button.dataset.uid);
        }
    );
}


/* ============================================================
   GROUP VOICE NOTES — PRESS AND HOLD TO RECORD
============================================================ */
function stopGroupVoiceStream() {
    if (groupState.voiceStream) {
        groupState.voiceStream.getTracks().forEach(track => track.stop());
        groupState.voiceStream = null;
    }
    $("groupVoiceBtn")?.classList.remove("recording");
}

async function startGroupVoiceRecording() {
    const groupId = groupState.currentGroupId;
    if (!groupId || !isGroupMember()) {
        groupState.voicePressHeld = false;
        notify("Open a group you belong to before recording.");
        return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        groupState.voicePressHeld = false;
        notify("Voice recording is not supported on this device.");
        return;
    }

    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
        });
        if (!groupState.voicePressHeld || groupState.currentGroupId !== groupId) {
            stream.getTracks().forEach(track => track.stop());
            return;
        }

        groupState.voiceStream = stream;
        groupState.voiceChunks = [];
        groupState.voiceGroupId = groupId;
        const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"]
            .find(type => MediaRecorder.isTypeSupported?.(type));
        const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
        groupState.voiceRecorder = recorder;
        $("groupVoiceBtn")?.classList.add("recording");
        notify("Recording voice note — release to send.", 5000);

        recorder.ondataavailable = event => {
            if (event.data?.size) groupState.voiceChunks.push(event.data);
        };
        recorder.onerror = event => {
            console.error("Group voice recorder error:", event.error || event);
            groupState.voicePressHeld = false;
            stopGroupVoiceStream();
            groupState.voiceRecorder = null;
            notify("Voice recording could not continue.");
        };
        recorder.onstop = async () => {
            const blob = new Blob(groupState.voiceChunks, { type: recorder.mimeType || "audio/webm" });
            const targetGroupId = groupState.voiceGroupId;
            groupState.voiceChunks = [];
            groupState.voiceRecorder = null;
            stopGroupVoiceStream();
            groupState.voiceGroupId = null;

            if (!blob.size || !targetGroupId || groupState.currentGroupId !== targetGroupId) return;
            const extension = blob.type.includes("mp4") ? "m4a" : "webm";
            const file = new File([blob], `group-voice-${Date.now()}.${extension}`, { type: blob.type });
            await sendGroupAttachment(file, "voice");
        };
        recorder.start(150);
    } catch (error) {
        console.error("Group voice recording error:", error);
        groupState.voicePressHeld = false;
        stopGroupVoiceStream();
        groupState.voiceRecorder = null;
        notify(error?.name === "NotAllowedError" ? "Microphone permission was not granted." : "Unable to start voice recording.");
    }
}

function stopGroupVoiceRecording() {
    groupState.voicePressHeld = false;
    const recorder = groupState.voiceRecorder;
    if (recorder && recorder.state !== "inactive") {
        recorder.stop();
    } else {
        stopGroupVoiceStream();
        groupState.voiceRecorder = null;
    }
}

function bindGroupVoiceButton() {
    const button = $("groupVoiceBtn");
    if (!button || button.dataset.voiceBound === "true") return;
    button.dataset.voiceBound = "true";

    const begin = event => {
        if (event.type === "keydown" && ![" ", "Enter"].includes(event.key)) return;
        if (event.type === "keydown" && event.repeat) return;
        if (groupState.voicePressHeld) return;
        event.preventDefault();
        groupState.voicePressHeld = true;
        if (event.type === "pointerdown") {
            try { button.setPointerCapture(event.pointerId); } catch {}
        }
        startGroupVoiceRecording();
    };
    const finish = event => {
        if (event.type === "keyup" && ![" ", "Enter"].includes(event.key)) return;
        if (!groupState.voicePressHeld) return;
        event.preventDefault();
        stopGroupVoiceRecording();
    };

    button.addEventListener("pointerdown", begin);
    button.addEventListener("pointerup", finish);
    button.addEventListener("pointercancel", finish);
    button.addEventListener("lostpointercapture", finish);
    button.addEventListener("keydown", begin);
    button.addEventListener("keyup", finish);
    button.addEventListener("contextmenu", event => event.preventDefault());
    button.title = "Press and hold to record a voice note";
}

/* ============================================================
   CHAT EVENTS
============================================================ */

function bindChatEvents() {
    $("backToGroupsBtn")?.addEventListener(
        "click",
        backToGroups
    );

    $("sendGroupMessageBtn")?.addEventListener(
        "click",
        sendGroupMessage
    );

    bindGroupVoiceButton();

    $("groupMessageInput")?.addEventListener(
        "keydown",
        event => {
            if (
                event.key === "Enter" &&
                !event.shiftKey
            ) {
                event.preventDefault();

                sendGroupMessage();
            }
        }
    );

    $("groupAttachmentBtn")?.addEventListener(
        "click",
        () => $("groupAttachmentInput")?.click()
    );

    $("groupAttachmentInput")?.addEventListener(
        "change",
        async event => {
            const file = event.target.files?.[0];

            if (file) {
                await sendGroupAttachment(file);
            }

            event.target.value = "";
        }
    );
}


/* ============================================================
   CALL EVENTS
============================================================ */

function bindCallEvents() {
    $("groupAudioCallBtn")?.addEventListener("click", () => startGroupCall("audio"));
    $("groupVideoCallBtn")?.addEventListener("click", () => startGroupCall("video"));

    // messages-livekit.js already binds its own end/mute/camera/speaker buttons.
    // Do not attach duplicate handlers to those controls here.
    $("leaveGroupCallBtn")?.addEventListener("click", endGroupCall);
    $("groupCallEndBtn")?.addEventListener("click", endGroupCall);

    installLiveKitViewObserver();
}


/* ============================================================
   ALL EVENT BINDINGS
============================================================ */

function bindAllEvents() {
    if (groupState.bound) return;

    groupState.bound = true;

    bindGroupSearch();
    bindGroupBackSwipe();
    bindGroupListEvents();
    bindCreateGroupEvents();
    bindGroupDetailsControls();
    bindChatEvents();
    bindCallEvents();
}


/* ============================================================
   ANDROID NOTIFICATION INLINE GROUP REPLY
============================================================ */

async function consumePendingGroupNotificationReply() {
    if (consumePendingGroupNotificationReply.busy || !groupState.user) return false;

    const bridge = window.Capacitor?.Plugins?.IqranixCallBridge;
    if (!bridge || typeof bridge.getPendingMessageReply !== "function") return false;

    consumePendingGroupNotificationReply.busy = true;

    try {
        if (typeof bridge.peekPendingMessageReply === "function") {
            const pending = await bridge.peekPendingMessageReply();
            if (pending?.pending && pending.conversationId) {
                const target = new URL("./messages.html", window.location.href);
                target.searchParams.set("iqranixNotificationReply", "1");
                target.searchParams.set("iqranixConversationId", pending.conversationId);
                window.location.replace(target.toString());
                return false;
            }
        }

        const reply = await bridge.getPendingMessageReply();
        if (!reply?.pending || !reply.groupId || !reply.text) return false;

        const groupId = String(reply.groupId);
        const snapshot = await getDoc(doc(db, "groups", groupId));
        if (!snapshot.exists()) throw new Error("This group is no longer available.");

        const group = { id: snapshot.id, ...snapshot.data() };
        if (!Array.isArray(group.memberIds) || !group.memberIds.includes(groupState.user.uid)) {
            throw new Error("You are no longer a member of this group.");
        }

        const existingIndex = groupState.groups.findIndex(item => item.id === groupId);
        if (existingIndex >= 0) groupState.groups[existingIndex] = group;
        else groupState.groups.unshift(group);

        await openGroupConversation(groupId);

        const input = $("groupMessageInput");
        if (!input) throw new Error("The group message composer is unavailable.");

        input.value = String(reply.text).trim().slice(0, 5000);
        const sent = await sendGroupMessage();

        if (!sent) {
            input.focus();
            notify("Your reply is ready in the composer. Tap Send when your connection is restored.");
        }

        const url = new URL(window.location.href);
        url.searchParams.delete("iqranixNotificationReply");
        url.searchParams.delete("iqranixGroupId");
        window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
        return !!sent;

    } catch (error) {
        console.error("[IQRANIX] Group notification reply:", error);
        notify(error?.message || "Unable to send the group notification reply.");
        return false;

    } finally {
        consumePendingGroupNotificationReply.busy = false;
    }
}

window.addEventListener("focus", consumePendingGroupNotificationReply);
document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") consumePendingGroupNotificationReply();
});


/* ============================================================
   INITIALIZE GROUPS
============================================================ */

async function initializeGroups(user) {
    groupState.user = user;

    bindAllEvents();

    show($("groupsLoading"));

    // Start the group listener immediately. Profile details and member-search
    // data are secondary and must not hold the conversation list behind them.
    listenToGroups();

    loadCurrentProfile().catch(error => {
        console.warn("Profile details will be refreshed when needed:", error);
    });

    loadUsers().catch(error => {
        console.warn("Member search data is not ready yet:", error);
    });
}


/* ============================================================
   AUTH STATE
============================================================ */

onAuthStateChanged(auth, async user => {
    if (!user) {
        groupState.user = null;

        if (groupState.groupUnsubscribe) {
            groupState.groupUnsubscribe();
            groupState.groupUnsubscribe = null;
        }

        if (groupState.messageUnsubscribe) {
            groupState.messageUnsubscribe();
            groupState.messageUnsubscribe = null;
        }

        clearGroupMediaCache();

        return;
    }

    if (
        groupState.initialized &&
        groupState.user?.uid === user.uid
    ) {
        return;
    }

    groupState.initialized = true;

    await initializeGroups(user);
    await consumePendingGroupNotificationReply();
});


/* ============================================================
   PAGE CLEANUP
============================================================ */

window.addEventListener("beforeunload", () => {
    groupState.voicePressHeld = false;
    groupState.voiceGroupId = null;
    groupState.voiceChunks = [];
    if (groupState.voiceRecorder && groupState.voiceRecorder.state !== "inactive") {
        try { groupState.voiceRecorder.stop(); } catch {}
    }
    stopGroupVoiceStream();
    groupState.groupUnsubscribe?.();
    groupState.messageUnsubscribe?.();

    clearGroupMediaCache();
});


/* ============================================================
   END
============================================================ */
