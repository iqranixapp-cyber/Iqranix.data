import { app, auth, db } from "./firebase-config.js";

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

   Includes:
   - Lazy-loaded LiveKit 2.26.3
   - Lazy-loaded Krisp 0.4.6
   - WebRTC acoustic echo cancellation (AEC) on every supported capture path
   - Krisp noise reduction when supported and successfully activated
   - WebRTC/Android noise suppression fallback when Krisp is unavailable
   - Android native communication audio mode, focus and speaker routing
   - Private-call decline handling
   - Group-call decline handling
   - Duplicate remote audio protection
   - Improved cleanup and failed-join recovery
   - Automatic LiveKit reconnection status handling
   - Remote audio playback recovery after reconnect
   - Queued incoming invitations with fresh Firestore status
   - Duplicate remote audio protection
========================================================= */

const LIVEKIT_WORKER_URL =
    "https://iqranix-livekit.athmanbilal16.workers.dev";

const CALL_NOTIFICATION_WORKER_URL =
    "https://iqranix-fcm-notifications.athmanbilal16.workers.dev";

const LIVEKIT_URL =
    "wss://iqranix-o38vcjic.livekit.cloud";

const LIVEKIT_SDK_URL =
    "https://cdn.jsdelivr.net/npm/livekit-client@2.26.3/+esm";

const MAX_GROUP_PARTICIPANTS = 10;

/*
   IQRANIX audio policy:
   - WebRTC AEC is always requested.
   - WebRTC noise suppression is enabled when Krisp is unavailable.
   - When Krisp is active, browser NS is disabled to avoid stacked filters.
   - AGC stays enabled for consistent microphone level.
*/
const IQRANIX_AUDIO_CAPTURE_DEFAULTS = Object.freeze({
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    channelCount: 1
});

const $ = id => document.getElementById(id);

/* =========================================================
   ANDROID NATIVE COMMUNICATION AUDIO
   AudioManager controls VoIP routing/focus. WebRTC still owns
   the microphone capture session and its AEC/NS processing.
========================================================= */

function updateNativeAudioRouteInfo(info) {
    if (!info || typeof info !== "object") return;

    callState.audioRouteInfo = info;

    if (
        info.aecHardwareAvailable !== undefined ||
        info.noiseSuppressorHardwareAvailable !== undefined
    ) {
        callState.audioEffectInfo = {
            aecHardwareAvailable: info.aecHardwareAvailable === true,
            noiseSuppressorHardwareAvailable:
                info.noiseSuppressorHardwareAvailable === true
        };
    }

    const route = String(info.currentRoute || "system").toLowerCase();
    callState.speakerEnabled = route === "speaker";

    const button = $("speakerCallButton");
    button?.classList.toggle("active", callState.speakerEnabled);
    button?.setAttribute("aria-pressed", String(callState.speakerEnabled));

    const note = document.querySelector(".call-audio-note");
    if (note) {
        const labels = {
            bluetooth: "Bluetooth audio is connected and managed by Android.",
            wired: "A wired headset is connected and managed by Android.",
            speaker: "Phone speaker is active.",
            earpiece: "Phone earpiece is active.",
            system: "Android is managing the current call audio route."
        };
        note.textContent = labels[route] || labels.system;
    }
}

function attachNativeAudioListeners(plugin) {
    if (!plugin?.addListener || callState.nativeAudioListenersAttached) return;

    callState.nativeAudioListenersAttached = true;

    Promise.resolve(plugin.addListener("audioDevicesChanged", info => {
        updateNativeAudioRouteInfo(info);
    })).then(handle => {
        if (handle) callState.nativeAudioListenerHandles.push(handle);
    }).catch(error => {
        callState.nativeAudioListenersAttached = false;
        console.warn("[IQRANIX AUDIO] Device-route listener unavailable:", error);
    });

    Promise.resolve(plugin.addListener("audioFocusChanged", info => {
        const change = Number(info?.change);
        callState.nativeAudioFocusLost = change < 0;

        if (change < 0 && callState.room) {
            setText("callStatus", "Audio focus interrupted. Waiting for system audio…");
        }

        if (change === 1 && callState.room && !callState.cleaningUp) {
            recoverActiveCallAudio("audio-focus-restored");
        }
    })).then(handle => {
        if (handle) callState.nativeAudioListenerHandles.push(handle);
    }).catch(error => {
        console.warn("[IQRANIX AUDIO] Audio-focus listener unavailable:", error);
    });
}

async function refreshNativeAudioRoutes() {
    const plugin = await getIqrAudioPlugin();
    if (!plugin?.getAudioRoutes) return null;

    try {
        const info = await plugin.getAudioRoutes();
        updateNativeAudioRouteInfo(info);
        return info;
    } catch (error) {
        console.warn("[IQRANIX AUDIO] Could not read audio routes:", error);
        return null;
    }
}

