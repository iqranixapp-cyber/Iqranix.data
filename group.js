
/* ============================================================
   IQRANIX GROUPS — COMPLETE JAVASCRIPT
   Firebase SDK: 12.17.1
   Media: Cloudflare R2

   FEATURES
   - Real-time group list and messages
   - Group search
   - Create groups and upload group photos
   - Search, select and add members
   - Group details and admin controls
   - Edit group name and photo
   - Remove group members
   - Image/video messages through R2
   - Long-press message action menu
   - Recall your own messages for everyone
   - Admin-only delete-all-messages action
   - In-app confirmation dialogs
   - Group audio/video call entry points

   FIRESTORE
   groups/{groupId}
   groups/{groupId}/messages/{messageId}

   IMPORTANT
   Firestore rules must independently enforce message
   ownership and group-admin permissions.
============================================================ */


/* ============================================================
   IMPORTS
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
    writeBatch,
    query,
    where,
    orderBy,
    limit,
    onSnapshot,
    serverTimestamp,
    arrayUnion,
    arrayRemove
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


/* ============================================================
   CONFIGURATION
============================================================ */

const R2_WORKER_URL =
    "https://iqranix-messages-media.athmanbilal16.workers.dev";

const GROUPS_COLLECTION = "groups";
const USERS_COLLECTION = "users";

const MAX_GROUP_MEMBERS = 100;
const MAX_GROUP_CALL_PARTICIPANTS = 10;

const MAX_ATTACHMENT_SIZE = 50 * 1024 * 1024;
const MAX_GROUP_PHOTO_SIZE = 8 * 1024 * 1024;

const LONG_PRESS_DURATION = 550;


/* ============================================================
   ELEMENT HELPER
============================================================ */

const $ = id => document.getElementById(id);


/* ============================================================
   STATE
============================================================ */

const groupState = {
    user: null,
    profile: null,

    groups: [],
    activeGroup: null,

    groupUnsubscribe: null,
    messageUnsubscribe: null,

    selectedMembers: new Map(),

    groupSearch: "",

    sending: false,
    creating: false,
    loadingMembers: false,

    addingMembersMode: false,

    currentMessageCount: 0,

    initialized: false,
    bound: false,

    searchTimer: null,
    memberSearchRequestId: 0,

    mediaCache: new Map(),
    mediaLoaders: new Map(),

    messageActionMenu: null,
    messageLongPressTimer: null,
    longPressTriggered: false
};


/* ============================================================
   GENERAL HELPERS
============================================================ */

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

function getName(profile = {}) {
    return profile.displayName ||
        profile.name ||
        profile.username ||
        "IQRANIX Member";
}

function getUsername(profile = {}) {
    return profile.username || "";
}

function getPhoto(profile = {}) {
    return profile.photoURL ||
        profile.photoUrl ||
        profile.avatar ||
        "";
}

function getInitials(name = "") {
    return String(name)
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map(part => part[0]?.toUpperCase() || "")
        .join("") || "?";
}

function notify(message) {
    let container = $("toastContainer");

    if (!container) {
        container = document.createElement("div");
        container.id = "toastContainer";
        container.className = "toast-container";

        document.body.appendChild(container);
    }

    const toast = document.createElement("div");

    toast.className = "toast";
    toast.textContent = message;

    container.appendChild(toast);

    setTimeout(() => toast.remove(), 3500);
}

function formatTime(timestamp) {
    if (!timestamp) return "";

    const date = timestamp.toDate
        ? timestamp.toDate()
        : new Date(timestamp);

    if (Number.isNaN(date.getTime())) return "";

    return date.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit"
    });
}

function getGroupMemberIds(group) {
    return Array.isArray(group?.memberIds)
        ? group.memberIds
        : [];
}

function isGroupAdmin(group = groupState.activeGroup) {
    if (!group || !groupState.user) return false;

    return Array.isArray(group.adminIds) &&
        group.adminIds.includes(groupState.user.uid);
}

function isGroupMember(group = groupState.activeGroup) {
    if (!group || !groupState.user) return false;

    return getGroupMemberIds(group).includes(
        groupState.user.uid
    );
}

function getGroupDocument(groupId) {
    return doc(db, GROUPS_COLLECTION, groupId);
}

function getGroupMessages(groupId) {
    return collection(
        db,
        GROUPS_COLLECTION,
        groupId,
        "messages"
    );
}

function getMessageDocument(groupId, messageId) {
    return doc(
        db,
        GROUPS_COLLECTION,
        groupId,
        "messages",
        messageId
    );
}

function getUserDocument(uid) {
    return doc(db, USERS_COLLECTION, uid);
}


/* ============================================================
   IN-APP CONFIRMATION DIALOG
============================================================ */

function closeActionDialog() {
    document.getElementById("iqranixActionDialog")?.remove();
}

function showActionDialog({
    title = "Confirm action",
    message = "",
    confirmText = "Continue",
    cancelText = "Cancel",
    danger = false,
    inputValue = null
} = {}) {
    closeActionDialog();

    return new Promise(resolve => {
        const overlay = document.createElement("div");

        overlay.id = "iqranixActionDialog";
        overlay.className = "group-action-dialog";

        overlay.style.cssText = `
            position:fixed;
            inset:0;
            z-index:100000;
            display:flex;
            align-items:center;
            justify-content:center;
            padding:22px;
            background:rgba(3,12,27,.68);
            backdrop-filter:blur(7px);
        `;

        const panel = document.createElement("div");

        panel.className = "group-action-dialog-panel";

        panel.style.cssText = `
            width:100%;
            max-width:390px;
            padding:24px;
            border-radius:22px;
            background:#fff;
            color:#172338;
            box-shadow:0 20px 70px rgba(0,0,0,.25);
        `;

        const heading = document.createElement("h3");
        heading.textContent = title;

        heading.style.cssText = `
            margin:0 0 10px;
            font-size:19px;
            font-weight:700;
            color:#102344;
        `;

        const description = document.createElement("p");
        description.textContent = message;

        description.style.cssText = `
            margin:0 0 18px;
            color:#667085;
            font-size:14px;
            line-height:1.6;
        `;

        panel.append(heading, description);

        let input = null;

        if (inputValue !== null) {
            input = document.createElement("input");

            input.type = "text";
            input.value = inputValue;
            input.maxLength = 60;

            input.style.cssText = `
                width:100%;
                box-sizing:border-box;
                padding:13px;
                border:1px solid #dce2ea;
                border-radius:12px;
                outline:none;
                font:inherit;
                margin-bottom:18px;
            `;

            panel.appendChild(input);
        }

        const actions = document.createElement("div");

        actions.style.cssText = `
            display:flex;
            gap:10px;
            justify-content:flex-end;
        `;

        const cancel = document.createElement("button");

        cancel.type = "button";
        cancel.textContent = cancelText;

        cancel.style.cssText = `
            border:1px solid #e1e5eb;
            background:#fff;
            color:#344054;
            padding:11px 16px;
            border-radius:11px;
            font-weight:600;
        `;

        const confirm = document.createElement("button");

        confirm.type = "button";
        confirm.textContent = confirmText;

        confirm.style.cssText = `
            border:0;
            background:${danger ? "#c93645" : "#102c50"};
            color:#fff;
            padding:11px 17px;
            border-radius:11px;
            font-weight:700;
        `;

        actions.append(cancel, confirm);
        panel.appendChild(actions);
        overlay.appendChild(panel);
        document.body.appendChild(overlay);

        let completed = false;

        function finish(result) {
            if (completed) return;

            completed = true;
            overlay.remove();
            resolve(result);
        }

        cancel.addEventListener("click", () => finish(null));

        confirm.addEventListener("click", () => {
            if (input) {
                finish(input.value.trim());
            } else {
                finish(true);
            }
        });

        overlay.addEventListener("click", event => {
            if (event.target === overlay) finish(null);
        });

        overlay.addEventListener("keydown", event => {
            if (event.key === "Escape") finish(null);

            if (
                event.key === "Enter" &&
                event.target === input
            ) {
                finish(input.value.trim());
            }
        });

        if (input) {
            input.focus();
            input.select();
        } else {
            confirm.focus();
        }
    });
}


