
/* ============================================================
   IQRANIX — AGORA CALLING
   Complete replacement JavaScript
   Firebase SDK 12.17.1
   Agora RTC SDK 4.23.4

   FEATURES
   - Private audio calls
   - Private video calls
   - Group audio calls
   - Group video calls
   - Maximum 10 participants
   - Incoming call invitations
   - Mute / unmute
   - Camera on / off
   - Speaker control
   - Participant management
   - Firestore call synchronization
   - Secure Agora tokens from Cloudflare Worker

   FIRESTORE
   groupCalls/{callId}
   groupCalls/{callId}/participants/{uid}

   IMPORTANT FIXES
   - Fixed the starting-state self-blocking bug.
   - Added duplicate-call protection.
   - Improved failed-connection cleanup.
   - Preserved existing calling API and button IDs.
============================================================ */

import { auth, db } from "./firebase-config.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    doc,
    getDoc,
    collection,
    query,
    where,
    onSnapshot,
    writeBatch,
    updateDoc,
    arrayRemove,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

import AgoraRTC from
    "https://esm.sh/agora-rtc-sdk-ng@4.23.4";

/* ============================================================
   CONFIGURATION
============================================================ */

const AGORA_WORKER_URL =
    "https://iqranix-agora-token.athmanbilal16.workers.dev";

const AGORA_APP_ID =
    "7b0393a2dc4d4af98dc4fcbfb3c0d43f";

const MAX_GROUP_PARTICIPANTS = 10;

const $ = id => document.getElementById(id);

const callState = {
    user: null,
    profile: null,

    client: null,

    localAudioTrack: null,
    localVideoTrack: null,

    remoteUsers: new Map(),
    participantTiles: new Map(),

    activeCall: null,
    activeCallId: null,
    activeCallRole: null,
    activeCallContact: null,

    pendingIncomingCall: null,

    callListener: null,
    participantListener: null,
    ownParticipantListener: null,
    incomingListener: null,

    invitationWatchers: new Map(),

    timer: null,
    startedAt: 0,

    muted: false,
    cameraEnabled: true,
    speakerEnabled: true,

    starting: false,
    cleaningUp: false,
    initialized: false,
    buttonsBound: false
};

/* ============================================================
   HELPERS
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

function getName(profile) {
    return profile?.displayName ||
        profile?.name ||
        profile?.username ||
        "IQRANIX Member";
}

function getPhoto(profile) {
    return profile?.photoURL ||
        profile?.photoUrl ||
        profile?.avatar ||
        "";
}

function initials(name = "") {
    return String(name)
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map(part => part[0]?.toUpperCase() || "")
        .join("") || "?";
}

function notify(message) {
    const container = $("toastContainer");

    if (!container) {
        console.log("[IQRANIX Calls]", message);
        return;
    }

    const element = document.createElement("div");
    element.className = "toast";
    element.textContent = message;

    container.appendChild(element);

    setTimeout(() => element.remove(), 3500);
}

function participantRef(callId, uid) {
    return doc(
        db,
        "groupCalls",
        callId,
        "participants",
        uid
    );
}

function callRef(callId) {
    return doc(db, "groupCalls", callId);
}

function isHost() {
    return callState.activeCall?.hostId === callState.user?.uid;
}

function getCallTypeLabel(type) {
    return type === "video" ? "VIDEO CALL" : "AUDIO CALL";
}

function getActiveConversationContact() {
    return window.IQRANIX_ACTIVE_CONTACT || null;
}

/* ============================================================
   TOKEN REQUEST
============================================================ */

async function requestAgoraToken(callId) {
    if (!callState.user) {
        throw new Error("Please sign in first.");
    }

    const firebaseToken =
        await callState.user.getIdToken();

    const response = await fetch(
        `${AGORA_WORKER_URL}/token`,
        {
            method: "POST",

            headers: {
                Authorization: `Bearer ${firebaseToken}`,
                "Content-Type": "application/json"
            },

            body: JSON.stringify({ callId })
        }
    );

    let result;

    try {
        result = await response.json();
    } catch {
        throw new Error(
            "The Agora service returned an invalid response."
        );
    }

    if (!response.ok || !result.success) {
        throw new Error(
            result.error ||
            result.message ||
            "Unable to obtain Agora access."
        );
    }

    if (
        !result.token ||
        !result.channelName ||
        result.uid === undefined ||
        result.uid === null
    ) {
        throw new Error(
            "Agora Worker did not return all required credentials."
        );
    }

    if (String(result.appId) !== AGORA_APP_ID) {
        throw new Error(
            "Agora App ID does not match the configured project."
        );
    }

    return {
        token: result.token,
        channelName: result.channelName,
        uid: Number(result.uid),
        appId: result.appId
    };
}

