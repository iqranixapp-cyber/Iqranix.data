/* ============================================================
   IQRANIX GROUPS
   COMPLETE UPDATED JAVASCRIPT

   Firebase SDK: 12.17.1
   Media: Cloudflare R2

   Features:
   - Real-time group list
   - Group search
   - Create groups
   - Group photos through R2
   - Search and select members
   - Real-time group messages
   - Image/video messages through R2
   - Group details
   - Admin controls
   - Add/remove group members
   - Edit group name and photo
   - Group call entry points

   FIXES:
   - Create button enables/disables correctly
   - Full-screen create modal remains CSS-controlled
   - Avatar rendering works with IMG and DIV elements
   - Group photo previews work with IMG and DIV elements
   - Member search handles fast typing correctly
   - Existing members are excluded in add-members mode
   - Media loading checks the active conversation

   Firestore:
   groups/{groupId}
   groups/{groupId}/messages/{messageId}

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
    mediaLoaders: new Map()
};


/* ============================================================
   GENERAL HELPERS
============================================================ */

function show(id) {
    const element = $(id);

    if (element) {
        element.hidden = false;
    }
}

function hide(id) {
    const element = $(id);

    if (element) {
        element.hidden = true;
    }
}

function setText(id, value) {
    const element = $(id);

    if (element) {
        element.textContent = value ?? "";
    }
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

function getUserDocument(uid) {
    return doc(db, USERS_COLLECTION, uid);
}


/* ============================================================
   AVATAR HELPER

   Supports both:
   - IMG elements
   - DIV / SPAN / other container elements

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
                  font-family="Arial, sans-serif"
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

    const initials = getInitials(name);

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

    const initialsElement = document.createElement("span");

    initialsElement.className = "avatar-initials";
    initialsElement.textContent = initials;

    element.appendChild(initialsElement);
}


/* ============================================================
   CREATE BUTTON STATE

   Normal create:
   - Group name required
   - At least one selected member required

   Add-members mode:
   - At least one selected member required

============================================================ */

function updateCreateGroupButtonState() {
    const button = $("confirmCreateGroupBtn");

    if (!button) return;

    const name = $("newGroupName")?.value.trim() || "";

    const selectedCount =
        groupState.selectedMembers.size;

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
   CLOUDFLARE R2 AUTHENTICATION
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


/* ============================================================
   UPLOAD TO CLOUDFLARE R2
============================================================ */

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


/* ============================================================
   DOWNLOAD FROM CLOUDFLARE R2
============================================================ */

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

        const url = new URL(
            `${R2_WORKER_URL}/download`
        );

        url.searchParams.set("conversationId", groupId);
        url.searchParams.set("key", mediaKey);

        const response = await fetch(url.toString(), {
            method: "GET",
            headers
        });

        if (!response.ok) {
            throw new Error(
                "Unable to download media from R2."
            );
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


/* ============================================================
   MEDIA CACHE CLEANUP
============================================================ */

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

    const groupId = group.id;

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
            console.error(
                "Firestore group listener error:",
                error
            );

            hide("groupsLoading");

            setText(
                "groupsEmptyTitle",
                "Unable to load groups"
            );

            setText(
                "groupsEmptyDescription",
                error.message ||
                "Check your connection and Firestore rules."
            );

            show("groupsEmptyState");

            notify(
                "Could not load groups. Check the console for details."
            );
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

    const search = groupState.groupSearch
        .trim()
        .toLowerCase();

    const filtered = groupState.groups.filter(group => {
        return String(group.name || "")
            .toLowerCase()
            .includes(search);
    });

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
                    <span>${escapeHTML(group.lastMessage || `${memberCount} members`)}</span>
                    <small>${memberCount} members</small>
                </div>
            </div>
        `;

        const avatar = card.querySelector(
            ".group-list-avatar"
        );

        loadGroupPhoto(group, avatar);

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

    $("clearGroupSearch")?.addEventListener(
        "click",
        () => {
            input.value = "";
            groupState.groupSearch = "";

            hide("clearGroupSearch");

            renderGroups();

            input.focus();
        }
    );
}


/* ============================================================
   OPEN GROUP CONVERSATION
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

        if (!getGroupMemberIds(group).includes(
            groupState.user.uid
        )) {
            notify("You are not a member of this group.");
            return;
        }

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


/* ============================================================
   CLOSE GROUP CONVERSATION
============================================================ */

function closeGroupConversation() {
    groupState.messageUnsubscribe?.();

    groupState.messageUnsubscribe = null;
    groupState.activeGroup = null;
    groupState.currentMessageCount = 0;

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

    const avatar = $("conversationGroupImage");

    if (avatar) {
        loadGroupPhoto(group, avatar);
    }
}


/* ============================================================
   GROUP MESSAGE LISTENER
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
            if (groupState.activeGroup?.id !== groupId) {
                return;
            }

            hide("groupMessagesLoading");

            const messages = snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }));

            renderGroupMessages(messages);
        },

        error => {
            console.error(
                "Group messages listener:",
                error
            );

            hide("groupMessagesLoading");

            notify("Unable to load group messages.");
        }
    );
}


/* ============================================================
   RENDER GROUP MESSAGES
============================================================ */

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

        if (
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

        if (message.mediaKey) {
            loadMessageMedia(message, wrapper);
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
            placeholder.outerHTML = `
                <a
                    href="${escapeHTML(mediaURL)}"
                    target="_blank"
                    rel="noopener"
                    class="group-message-media"
                >
                    <img
                        src="${escapeHTML(mediaURL)}"
                        alt="Group image"
                        loading="lazy"
                    >
                </a>
            `;
        }

        if (message.type === "video") {
            placeholder.outerHTML = `
                <video
                    class="group-message-video"
                    controls
                    preload="metadata"
                    playsinline
                >
                    <source src="${escapeHTML(mediaURL)}">
                </video>
            `;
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

        await addDoc(
            getGroupMessages(group.id),
            {
                senderId: groupState.user.uid,
                senderName: getName(profile),
                senderUsername: getUsername(profile),
                senderPhoto: getPhoto(profile),

                type: "text",
                text,

                createdAt: serverTimestamp()
            }
        );

        await updateDoc(
            getGroupDocument(group.id),
            {
                lastMessage: text.slice(0, 120),
                lastMessageAt: serverTimestamp(),
                lastSenderId: groupState.user.uid,
                updatedAt: serverTimestamp()
            }
        );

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
   SEND IMAGE / VIDEO MESSAGE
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

        const uploaded = await uploadGroupFile(
            file,
            group.id
        );

        const type = file.type.startsWith("video/")
            ? "video"
            : "image";

        const profile = groupState.profile || {};

        await addDoc(
            getGroupMessages(group.id),
            {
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
            }
        );

        await updateDoc(
            getGroupDocument(group.id),
            {
                lastMessage: type === "image"
                    ? "Photo"
                    : "Video",

                lastMessageAt: serverTimestamp(),
                lastSenderId: groupState.user.uid,
                updatedAt: serverTimestamp()
            }
        );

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
        () => {
            notify("Voice messages are not enabled on this group page yet.");
        }
    );
}


/* ============================================================
   CREATE GROUP MODAL
============================================================ */

function resetCreateGroupModal() {
    groupState.selectedMembers.clear();

    groupState.memberSearchRequestId++;

    if ($("newGroupName")) {
        $("newGroupName").value = "";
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

    if ($("confirmCreateGroupBtn")) {
        $("confirmCreateGroupBtn").textContent =
            "Create group";
    }

    updateCreateGroupButtonState();

    show("createGroupModal");
}

function closeCreateGroupModal() {
    hide("createGroupModal");

    groupState.selectedMembers.clear();
    groupState.addingMembersMode = false;

    groupState.memberSearchRequestId++;

    if ($("confirmCreateGroupBtn")) {
        $("confirmCreateGroupBtn").textContent =
            "Create group";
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

   Each search gets a unique request ID.
   Older requests cannot overwrite newer results.

============================================================ */

async function searchUsers(searchTerm) {
    const term = String(searchTerm || "")
        .trim()
        .toLowerCase();

    const requestId =
        ++groupState.memberSearchRequestId;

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

        // Ignore results from an older search.
        if (
            requestId !== groupState.memberSearchRequestId
        ) {
            return;
        }

        const users = snapshot.docs.map(item => ({
            uid: item.id,
            ...item.data()
        }));

        const existingMemberIds =
            groupState.addingMembersMode
                ? getGroupMemberIds(groupState.activeGroup)
                : [];

        const results = users.filter(user => {
            if (user.uid === groupState.user.uid) {
                return false;
            }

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

        if (
            requestId !== groupState.memberSearchRequestId
        ) {
            return;
        }

        renderMemberSearchResults(results);

    } catch (error) {
        if (
            requestId !== groupState.memberSearchRequestId
        ) {
            return;
        }

        console.error("Search users:", error);

        notify("Unable to search members.");

    } finally {
        if (
            requestId === groupState.memberSearchRequestId
        ) {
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

    if (groupState.selectedMembers.has(user.uid)) {
        return;
    }

    // Prevent selecting people who are already in the group.
    if (
        groupState.addingMembersMode &&
        getGroupMemberIds(groupState.activeGroup).includes(user.uid)
    ) {
        notify("This member is already in the group.");
        return;
    }

    const currentGroupCount =
        groupState.addingMembersMode
            ? getGroupMemberIds(groupState.activeGroup).length
            : 1;

    if (
        currentGroupCount +
        groupState.selectedMembers.size >=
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

    setText(
        "selectedMembersCount",
        String(members.length)
    );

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

            <button
                type="button"
                aria-label="Remove selected member"
            >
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
        // STEP 1: Save the actual group document.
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

        // STEP 2: Upload the optional group photo.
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
                console.error(
                    "Group saved, but photo upload failed:",
                    photoError
                );

                notify(
                    "Group created, but its photo could not be uploaded."
                );
            }
        }

        // STEP 3: Write the system message separately.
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
            console.error(
                "Group saved, but system message failed:",
                messageError
            );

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
        console.error("Create group error:", error);

        if (groupSaved) {
            notify(
                "The group was saved, but another operation failed."
            );

            closeCreateGroupModal();
            await openGroupConversation(groupId);

        } else {
            const code = error.code
                ? ` (${error.code})`
                : "";

            notify(
                `Group could not be created${code}: ${error.message || "Unknown error"}`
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


/* ============================================================
   RENDER GROUP DETAILS
============================================================ */

async function renderGroupDetails() {
    const group = groupState.activeGroup;

    if (!group) return;

    setText(
        "detailsGroupName",
        group.name || "Group"
    );

    setText(
        "detailsGroupMemberCount",
        `${getGroupMemberIds(group).length} members`
    );

    const image = $("detailsGroupImage");

    if (image) {
        loadGroupPhoto(group, image);
    }

    const adminActions = $("groupAdminActions");

    if (adminActions) {
        adminActions.hidden = !isGroupAdmin(group);
    }

    await renderGroupMembers();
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
                const snapshot = await getDoc(
                    getUserDocument(uid)
                );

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
                    ${escapeHTML(getUsername(profile) ? "@" + getUsername(profile) : "")}
                    ${isMemberAdmin ? " · Admin" : ""}
                </small>
            </div>
        `;

        if (
            admin &&
            !isCurrentUser &&
            !isMemberAdmin
        ) {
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

    if (
        Array.isArray(group.adminIds) &&
        group.adminIds.includes(uid)
    ) {
        notify("Another admin cannot be removed here.");
        return;
    }

    if (!confirm(`Remove ${name} from this group?`)) {
        return;
    }

    try {
        await updateDoc(
            getGroupDocument(group.id),
            {
                memberIds: arrayRemove(uid),
                updatedAt: serverTimestamp()
            }
        );

        await addDoc(
            getGroupMessages(group.id),
            {
                senderId: groupState.user.uid,
                senderName: getName(groupState.profile),
                type: "system",
                text: `${name} was removed from the group.`,
                createdAt: serverTimestamp()
            }
        );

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
        getGroupMemberIds(group).length >=
        MAX_GROUP_MEMBERS
    ) {
        notify("This group has reached its member limit.");
        return;
    }

    groupState.addingMembersMode = true;

    resetCreateGroupModal();

    // resetCreateGroupModal clears selected members,
    // but does not change addingMembersMode.

    if ($("newGroupName")) {
        $("newGroupName").value = group.name || "";
    }

    if ($("newGroupName")) {
        $("newGroupName").readOnly = true;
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
        await updateDoc(
            getGroupDocument(group.id),
            {
                memberIds: arrayUnion(...newIds),
                updatedAt: serverTimestamp()
            }
        );

        await addDoc(
            getGroupMessages(group.id),
            {
                senderId: groupState.user.uid,
                senderName: getName(groupState.profile),
                type: "system",
                text: `${newIds.length} member(s) were added to the group.`,
                createdAt: serverTimestamp()
            }
        );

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

    const newName = prompt(
        "Enter the new group name:",
        group.name || ""
    );

    if (newName === null) return;

    const name = newName.trim();

    if (!name) {
        notify("Group name cannot be empty.");
        return;
    }

    try {
        await updateDoc(
            getGroupDocument(group.id),
            {
                name,
                updatedAt: serverTimestamp()
            }
        );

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

        const uploaded = await uploadGroupFile(
            file,
            group.id
        );

        await updateDoc(
            getGroupDocument(group.id),
            {
                photoKey: uploaded.key,
                updatedAt: serverTimestamp()
            }
        );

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

                if (file) {
                    editGroupPhoto(file);
                }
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

    if (!["audio", "video"].includes(type)) {
        return;
    }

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

    // Bind buttons immediately.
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
        console.error(
            "Group initialization error:",
            error
        );

        hide("groupsLoading");

        setText(
            "groupsEmptyTitle",
            "Something went wrong"
        );

        setText(
            "groupsEmptyDescription",
            error.message ||
            "Unable to initialize groups."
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

    groupState.initialized = false;

    await initializeGroups(user);
});


/* ============================================================
   PAGE EXIT CLEANUP
============================================================ */

window.addEventListener("beforeunload", () => {
    stopAllListeners();

    clearGroupMediaCache();

    if (groupState.searchTimer) {
        clearTimeout(groupState.searchTimer);
    }
});
