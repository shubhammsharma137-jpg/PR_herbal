# Roles and security

Evidence baseline: Sites project version 23, source commit `758aa5c433f96db4cda280418c5432ba6655f1b6`. Paths refer to that revision. Production data and secrets are excluded.

**SOURCE-CONFIRMED.** Six roles exist. Menu permissions are documented in 02. The action matrix below is additive only where the server permits it. Scope and state guards in 08 apply independently of the menu. Dispatch is the projected read-only department, separate from Accounts’ authority to dispatch.

| Role | Record scope and permitted operations | Export |
|---|---|---|
| Admin | All modules; lead import/assignment/recall, masters, users, stock, document actions, payment review/reversal, department and leave actions and reasoned production/dispatch overrides | Estimates, invoices, workspace projection |
| Sales | Assigned leads/customers and authorized document scope; lead intake/activity, estimate, open/confirm orders, record receipt/apply credit, production approval, dispatch remark/delivery, leave and reports | Denied |
| Accounts | Finance scoped views; minimum prices/product approval, receipt review/reversal, invoices, official dispatch and delivery confirmation | Denied |
| Designing | Confirmed-order projection; name and safe party fields, Sales name, packaging quantities, design status; advances design only | Denied |
| Production | Confirmed-order projection with client/Sales names, production instructions and stock on hand; updates authorized stages | Denied |
| Dispatch | Invoiced/dispatched/delivered safe projection, ready flag and tracking data; notifications | Denied |

Hosted identity comes from Sites identity headers and linked membership. Admin creates memberships by email and can toggle activation; source protects owner and audited first access. No self-service password/reset/MFA/device revocation flows in the application source. Mutation uses same-origin check; client escapes HTML; D1 uses parameterized SQL; API responses are no-store. Processor checks are server-side and 23-test suite covers export and role projections. Audit is an app array, not independently immutable. Confirm deployment trust boundary and retain it when migrating.

**RECOMMENDED.** Independent OIDC with MFA mandatory for Admin/Accounts; application membership separate from IdP; short sessions with rotation/revocation and rate limiting. For self-managed credentials use Argon2id under a tested policy and recovery via single-use expiring tokens. Protect cookie mutations with SameSite/Origin and CSRF token where needed. Isolate storage, scan private uploads, use deny-by-default scoped service credentials, redact logs, preserve audit in append-only externally retained storage and alert on failures. Validate deployment from a fresh browser plus each role fixture.

#### SOURCE-CONFIRMED · `worker/domain.js:769–875`