/* ============================================================
   CREATE PRIVATE OR GROUP CALL

   IMPORTANT:
   Do NOT check callState.starting here.
   The calling functions set starting=true before calling
   this function. Checking it here blocks the same call.
============================================================ */

async function createCall({
    participantIds,
    type = "audio",
    conversationId = null,
    maxParticipants = 2
}) {
    if (!callState.user) {
        throw new Error("Please sign in first.");
    }

    // Only block an actual active call.
    if (
        callState.activeCallId ||
        callState.client
    ) {
        throw new Error(
            "You already have a call in progress."
        );
    }

    if (!Array.isArray(participantIds)) {
        throw new Error("Please select the call participants.");
    }

    const uniqueIds = [
        ...new Set(
            participantIds.filter(uid =>
                typeof uid === "string" &&
                uid.trim() &&
                uid !== callState.user.uid
            )
        )
    ];

    if (!uniqueIds.length) {
        throw new Error("No participants were selected.");
    }

    const allIds = [
        callState.user.uid,
        ...uniqueIds
    ];

    if (
        !Number.isInteger(maxParticipants) ||
        maxParticipants < 2 ||
        maxParticipants > MAX_GROUP_PARTICIPANTS
    ) {
        throw new Error("Invalid call participant limit.");
    }

    if (allIds.length > maxParticipants) {
        throw new Error(
            `This call supports up to ${maxParticipants} participants.`
        );
    }

    if (!["audio", "video"].includes(type)) {
        throw new Error("Invalid call type.");
    }

    const reference = doc(collection(db, "groupCalls"));
    const id = reference.id;

    const batch = writeBatch(db);

    batch.set(reference, {
        hostId: callState.user.uid,
        roomName: `iqranix_${id}`,
        type,
        status: "waiting",
        maxParticipants,
        participantIds: allIds,
        conversationId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
    });

    batch.set(
        participantRef(id, callState.user.uid),
        {
            uid: callState.user.uid,
            status: "joined"
        }
    );

    uniqueIds.forEach(uid => {
        batch.set(
            participantRef(id, uid),
            {
                uid,
                status: "invited"
            }
        );
    });

    await batch.commit();

    return {
        id,
        hostId: callState.user.uid,
        roomName: `iqranix_${id}`,
        type,
        status: "waiting",
        maxParticipants,
        participantIds: allIds,
        conversationId
    };
}

/* ============================================================
   PRIVATE CALL
============================================================ */

async function startPrivateCall(type) {
    if (
        callState.activeCallId ||
        callState.client ||
        callState.starting
    ) {
        notify("You already have a call in progress.");
        return;
    }

    const contact = getActiveConversationContact();

    if (!contact?.uid) {
        notify("Open a conversation first.");
        return;
    }

    if (contact.uid === callState.user?.uid) {
        notify("You cannot call your own account.");
        return;
    }

    let createdCall = null;

    callState.starting = true;
    callState.activeCallContact = contact;

    try {
        createdCall = await createCall({
            participantIds: [contact.uid],
            type,
            conversationId:
                window.IQRANIX_ACTIVE_CONVERSATION_ID || null,
            maxParticipants: 2
        });

        await joinCall(
            createdCall.id,
            createdCall,
            "host"
        );

    } catch (error) {
        console.error("Agora private call:", error);

        if (createdCall?.id) {
            try {
                await updateDoc(
                    callRef(createdCall.id),
                    {
                        status: "ended",
                        endReason: "connection_failed",
                        endedAt: serverTimestamp(),
                        updatedAt: serverTimestamp()
                    }
                );
            } catch (updateError) {
                console.warn(
                    "Could not close failed private call:",
                    updateError
                );
            }
        }

        notify(
            error.message ||
            "Unable to start the call."
        );

        await cleanupCall();

    } finally {
        callState.starting = false;
    }
}

/* ============================================================
   PUBLIC GROUP CALL API
============================================================ */

async function startGroupCall({
    participantIds,
    type = "audio",
    groupId = null
}) {
    if (
        callState.activeCallId ||
        callState.client ||
        callState.starting
    ) {
        notify("You already have a call in progress.");
        return null;
    }

    callState.starting = true;
    callState.activeCallContact = null;

    let createdCall = null;

    try {
        createdCall = await createCall({
            participantIds,
            type,
            conversationId: groupId,
            maxParticipants: MAX_GROUP_PARTICIPANTS
        });

        await joinCall(
            createdCall.id,
            createdCall,
            "host"
        );

        return createdCall.id;

    } catch (error) {
        console.error("Agora group call:", error);

        if (createdCall?.id) {
            try {
                await updateDoc(
                    callRef(createdCall.id),
                    {
                        status: "ended",
                        endReason: "connection_failed",
                        endedAt: serverTimestamp(),
                        updatedAt: serverTimestamp()
                    }
                );
            } catch (updateError) {
                console.warn(
                    "Could not close failed group call:",
                    updateError
                );
            }
        }

        notify(
            error.message ||
            "Unable to start group call."
        );

        await cleanupCall();

        return null;

    } finally {
        callState.starting = false;
    }
}

