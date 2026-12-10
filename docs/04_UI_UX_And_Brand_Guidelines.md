# UI, UX and brand guidelines

Evidence baseline: Sites project version 23, source commit `758aa5c433f96db4cda280418c5432ba6655f1b6`. Paths refer to that revision. Production data and secrets are excluded.

**SOURCE-CONFIRMED.** P R Herbal CRM shell uses a dark evergreen sidebar and light neutral main surface. Header breadcrumb reads Workspace / [module], with Refresh. Role/name footer is at sidebar bottom. The mark is the initials PR on a pale green tile in Georgia, with the text P R HERBAL and secondary CRM WORKSPACE. Navigation pictograms are text glyphs from `web/app.js:446`, not standalone icon assets. CSS stacks Inter, system-ui and sans-serif, with no bundled Inter file. Main pages use a heading, short description and bordered white content panels. Estimate creation uses the green CRM design and a broader worksheet dialog.

| Asset | Format and dimensions | Use | Evidence |
|---|---|---|---|
| estimate-logo.jpg | JPEG, 250 × 185 px | PDF branding | SOURCE-CONFIRMED · `worker/assets/estimate-logo.jpg` |
| PR mark | Styled text, 39 × 39 CSS px on desktop | Sidebar and entry | SOURCE-CONFIRMED · `web/app.css:1`, `web/app.js:580–613` |

**RECOMMENDED.** Reuse the source JPEG in PDF rendering and preserve color and viewport baselines. Use synthetic fixtures for screenshot comparison. Test keyboard traversal, focus restore, horizontal table scroll and screen reader labels. Contrast and live mobile acceptance remain UNVERIFIED.
