
/* ============================================================
   IQRANIX GROUPS — COMPLETE UPDATED JAVASCRIPT
   Firebase SDK: 12.17.1

   Features:
   - Group creation with photo and description
   - Group search and live group list
   - Group messaging
   - Image and video attachments through Cloudflare R2
   - Member search, adding and removal
   - Group details and admin controls
   - Custom IQRANIX confirmation, prompt and toast dialogs
   - Message long-press actions
   - Group-call service integration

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
const MAX_GROUP_PHOTO_SIZE = 8 * 1024 * 1024;

const MAX_MESSAGES = 150;
const MAX_MESSAGE_LENGTH = 2000;
const MAX_GROUP_DESCRIPTION = 300;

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

function getTimestamp(value) {
    if (!value) return 0;

    if (typeof value.toMillis === "function") {
        return value.toMillis();
    }

    const date = new Date(value);

    return Number.isNaN(date.getTime())
        ? 0
        : date.getTime();
}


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

    selectedAttachment: null,
    previewObjectURL: null,

    confirmResolver: null,
    promptResolver: null,

    toastTimer: null,

    bound: false,
    initialized: false
};


/* ============================================================
   CUSTOM TOAST NOTIFICATIONS
============================================================ */

function notify(message, duration = 3000, type = "success") {
    const toast = $("groupToast");
    const title = $("groupToastTitle");
    const content = $("groupToastMessage");
    const icon = $("groupToastIcon");

    if (!toast) {
        console.warn("IQRANIX notification:", message);
        return;
    }

    clearTimeout(groupState.toastTimer);

    setText(content, message);

    if (title) {
        title.textContent =
            type === "error" ? "Something went wrong" :
            type === "info" ? "IQRANIX" :
            "IQRANIX";
    }

    if (icon) {
        icon.textContent =
            type === "error" ? "!" :
            type === "info" ? "i" :
            "✓";
    }

    toast.dataset.type = type;

    show(toast);

    groupState.toastTimer = setTimeout(() => {
        hide(toast);
    }, duration);
}


/* ============================================================
   CUSTOM CONFIRMATION DIALOG
============================================================ */

function askConfirmation({
    title = "Are you sure?",
    message = "Please confirm this action.",
    confirmText = "Confirm",
    danger = false
} = {}) {
    const modal = $("groupConfirmModal");

    if (!modal) {
        return Promise.resolve(
            window.confirm(message)
        );
    }

    setText($("groupConfirmTitle"), title);
    setText($("groupConfirmMessage"), message);
    setText($("groupConfirmAcceptBtn"), confirmText);

    const accept = $("groupConfirmAcceptBtn");
    const icon = $("groupConfirmIcon");

    if (accept) {
        accept.classList.toggle("danger", danger);
    }

    if (icon) {
        icon.textContent = danger ? "!" : "?";
    }

    show(modal);

    return new Promise(resolve => {
        groupState.confirmResolver = resolve;
    });
}

function closeConfirmation(result = false) {
    hide($("groupConfirmModal"));

    const resolver = groupState.confirmResolver;

    groupState.confirmResolver = null;

    if (resolver) resolver(result);
}


/* ============================================================
   CUSTOM PROMPT DIALOG
============================================================ */

function askPrompt({
    title = "Edit group",
    message = "Enter the new value below.",
    value = "",
    placeholder = "",
    maxLength = 300,
    confirmText = "Save changes"
} = {}) {
    const modal = $("groupPromptModal");
    const input = $("groupPromptInput");

    if (!modal || !input) {
        return Promise.resolve(
            window.prompt(message, value)
        );
    }

    setText($("groupPromptTitle"), title);
    setText($("groupPromptMessage"), message);
    setText($("groupPromptConfirmBtn"), confirmText);

    input.value = value;
    input.placeholder = placeholder;
    input.maxLength = maxLength;

    show(modal);

    setTimeout(() => input.focus(), 80);

    return new Promise(resolve => {
        groupState.promptResolver = resolve;
    });
}

function closePrompt(result = null) {
    hide($("groupPromptModal"));

    const resolver = groupState.promptResolver;

    groupState.promptResolver = null;

    if (resolver) resolver(result);
}


/* ============================================================
   USER PROFILE
============================================================ */

