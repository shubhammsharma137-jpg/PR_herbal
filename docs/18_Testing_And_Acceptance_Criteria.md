# Testing and acceptance criteria

Evidence baseline: Sites project version 23, source commit `758aa5c433f96db4cda280418c5432ba6655f1b6`. Paths refer to that revision. Production data and secrets are excluded.

**VERIFIED.** All 23 existing automated cases passed on the pinned source with synthetic fixtures on 6 December 2026. They verify specific assertions only. No destructive live workflow tests ran.

| Test | Observed passing source test | Evidence |
|---|---|---|
| T01 | allocates verified receipts to oldest invoice first, then to new order | `test/domain.test.mjs:40` |
| T02 | orders require verified advance; sales production boundary is exactly 50% | `test/domain.test.mjs:54` |
| T03 | admin production override and department access restrictions | `test/domain.test.mjs:65` |
| T04 | dispatch checks 100% and requires a reason at Admin override | `test/domain.test.mjs:79` |
| T05 | price floor uses discounted net unit rate | `test/domain.test.mjs:95` |
| T06 | inactivity warns once at 25 days and recalls at 30; opening cannot renew | `test/domain.test.mjs:100` |
| T07 | leave skips new leads and preserves original customer and lead ownership on repeat | `test/domain.test.mjs:111` |
| T08 | report check gates commands and protected views; approved leave is exempt | `test/domain.test.mjs:127` |
| T09 | signed-in API confines exports to Admin and scope to authenticated membership | `test/domain.test.mjs:139` |
| T10 | hosted owner can recover CRM access without admitting an uninvited account | `test/domain.test.mjs:172` |
| T11 | confirmation applies existing verified customer credit after older invoices, without double spending | `test/domain.test.mjs:194` |
| T12 | IndiaMART push authenticates, deduplicates retries, and assigns distinct enquiries | `test/domain.test.mjs:217` |
| T13 | estimate print renders the buyer, HSN sections and totals across A4 pages | `test/domain.test.mjs:247` |
| T14 | document types increment independently and jobs retain separate serials | `test/domain.test.mjs:265` |
| T15 | legacy jobs receive a Designing number and retain their order reference | `test/domain.test.mjs:292` |
| T16 | existing records receive separate serials once and preserve earlier references | `test/domain.test.mjs:310` |
| T17 | direct documents work without a lead and respect assignment and standalone invoice balances | `test/domain.test.mjs:331` |
| T18 | production combines multiple verified customer receipts without counting pending or reversed funds | `test/domain.test.mjs:357` |
| T19 | Designing and Dispatch receive only scoped party data without contact information | `test/domain.test.mjs:382` |
| T20 | new manual or CSV enquiries keep the current salesperson while exact retries stay idempotent | `test/domain.test.mjs:425` |
| T21 | Sales can add their own leads and must supply a product requirement | `test/domain.test.mjs:441` |
| T22 | product master supports category-specific variants and keeps old products configurable | `test/domain.test.mjs:459` |
| T23 | lead customer and company names are independent and requirement is mandatory | `test/domain.test.mjs:487` |

**RECOMMENDED acceptance suite.** For each screen ID in 19, use each permitted role and one denied role. Open every conditional modal, verify exact defaults and validation, submit valid/invalid fixtures, check resulting state/audit, and repeat on desktop/mobile. Use state-machine transition tables for invalid predecessor, all stages, holds and reversed receipts. Test duplicate external ID, customer-phone overlap, no eligible assigner, concurrent rollover allocation, half-paise tax, discount bounds and overpayment. Use API schema/response checks, file-export denial, uploaded file scoping when implemented, cross-account authorization, session revocation, rate-limit behavior, privacy projection, no-store and security headers. Add PDF snapshots and text matching, CSV round trips with malformed and duplicate input, deadline tests at IST midnight/Sunday/leave, backup restore equivalence, and high-volume concurrent receipts with exactly-once ledger assertions. Baseline performance SLO and fixture size require owner approval.
