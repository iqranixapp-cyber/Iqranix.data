// Security regression tests for the staged profile privacy boundaries.
import { beforeEach, after, test } from "node:test";
import assert from "node:assert/strict";
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds
} from "@firebase/rules-unit-testing";
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  arrayUnion,
  increment
} from "firebase/firestore";
import { readFile } from "node:fs/promises";

const PROJECT_ID = "demo-iqranix-rules";
const rules = await readFile(new URL("../firestore.rules", import.meta.url), "utf8");

const testEnv = await initializeTestEnvironment({
  projectId: PROJECT_ID,
  firestore: { rules }
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

after(async () => {
  await testEnv.cleanup();
});

async function seedUser(uid, data = {}) {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const username = "member_" + uid.slice(0, 8);
    await setDoc(doc(context.firestore(), "users", uid), {
      uid,
      username,
      usernameLower: username,
      displayName: "Test Member",
      ...data
    });
    // Existing-account update rules validate the paired username index.
    await setDoc(doc(context.firestore(), "usernames", username), {
      uid,
      username
    });
  });
}

const protectedCreateFields = [
  ["admin", true],
  ["isAdmin", true],
  ["moderator", true],
  ["isModerator", true],
  ["role", "admin"],
  ["verified", true],
  ["isVerified", true],
  ["accountRestricted", false],
  ["restricted", false],
  ["banned", false],
  ["suspended", false]
];

for (const [field, value] of protectedCreateFields) {
  test(`a user cannot create their account with privileged field "${field}"`, async () => {
    const db = testEnv.authenticatedContext("attacker_001").firestore();
    await assertFails(setDoc(doc(db, "users", "attacker_001"), {
      uid: "attacker_001",
      username: "attacker01",
      usernameLower: "attacker01",
      displayName: "Test",
      [field]: value
    }));
  });
}

const protectedUpdateFields = [
  ["admin", true],
  ["isAdmin", true],
  ["moderator", true],
  ["isModerator", true],
  ["role", "admin"],
  ["verified", true],
  ["isVerified", true],
  ["accountRestricted", false],
  ["restricted", false],
  ["banned", false],
  ["suspended", false]
];

for (const [field, value] of protectedUpdateFields) {
  test(`a user cannot change protected field "${field}"`, async () => {
    await seedUser("attacker_001", {
      [field]: field === "role" ? "member" : (["accountRestricted", "restricted", "banned", "suspended"].includes(field) ? true : false)
    });

    const db = testEnv.authenticatedContext("attacker_001").firestore();
    await assertFails(updateDoc(doc(db, "users", "attacker_001"), {
      [field]: value
    }));
  });
}

test("a user can still update an ordinary profile field", async () => {
  await seedUser("member_001");
  const db = testEnv.authenticatedContext("member_001").firestore();

  await assertSucceeds(updateDoc(doc(db, "users", "member_001"), {
    displayName: "Updated Display Name"
  }));

  const snapshot = await getDoc(doc(db, "users", "member_001"));
  assert.equal(snapshot.data().displayName, "Updated Display Name");
});

test("a signed-out visitor cannot read a user document", async () => {
  await seedUser("member_001");
  const db = testEnv.unauthenticatedContext().firestore();

  await assertFails(getDoc(doc(db, "users", "member_001")));
});


// New public/private profile collection boundaries. Legacy users/{uid}
// behavior is intentionally unchanged during this migration stage.
test("an authenticated member can read a public profile", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "publicProfiles", "member_001"), {
      uid: "member_001",
      displayName: "Public Member"
    });
  });
  const db = testEnv.authenticatedContext("member_002").firestore();
  const snapshot = await getDoc(doc(db, "publicProfiles", "member_001"));
  assert.equal(snapshot.data().displayName, "Public Member");
});

test("a member can create only their own public profile with an atomic username pair", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "users", "member_001"), {
      uid: "member_001",
      username: "member_001",
      usernameLower: "member_001"
    });
    await setDoc(doc(db, "usernames", "member_001"), {
      uid: "member_001",
      username: "member_001"
    });
  });
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertSucceeds(setDoc(doc(db, "publicProfiles", "member_001"), {
    uid: "member_001",
    username: "member_001",
    usernameLower: "member_001",
    displayName: "Public Member",
    avatar: "https://example.com/avatar.jpg",
    bio: "A short public bio"
  }));
  await assertFails(setDoc(doc(db, "publicProfiles", "member_002"), {
    uid: "member_002",
    displayName: "Not my profile"
  }));
});

test("public profile owners cannot assign verification or admin fields", async () => {
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(setDoc(doc(db, "publicProfiles", "member_001"), {
    uid: "member_001",
    displayName: "Member",
    verified: true
  }));
  await assertFails(setDoc(doc(db, "publicProfiles", "member_001"), {
    uid: "member_001",
    displayName: "Member",
    role: "admin"
  }));
});

test("a public profile owner can edit ordinary public fields", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "publicProfiles", "member_001"), {
      uid: "member_001",
      displayName: "Before"
    });
  });
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertSucceeds(updateDoc(doc(db, "publicProfiles", "member_001"), {
    displayName: "After",
    bio: "Updated bio"
  }));
  await assertFails(updateDoc(doc(db, "publicProfiles", "member_001"), {
    verified: true
  }));
});

test("private user records are readable only by their owner", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "privateUsers", "member_001"), {
      uid: "member_001",
      email: "member@example.com"
    });
  });
  const ownerDb = testEnv.authenticatedContext("member_001").firestore();
  const otherDb = testEnv.authenticatedContext("member_002").firestore();
  await assertSucceeds(getDoc(doc(ownerDb, "privateUsers", "member_001")));
  await assertFails(getDoc(doc(otherDb, "privateUsers", "member_001")));
});

test("client writes to private user records remain disabled during migration", async () => {
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(setDoc(doc(db, "privateUsers", "member_001"), {
    uid: "member_001",
    email: "member@example.com"
  }));
});


// Group-call authorization regression coverage. These tests exercise the
// existing atomic parent + participant writes without changing production rules.
import { Timestamp, writeBatch, getDocs, collection, query, where } from "firebase/firestore";

const fixedTime = Timestamp.fromMillis(1_800_000_000_000);

async function seedPrivateConversation(id = "conversation_001", participants = ["host_001", "guest_001"]) {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "conversations", id), {
      participants
    });
  });
  return id;
}

async function seedValidPrivateCall() {
  const conversationId = await seedPrivateConversation();
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "groupCalls", "call_12345678"), {
      hostId: "host_001",
      roomName: "iqranix_call_12345678",
      type: "audio",
      status: "waiting",
      maxParticipants: 2,
      participantIds: ["host_001", "guest_001"],
      conversationId,
      createdAt: fixedTime,
      updatedAt: fixedTime
    });
    await setDoc(doc(db, "groupCalls", "call_12345678", "participants", "host_001"), {
      uid: "host_001",
      status: "joined"
    });
    await setDoc(doc(db, "groupCalls", "call_12345678", "participants", "guest_001"), {
      uid: "guest_001",
      status: "invited"
    });
  });
}

