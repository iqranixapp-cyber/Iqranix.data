# Phase 1 Security Audit — User Profile Privacy Migration

Status: **Audit in progress — no production deployment**

Branch: `firebase-rules-pipeline`

## Why this migration is required

The current `users/{uid}` document combines public profile information, private account settings, activity/progress data, and security-sensitive fields. The current rules allow signed-in users to read other users' documents. Tightening that collection to owner-only immediately would break several existing IQRANIX features.

The correct fix is a staged migration: introduce a deliberately small public profile document, migrate app readers/writers, backfill existing profiles using a trusted server process, test, and only then restrict legacy user documents.

## Repository usage inventory

The following app files were inspected on the security branch. These references must be migrated or deliberately retained before changing cross-user read access.

| File | Current use of `users/{uid}` | Migration requirement |
|---|---|---|
| `account.js` | Reads own account; writes avatar, display name and bio; lists users for suggestions; counts all users | Own account stays private; suggestions and member count move to public-profile/query-backed sources |
| `community.js` | Reads/writes own profile; queries users by username; listens to first 100 users for Discover; listens to own profile; updates profile fields | Public lookups and Discover move to `publicProfiles`; own profile listener and edits split between public/private data |
| `messages.js` | Reads own profile/theme; reads target member profile; resolves blocked-member names/photos | Public member details move to `publicProfiles`; private theme remains owner-only |
| `group.js` | Reads own profile; lists users for member search; loads group member profiles | Member search and group-member display use public profiles |
| `reels.js` | Uses `users` as its user collection and watches verification data | Read public verification state from a server-managed public profile field or trusted endpoint |
| `ikhwah-network.js` | Reads own display name for a prayer request | Own profile read can remain private; public identity snapshot should use approved profile fields |
| `profile.js` | Reads and updates own display name and account progress | Keep private progress owner-only; public name/avatar fields sync to public profile |
| `create-username.js` | Reads own profile; checks username availability; updates own username | Username availability must use a controlled `usernames` index; public profile gets username after atomic claim |
| `login.js`, `login-android.js` | Read own profile to route after authentication | Own private profile read can remain owner-only |
| `call-service.js` | Contains user-document references; exact call paths need a dedicated follow-up inspection | Confirm what call UI reads before migration |

## Proposed document boundaries

### `publicProfiles/{uid}`

Only fields intended to be visible to other signed-in members, after validation:

- `uid`
- `username`, `usernameLower`
- `displayName` (and legacy display-name alias only if still required)
- `avatar` (and legacy photo alias only if still required)
- `bio`
- `verified` — readable publicly but writable only by trusted backend/admin tooling
- public counters only when maintained by trusted backend logic
- `createdAt` / `updatedAt` if the app needs them

Do **not** copy email addresses, phone numbers, private preferences, notification settings, device tokens, private activity/progress, fasting records, hidden conversations, block lists, or moderation notes.

### `privateUsers/{uid}`

Owner-only data such as:

- email and account contact details
- notification settings and device preferences
- Messages theme and private app preferences
- private progress/streak/reading records when not explicitly public
- account-specific settings and user-owned private subcollections

### `users/{uid}` (legacy transition)

Keep existing consumers working during migration. Do not switch this collection to owner-only until:
1. every cross-user read has been moved;
2. every profile write updates the correct public/private document safely;
3. a trusted backfill has populated public profiles for existing accounts;
4. emulator tests verify both allowed and denied cases;
5. the production migration and rollback plan are reviewed.

## Required security properties

- A member can read only their own private account document.
- A member can update only explicitly permitted private preference fields.
- Public profiles expose only approved fields.
- A member can create/update their own public profile's editable fields, but cannot set `verified`, roles, moderation state, privileged permissions, or trusted counters.
- Username claims remain atomic across `users`, `publicProfiles`, and `usernames` during the migration.
- Admin privileges are determined by verified Firebase custom claims on trusted server endpoints, never by client-editable Firestore fields.
- Public profile queries must be paginated and must not require unrestricted reads of the legacy `users` collection.

## Next implementation sequence

1. Finish and stabilize the existing emulator regression tests.
2. Inspect `call-service.js` and every remaining user-document access in the repository.
3. Add rules and tests for the new public/private collections without changing existing production behavior.
4. Migrate one feature at a time on the test branch: Discover/member search, Messages/group/reels public identity, then profile/account writes.
5. Create a trusted, resumable, auditable backfill process for existing users. Never run a client-side bulk migration.
6. Verify old and new app versions can coexist during rollout.
7. Only after verification, restrict legacy `users/{uid}` reads and remove obsolete public access.

## Current test status

The GitHub Actions workflow successfully installed the emulator and ran 24 tests. The latest completed run reported 23 passing and 1 failing. The remaining failure was the ordinary-profile-update fixture: the rules require a paired `usernames/{username}` record, which the fixture had not seeded. The fixture has since been corrected; the next run must confirm the correction.

No rules have been deployed to either Firebase project by this audit.
