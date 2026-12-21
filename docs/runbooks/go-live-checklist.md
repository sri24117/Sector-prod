# Launch checklist

The single checklist for letting real organizations use SEctOr. Rewritten 20 December 2026. Prices and
limits live in `packages/shared/src/plans.ts` and the `plan_configs` table, not here.

## 1. Let the server check itself

```sh
docker compose run --rm api npm run release-check
```

It reads the server's own settings and lists what to **fix first** and what to **note**: legal drafts,
addresses, passwords, the worker's restricted login, email, migrations, payments and AI. Don't go
live while it exits with an error. It can't test anything in sections 4 to 7.

## 2. Settings (needs your values)

- [ ] Copy `.env.example` to the server as `.env`. Never commit it.
- [ ] Set the addresses, `POSTGRES_PASSWORD`, `DATABASE_URL`, `WORKER_DATABASE_URL` (a different user
      and password) and `REDIS_URL`.
- [ ] Generate `CREDENTIAL_ENCRYPTION_KEY` once and keep a copy outside the server. Losing it makes saved
      WordPress and email tool connections unreadable.
- [ ] Verify a sending domain in Resend. Set `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO` and
      `PLAN_REQUEST_NOTIFY_TO`.
- [ ] Turn on AI writing before selling Growth or Pro: both promise AI-drafted posts. First run the safety
      check, `pnpm --filter @sector/api ai-eval`, and read twenty real drafts.

## 3. Database and deployment

- [ ] Follow `docs/runbooks/deployment-runbook.md`. `/health/ready` must answer 200.
- [ ] Set up outside uptime alerts for the web app and the API.
- [ ] Prove a backup restores: `docker compose exec backup /bin/sh /backup.sh --verify`.
- [ ] Copy backups off the server every day (`docs/runbooks/uptime-and-backups.md`).

## 4. Real-world acceptance tests (cannot be proved by local tests)

- [ ] Install `plugins/wordpress/sector-companion` on a staging WordPress site.
- [ ] Create a WordPress Application Password and test connect, preview, apply,
      page-source JSON-LD, re-crawl verification, and restore.
- [ ] Run the public audit on five real NGO sites and manually compare every
      finding with the live page. Include one site with more than 20 pages, one
      built with JavaScript, and one that already has organization structured
      data (it must not be offered the structured-data fix).
- [ ] On one site you control, verify ownership and complete a paid full-site
      report; inspect the HTML and downloaded PDF.
- [ ] In a Growth test organization, create 15 posts and confirm the 16th is
      blocked; confirm the next calendar month resets the allowance.
- [ ] In a Pro test organization, make a poster, a carousel and a reel with a real logo and photos,
      approve them, download the files and post one.
- [ ] Send one approved campaign to a real Mailchimp account and one to Brevo. Check the draft there.
- [ ] Plans are paid by invoice only (the app has no online checkout). Request a Starter invoice from a
      signed-in organization's plan page and confirm `plan-request --list` shows it linked to that organization.
- [ ] Test consent: approve and export a beneficiary story, revoke consent, and
      confirm another export is blocked and the calendar shows consent required.
- [ ] Generate the one-month calendar plan, turn two slots into drafts, approve
      and export them, and confirm readiness changes correctly.
- [ ] Request a password reset and a Starter invoice from production; confirm
      the user email, internal notification, links, and reply-to address.
- [ ] Test on a phone, keyboard only, and slow network. Check empty, loading,
      error, success, and retry states—not only the happy path.
- [ ] Invite a new teammate, replace an expired invite, and confirm simultaneous
      requests cannot exceed the plan's seat count. An account already in another
      organization must receive a clear conflict and retain its existing access.

Check that AI writing is configured before selling Growth or Pro. Starter does not require it. For NEFT, RTGS or UPI, issue invoices in your accounting tool.

## 5. Manual billing operations

List incoming requests:

```sh
pnpm --filter @sector/api plan-request -- --list requested
```

Move one request through the guarded lifecycle:

```sh
pnpm --filter @sector/api plan-request -- <requestId> contacted
pnpm --filter @sector/api plan-request -- <requestId> invoiced [organizationId]   # the ID only when the list says org=unlinked
pnpm --filter @sector/api plan-request -- <requestId> paid
pnpm --filter @sector/api plan-request -- <requestId> activate
```

The invoice itself is made outside SEctOr (your accounting tool), from the subtotal the `invoiced`
step prints, plus 18% GST. Activation sets the paid-until date: one month or one year after payment,
plus 7 grace days. Nothing renews by itself, so check renewals every day:

```sh
pnpm --filter @sector/api renewals              # terms ending in 14 days, in grace, or lapsed
pnpm --filter @sector/api renewals -- --email   # also email owners, once per term, a week before and in grace
```

- [ ] Confirm the NGO's legal name, organization type, tax details, price,
      billing cadence, and GST treatment before invoicing.
- [ ] Never activate from a verbal promise. Reconcile the payment first and
      move the request to `paid`.
- [ ] After activation, sign in as the NGO and confirm its plan's tools open and higher ones stay locked.
- [ ] Run `pnpm --filter @sector/api funnel -- 7` weekly and record the outcome
      North Star, not only signups.

### Renewals

A renewal is a new request for the same plan: the NGO asks from its plan page (the button appears in
the last 14 days and during grace), or you create the request yourself. Paying it before the current
term ends continues from that end date, so nobody loses days by renewing early. `set-plan` is only
for corrections; always give it `--until YYYY-MM-DD`, or the plan never ends.

## 6. Legal and human operations

- [ ] Publish founder/legal-approved Terms, Privacy Policy, and DPDP processing
      language before collecting real organization data.
- [ ] State clearly that FCRA/PAN/12A/80G values are self-declared unless SEctOr
      has separately verified them.
- [ ] Name every production data processor, including Resend and any future LLM.
- [ ] Publish a support email or WhatsApp number with an owner and response time.
- [ ] Assign an incident owner and read the rollback, crawler-load, backup, and
      credential-rotation runbooks before NGO number one.
- [ ] Get explicit permission before changing a live NGO website and use staging
      first. Keep the restore record.

## 7. Pilot sequence and success bar

- [ ] Start with one forgiving NGO, not five at once.
- [ ] Watch them complete signup, audit, report, one WordPress fix, one content
      export, and one calendar entry without coaching where possible.
- [ ] Fix launch-blocking confusion or failures before onboarding NGO two.
- [ ] Speak to five matching buyers. Success bar: at least two accept a paid
      one-month pilot and at least one confirms in writing within 14 days.
- [ ] Expand to NGOs two through five one at a time, treating each as a release
      checkpoint.

## Not part of this launch

Automatic posting, video clips and music in reels, card subscriptions that renew themselves, Wix, Webflow
and Squarespace fixes, grant discovery and company single sign-on.
