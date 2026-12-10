# Status and validation engine

Evidence baseline: Sites project version 23, source commit `758aa5c433f96db4cda280418c5432ba6655f1b6`. Paths refer to that revision. Production data and secrets are excluded.

**SOURCE-CONFIRMED.** The command catalogue below captures role guards, accepted states, error texts, mandatory/optional values, defaults and all state writes. Helper definitions supply cross-module checks. In the current Worker ordinary guard failures default to 422 with a JSON error. The UI is a secondary layer; server behavior is authoritative.

| Entity | States and gates |
|---|---|
| Lead | Configurable stage; recalled flag kept separately and visible to Admin; reassignment restores eligibility |
| Estimate | Draft → Final, only draft editable |
| Product | Pending → Approved/Rejected via finance review |
| Order | Provisional → Confirmed → Invoiced → Dispatched → Delivered |
| Design | Waiting → Design Complete → Label Mailed → Label Received |
| Production | Waiting → Approved → In Progress → Complete; Approved/In Progress may hold; Hold resumes |
| Payment | Pending → Verified or Rejected; Verified → Reversed via compensating allocations |
| Leave | Pending → Approved/Rejected; Admin mark initializes Approved |

#### SOURCE-CONFIRMED · `worker/domain.js:1–754`

```javascript
export class Rejection extends Error {
  constructor(message, status = 422) { super(message); this.status = status; }
}
export function requireThat(condition, message, status) {
  if (!condition) throw new Rejection(message, status);
}
const roles = ['Admin','Sales','Accounts','Designing','Production','Dispatch'];
export const stages = ['New Lead','Connected','Details Shared','Estimate Created','Quotation Sent','Negotiation & Doubts','Order Confirmation','Not Connected','Follow-up'];
const day = 86400000;
export const istDate = time => new Date(time + 19800000).toISOString().slice(0,10);
const iso = time => new Date(time).toISOString();
const dateAgo = (date, days) => new Date(Date.parse(date) - days * day).toISOString().slice(0,10);
const list = ['users','leads','customers','estimates','orders','receipts','invoices','allocations','products','packaging','prices','activities','leaves','reports','dispatches','notifications','audit','sessions','callRequests','stock'];
export function initialState() {
  return {...Object.fromEntries(list.map(name => [name, []])), stages:[...stages], cursor:0, sequence:0};
}
const documentSeries = {
  leads:'LEAD',customers:'CUST',estimates:'EST',orders:'ORD',receipts:'PAY',
  invoices:'INV',dispatches:'DSP',leaves:'LV',reports:'RPT',callRequests:'CALL'
};
function financialYear(time) {
  const [year,month] = istDate(time).split('-').map(Number);
  const start = month >= 4 ? year : year-1;
  return String(start).slice(-2)+'-'+String(start+1).slice(-2);
}
function nextSerial(state, prefix, time) {
  const year = financialYear(time);
  const counters = state.documentCounters ??= {};
  const key = prefix+'/'+year;
  counters[key] = (counters[key] ?? 0)+1;
  return (prefix==='INV'?'':'PR/')+key+'/'+String(counters[key]).padStart(4,'0');
}
function assignDesignSerial(state, order, time) {
  order.designSerial ??= nextSerial(state,'DSG',time);
}
export function migrateDepartmentSerials(state) {
  if (state.departmentSerialsInitialized) return false;
  const confirmationDates = new Map(state.audit.filter(row=>row.event==='order.confirm').map(row=>[row.target,row.at]));
  for (const order of state.orders.filter(row=>row.status!=='Provisional').sort((a,b)=>a.id-b.id)) {
    assignDesignSerial(state,order,Date.parse(confirmationDates.get(order.id) ?? order.at));
  }
  state.departmentSerialsInitialized = true;
  return true;
}
export function migrateDocumentSerials(state, now) {
  if (state.documentSerialsInitialized) return false;
  const firstEstimate = new Map();
  for (const estimate of state.estimates) {
    const present = firstEstimate.get(estimate.customer);
    if (!present || estimate.at < present) firstEstimate.set(estimate.customer,estimate.at);
  }
  for (const [table,prefix] of Object.entries(documentSeries)) {
    const missing = state[table].filter(row=>!row.serial).sort((a,b)=>a.id-b.id);
    for (const row of missing) {
      const timestamp = Date.parse(row.created ?? row.at ?? row.date ?? (table==='customers'?firstEstimate.get(row.id):undefined));
      row.previousReference = table==='estimates' && row.status==='Final' ? estimateNumber(row) : recordNumber(row);
      row.serial = nextSerial(state,prefix,Number.isFinite(timestamp)?timestamp:now);
    }
  }
  state.documentSerialsInitialized = true;
  return true;
}
function estimateNumber(estimate) {
  return estimate.serial ?? 'PR/'+financialYear(Date.parse(estimate.at))+'/'+estimate.id;
}
const recordNumber = row => row.serial ?? '#'+row.id;
function add(state, table, fields) {
  const item = {id: ++state.sequence, ...fields};
  if (documentSeries[table]) {
    item.serial = nextSerial(state,documentSeries[table],Date.parse(fields.at ?? fields.created));
  }
  state[table].push(item);
  return item;
}
const clean = value => typeof value === 'string' ? value.trim().slice(0,4000) : '';
function required(value, label) {
  const result = clean(value);
  requireThat(result, label + ' is required');
  return result;
}
export function money(value) {
  const raw = String(value);
  requireThat(/^\d{1,9}(\.\d{1,2})?$/.test(raw), 'Enter a valid INR amount, up to two decimal places');
  const [whole, fraction = ''] = raw.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2,'0'));
}
const phoneKey = value => {
  const number = required(value,'Phone').replace(/\D/g,'');
  requireThat(/^\d{10,15}$/.test(number),'Enter a valid phone number');
  return number.length === 12 && number.startsWith('91') ? number.slice(2) : number;
};
function find(state, table, id) {
  const row = state[table].find(item => item.id === Number(id));
  requireThat(row, 'Record unavailable', 404);
  return row;
}
function allow(actor, ...permitted) {
  requireThat(actor && permitted.includes(actor.role), 'Access denied', 403);
}
const staff = actor => allow(actor,'Admin','Accounts');
const missedLeave = (state, user, date) => state.leaves.some(item => item.user === user && item.status === 'Approved' && item.start <= date && item.end >= date);
function owned(actor, row) {
  requireThat(actor.role === 'Admin' || actor.role === 'Sales' && row.owner === actor.id, 'Record unavailable', 404);
}
function canSeeDocument(state, actor, row) {
  return actor.role !== 'Sales' || (row.salesperson ?? state.customers.find(customer=>customer.id===row.customer)?.owner) === actor.id;
}
function documentSalesperson(state, actor, value, fallback) {
  if (!value) return fallback ?? null;
  requireThat(actor.role !== 'Sales' || Number(value)===actor.id,'Sales can assign only themselves',403);
  return assigned(state,value);
}
function leadFor(state, actor, id) {
  const row = find(state,'leads',id);
  owned(actor,row);
  requireThat(!row.recalled || actor.role === 'Admin','Record unavailable',404);
  return row;
}
function orderFor(state, actor, id) {
  const order = find(state,'orders',id);
  requireThat(canSeeDocument(state,actor,order),'Record unavailable',404);
  return order;
}
function assigned(state, manual, date) {
  if (manual) {
    const user = find(state,'users',manual);
    requireThat(user.role === 'Sales' && user.active, 'Select an active Sales user');
    return user.id;
  }
  const eligible = state.users.filter(user => user.active && user.role === 'Sales' && !missedLeave(state,user.id,date)).sort((a,b) => a.id-b.id);
  const user = eligible.find(user => user.id > state.cursor) ?? eligible[0];
  if (user) state.cursor = user.id;
  return user?.id ?? null;
}
function notify(state, key, user, text, now) {
  if (user && !state.notifications.some(row => row.key === key && row.user === user)) {
    add(state,'notifications',{key,user,text,at:iso(now)});
  }
}
export function audit(state, actor, event, target, now, detail = '') {
  add(state,'audit',{actor:actor?.id ?? null,event,target,at:iso(now),detail});
}
export function missingReport(state, actor, now) {
  if (actor.role !== 'Sales') return null;
  const today = istDate(now);
  if (!actor.reportFrom || actor.reportFrom >= today) return null;
  for (let date = dateAgo(today,1); date >= actor.reportFrom; date = dateAgo(date,1)) {
    if (new Date(date).getUTCDay() && !missedLeave(state,actor.id,date) && !state.reports.some(report => report.user === actor.id && report.date === date)) return date;
  }
  return null;
}
export function jobs(state, now) {
  const today = istDate(now);
  const time = iso(now + 19800000).slice(11,16);
  for (const lead of state.leads.filter(item => !item.recalled)) {
    const activity = lead.activityAt;
    const idle = now - activity;
    if (idle >= 25 * day) notify(state,'warn-' + lead.id + '-' + activity,lead.owner,'Lead inactivity warning · ' + lead.name,now);
    if (idle >= 30 * day) {
      lead.recalled = true;
      lead.recallReason = '30 days without qualifying activity';
      audit(state,null,'lead.recall',lead.id,now,lead.recallReason);
    }
  }
  const admins = state.users.filter(user => user.role === 'Admin' && user.active);
  const workday = new Date(today).getUTCDay() !== 0;
  const sales = state.users.filter(user => user.role === 'Sales' && user.active && !missedLeave(state,user.id,today));
  const missing = sales.filter(user => !state.reports.some(report => report.user === user.id && report.date === today));
  if (workday && time >= '17:30') for (const user of missing) notify(state,'report-' + today,user.id,'Daily report is due',now);
  for (const admin of admins) {
    if (time >= '18:00') {
      if (workday) notify(state,'missing-' + today,admin.id,'Missing reports · ' + (missing.map(user => user.name).join(', ') || 'None'),now);
      const count = state.leads.filter(lead => !lead.recalled && lead.followup && Date.parse(lead.followup) < now).length;
      notify(state,'overdue-' + today,admin.id,'Overdue follow-ups · ' + count,now);
    }
    if (workday && time >= '19:00') notify(state,'performance-' + today,admin.id,'Sales performance · ' + (sales.length - missing.length) + '/' + sales.length + ' reports received',now);
  }
}
function snapshotFields(data) {
  return {billing:clean(data.billing), shipping:clean(data.shipping), gstin:clean(data.gstin), contact:clean(data.contact), placeOfSupply:clean(data.placeOfSupply).slice(0,80),terms:typeof data.terms==='string'?clean(data.terms).slice(0,500):undefined};
}
function applicablePrice(state, product, bottle, box, quantity) {
  return state.prices.filter(rule => rule.product === product && rule.bottle === bottle && rule.box === box && rule.from <= quantity).sort((a,b) => b.from-a.from)[0];
}
const productCategories = {
  Juice:{unit:'mL',sizes:[100,200,500,1000]},
  Capsule:{unit:'capsules',sizes:[30,60,90],strength:true},
  Tablet:{unit:'tablets',sizes:[30,60,90],strength:true},
  Powder:{unit:'g',sizes:[50,100,200,500,1000]},
  Drop:{unit:'mL',sizes:[20,30,50,100]},
  Syrup:{unit:'mL',sizes:[100,200,500,1000]}
};
const boxTypes = ['Paper Box','Tube Box','No box'];
function productSetup(state,data,id) {
  const name = required(data.name,'Product name');
  const category = clean(data.category);
  requireThat(Object.hasOwn(productCategories,category),'Select a product category');
  const packingSize = Number(data.packingSize);
  requireThat(Number.isSafeInteger(packingSize) && packingSize>0,'Enter a positive whole-number packing size');
  const strengthMg = productCategories[category].strength ? Number(data.strengthMg) : null;
  requireThat(strengthMg===null || Number.isSafeInteger(strengthMg) && strengthMg>0,'Enter a positive whole-number strength in mg');
  const bottle = find(state,'packaging',data.bottle);
  requireThat(bottle.kind==='Bottle','Select a bottle');
  const boxType = clean(data.boxType);
  requireThat(boxTypes.includes(boxType),'Select a box type');
  const box = data.box && boxType!=='No box' ? find(state,'packaging',data.box) : null;
  requireThat(!box || box.kind==='Box','Select a box packaging option');
  const fields = {name,category,packingSize,strengthMg,bottle:bottle.id,box:box?.id ?? null,boxType};
  requireThat(!state.products.some(row=>row.id!==id && row.name.toLowerCase()===name.toLowerCase() &&
    ['category','packingSize','strengthMg','bottle','box','boxType'].every(key=>row[key]===fields[key])), 'This product variant already exists');
  return fields;
}
function itemProductName(row) {
  const category=productCategories[row.category];
  if (!category || !row.packingSize) return row.name;
  const variants = [row.strengthMg ? row.strengthMg+' mg' : '',row.packingSize+' '+category.unit].filter(Boolean);
  return row.name+' ('+variants.join(', ')+')';
}
function lineItems(state, entries, finalize) {
  requireThat(Array.isArray(entries) && entries.length && entries.length <= 100, 'Add 1–100 estimate items');
  return entries.map(entry => {
    const product = find(state,'products',entry.product);
    const bottleId = entry.bottle === undefined ? product.bottle : entry.bottle;
    const boxId = entry.box === undefined ? product.box : entry.box;
    const bottle = bottleId ? find(state,'packaging',bottleId) : null;
    const box = boxId ? find(state,'packaging',boxId) : null;
    requireThat(!bottle || bottle.kind === 'Bottle','Select bottle packaging');
    requireThat(!box || box.kind === 'Box','Select box packaging');
    const quantity = Number(entry.quantity);
    requireThat(Number.isInteger(quantity) && quantity > 0 && quantity <= 10000,'Quantity must be 1–10,000');
    const rate = money(entry.rate);
    const discount = money(entry.discount || '0');
    const gross = rate * quantity;
    requireThat(Number.isSafeInteger(gross) && gross <= 99999999999 && discount <= gross,'Invalid line amount or discount');
    const base = gross - discount;
    const taxBps = money(entry.tax || '0');
    requireThat(taxBps <= 10000,'Tax must be between 0 and 100 percent');
    const price = applicablePrice(state,product.id,bottle?.id ?? null,box?.id ?? null,quantity);
    requireThat(!price || base >= price.floor * quantity,'Net unit rate after discount is below the minimum');
    if (finalize) {
      requireThat(product.status === 'Approved','Product approval is required before finalization');
      requireThat(price,'Accounts must configure a minimum price before finalization');
    }
    const hsn = clean(entry.hsn);
    requireThat(!hsn || /^\d{4,8}$/.test(hsn),'HSN/SAC must be 4–8 digits');
    const unit = clean(entry.unit).slice(0,10);
    const tax = Math.floor((base * taxBps + 5000) / 10000);
    return {product:product.id,productName:itemProductName(product),bottle:bottle?.id ?? null,bottleName:bottle?.name,box:box?.id ?? null,boxName:box?.name,hsn,unit,quantity,rate,discount,base,tax,taxBps,total:base+tax,description:clean(entry.description)};
  });
}
const asInput = line => ({...line,rate:(line.rate/100).toFixed(2),discount:(line.discount/100).toFixed(2),tax:(line.taxBps/100).toFixed(2)});
const advance = (state, id) => state.allocations.filter(row => row.order === id).reduce((sum,row) => sum+row.amount,0);
const settleAmount = order => order.total;
function invoiceDue(state, invoice) {
  return invoice.total - state.allocations.filter(row => row.invoice === invoice.id || invoice.order != null && row.order === invoice.order && !row.invoice).reduce((sum,row) => sum+row.amount,0);
}
function allocateBalance(state, receipt, openingBalance, order) {
  let remaining = openingBalance;
  const invoices = state.invoices.filter(invoice => invoice.customer === receipt.customer).sort((a,b) => a.at.localeCompare(b.at) || a.id-b.id);
  for (const invoice of invoices) {
    const amount = Math.min(remaining,Math.max(0,invoiceDue(state,invoice)));
    if (amount) add(state,'allocations',{receipt:receipt.id,invoice:invoice.id,order:invoice.order,amount});
    remaining -= amount;
    if (!remaining) break;
  }
  if (remaining && order) {
    const amount = Math.min(remaining,Math.max(0,order.total-advance(state,order.id)));
    if (amount) add(state,'allocations',{receipt:receipt.id,invoice:null,order:order.id,amount});
    remaining -= amount;
  }
  return remaining;
}
function applyReceipt(state, receipt) {
  const order = receipt.order ? find(state,'orders',receipt.order) : null;
  const remaining = allocateBalance(state,receipt,receipt.amount,order);
  if (remaining) add(state,'allocations',{receipt:receipt.id,invoice:null,order:null,amount:remaining});
}
function unappliedCredit(state, receiptId) {
  return state.allocations.filter(row=>row.receipt===receiptId && !row.invoice && !row.order)
    .reduce((sum,row)=>sum+row.amount,0);
}
function applyVerifiedCredit(state, order) {
  const receipts = state.receipts.filter(row => row.customer === order.customer && row.status === 'Verified')
    .sort((a,b) => a.date.localeCompare(b.date) || a.id-b.id);
  for (const receipt of receipts) {
    const credit = unappliedCredit(state,receipt.id);
    if (credit <= 0) continue;
    const used = credit - allocateBalance(state,receipt,credit,order);
    if (used) add(state,'allocations',{receipt:receipt.id,invoice:null,order:null,amount:-used});
  }
}
function sameContact(record, contact) {
  return Boolean(contact.phone && record.phone === contact.phone ||
    contact.email && clean(record.email).toLowerCase() === contact.email);
}
function leadOwner(state,contact,manual,now) {
  const isSalesOwner = owner => state.users.some(user=>user.id===owner && user.active && user.role==='Sales');
  const account = state.customers.find(row=>sameContact(row,contact));
  if (isSalesOwner(account?.owner)) return account.owner;
  const previous = state.leads.findLast(row=>!row.recalled && isSalesOwner(row.owner) && sameContact(row,contact));
  return previous?.owner ?? assigned(state,manual,istDate(now));
}
function importIndiaMartLead(state, input, now) {
  const item = input.RESPONSE;
  requireThat(Number(input.CODE) === 200 && item && typeof item === 'object' && !Array.isArray(item),
    'Expected a successful IndiaMART lead payload',400);
  const queryId = String(item.UNIQUE_QUERY_ID ?? '').trim();
  requireThat(/^\d{1,30}$/.test(queryId),'Valid IndiaMART query ID required',400);
  const externalId = 'indiamart:' + queryId;
  const existing = state.leads.find(lead => lead.externalId === externalId);
  if (existing) return {id:existing.id,duplicate:true};
  const number = [item.SENDER_MOBILE,item.SENDER_PHONE,item.SENDER_MOBILE_ALT,item.SENDER_PHONE_ALT]
    .filter(value => typeof value === 'string')
    .find(value => /^\d{10,15}$/.test(value.replace(/\D/g,'')));
  const email = clean(item.SENDER_EMAIL).toLowerCase().slice(0,254);
  const contact = {phone:number ? phoneKey(number) : null,email:/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : ''};
  requireThat(contact.phone || contact.email,'Buyer phone or email required',400);
  const productRequirement = clean(item.QUERY_PRODUCT_NAME).slice(0,500);
  const customerName = clean(item.SENDER_NAME).slice(0,200);
  const companyName = clean(item.SENDER_COMPANY).slice(0,200);
  const lead = add(state,'leads',{
    productRequirement,needsProductRequirement:!productRequirement,
    ...contact, customerName, companyName, name:customerName || companyName || 'IndiaMART Buyer',
    externalId, source:'IndiaMART', owner:leadOwner(state,contact,null,now),
    stage:state.stages[0],activityAt:now,created:iso(now),
    enquiry:{company:companyName,product:clean(item.QUERY_PRODUCT_NAME).slice(0,200),
      subject:clean(item.SUBJECT).slice(0,240),message:clean(item.QUERY_MESSAGE).slice(0,1600),
      city:clean(item.SENDER_CITY).slice(0,100),state:clean(item.SENDER_STATE).slice(0,100),
      type:clean(item.QUERY_TYPE).slice(0,10),time:clean(item.QUERY_TIME).slice(0,40)}
  });
  audit(state,null,'indiamart.leadReceived',lead.id,now,externalId);
  return {id:lead.id,duplicate:false};
}
function stageNotice(state, order, now, text) {
  const customer = find(state,'customers',order.customer);
  notify(state,text+order.id,order.salesperson ?? customer.owner,text,now);
  for (const admin of state.users.filter(user => user.active && user.role === 'Admin')) notify(state,text+order.id,admin.id,text,now);
}
export function command(state, actor, action, data, now = Date.now()) {
  const today = istDate(now);
  const at = iso(now);
  if (action !== 'report.submit' && missingReport(state,actor,now)) throw new Rejection('Submit a missing daily report first',423);
  let target;
  let detail = '';
  switch (action) {
    case 'lead.add': {
      allow(actor,'Admin','Sales');
      const phone = phoneKey(data.phone);
      const ext = actor.role==='Admin' ? clean(data.externalId) : '';
      const existing = ext && state.leads.find(lead=>lead.externalId===ext);
      if (existing) return {id:existing.id,duplicate:true};
      const email = clean(data.email).toLowerCase();
      requireThat(!email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),'Enter a valid email address');
      const productRequirement = required(data.productRequirement,'Product requirement').slice(0,500);
      const owner = leadOwner(state,{phone,email},actor.role==='Sales'?actor.id:data.owner,now);
      const source = actor.role==='Admin' ? clean(data.source) || 'Manual' : 'Manual';
      const customerName = clean(data.customerName ?? data.name).slice(0,200);
      const companyName = clean(data.companyName).slice(0,200);
      const name = required(customerName || companyName,'Customer or company name');
      target = add(state,'leads',{name,customerName,companyName,phone,email,productRequirement,externalId:ext,owner,
        stage:state.stages[0],activityAt:now,created:at,source});
      break;
    }
    case 'lead.productRequirement': {
      allow(actor,'Admin','Sales');
      target = leadFor(state,actor,data.id);
      target.productRequirement = required(data.productRequirement,'Product requirement').slice(0,500);
      target.needsProductRequirement = false;
      break;
    }
    case 'lead.assign': {
      allow(actor,'Admin');
      target = find(state,'leads',data.id);
      const previousOwner = target.owner;
      target.owner = assigned(state,data.owner,today);
      detail = JSON.stringify({previousOwner,owner:target.owner});
      requireThat(target.owner,'No eligible Sales users');
      if (target.customer) find(state,'customers',target.customer).owner = target.owner;
      if (target.recalled) target.activityAt = now;
      target.recalled = false;
      break;
    }
    case 'lead.activity': {
      allow(actor,'Admin','Sales');
      const lead = leadFor(state,actor,data.id);
      const kind = data.kind;
      requireThat(['Call','Communication','Completed follow-up','Schedule follow-up','Stage'].includes(kind),'Invalid activity');
      const qualifies = ['Call','Communication','Completed follow-up'].includes(kind);
      const remark = qualifies ? required(data.remark,'Remark') : clean(data.remark);
      if (kind === 'Call' && data.request) {
        const call = find(state,'callRequests',data.request);
        requireThat(call.user === actor.id && call.lead === lead.id && !call.completed,'Call request unavailable',404);
        call.completed = at;
      }
      if (data.stage) {
        requireThat(!lead.needsProductRequirement || data.stage===lead.stage,'Add the product requirement before changing the stage');
        requireThat(state.stages.includes(data.stage),'Select a valid stage');
        lead.stage = data.stage;
      }
      if (data.followup) {
        const time = Date.parse(data.followup);
        requireThat(Number.isFinite(time),'Enter a valid follow-up date and time');
        lead.followup = iso(time);
      } else if (kind === 'Completed follow-up') {
        lead.followup = null;
      }
      if (qualifies) lead.activityAt = now;
      target = add(state,'activities',{lead:lead.id,user:actor.id,kind,remark,at});
      break;
    }
    case 'call.request': {
      allow(actor,'Sales');
      const lead = leadFor(state,actor,data.id);
      requireThat(lead.phone,'A phone number is required to request a call');
      target = add(state,'callRequests',{lead:lead.id,user:actor.id,at});
      break;
    }
    case 'stage.save': {
      allow(actor,'Admin');
      const labels = data.labels;
      requireThat(Array.isArray(labels) && labels.length > 0 && labels.length < 60,'Supply a list of stages');
      const suggested = labels.map(label => required(label,'Stage'));
      requireThat(new Set(suggested).size === suggested.length,'Duplicate stage');
      for (const lead of state.leads) if (!suggested.includes(lead.stage)) {
        requireThat(suggested.includes(data.moveTo),'Choose a fallback for leads in removed stages');
        lead.stage = data.moveTo;
      }
      detail = JSON.stringify({before:state.stages,after:suggested});
      state.stages = suggested;
      break;
    }
    case 'product.add':
      allow(actor,'Admin','Accounts','Sales');
      target = add(state,'products',{...productSetup(state,data),status:actor.role === 'Sales' ? 'Pending' : 'Approved'});
      break;
    case 'product.configure':
      staff(actor);
      target = find(state,'products',data.id);
      Object.assign(target,productSetup(state,data,target.id));
      break;
    case 'product.review':
      staff(actor);
      target = find(state,'products',data.id);
      requireThat(target.status === 'Pending','Product is already decided');
      target.status = data.approve === true ? 'Approved' : 'Rejected';
      target.reason = data.approve === true ? '' : required(data.reason,'Rejection reason');
      detail = target.status + ' ' + target.reason;
      break;
    case 'stock.set': {
      allow(actor,'Admin');
      const name = required(data.name,'Material name');
      const unit = required(data.unit,'Unit');
      const available = money(data.available);
      const existing = state.stock.find(row => row.name.toLowerCase() === name.toLowerCase() && row.unit === unit);
      detail = JSON.stringify({before:existing?.available ?? null,after:available});
      target = existing ? Object.assign(existing,{available}) : add(state,'stock',{name,unit,available});
      break;
    }
    case 'packaging.add':
      allow(actor,'Admin');
      requireThat(['Bottle','Box'].includes(data.kind),'Select a packaging type');
      target = add(state,'packaging',{name:required(data.name,'Packaging'),kind:data.kind});
      break;
    case 'price.set': {
      staff(actor);
      const product = find(state,'products',data.product);
      const bottle = data.bottle ? find(state,'packaging',data.bottle) : null;
      const box = data.box ? find(state,'packaging',data.box) : null;
      requireThat(!bottle || bottle.kind === 'Bottle','Select a bottle');
      requireThat(!box || box.kind === 'Box','Select a box');
      const from = Number(data.from);
      requireThat(Number.isInteger(from) && from > 0,'Quantity tier must be positive');
      const key = {product:product.id,bottle:bottle?.id ?? null,box:box?.id ?? null,from};
      const values = {floor:money(data.floor),suggested:data.suggested ? money(data.suggested) : null};
      const existing = state.prices.find(price => Object.keys(key).every(k => price[k] === key[k]));
      detail = JSON.stringify({before:existing ?? null,after:values});
      target = existing ? Object.assign(existing,values) : add(state,'prices',{...key,...values});
      break;
    }
    case 'customer.add': {
      allow(actor,'Admin','Accounts','Sales');
      const phone = phoneKey(data.phone);
      requireThat(!state.customers.some(row=>row.phone===phone),'A customer with this phone already exists');
      const owner = documentSalesperson(state,actor,data.salesperson,actor.role==='Sales'?actor.id:null);
      requireThat(owner,'Select a salesperson');
      target = add(state,'customers',{name:required(data.name,'Customer name'),phone,email:clean(data.email).toLowerCase(),owner,
        contacts:[],addresses:[],billing:clean(data.billing),gstin:clean(data.gstin),at});
      break;
    }
    case 'customer.assign': {
      allow(actor,'Admin');
      target = find(state,'customers',data.id);
      const owner = assigned(state,data.owner,today);
      requireThat(owner,'Select an active Sales user');
      detail = JSON.stringify({previousOwner:target.owner,owner});
      target.owner = owner;
      for (const lead of state.leads.filter(row => row.customer === target.id)) lead.owner = owner;
      break;
    }
    case 'customer.contact': {
      allow(actor,'Admin','Sales');
      const customer = find(state,'customers',data.id);
      owned(actor,customer);
      if (data.contactId) {
        allow(actor,'Admin');
        const contact = customer.contacts.find(row => row.id === Number(data.contactId));
        requireThat(contact,'Contact unavailable',404);
        detail = JSON.stringify(contact);
        contact.active = false;
        if (data.inactive === true) { target = customer; break; }
      }
      const contact = {id:++state.sequence,name:required(data.name,'Contact name'),phone:phoneKey(data.phone),active:true};
      customer.contacts.push(contact);
      detail += JSON.stringify(contact);
      target = customer;
      break;
    }
    case 'customer.address': {
      allow(actor,'Admin','Sales');
      target = find(state,'customers',data.id);
      owned(actor,target);
      const address = required(data.address,'Address');
      if (data.kind === 'Billing') target.billing = address;
      else if (!target.addresses.includes(address)) target.addresses.push(address);
      if (data.gstin) target.gstin = clean(data.gstin);
      break;
    }
    case 'estimate.repeat': {
      allow(actor,'Admin','Sales');
      const invoice = find(state,'invoices',data.invoice);
      requireThat(canSeeDocument(state,actor,invoice),'Record unavailable',404);
      const customer = find(state,'customers',invoice.customer);
      owned(actor,customer);
      const lines = invoice.lines.map(line => {
        const price = applicablePrice(state,line.product,line.bottle,line.box,line.quantity);
        if (!price || line.base >= price.floor * line.quantity) return asInput(line);
        return asInput({...line,rate:price.floor,discount:0});
      });
      return command(state,actor,'estimate.save',{customer:customer.id,lines,...invoice.details},now);
    }
    case 'estimate.save': {
      allow(actor,'Admin','Sales');
      const existing = data.id ? find(state,'estimates',data.id) : null;
      if (existing) requireThat(existing.status === 'Draft','Only drafts can be edited');
      const lead = existing || data.customer ? null : leadFor(state,actor,data.lead);
      requireThat(!lead?.needsProductRequirement,'Add the product requirement before creating an estimate');
      const customerId = existing?.customer ?? data.customer ?? lead?.customer;
      let customer = customerId ? find(state,'customers',customerId) : state.customers.find(item => lead && sameContact(item,lead));
      if (customer) {
        if (existing) requireThat(canSeeDocument(state,actor,existing),'Record unavailable',404);
        else owned(actor,customer);
      }
      else {
        requireThat(lead.owner,'Assign the lead before creating an estimate');
        customer = add(state,'customers',{name:lead.name,phone:lead.phone,email:lead.email,owner:lead.owner,contacts:[],addresses:[],billing:clean(data.billing),gstin:clean(data.gstin),at});
      }
      if (lead) { lead.customer = customer.id; lead.converted = true; }
      const finalize = data.finalize === true;
      const lines = lineItems(state,data.lines,finalize);
      const salesperson = documentSalesperson(state,actor,data.salesperson,existing?.salesperson ?? customer.owner);
      const fields = {customer:customer.id,salesperson,status:finalize ? 'Final':'Draft',lines,total:lines.reduce((sum,line) => sum+line.total,0),details:{...snapshotFields(data),buyerName:customer.name},at};
      target = existing ? Object.assign(existing,fields) : add(state,'estimates',fields);
      break;
    }
    case 'order.open': {
      allow(actor,'Admin','Sales');
      const estimate = find(state,'estimates',data.estimate);
      requireThat(canSeeDocument(state,actor,estimate),'Record unavailable',404);
      requireThat(estimate.status === 'Final','Finalize the estimate first');
      requireThat(!state.orders.some(order => order.estimate === estimate.id),'Estimate already has an order');
      target = add(state,'orders',{estimate:estimate.id, customer:estimate.customer,salesperson:estimate.salesperson ?? null,total:estimate.total, status:'Provisional', production:'Waiting',design:'Waiting',at});
      break;
    }
    case 'payment.record': {
      allow(actor,'Admin','Sales');
      const order = data.order ? orderFor(state,actor,data.order) : null;
      const customer = find(state,'customers',order?.customer ?? data.customer);
      if (!order) owned(actor,customer);
      requireThat(!order || !data.customer || Number(data.customer) === customer.id,'The selected order belongs to another customer');
      const amount = money(data.amount);
      const reference = required(data.reference,'Payment reference');
      const paymentDate = data.date || today;
      requireThat(/^\d{4}-\d{2}-\d{2}$/.test(paymentDate) && Number.isFinite(Date.parse(paymentDate)) && paymentDate <= today,'Enter a valid payment date');
      requireThat(amount > 0,'Payment must be positive');
      requireThat(!state.receipts.some(row => row.customer === customer.id && row.reference.toLowerCase() === reference.toLowerCase() && row.status !== 'Rejected'),'Payment reference already recorded');
      target = add(state,'receipts',{customer:customer.id,order:order?.id ?? null,amount,reference,mode:required(data.mode,'Payment mode'),date:paymentDate,remark:clean(data.remark),status:'Pending',by:actor.id,at});
      break;
    }
    case 'payment.review':
      staff(actor);
      target = find(state,'receipts',data.id);
      requireThat(target.status === 'Pending','Payment is already decided');
      requireThat(target.by !== actor.id,'A different user must review the payment');
      target.status = data.approve === true ? 'Verified' : 'Rejected';
      target.reviewer = actor.id;
      target.reviewAt = at;
      detail = data.approve === true ? 'Verified' : required(data.reason,'Rejection reason');
      target.reviewReason = detail;
      if (target.status === 'Verified') applyReceipt(state,target);
      break;
    case 'payment.reverse': {
      staff(actor);
      target = find(state,'receipts',data.id);
      requireThat(target.status === 'Verified','Only verified payments can be reversed');
      detail = required(data.reason,'Reversal reason');
      const entries = state.allocations.filter(row => row.receipt === target.id);
      for (const entry of entries) {
        add(state,'allocations',{receipt:target.id,invoice:entry.invoice,order:entry.order,amount:-entry.amount,reversalOf:entry.id});
      }
      target.status = 'Reversed';
      target.reversalReason = detail;
      break;
    }
    case 'payment.applyCredit': {
      allow(actor,'Admin','Sales');
      target = orderFor(state,actor,data.id);
      requireThat(['Provisional','Confirmed','Invoiced'].includes(target.status) && advance(state,target.id)<target.total,'This order has no balance eligible for credit');
      const before = advance(state,target.id);
      const sequence = state.sequence;
      applyVerifiedCredit(state,target);
      requireThat(state.sequence!==sequence,'No unapplied verified credit is available for this customer');
      detail = JSON.stringify({appliedToOrder:advance(state,target.id)-before});
      break;
    }
    case 'order.confirm':
      allow(actor,'Admin','Sales');
      target = orderFor(state,actor,data.id);
      requireThat(target.status === 'Provisional','Only provisional orders can be confirmed');
      if (advance(state,target.id) === 0) applyVerifiedCredit(state,target);
      const verifiedAdvance = advance(state,target.id);
      requireThat(verifiedAdvance > 0,'A verified new-order advance is required after older invoice balances are covered.');
      detail = JSON.stringify({verifiedAdvance});
      target.status = 'Confirmed';
      assignDesignSerial(state,target,now);
      stageNotice(state,target,now,'Order confirmed · ' + recordNumber(target));
      break;
    case 'production.approve': {
      allow(actor,'Admin','Sales');
      target = orderFor(state,actor,data.id);
      requireThat(target.status === 'Confirmed' && target.production === 'Waiting','Order must be confirmed and waiting');
      const override = actor.role === 'Admin' && clean(data.reason);
      if (!override) {
        allow(actor,'Sales');
        const before = advance(state,target.id);
        if (before*2 < settleAmount(target)) applyVerifiedCredit(state,target);
        const paid = advance(state,target.id);
        requireThat(paid*2 >= settleAmount(target),'At least 50% verified new-order advance is required after applying available credit and older invoice balances.');
        detail = JSON.stringify({verifiedAdvance:paid,creditApplied:paid-before});
      }
      target.startApproval = {by:actor.id,at,override:override || null};
      target.production = 'Approved';
      if (override) detail = override;
      stageNotice(state,target,now,'Production approved · ' + recordNumber(target));
      break;
    }
    case 'production.update': {
      allow(actor,'Admin','Production');
      target = orderFor(state,actor,data.id);
      const transitions = {Approved:['In Progress','Hold'], 'In Progress':['Complete','Hold'],Hold:['In Progress']};
      requireThat(transitions[target.production]?.includes(data.stage),'Invalid production transition');
      if (data.stage === 'In Progress') requireThat(target.startApproval?.override || advance(state,target.id)*2 >= target.total,'Production advance is below 50%');
      if (data.stage === 'Hold') detail = required(data.reason,'Hold reason');
      target.production = data.stage;
      target.holdReason = detail;
      stageNotice(state,target,now,'Production ' + data.stage + ' · ' + recordNumber(target));
      break;
    }
    case 'design.update': {
      allow(actor,'Admin','Designing');
      target = orderFor(state,actor,data.id);
      const transitions = {Waiting:'Design Complete','Design Complete':'Label Mailed','Label Mailed':'Label Received'};
      requireThat(target.status !== 'Provisional' && transitions[target.design] === data.stage,'Invalid design transition');
      target.design = data.stage;
      detail = clean(data.remark);
      stageNotice(state,target,now,data.stage + ' · ' + target.designSerial);
      break;
    }
    case 'invoice.direct': {
      staff(actor);
      const customer = find(state,'customers',data.customer);
      const salesperson = documentSalesperson(state,actor,data.salesperson,customer.owner);
      requireThat(salesperson,'Select a salesperson');
      const lines = lineItems(state,data.lines,true);
      target = add(state,'invoices',{order:null,customer:customer.id,salesperson,lines,
        total:lines.reduce((sum,line)=>sum+line.total,0),details:{...snapshotFields(data),buyerName:customer.name},at});
      break;
    }
    case 'invoice.issue': {
      staff(actor);
      const order = orderFor(state,actor,data.id);
      requireThat(order.production === 'Complete' && !state.invoices.some(invoice => invoice.order === order.id),'Production must be complete and order must be uninvoiced');
      const estimate = find(state,'estimates',order.estimate);
      target = add(state,'invoices',{order:order.id,customer:order.customer,salesperson:order.salesperson ?? estimate.salesperson ?? null,total:order.total,lines:structuredClone(estimate.lines),details:structuredClone(estimate.details),at});
      order.status = 'Invoiced';
      break;
    }
    case 'dispatch.record': {
      allow(actor,'Admin','Accounts');
      const order = orderFor(state,actor,data.id);
      requireThat(order.status === 'Invoiced','An invoice is required before dispatch');
      if (advance(state,order.id) < order.total) {
        allow(actor,'Admin');
        detail = required(data.reason,'Dispatch override reason');
      } else allow(actor,'Admin','Accounts');
      target = add(state,'dispatches',{order:order.id,courier:required(data.courier,'Courier'),awb:required(data.awb,'LR/AWB'),date:data.date || today,override:detail || null,remarks:[],at});
      order.status = 'Dispatched';
      stageNotice(state,order,now,'Order dispatched · ' + recordNumber(target));
      break;
    }
    case 'dispatch.remark':
      allow(actor,'Admin','Sales');
      target = find(state,'dispatches',data.id);
      orderFor(state,actor,target.order);
      target.remarks.push({by:actor.id,at,remark:required(data.remark,'Remark')});
      break;
    case 'delivery.confirm':
      allow(actor,'Admin','Accounts','Sales');
      target = orderFor(state,actor,data.id);
      requireThat(target.status === 'Dispatched','Order must be dispatched');
      target.status = 'Delivered';
      stageNotice(state,target,now,'Delivery confirmed · ' + recordNumber(target));
      break;
    case 'leave.request':
    case 'leave.mark': {
      const isAdmin = action === 'leave.mark';
      allow(actor,isAdmin ? 'Admin':'Sales');
      const user = isAdmin ? find(state,'users',data.user) : actor;
      requireThat(user.role === 'Sales','Leave is for Sales users');
      requireThat(/^\d{4}-\d{2}-\d{2}$/.test(data.start) && /^\d{4}-\d{2}-\d{2}$/.test(data.end) && data.start <= data.end,'Enter a valid leave period');
      target = add(state,'leaves',{user:user.id,start:data.start,end:data.end,status:isAdmin ? 'Approved':'Pending',reason:required(data.reason,'Reason'),at});
      break;
    }
    case 'leave.review':
      allow(actor,'Admin');
      target = find(state,'leaves',data.id);
      requireThat(target.status === 'Pending','Leave is already decided');
      target.status = data.approve === true ? 'Approved' : 'Rejected';
      break;
    case 'report.submit': {
      allow(actor,'Sales');
      const date = data.date || missingReport(state,actor,now) || today;
      requireThat(date === today || date === missingReport(state,actor,now),'Submit the currently required report');
      requireThat(!missedLeave(state,actor.id,date) && !state.reports.some(row => row.user === actor.id && row.date === date),'Report already submitted or leave exempt');
      const events = state.audit.filter(row => row.actor === actor.id && istDate(Date.parse(row.at)) === date);
      const counts = Object.fromEntries(['lead.activity','estimate.save','order.open','order.confirm','payment.record'].map(event => [event,events.filter(row => row.event === event).length]));
      target = add(state,'reports',{user:actor.id,date,summary:required(data.summary,'Work summary'),pending:clean(data.pending),counts,at});
      break;
    }
    default: throw new Rejection('Unknown operation',404);
  }
  audit(state,actor,action,target?.id ?? null,now,detail);
  if (action==='lead.add' && actor.role==='Sales' && target.owner!==actor.id) return {assignedToExistingSalesperson:true};
  return {id:target?.id ?? null};
}
```