```javascript
function partyForOrder(state, order) {
  const estimate = find(state,'estimates',order.estimate);
  const customer = find(state,'customers',order.customer);
  const details = estimate.details ?? {};
  const gstin = clean(details.gstin || customer.gstin).toUpperCase();
  const validGstin = /^\d{2}[A-Z0-9]{13}$/.test(gstin) ? gstin : '';
  const {code} = gstLocation(details.placeOfSupply,validGstin);
  const salesperson = state.users.find(user=>user.id===(order.salesperson ?? customer.owner) && user.role==='Sales');
  return {name:details.buyerName || customer.name,reference:recordNumber(customer),
    gstin:validGstin,placeOfSupply:code ? code+'-'+gstStates[code] : '',salespersonName:salesperson?.name ?? ''};
}
const publicUser = ({id,name,email,role,active}) => ({id,name,email,role,active});
export function view(state, actor, now) {
  const result = {me:publicUser(actor),gate:missingReport(state,actor,now), notifications:state.notifications.filter(row => row.user === actor.id).slice(-100).reverse()};
  if (result.gate) return result;
  const admin = actor.role === 'Admin';
  const sales = actor.role === 'Sales';
  const finance = ['Admin','Accounts'].includes(actor.role);
  const department = ['Designing','Production'].includes(actor.role);
  if (admin) Object.assign(result,{users:state.users.map(publicUser),audit:state.audit.slice(-200).reverse()});
  if (admin || sales) {
    result.stages = state.stages;
    result.leads = state.leads.filter(row => !row.recalled && (admin || row.owner === actor.id));
    result.recalled = admin ? state.leads.filter(row => row.recalled) : [];
    result.activities = state.activities.filter(row => result.leads.some(lead => lead.id === row.lead));
    result.callRequests = state.callRequests.filter(row => row.user === actor.id && !row.completed).map(row => ({...row,lead:result.leads.find(lead => lead.id === row.lead)})).filter(row => row.lead);
  }
  if (admin || sales || finance) {
    const paymentTotals = new Map();
    for (const receipt of state.receipts) {
      const totals = paymentTotals.get(receipt.customer) ?? {verified:0,pending:0,credit:0};
      if (receipt.status==='Verified') {
        totals.verified+=receipt.amount;
        totals.credit+=unappliedCredit(state,receipt.id);
      } else if (receipt.status==='Pending') totals.pending+=receipt.amount;
      paymentTotals.set(receipt.customer,totals);
    }
    result.customers = state.customers.filter(row => !sales || row.owner === actor.id).map(row => ({...row,
      paymentTotals:paymentTotals.get(row.id) ?? {verified:0,pending:0,credit:0},
      dues:state.invoices.filter(invoice => invoice.customer === row.id).reduce((sum,invoice) => sum+invoiceDue(state,invoice),0)}));
    if (finance && !admin) result.salespeople = state.users.filter(row=>row.role==='Sales').map(({id,name,role,active})=>({id,name,role,active}));
    const visible = rows => rows.filter(row=>canSeeDocument(state,actor,row));
    result.estimates = visible(state.estimates).map(row=>({...row,serial:estimateNumber(row)}));
    result.products = state.products;
    result.productCategories = productCategories;
    result.boxTypes = boxTypes;
    result.packaging = state.packaging;
    result.prices = state.prices.map(rule => {
      const matching = state.invoices.flatMap(invoice => invoice.lines).filter(line => applicablePrice(state,line.product,line.bottle,line.box,line.quantity)?.id === rule.id);
      const quantity = matching.reduce((sum,line) => sum+line.quantity,0);
      return {...rule, weighted:quantity ? matching.reduce((sum,line) => sum+line.base,0) / quantity : null};
    });
    result.orders = visible(state.orders).map(order => ({...order,paid:advance(state,order.id),party:partyForOrder(state,order)}));
    result.receipts = state.receipts.filter(row=>canSeeDocument(state,actor,row) || sales && row.order && result.orders.some(order=>order.id===row.order)).map(row => ({...row,allocations:state.allocations.filter(entry => entry.receipt === row.id)}));
    result.invoices = visible(state.invoices).map(invoice => ({...invoice,due:invoiceDue(state,invoice)}));
    if (sales) {
      const related = new Set([...result.estimates,...result.invoices,...result.orders].map(row=>row.customer));
      result.documentCustomers = state.customers.filter(row=>related.has(row.id) && row.owner!==actor.id).map(({id,name})=>({id,name}));
    }
    result.dispatches = state.dispatches.filter(row => result.orders.some(order => order.id === row.order));
  }
  if (admin || actor.role === 'Production') result.stock = state.stock;
  if (department) result.orders = state.orders.filter(row => row.status !== 'Provisional').map(row => {
    const estimate = find(state,'estimates',row.estimate);
    const designing = actor.role==='Designing';
    const items = estimate.lines.map(({productName,bottleName,boxName,quantity,description}) =>
      ({productName,bottleName,boxName,quantity,...(designing?{}:{description})}));
    const order = {id:row.id,serial:row.serial,items};
    const party = partyForOrder(state,row);
    return designing
      ? {...order,party,design:row.design,designSerial:row.designSerial}
      : {...order,clientName:party.name,salespersonName:party.salespersonName,production:row.production,holdReason:row.holdReason};
  });
  if (actor.role === 'Dispatch') {
    result.orders = state.orders.filter(row=>['Invoiced','Dispatched','Delivered'].includes(row.status)).map(row=>({
      id:row.id,serial:row.serial,status:row.status,party:partyForOrder(state,row),
      ready:row.status==='Invoiced' && advance(state,row.id)>=row.total
    }));
    const orderIds = new Set(result.orders.map(row=>row.id));
    result.dispatches = state.dispatches.filter(row=>orderIds.has(row.order)).map(({id,serial,order,courier,awb,date})=>
      ({id,serial,order,courier,awb,date}));
  }
  if (admin || sales) {
    result.leaves = state.leaves.filter(row => admin || row.user === actor.id);
    result.reports = state.reports.filter(row => admin || row.user === actor.id);
  }
  return result;
}
export function createUser(state, actor, fields, now) {
  if (state.users.length) allow(actor,'Admin');
  const name = required(fields.name,'Name');
  const email = required(fields.email,'Email').toLowerCase();
  requireThat(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),'Enter a valid email');
  requireThat(roles.includes(fields.role),'Choose a role');
  requireThat(!state.users.some(row => row.email === email || fields.identity && row.identity === fields.identity),'User already exists');
  const user = add(state,'users',{name,email,role:fields.role,identity:fields.identity ?? null,active:true,password:fields.password ?? null,reportFrom:istDate(now)});
  audit(state,actor,'user.create',user.id,now);
  return publicUser(user);
}
export function toggleUser(state, actor, id, now) {
  allow(actor,'Admin');
  const user = find(state,'users',id);
  requireThat(user.id !== actor.id,'You cannot disable your current account');
  user.active = !user.active;
  if (!user.active) state.sessions = state.sessions.filter(session => session.user !== user.id);
  audit(state,actor,'user.toggle',user.id,now,String(user.active));
}
```