async function getIqrAudioPlugin() {
    const capacitor = window.Capacitor;
    if (!capacitor || capacitor.getPlatform?.() !== "android") return null;

    if (callState.nativeAudioPlugin) {
        attachNativeAudioListeners(callState.nativeAudioPlugin);
        return callState.nativeAudioPlugin;
    }

    if (capacitor.Plugins?.IqrAudio) {
        callState.nativeAudioPlugin = capacitor.Plugins.IqrAudio;
        attachNativeAudioListeners(callState.nativeAudioPlugin);
        return callState.nativeAudioPlugin;
    }

    try {
        // Register the JS proxy explicitly. Checking isPluginAvailable before
        // registerPlugin can report false for a valid custom native plugin.
        const core = await import("https://cdn.jsdelivr.net/npm/@capacitor/core@8/+esm");
        if (typeof core.registerPlugin !== "function") return null;

        callState.nativeAudioPlugin = core.registerPlugin("IqrAudio");
        attachNativeAudioListeners(callState.nativeAudioPlugin);
        return callState.nativeAudioPlugin;
    } catch (error) {
        console.warn("[IQRANIX AUDIO] Native audio bridge unavailable:", error);
        return null;
    }
}

async function startNativeCallAudio() {
    if (callState.nativeAudioActive) return true;

    const plugin = await getIqrAudioPlugin();
    if (!plugin?.startCallAudio) return false;

    try {
        const result = await plugin.startCallAudio();
        callState.nativeAudioActive =
            result?.active === true && result?.audioFocusGranted !== false;
        console.log("[IQRANIX AUDIO] Android communication mode:", result);
        await refreshNativeAudioRoutes();
        return callState.nativeAudioActive;
    } catch (error) {
        callState.nativeAudioActive = false;
        console.warn("[IQRANIX AUDIO] Could not activate Android call mode:", error);
        return false;
    }
}

async function setNativeSpeakerphone(enabled) {
    const plugin = await getIqrAudioPlugin();
    if (!plugin?.setSpeakerphone) return false;

    try {
        const result = await plugin.setSpeakerphone({ enabled: !!enabled });
        if (result?.success === true) {
            await refreshNativeAudioRoutes();
            return true;
        }
        return false;
    } catch (error) {
        console.warn("[IQRANIX AUDIO] Android route selection failed:", error);
        return false;
    }
}

async function stopNativeCallAudio() {
    const plugin = callState.nativeAudioPlugin;
    callState.nativeAudioActive = false;
    if (!plugin?.stopCallAudio) return;

    try {
        await plugin.stopCallAudio();
    } catch (error) {
        console.warn("[IQRANIX AUDIO] Android call audio cleanup:", error);
    }
}

function getAudioCaptureOptions() {
    return {
        ...IQRANIX_AUDIO_CAPTURE_DEFAULTS,
        // Krisp and WebRTC noise suppression should not process the same
        // microphone signal simultaneously.
        noiseSuppression: !callState.krispSupported
    };
}

function logMicrophoneProcessing(track) {
    const mediaTrack = track?.mediaStreamTrack;
    const settings = mediaTrack?.getSettings?.() || {};
    const constraints = mediaTrack?.getConstraints?.() || {};

    console.info("[IQRANIX AUDIO] Capture diagnostics", {
        platform: window.Capacitor?.getPlatform?.() || "web",
        echoCancellation: settings.echoCancellation ?? constraints.echoCancellation ?? "unknown",
        noiseSuppression: settings.noiseSuppression ?? constraints.noiseSuppression ?? "unknown",
        autoGainControl: settings.autoGainControl ?? constraints.autoGainControl ?? "unknown",
        krispActive: callState.krispEnabled,
        androidHardwareEffectsAvailable: callState.audioEffectInfo || "unknown",
        androidEffectNote: "Availability is a device capability check, not proof that an effect is attached to this WebView microphone session.",
        sampleRate: settings.sampleRate ?? "unknown",
        channelCount: settings.channelCount ?? "unknown"
    });
}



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
    speakerEnabled: false,
    nativeAudioActive: false,
    nativeAudioPlugin: null,
    audioCaptureOptions: { ...IQRANIX_AUDIO_CAPTURE_DEFAULTS },
    audioRouteInfo: null,
    audioEffectInfo: null,
    nativeAudioListenersAttached: false,
    nativeAudioListenerHandles: [],
    nativeAudioFocusLost: false,
    audioResumePromise: null,

    audioElements: new Map(),
    audioTracks: new Map(),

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
========================================================= */