/* ============================================================
   AVATAR HELPER
============================================================ */

function makeInitialsImage(name = "") {
    const initials = getInitials(name);

    const svg = `
        <svg xmlns="http://www.w3.org/2000/svg"
             width="120"
             height="120"
             viewBox="0 0 120 120">
            <rect width="120"
                  height="120"
                  rx="60"
                  fill="#102344"/>
            <text x="60"
                  y="63"
                  text-anchor="middle"
                  dominant-baseline="middle"
                  font-family="Arial,sans-serif"
                  font-size="38"
                  font-weight="600"
                  fill="#E5C98A">${initials}</text>
        </svg>
    `;

    return "data:image/svg+xml;charset=UTF-8," +
        encodeURIComponent(svg);
}

function setAvatarContent(element, name = "", imageUrl = "") {
    if (!element) return;

    if (element.tagName === "IMG") {
        element.src = imageUrl || makeInitialsImage(name);
        element.alt = name || "Group photo";
        return;
    }

    element.replaceChildren();

    if (imageUrl) {
        const image = document.createElement("img");

        image.src = imageUrl;
        image.alt = name || "Group photo";
        image.loading = "lazy";

        element.appendChild(image);
        return;
    }

    const initials = document.createElement("span");

    initials.className = "avatar-initials";
    initials.textContent = getInitials(name);

    element.appendChild(initials);
}


/* ============================================================
   CREATE BUTTON STATE
============================================================ */

function updateCreateGroupButtonState() {
    const button = $("confirmCreateGroupBtn");
    if (!button) return;

    const name = $("newGroupName")?.value.trim() || "";
    const selectedCount = groupState.selectedMembers.size;

    const canSubmit = groupState.addingMembersMode
        ? selectedCount > 0
        : name.length > 0 && selectedCount > 0;

    button.disabled =
        !canSubmit || groupState.creating;

    button.setAttribute(
        "aria-disabled",
        String(button.disabled)
    );
}


/* ============================================================
   PROFILE
============================================================ */

async function loadCurrentProfile() {
    const snapshot = await getDoc(
        getUserDocument(groupState.user.uid)
    );

    groupState.profile = snapshot.exists()
        ? snapshot.data()
        : {
            displayName: groupState.user.displayName || "",
            photoURL: groupState.user.photoURL || "",
            username: ""
        };
}


/* ============================================================
   CLOUDFLARE R2
============================================================ */

async function getR2Headers() {
    if (!groupState.user) {
        throw new Error("Please sign in first.");
    }

    const token = await groupState.user.getIdToken();

    return {
        Authorization: `Bearer ${token}`
    };
}

async function uploadGroupFile(file, groupId) {
    if (!file || !groupId) {
        throw new Error("Missing file or group ID.");
    }

    const headers = await getR2Headers();
    const formData = new FormData();

    formData.append("file", file);
    formData.append("conversationId", groupId);

    const response = await fetch(
        `${R2_WORKER_URL}/upload`,
        {
            method: "POST",
            headers,
            body: formData
        }
    );

    let result = {};

    try {
        result = await response.json();
    } catch {
        throw new Error("Invalid response from the R2 worker.");
    }

    if (
        !response.ok ||
        !result.success ||
        !result.key
    ) {
        throw new Error(
            result.error ||
            result.message ||
            "Cloudflare R2 upload failed."
        );
    }

    return {
        key: result.key,
        fileName: file.name,
        fileSize: file.size,
        mimeType: file.type
    };
}

async function downloadGroupMedia(groupId, mediaKey) {
    if (!groupId || !mediaKey) {
        throw new Error("Media information is incomplete.");
    }

    const cacheKey = `${groupId}:${mediaKey}`;

    if (groupState.mediaCache.has(cacheKey)) {
        return groupState.mediaCache.get(cacheKey);
    }

    if (groupState.mediaLoaders.has(cacheKey)) {
        return groupState.mediaLoaders.get(cacheKey);
    }

    const loadingPromise = (async () => {
        const headers = await getR2Headers();

        const url = new URL(`${R2_WORKER_URL}/download`);

        url.searchParams.set("conversationId", groupId);
        url.searchParams.set("key", mediaKey);

        const response = await fetch(url.toString(), {
            method: "GET",
            headers
        });

        if (!response.ok) {
            throw new Error("Unable to download media from R2.");
        }

        const blob = await response.blob();
        const objectURL = URL.createObjectURL(blob);

        groupState.mediaCache.set(cacheKey, objectURL);

        return objectURL;
    })();

    groupState.mediaLoaders.set(cacheKey, loadingPromise);

    try {
        return await loadingPromise;
    } finally {
        groupState.mediaLoaders.delete(cacheKey);
    }
}

function clearGroupMediaCache() {
    groupState.mediaCache.forEach(url => {
        URL.revokeObjectURL(url);
    });

    groupState.mediaCache.clear();
    groupState.mediaLoaders.clear();
}


/* ============================================================
   GROUP PHOTO
============================================================ */

async function loadGroupPhoto(group, element) {
    if (!element || !group) return;

    if (!group.photoKey) {
        setAvatarContent(element, group.name);
        return;
    }

    setAvatarContent(element, group.name);

    try {
        const url = await downloadGroupMedia(
            group.id,
            group.photoKey
        );

        if (!element.isConnected) return;

        setAvatarContent(element, group.name, url);

    } catch (error) {
        console.error("Group photo loading:", error);

        if (element.isConnected) {
            setAvatarContent(element, group.name);
        }
    }
}


/* ============================================================
   GROUP LISTENER
============================================================ */

function listenToGroups() {
    groupState.groupUnsubscribe?.();

    show("groupsLoading");
    hide("groupsEmptyState");

    const groupsQuery = query(
        collection(db, GROUPS_COLLECTION),
        where(
            "memberIds",
            "array-contains",
            groupState.user.uid
        )
    );

    groupState.groupUnsubscribe = onSnapshot(
        groupsQuery,

        snapshot => {
            hide("groupsLoading");

            groupState.groups = snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }));

            groupState.groups.sort((a, b) => {
                const aTime = a.updatedAt?.toMillis?.() || 0;
                const bTime = b.updatedAt?.toMillis?.() || 0;

                return bTime - aTime;
            });

            renderGroups();

            if (groupState.activeGroup) {
                const updated = groupState.groups.find(
                    item => item.id === groupState.activeGroup.id
                );

                if (!updated) {
                    closeGroupConversation();

                    notify(
                        "You are no longer a member of this group."
                    );

                    return;
                }

                groupState.activeGroup = updated;
                updateConversationHeader();
            }
        },

        error => {
            console.error("Group listener:", error);

            hide("groupsLoading");

            setText("groupsEmptyTitle", "Unable to load groups");

            setText(
                "groupsEmptyDescription",
                error.message || "Check your connection and Firestore rules."
            );

            show("groupsEmptyState");
            notify("Could not load groups.");
        }
    );
}


/* ============================================================
   RENDER GROUP LIST
============================================================ */