test("a valid private call can be created atomically by a conversation member", async () => {
  const conversationId = await seedPrivateConversation();
  const db = testEnv.authenticatedContext("host_001").firestore();
  const batch = writeBatch(db);
  const call = doc(db, "groupCalls", "call_12345678");
  batch.set(call, {
    hostId: "host_001",
    roomName: "iqranix_call_12345678",
    type: "audio",
    status: "waiting",
    maxParticipants: 2,
    participantIds: ["host_001", "guest_001"],
    conversationId,
    createdAt: fixedTime,
    updatedAt: fixedTime
  });
  batch.set(doc(db, "groupCalls", "call_12345678", "participants", "host_001"), {
    uid: "host_001",
    status: "joined"
  });
  batch.set(doc(db, "groupCalls", "call_12345678", "participants", "guest_001"), {
    uid: "guest_001",
    status: "invited"
  });
  await assertSucceeds(batch.commit());
});

test("a non-conversation member cannot create a private call", async () => {
  const conversationId = await seedPrivateConversation();
  const db = testEnv.authenticatedContext("outsider_001").firestore();
  const batch = writeBatch(db);
  batch.set(doc(db, "groupCalls", "call_12345678"), {
    hostId: "outsider_001",
    roomName: "iqranix_call_12345678",
    type: "audio",
    status: "waiting",
    maxParticipants: 2,
    participantIds: ["outsider_001", "guest_001"],
    conversationId,
    createdAt: fixedTime,
    updatedAt: fixedTime
  });
  batch.set(doc(db, "groupCalls", "call_12345678", "participants", "outsider_001"), {
    uid: "outsider_001",
    status: "joined"
  });
  batch.set(doc(db, "groupCalls", "call_12345678", "participants", "guest_001"), {
    uid: "guest_001",
    status: "invited"
  });
  await assertFails(batch.commit());
});

test("a non-member cannot read a private call or its participant records", async () => {
  await seedValidPrivateCall();
  const db = testEnv.authenticatedContext("outsider_001").firestore();
  await assertFails(getDoc(doc(db, "groupCalls", "call_12345678")));
  await assertFails(getDoc(doc(db, "groupCalls", "call_12345678", "participants", "guest_001")));
});

test("a participant can accept their own invitation but cannot edit another participant", async () => {
  await seedValidPrivateCall();
  const guestDb = testEnv.authenticatedContext("guest_001").firestore();
  await assertSucceeds(updateDoc(
    doc(guestDb, "groupCalls", "call_12345678", "participants", "guest_001"),
    { status: "joined", joinedAt: fixedTime }
  ));
  await assertFails(updateDoc(
    doc(guestDb, "groupCalls", "call_12345678", "participants", "host_001"),
    { status: "left", leftAt: fixedTime }
  ));
});

test("a participant cannot add unexpected fields to their participant record", async () => {
  await seedValidPrivateCall();
  const guestDb = testEnv.authenticatedContext("guest_001").firestore();
  await assertFails(updateDoc(
    doc(guestDb, "groupCalls", "call_12345678", "participants", "guest_001"),
    { status: "joined", joinedAt: fixedTime, isAdmin: true }
  ));
});

test("a host can end a waiting call using the currently permitted fields", async () => {
  await seedValidPrivateCall();
  const hostDb = testEnv.authenticatedContext("host_001").firestore();
  await assertSucceeds(updateDoc(doc(hostDb, "groupCalls", "call_12345678"), {
    status: "ended",
    endReason: "host_ended",
    endedAt: fixedTime,
    updatedAt: fixedTime
  }));
});

test("a participant cannot end the parent call", async () => {
  await seedValidPrivateCall();
  const guestDb = testEnv.authenticatedContext("guest_001").firestore();
  await assertFails(updateDoc(doc(guestDb, "groupCalls", "call_12345678"), {
    status: "ended",
    endedAt: fixedTime,
    updatedAt: fixedTime
  }));
});

test("incoming call query is restricted to calls addressed to the authenticated user", async () => {
  await seedValidPrivateCall();
  const guestDb = testEnv.authenticatedContext("guest_001").firestore();
  const incoming = query(
    collection(guestDb, "groupCalls"),
    where("participantIds", "array-contains", "guest_001")
  );
  await assertSucceeds(getDocs(incoming));
});

test("a host cannot end a call with an unknown end reason", async () => {
  await seedValidPrivateCall();
  const hostDb = testEnv.authenticatedContext("host_001").firestore();
  await assertFails(updateDoc(doc(hostDb, "groupCalls", "call_12345678"), {
    status: "ended",
    endReason: "forged_reason",
    endedAt: fixedTime,
    updatedAt: fixedTime
  }));
});

test("a host cannot set an end reason while leaving the call active", async () => {
  await seedValidPrivateCall();
  const hostDb = testEnv.authenticatedContext("host_001").firestore();
  await assertFails(updateDoc(doc(hostDb, "groupCalls", "call_12345678"), {
    status: "active",
    endReason: "host_ended",
    updatedAt: fixedTime
  }));
});


// Social content documents are created and deleted by their owner, while
// trusted counters/moderation metadata are server-managed. Client updates
// are disabled so owners cannot forge likes, counts, or moderation state.
for (const collectionName of ["posts", "reels", "stories"]) {
  test(`owners cannot directly update trusted fields on ${collectionName}`, async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), collectionName, "content_001"), {
        uid: "owner_001",
        text: "Original",
        likeCount: 0,
        commentCount: 0,
        moderationStatus: "pending"
      });
    });
    const db = testEnv.authenticatedContext("owner_001").firestore();
    await assertFails(updateDoc(doc(db, collectionName, "content_001"), {
      likeCount: 5000,
      moderationStatus: "approved"
    }));
  });
}


// Group media rules must match the app's supported media types and limits.
async function seedGroupForMediaTests() {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "groups", "group_media_001"), {
      name: "Media Test Group",
      adminIds: ["member_001"],
      memberIds: ["member_001", "member_002"]
    });
  });
}

function groupMediaMessage(type, mimeType, fileSize) {
  return {
    senderId: "member_001",
    senderName: "Test Member",
    senderUsername: "test_member",
    senderPhoto: "",
    type,
    text: "",
    mediaKey: "groups/group_media_001/media/test-object",
    fileName: "sample-media",
    fileSize,
    mimeType,
    createdAt: fixedTime
  };
}

