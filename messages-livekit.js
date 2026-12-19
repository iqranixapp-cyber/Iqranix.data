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


/* =========================================================
   IQRANIX LIVEKIT CALLING
   Private + Group Audio/Video
   Maximum participants: 10

   Build: 2026-12-19-mobile-audio-v2
   - Echo fixes preserved
   - Mobile: Krisp skipped, native NS + voiceIsolation used
   - Desktop: Krisp active (unchanged)
========================================================= */

const LIVEKIT_WORKER_URL =
    "https://iqranix-livekit.athmanbilal16.workers.dev";

const LIVEKIT_URL =
    "wss://iqranix-o38vcjic.livekit.cloud";

const LIVEKIT_SDK_URL =
    "https://cdn.jsdelivr.net/npm/livekit-client@2.26.3/+esm";

const MAX_GROUP_PARTICIPANTS = 10;

/*
   Detect mobile browsers. On mobile, LiveKit's setProcessor
   (used by Krisp) is known to break the outgoing audio pipeline:
   mic loops back to speaker, remote hears nothing.
   On mobile we therefore skip Krisp and rely on the browser's
   native noise suppression + voiceIsolation.
*/
const IS_MOBILE_BROWSER =
    typeof navigator !== "undefined" &&
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i
        .test(navigator.userAgent || "");

const IQRANIX_USE_KRISP = !IS_MOBILE_BROWSER;

/*
   IQRANIX microphone capture policy.

   autoGainControl MUST be false — AGC boosts mic gain when it
   hears far-end audio through the speaker, which feeds back
   into the mic and defeats AEC.

   Native noise suppression:
   - ON  on mobile  (Krisp is skipped there)
   - OFF on desktop (Krisp handles it — avoid double processing)

   voiceIsolation (Chrome 105+, Safari 16.4+):
   ML-based voice isolation, significantly better than plain
   noiseSuppression for voice. Ignored by older browsers.

   echoCancellationType:
   On Chromium/Android the default 'system' AEC can underperform.
   'browser' asks for the browser's own implementation which tends
   to be more aggressive on mobile. Ignored on non-Chromium.
*/
const IQRANIX_AUDIO_CAPTURE_DEFAULTS = Object.freeze({
    echoCancellation: true,
    noiseSuppression: IS_MOBILE_BROWSER,
    autoGainControl: false,
    channelCount: 1,
    voiceIsolation: IS_MOBILE_BROWSER,
    echoCancellationType: "browser"
});

const $ = id => document.getElementById(id);


/* =========================================================
   LAZY-LOADED MODULES
========================================================= */

let liveKitModulePromise = null;
let krispModulePromise = null;

let Room = null;
let RoomEvent = null;
let Track = null;
let LocalAudioTrack = null;

let KrispNoiseFilter = null;
let isKrispNoiseFilterSupported = null;


async function loadLiveKitModule() {
    if (!liveKitModulePromise) {
        liveKitModulePromise = import(LIVEKIT_SDK_URL)
            .then(module => {
                Room = module.Room;
                RoomEvent = module.RoomEvent;
                Track = module.Track;
                LocalAudioTrack = module.LocalAudioTrack;

                if (!Room || !RoomEvent || !Track || !LocalAudioTrack) {
                    throw new Error("LiveKit SDK did not load correctly.");
                }

                console.log("[IQRANIX] LiveKit SDK loaded.");
                return module;
            })
            .catch(error => {
                liveKitModulePromise = null;
                throw error;
            });
    }

    return liveKitModulePromise;
}


async function loadKrispModule() {
    if (!krispModulePromise) {
        krispModulePromise = import("./iqranix-krisp.bundle.js")
            .then(module => {
                KrispNoiseFilter = module.KrispNoiseFilter;
                isKrispNoiseFilterSupported =
                    module.isKrispNoiseFilterSupported;

                if (
                    typeof KrispNoiseFilter !== "function" ||
                    typeof isKrispNoiseFilterSupported !== "function"
                ) {
                    throw new Error("Krisp bundle exports are unavailable.");
                }

                console.log("[IQRANIX] Krisp module loaded.");
                return module;
            })
            .catch(error => {
                krispModulePromise = null;
                throw error;
            });
    }

    return krispModulePromise;
}


/* =========================================================
   CALL STATE
========================================================= */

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
    incomingQueue: new Map(),

    callListener: null,
    participantListener: null,
    incomingListener: null,

    invitationWatchers: new Map(),

    timer: null,
    startedAt: 0,

    muted: false,
    cameraEnabled: true,
    speakerEnabled: true,

    audioElements: new Map(),
    audioTracks: new Map(),
    audioParticipantKeys: new Map(),

    participantTiles: new Map(),

    krispProcessor: null,
    krispTrack: null,
    krispActivationPromise: null,
    krispActivationTrack: null,
    krispEnabled: false,
    krispSupported: false,


    cleaningUp: false,
    initialized: false,
    audioUnlocked: false,

    declineHandledCallId: null,
    declinedNotices: new Set(),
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
    return doc(db, "groupCalls", callId, "participants", uid);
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