async function enableKrispForTrack(track) {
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

        // Record microphone settings before Krisp activation.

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

            if (typeof processor.isEnabled === "function") {
                const enabled = await processor.isEnabled();
                if (!enabled) {
                    throw new Error("Krisp processor did not confirm its enabled state.");
                }
            }

            callState.krispProcessor = processor;
            callState.krispTrack = track;
            callState.krispEnabled = true;

            console.log("[IQRANIX AUDIO] Krisp activated.");

            // Record microphone settings after activation.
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

            // Preserve echo cancellation on the fallback path.
            try {
                const mediaTrack = track.mediaStreamTrack;

                if (mediaTrack?.applyConstraints) {
                    await mediaTrack.applyConstraints({
                        echoCancellation: { ideal: true },
                        noiseSuppression: { ideal: true },
                        autoGainControl: { ideal: true }
                    });
                    console.info(
                        "[IQRANIX AUDIO] WebRTC processing fallback applied after Krisp activation failed."
                    );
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

const IQRANIX_SOUND_FILES = Object.freeze({
    incoming: "./iqranix-islamic-blend-incoming.wav",
    outgoing: "./iqranix-islamic-blend-outgoing.wav",
    message: "./iqranix-islamic-blend-message.wav"
});

function getIqraniXSound(id, file) {
    let audio = $(id);
    if (!audio) {
        audio = document.createElement("audio");
        audio.id = id;
        audio.preload = "auto";
        audio.playsInline = true;
        audio.src = file;
        audio.setAttribute("aria-hidden", "true");
        audio.style.display = "none";
        document.body.appendChild(audio);
    } else if (!audio.src || !audio.src.endsWith(file.replace(/^\.\//, ""))) {
        audio.src = file;
    }
    return audio;
}

function playRingtone(id, file) {
    const audio = getIqraniXSound(id, file);
    try {
        audio.loop = true;
        audio.volume = 0.82;
        const playback = audio.play();
        if (playback?.catch) playback.catch(error => {
            console.warn("[IQRANIX AUDIO] Ringtone playback:", error);
        });
    } catch (error) {
        console.warn("[IQRANIX AUDIO] Ringtone error:", error);
    }
}

function startIncomingRingtone() {
    stopRingtones();
    playRingtone("iqranixIncomingRingtone", IQRANIX_SOUND_FILES.incoming);
}

function startOutgoingRingback() {
    stopRingtones();
    playRingtone("iqranixOutgoingRingback", IQRANIX_SOUND_FILES.outgoing);
}

function playIqraniXMessageAlert() {
    const audio = getIqraniXSound("iqranixMessageAlert", IQRANIX_SOUND_FILES.message);
    audio.loop = false;
    audio.volume = 0.72;
    audio.currentTime = 0;
    return audio.play().catch(error => {
        console.warn("[IQRANIX AUDIO] Message alert playback:", error);
        return false;
    });
}

function stopRingtones() {
    [
        $("iqranixIncomingRingtone"),
        $("iqranixOutgoingRingback")
    ].forEach(audio => {
        if (!audio) return;
        audio.pause();
        try { audio.currentTime = 0; } catch {}
    });
}


/* =========================================================
   REMOTE AUDIO CLEANUP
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
    const storedTrack = callState.audioTracks.get(key);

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
    const firebaseProjectId = app?.options?.projectId;
    if (!firebaseProjectId) {
        throw new Error("The Firebase project ID is missing from the app configuration.");
    }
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
            body: JSON.stringify({ callId, projectId: firebaseProjectId })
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
   INCOMING CALL PUSH NOTIFICATIONS
========================================================= */

async function requestIncomingCallNotifications(callId) {
    if (!callState.user || !callId) return false;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);

    try {
        const firebaseToken = await callState.user.getIdToken();

        const response = await fetch(CALL_NOTIFICATION_WORKER_URL, {
            method: "POST",
            cache: "no-store",
            signal: controller.signal,
            headers: {
                Authorization: `Bearer ${firebaseToken}`,
                "Content-Type": "application/json",
                Accept: "application/json"
            },
            body: JSON.stringify({
                type: "call",
                callId
            })
        });

        const result = await response.json().catch(() => ({}));

        if (!response.ok || result.success !== true) {
            console.warn(
                "[IQRANIX CALL] Incoming call notification was not accepted:",
                result.error || `HTTP ${response.status}`
            );
            return false;
        }

        console.log(
            "[IQRANIX CALL] Incoming call notifications processed:",
            {
                callId,
                sent: result.sent || 0,
                failed: result.failed || 0,
                skipped: result.skipped || 0
            }
        );

        return true;

    } catch (error) {
        console.warn(
            "[IQRANIX CALL] Push notification request failed:",
            error?.message || error
        );
        return false;

    } finally {
        clearTimeout(timeoutId);
    }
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

        // Send push alerts only after the host has joined successfully.
        // A notification failure must never terminate the LiveKit call.
        await requestIncomingCallNotifications(createdCall.id);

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

        // Notify invited members after the host is connected.
        // Push failures do not interrupt the group call.
        await requestIncomingCallNotifications(createdCall.id);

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

    // Re-read the authoritative call record immediately before joining.
    // This prevents stale notification taps or delayed listeners from
    // connecting a participant to a call that has already ended.
    const latestSnapshot = await getDoc(callRef(callId));
    if (!latestSnapshot.exists()) {
        throw new Error("This call is no longer available.");
    }
    const latestCall = latestSnapshot.data();
    if (!["waiting", "active"].includes(latestCall.status)) {
        throw new Error("This call has already ended or is no longer available.");
    }
    if (!Array.isArray(latestCall.participantIds) ||
        !latestCall.participantIds.includes(callState.user?.uid)) {
        throw new Error("You are no longer invited to this call.");
    }
    call = { ...(call || {}), ...latestCall };

    callState.activeCallId = callId;
    callState.activeCall = call;
    callState.activeCallRole = role;
    callState.cleaningUp = false;

    callState.declineHandledCallId = null;
    callState.declinedNotices.clear();

    callState.muted = false;
    callState.cameraEnabled = true;
    callState.speakerEnabled = false;
    callState.nativeAudioActive = false;
    callState.audioCaptureOptions = { ...IQRANIX_AUDIO_CAPTURE_DEFAULTS };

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

    // Put Android into its VoIP communication audio mode before WebRTC
    // opens the microphone. On web, this safely becomes a no-op.
    await startNativeCallAudio();

    // Load LiveKit and request the short-lived room credential immediately.
    // Krisp initialization runs in parallel and is optional; it must not delay
    // the token request or prevent the call from connecting.
    await loadLiveKitModule();

    const credentialsPromise = requestLiveKitToken(callId);

    const krispPromise = (async () => {
        try {
            await loadKrispModule();
            callState.krispSupported = isKrispNoiseFilterSupported();
        } catch (error) {
            callState.krispSupported = false;
            console.warn("[IQRANIX AUDIO] Krisp unavailable:", error);
        }
    })();

    setText("callStatus", "Securing call access…");

    // Resolve the token and the Krisp capability check together BEFORE
    // freezing microphone constraints or creating the LiveKit room. This
    // removes the race where WebRTC NS could remain enabled after Krisp
    // had already become available.
    const [credentials] = await Promise.all([
        credentialsPromise,
        krispPromise
    ]);

    console.log(
        "[IQRANIX AUDIO] Krisp supported:",
        callState.krispSupported
    );

    // Keep WebRTC AEC enabled. Select exactly one primary noise reducer:
    // Krisp when supported, otherwise WebRTC noise suppression.
    callState.audioCaptureOptions = getAudioCaptureOptions();
    const audioCaptureDefaults = callState.audioCaptureOptions;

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

            if (callState.krispSupported) {
                await enableKrispForTrack(publication.track);
            }
            logMicrophoneProcessing(publication.track);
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

    // Krisp capability detection completed before Room creation, so the
    // capture defaults below are already consistent with the selected path.
    if (call.type === "video") {
        await room.localParticipant.setCameraEnabled(true);
    }

    await room.localParticipant.setMicrophoneEnabled(
        true,
        callState.audioCaptureOptions
    );

    const microphonePublication =
        room.localParticipant.getTrackPublication(
            Track.Source.Microphone
        );

    const microphoneTrack = microphonePublication?.track;

    if (microphoneTrack instanceof LocalAudioTrack) {
        if (callState.krispSupported) {
            const krispStarted = await enableKrispForTrack(microphoneTrack);
            if (!krispStarted) {
                callState.audioCaptureOptions = {
                    ...callState.audioCaptureOptions,
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true
                };
            }
        }
        logMicrophoneProcessing(microphoneTrack);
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

        audio.muted = false;
        audio.volume = 1;

        try {
            await audio.play();
            played = true;
        } catch (error) {
            console.warn("[IQRANIX AUDIO] Playback remains blocked:", error);
        }
    }

    return played || room.canPlaybackAudio === true;
}

async function recoverActiveCallAudio(reason = "resume") {
    const room = callState.room;
    if (!room || room !== callState.room || callState.cleaningUp) return false;
    if (callState.audioResumePromise) return callState.audioResumePromise;

    const recovery = (async () => {
        if (
            window.Capacitor?.getPlatform?.() === "android" &&
            !callState.nativeAudioActive
        ) {
            await startNativeCallAudio();
        }

        try {
            await room.startAudio();
        } catch (error) {
            console.warn("[IQRANIX AUDIO] Audio unlock during recovery:", error);
        }

        const played = await resumeRemoteAudio(room);
        if (room !== callState.room || callState.cleaningUp) return false;

        await refreshNativeAudioRoutes();

        if (room.remoteParticipants.size > 0) {
            setText("callStatus", "Connected");
        }

        console.info("[IQRANIX AUDIO] Active call audio recovery:", reason);
        return played || room.canPlaybackAudio === true;
    })();

    callState.audioResumePromise = recovery;

    try {
        return await recovery;
    } finally {
        if (callState.audioResumePromise === recovery) {
            callState.audioResumePromise = null;
        }
    }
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

        await recoverActiveCallAudio("livekit-reconnected");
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

function attachRemoteTrack(track, participant) {
    const room = callState.room;
    if (!room || !participant || !track) return;

    // Never attach or play the local microphone as remote audio.
    if (
        participant === room.localParticipant ||
        participant.identity === room.localParticipant.identity ||
        participant.sid === room.localParticipant.sid
    ) {
        console.warn(
            "[IQRANIX AUDIO] Ignored local participant track attachment."
        );
        return;
    }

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

    // Avoid attaching the same remote track twice.
    if (
        existingAudio &&
        existingTrack === track &&
        existingAudio.isConnected
    ) {
        return;
    }

    if (existingAudio) {
        removeRemoteAudioTrack(existingTrack || track);
    }

    const audio = track.attach();

    audio.autoplay = true;
    audio.playsInline = true;
    audio.muted = false;

    audio.volume = 1;

    audio.dataset.trackSid = key;
    audio.dataset.uid = uid;

    container.appendChild(audio);

    callState.audioElements.set(key, audio);
    callState.audioTracks.set(key, track);

    const playback = audio.play();

    if (playback?.catch) {
        playback.catch(error => {
            console.warn(
                "[IQRANIX AUDIO] Remote playback blocked:",
                error
            );
        });
    }

    console.log(
        "[IQRANIX AUDIO] Remote audio attached:",
        uid,
        key
    );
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
                notify("This call is no longer available.");
                cleanupCall();
                return;
            }

            const updated = snapshot.data();

            callState.activeCall = updated;

            if (["ended", "cancelled"].includes(updated.status)) {
                stopRingtones();

                if (updated.endReason === "declined") {
                    notify(
                        "The other participant declined the call."
                    );

                } else if (
                    updated.endReason === "connection_failed"
                ) {
                    notify("The call could not connect.");

                } else if (updated.status === "cancelled") {
                    notify("The call invitation was cancelled.");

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

    if (!callId || !call) return;

    const otherParticipants = documents.filter(item => item.id !== callState.user.uid);

    // In a private call, either participant leaving or declining ends the
    // entire session. Both devices listen for this terminal participant state.
    if (isPrivateCall(call)) {
        const terminalParticipant = otherParticipants.find(item =>
            ["left", "removed", "declined"].includes(item.data()?.status)
        );

        if (terminalParticipant) {
            if (callState.declineHandledCallId === callId) return;

            callState.declineHandledCallId = callId;
            stopRingtones();

            if (isHost()) {
                const terminalStatus = terminalParticipant.data()?.status;
                try {
                    await updateDoc(callRef(callId), {
                        status: "ended",
                        endReason: terminalStatus === "declined" ? "declined" : "participant_left",
                        endedAt: serverTimestamp(),
                        updatedAt: serverTimestamp()
                    });
                } catch (error) {
                    console.error("Private call departure finalization:", error);
                }
            }

            await cleanupCall();
            return;
        }

        return;
    }

    if (!isHost()) return;

    const declinedParticipants = otherParticipants.filter(item =>
        item.data()?.status === "declined"
    );

    // A single group decline must not end the group call.
    declinedParticipants.forEach(item => {
        if (callState.declinedNotices.has(item.id)) return;

        callState.declinedNotices.add(item.id);
        notify("A participant declined the group call.");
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

    try {
        // Remove an already-connected participant from LiveKit first.
        // The Worker authorizes this request against the current Firestore
        // participant list, so do not remove that list entry beforehand.
        if (previousStatus === "joined") {
            const firebaseToken =
                await callState.user.getIdToken();

            const response = await fetch(
                `${LIVEKIT_WORKER_URL}/remove`,
                {
                    method: "POST",
                    cache: "no-store",
                    headers: {
                        Authorization: `Bearer ${firebaseToken}`,
                        "Content-Type": "application/json",
                        Accept: "application/json"
                    },
                    body: JSON.stringify({
                        callId: id,
                        participantId: uid
                    })
                }
            );

            const result = await response.json().catch(() => ({}));

            if (!response.ok || !result.success) {
                console.error(
                    "LiveKit removal response:",
                    result
                );

                notify(
                    result.error ||
                    "LiveKit could not remove this participant. Their call record was left unchanged."
                );

                return;
            }
        }

        // Update Firestore only after the LiveKit removal succeeds.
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

        await batch.commit();

        notify("Participant removed.");

    } catch (error) {
        console.error(
            "Remove participant:",
            error
        );

        notify(
            previousStatus === "joined"
                ? "The removal could not be fully completed. Refresh the call and check the participant list."
                : "Unable to remove participant."
        );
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
                    ["ended", "cancelled", "rejected", "missed"].includes(call.status) ||
                    !["waiting", "active"].includes(call.status) ||
                    !call.participantIds?.includes(callState.user.uid)
                ) {
                    callState.incomingQueue.delete(call.id);

                    if (callState.pendingIncomingCall?.id === call.id) {
                        callState.pendingIncomingCall = null;
                        hide("incomingCallOverlay");
                        stopRingtones();
                    }

                    if (callState.incomingLookupId === call.id) {
                        callState.incomingLookupId = null;
                    }

                    stopInvitationWatcher(call.id);
                    processIncomingQueue();
                    return;
                }

                watchInvitation(call);
            });

            for (const [id] of callState.invitationWatchers) {
                if (!found.has(id)) {
                    callState.incomingQueue.delete(id);

                    if (callState.pendingIncomingCall?.id === id) {
                        callState.pendingIncomingCall = null;
                        hide("incomingCallOverlay");
                        stopRingtones();
                    }

                    if (callState.incomingLookupId === id) {
                        callState.incomingLookupId = null;
                    }

                    stopInvitationWatcher(id);
                }
            }

            processIncomingQueue();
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

            // Read the latest call document instead of trusting the stale
            // call object captured when the invitation listener was created.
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
                    stopInvitationWatcher(call.id);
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

    // Clear immediately to prevent double taps.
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

        await room.localParticipant.setMicrophoneEnabled(
            !nextMuted,
            callState.audioCaptureOptions || IQRANIX_AUDIO_CAPTURE_DEFAULTS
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
                (
                    !callState.krispEnabled ||
                    callState.krispTrack !== publication.track
                )
            ) {
                await enableKrispForTrack(
                    publication.track
                );

            } else {
            }

        } else {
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

    if (callState.nativeAudioActive) {
        const routed = await setNativeSpeakerphone(nextEnabled);
        if (!routed) {
            notify("Could not change the phone audio route. Check the connected audio devices.");
            return;
        }
    } else {
        // Browsers do not expose a universal speaker/earpiece switch.
        // Never fake this by muting the other participant.
        notify("Use your device's audio output controls to switch speaker or headset.");
        return;
    }

    callState.speakerEnabled = nextEnabled;

    const routeIsSpeaker = callState.audioRouteInfo
        ? callState.audioRouteInfo.currentRoute === "speaker"
        : nextEnabled;
    callState.speakerEnabled = routeIsSpeaker;

    const button = $("speakerCallButton");
    button?.classList.toggle("active", routeIsSpeaker);
    button?.setAttribute("aria-pressed", String(routeIsSpeaker));

    const label = button?.querySelector("small") || button?.querySelector("strong");
    if (label) label.textContent = routeIsSpeaker ? "Speaker on" : "Speaker";

    if (callState.room) await recoverActiveCallAudio("speaker-route-changed");
}

async function selectBluetoothAudio() {
    const plugin = await getIqrAudioPlugin();
    if (!plugin) {
        notify("Android audio routing is unavailable on this device.");
        return;
    }

    try {
        let result = null;

        // Prefer an actual Android communication Bluetooth device. If none
        // is connected, try a wired headset before returning to system audio.
        if (plugin.selectAudioRoute) {
            result = await plugin.selectAudioRoute({ route: "bluetooth" });
            if (result?.success !== true) {
                result = await plugin.selectAudioRoute({ route: "wired" });
            }
        }

        if (result?.success !== true) {
            result = await plugin.setSpeakerphone({ enabled: false });
        }

        if (result?.success !== true) {
            notify("No Bluetooth or wired call-audio device is available. Check Android Bluetooth or headset settings.");
            return;
        }

        const info = await refreshNativeAudioRoutes();
        const route = String(info?.currentRoute || "system").toLowerCase();

        if (route === "bluetooth") {
            notify("Bluetooth headset audio is active.");
        } else if (route === "wired") {
            notify("Wired headset audio is active.");
        } else if (route === "earpiece") {
            notify("No headset route was selected. Phone earpiece audio is active.");
        } else {
            notify("Android is managing the available call-audio route.");
        }
    } catch (error) {
        console.warn("[IQRANIX AUDIO] Headset route selection failed:", error);
        notify("Could not select the headset route. Check Android call audio settings.");
    }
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
    const activeCall = callState.activeCall;

    if (!id) {
        await cleanupCall();
        return;
    }

    stopRingtones();
    let updateFailed = false;

    if (isPrivateCall(activeCall)) {
        // Attempt both writes independently. A failed participant update
        // must not prevent the host from ending the authoritative call doc.
        try {
            await updateDoc(
                participantRef(id, callState.user.uid),
                {
                    status: "left",
                    leftAt: serverTimestamp()
                }
            );
        } catch (error) {
            updateFailed = true;
            console.error("Private call participant departure:", error);
        }

        if (isHost()) {
            try {
                await updateDoc(callRef(id), {
                    status: "ended",
                    endReason: "host_ended",
                    endedAt: serverTimestamp(),
                    updatedAt: serverTimestamp()
                });
            } catch (error) {
                updateFailed = true;
                console.error("Private call final status update:", error);
            }
        }
    } else if (isHost()) {
        try {
            await updateDoc(callRef(id), {
                status: "ended",
                endReason: "host_ended",
                endedAt: serverTimestamp(),
                updatedAt: serverTimestamp()
            });
        } catch (error) {
            updateFailed = true;
            console.error("Group call final status update:", error);
        }
    } else {
        try {
            await updateDoc(
                participantRef(id, callState.user.uid),
                {
                    status: "left",
                    leftAt: serverTimestamp()
                }
            );
        } catch (error) {
            updateFailed = true;
            console.error("Group call participant departure:", error);
        }
    }

    if (updateFailed) {
        notify("Your device left the call, but the server could not confirm every status update.");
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

    // Wait for any pending Krisp activation.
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

    await stopNativeCallAudio();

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
    callState.speakerEnabled = false;
    callState.audioCaptureOptions = { ...IQRANIX_AUDIO_CAPTURE_DEFAULTS };


    callState.declineHandledCallId = null;
    callState.declinedNotices.clear();

    callState.cleaningUp = false;

    // A different invitation may have arrived while this call was active.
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
                "#voiceCallButton, #videoCallButton, #endCallButton, #muteCallButton, #speakerCallButton, #bluetoothAudioButton, #callAudioMenuButton, #cameraCallButton, #acceptCallButton, #declineCallButton, #showCallParticipantsButton, #closeCallParticipants, #minimizeCallButton"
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
                    hide("callAudioMenu");
                    toggleCallSpeaker();
                    break;

                case "bluetoothAudioButton":
                    hide("callAudioMenu");
                    selectBluetoothAudio();
                    break;

                case "callAudioMenuButton": {
                    const menu = $("callAudioMenu");
                    if (menu) menu.hidden = !menu.hidden;
                    button.setAttribute("aria-expanded", String(menu ? !menu.hidden : false));
                    break;
                }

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

        callState.user = null;
        callState.profile = null;
        callState.initialized = false;

        return;
    }

    if (callState.initialized) return;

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

    if (pendingNativeCallAction) {
        const action = pendingNativeCallAction;
        pendingNativeCallAction = null;
        queueMicrotask(() => handleNativeCallAction(action));
    }

    // Read a native Answer/Decline action saved before or during app launch.
    await consumePendingNativeCallAction();

    console.log(
        "IQRANIX LiveKit calling initialized. Build: 2026-12-24-phase3-audio-recovery-v1"
    );
});


/* =========================================================
   NATIVE ANDROID CALL ACTIONS

   The native Android bridge dispatches the custom event
   "iqranixNativeCallAction" with:
   { callId: string, action: "answer" | "decline" }
========================================================= */

let pendingNativeCallAction = null;
let nativeCallActionBusy = false;

// The Android page router transfers a notification action through the URL
// after consuming it from the native bridge on a cold app launch.
(() => {
    const params = new URLSearchParams(window.location.search);
    const callId = params.get("iqranixCallId");
    const action = params.get("iqranixCallAction");

    if (
        callId &&
        ["answer", "decline"].includes(action)
    ) {
        pendingNativeCallAction = { callId, action };
        params.delete("iqranixCallId");
        params.delete("iqranixCallAction");

        const query = params.toString();
        const cleanUrl = window.location.pathname +
            (query ? "?" + query : "") +
            window.location.hash;

        window.history.replaceState({}, document.title, cleanUrl);
    }
})();

async function handleNativeCallAction(detail = {}) {
    const callId = typeof detail.callId === "string"
        ? detail.callId.trim()
        : "";

    const action = detail.action;

    if (!callId || !["answer", "decline"].includes(action)) {
        console.warn("[IQRANIX CALL] Invalid native call action.");
        return false;
    }

    // Wait until Firebase authentication and the call listeners are ready.
    if (!callState.user || !callState.initialized) {
        pendingNativeCallAction = { callId, action };
        return false;
    }

    if (nativeCallActionBusy) {
        pendingNativeCallAction = { callId, action };
        return false;
    }

    nativeCallActionBusy = true;

    try {
        if (callState.activeCallId) {
            if (callState.activeCallId === callId) return true;
            notify("You are already in another call.");
            return false;
        }

        // A notification action can open the app before the Firestore
        // invitation listener has populated the incoming-call queue.
        if (callState.pendingIncomingCall?.id !== callId) {
            const [callSnapshot, participantSnapshot] = await Promise.all([
                getDoc(callRef(callId)),
                getDoc(participantRef(callId, callState.user.uid))
            ]);

            if (!callSnapshot.exists() || !participantSnapshot.exists()) {
                notify("This call invitation is no longer available.");
                return false;
            }

            const call = {
                id: callId,
                ...callSnapshot.data()
            };

            const participant = participantSnapshot.data();

            if (
                !["waiting", "active"].includes(call.status) ||
                !call.participantIds?.includes(callState.user.uid) ||
                participant.status !== "invited"
            ) {
                notify("This call is no longer available.");
                return false;
            }

            const hostSnapshot = await getDoc(
                doc(db, "users", call.hostId)
            );

            const host = hostSnapshot.exists()
                ? hostSnapshot.data()
                : {};

            callState.pendingIncomingCall = {
                ...call,
                hostName: getName(host),
                hostProfile: host
            };
        }

        if (action === "answer") {
            await acceptIncomingCall();
        } else {
            await declineIncomingCall();
        }

        return true;

    } catch (error) {
        console.error("[IQRANIX CALL] Native action failed:", error);
        notify(error?.message || "Unable to process the call action.");
        return false;

    } finally {
        nativeCallActionBusy = false;

        if (pendingNativeCallAction && callState.user && callState.initialized) {
            const nextAction = pendingNativeCallAction;
            pendingNativeCallAction = null;

            queueMicrotask(() => handleNativeCallAction(nextAction));
        }
    }
}

async function consumePendingNativeCallAction() {
    const bridge = window.Capacitor?.Plugins?.IqranixCallBridge;

    if (!bridge || typeof bridge.getPendingCallAction !== "function") {
        return false;
    }

    try {
        const result = await bridge.getPendingCallAction();

        if (
            result?.pending === true &&
            typeof result.callId === "string" &&
            ["answer", "decline"].includes(result.action)
        ) {
            await handleNativeCallAction({
                callId: result.callId,
                action: result.action
            });
            return true;
        }

    } catch (error) {
        console.warn("[IQRANIX CALL] Native action bridge:", error);
    }

    return false;
}

// A notification action may be tapped while IQRANIX is already running.
window.addEventListener("focus", () => {
    consumePendingNativeCallAction();
});

document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
        consumePendingNativeCallAction();
    }
});

window.addEventListener("iqranixNativeCallAction", event => {
    handleNativeCallAction(event.detail || {});
});

/* Keep an established LiveKit room alive while the WebView moves between
   foreground/background states. On return, recover audio playback and
   reassert Android communication mode without changing the user's mute state. */
function requestCallAudioRecovery(reason) {
    if (document.visibilityState === "hidden" || !callState.room) return;
    window.setTimeout(() => {
        if (document.visibilityState === "visible") {
            recoverActiveCallAudio(reason);
        }
    }, 250);
}

document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
        requestCallAudioRecovery("webview-visible");
    }
});

window.addEventListener("focus", () => {
    requestCallAudioRecovery("window-focus");
});

window.addEventListener("pageshow", () => {
    requestCallAudioRecovery("page-show");
});

window.addEventListener("online", () => {
    requestCallAudioRecovery("network-restored");
});

window.addEventListener("offline", () => {
    if (callState.room) {
        setText("callStatus", "Network interrupted. Waiting to reconnect…");
    }
});


/* =========================================================
   PUBLIC API
========================================================= */

window.IQRANIXCalls = {
    startGroupCall,
    startPrivateCall,
    endCall,
    acceptIncomingCall,
    declineIncomingCall,
    handleNativeCallAction,
    consumePendingNativeCallAction,
    playMessageAlert: playIqraniXMessageAlert,

    getActiveCall: () => callState.activeCall,

    getActiveCallId: () => callState.activeCallId
};


/* =========================================================
   PAGE EXIT CLEANUP
========================================================= */

window.addEventListener("beforeunload", () => {
    callState.nativeAudioListenerHandles.forEach(handle => {
        try {
            handle?.remove?.();
        } catch {}
    });
    callState.nativeAudioListenerHandles = [];
    callState.nativeAudioListenersAttached = false;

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