for (const [type, mimeType, fileSize] of [
  ["image", "image/jpeg", 2 * 1024 * 1024],
  ["video", "video/mp4", 40 * 1024 * 1024],
  ["audio", "audio/mpeg", 18 * 1024 * 1024],
  ["voice", "audio/webm", 5 * 1024 * 1024]
]) {
  test(`a group member can send a valid ${type} attachment`, async () => {
    await seedGroupForMediaTests();
    const db = testEnv.authenticatedContext("member_001").firestore();
    await assertSucceeds(setDoc(
      doc(db, "groups", "group_media_001", "messages", `message_${type}`),
      groupMediaMessage(type, mimeType, fileSize)
    ));
  });
}

test("group audio attachments cannot exceed the 20 MB app limit", async () => {
  await seedGroupForMediaTests();
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(setDoc(
    doc(db, "groups", "group_media_001", "messages", "audio_too_large"),
    groupMediaMessage("audio", "audio/mpeg", 20 * 1024 * 1024 + 1)
  ));
});

test("group voice messages must use an audio MIME type", async () => {
  await seedGroupForMediaTests();
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(setDoc(
    doc(db, "groups", "group_media_001", "messages", "voice_wrong_mime"),
    groupMediaMessage("voice", "video/mp4", 1024)
  ));
});

test("group members cannot spoof an attachment type against its MIME type", async () => {
  await seedGroupForMediaTests();
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(setDoc(
    doc(db, "groups", "group_media_001", "messages", "image_wrong_mime"),
    groupMediaMessage("image", "application/octet-stream", 1024)
  ));
});


// Ikhwah prayer completion is a single, constrained client transition.
// A browser-only pilgrim-mode toggle is not persisted as a trusted claim.
async function seedPrayerRequest() {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "ikhwahPrayerRequests", "prayer_001"), {
      requesterUid: "requester_001",
      requesterName: "Requester",
      isAnonymous: false,
      requestText: "Please make du'a for my family.",
      status: "open",
      prayerCount: 0,
      prayedBy: [],
      createdAt: fixedTime
    });
  });
}

test("another member can complete an open prayer request once", async () => {
  await seedPrayerRequest();
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertSucceeds(updateDoc(doc(db, "ikhwahPrayerRequests", "prayer_001"), {
    prayedBy: arrayUnion("member_001"),
    prayerCount: increment(1),
    status: "completed",
    completedAt: fixedTime,
    completedBy: "member_001"
  }));
});

test("a requester cannot mark their own prayer request completed", async () => {
  await seedPrayerRequest();
  const db = testEnv.authenticatedContext("requester_001").firestore();
  await assertFails(updateDoc(doc(db, "ikhwahPrayerRequests", "prayer_001"), {
    prayedBy: arrayUnion("requester_001"),
    prayerCount: increment(1),
    status: "completed",
    completedAt: fixedTime,
    completedBy: "requester_001"
  }));
});

test("a member cannot persist a forged pilgrim-mode security claim", async () => {
  await seedPrayerRequest();
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(updateDoc(doc(db, "ikhwahPrayerRequests", "prayer_001"), {
    prayedBy: arrayUnion("member_001"),
    prayerCount: increment(1),
    status: "completed",
    completedAt: fixedTime,
    completedBy: "member_001",
    pilgrimMode: true
  }));
});

test("a completed prayer request cannot be completed a second time", async () => {
  await seedPrayerRequest();
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertSucceeds(updateDoc(doc(db, "ikhwahPrayerRequests", "prayer_001"), {
    prayedBy: arrayUnion("member_001"),
    prayerCount: increment(1),
    status: "completed",
    completedAt: fixedTime,
    completedBy: "member_001"
  }));
  await assertFails(updateDoc(doc(db, "ikhwahPrayerRequests", "prayer_001"), {
    prayedBy: arrayUnion("member_002"),
    prayerCount: increment(1),
    status: "completed",
    completedAt: fixedTime,
    completedBy: "member_002"
  }));
});


test("only group admins can create system messages", async () => {
  await seedGroupForMediaTests();
  const memberDb = testEnv.authenticatedContext("member_002").firestore();
  await assertFails(setDoc(
    doc(memberDb, "groups", "group_media_001", "messages", "forged_system"),
    {
      senderId: "member_002",
      type: "system",
      text: "The group admin promoted me.",
      createdAt: fixedTime
    }
  ));

  const adminDb = testEnv.authenticatedContext("member_001").firestore();
  await assertSucceeds(setDoc(
    doc(adminDb, "groups", "group_media_001", "messages", "valid_system"),
    {
      senderId: "member_001",
      type: "system",
      text: "A member was added.",
      createdAt: fixedTime
    }
  ));
});


// Conversation documents contain two participants' state. Each participant
// may change only their own inbox controls; unread increments are sender-bound.
function validConversationData() {
  return {
    participants: ["member_001", "member_002"],
    participantNames: { member_001: "Member One", member_002: "Member Two" },
    participantUsernames: { member_001: "member_one", member_002: "member_two" },
    participantPhotos: { member_001: "", member_002: "" },
    lastMessage: "",
    lastMessageAt: fixedTime,
    unreadCounts: { member_001: 0, member_002: 0 },
    createdAt: fixedTime,
    hiddenBy: [],
    pinnedBy: [],
    mutedBy: []
  };
}

async function seedConversationForState() {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "conversations", "member_001_member_002"), {
      ...validConversationData(),
      unreadCounts: { member_001: 2, member_002: 3 }
    });
    await setDoc(doc(db, "conversations", "member_001_member_002", "messages", "message_123"), {
      senderId: "member_002",
      receiverId: "member_001",
      type: "text",
      text: "A real message",
      createdAt: fixedTime
    });
  });
}

test("a participant can create a conversation using the approved schema", async () => {
  await seedConversationProfiles();
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertSucceeds(setDoc(
    doc(db, "conversations", "member_001_member_002"),
    validConversationData()
  ));
});

test("a participant cannot add privileged or unexpected conversation fields", async () => {
  await seedConversationProfiles();
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(setDoc(
    doc(db, "conversations", "member_001_member_002"),
    { ...validConversationData(), isAdmin: true }
  ));
});

test("a participant can mark only their own unread count as read", async () => {
  await seedConversationForState();
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertSucceeds(updateDoc(
    doc(db, "conversations", "member_001_member_002"),
    { "unreadCounts.member_001": 0 }
  ));
  await assertFails(updateDoc(
    doc(db, "conversations", "member_001_member_002"),
    { "unreadCounts.member_002": 0 }
  ));
});

test("a sender can increment the other participant's unread count by exactly one", async () => {
  await seedConversationForState();
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertSucceeds(updateDoc(
    doc(db, "conversations", "member_001_member_002"),
    { "unreadCounts.member_002": increment(1) }
  ));
  await assertFails(updateDoc(
    doc(db, "conversations", "member_001_member_002"),
    { "unreadCounts.member_001": increment(1) }
  ));
});