/* ============================================================
   PARTICIPANT TILE
============================================================ */

function createParticipantTile(
    uid,
    name,
    isLocal = false
) {
    const grid = $("callParticipantsGrid");

    if (!grid) return null;

    const key = String(uid);

    let tile = callState.participantTiles.get(key);

    if (tile) return tile;

    tile = document.createElement("div");

    tile.className = "livekit-participant-tile";
    tile.dataset.uid = key;

    tile.innerHTML = `
        <div class="participant-avatar">
            ${escapeHTML(initials(name))}
        </div>

        <div class="participant-name">
            ${escapeHTML(isLocal ? "You" : name)}
        </div>
    `;

    grid.appendChild(tile);

    callState.participantTiles.set(key, tile);

    return tile;
}

function removeParticipantTile(uid) {
    const key = String(uid);

    const tile = callState.participantTiles.get(key);

    if (tile) {
        tile.querySelectorAll("video").forEach(video => {
            video.srcObject = null;
        });

        tile.innerHTML = "";
        tile.remove();

        callState.participantTiles.delete(key);
    }

    callState.remoteUsers.delete(key);

    renderParticipantCount();
}

/* ============================================================
   LOCAL MEDIA
============================================================ */

async function createLocalMedia(type) {
    const audioTrack =
        await AgoraRTC.createMicrophoneAudioTrack({
            encoderConfig: "speech_standard"
        });

    callState.localAudioTrack = audioTrack;

    const tracks = [audioTrack];

    if (type === "video") {
        try {
            const videoTrack =
                await AgoraRTC.createCameraVideoTrack({
                    encoderConfig: "480p_1"
                });

            callState.localVideoTrack = videoTrack;
            tracks.push(videoTrack);

        } catch (error) {
            audioTrack.close();
            callState.localAudioTrack = null;

            throw new Error(
                "Camera could not be started. Check camera permission and try again."
            );
        }
    }

    return tracks;
}

function renderLocalParticipant() {
    if (!callState.localVideoTrack) return;

    const uid = callState.user.uid;

    const tile = createParticipantTile(
        uid,
        "You",
        true
    );

    if (!tile) return;

    const avatar = tile.querySelector(".participant-avatar");

    if (avatar) {
        avatar.style.display = "none";
    }

    const videoContainer = document.createElement("div");

    videoContainer.className = "local-call-video";
    videoContainer.style.width = "100%";
    videoContainer.style.height = "100%";

    tile.prepend(videoContainer);

    callState.localVideoTrack.play(videoContainer);
}

/* ============================================================
   REMOTE MEDIA
============================================================ */

async function handleUserPublished(user, mediaType) {
    const client = callState.client;

    if (!client) return;

    try {
        await client.subscribe(user, mediaType);

        const uid = String(user.uid);

        callState.remoteUsers.set(uid, user);

        const tile = createParticipantTile(
            uid,
            `Participant ${uid}`
        );

        if (mediaType === "audio" && user.audioTrack) {
            user.audioTrack.play();

            user.audioTrack.setVolume(
                callState.speakerEnabled ? 100 : 0
            );
        }

        if (
            mediaType === "video" &&
            user.videoTrack &&
            tile
        ) {
            const avatar = tile.querySelector(
                ".participant-avatar"
            );

            if (avatar) {
                avatar.style.display = "none";
            }

            // Avoid creating duplicate video containers.
            let videoContainer = tile.querySelector(
                ".remote-call-video"
            );

            if (!videoContainer) {
                videoContainer = document.createElement("div");
                videoContainer.className = "remote-call-video";
                videoContainer.style.width = "100%";
                videoContainer.style.height = "100%";
                tile.prepend(videoContainer);
            }

            user.videoTrack.play(videoContainer);
        }

        setText("callStatus", "Connected");

        startCallTimer();
        renderParticipantCount();
        stopRingtones();

    } catch (error) {
        console.error("Agora remote subscription:", error);
    }
}

function handleUserUnpublished(user, mediaType) {
    const uid = String(user.uid);

    if (mediaType === "video") {
        const tile = callState.participantTiles.get(uid);

        if (tile) {
            tile.querySelectorAll("video").forEach(
                video => video.remove()
            );

            const avatar = tile.querySelector(
                ".participant-avatar"
            );

            if (avatar) {
                avatar.style.display = "";
            }
        }
    }
}

