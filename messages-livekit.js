import { auth, db } from "./firebase-config.js";

import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    doc, getDoc, collection, query, where, onSnapshot,
    writeBatch, updateDoc, arrayRemove, serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

/* =========================================================
   IQRANIX LIVEKIT CALLING
   Private + Group Audio/Video — Max 10 participants
   LiveKit 2.26.x | Desktop: Krisp | Mobile: Native AEC
   ========================================================= */

const LIVEKIT_WORKER_URL = "https://iqranix-livekit.athmanbilal16.workers.dev";
const LIVEKIT_URL = "wss://iqranix-o38vcjic.livekit.cloud";
const LIVEKIT_SDK_URL = "https://cdn.jsdelivr.net/npm/livekit-client@2.26.3/+esm";
const MAX_GROUP_PARTICIPANTS = 10;

/* ---- Platform detection ---------------------------------- */
const IS_MOBILE_BROWSER =
    typeof navigator !== "undefined" &&
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i
        .test(navigator.userAgent || "");

/* Krisp is only reliable on desktop. On mobile we use native processing. */
const USE_KRISP = !IS_MOBILE_BROWSER;

/* ---- Audio capture defaults (single source of truth) ---- */
const AUDIO_CAPTURE_DEFAULTS = Object.freeze({
    echoCancellation: true,          // Always on — critical for echo
    noiseSuppression: IS_MOBILE_BROWSER, // Native NS on mobile; desktop relies on Krisp
    autoGainControl: false,          // AGC amplifies echo — keep off
    channelCount: 1,
    voiceIsolation: IS_MOBILE_BROWSER,   // Chrome/Safari ML voice isolation (ignored elsewhere)
    echoCancellationType: "browser"      // Prefer browser AEC over system on Chromium
});

const $ = id => document.getElementById(id);

/* =========================================================
   LAZY-LOADED MODULES
   ========================================================= */
let liveKitPromise = null;
let krispPromise = null;
let Room, RoomEvent, Track, LocalAudioTrack;
let KrispNoiseFilter, isKrispSupported;

async function loadLiveKit() {
    if (!liveKitPromise) {
        liveKitPromise = import(LIVEKIT_SDK_URL).then(m => {
            Room = m.Room; RoomEvent = m.RoomEvent; Track = m.Track; LocalAudioTrack = m.LocalAudioTrack;
            if (!Room || !RoomEvent || !Track || !LocalAudioTrack) throw new Error("SDK load error");
            return m;
        }).catch(e => { liveKitPromise = null; throw e; });
    }
    return liveKitPromise;
}

async function loadKrisp() {
    if (!krispPromise) {
        krispPromise = import("./iqranix-krisp.bundle.js").then(m => {
            KrispNoiseFilter = m.KrispNoiseFilter;
            isKrispSupported = m.isKrispNoiseFilterSupported;
            if (typeof KrispNoiseFilter !== "function" || typeof isKrispSupported !== "function")
                throw new Error("Krisp bundle exports unavailable");
            return m;
        }).catch(e => { krispPromise = null; throw e; });
    }
    return krispPromise;
}

/* =========================================================
   STATE
   ========================================================= */
const state = {
    user: null, profile: null,
    room: null, activeCall: null, activeCallId: null, activeCallRole: null,
    starting: false, incomingLookupId: null, pendingIncoming: null,
    incomingQueue: new Map(), callListener: null, participantListener: null,
    incomingListener: null, invitationWatchers: new Map(),
    timer: null, startedAt: 0,
    muted: false, cameraEnabled: true, speakerEnabled: true,
    audioElements: new Map(), audioTracks: new Map(), audioParticipantKeys: new Map(),
    participantTiles: new Map(),
    krispProcessor: null, krispTrack: null, krispActivationPromise: null,
    krispEnabled: false, krispSupported: false,
    cleaningUp: false, initialized: false, audioUnlocked: false,
    declineHandledCallId: null, declinedNotices: new Set()
};

/* =========================================================
   HELPERS
   ========================================================= */
const show = id => { const el = $(id); if (el) el.hidden = false; };
const hide = id => { const el = $(id); if (el) el.hidden = true; };
const setText = (id, v) => { const el = $(id); if (el) el.textContent = v ?? ""; };
const escapeHTML = v => String(v).replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
})[c]);
const getName = p => p?.displayName || p?.name || p?.username || "IQRANIX Member";
const getPhoto = p => p?.photoURL || p?.photoUrl || p?.avatar || "";
const initials = n => String(n).trim().split(/\s+/).slice(0, 2).map(p => p[0]?.toUpperCase() || "").join("") || "?";
function notify(msg) {
    const c = $("toastContainer");
    if (!c) { console.log("[IQRANIX]", msg); return; }
    const el = document.createElement("div"); el.className = "toast"; el.textContent = msg;
    c.appendChild(el); setTimeout(() => el.remove(), 3500);
}
const participantRef = (id, uid) => doc(db, "groupCalls", id, "participants", uid);
const callRef = id => doc(db, "groupCalls", id);
const isHost = () => state.activeCall?.hostId === state.user?.uid;
const getCallTypeLabel = t => t === "video" ? "VIDEO CALL" : "AUDIO CALL";
const getActiveContact = () => window.IQRANIX_ACTIVE_CONTACT || null;
const isPrivateCall = (c = state.activeCall) =>
    Number(c?.maxParticipants) === 2 && Array.isArray(c?.participantIds) && c.participantIds.length <= 2;

function logMicSettings(track, label = "Mic") {
    try {
        const s = track?.mediaStreamTrack?.getSettings?.() || {};
        console.log(`[IQRANIX AUDIO] ${label}:`, {
            echoCancellation: s.echoCancellation,
            noiseSuppression: s.noiseSuppression,
            autoGainControl: s.autoGainControl,
            voiceIsolation: s.voiceIsolation,
            sampleRate: s.sampleRate
        });
    } catch {}
}

/* =========================================================
   CALL HEADER
   ========================================================= */
