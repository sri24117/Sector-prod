# Specification 02: Campaign Studio lifecycle

Date: 2026-11-28. Status: PROPOSED. New relational schema/API contracts below
need review before implementation. Existing ContentAsset and CalendarItem remain
the sources of truth for copy and scheduling.

## Goal and user

Give an NGO comms generalist one place to manage a campaign from objective to
approved drafts and recorded publication. Show what is blocked, what needs review,
and which channels still need action. An NGO owner or staff member manages it;
a viewer reads the permitted campaign summary without write/export controls.

## Current behavior

`POST /campaigns` creates one existing calendar entry per selected channel for
one ContentAsset. There is no campaign entity, grouping, audience or publication
history. Content has a mutable revision; edits reset approval. Campaign downloads
and Postiz handoff already enforce approval and active consent. Calendar dates
are date-only values interpreted in Asia/Kolkata.

## Scope and workflow

1. Create a campaign with a name, objective, intended audience and optional date
   range. Empty campaigns are valid; opening one does not consume content allowance.
2. Attach existing calendar items, or select an existing draft and add its channel
   entries. Creating a new draft continues through Content Studio and its quota.
3. Show a channel checklist with draft title, planned date, responsible person,
   current revision and a computed readiness reason.
4. Link directly to the existing draft editor/approval/consent screen. An edit
   immediately makes the corresponding planned revision stale.
5. Export an approved manual pack, hand off to Postiz when entitled/configured, or
   record an explicit manual publication confirmation after the human posts it.
6. Archive a campaign without deleting content, calendar items or historical proof.

No paid ads, campaign budget, automatic publishing, generated channel variants,
reach/donation attribution, new content editor or general CRM is included.

## Proposed storage and invariants

| Record | Minimum proposed fields | Invariant |
|---|---|---|
| CampaignGroup | id, organizationId, name, objective, audience, startDate/endDate nullable, lifecycle active/archived, revision, createdBy, createdAt, updatedAt | Dates ordered; optimistic revision on edits; all reads/writes tenant-scoped |
| CampaignItem | id, organizationId, campaignGroupId, calendarItemId, plannedAssetRevision, createdAt | One calendar item belongs to at most one campaign group; referenced group/item/asset belong to the same tenant |
| PublicationRecord | id, organizationId, campaignItemId, contentAssetId, assetRevision, bodyHash, channel, publishedAt, confirmedAt, confirmedBy, url nullable, evidenceNote, supersedesId nullable | Append-only manual evidence; one initial record per item/revision/channel; one successor per superseded record; no raw body or beneficiary names duplicated |
| CampaignRequestReceipt | id, organizationId, operation, requestKeyHash, requestBodyHash, resultIds, createdAt | Unique tenant/operation/request key; written with the mutation, retained for the documented retry window |

Use compound tenant constraints/repository checks for supplied foreign IDs. A
UUID alone is not authorization. A campaign does not own or duplicate a content
body. Publication revision/hash are historical facts and do not change when the
asset is later edited. Corrections append a superseding record with a reason;
ordinary users cannot erase publication history. Counts use the current head of
the correction chain, not every evidence event. Two concurrent corrections to
the same head cannot both succeed.

Proposed input limits: name 2–120 chars, objective/audience 3–500 chars; dates use
the existing calendar validation. Validate public URLs through the shared URL
boundary if supplied; recording a link does not fetch or independently verify it.
Email/offline publication can use a note rather than inventing a public URL.

## State model

Persist only group lifecycle active/archived. Compute item readiness from actual
asset revision, approval, current consent, calendar data and distribution evidence:

| Display state | Meaning | Allowed next action |
|---|---|---|
| Draft / review required | Draft is unapproved or its revision changed | Open the latest draft; review again |
| Consent required | Featured people lack the necessary active consent | Resolve consent; export/handoff stays blocked |
| Ready for manual posting | Current planned revision is approved and permitted | Export; record publication after the human acts |
| Draft staged in Postiz | A completed provider receipt exists for that destination/revision | Review/publish in Postiz; never display as published |
| Published — manually confirmed | A human supplied the publication time/evidence | View evidence or append a correction |
| Historical publication; action required | Published revision differs or consent was later revoked | Keep history visible and explain the remediation action |

