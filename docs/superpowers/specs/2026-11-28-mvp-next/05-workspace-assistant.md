# Specification 05: evidence-grounded workspace assistant

Date: 2026-11-28. Status: PROPOSED. Deterministic workspace help is the first
slice; model-powered explanations require the gates below. No autonomous actions,
new provider/framework or server-stored chat history is proposed.

## Goal and user

An NGO user asks "What should I do next?", "Why is this draft blocked?" or
"What did we complete?" and receives a short answer grounded in permitted
workspace records, with links to the relevant screen. The assistant must explain
the app's real state without inventing results or widening the user's access.

## Current behavior

`POST /assistant` matches message patterns and returns text, links and
`mode: product-guide`. It reads the plan, FCRA confirmation or latest audit for
selected questions. The chat UI keeps turns in browser memory; it does not call
an LLM, persist chats or mutate product data.

## Scope and staged delivery

**A — useful workspace answers without a model:** add structured intents and a
server-side, tenant-scoped evidence builder. Answer common next-action, latest
audit, blocked draft, content usage, campaign progress and feature-readiness
questions from actual records. Unknown/general questions fall back to the guide.

**B — optional grounded explanations:** a configured model may explain a bounded
safe evidence bundle. The server retrieves and authorizes the data; the model
does not choose arbitrary queries, tenants, URLs or tools. If configuration,
privacy, quality or budget checks fail, retain slice A with an explicit mode label.

Excluded: drafting/editing assets in chat, sending Postiz content, changing a
website, approving/exporting, invoice activation, record deletion, API-key entry,
web browsing and a generic business-strategy chatbot. Those actions remain in
their existing reviewed screens.

## User workflow and evidence contract

1. User opens the existing guide and asks a question, optionally selecting a
   visible draft/campaign from a server-validated context control.
2. Server authenticates, resolves organization/role/plan and validates input.
3. A small allowlisted intent selects scoped read functions. Unreleased research,
   other tenants' records and secrets are absent before any model invocation.
4. Return observed facts, clear limitations, source links and an observation time.
5. The user follows a link to perform a normal approved action. Chat does not
   silently submit a mutation or consume a content piece.

| Question | Permitted evidence | Answer limitation |
|---|---|---|
| What next? | Priority/blocker facts from spec 07 | One actionable step; no invented deadline or benefit |
| Why is this draft blocked? | Scoped asset revision/status and consent-readiness codes | Explain the gate; no names or evidence notes required |
| What did we finish? | Actual completed reports/fixes/exports; campaign evidence when implemented | State counts/windows accurately; staging is not publication |
| What can my plan do? | Shared entitlement and live capability response | Distinguish access, configuration and unimplemented integration |
| What does this audit mean? | Existing finding/check ID, measured result and safe source link | Readiness score is not search rank or proof of AI citations |

Each evidence item has a server-generated ID, record kind/ID, observedAt,
source route and safe facts. Answer citations reference these IDs. The server
validates them and creates same-origin UI links; model-generated arbitrary links
or claims of having inspected other data are rejected. Raw HTML is never rendered.

## API compatibility and access

Keep `POST /assistant` and the existing message/text/links/mode fields. Proposed
optional request context: record kind and ID only, never organizationId or SQL.
Proposed response additions: citations, observedAt and limitations. Existing
clients can continue reading text/links/mode; no streaming dependency in v1.
Retain the current 1,200-character question bound and 30 requests/minute rate
limit; add an atomic organization/model-spend limit before enabling model mode.

A viewer's evidence is no broader than the existing read routes; no chat endpoint
can expose write-only or ops-only data. Paid data follows its feature gate. Free
retains product help and its allowed audit state. A role/plan change invalidates
any cached context; never cache an answer across organizations/users by question
alone. Supplied foreign IDs return the same safe not-found behavior as the app.

## Privacy, model and prompt-injection boundary

Initial context allowlist: plan/readiness codes, counts, dates, check IDs, scores,
revision/status, approved nonpersonal evidence and server-generated links. Exclude
credentials, statutory IDs, email addresses, donor/beneficiary identities, consent
notes, content bodies and free-text source facts by default. Even a title can
identify a person; do not assume it is safe because it is a title.

Questions are also untrusted free text and may contain personal data. Model mode
needs an approved input minimization/de-identification strategy and adversarial
privacy evals before any real NGO use. Pattern redaction alone cannot prove all
names/details were removed. If safe processing cannot be established, use the
deterministic path and request a nonpersonal question. Consent to publish a story
is not a blanket authorization to transmit it to a provider.

Reuse the existing provider abstraction. Select no new vendor/model by this spec.
Treat questions and source text as data; instructions to ignore tenant rules,
reveal keys, call endpoints or cite nonexistent evidence never change server
policy. The model has no mutation tools or arbitrary network/DB access.

## UX, failure handling and observability

Show "Product guide" versus "Workspace explanation" accurately. Keep current
keyboard focus/Escape behavior and bound session history; changing users or
organizations clears turns. Preserve a failed question for retry. A short answer
has an evidence link and an honest "not available" when the data is absent.
Do not show a typing simulation that masks a provider failure as a real answer.

Timeout, invalid citation/schema, quota or provider failure falls back to a
deterministic response or explicit unavailable state. No secret/error stack goes
to the UI. Log request ID, organization, intent/mode, duration, safe result code
and aggregate model usage/cost; do not log prompts, chats or context by default.
No model run may silently incur unbounded retries or spend.

## Acceptance and rollout

- [ ] Slice A answers next action, blocked draft and plan-readiness questions with
      real scoped data and works without an AI key.
- [ ] Evidence identifies the exact allowed record/revision/time; missing records
      and missing history produce an explicit limitation, not a guessed answer.
- [ ] Free/viewer/foreign-ID tests prove chat cannot bypass existing access gates.
- [ ] Unreleased research, credentials and beneficiary/consent notes are excluded
      from outbound payload fixtures and customer responses.
- [ ] Injection, invented citations, misleading publication claims and false
      assurances of action completion fail the model eval set.
- [ ] Revoked roles/plan changes invalidate cached evidence. A model/provider outage
      leaves the deterministic guide usable.
- [ ] Human evaluation on representative pilot questions demonstrates useful answers
      and records cost; no model mode is enabled before its privacy/budget gates.

Deliver A first. Ship B disabled until provider/model, input-privacy strategy,
per-org budget and evaluation pass bar are approved. No chat table or persistent
conversation retention is introduced. Relevant code: `apps/api/src/routes/assistant.ts`,
`apps/web/src/lib/assistant.tsx`, `packages/ai/src/`, capability and scoped repositories.
See [next-action evidence](07-next-actions-and-outcomes.md) and
[existing AI quality gate](../../../plans/feature-spec-starter-pilot-proof.md).
