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
  updateDoc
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

test("a member can create only their own approved public profile", async () => {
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