function renderGroups() {
    const container = $("groupsList");
    if (!container) return;

    container.innerHTML = "";

    const search = groupState.groupSearch.trim().toLowerCase();

    const filtered = groupState.groups.filter(group =>
        String(group.name || "").toLowerCase().includes(search)
    );

    if (!filtered.length) {
        show("groupsEmptyState");

        setText(
            "groupsEmptyTitle",
            search ? "No groups found" : "No groups yet"
        );

        setText(
            "groupsEmptyDescription",
            search
                ? "Try another group name."
                : "Create a group and start connecting."
        );

        return;
    }

    hide("groupsEmptyState");

    filtered.forEach(group => {
        const card = document.createElement("button");

        card.type = "button";
        card.className = "group-list-card";
        card.dataset.groupId = group.id;

        const memberCount = getGroupMemberIds(group).length;

        card.innerHTML = `
            <div class="group-list-avatar"></div>

            <div class="group-list-content">
                <div class="group-list-top">
                    <strong>${escapeHTML(group.name || "Unnamed group")}</strong>
                    <time>${escapeHTML(formatTime(group.lastMessageAt))}</time>
                </div>

                <div class="group-list-bottom">
                    <span>${escapeHTML(
                        group.lastMessage || `${memberCount} members`
                    )}</span>
                    <small>${memberCount} members</small>
                </div>
            </div>
        `;

        loadGroupPhoto(
            group,
            card.querySelector(".group-list-avatar")
        );

        card.addEventListener("click", () => {
            openGroupConversation(group.id);
        });

        container.appendChild(card);
    });
}


/* ============================================================
   GROUP SEARCH
============================================================ */

function bindGroupSearch() {
    const input = $("groupSearchInput");
    if (!input) return;

    input.addEventListener("input", () => {
        groupState.groupSearch = input.value;

        renderGroups();

        if ($("clearGroupSearch")) {
            $("clearGroupSearch").hidden = !input.value;
        }
    });

    $("clearGroupSearch")?.addEventListener("click", () => {
        input.value = "";
        groupState.groupSearch = "";

        hide("clearGroupSearch");
        renderGroups();

        input.focus();
    });
}


/* ============================================================
   OPEN / CLOSE CONVERSATION
============================================================ */

async function openGroupConversation(groupId) {
    try {
        const snapshot = await getDoc(
            getGroupDocument(groupId)
        );

        if (!snapshot.exists()) {
            notify("This group no longer exists.");
            return;
        }

        const group = {
            id: snapshot.id,
            ...snapshot.data()
        };

        if (!getGroupMemberIds(group).includes(groupState.user.uid)) {
            notify("You are not a member of this group.");
            return;
        }

        closeMessageActionMenu();

        groupState.activeGroup = group;
        groupState.currentMessageCount = 0;

        show("groupChatView");
        hide("groupsView");

        updateConversationHeader();
        listenToGroupMessages(groupId);

    } catch (error) {
        console.error("Open group:", error);
        notify("Unable to open this group.");
    }
}

function closeGroupConversation() {
    groupState.messageUnsubscribe?.();

    groupState.messageUnsubscribe = null;
    groupState.activeGroup = null;
    groupState.currentMessageCount = 0;

    closeMessageActionMenu();

    hide("groupChatView");
    show("groupsView");
}


/* ============================================================
   CONVERSATION HEADER
============================================================ */

function updateConversationHeader() {
    const group = groupState.activeGroup;
    if (!group) return;

    setText(
        "conversationGroupName",
        group.name || "Group"
    );

    const count = getGroupMemberIds(group).length;

    setText(
        "conversationMemberCount",
        `${count} ${count === 1 ? "member" : "members"}`
    );

    loadGroupPhoto(group, $("conversationGroupImage"));
}


/* ============================================================
   MESSAGE LISTENER
============================================================ */

function listenToGroupMessages(groupId) {
    groupState.messageUnsubscribe?.();

    show("groupMessagesLoading");

    const messagesQuery = query(
        getGroupMessages(groupId),
        orderBy("createdAt", "asc"),
        limit(150)
    );

    groupState.messageUnsubscribe = onSnapshot(
        messagesQuery,

        snapshot => {
            if (groupState.activeGroup?.id !== groupId) return;

            hide("groupMessagesLoading");

            const messages = snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }));

            renderGroupMessages(messages);
        },

        error => {
            console.error("Group messages listener:", error);

            hide("groupMessagesLoading");
            notify("Unable to load group messages.");
        }
    );
}


/* ============================================================
   MESSAGE RENDERING
============================================================ */

function isMessageRecalled(message) {
    return message.deletedForEveryone === true;
}

function renderGroupMessages(messages) {
    const container = $("groupMessages");
    if (!container) return;

    const wasAtBottom =
        container.scrollHeight -
        container.scrollTop -
        container.clientHeight < 120;

    container.innerHTML = "";

    messages.forEach(message => {
        const ownMessage =
            message.senderId === groupState.user.uid;

        const recalled = isMessageRecalled(message);

        const wrapper = document.createElement("div");

        wrapper.className = ownMessage
            ? "group-message own-message"
            : "group-message";

        wrapper.dataset.messageId = message.id;

        const senderName = ownMessage
            ? "You"
            : message.senderName ||
              message.senderUsername ||
              "Member";

        let content = "";

        if (recalled) {
            content = `
                <p class="group-message-recalled">
                    This message was deleted.
                </p>
            `;
        } else if (
            (message.type === "image" ||
             message.type === "video") &&
            message.mediaKey
        ) {
            content = `
                <div class="group-message-media-loading">
                    Loading media...
                </div>
            `;
        } else {
            content = `
                <p>${escapeHTML(message.text || "")}</p>
            `;
        }

        wrapper.innerHTML = `
            ${
                ownMessage || message.type === "system"
                    ? ""
                    : `<small class="group-message-sender">${escapeHTML(senderName)}</small>`
            }

            <div class="group-message-bubble">
                ${content}

                <time>${escapeHTML(formatTime(message.createdAt))}</time>
            </div>
        `;

        container.appendChild(wrapper);

        if (!recalled && message.mediaKey) {
            loadMessageMedia(message, wrapper);
        }

        if (
            message.type !== "system" &&
            !recalled
        ) {
            bindLongPress(wrapper, message);
        }
    });

    if (
        wasAtBottom ||
        messages.length !== groupState.currentMessageCount
    ) {
        container.scrollTop = container.scrollHeight;
    }

    groupState.currentMessageCount = messages.length;
}


/* ============================================================
   LOAD MESSAGE MEDIA
============================================================ */

async function loadMessageMedia(message, wrapper) {
    const group = groupState.activeGroup;

    if (!group || !message.mediaKey) return;

    const groupId = group.id;

    const placeholder = wrapper.querySelector(
        ".group-message-media-loading"
    );

    if (!placeholder) return;

    try {
        const mediaURL = await downloadGroupMedia(
            groupId,
            message.mediaKey
        );

        if (
            groupState.activeGroup?.id !== groupId ||
            !placeholder.isConnected
        ) {
            return;
        }

        if (message.type === "image") {
            const link = document.createElement("a");

            link.href = mediaURL;
            link.target = "_blank";
            link.rel = "noopener";
            link.className = "group-message-media";

            const image = document.createElement("img");

            image.src = mediaURL;
            image.alt = "Group image";
            image.loading = "lazy";

            link.appendChild(image);
            placeholder.replaceWith(link);
        }

        if (message.type === "video") {
            const video = document.createElement("video");

            video.className = "group-message-video";
            video.controls = true;
            video.preload = "metadata";
            video.playsInline = true;

            const source = document.createElement("source");

            source.src = mediaURL;
            video.appendChild(source);

            placeholder.replaceWith(video);
        }

    } catch (error) {
        console.error("Load group media:", error);

        if (
            groupState.activeGroup?.id === groupId &&
            placeholder.isConnected
        ) {
            placeholder.textContent = "Unable to load media.";
        }
    }
}


/* ============================================================
   SEND TEXT MESSAGE
============================================================ */

