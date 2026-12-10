# Tokens and components

Evidence baseline: Sites project version 23, source commit `758aa5c433f96db4cda280418c5432ba6655f1b6`. Paths refer to that revision. Production data and secrets are excluded.

**SOURCE-CONFIRMED · web/app.css.** Body 16 px/1.5; h1 clamped 28–43.2 px; panel and card radius 13 px, button 9 px, input 8 px, default modal 16 px with 710 px width cap and 90 vh height cap. Sidebar 242 px; header 67 px; main max width 1500 px; responsive header 53 px at <=760 px and menu toggles a two-column nav. Content spacing 18–44 px with mobile 17 px. The table scroller contains landscape-oriented grids. Inputs, actions, status chips, toast, empty/loading states and modal layouts below are the source of truth for component measurements.
 
| Token | HEX | RGB |
|---|---|---|
| Primary | #195847 | (25, 88, 71) |
| Sidebar | #122f28 | (18, 47, 40) |
| Accent | #d5e8ad | (213, 232, 173) |
| Canvas | #f3f6f3 | (243, 246, 243) |
| Surface | #ffffff | (255, 255, 255) |
| Body | #142926 | (20, 41, 38) |
| Muted | #51675e | (81, 103, 94) |
| Border | #dce6df | (220, 230, 223) |
| Success background | #e7f1ea | (231, 241, 234) |
| Warning background | #fff0d8 | (255, 240, 216) |
| Error | #922f28 | (146, 47, 40) |

Disabled buttons use opacity .55.