test("a participant can hide a conversation only for themselves", async () => {
  await seedConversationForState();
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertSucceeds(updateDoc(
    doc(db, "conversations", "member_001_member_002"),
    { hiddenBy: arrayUnion("member_001") }
  ));
  await assertFails(updateDoc(
    doc(db, "conversations", "member_001_member_002"),
    { hiddenBy: arrayUnion("member_002") }
  ));
});

test("a participant can toggle their own pinned and muted state only", async () => {
  await seedConversationForState();
  const db = testEnv.authenticatedContext("member_001").firestore();
  const ref = doc(db, "conversations", "member_001_member_002");
  await assertSucceeds(updateDoc(ref, { pinnedBy: arrayUnion("member_001") }));
  await assertFails(updateDoc(ref, { mutedBy: arrayUnion("member_002") }));
});

test("a participant can pin an existing message with a constrained preview", async () => {
  await seedConversationForState();
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertSucceeds(updateDoc(
    doc(db, "conversations", "member_001_member_002"),
    {
      pinnedMessage: {
        id: "message_123",
        text: "A real message",
        senderId: "member_002"
      }
    }
  ));
  await assertFails(updateDoc(
    doc(db, "conversations", "member_001_member_002"),
    {
      pinnedMessage: {
        id: "message_123",
        text: "A real message",
        senderId: "member_002",
        isAdmin: true
      }
    }
  ));
});


// Private message creation must match the app's supported message schema and
// per-type media limits. The media Worker still validates actual uploaded bytes.
function privateTextMessage(overrides = {}) {
  return {
    senderId: "member_001",
    receiverId: "member_002",
    conversationId: "member_001_member_002",
    type: "text",
    text: "Hello",
    createdAt: fixedTime,
    replyTo: null,
    ...overrides
  };
}

function privateMediaMessage(type, mimeType, fileSize, overrides = {}) {
  return {
    senderId: "member_001",
    receiverId: "member_002",
    conversationId: "member_001_member_002",
    type,
    text: "",
    createdAt: fixedTime,
    mediaKey: "messages/member_001_member_002/member_001/media/object_001",
    fileName: "attachment",
    fileSize,
    mimeType,
    replyTo: null,
    ...overrides
  };
}

test("a conversation participant can send a valid private text message", async () => {
  await seedConversationForState();
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertSucceeds(setDoc(
    doc(db, "conversations", "member_001_member_002", "messages", "text_001"),
    privateTextMessage()
  ));
});

test("a reel-share text message may omit optional conversation metadata", async () => {
  await seedConversationForState();
  const db = testEnv.authenticatedContext("member_001").firestore();
  const message = privateTextMessage({
    conversationId: undefined,
    replyTo: undefined,
    text: "A reel link"
  });
  delete message.conversationId;
  delete message.replyTo;
  await assertSucceeds(setDoc(
    doc(db, "conversations", "member_001_member_002", "messages", "reel_share_001"),
    message
  ));
});

for (const [type, mimeType, size] of [
  ["image", "image/jpeg", 10 * 1024 * 1024],
  ["video", "video/mp4", 40 * 1024 * 1024],
  ["audio", "audio/mpeg", 18 * 1024 * 1024],
  ["voice", "audio/webm", 5 * 1024 * 1024],
  ["document", "application/pdf", 10 * 1024 * 1024]
]) {
  test(`a participant can send a valid private ${type} message`, async () => {
    await seedConversationForState();
    const db = testEnv.authenticatedContext("member_001").firestore();
    await assertSucceeds(setDoc(
      doc(db, "conversations", "member_001_member_002", "messages", `media_${type}`),
      privateMediaMessage(type, mimeType, size)
    ));
  });
}

test("private image messages cannot exceed 15 MB", async () => {
  await seedConversationForState();
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(setDoc(
    doc(db, "conversations", "member_001_member_002", "messages", "image_large"),
    privateMediaMessage("image", "image/jpeg", 15 * 1024 * 1024 + 1)
  ));
});

test("private video messages cannot exceed 50 MB", async () => {
  await seedConversationForState();
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(setDoc(
    doc(db, "conversations", "member_001_member_002", "messages", "video_large"),
    privateMediaMessage("video", "video/mp4", 50 * 1024 * 1024 + 1)
  ));
});

test("private audio messages cannot exceed 20 MB", async () => {
  await seedConversationForState();
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(setDoc(
    doc(db, "conversations", "member_001_member_002", "messages", "audio_large"),
    privateMediaMessage("audio", "audio/mpeg", 20 * 1024 * 1024 + 1)
  ));
});

test("private documents must use an allowed MIME type", async () => {
  await seedConversationForState();
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(setDoc(
    doc(db, "conversations", "member_001_member_002", "messages", "document_bad_type"),
    privateMediaMessage("document", "application/x-executable", 1024)
  ));
});

test("private message media MIME type must match the declared message type", async () => {
  await seedConversationForState();
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(setDoc(
    doc(db, "conversations", "member_001_member_002", "messages", "image_bad_mime"),
    privateMediaMessage("image", "video/mp4", 1024)
  ));
});

test("private messages reject unexpected fields", async () => {
  await seedConversationForState();
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(setDoc(
    doc(db, "conversations", "member_001_member_002", "messages", "forged_message"),
    privateTextMessage({ isAdmin: true })
  ));
});

test("private messages cannot be sent as another participant", async () => {
  await seedConversationForState();
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(setDoc(
    doc(db, "conversations", "member_001_member_002", "messages", "forged_sender"),
    privateTextMessage({ senderId: "member_002" })
  ));
});

test("reply references must belong to the same conversation and use approved fields", async () => {
  await seedConversationForState();
  const db = testEnv.authenticatedContext("member_001").firestore();
  const validReply = {
    id: "message_123",
    conversationId: "member_001_member_002",
    text: "A real message",
    senderId: "member_002",
    type: "text",
    fileName: "",
    mediaKey: "",
    mimeType: ""
  };
  await assertSucceeds(setDoc(
    doc(db, "conversations", "member_001_member_002", "messages", "reply_valid"),
    privateTextMessage({ replyTo: validReply })
  ));
  await assertFails(setDoc(
    doc(db, "conversations", "member_001_member_002", "messages", "reply_other_chat"),
    privateTextMessage({
      replyTo: { ...validReply, conversationId: "another_conversation" }
    })
  ));
  await assertFails(setDoc(
    doc(db, "conversations", "member_001_member_002", "messages", "reply_extra_field"),
    privateTextMessage({
      replyTo: { ...validReply, isAdmin: true }
    })
  ));
});