async function sendGroupMessage() {
    if (groupState.sending) return;

    const group = groupState.activeGroup;
    const input = $("groupMessageInput");

    if (!group || !input) return;

    const text = input.value.trim();
    if (!text) return;

    if (!isGroupMember(group)) {
        notify("You are no longer a member of this group.");
        return;
    }

    groupState.sending = true;
    input.disabled = true;

    try {
        const profile = groupState.profile || {};

        await addDoc(getGroupMessages(group.id), {
            senderId: groupState.user.uid,
            senderName: getName(profile),
            senderUsername: getUsername(profile),
            senderPhoto: getPhoto(profile),

            type: "text",
            text,

            createdAt: serverTimestamp()
        });

        await updateDoc(getGroupDocument(group.id), {
            lastMessage: text.slice(0, 120),
            lastMessageAt: serverTimestamp(),
            lastSenderId: groupState.user.uid,
            updatedAt: serverTimestamp()
        });

        input.value = "";

    } catch (error) {
        console.error("Send group message:", error);
        notify("Message could not be sent.");

    } finally {
        groupState.sending = false;
        input.disabled = false;
        input.focus();
    }
}


/* ============================================================
   SEND IMAGE / VIDEO
============================================================ */

async function sendGroupAttachment(file) {
    const group = groupState.activeGroup;

    if (!group || !file) return;

    if (!isGroupMember(group)) {
        notify("You are no longer a member of this group.");
        return;
    }

    if (
        !file.type.startsWith("image/") &&
        !file.type.startsWith("video/")
    ) {
        notify("Choose an image or video.");
        return;
    }

    if (file.size > MAX_ATTACHMENT_SIZE) {
        notify("The selected file is too large.");
        return;
    }

    try {
        notify("Uploading to Cloudflare R2...");

        const uploaded = await uploadGroupFile(file, group.id);

        const type = file.type.startsWith("video/")
            ? "video"
            : "image";

        const profile = groupState.profile || {};

        await addDoc(getGroupMessages(group.id), {
            senderId: groupState.user.uid,
            senderName: getName(profile),
            senderUsername: getUsername(profile),
            senderPhoto: getPhoto(profile),

            type,
            text: "",

            mediaKey: uploaded.key,
            fileName: uploaded.fileName,
            fileSize: uploaded.fileSize,
            mimeType: uploaded.mimeType,

            createdAt: serverTimestamp()
        });

        await updateDoc(getGroupDocument(group.id), {
            lastMessage: type === "image" ? "Photo" : "Video",
            lastMessageAt: serverTimestamp(),
            lastSenderId: groupState.user.uid,
            updatedAt: serverTimestamp()
        });

        notify("Attachment sent.");

    } catch (error) {
        console.error("Group attachment:", error);

        notify(
            error.message || "Attachment could not be uploaded."
        );
    }
}


/* ============================================================
   MESSAGE CONTROLS
============================================================ */

function bindMessageControls() {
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

            if (file) {
                await sendGroupAttachment(file);
            }

            event.target.value = "";
        }
    );

    $("groupVoiceBtn")?.addEventListener(
        "click",
        () => notify(
            "Voice messages are not enabled on this group page yet."
        )
    );
}


/* ============================================================
   MESSAGE ACTION MENU
============================================================ */

function closeMessageActionMenu() {
    groupState.messageActionMenu?.remove();
    groupState.messageActionMenu = null;
}

function showMessageActionMenu(message, ownMessage) {
    closeMessageActionMenu();

    const group = groupState.activeGroup;
    if (!group) return;

    const menu = document.createElement("div");

    menu.className = "group-message-action-sheet";

    menu.style.cssText = `
        position:fixed;
        inset:0;
        z-index:99990;
        display:flex;
        align-items:flex-end;
        justify-content:center;
        background:rgba(4,12,27,.55);
        padding:18px;
    `;

    const panel = document.createElement("div");

    panel.style.cssText = `
        width:100%;
        max-width:440px;
        padding:18px;
        border-radius:22px;
        background:#fff;
        box-shadow:0 15px 50px rgba(0,0,0,.25);
    `;

    const heading = document.createElement("div");

    heading.textContent = "Message options";

    heading.style.cssText = `
        font-size:16px;
        font-weight:700;
        color:#102344;
        padding:3px 4px 14px;
    `;

    panel.appendChild(heading);

    if (ownMessage) {
        const recallButton = document.createElement("button");

        recallButton.type = "button";
        recallButton.textContent = "Recall message for everyone";

        recallButton.style.cssText = `
            display:block;
            width:100%;
            padding:15px;
            border:0;
            border-radius:12px;
            background:#fff4f1;
            color:#bd3942;
            text-align:left;
            font-weight:700;
            margin-bottom:9px;
        `;

        recallButton.addEventListener("click", async () => {
            closeMessageActionMenu();
            await recallOwnMessage(message);
        });

        panel.appendChild(recallButton);
    }

    const cancelButton = document.createElement("button");

    cancelButton.type = "button";
    cancelButton.textContent = "Cancel";

    cancelButton.style.cssText = `
        display:block;
        width:100%;
        padding:14px;
        border:1px solid #e4e8ee;
        border-radius:12px;
        background:#fff;
        color:#344054;
        font-weight:600;
    `;

    cancelButton.addEventListener(
        "click",
        closeMessageActionMenu
    );

    panel.appendChild(cancelButton);

    menu.appendChild(panel);

    menu.addEventListener("click", event => {
        if (event.target === menu) {
            closeMessageActionMenu();
        }
    });

    document.body.appendChild(menu);

    groupState.messageActionMenu = menu;
}


/* ============================================================
   LONG PRESS MESSAGE
============================================================ */

function bindLongPress(element, message) {
    const ownMessage =
        message.senderId === groupState.user.uid;

    const start = event => {
        if (
            event.pointerType === "mouse" &&
            event.button !== 0
        ) {
            return;
        }

        clearTimeout(groupState.messageLongPressTimer);

        groupState.longPressTriggered = false;

        groupState.messageLongPressTimer = setTimeout(() => {
            groupState.longPressTriggered = true;

            if (navigator.vibrate) {
                navigator.vibrate(25);
            }

            showMessageActionMenu(message, ownMessage);

        }, LONG_PRESS_DURATION);
    };

    const cancel = () => {
        clearTimeout(groupState.messageLongPressTimer);
    };

    element.addEventListener("pointerdown", start);
    element.addEventListener("pointerup", cancel);
    element.addEventListener("pointerleave", cancel);
    element.addEventListener("pointercancel", cancel);

    element.addEventListener("contextmenu", event => {
        event.preventDefault();

        clearTimeout(groupState.messageLongPressTimer);

        showMessageActionMenu(message, ownMessage);
    });

    element.addEventListener("click", event => {
        if (groupState.longPressTriggered) {
            event.preventDefault();
            event.stopPropagation();

            groupState.longPressTriggered = false;
        }
    }, true);
}


/* ============================================================
   RECALL OWN MESSAGE FOR EVERYONE
============================================================ */

async function recallOwnMessage(message) {
    const group = groupState.activeGroup;

    if (!group || !message?.id) return;

    if (message.senderId !== groupState.user.uid) {
        notify("You can only recall your own messages.");
        return;
    }

    if (isMessageRecalled(message)) {
        notify("This message has already been recalled.");
        return;
    }

    const confirmed = await showActionDialog({
        title: "Recall this message?",
        message: "The message content will be replaced with a deleted-message notice for everyone in this group.",
        confirmText: "Recall message",
        danger: true
    });

    if (!confirmed) return;

    try {
        await updateDoc(
            getMessageDocument(group.id, message.id),
            {
                deletedForEveryone: true,
                deletedAt: serverTimestamp(),
                deletedBy: groupState.user.uid,

                text: "",
                mediaKey: "",
                fileName: "",
                fileSize: 0,
                mimeType: ""
            }
        );

        await refreshGroupLastMessage(group.id);

        notify("Message recalled for everyone.");

    } catch (error) {
        console.error("Recall message:", error);

        notify(
            error.message ||
            "Unable to recall this message. Check Firestore rules."
        );
    }
}


