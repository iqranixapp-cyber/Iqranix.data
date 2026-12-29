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