function handleUserLeft(user) {
    removeParticipantTile(user.uid);

    const client = callState.client;

    if (client && client.remoteUsers.length === 0) {
        setText(
            "callStatus",
            "Waiting for participants..."
        );
    }
}

/* ============================================================
   AGORA CLIENT EVENTS
============================================================ */

function bindAgoraEvents(client) {
    client.on("user-published", handleUserPublished);

    client.on("user-unpublished", handleUserUnpublished);

    client.on("user-left", handleUserLeft);

    client.on(
        "connection-state-change",
        (currentState, previousState, reason) => {
            console.log(
                "Agora connection:",
                previousState,
                "→",
                currentState,
                reason
            );

            if (currentState === "CONNECTED") {
                setText("callStatus", "Connected");
            }

            if (currentState === "RECONNECTING") {
                setText("callStatus", "Reconnecting...");
            }

            if (
                currentState === "DISCONNECTED" &&
                !callState.cleaningUp
            ) {
                notify("Call connection was interrupted.");
                cleanupCall();
            }
        }
    );

    client.on("exception", error => {
        console.warn("Agora exception:", error);
    });
}

/* ============================================================
   JOIN AGORA CHANNEL
============================================================ */

async function joinCall(callId, call, role) {
    if (callState.client) {
        throw new Error("Another call is already connected.");
    }

    callState.activeCallId = callId;
    callState.activeCall = call;
    callState.activeCallRole = role;
    callState.cleaningUp = false;

    callState.muted = false;
    callState.cameraEnabled = true;
    callState.speakerEnabled = true;

    show("callOverlay");
    hide("incomingCallOverlay");

    setText("callTypeLabel", getCallTypeLabel(call.type));
    setText("callStatus", "Connecting securely...");
    setText("callDuration", "00:00");

    setText(
        "callParticipantName",
        callState.activeCallContact?.displayName ||
        callState.activeCallContact?.name ||
        callState.activeCallContact?.username ||
        callState.profile?.displayName ||
        getName(callState.profile)
    );

    setText(
        "callAvatar",
        initials(getName(callState.profile))
    );

    setText("callParticipantCount", "1 participant");

    // Request token for this exact call.
    const credentials = await requestAgoraToken(callId);

    // Create Agora RTC client.
    const client = AgoraRTC.createClient({
        mode: "rtc",
        codec: "vp8"
    });

    callState.client = client;

    bindAgoraEvents(client);

    // Join channel.
    await client.join(
        credentials.appId,
        credentials.channelName,
        credentials.token,
        credentials.uid
    );

    // Create local microphone and optional camera.
    const localTracks = await createLocalMedia(call.type);

    // Publish local tracks.
    await client.publish(localTracks);

    if (call.type === "video") {
        renderLocalParticipant();
    } else {
        createParticipantTile(
            callState.user.uid,
            "You",
            true
        );
    }

    // Update Firestore membership.
    if (role === "host") {
        await updateDoc(
            callRef(callId),
            {
                status: "active",
                updatedAt: serverTimestamp()
            }
        );
    } else {
        await updateDoc(
            participantRef(callId, callState.user.uid),
            {
                status: "joined",
                joinedAt: serverTimestamp()
            }
        );
    }

    listenToActiveCall(callId);
    listenToCallParticipants(callId);
    listenToOwnParticipant(callId);

    renderParticipantCount();

    if (client.remoteUsers.length > 0) {
        setText("callStatus", "Connected");
        startCallTimer();
    } else {
        setText("callStatus", "Waiting for participants...");
    }

    console.log(
        "IQRANIX connected to Agora:",
        credentials.channelName
    );
}

/* ============================================================
   PARTICIPANT COUNT
============================================================ */

function renderParticipantCount() {
    const remoteCount =
        callState.client?.remoteUsers?.length || 0;

    const count = remoteCount + 1;

    setText(
        "callParticipantCount",
        `${count} ${count === 1 ? "participant" : "participants"}`
    );

    setText("callLiveIndicator", "LIVE");
}

/* ============================================================
   FIRESTORE ACTIVE CALL LISTENER
============================================================ */

function listenToActiveCall(callId) {
    callState.callListener?.();

    callState.callListener = onSnapshot(
        callRef(callId),

        snapshot => {
            if (!snapshot.exists()) {
                cleanupCall();
                return;
            }

            const updated = snapshot.data();

            callState.activeCall = updated;

            if (updated.status === "ended") {
                notify("The call has ended.");
                cleanupCall();
                return;
            }

            if (
                !updated.participantIds?.includes(
                    callState.user.uid
                )
            ) {
                notify(
                    "You are no longer a participant in this call."
                );

                cleanupCall();
            }
        },

        error => {
            console.error("Active call listener:", error);
        }
    );
}

