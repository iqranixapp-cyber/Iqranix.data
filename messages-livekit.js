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

   Includes:
   - Lazy-loaded LiveKit 2.26.3
   - Lazy-loaded Krisp 0.4.6
   - WebRTC echo cancellation request
   - Krisp background noise reduction
   - Browser noise suppression fallback
   - Private-call decline handling
   - Group-call decline handling
   - Duplicate remote audio protection
   - Improved cleanup
   - On-screen Audio Diagnostics panel
========================================================= */

const LIVEKIT_WORKER_URL =
    "https://iqranix-livekit.athmanbilal16.workers.dev";

const LIVEKIT_URL =
    "wss://iqranix-o38vcjic.livekit.cloud";

const LIVEKIT_SDK_URL =
    "https://cdn.jsdelivr.net/npm/livekit-client@2.26.3/+esm";

const MAX_GROUP_PARTICIPANTS = 10;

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

    participantTiles: new Map(),

    krispProcessor: null,
    krispTrack: null,
    krispActivationPromise: null,
    krispActivationTrack: null,
    krispEnabled: false,
    krispSupported: false,

    echoWarningShown: false,

    cleaningUp: false,
    initialized: false,
    audioUnlocked: false,

    declineHandledCallId: null,
    declinedNotices: new Set(),

    // Audio diagnostics snapshots.
    audioDiagnostics: {
        beforeKrisp: null,
        afterKrisp: null,
        current: null
    }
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
   AUDIO DIAGNOSTICS
========================================================= */

function diagnosticValue(value) {
    if (value === true) return "ON";
    if (value === false) return "OFF";

    return "Not reported";
}


function getMicrophoneTrack() {
    if (!callState.room || !Track) return null;

    const publication =
        callState.room.localParticipant
            ?.getTrackPublication(Track.Source.Microphone);

    return publication?.track || null;
}


function captureAudioDiagnostics(track = null, stage = "current") {
    try {
        const liveKitTrack = track || getMicrophoneTrack();
        const mediaTrack = liveKitTrack?.mediaStreamTrack;

        if (!mediaTrack) {
            renderAudioDiagnostics();
            return null;
        }

        const settings =
            typeof mediaTrack.getSettings === "function"
                ? mediaTrack.getSettings()
                : {};

        const constraints =
            typeof mediaTrack.getConstraints === "function"
                ? mediaTrack.getConstraints()
                : {};

        const result = {
            stage,
            capturedAt: new Date().toLocaleTimeString(),

            readyState: mediaTrack.readyState ?? "Not reported",
            enabled: mediaTrack.enabled ?? null,
            muted: mediaTrack.muted ?? null,

            echoCancellation:
                settings.echoCancellation ?? null,

            noiseSuppression:
                settings.noiseSuppression ?? null,

            autoGainControl:
                settings.autoGainControl ?? null,

            sampleRate:
                settings.sampleRate ?? "Not reported",

            channelCount:
                settings.channelCount ?? "Not reported",

            krispEnabled: callState.krispEnabled,
            krispSupported: callState.krispSupported,

            settings,
            constraints
        };

        callState.audioDiagnostics[stage] = result;

        renderAudioDiagnostics();

        console.log(
            "[IQRANIX AUDIO] Microphone diagnostics:",
            result
        );

        if (
            result.echoCancellation === false &&
            !callState.echoWarningShown
        ) {
            callState.echoWarningShown = true;

            notify(
                "Your browser reports that echo cancellation is off."
            );
        }

        return result;

    } catch (error) {
        console.error(
            "[IQRANIX AUDIO] Diagnostics failed:",
            error
        );

        return null;
    }
}


