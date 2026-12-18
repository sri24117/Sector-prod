# Monthly Content Packs: pilot runbook

Implemented locally on 18 December 2026. Entry: Campaign Studio → Monthly packs (`/campaigns/packs`).

## What is implemented

M0–M2 are implemented together: an additive campaign-group foundation, exactly seven checklist slots, a monthly brief and brand snapshot, attaching or creating source drafts, owner brief/copy decisions, current consent checks, external-file manifests, owner final decisions, append-only manual delivery/corrections and paginated history. M3 includes local demo fixtures, responsive UI, error recovery, tests and these operator instructions. The measured two-paying-NGO production cycle is still pending.

Existing subscriptions, Starter credit and content allowances are unchanged. Creating an empty pack or attaching existing copy costs no pieces. Explicitly creating a new draft costs one piece in the server's current IST month. Normal manual drafts, AI drafts and pack drafts use the same organization lock for atomic quota admission. The selected reporting month does not change that admission period.

The scripts-only mode counts written scripts/stories. Concierge mode separately counts current copy approvals, current finished-file approvals and distinct manually delivered slots. Seven checklist slots never imply seven independently sourced stories or seven rendered assets. Archiving stops production and approvals; it retains delivery history without creating archive-only follow-up warnings.

## Start locally

```powershell
docker compose up -d postgres redis
pnpm db:migrate
pnpm demo:seed
pnpm dev
```

Use `http://localhost:3000/demo`. Growth, Pro and Max each have two synthetic pack fixtures. The login password is `demo-password-2026`. Existing local demo accounts, passwords, source drafts and pack edits are preserved by reseeding. Fixtures do not fabricate approvals or deliveries, and consume no extra content pieces. The separate original `demo@sector.local` account is preserved.

For these three seeded content-plan demos only, opt in with `ENABLE_DEMO_CONTENT_PACKS=true` in the ignored root `.env`, then restart the API. This flag is ignored in production and does not bypass normal authentication or roles. Free/Starter stay locked. The default in `.env.example` is off.

For an actual entitled organization, configure exact comma-separated organization IDs on the API:

```dotenv
CONTENT_PACK_PILOT_ORG_IDS=approved-organization-id
CONTENT_PACK_CONCIERGE_ORG_IDS=organization-with-agreed-concierge-scope
```

Both content entitlement and the first flag are required. The second flag only enables the rendered mode; it does not grant pack access by itself. Pro/Max subscriptions do not automatically enable either pilot. These flags appear as safe booleans in `/organization/capabilities`. No client can set them.

## Operator and NGO workflow

1. Create a pack and choose its immutable reporting month. Capture objective, audience, primary language, aggregate facts with reporting dates/source labels, current saved brand voice and the agreed scope. The owner accepts that saved brief. Specify output roles/counts for all four formats in rendered mode; any lengths, revision rounds and delivery commitments belong in the agreed scope.
2. Attach one compatible distinct draft per slot or explicitly create one. Edit copy in Content Studio and follow the return link. Declare identified people on that source; declare directly quoted people on the pack item too. Only active members of the same organization can be assigned.
3. The owner checks source facts and declarations, then approves copy for this pack. The action also approves the source in one transaction. Generic Content Studio approval alone never accepts a pack item.
4. In scripts mode, freshly check handoff readiness and manually supply approved text through the agreed private channel. Source text export still uses the ordinary approval/consent gate. Export itself never records delivery.
5. In concierge mode, freshly check rendering readiness, render locally and register an immutable manifest. Add every agreed output. Video/image MIME, dimensions and duration are reported metadata. References are private plain text; the app never opens, fetches, embeds or serves them. Registering an incomplete manifest is allowed, but approval is blocked until requirements are met.
6. The owner actually reviews files through the agreed external private channel and attests that they match the approved source and contain no undeclared people, unsupported figures, beneficiary photos, identifiable footage or voices. Approve the exact current file version. A new manifest or changed source cannot reuse its approval.
7. Freshly check handoff readiness, deliver manually, then record the actual local delivery time and private handoff reference. The server stores the claimed delivery instant separately from its own recording instant. Future delivery timestamps are rejected. There is no email, upload, publishing or sending side effect.
8. Record late reports truthfully even after an archive, source change or consent revocation. Such records retain their current blockers; source/consent/material risks require follow-up. Append a correction/redelivery to the latest record in its chain. Do not replace or erase the original report. Repeated records never increase the distinct delivered count above seven.

Refresh current versions before acting on an older open page. Owner attestations reset on material brief/source/file changes. Validation/stale/quota/network errors retain form input. POST receipts survive a failed follow-up refresh; retrying the same pending action recovers its committed record. A failed history refresh after a completed review is shown separately, with a history retry action.

The NGO authorizes helpers through ordinary staff memberships under existing seat limits. Owners make final decisions, staff prepare/register/record, and viewers read summaries without private manifest references, review snapshots or write controls. No global operator dashboard or tenant switch is added.

## Engineering and data boundaries

Six new tenant-owned tables are additive: `campaign_groups`, `pack_deliverables`, `pack_reviews`, `pack_artifact_versions`, `pack_delivery_records`, `workflow_request_receipts`. Composite foreign keys protect organization ownership for source/member/group/item/material links. Repositories validate relationship-specific IDs as well as tenant ownership. Every pack operation is scoped from the authenticated organization.