/* ============================================================
   PARTICIPANT LISTENER
============================================================ */

function listenToCallParticipants(callId) {
    callState.participantListener?.();

    callState.participantListener = onSnapshot(
        collection(
            db,
            "groupCalls",
            callId,
            "participants"
        ),

        snapshot => {
            renderParticipantManagement(snapshot.docs);
        },

        error => {
            console.error("Participant listener:", error);
        }
    );
}

/* ============================================================
   OWN PARTICIPANT STATUS
============================================================ */

function listenToOwnParticipant(callId) {
    callState.ownParticipantListener?.();

    callState.ownParticipantListener = onSnapshot(
        participantRef(callId, callState.user.uid),

        snapshot => {
            if (!snapshot.exists()) {
                cleanupCall();
                return;
            }

            const participant = snapshot.data();

            if (
                ["removed", "left", "declined"].includes(
                    participant.status
                ) &&
                callState.activeCallId === callId
            ) {
                notify("You are no longer in this call.");
                cleanupCall();
            }
        },

        error => {
            console.error("Own participant listener:", error);
        }
    );
}

/* ============================================================
   PARTICIPANT MANAGEMENT
============================================================ */

function renderParticipantManagement(documents) {
    const container = $("callParticipantList");

    if (!container) return;

    container.innerHTML = "";

    documents.forEach(item => {
        const participant = item.data();
        const uid = item.id;

        const row = document.createElement("div");

        row.className = "call-participant-row";

        const name =
            uid === callState.user.uid
                ? "You"
                : uid;

        row.innerHTML = `
            <div>
                <strong>${escapeHTML(name)}</strong>
                <small>
                    ${escapeHTML(participant.status || "invited")}
                </small>
            </div>
        `;

        if (
            isHost() &&
            uid !== callState.user.uid &&
            participant.status !== "removed"
        ) {
            const button = document.createElement("button");

            button.className = "remove-participant-button";
            button.type = "button";
            button.textContent = "Remove";

            button.addEventListener("click", () => {
                removeCallParticipant(uid, participant.status);
            });

            row.appendChild(button);
        }

        container.appendChild(row);
    });
}

async function removeCallParticipant(uid, previousStatus) {
    if (!isHost() || !callState.activeCallId) return;

    if (!confirm("Remove this participant from the call?")) {
        return;
    }

    const id = callState.activeCallId;

    const batch = writeBatch(db);

    batch.update(
        participantRef(id, uid),
        {
            status: "removed",
            removedAt: serverTimestamp()
        }
    );

    batch.update(
        callRef(id),
        {
            participantIds: arrayRemove(uid),
            updatedAt: serverTimestamp()
        }
    );

    try {
        await batch.commit();

        notify(
            previousStatus === "joined"
                ? "Participant removal requested."
                : "Participant removed."
        );
    } catch (error) {
        console.error("Remove participant:", error);
        notify("Unable to remove participant.");
    }
}

/* ============================================================
   INCOMING CALLS
============================================================ */

function listenForIncomingCalls() {
    callState.incomingListener?.();

    const incomingQuery = query(
        collection(db, "groupCalls"),
        where(
            "participantIds",
            "array-contains",
            callState.user.uid
        )
    );

    callState.incomingListener = onSnapshot(
        incomingQuery,

        snapshot => {
            const found = new Set();

            snapshot.docs.forEach(item => {
                const call = {
                    id: item.id,
                    ...item.data()
                };

                found.add(call.id);

                if (
                    call.status === "ended" ||
                    !call.participantIds?.includes(
                        callState.user.uid
                    )
                ) {
                    stopInvitationWatcher(call.id);
                    return;
                }

                watchInvitation(call);
            });

            for (const [id] of callState.invitationWatchers) {
                if (!found.has(id)) {
                    stopInvitationWatcher(id);
                }
            }
        },

        error => {
            console.error("Incoming Agora calls:", error);
        }
    );
}