// Retired top-level collections must not retain broad client write paths.
for (const collectionName of ["comments", "likes", "bookmarks"]) {
  test(`legacy root-level ${collectionName} records are read-only to clients`, async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), collectionName, "legacy_001"), {
        uid: "member_001",
        userId: "member_001",
        text: "Legacy record"
      });
    });
    const db = testEnv.authenticatedContext("member_001").firestore();
    const ref = doc(db, collectionName, "legacy_001");
    if (collectionName === "bookmarks") {
      await assertFails(getDoc(ref));
    } else {
      await assertSucceeds(getDoc(ref));
    }
    await assertFails(setDoc(doc(db, collectionName, "new_legacy"), {
      uid: "member_001",
      text: "Forged"
    }));
    await assertFails(updateDoc(ref, { text: "Modified" }));
    await assertFails(deleteDoc(ref));
  });
}

test("legacy top-level private messages are denied to clients", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "messages", "legacy_message_001"), {
      senderId: "member_001",
      receiverId: "member_002",
      text: "Old message",
      type: "text"
    });
  });
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(getDoc(doc(db, "messages", "legacy_message_001")));
  await assertFails(setDoc(doc(db, "messages", "forged_legacy_message"), {
    senderId: "member_001",
    receiverId: "member_002",
    text: "Forged",
    type: "text"
  }));
});

test("clients can read and delete only their own trusted notifications", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "notifications", "notification_001"), {
      userId: "member_001",
      title: "Test",
      body: "Notification"
    });
  });
  const db = testEnv.authenticatedContext("member_001").firestore();
  const ref = doc(db, "notifications", "notification_001");
  await assertSucceeds(getDoc(ref));
  await assertFails(setDoc(doc(db, "notifications", "forged_notification"), {
    userId: "member_001",
    title: "Forged notification"
  }));
  await assertFails(updateDoc(ref, { title: "Changed" }));
  await assertSucceeds(deleteDoc(ref));
});


test("client report submissions are denied; users can read only their own report records", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "reports", "report_001"), {
      uid: "member_001",
      reason: "spam",
      description: "Test report"
    });
  });
  const ownerDb = testEnv.authenticatedContext("member_001").firestore();
  const outsiderDb = testEnv.authenticatedContext("member_002").firestore();
  const ownerRef = doc(ownerDb, "reports", "report_001");
  await assertSucceeds(getDoc(ownerRef));
  await assertFails(getDoc(doc(outsiderDb, "reports", "report_001")));
  await assertFails(setDoc(doc(ownerDb, "reports", "forged_report"), {
    uid: "member_001",
    reason: "fake"
  }));
  await assertFails(updateDoc(ownerRef, { reason: "changed" }));
  await assertFails(deleteDoc(ownerRef));
});


// Social content creation is client-side, so initial counters and all
// accepted metadata must be validated at the Firestore boundary.
function validTextPost() {
  return {
    uid: "member_001",
    authorName: "Member One",
    username: "member_one",
    avatar: "",
    text: "A short post",
    mediaUrl: "",
    mediaKey: "",
    mediaType: "",
    mediaStorage: "",
    videoId: "",
    libraryId: "",
    thumbnailUrl: "",
    likes: [],
    likeCount: 0,
    commentCount: 0,
    createdAt: fixedTime
  };
}

function validStory() {
  return {
    uid: "member_001",
    authorName: "Member One",
    username: "member_one",
    avatar: "",
    mediaUrl: "https://example.com/story.jpg",
    mediaKey: "stories/member_001/story_object",
    mediaType: "image",
    mediaStorage: "r2",
    videoId: "",
    libraryId: "",
    thumbnailUrl: "",
    fileName: "story.jpg",
    fileSize: 2 * 1024 * 1024,
    createdAt: fixedTime,
    expiresAt: Timestamp.fromMillis(1800000000000 + 86400000)
  };
}

function validReel() {
  return {
    uid: "member_001",
    userId: "member_001",
    displayName: "Member One",
    username: "member_one",
    photoURL: "",
    caption: "A short caption",
    videoId: "video_12345678",
    videoUrl: "https://cdn.example.com/video.mp4",
    iframeUrl: "https://player.example.com/embed/video_12345678",
    libraryId: "839780",
    cdnHostname: "cdn.example.com",
    videoDuration: 60,
    videoSize: 10 * 1024 * 1024,
    videoStatus: "processing",
    feedHidden: false,
    likes: 0,
    commentsCount: 0,
    createdAt: fixedTime
  };
}

test("a member can create a valid text post", async () => {
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertSucceeds(setDoc(doc(db, "posts", "post_text_001"), validTextPost()));
});

test("a member cannot seed forged post counters or moderation fields", async () => {
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(setDoc(doc(db, "posts", "post_forged_001"), {
    ...validTextPost(),
    likeCount: 9999,
    moderationStatus: "approved"
  }));
});

test("a member can create a valid story with bounded media metadata", async () => {
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertSucceeds(setDoc(doc(db, "stories", "story_valid_001"), validStory()));
});

test("a member cannot create an oversized story or assign moderation fields", async () => {
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(setDoc(doc(db, "stories", "story_large_001"), {
    ...validStory(),
    fileSize: 50 * 1024 * 1024 + 1
  }));
  await assertFails(setDoc(doc(db, "stories", "story_forged_001"), {
    ...validStory(),
    moderationStatus: "approved"
  }));
});

test("a member can create a valid processing Reel with zero initial counters", async () => {
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertSucceeds(setDoc(doc(db, "reels", "reel_valid_001"), validReel()));
});

test("a member cannot forge Reel counters, visibility, or processing state", async () => {
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(setDoc(doc(db, "reels", "reel_forged_001"), {
    ...validReel(),
    likes: 1000,
    feedHidden: true
  }));
  await assertFails(setDoc(doc(db, "reels", "reel_state_001"), {
    ...validReel(),
    videoStatus: "ready"
  }));
});


test("user documents may initialize trusted counters only at zero", async () => {
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertSucceeds(setDoc(doc(db, "users", "member_001"), {
    uid: "member_001",
    points: 0,
    postCount: 0,
    followersCount: 0,
    followingCount: 0
  }));
  const secondDb = testEnv.authenticatedContext("member_002").firestore();
  await assertFails(setDoc(doc(secondDb, "users", "member_002"), {
    uid: "member_002",
    points: 50000,
    postCount: 900,
    followersCount: 100000
  }));
});

test("users cannot alter trusted counters after account creation", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "users", "member_001"), {
      uid: "member_001",
      points: 0,
      postCount: 0,
      followersCount: 0,
      followingCount: 0
    });
  });
  const db = testEnv.authenticatedContext("member_001").firestore();
  const ref = doc(db, "users", "member_001");
  await assertFails(updateDoc(ref, { points: 9999 }));
  await assertFails(updateDoc(ref, { postCount: 999 }));
  await assertFails(updateDoc(ref, { followersCount: 999 }));
});


