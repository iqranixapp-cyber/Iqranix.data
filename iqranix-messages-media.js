const PROJECT_ID = "iqranix";

const MAX_FILE_SIZE = 100 * 1024 * 1024;

const ALLOWED_TYPES = new Set([
// IMAGES
"image/jpeg",
"image/png",
"image/webp",
"image/gif",

// VIDEOS
"video/mp4",
"video/webm",
"video/quicktime",
"video/x-m4v",

// AUDIO
"audio/mpeg",
"audio/mp3",
"audio/mp4",
"audio/aac",
"audio/ogg",
"audio/webm",
"audio/wav",
"audio/x-wav",

// DOCUMENTS
"application/pdf",
"text/plain",
"application/msword",
"application/vnd.openxmlformats-officedocument.wordprocessingml.document"
]);

// ============================================================
// ERROR HANDLING
// ============================================================

class HttpError extends Error {
constructor(message, status = 400) {
super(message);
this.status = status;
}
}

// ============================================================
// RESPONSE HELPERS
// ============================================================

function corsHeaders(origin) {
return {
"Access-Control-Allow-Origin": origin,
"Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
"Access-Control-Allow-Headers": "Authorization, Content-Type, Range",
"Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges",
"Access-Control-Max-Age": "86400",
"Vary": "Origin"
};
}

function json(data, status, origin) {
return new Response(JSON.stringify(data), {
status,
headers: {
...corsHeaders(origin),
"Content-Type": "application/json",
"Cache-Control": "no-store"
}
});
}

function fail(message, status, origin) {
return json({
success: false,
error: message
}, status, origin);
}

// ============================================================
// IDENTIFIER VALIDATION
// ============================================================

function validConversationId(value) {
return (
typeof value === "string" &&
/^[a-zA-Z0-9_-]{1,128}$/.test(value)
);
}

function validMediaKey(key, conversationId) {
if (
typeof key !== "string" ||
key.length > 300
) {
return false;
}

const prefix = `conversations/${conversationId}/`;

if (!key.startsWith(prefix)) {
return false;
}

const filename = key.slice(prefix.length);

return /^[a-f0-9]{32}\.[a-z0-9]{1,10}$/i.test(filename);
}

function getExtension(filename) {
const parts = String(filename || "").split(".");

const extension = parts.length > 1
? parts.pop().toLowerCase()
: "bin";

return /^[a-z0-9]{1,10}$/.test(extension)
? extension
: "bin";
}

// ============================================================
// FIREBASE AUTHENTICATION
//
// Firebase Identity Toolkit validates the ID token.
// This avoids manually parsing Google's certificates.
// ============================================================

