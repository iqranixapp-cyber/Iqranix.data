const ALLOWED_ORIGINS = new Set([
"https://iqranixapp-cyber.github.io",
"https://localhost"
]);

function isAllowedOrigin(origin) {
return !origin || ALLOWED_ORIGINS.has(origin);
}

function getCorsHeaders(origin = "") {
const responseOrigin = origin && ALLOWED_ORIGINS.has(origin)
? origin
: "https://iqranixapp-cyber.github.io";

return {
"Access-Control-Allow-Origin": responseOrigin,
"Access-Control-Allow-Methods": "GET, POST, OPTIONS",
"Access-Control-Allow-Headers": "Authorization, Content-Type",
"Access-Control-Max-Age": "86400",
"Vary": "Origin"
};
}

/* =========================================================
IQRANIX LIVEKIT WORKER
Firebase authentication + Firestore authorization
LiveKit token generation + participant removal

Routes:
GET  /
POST /token
POST /remove
========================================================= */

/* =========================================================
RESPONSE HELPERS
========================================================= */

function jsonResponse(data, status, corsHeaders) {
return new Response(JSON.stringify(data), {
status,
headers: {
...corsHeaders,
"Content-Type": "application/json",
"Cache-Control": "no-store"
}
});
}

/* =========================================================
BASE64 URL ENCODING
========================================================= */