test("an account can atomically claim its first username across all profile indexes", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "users", "member_001"), {
      uid: "member_001",
      username: "",
      usernameLower: "",
      displayName: "Member One"
    });
    await setDoc(doc(db, "publicProfiles", "member_001"), {
      uid: "member_001",
      username: "",
      displayName: "Member One"
    });
  });

  const db = testEnv.authenticatedContext("member_001").firestore();
  const batch = writeBatch(db);
  batch.set(doc(db, "usernames", "new_member_001"), {
    uid: "member_001",
    username: "new_member_001",
    createdAt: fixedTime
  });
  batch.update(doc(db, "users", "member_001"), {
    username: "new_member_001",
    usernameLower: "new_member_001"
  });
  batch.set(doc(db, "publicProfiles", "member_001"), {
    username: "new_member_001",
    usernameLower: "new_member_001"
  }, { merge: true });
  await assertSucceeds(batch.commit());
});

test("a public profile cannot change an already claimed username", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "users", "member_001"), {
      uid: "member_001",
      username: "member_001",
      usernameLower: "member_001"
    });
    await setDoc(doc(db, "usernames", "member_001"), {
      uid: "member_001",
      username: "member_001"
    });
    await setDoc(doc(db, "publicProfiles", "member_001"), {
      uid: "member_001",
      username: "member_001",
      usernameLower: "member_001"
    });
  });
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(updateDoc(doc(db, "publicProfiles", "member_001"), {
    username: "another_name",
    usernameLower: "another_name"
  }));
});

test("a member may initialize an unverified public profile without self-verifying", async () => {
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertSucceeds(setDoc(doc(db, "publicProfiles", "member_001"), {
    uid: "member_001",
    displayName: "Member",
    verified: false
  }));
});


test("Community discovery groups use their isolated, constrained schema", async () => {
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertSucceeds(setDoc(doc(db, "communityGroups", "community_group_001"), {
    name: "Local Study Circle",
    description: "A small community group.",
    category: "Learning",
    creatorId: "member_001",
    creatorName: "Member One",
    members: ["member_001"],
    memberCount: 1,
    createdAt: fixedTime
  }));
});

test("Community groups cannot be created with forged members or counts", async () => {
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(setDoc(doc(db, "communityGroups", "community_group_forged"), {
    name: "Forged Group",
    description: "A test group.",
    category: "Learning",
    creatorId: "member_001",
    creatorName: "Member One",
    members: ["member_001", "member_002"],
    memberCount: 500,
    createdAt: fixedTime
  }));
});

test("Community group owners cannot directly modify group records", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "communityGroups", "community_group_002"), {
      name: "Existing Group",
      description: "A test group.",
      category: "Learning",
      creatorId: "member_001",
      creatorName: "Member One",
      members: ["member_001"],
      memberCount: 1,
      createdAt: fixedTime
    });
  });
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(updateDoc(doc(db, "communityGroups", "community_group_002"), {
    memberCount: 2
  }));
});


test("group messages reject unexpected privileged fields", async () => {
  await seedGroupForMediaTests();
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(setDoc(
    doc(db, "groups", "group_media_001", "messages", "forged_group_message"),
    {
      senderId: "member_001",
      senderName: "Member One",
      type: "text",
      text: "A message",
      createdAt: fixedTime,
      admin: true
    }
  ));
});


test("legacy direct-call documents remain denied until a trusted call service exists", async () => {
  const callerDb = testEnv.authenticatedContext("caller_001").firestore();
  const receiverDb = testEnv.authenticatedContext("receiver_001").firestore();
  await assertFails(setDoc(doc(callerDb, "calls", "direct_call_001"), {
    callerId: "caller_001",
    receiverId: "receiver_001",
    type: "audio",
    status: "calling",
    createdAt: fixedTime
  }));
  await assertFails(getDoc(doc(receiverDb, "calls", "direct_call_001")));
});


test("leaderboard aggregate records are read-only to clients", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "leaderboard", "member_001"), {
      uid: "member_001",
      points: 100,
      rank: 1
    });
  });
  const db = testEnv.authenticatedContext("member_001").firestore();
  const ref = doc(db, "leaderboard", "member_001");
  await assertSucceeds(getDoc(ref));
  await assertFails(setDoc(doc(db, "leaderboard", "member_002"), {
    uid: "member_002",
    points: 999999,
    rank: 1
  }));
  await assertFails(updateDoc(ref, { points: 999999, rank: 1 }));
  await assertFails(deleteDoc(ref));
});


test("members can control their own public profile privacy setting", async () => {
  const db = testEnv.authenticatedContext("member_001").firestore();
  const ref = doc(db, "publicProfiles", "member_001");
  await assertSucceeds(setDoc(ref, {
    uid: "member_001",
    displayName: "Private Member",
    isPrivate: true
  }));
  await assertSucceeds(updateDoc(ref, { isPrivate: false }));
});

test("clients cannot mark public profiles disabled, deleted, or verified", async () => {
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(setDoc(doc(db, "publicProfiles", "member_001"), {
    uid: "member_001",
    displayName: "Forged",
    disabled: true
  }));
  await assertFails(setDoc(doc(db, "publicProfiles", "member_001"), {
    uid: "member_001",
    displayName: "Forged",
    deleted: true
  }));
  await assertFails(setDoc(doc(db, "publicProfiles", "member_001"), {
    uid: "member_001",
    displayName: "Forged",
    verified: true
  }));
});

test("user documents are readable only by their owner", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "users", "member_001"), {
      uid: "member_001",
      email: "private@example.com",
      displayName: "Private Member"
    });
  });
  const ownerDb = testEnv.authenticatedContext("member_001").firestore();
  const otherDb = testEnv.authenticatedContext("member_002").firestore();
  await assertSucceeds(getDoc(doc(ownerDb, "users", "member_001")));
  await assertFails(getDoc(doc(otherDb, "users", "member_001")));
});


test("conversation parents cannot be deleted by either participant", async () => {
  await seedConversationForState();
  const ownerDb = testEnv.authenticatedContext("member_001").firestore();
  const otherDb = testEnv.authenticatedContext("member_002").firestore();
  await assertFails(deleteDoc(doc(ownerDb, "conversations", "member_001_member_002")));
  await assertFails(deleteDoc(doc(otherDb, "conversations", "member_001_member_002")));
});


test("private message documents cannot be permanently deleted by clients", async () => {
  await seedConversationForState();
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(deleteDoc(doc(
    db,
    "conversations",
    "member_001_member_002",
    "messages",
    "message_123"
  )));
});


test("public profiles cannot display an unreserved non-empty username", async () => {
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(setDoc(doc(db, "publicProfiles", "member_001"), {
    uid: "member_001",
    username: "someone_else"
  }));
  await assertSucceeds(setDoc(doc(db, "publicProfiles", "member_001"), {
    uid: "member_001",
    username: ""
  }));
});


