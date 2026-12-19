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
    if ($("iqranixAudioDiagnostics")) return;

    const callOverlay = $("callOverlay");

    if (!callOverlay) {
        console.warn(
            "[IQRANIX AUDIO] Call overlay not found; diagnostics panel not mounted."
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

    callOverlay.appendChild(panel);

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
