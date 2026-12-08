# Workspace, Content Studio and assisted distribution

Implemented locally from the founder's 2026-11-28 request: faster navigation,
responsive UI, Content Studio, plan consistency, optional Postiz distribution,
an MVP help chat and public website competitor comparison. The founder explicitly
selected Postiz plus manual export and public website comparison in this session.

## User workflow

The workspace shell stays mounted during internal navigation. Next.js links replace
document reloads. Session identity is loaded by the shell, refreshed on focus and
after profile updates. Navigation shows immediate feedback and the mobile drawer
supports Escape, keyboard focus containment and close-on-navigation. Fonts are
local, so rendering does not wait for Google Fonts.

Content Studio provides Library, New draft, Brand voice and Consent tabs. Manual
writing works without an AI key. New drafts include source facts and an explicit
beneficiary declaration. Editing increments the revision and resets approval.
Approval requires a human review. Export rechecks active, appropriately scoped
consent in the caller's organization. Existing monthly allowances are unchanged.

Campaign Studio uses existing ContentAsset and CalendarItem records. It can add
one calendar entry per selected channel in one insert, without duplicating the
content. There is no new campaign schema or migration. Manual campaign packs go
through the same approval and consent gate as text exports.

## Entitlements

| Workflow | Free | Starter | Growth | Pro |
|---|---|---|---|---|
| Audit and manual fix guidance | Yes | Yes | Yes | Yes |
| Product guide | Yes | Yes | Yes | Yes |
| Content, consent, brand voice and calendar | Locked | Yes | Yes | Yes |
| Manual campaign planning and export | Locked | Yes | Yes | Yes |
| Public website peer comparison | Locked | Yes | Yes | Yes |
| Assisted Postiz draft handoff | Locked | Locked | Connection required | Connection required |
| Ad Grants | Locked | Locked | Locked | FCRA and live integration required |

The new Postiz entitlement follows the existing Growth/Pro scope for advanced
assisted posting. Peer comparison is part of the existing paid research scope.
Prices, invoice/waitlist activation, seat limits and monthly piece allowances have
not changed. Plan readiness distinguishes entitlement from provider setup.

## Postiz connection and handoff

Use one dedicated Postiz workspace and key per organization. Owners connect it in
Campaign Studio. Keys are stored in the existing AES-GCM-encrypted platform
connection, never returned to the browser. Staff can hand off approved drafts;
viewers cannot write or export. The operator may set POSTIZ_API_URL for a trusted
HTTPS Public API endpoint; the default is https://api.postiz.com/public/v1.
The organization cannot choose an arbitrary endpoint. Redirects never receive
the API key, and the existing guarded agent checks the connected IP.

The connector uses the official [integration list](https://docs.postiz.com/public-api/integrations/list)
and [create post](https://docs.postiz.com/public-api/posts/create) contracts. It
creates `type: draft` only. LinkedIn, LinkedIn Pages, Facebook, Threads, Bluesky,
Mastodon and Telegram text destinations are supported. Media-dependent destinations
use manual export. Platform-specific media, final approval and publication happen
in Postiz. SEctOr does not claim automatic publishing or scheduled delivery.

Before each handoff the server checks plan, role, tenant, asset revision, approval,
active consent and channel membership in that organization's Postiz workspace.
Revision and consent are reread after the provider's channel lookup.

Redis records a deterministic key from the organization, connection, asset,
revision and sorted destination IDs before any external write. Completed attempts return the
existing receipt. Pending or uncertain attempts never automatically retry. Keys
do not expire. This uses the existing Redis AOF/noeviction service. A Redis failure
before admission sends no content; a failure after provider admission is treated
as uncertain, never as permission to send again.

Operations can locate an uncertain attempt by its SHA-256 key in the security
event log and `sector:postiz-draft:<key>` in Redis. Reconcile against the actual
Postiz workspace before any manual retry. Do not blindly delete pending records.
Revoking consent blocks subsequent handoffs; removing an already handed-off draft
is a manual action in Postiz. Back up the Redis data alongside the existing stack.

## Product guide

The guide is a plan-aware help chat, not an LLM pretending to answer questions.
It explains actual workflows and links to the relevant screen. It reads only the
authenticated organization's plan, FCRA status and latest audit when relevant.
Chats are held in the browser session, not stored in the database or sent to an
external AI provider. It never performs mutations. AI content generation continues
to use the existing configured provider and beneficiary masking.

## Brand & Peers

Owner/staff can compare their saved website with up to two public website URLs.
The existing guarded network boundary checks initial URLs and every redirect at
connection time. Responses have byte and time limits, and comparisons share the
audit concurrency budget. Input is rate-limited. Scripts are never executed.

The result shows fetched sources and capture time, title, meta description, H1/H2
structure, opening copy, visible involvement actions, numeric impact statements
and organization JSON-LD. Recommendations identify a missing own-site signal found
on a peer. No traffic, revenue, social reach or subjective brand-quality score is
invented. Unreadable pages show “could not check.” This is separate from the
existing research report's owner review/release process. Comparisons are ephemeral.

## Verification and remaining live checks

API tests cover all four plans, roles, tenant isolation, consent, revision checks,
duplicate handoffs and uncertain outcomes. A local HTTP provider verifies Postiz
headers and `type: draft` payloads. A browser fixture exercises manual drafting,
approval, download, multi-channel calendar planning and campaign export. Responsive
and keyboard checks cover phones, tablets and desktop. The full existing test
suite includes invitations and DB integration.

Live AI generation and a real Postiz handoff require configured credentials and
connected platform accounts; they were not performed. The existing Google Ads
gateway is still unavailable: setting a key alone does not implement live
monitoring. The plan UI identifies that integration and approval dependency.

### Local verification record

- `pnpm test`: 342 tests passed across the packages with tests, including all
  195 API tests and the invitations, DB integration and Chromium egress suites.
- `pnpm typecheck`, `pnpm lint` and `pnpm build`: passed. Windows local builds
  use normal Next.js output; Linux Docker builds retain standalone packaging.
- Browser: draft creation, human approval, text download, two-channel campaign
  calendar insertion and campaign download passed with a local Starter fixture.
- Free, Starter, Growth and Pro were checked with separate local fictional
  accounts. No real invoice, notification, AI request or Postiz post was sent.
- Six data-loaded screens at 320, 390, 768, 1024 and 1440 px: no horizontal
  overflow in 30 checks. Mobile drawer, focus handling and guide Escape passed.
- Optimized local frontend, four warm route switches: 133–173 ms to the new page
  heading (median 138.5 ms), no document reload and no repeated session request.
  This is a local measurement, not a production latency guarantee.
