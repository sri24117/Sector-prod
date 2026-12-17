# Starter Audit & Fix launch

Approved by the founder in chat on 2026-12-17: implement the proposed ₹1,999 one-time Starter offer, rename the existing subscriptions Growth / Pro / Max, and credit Starter against the first Growth month within 30 days.

## Offer

- Free remains the public seven-check audit and manual instructions.
- Starter is ₹1,999 once, plus GST: the verified full-site audit/PDF and the supported organization structured-data WordPress fix, with preview, approval, verification and restore. One organization's website; no content, team invitations, calendar, peer comparisons or Postiz.
- Growth is ₹5,999/month or ₹53,999/year, plus GST: the former Starter tools and 15 pieces/month, three seats.
- Pro is ₹12,999/month or ₹1,16,999/year, plus GST: the former Growth tools, including assisted Postiz draft handoff. Waitlist; automatic publishing remains coming soon.
- Max is ₹21,999/month or ₹1,97,999/year, plus GST: the former Pro tools. Waitlist; live Ad Grants monitoring needs the gateway, provider access and confirmed FCRA. No implied live service.
- Pro and Max content allowances remain unset pending real cost measurements. Never invent a numerical allowance.

## Manual invoicing and launch credit

No checkout, payment provider or automatic charge is introduced. Only operations can mark payments, bind a request to an organization and activate access.

Starter's base ₹1,999 is a single-use credit against the first monthly Growth invoice for the same organization, when the Growth payment is recorded no later than 30 elapsed days after Starter payment. The source must be a paid, activated, one-time Starter purchase with a recorded payment timestamp. The first discounted Growth invoice is ₹4,000 plus GST; subsequent months are ₹5,999 plus GST. Annual Growth is not a first monthly invoice and does not use the credit. The form explains that operations verifies eligibility; anonymous email/name matching never grants a credit.

Credit is reserved during invoicing, cannot be reserved or used by another request for the same organization, and is released if that request is declined. Repeated transitions cannot apply credit twice. Expired reserved credit cannot progress to paid. Invoice totals and payment time are persisted rather than inferred from mutable timestamps. No historical payment date is invented.

## Compatibility

A single transactional data migration maps existing organizations and existing requests: starter → growth, growth → pro, pro → max; pilot/paid remain aliases for Growth. Requests retain their original recurring billing cycle and invoice value. No tenant's working entitlement is downgraded. Migration precedes new application code in deployment; stop old writers during rollout. New Starter requests require one_time billing, and subscription requests require monthly/annual billing.

## Properties and evidence

State: five tiers; strict plan/cadence pairs; six existing request states; invoice/payment/credit records controlled by operations.
Transitions: request → contacted → invoiced → paid → activated, or decline before payment; no reverse/repeated/skipped transitions. Paid requests cannot be declined to recreate credit; refunds require separate reconciliation.
Preconditions: paid activation, existing organization, same-organization eligible Starter purchase, first monthly Growth purchase and 30-day payment window.
Postconditions: only requested entitlements are activated; quote/credit are fixed when invoiced; paidAt is recorded on payment; declined requests release their reservation.
Invariants: Free/Starter cannot use content; only Pro/Max distribute; only Max accesses Ad Grants; one Starter credit per organization; no public financial fields accepted; migration preserves former entitlements.
Liveness: a valid request can reach activated through operations, assuming a real reconciled payment; notifications remain best effort and persistence does not depend on email setup.

Checks: shared literal tier table, database migration preservation, API tier/tenant tests, manual credit boundary/concurrency tests, and desktop/mobile browser pricing/request journeys. Provider writes and actual payment collection are outside local fixture checks.