function updateCallIdentity(profile) {
    const name = getName(profile);
    setText("callParticipantName", name);
    setText("callAvatar", initials(name));
    const avatar = $("callAvatar");
    if (!avatar) return;
    const photo = getPhoto(profile);
    if (photo) {
        avatar.style.backgroundImage = `url("${photo.replace(/"/g, "%22")}")`;
        avatar.style.backgroundSize = "cover"; avatar.style.backgroundPosition = "center"; avatar.textContent = "";
    } else { avatar.style.backgroundImage = ""; avatar.textContent = initials(name); }
}

/* =========================================================
   KRISP (desktop only)
   ========================================================= */
async function enableKrispForTrack(track) {
    if (!USE_KRISP || !track || !(track instanceof LocalAudioTrack)) return false;
    if (!state.krispSupported || !KrispNoiseFilter) return false;
    if (state.krispEnabled && state.krispTrack === track) return true;
    if (state.krispActivationPromise) {
        if (state.krispTrack === track) return state.krispActivationPromise;
        try { await state.krispActivationPromise; } catch {}
        return enableKrispForTrack(track);
    }
    const activation = (async () => {
        let processor = null, attached = false;
        try {
            processor = KrispNoiseFilter();
            if (!processor || typeof processor.setEnabled !== "function")
                throw new Error("Krisp processor invalid");
            await track.setProcessor(processor); attached = true;
            await processor.setEnabled(true);
            state.krispProcessor = processor;
            state.krispTrack = track;
            state.krispEnabled = true;
            console.log("[IQRANIX AUDIO] Krisp activated");
            logMicSettings(track, "Mic after Krisp");
            return true;
        } catch (err) {
            console.error("[IQRANIX AUDIO] Krisp failed:", err);
            state.krispEnabled = false;
            if (attached) { try { await track.stopProcessor(); } catch {} }
            state.krispProcessor = null; state.krispTrack = null;
            try {
                await track.mediaStreamTrack?.applyConstraints?.({
                    echoCancellation: true, noiseSuppression: true, autoGainControl: false
                });
            } catch {}
            notify("Krisp could not start. Device noise reduction will be used.");
            return false;
        }
    })();
    state.krispActivationPromise = activation;
    try { return await activation; }
    finally { if (state.krispActivationPromise === activation) state.krispActivationPromise = null; }
}

/* =========================================================
   AUDIO UNLOCK
   ========================================================= */
function installAudioUnlock() {
    const unlock = async () => {
        if (state.audioUnlocked) return;
        try {
            const Ctx = window.AudioContext || window.webkitAudioContext;
            if (!Ctx) { state.audioUnlocked = true; return; }
            const ctx = new Ctx(); await ctx.resume(); state.audioUnlocked = true;
            await ctx.close().catch(() => {});
        } catch {}
    };
    document.addEventListener("click", unlock, true);
    document.addEventListener("touchstart", unlock, true);
    document.addEventListener("keydown", unlock, true);
}

/* =========================================================
   RINGTONES
   ========================================================= */
function playRingtone(id) {
    const a = $(id); if (!a || !a.src) return;
    try { a.loop = true; a.volume = 0.8; a.play()?.catch(() => {}); } catch {}
}
const startIncomingRingtone = () => { stopRingtones(); playRingtone("iqranixIncomingRingtone"); };
const startOutgoingRingback = () => playRingtone("iqranixOutgoingRingback");
function stopRingtones() {
    [$("iqranixIncomingRingtone"), $("iqranixOutgoingRingback")].forEach(a => {
        if (!a) return; a.pause(); try { a.currentTime = 0; } catch {}
    });
}

/* =========================================================
   REMOTE AUDIO CLEANUP
   ========================================================= */
const getAudioTrackKey = (track, pub = null) =>
    track?.sid || pub?.trackSid || pub?.sid || track?.mediaStreamTrack?.id || null;

function removeRemoteAudioTrack(track, expectedUid = null) {
    if (!track) return;
    const key = getAudioTrackKey(track);
    if (!key) { try { track.detach().forEach(e => { e.pause?.(); e.srcObject = null; e.remove(); }); } catch {} return; }
    const audio = state.audioElements.get(key);
    if (expectedUid && audio?.dataset.uid !== expectedUid) return;
    if (audio) {
        try { (state.audioTracks.get(key) || track).detach(audio); } catch {}
        audio.pause(); audio.srcObject = null; audio.remove();
    }
    state.audioElements.delete(key); state.audioTracks.delete(key);
    const uid = expectedUid || audio?.dataset.uid;
    if (uid && state.audioParticipantKeys.get(uid) === key) state.audioParticipantKeys.delete(uid);
}

function removeRemoteAudio(uid) {
    for (const [key, audio] of [...state.audioElements.entries()]) {
        if (audio.dataset.uid !== uid) continue;
        const track = state.audioTracks.get(key);
        if (track) removeRemoteAudioTrack(track, uid);
        else {
            audio.pause(); audio.srcObject = null; audio.remove();
            state.audioElements.delete(key); state.audioTracks.delete(key);
            if (state.audioParticipantKeys.get(uid) === key) state.audioParticipantKeys.delete(uid);
        }
    }
}

function removeRemoteVideo(track, tile) {
    if (!tile) return;
    tile.querySelectorAll("video").forEach(v => {
        if (v.dataset.trackSid === track.sid) {
            try { track.detach(v); } catch {}
            v.pause?.(); v.srcObject = null; v.remove();
        }
    });
}

/* =========================================================
   TOKEN REQUEST
   ========================================================= */