function watchInvitation(call) {
    if (callState.invitationWatchers.has(call.id)) {
        return;
    }

    // Watch both the call document and the participant document
    // so an ended call cannot leave a stale invitation visible.
    let latestCall = call;

    const unsubscribeCall = onSnapshot(
        callRef(call.id),
        snapshot => {
            if (!snapshot.exists()) {
                stopInvitationWatcher(call.id);
                return;
            }

            latestCall = {
                id: snapshot.id,
                ...snapshot.data()
            };

            if (
                latestCall.status === "ended" ||
                !latestCall.participantIds?.includes(
                    callState.user.uid
                )
            ) {
                stopInvitationWatcher(call.id);

                if (
                    callState.pendingIncomingCall?.id === call.id
                ) {
                    callState.pendingIncomingCall = null;
                    hide("incomingCallOverlay");
                    stopRingtones();
                }
            }
        },
        error => {
            console.error("Invitation call watcher:", error);
        }
    );

    const unsubscribeParticipant = onSnapshot(
        participantRef(call.id, callState.user.uid),

        async snapshot => {
            if (!snapshot.exists()) return;

            const participant = snapshot.data();

            if (
                participant.status === "invited" &&
                ["waiting", "active"].includes(latestCall.status) &&
                !callState.activeCallId &&
                !callState.pendingIncomingCall
            ) {
                await showIncomingCall(latestCall);
            }

            if (
                participant.status === "removed" &&
                callState.activeCallId === call.id
            ) {
                notify("You were removed from the call.");
                cleanupCall();
            }
        },

        error => {
            console.error("Invitation participant watcher:", error);
        }
    );

    callState.invitationWatchers.set(
        call.id,
        () => {
            unsubscribeCall();
            unsubscribeParticipant();
        }
    );
}

function stopInvitationWatcher(callId) {
    const unsubscribe =
        callState.invitationWatchers.get(callId);

    if (unsubscribe) {
        unsubscribe();
        callState.invitationWatchers.delete(callId);
    }
}

/* ============================================================
   SHOW INCOMING CALL
============================================================ */

async function showIncomingCall(call) {
    if (
        callState.pendingIncomingCall ||
        callState.activeCallId ||
        callState.starting
    ) {
        return;
    }

    const hostSnapshot = await getDoc(
        doc(db, "users", call.hostId)
    );

    const host = hostSnapshot.exists()
        ? hostSnapshot.data()
        : {};

    // Recheck state after the asynchronous profile lookup.
    if (
        callState.pendingIncomingCall ||
        callState.activeCallId ||
        callState.starting
    ) {
        return;
    }

    const name = getName(host);

    callState.pendingIncomingCall = {
        ...call,
        hostName: name
    };

    setText("incomingCallerName", name);

    setText(
        "incomingCallType",
        `${call.type === "video" ? "Video" : "Audio"} call`
    );

    show("incomingCallOverlay");

    const ringtone = $("iqranixIncomingRingtone");

    if (ringtone?.src) {
        ringtone.play().catch(() => {});
    }
}

/* ============================================================
   ACCEPT INCOMING CALL
============================================================ */

async function acceptIncomingCall() {
    const call = callState.pendingIncomingCall;

    if (!call) return;

    if (
        callState.starting ||
        callState.activeCallId ||
        callState.client
    ) {
        return;
    }

    callState.starting = true;

    try {
        stopRingtones();

        callState.activeCallContact = {
            uid: call.hostId,
            displayName: call.hostName
        };

        hide("incomingCallOverlay");

        await joinCall(
            call.id,
            call,
            "participant"
        );

        callState.pendingIncomingCall = null;

    } catch (error) {
        console.error("Accept Agora call:", error);

        // If joining fails, do not leave the user marked as joined.
        try {
            await updateDoc(
                participantRef(call.id, callState.user.uid),
                {
                    status: "left",
                    leftAt: serverTimestamp()
                }
            );
        } catch (statusError) {
            console.warn("Could not update failed join status:", statusError);
        }

        notify(
            error.message ||
            "Unable to join this call."
        );

        await cleanupCall();

        callState.pendingIncomingCall = null;

        hide("incomingCallOverlay");

    } finally {
        callState.starting = false;
    }
}

/* ============================================================
   DECLINE INCOMING CALL
============================================================ */

async function declineIncomingCall() {
    const call = callState.pendingIncomingCall;

    stopRingtones();
    hide("incomingCallOverlay");

    if (!call) return;

    try {
        await updateDoc(
            participantRef(call.id, callState.user.uid),
            {
                status: "declined",
                declinedAt: serverTimestamp()
            }
        );
    } catch (error) {
        console.error("Decline call:", error);
        notify("Unable to decline this call.");
    }

    callState.pendingIncomingCall = null;
}

/* ============================================================
   RINGTONE HELPERS
============================================================ */

function stopRingtones() {
    [
        $("iqranixIncomingRingtone"),
        $("iqranixOutgoingRingback")
    ].forEach(audio => {
        if (!audio) return;

        audio.pause();

        try {
            audio.currentTime = 0;
        } catch {}
    });
}

/* ============================================================
   MUTE / UNMUTE
============================================================ */