function isPrivateCall(call = callState.activeCall) {
    return Number(call?.maxParticipants) === 2 &&
        Array.isArray(call?.participantIds) &&
        call.participantIds.length <= 2;
}

/*
   Diagnostic helper. Logs the actual MediaStreamTrack settings
   so you can verify AEC actually engaged.
*/
function logMicSettings(track, label = "Mic") {
    try {
        const s = track?.mediaStreamTrack?.getSettings?.() || {};
        console.log(`[IQRANIX AUDIO] ${label} settings:`, {
            echoCancellation: s.echoCancellation,
            noiseSuppression: s.noiseSuppression,
            autoGainControl: s.autoGainControl,
            voiceIsolation: s.voiceIsolation,
            sampleRate: s.sampleRate,
            channelCount: s.channelCount
        });
    } catch (e) {
        console.warn("[IQRANIX AUDIO] logMicSettings:", e);
    }
}


/* =========================================================
   CALL HEADER IDENTITY
========================================================= */

function updateCallIdentity(profile) {
    const name = getName(profile);

    setText("callParticipantName", name);
    setText("callAvatar", initials(name));

    const avatar = $("callAvatar");

    if (!avatar) return;

    const photo = getPhoto(profile);

    if (photo) {
        avatar.style.backgroundImage =
            `url("${photo.replace(/"/g, "%22")}")`;

        avatar.style.backgroundSize = "cover";
        avatar.style.backgroundPosition = "center";
        avatar.textContent = "";
    } else {
        avatar.style.backgroundImage = "";
        avatar.textContent = initials(name);
    }
}


/* =========================================================
   KRISP NOISE FILTER
   (Desktop only — mobile is gated out by IQRANIX_USE_KRISP)
========================================================= */

async function enableKrispForTrack(track) {
    if (!IQRANIX_USE_KRISP) {
        return false;
    }

    if (
        !track ||
        !LocalAudioTrack ||
        !(track instanceof LocalAudioTrack)
    ) {
        return false;
    }

    if (!callState.krispSupported || !KrispNoiseFilter) {
        return false;
    }

    if (
        callState.krispEnabled &&
        callState.krispTrack === track
    ) {
        return true;
    }

    if (callState.krispActivationPromise) {
        if (callState.krispActivationTrack === track) {
            return callState.krispActivationPromise;
        }

        try {
            await callState.krispActivationPromise;
        } catch {}

        return enableKrispForTrack(track);
    }

    callState.krispActivationTrack = track;

    const activation = (async () => {
        let processor = null;
        let attached = false;

        try {
            processor = KrispNoiseFilter();

            if (!processor) {
                throw new Error(
                    "Krisp processor could not be created."
                );
            }

            if (typeof processor.setEnabled !== "function") {
                throw new Error(
                    "Krisp setEnabled() is unavailable."
                );
            }

            await track.setProcessor(processor);

            attached = true;

            await processor.setEnabled(true);

            callState.krispProcessor = processor;
            callState.krispTrack = track;
            callState.krispEnabled = true;

            console.log("[IQRANIX AUDIO] Krisp activated.");
            logMicSettings(track, "Mic after Krisp");

            return true;

        } catch (error) {
            console.error(
                "[IQRANIX AUDIO] Krisp activation failed:",
                error
            );

            callState.krispEnabled = false;

            if (attached) {
                try {
                    await track.stopProcessor();
                } catch (stopError) {
                    console.warn(
                        "Krisp cleanup:",
                        stopError
                    );
                }
            }

            callState.krispProcessor = null;
            callState.krispTrack = null;

            try {
                const mediaTrack = track.mediaStreamTrack;

                if (mediaTrack?.applyConstraints) {
                    await mediaTrack.applyConstraints({
                        echoCancellation: true,
                        noiseSuppression: true,
                        autoGainControl: false
                    });
                }
            } catch (fallbackError) {
                console.warn(
                    "Native audio fallback failed:",
                    fallbackError
                );
            }

            notify(
                "Krisp could not start. Device noise reduction will be used instead."
            );

            return false;
        }
    })();

    callState.krispActivationPromise = activation;

    try {
        return await activation;

    } finally {
        if (callState.krispActivationPromise === activation) {
            callState.krispActivationPromise = null;
            callState.krispActivationTrack = null;
        }
    }
}


/* =========================================================
   AUDIO UNLOCK
========================================================= */

