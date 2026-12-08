# Specification 03: live Postiz proof and distribution history

Date: 2026-11-28. Status: PROPOSED. Slice A validates the implemented adapter;
Slice B proposes new durable storage and UI. Automatic publication/status sync
is excluded until a separate provider-contract review and product decision.

## Goal, user and current behavior

An authorized comms person can send an approved text revision to a dedicated
Postiz workspace, see which destinations received a draft, and resolve an
uncertain result without creating duplicates. Publication remains a human action.

The current connector supports channel lookup and `type: draft` creation. It
returns postId/integration receipts. Credentials are tenant-owned and encrypted;
owners connect/disconnect; owner/staff can hand off. The server rechecks consent
and revision after channel lookup. Redis AOF/noeviction holds non-expiring claims
keyed by organization, connection, asset, revision and the exact destination set.
There has been no real connected-workspace acceptance run.

Current text destinations are the adapter's `TEXT_POSTIZ_PLATFORMS`, not a promise
of every social network. The calendar and Postiz channel catalogs differ: preserve
the actual integration identifier instead of coercing unsupported channels into
the calendar's enum. Media-dependent destinations retain manual export.

## Slice A: live proof using the existing adapter

1. Record the installed/hosted Postiz version or capture date and read the current
   official integration-list/create-post contracts before the run.
2. Use one controlled organization, dedicated workspace and owned platform account.
   The owner connects its key; the UI never returns that key.
3. Create a fictional text asset with no beneficiary PII, review/approve it, and
   explicitly select one supported destination.
4. Send it and inspect the actual Postiz workspace. Match the returned integration,
   post ID and exact content/revision. Verify it is a draft, not published.
5. Repeat the identical handoff; observe one provider draft and a replay receipt.
6. Exercise a disconnected/disabled channel, stale revision, revoked consent,
   invalid credentials, provider error and uncertain timeout with controlled
   fixtures. Record which cases were live versus simulated.

No action in this spec authorizes posting to a real NGO's public account. Final
publication, if needed for a pilot, is a separate explicit human action.

## Slice B: durable per-destination state

The exact-set Redis key cannot describe overlapping requests such as A followed
by A+B. Before broad distribution use a per-destination admission identity, so
destination A for the same revision is not sent again when B is added.

Proposed HandoffAttempt fields: id, organizationId, connectionId, contentAssetId,
assetRevision, bodyHash, integrationId, providerIdentifier, admissionKey, state,
providerPostId nullable, createdBy, createdAt, updatedAt, resolvedBy/resolvedAt/
resolutionNote nullable. Store safe error codes, not response dumps, keys or copy.
Tenant references are checked on both insertion and retrieval. Add a unique
constraint on the stable organization/connection/asset/revision/destination identity.

| State | Meaning | Retry rule |
|---|---|---|
| admitted | Durable claim committed; dispatch has not been conclusively resolved | After a crash treat as uncertain; never infer that nothing was sent |
| complete | Valid provider receipt for this destination/revision is durable | Return the recorded receipt; do not send again |
| uncertain | Timeout, partial/malformed response or failure after possible provider admission | Reconciliation required; no automatic replay |
| not_sent | Validation/admission failed before any provider dispatch | Fix the cause and allow a fresh validated attempt |

Distinguish an API request rejected before dispatch from a provider timeout. An
HTTP error is only proof of non-admission if the tested provider contract says
so; the current adapter's generic exception is not such proof.

Dispatch one destination at a time using the connector's existing list interface
with one selected channel. Commit each claim before its network call and each
receipt afterwards; never hold a database lock across provider I/O. A later
destination failure does not erase earlier success. Replays skip completed
destinations, block uncertain ones and explicitly identify those not attempted.
Claims also suppress concurrent requests from different API processes.

Key rotation must not reset duplicate protection for the same connection/workspace.
A workspace identity change needs an explicit operator-reviewed connection change;
do not reset history just because a new key was entered. A retry never bypasses
current plan, role, approval, revision, active consent or destination membership.

## Proposed API and UI

Keep `POST /content/:id/postiz-draft` and its existing request fields. Extend its
response with destination outcomes without removing existing receipt fields.
All destinations complete: 201, or 200 on replay. Any uncertain outcome: explicit
502/409 reconciliation response with completed/uncertain/not-attempted entries;
never return a blanket successful handoff for a partial result.

Add tenant-scoped `GET /content/:id/handoffs` for permitted read-only history.
Show destination, approved revision, submitted time, outcome and provider receipt.
The normal UI cannot clear a claim or convert uncertainty to failure. An ops-only
reconciliation command records the evidence, operator and resolution, without
printing secrets. No new admin web role is introduced.

Campaign Studio separates "Staged in Postiz" from "Published — manually confirmed".
Use PublicationRecord from [02](02-campaign-studio-lifecycle.md) for the latter.
A provider receipt alone never creates publication evidence. A later consent
revocation blocks new handoffs and prompts manual action on an already staged
draft; it does not claim the remote draft was deleted.

## Legacy claims and migration

Existing Redis claims remain authoritative. Do not delete them, apply a TTL or
start a new ledger as though the old claims did not exist. Current hashes do not
encode reversible asset/tenant metadata, and some pending records may not be
fully reconstructible from receipts/logs.

Inventory claims read-only, correlate known receipts/security events, and record
explicit reconciliation. Block affected new/overlapping handoffs when legacy
admission cannot be proved safe. Do not manufacture completed receipts or absent
remote drafts. Back up both Postgres and Redis before the transition. During a
rollback, disable new handoffs unless the old path also consults the new ledger;
manual export and history remain available.

## Entitlements, boundaries and observability

Growth/Pro distribution gate is unchanged. Owners manage connections; owner/staff
hand off; viewers cannot send. Only fixed operator-controlled HTTPS endpoints
are allowed. Keys never follow redirects or reach logs, browsers or AI prompts.
Log organization, actor, attempt ID, destination, revision, result and duration.
Retain enough ledger identity to prevent duplicate external writes; body retention
is not required. Apply the existing rate/size limits to each request and prevent
an unbounded fan-out. No automatic background retries of unknown external writes.

## Acceptance and verification

- [ ] A live owned workspace contains exactly the approved draft for the selected
      integration; the evidence records a real receipt and draft-only state.
- [ ] A→A+B and A+B→B+C each stage only previously unsubmitted destinations.
- [ ] Concurrent identical requests produce at most one provider call per destination.
- [ ] A crash after dispatch/before receipt persistence remains uncertain after restart.
- [ ] Redis/Postgres failure before admission sends nothing; a later persistence
      failure does not grant permission to send again.
- [ ] Partial provider responses, malformed receipts and disabled/foreign channels
      have explicit outcomes; none become a false published state.
- [ ] Revoked consent/stale approval/Free/Starter/viewer/cross-tenant requests are
      blocked before new external writes.
- [ ] Legacy uncertain claims remain protected throughout migration and rollback.

Relevant files: `packages/connectors/src/postiz/index.ts`,
`apps/api/src/routes/campaigns.ts`, `apps/api/src/lib/delivery-store.ts`,
`apps/api/test/{postiz-connector,workspace-studio}.test.ts`, Campaign Studio.
See [the current adapter record](../../../plans/workspace-studio-2026-11-28.md).

Open decisions: approve the ledger/migration design, its retention and operator
reconciliation procedure. Provider publication lookup/webhooks and media support
are UNKNOWN/not in this slice; do not invent endpoints or polling behavior.
