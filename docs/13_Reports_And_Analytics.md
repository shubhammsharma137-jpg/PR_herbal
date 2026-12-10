# Reports and analytics

Evidence baseline: Sites project version 23, source commit `758aa5c433f96db4cda280418c5432ba6655f1b6`. Paths refer to that revision. Production data and secrets are excluded.

**SOURCE-CONFIRMED · web/app.js:529–538, worker/domain.js:143–177,739–750,781–855.** Daily Sales report records date, author, work summary, pending work, and counts from same-day actor audit entries for lead.activity, estimate.save, order.open, order.confirm and payment.record. Saves and edits count where the audit event matches. Prior report gate uses latest missing prior workday, excluding approved leave. Admin sees all reports; Sales sees own; export is limited to Admin workspace projection. No dedicated report PDF or consolidated performance download is confirmed.

Overview shows role-projected counts rather than global numbers for Sales. Verified receipts and invoice due derive from the projected transactions. The exact KPI implementation and presentation are retained below. Missing reports snapshot counts active workday Sales except approved leave; 7 PM performance summarizes submitted/eligible, and 6 PM overdue count is non-recalled leads with follow-up before evaluation time. Production totals against actual live records remain UNVERIFIED; use a privacy-safe export and reconcile by posted ledger before cutover.

#### SOURCE-CONFIRMED · `web/app.js:529–539`

```javascript
function reportRows() {
  return table('Daily reports',['Report no.','Date','Sales user','Work summary','Pending tasks','Calls & activities','Estimates','Orders','Payment entries'],list('reports').slice().reverse().map(r=>[serialCell(r),e(r.date),e(employee(r.user)),e(r.summary),e(r.pending),e(r.counts['lead.activity']),e(r.counts['estimate.save']),e(r.counts['order.open']),e(r.counts['payment.record'])]),sales()?h('Submit report',reportForm,''): '');
}
function panel(){
  switch(page){
    case 'Overview': {
      const today=new Intl.DateTimeFormat('en-IN',{weekday:'long',day:'numeric',month:'long',timeZone:'Asia/Kolkata'}).format(new Date());
      const metrics=state.me.role==='Designing'?[['Design tasks',list('orders').length],['Labels received',list('orders').filter(x=>x.design==='Label Received').length]]:state.me.role==='Production'?[['Production jobs',list('orders').length],['On hold',list('orders').filter(x=>x.production==='Hold').length]]:[...(state.leads?[['Active leads',list('leads').length]]:[]),['Open orders',list('orders').filter(x=>x.status!=='Delivered').length],['Payments to verify',list('receipts').filter(x=>x.status==='Pending').length],['Open receivables',money(list('invoices').reduce((sum,x)=>sum+x.due,0))]];
      return '<section class="hero"><div><h1>Operations overview</h1><p>'+e(today)+' · Jaipur, India</p></div>'+actions((admin()||sales())&&h('Add lead',addLead,''),sales()&&h('Submit daily report',reportForm,''))+'</section><div class="metrics">'+metrics.map(([label,value])=>'<div class="card"><span>'+e(label)+'</span><strong>'+e(value)+'</strong></div>').join('')+'</div>'+table('Recent notifications',['Update','Time'],list('notifications').slice(0,5).map(n=>[e(n.text),e(date(n.at))]))+(state.me.role==='Designing'||state.me.role==='Production'?department(state.me.role):orderTable());
    }
    case 'Leads':
```