async function authenticate(request, env) {
const authorization =
request.headers.get("Authorization") || "";

if (!authorization.startsWith("Bearer ")) {
throw new HttpError("Authentication required", 401);
}

const token = authorization.slice(7).trim();

if (!token || token.length > 10000) {
throw new HttpError("Invalid authentication token", 401);
}

if (!env.FIREBASE_API_KEY) {
throw new HttpError(
"Firebase API key is not configured",
500
);
}

const response = await fetch(
"https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" +
encodeURIComponent(env.FIREBASE_API_KEY),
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

if (!response.ok) {
throw new HttpError(
"Firebase authentication failed",
401
);
}

const result = await response.json();
const account = result.users?.[0];

if (
!account ||
!account.localId ||
account.disabled === true
) {
throw new HttpError(
"Invalid Firebase account",
401
);
}

return {
uid: account.localId,
token
};
}

// ============================================================
// FIRESTORE CONVERSATION MEMBERSHIP
//
// Checks conversations/{conversationId}.
//
// Firestore security rules must allow authenticated
// participants to read their own conversation document.
// ============================================================

async function readFirestoreMembershipDocument(collection, id, token) {
const documentURL =
`https://firestore.googleapis.com/v1/projects/${PROJECT_ID}` +
`/databases/(default)/documents/${collection}/` +
encodeURIComponent(id);

const response = await fetch(documentURL, {
headers: { "Authorization": `Bearer ${token}` }
});

if (response.status === 404 || response.status === 403) {
return { document: null, status: response.status };
}

if (!response.ok) {
throw new HttpError("Could not verify media membership", 502);
}

return { document: await response.json(), status: response.status };
}

function hasUidArray(document, field, uid) {
const values = document?.fields?.[field]?.arrayValue?.values || [];
return values.some(item => item.stringValue === uid);
}

async function verifyConversationMembership(conversationId, user) {
if (!validConversationId(conversationId)) {
throw new HttpError("Invalid conversation ID", 400);
}

// Direct-message schema: conversations/{id}.participants[]
const direct = await readFirestoreMembershipDocument(
"conversations", conversationId, user.token
);

if (direct.document && hasUidArray(direct.document, "participants", user.uid)) {
return { kind: "conversation", id: conversationId };
}

// Group schema: groups/{id}.memberIds[]
// Kept as a fallback because the existing group client sends conversationId=groupId.
const group = await readFirestoreMembershipDocument(
"groups", conversationId, user.token
);

if (group.document) {
const memberIds = group.document.fields?.memberIds?.arrayValue?.values || [];
const members = group.document.fields?.members?.arrayValue?.values || [];
const isMember =
memberIds.some(item => item.stringValue === user.uid) ||
members.some(item =>
item.stringValue === user.uid ||
item.mapValue?.fields?.uid?.stringValue === user.uid ||
item.mapValue?.fields?.userId?.stringValue === user.uid
);

if (isMember) return { kind: "group", id: conversationId };
}

if (direct.document || group.document) {
throw new HttpError("You are not a member of this conversation or group", 403);
}

if (direct.status === 403 || group.status === 403) {
throw new HttpError("You cannot access this conversation or group", 403);
}

throw new HttpError("Conversation or group not found", 404);
}

// ============================================================
// VIDEO RANGE REQUEST PARSER
//
// Supports:
// Range: bytes=0-999
// Range: bytes=1000-
// Range: bytes=-1000
// ============================================================

function parseRange(rangeHeader, size) {
if (!rangeHeader) return null;

const match = /^bytes=(\d*)-(\d*)$/.exec(
rangeHeader.trim()
);

if (!match) {
throw new HttpError(
"Invalid byte range",
416
);
}

let start;
let end;

if (match[1] === "") {
const suffixLength = Number(match[2]);

if (
!Number.isSafeInteger(suffixLength) ||
suffixLength <= 0
) {
throw new HttpError(
"Invalid byte range",
416
);
}

start = Math.max(0, size - suffixLength);
end = size - 1;

} else {
start = Number(match[1]);
end = match[2] === ""
? size - 1
: Number(match[2]);
}

if (
!Number.isSafeInteger(start) ||
!Number.isSafeInteger(end) ||
start < 0 ||
end < start ||
start >= size
) {
throw new HttpError(
"Requested byte range is not satisfiable",
416
);
}

end = Math.min(end, size - 1);

return {
offset: start,
length: end - start + 1,
start,
end
};
}

// ============================================================
// MAIN WORKER
// ============================================================

export default {
async fetch(request, env) {
const url = new URL(request.url);

const origin = request.headers.get("Origin") || "";
const configuredOrigins = String(env.ALLOWED_ORIGIN || "")
.split(",").map(value => value.trim()).filter(Boolean);
const allowedOrigins = new Set([
"https://iqranixapp-cyber.github.io",
"https://localhost",
...configuredOrigins
]);
const allowedOrigin = origin && allowedOrigins.has(origin)
? origin
: (configuredOrigins[0] || "https://iqranixapp-cyber.github.io");

// --------------------------------------------------------
// HEALTH CHECK
//
// Allows direct browser navigation without an Origin
// header. Requests from other website origins are rejected.
// --------------------------------------------------------

const isHealthCheck =
url.pathname === "/health" &&
request.method === "GET";

if (
(origin && !allowedOrigins.has(origin)) ||
(!origin && !isHealthCheck)
) {
return new Response(
"Forbidden origin",
{ status: 403 }
);
}

if (isHealthCheck) {
return json({
success: true,
service: "IQRANIX Messages Media",
storage: "Cloudflare R2",
project: PROJECT_ID,
videoSupport: true
}, 200, allowedOrigin);
}

// --------------------------------------------------------
// CORS PREFLIGHT
// --------------------------------------------------------

if (request.method === "OPTIONS") {
return new Response(null, {
status: 204,
headers: corsHeaders(allowedOrigin)
});
}

try {
if (!env.MESSAGES_BUCKET) {
throw new HttpError(
"R2 bucket binding is missing",
500
);
}

// Every media route requires authentication.
const user = await authenticate(request, env);

// ======================================================
// UPLOAD
//
// POST /upload
//
// multipart/form-data:
// file
// conversationId
// ======================================================

if (
url.pathname === "/upload" &&
request.method === "POST"
) {
const form = await request.formData();

const file = form.get("file");
const conversationId = form.get("conversationId");

if (!(file instanceof File)) {
throw new HttpError(
"Please provide a file",
400
);
}

if (!validConversationId(conversationId)) {
throw new HttpError(
"Invalid conversation ID",
400
);
}

if (
file.size < 1 ||
file.size > MAX_FILE_SIZE
) {
throw new HttpError(
"File must be between 1 byte and 100 MB",
413
);
}

const contentType = String(file.type || "")
.toLowerCase()
.split(";")[0]
.trim();

if (!ALLOWED_TYPES.has(contentType)) {
throw new HttpError(
"Unsupported file type",
415
);
}

// Confirm the uploader belongs to a direct conversation or group.
await verifyConversationMembership(conversationId, user);

const id = crypto.randomUUID()
.replace(/-/g, "");

const extension = getExtension(file.name);

// Shared conversation path allows other participants
// to retrieve the media after membership verification.
const key =
`conversations/${conversationId}/${id}.${extension}`;

await env.MESSAGES_BUCKET.put(
key,
file.stream(),
{
httpMetadata: {
contentType,
cacheControl: "private, no-store"
},

customMetadata: {
owner: user.uid,
conversationId,
originalName: String(
file.name || "file"
).slice(0, 180),

uploadedAt: new Date().toISOString()
}
}
);

return json({
success: true,
id,
key,
conversationId,
type: contentType,
size: file.size,
name: file.name
}, 201, allowedOrigin);
}

// ======================================================
// DOWNLOAD
//
// GET /download?conversationId=ID&key=KEY
//
// Allows any verified participant to download media
// belonging to their conversation.
//
// Supports HTTP byte ranges for video playback.
// ======================================================

if (
url.pathname === "/download" &&
request.method === "GET"
) {
const conversationId =
url.searchParams.get("conversationId");

const key = url.searchParams.get("key");

if (!validConversationId(conversationId)) {
throw new HttpError(
"Invalid conversation ID",
400
);
}

if (!validMediaKey(key, conversationId)) {
throw new HttpError(
"Invalid media key",
403
);
}

await verifyConversationMembership(conversationId, user);

const metadata =
await env.MESSAGES_BUCKET.head(key);

if (!metadata) {
throw new HttpError(
"Media not found",
404
);
}

const rangeHeader =
request.headers.get("Range");

const range = parseRange(
rangeHeader,
metadata.size
);

const object = range
? await env.MESSAGES_BUCKET.get(key, {
range: {
offset: range.offset,
length: range.length
}
})
: await env.MESSAGES_BUCKET.get(key);

if (!object) {
throw new HttpError(
"Media not found",
404
);
}

const headers = new Headers(
corsHeaders(allowedOrigin)
);

object.writeHttpMetadata(headers);

headers.set(
"Cache-Control",
"private, no-store"
);

headers.set(
"X-Content-Type-Options",
"nosniff"
);

headers.set(
"Accept-Ranges",
"bytes"
);

if (range) {
headers.set(
"Content-Range",
`bytes ${range.start}-${range.end}/${metadata.size}`
);

headers.set(
"Content-Length",
String(range.length)
);

return new Response(object.body, {
status: 206,
headers
});
}

headers.set(
"Content-Length",
String(metadata.size)
);

return new Response(object.body, {
status: 200,
headers
});
}

// ======================================================
// DELETE
//
// DELETE /delete
//
// JSON:
// {
//   conversationId: "...",
//   key: "..."
// }
//
// Only the original uploader may delete the object.
// ======================================================

if (
url.pathname === "/delete" &&
request.method === "DELETE"
) {
let body;

try {
body = await request.json();
} catch {
throw new HttpError(
"Invalid JSON body",
400
);
}

const conversationId = body.conversationId;
const key = body.key;

if (!validConversationId(conversationId)) {
throw new HttpError(
"Invalid conversation ID",
400
);
}

if (!validMediaKey(key, conversationId)) {
throw new HttpError(
"Invalid media key",
403
);
}

await verifyConversationMembership(conversationId, user);

const object =
await env.MESSAGES_BUCKET.head(key);

if (!object) {
throw new HttpError(
"Media not found",
404
);
}

if (
object.customMetadata?.owner !== user.uid
) {
throw new HttpError(
"Only the original uploader can delete this media",
403
);
}

await env.MESSAGES_BUCKET.delete(key);

return json({
success: true,
deleted: true
}, 200, allowedOrigin);
}

throw new HttpError(
"Route not found",
404
);

} catch (error) {
const status =
error instanceof HttpError
? error.status
: 500;

const message =
error instanceof HttpError
? error.message
: "An internal storage error occurred";

if (status === 416) {
return new Response(message, {
status: 416,
headers: {
...corsHeaders(allowedOrigin),
"Content-Range": "bytes */*"
}
});
}

return fail(
message,
status,
allowedOrigin
);
}
}
};