# Phase 1 Security Audit — User Profile Privacy Migration

Status: **Audit and migration in progress — no Firebase deployment**

Branch: `firebase-rules-pipeline`

## Release policy: one complete ruleset, not partial production changes

The production Firestore rules will remain unchanged while this migration is being built. The `publicProfiles` and `privateUsers` rules currently present on this branch are migration scaffolding only.

The final cutover must be a single coordinated release containing:
- the complete corrected Firestore rules file;
- every required app read/write migration;
- trusted backfill tooling and a verified backfill report;
- emulator tests covering both allowed and denied operations;
- a tested rollback plan and deployment checklist.

Do not deploy an intermediate version of these rules to production. Do not make the legacy `users/{uid}` collection owner-only until all cross-user readers and writers have moved and the full release has passed validation.

## Why this migration is required

The current `users/{uid}` document combines public profile information, private account settings, activity/progress data, and security-sensitive fields. The current rules allow signed-in users to read other users' documents. Tightening that collection to owner-only immediately would break several existing IQRANIX features.

The correct fix is a staged engineering migration on the security branch, followed by one final coordinated production rules deployment.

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
| `call-service.js` | Reads caller/receiver user documents for call setup and identity | Move public caller/callee identity reads to `publicProfiles`; inspect all call writes and notification dependencies |

### Confirmed username inconsistency

`create-username.js` currently uses a Firestore transaction to reserve `usernames/{username}` and update `users/{uid}`. This is the preferred atomic pattern and must be extended to include the public profile.

`community.js` contains a second username path that queries `users` for a duplicate and then directly updates `users/{uid}`. It does not atomically reserve `usernames/{username}`. This path must be replaced with the same shared, transaction-safe username claim flow. Both entry points must use one canonical implementation so they cannot drift.

The final transaction must read all relevant documents before writing, verify the username reservation, prevent overwriting a completed profile, and write the legacy and new profile documents consistently during the transition.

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

Client writes remain disabled in the current scaffold until each private field has a verified schema and matching tests. The final release must either provide validated owner-only writes for each required client preference or route those writes through a trusted backend. Do not silently break existing preferences.

### `users/{uid}` (legacy transition)

Keep existing consumers working during migration. Do not switch this collection to owner-only until:
1. every cross-user read has been moved;
2. every profile write updates the correct public/private document safely;
3. a trusted backfill has populated public profiles for existing accounts;
4. emulator tests verify both allowed and denied cases;
5. old and new app versions have a safe compatibility strategy;
6. the complete production migration and rollback plan are reviewed.

## Required security properties

- A member can read only their own private account document.
- A member can update only explicitly permitted private preference fields.
- Public profiles expose only approved fields.
- A member can create/update their own public profile's editable fields, but cannot set `verified`, roles, moderation state, privileged permissions, or trusted counters.
- Username claims remain atomic across `users`, `publicProfiles`, and `usernames` during the migration.
- Admin privileges are determined by verified Firebase custom claims on trusted server endpoints, never by client-editable Firestore fields.
- Public profile queries must be paginated and must not require unrestricted reads of the legacy `users` collection.
- Every privileged write and moderation action must be authorized server-side; hiding admin UI is not authorization.
- Firestore rules must validate field allowlists, types, ownership, membership, and immutable identity fields for each collection.
- Cloudflare Workers must enforce media byte size/type, ownership, authorization, and rate limits; Firestore rules cannot inspect uploaded file bytes or provide general rate limiting.

## Validation baseline

Latest verified GitHub Actions run: [52419196352](https://github.com/iqranixapp-cyber/Iqranix.data/actions/runs/52419196352).

- Firestore emulator started successfully.
- **30 tests passed, 0 failed.**
- These tests cover the existing protected-field checks and the staged public/private profile boundaries.
- This is a passing baseline only; it does not certify the entire application or every Firestore collection as production-secure.

The CI log also reported dependency audit findings: 11 vulnerabilities after the repository's `npm ci`, and 33 after installing the separate emulator test tools (including 1 critical in that expanded temporary install). These findings need a separate dependency review. Do not run `npm audit fix --force` blindly or mix dependency upgrades into the Firestore migration without compatibility testing.

## Complete migration work remaining

1. Inventory every Firestore collection and every client read/write in the full repository, including admin, moderation, calls, notifications, groups, posts, reels, and prayer requests.
2. Inspect each Worker/API privileged endpoint and verify server-side authorization, validation, rate limiting, and safe error handling.
3. Define and document the final public/private profile schemas and all required app compatibility behavior.
4. Unify username registration and Community username setup into one atomic implementation; add emulator tests for collision, replay, ownership, and transaction consistency.
5. Migrate public identity reads and profile writes across Community, Account, Messages, Groups, Reels, Calls, and other consumers.
6. Implement trusted, resumable, auditable backfill tooling for existing users. Never run a client-side bulk migration.
7. Add tests for every final collection rule and important app operation, including negative authorization tests.
8. Run syntax checks, application tests, rules emulator tests, dependency/secret scans, and end-to-end test-project verification.
9. Verify old and new app versions can coexist during rollout or establish a controlled maintenance/cutover window.
10. Prepare one final complete rules file and one coordinated deployment/rollback checklist. Only then consider test-project deployment, followed by production deployment under eligible adult supervision.

## Deployment status

No Firestore rules have been deployed to either `iqranix` or `iqranix-test` by this audit. Production remains untouched.