Migrations are `0011_magenta_namora` and `0012_vengeful_meltdown`. The first generated migration puts candidate-key indexes before composite foreign keys because the installed Drizzle generator otherwise emits them last. The second preserves the initial columns while distinguishing update/recording timestamps. Do not rewrite an applied migration. Migration execution was tested locally; production application is not part of this change.

Pack transactions serialize on the same organization row as content quota admission, lock referenced source rows and share-lock consent rows during checks. No external work occurs while a transaction is held. Readiness is a point-in-time check, not a reserved permission token. Later edits/revocations invalidate current readiness without rewriting historical acceptance snapshots.

Normal list/detail/readiness queries load the latest review per stage/item, latest manifest per item and aggregate delivery-chain risks. They do not load full historical snapshots. History queries paginate database IDs before fetching at most thirty private event payloads. Timestamp/ID cursors preserve events sharing a timestamp. Lists return at most twenty packs.

Receipts hash the request key/body and store committed record IDs atomically. Creation/review/draft/manifest/delivery routes require an `Idempotency-Key` (8–200 characters); the same key with a changed body returns `409 idempotency_conflict`. Edit/review version mismatch returns `409 stale_revision`. Readiness blockers return inspectable `200 { allowed, reasons, checkedAt }`; auth/plan/pilot/role denials retain their ordinary 401/403 responses. Foreign or wrong-parent resource IDs return 404.

All beneficiary text remains subject to the existing data policy. This release stores no media bytes and performs no new AI/provider call. Consent uses existing story/quote records; unknown content kinds fail closed. Real identifiable media requires a future consent/storage/rights contract. Reported file hashes and dimensions are not server-verified measurements. A manual delivery report does not prove external receipt, publication, reach or conversion.

## Verification and remaining pilot evidence

Focused tests: `pnpm --filter @sector/api test -- test/content-packs.test.ts` and `pnpm --filter @sector/shared test -- src/content-packs.test.ts`.

The API suite covers seven-slot creation with no quota use, concurrent receipts, tenant/plan/role/pilot gates, distinct compatible sources, shared quota races, revision/brand/quote invalidation, story-versus-quote permission, revoked consent, script-versus-file approvals, immutable/incomplete manifests, private viewer responses, delivery corrections/future-time denial, archive behavior, history pagination ties and a complete seven-item rendered workflow. These are chosen synthetic cases, not exhaustive proofs or real-provider evidence.

Browser checks exercise scripts and concierge screens at desktop, phone portrait and phone landscape sizes. The scripts journey additionally injects a failed list refresh after pack creation and a failed history refresh after copy approval. Neither failure should duplicate committed work or discard the successful approval. Engineering release checks are `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm build`; final results belong in the implementation handoff rather than being assumed from this checklist.

Before any real-data production pilot, agree the concierge output mix/limits/revision policy, an NGO-authorized private file channel, India-hosting requirements and retention/erasure policy for snapshots and handoff evidence. Then measure preparation/revision hours, timeliness, actual NGO file usage and renewal interest for two paying NGOs. These outcomes are unverified by local fixtures.

### Recorded local results — 18 December 2026

- `pnpm test`: 412 tests passed across the repository, including 240 API tests and the 16 new pack integration cases. Shared pack contracts add three focused tests. No live provider was used to establish these results.
- `pnpm typecheck`: all 13 tasks passed. `pnpm lint`: all 13 passed, including a final check after UI changes. `pnpm build`: all four tasks passed, including the new pack route.
- Both scripts-only and concierge browser journeys completed using synthetic records. The scripts journey recovered the same pack ID after an injected post-commit refresh failure and kept copy approval after an injected history failure. The concierge journey registered two synthetic case-study outputs, approved the exact manifest and recorded a synthetic handoff. Both reported zero page exceptions.
- Final responsive run: 36 states across 320×568, 390×844, 768×1024, 1024×768, 1440×1000 and 844×390; 7,439 elements checked; zero broken checks. One remaining mechanical overlap warning concerns the existing demo chooser's “Open login” link at 320px, outside the pack workflow. Pack screens have zero weak checks in this run. Screenshots were visually inspected.
- Fresh temporary local database: the complete migration chain and a repeated migration passed, with all six new tables and separate update/recording timestamps. The existing local database also upgraded successfully.
- The sampled pack system check caught one planted removal of organization filtering; no timeout or invalid-mutation result was used. Demo safety and five-plan checks were rerun, with their production-guard mutation evidence refreshed. This does not establish exhaustive correctness.
- API `/health` returned 200 with database status `ok` after restarting the app. Production deployment, real WordPress/Postiz/Ads actions, rendering, media-byte verification and actual file sending were not performed by this change.

Local browser/test logs and screenshots are under the ignored `.100x/monthly-packs-*` and `.100x/shots/monthly-packs-release` paths; the sampled contract and failure evidence are tracked in `verify/`.

## Rollback

Remove the organization's concierge rollout flag to stop new rendered-mode activation/file approval; current rendered readiness becomes blocked. Remove its general pack pilot flag to stop pack access and hide the Campaign Studio entry. Keep additive data/tables and audit history intact. Existing Content Studio, calendar, Starter invoice credit and entitled Postiz draft workflow continue on their original routes. No destructive down-migration or fabricated backfill is needed.
