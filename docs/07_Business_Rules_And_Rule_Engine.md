# Business rules and calculations

Evidence baseline: Sites project version 23, source commit `758aa5c433f96db4cda280418c5432ba6655f1b6`. Paths refer to that revision. Production data and secrets are excluded.

**SOURCE-CONFIRMED.** INR arithmetic uses minor units. Reject invalid decimal text and unsafe bounds; use integer or exact decimal semantics in the independent system. Storage commits audit and financial writes together.

| Rule ID | Trigger and guard | Calculation or outcome | Evidence |
|---|---|---|---|
| BR-01 Identity | All protected requests | Active CRM membership resolved from trusted identity; Sales scope checked server-side | `worker/server.js:87–124`; `domain.js:97–123` |
| BR-02 Assignment | Lead intake | Active account owner first, latest unrecalled matching active owner second, active leave-aware round robin next; phone or email match | `domain.js:124–134,292–303` |
| BR-03 Inactivity | Job tick | Warn once after ≥25 × 86400000 ms, recall after ≥30 days since qualifying activity | `domain.js:135–177,383–410` |
| BR-04 Net and tax | Save document | Gross=qty×rate; base=gross−absolute line discount; tax=floor((base×taxBps+5000)/10000); line=base+tax; doc=sum(lines) | `domain.js:219–251` |
| BR-05 Minimum and suggestion | Save / view list | Highest matching floor tier starting quantity ≤ qty for exact product/bottle/box. base ≥ floor×qty. Per-tier historical weighted rate=sum(invoice bases)/sum(qty) across matched lines under current tier definitions | `domain.js:182–184,219–251,820–828` |
| BR-06 Allocation | Verify receipt or apply credit | Invoice due=total−invoice-linked allocations−unlinked same-order advances. Allocate by invoice issuance then ID. Apply residual up to selected order balance; retain unapplied credit. Compensating entries reverse original allocation effects | `domain.js:252–291,574–624` |
| BR-07 Production | Approve/start/resume | Signed allocations to order summed; paid×2 ≥ order total; Admin override requires reason; no override needed for Sales above threshold | `domain.js:637–667` |
| BR-08 Dispatch | Record | Order Invoiced and paid≥total, otherwise Admin reason required; Accounts cannot override | `domain.js:697–709` |
| BR-09 References | Persist series record | IST fiscal year April–March; increment document-type counter separately; legacy references preserved on migration; Production uses Order reference | `domain.js:17–74`; `web/app.js:520–528` |
| BR-10 Reports | Job / gate / submission | Mon–Sat; approved leave exempt; report counters from audit on same IST date; latest missing prior working date gates | `domain.js:143–177,739–750` |

**Examples.** 100 × ₹100 less ₹500 gives ₹9,500 taxable, ₹1,710 GST at 18%, ₹11,210 total. At floor ₹96 the line is rejected since net ₹95. A ₹900 verified receipt with older balances ₹400 and ₹300 leaves ₹200 for the selected ₹1,000 order; another ₹300 allocated yields ₹500 and qualifies for Sales approval. Dispatch holds until another ₹500 is verified against that order or Admin records a reason. A pending receipt contributes ₹0 and reversing a verified allocation subtracts it from both the order and invoice calculations as applicable.

See 08 for exact triggers, field validation, exception messages and branches. See 13 for KPI formulas.