/* ============================================================
   REFRESH GROUP LAST MESSAGE
============================================================ */

async function refreshGroupLastMessage(groupId) {
    try {
        const latestQuery = query(
            getGroupMessages(groupId),
            orderBy("createdAt", "desc"),
            limit(150)
        );

        const snapshot = await getDocs(latestQuery);

        const latest = snapshot.docs
            .map(item => ({
                id: item.id,
                ...item.data()
            }))
            .find(item => !isMessageRecalled(item));

        let lastMessage = "No messages yet";
        let lastSenderId = "";

        if (latest) {
            lastSenderId = latest.senderId || "";

            if (latest.type === "image") {
                lastMessage = "Photo";
            } else if (latest.type === "video") {
                lastMessage = "Video";
            } else {
                lastMessage = latest.text || "Message";
            }
        }

        await updateDoc(getGroupDocument(groupId), {
            lastMessage: lastMessage.slice(0, 120),
            lastSenderId,
            lastMessageAt: latest?.createdAt || serverTimestamp(),
            updatedAt: serverTimestamp()
        });

    } catch (error) {
        console.warn("Refresh group last message:", error);
    }
}


/* ============================================================
   ADMIN: DELETE ALL GROUP MESSAGES
============================================================ */

async function deleteAllGroupMessages() {
    const group = groupState.activeGroup;

    if (!group || !isGroupAdmin(group)) {
        notify("Only the group admin can delete all messages.");
        return;
    }

    const confirmed = await showActionDialog({
        title: "Delete all group messages?",
        message: "This permanently deletes all message documents in this group for every member. This action cannot be undone.",
        confirmText: "Delete all messages",
        danger: true
    });

    if (!confirmed) return;

    try {
        notify("Deleting group messages...");

        const snapshot = await getDocs(
            getGroupMessages(group.id)
        );

        const docs = snapshot.docs;

        // Firestore batches support up to 500 operations.
        // Use smaller batches to leave room for future changes.
        for (let index = 0; index < docs.length; index += 400) {
            const batch = writeBatch(db);

            docs.slice(index, index + 400).forEach(item => {
                batch.delete(item.ref);
            });

            await batch.commit();
        }

        await updateDoc(getGroupDocument(group.id), {
            lastMessage: "No messages yet",
            lastSenderId: "",
            lastMessageAt: serverTimestamp(),
            updatedAt: serverTimestamp()
        });

        groupState.currentMessageCount = 0;

        notify("All group messages have been deleted.");

    } catch (error) {
        console.error("Delete all group messages:", error);

        notify(
            error.message ||
            "Unable to delete all messages. Check Firestore rules."
        );
    }
}


/* ============================================================
   CREATE GROUP MODAL
============================================================ */

function resetCreateGroupModal() {
    groupState.selectedMembers.clear();
    groupState.memberSearchRequestId++;

    if ($("newGroupName")) {
        $("newGroupName").value = "";
        $("newGroupName").readOnly = false;
    }

    if ($("groupMemberSearch")) {
        $("groupMemberSearch").value = "";
    }

    if ($("groupPhotoInput")) {
        $("groupPhotoInput").value = "";
    }

    const preview = $("groupPhotoPreview");

    if (preview) {
        setAvatarContent(preview, "New group");
    }

    renderSelectedMembers();
    renderMemberSearchResults([]);

    updateCreateGroupButtonState();
}

function openCreateGroupModal() {
    groupState.addingMembersMode = false;

    resetCreateGroupModal();

    if ($("createGroupTitle")) {
        $("createGroupTitle").textContent = "Create a group";
    }

    if ($("confirmCreateGroupBtn")) {
        $("confirmCreateGroupBtn").textContent = "Create group";
    }

    updateCreateGroupButtonState();
    show("createGroupModal");
}

function closeCreateGroupModal() {
    hide("createGroupModal");

    groupState.selectedMembers.clear();
    groupState.addingMembersMode = false;

    groupState.memberSearchRequestId++;

    if ($("newGroupName")) {
        $("newGroupName").readOnly = false;
    }

    if ($("createGroupTitle")) {
        $("createGroupTitle").textContent = "Create a group";
    }

    if ($("confirmCreateGroupBtn")) {
        $("confirmCreateGroupBtn").textContent = "Create group";
    }

    renderSelectedMembers();
    updateCreateGroupButtonState();
}


/* ============================================================
   GROUP PHOTO PICKER
============================================================ */

function bindGroupPhotoPicker() {
    $("groupPhotoPickerBtn")?.addEventListener(
        "click",
        () => $("groupPhotoInput")?.click()
    );

    $("groupPhotoInput")?.addEventListener(
        "change",
        event => {
            const file = event.target.files?.[0];
            if (!file) return;

            if (!file.type.startsWith("image/")) {
                notify("Choose an image for the group photo.");
                event.target.value = "";
                return;
            }

            if (file.size > MAX_GROUP_PHOTO_SIZE) {
                notify("Group photos must be smaller than 8 MB.");
                event.target.value = "";
                return;
            }

            const reader = new FileReader();

            reader.onload = () => {
                const preview = $("groupPhotoPreview");

                if (!preview || !reader.result) return;

                setAvatarContent(
                    preview,
                    "Group photo preview",
                    reader.result
                );
            };

            reader.onerror = () => {
                notify("Unable to preview this image.");
            };

            reader.readAsDataURL(file);
        }
    );
}


/* ============================================================
   SEARCH USERS
============================================================ */

async function searchUsers(searchTerm) {
    const term = String(searchTerm || "")
        .trim()
        .toLowerCase();

    const requestId = ++groupState.memberSearchRequestId;

    if (!term) {
        groupState.loadingMembers = false;
        renderMemberSearchResults([]);
        return;
    }

    groupState.loadingMembers = true;

    try {
        const snapshot = await getDocs(
            query(
                collection(db, USERS_COLLECTION),
                limit(100)
            )
        );

        if (requestId !== groupState.memberSearchRequestId) {
            return;
        }

        const users = snapshot.docs.map(item => ({
            uid: item.id,
            ...item.data()
        }));

        const existingMemberIds = groupState.addingMembersMode
            ? getGroupMemberIds(groupState.activeGroup)
            : [];

        const results = users.filter(user => {
            if (user.uid === groupState.user.uid) return false;

            if (groupState.selectedMembers.has(user.uid)) {
                return false;
            }

            if (existingMemberIds.includes(user.uid)) {
                return false;
            }

            const username = String(
                user.username || ""
            ).toLowerCase();

            const name = getName(user).toLowerCase();

            return username.includes(term) ||
                name.includes(term);
        });

        if (requestId !== groupState.memberSearchRequestId) {
            return;
        }

        renderMemberSearchResults(results);

    } catch (error) {
        if (requestId !== groupState.memberSearchRequestId) {
            return;
        }

        console.error("Search users:", error);
        notify("Unable to search members.");

    } finally {
        if (requestId === groupState.memberSearchRequestId) {
            groupState.loadingMembers = false;
        }
    }
}


/* ============================================================
   MEMBER SEARCH
============================================================ */

function bindMemberSearch() {
    $("groupMemberSearch")?.addEventListener(
        "input",
        event => {
            clearTimeout(groupState.searchTimer);

            const value = event.target.value;

            groupState.searchTimer = setTimeout(() => {
                searchUsers(value);
            }, 350);
        }
    );
}


/* ============================================================
   MEMBER SEARCH RESULTS
============================================================ */

