# Master product requirements

Evidence baseline: Sites project version 23, source commit `758aa5c433f96db4cda280418c5432ba6655f1b6`. Paths refer to that revision. Production data and secrets are excluded.
 
**VERIFIED.** The live root displayed P R Herbal CRM, CRM workspace, Sign in to open this workspace, and Sign in with ChatGPT on 6 December 2026. The build and 23 automated tests passed against the source checkout and synthetic fixtures.

**SOURCE-CONFIRMED.** The CRM is a private operations workflow behind application membership, implemented as a role-dependent SPA backed by a Worker and D1. Follow the per-module specifications and preserve numeric semantics, role-specific projections, historical snapshots, independent reference numbers and audit events. IndiaMART exists as an inbound adapter. See 02, 06, 07, 11 and 12.

**Requirements evidence.** The 19 November requirements PDF is the business-intent baseline. Direct documents, repeat ownership, customer credit application, departmental party projections and the updated estimate editor are later implementation evidence. Items from the requirements PDF with no current implementation are tracked in 20 and require explicit acceptance criteria before release.

**RECOMMENDED.** Preserve functional contracts while moving hosting-owned identity, D1, runtime scheduling and deployment to independently managed services. Release in parity slices with automated financial and permission gates. See 16–19.