function renderAudioDiagnostics() {
    const panel = $("iqranixAudioDiagnostics");

    if (!panel) return;

    const current =
        callState.audioDiagnostics.current ||
        callState.audioDiagnostics.afterKrisp ||
        callState.audioDiagnostics.beforeKrisp;

    const before = callState.audioDiagnostics.beforeKrisp;
    const after = callState.audioDiagnostics.afterKrisp;

    const update = (id, value) => {
        const element = $(id);

        if (element) {
            element.textContent = value;
        }
    };

    if (!current) {
        update("iqDiagEcho", "Waiting for microphone");
        update("iqDiagNoise", "Waiting for microphone");
        update("iqDiagGain", "Waiting for microphone");
        update("iqDiagKrisp", "Not started");
        update("iqDiagMic", "Unavailable");

    } else {
        update(
            "iqDiagEcho",
            diagnosticValue(current.echoCancellation)
        );

        update(
            "iqDiagNoise",
            diagnosticValue(current.noiseSuppression)
        );

        update(
            "iqDiagGain",
            diagnosticValue(current.autoGainControl)
        );

        update(
            "iqDiagKrisp",
            current.krispEnabled
                ? "Active"
                : current.krispSupported
                    ? "Available, inactive"
                    : "Unavailable"
        );

        update(
            "iqDiagMic",
            current.readyState === "live"
                ? current.enabled
                    ? "Live"
                    : "Muted"
                : current.readyState
        );
    }

    update(
        "iqDiagBefore",
        before
            ? `Echo: ${diagnosticValue(before.echoCancellation)} | Noise: ${diagnosticValue(before.noiseSuppression)}`
            : "Not captured"
    );

    update(
        "iqDiagAfter",
        after
            ? `Echo: ${diagnosticValue(after.echoCancellation)} | Noise: ${diagnosticValue(after.noiseSuppression)}`
            : "Not captured"
    );

    update(
        "iqDiagUpdated",
        current?.capturedAt
            ? `Last checked: ${current.capturedAt}`
            : "Waiting for microphone"
    );
}


function mountAudioDiagnosticsPanel() {
    const existingPanel = $("iqranixAudioDiagnostics");

    if (existingPanel) {
        existingPanel.hidden = false;
        existingPanel.open = true;
        renderAudioDiagnostics();
        return;
    }

    if (!document.body) {
        console.warn(
            "[IQRANIX AUDIO] Document body is unavailable; diagnostics panel not mounted."
        );
        return;
    }

    if (!$("iqranixAudioDiagnosticsStyles")) {
        const style = document.createElement("style");

        style.id = "iqranixAudioDiagnosticsStyles";

        style.textContent = `
            #iqranixAudioDiagnostics {
                position: fixed;
                z-index: 99999;
                left: 12px;
                right: 12px;
                bottom: calc(105px + env(safe-area-inset-bottom));
                max-width: 520px;
                margin: 0 auto;
                color: #f5f1e8;
                background: rgba(7,23,47,.97);
                border: 1px solid rgba(232,204,145,.55);
                border-radius: 16px;
                box-shadow: 0 12px 35px rgba(0,0,0,.35);
                font-family: Arial, sans-serif;
                overflow: hidden;
            }

            #iqranixAudioDiagnostics summary {
                padding: 13px 15px;
                color: #E8CC91;
                font-size: 13px;
                font-weight: 700;
                cursor: pointer;
                list-style: none;
                display: flex;
                justify-content: space-between;
                align-items: center;
            }

            #iqranixAudioDiagnostics summary::-webkit-details-marker {
                display: none;
            }

            #iqranixAudioDiagnostics .iq-diag-content {
                padding: 0 14px 14px;
                max-height: 48vh;
                overflow-y: auto;
            }

            #iqranixAudioDiagnostics .iq-diag-row {
                display: flex;
                justify-content: space-between;
                gap: 12px;
                padding: 9px 0;
                border-bottom: 1px solid rgba(255,255,255,.09);
                font-size: 12px;
            }

            #iqranixAudioDiagnostics .iq-diag-row span:first-child {
                color: #b9c3d2;
            }

            #iqranixAudioDiagnostics .iq-diag-row strong {
                color: #E8CC91;
                text-align: right;
            }

            #iqranixAudioDiagnostics .iq-diag-section {
                margin-top: 13px;
                color: #E8CC91;
                font-size: 11px;
                font-weight: 700;
                text-transform: uppercase;
                letter-spacing: .7px;
            }

            #iqranixAudioDiagnostics .iq-diag-note {
                color: #aeb9c9;
                font-size: 10px;
                line-height: 1.5;
                margin-top: 10px;
            }

            #iqranixAudioDiagnostics .iq-diag-actions {
                display: flex;
                gap: 8px;
                margin-top: 13px;
            }

            #iqranixAudioDiagnostics button {
                flex: 1;
                border: 1px solid #E8CC91;
                border-radius: 9px;
                padding: 10px 7px;
                color: #E8CC91;
                background: rgba(232,204,145,.08);
                font-size: 11px;
                font-weight: 700;
                cursor: pointer;
            }
        `;

        document.head.appendChild(style);
    }

    const panel = document.createElement("details");

    panel.id = "iqranixAudioDiagnostics";
    panel.open = true;

    panel.innerHTML = `
        <summary>
            <span>AUDIO DIAGNOSTICS</span>
            <span>⌄</span>
        </summary>

        <div class="iq-diag-content">

            <div class="iq-diag-row">
                <span>Echo cancellation</span>
                <strong id="iqDiagEcho">Waiting</strong>
            </div>

            <div class="iq-diag-row">
                <span>Noise suppression</span>
                <strong id="iqDiagNoise">Waiting</strong>
            </div>

            <div class="iq-diag-row">
                <span>Automatic gain control</span>
                <strong id="iqDiagGain">Waiting</strong>
            </div>

            <div class="iq-diag-row">
                <span>Krisp noise filter</span>
                <strong id="iqDiagKrisp">Waiting</strong>
            </div>

            <div class="iq-diag-row">
                <span>Microphone</span>
                <strong id="iqDiagMic">Waiting</strong>
            </div>

            <div class="iq-diag-section">
                Krisp comparison
            </div>

            <div class="iq-diag-row">
                <span>Before Krisp</span>
                <strong id="iqDiagBefore">Not captured</strong>
            </div>

            <div class="iq-diag-row">
                <span>After Krisp</span>
                <strong id="iqDiagAfter">Not captured</strong>
            </div>

            <div class="iq-diag-note" id="iqDiagUpdated">
                Waiting for microphone
            </div>

            <div class="iq-diag-actions">
                <button type="button" id="iqDiagRefresh">
                    Refresh
                </button>

                <button type="button" id="iqDiagCopy">
                    Copy results
                </button>
            </div>

            <p class="iq-diag-note">
                These values are reported by your browser's
                microphone track. ON does not guarantee that
                all audible echo will be eliminated.
            </p>
        </div>
    `;

    // Keep diagnostics outside the call overlay so its visibility,
    // clipping, and transforms cannot hide this fixed-position panel.
    document.body.appendChild(panel);

    $("iqDiagRefresh")?.addEventListener("click", () => {
        captureAudioDiagnostics(
            getMicrophoneTrack(),
            "current"
        );

        notify("Audio diagnostics refreshed.");
    });

    $("iqDiagCopy")?.addEventListener(
        "click",
        copyAudioDiagnostics
    );

    renderAudioDiagnostics();
}


