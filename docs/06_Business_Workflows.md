# Executable business workflows

Evidence baseline: Sites project version 23, source commit `758aa5c433f96db4cda280418c5432ba6655f1b6`. Paths refer to that revision. Production data and secrets are excluded.

All current workflows below are **SOURCE-CONFIRMED** at `worker/domain.js:124–754`. Read the role checks before each transition. Commands commit only after the Worker transaction succeeds, including ledger entries and audit. Failed transitions leave the persisted aggregate unchanged. Browser submissions against production were not performed.

| Workflow | Trigger and actor | Transition and completion | Failure / alternative |
|---|---|---|---|
| Lead intake | Admin/Sales manual, Admin CSV, authenticated provider | Validate/normalize, dedup, preserve owner or choose eligible Sales, save active lead, log event | No eligible Sales may leave it unassigned; provider can flag missing requirement |
| Follow-up and recall | Assigned Sales/Admin activity or job | Qualifying remark resets inactivity; job warns then recalls; Admin reassigns | Opening lead, changing stage or scheduling alone do not renew clock |
| Quote | Admin/Sales, lead or existing customer | Find/create account, validate lines and snapshots, save Draft or Final; one order per Final estimate | Pending item accepted only in draft, and price floor remains enforced |
| Payment and credit | Admin/Sales record; different Admin/Accounts reviewer verifies | Pending to Verified; allocate old dues then order then credit | Reject with reason; reversal adds compensating entries; pending and reversed funds do not support approval |
| Order handoff | Admin/Sales confirm after positive advance | Confirmed opens independent design and production queues | Auto-apply available credit at confirmation when advance is zero |
| Production | Sales owner approves at 50%; Admin with reason can override | Approved then In Progress then Complete, optional Hold/resume | Recheck funds on start/resume; Hold requires reason |
| Invoice | Admin/Accounts | Order-based after Complete, copy snapshot and mark Invoiced; direct invoice uses independent customer path | Prevent duplicate order invoice; standalone invoices have no order dispatch path |
| Dispatch | Accounts/Admin record; Admin reasoned override below 100% | Enter courier/LR/AWB; save record and notify; Admin/Accounts/Sales mark delivered | Invoice required even with override; no reversal of physical history via payment reversal |
| Reports and leave | Sales submits summary/leave, Admin decides leave | Workday report reminders and missing-day gate; approved leave exempts | Prior reports gated in workspace, not sign-in provider; active ownership retained |
 
```mermaid
flowchart TD
  E["Final estimate"] --> O["Provisional order"]
  O --> C{"Verified order advance?"}
  C -->|Positive| H["Confirm order"]
  C -->|Zero| P["Apply credit and check dues"]
  P --> C
  H --> D["Design queue"]
  H --> R["Production approval queue"]
```
 
```mermaid
stateDiagram-v2
  Waiting --> Approved
  Approved --> InProgress
  Approved --> Hold
  InProgress --> Hold
  Hold --> InProgress
  InProgress --> Complete
```

Cancellation, credit notes, deleting issued financial documents, design rework and order reopening have no confirmed current transition. See 20.