function base64UrlEncode(value) {
const bytes = typeof value === "string"
? new TextEncoder().encode(value)
: value;

let binary = "";

for (let i = 0; i < bytes.length; i++) {
binary += String.fromCharCode(bytes[i]);
}

return btoa(binary)
.replace(/\+/g, "-")
.replace(/\//g, "_")
.replace(/=+$/g, "");
}

/* =========================================================
LIVEKIT JWT SIGNING
========================================================= */

async function createLiveKitJWT(
apiKey,
apiSecret,
claims
) {
const now = Math.floor(Date.now() / 1000);

const header = {
alg: "HS256",
typ: "JWT"
};

const payload = {
iss: apiKey,
nbf: now - 5,
iat: now,
exp: now + 3600,
...claims
};

const encodedHeader = base64UrlEncode(
JSON.stringify(header)
);

const encodedPayload = base64UrlEncode(
JSON.stringify(payload)
);

const unsignedToken =
`${encodedHeader}.${encodedPayload}`;

const key = await crypto.subtle.importKey(
"raw",
new TextEncoder().encode(apiSecret),
{
name: "HMAC",
hash: "SHA-256"
},
false,
["sign"]
);

const signature = await crypto.subtle.sign(
"HMAC",
key,
new TextEncoder().encode(unsignedToken)
);

return `${unsignedToken}.${base64UrlEncode(
new Uint8Array(signature)
)}`;
}

/* =========================================================
FIREBASE AUTHENTICATION
========================================================= */

async function verifyFirebaseToken(token, apiKey) {
if (!apiKey) {
throw new Error(
"Firebase API key is not configured in the Worker."
);
}

const response = await fetch(
`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
{
method: "POST",
headers: {
"Content-Type": "application/json"
},
body: JSON.stringify({
idToken: token
})
}
);

const result = await response.json().catch(() => ({}));

if (!response.ok) {
throw new Error(
"Firebase authentication failed."
);
}

const user = result.users?.[0];

if (!user?.localId || user.disabled) {
throw new Error(
"Invalid or disabled Firebase account."
);
}

return user;
}

/* =========================================================
FIRESTORE REST HELPERS

Uses the authenticated Firebase user's ID token.
Firestore security rules still apply.
========================================================= */

async function getFirestoreDocument(
documentPath,
firebaseToken
) {
const url =
`https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/${documentPath}`;

const response = await fetch(url, {
method: "GET",
headers: {
Authorization: `Bearer ${firebaseToken}`
}
});

if (response.status === 404) {
return null;
}

const result = await response.json().catch(() => ({}));

if (!response.ok) {
console.error(
"Firestore read failed:",
response.status,
result
);

throw new Error(
"Permission denied while checking call records. Check Firestore rules."
);
}

return result;
}

function firestoreString(document, field) {
return document?.fields?.[field]?.stringValue ?? null;
}

function firestoreArray(document, field) {
const values =
document?.fields?.[field]?.arrayValue?.values || [];

return values
.map(item => item.stringValue)
.filter(value => typeof value === "string");
}

/* =========================================================
LOAD AND AUTHORIZE CALL
========================================================= */

async function getAuthorizedCall(
callId,
uid,
firebaseToken
) {
const call = await getFirestoreDocument(
`groupCalls/${encodeURIComponent(callId)}`,
firebaseToken
);

if (!call) {
throw new Error("Call not found.");
}

const hostId = firestoreString(call, "hostId");
const roomName = firestoreString(call, "roomName");
const status = firestoreString(call, "status");

const participantIds = firestoreArray(
call,
"participantIds"
);

const type = firestoreString(call, "type");

const maxParticipants =
Number(
call.fields?.maxParticipants?.integerValue ??
call.fields?.maxParticipants?.doubleValue ??
0
);

if (!hostId || !roomName) {
throw new Error("Invalid call information.");
}

if (
roomName !== `iqranix_${callId}` ||
!["audio", "video"].includes(type) ||
!["waiting", "active"].includes(status) ||
!Number.isInteger(maxParticipants) ||
maxParticipants < 2 ||
maxParticipants > MAX_PARTICIPANTS
) {
throw new Error("Call is not available.");
}

if (!participantIds.includes(uid)) {
throw new Error(
"You are not invited to this call."
);
}

const participant = await getFirestoreDocument(
`groupCalls/${encodeURIComponent(callId)}/participants/${encodeURIComponent(uid)}`,
firebaseToken
);

if (!participant) {
throw new Error(
"Your call invitation could not be found."
);
}

const participantUid =
firestoreString(participant, "uid");

const participantStatus =
firestoreString(participant, "status");

if (participantUid !== uid) {
throw new Error("Invalid participant record.");
}

if (!["invited", "joined"].includes(participantStatus)) {
throw new Error(
"Your invitation is no longer active."
);
}

if (
uid === hostId &&
participantStatus !== "joined"
) {
throw new Error(
"The call host must be joined."
);
}

return {
hostId,
roomName,
status,
type,
maxParticipants,
participantIds,
participantStatus
};
}

/* =========================================================
LIVEKIT CONFIGURATION
========================================================= */

function getLiveKitConfig(env) {
const apiKey = env.LIVEKIT_API_KEY;
const apiSecret = env.LIVEKIT_API_SECRET;
const livekitUrl = env.LIVEKIT_URL;

if (!apiKey || !apiSecret || !livekitUrl) {
throw new Error(
"LiveKit Worker configuration is incomplete."
);
}

const wsUrl = livekitUrl.replace(/\/+$/, "");

if (!/^wss:\/\/[a-zA-Z0-9.-]+$/.test(wsUrl)) {
throw new Error(
"Invalid LiveKit server URL."
);
}

return {
apiKey,
apiSecret,
wsUrl,
httpUrl: wsUrl.replace(/^wss:\/\//, "https://")
};
}

/* =========================================================
ISSUE PARTICIPANT TOKEN
========================================================= */

async function issueParticipantToken(
callId,
uid,
firebaseToken,
env
) {
const call = await getAuthorizedCall(
callId,
uid,
firebaseToken
);

const config = getLiveKitConfig(env);

const token = await createLiveKitJWT(
config.apiKey,
config.apiSecret,
{
sub: uid,
name: uid,
video: {
roomJoin: true,
room: call.roomName,
canPublish: true,
canSubscribe: true,
canPublishData: true
}
}
);

return {
success: true,
token,
url: config.wsUrl,
roomName: call.roomName
};
}

/* =========================================================
REMOVE LIVEKIT PARTICIPANT
========================================================= */

async function removeLiveKitParticipant(
callId,
hostUid,
targetUid,
firebaseToken,
env
) {
const call = await getFirestoreDocument(
`groupCalls/${encodeURIComponent(callId)}`,
firebaseToken
);

if (!call) {
throw new Error("Call not found.");
}

const hostId = firestoreString(call, "hostId");
const roomName = firestoreString(call, "roomName");

if (hostId !== hostUid) {
throw new Error(
"Only the call host can remove participants."
);
}

if (roomName !== `iqranix_${callId}`) {
throw new Error("Invalid call room.");
}

if (targetUid === hostUid) {
throw new Error(
"The host cannot remove themselves."
);
}

const config = getLiveKitConfig(env);

const adminToken = await createLiveKitJWT(
config.apiKey,
config.apiSecret,
{
sub: hostUid,
video: {
room: roomName,
roomAdmin: true
}
}
);

const response = await fetch(
`${config.httpUrl}/twirp/livekit.RoomService/RemoveParticipant`,
{
method: "POST",
headers: {
Authorization: `Bearer ${adminToken}`,
"Content-Type": "application/json"
},
body: JSON.stringify({
room: roomName,
identity: targetUid
})
}
);

const result = await response.json().catch(() => ({}));

if (!response.ok) {
console.error(
"LiveKit removal error:",
response.status,
result
);

throw new Error(
"LiveKit could not remove that participant."
);
}

return {
success: true,
message: "Participant removed."
};
}

/* =========================================================
MAIN WORKER
========================================================= */

export default {
async fetch(request, env) {
const origin = request.headers.get("Origin") || "";
const corsHeaders = getCorsHeaders(origin);

const respond = (data, status = 200) =>
jsonResponse(data, status, corsHeaders);

try {
if (!isAllowedOrigin(origin)) {
return respond(
{ success: false, error: "Origin not allowed." },
403
);
}

if (request.method === "OPTIONS") {
return new Response(null, {
status: 204,
headers: corsHeaders
});
}

const url = new URL(request.url);

if (request.method === "GET" && url.pathname === "/") {
return respond({
success: true,
service: "IQRANIX LiveKit",
maxParticipants: MAX_PARTICIPANTS,
allowedOrigins: ["https://iqranixapp-cyber.github.io", "https://localhost"]
});
}

if (request.method !== "POST") {
return respond(
{ success: false, error: "Method not allowed." },
405
);
}

if (!["/token", "/remove"].includes(url.pathname)) {
return respond(
{ success: false, error: "Endpoint not found." },
404
);
}

const authorization =
request.headers.get("Authorization") || "";

const match = authorization.match(
/^Bearer\s+(.+)$/i
);

if (!match) {
return respond(
{ success: false, error: "Authentication required." },
401
);
}

const firebaseToken = match[1];

const user = await verifyFirebaseToken(
firebaseToken,
env.FIREBASE_WEB_API_KEY
);

const body = await request.json().catch(() => null);

if (!body || typeof body !== "object") {
return respond(
{ success: false, error: "Invalid request body." },
400
);
}

const callId = body.callId;

if (
typeof callId !== "string" ||
!/^[A-Za-z0-9_-]{1,128}$/.test(callId)
) {
return respond(
{ success: false, error: "Invalid call ID." },
400
);
}

if (url.pathname === "/token") {
const result = await issueParticipantToken(
callId,
user.localId,
firebaseToken,
env
);

return respond(result);
}

if (url.pathname === "/remove") {
// Matches the participantId property sent by your JS.
const targetUid = body.participantId;

if (
typeof targetUid !== "string" ||
!/^[A-Za-z0-9_-]{1,128}$/.test(targetUid)
) {
return respond(
{
success: false,
error: "Invalid participant ID."
},
400
);
}

const result = await removeLiveKitParticipant(
callId,
user.localId,
targetUid,
firebaseToken,
env
);

return respond(result);
}

} catch (error) {
console.error(
"IQRANIX LiveKit Worker:",
error
);

return respond(
{
success: false,
error: error.message ||
"The calling service encountered an error."
},
403
);
}
}
};