```css
:root{font:16px/1.5 'Inter',system-ui,sans-serif;color:#142926;background:#f3f6f3;--green:#195847;--ink:#16392f;--soft:#e7f1ea;--border:#dce6df;--muted:#51675e}*{box-sizing:border-box}body{margin:0}h1,h2,h3,p{margin:0}h1{font-size:clamp(1.75rem,4vw,2.7rem);line-height:1.12;letter-spacing:-.045em}h2{font-size:1.16rem}p{color:var(--muted)}button,input,select,textarea{font:inherit}button{cursor:pointer}button,a,input,select,textarea{outline-offset:3px}button{background:var(--green);border:1px solid transparent;color:#fff;border-radius:9px;padding:.56rem .82rem;font-weight:650;white-space:nowrap}button:hover{filter:brightness(.94)}button:disabled{opacity:.55;cursor:wait}.soft{background:#f0f5f1;color:var(--ink);border-color:var(--border)}.layout{display:grid;grid-template-columns:242px minmax(0,1fr);min-height:100vh}.sidebar{background:#122f28;color:#edf7f0;display:flex;flex-direction:column;padding:25px 16px;gap:23px}.brand{display:flex;align-items:center;gap:11px;padding:0 7px;font-weight:750;letter-spacing:.02em}.mark{background:#d5e8ad;color:#1b392c;width:39px;height:39px;border-radius:12px;display:grid;place-items:center;font-family:Georgia,serif;font-size:1.2rem}.brand small{display:block;color:#a4c2b5;font-weight:450;letter-spacing:.06em;font-size:.73rem}.nav{display:grid;gap:3px}.nav button{color:#d9e8e0;background:transparent;text-align:left;padding:.48rem .68rem;font-size:.9rem;font-weight:500;display:flex;gap:.65rem;align-items:center}.nav button b{width:1.1rem;text-align:center;font-size:.87rem;color:#c0d7c8}.nav button.active,.nav button:hover{background:#255144;color:#fff}.profile{border-top:1px solid #34554a;margin-top:auto;padding:14px 7px 0;color:#cce3d6;font-size:.9rem}.profile strong{display:block;color:#fff}.main{min-width:0}.top{height:67px;border-bottom:1px solid var(--border);background:#fbfdfa;display:flex;align-items:center;justify-content:space-between;padding:0 clamp(16px,4vw,44px);color:var(--muted);font-size:.9rem}.content{max-width:1500px;margin:auto;padding:clamp(18px,4vw,44px)}.pagehead{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:22px}.pagehead p{margin-top:7px}.hero{background:#dfeee1;border:1px solid #d0e2d3;border-radius:18px;padding:28px;margin-bottom:20px;display:flex;align-items:center;justify-content:space-between;gap:18px;flex-wrap:wrap}.hero p{margin-top:10px}.metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:14px;margin:0 0 20px}.card,.panel{background:#fff;border:1px solid var(--border);border-radius:13px}.card{padding:16px}.card span{color:var(--muted);font-size:.9rem}.card strong{display:block;font-size:1.75rem;letter-spacing:-.04em}.panel{margin-bottom:18px}.panel-head{padding:15px 17px;border-bottom:1px solid var(--border);display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap}.scroller{overflow:auto}table{width:100%;border-collapse:collapse;text-align:left;font-size:.9rem}th,td{padding:11px 15px;border-bottom:1px solid #edf1ee;vertical-align:top}th{font-size:.82rem;background:#f8faf8;white-space:nowrap;color:#52695e}tr:last-child td{border:0}td button{font-size:.82rem;padding:.3rem .55rem}.empty{padding:23px 17px}.actions{display:flex;gap:6px;flex-wrap:wrap}.pill{display:inline-block;padding:.15rem .52rem;background:var(--soft);color:#275845;border-radius:30px;font-size:.81rem;white-space:nowrap}.warn{background:#fff0d8;color:#744b14}.muted{color:var(--muted)}.sign{max-width:540px;margin:12vh auto;padding:32px}.sign p{margin:12px 0 20px}.sign a{color:var(--green);font-weight:700}.loading{padding:32px}.menu{display:none}dialog{width:min(710px,calc(100vw - 24px));border:1px solid var(--border);border-radius:16px;padding:0;color:var(--ink);max-height:90vh}dialog::backdrop{background:#10292087}dialog article{padding:20px}dialog header{display:flex;justify-content:space-between;align-items:center;margin-bottom:16px}.form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.wide{grid-column:1/-1}label{display:grid;gap:4px;font-size:.9rem;font-weight:600}input,select,textarea{min-width:0;width:100%;border:1px solid #cbdad0;background:#fff;color:#18382d;border-radius:8px;padding:.52rem .6rem}textarea{min-height:73px}input[type=checkbox]{width:auto}.form-footer{display:flex;gap:9px;align-items:center;flex-wrap:wrap;margin-top:15px}.error{color:#922f28}.line{background:#f5f8f5;padding:12px;border:1px solid var(--border);border-radius:10px;margin:9px 0}.line summary{cursor:pointer;font-weight:650}.line .form-grid{margin-top:10px}#toast{position:fixed;right:15px;bottom:15px;max-width:calc(100vw - 30px);z-index:3;background:#1b4438;color:#fff;border-radius:10px;padding:10px 15px}#toast:empty{display:none}.list{padding:13px 17px}.list li+li{margin-top:8px}
@media(max-width:760px){.layout{display:block}.sidebar{gap:12px;padding:12px;display:block}.brand{display:inline-flex}.sidebar .nav{display:none;margin-top:10px;grid-template-columns:repeat(2,minmax(0,1fr))}.sidebar.open .nav{display:grid}.sidebar .profile{display:none}.menu{display:block;float:right;background:#255144}.top{height:53px}.content{padding:17px}.hero{padding:20px}.form-grid{grid-template-columns:1fr}}

.lead-menu summary {
  display: flex;
  align-items: center;
  gap: .65rem;
  padding: .48rem .68rem;
  color: #d9e8e0;
  border-radius: 8px;
  cursor: pointer;
  font-size: .9rem;
  font-weight: 500;
}
.lead-menu summary b { width: 1.1rem; text-align: center; color: #c0d7c8; }
.lead-menu summary::after {
  content: '';
  width: .42rem;
  height: .42rem;
  margin-left: auto;
  border-right: 2px solid currentColor;
  border-bottom: 2px solid currentColor;
  transform: rotate(45deg);
}
.lead-menu[open] summary::after { transform: rotate(225deg); }
.lead-menu ul { list-style: none; margin: .2rem 0 .35rem .9rem; padding: 0 0 0 .55rem; border-left: 1px solid #536b60; }
.lead-menu a { display: block; border-radius: 7px; padding: .42rem .6rem; text-decoration: none; color: #d9e8e0; font-size: .875rem; }
.lead-menu summary:hover, .lead-menu a:hover, .lead-menu a[aria-current="page"] { background: #255144; color: #fff; }
@media (max-width: 760px) {
  .lead-menu[open] { grid-column: 1 / -1; }
  .lead-menu ul { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: .2rem; }
}

#category-fields:not(:empty) { margin-top: 1rem; }

.actions .contact-action {
  display: inline-flex;
  align-items: center;
  background: #edf5ef;
  color: #193a30;
  border: 1px solid #d6e5dc;
  border-radius: 8px;
  padding: .36rem .57rem;
  font-size: .84rem;
  font-weight: 650;
  line-height: inherit;
  text-decoration: none;
  white-space: nowrap;
}
.actions .contact-action:hover { background: #deeee3; }

#dialog.estimate-workspace {
  width: min(1500px, calc(100vw - 36px));
  max-width: none;
  max-height: calc(100dvh - 36px);
}
.estimate-workspace article > header { padding-bottom: .85rem; border-bottom: 1px solid #d6e5dc; }
.quote-head { display: grid; grid-template-columns: minmax(0,2.4fr) minmax(200px,1fr); gap: 1.25rem; }
#quote-customer { display:flex; flex-wrap:wrap; align-items:end; gap:.65rem; margin-bottom:.7rem; }
#quote-customer label { min-width: min(175px,100%); flex: 1; }
.quote-meta, .quote-bottom { padding: 1rem; border-radius: .8rem; background:#eff6f1; }
.quote-meta dl, .quote-totals { margin:0 0 .8rem; }
.quote-meta dl div, .quote-totals div { display:flex; justify-content:space-between; gap:1rem; padding:.45rem 0; }
.quote-meta dd, .quote-totals dd { margin:0; font-weight:700; text-align:right; }
.quote-items { margin: 1rem 0; border:1px solid #d6e5dc; border-radius:.8rem; overflow:hidden; }
.quote-section-title { display:flex; justify-content:space-between; align-items:center; padding:.65rem 1rem; }
.quote-grid { min-width:1200px; }
.quote-grid th { background:#e5f0e8; }
.quote-grid td { padding:.5rem .38rem; vertical-align:top; }
.quote-grid td:nth-child(2) { min-width:220px; }
.quote-grid td:nth-child(4) { min-width:135px; }
.quote-grid td input, .quote-grid td select, .quote-grid td textarea { width:100%; min-width:0; }
.quote-grid td label { display:block; width:100%; margin-bottom:.25rem; font-size:.82rem; }
.quote-grid td textarea { min-height:56px; }
.quote-grid .price { display:block; color:#31594a; }
.quote-tax,.quote-amount { white-space:nowrap; text-align:right; padding-top:1.85rem!important; }
.quote-bottom { display:grid; grid-template-columns:minmax(0,2fr) minmax(210px,1fr); gap:1.25rem; }
.quote-totals div:last-child { border-top:1px solid #bcd4c4; font-size:1.15rem; font-weight:750; }
.estimate-workspace .form-footer { position:sticky; bottom:0; z-index:1; padding:.7rem 0; background:white; }
@media(max-width:760px) {
  #dialog.estimate-workspace { width:calc(100vw - 16px); max-height:calc(100dvh - 16px); }
  .quote-head,.quote-bottom { grid-template-columns:1fr; }
}

```