function installAudioUnlock() {
    const unlock = async () => {
        if (callState.audioUnlocked) return;

        try {
            const AudioContextClass =
                window.AudioContext ||
                window.webkitAudioContext;

            if (!AudioContextClass) {
                callState.audioUnlocked = true;
                return;
            }

            const context = new AudioContextClass();

            await context.resume();

            callState.audioUnlocked = true;

            await context.close().catch(() => {});

        } catch (error) {
            console.warn(
                "[IQRANIX AUDIO] Audio unlock:",
                error
            );
        }
    };

    document.addEventListener("click", unlock, true);
    document.addEventListener("touchstart", unlock, true);
    document.addEventListener("keydown", unlock, true);
}


/* =========================================================
   RINGTONES
========================================================= */

function playRingtone(id) {
    const audio = $(id);

    if (!audio || !audio.src) return;

    try {
        audio.loop = true;
        audio.volume = 0.8;

        const playback = audio.play();

        if (playback?.catch) {
            playback.catch(error => {
                console.warn(
                    "[IQRANIX AUDIO] Ringtone playback:",
                    error
                );
            });
        }

    } catch (error) {
        console.warn(
            "[IQRANIX AUDIO] Ringtone error:",
            error
        );
    }
}


function startIncomingRingtone() {
    stopRingtones();
    playRingtone("iqranixIncomingRingtone");
}


function startOutgoingRingback() {
    playRingtone("iqranixOutgoingRingback");
}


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
   REMOTE AUDIO CLEANUP
========================================================= */

function getAudioTrackKey(track, publication = null) {
    return track?.sid ||
        publication?.trackSid ||
        publication?.sid ||
        track?.mediaStreamTrack?.id ||
        null;
}


function removeRemoteAudioTrack(track, expectedUid = null) {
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
    const storedTrack = callState.audioTracks.get(key);

    if (expectedUid && audio?.dataset.uid !== expectedUid) return;

    if (audio) {
        try {
            (storedTrack || track).detach(audio);
        } catch (error) {
            console.warn("[IQRANIX AUDIO] Track detach:", error);
        }

        audio.pause();
        audio.srcObject = null;
        audio.remove();
    }

    callState.audioElements.delete(key);
    callState.audioTracks.delete(key);

    const uid = expectedUid || audio?.dataset.uid;
    if (uid && callState.audioParticipantKeys.get(uid) === key) {
        callState.audioParticipantKeys.delete(uid);
    }
}


function removeRemoteAudio(uid) {
    for (const [key, audio] of [...callState.audioElements.entries()]) {
        if (audio.dataset.uid !== uid) continue;
        const track = callState.audioTracks.get(key);
        if (track) {
            removeRemoteAudioTrack(track, uid);
        } else {
            audio.pause();
            audio.srcObject = null;
            audio.remove();
            callState.audioElements.delete(key);
            callState.audioTracks.delete(key);
            if (callState.audioParticipantKeys.get(uid) === key) {
                callState.audioParticipantKeys.delete(uid);
            }
        }
    }
}