async function toggleCallMute() {
    const track = callState.localAudioTrack;

    if (!track) return;

    try {
        callState.muted = !callState.muted;

        await track.setEnabled(!callState.muted);

        const label =
            $("muteCallButton")?.querySelector("span");

        if (label) {
            label.textContent =
                callState.muted ? "Unmute" : "Mute";
        }

        $("muteCallButton")?.classList.toggle(
            "active",
            callState.muted
        );

    } catch (error) {
        console.error(error);
        notify("Unable to change microphone settings.");
    }
}

/* ============================================================
   CAMERA CONTROL
============================================================ */

async function toggleCallCamera() {
    const track = callState.localVideoTrack;

    if (!track) {
        notify(
            "Camera is not available in this audio call."
        );
        return;
    }

    try {
        callState.cameraEnabled = !callState.cameraEnabled;

        await track.setEnabled(callState.cameraEnabled);

        const label =
            $("cameraCallButton")?.querySelector("span");

        if (label) {
            label.textContent =
                callState.cameraEnabled
                    ? "Camera"
                    : "Camera off";
        }

        $("cameraCallButton")?.classList.toggle(
            "active",
            !callState.cameraEnabled
        );

    } catch (error) {
        console.error(error);
        notify("Unable to change camera settings.");
    }
}

/* ============================================================
   SPEAKER CONTROL

   This controls remote playback volume.
   It does not force the phone's physical speaker route.
============================================================ */

async function toggleCallSpeaker() {
    callState.speakerEnabled = !callState.speakerEnabled;

    callState.remoteUsers.forEach(user => {
        if (user.audioTrack) {
            user.audioTrack.setVolume(
                callState.speakerEnabled ? 100 : 0
            );
        }
    });

    const label =
        $("speakerCallButton")?.querySelector("span");

    if (label) {
        label.textContent =
            callState.speakerEnabled
                ? "Speaker"
                : "Muted";
    }

    $("speakerCallButton")?.classList.toggle(
        "active",
        !callState.speakerEnabled
    );
}

/* ============================================================
   CALL TIMER
============================================================ */

function startCallTimer() {
    if (callState.timer) return;

    callState.startedAt = Date.now();

    callState.timer = setInterval(() => {
        const seconds = Math.floor(
            (Date.now() - callState.startedAt) / 1000
        );

        const minutes = String(
            Math.floor(seconds / 60)
        ).padStart(2, "0");

        const remaining = String(
            seconds % 60
        ).padStart(2, "0");

        setText(
            "callDuration",
            `${minutes}:${remaining}`
        );

    }, 1000);
}

/* ============================================================
   END CALL
============================================================ */

async function endCall() {
    const id = callState.activeCallId;

    if (!id) {
        await cleanupCall();
        return;
    }

    try {
        if (isHost()) {
            await updateDoc(
                callRef(id),
                {
                    status: "ended",
                    endedAt: serverTimestamp(),
                    updatedAt: serverTimestamp()
                }
            );
        } else {
            await updateDoc(
                participantRef(id, callState.user.uid),
                {
                    status: "left",
                    leftAt: serverTimestamp()
                }
            );
        }

    } catch (error) {
        console.error("End call update:", error);
    }

    await cleanupCall();
}

/* ============================================================
   CLEANUP
============================================================ */

async function cleanupCall() {
    if (callState.cleaningUp) return;

    callState.cleaningUp = true;

    stopRingtones();

    // Stop Firestore listeners.
    callState.callListener?.();
    callState.callListener = null;

    callState.participantListener?.();
    callState.participantListener = null;

    callState.ownParticipantListener?.();
    callState.ownParticipantListener = null;

    // Stop timer.
    if (callState.timer) {
        clearInterval(callState.timer);
        callState.timer = null;
    }

    // Detach client reference before leaving.
    const client = callState.client;
    callState.client = null;

    // Stop and close microphone.
    if (callState.localAudioTrack) {
        try {
            callState.localAudioTrack.stop();
            callState.localAudioTrack.close();
        } catch {}

        callState.localAudioTrack = null;
    }

    // Stop and close camera.
    if (callState.localVideoTrack) {
        try {
            callState.localVideoTrack.stop();
            callState.localVideoTrack.close();
        } catch {}

        callState.localVideoTrack = null;
    }

    // Leave Agora channel.
    if (client) {
        try {
            await client.leave();
        } catch (error) {
            console.warn("Agora leave:", error);
        }
    }

    // Clear remote users.
    callState.remoteUsers.clear();

    // Remove participant tiles.
    callState.participantTiles.forEach(tile => {
        tile.querySelectorAll("video").forEach(video => {
            video.srcObject = null;
        });

        tile.innerHTML = "";
        tile.remove();
    });

    callState.participantTiles.clear();

    if ($("callParticipantsGrid")) {
        $("callParticipantsGrid").innerHTML = "";
    }

    if ($("callRemoteAudioContainer")) {
        $("callRemoteAudioContainer").innerHTML = "";
    }

    if ($("localVideo")) {
        $("localVideo").srcObject = null;
    }

    if ($("remoteVideo")) {
        $("remoteVideo").srcObject = null;
    }

    hide("callOverlay");
    hide("incomingCallOverlay");
    hide("callParticipantManagement");

    setText("callDuration", "00:00");
    setText("callStatus", "Connecting...");
    setText("callParticipantCount", "0 participants");

    // Reset all active-call state.
    callState.activeCall = null;
    callState.activeCallId = null;
    callState.activeCallRole = null;
    callState.activeCallContact = null;

    callState.pendingIncomingCall = null;

    callState.muted = false;
    callState.cameraEnabled = true;
    callState.speakerEnabled = true;

    callState.cleaningUp = false;
}