async function requestLiveKitToken(callId) {
    if (!state.user) throw new Error("Please sign in again before calling.");
    if (!callId || typeof callId !== "string") throw new Error("Call identifier missing");
    const firebaseToken = await state.user.getIdToken(true);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 18000);
    let response, raw = "";
    try {
        response = await fetch(`${LIVEKIT_WORKER_URL}/token`, {
            method: "POST", cache: "no-store", signal: controller.signal,
            headers: { Authorization: `Bearer ${firebaseToken}`, "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ callId })
        });
        raw = await response.text();
    } catch (e) {
        if (e?.name === "AbortError") throw new Error("Calling server timed out. Please try again.");
        throw new Error("Could not reach calling server. Check your connection.");
    } finally { clearTimeout(timeoutId); }
    let result;
    try { result = raw ? JSON.parse(raw) : {}; }
    catch { throw new Error(`Invalid server response (HTTP ${response.status})`); }
    if (!response.ok || result.success !== true) {
        throw new Error(result.error || result.message || result.detail || `Server rejected (HTTP ${response.status})`);
    }
    const token = result.token || result.accessToken || result.participantToken;
    const url = result.url || result.livekitUrl || LIVEKIT_URL;
    if (typeof token !== "string" || !token.trim()) throw new Error("No participant token returned");
    if (typeof url !== "string" || !/^wss:\/\//i.test(url)) throw new Error("Invalid LiveKit address");
    return { token, url };
}

/* =========================================================
   CREATE CALL (Firestore)
   ========================================================= */
async function createCall({ participantIds, type = "audio", conversationId = null, maxParticipants = 2 }) {
    if (!state.user) throw new Error("Please sign in first");
    if (state.activeCallId) throw new Error("You already have an active call");
    if (!Array.isArray(participantIds)) throw new Error("Select call participants");
    if (!Number.isInteger(maxParticipants) || maxParticipants < 2 || maxParticipants > MAX_GROUP_PARTICIPANTS)
        throw new Error("Invalid participant limit");
    const uniqueIds = [...new Set(participantIds.filter(u => typeof u === "string").map(u => u.trim()).filter(u => u && u !== state.user.uid))];
    if (!uniqueIds.length) throw new Error("No participants selected");
    const allIds = [state.user.uid, ...uniqueIds];
    if (allIds.length > maxParticipants) throw new Error(`Up to ${maxParticipants} participants`);
    if (!["audio", "video"].includes(type)) throw new Error("Invalid call type");
    const ref = doc(collection(db, "groupCalls"));
    const id = ref.id;
    const batch = writeBatch(db);
    batch.set(ref, {
        hostId: state.user.uid, roomName: `iqranix_${id}`, type, status: "waiting",
        maxParticipants, participantIds: allIds, conversationId,
        createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    });
    batch.set(participantRef(id, state.user.uid), { uid: state.user.uid, status: "joined" });
    uniqueIds.forEach(uid => batch.set(participantRef(id, uid), { uid, status: "invited" }));
    await batch.commit();
    return { id, hostId: state.user.uid, roomName: `iqranix_${id}`, type, status: "waiting", maxParticipants, participantIds: allIds, conversationId };
}

/* =========================================================
   START PRIVATE / GROUP CALL
   ========================================================= */
async function startPrivateCall(type) {
    const contact = getActiveContact();
    if (!contact?.uid) { notify("Open a conversation first."); return; }
    if (state.activeCallId || state.starting) { notify("You already have a call in progress."); return; }
    state.starting = true;
    let created = null;
    try {
        created = await createCall({ participantIds: [contact.uid], type, conversationId: window.IQRANIX_ACTIVE_CONVERSATION_ID || null, maxParticipants: 2 });
        await joinCall(created.id, created, "host");
    } catch (e) {
        console.error("Private call error:", e);
        if (created?.id) {
            try { await updateDoc(callRef(created.id), { status: "ended", endReason: "connection_failed", endedAt: serverTimestamp(), updatedAt: serverTimestamp() }); } catch {}
        }
        notify(e.message || "Unable to start call");
        await cleanupCall();
    } finally { state.starting = false; }
}

async function startGroupCall({ participantIds, type = "audio", groupId = null }) {
    if (state.activeCallId || state.starting) { notify("You already have a call in progress."); return null; }
    state.starting = true;
    let created = null;
    try {
        created = await createCall({ participantIds, type, conversationId: groupId, maxParticipants: MAX_GROUP_PARTICIPANTS });
        await joinCall(created.id, created, "host");
        return created.id;
    } catch (e) {
        console.error("Group call error:", e);
        if (created?.id) {
            try { await updateDoc(callRef(created.id), { status: "ended", endReason: "connection_failed", endedAt: serverTimestamp(), updatedAt: serverTimestamp() }); } catch {}
        }
        notify(e.message || "Unable to start call");
        await cleanupCall();
        return null;
    } finally { state.starting = false; }
}

/* =========================================================
   JOIN CALL — the core audio setup
   ========================================================= */
async function joinCall(callId, call, role) {
    if (state.room) throw new Error("Another call is already connected");
    state.activeCallId = callId; state.activeCall = call; state.activeCallRole = role;
    state.cleaningUp = false;
    state.declineHandledCallId = null; state.declinedNotices.clear();
    state.muted = false; state.cameraEnabled = true; state.speakerEnabled = true;
    state.krispProcessor = null; state.krispTrack = null;
    state.krispActivationPromise = null; state.krispEnabled = false; state.krispSupported = false;

    show("callOverlay"); hide("incomingCallOverlay");
    setText("callTypeLabel", getCallTypeLabel(call.type));
    setText("callStatus", "Preparing secure connection…");
    setText("callDuration", "00:00");
    updateCallIdentity(state.activeCallContact || state.profile);
    setText("callParticipantCount", "1 participant");

    await loadLiveKit();

    /* ---- Krisp: desktop only ---------------------------------- */
    if (USE_KRISP) {
        try { await loadKrisp(); state.krispSupported = isKrispSupported(); }
        catch (e) { state.krispSupported = false; console.warn("[IQRANIX AUDIO] Krisp unavailable:", e); }
    } else {
        state.krispSupported = false;
        console.log("[IQRANIX AUDIO] Mobile detected — Krisp disabled, using native processing");
    }
    console.log("[IQRANIX AUDIO] Krisp supported:", state.krispSupported, "| use Krisp:", USE_KRISP);

    const credentials = await requestLiveKitToken(callId);

    /* ---- Room with audioCaptureDefaults as single source of truth ---- */
    const room = new Room({
        adaptiveStream: true,
        dynacast: true,
        webAudioMix: false,
        audioCaptureDefaults: AUDIO_CAPTURE_DEFAULTS
    });
    state.room = room;
    bindRoomEvents(room);

    /* ---- Safety net: attach Krisp if LocalTrackPublished fires ---- */
    room.on(RoomEvent.LocalTrackPublished, async pub => {
        if (pub.source !== Track.Source.Microphone || !(pub.track instanceof LocalAudioTrack)) return;
        if (state.krispSupported && USE_KRISP) await enableKrispForTrack(pub.track);
    });

    setText("callStatus", "Connecting to the call…");
    try { await room.connect(credentials.url, credentials.token); }
    catch (e) { console.error("[IQRANIX CALL] LiveKit connection failed:", e); throw new Error(e?.message || "LiveKit could not connect"); }

    if (call.type === "video") await room.localParticipant.setCameraEnabled(true);

    /* ---- Publish microphone ------------------------------------------
       IMPORTANT: no second argument. The Room's audioCaptureDefaults
       already applies echoCancellation / noiseSuppression / AGC.
       Passing them again here can override AEC on some browsers.
    ------------------------------------------------------------------ */
    await room.localParticipant.setMicrophoneEnabled(true);

    const micPub = room.localParticipant.getTrackPublication(Track.Source.Microphone);
    const micTrack = micPub?.track;
    if (micTrack instanceof LocalAudioTrack) {
        logMicSettings(micTrack, "Mic after publish");
        /* Attach Krisp AFTER publish (required on mobile-safe path) */
        if (state.krispSupported && USE_KRISP) await enableKrispForTrack(micTrack);
    } else {
        console.warn("[IQRANIX AUDIO] Microphone track not found");
    }

    renderLocalParticipant();

    if (role === "host") {
        await updateDoc(callRef(callId), { status: "active", updatedAt: serverTimestamp() });
    } else {
        await updateDoc(participantRef(callId, state.user.uid), { status: "joined", joinedAt: serverTimestamp() });
    }

    listenToActiveCall(callId);
    listenToCallParticipants(callId);
    renderExistingParticipants();

    if (room.remoteParticipants.size > 0) {
        stopRingtones(); setText("callStatus", "Connected"); startCallTimer();
    } else {
        setText("callStatus", "Waiting for participants...");
        if (role === "host") startOutgoingRingback();
    }

    renderParticipantCount();

    /* Mobile hint: headphones eliminate the remaining acoustic echo */
    if (IS_MOBILE_BROWSER) {
        notify("💡 Use headphones for the clearest call audio.");
    }

    console.log("[IQRANIX] Connected to LiveKit:", room.name);
}

/* =========================================================
   REMOTE AUDIO RECOVERY
   ========================================================= */
async function resumeRemoteAudio(room = state.room) {
    if (!room || room !== state.room) return false;
    try { await room.startAudio(); } catch (e) { console.warn("[IQRANIX AUDIO] startAudio:", e); }
    let played = false;
    for (const audio of state.audioElements.values()) {
        if (!audio || !audio.isConnected) continue;
        audio.muted = !state.speakerEnabled;
        audio.volume = state.speakerEnabled ? 1 : 0;
        try { await audio.play(); played = true; } catch (e) { console.warn("[IQRANIX AUDIO] play:", e); }
    }
    return played || room.canPlaybackAudio === true;
}

/* =========================================================
   ROOM EVENTS
   ========================================================= */
function bindRoomEvents(room) {
    room.on(RoomEvent.TrackSubscribed, (t, p, part) => attachRemoteTrack(t, part, p));
    room.on(RoomEvent.TrackUnsubscribed, (t, p, part) => detachRemoteTrack(t, part, p));
    room.on(RoomEvent.ParticipantConnected, participant => {
        stopRingtones();
        createParticipantTile(participant.identity, participant.name || participant.identity, false);
        setText("callStatus", "Connected"); startCallTimer(); renderParticipantCount();
    });
    room.on(RoomEvent.ParticipantDisconnected, participant => {
        removeRemoteAudio(participant.identity);
        removeParticipantTile(participant.identity);
        renderParticipantCount();
        if (room.remoteParticipants.size === 0) setText("callStatus", "Waiting for participants...");
    });
    room.on(RoomEvent.Reconnecting, () => {
        if (room !== state.room || state.cleaningUp) return;
        setText("callStatus", "Connection interrupted. Reconnecting…"); stopRingtones();
    });
    room.on(RoomEvent.Reconnected, async () => {
        if (room !== state.room || state.cleaningUp) return;
        renderExistingParticipants();
        setText("callStatus", room.remoteParticipants.size > 0 ? "Connected" : "Waiting for participants…");
        if (room.remoteParticipants.size > 0) { startCallTimer(); stopRingtones(); }
        await resumeRemoteAudio(room);
        notify("Call connection restored.");
    });
    room.on(RoomEvent.Disconnected, () => {
        if (!state.cleaningUp && room === state.room) { notify("The call connection ended."); cleanupCall(); }
    });
    room.on(RoomEvent.AudioPlaybackStatusChanged, playing => {
        if (!playing || !room.canPlaybackAudio) notify("Tap speaker button to resume audio.");
    });
    room.on(RoomEvent.MediaDevicesError, err => {
        console.error("Media device error:", err);
        notify("Please check microphone or camera permissions.");
    });
}

/* =========================================================
   PARTICIPANT TILES
   ========================================================= */
function createParticipantTile(uid, name, isLocal = false) {
    const grid = $("callParticipantsGrid"); if (!grid) return null;
    let tile = state.participantTiles.get(uid); if (tile) return tile;
    tile = document.createElement("div"); tile.className = "livekit-participant-tile"; tile.dataset.uid = uid;
    tile.innerHTML = `<div class="participant-avatar">${escapeHTML(initials(name))}</div>
        <div class="participant-name">${escapeHTML(isLocal ? "You" : name)}</div>`;
    grid.appendChild(tile); state.participantTiles.set(uid, tile); return tile;
}
function removeParticipantTile(uid) {
    const tile = state.participantTiles.get(uid);
    if (tile) {
        tile.querySelectorAll("video").forEach(v => { v.pause?.(); v.srcObject = null; v.remove(); });
        tile.remove(); state.participantTiles.delete(uid);
    }
    removeRemoteAudio(uid);
}
function renderLocalParticipant() {
    const room = state.room; if (!room) return;
    const tile = createParticipantTile(room.localParticipant.identity, "You", true);
    if (!tile) return;
    const pub = room.localParticipant.getTrackPublication(Track.Source.Camera);
    if (!pub?.videoTrack || tile.querySelector(".local-call-video")) return;
    const v = document.createElement("video"); v.autoplay = true; v.playsInline = true; v.muted = true;
    v.className = "local-call-video"; v.dataset.trackSid = pub.videoTrack.sid;
    pub.videoTrack.attach(v); tile.prepend(v);
}

/* =========================================================
   REMOTE TRACK ATTACHMENT
   ========================================================= */
function attachRemoteTrack(track, participant, publication = null) {
    const room = state.room; if (!room || !participant || !track || state.cleaningUp) return;
    if (participant === room.localParticipant || participant.identity === room.localParticipant.identity || participant.sid === room.localParticipant.sid) return;

    const uid = participant.identity;
    const tile = createParticipantTile(uid, participant.name || uid);

    if (track.kind === Track.Kind.Video) {
        if (!tile) return;
        const sid = track.sid || publication?.trackSid || publication?.sid;
        if (sid && tile.querySelector(`[data-track-sid="${sid}"]`)) return;
        const v = track.attach(); v.autoplay = true; v.playsInline = true;
        v.muted = true; // ← CRITICAL: mute video elements so they never double-play audio
        v.className = "remote-call-video"; if (sid) v.dataset.trackSid = sid;
        tile.prepend(v); return;
    }

    if (track.kind !== Track.Kind.Audio) return;
    if (!publication || publication.source !== Track.Source.Microphone) {
        console.warn("[IQRANIX AUDIO] Ignored non-mic audio publication:", uid, publication?.source);
        return;
    }

    const container = $("callRemoteAudioContainer"); if (!container) return;
    const key = getAudioTrackKey(track, publication); if (!key) return;
    const currentKey = state.audioParticipantKeys.get(uid);
    const existingAudio = state.audioElements.get(key);
    const existingTrack = state.audioTracks.get(key);

    if (existingAudio && existingTrack === track && existingAudio.isConnected) return;

    if (currentKey && currentKey !== key) {
        const prev = state.audioTracks.get(currentKey);
        if (prev) removeRemoteAudioTrack(prev, uid);
        else {
            const pa = state.audioElements.get(currentKey);
            if (pa) { pa.pause(); pa.srcObject = null; pa.remove(); }
            state.audioElements.delete(currentKey); state.audioTracks.delete(currentKey);
            state.audioParticipantKeys.delete(uid);
        }
    }
    if (existingAudio) removeRemoteAudioTrack(existingTrack || track, uid);

    const audio = track.attach();
    audio.autoplay = true; audio.playsInline = true;
    audio.muted = !state.speakerEnabled;
    audio.volume = state.speakerEnabled ? 1 : 0;
    audio.dataset.trackSid = key; audio.dataset.uid = uid;
    container.appendChild(audio);
    state.audioElements.set(key, audio); state.audioTracks.set(key, track);
    state.audioParticipantKeys.set(uid, key);
    audio.play()?.catch(e => console.warn("[IQRANIX AUDIO] Remote playback blocked:", e));
    console.log("[IQRANIX AUDIO] Mic playback attached:", uid, key);
}

function detachRemoteTrack(track, participant, publication = null) {
    if (!track || !participant) return;
    const uid = participant.identity;
    if (track.kind === Track.Kind.Audio) {
        const key = getAudioTrackKey(track, publication);
        if (key && state.audioParticipantKeys.get(uid) !== key) { removeRemoteAudioTrack(track, uid); return; }
        removeRemoteAudioTrack(track, uid); return;
    }
    if (track.kind === Track.Kind.Video) {
        const tile = state.participantTiles.get(uid);
        if (tile) removeRemoteVideo(track, tile);
        else track.detach().forEach(e => { e.pause?.(); e.srcObject = null; e.remove(); });
    }
}

/* =========================================================
   RENDER EXISTING PARTICIPANTS
   ========================================================= */
function renderExistingParticipants() {
    const room = state.room; if (!room) return;
    room.remoteParticipants.forEach(p => {
        createParticipantTile(p.identity, p.name || p.identity);
        p.trackPublications.forEach(pub => {
            if (pub.isSubscribed && pub.track) attachRemoteTrack(pub.track, p, pub);
        });
    });
    renderLocalParticipant(); renderParticipantCount();
}
function renderParticipantCount() {
    const room = state.room; if (!room) return;
    const count = 1 + room.remoteParticipants.size;
    setText("callParticipantCount", `${count} ${count === 1 ? "participant" : "participants"}`);
    setText("callLiveIndicator", "LIVE");
}

/* =========================================================
   FIRESTORE LISTENERS
   ========================================================= */
function listenToActiveCall(callId) {
    state.callListener?.();
    state.callListener = onSnapshot(callRef(callId), snap => {
        if (!snap.exists()) { notify("This call is no longer available."); cleanupCall(); return; }
        const updated = snap.data(); state.activeCall = updated;
        if (updated.status === "ended") {
            stopRingtones();
            notify(updated.endReason === "declined" ? "The other participant declined the call."
                : updated.endReason === "connection_failed" ? "The call could not connect."
                : "The call has ended.");
            cleanupCall(); return;
        }
        if (!updated.participantIds?.includes(state.user.uid)) {
            notify("You are no longer a participant in this call."); cleanupCall();
        }
    }, e => console.error("Active call listener:", e));
}

async function handleParticipantStatuses(docs) {
    const callId = state.activeCallId, call = state.activeCall;
    if (!callId || !call || !isHost()) return;
    const declined = docs.filter(d => d.id !== state.user.uid && d.data().status === "declined");
    if (!declined.length) return;
    if (isPrivateCall(call)) {
        if (state.declineHandledCallId === callId) return;
        state.declineHandledCallId = callId; stopRingtones();
        try {
            await updateDoc(callRef(callId), { status: "ended", endReason: "declined", endedAt: serverTimestamp(), updatedAt: serverTimestamp() });
        } catch (e) { console.error("Decline update:", e); notify("Call status could not be updated."); await cleanupCall(); }
        return;
    }
    declined.forEach(d => {
        if (state.declinedNotices.has(d.id)) return;
        state.declinedNotices.add(d.id); notify("A participant declined the group call.");
    });
}

function listenToCallParticipants(callId) {
    state.participantListener?.();
    state.participantListener = onSnapshot(collection(db, "groupCalls", callId, "participants"), snap => {
        renderParticipantManagement(snap.docs); handleParticipantStatuses(snap.docs);
    }, e => console.error("Participant listener:", e));
}

/* =========================================================
   HOST PARTICIPANT MANAGEMENT
   ========================================================= */
function renderParticipantManagement(docs) {
    const container = $("callParticipantList"); if (!container) return;
    container.innerHTML = "";
    docs.forEach(item => {
        const p = item.data(), uid = item.id;
        const row = document.createElement("div"); row.className = "call-participant-row";
        const name = uid === state.user.uid ? "You" : uid;
        row.innerHTML = `<div><strong>${escapeHTML(name)}</strong><small>${escapeHTML(p.status || "invited")}</small></div>`;
        if (isHost() && uid !== state.user.uid && !["removed", "declined", "left"].includes(p.status)) {
            const btn = document.createElement("button"); btn.className = "remove-participant-button";
            btn.type = "button"; btn.textContent = "Remove";
            btn.addEventListener("click", () => removeCallParticipant(uid, p.status));
            row.appendChild(btn);
        }
        container.appendChild(row);
    });
}

async function removeCallParticipant(uid, previousStatus) {
    if (!isHost() || !state.activeCallId) return;
    if (!confirm("Remove this participant from the call?")) return;
    const id = state.activeCallId;
    const batch = writeBatch(db);
    batch.update(participantRef(id, uid), { status: "removed", removedAt: serverTimestamp() });
    batch.update(callRef(id), { participantIds: arrayRemove(uid), updatedAt: serverTimestamp() });
    try {
        await batch.commit();
        if (previousStatus === "joined") {
            const token = await state.user.getIdToken();
            const res = await fetch(`${LIVEKIT_WORKER_URL}/remove`, {
                method: "POST",
                headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
                body: JSON.stringify({ callId: id, participantId: uid })
            });
            const result = await res.json();
            if (!res.ok || !result.success) {
                console.error("LiveKit removal:", result);
                notify("Participant removed from invitations, but room removal needs checking.");
                return;
            }
        }
        notify("Participant removed.");
    } catch (e) { console.error("Remove participant:", e); notify("Unable to remove participant."); }
}

/* =========================================================
   INCOMING CALLS
   ========================================================= */
function listenForIncomingCalls() {
    state.incomingListener?.();
    const q = query(collection(db, "groupCalls"), where("participantIds", "array-contains", state.user.uid));
    state.incomingListener = onSnapshot(q, snap => {
        const found = new Set();
        snap.docs.forEach(item => {
            const call = { id: item.id, ...item.data() }; found.add(call.id);
            if (call.status === "ended" || !call.participantIds?.includes(state.user.uid)) { stopInvitationWatcher(call.id); return; }
            watchInvitation(call);
        });
        for (const [id] of state.invitationWatchers) if (!found.has(id)) stopInvitationWatcher(id);
    }, e => console.error("Incoming calls:", e));
}

function queueIncomingCall(call) {
    if (!call?.id || state.activeCallId || state.pendingIncoming?.id === call.id) return;
    state.incomingQueue.set(call.id, call); processIncomingQueue();
}

function processIncomingQueue() {
    if (state.activeCallId || state.pendingIncoming || state.incomingLookupId || state.cleaningUp || state.incomingQueue.size === 0) return;
    const [callId, call] = state.incomingQueue.entries().next().value;
    state.incomingQueue.delete(callId); showIncomingCall(call);
}

function watchInvitation(call) {
    if (state.invitationWatchers.has(call.id)) return;
    const unsub = onSnapshot(participantRef(call.id, state.user.uid), async snap => {
        if (!snap.exists()) { state.incomingQueue.delete(call.id); stopInvitationWatcher(call.id); return; }
        const p = snap.data();
        if (["removed", "declined", "left"].includes(p.status)) {
            state.incomingQueue.delete(call.id);
            if (state.activeCallId === call.id) await cleanupCall();
            if (state.pendingIncoming?.id === call.id) { state.pendingIncoming = null; hide("incomingCallOverlay"); stopRingtones(); }
            stopInvitationWatcher(call.id); processIncomingQueue(); return;
        }
        if (p.status !== "invited") return;
        try {
            const latest = await getDoc(callRef(call.id));
            if (!latest.exists()) { state.incomingQueue.delete(call.id); stopInvitationWatcher(call.id); return; }
            const lc = { id: call.id, ...latest.data() };
            if (!["waiting", "active"].includes(lc.status) || !lc.participantIds?.includes(state.user.uid)) {
                state.incomingQueue.delete(call.id);
                if (lc.status === "ended") stopInvitationWatcher(call.id);
                processIncomingQueue(); return;
            }
            queueIncomingCall(lc);
        } catch (e) { console.error("Refresh invitation:", e); }
    }, e => console.error("Invitation watcher:", e));
    state.invitationWatchers.set(call.id, unsub);
}

function stopInvitationWatcher(callId) {
    const unsub = state.invitationWatchers.get(callId);
    if (unsub) { unsub(); state.invitationWatchers.delete(callId); }
}

async function showIncomingCall(call) {
    if (state.pendingIncoming || state.activeCallId || state.incomingLookupId) return;
    state.incomingLookupId = call.id;
    try {
        const hostSnap = await getDoc(doc(db, "users", call.hostId));
        if (state.incomingLookupId !== call.id || state.pendingIncoming || state.activeCallId) return;
        const host = hostSnap.exists() ? hostSnap.data() : {};
        const name = getName(host);
        state.pendingIncoming = { ...call, hostName: name, hostProfile: host };
        setText("incomingCallerName", name);
        setText("incomingCallType", `${call.type === "video" ? "Video" : "Audio"} call`);
        show("incomingCallOverlay"); startIncomingRingtone();
    } catch (e) {
        console.error("Incoming caller profile:", e);
        if (state.user && !state.pendingIncoming && !state.activeCallId && state.incomingLookupId === call.id) {
            state.pendingIncoming = { ...call, hostName: "IQRANIX member", hostProfile: {} };
            setText("incomingCallerName", "IQRANIX member");
            setText("incomingCallType", `${call.type === "video" ? "Video" : "Audio"} call`);
            show("incomingCallOverlay"); startIncomingRingtone();
        }
    } finally {
        if (state.incomingLookupId === call.id) state.incomingLookupId = null;
        if (!state.pendingIncoming) processIncomingQueue();
    }
}

async function acceptIncomingCall() {
    const call = state.pendingIncoming; if (!call) return;
    try {
        stopRingtones(); hide("incomingCallOverlay");
        let connected = false, lastErr = null;
        for (let i = 0; i < 4; i++) {
            try {
                state.activeCallContact = { uid: call.hostId, displayName: call.hostName, photoURL: getPhoto(call.hostProfile) };
                await joinCall(call.id, call, "participant"); connected = true; break;
            } catch (e) {
                lastErr = e; if (state.room || state.activeCallId) await cleanupCall();
                await new Promise(r => setTimeout(r, 1200));
            }
        }
        if (!connected) throw lastErr || new Error("Unable to join call");
        state.pendingIncoming = null;
    } catch (e) {
        console.error("Accept call:", e); notify(e.message || "Unable to join this call.");
        try { await updateDoc(participantRef(call.id, state.user.uid), { status: "left", leftAt: serverTimestamp() }); } catch {}
        state.pendingIncoming = null; hide("incomingCallOverlay"); processIncomingQueue();
    }
}

async function declineIncomingCall() {
    const call = state.pendingIncoming; stopRingtones(); hide("incomingCallOverlay");
    state.pendingIncoming = null; if (!call) return;
    try {
        await updateDoc(participantRef(call.id, state.user.uid), { status: "declined", declinedAt: serverTimestamp() });
        console.log("[IQRANIX] Invitation declined:", call.id);
    } catch (e) { console.error("Decline call:", e); notify("Unable to decline the call."); }
    finally { processIncomingQueue(); }
}

/* =========================================================
   CONTROLS
   ========================================================= */
async function toggleCallMute() {
    const room = state.room; if (!room) return;
    try {
        const nextMuted = !state.muted;
        await room.localParticipant.setMicrophoneEnabled(!nextMuted); // no 2nd arg
        state.muted = nextMuted;
        const label = $("muteCallButton")?.querySelector("span");
        if (label) label.textContent = state.muted ? "Unmute" : "Mute";
        $("muteCallButton")?.classList.toggle("active", state.muted);
        if (!nextMuted) {
            const pub = room.localParticipant.getTrackPublication(Track.Source.Microphone);
            if (pub?.track instanceof LocalAudioTrack && state.krispSupported && USE_KRISP && (!state.krispEnabled || state.krispTrack !== pub.track)) {
                logMicSettings(pub.track, "Mic after unmute");
                await enableKrispForTrack(pub.track);
            }
        }
    } catch (e) { console.error(e); notify("Unable to change microphone settings."); }
}

async function toggleCallCamera() {
    const room = state.room; if (!room) return;
    if (state.activeCall?.type !== "video") { notify("Camera not available in audio call."); return; }
    try {
        const next = !state.cameraEnabled;
        await room.localParticipant.setCameraEnabled(next);
        state.cameraEnabled = next;
        const label = $("cameraCallButton")?.querySelector("span");
        if (label) label.textContent = next ? "Camera" : "Camera off";
        $("cameraCallButton")?.classList.toggle("active", !next);
        if (next) renderLocalParticipant();
    } catch (e) { console.error(e); notify("Unable to change camera settings."); }
}

async function toggleCallSpeaker() {
    const next = !state.speakerEnabled; state.speakerEnabled = next;
    state.audioElements.forEach(a => { a.muted = !next; a.volume = next ? 1 : 0; });
    if (state.room && next) {
        const resumed = await resumeRemoteAudio(state.room);
        if (!resumed && !state.room.canPlaybackAudio) notify("Tap again if browser asks for audio permission.");
    }
    const label = $("speakerCallButton")?.querySelector("span");
    if (label) label.textContent = next ? "Speaker" : "Muted";
    const btn = $("speakerCallButton");
    btn?.classList.toggle("active", !next);
    btn?.setAttribute("aria-label", next ? "Mute call audio" : "Unmute call audio");
    btn?.setAttribute("aria-pressed", String(!next));
}

/* =========================================================
   TIMER / END CALL / CLEANUP
   ========================================================= */
function startCallTimer() {
    if (state.timer) return;
    state.startedAt = Date.now();
    state.timer = setInterval(() => {
        const s = Math.floor((Date.now() - state.startedAt) / 1000);
        setText("callDuration", `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`);
    }, 1000);
}

async function endCall() {
    const id = state.activeCallId;
    if (!id) { await cleanupCall(); return; }
    stopRingtones();
    try {
        if (isHost()) await updateDoc(callRef(id), { status: "ended", endReason: "host_ended", endedAt: serverTimestamp(), updatedAt: serverTimestamp() });
        else await updateDoc(participantRef(id, state.user.uid), { status: "left", leftAt: serverTimestamp() });
    } catch (e) { console.error("End call update:", e); }
    await cleanupCall();
}

async function cleanupCall() {
    if (state.cleaningUp) return;
    state.cleaningUp = true; stopRingtones();
    state.callListener?.(); state.callListener = null;
    state.participantListener?.(); state.participantListener = null;
    if (state.timer) { clearInterval(state.timer); state.timer = null; }
    const room = state.room; state.room = null;
    if (state.krispActivationPromise) { try { await state.krispActivationPromise; } catch {} }
    if (state.krispTrack) { try { await state.krispTrack.stopProcessor(); } catch {} }
    state.krispTrack = null; state.krispProcessor = null;
    state.krispActivationPromise = null; state.krispEnabled = false; state.krispSupported = false;
    if (room) { try { await room.disconnect(); } catch {} }
    for (const [key, audio] of [...state.audioElements.entries()]) {
        const track = state.audioTracks.get(key);
        try { if (track) track.detach(audio); } catch {}
        audio.pause(); audio.srcObject = null; audio.remove();
    }
    state.audioElements.clear(); state.audioTracks.clear(); state.audioParticipantKeys.clear();
    state.participantTiles.forEach(tile => {
        tile.querySelectorAll("video").forEach(v => { v.pause?.(); v.srcObject = null; v.remove(); });
        tile.remove();
    });
    state.participantTiles.clear();
    if ($("callParticipantsGrid")) $("callParticipantsGrid").innerHTML = "";
    if ($("callRemoteAudioContainer")) $("callRemoteAudioContainer").innerHTML = "";
    hide("callOverlay"); hide("incomingCallOverlay"); hide("callParticipantManagement");
    setText("callDuration", "00:00"); setText("callStatus", "Connecting..."); setText("callParticipantCount", "0 participants");
    state.activeCall = null; state.activeCallId = null; state.activeCallRole = null; state.activeCallContact = null;
    state.pendingIncoming = null; state.incomingLookupId = null;
    state.muted = false; state.cameraEnabled = true; state.speakerEnabled = true;
    state.declineHandledCallId = null; state.declinedNotices.clear();
    state.cleaningUp = false; processIncomingQueue();
}

/* =========================================================
   BUTTONS
   ========================================================= */
function bindCallButtons() {
    document.addEventListener("click", event => {
        const target = event.target instanceof Element ? event.target : event.target?.parentElement;
        const btn = target?.closest("#voiceCallButton, #videoCallButton, #endCallButton, #muteCallButton, #speakerCallButton, #cameraCallButton, #acceptCallButton, #declineCallButton, #showCallParticipantsButton, #closeCallParticipants, #minimizeCallButton");
        if (!btn) return;
        event.preventDefault(); event.stopImmediatePropagation();
        switch (btn.id) {
            case "voiceCallButton": startPrivateCall("audio"); break;
            case "videoCallButton": startPrivateCall("video"); break;
            case "endCallButton": endCall(); break;
            case "muteCallButton": toggleCallMute(); break;
            case "speakerCallButton": toggleCallSpeaker(); break;
            case "cameraCallButton": toggleCallCamera(); break;
            case "acceptCallButton": acceptIncomingCall(); break;
            case "declineCallButton": declineIncomingCall(); break;
            case "showCallParticipantsButton": show("callParticipantManagement"); break;
            case "closeCallParticipants": hide("callParticipantManagement"); break;
            case "minimizeCallButton": notify("Your call is still active."); break;
        }
    }, true);
}

/* =========================================================
   INIT
   ========================================================= */
onAuthStateChanged(auth, async user => {
    if (!user) {
        state.incomingListener?.(); state.incomingListener = null;
        state.invitationWatchers.forEach(u => u()); state.invitationWatchers.clear();
        if (state.activeCallId || state.room) await cleanupCall();
        state.incomingQueue.clear(); state.pendingIncoming = null; state.incomingLookupId = null;
        state.user = null; state.profile = null; state.initialized = false;
        hide("incomingCallOverlay"); stopRingtones(); return;
    }
    if (state.initialized && state.user?.uid === user.uid) return;
    if (state.initialized && state.user?.uid !== user.uid) {
        state.incomingListener?.(); state.incomingListener = null;
        state.invitationWatchers.forEach(u => u()); state.invitationWatchers.clear();
        state.incomingQueue.clear(); state.pendingIncoming = null; state.incomingLookupId = null;
        if (state.room || state.activeCallId) await cleanupCall();
    }
    state.initialized = true; state.user = user;
    installAudioUnlock();
    try {
        const snap = await getDoc(doc(db, "users", user.uid));
        if (snap.exists()) state.profile = snap.data();
    } catch (e) { console.warn("Call profile:", e); }
    bindCallButtons(); listenForIncomingCalls();
    console.log("IQRANIX LiveKit calling initialized | mobile:", IS_MOBILE_BROWSER, "| use Krisp:", USE_KRISP);
});

/* =========================================================
   PUBLIC API & UNLOAD
   ========================================================= */
window.IQRANIXCalls = {
    startGroupCall, startPrivateCall, endCall,
    getActiveCall: () => state.activeCall,
    getActiveCallId: () => state.activeCallId
};

window.addEventListener("beforeunload", () => {
    state.incomingListener?.(); state.callListener?.(); state.participantListener?.();
    state.invitationWatchers.forEach(u => u()); state.invitationWatchers.clear();
    if (state.timer) clearInterval(state.timer);
    if (state.room) state.room.disconnect();
    stopRingtones();
});
