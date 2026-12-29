/* ============================================================
   IQRANIX — PREMIUM CALL RUNTIME ENHANCEMENTS
   Loaded after messages.js and messages-livekit.js.
============================================================ */

import { auth, db } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";
import {
  collection, query, where, onSnapshot, doc, getDoc, updateDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

const LIVEKIT_SDK_URL = "https://cdn.jsdelivr.net/npm/livekit-client@2.26.3/+esm";
const KRISP_BUNDLE_URL = "./iqranix-krisp.bundle.js";
const $ = id => document.getElementById(id);

let liveKitWarmPromise = null;
let krispWarmPromise = null;
let callBridgePromise = null;
let actionBusy = false;
let invitationUnsubscribe = null;
const participantWatchers = new Map();
const callWatchers = new Map();
const expiryJobs = new Set();
const INVITATION_TTL_MS = 55_000;

function log(...args) {
  console.info("[IQRANIX PREMIUM CALLS]", ...args);
}

function warmCallModules() {
  if (!liveKitWarmPromise) {
    liveKitWarmPromise = import(LIVEKIT_SDK_URL).catch(error => {
      liveKitWarmPromise = null;
      console.warn("[IQRANIX] LiveKit prewarm failed:", error);
      return null;
    });
  }
  if (!krispWarmPromise) {
    krispWarmPromise = import(KRISP_BUNDLE_URL).catch(error => {
      krispWarmPromise = null;
      console.warn("[IQRANIX] Krisp prewarm failed:", error);
      return null;
    });
  }
  return Promise.allSettled([liveKitWarmPromise, krispWarmPromise]);
}

/* Warm the SDK when a user begins interacting with a call control.
   The actual call still starts only from the original authenticated handler. */
["pointerdown", "touchstart", "mouseenter", "focusin"].forEach(type => {
  document.addEventListener(type, event => {
    const target = event.target instanceof Element ? event.target : event.target?.parentElement;
    if (target?.closest("#voiceCallButton, #videoCallButton, #acceptCallButton")) {
      warmCallModules();
    }
  }, { capture: true, passive: true });
});

function getNativeCallBridge() {
  if (!window.Capacitor || window.Capacitor.getPlatform?.() !== "android") {
    return Promise.resolve(null);
  }
  if (!callBridgePromise) {
    callBridgePromise = import("https://cdn.jsdelivr.net/npm/@capacitor/core@8/+esm")
      .then(core => {
        if (typeof core.registerPlugin !== "function") return null;
        return core.registerPlugin("IqranixCallBridge");
      })
      .catch(error => {
        callBridgePromise = null;
        console.warn("[IQRANIX] Native call bridge registration failed:", error);
        return null;
      });
  }
  return callBridgePromise;
}

async function consumeNativeAction() {
  if (actionBusy) return false;
  const calls = window.IQRANIXCalls;
  if (!calls || typeof calls.handleNativeCallAction !== "function") return false;

  const bridge = await getNativeCallBridge();
  if (!bridge?.getPendingCallAction) return false;

  actionBusy = true;
  try {
    const result = await bridge.getPendingCallAction();
    if (
      result?.pending === true &&
      typeof result.callId === "string" &&
      ["answer", "decline"].includes(result.action)
    ) {
      log("Processing Android notification action:", result.action, result.callId);
      // Warm both media modules while the native action and Firebase checks
      // are being processed, reducing the cold-start delay before room join.
      warmCallModules();
      const answeringKey = `iqranix-answering-${result.callId}`;
      if (result.action === "answer") window[answeringKey] = true;
      let actionHandled = false;
      try {
        // handleNativeCallAction queues the action internally if Firebase auth
        // or the call listeners are not ready yet.
        actionHandled = await calls.handleNativeCallAction({
          callId: result.callId,
          action: result.action
        });
      } finally {
        if (result.action === "answer") {
          if (actionHandled) delete window[answeringKey];
          else setTimeout(() => { delete window[answeringKey]; }, 90_000);
        }
      }
      return true;
    }
  } catch (error) {
    console.error("[IQRANIX] Could not process Android call action:", error);
  } finally {
    actionBusy = false;
  }
  return false;
}

window.addEventListener("focus", () => { consumeNativeAction(); });
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") consumeNativeAction();
});
window.addEventListener("pageshow", () => { consumeNativeAction(); });