async function loadCurrentProfile() {
    const user = groupState.user;

    if (!user) return null;

    try {
        const snap = await getDoc(doc(db, "users", user.uid));

        groupState.profile = snap.exists()
            ? snap.data()
            : {};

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
    return groupState.profile?.username || "";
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

    // Actual IMG elements must receive a src.
    if (container.tagName === "IMG") {
        container.onerror = null;
        container.src = imageURL || "group-default.jpg";
        container.alt = name || "Group photo";

        container.onerror = () => {
            container.onerror = null;
            container.src = "group-default.jpg";
        };

        return;
    }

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
   FIREBASE AUTH TOKEN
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

async function uploadGroupFile(file, groupId) {
    if (!file) {
        throw new Error("No file selected.");
    }

    const token = await getAuthToken();

    const formData = new FormData();

    formData.append("file", file);
    formData.append("conversationId", groupId);

    const response = await fetch(
        `${R2_WORKER_URL}/upload`,
        {
            method: "POST",
            headers: {
                Authorization: `Bearer ${token}`
            },
            body: formData
        }
    );

    let result = {};

    try {
        result = await response.json();
    } catch {
        throw new Error(
            "The media server returned an invalid response."
        );
    }

    if (!response.ok || !result.success || !result.key) {
        throw new Error(
            result.error ||
            result.message ||
            "Unable to upload this file."
        );
    }

    return result.key;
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

        const response = await fetch(
            `${R2_WORKER_URL}/download?${params.toString()}`,
            {
                method: "GET",
                headers: {
                    Authorization: `Bearer ${token}`
                }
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

    groupState.groupUnsubscribe?.();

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
                return getTimestamp(b.lastMessageAt) -
                    getTimestamp(a.lastMessageAt);
            });

            hide(loading);

            renderGroups();

            // Keep the open conversation's group data current.
            if (groupState.currentGroupId) {
                const updated = groupState.groups.find(
                    item => item.id === groupState.currentGroupId
                );

                if (updated) {
                    groupState.currentGroup = updated;

                    setText(
                        $("conversationMemberCount"),
                        `${(updated.memberIds || []).length} members`
                    );
                }
            }
        },
        error => {
            console.error("Group listener error:", error);

            hide(loading);

            if (list) list.replaceChildren();

            notify(
                "Unable to load your groups. Check your access permissions.",
                4000,
                "error"
            );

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
        const name = String(group.name || "").toLowerCase();
        const description = String(group.description || "").toLowerCase();

        return name.includes(search) ||
            description.includes(search);
    });

    if (!filtered.length) {
        renderGroupsEmptyState(search);
        return;
    }

    hide($("groupsEmptyState"));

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

        preview.textContent =
            group.lastMessage ||
            `${(group.memberIds || []).length} members`;

        bottom.appendChild(preview);

        content.append(top, bottom);
        card.append(avatar, content);

        list.appendChild(card);

        setAvatarContent(avatar, group.name);

        if (group.photoKey) {
            downloadGroupMedia(group.id, group.photoKey)
                .then(url => {
                    if (card.isConnected) {
                        setAvatarContent(avatar, group.name, url);
                    }
                })
                .catch(() => {});
        }
    });
}

function renderGroupsEmptyState(search = "") {
    const empty = $("groupsEmptyState");

    show(empty);

    if (search && groupState.groups.length) {
        setText($("groupsEmptyTitle"), "No matching groups");
        setText(
            $("groupsEmptyDescription"),
            "Try another group name or description."
        );

        hide($("emptyCreateGroupBtn"));

        return;
    }

    setText($("groupsEmptyTitle"), "No groups yet");

    setText(
        $("groupsEmptyDescription"),
        "Create a group and bring your community together."
    );

    show($("emptyCreateGroupBtn"));
}


/* ============================================================
   OPEN GROUP CONVERSATION
============================================================ */

async function openGroupConversation(groupId) {
    const group = groupState.groups.find(item => item.id === groupId);

    if (!group) {
        notify("This group could not be found.", 3000, "error");
        return;
    }

    if (!group.memberIds?.includes(groupState.user.uid)) {
        notify("You are no longer a member of this group.", 3000, "error");
        return;
    }

    groupState.currentGroup = group;
    groupState.currentGroupId = groupId;

    groupState.messageUnsubscribe?.();
    groupState.messageUnsubscribe = null;

    hide($("groupsView"));
    show($("groupChatView"));

    setText($("conversationGroupName"), group.name || "Group");

    setText(
        $("conversationMemberCount"),
        `${(group.memberIds || []).length} members`
    );

    setAvatarContent(
        $("conversationGroupImage"),
        group.name,
        ""
    );

    if (group.photoKey) {
        downloadGroupMedia(groupId, group.photoKey)
            .then(url => {
                if (groupState.currentGroupId === groupId) {
                    setAvatarContent(
                        $("conversationGroupImage"),
                        group.name,
                        url
                    );
                }
            })
            .catch(() => {});
    }

    listenToGroupMessages(groupId);
}


