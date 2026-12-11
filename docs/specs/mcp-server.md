# Spec: SEctOr MCP server

Status: design + stub (`tools/mcp-server/`). Not wired to the API. Implementation
needs the HUMAN DECISIONS below and an API-token change owned by the backend and
database specs.

## Job

Let an NGO's staff, or SEctOr's own team, work with their SEctOr data from any
MCP client (Claude Desktop, Claude Code, claude.ai): "what did last week's audit
find?", "draft three posts for Saturday's camp from the report", "what is on the
calendar this month?". The marcom roadmap's phase 2 ("agent + MCP") starts here.

## Why

Most of SEctOr's value is reading audits and reports and turning them into
content. Doing that through Claude, with SEctOr as the system of record and the
approval gate, is cheaper to build than more UI and keeps the "AI never pulls the
trigger" rule visible.

## Guardrails

1. **A client of the public API, never of the database.** Every tool calls an
   existing `apps/api` route with the user's own credentials. Tenant isolation
   (`scopedDb`), roles (`owner` / `staff` / `viewer`) and plan gating stay where
   they are and are not reimplemented. The MCP server holds no `DATABASE_URL`.
2. **Read, and draft. Nothing else.** No tool approves, publishes, schedules on a
   platform, applies a website fix, restores, spends, deletes or invites. Those
   routes are left out of the catalogue on purpose, not just permission-checked:
   `POST /content/:id/approve`, `/content/:id/postiz-draft`, `/content/:id/export`,
   `/findings/:id/remediate`, `/remediations/:id/restore`, `/ad-grants/*` writes,
   `DELETE` anything, `/connections/*`, `/invitations`, `/auth/*`.
3. **Drafts land in the existing review queue.** `create_content_draft` calls
   `POST /content`, which already stores `status: "draft"`, enforces the monthly
   allowance, and refuses a draft that neither names the people featured nor
   declares that nobody is identified. Approval stays in the SEctOr UI.
4. **DPDP.** An MCP client sends tool results to a non-Indian LLM. Tools must
   return only what `docs/security/security.md` allows to leave India-hosted
   storage: no consent records, no beneficiary names, photos or quotes. Content
   tools return titles, status, channel and dates, and drop `beneficiaryRefs`
   and source facts. See HUMAN DECISION 3.
5. **Idempotent writes.** `create_content_draft` takes a client `requestId`; the
   API must treat a repeat as the same draft (needs a backend change, see below).
6. **Audit trail.** Every tool call is logged as a security event with the token
   id, tool name and organization, using the existing `logSecurityEvent`.

## Tool catalogue (v1)

| Tool | API route | Min. role | Notes |
| ---- | --------- | --------- | ----- |
| `run_free_audit` | `POST /audit` | none | Public 7-check audit of any URL; rate-limited by the API. |
| `list_audits` | `GET /audits` | viewer | Org's saved audits. |
| `get_audit` | `GET /audits/:id` | viewer | Findings with severity and fix text. |
| `list_reports` / `get_report` | `GET /reports`, `GET /reports/:id` | viewer | Full reports (JSON, not the PDF). |
| `get_organization_profile` | `GET /organization/profile` | viewer | Name, cause areas, locations, FCRA status flag only. |
| `get_calendar` | `GET /calendar`, `GET /calendar/plan` | viewer | Month view and suggested plan. |
| `list_content` / `get_content` | `GET /content`, `GET /content/:id` | viewer | Fields filtered per guardrail 4. |
| `list_remediations` | `GET /remediations` | viewer | What was applied to the website, read only. |
| `create_content_draft` | `POST /content` | staff | Draft only, goes to the review queue. |
| `add_calendar_entry` | `POST /calendar` | staff | A planned slot, not a scheduled post. |

The stub in `tools/mcp-server/server.mjs` lists exactly these, with input schemas.

## Auth and transport

- **v0, local (stdio).** The user runs the server on their machine with
  `SECTOR_API_URL` and `SECTOR_API_TOKEN`. Good for SEctOr's own team and testing.
- **v1, remote (Streamable HTTP at `https://api.<domain>/mcp`).** OAuth 2.1 as the
  MCP authorization spec requires, so an NGO adds SEctOr as a connector in Claude
  without handling tokens. Runs inside the API process (modular monolith, no new
  service), so no ADR for a new service is needed; the OAuth server is new auth
  design and does need one.

**Prerequisite owned by backend + database:** the API authenticates only session
cookies today. MCP needs per-organization API tokens: hashed at rest (like
sessions), scoped to one organization, one role ceiling (`viewer` or `staff`,
never `owner`), revocable from the account page, with last-used time. That is an
auth design change, so CLAUDE.md §7 applies: it needs an approved spec first.

## HUMAN DECISION REQUIRED

1. Who gets MCP first: SEctOr's own team only (v0, stdio), or pilot NGOs too (v1,
   OAuth)? Recommendation: v0 for the team during the pilot, v1 after it.
2. Is MCP part of a paid plan, or available to every plan? (Plan gating exists:
   `apps/api/src/auth/plan.ts`.)
3. May content drafts' text (which can mention programmes and places, not people)
   go to Claude through MCP, given the DPDP processor position? Recommendation:
   yes for draft text and titles, never for `beneficiaryRefs`, consents or source
   facts, and say so in the data-processing addendum.

## Done (for implementation, later)

- API tokens exist per the prerequisite, with tests for cross-tenant refusal and
  role ceiling.
- `tools/mcp-server` calls the API for every tool in the table, with a test per
  tool against `apps/api` test helpers, including a viewer token refused on
  `create_content_draft` and a token from org A refused on org B's audit.
- A test proves no tool's output contains `beneficiaryRefs` or consent data.
- Verified by hand in Claude Desktop: list audits, draft a post, see the draft in
  the SEctOr review queue, and confirm nothing was published.