onAuthStateChanged(auth, user => {
  invitationUnsubscribe?.();
  invitationUnsubscribe = null;
  participantWatchers.forEach(unsubscribe => unsubscribe());
  participantWatchers.clear();
  callWatchers.forEach(unsubscribe => unsubscribe());
  callWatchers.clear();
  expiryJobs.clear();

  if (!user) return;

  const incoming = query(
    collection(db, "groupCalls"),
    where("participantIds", "array-contains", user.uid)
  );

  invitationUnsubscribe = onSnapshot(incoming, snapshot => {
    const present = new Set();

    snapshot.docs.forEach(callDoc => {
      const call = { id: callDoc.id, ...callDoc.data() };
      present.add(call.id);

      if (["ended", "cancelled"].includes(call.status) ||
          !Array.isArray(call.participantIds) ||
          !call.participantIds.includes(user.uid)) {
        stopParticipantWatcher(call.id);
        return;
      }

      watchParticipantInvitation(call, user.uid);
    });

    for (const [callId] of participantWatchers) {
      if (!present.has(callId)) stopParticipantWatcher(callId);
    }
  }, error => console.warn("[IQRANIX] Invitation reconciliation:", error));

  // Retry once authentication is known; this also handles cold-start launches.
  consumeNativeAction();
});