/* ============================================================
   BACK TO GROUP LIST
============================================================ */

function backToGroups() {
    groupState.messageUnsubscribe?.();
    groupState.messageUnsubscribe = null;

    groupState.currentGroup = null;
    groupState.currentGroupId = null;

    hide($("groupChatView"));
    show($("groupsView"));

    clearGroupMediaCache();
}


/* ============================================================
   GROUP MESSAGE LISTENER
   Loads the newest 150 messages, then displays them oldest-first.
============================================================ */

function listenToGroupMessages(groupId) {
    const container = $("groupMessages");

    if (!container) return;

    show($("groupMessagesLoading"));

    container.replaceChildren();

    const messagesQuery = query(
        collection(db, "groups", groupId, "messages"),
        orderBy("createdAt", "desc"),
        limit(MAX_MESSAGES)
    );

    groupState.messageUnsubscribe = onSnapshot(
        messagesQuery,
        snapshot => {
            if (groupState.currentGroupId !== groupId) return;

            hide($("groupMessagesLoading"));

            container.replaceChildren();

            const messages = [...snapshot.docs].reverse();

            messages.forEach(messageDoc => {
                renderGroupMessage({
                    id: messageDoc.id,
                    ...messageDoc.data()
                });
            });

            container.scrollTop = container.scrollHeight;
        },
        error => {
            console.error("Group messages error:", error);

            hide($("groupMessagesLoading"));

            notify(
                "Unable to load group messages.",
                3500,
                "error"
            );
        }
    );
}


/* ============================================================
   RENDER GROUP MESSAGE
============================================================ */

function renderGroupMessage(message) {
    const container = $("groupMessages");

    if (!container) return;

    const ownMessage =
        message.senderId === groupState.user?.uid;

    const wrapper = document.createElement("div");

    wrapper.className = ownMessage
        ? "group-message own-message sent"
        : "group-message received";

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
            (message.type === "image" || message.type === "video") &&
            message.mediaKey
        ) {
            renderMessageMedia(bubble, message);
        }
    }

    const meta = document.createElement("div");
    meta.className = "group-message-meta group-message-footer";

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

async function renderMessageMedia(bubble, message) {
    const loading = document.createElement("div");

    loading.className = "group-message-media-loading";
    loading.textContent = "Loading media…";

    bubble.appendChild(loading);

    try {
        const groupId = groupState.currentGroupId;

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

            const meta = bubble.querySelector(".group-message-meta");

            bubble.insertBefore(image, meta || null);

        } else {
            const video = document.createElement("video");

            video.className = "group-message-video";
            video.src = url;
            video.controls = true;
            video.playsInline = true;
            video.preload = "metadata";

            const meta = bubble.querySelector(".group-message-meta");

            bubble.insertBefore(video, meta || null);
        }

    } catch (error) {
        console.error("Media rendering error:", error);

        loading.textContent = "Unable to load media.";
    }
}


/* ============================================================
   UPDATE GROUP LAST MESSAGE
   Keeps the group preview short and within the rules' limit.
============================================================ */

async function updateGroupLastMessage(groupId, preview) {
    await updateDoc(
        doc(db, "groups", groupId),
        {
            lastMessage: String(preview || "").slice(0, 120),
            lastMessageAt: serverTimestamp(),
            lastSenderId: groupState.user.uid,
            updatedAt: serverTimestamp()
        }
    );
}


/* ============================================================
   SEND GROUP TEXT MESSAGE
============================================================ */

async function sendGroupMessage() {
    const input = $("groupMessageInput");

    if (!input || !groupState.currentGroup) return;

    const text = input.value.trim();

    if (!text) return;

    if (text.length > MAX_MESSAGE_LENGTH) {
        notify(
            `Messages cannot exceed ${MAX_MESSAGE_LENGTH} characters.`,
            3000,
            "error"
        );
        return;
    }

    if (!isGroupMember()) {
        notify("You are not a member of this group.", 3000, "error");
        return;
    }

    const groupId = groupState.currentGroupId;
    const sendButton = $("sendGroupMessageBtn");

    if (sendButton) sendButton.disabled = true;

    input.value = "";

    try {
        await addDoc(
            collection(db, "groups", groupId, "messages"),
            {
                senderId: groupState.user.uid,
                senderName: getCurrentUserName(),
                senderUsername: getCurrentUsername(),
                senderPhoto: getCurrentPhoto(),

                type: "text",
                text,

                createdAt: serverTimestamp()
            }
        );

        await updateGroupLastMessage(groupId, text);

    } catch (error) {
        console.error("Send group message error:", error);

        input.value = text;

        notify(
            error.message || "Unable to send your message.",
            3500,
            "error"
        );

    } finally {
        if (sendButton) sendButton.disabled = false;
        input.focus();
    }
}