test("anonymous prayer requests do not publish the requester UID", async () => {
  const db = testEnv.authenticatedContext("member_001").firestore();
  const ref = doc(db, "ikhwahPrayerRequests", "anonymous_001");
  await assertSucceeds(setDoc(ref, {
    requesterName: "",
    isAnonymous: true,
    requestText: "Please make dua for my family.",
    status: "open",
    prayerCount: 0,
    prayedBy: [],
    createdAt: fixedTime
  }));
  const snapshot = await getDoc(ref);
  if (snapshot.data().requesterUid !== undefined) {
    throw new Error("Anonymous request exposed requesterUid.");
  }
});

test("anonymous prayer requests cannot include a requester UID", async () => {
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(setDoc(doc(db, "ikhwahPrayerRequests", "anonymous_forged"), {
    requesterUid: "member_001",
    requesterName: "",
    isAnonymous: true,
    requestText: "Please make dua for my family.",
    status: "open",
    prayerCount: 0,
    prayedBy: [],
    createdAt: fixedTime
  }));
});

test("non-anonymous prayer requests must identify their authenticated owner", async () => {
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertSucceeds(setDoc(doc(db, "ikhwahPrayerRequests", "named_001"), {
    requesterUid: "member_001",
    requesterName: "Member One",
    isAnonymous: false,
    requestText: "Please make dua for my family.",
    status: "open",
    prayerCount: 0,
    prayedBy: [],
    createdAt: fixedTime
  }));
  await assertFails(setDoc(doc(db, "ikhwahPrayerRequests", "named_forged"), {
    requesterUid: "member_002",
    requesterName: "Member Two",
    isAnonymous: false,
    requestText: "Please make dua for my family.",
    status: "open",
    prayerCount: 0,
    prayedBy: [],
    createdAt: fixedTime
  }));
});


test("user documents reject additional privilege and subscription fields", async () => {
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(setDoc(doc(db, "users", "member_001"), {
    uid: "member_001",
    isStaff: true
  }));
  await assertFails(setDoc(doc(db, "users", "member_001"), {
    uid: "member_001",
    subscriptionTier: "premium"
  }));
});

test("users cannot change verification, moderation, or billing status fields", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "users", "member_001"), {
      uid: "member_001",
      email: "member@example.com",
      verified: false,
      moderationStatus: "normal",
      subscriptionTier: "free",
      emailVerified: false
    });
  });
  const db = testEnv.authenticatedContext("member_001").firestore();
  const ref = doc(db, "users", "member_001");
  await assertFails(updateDoc(ref, { verified: true }));
  await assertFails(updateDoc(ref, { moderationStatus: "approved" }));
  await assertFails(updateDoc(ref, { subscriptionTier: "premium" }));
  await assertFails(updateDoc(ref, { emailVerified: true }));
});

test("users cannot directly delete their account document", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "users", "member_001"), {
      uid: "member_001"
    });
  });
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(deleteDoc(doc(db, "users", "member_001")));
});


test("privateUsers records are owner-readable and never client-writable", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "privateUsers", "member_001"), {
      uid: "member_001",
      email: "private@example.com",
      privatePreference: "value"
    });
  });
  const ownerDb = testEnv.authenticatedContext("member_001").firestore();
  const otherDb = testEnv.authenticatedContext("member_002").firestore();
  const ownerRef = doc(ownerDb, "privateUsers", "member_001");
  await assertSucceeds(getDoc(ownerRef));
  await assertFails(getDoc(doc(otherDb, "privateUsers", "member_001")));
  await assertFails(setDoc(doc(ownerDb, "privateUsers", "member_001"), {
    uid: "member_001",
    email: "changed@example.com"
  }));
});


test("users collection enumeration is denied even to a signed-in owner", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "users", "member_001"), { uid: "member_001" });
    await setDoc(doc(db, "users", "member_002"), { uid: "member_002" });
    await setDoc(doc(db, "publicProfiles", "member_001"), {
      uid: "member_001",
      displayName: "Member One"
    });
    await setDoc(doc(db, "publicProfiles", "member_002"), {
      uid: "member_002",
      displayName: "Member Two"
    });
  });
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(getDocs(collection(db, "users")));
  await assertSucceeds(getDocs(collection(db, "publicProfiles")));
});


test("legacy top-level direct calls remain denied by default", async () => {
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(setDoc(doc(db, "calls", "call_12345678"), {
    callerId: "member_001",
    receiverId: "member_002",
    type: "audio",
    status: "calling",
    createdAt: fixedTime
  }));
});


async function seedConversationProfiles(options = {}) {
  const first = {
    uid: "member_001",
    displayName: "Member One",
    username: "member_one",
    avatar: "",
    photoURL: "",
    disabled: false,
    deleted: false,
    ...options.first
  };
  const second = {
    uid: "member_002",
    displayName: "Member Two",
    username: "member_two",
    avatar: "",
    photoURL: "",
    disabled: false,
    deleted: false,
    ...options.second
  };
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    if (options.omitFirst !== true) {
      await setDoc(doc(db, "publicProfiles", "member_001"), first);
    }
    if (options.omitSecond !== true) {
      await setDoc(doc(db, "publicProfiles", "member_002"), second);
    }
  });
}

function validConversationPayload() {
  return {
    participants: ["member_001", "member_002"],
    participantNames: {
      member_001: "Member One",
      member_002: "Member Two"
    },
    participantUsernames: {
      member_001: "member_one",
      member_002: "member_two"
    },
    participantPhotos: {
      member_001: "",
      member_002: ""
    },
    lastMessage: "",
    lastMessageAt: fixedTime,
    unreadCounts: {
      member_001: 0,
      member_002: 0
    },
    createdAt: fixedTime,
    hiddenBy: [],
    pinnedBy: [],
    mutedBy: []
  };
}

test("conversation creation requires canonical participants and matching public profiles", async () => {
  await seedConversationProfiles();
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertSucceeds(setDoc(
    doc(db, "conversations", "member_001_member_002"),
    validConversationPayload()
  ));
});

test("conversation creation rejects forged participant display names", async () => {
  await seedConversationProfiles();
  const db = testEnv.authenticatedContext("member_001").firestore();
  const payload = validConversationPayload();
  payload.participantNames.member_002 = "Impersonated Name";
  await assertFails(setDoc(
    doc(db, "conversations", "member_001_member_002"),
    payload
  ));
});

test("conversation creation rejects reversed duplicate participant ordering", async () => {
  await seedConversationProfiles();
  const db = testEnv.authenticatedContext("member_001").firestore();
  const payload = validConversationPayload();
  payload.participants = ["member_002", "member_001"];
  await assertFails(setDoc(
    doc(db, "conversations", "member_002_member_001"),
    payload
  ));
});

