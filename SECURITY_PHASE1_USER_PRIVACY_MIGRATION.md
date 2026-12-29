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


## Additional repository findings from the continued audit

The first inventory was not exhaustive. Further source inspection identified these additional dependencies:

| File | Confirmed use | Required migration |
|---|---|---|
| `member.js` | Live-reads another member's `users/{uid}` profile, checks private/disabled flags, and loads follower/following profiles from `users` | Move public profile reads to `publicProfiles`; design private-account visibility/access rules separately; do not expose private flags in the public profile |
| `search.js` | Reads current user's profile and queries `users` for suggestions and username-prefix search | Keep own private read owner-only; move suggestions and prefix search to a public profile or dedicated username index |
| `follow-service.js` | Reads both follower and target `users` documents inside a follow transaction | Rework existence/eligibility checks to use the appropriate public profile or trusted follow endpoint, while preserving block checks and atomic relationship creation |
| `notifications.js` | Reads and writes `notificationSettings` on `users/{uid}` | Move to a validated owner-only private settings document or retain a narrowly scoped, tested legacy write until cutover |
| `call-service.js` | Creates documents in top-level `calls` and reads caller/receiver `users` profiles | The inspected rules file has a `groupCalls` match but no top-level `calls` match. The current `calls` client flow therefore has no matching allow rule and falls through to default deny. Inspect the complete call lifecycle before designing a secure replacement; do not simply add a permissive rule |
| `messages.js` | Reads other users for direct-chat and blocked-member display; writes private Messages theme to own `users/{uid}` | Move identity reads to public profiles; move theme to private settings; retain conversation participant and block enforcement |
| `account.js` | Queries all `users` for suggestions and calls `getCountFromServer` on the collection | Replace with paginated public profile suggestions and a trusted/public aggregate count design; avoid unrestricted user enumeration |
| `group.js` | Searches `users` and loads member profiles | Use public profile data for member display; validate membership and admin changes in both client and rules |

### Other rule concerns to resolve before final release

- The current `users/{uid}` parent rule allows every signed-in member to read the full user document, including fields that may contain email or private account settings. This remains a release blocker until every cross-user consumer is migrated and the legacy document can be restricted.
- `ikhwahPrayerRequests` currently lets a signed-in member append themselves to `prayedBy` and increment the count under client rules. The rules constrain the update shape, but the client can still claim the action. Decide whether this is an informal community signal or a trusted metric; if trusted, move completion/counting to a server-authorized idempotent endpoint.
- Several social collections currently permit broad owner updates based mainly on `uid` equality. The final rules must use per-collection field allowlists and immutable ownership/identity checks so owners cannot alter moderation state, trusted counters, or server-managed metadata.
- The current group and message rules need regression tests for member removal, admin membership, message edits/recalls, blocked users, and attempts to add unexpected fields.
- The current CI run proves the 30 existing profile-focused tests pass. It does not yet test the full set of collections or the application flows above.

These findings are audit items, not authorization to loosen rules. Any missing rule must be designed from the actual client/server lifecycle and tested with both permitted and malicious operations.

## Deployment status

No Firestore rules have been deployed to either `iqranix` or `iqranix-test` by this audit. Production remains untouched.


## Direct-call lifecycle audit — confirmed release blocker

Inspected the complete client lifecycle in `call-service.js` on this branch.

### Current direct-call operations

| Operation | Client behavior | Required authorization |
|---|---|---|
| Start call | Reads `users/{receiverId}`, then creates `calls/{autoId}` with `callerId`, `receiverId`, `type`, `status: "calling"`, and `createdAt` | Caller must be authenticated; caller must not equal receiver; receiver must exist and be eligible; caller/receiver block relationship must be checked; strict field/type allowlist |
| Incoming listener | Queries `calls` where `receiverId == current uid` and `status == "calling"` | Query must only return calls addressed to the authenticated receiver |
| Accept | Receiver reads the call then changes status to `accepted` and adds `acceptedAt` | Only the intended receiver; only from `calling`; immutable caller/receiver/type |
| Reject | Receiver reads the call then changes status to `rejected` and adds `rejectedAt` | Only the intended receiver; only from `calling` |
| End | Either participant reads the call then changes status to `ended` and adds `endedAt` | Only caller or receiver; only valid active states; immutable participant identity |
| Missed | Receiver changes a still-calling call to `missed` and adds `missedAt` | Only intended receiver; only from `calling` |
| Read/get | Client reads a call by ID | Only caller or receiver |
| Live updates | Caller/receiver subscribe to the call document | Only caller or receiver |

### Rules gap

The current Firestore rules have a `groupCalls/{callId}` match, but **no top-level `calls/{callId}` match**. Direct-call client operations therefore fall through to the default deny rule. This is a confirmed client/rules mismatch, not evidence that direct calls currently work.

Do not fix this by adding a broad participant-write rule. The present client lifecycle has race conditions: it reads a call and then updates status in a separate request, so two competing status transitions may both pass a naive rule. The timeout listener also writes `status: "missed"` without a `missedAt` timestamp, while the explicit missed-call function adds one. These paths must be unified.

### Required safe design before final rules

