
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

import {
    Room,
    RoomEvent,
    Track,
    LocalAudioTrack
} from "https://cdn.jsdelivr.net/npm/livekit-client@2.25.0/+esm";

import {
    KrispNoiseFilter,
    isKrispNoiseFilterSupported
} from "./iqranix-krisp.bundle.js";


/* =========================================================
   IQRANIX LIVEKIT CALLING
   One-to-one + Group Audio/Video
   Maximum group participants: 10

   AUDIO IMPROVEMENTS:
   - WebRTC echo cancellation
   - Krisp noise cancellation
   - Browser noise suppression fallback
   - Automatic gain control
   - Track-ID-based remote audio management
   - Improved audio playback recovery
   - Microphone diagnostics
========================================================= */

const LIVEKIT_WORKER_URL =
    "https://iqranix-livekit.athmanbilal16.workers.dev";

const LIVEKIT_URL =
    "wss://iqranix-o38vcjic.livekit.cloud";

const MAX_GROUP_PARTICIPANTS = 10;

const $ = id => document.getElementById(id);


const callState = {
    user: null,
    profile: null,

    room: null,
    activeCall: null,
    activeCallId: null,
    activeCallRole: null,
    activeCallContact: null,

    starting: false,
    incomingLookupId: null,
    pendingIncomingCall: null,

    callListener: null,
    participantListener: null,
    incomingListener: null,

    invitationWatchers: new Map(),

    timer: null,
    startedAt: 0,

    muted: false,
    cameraEnabled: true,
    speakerEnabled: true,

    // Remote audio is keyed by individual track SID.
    audioElements: new Map(),
    audioTracks: new Map(),

    participantTiles: new Map(),

    // Krisp state.
    krispProcessor: null,
    krispTrack: null,
    krispActivationPromise: null,
    krispEnabled: false,
    krispSupported: false,

    // Audio diagnostics.
    echoWarningShown: false,

    cleaningUp: false,
    initialized: false
};


/* =========================================================
   HELPERS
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


/* =========================================================
   MICROPHONE DIAGNOSTICS
========================================================= */

function logMicrophoneDiagnostics(track = null) {
    try {
        const publication =
            callState.room?.localParticipant
                ?.getTrackPublication(Track.Source.Microphone);

        const liveKitTrack =
            track || publication?.track;

        const mediaTrack =
            liveKitTrack?.mediaStreamTrack;

        if (!mediaTrack) {
            console.warn(
                "[IQRANIX AUDIO] Microphone track unavailable."
            );
            return;
        }

        const settings =
            typeof mediaTrack.getSettings === "function"
                ? mediaTrack.getSettings()
                : {};

        const constraints =
            typeof mediaTrack.getConstraints === "function"
                ? mediaTrack.getConstraints()
                : {};

        console.group(
            "[IQRANIX AUDIO] Microphone diagnostics"
        );

        console.table({
            readyState:
                mediaTrack.readyState ?? "Not reported",

            enabled:
                mediaTrack.enabled ?? "Not reported",

            muted:
                mediaTrack.muted ?? "Not reported",

            echoCancellation:
                settings.echoCancellation ?? "Not reported",

            noiseSuppression:
                settings.noiseSuppression ?? "Not reported",

            autoGainControl:
                settings.autoGainControl ?? "Not reported",

            sampleRate:
                settings.sampleRate ?? "Not reported",

            channelCount:
                settings.channelCount ?? "Not reported",

            deviceId:
                settings.deviceId ? "Available" : "Not reported",

            krispEnabled:
                callState.krispEnabled
        });

        console.log(
            "Actual microphone settings:",
            settings
        );

        console.log(
            "Microphone constraints:",
            constraints
        );

        console.groupEnd();

        if (
            settings.echoCancellation === false &&
            !callState.echoWarningShown
        ) {
            callState.echoWarningShown = true;

            notify(
                "Your device is not reporting active echo cancellation. Lower speaker volume and move the phone away from its speaker if echo continues."
            );
        }

    } catch (error) {
        console.warn(
            "[IQRANIX AUDIO] Diagnostics failed:",
            error
        );
    }
}


/* =========================================================
   KRISP PROCESSOR ACTIVATION

   Krisp is attached through audioCaptureDefaults during
   microphone creation.

   This function enables the already-attached processor.
   It does not attach or replace the processor after
   microphone publication.
========================================================= */