function renderMemberSearchResults(users) {
    const container = $("memberSearchResults");
    if (!container) return;

    container.innerHTML = "";

    if (!users.length) {
        container.innerHTML = `
            <div class="member-search-empty">
                Search by username or display name.
            </div>
        `;

        return;
    }

    users.forEach(user => {
        const button = document.createElement("button");

        button.type = "button";
        button.className = "member-search-result";

        button.innerHTML = `
            <div class="member-result-avatar">
                ${
                    getPhoto(user)
                        ? `<img src="${escapeHTML(getPhoto(user))}" alt="" loading="lazy">`
                        : `<span>${escapeHTML(getInitials(getName(user)))}</span>`
                }
            </div>

            <div class="member-result-info">
                <strong>${escapeHTML(getName(user))}</strong>
                <small>@${escapeHTML(getUsername(user))}</small>
            </div>

            <span class="member-add-icon">＋</span>
        `;

        button.addEventListener("click", () => {
            addSelectedMember(user);
        });

        container.appendChild(button);
    });
}


/* ============================================================
   SELECT MEMBERS
============================================================ */

function addSelectedMember(user) {
    if (!user?.uid) return;

    if (groupState.selectedMembers.has(user.uid)) return;

    if (
        groupState.addingMembersMode &&
        getGroupMemberIds(groupState.activeGroup).includes(user.uid)
    ) {
        notify("This member is already in the group.");
        return;
    }

    const currentGroupCount = groupState.addingMembersMode
        ? getGroupMemberIds(groupState.activeGroup).length
        : 1;

    if (
        currentGroupCount + groupState.selectedMembers.size >=
        MAX_GROUP_MEMBERS
    ) {
        notify("The group has reached its member limit.");
        return;
    }

    groupState.selectedMembers.set(user.uid, user);

    renderSelectedMembers();
    updateCreateGroupButtonState();

    const search = $("groupMemberSearch")?.value || "";

    if (search) {
        searchUsers(search);
    } else {
        renderMemberSearchResults([]);
    }
}

function removeSelectedMember(uid) {
    groupState.selectedMembers.delete(uid);

    renderSelectedMembers();
    updateCreateGroupButtonState();

    const search = $("groupMemberSearch")?.value || "";

    if (search) {
        searchUsers(search);
    }
}


/* ============================================================
   RENDER SELECTED MEMBERS
============================================================ */

function renderSelectedMembers() {
    const container = $("selectedMembersList");
    if (!container) return;

    container.innerHTML = "";

    const members = [
        ...groupState.selectedMembers.values()
    ];

    setText("selectedMembersCount", String(members.length));

    const section = $("selectedMembersSection");

    if (!members.length) {
        if (section) section.hidden = true;
        return;
    }

    if (section) section.hidden = false;

    members.forEach(user => {
        const item = document.createElement("div");

        item.className = "selected-member-chip";

        item.innerHTML = `
            <span>${escapeHTML(getName(user))}</span>

            <button type="button" aria-label="Remove selected member">
                ×
            </button>
        `;

        item.querySelector("button").addEventListener(
            "click",
            () => removeSelectedMember(user.uid)
        );

        container.appendChild(item);
    });
}


/* ============================================================
   CREATE GROUP
============================================================ */

async function createGroup() {
    if (groupState.creating) return;

    const name = $("newGroupName")?.value.trim() || "";

    if (!name) {
        notify("Enter a group name.");
        $("newGroupName")?.focus();
        return;
    }

    if (!groupState.user) {
        notify("Please sign in again.");
        return;
    }

    const memberIds = [
        groupState.user.uid,
        ...groupState.selectedMembers.keys()
    ];

    if (memberIds.length < 2) {
        notify("Select at least one other member.");
        return;
    }

    if (memberIds.length > MAX_GROUP_MEMBERS) {
        notify("This group has too many members.");
        return;
    }

    groupState.creating = true;
    updateCreateGroupButtonState();

    const button = $("confirmCreateGroupBtn");
    const originalText = button?.textContent || "Create group";

    if (button) {
        button.disabled = true;
        button.textContent = "Creating group...";
    }

    const groupRef = doc(collection(db, GROUPS_COLLECTION));
    const groupId = groupRef.id;

    let groupSaved = false;

    try {
        await setDoc(groupRef, {
            name,
            photoKey: "",

            createdBy: groupState.user.uid,

            adminIds: [groupState.user.uid],
            memberIds,

            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),

            lastMessage: "Group created",
            lastMessageAt: serverTimestamp(),
            lastSenderId: groupState.user.uid
        });

        groupSaved = true;

        const photoFile = $("groupPhotoInput")?.files?.[0];

        if (photoFile) {
            try {
                const uploaded = await uploadGroupFile(
                    photoFile,
                    groupId
                );

                await updateDoc(groupRef, {
                    photoKey: uploaded.key,
                    updatedAt: serverTimestamp()
                });

            } catch (photoError) {
                console.error("Group photo upload:", photoError);

                notify(
                    "Group created, but its photo could not be uploaded."
                );
            }
        }

        try {
            await setDoc(
                doc(
                    db,
                    GROUPS_COLLECTION,
                    groupId,
                    "messages",
                    "group_created"
                ),
                {
                    senderId: groupState.user.uid,
                    senderName: getName(groupState.profile),
                    type: "system",
                    text: `${getName(groupState.profile)} created the group.`,
                    createdAt: serverTimestamp()
                }
            );

        } catch (messageError) {
            console.error("Welcome message:", messageError);

            notify(
                "Group created. The welcome message could not be saved."
            );
        }

        closeCreateGroupModal();

        if (!photoFile) {
            notify("Group created successfully.");
        }

        await openGroupConversation(groupId);

    } catch (error) {
        console.error("Create group:", error);

        if (groupSaved) {
            notify("The group was saved, but another operation failed.");

            closeCreateGroupModal();
            await openGroupConversation(groupId);

        } else {
            notify(
                `Group could not be created: ${error.message || "Unknown error"}`
            );
        }

    } finally {
        groupState.creating = false;

        if (button) {
            button.textContent = originalText;
        }

        updateCreateGroupButtonState();
    }
}


/* ============================================================
   GROUP DETAILS
============================================================ */

function openGroupDetails() {
    if (!groupState.activeGroup) return;

    renderGroupDetails();
    show("groupDetailsModal");
}

function closeGroupDetails() {
    hide("groupDetailsModal");
}

async function renderGroupDetails() {
    const group = groupState.activeGroup;
    if (!group) return;

    setText("detailsGroupName", group.name || "Group");

    setText(
        "detailsGroupMemberCount",
        `${getGroupMemberIds(group).length} members`
    );

    loadGroupPhoto(group, $("detailsGroupImage"));

    const adminActions = $("groupAdminActions");

    if (adminActions) {
        adminActions.hidden = !isGroupAdmin(group);

        if (isGroupAdmin(group)) {
            addDeleteAllMessagesButton(adminActions);
        } else {
            adminActions.querySelector(
                ".delete-all-group-messages-btn"
            )?.remove();
        }
    }

    await renderGroupMembers();
}


/* ============================================================
   ADD ADMIN DELETE-ALL BUTTON
============================================================ */

function addDeleteAllMessagesButton(container) {
    if (
        container.querySelector(
            ".delete-all-group-messages-btn"
        )
    ) {
        return;
    }

    const button = document.createElement("button");

    button.type = "button";
    button.className = "delete-all-group-messages-btn";
    button.textContent = "Delete all group messages";

    button.style.cssText = `
        display:block;
        width:100%;
        margin-top:12px;
        padding:13px;
        border:1px solid #f0c9cc;
        border-radius:12px;
        background:#fff5f5;
        color:#bd3942;
        font-weight:700;
        text-align:left;
    `;

    button.addEventListener("click", deleteAllGroupMessages);

    container.appendChild(button);
}