function timestampMillis(value) {
  if (!value) return 0;
  if (typeof value.toMillis === "function") return value.toMillis();
  if (value instanceof Date) return value.getTime();
  if (typeof value.seconds === "number") return value.seconds * 1000;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function stopIncomingTone() {
  ["iqranixIncomingRingtone", "iqranixOutgoingRingback"].forEach(id => {
    const audio = $(id);
    if (!audio) return;
    audio.pause();
    try { audio.currentTime = 0; } catch {}
  });
}

function clearStaleIncomingUi(callId) {
  const overlay = $("incomingCallOverlay");
  if (!overlay) return;
  const displayedId = overlay.dataset.iqranixCallId;
  // Never dismiss a different invitation just because another call expired.
  if (!displayedId || displayedId !== callId) return;
  overlay.hidden = true;
  overlay.dataset.iqranixCallId = "";
  stopIncomingTone();
}

function stopParticipantWatcher(callId) {
  const unsubscribe = participantWatchers.get(callId);
  if (unsubscribe) unsubscribe();
  participantWatchers.delete(callId);

  const callUnsubscribe = callWatchers.get(callId);
  if (callUnsubscribe) callUnsubscribe();
  callWatchers.delete(callId);
}

function watchParticipantInvitation(call, uid) {
  if (participantWatchers.has(call.id)) return;
  const participantReference = doc(db, "groupCalls", call.id, "participants", uid);

  const unsubscribe = onSnapshot(participantReference, async snapshot => {
    if (!snapshot.exists()) {
      clearStaleIncomingUi(call.id);
      stopParticipantWatcher(call.id);
      return;
    }

    const participant = snapshot.data();
    if (participant.status !== "invited") {
      // Remove the persistent Android incoming-call notification as soon as
      // this invitation is accepted or otherwise reaches a terminal state.
      if ([
        "joined", "declined", "left", "removed", "missed", "ended"
      ].includes(participant.status)) {
        clearStaleIncomingUi(call.id);
        cancelNativeCallNotification(call.id);
        stopParticipantWatcher(call.id);
      }
      return;
    }

    // Only private two-person calls expire automatically. Group invitations
    // remain joinable while the group call is active.
    if (Number(call.maxParticipants) !== 2) return;

    const latestSnapshot = await getDoc(doc(db, "groupCalls", call.id));
    if (!latestSnapshot.exists()) {
      clearStaleIncomingUi(call.id);
      return;
    }

    const latest = latestSnapshot.data();
    if (!["waiting", "active"].includes(latest.status)) {
      clearStaleIncomingUi(call.id);
      return;
    }

    const inviteAt = timestampMillis(participant.invitedAt) ||
      timestampMillis(latest.createdAt);
    if (!inviteAt) return;

    const remaining = INVITATION_TTL_MS - (Date.now() - inviteAt);
    if (window[`iqranix-answering-${call.id}`]) return;
    if (remaining <= 0) {
      await markPrivateInvitationMissed(call.id, uid, participantReference, latest);
      return;
    }

    const jobKey = `${call.id}:${uid}`;
    if (expiryJobs.has(jobKey)) return;
    expiryJobs.add(jobKey);

    setTimeout(async () => {
      expiryJobs.delete(jobKey);
      try {
        const freshParticipant = await getDoc(participantReference);
        const freshCall = await getDoc(doc(db, "groupCalls", call.id));
        if (!freshParticipant.exists() || !freshCall.exists()) return;
        if (freshParticipant.data().status !== "invited") return;
        if (window[`iqranix-answering-${call.id}`]) return;
        const fresh = freshCall.data();
        if (Number(fresh.maxParticipants) !== 2 ||
            !["waiting", "active"].includes(fresh.status)) return;
        await markPrivateInvitationMissed(
          call.id, uid, participantReference, fresh
        );
      } catch (error) {
        console.warn("[IQRANIX] Private invitation expiry check:", error);
      }
    }, Math.min(remaining + 150, 60_000));
  }, error => console.warn("[IQRANIX] Participant invitation listener:", error));

  participantWatchers.set(call.id, unsubscribe);

  // A call can end without changing this participant document. Watch the
  // parent call as well so an ended invitation cannot remain on screen.
  const callUnsubscribe = onSnapshot(doc(db, "groupCalls", call.id), async snapshot => {
    if (snapshot.exists() &&
        !["ended", "cancelled"].includes(snapshot.data().status)) return;

    clearStaleIncomingUi(call.id);
    try {
      const freshParticipant = await getDoc(participantReference);
      if (freshParticipant.exists() && freshParticipant.data().status === "invited") {
        await updateDoc(participantReference, {
          status: "declined",
          declineReason: "call_ended",
          declinedAt: serverTimestamp()
        });
      }
    } catch (error) {
      console.warn("[IQRANIX] Could not reconcile ended call invitation:", error);
    }
    cancelNativeCallNotification(call.id);
  }, error => console.warn("[IQRANIX] Call status listener:", error));

  callWatchers.set(call.id, callUnsubscribe);
}

async function cancelNativeCallNotification(callId) {
  try {
    const bridge = await getNativeCallBridge();
    if (bridge?.cancelIncomingCallNotification) {
      await bridge.cancelIncomingCallNotification({ callId });
    }
  } catch (error) {
    console.warn("[IQRANIX] Native call notification cleanup:", error);
  }
}

async function markPrivateInvitationMissed(callId, uid, participantReference, call) {
  try {
    const fresh = await getDoc(participantReference);
    if (!fresh.exists() || fresh.data().status !== "invited") return;

    await updateDoc(participantReference, {
      status: "declined",
      declineReason: "no_answer",
      declinedAt: serverTimestamp()
    });

    // End only a private call. A group call is deliberately never ended by
    // one participant's unanswered invitation.
    if (Number(call.maxParticipants) === 2 && call.hostId !== uid) {
      await updateDoc(doc(db, "groupCalls", callId), {
        status: "ended",
        endReason: "no_answer",
        endedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    }

    clearStaleIncomingUi(callId);
    await cancelNativeCallNotification(callId);
    log("Expired unanswered private invitation:", callId);
  } catch (error) {
    console.warn("[IQRANIX] Could not expire unanswered invitation:", error);
  }
}

/* Mark the currently rendered incoming card with its call ID. This allows
   the expiry reconciler to dismiss precisely the invitation that expired. */
const incomingOverlay = $("incomingCallOverlay");
if (incomingOverlay && "MutationObserver" in window) {
  const observer = new MutationObserver(() => {
    if (incomingOverlay.hidden) return;
    if (incomingOverlay.dataset.iqranixCallId) return;
    const visibleName = $("incomingCallerName")?.textContent?.trim();
    if (!visibleName) return;
    // The call listener owns the exact call object; infer only when there is
    // one outstanding private invitation. Otherwise do not guess.
    const privateCalls = [...participantWatchers.keys()];
    if (privateCalls.length === 1) {
      incomingOverlay.dataset.iqranixCallId = privateCalls[0];
    }
  });
  observer.observe(incomingOverlay, { attributes: true, attributeFilter: ["hidden"] });
}

/* Match the WhatsApp-style dock while retaining IQRANIX's own controls.
   The original delegated click handler still owns every button action. */
function arrangeCallDock() {
  const controls = document.querySelector(".call-controls");
  if (!controls || controls.dataset.iqranixArranged === "true") return;

  const speaker = $("speakerCallButton");
  const camera = $("cameraCallButton");
  const mute = $("muteCallButton");
  const end = $("endCallButton");
  const moreWrap = $("callAudioMenuButton")?.closest(".call-audio-menu-wrap");
  const people = $("showCallParticipantsButton");

  if (!speaker || !camera || !mute || !end || !moreWrap) return;

  controls.dataset.iqranixArranged = "true";
  controls.style.position = "relative";
  speaker.classList.remove("call-audio-option");
  speaker.classList.add("call-control", "secondary-call-control");
  speaker.querySelector("span")?.remove();
  const speakerLabel = document.createElement("small");
  speakerLabel.textContent = "Speaker";
  speaker.appendChild(speakerLabel);
  controls.append(speaker, camera, mute, moreWrap, end);

  if (people) {
    const menu = $("callAudioMenu");
    if (menu) {
      const icon = people.querySelector("svg")?.outerHTML || "";
      people.classList.remove("call-control", "secondary-call-control");
      people.classList.add("call-audio-option");
      people.innerHTML = `${icon}<span><strong>Participants</strong><small>Manage this call</small></span>`;
      menu.appendChild(people);
    }
  }

  const more = $("callAudioMenuButton");
  if (more && !more.querySelector("small")) {
    const label = document.createElement("small");
    label.textContent = "More";
    more.appendChild(label);
  }

  speaker.setAttribute("aria-label", "Toggle speaker");
  camera.setAttribute("aria-label", "Toggle video");
  mute.setAttribute("aria-label", "Mute or unmute microphone");
  end.setAttribute("aria-label", "End call");
  more.setAttribute("aria-label", "More call options");
}

arrangeCallDock();
new MutationObserver(arrangeCallDock).observe(document.body, {
  childList: true,
  subtree: true
});


async function associateVisibleIncomingCall() {
  const overlay = $("incomingCallOverlay");
  if (!overlay || overlay.hidden || overlay.dataset.iqranixCallId) return;
  const visibleName = $("incomingCallerName")?.textContent?.trim();
  if (!visibleName) return;

  for (const callId of participantWatchers.keys()) {
    try {
      const callSnapshot = await getDoc(doc(db, "groupCalls", callId));
      if (!callSnapshot.exists()) continue;
      const call = callSnapshot.data();
      if (!call.hostId) continue;
      const profileSnapshot = await getDoc(doc(db, "publicProfiles", call.hostId));
      const profile = profileSnapshot.exists() ? profileSnapshot.data() : {};
      const hostName = profile.displayName || profile.name || profile.username || "IQRANIX Member";
      if (hostName === visibleName && !overlay.hidden) {
        overlay.dataset.iqranixCallId = callId;
        return;
      }
    } catch (error) {
      console.warn("[IQRANIX] Could not associate incoming call UI:", error);
    }
  }
}

const incomingOverlayForObserver = $("incomingCallOverlay");
if (incomingOverlayForObserver && "MutationObserver" in window) {
  const associationObserver = new MutationObserver(() => {
    if (!incomingOverlayForObserver.hidden) associateVisibleIncomingCall();
  });
  associationObserver.observe(incomingOverlayForObserver, {
    attributes: true,
    attributeFilter: ["hidden"]
  });
}

/* Protect an invitation while the user is actively answering. The native
   handler and the in-app Answer button both pass through these public APIs. */
function guardAnswerActions() {
  const calls = window.IQRANIXCalls;
  if (!calls || calls.__iqranixAnswerGuardInstalled) return false;
  calls.__iqranixAnswerGuardInstalled = true;

  if (typeof calls.handleNativeCallAction === "function") {
    const original = calls.handleNativeCallAction.bind(calls);
    calls.handleNativeCallAction = async detail => {
      const id = detail?.callId;
      if (detail?.action !== "answer" || !id) return original(detail);
      const key = `iqranix-answering-${id}`;
      window[key] = true;
      try { return await original(detail); }
      finally { delete window[key]; }
    };
  }

  if (typeof calls.acceptIncomingCall === "function") {
    const original = calls.acceptIncomingCall.bind(calls);
    calls.acceptIncomingCall = async (...args) => {
      const id = $("incomingCallOverlay")?.dataset?.iqranixCallId;
      const key = id ? `iqranix-answering-${id}` : null;
      if (key) window[key] = true;
      try { return await original(...args); }
      finally { if (key) delete window[key]; }
    };
  }
  return true;
}

const guardTimer = setInterval(() => {
  if (guardAnswerActions()) clearInterval(guardTimer);
}, 100);
setTimeout(() => clearInterval(guardTimer), 15000);

// The existing call handler uses a capture-phase delegated click listener.
// Mark the Answer press on pointerdown (which occurs before its click) so
// the unanswered-call expiry cannot race an in-progress join.
document.addEventListener("pointerdown", event => {
  const target = event.target instanceof Element ? event.target : event.target?.parentElement;
  if (!target?.closest("#acceptCallButton")) return;
  const id = $("incomingCallOverlay")?.dataset?.iqranixCallId;
  if (!id) return;
  const key = `iqranix-answering-${id}`;
  window[key] = true;
  setTimeout(() => { delete window[key]; }, 90_000);
}, { capture: true, passive: true });


log("Premium call enhancements loaded.");