/* ============================================================
   BUTTON EVENT HANDLING
   Capture phase prevents old call handlers firing.
============================================================ */

function bindCallButtons() {
    if (callState.buttonsBound) return;

    callState.buttonsBound = true;

    document.addEventListener(
        "click",
        event => {
            const button = event.target.closest(
                "#voiceCallButton, " +
                "#videoCallButton, " +
                "#endCallButton, " +
                "#muteCallButton, " +
                "#speakerCallButton, " +
                "#cameraCallButton, " +
                "#acceptCallButton, " +
                "#declineCallButton, " +
                "#showCallParticipantsButton, " +
                "#closeCallParticipants, " +
                "#minimizeCallButton"
            );

            if (!button) return;

            event.preventDefault();
            event.stopImmediatePropagation();

            switch (button.id) {
                case "voiceCallButton":
                    startPrivateCall("audio");
                    break;

                case "videoCallButton":
                    startPrivateCall("video");
                    break;

                case "endCallButton":
                    endCall();
                    break;

                case "muteCallButton":
                    toggleCallMute();
                    break;

                case "speakerCallButton":
                    toggleCallSpeaker();
                    break;

                case "cameraCallButton":
                    toggleCallCamera();
                    break;

                case "acceptCallButton":
                    acceptIncomingCall();
                    break;

                case "declineCallButton":
                    declineIncomingCall();
                    break;

                case "showCallParticipantsButton":
                    show("callParticipantManagement");
                    break;

                case "closeCallParticipants":
                    hide("callParticipantManagement");
                    break;

                case "minimizeCallButton":
                    notify("Your call is still active.");
                    break;
            }
        },
        true
    );
}

/* ============================================================
   INITIALIZATION
============================================================ */

onAuthStateChanged(auth, async user => {
    if (!user) {
        callState.incomingListener?.();
        callState.incomingListener = null;

        callState.invitationWatchers.forEach(unsubscribe => {
            unsubscribe();
        });

        callState.invitationWatchers.clear();

        if (
            callState.client ||
            callState.activeCallId
        ) {
            await cleanupCall();
        }

        callState.initialized = false;
        callState.user = null;
        callState.profile = null;

        return;
    }

    if (
        callState.initialized &&
        callState.user?.uid === user.uid
    ) {
        return;
    }

    callState.initialized = true;
    callState.user = user;

    try {
        const profileSnapshot = await getDoc(
            doc(db, "users", user.uid)
        );

        if (profileSnapshot.exists()) {
            callState.profile = profileSnapshot.data();
        }

    } catch (error) {
        console.warn("Call profile:", error);
    }

    bindCallButtons();
    listenForIncomingCalls();

    console.log(
        "IQRANIX Agora calling initialized."
    );
});

/* ============================================================
   PUBLIC API
   Compatible with existing IQRANIX group interface.
============================================================ */

window.IQRANIXCalls = {
    startGroupCall,
    startPrivateCall,
    endCall,

    getActiveCall: () =>
        callState.activeCall,

    getActiveCallId: () =>
        callState.activeCallId
};

/* ============================================================
   PAGE CLEANUP
============================================================ */

window.addEventListener("beforeunload", () => {
    callState.incomingListener?.();
    callState.callListener?.();
    callState.participantListener?.();
    callState.ownParticipantListener?.();

    callState.invitationWatchers.forEach(unsubscribe => {
        unsubscribe();
    });

    callState.invitationWatchers.clear();

    if (callState.timer) {
        clearInterval(callState.timer);
    }

    try {
        callState.localAudioTrack?.close();
        callState.localVideoTrack?.close();

        callState.client?.leave();
    } catch (error) {
        console.warn("Agora page cleanup:", error);
    }
});