test("conversation creation rejects missing or disabled public profiles", async () => {
  await seedConversationProfiles({ omitSecond: true });
  const db = testEnv.authenticatedContext("member_001").firestore();
  await assertFails(setDoc(
    doc(db, "conversations", "member_001_member_002"),
    validConversationPayload()
  ));

  await seedConversationProfiles({
    second: { disabled: true }
  });
  await assertFails(setDoc(
    doc(db, "conversations", "member_001_member_002"),
    validConversationPayload()
  ));
});


test("conversation creation rejects forged usernames and profile photos", async () => {
  await seedConversationProfiles();
  const db = testEnv.authenticatedContext("member_001").firestore();

  const forgedUsername = validConversationPayload();
  forgedUsername.participantUsernames.member_002 = "admin_support";
  await assertFails(setDoc(
    doc(db, "conversations", "member_001_member_002"),
    forgedUsername
  ));

  const forgedPhoto = validConversationPayload();
  forgedPhoto.participantPhotos.member_002 = "https://attacker.example/avatar.png";
  await assertFails(setDoc(
    doc(db, "conversations", "member_001_member_002"),
    forgedPhoto
  ));
});

// BLOCK RELATIONSHIPS — ownership, visibility, and follow prevention.
test("a block can be created only by its owner and is visible only to the two involved accounts", async () => {
  const blockerDb = testEnv.authenticatedContext("member_001").firestore();
  const blockedDb = testEnv.authenticatedContext("member_002").firestore();
  const outsiderDb = testEnv.authenticatedContext("member_003").firestore();
  const blockRef = doc(blockerDb, "blocks", "member_001", "users", "member_002");

  await assertSucceeds(setDoc(blockRef, {
    uid: "member_002",
    createdAt: fixedTime
  }));

  await assertSucceeds(getDoc(blockRef));
  await assertSucceeds(getDoc(doc(blockedDb, "blocks", "member_001", "users", "member_002")));
  await assertFails(getDoc(doc(outsiderDb, "blocks", "member_001", "users", "member_002")));

  await assertFails(getDocs(collection(blockedDb, "blocks", "member_001", "users")));
  await assertSucceeds(getDocs(collection(blockerDb, "blocks", "member_001", "users")));
});

test("a member cannot create a block under another member's identity or block themselves", async () => {
  const attackerDb = testEnv.authenticatedContext("member_002").firestore();
  await assertFails(setDoc(
    doc(attackerDb, "blocks", "member_001", "users", "member_003"),
    { uid: "member_003", createdAt: fixedTime }
  ));
  await assertFails(setDoc(
    doc(attackerDb, "blocks", "member_002", "users", "member_002"),
    { uid: "member_002", createdAt: fixedTime }
  ));
});

for (const [blockerUid, blockedUid] of [
  ["member_001", "member_002"],
  ["member_002", "member_001"]
]) {
  test(`a follow is denied when either side has blocked the other (${blockerUid} -> ${blockedUid})`, async () => {
    await seedUser("member_001");
    await seedUser("member_002");

    const blockerDb = testEnv.authenticatedContext(blockerUid).firestore();
    await assertSucceeds(setDoc(
      doc(blockerDb, "blocks", blockerUid, "users", blockedUid),
      { uid: blockedUid, createdAt: fixedTime }
    ));

    const followerDb = testEnv.authenticatedContext("member_001").firestore();
    await assertFails(setDoc(
      doc(followerDb, "follows", "member_001", "following", "member_002"),
      {
        followerUid: "member_001",
        followingUid: "member_002",
        createdAt: fixedTime
      }
    ));
  });
}

// Group membership authorization: a group document is the authority for access.
// These tests exercise direct reads and attempts to forge membership/admin state.
async function seedAuthorizationGroup() {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "groups", "group_auth_001"), {
      name: "Authorization Test Group",
      photoKey: "",
      createdBy: "member_001",
      adminIds: ["member_001"],
      memberIds: ["member_001", "member_002"],
      createdAt: fixedTime,
      updatedAt: fixedTime,
      lastMessage: "",
      lastMessageAt: fixedTime,
      lastSenderId: "member_001"
    });
    await setDoc(doc(context.firestore(), "groups", "group_auth_001", "messages", "existing_message"), {
      senderId: "member_001",
      type: "text",
      text: "Private group message",
      createdAt: fixedTime
    });
  });
}

test("only current group members can read a group and its messages", async () => {
  await seedAuthorizationGroup();
  const memberDb = testEnv.authenticatedContext("member_002").firestore();
  const outsiderDb = testEnv.authenticatedContext("member_003").firestore();
  const anonymousDb = testEnv.unauthenticatedContext().firestore();

  await assertSucceeds(getDoc(doc(memberDb, "groups", "group_auth_001")));
  await assertSucceeds(getDoc(doc(memberDb, "groups", "group_auth_001", "messages", "existing_message")));
  await assertFails(getDoc(doc(outsiderDb, "groups", "group_auth_001")));
  await assertFails(getDoc(doc(outsiderDb, "groups", "group_auth_001", "messages", "existing_message")));
  await assertFails(getDoc(doc(anonymousDb, "groups", "group_auth_001")));
});

test("a regular group member cannot change membership, promote admins, or edit admin-only metadata", async () => {
  await seedAuthorizationGroup();
  const memberDb = testEnv.authenticatedContext("member_002").firestore();
  const groupRef = doc(memberDb, "groups", "group_auth_001");

  await assertFails(updateDoc(groupRef, {
    memberIds: ["member_001", "member_002", "member_003"],
    updatedAt: fixedTime
  }));
  await assertFails(updateDoc(groupRef, {
    adminIds: ["member_001", "member_002"],
    updatedAt: fixedTime
  }));
  await assertFails(updateDoc(groupRef, {
    name: "Hijacked Group",
    photoKey: "",
    updatedAt: fixedTime
  }));
  await assertFails(deleteDoc(groupRef));
});

test("a group admin can remove a member but cannot silently promote another admin", async () => {
  await seedAuthorizationGroup();
  const adminDb = testEnv.authenticatedContext("member_001").firestore();
  const groupRef = doc(adminDb, "groups", "group_auth_001");

  await assertSucceeds(updateDoc(groupRef, {
    memberIds: ["member_001"],
    updatedAt: fixedTime
  }));
  await assertFails(updateDoc(groupRef, {
    adminIds: ["member_001", "member_003"],
    updatedAt: fixedTime
  }));
});

test("a removed group member immediately loses access to the group and its messages", async () => {
  await seedAuthorizationGroup();
  const adminDb = testEnv.authenticatedContext("member_001").firestore();
  await assertSucceeds(updateDoc(doc(adminDb, "groups", "group_auth_001"), {
    memberIds: ["member_001"],
    updatedAt: fixedTime
  }));

  const removedDb = testEnv.authenticatedContext("member_002").firestore();
  await assertFails(getDoc(doc(removedDb, "groups", "group_auth_001")));
  await assertFails(getDoc(doc(removedDb, "groups", "group_auth_001", "messages", "existing_message")));
});