- Choose one canonical call state machine and document allowed transitions.
- Make transitions atomic with a transaction or route them through a trusted callable/Worker endpoint that validates Firebase identity and call state server-side.
- Validate call IDs, participant IDs, call type, timestamps, and allowed keys; keep participant IDs and call type immutable.
- Enforce caller/receiver membership and block checks on creation, and participant-only reads/listens.
- Add expiry handling in the trusted backend or a validated idempotent transition; never let any signed-in user mark another user's call missed.
- Add emulator tests for outsider reads, outsider writes, forged caller/receiver IDs, self-calls, invalid call types, unexpected fields, accept/reject/end races, duplicate transitions, and blocked pairs.
- Review the LiveKit token/room issuance path separately: a Firestore call document must not itself grant room access. LiveKit tokens must be issued only after server-side authorization.

No call rules have been added. The missing match remains intentionally denied until the lifecycle is redesigned and tested.


## Group-call and LiveKit integration audit — additional findings

Inspected `messages-livekit.js` and the related group-call integration in `group.js`.

- Group and one-to-one LiveKit calls use the `groupCalls/{callId}` collection and nested `participants/{uid}` documents. This is distinct from the older direct-call service in `call-service.js`, which uses the currently unruled top-level `calls` collection.
- The browser requests a short-lived LiveKit credential from the `iqranix-livekit` Cloudflare Worker using a Firebase ID token in the Authorization header.
- The browser also calls the Worker `/remove` endpoint for participant removal. Firestore participant and call records are updated as part of the lifecycle.
- Group call discovery/listening, call status changes, participant state changes, and host removal all rely on the `groupCalls` and nested participant rules.
- Group calls are configured for a maximum of 10 participants in the client. The rules currently permit only `maxParticipants` values 2 or 10, which matches the intended 1:1 and group-call modes.

### Required validation before accepting the current group-call rules

The rules are materially more restrictive than a simple signed-in write, but they have not yet been covered by the existing 30 profile-focused emulator tests. Add dedicated emulator tests for:

1. A non-member cannot read/list a group call or its participants.
2. A host can create a valid call only for members of the referenced conversation/group.
3. A non-host cannot create the host's participant records or add themselves to another call.
4. A participant can only change their own permitted participant status fields.
5. A participant cannot edit another participant's status or identity.
6. A host cannot add arbitrary participant IDs or remove the host from the participant list.
7. A host can remove only a non-host participant, with the parent participant list and nested participant record kept consistent in the same atomic operation.
8. A blocked pair cannot establish a direct call.
9. Invalid room names, call types, participant counts, timestamps, extra fields, and mismatched conversation/group membership are rejected.
10. A caller cannot change trusted call state or issue a LiveKit credential merely by writing a Firestore document; the Worker must independently validate Firebase identity, call membership, call status, room mapping, and host/participant permissions.
11. Concurrent join, leave, decline, remove, and end transitions cannot leave parent and participant documents inconsistent.
12. An expired or ended call cannot be used to obtain a new room credential.

### Worker verification still required

The client confirms the Worker endpoints and Firebase bearer-token flow, but this repository audit does not yet prove the deployed Worker implementation is secure. Before final cutover, inspect the actual deployed `iqranix-livekit` Worker source/configuration and verify:
- Firebase ID token signature, issuer, audience, expiry, and revocation policy;
- server-side Firestore reads for call/participant membership and allowed state;
- room name is derived from the authoritative call document, not trusted from client input;
- LiveKit API key/secret never reaches the browser;
- short token TTL and least-privilege room grants;
- host-only removal authorization and safe participant identity mapping;
- strict CORS origin allowlist, request validation, rate limits, bounded errors, and no sensitive token logging.

No group-call rules or Worker code were changed during this audit. These remain verification tasks before the final ruleset can be approved.


## Follow-up implementation status — Dec 29, 2026

The earlier statement that no group-call rules had been changed is historical. Subsequent commits added group-call authorization regression tests and tightened the group-call end transition. The current branch has a passing emulator run for the group-call end-reason and social-content changes (commit `6a431f3c2acbbc16bab4acf806b8a942f4f0745a`). Later group-media and Ikhwah changes are still awaiting a clean emulator run and must not be treated as validated yet.

### Group messages and attachments

The current `group.js` client sends `image`, `video`, `audio`, and `voice` attachments. It enforces a 50 MiB general attachment limit and a 20 MiB audio/voice limit. The previous group-message rule allowed only image/video, which would reject supported audio and voice messages. The branch now has a rule change intended to accept those four types, enforce MIME-family matching, cap image/video at 50 MiB, and cap audio/voice at 20 MiB. Dedicated emulator tests cover valid types, oversized audio, and mismatched MIME types. CI must pass before this change is accepted.

The client also emits `type: "system"` group messages when an administrator adds members. The previous rule allowed any group member to create a system message, making it possible to spoof administrative notices. The branch now restricts system-message creation to group admins and adds a regression test for both a non-admin rejection and an admin success.

### Ikhwah prayer completion

The Ikhwah client stored `pilgrimMode: true` in the prayer-request document, but pilgrim mode is only a local browser toggle and is not a server-verifiable credential. The branch removes that persisted claim from the client update and Firestore allowlist. The remaining rule requires a non-requester to add only their own UID once, increase the prayer count by exactly one, and transition an open request to completed with their UID and a timestamp. Emulator tests cover a valid completion, requester self-completion rejection, forged pilgrim-mode rejection, and duplicate completion rejection. These tests also require a successful CI run.

### Remaining review before final migration