A date passing does not publish anything. Do not apply a global campaign
"approved" flag that bypasses individual asset/consent gates. Readiness is
recomputed at each export/handoff, not trusted from an earlier screen load.

## Proposed API and compatibility

Keep the existing `POST /campaigns` request/response unchanged for old clients.
Introduce the grouping resource separately; keep the UI at `/campaigns`.

| Endpoint | Contract |
|---|---|
| GET /campaign-groups | Tenant-scoped bounded/cursor-paginated summaries; computed counts |
| POST /campaign-groups | Create from validated name/objective/audience/date range; 201 |
| GET /campaign-groups/:id | Group, items, readiness and permitted evidence; unknown/other tenant 404 |
| PATCH /campaign-groups/:id | Expected revision plus changed fields or archive action; stale 409 |
| POST /campaign-groups/:id/items | Attach a scoped calendar item or create channel entries from asset/revision in one transaction |
| DELETE /campaign-groups/:id/items/:itemId | Detach only; reject if it would orphan historical evidence; do not delete the draft |
| POST /campaign-groups/:id/items/:itemId/publications | Current reviewed revision, explicit human confirmation, publication time and evidence; idempotent replay |
| POST /campaign-groups/:id/export | Produce the existing manual-pack format after rechecking every selected item |

Every mutation is owner/staff plus existing content entitlement (Starter+).
Postiz actions separately require distribution (Growth/Pro); connection management
remains owner-only. Viewers cannot export or confirm publication. Free requests
return the existing plan-required response. Related rows commit atomically. Use
the per-org request receipt for create/attach/publication retries; commit it with
the affected rows and replay the recorded result. Mismatched key reuse returns
409, never a second insert. A detached item does not erase the receipt or make a
replay create it again. Publication times cannot be in the future; corrections
preserve the original confirmation time.

## UX and outcome dashboard

Campaign overview shows objective, progress and the next incomplete item. Detail
shows a short channel checklist; keep the current calendar as the date-oriented
view. On mobile use cards rather than compressing a wide editable grid. Reuse
AppShell/links and the existing editor instead of introducing another navigation
system. Empty state: "Create a campaign" and "Plan without a campaign".

Show completed drafts, staged destinations and manually confirmed publications
as separate counts. Feed next actions into [07](07-next-actions-and-outcomes.md).
Do not label export or Postiz staging as reach, engagement or conversion.

## Failure handling and rollout

Stale asset/group revision: keep form input, reload the conflicting item and ask
for another review. Missing consent: identify the blocked item without leaking
other tenants' records. Multi-channel creation failure rolls back all entries.
Provider errors follow [03](03-postiz-live-distribution.md). Existing ungrouped
calendar items remain valid; do not infer historical campaigns or publication.

Slice A: group/create/attach/archive and computed readiness. Slice B: manual
publication evidence and campaign detail progress. Slice C: integrate per-channel
Postiz history from 03. Add the new tables additively; deploy the API before UI
controls. UI rollback hides grouping and preserves existing calendar access/data.

## Acceptance and verification

- [ ] Starter owner creates an empty group and attaches an existing asset to two
      channels without increasing the content piece count.
- [ ] Concurrent/retried attachment and publication confirmation do not duplicate
      entries; stale revisions produce 409 and preserve input.
- [ ] Editing a draft or revoking consent immediately blocks later exports and
      handoffs. Existing publication evidence stays truthful and visible.
- [ ] A Postiz receipt produces staged status only. Calendar dates alone never
      produce a published status.
- [ ] Free/viewer writes are refused; every supplied group/item/asset/evidence ID
      has cross-tenant negative coverage.
- [ ] An archive operation retains all historical records and existing drafts.
- [ ] The complete create → edit → approve → export → confirm workflow works at
      phone/desktop sizes and with keyboard navigation.

Relevant files: `apps/api/src/routes/{campaigns,calendar,content}.ts`,
`apps/web/src/app/{campaigns,calendar}/`, `apps/web/src/lib/content-studio.tsx`,
`packages/db/src/{schema,tenant-scope}.ts`, `packages/shared/src/plans.ts`.

## Decisions to review

Approve the proposed storage, manual-publication evidence policy, correction/
retention behavior and request-receipt retry window. Starter+ follows the existing
manual campaign scope; any new
limit or higher-tier gate is a separate pricing decision. No migration or
entitlement change is authorized merely by writing this spec.