async function enableKrispForTrack(track) {
    if (!track || !callState.krispProcessor) {
        return false;
    }

    if (
        callState.krispEnabled &&
        callState.krispTrack === track
    ) {
        return true;
    }

    // Prevent simultaneous activation attempts.
    if (callState.krispActivationPromise) {
        return callState.krispActivationPromise;
    }

    const processor = callState.krispProcessor;

    callState.krispActivationPromise = (async () => {
        try {
            if (typeof processor.setEnabled === "function") {
                await processor.setEnabled(true);

            } else if (typeof processor.enableNC === "function") {
                await processor.enableNC();

            } else {
                throw new Error(
                    "Krisp processor does not expose a supported enable method."
                );
            }

            callState.krispTrack = track;
            callState.krispEnabled = true;

            console.log(
                "[IQRANIX AUDIO] Krisp noise cancellation enabled."
            );

            logMicrophoneDiagnostics(track);

            return true;

        } catch (error) {
            callState.krispEnabled = false;

            console.error(
                "[IQRANIX AUDIO] Krisp activation failed:",
                error
            );

            // Restore browser noise suppression as fallback.
            try {
                const mediaTrack = track.mediaStreamTrack;

                if (mediaTrack?.applyConstraints) {
                    await mediaTrack.applyConstraints({
                        noiseSuppression: true
                    });
                }
            } catch (fallbackError) {
                console.warn(
                    "[IQRANIX AUDIO] Browser noise suppression fallback failed:",
                    fallbackError
                );
            }

            logMicrophoneDiagnostics(track);

            return false;

        } finally {
            callState.krispActivationPromise = null;
        }
    })();

    return callState.krispActivationPromise;
}


/* =========================================================
   REMOTE AUDIO CLEANUP

   Audio maps use track IDs, not participant UIDs.

   This allows one participant to have more than one
   audio track without overwriting an existing element.
========================================================= */

function getAudioTrackKey(track) {
    return track?.sid ||
        track?.mediaStreamTrack?.id ||
        null;
}


function removeRemoteAudioTrack(track) {
    if (!track) return;

    const key = getAudioTrackKey(track);

    if (!key) {
        try {
            track.detach().forEach(element => {
                element.pause?.();
                element.srcObject = null;
                element.remove();
            });
        } catch {}

        return;
    }

    const audio = callState.audioElements.get(key);

    const storedTrack =
        callState.audioTracks.get(key);

    if (audio) {
        try {
            (storedTrack || track).detach(audio);
        } catch (error) {
            console.warn(
                "[IQRANIX AUDIO] Track detach:",
                error
            );
        }

        audio.pause();
        audio.srcObject = null;
        audio.remove();
    }

    callState.audioElements.delete(key);
    callState.audioTracks.delete(key);
}


function removeRemoteAudio(uid) {
    for (const [key, audio] of [
        ...callState.audioElements.entries()
    ]) {
        if (audio.dataset.uid !== uid) continue;

        const track = callState.audioTracks.get(key);

        if (track) {
            removeRemoteAudioTrack(track);
        } else {
            audio.pause();
            audio.srcObject = null;
            audio.remove();

            callState.audioElements.delete(key);
            callState.audioTracks.delete(key);
        }
    }
}


function removeRemoteVideo(track, tile) {
    if (!tile) return;

    const videos = tile.querySelectorAll("video");

    videos.forEach(video => {
        if (video.dataset.trackSid === track.sid) {
            try {
                track.detach(video);
            } catch {}

            video.pause?.();
            video.srcObject = null;
            video.remove();
        }
    });
}


/* =========================================================
   WORKER TOKEN REQUEST
========================================================= */