/* ============================================================
   ATTACHMENT PREVIEW
============================================================ */

function clearAttachmentPreview() {
    const preview = $("groupAttachmentPreview");
    const content = $("groupAttachmentPreviewContent");

    if (groupState.previewObjectURL) {
        URL.revokeObjectURL(groupState.previewObjectURL);
        groupState.previewObjectURL = null;
    }

    groupState.selectedAttachment = null;

    if (content) content.replaceChildren();

    hide(preview);

    const input = $("groupAttachmentInput");

    if (input) input.value = "";
}

function showAttachmentPreview(file) {
    const preview = $("groupAttachmentPreview");
    const content = $("groupAttachmentPreviewContent");

    if (!preview || !content || !file) return;

    clearAttachmentPreview();

    groupState.selectedAttachment = file;

    const url = URL.createObjectURL(file);

    groupState.previewObjectURL = url;

    const info = document.createElement("div");
    info.className = "group-attachment-preview-info";

    if (file.type.startsWith("image/")) {
        const image = document.createElement("img");

        image.src = url;
        image.alt = "Selected image";
        image.className = "group-attachment-preview-image";

        content.appendChild(image);

    } else {
        const video = document.createElement("video");

        video.src = url;
        video.controls = true;
        video.playsInline = true;
        video.className = "group-attachment-preview-video";

        content.appendChild(video);
    }

    const name = document.createElement("strong");
    name.textContent = file.name;

    const size = document.createElement("small");
    size.textContent = formatFileSize(file.size);

    info.append(name, size);
    content.appendChild(info);

    show(preview);
}


/* ============================================================
   SEND GROUP ATTACHMENT
============================================================ */

async function sendGroupAttachment(file) {
    if (!file || !groupState.currentGroup) return;

    if (!isGroupMember()) {
        notify("You are not a member of this group.", 3000, "error");
        return;
    }

    if (file.size > MAX_ATTACHMENT_SIZE) {
        notify("This file is larger than the 50 MB limit.", 3000, "error");
        clearAttachmentPreview();
        return;
    }

    const isImage = file.type.startsWith("image/");
    const isVideo = file.type.startsWith("video/");

    if (!isImage && !isVideo) {
        notify("Please select an image or video.", 3000, "error");
        clearAttachmentPreview();
        return;
    }

    const groupId = groupState.currentGroupId;

    try {
        notify("Uploading media…", 5000, "info");

        const mediaKey = await uploadGroupFile(file, groupId);

        const type = isImage ? "image" : "video";

        await addDoc(
            collection(db, "groups", groupId, "messages"),
            {
                senderId: groupState.user.uid,
                senderName: getCurrentUserName(),
                senderUsername: getCurrentUsername(),
                senderPhoto: getCurrentPhoto(),

                type,
                text: "",

                mediaKey,
                fileName: file.name,
                fileSize: file.size,
                mimeType: file.type,

                createdAt: serverTimestamp()
            }
        );

        await updateGroupLastMessage(
            groupId,
            isImage ? "Photo" : "Video"
        );

        notify("Media sent.");

    } catch (error) {
        console.error("Attachment upload error:", error);

        notify(
            error.message || "Unable to send this attachment.",
            3500,
            "error"
        );

    } finally {
        clearAttachmentPreview();
    }
}


/* ============================================================
   LOAD USERS FOR MEMBER SEARCH
============================================================ */

