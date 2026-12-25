const PROJECT_ID = "iqranix";
const WORKER_VERSION = "2026-12-24-phase1-group-push-v1";
const ALLOWED_ORIGINS = new Set([
"https://iqranixapp-cyber.github.io",
"https://localhost"
]);
const MAX_CALL_PARTICIPANTS = 10;
/* =========================================================
INCOMING CALL NOTIFICATIONS
IMPORTANT: Call invitations are DATA-ONLY FCM messages.
The native Android service creates the notification and
its Answer / Decline actions.
========================================================= */
async function handleCallNotification(
requestData,
callerUid,
accessToken,
origin
) {
const { callId } = requestData || {};
if (
typeof callId !== "string" ||
!/^[a-zA-Z0-9_-]{1,200}$/.test(callId)
) {
return respond({
success: false,
error: "Invalid call ID."
}, 400, origin);
}
const call = await firestoreGet(
PROJECT_ID,
accessToken,
`groupCalls/${encodeURIComponent(callId)}`
);
if (!call) {
return respond({
success: false,
error: "Call not found."
}, 404, origin);
}
const callData = fieldsToObject(call.fields);
const participantIds = callData.participantIds || [];
if (
callData.hostId !== callerUid ||
!participantIds.includes(callerUid)
) {
return respond({
success: false,
error: "Only the call host can send invitations."
}, 403, origin);
}
if (!["waiting", "active"].includes(callData.status)) {
return respond({
success: false,
error: "This call is no longer available."
}, 409, origin);
}
if (
!["audio", "video"].includes(callData.type) ||
callData.roomName !== `iqranix_${callId}` ||
!Number.isInteger(callData.maxParticipants) ||
callData.maxParticipants < 2 ||
callData.maxParticipants > MAX_CALL_PARTICIPANTS ||
!Array.isArray(participantIds) ||
participantIds.length < 2 ||
participantIds.length > MAX_CALL_PARTICIPANTS
) {
return respond({
success: false,
error: "Call information is invalid."
}, 400, origin);
}
const hostParticipant = await firestoreGet(
PROJECT_ID,
accessToken,
`groupCalls/${encodeURIComponent(callId)}/participants/${encodeURIComponent(callerUid)}`
);
if (!hostParticipant) {
return respond({
success: false,
error: "Call host participant record not found."
}, 403, origin);
}
const hostData = fieldsToObject(hostParticipant.fields);
if (
hostData.uid !== callerUid ||
hostData.status !== "joined"
) {
return respond({
success: false,
error: "Call host is not an active participant."
}, 403, origin);
}
const conversationData = callData.conversationId
? await firestoreGet(
PROJECT_ID,
accessToken,
`conversations/${encodeURIComponent(callData.conversationId)}`
)
: null;
const conversation = conversationData
? fieldsToObject(conversationData.fields)
: {};
const participantNames = conversation.participantNames || {};
const callerName =
callData.callerName ||
participantNames[callerUid] ||
"IQRANIX member";
const recipientIds = [
...new Set(
participantIds.filter(uid =>
typeof uid === "string" &&
uid !== callerUid
)
)
];
let sent = 0;
let failed = 0;
let skipped = 0;
let stale = 0;
for (const recipientId of recipientIds) {
const participant = await firestoreGet(
PROJECT_ID,
accessToken,
`groupCalls/${encodeURIComponent(callId)}/participants/${encodeURIComponent(recipientId)}`
);
if (!participant) {
skipped++;
continue;
}
const participantData = fieldsToObject(participant.fields);
if (
participantData.uid !== recipientId ||
participantData.status !== "invited"
) {
skipped++;
continue;
}
const devices = await getDeviceTokens(
PROJECT_ID,
accessToken,
recipientId
);
if (!devices.length) {
skipped++;
continue;
}
const callTitle = "Incoming IQRANIX call";
const callBody = callData.type === "video"
? `${callerName} is inviting you to a video call`
: `${callerName} is inviting you to an audio call`;
const callPayload = {
type: "incoming_call",
callId: String(callId),
callerId: String(callerUid),
callerName: String(callerName).slice(0, 80),
callType: String(callData.type),
conversationId: String(callData.conversationId || ""),
title: callTitle,
body: callBody
};
const delivery = await sendToDevices(
PROJECT_ID,
accessToken,
devices,
callTitle,
callBody,
callPayload,
"iqranix_calls_v2"
);
sent += delivery.sent;
failed += delivery.failed;
stale += delivery.stale;
}
return respond({
success: true,
callId,
sent,
failed,
stale,
skipped
}, 200, origin);
}
/* =========================================================
MAIN WORKER
========================================================= */
export default {
async fetch(request, env) {
const origin = request.headers.get("Origin") || "";
if (origin && !ALLOWED_ORIGINS.has(origin)) {
return respond({
success: false,
error: "Forbidden origin."
}, 403, "");
}
if (request.method === "OPTIONS") {
return new Response(null, {
status: 204,
headers: getCorsHeaders(origin)
});
}
if (request.method === "GET") {
return respond({
success: true,
service: "IQRANIX FCM Notifications",
version: WORKER_VERSION,
projectId: PROJECT_ID,
features: ["direct_messages", "group_messages", "incoming_calls"]
}, 200, origin);
}
if (request.method !== "POST") {
return respond({
success: false,
error: "Method not allowed."
}, 405, origin);
}
try {
if (
!env.FIREBASE_SERVICE_ACCOUNT ||
!env.FIREBASE_API_KEY
) {
throw new Error(
"Required Worker secrets are missing."
);
}
const authorization =
request.headers.get("Authorization") || "";
const idToken = authorization.replace(
/^Bearer\s+/i,
""
).trim();
if (!idToken) {
return respond({
success: false,
error: "Firebase authentication required."
}, 401, origin);
}
const callerUid = await verifyFirebaseUser(
idToken,
env.FIREBASE_API_KEY
);
let requestData;
try {
requestData = await request.json();
} catch {
return respond({
success: false,
error: "Invalid JSON request."
}, 400, origin);
}
const account = JSON.parse(
env.FIREBASE_SERVICE_ACCOUNT
);
if (account.project_id !== PROJECT_ID) {
throw new Error(
"Firebase project does not match."
);
}
const accessToken = await getAccessToken(account);
if (
requestData?.type === "call" ||
typeof requestData?.callId === "string"
) {
return await handleCallNotification(
requestData,
callerUid,
accessToken,
origin
);
}
if (requestData?.type === "group_message") {
return await handleGroupMessageNotification(
requestData,
callerUid,
accessToken,
origin
);
}
return await handleMessageNotification(
requestData,
callerUid,
accessToken,
origin
);
} catch (error) {
console.error(
"[IQRANIX FCM]",
error?.message || "Unknown notification error."
);
return respond({
success: false,
error: "Notification processing failed."
}, 500, origin);
}
}
};
function getCorsHeaders(origin) {
const headers = {
"Access-Control-Allow-Methods": "POST, OPTIONS",
"Access-Control-Allow-Headers": "Authorization, Content-Type",
"Access-Control-Max-Age": "86400",
"Vary": "Origin"
};
if (origin && ALLOWED_ORIGINS.has(origin)) {
headers["Access-Control-Allow-Origin"] = origin;
}
return headers;
}
function respond(data, status = 200, origin = "") {
return new Response(JSON.stringify(data), {
status,
headers: {
...getCorsHeaders(origin),
"Content-Type": "application/json",
"Cache-Control": "no-store"
}
});
}
function base64url(data) {
const bytes = new Uint8Array(data);
let binary = "";
for (const byte of bytes) {
binary += String.fromCharCode(byte);
}
return btoa(binary)
.replace(/\+/g, "-")
.replace(/\//g, "_")
.replace(/=+$/, "");
}
function pemToBytes(pem) {
const clean = pem
.replace(/-----BEGIN PRIVATE KEY-----/, "")
.replace(/-----END PRIVATE KEY-----/, "")
.replace(/\s/g, "");
const binary = atob(clean);
return Uint8Array.from(
binary,
character => character.charCodeAt(0)
);
}
async function getAccessToken(account) {
const now = Math.floor(Date.now() / 1000);
const header = base64url(
new TextEncoder().encode(JSON.stringify({
alg: "RS256",
typ: "JWT"
}))
);
const claims = base64url(
new TextEncoder().encode(JSON.stringify({
iss: account.client_email,
scope:
"https://www.googleapis.com/auth/firebase.messaging " +
"https://www.googleapis.com/auth/datastore",
aud: "https://oauth2.googleapis.com/token",
iat: now,
exp: now + 3600
}))
);
const unsignedToken = `${header}.${claims}`;
const signingKey = await crypto.subtle.importKey(
"pkcs8",
pemToBytes(account.private_key),
{
name: "RSASSA-PKCS1-v1_5",
hash: "SHA-256"
},
false,
["sign"]
);
const signature = await crypto.subtle.sign(
"RSASSA-PKCS1-v1_5",
signingKey,
new TextEncoder().encode(unsignedToken)
);
const assertion =
`${unsignedToken}.${base64url(signature)}`;
const tokenResponse = await fetch(
"https://oauth2.googleapis.com/token",
{
method: "POST",
headers: {
"Content-Type": "application/x-www-form-urlencoded"
},
body: new URLSearchParams({
grant_type:
"urn:ietf:params:oauth:grant-type:jwt-bearer",
assertion
})
}
);
const result = await tokenResponse.json();
if (!tokenResponse.ok || !result.access_token) {
throw new Error("Firebase service authentication failed.");
}
return result.access_token;
}
async function verifyFirebaseUser(idToken, apiKey) {
const result = await fetch(
`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
{
method: "POST",
headers: {
"Content-Type": "application/json"
},
body: JSON.stringify({ idToken })
}
);
const data = await result.json();
if (!result.ok || !data.users?.[0]?.localId) {
throw new Error("Invalid Firebase user authentication.");
}
return data.users[0].localId;
}
async function firestoreGet(projectId, accessToken, path) {
const url =
`https://firestore.googleapis.com/v1/projects/${projectId}` +
`/databases/(default)/documents/${path}`;
const result = await fetch(url, {
headers: {
Authorization: `Bearer ${accessToken}`
}
});
if (result.status === 404) {
return null;
}
const data = await result.json();
if (!result.ok) {
throw new Error("Firestore document lookup failed.");
}
return data;
}
function firestoreValue(value) {
if (!value) return null;
if ("stringValue" in value) return value.stringValue;
if ("booleanValue" in value) return value.booleanValue;
if ("integerValue" in value) return Number(value.integerValue);
if ("doubleValue" in value) return Number(value.doubleValue);
if ("timestampValue" in value) return value.timestampValue;
if ("arrayValue" in value) {
return (value.arrayValue.values || []).map(firestoreValue);
}
if ("mapValue" in value) {
const output = {};
for (const [key, item] of Object.entries(
value.mapValue.fields || {}
)) {
output[key] = firestoreValue(item);
}
return output;
}
return null;
}
function fieldsToObject(fields = {}) {
const output = {};
for (const [key, value] of Object.entries(fields)) {
output[key] = firestoreValue(value);
}
return output;
}
async function getDeviceTokens(projectId, accessToken, uid) {
const baseUrl =
`https://firestore.googleapis.com/v1/projects/${projectId}` +
`/databases/(default)/documents/users/${encodeURIComponent(uid)}/fcmTokens`;
const devices = [];
let pageToken = "";
let pages = 0;
do {
const url = new URL(baseUrl);
url.searchParams.set("pageSize", "1000");
if (pageToken) url.searchParams.set("pageToken", pageToken);
const result = await fetch(url.toString(), {
headers: { Authorization: `Bearer ${accessToken}` }
});
if (!result.ok) {
throw new Error("Unable to retrieve recipient devices.");
}
const data = await result.json();
for (const document of data.documents || []) {
const device = fieldsToObject(document.fields);
if (
device.active === true &&
device.platform === "android" &&
device.app === "iqranix" &&
typeof device.token === "string" &&
device.token.length > 0
) {
devices.push({
...device,
documentName: typeof document.name === "string" ? document.name : ""
});
}
}
pageToken = data.nextPageToken || "";
pages++;
} while (pageToken && pages < 10);
return devices;
}
async function deleteStaleDeviceToken(projectId, accessToken, device) {
const name = device?.documentName;
const expectedPrefix =
`projects/${projectId}/databases/(default)/documents/users/`;
if (typeof name !== "string" || !name.startsWith(expectedPrefix) || !name.includes("/fcmTokens/")) {
return false;
}
const response = await fetch(
`https://firestore.googleapis.com/v1/${name}`,
{
method: "DELETE",
headers: { Authorization: `Bearer ${accessToken}` }
}
);
return response.ok || response.status === 404;
}
function isUnregisteredTokenError(data) {
const details = data?.error?.details;
return Array.isArray(details) && details.some(item =>
item?.['@type'] === "type.googleapis.com/google.firebase.fcm.v1.FcmError" &&
item?.errorCode === "UNREGISTERED"
);
}
async function sendToDevices(projectId, accessToken, devices, title, body, payload, channelId) {
let sent = 0;
let failed = 0;
let stale = 0;
const results = await Promise.allSettled(devices.map(async device => {
const response = await sendFCM(
projectId,
accessToken,
device.token,
title,
body,
payload,
channelId
);
if (response.ok) {
sent++;
return;
}
failed++;
let errorData = null;
try { errorData = await response.json(); } catch {}
if (isUnregisteredTokenError(errorData)) {
try {
if (await deleteStaleDeviceToken(projectId, accessToken, device)) stale++;
} catch (error) {
console.warn("[IQRANIX FCM] Could not remove an expired device token.");
}
}
}));
for (const result of results) {
if (result.status === "rejected") failed++;
}
return { sent, failed, stale };
}
function messagePreview(message) {
switch (message.type) {
case "image":
return "Sent you a photo";
case "video":
return "Sent you a video";
case "voice":
return "Sent you a voice message";
case "audio":
return "Sent you an audio file";
case "document":
return "Sent you a document";
default:
return String(
message.text || "Sent you a message"
).slice(0, 180);
}
}
/* =========================================================
FCM SENDER
- incoming_call: DATA-ONLY, so native Android can build
Answer / Decline actions and play the IQRANIX call tone.
- message: DATA-ONLY, so the native Android service can add
an inline Reply action and route the response to the right chat.
========================================================= */
async function sendFCM(
projectId,
accessToken,
token,
title,
body,
data,
channelId = "iqranix_messages_v2"
) {
const fcmMessage = {
token,
data: Object.fromEntries(
Object.entries({
...(data || {}),
title: String(title || "IQRANIX"),
body: String(body || "You have a new message.")
}).map(([key, value]) => [
key,
String(value ?? "")
])
),
android: {
priority: "high"
}
};

// All recipient tokens in this worker are verified Android devices.
// Send data-only payloads so IqranixCallMessagingService can build the
// notification with inline Reply and call Answer/Decline actions.
return fetch(
`https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`,
{
method: "POST",
headers: {
Authorization: `Bearer ${accessToken}`,
"Content-Type": "application/json"
},
body: JSON.stringify({
message: fcmMessage
})
}
);
}
/* =========================================================
MESSAGE NOTIFICATIONS
========================================================= */
async function handleMessageNotification(
requestData,
callerUid,
accessToken,
origin
) {
const { conversationId, messageId } = requestData || {};
if (
typeof conversationId !== "string" ||
typeof messageId !== "string" ||
!/^[a-zA-Z0-9_-]{1,200}$/.test(conversationId) ||
!/^[a-zA-Z0-9_-]{1,200}$/.test(messageId)
) {
return respond({
success: false,
error: "Invalid conversation or message ID."
}, 400, origin);
}
const conversation = await firestoreGet(
PROJECT_ID,
accessToken,
`conversations/${encodeURIComponent(conversationId)}`
);
if (!conversation) {
return respond({
success: false,
error: "Conversation not found."
}, 404, origin);
}
const conversationData = fieldsToObject(
conversation.fields
);
const participants = conversationData.participants || [];
if (!participants.includes(callerUid)) {
return respond({
success: false,
error: "Not a conversation participant."
}, 403, origin);
}
const message = await firestoreGet(
PROJECT_ID,
accessToken,
`conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}`
);
if (!message) {
return respond({
success: false,
error: "Message not found."
}, 404, origin);
}
const messageData = fieldsToObject(message.fields);
const receiverId = messageData.receiverId;
if (
messageData.senderId !== callerUid ||
typeof receiverId !== "string" ||
receiverId === callerUid ||
!participants.includes(receiverId) ||
messageData.conversationId !== conversationId ||
messageData.recalled === true
) {
return respond({
success: false,
error: "Message validation failed."
}, 403, origin);
}
if (
(conversationData.mutedBy || []).includes(receiverId)
) {
return respond({
success: true,
sent: 0,
skipped: "Conversation muted."
}, 200, origin);
}
const participantNames =
conversationData.participantNames || {};
const senderName =
participantNames[callerUid] || "IQRANIX member";
const devices = await getDeviceTokens(
PROJECT_ID,
accessToken,
receiverId
);
if (!devices.length) {
return respond({
success: true,
sent: 0,
reason: "No registered Android devices."
}, 200, origin);
}
const body = messagePreview(messageData);
const delivery = await sendToDevices(
PROJECT_ID,
accessToken,
devices,
senderName,
body,
{
type: "message",
conversationId,
messageId,
senderId: callerUid,
senderName,
messageText: body,
preview: body
},
"iqranix_messages_v2"
);
return respond({
success: true,
...delivery
}, 200, origin);
}
/* =========================================================
GROUP MESSAGE NOTIFICATIONS
The worker verifies group membership and the saved message before
sending to every active Android member device except the sender.
========================================================= */
async function handleGroupMessageNotification(requestData, callerUid, accessToken, origin) {
const { groupId, messageId } = requestData || {};
if (
typeof groupId !== "string" ||
typeof messageId !== "string" ||
!/^[a-zA-Z0-9_-]{1,200}$/.test(groupId) ||
!/^[a-zA-Z0-9_-]{1,200}$/.test(messageId)
) {
return respond({ success: false, error: "Invalid group or message ID." }, 400, origin);
}
const group = await firestoreGet(
PROJECT_ID,
accessToken,
`groups/${encodeURIComponent(groupId)}`
);
if (!group) {
return respond({ success: false, error: "Group not found." }, 404, origin);
}
const groupData = fieldsToObject(group.fields);
const memberIds = Array.isArray(groupData.memberIds) ? groupData.memberIds : [];
if (!memberIds.includes(callerUid)) {
return respond({ success: false, error: "Not a group member." }, 403, origin);
}
const message = await firestoreGet(
PROJECT_ID,
accessToken,
`groups/${encodeURIComponent(groupId)}/messages/${encodeURIComponent(messageId)}`
);
if (!message) {
return respond({ success: false, error: "Group message not found." }, 404, origin);
}
const messageData = fieldsToObject(message.fields);
if (
messageData.senderId !== callerUid ||
messageData.recalled === true ||
messageData.type === "system" ||
!["text", "image", "video", "voice", "audio", "document"].includes(messageData.type)
) {
return respond({ success: false, error: "Group message validation failed." }, 403, origin);
}
const senderName = String(
messageData.senderName || messageData.senderUsername || "IQRANIX member"
).slice(0, 80);
const groupName = String(groupData.name || "IQRANIX group").slice(0, 80);
const preview = messagePreview(messageData);
const notificationBody = `${senderName}: ${preview}`.slice(0, 180);
const mutedBy = Array.isArray(groupData.mutedBy) ? groupData.mutedBy : [];
const recipients = [...new Set(memberIds.filter(uid =>
typeof uid === "string" && uid !== callerUid && !mutedBy.includes(uid)
))];
let sent = 0;
let failed = 0;
let stale = 0;
let skipped = 0;
for (const recipientId of recipients) {
const devices = await getDeviceTokens(PROJECT_ID, accessToken, recipientId);
if (!devices.length) {
skipped++;
continue;
}
const delivery = await sendToDevices(
PROJECT_ID,
accessToken,
devices,
groupName,
notificationBody,
{
type: "group_message",
groupId,
messageId,
senderId: callerUid,
senderName: `${senderName} · ${groupName}`,
messageText: preview,
preview
},
"iqranix_messages_v2"
);
sent += delivery.sent;
failed += delivery.failed;
stale += delivery.stale;
}
return respond({
success: true,
groupId,
sent,
failed,
stale,
skipped
}, 200, origin);
}