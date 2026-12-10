# P R Herbal CRM reconstruction package

Evidence baseline: Sites project version 23, source commit `758aa5c433f96db4cda280418c5432ba6655f1b6`. Paths refer to that revision. Production data and secrets are excluded.

Discovery date: 6 December 2026 (IST). Documentation only. No CRM records or deployment were modified.

| Classification | Meaning |
|---|---|
| VERIFIED | Directly observed in browser/supplied artifact, or tested from pinned source using synthetic fixtures; the context is stated |
| SOURCE-CONFIRMED | Implemented in cited repository/configuration |
| INFERRED | Strongly suggested, still needs verification |
| UNVERIFIED | Insufficient evidence of current use or behavior |
| RECOMMENDED | Proposed for independent operation or assurance |
 
### Evidence register

| ID | Material | Coverage |
|---|---|---|
| LIVE-01 | `https://pr-herbal-crm.meanderingbobcat6.chatgpt.site/` | Brand and unauthenticated sign-in screen observed; authenticated production screens not inspected |
| SRC-01 | Sites source at commit above | Web, Worker, D1 migration, renderers, build/local helpers and tests |
| TEST-01 | `node build.mjs` then `npm test` | 23 tests passed; source fixtures rather than live records |
| REQ-01 | `PR_Herbal_CRM_Detailed_Requirements.pdf`, 19 November 2026 | Original business intent |
| DOC-01/DOC-02 | Owner-provided Estimate and Tax Invoice examples from 17 November 2026 | A4 reference layout, separate from current renderer proof |
| UI-01 | Main conversation screenshots and owner explanations | Historical stage, payment, order and estimate UX context |
 
### Reading order and dependencies
- [01_Master_Product_Requirements.md](01_Master_Product_Requirements.md) — Master product requirements. 
- [02_Complete_Feature_Inventory.md](02_Complete_Feature_Inventory.md) — Complete feature inventory. Depends on source navigation and 01.
- [03_Screen_By_Screen_Specification.md](03_Screen_By_Screen_Specification.md) — Screen-by-screen specification. Depends on 02 and 08.
- [04_UI_UX_And_Brand_Guidelines.md](04_UI_UX_And_Brand_Guidelines.md) — UI, UX and brand guidelines. Pairs with 05 and 14.
- [05_Design_Tokens_And_Component_Library.md](05_Design_Tokens_And_Component_Library.md) — Tokens and components. Implements measurements referenced by 04.
- [06_Business_Workflows.md](06_Business_Workflows.md) — Executable business workflows. Depends on 02, 07 and 08.
- [07_Business_Rules_And_Rule_Engine.md](07_Business_Rules_And_Rule_Engine.md) — Business rules and calculations. Read with 08, 09 and 13.
- [08_Status_And_Validation_Engine.md](08_Status_And_Validation_Engine.md) — Status and validation engine. Authoritative cross-reference for 03, 06 and 11.
- [09_Database_Architecture_And_ERD.md](09_Database_Architecture_And_ERD.md) — Database architecture and ERD. Extends 06 and 07; use with 10.
- [10_Database_Data_Dictionary.md](10_Database_Data_Dictionary.md) — Database data dictionary. Companion to 09 and legacy migration.
- [11_API_And_Integration_Specification.md](11_API_And_Integration_Specification.md) — API and integration specification. Depends on 08 and 12; machine-readable OpenAPI is adjacent.
- [12_User_Roles_And_Security.md](12_User_Roles_And_Security.md) — Roles and security. Use for 03, 11 and 18.
- [13_Reports_And_Analytics.md](13_Reports_And_Analytics.md) — Reports and analytics. Uses 07, 10 and 15.
- [14_Document_Templates_And_PDF_Specification.md](14_Document_Templates_And_PDF_Specification.md) — Documents and PDF specifications. Uses 05, 07, 10 and 12.
- [15_Notifications_And_Automations.md](15_Notifications_And_Automations.md) — Notifications and automations. Depends on 06, 08 and 11.
- [16_Technical_Architecture.md](16_Technical_Architecture.md) — Independent technical architecture. Depends on legacy findings in 09, 11 and 12.
- [17_Deployment_And_DevOps_Guide.md](17_Deployment_And_DevOps_Guide.md) — Deployment and DevOps guide. Operational counterpart to 16.
- [18_Testing_And_Acceptance_Criteria.md](18_Testing_And_Acceptance_Criteria.md) — Testing and acceptance criteria. Tests 02–17.
- [19_Requirements_Traceability_Matrix.md](19_Requirements_Traceability_Matrix.md) — Requirements traceability. Maps 02, 03, 06, 10, 11 and 18 and includes completion audit.
- [20_Open_Questions_And_Unverified_Items.md](20_Open_Questions_And_Unverified_Items.md) — Open questions and evidence requests. Evidence backlog based on the completion audit.
- [21_CLAUDE_CODE_MASTER_IMPLEMENTATION_PROMPT.md](21_CLAUDE_CODE_MASTER_IMPLEMENTATION_PROMPT.md) — Claude Code / Cursor implementation prompt. Start here after reading README and resolving section 20.

- [OpenAPI_Legacy.json](OpenAPI_Legacy.json) — legacy route and command inventory, paired with 08 and 11.