/* ============================================================
   RENDER GROUP MEMBERS
============================================================ */

async function renderGroupMembers() {
    const container = $("groupMembersList");
    const group = groupState.activeGroup;

    if (!container || !group) return;

    container.innerHTML = "";

    const admin = isGroupAdmin(group);
    const memberIds = getGroupMemberIds(group);

    const profiles = await Promise.all(
        memberIds.map(async uid => {
            try {
                const snapshot = await getDoc(getUserDocument(uid));

                return {
                    uid,
                    ...(snapshot.exists() ? snapshot.data() : {})
                };

            } catch (error) {
                console.warn("Member profile:", error);

                return {
                    uid,
                    username: "member"
                };
            }
        })
    );

    if (groupState.activeGroup?.id !== group.id) return;

    profiles.forEach(profile => {
        const uid = profile.uid;

        const isCurrentUser =
            uid === groupState.user.uid;

        const isMemberAdmin =
            Array.isArray(group.adminIds) &&
            group.adminIds.includes(uid);

        const row = document.createElement("div");

        row.className = "group-member-row";

        row.innerHTML = `
            <div class="group-member-avatar">
                ${
                    getPhoto(profile)
                        ? `<img src="${escapeHTML(getPhoto(profile))}" alt="" loading="lazy">`
                        : `<span>${escapeHTML(getInitials(getName(profile)))}</span>`
                }
            </div>

            <div class="group-member-info">
                <strong>
                    ${escapeHTML(isCurrentUser ? "You" : getName(profile))}
                </strong>

                <small>
                    ${escapeHTML(
                        getUsername(profile)
                            ? "@" + getUsername(profile)
                            : ""
                    )}
                    ${isMemberAdmin ? " · Admin" : ""}
                </small>
            </div>
        `;

        if (admin && !isCurrentUser && !isMemberAdmin) {
            const removeButton = document.createElement("button");

            removeButton.type = "button";
            removeButton.className = "remove-group-member-btn";
            removeButton.textContent = "Remove";

            removeButton.addEventListener("click", () => {
                removeGroupMember(uid, getName(profile));
            });

            row.appendChild(removeButton);
        }

        container.appendChild(row);
    });
}


/* ============================================================
   REMOVE MEMBER
============================================================ */

async function removeGroupMember(uid, name) {
    const group = groupState.activeGroup;

    if (!group || !isGroupAdmin(group)) {
        notify("Only this group's admin can remove members.");
        return;
    }

    if (uid === groupState.user.uid) {
        notify("You cannot remove yourself here.");
        return;
    }

    if (group.adminIds?.includes(uid)) {
        notify("Another admin cannot be removed here.");
        return;
    }

    const confirmed = await showActionDialog({
        title: "Remove group member?",
        message: `Remove ${name} from this group?`,
        confirmText: "Remove member",
        danger: true
    });

    if (!confirmed) return;

    try {
        await updateDoc(getGroupDocument(group.id), {
            memberIds: arrayRemove(uid),
            updatedAt: serverTimestamp()
        });

        await addDoc(getGroupMessages(group.id), {
            senderId: groupState.user.uid,
            senderName: getName(groupState.profile),
            type: "system",
            text: `${name} was removed from the group.`,
            createdAt: serverTimestamp()
        });

        notify("Member removed from this group.");

    } catch (error) {
        console.error("Remove group member:", error);
        notify("Unable to remove this member.");
    }
}


/* ============================================================
   ADD MEMBERS TO EXISTING GROUP
============================================================ */

function addMembersToExistingGroup() {
    const group = groupState.activeGroup;

    if (!group || !isGroupAdmin(group)) {
        notify("Only this group's admin can add members.");
        return;
    }

    if (
        getGroupMemberIds(group).length >= MAX_GROUP_MEMBERS
    ) {
        notify("This group has reached its member limit.");
        return;
    }

    groupState.addingMembersMode = true;

    resetCreateGroupModal();

    if ($("newGroupName")) {
        $("newGroupName").value = group.name || "";
        $("newGroupName").readOnly = true;
    }

    if ($("createGroupTitle")) {
        $("createGroupTitle").textContent = "Add group members";
    }

    if ($("confirmCreateGroupBtn")) {
        $("confirmCreateGroupBtn").textContent =
            "Add selected members";
    }

    updateCreateGroupButtonState();
    show("createGroupModal");
}


/* ============================================================
   SAVE ADDED MEMBERS
============================================================ */

async function saveAddedMembers() {
    if (groupState.creating) return;

    const group = groupState.activeGroup;

    if (!group || !isGroupAdmin(group)) {
        notify("You do not have permission to add members.");
        return;
    }

    const selectedIds = [
        ...groupState.selectedMembers.keys()
    ];

    if (!selectedIds.length) {
        notify("Select at least one member.");
        return;
    }

    const existingIds = getGroupMemberIds(group);

    const newIds = selectedIds.filter(
        uid => !existingIds.includes(uid)
    );

    if (!newIds.length) {
        notify("These members are already in the group.");
        return;
    }

    if (
        existingIds.length + newIds.length >
        MAX_GROUP_MEMBERS
    ) {
        notify("There are not enough spaces in this group.");
        return;
    }

    groupState.creating = true;
    updateCreateGroupButtonState();

    try {
        await updateDoc(getGroupDocument(group.id), {
            memberIds: arrayUnion(...newIds),
            updatedAt: serverTimestamp()
        });

        await addDoc(getGroupMessages(group.id), {
            senderId: groupState.user.uid,
            senderName: getName(groupState.profile),
            type: "system",
            text: `${newIds.length} member(s) were added to the group.`,
            createdAt: serverTimestamp()
        });

        closeCreateGroupModal();

        notify("Members added successfully.");

    } catch (error) {
        console.error("Add group members:", error);
        notify("Unable to add members.");

    } finally {
        groupState.creating = false;
        updateCreateGroupButtonState();
    }
}


/* ============================================================
   EDIT GROUP NAME
============================================================ */

async function editGroupName() {
    const group = groupState.activeGroup;

    if (!group || !isGroupAdmin(group)) {
        notify("Only this group's admin can edit its name.");
        return;
    }

    const newName = await showActionDialog({
        title: "Edit group name",
        message: "Enter the new name for this group.",
        confirmText: "Save name",
        inputValue: group.name || ""
    });

    if (newName === null) return;

    if (!newName) {
        notify("Group name cannot be empty.");
        return;
    }

    if (newName.length > 60) {
        notify("Group names must be 60 characters or fewer.");
        return;
    }

    try {
        await updateDoc(getGroupDocument(group.id), {
            name: newName,
            updatedAt: serverTimestamp()
        });

        notify("Group name updated.");

    } catch (error) {
        console.error("Edit group name:", error);
        notify("Unable to update the group name.");
    }
}


/* ============================================================
   EDIT GROUP PHOTO
============================================================ */

async function editGroupPhoto(file) {
    const group = groupState.activeGroup;

    if (!group || !isGroupAdmin(group)) {
        notify("Only this group's admin can change its photo.");
        return;
    }

    if (!file || !file.type.startsWith("image/")) {
        notify("Choose an image.");
        return;
    }

    if (file.size > MAX_GROUP_PHOTO_SIZE) {
        notify("Group photos must be smaller than 8 MB.");
        return;
    }

    try {
        notify("Uploading group photo...");

        const uploaded = await uploadGroupFile(file, group.id);

        await updateDoc(getGroupDocument(group.id), {
            photoKey: uploaded.key,
            updatedAt: serverTimestamp()
        });

        notify("Group photo updated.");

    } catch (error) {
        console.error("Edit group photo:", error);

        notify(
            error.message || "Unable to update group photo."
        );
    }
}