- Complete the per-user field authorization for conversation state maps/arrays (unread counts, hidden, pinned, muted) and review the message create/update schema against every client path.
- Determine whether the legacy top-level `messages`, `likes`, `comments`, `bookmarks`, and `notifications` collections are still used by any shipped client or Worker before disabling or narrowing their rules.
- Inspect the direct-call service mismatch and decide whether to retire it or move it to a trusted, atomic call-state endpoint. Do not add permissive `calls` rules.
- Verify the group-call and media Workers from their actual deployed source, including authentication, ownership, media byte/type checks, CORS, and rate limits.
- Finish the public/private profile data migration and only then restrict legacy `users/{uid}` reads.
- Run the complete emulator suite against the final rules file and confirm all app operations have corresponding positive and negative tests.

Production Firestore rules remain unchanged. Do not deploy this branch until all listed blockers are resolved and the complete final ruleset passes the test pipeline.


## Messaging and legacy-collection hardening — Dec 29, 2026

The conversation and nested-message rules have now been tightened against the current client implementation.

- Conversation creation is restricted to the exact two-participant schema used by `messages.js`; unexpected fields and malformed participant profile maps are rejected.
- Unread counts can only be set to zero by the participant whose inbox is being marked read, or incremented by exactly one for the other participant when a message is sent.
- `hiddenBy`, `pinnedBy`, and `mutedBy` changes are limited to the authenticated participant's own membership in those arrays.
- Pinned-message preview maps have a strict field allowlist and participant sender identity.
- Private message creation now uses an explicit field allowlist, validates sender/receiver membership, reply-reference structure, and message type.
- Attachment metadata is checked against the current app limits: image 15 MiB, video 50 MiB, audio/voice 20 MiB, and documents 20 MiB. MIME families and the document allowlist are enforced in rules. The media Worker must still validate actual uploaded bytes and object ownership; Firestore metadata is not proof of file contents.

The old root-level `messages` collection is denied to clients; active private messages use `conversations/{conversationId}/messages`. Root-level `comments`, `likes`, and `bookmarks` are now read-only to clients because the current app uses nested comments/likes, the Community Worker, and `users/{uid}/savedItems`. Root notification creation and updates are denied to clients; only the recipient can read/delete their notification. Trusted Workers using server credentials are not constrained by client Firestore rules.

The expanded emulator suite completed successfully at commit `ff345319dc4d0647692f139f185cbad20c0b24fc`: **82 tests passed, 0 failed**. This validates the staged rule/test branch only; it is not a production deployment.

### Still blocking final migration

- The broad signed-in read on legacy `users/{uid}` still exposes private fields. Do not switch it to owner-only until public/private profile migration is completed across every reader and writer.
- The legacy direct-call client still uses `calls/{callId}`, which remains denied. Do not add a broad call rule; replace the client lifecycle with a trusted, atomic call-state service or retire that code.
- Inspect and validate the deployed Cloudflare Workers for LiveKit, message media, group media, community actions, and notification delivery.
- Finish group membership/system-event edge cases, trusted counters, social content creation schemas, reports, and user-profile migration.
- Audit the npm dependency tree and resolve confirmed production dependency advisories without force-upgrading unrelated packages.


## Public-profile migration implementation and current CI — Dec 29, 2026

The branch now has a first-stage public-profile migration in the client:

- Username creation in both the dedicated username page and Community setup writes `users/{uid}`, `usernames/{usernameLower}`, and `publicProfiles/{uid}` in one Firestore transaction.
- Existing username reservation documents are immutable and are not rewritten when the same owner reuses an already-owned username.
- Web login and Android login attempt a best-effort public-profile backfill for the authenticated account.
- Community startup/profile edits, account avatar changes, and profile display-name edits dual-write approved public fields to `publicProfiles/{uid}`.
- Messaging contacts, group-member cards, call participant display, verification badges, Community discovery, account suggestions, and new-conversation search now prefer public profiles. Temporary legacy fallbacks remain for users not yet backfilled.
- Public profile rules permit only approved display fields. A client may initialize `verified: false`, but cannot set or change a verified flag. A non-empty `usernameLower` must match the immutable username reservation and user record.

The Community discovery group creation flow used a different schema from the full Groups feature while writing into the same `groups` collection. It now writes to `communityGroups`, with its own constrained creation schema, leaving `groups` for the full group feature.

Further server-managed aggregate restrictions now include user counters and points (zero-only on initial user creation, immutable to clients), root leaderboard records (read-only), and client report submission (trusted report Worker only). Legacy root bookmarks are denied entirely; legacy root messages are denied; root comments/likes are read-only; root notification creation/updates are denied.

The latest full branch test run at commit `4aed61cb97d62f3ff62aa083e04409e97a08b5bc` completed successfully: **100 emulator tests passed, 0 failed**. The changed JavaScript syntax check also passed. These are branch validation results, not a production deployment.

### Remaining blockers before any rules migration

1. **Legacy user-document privacy:** `users/{uid}` still has a broad signed-in read because temporary fallbacks and older records remain. The public-profile backfill is not complete. A trusted, auditable backfill is required before removing the legacy read fallback and changing `users/{uid}` to owner-only. Do not claim this privacy issue is fixed yet.
2. **Direct calls:** `call-service.js` still uses the denied legacy `calls/{callId}` path. It needs a trusted atomic call lifecycle or removal from the client; no permissive rules should be added.
3. **Trusted Workers:** deployed source for LiveKit token issuance/removal, message/group media, Community actions, report intake, and notification delivery still needs a security review.
4. **Public-profile backfill coverage:** verify all active readers and writers, including less-used pages, and provide an auditable count/reconciliation before removing legacy fallbacks.
5. **Private data migration:** private account data remains in `users/{uid}`; it is protected only once that document becomes owner-readable. `privateUsers/{uid}` is staged but not yet populated or used.
6. **Full Phase 1 audit:** complete remaining collection-by-collection schema review, test every authorized client operation, inspect dependency advisories, and rerun the entire suite against the final candidate file.