async function copyAudioDiagnostics() {
    const data = callState.audioDiagnostics;

    const output = {
        device: navigator.userAgent,
        current: data.current,
        beforeKrisp: data.beforeKrisp,
        afterKrisp: data.afterKrisp
    };

    const text = JSON.stringify(output, null, 2);

    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);

        } else {
            const field = document.createElement("textarea");

            field.value = text;
            field.style.position = "fixed";
            field.style.opacity = "0";

            document.body.appendChild(field);
            field.select();

            const copied = document.execCommand("copy");

            field.remove();

            if (!copied) {
                throw new Error("Copy failed.");
            }
        }

        notify("Audio diagnostics copied.");

    } catch (error) {
        console.error(
            "[IQRANIX AUDIO] Copy diagnostics:",
            error
        );

        notify("Unable to copy diagnostics.");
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
        captureAudioDiagnostics(track, "beforeKrisp");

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

            // Record microphone settings after activation.
            captureAudioDiagnostics(track, "afterKrisp");
            captureAudioDiagnostics(track, "current");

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

            captureAudioDiagnostics(track, "current");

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
            "The calling service returned no participant token."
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
    callState.echoWarningShown = false;

    callState.krispProcessor = null;
    callState.krispTrack = null;
    callState.krispActivationPromise = null;
    callState.krispActivationTrack = null;
    callState.krispEnabled = false;
    callState.krispSupported = false;

    // Reset diagnostic snapshots for this call.
    callState.audioDiagnostics = {
        beforeKrisp: null,
        afterKrisp: null,
        current: null
    };

    show("callOverlay");
    hide("incomingCallOverlay");

    // Show the body-mounted diagnostics panel for this call.
    mountAudioDiagnosticsPanel();

    setText("callTypeLabel", getCallTypeLabel(call.type));
    setText("callStatus", "Preparing secure connection...");
    setText("callDuration", "00:00");

    updateCallIdentity(
        callState.activeCallContact || callState.profile
    );

    setText("callParticipantCount", "1 participant");

    // Load LiveKit only when entering a call.
    await loadLiveKitModule();

    // Krisp failure must not prevent the call from connecting.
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

    console.log(
        "[IQRANIX AUDIO] Krisp supported:",
        callState.krispSupported
    );

    /*
       Request WebRTC echo cancellation on both paths.

       Native noise suppression is requested when Krisp
       is unavailable.
    */

    const audioCaptureDefaults = {
        echoCancellation: true,
        noiseSuppression: !callState.krispSupported,
        autoGainControl: false,
        channelCount: 1
    };

    // Obtain the LiveKit credentials before attempting to connect.
    // Without this declaration, room.connect() would reference an
    // undefined "credentials" variable and the call would fail.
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

            if (callState.krispSupported) {
                await enableKrispForTrack(publication.track);
            } else {
                captureAudioDiagnostics(
                    publication.track,
                    "current"
                );
            }
        }
    );

    await room.connect(
        credentials.url,
        credentials.token
    ).catch(error => {
        throw error;
    });

    if (call.type === "video") {
        await room.localParticipant.setCameraEnabled(true);
    }

    await room.localParticipant.setMicrophoneEnabled(true);

    const microphonePublication =
        room.localParticipant.getTrackPublication(
            Track.Source.Microphone
        );

    const microphoneTrack = microphonePublication?.track;

    if (microphoneTrack instanceof LocalAudioTrack) {
        if (callState.krispSupported) {
            await enableKrispForTrack(microphoneTrack);
        } else {
            captureAudioDiagnostics(
                microphoneTrack,
                "current"
            );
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

    room.on(RoomEvent.Disconnected, () => {
        if (!callState.cleaningUp) {
            cleanupCall();
        }
    });

    room.on(
        RoomEvent.AudioPlaybackStatusChanged,
        () => {
            if (!room.canPlaybackAudio) {
                notify(
                    "Tap the speaker button to enable call audio."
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

    audio.volume = callState.speakerEnabled ? 1 : 0;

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

    // A single group decline must not end the group call.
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


function watchInvitation(call) {
    if (callState.invitationWatchers.has(call.id)) {
        return;
    }

    const unsubscribe = onSnapshot(
        participantRef(call.id, callState.user.uid),

        async snapshot => {
            if (!snapshot.exists()) {
                stopInvitationWatcher(call.id);
                return;
            }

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
                ["removed", "declined", "left"].includes(
                    participant.status
                )
            ) {
                if (callState.activeCallId === call.id) {
                    await cleanupCall();
                }

                if (
                    callState.pendingIncomingCall?.id === call.id
                ) {
                    callState.pendingIncomingCall = null;

                    hide("incomingCallOverlay");
                    stopRingtones();
                }

                stopInvitationWatcher(call.id);
            }
        },

        error => {
            console.error(
                "Invitation watcher:",
                error
            );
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
                (
                    !callState.krispEnabled ||
                    callState.krispTrack !== publication.track
                )
            ) {
                await enableKrispForTrack(
                    publication.track
                );

            } else {
                captureAudioDiagnostics(
                    publication?.track,
                    "current"
                );
            }

        } else {
            captureAudioDiagnostics(
                publication?.track,
                "current"
            );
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
        audio.volume = nextEnabled ? 1 : 0;
    });

    if (callState.room && nextEnabled) {
        try {
            await callState.room.startAudio();

            callState.audioElements.forEach(audio => {
                audio.play().catch(error => {
                    console.warn(
                        "Audio playback recovery:",
                        error
                    );
                });
            });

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
        label.textContent =
            nextEnabled ? "Speaker" : "Muted";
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

    // The panel is attached to document.body, so hide it explicitly
    // when a call ends.
    const diagnosticsPanel = $("iqranixAudioDiagnostics");
    if (diagnosticsPanel) {
        diagnosticsPanel.hidden = true;
        diagnosticsPanel.open = false;
    }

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

    callState.echoWarningShown = false;

    callState.declineHandledCallId = null;
    callState.declinedNotices.clear();

    // Reset diagnostic snapshots.
    callState.audioDiagnostics = {
        beforeKrisp: null,
        afterKrisp: null,
        current: null
    };

    renderAudioDiagnostics();

    callState.cleaningUp = false;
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

    stopRingtones();
});
