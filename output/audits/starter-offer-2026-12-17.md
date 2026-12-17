# Starter Audit & Fix — implementation record

Founder-approved on 17 December 2026. Contract: [launch scope](../../docs/plans/starter-audit-offer-2026-12-17.md).

| Offer | Base INR | Billing | Public availability |
|---|---:|---|---|
| Free | 0 | Free audit | Available |
| Starter Audit & Fix | 1,999 | Once, no renewal | Available |
| Growth | 5,999 / 53,999 | Monthly / annual | Available |
| Pro | 12,999 / 1,16,999 | Monthly / annual | Waitlist |
| Max | 21,999 / 1,97,999 | Monthly / annual | Waitlist |

All paid prices plus GST. Starter includes the full-site audit/PDF and supported WordPress organization structured-data fix with preview, approval, verification and restore. Content, calendar and team tools start at Growth. Pro adds optional Postiz draft handoff; Max's live Ads monitoring remains coming soon and requires the gateway/provider setup and confirmed FCRA.

The paid Starter base price is credited once against the same organization's first monthly Growth payment within 30 days of Starter payment. First eligible invoice: ₹4,000 + GST; later months: ₹5,999 + GST. Annual invoices are excluded. Operations records reconciled payments; anonymous requests cannot apply credits or activate plans. Saved invoice amounts remain fixed, and a paid request cannot be declined to recreate its credit.

Migration 0010 preserves existing tier access and invoice values. Local migrations and five demo accounts have been prepared. Existing ordinary accounts are preserved; demo accounts continue to use normal authentication and tenant/role/consent gates.

Evidence: full package test suite passed; final public-request→ops-payment→API-access and one-time email regressions passed separately. The final optimized production build passed; typecheck and lint passed across 13 packages. Pricing proof covered 15 states across portrait, desktop and landscape with zero broken/weak findings; all five normal demo logins and Starter's audit-only access were also checked. Source/screenshot review findings were resolved. Sampled mutation checks caught 3/3 pricing, 3/3 credit and 1/1 system defects; these counts do not establish whole-program correctness.

Live payment collection and real provider outcomes are not established by these fixture checks. Manual invoices and actual WordPress/email/AI/Postiz setup still require their configured accounts. The larger all-rotation attempt was stopped after local resource contention; the focused final browser checks and sequential API checks passed without increasing timeouts.

Local preview: http://localhost:3000/pricing. Test accounts: http://localhost:3000/demo; password `demo-password-2026`. Start later with `pnpm demo` after PostgreSQL and Redis are running. See README for the manual invoice/quote/payment/activation commands.