async function loadUsers() {
    try {
        const snapshot = await getDocs(
            query(
                collection(db, "users"),
                limit(100)
            )
        );

        groupState.users = snapshot.docs
            .map(item => ({
                uid: item.id,
                ...item.data()
            }))
            .filter(user => user.uid !== groupState.user.uid);

    } catch (error) {
        console.error("Users loading error:", error);

        notify("Unable to load members.", 3500, "error");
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

        return username.includes(term) ||
            name.includes(term);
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
        const hint = document.createElement("div");

        hint.className = "member-search-empty";
        hint.textContent = "No matching members found.";

        container.appendChild(hint);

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

        if (selected) row.classList.add("selected");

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

    if (groupState.selectedMembers.length) {
        show($("selectedMembersSection"));
    } else {
        hide($("selectedMembersSection"));
    }
}


/* ============================================================
   CREATE GROUP MODAL
============================================================ */

function resetCreateGroupModal() {
    groupState.selectedMembers = [];

    const name = $("newGroupName");
    const description = $("newGroupDescription");
    const search = $("groupMemberSearch");

    if (name && !groupState.addingMembersMode) {
        name.value = "";
    }

    if (description && !groupState.addingMembersMode) {
        description.value = "";
    }

    if (search) search.value = "";

    const photoInput = $("groupPhotoInput");

    if (photoInput) photoInput.value = "";

    const preview = $("groupPhotoPreview");

    if (preview) {
        preview.src = "group-default.jpg";
    }

    renderSelectedMembers();
    renderMemberSearchResults([]);

    updateCreateGroupButton();
}

function openCreateGroupModal() {
    groupState.addingMembersMode = false;

    resetCreateGroupModal();

    setText($("createGroupTitle"), "Create a group");

    const name = $("newGroupName");

    if (name) {
        name.readOnly = false;
        name.placeholder = "Enter group name";
    }

    const description = $("newGroupDescription");

    if (description) {
        description.readOnly = false;
    }

    setText($("confirmCreateGroupBtn"), "Create group");

    show($("createGroupModal"));
}

function closeCreateGroupModal() {
    hide($("createGroupModal"));

    groupState.addingMembersMode = false;

    const name = $("newGroupName");

    if (name) name.readOnly = false;

    const description = $("newGroupDescription");

    if (description) description.readOnly = false;

    resetCreateGroupModal();
}


/* ============================================================
   CREATE GROUP BUTTON STATE
============================================================ */

function updateCreateGroupButton() {
    const button = $("confirmCreateGroupBtn");

    if (!button) return;

    if (groupState.addingMembersMode) {
        button.disabled =
            groupState.selectedMembers.length === 0;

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

    const description =
        $("newGroupDescription")?.value.trim() || "";

    if (!name) {
        notify("Enter a group name.");
        return;
    }

    if (description.length > MAX_GROUP_DESCRIPTION) {
        notify("The group description is too long.");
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

        let photoKey = "";

        const photoFile = $("groupPhotoInput")?.files?.[0];

        if (photoFile) {
            photoKey = await uploadGroupFile(
                photoFile,
                groupRef.id
            );
        }

        const groupData = {
            name,
            description,
            photoKey,

            createdBy: groupState.user.uid,

            adminIds: [groupState.user.uid],
            memberIds,

            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),

            lastMessage: "Group created",
            lastMessageAt: serverTimestamp(),
            lastSenderId: groupState.user.uid
        };

        await setDoc(groupRef, groupData);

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

        notify("Group created successfully.");

    } catch (error) {
        console.error("Create group error:", error);

        notify(
            error.message || "Unable to create group.",
            3500,
            "error"
        );

    } finally {
        if (button) {
            button.disabled = false;

            button.textContent = groupState.addingMembersMode
                ? "Add members"
                : "Create group";
        }

        updateCreateGroupButton();
    }
}


/* ============================================================
   GROUP PHOTO PREVIEW
============================================================ */

function previewGroupPhoto(file) {
    const preview = $("groupPhotoPreview");

    if (!preview || !file) return;

    if (!file.type.startsWith("image/")) {
        notify("Please choose an image.", 3000, "error");
        return;
    }

    if (file.size > MAX_GROUP_PHOTO_SIZE) {
        notify("Group photos must be 8 MB or smaller.", 3000, "error");
        return;
    }

    if (groupState.previewObjectURL) {
        URL.revokeObjectURL(groupState.previewObjectURL);
    }

    groupState.previewObjectURL = URL.createObjectURL(file);

    preview.src = groupState.previewObjectURL;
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

    setText(
        $("detailsGroupDescription"),
        group.description || "No group description has been added yet."
    );

    const image = $("detailsGroupImage");

    setAvatarContent(image, group.name);

    if (group.photoKey && image) {
        downloadGroupMedia(group.id, group.photoKey)
            .then(url => {
                if (groupState.currentGroupId === group.id) {
                    setAvatarContent(image, group.name, url);
                }
            })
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
                const snap = await getDoc(doc(db, "users", uid));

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

    if (groupState.currentGroupId !== group.id) return;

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
        notify("Only group admins can add members.", 3000, "error");
        return;
    }

    groupState.addingMembersMode = true;

    resetCreateGroupModal();

    const name = $("newGroupName");

    if (name) {
        name.value = groupState.currentGroup.name || "";
        name.readOnly = true;
    }

    const description = $("newGroupDescription");

    if (description) {
        description.value = "";
        description.readOnly = true;
    }

    setText($("createGroupTitle"), "Add members");
    setText($("confirmCreateGroupBtn"), "Add members");

    show($("createGroupModal"));

    updateCreateGroupButton();
}


/* ============================================================
   SAVE ADDED MEMBERS
============================================================ */

async function saveAddedMembers() {
    const group = groupState.currentGroup;

    if (!group || !isGroupAdmin()) {
        notify("You do not have permission to add members.", 3000, "error");
        return;
    }

    const currentIds = group.memberIds || [];

    const newMembers = groupState.selectedMembers
        .map(user => user.uid)
        .filter(uid => !currentIds.includes(uid));

    if (!newMembers.length) {
        notify("Select at least one new member.");
        return;
    }

    if (currentIds.length + newMembers.length > MAX_GROUP_MEMBERS) {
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
            ...currentIds,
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

        notify(
            error.message || "Unable to add members.",
            3500,
            "error"
        );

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
        notify("Only group admins can remove members.", 3000, "error");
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

    const confirmed = await askConfirmation({
        title: "Remove member?",
        message: "This person will no longer be able to access this group.",
        confirmText: "Remove member",
        danger: true
    });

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

        notify(
            error.message || "Unable to remove this member.",
            3500,
            "error"
        );
    }
}


/* ============================================================
   EDIT GROUP NAME
============================================================ */

async function editGroupName() {
    const group = groupState.currentGroup;

    if (!group || !isGroupAdmin()) return;

    const newName = await askPrompt({
        title: "Edit group name",
        message: "Enter the new group name.",
        value: group.name || "",
        placeholder: "Group name",
        maxLength: 60,
        confirmText: "Save name"
    });

    if (newName === null) return;

    const trimmed = newName.trim();

    if (!trimmed) {
        notify("Group name cannot be empty.", 3000, "error");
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

        notify(
            error.message || "Unable to update group name.",
            3500,
            "error"
        );
    }
}


/* ============================================================
   EDIT GROUP DESCRIPTION
============================================================ */

async function editGroupDescription() {
    const group = groupState.currentGroup;

    if (!group || !isGroupAdmin()) return;

    const description = await askPrompt({
        title: "Group description",
        message: "Write a short description about this group.",
        value: group.description || "",
        placeholder: "What is this group about?",
        maxLength: MAX_GROUP_DESCRIPTION,
        confirmText: "Save description"
    });

    if (description === null) return;

    const trimmed = description.trim();

    try {
        await updateDoc(
            doc(db, "groups", group.id),
            {
                description: trimmed,
                updatedAt: serverTimestamp()
            }
        );

        group.description = trimmed;

        setText(
            $("detailsGroupDescription"),
            trimmed || "No group description has been added yet."
        );

        notify("Group description updated.");

    } catch (error) {
        console.error("Edit group description error:", error);

        notify(
            error.message || "Unable to update group description.",
            3500,
            "error"
        );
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

        if (!file.type.startsWith("image/")) {
            notify("Please choose an image.", 3000, "error");
            return;
        }

        if (file.size > MAX_GROUP_PHOTO_SIZE) {
            notify("Group photos must be 8 MB or smaller.", 3000, "error");
            return;
        }

        try {
            notify("Updating group photo…", 5000, "info");

            const photoKey = await uploadGroupFile(file, group.id);

            await updateDoc(
                doc(db, "groups", group.id),
                {
                    photoKey,
                    updatedAt: serverTimestamp()
                }
            );

            group.photoKey = photoKey;

            clearGroupMediaCache();

            notify("Group photo updated.");

            await openGroupDetails();

            setAvatarContent(
                $("conversationGroupImage"),
                group.name
            );

            setAvatarContent(
                $("detailsGroupImage"),
                group.name
            );

            const url = await downloadGroupMedia(
                group.id,
                photoKey
            );

            setAvatarContent(
                $("conversationGroupImage"),
                group.name,
                url
            );

            setAvatarContent(
                $("detailsGroupImage"),
                group.name,
                url
            );

        } catch (error) {
            console.error("Group photo update error:", error);

            notify(
                error.message || "Unable to update group photo.",
                3500,
                "error"
            );
        }
    });

    input.click();
}