/* ============================================================
   GROUP DETAILS CONTROLS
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

    $("editGroupNameBtn")?.addEventListener(
        "click",
        editGroupName
    );

    $("editGroupPhotoBtn")?.addEventListener(
        "click",
        () => {
            if (!isGroupAdmin()) {
                notify("Only this group's admin can change its photo.");
                return;
            }

            const picker = document.createElement("input");

            picker.type = "file";
            picker.accept = "image/*";

            picker.addEventListener("change", () => {
                const file = picker.files?.[0];

                if (file) editGroupPhoto(file);
            });

            picker.click();
        }
    );

    $("addGroupMembersBtn")?.addEventListener(
        "click",
        addMembersToExistingGroup
    );
}


/* ============================================================
   CREATE GROUP CONTROLS
============================================================ */

function bindCreateGroupControls() {
    $("createGroupBtn")?.addEventListener(
        "click",
        openCreateGroupModal
    );

    $("emptyCreateGroupBtn")?.addEventListener(
        "click",
        openCreateGroupModal
    );

    $("closeCreateGroupBtn")?.addEventListener(
        "click",
        closeCreateGroupModal
    );

    $("newGroupName")?.addEventListener(
        "input",
        updateCreateGroupButtonState
    );

    $("confirmCreateGroupBtn")?.addEventListener(
        "click",
        () => {
            if (groupState.creating) return;

            if (groupState.addingMembersMode) {
                saveAddedMembers();
            } else {
                createGroup();
            }
        }
    );

    updateCreateGroupButtonState();
}


/* ============================================================
   BACK BUTTON
============================================================ */

function bindBackButton() {
    $("backToGroupsBtn")?.addEventListener(
        "click",
        closeGroupConversation
    );
}


/* ============================================================
   GROUP CALLS
============================================================ */

async function startGroupCall(type) {
    const group = groupState.activeGroup;

    if (!group) return;

    if (!isGroupMember(group)) {
        notify("You are not a member of this group.");
        return;
    }

    if (!["audio", "video"].includes(type)) return;

    const legacyCallUIExists =
        $("callOverlay") &&
        $("callParticipantsGrid") &&
        $("callRemoteAudioContainer");

    if (!legacyCallUIExists) {
        notify(
            "The LiveKit group call screen needs its compatibility update."
        );

        return;
    }

    if (!window.IQRANIXCalls?.startGroupCall) {
        notify("The IQRANIX calling service is not ready.");
        return;
    }

    const participantIds = getGroupMemberIds(group)
        .filter(uid => uid !== groupState.user.uid)
        .slice(0, MAX_GROUP_CALL_PARTICIPANTS - 1);

    if (!participantIds.length) {
        notify("There are no other members to invite.");
        return;
    }

    try {
        await window.IQRANIXCalls.startGroupCall({
            participantIds,
            type,
            groupId: group.id
        });

    } catch (error) {
        console.error("Start group call:", error);

        notify(
            error.message || "Unable to start group call."
        );
    }
}


/* ============================================================
   GROUP CALL BUTTONS
============================================================ */

function bindGroupCallButtons() {
    $("groupAudioCallBtn")?.addEventListener(
        "click",
        () => startGroupCall("audio")
    );

    $("groupVideoCallBtn")?.addEventListener(
        "click",
        () => startGroupCall("video")
    );
}


/* ============================================================
   GROUP CALL SCREEN CONTROLS
============================================================ */

function bindGroupCallScreenControls() {
    $("leaveGroupCallBtn")?.addEventListener(
        "click",
        async () => {
            if (window.IQRANIXCalls?.endCall) {
                await window.IQRANIXCalls.endCall();
            }

            hide("groupCallView");
        }
    );

    $("groupCallEndBtn")?.addEventListener(
        "click",
        async () => {
            if (window.IQRANIXCalls?.endCall) {
                await window.IQRANIXCalls.endCall();
            }

            hide("groupCallView");
        }
    );

    $("groupCallMuteBtn")?.addEventListener(
        "click",
        () => notify(
            "Group call controls need LiveKit screen integration."
        )
    );

    $("groupCallSpeakerBtn")?.addEventListener(
        "click",
        () => notify(
            "Group call controls need LiveKit screen integration."
        )
    );

    $("groupCallCameraBtn")?.addEventListener(
        "click",
        () => notify(
            "Group call controls need LiveKit screen integration."
        )
    );
}


/* ============================================================
   MODAL BACKDROPS
============================================================ */

function bindModalBackdrops() {
    $("createGroupModal")?.addEventListener(
        "click",
        event => {
            if (event.target === $("createGroupModal")) {
                closeCreateGroupModal();
            }
        }
    );

    $("groupDetailsModal")?.addEventListener(
        "click",
        event => {
            if (event.target === $("groupDetailsModal")) {
                closeGroupDetails();
            }
        }
    );
}


/* ============================================================
   ESCAPE KEY
============================================================ */

function bindEscapeKey() {
    document.addEventListener("keydown", event => {
        if (event.key !== "Escape") return;

        closeMessageActionMenu();

        if ($("groupDetailsModal") &&
            !$("groupDetailsModal").hidden) {
            closeGroupDetails();
        }

        if ($("createGroupModal") &&
            !$("createGroupModal").hidden) {
            closeCreateGroupModal();
        }
    });
}


/* ============================================================
   BIND ALL EVENTS
============================================================ */

function bindAllEvents() {
    if (groupState.bound) return;

    groupState.bound = true;

    bindGroupSearch();
    bindMessageControls();
    bindGroupPhotoPicker();
    bindMemberSearch();

    bindCreateGroupControls();
    bindGroupDetailsControls();

    bindBackButton();

    bindGroupCallButtons();
    bindGroupCallScreenControls();

    bindModalBackdrops();
    bindEscapeKey();
}


/* ============================================================
   STOP LISTENERS
============================================================ */

function stopAllListeners() {
    groupState.groupUnsubscribe?.();
    groupState.messageUnsubscribe?.();

    groupState.groupUnsubscribe = null;
    groupState.messageUnsubscribe = null;
}


/* ============================================================
   INITIALIZATION
============================================================ */

async function initializeGroups(user) {
    groupState.user = user;

    bindAllEvents();

    show("groupsLoading");
    hide("groupsEmptyState");

    try {
        await loadCurrentProfile();

        listenToGroups();

        groupState.initialized = true;

        console.log(
            "IQRANIX Groups initialized successfully."
        );

    } catch (error) {
        console.error("Group initialization:", error);

        hide("groupsLoading");

        setText("groupsEmptyTitle", "Something went wrong");

        setText(
            "groupsEmptyDescription",
            error.message || "Unable to initialize groups."
        );

        show("groupsEmptyState");

        notify("Group initialization failed.");
    }
}


/* ============================================================
   AUTH STATE
============================================================ */

onAuthStateChanged(auth, async user => {
    if (!user) {
        stopAllListeners();
        clearGroupMediaCache();
        closeMessageActionMenu();

        groupState.user = null;
        groupState.profile = null;
        groupState.groups = [];
        groupState.activeGroup = null;

        groupState.initialized = false;

        hide("groupsLoading");
        hide("groupChatView");

        show("groupsView");

        return;
    }

    if (
        groupState.initialized &&
        groupState.user?.uid === user.uid
    ) {
        return;
    }

    stopAllListeners();

    groupState.initialized = false;

    await initializeGroups(user);
});


/* ============================================================
   PAGE EXIT CLEANUP
============================================================ */

window.addEventListener("beforeunload", () => {
    stopAllListeners();

    clearGroupMediaCache();
    closeMessageActionMenu();

    clearTimeout(groupState.messageLongPressTimer);

    if (groupState.searchTimer) {
        clearTimeout(groupState.searchTimer);
    }
});
