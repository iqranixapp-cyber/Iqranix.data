// ============================================================
// IQRANIX MESSAGES
// Firebase JS SDK 12.17.1
// Text • Images • Voice Notes • Audio Calls • Video Calls
// Cloudflare TURN + WebRTC + Firestore signalling
// ============================================================

import { app, auth, db } from "./firebase-config.js";

import {
  onAuthStateChanged,
  getIdToken
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

import {
  getStorage,
  ref,
  uploadBytes,
  getDownloadURL
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-storage.js";


// ============================================================
// CONFIGURATION
// ============================================================

const storage = getStorage(app);

const TURN_AUTH_URL =
  "https://iqranix-turn-auth.athmanbilal16.workers.dev/";

const $ = id => document.getElementById(id);


// ============================================================
// ELEMENTS
// ============================================================

const inboxView = $("inboxView");
const chatView = $("chatView");

const conversationList = $("conversationList");
const conversationSearch = $("conversationSearch");
const conversationCount = $("conversationCount");

const backToInbox = $("backToInbox");

const chatAvatar = $("chatAvatar");
const chatName = $("chatName");
const chatUsername = $("chatUsername");

const messageList = $("messageList");
const messageForm = $("messageForm");
const messageInput = $("messageInput");

const imageInput = $("imageInput");
const attachImageButton = $("attachImageButton");

const voiceRecordButton = $("voiceRecordButton");
const recordingStatus = $("recordingStatus");
const recordingTimer = $("recordingTimer");
const cancelRecordingButton = $("cancelRecordingButton");
const sendVoiceNoteButton = $("sendVoiceNoteButton");

const newMessageButton = $("newMessageButton");
const newMessagePanel = $("newMessagePanel");
const peopleSearch = $("peopleSearch");
const peopleResults = $("peopleResults");

const audioCallButton = $("audioCallButton");
const videoCallButton = $("videoCallButton");

const incomingCallScreen = $("incomingCallScreen");
const incomingCallerAvatar = $("incomingCallerAvatar");
const incomingCallerName = $("incomingCallerName");
const incomingCallType = $("incomingCallType");

const acceptCallButton = $("acceptCallButton");
const declineCallButton = $("declineCallButton");

const activeCallScreen = $("activeCallScreen");
const activeCallerAvatar = $("activeCallerAvatar");
const activeCallerName = $("activeCallerName");
const callStatus = $("callStatus");

const remoteVideoWrap = $("remoteVideoWrap");
const remoteVideo = $("remoteVideo");
const localVideo = $("localVideo");
const audioCallInfo = $("audioCallInfo");

const muteCallButton = $("muteCallButton");
const speakerCallButton = $("speakerCallButton");
const switchCameraButton = $("switchCameraButton");
const endCallButton = $("endCallButton");


// ============================================================
// STATE
// ============================================================

let currentUser = null;
let currentUserData = {};

let activeConversationId = null;
let activeContact = null;

let conversationsCache = [];

let unsubscribeConversations = null;
let unsubscribeMessages = null;
let unsubscribeIncomingCalls = null;
let unsubscribeCallDocument = null;
let unsubscribeRemoteCandidates = null;

let mediaRecorder = null;
let recordingStream = null;
let recordingChunks = [];
let recordingInterval = null;
let recordingSeconds = 0;

let peerConnection = null;
let localStream = null;
let activeCallId = null;
let activeCallType = null;
let incomingCallData = null;

let pendingRemoteCandidates = [];
let remoteDescriptionReady = false;
let processedCandidateIds = new Set();

let isMuted = false;
let isSpeakerEnabled = true;
let isCleaningCall = false;
let isStartingCall = false;


// ============================================================
// HELPERS
// ============================================================

const remoteAudio = new Audio();
remoteAudio.autoplay = true;
remoteAudio.playsInline = true;

function getDisplayName(data = {}) {
  return data.displayName || data.name || data.username || "IQRANIX User";
}

function getUsername(data = {}) {
  return data.username ? "@" + data.username : "IQRANIX member";
}

function getAvatar(data = {}) {
  return data.avatar ||
    data.photoURL ||
    data.photoUrl ||
    "https://ui-avatars.com/api/?name=User&background=173b2c&color=ffffff";
}

function getConversationId(uid1, uid2) {
  return [uid1, uid2].sort().join("_");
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

function formatTime(timestamp) {
  if (!timestamp) return "";

  const date = timestamp.toDate
    ? timestamp.toDate()
    : new Date(timestamp);

  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit"
  });
}

function getOtherParticipant(conversation) {
  return (conversation.participants || [])
    .find(uid => uid !== currentUser.uid);
}

function showInbox() {
  chatView.classList.add("hidden");
  inboxView.classList.remove("hidden");

  activeConversationId = null;
  activeContact = null;

  if (unsubscribeMessages) {
    unsubscribeMessages();
    unsubscribeMessages = null;
  }
}

function showChat() {
  inboxView.classList.add("hidden");
  chatView.classList.remove("hidden");
  messageInput.focus();
}

function scrollMessagesToBottom() {
  messageList.scrollTop = messageList.scrollHeight;
}

function setCallButtonsDisabled(disabled) {
  audioCallButton.disabled = disabled;
  videoCallButton.disabled = disabled;
}


// ============================================================
// AUTHENTICATION
// ============================================================

onAuthStateChanged(auth, async user => {
  if (!user) {
    window.location.href = "login.html";
    return;
  }

  currentUser = user;

  try {
    const userSnap = await getDoc(doc(db, "users", user.uid));

    currentUserData = userSnap.exists()
      ? userSnap.data()
      : {};

    listenForConversations();
    listenForIncomingCalls();

  } catch (error) {
    console.error("Messages initialization:", error);
    alert("Unable to load messages. Please try again.");
  }
});


// ============================================================
// CONVERSATIONS
// ============================================================

function listenForConversations() {
  if (unsubscribeConversations) {
    unsubscribeConversations();
  }

  const q = query(
    collection(db, "conversations"),
    where("participants", "array-contains", currentUser.uid),
    orderBy("lastMessageAt", "desc")
  );

  unsubscribeConversations = onSnapshot(q, snapshot => {
    conversationsCache = snapshot.docs.map(item => ({
      id: item.id,
      ...item.data()
    }));

    renderConversations(conversationsCache);

  }, error => {
    console.error("Conversation listener:", error);

    conversationList.innerHTML = `
      <div class="empty-state">
        <h3>Messages unavailable</h3>
        <p>Check Firestore permissions and indexes.</p>
      </div>
    `;
  });
}


function renderConversations(conversations) {
  conversationCount.textContent = conversations.length;
  conversationList.innerHTML = "";

  if (!conversations.length) {
    conversationList.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">✉</div>
        <h3>No conversations yet</h3>
        <p>Start a conversation with someone in IQRANIX.</p>
      </div>
    `;
    return;
  }

  conversations.forEach(conversation => {
    const uid = getOtherParticipant(conversation);

    const name =
      conversation.participantNames?.[uid] || "IQRANIX User";

    const avatar =
      conversation.participantPhotos?.[uid] || getAvatar();

    const preview = conversation.lastMessage || "Start chatting";

    const item = document.createElement("button");
    item.className = "conversation-item";

    item.innerHTML = `
      <img class="conversation-avatar"
           src="${escapeHTML(avatar)}" alt="">

      <div class="conversation-info">
        <div class="conversation-top">
          <strong>${escapeHTML(name)}</strong>
          <span class="conversation-time">
            ${escapeHTML(formatTime(conversation.lastMessageAt))}
          </span>
        </div>

        <div class="conversation-preview">
          ${escapeHTML(preview)}
        </div>
      </div>
    `;

    item.addEventListener("click", () => {
      openConversation(conversation, uid);
    });

    conversationList.appendChild(item);
  });
}


// ============================================================
// OPEN CHAT
// ============================================================

async function openConversation(conversation, otherUid) {
  try {
    const userSnap = await getDoc(doc(db, "users", otherUid));

    if (!userSnap.exists()) {
      alert("This user account could not be found.");
      return;
    }

    const data = userSnap.data();

    activeConversationId = conversation.id;

    activeContact = {
      uid: otherUid,
      name: getDisplayName(data),
      username: getUsername(data),
      avatar: getAvatar(data)
    };

    chatName.textContent = activeContact.name;
    chatUsername.textContent = activeContact.username;
    chatAvatar.src = activeContact.avatar;

    showChat();
    listenForMessages();

  } catch (error) {
    console.error("Open chat:", error);
    alert("Unable to open conversation.");
  }
}


// ============================================================
// LISTEN FOR MESSAGES
// ============================================================

function listenForMessages() {
  if (unsubscribeMessages) {
    unsubscribeMessages();
  }

  messageList.innerHTML = `
    <div class="empty-chat">Loading messages...</div>
  `;

  const q = query(
    collection(db, "conversations", activeConversationId, "messages"),
    orderBy("createdAt", "asc"),
    limit(150)
  );

  unsubscribeMessages = onSnapshot(q, snapshot => {
    messageList.innerHTML = "";

    if (snapshot.empty) {
      messageList.innerHTML = `
        <div class="empty-chat">Start a conversation.</div>
      `;
      return;
    }

    snapshot.docs.forEach(item => {
      renderMessage({
        id: item.id,
        ...item.data()
      });
    });

    scrollMessagesToBottom();

  }, error => {
    console.error("Message listener:", error);
    messageList.innerHTML = `
      <div class="empty-chat">Unable to load messages.</div>
    `;
  });
}


// ============================================================
// RENDER MESSAGE
// ============================================================

function renderMessage(message) {
  const mine = message.senderId === currentUser.uid;

  const row = document.createElement("div");
  row.className = `message-row ${mine ? "mine" : "theirs"}`;

  let content = "";

  if (message.type === "image" && message.mediaUrl) {
    content = `
      <a href="${escapeHTML(message.mediaUrl)}"
         target="_blank" rel="noopener">
        <img class="message-image"
             src="${escapeHTML(message.mediaUrl)}"
             alt="Shared image">
      </a>
    `;
  } else if (message.type === "voice" && message.mediaUrl) {
    content = `
      <div class="voice-message">
        <audio controls preload="metadata">
          <source src="${escapeHTML(message.mediaUrl)}">
        </audio>
      </div>
    `;
  } else {
    content = escapeHTML(message.text || "");
  }

  row.innerHTML = `
    ${!mine ? `
      <img class="message-avatar"
           src="${escapeHTML(activeContact.avatar)}"
           alt="">
    ` : ""}

    <div>
      <div class="message-bubble">${content}</div>
      <div class="message-time">
        ${escapeHTML(formatTime(message.createdAt))}
      </div>
    </div>
  `;

  messageList.appendChild(row);
}


// ============================================================
// SEND MESSAGE
// ============================================================

messageForm.addEventListener("submit", async event => {
  event.preventDefault();

  const text = messageInput.value.trim();

  if (!text || !activeConversationId) return;

  messageInput.value = "";

  try {
    await sendMessage({
      type: "text",
      text
    });
  } catch (error) {
    console.error("Send message:", error);
    alert("Message could not be sent.");
    messageInput.value = text;
  }
});


async function sendMessage(data) {
  if (!activeConversationId || !activeContact) {
    throw new Error("No active conversation.");
  }

  await addDoc(
    collection(db, "conversations", activeConversationId, "messages"),
    {
      ...data,
      senderId: currentUser.uid,
      receiverId: activeContact.uid,
      createdAt: serverTimestamp()
    }
  );

  const preview =
    data.type === "image" ? "Photo" :
    data.type === "voice" ? "Voice message" :
    data.text;

  await setDoc(
    doc(db, "conversations", activeConversationId),
    {
      participants: [currentUser.uid, activeContact.uid],

      participantNames: {
        [currentUser.uid]: getDisplayName(currentUserData),
        [activeContact.uid]: activeContact.name
      },

      participantUsernames: {
        [currentUser.uid]: currentUserData.username || "",
        [activeContact.uid]: activeContact.username.replace("@", "")
      },

      participantPhotos: {
        [currentUser.uid]: getAvatar(currentUserData),
        [activeContact.uid]: activeContact.avatar
      },

      lastMessage: preview,
      lastMessageAt: serverTimestamp()

    },
    { merge: true }
  );
}


// ============================================================
// IMAGE SHARING
// ============================================================

attachImageButton.addEventListener("click", () => {
  imageInput.click();
});

imageInput.addEventListener("change", async () => {
  const file = imageInput.files[0];

  if (!file || !activeConversationId) return;

  if (!file.type.startsWith("image/")) {
    alert("Please select an image.");
    imageInput.value = "";
    return;
  }

  if (file.size > 10 * 1024 * 1024) {
    alert("Image must be 10 MB or smaller.");
    imageInput.value = "";
    return;
  }

  attachImageButton.disabled = true;

  try {
    const id = crypto.randomUUID();

    const imageRef = ref(
      storage,
      `chat-media/${currentUser.uid}/${id}`
    );

    await uploadBytes(imageRef, file, {
      contentType: file.type
    });

    const url = await getDownloadURL(imageRef);

    await sendMessage({
      type: "image",
      mediaUrl: url,
      storagePath: imageRef.fullPath
    });

  } catch (error) {
    console.error("Image upload:", error);
    alert("Image could not be sent.");
  } finally {
    attachImageButton.disabled = false;
    imageInput.value = "";
  }
});


// ============================================================
// VOICE NOTES
// ============================================================

voiceRecordButton.addEventListener("click", startVoiceRecording);

async function startVoiceRecording() {
  if (!activeConversationId) return;

  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    alert("Voice recording is not supported in this browser.");
    return;
  }

  try {
    recordingStream = await navigator.mediaDevices.getUserMedia({
      audio: true
    });

    recordingChunks = [];

    const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
      ? "audio/webm;codecs=opus"
      : "";

    mediaRecorder = new MediaRecorder(
      recordingStream,
      mimeType ? { mimeType } : {}
    );

    mediaRecorder.ondataavailable = event => {
      if (event.data.size > 0) {
        recordingChunks.push(event.data);
      }
    };

    mediaRecorder.start();

    recordingSeconds = 0;
    recordingStatus.classList.remove("hidden");
    voiceRecordButton.disabled = true;

    recordingTimer.textContent = "Recording: 00:00";

    recordingInterval = setInterval(() => {
      recordingSeconds++;

      const minutes = String(
        Math.floor(recordingSeconds / 60)
      ).padStart(2, "0");

      const seconds = String(
        recordingSeconds % 60
      ).padStart(2, "0");

      recordingTimer.textContent =
        `Recording: ${minutes}:${seconds}`;
    }, 1000);

  } catch (error) {
    console.error("Microphone:", error);
    alert("Please allow microphone access.");
  }
}


function stopRecordingTracks() {
  if (recordingStream) {
    recordingStream.getTracks().forEach(track => track.stop());
    recordingStream = null;
  }

  clearInterval(recordingInterval);
  recordingInterval = null;

  recordingStatus.classList.add("hidden");
  voiceRecordButton.disabled = false;
}


cancelRecordingButton.addEventListener("click", () => {
  if (mediaRecorder && mediaRecorder.state !== "inactive") {
    mediaRecorder.onstop = null;
    mediaRecorder.stop();
  }

  recordingChunks = [];
  stopRecordingTracks();
});


sendVoiceNoteButton.addEventListener("click", () => {
  if (!mediaRecorder || mediaRecorder.state === "inactive") return;

  sendVoiceNoteButton.disabled = true;

  mediaRecorder.onstop = async () => {
    try {
      const blob = new Blob(recordingChunks, {
        type: mediaRecorder.mimeType || "audio/webm"
      });

      if (!blob.size) {
        throw new Error("Empty recording.");
      }

      const id = crypto.randomUUID();

      const audioRef = ref(
        storage,
        `voice-notes/${currentUser.uid}/${id}.webm`
      );

      await uploadBytes(audioRef, blob, {
        contentType: blob.type
      });

      const url = await getDownloadURL(audioRef);

      await sendMessage({
        type: "voice",
        mediaUrl: url,
        storagePath: audioRef.fullPath
      });

    } catch (error) {
      console.error("Voice note:", error);
      alert("Voice note could not be sent.");
    } finally {
      recordingChunks = [];
      stopRecordingTracks();
      sendVoiceNoteButton.disabled = false;
    }
  };

  mediaRecorder.stop();
});


// ============================================================
// NEW CONVERSATION
// ============================================================

newMessageButton.addEventListener("click", () => {
  newMessagePanel.classList.toggle("hidden");

  if (!newMessagePanel.classList.contains("hidden")) {
    peopleSearch.focus();
  }
});

let peopleSearchTimeout;

peopleSearch.addEventListener("input", () => {
  clearTimeout(peopleSearchTimeout);

  peopleSearchTimeout = setTimeout(() => {
    searchPeople(peopleSearch.value.trim());
  }, 350);
});


async function searchPeople(searchText) {
  peopleResults.innerHTML = "";

  if (searchText.length < 2) return;

  try {
    const snapshot = await getDocs(
      query(collection(db, "users"), limit(60))
    );

    const search = searchText.toLowerCase();

    const matches = snapshot.docs
      .filter(item => item.id !== currentUser.uid)
      .map(item => ({
        uid: item.id,
        ...item.data()
      }))
      .filter(user => {
        return (
          getDisplayName(user).toLowerCase().includes(search) ||
          (user.username || "").toLowerCase().includes(search)
        );
      })
      .slice(0, 10);

    if (!matches.length) {
      peopleResults.innerHTML = `
        <p style="color:#999;padding:12px 0">
          No users found.
        </p>
      `;
      return;
    }

    matches.forEach(user => {
      const button = document.createElement("button");
      button.className = "person-result";

      button.innerHTML = `
        <img src="${escapeHTML(getAvatar(user))}" alt="">
        <span>
          <strong>${escapeHTML(getDisplayName(user))}</strong>
          <small>${escapeHTML(getUsername(user))}</small>
        </span>
      `;

      button.addEventListener("click", () => {
        startConversation(user);
      });

      peopleResults.appendChild(button);
    });

  } catch (error) {
    console.error("People search:", error);
    peopleResults.textContent = "Unable to search users.";
  }
}


async function startConversation(user) {
  const id = getConversationId(currentUser.uid, user.uid);
  const conversationRef = doc(db, "conversations", id);

  try {
    await setDoc(conversationRef, {
      participants: [currentUser.uid, user.uid],

      participantNames: {
        [currentUser.uid]: getDisplayName(currentUserData),
        [user.uid]: getDisplayName(user)
      },

      participantUsernames: {
        [currentUser.uid]: currentUserData.username || "",
        [user.uid]: user.username || ""
      },

      participantPhotos: {
        [currentUser.uid]: getAvatar(currentUserData),
        [user.uid]: getAvatar(user)
      }

    }, { merge: true });

    const snapshot = await getDoc(conversationRef);

    newMessagePanel.classList.add("hidden");
    peopleSearch.value = "";
    peopleResults.innerHTML = "";

    await openConversation({
      id,
      ...snapshot.data()
    }, user.uid);

  } catch (error) {
    console.error("Create conversation:", error);
    alert("Unable to start conversation.");
  }
}


// ============================================================
// SEARCH CONVERSATIONS
// ============================================================

conversationSearch.addEventListener("input", () => {
  const search = conversationSearch.value.toLowerCase().trim();

  const filtered = conversationsCache.filter(conversation => {
    const uid = getOtherParticipant(conversation);

    const name = conversation.participantNames?.[uid] || "";
    const username = conversation.participantUsernames?.[uid] || "";

    return name.toLowerCase().includes(search) ||
      username.toLowerCase().includes(search);
  });

  renderConversations(filtered);
});

backToInbox.addEventListener("click", showInbox);


// ============================================================
// GET AUTHENTICATED CLOUDFLARE TURN CREDENTIALS
// ============================================================

async function getTurnIceServers() {
  if (!currentUser) {
    throw new Error("You must be signed in to make a call.");
  }

  const token = await getIdToken(currentUser, true);

  const response = await fetch(TURN_AUTH_URL, {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + token,
      "Content-Type": "application/json"
    },
    body: "{}",
    cache: "no-store"
  });

  let data;

  try {
    data = await response.json();
  } catch {
    throw new Error("TURN service returned an invalid response.");
  }

  if (!response.ok || !Array.isArray(data.iceServers) ||
      data.iceServers.length === 0) {
    console.error("TURN service response:", {
      status: response.status,
      error: data.error || "Unknown TURN error",
      cloudflareStatus: data.cloudflareStatus
    });

    throw new Error(
      data.error || "Could not obtain TURN connection credentials."
    );
  }

  return data.iceServers;
}


// ============================================================
// WEBRTC CONFIGURATION
// ============================================================

function createRtcConfiguration(iceServers) {
  return {
    iceServers,
    iceCandidatePoolSize: 10
  };
}


// ============================================================
// PEER CONNECTION
// ============================================================

function createPeerConnection(iceServers) {
  peerConnection = new RTCPeerConnection(
    createRtcConfiguration(iceServers)
  );

  peerConnection.ontrack = event => {
    const stream = event.streams[0];

    if (!stream) return;

    if (activeCallType === "video") {
      remoteVideo.srcObject = stream;
      remoteVideoWrap.classList.remove("hidden");
      audioCallInfo.classList.add("hidden");
      remoteVideo.play().catch(() => {});
    } else {
      remoteAudio.srcObject = stream;
      remoteAudio.play().catch(() => {});
    }

    callStatus.textContent = "Connected";
  };

  peerConnection.onconnectionstatechange = () => {
    if (!peerConnection) return;

    const state = peerConnection.connectionState;

    if (state === "connected") {
      callStatus.textContent = "Connected";
    } else if (state === "connecting") {
      callStatus.textContent = "Connecting...";
    } else if (state === "disconnected") {
      callStatus.textContent = "Connection interrupted";
    } else if (state === "failed") {
      callStatus.textContent = "Connection failed";
    } else if (state === "closed") {
      callStatus.textContent = "Call ended";
    }
  };

  peerConnection.oniceconnectionstatechange = () => {
    if (!peerConnection) return;

    const state = peerConnection.iceConnectionState;

    if (state === "checking") {
      callStatus.textContent = "Finding a secure connection...";
    } else if (state === "connected" || state === "completed") {
      callStatus.textContent = "Connected";
    } else if (state === "failed") {
      callStatus.textContent = "Connection failed";
    }
  };

  return peerConnection;
}


function addLocalTracks() {
  if (!localStream || !peerConnection) return;

  localStream.getTracks().forEach(track => {
    peerConnection.addTrack(track, localStream);
  });
}


// ============================================================
// ICE CANDIDATE HANDLING
// Queue candidates until remote description is ready.
// ============================================================

async function addRemoteCandidate(candidateData) {
  if (!peerConnection || !candidateData) return;

  if (!remoteDescriptionReady) {
    pendingRemoteCandidates.push(candidateData);
    return;
  }

  try {
    await peerConnection.addIceCandidate(
      new RTCIceCandidate(candidateData)
    );
  } catch (error) {
    console.error("Remote ICE candidate:", error);
  }
}


async function flushPendingCandidates() {
  if (!peerConnection || !remoteDescriptionReady) return;

  const queued = [...pendingRemoteCandidates];
  pendingRemoteCandidates = [];

  for (const candidate of queued) {
    await addRemoteCandidate(candidate);
  }
}


function listenForCandidates(callId, collectionName) {
  const q = collection(
    db,
    "calls",
    callId,
    collectionName
  );

  return onSnapshot(q, snapshot => {
    snapshot.docChanges().forEach(change => {
      if (change.type !== "added") return;

      if (processedCandidateIds.has(change.doc.id)) return;

      processedCandidateIds.add(change.doc.id);

      addRemoteCandidate(change.doc.data());
    });
  }, error => {
    console.error("Candidate listener:", error);
  });
}


function setupLocalCandidates(callId, collectionName) {
  peerConnection.onicecandidate = async event => {
    if (!event.candidate) return;

    try {
      await addDoc(
        collection(
          db,
          "calls",
          callId,
          collectionName
        ),
        event.candidate.toJSON()
      );
    } catch (error) {
      console.error("Save ICE candidate:", error);
    }
  };
}


// ============================================================
// CALL UI
// ============================================================

function prepareCallScreen(contact, type) {
  activeCallerName.textContent = contact.name;
  activeCallerAvatar.src = contact.avatar;

  callStatus.textContent = "Connecting...";

  audioCallInfo.classList.remove("hidden");
  remoteVideoWrap.classList.add("hidden");

  remoteVideo.srcObject = null;
  localVideo.srcObject = null;

  if (type === "video") {
    localVideo.classList.remove("hidden");
    switchCameraButton.classList.remove("hidden");
  } else {
    localVideo.classList.add("hidden");
    switchCameraButton.classList.add("hidden");
  }

  incomingCallScreen.classList.add("hidden");
  activeCallScreen.classList.remove("hidden");
}


function showLocalVideo() {
  if (activeCallType !== "video" || !localStream) return;

  localVideo.srcObject = localStream;
  localVideo.play().catch(() => {});
}


// ============================================================
// START AUDIO OR VIDEO CALL
// ============================================================

audioCallButton.addEventListener("click", () => startCall("audio"));
videoCallButton.addEventListener("click", () => startCall("video"));


async function startCall(type) {
  if (!activeContact || !activeConversationId) {
    alert("Open a conversation before calling.");
    return;
  }

  if (activeCallId || isStartingCall) {
    alert("A call is already active.");
    return;
  }

  isStartingCall = true;
  setCallButtonsDisabled(true);

  let callDocumentCreated = false;

  try {
    activeCallType = type;

    callStatus.textContent = "Preparing secure connection...";

    // Get fresh, authenticated Cloudflare TURN credentials.
    const iceServers = await getTurnIceServers();

    localStream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: type === "video"
        ? { facingMode: "user" }
        : false
    });

    prepareCallScreen(activeContact, type);
    showLocalVideo();

    createPeerConnection(iceServers);
    addLocalTracks();

    // Create the offer before starting ICE gathering.
    const offer = await peerConnection.createOffer();

    const callRef = doc(collection(db, "calls"));
    activeCallId = callRef.id;

    // Create the call document before candidates are written.
    await setDoc(callRef, {
      callerId: currentUser.uid,
      callerName: getDisplayName(currentUserData),
      callerAvatar: getAvatar(currentUserData),

      calleeId: activeContact.uid,
      calleeName: activeContact.name,
      calleeAvatar: activeContact.avatar,

      conversationId: activeConversationId,
      type,
      status: "ringing",

      offer: {
        type: offer.type,
        sdp: offer.sdp
      },

      createdAt: serverTimestamp()
    });

    callDocumentCreated = true;

    setupLocalCandidates(activeCallId, "callerCandidates");

    unsubscribeRemoteCandidates = listenForCandidates(
      activeCallId,
      "calleeCandidates"
    );

    await peerConnection.setLocalDescription(offer);

    listenToActiveCall();

    callStatus.textContent = "Ringing...";

  } catch (error) {
    console.error("Start call:", error);

    alert(
      error.message ||
      "Could not start the call. Check camera and microphone permissions."
    );

    if (callDocumentCreated && activeCallId) {
      await endCall(true);
    } else {
      cleanupCall();
    }

  } finally {
    isStartingCall = false;
    setCallButtonsDisabled(false);
  }
}


// ============================================================
// INCOMING CALLS
// ============================================================

function listenForIncomingCalls() {
  if (unsubscribeIncomingCalls) {
    unsubscribeIncomingCalls();
  }

  // Filter status locally to avoid requiring a composite index.
  const q = query(
    collection(db, "calls"),
    where("calleeId", "==", currentUser.uid),
    limit(30)
  );

  unsubscribeIncomingCalls = onSnapshot(q, snapshot => {
    if (activeCallId) return;

    const ringingCall = snapshot.docs.find(item =>
      item.data().status === "ringing"
    );

    if (!ringingCall) {
      incomingCallScreen.classList.add("hidden");
      incomingCallData = null;
      return;
    }

    incomingCallData = {
      id: ringingCall.id,
      ...ringingCall.data()
    };

    incomingCallerName.textContent =
      incomingCallData.callerName || "IQRANIX User";

    incomingCallerAvatar.src =
      incomingCallData.callerAvatar || getAvatar();

    incomingCallType.textContent =
      incomingCallData.type === "video"
        ? "Incoming video call"
        : "Incoming audio call";

    incomingCallScreen.classList.remove("hidden");

  }, error => {
    console.error("Incoming calls:", error);
  });
}


// ============================================================
// ACCEPT CALL
// ============================================================

acceptCallButton.addEventListener("click", acceptIncomingCall);

async function acceptIncomingCall() {
  if (!incomingCallData || activeCallId) return;

  const call = incomingCallData;

  acceptCallButton.disabled = true;
  declineCallButton.disabled = true;

  try {
    activeCallId = call.id;
    activeCallType = call.type;

    const callerSnap = await getDoc(
      doc(db, "users", call.callerId)
    );

    const caller = callerSnap.exists()
      ? callerSnap.data()
      : {};

    activeContact = {
      uid: call.callerId,
      name: call.callerName || getDisplayName(caller),
      avatar: call.callerAvatar || getAvatar(caller),
      username: getUsername(caller)
    };

    activeConversationId = call.conversationId;

    const iceServers = await getTurnIceServers();

    localStream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: activeCallType === "video"
        ? { facingMode: "user" }
        : false
    });

    prepareCallScreen(activeContact, activeCallType);
    showLocalVideo();

    createPeerConnection(iceServers);
    addLocalTracks();

    // Apply caller offer before processing caller candidates.
    await peerConnection.setRemoteDescription(
      new RTCSessionDescription(call.offer)
    );

    remoteDescriptionReady = true;
    await flushPendingCandidates();

    setupLocalCandidates(activeCallId, "calleeCandidates");

    unsubscribeRemoteCandidates = listenForCandidates(
      activeCallId,
      "callerCandidates"
    );

    const answer = await peerConnection.createAnswer();

    await peerConnection.setLocalDescription(answer);

    await updateDoc(doc(db, "calls", activeCallId), {
      answer: {
        type: answer.type,
        sdp: answer.sdp
      },
      status: "answered",
      answeredAt: serverTimestamp()
    });

    incomingCallData = null;

    listenToActiveCall();

    callStatus.textContent = "Connecting...";

  } catch (error) {
    console.error("Accept call:", error);

    alert(
      error.message ||
      "Unable to answer call. Check microphone and camera permissions."
    );

    await endCall(true);

  } finally {
    acceptCallButton.disabled = false;
    declineCallButton.disabled = false;
  }
}


// ============================================================
// WATCH ACTIVE CALL DOCUMENT
// ============================================================

function listenToActiveCall() {
  if (unsubscribeCallDocument) {
    unsubscribeCallDocument();
    unsubscribeCallDocument = null;
  }

  if (!activeCallId) return;

  const callId = activeCallId;

  unsubscribeCallDocument = onSnapshot(
    doc(db, "calls", callId),
    async snapshot => {
      if (!snapshot.exists()) return;

      const data = snapshot.data();

      if (
        data.status === "answered" &&
        data.answer &&
        peerConnection &&
        !peerConnection.currentRemoteDescription &&
        data.callerId === currentUser.uid
      ) {
        try {
          await peerConnection.setRemoteDescription(
            new RTCSessionDescription(data.answer)
          );

          remoteDescriptionReady = true;
          await flushPendingCandidates();

          callStatus.textContent = "Connecting...";

        } catch (error) {
          console.error("Apply call answer:", error);
          callStatus.textContent = "Could not establish connection";
        }
      }

      if (data.status === "ended" || data.status === "rejected") {
        cleanupCall();
      }
    },
    error => {
      console.error("Active call listener:", error);
    }
  );
}


// ============================================================
// DECLINE CALL
// ============================================================

declineCallButton.addEventListener("click", async () => {
  if (!incomingCallData) return;

  const callId = incomingCallData.id;

  try {
    await updateDoc(doc(db, "calls", callId), {
      status: "rejected",
      endedAt: serverTimestamp()
    });
  } catch (error) {
    console.error("Decline call:", error);
  }

  incomingCallScreen.classList.add("hidden");
  incomingCallData = null;
});


// ============================================================
// END CALL
// ============================================================

endCallButton.addEventListener("click", () => endCall(true));

async function endCall(updateServer = true) {
  const callId = activeCallId;

  if (updateServer && callId) {
    try {
      await updateDoc(doc(db, "calls", callId), {
        status: "ended",
        endedAt: serverTimestamp()
      });
    } catch (error) {
      console.error("End call:", error);
    }
  }

  cleanupCall();
}


function cleanupCall() {
  if (isCleaningCall) return;

  isCleaningCall = true;

  if (unsubscribeCallDocument) {
    unsubscribeCallDocument();
    unsubscribeCallDocument = null;
  }

  if (unsubscribeRemoteCandidates) {
    unsubscribeRemoteCandidates();
    unsubscribeRemoteCandidates = null;
  }

  if (peerConnection) {
    peerConnection.ontrack = null;
    peerConnection.onicecandidate = null;
    peerConnection.close();
    peerConnection = null;
  }

  if (localStream) {
    localStream.getTracks().forEach(track => track.stop());
    localStream = null;
  }

  remoteAudio.pause();
  remoteAudio.srcObject = null;
  remoteVideo.srcObject = null;
  localVideo.srcObject = null;

  activeCallId = null;
  activeCallType = null;
  incomingCallData = null;

  pendingRemoteCandidates = [];
  processedCandidateIds.clear();
  remoteDescriptionReady = false;

  isMuted = false;
  isSpeakerEnabled = true;

  muteCallButton.textContent = "Mute";
  speakerCallButton.textContent = "Speaker";

  activeCallScreen.classList.add("hidden");
  incomingCallScreen.classList.add("hidden");

  remoteVideoWrap.classList.add("hidden");
  localVideo.classList.add("hidden");
  switchCameraButton.classList.add("hidden");

  audioCallInfo.classList.remove("hidden");

  setCallButtonsDisabled(false);

  isCleaningCall = false;
}


// ============================================================
// MUTE MICROPHONE
// ============================================================

muteCallButton.addEventListener("click", () => {
  if (!localStream) return;

  isMuted = !isMuted;

  localStream.getAudioTracks().forEach(track => {
    track.enabled = !isMuted;
  });

  muteCallButton.textContent = isMuted ? "Unmute" : "Mute";
});


// ============================================================
// SPEAKER CONTROL
// ============================================================

speakerCallButton.addEventListener("click", () => {
  isSpeakerEnabled = !isSpeakerEnabled;

  remoteAudio.muted = !isSpeakerEnabled;
  remoteVideo.muted = !isSpeakerEnabled;

  speakerCallButton.textContent =
    isSpeakerEnabled ? "Speaker" : "Speaker off";
});


// ============================================================
// SWITCH CAMERA
// ============================================================

switchCameraButton.addEventListener("click", async () => {
  if (!localStream || !peerConnection) return;

  try {
    const oldTrack = localStream.getVideoTracks()[0];

    if (!oldTrack) return;

    const facing = oldTrack.getSettings().facingMode || "user";

    const nextFacing = facing === "user"
      ? "environment"
      : "user";

    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: nextFacing } },
      audio: false
    });

    const newTrack = stream.getVideoTracks()[0];

    const sender = peerConnection.getSenders().find(item =>
      item.track?.kind === "video"
    );

    if (sender) {
      await sender.replaceTrack(newTrack);
    }

    oldTrack.stop();

    localStream.removeTrack(oldTrack);
    localStream.addTrack(newTrack);

    localVideo.srcObject = localStream;

  } catch (error) {
    console.error("Switch camera:", error);
    alert("Could not switch camera.");
  }
});


// ============================================================
// CLEANUP WHEN LEAVING
// ============================================================

window.addEventListener("beforeunload", () => {
  if (unsubscribeConversations) unsubscribeConversations();
  if (unsubscribeMessages) unsubscribeMessages();
  if (unsubscribeIncomingCalls) unsubscribeIncomingCalls();
  if (unsubscribeCallDocument) unsubscribeCallDocument();
  if (unsubscribeRemoteCandidates) unsubscribeRemoteCandidates();

  if (peerConnection) peerConnection.close();

  if (localStream) {
    localStream.getTracks().forEach(track => track.stop());
  }

  if (recordingStream) {
    recordingStream.getTracks().forEach(track => track.stop());
  }

  clearInterval(recordingInterval);
});
