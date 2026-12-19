# SEctOr · A simpler product for NGO communications teams

**Founder proposal · 19 December 2026**  
Assumption for planning — ₹1 crore and ₹10 crore mean annual recurring revenue (ARR), excluding GST. These are targets, not current sales or a forecast. No prices, entitlements or roadmap commitments change with this document.

## The bet

**One programme update becomes a donor-ready story the director can approve and the team can reuse.**

Start with Indian NGOs where one person manages communications, a director approves the work, and programme staff send figures in separate messages and spreadsheets. Recruit organizations that already produce regular donor updates. Frequency is more important than headcount. If the job happens once a year, a monthly tool may be a poor fit.

The website audit is a credible introduction. It solves a finite problem. Test whether evidence gathering, revisions and approval create the repeated use needed for Growth. Follow the [Week 1 spec](feature-spec-week-1-pilot-readiness.md) to make the entry product reliable first.

## What the customer sees

### Public website

Lead with the working offer today. “Find what your NGO website is missing.” One URL field and **Check my website**. Show a real sample, the scope of the checks and the price before asking for contact information. After the results, offer one next action based on what was found. A site with correct schema should never be sold a redundant fix.

After validating the recurring workflow, test a separate page for communications leads. “Turn this month’s programme results into a donor update your director can approve.” Show one anonymized before-and-after example. Ask visitors to bring last month’s report. Test this channel alongside the free audit. Measure which one produces repeat customers.

### Signed-in workspace

| Destination | The question it answers | Existing tools it can absorb |
|---|---|---|
| **Today** | What needs my attention? | Overview, next action, pending reviews and recent output |
| **Website** | What should we fix and did it work? | Audits, reports, fixes, research and peer comparisons |
| **Updates** | What are we sending this month? | Content Studio, campaigns, calendar and approved versions |

Put organization details, team, brand settings, consent records, integrations and plan usage under the organization menu. Keep required consent and review checks in the writing flow. Keep history reachable from each item. Put future integrations on the plan page until usable. Preserve existing links and server-side permissions.

Free and Starter users land on their website task. Growth users see their current update and the next unresolved step. A director invited to review opens the relevant version immediately. Viewers get a read-only view. This navigation is a proposed experiment after Week 1.

### A realistic Today screen

Illustrative data only. The donor-update workflow is proposed.

> **December programme update**  
> Learning centres · Due Friday · Draft 2  
>  
> **One figure needs a source**  
> The draft says 84 children attended. The register lists 84 visits. A child may have attended more than once.  
>  
> **Review this figure**  
>  
> Last approved update · November · View document

The most valuable interaction is catching the difference between visits and children before publication. The writer can change the claim to “84 visits” or provide a verified distinct count. Show the source, date and reviewer alongside the sentence. Pilot this with a human checklist before building automated checks. Never silently rewrite a figure.

**Layout rules** — One primary action per state, one short explanation and a secondary link to the previous output. Keep the current type and green accent. Use a single reading column on phones. On larger screens place the source next to the draft during review. Show the full document before asking for approval. Use text alongside status colors, visible keyboard focus and an explicit retry for failed saves.

## The smallest paid experiment

| Step | What the person does | What the product must preserve |
|---|---|---|
| 1. Brief | Enter period, activity, place, result and source. Start with aggregate data. | Meaning, units, date range and source reference |
| 2. Draft | Write a short paragraph or start from a template. | Editable text, unresolved questions and original facts |
| 3. Review | Director checks the figures, requests an edit or approves a specific version. | Reviewer, version and decision. Material edits need renewed approval |
| 4. Use | Download the approved update. Optionally adapt it into a LinkedIn post and a WhatsApp message. | Recheck channel-specific consent and approval. Never infer that a download was sent |
| 5. Return | Next month, reuse the structure and compare what changed. | Clear old figures from the new draft. Require fresh sources for the new period |

**Reuse now** — Manual drafts, source facts, version checks, approval, consent checks and export. Existing calendar entries are plans. Posting stays manual. The [monthly pack pilot](feature-spec-monthly-content-packs.md) can inform version tracking and handoff.

**Test by hand first** — A one-page donor template, director review, source annotations and confirmation that the recipient used the document. Work with aggregate or redacted examples and permission. Keep material inside approved channels. The [donor reporting proposal](feature-spec-fundraising-and-donor-reporting.md) describes future capabilities. Do not sell automated fact verification or a working donor-report generator today.

**Defer** — Additional navigation, donor CRM, payment collection, automatic publishing, ad monitoring, a new AI provider and a separate research workspace. Do not require a phone integration to learn whether a customer reuses a message.

## How the numbers work

Use the [current prices](../../packages/shared/src/plans.ts). Required active organizations equal the target divided by annualized subscription value, rounded up. The one-time Starter offer generates cash and learning. It contributes zero recurring revenue.

| Subscription scenario | Annualized value per organization | ₹1 crore | ₹10 crore |
|---|---:|---:|---:|
| Growth paid monthly at ₹5,999 | ₹71,988 | 139 | 1,390 |
| Growth paid annually | ₹53,999 | 186 | 1,852 |
| Pro paid monthly at ₹12,999, waitlisted | ₹1,55,988 | 65 | 642 |

Only use Growth for the operating plan today. These are steady-state counts at list price. Monthly invoices are manually renewed. Discounts, credits, lost accounts, collection delays and a midyear ramp affect cash received. An end-of-year run rate is different from revenue earned during that year.

**Capacity test** — At 1,390 customers, one hour of staff work per customer each month takes 1,390 hours. At 15 minutes it still takes roughly 348 hours. Track onboarding separately from recurring service time. If a customer needs bespoke writing every month, cost and price that service separately before scaling. Measure staff time, provider spend and support cost per retained account.

**Acquisition test** — The website buyer and the communications buyer may differ. Compare the audit route with direct introductions through NGO networks. Track qualified introductions, first paid update and second paid month by channel. At an illustrative 2% monthly loss, 1,390 accounts would need about 28 replacements a month just to stay level. Use observed losses once available.

## What would change the decision?

These are proposed decision thresholds for a small pilot. Record failures and exceptions. A five-team trial gives a direction for the next experiment, not proof of market demand.

| Stage | Experiment and proposed pass condition | If it fails |
|---|---|---|
| Week 1 | Complete the readiness checks. Recruit five organizations with an upcoming reporting deadline. | Resolve the blocked workflow before inviting buyers into it |
| Week 2 | Watch five staff members prepare a real, redacted update. Record time, corrections, handoffs and approver. At least three identify the same costly step. | Focus on the repeated problem they actually demonstrate |
| Weeks 3–4 | Use the existing product plus a manual template. At least three teams finish a reviewed update, and two pay for a Growth month at the stated price. | Separate pricing objections from missing value. Avoid adding modules to close one deal |
| Next reporting cycle | Both paying teams renew and complete another update. Compare time to approval, corrections, actual use and staff minutes with the prior cycle. | Interview each buyer and approver. If only audits sell, keep Starter standalone and retest the subscription premise |
| Before scaling | Repeat with a larger group acquired outside the founder’s network. Confirm retained revenue exceeds delivery and support costs. | Improve onboarding or narrow the service before expanding acquisition |

**Primary measure** — The share of paying organizations that complete an approved update in two consecutive reporting periods. Count an organization once per period. Record actual sharing separately by confirmation. Track renewals and collected revenue alongside this measure. Exclude demos, internal accounts and free trials.

**The first founder interview** — “Show me the last update you sent a donor. Where did each number come from? What did your director send back? How long did it take? Can we prepare the next one together?” Bring a single finished example and the price. The strongest evidence is a second paid month.