Production Firestore rules have not been deployed or changed.


## Strict private-user boundary activated in the staged branch — Dec 29, 2026

The staged rules now make `users/{uid}` owner-readable only. The public-facing client paths have been switched to `publicProfiles`; the temporary cross-user fallback reads have been removed from Community discovery, account suggestions/counts, member pages, search, follows, new conversations, messaging contacts, group-member search, call-participant display, and verification display.

This is a deliberate security-first compatibility choice: an existing account without `publicProfiles/{uid}` will not appear in public discovery or contact search until the owner signs in again or loads the Community profile flow, which performs a best-effort own-profile sync. The owner can still read their own legacy `users/{uid}` document. Do not restore cross-user reads as a convenience fallback.

Public profile status fields now include:
- `isPrivate`: user-controlled boolean used by member-page privacy checks.
- `verified`, `disabled`, `deleted`: server-managed booleans. Clients cannot initialize them as true or change them after creation.
- Search, suggestions, group-member lists, and follow actions exclude profiles marked disabled/deleted.

**Important backend dependency:** the deployed admin/verification/restriction Worker must update the corresponding `publicProfiles/{uid}` server-managed status fields whenever it changes `users/{uid}.verified`, `disabled`, or `deleted`. Until that Worker is audited and updated, verification badges and account restriction visibility may be incomplete. Do not weaken the client rules to compensate.

The owner-only user boundary and public-profile status schema passed the emulator suite at commit `f30417c24657b49ec60b4b480f519fd5da3bc353`: **103 tests passed, 0 failed**. Follow/search client syntax checks have also passed in subsequent CI runs; the latest full run is being rechecked after those final client edits.

This staged migration does not yet populate `privateUsers/{uid}`; private data remains in the owner-only legacy user document for now. Production Firestore rules remain untouched.


## Conversation history, prayer anonymity, and remaining content-privacy gap — Dec 29, 2026

- Clients can no longer permanently delete conversation parent records or nested private-message records. The active UI uses per-participant hiding and sender recall instead; message history is preserved for audit/recovery.
- Anonymous Ikhwah prayer requests now omit `requesterUid` entirely from the public request document and store an empty requester name. Non-anonymous requests still require the authenticated owner's UID. Anonymous requests currently cannot be deleted by their owner from the public board; add a private ownership index if that capability is required.
- Public usernames must be backed by the atomic `usernames/{usernameLower}` reservation and matching user record. A non-empty unreserved display handle is rejected.
- Search and follow flows exclude profiles marked disabled/deleted.

The latest complete emulator run at commit `e0c6a0cbf54c132f2c950146fb4651cb492ce627` passed **109 tests, 0 failures**, including the owner-only user-document boundary, strict group/message rules, anonymous request privacy, and immutable conversation history. Changed JavaScript syntax checks also passed in that run.

### Critical unresolved privacy item — private social content

The current `member.js` interface recognizes `isPrivate`, but the Firestore read rules for `posts`, `reels`, and `stories` still permit signed-in members to read those content collections. The member-page UI hiding content is not a security boundary: a signed-in client can query Firestore directly. Global Community/Stories/Reels listeners currently query these collections without a server-enforced public/follower visibility filter.

Before production migration, either:
- introduce server-validated visibility metadata plus query patterns that Firestore Rules can prove safe for public and follower-only content; or
- move feed/story/reel reads behind a trusted Worker that verifies profile visibility and follow relationships.

Do not represent `isPrivate` as secure account privacy until this is solved and tested. This remains a release blocker, and production has not been changed.


## Dependency security and build validation — Dec 29, 2026

The Capacitor 8 Firebase plugins declare a Firebase 12 peer range, so a direct Firebase 13 upgrade was rejected rather than bypassing npm peer checks. The staged solution keeps the compatible Firebase package at 12.17.1 and overrides its Firestore internals to patched compatible releases:

- `firebase`: 12.17.1
- `@firebase/firestore`: 4.21.0
- `@firebase/firestore-compat`: 0.4.19
- `@grpc/grpc-js`: 1.14.7

The Android login/config modules use the pinned Firebase CDN modules; the Android bundler keeps those URLs external. The dependency workflow regenerated the lockfile, passed `npm audit --omit=dev --audit-level=high`, passed a clean `npm ci`, and successfully built the Android login bundle. The Krisp bundle build and verification also passed.

The main security CI now uses Node 24.12.0, verifies the exact patched dependency versions, scans the repository history with Gitleaks, runs the production dependency audit, checks changed JavaScript syntax, and runs the Firestore emulator suite. Latest complete run at commit `04ac9d96d450d191c8db6788d3f43823a6048577`: **114 tests passed, 0 failed**.

The full signed Android APK workflow has not been run as part of this rules-only work; it uses the repository's Android signing setup and should be reviewed separately before any release build. No production Firebase rules have been deployed.


## Repository Worker source review — Dec 29, 2026

Two Worker-style source files are present in the repository:

- `worker.js` is a TURN credential service. It validates Firebase token signatures/claims and checks the Firebase account is not disabled before generating Cloudflare TURN credentials. No references were found in the current direct-call or LiveKit client files inspected, so its active deployment/use is unverified. If still deployed, it lacks an explicit per-user/IP rate limit, a bounded upstream timeout, and a Firebase token-revocation/validSince check; its CORS origin is limited to the GitHub Pages origin and may not match native Capacitor origins. Keep it out of the active call path unless those controls are reviewed and tested.
- `halal-scanner-worker.js` uses a fixed allowlist of Open Facts hosts and validates barcode paths, which prevents arbitrary-URL proxying. It still lacks explicit upstream timeouts, response-size bounds, and application-level rate limiting. CORS is not an authentication or abuse-prevention boundary; configure Cloudflare rate limiting before treating it as production-hardened.

The deployed source/configuration for the Admin API, LiveKit token/removal Worker, Messages media Worker, Community actions Worker, and notification delivery Worker is not present in this repository snapshot. Their server-side authorization, input validation, rate limits, origin handling, and secret management remain unverified. No Worker was deployed or changed during this rules review.


## Legacy direct-call path versus active LiveKit path

The current `messages.html` loads `messages-livekit.js` and `messages-call-enhancements.js`; it does not load `call-service.js`. The legacy `call-service.js` uses the top-level `calls/{callId}` collection, which remains denied by the default-deny rules. The active Messages call UI uses `groupCalls/{callId}` and the LiveKit Worker flow instead.

This means the denied `calls` collection is a legacy-code cleanup item, not evidence that the currently loaded Messages call UI needs a permissive `calls` rule. Keep it denied. Confirm there are no other HTML entry points importing `call-service.js` before deleting that legacy file. The active LiveKit Worker still requires a separate source/configuration audit.


A scan of all root HTML entry points found no reference to `call-service.js`. The file is retained as legacy source for now, but its `calls/{callId}` path remains denied and a regression test now confirms clients cannot create those records.


## Latest validation update — Dec 29, 2026

The Halal Scanner Worker source now applies a 7-second upstream timeout, rejects upstream bodies larger than 1 MB, requires JSON content, and adds `nosniff` / `no-referrer` response headers. Its five Node tests passed. Cloudflare-side rate limiting is still required; the code change has not been deployed.

Latest complete security CI run `52524147034` passed:
- Halal Scanner Worker tests: **5 passed, 0 failed**.
- Firestore emulator rules tests: **115 passed, 0 failed**.
- Gitleaks repository scan: passed.
- Patched Firebase dependency verification and production dependency audit: passed.
- Changed JavaScript syntax checks: passed.

This updates the earlier 114-test count. No production Firebase rules or Cloudflare Workers have been deployed.


## Conversation identity hardening — Dec 29, 2026

Conversation creation now requires:
- canonical lexicographic participant ordering, preventing duplicate reversed conversation IDs;
- an existing, enabled, non-deleted `publicProfiles/{uid}` record for both participants;
- participant display names, usernames, and photos matching those public profile records.

`messages.js` now builds the conversation identity maps from the authenticated user's public profile and the selected participant's public profile, rather than copying the current user's legacy private user document. This keeps the client payload aligned with the new rule boundary.

Latest CI run `52525359453`: **120 Firestore rules tests passed, 0 failed; 5 Halal Scanner Worker tests passed, 0 failed**. Secret scanning, dependency version checks, production dependency audit, and changed JavaScript syntax checks also passed.


## Additional review checkpoint — 29 Dec 2026 (latest branch inspection)

### Active call authorization

The current Messages entry point loads `messages-livekit.js` and does not load `call-service.js`. The active client queries `groupCalls` with `participantIds array-contains auth.uid`, reads the call and participant records, and obtains short-lived LiveKit credentials from the LiveKit Worker using a Firebase ID token.

The Firestore rules for `groupCalls` currently constrain:
- creation to an authenticated host, valid call type/status, bounded participant count, a valid direct conversation or group membership record, and an atomic host participant record;
- reads to listed participants;
- participant document creation to the host and only the expected participant IDs;
- participant status changes to that participant, with a separate host removal path;
- parent call state changes to the host and a narrow set of allowed transitions.

The legacy `calls/{callId}` collection remains explicitly denied. A scan of root HTML entry points found no import of `call-service.js`; retain it as legacy source for now, but do not add permissive rules for it.

**Remaining blocker:** the deployed source/configuration for the LiveKit Worker is not in this repository snapshot. Its token issuance, participant removal, room membership checks, rate limits, token TTL, CORS and authorization must be audited separately before production sign-off. Client-side Firestore rules do not replace those Worker checks.

### Prayer board semantics

The `ikhwahPrayerRequests` rules now enforce owner identity for named requests, omit requester UID for anonymous requests, validate text and initial counters, and permit a different signed-in member to transition an open request to completed only once per UID. The transition is constrained to append that UID and increment the counter by exactly one.

This does not prove that a prayer was actually performed; Firestore cannot verify that real-world action. Treat the counter as a member acknowledgement/participation signal, not a verified religious act. If the product requires stronger integrity or anti-abuse controls, move completion through a trusted backend with rate limits and abuse monitoring. Existing emulator tests cover one-time completion, self-completion denial and duplicate completion denial.

### Confirmed private-account content access gap — release blocker

The current `publicProfiles/{uid}` schema includes an owner-editable `isPrivate` field, but the current rules still allow every signed-in member to read all documents in:
- `posts/{postId}` and nested comments;
- `reels/{reelId}`, nested likes and comments;
- `stories/{storyId}`.

The Community/Reels/Stories UI cannot enforce privacy by hiding content after reading it. A signed-in user can query Firestore directly. Therefore, `isPrivate` is currently a display preference, not an enforced security boundary.