/* ============================================================
   RECALL OWN MESSAGE
   Firestore rules must permit this update before it can work.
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
            notify("You can only recall your own messages.", 3000, "error");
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

        notify(
            "Unable to recall this message. Check the message update rules.",
            4000,
            "error"
        );
    }
}


/* ============================================================
   DELETE ALL GROUP MESSAGES
   Firestore rules must permit message deletion for this action.
============================================================ */

async function deleteAllGroupMessages() {
    const group = groupState.currentGroup;

    if (!group || !isGroupAdmin()) {
        notify("Only group admins can clear group messages.", 3000, "error");
        return;
    }

    const confirmed = await askConfirmation({
        title: "Clear group messages?",
        message: "This will permanently delete the messages in this group.",
        confirmText: "Delete messages",
        danger: true
    });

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

        notify(
            "Unable to clear messages. Check the Firestore delete rules.",
            4000,
            "error"
        );
    }
}


/* ============================================================
   MESSAGE LONG PRESS
============================================================ */

function bindMessageLongPress(element, message) {
    let pressTimer = null;

    const start = () => {
        clearTimeout(pressTimer);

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
    const overlay = $("groupMessageActionOverlay");
    const recallButton = $("recallGroupMessageBtn");

    if (!overlay || !recallButton) return;

    groupState.activeMessageId = message.id;

    show(recallButton);
    show(overlay);
}

function closeMessageActions() {
    hide($("groupMessageActionOverlay"));
    groupState.activeMessageId = null;
}


/* ============================================================
   GROUP CALLS
============================================================ */

async function startGroupCall(type) {
    const group = groupState.currentGroup;

    if (!group) {
        notify("Open a group first.");
        return;
    }

    if (!isGroupMember()) {
        notify("You are not a member of this group.", 3000, "error");
        return;
    }

    if (groupState.activeCall) {
        notify("A group call is already active.");
        return;
    }

    const callService = window.IQRANIXCalls;

    if (
        !callService ||
        typeof callService.startGroupCall !== "function"
    ) {
        notify("The group calling service is not available.", 3500, "error");
        return;
    }

    const participantIds = (group.memberIds || [])
        .filter(uid => uid !== groupState.user.uid);

    if (
        participantIds.length + 1 >
        MAX_GROUP_CALL_PARTICIPANTS
    ) {
        notify("Group calls support a maximum of 10 participants.");
        return;
    }

    const callView = $("groupCallView");

    if (!callView) {
        notify("The group call screen is missing from the HTML.", 3500, "error");
        return;
    }

    setText($("groupCallName"), group.name || "Group call");
    setText($("groupCallStatus"), "Connecting…");

    const participants = $("groupCallParticipants");

    if (participants) {
        participants.replaceChildren();

        const current = document.createElement("div");

        current.className = "group-call-participant";
        current.textContent = "You";

        participants.appendChild(current);
    }

    hide($("groupChatView"));
    show(callView);

    groupState.activeCall = true;

    try {
        await callService.startGroupCall({
            participantIds,
            type,
            groupId: group.id
        });

        setText($("groupCallStatus"), "Call started");

    } catch (error) {
        console.error("Group call error:", error);

        groupState.activeCall = false;

        hide(callView);
        show($("groupChatView"));

        notify(
            error?.message || "Unable to start the group call.",
            3500,
            "error"
        );
    }
}


/* ============================================================
   END GROUP CALL
============================================================ */

async function endGroupCall() {
    try {
        const callService = window.IQRANIXCalls;

        if (
            callService &&
            typeof callService.endCall === "function"
        ) {
            await callService.endCall();
        }

    } catch (error) {
        console.error("End group call error:", error);

    } finally {
        groupState.activeCall = false;

        hide($("groupCallView"));
        show($("groupChatView"));

        setText($("groupCallStatus"), "");
    }
}

function groupCallControlNotice() {
    notify(
        "This control must be connected to the calling service.",
        3500,
        "info"
    );
}


/* ============================================================
   SEARCH GROUP LIST
============================================================ */

function bindGroupSearch() {
    $("groupSearchInput")?.addEventListener(
        "input",
        event => {
            const clearButton = $("clearGroupSearch");

            if (clearButton) {
                clearButton.hidden = !event.target.value;
            }

            renderGroups();
        }
    );

    $("clearGroupSearch")?.addEventListener("click", () => {
        const input = $("groupSearchInput");

        if (input) {
            input.value = "";

            hide($("clearGroupSearch"));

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

    $("editGroupDescriptionBtn")?.addEventListener(
        "click",
        editGroupDescription
    );

    $("editGroupPhotoBtn")?.addEventListener(
        "click",
        editGroupPhoto
    );

    $("deleteAllGroupMessagesBtn")?.addEventListener(
        "click",
        deleteAllGroupMessages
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

            if (!file) return;

            showAttachmentPreview(file);

            await sendGroupAttachment(file);
        }
    );

    $("removeGroupAttachmentBtn")?.addEventListener(
        "click",
        clearAttachmentPreview
    );

    $("groupVoiceBtn")?.addEventListener(
        "click",
        () => {
            notify(
                "Voice messages are not connected yet.",
                3500,
                "info"
            );
        }
    );
}


/* ============================================================
   MESSAGE ACTION EVENTS
============================================================ */

function bindMessageActionEvents() {
    $("groupMessageActionOverlay")?.addEventListener(
        "click",
        event => {
            if (event.target === $("groupMessageActionOverlay")) {
                closeMessageActions();
            }
        }
    );

    $("recallGroupMessageBtn")?.addEventListener(
        "click",
        async () => {
            const messageId = groupState.activeMessageId;

            closeMessageActions();

            if (!messageId) return;

            const confirmed = await askConfirmation({
                title: "Recall this message?",
                message: "This message will be removed from the conversation.",
                confirmText: "Recall message",
                danger: true
            });

            if (confirmed) {
                await recallOwnMessage(messageId);
            }
        }
    );
}


/* ============================================================
   CUSTOM DIALOG EVENTS
============================================================ */

function bindDialogEvents() {
    $("groupConfirmCancelBtn")?.addEventListener(
        "click",
        () => closeConfirmation(false)
    );

    $("groupConfirmAcceptBtn")?.addEventListener(
        "click",
        () => closeConfirmation(true)
    );

    $("groupConfirmModal")?.addEventListener(
        "click",
        event => {
            if (event.target === $("groupConfirmModal")) {
                closeConfirmation(false);
            }
        }
    );

    $("groupPromptCancelBtn")?.addEventListener(
        "click",
        () => closePrompt(null)
    );

    $("groupPromptConfirmBtn")?.addEventListener(
        "click",
        () => {
            const value = $("groupPromptInput")?.value ?? "";

            closePrompt(value);
        }
    );

    $("groupPromptInput")?.addEventListener(
        "keydown",
        event => {
            if (event.key === "Enter") {
                event.preventDefault();

                const value = $("groupPromptInput")?.value ?? "";

                closePrompt(value);
            }

            if (event.key === "Escape") {
                closePrompt(null);
            }
        }
    );

    $("groupPromptModal")?.addEventListener(
        "click",
        event => {
            if (event.target === $("groupPromptModal")) {
                closePrompt(null);
            }
        }
    );
}


/* ============================================================
   CALL EVENTS
============================================================ */

function bindCallEvents() {
    $("groupAudioCallBtn")?.addEventListener(
        "click",
        () => startGroupCall("audio")
    );

    $("groupVideoCallBtn")?.addEventListener(
        "click",
        () => startGroupCall("video")
    );

    $("leaveGroupCallBtn")?.addEventListener(
        "click",
        endGroupCall
    );

    $("groupCallEndBtn")?.addEventListener(
        "click",
        endGroupCall
    );

    $("groupCallMuteBtn")?.addEventListener(
        "click",
        groupCallControlNotice
    );

    $("groupCallSpeakerBtn")?.addEventListener(
        "click",
        groupCallControlNotice
    );

    $("groupCallCameraBtn")?.addEventListener(
        "click",
        groupCallControlNotice
    );
}


/* ============================================================
   ALL EVENT BINDINGS
============================================================ */

function bindAllEvents() {
    if (groupState.bound) return;

    groupState.bound = true;

    bindGroupSearch();
    bindGroupListEvents();
    bindCreateGroupEvents();
    bindGroupDetailsControls();
    bindChatEvents();
    bindMessageActionEvents();
    bindDialogEvents();
    bindCallEvents();
}


/* ============================================================
   INITIALIZE GROUPS
============================================================ */

async function initializeGroups(user) {
    groupState.user = user;

    bindAllEvents();

    show($("groupsLoading"));

    try {
        await loadCurrentProfile();

        await loadUsers();

        listenToGroups();

    } catch (error) {
        console.error("Group initialization error:", error);

        hide($("groupsLoading"));

        notify(
            "Unable to initialize groups.",
            3500,
            "error"
        );
    }
}


/* ============================================================
   AUTH STATE
============================================================ */

onAuthStateChanged(auth, async user => {
    if (!user) {
        groupState.user = null;
        groupState.profile = null;
        groupState.initialized = false;

        groupState.groupUnsubscribe?.();
        groupState.messageUnsubscribe?.();

        groupState.groupUnsubscribe = null;
        groupState.messageUnsubscribe = null;

        groupState.groups = [];
        groupState.currentGroup = null;
        groupState.currentGroupId = null;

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
});


/* ============================================================
   PAGE CLEANUP
============================================================ */

window.addEventListener("beforeunload", () => {
    groupState.groupUnsubscribe?.();
    groupState.messageUnsubscribe?.();

    clearGroupMediaCache();

    if (groupState.previewObjectURL) {
        URL.revokeObjectURL(groupState.previewObjectURL);
    }
});


/* ============================================================
   END — IQRANIX GROUPS
============================================================ */