function removeRemoteVideo(track, tile) {
    if (!tile) return;

    tile.querySelectorAll("video").forEach(video => {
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
    if (!callState.user) {
        throw new Error("Please sign in again before calling.");
    }

    if (!callId || typeof callId !== "string") {
        throw new Error("The call identifier is missing.");
    }

    const firebaseToken = await callState.user.getIdToken(true);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 18000);

    let response;
    let rawResponse = "";

    try {
        response = await fetch(`${LIVEKIT_WORKER_URL}/token`, {
            method: "POST",
            cache: "no-store",
            signal: controller.signal,
            headers: {
                Authorization: `Bearer ${firebaseToken}`,
                "Content-Type": "application/json",
                Accept: "application/json"
            },
            body: JSON.stringify({ callId })
        });

        rawResponse = await response.text();

    } catch (error) {
        if (error?.name === "AbortError") {
            throw new Error("The calling server took too long to respond. Please try again.");
        }

        throw new Error("Could not reach the calling server. Check your internet connection and try again.");

    } finally {
        clearTimeout(timeoutId);
    }

    let result;

    try {
        result = rawResponse ? JSON.parse(rawResponse) : {};
    } catch {
        throw new Error(
            `The calling server returned an invalid response (HTTP ${response.status}).`
        );
    }

    if (!response.ok || result.success !== true) {
        const serverMessage =
            result.error ||
            result.message ||
            result.detail;

        throw new Error(
            serverMessage
                ? String(serverMessage)
                : `The calling server rejected the request (HTTP ${response.status}).`
        );
    }

    const token =
        result.token ||
        result.accessToken ||
        result.participantToken;

    const url =
        result.url ||
        result.livekitUrl ||
        LIVEKIT_URL;

    if (typeof token !== "string" || !token.trim()) {
        throw new Error("The calling server did not return a LiveKit participant token.");
    }

    if (typeof url !== "string" || !/^wss:\/\//i.test(url)) {
        throw new Error("The calling server returned an invalid LiveKit address.");
    }

    return { token, url };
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
                .filter(uid =>
                    uid && uid !== callState.user.uid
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
                    endReason: "connection_failed",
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
                    endReason: "connection_failed",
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

    callState.declineHandledCallId = null;
    callState.declinedNotices.clear();

    callState.muted = false;
    callState.cameraEnabled = true;
    callState.speakerEnabled = true;

    callState.krispProcessor = null;
    callState.krispTrack = null;
    callState.krispActivationPromise = null;
    callState.krispActivationTrack = null;
    callState.krispEnabled = false;
    callState.krispSupported = false;

    show("callOverlay");
    hide("incomingCallOverlay");

    setText("callTypeLabel", getCallTypeLabel(call.type));
    setText("callStatus", "Preparing secure connection…");
    setText("callDuration", "00:00");

    updateCallIdentity(
        callState.activeCallContact || callState.profile
    );

    setText("callParticipantCount", "1 participant");

    await loadLiveKitModule();

    /*
       Only load Krisp when it will actually be used.
       On mobile we skip it entirely — see IS_MOBILE_BROWSER.
    */
    if (IQRANIX_USE_KRISP) {
        try {
            await loadKrispModule();

            callState.krispSupported =
                isKrispNoiseFilterSupported();

        } catch (error) {
            callState.krispSupported = false;

            console.warn(
                "[IQRANIX AUDIO] Krisp unavailable:",
                error
            );
        }
    } else {
        callState.krispSupported = false;

        console.log(
            "[IQRANIX AUDIO] Mobile detected — Krisp disabled, using native noise suppression + voiceIsolation."
        );
    }

    console.log(
        "[IQRANIX AUDIO] Krisp supported:",
        callState.krispSupported,
        "| use Krisp:",
        IQRANIX_USE_KRISP
    );

    const audioCaptureDefaults = IQRANIX_AUDIO_CAPTURE_DEFAULTS;

    setText("callStatus", "Securing call access…");

    const credentials = await requestLiveKitToken(callId);

    const room = new Room({
        adaptiveStream: true,
        dynacast: true,
        webAudioMix: false,
        audioCaptureDefaults
    });

    callState.room = room;

    bindRoomEvents(room);

    room.on(
        RoomEvent.LocalTrackPublished,
        async publication => {
            if (
                publication.source !== Track.Source.Microphone ||
                !(publication.track instanceof LocalAudioTrack)
            ) {
                return;
            }

            if (callState.krispSupported && IQRANIX_USE_KRISP) {
                await enableKrispForTrack(publication.track);
            }
        }
    );

    setText("callStatus", "Connecting to the call…");

    try {
        await room.connect(credentials.url, credentials.token);
    } catch (error) {
        console.error("[IQRANIX CALL] LiveKit connection failed:", error);
        throw new Error(
            error?.message || "LiveKit could not connect this device to the call."
        );
    }

    if (call.type === "video") {
        await room.localParticipant.setCameraEnabled(true);
    }

    /*
       setMicrophoneEnabled WITHOUT the second argument.
       The Room's audioCaptureDefaults is the single source of truth
       for capture constraints — passing them again here can override
       AEC on some Chromium builds.
    */
    await room.localParticipant.setMicrophoneEnabled(true);

    const microphonePublication =
        room.localParticipant.getTrackPublication(
            Track.Source.Microphone
        );

    const microphoneTrack = microphonePublication?.track;

    if (microphoneTrack instanceof LocalAudioTrack) {
        logMicSettings(microphoneTrack, "Mic after publish");

        if (callState.krispSupported && IQRANIX_USE_KRISP) {
            await enableKrispForTrack(microphoneTrack);
        }
    } else {
        console.warn(
            "[IQRANIX AUDIO] Microphone track not found."
        );
    }

    renderLocalParticipant();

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
        stopRingtones();

        setText("callStatus", "Connected");

        startCallTimer();

    } else {
        setText(
            "callStatus",
            "Waiting for participants..."
        );

        if (role === "host") {
            startOutgoingRingback();
        }
    }

    renderParticipantCount();

    /*
       On mobile without headphones, speaker audio bleeds into the
       microphone — the classic acoustic echo path. No code can
       fully cancel this. A gentle hint goes a long way.
    */
    if (IS_MOBILE_BROWSER) {
        notify("💡 Use headphones for the clearest call audio.");
    }

    console.log(
        "[IQRANIX] Connected to LiveKit:",
        room.name
    );
}


/* =========================================================
   REMOTE AUDIO PLAYBACK RECOVERY
========================================================= */

async function resumeRemoteAudio(room = callState.room) {
    if (!room || room !== callState.room) return false;

    try {
        await room.startAudio();
    } catch (error) {
        console.warn("[IQRANIX AUDIO] Browser audio unlock:", error);
    }

    let played = false;

    for (const audio of callState.audioElements.values()) {
        if (!audio || !audio.isConnected) continue;

        audio.muted = !callState.speakerEnabled;
        audio.volume = callState.speakerEnabled ? 1 : 0;

        try {
            await audio.play();
            played = true;
        } catch (error) {
            console.warn("[IQRANIX AUDIO] Playback remains blocked:", error);
        }
    }

    return played || room.canPlaybackAudio === true;
}


/* =========================================================
   LIVEKIT EVENTS
========================================================= */

function bindRoomEvents(room) {
    room.on(
        RoomEvent.TrackSubscribed,
        (track, publication, participant) => {
            attachRemoteTrack(track, participant, publication);
        }
    );

    room.on(
        RoomEvent.TrackUnsubscribed,
        (track, publication, participant) => {
            detachRemoteTrack(track, participant, publication);
        }
    );

    room.on(
        RoomEvent.ParticipantConnected,
        participant => {
            stopRingtones();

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
            removeRemoteAudio(participant.identity);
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

    room.on(RoomEvent.Reconnecting, () => {
        if (room !== callState.room || callState.cleaningUp) return;

        setText("callStatus", "Connection interrupted. Reconnecting…");
        stopRingtones();
    });

    room.on(RoomEvent.Reconnected, async () => {
        if (room !== callState.room || callState.cleaningUp) return;

        renderExistingParticipants();
        setText(
            "callStatus",
            room.remoteParticipants.size > 0
                ? "Connected"
                : "Waiting for participants…"
        );

        if (room.remoteParticipants.size > 0) {
            startCallTimer();
            stopRingtones();
        }

        await resumeRemoteAudio(room);
        notify("Call connection restored.");
    });

    room.on(RoomEvent.ConnectionStateChanged, state => {
        if (room !== callState.room || callState.cleaningUp) return;

        if (state === "reconnecting") {
            setText("callStatus", "Reconnecting…");
        }
    });

    room.on(RoomEvent.Disconnected, () => {
        if (!callState.cleaningUp && room === callState.room) {
            notify("The call connection ended.");
            cleanupCall();
        }
    });

    room.on(
        RoomEvent.AudioPlaybackStatusChanged,
        playing => {
            if (!playing || !room.canPlaybackAudio) {
                notify(
                    "Call audio needs permission. Tap the speaker button to resume it."
                );
            }
        }
    );

    room.on(
        RoomEvent.MediaDevicesError,
        error => {
            console.error("Media device error:", error);

            notify(
                "Please check your microphone or camera permissions."
            );
        }
    );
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

    video.dataset.trackSid =
        publication.videoTrack.sid;

    publication.videoTrack.attach(video);

    tile.prepend(video);
}


/* =========================================================
   REMOTE TRACK ATTACHMENT
========================================================= */

function attachRemoteTrack(track, participant, publication = null) {
    const room = callState.room;
    if (!room || !participant || !track || callState.cleaningUp) return;

    if (
        participant === room.localParticipant ||
        participant.identity === room.localParticipant.identity ||
        participant.sid === room.localParticipant.sid
    ) {
        return;
    }

    const uid = participant.identity;
    const tile = createParticipantTile(uid, participant.name || uid);

    if (track.kind === Track.Kind.Video) {
        if (!tile) return;
        const trackSid = track.sid || publication?.trackSid || publication?.sid;
        const existingVideo = trackSid
            ? tile.querySelector(`[data-track-sid="${trackSid}"]`)
            : null;
        if (existingVideo) return;

        const video = track.attach();
        video.autoplay = true;
        video.playsInline = true;
        /*
           Remote video elements MUST be muted. If the underlying
           MediaStream carries an audio track, this <video> would
           double-play audio alongside our <audio> element → echo.
        */
        video.muted = true;
        video.className = "remote-call-video";
        if (trackSid) video.dataset.trackSid = trackSid;
        tile.prepend(video);
        return;
    }

    if (track.kind !== Track.Kind.Audio) return;

    if (
        !publication ||
        publication.source !== Track.Source.Microphone
    ) {
        console.warn(
            "[IQRANIX AUDIO] Ignored non-microphone or unidentified audio publication:",
            uid,
            publication?.source ?? "unknown"
        );
        return;
    }

    const container = $("callRemoteAudioContainer");
    if (!container) {
        console.warn("[IQRANIX AUDIO] Remote audio container not found.");
        return;
    }

    const key = getAudioTrackKey(track, publication);
    if (!key) {
        console.warn("[IQRANIX AUDIO] Remote microphone has no usable ID.");
        return;
    }

    const currentKey = callState.audioParticipantKeys.get(uid);
    const existingAudio = callState.audioElements.get(key);
    const existingTrack = callState.audioTracks.get(key);

    if (
        existingAudio &&
        existingTrack === track &&
        existingAudio.isConnected
    ) {
        return;
    }

    if (currentKey && currentKey !== key) {
        const previousTrack = callState.audioTracks.get(currentKey);
        if (previousTrack) {
            removeRemoteAudioTrack(previousTrack, uid);
        } else {
            const previousAudio = callState.audioElements.get(currentKey);
            if (previousAudio) {
                previousAudio.pause();
                previousAudio.srcObject = null;
                previousAudio.remove();
            }
            callState.audioElements.delete(currentKey);
            callState.audioTracks.delete(currentKey);
            callState.audioParticipantKeys.delete(uid);
        }
    }

    if (existingAudio) {
        removeRemoteAudioTrack(existingTrack || track, uid);
    }

    const audio = track.attach();
    audio.autoplay = true;
    audio.playsInline = true;
    audio.muted = !callState.speakerEnabled;
    audio.volume = callState.speakerEnabled ? 1 : 0;
    audio.dataset.trackSid = key;
    audio.dataset.uid = uid;

    container.appendChild(audio);
    callState.audioElements.set(key, audio);
    callState.audioTracks.set(key, track);
    callState.audioParticipantKeys.set(uid, key);

    const playback = audio.play();
    if (playback?.catch) {
        playback.catch(error => {
            console.warn("[IQRANIX AUDIO] Remote playback blocked:", error);
        });
    }

    console.log("[IQRANIX AUDIO] Microphone playback attached:", uid, key);
}


function detachRemoteTrack(track, participant, publication = null) {
    if (!track || !participant) return;
    const uid = participant.identity;

    if (track.kind === Track.Kind.Audio) {
        const key = getAudioTrackKey(track, publication);
        if (key && callState.audioParticipantKeys.get(uid) !== key) {
            removeRemoteAudioTrack(track, uid);
            return;
        }
        removeRemoteAudioTrack(track, uid);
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
                    participant,
                    publication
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
                notify("This call is no longer available.");
                cleanupCall();
                return;
            }

            const updated = snapshot.data();

            callState.activeCall = updated;

            if (updated.status === "ended") {
                stopRingtones();

                if (updated.endReason === "declined") {
                    notify(
                        "The other participant declined the call."
                    );

                } else if (
                    updated.endReason === "connection_failed"
                ) {
                    notify("The call could not connect.");

                } else {
                    notify("The call has ended.");
                }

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
            console.error(
                "Active call listener:",
                error
            );
        }
    );
}


/* =========================================================
   DECLINE DETECTION
========================================================= */

async function handleParticipantStatuses(documents) {
    const callId = callState.activeCallId;
    const call = callState.activeCall;

    if (!callId || !call || !isHost()) return;

    const declinedParticipants = documents.filter(item => {
        const participant = item.data();

        return (
            item.id !== callState.user.uid &&
            participant.status === "declined"
        );
    });

    if (!declinedParticipants.length) return;

    if (isPrivateCall(call)) {
        if (callState.declineHandledCallId === callId) {
            return;
        }

        callState.declineHandledCallId = callId;

        stopRingtones();

        try {
            await updateDoc(callRef(callId), {
                status: "ended",
                endReason: "declined",
                endedAt: serverTimestamp(),
                updatedAt: serverTimestamp()
            });

        } catch (error) {
            console.error(
                "Private-call decline update:",
                error
            );

            notify(
                "The other person declined, but the call status could not be updated."
            );

            await cleanupCall();
        }

        return;
    }

    declinedParticipants.forEach(item => {
        if (callState.declinedNotices.has(item.id)) return;

        callState.declinedNotices.add(item.id);

        notify(
            "A participant declined the group call."
        );
    });
}


function listenToCallParticipants(callId) {
    callState.participantListener?.();

    callState.participantListener = onSnapshot(
        collection(db, "groupCalls", callId, "participants"),

        snapshot => {
            renderParticipantManagement(snapshot.docs);

            handleParticipantStatuses(snapshot.docs);
        },

        error => {
            console.error(
                "Participant listener:",
                error
            );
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
            !["removed", "declined", "left"].includes(
                participant.status
            )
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
        console.error(
            "Remove participant:",
            error
        );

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
            console.error(
                "Incoming LiveKit calls:",
                error
            );
        }
    );
}


function queueIncomingCall(call) {
    if (!call?.id || callState.activeCallId) return;

    if (callState.pendingIncomingCall?.id === call.id) return;

    callState.incomingQueue.set(call.id, call);
    processIncomingQueue();
}


function processIncomingQueue() {
    if (
        callState.activeCallId ||
        callState.pendingIncomingCall ||
        callState.incomingLookupId ||
        callState.cleaningUp ||
        callState.incomingQueue.size === 0
    ) {
        return;
    }

    const [callId, call] = callState.incomingQueue.entries().next().value;
    callState.incomingQueue.delete(callId);

    showIncomingCall(call);
}


function watchInvitation(call) {
    if (callState.invitationWatchers.has(call.id)) return;

    const unsubscribe = onSnapshot(
        participantRef(call.id, callState.user.uid),

        async snapshot => {
            if (!snapshot.exists()) {
                callState.incomingQueue.delete(call.id);
                stopInvitationWatcher(call.id);
                return;
            }

            const participant = snapshot.data();

            if (["removed", "declined", "left"].includes(participant.status)) {
                callState.incomingQueue.delete(call.id);

                if (callState.activeCallId === call.id) {
                    await cleanupCall();
                }

                if (callState.pendingIncomingCall?.id === call.id) {
                    callState.pendingIncomingCall = null;
                    hide("incomingCallOverlay");
                    stopRingtones();
                }

                stopInvitationWatcher(call.id);
                processIncomingQueue();
                return;
            }

            if (participant.status !== "invited") return;

            try {
                const latestSnapshot = await getDoc(callRef(call.id));

                if (!latestSnapshot.exists()) {
                    callState.incomingQueue.delete(call.id);
                    stopInvitationWatcher(call.id);
                    return;
                }

                const latestCall = {
                    id: call.id,
                    ...latestSnapshot.data()
                };

                if (
                    !["waiting", "active"].includes(latestCall.status) ||
                    !latestCall.participantIds?.includes(callState.user.uid)
                ) {
                    callState.incomingQueue.delete(call.id);
                    if (latestCall.status === "ended") {
                        stopInvitationWatcher(call.id);
                    }
                    processIncomingQueue();
                    return;
                }

                queueIncomingCall(latestCall);

            } catch (error) {
                console.error("Refresh incoming invitation:", error);
            }
        },

        error => {
            console.error("Invitation watcher:", error);
        }
    );

    callState.invitationWatchers.set(call.id, unsubscribe);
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
            hostName: name,
            hostProfile: host
        };

        setText("incomingCallerName", name);

        setText(
            "incomingCallType",
            `${call.type === "video" ? "Video" : "Audio"} call`
        );

        show("incomingCallOverlay");

        startIncomingRingtone();

    } catch (error) {
        console.error(
            "Incoming caller profile:",
            error
        );

        if (
            callState.user &&
            !callState.pendingIncomingCall &&
            !callState.activeCallId &&
            callState.incomingLookupId === call.id
        ) {
            callState.pendingIncomingCall = {
                ...call,
                hostName: "IQRANIX member",
                hostProfile: {}
            };
            setText("incomingCallerName", "IQRANIX member");
            setText(
                "incomingCallType",
                `${call.type === "video" ? "Video" : "Audio"} call`
            );
            show("incomingCallOverlay");
            startIncomingRingtone();
        }

    } finally {
        if (callState.incomingLookupId === call.id) {
            callState.incomingLookupId = null;
        }

        if (!callState.pendingIncomingCall) {
            processIncomingQueue();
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
                    displayName: call.hostName,
                    photoURL: getPhoto(call.hostProfile)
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

                if (
                    callState.room ||
                    callState.activeCallId
                ) {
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
        console.error(
            "Accept LiveKit call:",
            error
        );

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
        processIncomingQueue();
    }
}


/* =========================================================
   DECLINE INCOMING CALL
========================================================= */

async function declineIncomingCall() {
    const call = callState.pendingIncomingCall;

    stopRingtones();

    hide("incomingCallOverlay");

    callState.pendingIncomingCall = null;

    if (!call) return;

    try {
        await updateDoc(
            participantRef(call.id, callState.user.uid),
            {
                status: "declined",
                declinedAt: serverTimestamp()
            }
        );

        console.log(
            "[IQRANIX] Invitation declined:",
            call.id
        );

    } catch (error) {
        console.error(
            "Decline call:",
            error
        );

        notify("Unable to decline the call.");
    } finally {
        processIncomingQueue();
    }
}


/* =========================================================
   CALL CONTROLS
========================================================= */

async function toggleCallMute() {
    const room = callState.room;

    if (!room) return;

    try {
        const nextMuted = !callState.muted;

        /*
           setMicrophoneEnabled WITHOUT the second argument.
           The Room's audioCaptureDefaults is the single source of truth.
        */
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

        const publication =
            room.localParticipant.getTrackPublication(
                Track.Source.Microphone
            );

        if (!nextMuted) {
            if (
                publication?.track instanceof LocalAudioTrack &&
                callState.krispSupported &&
                IQRANIX_USE_KRISP &&
                (
                    !callState.krispEnabled ||
                    callState.krispTrack !== publication.track
                )
            ) {
                logMicSettings(publication.track, "Mic after unmute");
                await enableKrispForTrack(
                    publication.track
                );
            }
        }

    } catch (error) {
        console.error(error);

        notify(
            "Unable to change microphone settings."
        );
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
            label.textContent =
                nextEnabled ? "Camera" : "Camera off";
        }

        $("cameraCallButton")?.classList.toggle(
            "active",
            !nextEnabled
        );

        if (nextEnabled) {
            renderLocalParticipant();
        }

    } catch (error) {
        console.error(error);

        notify(
            "Unable to change camera settings."
        );
    }
}


async function toggleCallSpeaker() {
    const nextEnabled = !callState.speakerEnabled;

    callState.speakerEnabled = nextEnabled;

    callState.audioElements.forEach(audio => {
        audio.muted = !nextEnabled;
        audio.volume = nextEnabled ? 1 : 0;
    });

    if (callState.room && nextEnabled) {
        const resumed = await resumeRemoteAudio(callState.room);

        if (!resumed && !callState.room.canPlaybackAudio) {
            notify(
                "Tap again if your browser asks for audio permission, and check your device volume."
            );
        }
    }

    const label =
        $("speakerCallButton")?.querySelector("span");

    if (label) {
        label.textContent = nextEnabled ? "Speaker" : "Muted";
    }

    const speakerButton = $("speakerCallButton");

    speakerButton?.classList.toggle("active", !nextEnabled);
    speakerButton?.setAttribute(
        "aria-label",
        nextEnabled ? "Mute call audio" : "Unmute call audio"
    );
    speakerButton?.setAttribute(
        "aria-pressed",
        String(!nextEnabled)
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

    stopRingtones();

    try {
        if (isHost()) {
            await updateDoc(callRef(id), {
                status: "ended",
                endReason: "host_ended",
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
        console.error(
            "End call update:",
            error
        );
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

    if (callState.krispActivationPromise) {
        try {
            await callState.krispActivationPromise;
        } catch {}
    }

    const krispTrack = callState.krispTrack;

    if (krispTrack) {
        try {
            await krispTrack.stopProcessor();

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
    callState.krispActivationTrack = null;
    callState.krispEnabled = false;
    callState.krispSupported = false;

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
    callState.audioParticipantKeys.clear();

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

    hide("callOverlay");
    hide("incomingCallOverlay");
    hide("callParticipantManagement");

    setText("callDuration", "00:00");
    setText("callStatus", "Connecting...");
    setText("callParticipantCount", "0 participants");

    callState.activeCall = null;
    callState.activeCallId = null;
    callState.activeCallRole = null;
    callState.activeCallContact = null;

    callState.pendingIncomingCall = null;
    callState.incomingLookupId = null;

    callState.muted = false;
    callState.cameraEnabled = true;
    callState.speakerEnabled = true;

    callState.declineHandledCallId = null;
    callState.declinedNotices.clear();

    callState.cleaningUp = false;

    processIncomingQueue();
}


/* =========================================================
   BUTTON EVENT HANDLING
========================================================= */

function bindCallButtons() {
    document.addEventListener(
        "click",
        event => {
            const target =
                event.target instanceof Element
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
        },
        true
    );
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

        if (
            callState.activeCallId ||
            callState.room
        ) {
            await cleanupCall();
        }

        callState.incomingQueue.clear();
        callState.pendingIncomingCall = null;
        callState.incomingLookupId = null;
        callState.user = null;
        callState.profile = null;
        callState.initialized = false;
        hide("incomingCallOverlay");
        stopRingtones();

        return;
    }

    if (callState.initialized && callState.user?.uid === user.uid) return;

    if (callState.initialized && callState.user?.uid !== user.uid) {
        callState.incomingListener?.();
        callState.incomingListener = null;
        callState.invitationWatchers.forEach(unsubscribe => unsubscribe());
        callState.invitationWatchers.clear();
        callState.incomingQueue.clear();
        callState.pendingIncomingCall = null;
        callState.incomingLookupId = null;
        if (callState.room || callState.activeCallId) {
            await cleanupCall();
        }
    }

    callState.initialized = true;
    callState.user = user;

    installAudioUnlock();

    try {
        const profileSnapshot = await getDoc(
            doc(db, "users", user.uid)
        );

        if (profileSnapshot.exists()) {
            callState.profile = profileSnapshot.data();
        }

    } catch (error) {
        console.warn(
            "Call profile:",
            error
        );
    }

    bindCallButtons();
    listenForIncomingCalls();

    console.log(
        "IQRANIX LiveKit calling initialized. Build: 2026-12-19-mobile-audio-v2",
        "| mobile:",
        IS_MOBILE_BROWSER,
        "| use Krisp:",
        IQRANIX_USE_KRISP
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

    stopRingtones();
});