Do not claim private-account support is secure and do not deploy the final rules while this remains unresolved. Before changing these read rules, inventory every feed, profile, story and reel query and select one enforceable architecture:
1. query patterns and metadata that Firestore Rules can prove safe for public and follower-only access; or
2. a trusted read API/Worker that verifies the viewer, target profile visibility, follow relationship and blocks before returning content.

The second option may require replacing existing direct Firestore listeners with a server-backed feed. Add emulator and Worker tests for owner, approved follower, non-follower, blocked viewer, anonymous/signed-out viewer, deleted/expired content, and query/list access. Do not rely on UI filtering.

### Latest verified CI checkpoint

Latest branch run inspected: `52525359453` (commit `080433a9fd0922471340eddcbe8f61f140887955`), conclusion `success`. The audit records 120 Firestore emulator tests and 5 Halal Scanner Worker tests passing, plus secret scan, dependency verification/audit and changed-JavaScript syntax checks. These checks validate the branch state only; they do not deploy or certify the missing Cloudflare Worker sources.

### Next required work

1. Audit and obtain the exact deployed LiveKit Worker source/configuration through an approved repository or adult-supervised Cloudflare review; do not paste secrets.
2. Inventory all posts/reels/stories read queries and choose the enforceable private-content architecture.
3. Add regression tests before tightening content reads.
4. Continue the public/private profile migration and trusted backfill plan.
5. Keep production rules and Workers unchanged until one complete coordinated cutover is tested.


## Phase 1 remaining-rules execution plan — latest full rules scan

### Current baseline verified on branch

- `firestore.rules` contains explicit matches for users and their private subcollections, follows, usernames, blocks, leaderboard, posts/comments, reels, stories, likes, bookmarks, reports, notifications, conversations/messages, legacy direct calls, LiveKit group calls/participants, communityGroups, groups/messages, admin verification logs, prayer requests, publicProfiles and privateUsers.
- The current rules test file contains 89 top-level `test()` declarations (some use nested subtests); the latest successful workflow run reports 120 Firestore emulator tests and 5 Worker tests.
- Current CI also checks changed JavaScript syntax, scans repository history for secrets, verifies pinned Firebase dependency versions and runs a production dependency audit.
- Latest inspected rules file blob: `effeb841810a68e01249695625fe189ff11edc54`. Latest verified successful CI run: `52525359453` on commit `080433a9fd0922471340eddcbe8f61f140887955`. Do not confuse the file blob SHA with a commit SHA.

### High-priority findings from the complete collection scan

1. **Private content authorization is still unresolved.** Posts, reels, stories and nested social content have broad signed-in read permissions. `publicProfiles.isPrivate` does not currently gate those reads. The Community feed uses a broad `posts orderBy(createdAt) limit(60)` listener; Reels uses a broad `reels orderBy(createdAt) limit(...)` query; Stories uses a broad stories query. Simply adding a per-document private-profile check will make those queries fail when Firestore cannot prove every possible result is readable. UI-only filtering is not security.
2. **Required coordinated solution:** add an explicit server/rule-verifiable visibility model to social content, migrate existing documents, and change feed queries to constrained public/follower/owner query paths. Each list query must include filters that prove the result set is authorized. Single-document shared links must use the same visibility checks. Add tests for owner, public visitor, approved follower, non-follower, blocked member, expired story, missing profile and forged visibility. Do not loosen rules to make a failing query pass.
3. **Follow relationship rules:** relationship documents are stored at `follows/{followerUid}/following/{targetUid}`. Current follow writes are transactional and check the target public profile, but read rules allow signed-in reads of follow relationships. Confirm whether follower/following lists are intentionally public product behavior; if not, migrate profile list reads before tightening those rules. Do not break follower discovery accidentally.
4. **Group authorization:** group parent reads are member-only; admin-only metadata changes, constrained membership changes and member-only messages are present. Continue tests for forged admin/member IDs, removed members, self-removal, and group deletion semantics before calling this area complete.
5. **Calls:** active client code uses `groupCalls`; `calls/{callId}` and legacy top-level messages remain denied. The deployed LiveKit Worker source is not present in this repository snapshot. Server token issuance/removal authorization and rate limiting remain an external sign-off requirement.
6. **User/private records:** `users/{uid}` reads are owner-only; security-sensitive identity, moderation, verification, subscription/billing and trusted aggregate fields are protected from client mutation. `privateUsers/{uid}` is owner-readable and client-write-disabled during migration. This is intentionally restrictive until the app has migrated its private settings and activity writes.
7. **Posts/Reels/Stories mutations:** clients may create bounded owner-authored records with initial counters/state constrained; client updates are denied; deletes are owner-only. Nested social engagement writes are server-managed/denied in these rules. Confirm all deployed Worker endpoints perform Firebase token verification, ownership checks, schema validation, rate limiting, and safe media key ownership before relying on them.
8. **Prayer board:** client completion is a one-time acknowledgement per member, not cryptographic proof of a real-world prayer. Treat the counter accordingly.

### Do not perform a partial production cutover

The current static client still directly queries social collections. There is no dedicated social-feed Worker source in this repository; `worker.js` is a TURN credential Worker, not a Community feed API. A rules-only privacy change would either leave private data exposed or break current feed queries. The correct Phase 1 order is:

A. Complete the social visibility schema and migration design.
B. Update Community, Reels and Stories queries/writes together, with bounded pagination and blocked/follow checks.
C. Add emulator tests for every visibility and query path.
D. Audit each external Worker used for social likes/comments/reports/media and the LiveKit token Worker.
E. Run the full CI gate, test against `iqranix-test`, verify old/new app compatibility and rollback.
F. Only after all checks pass, prepare one complete production ruleset and coordinated app/Worker cutover under eligible adult supervision.

Until A–F are complete, production rules stay unchanged. This is not a reason to skip the remaining Phase 1 work; it is the release gate that prevents a rushed rules migration from exposing private content or silently disabling Community, Reels and Stories.

## Verified content-privacy findings — 29 December 2026

A fresh source review of `community.js`, `reels.js`, `member.js`, `firestore.rules`, and `tests/firestore.rules.test.mjs` confirms the following release blockers:

1. **Posts:** `community.js` writes post documents without a visibility/privacy field. `listenToPosts()` queries the whole `posts` collection ordered by `createdAt`. The rules currently allow every signed-in member to read every post. The `member.js` profile page queries posts by author UID and filters `isPrivate` / `private` only after downloading them. That client filter is not an authorization boundary.
2. **Reels:** `reels.js` queries the whole `reels` collection, then filters `feedHidden` in client code. The rules currently allow every signed-in member to read all Reel documents. `member.js` queries a member's Reels and applies private/hidden filters only after download. Reel documents created under the current rules have no required visibility field.
3. **Stories:** `community.js` queries the whole `stories` collection. The rules currently allow every signed-in member to read all Story documents. Expiry is filtered in the UI; the read rule does not enforce expiry. Story documents do not carry a validated audience/visibility field.
4. **Private-profile enforcement:** `publicProfiles/{uid}.isPrivate` is readable by all signed-in members and is owner-editable. `member.js` checks the follow relationship in the UI before loading a private profile's posts/Reels, but direct Firestore reads are not protected by that UI check. Therefore the existing private-profile screen is not a security boundary.
5. **Nested engagement:** post comments, Reel likes, and Reel comments currently have broad signed-in read access. Their rules do not inherit a private parent's audience check.
6. **Current test coverage:** the emulator suite has profile privacy-field tests, but no complete adversarial matrix proving that private posts, Reels, Stories, and nested engagement are inaccessible to non-followers or blocked members. The current passing CI run therefore does not certify content privacy.

### Required implementation decision — do not patch rules in isolation

A safe private-content model must be enforced by Firestore itself and must work with Firestore's query authorization model (rules are not post-query filters). The existing global feed queries cannot simply be left in place while adding per-document private-profile checks: Firestore will reject a query unless its constraints prove that every possible returned document is readable.

The coordinated change must therefore define and validate:
- an explicit, immutable author identity and audience/visibility field for every new post, Reel, and Story;
- public-feed queries constrained to public-audience records;
- private-author content queries constrained to a specific followed author (or another query shape Firestore can prove), with a server-enforced relationship and two-way block check;
- owner access to their own content;
- the same authorization for direct document reads and nested comments/likes;
- expiry enforcement for Stories in rules, not only client filtering;
- safe handling of legacy documents that have no visibility field (they must not be silently treated as public);
- privacy-toggle transitions that cannot leave previously public content exposed. The current app has no verified trusted content-visibility migration endpoint; `worker.js` is the TURN credential Worker, not a social-feed authorization service. Do not pretend it can perform this job.

Before coding the cutover, inspect all post/Reel/Story creation and profile-privacy update paths, select the audience model, design a trusted resumable migration for existing documents, and add emulator tests for public members, owners, approved followers, non-followers, blocked users, missing/disabled profiles, forged visibility values, direct reads, nested engagement, and expired Stories. Then update all relevant app queries and writes in the same release.

**Do not deploy a rules-only privacy patch.** It would either leave a bypass or break the existing feeds/member profile experience. Keep production rules unchanged until the complete rules + app + trusted migration release passes the emulator suite and test-project verification.

## Additional Phase 1 findings — group authorization and Worker boundary

### Group authorization review

The current `groups/{groupId}` rules bind reads to `memberIds`, system-message creation to `adminIds`, and admin metadata/member-list changes to the current admin list. A normal member cannot change `memberIds`, `adminIds`, group name/photo, or delete the group. A group admin can remove members but cannot promote another admin through the currently permitted client update shape. Nested messages re-check current membership against the parent group, and message edits are limited to a sender's one-time recall transition.

Adversarial emulator tests have now been added for:
- member vs outsider vs unauthenticated direct reads of group and message documents;
- non-admin attempts to add members, promote admins, change group metadata, or delete the group;
- admin removal of a member while preventing direct client-side admin promotion;
- immediate access denial for a removed member on both parent group and nested messages.

The existing test suite also covers group media type/size validation and admin-only system messages. These rules tests do not replace a review of the live group client write paths or media Worker.

### Worker source inventory and unresolved external review

The repository contains these relevant source files: `worker.js` (TURN credentials), `messages-livekit.js` (client integration), `halal-scanner-worker.js`, `admin-verification.js` (client), and `admin.js` / `admin.ts` (admin client). The source for several deployed Cloudflare Workers is not present in this repository and was not available for this source review, including the LiveKit token Worker, FCM call-notification Worker, Admin API Worker, Admin Verification Worker, Messages Media Worker, and Reels API Worker. The deployed source and current environment bindings must be exported/reviewed before Phase 1 can be certified complete.