async function requestLiveKitToken(callId) {
    const firebaseToken =
        await callState.user.getIdToken();

    const response = await fetch(
        `${LIVEKIT_WORKER_URL}/token`,
        {
            method: "POST",
            headers: {
                Authorization: `Bearer ${firebaseToken}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ callId })
        }
    );

    const result = await response.json();

    if (!response.ok || !result.success) {
        throw new Error(
            result.error ||
            result.message ||
            "Unable to obtain LiveKit access."
        );
    }

    const token =
        result.token ||
        result.accessToken ||
        result.participantToken;

    if (!token) {
        throw new Error(
            "The calling service did not return a participant token."
        );
    }

    return {
        token,
        url: result.url || result.livekitUrl || LIVEKIT_URL
    };
}


/* =========================================================
   CREATE PRIVATE OR GROUP CALL
========================================================= */

async function createCall({
    participantIds,
    type = "audio",
    conversationId = null,
    maxParticipants = 2
}) {
    if (!callState.user) {
        throw new Error("Please sign in first.");
    }

    if (callState.activeCallId) {
        throw new Error("You already have an active call.");
    }

    if (!Array.isArray(participantIds)) {
        throw new Error("Please select the call participants.");
    }

    if (
        !Number.isInteger(maxParticipants) ||
        maxParticipants < 2 ||
        maxParticipants > MAX_GROUP_PARTICIPANTS
    ) {
        throw new Error("Invalid call participant limit.");
    }

    const uniqueIds = [
        ...new Set(
            participantIds
                .filter(uid => typeof uid === "string")
                .map(uid => uid.trim())
                .filter(uid => uid && uid !== callState.user.uid)
        )
    ];

    if (!uniqueIds.length) {
        throw new Error("No participants were selected.");
    }

    const allIds = [
        callState.user.uid,
        ...uniqueIds
    ];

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


/* =========================================================
   OUTGOING PRIVATE CALL
========================================================= */

async function startPrivateCall(type) {
    const contact = getActiveConversationContact();

    if (!contact?.uid) {
        notify("Open a conversation first.");
        return;
    }

    if (callState.activeCallId || callState.starting) {
        notify("You already have a call in progress.");
        return;
    }

    callState.starting = true;
    callState.activeCallContact = contact;

    let createdCall = null;

    try {
        createdCall = await createCall({
            participantIds: [contact.uid],
            type,
            conversationId:
                window.IQRANIX_ACTIVE_CONVERSATION_ID || null,
            maxParticipants: 2
        });

        await joinCall(createdCall.id, createdCall, "host");

    } catch (error) {
        console.error("Private call error:", error);

        if (createdCall?.id) {
            try {
                await updateDoc(callRef(createdCall.id), {
                    status: "ended",
                    endedAt: serverTimestamp(),
                    updatedAt: serverTimestamp()
                });
            } catch (updateError) {
                console.warn(
                    "Could not close failed private call:",
                    updateError
                );
            }
        }

        notify(error.message || "Unable to start the call.");
        await cleanupCall();

    } finally {
        callState.starting = false;
    }
}


/* =========================================================
   PUBLIC GROUP CALL API
========================================================= */

async function startGroupCall({
    participantIds,
    type = "audio",
    groupId = null
}) {
    if (callState.activeCallId || callState.starting) {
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

        await joinCall(createdCall.id, createdCall, "host");

        return createdCall.id;

    } catch (error) {
        console.error("Group call error:", error);

        if (createdCall?.id) {
            try {
                await updateDoc(callRef(createdCall.id), {
                    status: "ended",
                    endedAt: serverTimestamp(),
                    updatedAt: serverTimestamp()
                });
            } catch (updateError) {
                console.warn(
                    "Could not close failed group call:",
                    updateError
                );
            }
        }

        notify(error.message || "Unable to start the call.");
        await cleanupCall();

        return null;

    } finally {
        callState.starting = false;
    }
}


/* =========================================================
   JOIN LIVEKIT ROOM
========================================================= */

async function joinCall(callId, call, role) {
    if (callState.room) {
        throw new Error("Another call is already connected.");
    }

    callState.activeCallId = callId;
    callState.activeCall = call;
    callState.activeCallRole = role;
    callState.cleaningUp = false;

    callState.muted = false;
    callState.cameraEnabled = true;
    callState.speakerEnabled = true;

    callState.echoWarningShown = false;

    callState.krispProcessor = null;
    callState.krispTrack = null;
    callState.krispActivationPromise = null;
    callState.krispEnabled = false;
    callState.krispSupported = false;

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

    const credentials = await requestLiveKitToken(callId);


    /* -----------------------------------------------------
       PREPARE KRISP BEFORE MICROPHONE CREATION
    ----------------------------------------------------- */

    let processor = null;

    try {
        callState.krispSupported =
            isKrispNoiseFilterSupported();

        if (callState.krispSupported) {
            processor = KrispNoiseFilter();

            callState.krispProcessor = processor;

            console.log(
                "[IQRANIX AUDIO] Krisp processor prepared."
            );

        } else {
            console.warn(
                "[IQRANIX AUDIO] Krisp is not supported on this device."
            );
        }

    } catch (error) {
        callState.krispSupported = false;
        callState.krispProcessor = null;
        processor = null;

        console.warn(
            "[IQRANIX AUDIO] Krisp initialization failed:",
            error
        );
    }


    /* -----------------------------------------------------
       MICROPHONE CAPTURE SETTINGS

       Echo cancellation stays enabled.

       If Krisp is available:
       - Krisp handles noise suppression.
       - Browser noise suppression is initially disabled
         to avoid stacking two noise filters.

       If Krisp is unavailable:
       - Browser noise suppression is enabled.

       AGC remains enabled initially.
    ----------------------------------------------------- */

    const audioCaptureDefaults = {
        echoCancellation: true,
        noiseSuppression: !processor,
        autoGainControl: true
    };

    if (processor) {
        audioCaptureDefaults.processor = processor;
    }


    const room = new Room({
        adaptiveStream: true,
        dynacast: true,

        // Keep remote playback on standard audio elements.
        webAudioMix: false,

        audioCaptureDefaults
    });

    callState.room = room;

    bindRoomEvents(room);


    /* -----------------------------------------------------
       MICROPHONE PUBLICATION

       The processor is already supplied through
       audioCaptureDefaults.

       Do not attach it again after publication.
    ----------------------------------------------------- */

    room.on(
        RoomEvent.LocalTrackPublished,
        async publication => {
            if (
                publication.source !== Track.Source.Microphone ||
                !(publication.track instanceof LocalAudioTrack)
            ) {
                return;
            }

            if (callState.krispProcessor) {
                await enableKrispForTrack(publication.track);
            } else {
                logMicrophoneDiagnostics(publication.track);
            }
        }
    );


    /* -----------------------------------------------------
       CONNECT
    ----------------------------------------------------- */

    await room.connect(
        credentials.url,
        credentials.token
    );


    /* -----------------------------------------------------
       CAMERA
    ----------------------------------------------------- */

    if (call.type === "video") {
        await room.localParticipant.setCameraEnabled(true);
    }


    /* -----------------------------------------------------
       MICROPHONE
    ----------------------------------------------------- */

    await room.localParticipant.setMicrophoneEnabled(true);


    /* -----------------------------------------------------
       ENSURE KRISP ACTIVATION

       The publication event and this check share the
       same activation promise, avoiding duplicate setup.
    ----------------------------------------------------- */

    const microphonePublication =
        room.localParticipant.getTrackPublication(
            Track.Source.Microphone
        );

    if (
        microphonePublication?.track instanceof LocalAudioTrack
    ) {
        if (callState.krispProcessor) {
            await enableKrispForTrack(
                microphonePublication.track
            );
        } else {
            logMicrophoneDiagnostics(
                microphonePublication.track
            );
        }
    }


    renderLocalParticipant();


    /* -----------------------------------------------------
       UPDATE FIRESTORE CALL STATUS
    ----------------------------------------------------- */

    if (role === "host") {
        await updateDoc(callRef(callId), {
            status: "active",
            updatedAt: serverTimestamp()
        });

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

    renderExistingParticipants();

    if (room.remoteParticipants.size > 0) {
        setText("callStatus", "Connected");
        startCallTimer();
    } else {
        setText("callStatus", "Waiting for participants...");
    }

    renderParticipantCount();

    console.log(
        "[IQRANIX] Connected to LiveKit:",
        room.name
    );
}


/* =========================================================
   LIVEKIT EVENTS
========================================================= */

function bindRoomEvents(room) {
    room.on(
        RoomEvent.TrackSubscribed,
        (track, publication, participant) => {
            attachRemoteTrack(track, participant);
        }
    );

    room.on(
        RoomEvent.TrackUnsubscribed,
        (track, publication, participant) => {
            detachRemoteTrack(track, participant);
        }
    );

    room.on(
        RoomEvent.ParticipantConnected,
        participant => {
            createParticipantTile(
                participant.identity,
                participant.name || participant.identity,
                false
            );

            setText("callStatus", "Connected");
            startCallTimer();
            renderParticipantCount();
        }
    );

    room.on(
        RoomEvent.ParticipantDisconnected,
        participant => {
            removeParticipantTile(participant.identity);
            renderParticipantCount();

            if (room.remoteParticipants.size === 0) {
                setText(
                    "callStatus",
                    "Waiting for participants..."
                );
            }
        }
    );

    room.on(RoomEvent.Disconnected, () => {
        if (!callState.cleaningUp) {
            cleanupCall();
        }
    });

    room.on(RoomEvent.AudioPlaybackStatusChanged, () => {
        if (!room.canPlaybackAudio) {
            notify(
                "Tap the speaker button to enable call audio."
            );
        }
    });

    room.on(RoomEvent.MediaDevicesError, error => {
        console.error("Media device error:", error);

        notify(
            "Please check your microphone or camera permissions."
        );
    });
}


/* =========================================================
   PARTICIPANT GRID
========================================================= */

function createParticipantTile(uid, name, isLocal = false) {
    const grid = $("callParticipantsGrid");
    if (!grid) return null;

    let tile = callState.participantTiles.get(uid);

    if (tile) return tile;

    tile = document.createElement("div");
    tile.className = "livekit-participant-tile";
    tile.dataset.uid = uid;

    tile.innerHTML = `
        <div class="participant-avatar">
            ${escapeHTML(initials(name))}
        </div>

        <div class="participant-name">
            ${escapeHTML(isLocal ? "You" : name)}
        </div>
    `;

    grid.appendChild(tile);
    callState.participantTiles.set(uid, tile);

    return tile;
}


function removeParticipantTile(uid) {
    const tile = callState.participantTiles.get(uid);

    if (tile) {
        tile.querySelectorAll("video").forEach(video => {
            video.pause?.();
            video.srcObject = null;
            video.remove();
        });

        tile.remove();
        callState.participantTiles.delete(uid);
    }

    // Remove every audio track belonging to this participant.
    removeRemoteAudio(uid);
}


/* =========================================================
   LOCAL PARTICIPANT
========================================================= */

function renderLocalParticipant() {
    const room = callState.room;
    if (!room) return;

    const participant = room.localParticipant;

    const tile = createParticipantTile(
        participant.identity,
        "You",
        true
    );

    if (!tile) return;

    const publication =
        participant.getTrackPublication(Track.Source.Camera);

    if (!publication?.videoTrack) return;

    if (tile.querySelector(".local-call-video")) return;

    const video = document.createElement("video");

    video.autoplay = true;
    video.playsInline = true;
    video.muted = true;

    video.className = "local-call-video";
    video.dataset.trackSid = publication.videoTrack.sid;

    publication.videoTrack.attach(video);

    tile.prepend(video);
}


/* =========================================================
   REMOTE TRACK ATTACHMENT
========================================================= */

function attachRemoteTrack(track, participant) {
    const uid = participant.identity;

    const tile = createParticipantTile(
        uid,
        participant.name || uid
    );

    if (track.kind === Track.Kind.Video) {
        if (!tile) return;

        const existingVideo = tile.querySelector(
            `[data-track-sid="${track.sid}"]`
        );

        if (existingVideo) return;

        const video = track.attach();

        video.autoplay = true;
        video.playsInline = true;
        video.className = "remote-call-video";
        video.dataset.trackSid = track.sid;

        tile.prepend(video);

        return;
    }

    if (track.kind !== Track.Kind.Audio) return;

    const container = $("callRemoteAudioContainer");

    if (!container) {
        console.warn(
            "[IQRANIX AUDIO] Remote audio container not found."
        );
        return;
    }

    const key = getAudioTrackKey(track);

    if (!key) {
        console.warn(
            "[IQRANIX AUDIO] Remote audio track has no usable ID."
        );
        return;
    }

    const existingAudio =
        callState.audioElements.get(key);

    const existingTrack =
        callState.audioTracks.get(key);


    // Same track is already attached.
    if (
        existingAudio &&
        existingTrack === track &&
        existingAudio.isConnected
    ) {
        return;
    }


    // Remove only the old track with this exact key.
    if (existingAudio) {
        removeRemoteAudioTrack(existingTrack || track);
    }


    // Let LiveKit create and attach its audio element.
    const audio = track.attach();

    audio.autoplay = true;
    audio.playsInline = true;
    audio.volume = callState.speakerEnabled ? 1 : 0;

    audio.dataset.trackSid = key;
    audio.dataset.uid = uid;

    container.appendChild(audio);

    callState.audioElements.set(key, audio);
    callState.audioTracks.set(key, track);

    console.log(
        "[IQRANIX AUDIO] Remote audio attached:",
        uid,
        key
    );

    // Do not repeatedly call play() here.
    // LiveKit manages playback and reports autoplay failures.
}


/* =========================================================
   REMOTE TRACK DETACHMENT
========================================================= */

function detachRemoteTrack(track, participant) {
    const uid = participant.identity;

    if (track.kind === Track.Kind.Audio) {
        removeRemoteAudioTrack(track);
        return;
    }

    if (track.kind === Track.Kind.Video) {
        const tile = callState.participantTiles.get(uid);

        if (tile) {
            removeRemoteVideo(track, tile);
        } else {
            track.detach().forEach(element => {
                element.pause?.();
                element.srcObject = null;
                element.remove();
            });
        }
    }
}


/* =========================================================
   RENDER EXISTING PARTICIPANTS
========================================================= */

function renderExistingParticipants() {
    const room = callState.room;
    if (!room) return;

    room.remoteParticipants.forEach(participant => {
        createParticipantTile(
            participant.identity,
            participant.name || participant.identity
        );

        participant.trackPublications.forEach(publication => {
            if (publication.isSubscribed && publication.track) {
                attachRemoteTrack(
                    publication.track,
                    participant
                );
            }
        });
    });

    renderLocalParticipant();
    renderParticipantCount();
}


function renderParticipantCount() {
    const room = callState.room;
    if (!room) return;

    const count = 1 + room.remoteParticipants.size;

    setText(
        "callParticipantCount",
        `${count} ${count === 1 ? "participant" : "participants"}`
    );

    setText("callLiveIndicator", "LIVE");
}


/* =========================================================
   ACTIVE CALL FIRESTORE LISTENERS
========================================================= */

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
                !updated.participantIds?.includes(callState.user.uid)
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


function listenToCallParticipants(callId) {
    callState.participantListener?.();

    callState.participantListener = onSnapshot(
        collection(db, "groupCalls", callId, "participants"),
        snapshot => {
            renderParticipantManagement(snapshot.docs);
        },
        error => {
            console.error("Participant listener:", error);
        }
    );
}


/* =========================================================
   HOST PARTICIPANT MANAGEMENT
========================================================= */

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
                <small>${escapeHTML(participant.status || "invited")}</small>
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

    if (!confirm("Remove this participant from the call?")) return;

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

        if (previousStatus === "joined") {
            const firebaseToken =
                await callState.user.getIdToken();

            const response = await fetch(
                `${LIVEKIT_WORKER_URL}/remove`,
                {
                    method: "POST",
                    headers: {
                        Authorization: `Bearer ${firebaseToken}`,
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                        callId: id,
                        participantId: uid
                    })
                }
            );

            const result = await response.json();

            if (!response.ok || !result.success) {
                console.error(
                    "LiveKit removal response:",
                    result
                );

                notify(
                    "Participant was removed from the invitation list, but room removal needs checking."
                );

                return;
            }
        }

        notify("Participant removed.");

    } catch (error) {
        console.error("Remove participant:", error);
        notify("Unable to remove participant.");
    }
}


/* =========================================================
   INCOMING CALLS
========================================================= */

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
                    !call.participantIds?.includes(callState.user.uid)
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
            console.error("Incoming LiveKit calls:", error);
        }
    );
}


function watchInvitation(call) {
    if (callState.invitationWatchers.has(call.id)) return;

    const unsubscribe = onSnapshot(
        participantRef(call.id, callState.user.uid),
        async snapshot => {
            if (!snapshot.exists()) return;

            const participant = snapshot.data();

            if (
                participant.status === "invited" &&
                ["waiting", "active"].includes(call.status) &&
                !callState.activeCallId &&
                !callState.pendingIncomingCall
            ) {
                await showIncomingCall(call);
            }

            if (
                participant.status === "removed" &&
                callState.activeCallId === call.id
            ) {
                cleanupCall();
            }
        },
        error => {
            console.error("Invitation watcher:", error);
        }
    );

    callState.invitationWatchers.set(
        call.id,
        unsubscribe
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


async function showIncomingCall(call) {
    if (
        callState.pendingIncomingCall ||
        callState.activeCallId ||
        callState.incomingLookupId
    ) {
        return;
    }

    callState.incomingLookupId = call.id;

    try {
        const hostSnapshot = await getDoc(
            doc(db, "users", call.hostId)
        );

        if (
            callState.incomingLookupId !== call.id ||
            callState.pendingIncomingCall ||
            callState.activeCallId
        ) {
            return;
        }

        const host = hostSnapshot.exists()
            ? hostSnapshot.data()
            : {};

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

    } catch (error) {
        console.error("Incoming caller profile:", error);

    } finally {
        if (callState.incomingLookupId === call.id) {
            callState.incomingLookupId = null;
        }
    }
}


/* =========================================================
   ACCEPT INCOMING CALL
========================================================= */

async function acceptIncomingCall() {
    const call = callState.pendingIncomingCall;

    if (!call) return;

    try {
        stopRingtones();
        hide("incomingCallOverlay");

        let connected = false;
        let lastError = null;

        for (let attempt = 0; attempt < 4; attempt++) {
            try {
                callState.activeCallContact = {
                    uid: call.hostId,
                    displayName: call.hostName
                };

                await joinCall(
                    call.id,
                    call,
                    "participant"
                );

                connected = true;
                break;

            } catch (error) {
                lastError = error;

                if (callState.room || callState.activeCallId) {
                    await cleanupCall();
                }

                await new Promise(resolve =>
                    setTimeout(resolve, 1200)
                );
            }
        }

        if (!connected) {
            throw lastError ||
                new Error("Unable to join the call.");
        }

        callState.pendingIncomingCall = null;

    } catch (error) {
        console.error("Accept LiveKit call:", error);

        notify(
            error.message || "Unable to join this call."
        );

        try {
            await updateDoc(
                participantRef(call.id, callState.user.uid),
                {
                    status: "left",
                    leftAt: serverTimestamp()
                }
            );
        } catch (updateError) {
            console.warn(
                "Could not update failed invitation:",
                updateError
            );
        }

        callState.pendingIncomingCall = null;
        hide("incomingCallOverlay");
    }
}


/* =========================================================
   DECLINE INCOMING CALL
========================================================= */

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


/* =========================================================
   RINGTONE HELPERS
========================================================= */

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


/* =========================================================
   CALL CONTROLS
========================================================= */

async function toggleCallMute() {
    const room = callState.room;
    if (!room) return;

    try {
        const nextMuted = !callState.muted;

        await room.localParticipant.setMicrophoneEnabled(
            !nextMuted
        );

        callState.muted = nextMuted;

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

        // Recheck the microphone if it was re-enabled.
        if (!nextMuted) {
            logMicrophoneDiagnostics();
        }

    } catch (error) {
        console.error(error);
        notify("Unable to change microphone settings.");
    }
}


async function toggleCallCamera() {
    const room = callState.room;
    if (!room) return;

    if (callState.activeCall?.type !== "video") {
        notify(
            "Camera is not available in this audio call."
        );
        return;
    }

    try {
        const nextEnabled = !callState.cameraEnabled;

        await room.localParticipant.setCameraEnabled(
            nextEnabled
        );

        callState.cameraEnabled = nextEnabled;

        const label =
            $("cameraCallButton")?.querySelector("span");

        if (label) {
            label.textContent = nextEnabled
                ? "Camera"
                : "Camera off";
        }

        $("cameraCallButton")?.classList.toggle(
            "active",
            !nextEnabled
        );

    } catch (error) {
        console.error(error);
        notify("Unable to change camera settings.");
    }
}


async function toggleCallSpeaker() {
    const nextEnabled = !callState.speakerEnabled;

    callState.speakerEnabled = nextEnabled;

    callState.audioElements.forEach(audio => {
        audio.volume = nextEnabled ? 1 : 0;
    });

    if (callState.room && nextEnabled) {
        try {
            // User interaction can unlock blocked playback.
            await callState.room.startAudio();

        } catch (error) {
            console.warn(
                "[IQRANIX AUDIO] Playback recovery:",
                error
            );

            notify(
                "Unable to start call audio. Check your device volume."
            );
        }
    }

    const label =
        $("speakerCallButton")?.querySelector("span");

    if (label) {
        label.textContent = nextEnabled
            ? "Speaker"
            : "Muted";
    }

    $("speakerCallButton")?.classList.toggle(
        "active",
        !nextEnabled
    );
}


/* =========================================================
   CALL TIMER
========================================================= */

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


/* =========================================================
   END CALL
========================================================= */

async function endCall() {
    const id = callState.activeCallId;

    if (!id) {
        await cleanupCall();
        return;
    }

    try {
        if (isHost()) {
            await updateDoc(callRef(id), {
                status: "ended",
                endedAt: serverTimestamp(),
                updatedAt: serverTimestamp()
            });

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


/* =========================================================
   CLEANUP
========================================================= */

async function cleanupCall() {
    if (callState.cleaningUp) return;

    callState.cleaningUp = true;

    stopRingtones();

    callState.callListener?.();
    callState.callListener = null;

    callState.participantListener?.();
    callState.participantListener = null;

    if (callState.timer) {
        clearInterval(callState.timer);
        callState.timer = null;
    }

    const room = callState.room;
    callState.room = null;


    /* -----------------------------------------------------
       STOP KRISP
    ----------------------------------------------------- */

    if (callState.krispTrack) {
        try {
            await callState.krispTrack.stopProcessor();

        } catch (error) {
            console.warn(
                "[IQRANIX AUDIO] Krisp cleanup:",
                error
            );
        }
    }

    callState.krispTrack = null;
    callState.krispProcessor = null;
    callState.krispActivationPromise = null;
    callState.krispEnabled = false;
    callState.krispSupported = false;


    /* -----------------------------------------------------
       DISCONNECT LIVEKIT
    ----------------------------------------------------- */

    if (room) {
        try {
            await room.disconnect();

        } catch (error) {
            console.warn(
                "LiveKit disconnect:",
                error
            );
        }
    }


    /* -----------------------------------------------------
       REMOVE ALL REMOTE AUDIO
    ----------------------------------------------------- */

    for (const [key, audio] of [
        ...callState.audioElements.entries()
    ]) {
        const track = callState.audioTracks.get(key);

        try {
            if (track) {
                track.detach(audio);
            }
        } catch {}

        audio.pause();
        audio.srcObject = null;
        audio.remove();
    }

    callState.audioElements.clear();
    callState.audioTracks.clear();


    /* -----------------------------------------------------
       REMOVE PARTICIPANT TILES
    ----------------------------------------------------- */

    callState.participantTiles.forEach(tile => {
        tile.querySelectorAll("video").forEach(video => {
            video.pause?.();
            video.srcObject = null;
            video.remove();
        });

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


    /* -----------------------------------------------------
       RESET UI
    ----------------------------------------------------- */

    hide("callOverlay");
    hide("incomingCallOverlay");
    hide("callParticipantManagement");

    setText("callDuration", "00:00");
    setText("callStatus", "Connecting...");
    setText("callParticipantCount", "0 participants");


    /* -----------------------------------------------------
       RESET CALL STATE
    ----------------------------------------------------- */

    callState.activeCall = null;
    callState.activeCallId = null;
    callState.activeCallRole = null;
    callState.activeCallContact = null;
    callState.pendingIncomingCall = null;
    callState.incomingLookupId = null;

    callState.muted = false;
    callState.cameraEnabled = true;
    callState.speakerEnabled = true;

    callState.echoWarningShown = false;

    callState.cleaningUp = false;
}


/* =========================================================
   BUTTON EVENT HANDLING
========================================================= */

function bindCallButtons() {
    document.addEventListener("click", event => {
        const target = event.target instanceof Element
            ? event.target
            : event.target?.parentElement;

        const button = target?.closest(
            "#voiceCallButton, #videoCallButton, #endCallButton, #muteCallButton, #speakerCallButton, #cameraCallButton, #acceptCallButton, #declineCallButton, #showCallParticipantsButton, #closeCallParticipants, #minimizeCallButton"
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

    }, true);
}


/* =========================================================
   INITIALIZATION
========================================================= */

onAuthStateChanged(auth, async user => {
    if (!user) {
        callState.incomingListener?.();
        callState.incomingListener = null;

        callState.invitationWatchers.forEach(
            unsubscribe => unsubscribe()
        );

        callState.invitationWatchers.clear();

        if (callState.activeCallId || callState.room) {
            await cleanupCall();
        }

        callState.user = null;
        callState.profile = null;
        callState.initialized = false;

        return;
    }

    if (callState.initialized) return;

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
        "IQRANIX LiveKit calling initialized."
    );
});


/* =========================================================
   PUBLIC API
========================================================= */

window.IQRANIXCalls = {
    startGroupCall,
    startPrivateCall,
    endCall,

    getActiveCall: () => callState.activeCall,
    getActiveCallId: () => callState.activeCallId
};


/* =========================================================
   PAGE EXIT CLEANUP
========================================================= */

window.addEventListener("beforeunload", () => {
    callState.incomingListener?.();
    callState.callListener?.();
    callState.participantListener?.();

    callState.invitationWatchers.forEach(
        unsubscribe => unsubscribe()
    );

    callState.invitationWatchers.clear();

    if (callState.timer) {
        clearInterval(callState.timer);
    }

    if (callState.room) {
        callState.room.disconnect();
    }
});