Specific observations from the source that is available:
- `worker.js` checks a Firebase ID token signature and core claims, then calls Firebase account lookup and rejects disabled/mismatched accounts before generating short-lived TURN credentials. It has strict single-origin CORS and POST-only credential generation. It does not implement an application-level per-user rate limit or explicit upstream timeouts for Google/Firebase/Cloudflare calls. CORS is not authentication and does not prevent direct non-browser requests. Add bounded upstream timeouts and an edge-enforced rate limit keyed safely by authenticated UID; avoid logging tokens or secrets.
- `halal-scanner-worker.js` uses an origin allowlist, GET-only route, strict barcode path pattern, upstream timeout, response-size cap, JSON content-type check, and bounded response fields request. It is a public lookup endpoint and still needs abuse controls (edge rate limiting/cache policy) and a review of the returned product payload before rendering.
- `messages-livekit.js` sends Firebase ID tokens to the LiveKit token and FCM notification Workers and applies client-side request timeouts. Client-side timeouts do not protect the server. The LiveKit Worker must independently verify token, call membership, participant limits, call state, block state, and host permissions from trusted Firestore data before minting a room token. The FCM Worker must independently verify the caller, fetch the call from trusted storage, derive eligible recipients server-side, and prevent arbitrary UID/token targeting. Neither client-side request shape nor Firestore UI state is authorization.
- `admin.js` and `admin-verification.js` call separate server endpoints with Firebase ID tokens. Frontend visibility is not authorization. Every admin endpoint and every action must independently verify the Firebase token, check the trusted server-side owner/admin allowlist or verified custom claim, enforce least privilege, validate request schema, and write an auditable event. The deployed Admin API and Admin Verification Worker sources are required to verify this.

### Phase 1 external evidence still required

Before Phase 1 can be marked complete, obtain a read-only source export (never credentials) of each deployed Worker listed above, together with a list of bindings/secret *names* (not values), route names, and deployed version IDs. Audit:
- Firebase ID-token signature/issuer/audience/expiry/revocation/disabled-user checks;
- authorization against trusted Firestore membership and server-side admin roles;
- input schemas, size/type bounds, safe error responses and log redaction;
- per-user/IP rate limits, abuse controls, concurrency bounds and upstream timeouts;
- exact CORS allowlists, HTTPS-only routes and security headers;
- media object ownership, key-prefix binding, MIME/size verification, private read authorization and deletion ownership;
- idempotency and transaction safety for state-changing actions;
- secret handling and rotation status without disclosing secret values.

Do not treat a passing Firestore emulator run as proof that these external services are secure. Keep production deployments paused until the missing Worker source review and coordinated content-privacy release are complete.


## LiveKit Worker source review — 29 December 2026

The deployed IQRANIX LiveKit Worker source was supplied for review. It verifies Firebase accounts through Identity Toolkit account lookup, reads call and participant records through the caller's Firebase ID token (therefore subject to Firestore rules), checks call host/room/type/status/maximum and participant invitation before issuing a room-join token, and restricts participant removal to the recorded host.

The following hardening items remain before approval:

1. **Removal authorization:** before calling LiveKit RemoveParticipant, verify the call is in an allowed active state, the target UID is a current participant in the call's authoritative participant list, and the target participant document exists with an allowed state. Define whether host removal is allowed for a participant who has already left, and make repeated removal safely idempotent.
2. **Rate limiting:** add edge-enforced per-user and per-IP limits for token issuance and participant removal. CORS is not an abuse-control boundary. Use a Cloudflare-supported rate-limit binding or Durable Object design; do not implement an in-memory Map as a purported production limit.
3. **Bounded network operations:** add AbortSignal timeouts to Firebase account lookup, Firestore reads, and LiveKit room-service requests. Bound retries and avoid retrying non-idempotent actions without an idempotency design.
4. **Request validation:** require application/json, cap request body bytes before parsing, reject arrays/null/unknown fields, validate call and participant identifiers, and return safe status-specific errors.
5. **Capacity and concurrency:** the Worker verifies that configured maxParticipants is between 2 and 10, but does not itself atomically reserve a participant slot or compare a trusted active participant count with capacity. The complete join flow must enforce capacity using a trusted transaction/coordination mechanism and be tested for simultaneous joins. Do not rely on a client-side count.
6. **Token lifetime and grants:** the current JWT expires after one hour. Review whether this duration is necessary; use the shortest compatible TTL, ensure only required grants are issued, and confirm the token subject and room identity are bound to the authenticated Firebase UID and authorized room.
7. **Call-state and relationship checks:** confirm the call state machine prevents joining ended/cancelled calls, and that current block/group membership rules are reflected in the authoritative call participant records before issuing tokens.
8. **Operational controls:** avoid returning internal exception messages to clients; log request IDs and safe error categories only; add response security headers and ensure all upstream URLs remain fixed to trusted service hosts.

The supplied source contains no secret values. Its environment variable names are LIVEKIT_API_KEY, LIVEKIT_API_SECRET, LIVEKIT_URL, and FIREBASE_WEB_API_KEY. Never share their values in chat. This review is based on the supplied source text; confirm it matches the currently deployed Worker version before changing production.

### Updated CI evidence

GitHub Actions run [52544282002](https://github.com/iqranixapp-cyber/Iqranix.data/actions/runs/52544282002) completed successfully on commit c447d2cc7732dbf7bcc2b0719291776de9dc34ae. The Firestore emulator job, JavaScript syntax checks, repository-history secret scan, dependency-tree verification, production dependency audit, public Worker input-hardening tests, and Firestore rules tests all completed successfully. This is test evidence for the branch only; it does not certify external Workers, production Firestore rules, or the social-content privacy migration.
