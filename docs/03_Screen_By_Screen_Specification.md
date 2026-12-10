# Screen-by-screen specification

Evidence baseline: Sites project version 23, source commit `758aa5c433f96db4cda280418c5432ba6655f1b6`. Paths refer to that revision. Production data and secrets are excluded.

| Screen / feature | Visible roles | Content and actions | Evidence |
|---|---|---|---|
| Overview | Admin, Sales, Accounts, Designing, Production | Role-scoped metrics, latest notices and order workflow. Admin and Sales can add lead. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Leads | Admin, Sales | Expandable sidebar with All leads and configurable stages. Add lead, product requirement, log activity, direct dialer and WhatsApp where valid, estimate. Admin imports CSV and assigns. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Recalled Leads | Admin | Separate admin queue with inactivity reason and reassign. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Follow-ups | Admin, Sales | Overdue, today, upcoming and pending call sections. Record completion or reschedule. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Customers | Admin, Sales, Accounts | Add customer; contact/address history; balances and payment modal; account reassignment where allowed. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Estimates | Admin, Sales | Saved list; standalone or lead-based workspace; customer search, document details, line grid, terms, draft/finalization, repeat and Admin quotation export. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Orders | Admin, Sales, Accounts | Open from final estimate; confirm, apply credit, approve production, issue invoice, record dispatch or track delivery per state. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Designing | Admin, Designing | Confirmed artwork queue with job number, order reference, client/salesperson and safe party details; progress label workflow. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Production | Admin, Production | Confirmed queue uses order reference; client and salesperson names, line instructions and status; separate Stock on hand. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Payments | Admin, Sales, Accounts | Record receipts against customer or order; reviewer approval/rejection and reasoned reversal. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Invoices | Admin, Sales, Accounts | Issue from finished production or direct customer; list total/due and Admin PDF. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Dispatch | Admin, Sales, Accounts, Dispatch | Read-only Dispatch-role projection with courier and tracking; finance records shipment; Sales remarks and authorized delivery confirmation. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Masters | Admin, Sales, Accounts | Product variants, approvals, packaging, pricing tiers and lead stages. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Reports | Admin, Sales | Daily Sales work summaries and audit-derived counts; prior workday gate. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Leave | Admin, Sales | Sales request; Admin marks or approves/rejects. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Notifications | all six roles | Per-user inbox and recent overview notices. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Security | Admin | Users, activate/disable, audit and Admin exports; IndiaMART configuration is surfaced via Leads. | SOURCE-CONFIRMED · `web/app.js:447–603` |
 
**VERIFIED · live root.** Unauthenticated entry is a branded card with a single ChatGPT sign-in link. Historical conversation screenshots show restricted membership and Sales Payments/Orders. The attached external estimate-dashboard screenshot is design input. Its stock and purchase-cost dropdowns are not evidence of CRM features.

**SOURCE-CONFIRMED · shared interaction.** Hash navigation stays in the shell. Generic tables render columns in the provided order; empty copy defaults to “No records to show.” These lists generally use inline rows and scrollers without generic sort, search or pagination. See each renderer for exceptions and restrictions. Buttons dispatch closures and command errors surface via toast or inline form error. Shared modal uses native dialog, close control, local required attributes, a default Save button and refresh on successful command. Server validation in 08 is authoritative. Dropdown sources use projected state and therefore vary by role and active configuration.

**SOURCE-CONFIRMED · estimate.** Estimate editor: customer search by name or phone; select existing customer or create; billing and delivery address, GSTIN, document contact, salesperson, estimate number assigned on save, source-generated date and editable place of supply. Item list contains product/bottle/box, HSN/SAC, description, quantity, unit, rate, discount and tax rate plus calculated tax and amount. Add/remove rows, edit terms, finalize checkbox and Save estimate. Older invoice editor remains a different form. The exact catalogue below preserves labels, conditions, defaults, order, command names and placeholder markup where present.

#### SOURCE-CONFIRMED · `web/app.js:17–610`

```javascript
const h = (label,callback,style='soft') => '<button type="button" class="'+style+'" data-do="'+(buttons.push(callback)-1)+'">'+e(label)+'</button>';
const field = (key,label,value='',options={}) => ({key,label,value,...options});
const select = (key,label,choices,value='',required=false) => field(key,label,value,{choices,required});
const ids = (rows,name='name') => rows.map(row=>[row.id,row[name]]);
const optional = choices => [['','None'],...choices];
const text = (key,label,value='') => field(key,label,value,{textarea:true,wide:true});
const must = (key,label,value='',type='text') => field(key,label,value,{required:true,type});
const sellerIds = () => ids([...list('users'),...list('salespeople')].filter(row=>row.role==='Sales' && row.active));
const serial = row => row?.serial ?? (row?.id ? '#'+row.id : '—');
const serialCell = row => e(serial(row))+(row.previousReference ? '<br><small>Previous: '+e(row.previousReference)+'</small>' : '');
const reference = (table,id) => serial(list(table).find(row=>row.id===id) ?? {id});
const orderIds = customerId => list('orders').filter(row=>row.customer===customerId && row.paid<row.total).map(row=>[row.id,serial(row)+' · '+(customer(row.customer)?.name ?? '')]);
const productById = id => list('products').find(row=>row.id===Number(id));
function productVariant(row) {
  const category=state.productCategories?.[row.category];
  return category ? [row.strengthMg ? row.strengthMg+' mg' : '',row.packingSize+' '+category.unit].filter(Boolean).join(' · ') : '';
}
function productLabel(row) {
  if (!row) return '';
  return [row.name,productVariant(row),list('packaging').find(pack=>pack.id===row.bottle)?.name,
    row.boxType==='No box'?'':row.boxType,list('packaging').find(pack=>pack.id===row.box)?.name].filter(Boolean).join(' · ');
}
const productIds = () => list('products').filter(row=>row.status!=='Rejected').map(row=>[row.id,productLabel(row)]);
const packaging = kind => optional(ids(list('packaging').filter(row=>row.kind===kind)));
const simpleSelect = (key,label,choices) => select(key,label,choices.map(i=>[i,i]),'',true);
function inputs(fields) {
  return fields.map(f=>{
    let control;
    if (f.choices) control = '<select name="'+e(f.key)+'" '+(f.required?'required':'')+'>'+f.choices.map(([key,label])=>'<option value="'+e(key)+'" '+(String(key)===String(f.value)?'selected':'')+'>'+e(label)+'</option>').join('')+'</select>';
    else if (f.textarea) control = '<textarea name="'+e(f.key)+'" '+(f.required?'required':'')+'>'+e(f.value)+'</textarea>';
    else control = '<input name="'+e(f.key)+'" type="'+e(f.type ?? 'text')+'" value="'+e(f.value)+'" '+(f.required?'required':'')+'>';
    return '<label class="'+(f.wide?'wide':'')+'">'+e(f.label)+control+'</label>';
  }).join('');
}
async function api(path,input,download=false) {
  const res = await fetch(path,input ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)} : {});
  if (!res.ok) {
    const error = await res.json().catch(()=>({error:'Unable to reach the workspace'}));
    throw Object.assign(new Error(error.error),{status:res.status});
  }
  if (download) {
    const blob = URL.createObjectURL(await res.blob());
    const anchor = document.createElement('a');
    anchor.href = blob;
    anchor.download = res.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] ?? (input.invoice ? 'invoice-'+input.invoice+'.pdf' : input.estimate ? 'estimate-'+input.estimate+'.pdf' : 'crm-workspace.json');
    anchor.click();
    setTimeout(()=>URL.revokeObjectURL(blob),3000);
  } else return res.json();
}
function toast(message) {
  const node = document.querySelector('#toast');
  node.textContent = message;
  setTimeout(()=>{if(node.textContent===message) node.textContent='';},3500);
}
async function refresh() {
  state = await api('/api/state');
  render();
}
async function execute(action,data) {
  const result = await api('/api/command',{action,data});
  await refresh();
  return result;
}
function open(title,fields,submit,extra='') {
  dialog.classList.remove('estimate-workspace');
  document.querySelector('#dialog-title').textContent = title;
  body.innerHTML = '<form><div class="form-grid">'+inputs(fields)+'</div>'+extra+'<div class="form-footer"><button type="submit">Save</button><span class="error" role="alert"></span></div></form>';
  const form=body.querySelector('form');
  form.addEventListener('submit',async ev=>{
    ev.preventDefault();
    const submitButton=form.querySelector('button[type=submit]');
    if(submitButton.disabled)return;
    submitButton.disabled=true;
    try {
      const notice = await submit(Object.fromEntries(new FormData(form)),form);
      dialog.close();
      toast(typeof notice === 'string' ? notice : 'Saved');
    } catch(err) {form.querySelector('.error').textContent=err.message;}
    finally {submitButton.disabled=false;}
  });
  if(!dialog.open)dialog.showModal();
  return form;
}
document.querySelector('#close').onclick=()=>dialog.close();
function edit(title,action,fields,fixed={}) {
  return open(title,fields,data=>execute(action,{...data,...fixed}));
}
function table(title,headers,rows,actions='',empty='No records to show.') {
  return '<section class="panel"><div class="panel-head"><h2>'+e(title)+'</h2><div class="actions">'+actions+'</div></div>'+(rows.length ? '<div class="scroller"><table><thead><tr>'+headers.map(c=>'<th>'+e(c)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>' : '<p class="empty">'+e(empty)+'</p>')+'</section>';
}
const actions = (...items) => '<div class="actions">'+items.filter(Boolean).join('')+'</div>';
const invoke = (label,fn,style) => h(label,()=>Promise.resolve().then(fn).catch(error=>toast(error.message)),style);
const status = val => pill(val,['Provisional','Pending','Waiting','Hold','Draft'].includes(val));
function activity(row, kind = 'Call', request = null) {
  return open('Log lead activity',[select('kind','Activity',['Call','Communication','Completed follow-up','Schedule follow-up','Stage'].map(i=>[i,i]),kind),select('stage','Lead stage',optional(list('stages').map(i=>[i,i]))),field('followup','Follow-up (IST)','',{type:'datetime-local'}),text('remark','Remark')],data=>execute('lead.activity',{...data,id:row.id,request,followup:data.followup ? data.followup+'+05:30' : ''}));
}
async function indiaMartSetup(){
  const config = await api('/api/integrations/indiamart');
  document.querySelector('#dialog-title').textContent = 'IndiaMART Push API';
  if (!config.webhook) {
    body.innerHTML = '<p>The webhook is awaiting configuration.</p>';
  } else {
    body.innerHTML = '<p>In IndiaMART Lead Manager, open Import/Export Leads → Push API. Choose Other, enter P R Herbal CRM, and paste this URL. Complete the OTP activation in IndiaMART.</p>'
      + '<label>Private webhook URL<input readonly value="'+e(config.webhook)+'"></label>'
      + '<div class="form-footer"><button type="button" id="copy-webhook">Copy URL</button></div>'
      + '<p>Leads received: '+e(config.received)+' · Last received: '+e(date(config.lastReceived))+'</p>';
    const input = body.querySelector('input');
    body.querySelector('#copy-webhook').onclick = async () => {
      try { await navigator.clipboard.writeText(config.webhook); toast('Webhook URL copied'); }
      catch { input.focus(); input.select(); }
    };
  }
  if (!dialog.open) dialog.showModal();
}
function leadDetails(row){
  document.querySelector('#dialog-title').textContent = 'IndiaMART enquiry';
  const enquiry = row.enquiry;
  body.innerHTML = '<dl>'+[['Customer name',row.customerName ?? row.name],['Company name',row.companyName ?? enquiry.company],['Phone',row.phone],['Email',row.email],['Product',enquiry.product],['Subject',enquiry.subject],['Message',enquiry.message],['Location',[enquiry.city,enquiry.state].filter(Boolean).join(', ')],['Query ID',row.externalId.split(':').at(-1)],['Enquiry time',enquiry.time]].filter(([,value])=>value).map(([label,value])=>'<dt><strong>'+e(label)+'</strong></dt><dd>'+e(value).replaceAll('\n','<br>')+'</dd>').join('')+'</dl>';
  if (!dialog.open) dialog.showModal();
}
const productRequirementField = (value='') => field('productRequirement','Product requirement',value,{textarea:true,wide:true,required:true});
function addLead(){
  const fields = [must('customerName','Customer name'),field('companyName','Company name (optional)'),must('phone','Phone'),field('email','Email','',{type:'email'}),productRequirementField()];
  if (admin()) fields.push(select('owner','Assignment for new customers',[['','Round-robin'],...sellerIds()]));
  open('Add lead',fields,async data=>{
    const result = await execute('lead.add',data);
    return result.assignedToExistingSalesperson ? 'Lead saved for the existing salesperson' : 'Lead added';
  });
}
function leadContactActions(phone) {
  const digits = String(phone ?? '').replace(/\D/g,'');
  if (!/^\d{10,15}$/.test(digits)) return '';
  const number = digits.length===10 && !String(phone).trim().startsWith('+') ? '91'+digits : digits;
  const chat = 'https://wa.me/'+number;
  const direct = '<a class="contact-action" href="tel:+'+number+'">Call</a>'
    + '<a class="contact-action" href="'+chat+'" target="_blank" rel="noopener noreferrer">WhatsApp</a>';
  if (!/Android/i.test(navigator.userAgent)) return direct;
  const intent = 'intent://send?phone='+number+'#Intent;scheme=whatsapp;package=com.whatsapp.w4b;S.browser_fallback_url='+encodeURIComponent(chat)+';end';
  return direct+'<a class="contact-action" href="'+e(intent)+'">WhatsApp Business</a>';
}
function leadRows(rows,recalled=false) {
  return rows.map(row=>[serialCell(row),e((row.customerName ?? row.name) || '—')+(row.source==='IndiaMART'?'<br>'+pill('IndiaMART'):''),e((row.companyName ?? row.enquiry?.company) || '—'),e(row.phone||row.email),e(row.productRequirement || row.enquiry?.product || 'Required'),status(recalled?row.recallReason:row.stage),e(employee(row.owner)),e(date(row.followup)),actions((!recalled||admin())&&h('Product requirement',()=>edit('Product requirement','lead.productRequirement',[productRequirementField(row.productRequirement || row.enquiry?.product || '')],{id:row.id})),row.enquiry&&h('Enquiry details',()=>leadDetails(row)),!recalled&&h('Log activity',()=>activity(row)),!recalled&&(admin()||sales())&&leadContactActions(row.phone),admin()&&h('Assign',()=>edit('Assign lead','lead.assign',[select('owner','Sales owner',sellerIds(),row.owner,true)],{id:row.id})),!recalled&&h('Estimate',()=>estimateForm({lead:row.id})))]);
}
function csvRows(value) {
  const parsed = [];
  let row=[], cell='', quoted=false;
  for(let i=0;i<value.length;i++){
    const c=value[i];
    if(c==='"'){if(quoted&&value[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}
    else if(!quoted&&c===','){row.push(cell);cell='';}
    else if(!quoted&&c==='\n'){row.push(cell.trim());if(row.some(Boolean))parsed.push(row);row=[];cell='';}
    else cell+=c;
  }
  if(quoted)throw Error('CSV contains an unclosed quotation mark');
  row.push(cell.trim()); if(row.some(Boolean))parsed.push(row);
  return parsed;
}
function importLeads() {
  open('Preview lead import',[field('file','CSV file','',{type:'file',wide:true}),select('owner','Assignment for new customers',[['','Round-robin'],...sellerIds()]),text('csv','Or paste CSV with a header row')],async(data,form)=>{
    const file = form.querySelector('[name=file]').files[0];
    if(file && file.size > 150000)throw Error('Select a CSV file smaller than 150 KB');
    const rows = csvRows((file?await file.text():data.csv).replace(/^\uFEFF/,''));
    if(rows.length<2)throw Error('A header and at least one lead are required');
    const [header,...values]=rows;
    const mapping=Object.fromEntries(header.map(x=>[x,x]));
    const n=header.findIndex(x=>/^(name|customer[ _-]?name)$/i.test(x));
    const company=header.findIndex(x=>/^company([ _-]?name)?$/i.test(x));
    const p=header.findIndex(x=>/^(phone|mobile)$/i.test(x));
    if((n<0&&company<0)||p<0)throw Error('Include Phone and either Customer name or Company name');
    const requirement=header.findIndex(x=>/^(product|product[ _-]?requirement)$/i.test(x));
    if(requirement<0)throw Error('Include a Product requirement column in the CSV');
    const email=header.findIndex(x=>/^email$/i.test(x));
    const externalId=header.findIndex(x=>/^(external[ _-]?id|enquiry[ _-]?id)$/i.test(x));
    const candidates=values.map(row=>({customerName:row[n],companyName:row[company],phone:row[p],productRequirement:row[requirement],email:row[email],externalId:row[externalId]}));
    const seen=new Set(list('leads').concat(list('recalled')).map(row=>row.phone));
    const repeats=candidates.filter(row=>{const key=(row.phone??'').replace(/\D/g,'').replace(/^91(?=\d{10}$)/,'');const old=seen.has(key);seen.add(key);return old;}).length;
    const confirmation = document.createElement('dialog');
    confirmation.innerHTML='<article><header><h2>Confirm CSV import</h2></header><p>'+e(candidates.length)+' records · '+e(repeats)+' matching phone numbers. Repeat enquiries retain their salesperson.</p>'+table('Mapped preview',['Customer name','Company name','Phone','Product requirement'],candidates.slice(0,8).map(row=>[e(row.customerName),e(row.companyName),e(row.phone),e(row.productRequirement)]))+'<div class="actions"><button data-confirm>Import</button><button class="soft" data-cancel>Cancel</button></div></article>';
    document.body.append(confirmation);confirmation.showModal();
    const accepted=await new Promise(resolve=>{
      confirmation.querySelector('[data-confirm]').onclick=()=>resolve(true);
      confirmation.querySelector('[data-cancel]').onclick=()=>resolve(false);
      confirmation.oncancel=()=>resolve(false);
    });
    confirmation.remove();
    if(!accepted)throw Error('Import cancelled');
    const response=await execute('lead.import',{rows:candidates,owner:data.owner,mapping});
    return response.results.filter(row=>!row.duplicate).length+' leads imported';
  });
}
const assignedName = row => {
  const id = row.salesperson ?? customer(row.customer)?.owner;
  return id===state.me.id ? state.me.name : list('salespeople').find(user=>user.id===id)?.name ?? employee(id);
};
function newCustomer(after) {
  const fields = [must('name','Customer or company'),must('phone','Phone'),field('email','Email','',{type:'email'}),
    text('billing','Billing address'),field('gstin','GSTIN')];
  if (!sales()) fields.push(select('salesperson','Salesperson',[['','Select salesperson'],...sellerIds()],'',true));
  open('New customer',fields,async data=>{
    const result = await execute('customer.add',data);
    if (after) setTimeout(()=>after(result.id),0);
    return 'Customer created';
  });
}
function chooseDocumentCustomer(invoice=false) {
  if (!invoice) return estimateForm({});
  const next = id=>estimateForm({customer:id},null,invoice);
  if (!list('customers').length) return newCustomer(next);
  const form = open(invoice?'New invoice':'New estimate',[
    select('customer','Customer',[['','Select customer'],...ids(list('customers'))],'',true)
  ],data=>{setTimeout(()=>next(Number(data.customer)),0);},'<button type="button" class="soft" id="new-document-customer">Add new customer</button>');
  form.querySelector('#new-document-customer').onclick = ()=>newCustomer(next);
}
let productCategoryFilter = '';
function productForm(product) {
  const categories = state.productCategories ?? {};
  const form = open(product?'Configure product':sales()?'Request product':'Add product',[
    select('category','Product category',[['','Select category'],...Object.keys(categories).map(key=>[key,key])],
      product?.category ?? (productCategoryFilter==='legacy'?'':productCategoryFilter),true)
  ],data=>execute(product?'product.configure':'product.add',{...data,id:product?.id}),'<div id="category-fields"></div>');
  const wrapper = form.querySelector('#category-fields');
  const categoryField = form.elements.namedItem('category');
  const saved = {name:product?.name ?? '',packingSize:product?.packingSize ?? '',strengthMg:product?.strengthMg ?? '',
    bottle:product?.bottle ?? '',box:product?.box ?? '',boxType:product?.boxType ?? ''};
  function numeric(name,label,value,suggestions) {
    return '<label>'+e(label)+'<input type="number" name="'+name+'" min="1" step="1" list="'+name+'-choices" required value="'+e(value)+'">'
      + '<datalist id="'+name+'-choices">'+suggestions.map(size=>'<option value="'+size+'"></option>').join('')+'</datalist></label>';
  }
  function details() {
    const category = categoryField.value;
    const options = categories[category];
    Object.assign(saved,Object.fromEntries([...wrapper.querySelectorAll('input,select')].map(control=>[control.name,control.value])));
    form.querySelector('button[type=submit]').disabled = !options;
    if (!options) { wrapper.innerHTML=''; return; }
    wrapper.innerHTML = '<div class="form-grid">'+inputs([must('name',category+' name',saved.name)])
      + (options.strength ? numeric('strengthMg',category+' strength (mg)',saved.strengthMg,[500,800,1000]) : '')
      + numeric('packingSize','Packing size ('+options.unit+')',saved.packingSize,options.sizes)
      + inputs([select('bottle','Bottle',[['','Select bottle'],...ids(list('packaging').filter(row=>row.kind==='Bottle'))],saved.bottle,true),
        select('boxType','Box type',[['','Select box type'],...list('boxTypes').map(type=>[type,type])],saved.boxType,true),
        select('box','Box packaging (optional)',packaging('Box'),saved.box)])+'</div>';
    const type=form.elements.namedItem('boxType');
    const box=form.elements.namedItem('box');
    const sync=()=>{ box.disabled=type.value==='No box'; if(box.disabled)box.value=''; };
    type.addEventListener('change',sync);
    sync();
  }
  categoryField.addEventListener('change',details);
  details();
}
function applyProductPackaging(form) {
  const product = productById(form.querySelector('[name=product]').value);
  form.querySelector('[name=bottle]').value=product?.bottle ?? '';
  form.querySelector('[name=box]').value=product?.box ?? '';
}
function priceTierForm(){
  const form=edit('Set price tier','price.set',[select('product','Product',productIds(),'',true),
    select('bottle','Bottle',packaging('Bottle')),select('box','Box',packaging('Box')),
    must('from','Starting quantity',1,'number'),must('floor','Minimum unit price (INR)'),field('suggested','Optional suggested price (INR)')]);
  form.querySelector('[name=product]').addEventListener('change',()=>applyProductPackaging(form));
  applyProductPackaging(form);
}
function productMaster() {
  const categories = Object.keys(state.productCategories ?? {});
  const filters = [['','All categories'],...categories.map(category=>[category,category]),['legacy','Uncategorized']];
  const filter = '<label>Product category<select id="product-category-filter">'+filters.map(([value,label])=>
    '<option value="'+e(value)+'"'+(value===productCategoryFilter?' selected':'')+'>'+e(label)+'</option>').join('')+'</select></label>';
  const products=list('products').filter(row=>!productCategoryFilter || (row.category ?? 'legacy')===productCategoryFilter);
  return table('Product variants',['Product','Category','Strength / packing','Bottle','Box type','Box packaging','Status','Actions'],products.map(row=>[
    e(row.name),e(row.category ?? 'Uncategorized'),e(productVariant(row)||'—'),e(list('packaging').find(pack=>pack.id===row.bottle)?.name),
    e(row.boxType),e(list('packaging').find(pack=>pack.id===row.box)?.name),status(row.status),
    finance()?actions(h('Configure',()=>productForm(row)),
      row.status==='Pending'&&h('Approve',()=>edit('Approve new product','product.review',[],{id:row.id,approve:true})),
      row.status==='Pending'&&h('Reject',()=>edit('Reject product','product.review',[must('reason','Reason')],{id:row.id,approve:false}))):''
  ]),filter+h(sales()?'Request product':'Add product',()=>productForm(),''),'No products in this category.');
}
function estimateForm(context,existing,invoice=false) {
  if (!invoice) return estimateWorkspace(context,existing);
  const account = customer(context.customer);
  const details = existing?.details ?? {};
  const primaryPhone = account?.phone ?? list('leads').find(row=>row.id===context.lead)?.phone;
  const phones = (account?.contacts??[]).filter(row=>row.active).map(row=>row.name+' · '+row.phone);
  if(primaryPhone) phones.unshift(primaryPhone);
  if(details.contact && !phones.includes(details.contact)) phones.push(details.contact);
  const form = open(invoice?'New invoice':existing?'Edit estimate':'New estimate',[
    ...((invoice || admin()) ? [select('salesperson','Salesperson',[['','Use customer’s assigned salesperson'],...sellerIds()],existing?.salesperson ?? account?.owner ?? '')] : []),text('billing','Billing address',details.billing ?? account?.billing ?? ''),text('shipping','Delivery address',details.shipping ?? ''),field('gstin','GSTIN',details.gstin ?? account?.gstin ?? ''),field('placeOfSupply','Place of supply (state code and name)',details.placeOfSupply ?? ''),select('contact','Document contact',optional(phones.map(phone=>[phone,phone])),details.contact??'')],async(data,form)=>{
    const lines=[...form.querySelectorAll('.line')].map(section=>Object.fromEntries([...section.querySelectorAll('input,select,textarea')].map(control=>[control.name,control.value])));
    await execute(invoice?'invoice.direct':'estimate.save',{...context,...data,finalize:data.finalize==='on',lines});
  },'<div id="estimate-lines"></div><div class="actions"><button type="button" class="soft" id="add-line">Add line</button></div>'+(invoice?'<p>This issues a standalone invoice without a linked order.</p>':'<label><span><input type="checkbox" name="finalize"> Finalize estimate</span></label>')+'<p id="estimate-total"></p>');
  const lineRoot=form.querySelector('#estimate-lines');
  function price(section){
    const val=name=>section.querySelector('[name='+name+']').value;
    const rule=list('prices').filter(x=>x.product===Number(val('product'))&&x.bottle===(Number(val('bottle'))||null)&&x.box===(Number(val('box'))||null)&&x.from<=Number(val('quantity'))).sort((a,b)=>b.from-a.from)[0];
    section.querySelector('.price').textContent=rule?'Minimum '+money(rule.floor)+' · Suggested '+money(rule.suggested??rule.weighted):'No matching minimum price';
    let total=0;
    for(const item of lineRoot.querySelectorAll('.line')){
      const v=name=>Number(item.querySelector('[name='+name+']').value)||0;
      const net=v('quantity')*v('rate')-v('discount');
      total+=net+Math.round(net*v('tax'))/100;
    }
    form.querySelector('#estimate-total').textContent=(invoice?'Invoice total ':'Estimated total ')+indian.format(total);
  }
  function addLine(line={}){
    const section=document.createElement('details');
    section.className='line'; section.open=true;
    section.innerHTML='<summary>Product line</summary><div class="form-grid">'+inputs([select('product','Product',productIds(),line.product,true),select('bottle','Bottle / packaging',packaging('Bottle'),line.bottle??''),select('box','Box packaging',packaging('Box'),line.box??''),must('quantity','Quantity',line.quantity??1,'number'),field('hsn','HSN / SAC',line.hsn??''),field('unit','Unit (e.g. Pcs)',line.unit??''),must('rate','Unit rate (INR)',line.rate==null?'':(line.rate/100).toFixed(2)),field('discount','Line discount (INR)',line.discount==null?'0':(line.discount/100).toFixed(2)),field('tax','Tax %',line.taxBps==null?'0':(line.taxBps/100).toFixed(2)),text('description','Packaging / label instructions',line.description??'')])+'</div><p class="price"></p><button type="button" class="soft remove">Remove product line</button>';
    section.addEventListener('input',()=>price(section));
    section.querySelector('[name=product]').addEventListener('change',()=>{applyProductPackaging(section);price(section);});
    section.querySelector('.remove').onclick=()=>{section.remove();const next=lineRoot.querySelector('.line');if(next)price(next);else addLine();};
    lineRoot.append(section);if(!line.product)applyProductPackaging(section);price(section);
  }
  (existing?.lines??[{}]).forEach(addLine);
  form.querySelector('#add-line').onclick=()=>addLine();
}
function estimateWorkspace(context,existing) {
  const details = existing?.details ?? {};
  const lead = list('leads').find(row=>row.id===context.lead);
  const fixed = Boolean(context.customer || context.lead);
  const customers = list('customers');
  const products = productIds();
  const standardTerms = '50% advance at the time of booking. Remaining 50% is payable at dispatch. Deposit payment in the company bank account.';
  const customerOptions = customers.map(row=>[row.id,[row.name,row.phone].filter(Boolean).join(' · ')]);
  const dateLabel = new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeZone:'Asia/Kolkata'}).format(new Date(existing?.at ?? Date.now()));
  const columns = ['#','Product and packing','HSN / SAC','Description','Qty','Unit','Rate ₹','Discount ₹','Tax %','Tax ₹','Amount ₹',''];
  const form = open(existing?'Edit estimate':'Create estimate',[],async (data,form)=>{
    const lines = [...form.querySelectorAll('.quote-line')].map(row=>Object.fromEntries(
      [...row.querySelectorAll('[name]')].map(control=>[control.name,control.value])));
    await execute('estimate.save',{...data,...context,finalize:data.finalize==='on',lines});
    return data.finalize==='on'?'Estimate finalized':'Estimate draft saved';
  },'<section class="quote-head"><div><div id="quote-customer"></div><div class="form-grid" id="quote-buyer"></div></div>'
    +'<aside class="quote-meta"><dl><div><dt>Estimate no.</dt><dd>'+e(existing?.serial ?? 'Assigned on save')+'</dd></div>'
    +'<div><dt>Date</dt><dd>'+e(dateLabel)+'</dd></div></dl>'
    +inputs([field('placeOfSupply','Place of supply',details.placeOfSupply ?? '')])+'</aside></section>'
    +'<section class="quote-items"><div class="quote-section-title"><h3>Line items</h3><button type="button" class="soft" id="quote-add">Add item</button></div>'
    +'<div class="scroller"><table class="quote-grid"><thead><tr>'+columns.map(name=>'<th scope="col">'+e(name)+'</th>').join('')
    +'</tr></thead><tbody id="quote-lines"></tbody></table></div></section>'
    +'<section class="quote-bottom"><div>'+inputs([text('terms','Terms and conditions',details.terms ?? standardTerms)])
    +'<label><span><input type="checkbox" name="finalize"> Finalize estimate on save</span></label></div>'
    +'<dl class="quote-totals"><div><dt>Subtotal</dt><dd id="quote-subtotal"></dd></div><div><dt>Discount</dt><dd id="quote-discount"></dd></div>'
    +'<div><dt>Tax</dt><dd id="quote-tax"></dd></div><div><dt>Total</dt><dd id="quote-total" aria-live="polite"></dd></div></dl></section>');
  dialog.classList.add('estimate-workspace');
  form.querySelector('button[type=submit]').textContent='Save estimate';
  form.elements.namedItem('terms').maxLength=500;
  const picker = form.querySelector('#quote-customer');
  if (fixed) picker.innerHTML='<h3>'+e(customer(context.customer)?.name ?? lead?.name ?? 'Customer')+'</h3>';
  else picker.innerHTML=inputs([field('customerSearch','Find customer by name or phone','',{type:'search'}),
    select('customer','Customer',[['','Select customer'],...customerOptions],'',true)])
    +'<button type="button" class="soft" id="quote-new-customer">New customer</button>';
  const buyer = form.querySelector('#quote-buyer');
  function fillBuyer(account, current={}) {
    const phones=(account?.contacts??[]).filter(row=>row.active).map(row=>row.name+' · '+row.phone);
    if (account?.phone || lead?.phone) phones.unshift(account?.phone ?? lead.phone);
    if (current.contact && !phones.includes(current.contact)) phones.push(current.contact);
    buyer.innerHTML=inputs([field('billing','Billing address',current.billing ?? account?.billing ?? '',{textarea:true}),
      field('shipping','Delivery address',current.shipping ?? '',{textarea:true}),field('gstin','GSTIN',current.gstin ?? account?.gstin ?? ''),
      select('contact','Document contact',optional(phones.map(phone=>[phone,phone])),current.contact ?? ''),
      ...(admin()?[select('salesperson','Salesperson',[['','Use customer’s assigned salesperson'],...sellerIds()],existing?.salesperson ?? account?.owner ?? '')]:[])]);
  }
  fillBuyer(customer(context.customer),details);
  if (!fixed) {
    const choice=form.elements.namedItem('customer');
    choice.addEventListener('change',()=>fillBuyer(customer(Number(choice.value))));
    form.elements.namedItem('customerSearch').addEventListener('input',event=>{
      const value=choice.value, query=event.target.value.trim().toLowerCase();
      choice.replaceChildren(new Option('Select customer',''),...customerOptions.filter(([id,label])=>
        String(id)===value || label.toLowerCase().includes(query)).map(([id,label])=>new Option(label,id)));
      choice.value=value;
    });
    form.querySelector('#quote-new-customer').onclick=()=>newCustomer(id=>estimateWorkspace({customer:id}));
  }
  const rows=form.querySelector('#quote-lines');
  const decimal = value => Math.round((Number(value)||0)*100);
  function update() {
    let subtotal=0,discount=0,tax=0;
    [...rows.children].forEach((row,index)=>{
      const val=key=>row.querySelector('[name='+key+']').value;
      const quantity=Number(val('quantity'))||0;
      const gross=quantity*decimal(val('rate'));
      const cut=decimal(val('discount'));
      const base=gross-cut;
      const gst=Math.floor((base*decimal(val('tax'))+5000)/10000);
      subtotal+=gross;discount+=cut;tax+=gst;
      row.querySelector('.quote-index').textContent=index+1;
      row.querySelector('.quote-tax').textContent=money(gst);
      row.querySelector('.quote-amount').textContent=money(base+gst);
      const rule=list('prices').filter(rule=>rule.product===Number(val('product')) && rule.bottle===(Number(val('bottle'))||null)
        && rule.box===(Number(val('box'))||null) && rule.from<=quantity).sort((a,b)=>b.from-a.from)[0];
      row.querySelector('.price').textContent=rule?'Minimum '+money(rule.floor)+(rule.suggested!=null||rule.weighted!=null?' · Suggested '+money(rule.suggested??rule.weighted):'')
        :val('product')?'No matching minimum price':'';
    });
    form.querySelector('#quote-subtotal').textContent=money(subtotal);
    form.querySelector('#quote-discount').textContent=money(discount);
    form.querySelector('#quote-tax').textContent=money(tax);
    form.querySelector('#quote-total').textContent=money(subtotal-discount+tax);
  }
  function addRow(line={}) {
    const row=document.createElement('tr');
    row.className='quote-line';
    const priceInput=value=>value==null?'':(value/100).toFixed(2);
    const choices=[['','Select product'],...products];
    if (line.product && !choices.some(([id])=>id===line.product)) choices.push([line.product,line.productName]);
    row.innerHTML='<td class="quote-index"></td><td>'+inputs([field('productSearch','Search products','',{type:'search'}),
      select('product','Product',choices,line.product??'',true),select('bottle','Bottle',packaging('Bottle'),line.bottle??''),
      select('box','Box',packaging('Box'),line.box??'')])+'<small class="price"></small></td>'
      +[field('hsn','HSN / SAC',line.hsn??''),field('description','Description',line.description??'',{textarea:true}),
        must('quantity','Quantity',line.quantity??1,'number'),field('unit','Unit',line.unit??''),must('rate','Rate',priceInput(line.rate)),
        field('discount','Discount',priceInput(line.discount??0)),field('tax','Tax rate',priceInput(line.taxBps??0))]
      .map(field=>'<td>'+inputs([field])+'</td>').join('')
      +'<td class="quote-tax"></td><td class="quote-amount"></td><td><button type="button" class="soft quote-remove" aria-label="Remove item">×</button></td>';
    rows.append(row);
    const product=row.querySelector('[name=product]');
    row.querySelector('[name=productSearch]').addEventListener('input',event=>{
      const value=product.value, query=event.target.value.trim().toLowerCase();
      product.replaceChildren(new Option('Select product',''),...choices.slice(1).filter(([id,label])=>
        String(id)===value || label.toLowerCase().includes(query)).map(([id,label])=>new Option(label,id)));
      product.value=value;
      update();
    });
    product.addEventListener('change',()=>{applyProductPackaging(row);update();});
    row.querySelector('.quote-remove').onclick=()=>{row.remove();if(!rows.children.length)addRow();update();};
    update();
  }
  rows.addEventListener('input',update);
  rows.addEventListener('change',update);
  form.querySelector('#quote-add').onclick=()=>{if(rows.children.length<100)addRow();};
  (existing?.lines??[{}]).forEach(addRow);
}
function reportForm(){
  edit('Submit daily sales report','report.submit',[text('summary','Work summary (required)'),text('pending','Pending tasks')],state.gate?{date:state.gate}:{});
}
const icons={'Overview':'⌂','Leads':'◉','Recalled Leads':'↺','Follow-ups':'◷','Customers':'▣','Estimates':'≡','Orders':'▤','Designing':'◇','Production':'⚙','Payments':'₹','Invoices':'▧','Dispatch':'▱','Masters':'▦','Reports':'▥','Leave':'◫','Notifications':'●','Security':'◎'};
const modules={
  Admin:['Overview','Leads','Recalled Leads','Follow-ups','Customers','Estimates','Orders','Designing','Production','Payments','Invoices','Dispatch','Masters','Reports','Leave','Notifications','Security'],
  Sales:['Overview','Leads','Follow-ups','Customers','Estimates','Orders','Payments','Invoices','Dispatch','Masters','Reports','Leave','Notifications'],
  Accounts:['Overview','Customers','Orders','Payments','Invoices','Dispatch','Masters','Notifications'],
  Designing:['Overview','Designing','Notifications'],
  Production:['Overview','Production','Notifications'],
  Dispatch:['Dispatch','Notifications']
};
const descriptions={Leads:'Manage enquiries, owners and sales activity.', 'Recalled Leads':'Review enquiries recalled after 30 days of inactivity.', 'Follow-ups':'Track scheduled and overdue customer conversations.',Customers:'Customer accounts, contact history and outstanding balances.',Estimates:'Draft and finalize product quotations.',Orders:'Track approvals and the handoff to each department.',Designing:'Track artwork and label handoffs.',Production:'Manage start approvals, holds and completion.',Payments:'Record receipts and review verified allocations.',Invoices:'View finalized invoice snapshots and open balances.',Dispatch:'Track courier details and customer delivery.',Masters:'Manage approved products, packaging and pricing rules.',Reports:'Review daily sales work and outstanding tasks.',Leave:'Manage Sales availability and approved time off.',Notifications:'Review reminders and operational updates.',Security:'Manage CRM membership, exports and audit history.'};
const canRecordPayment = () => admin() || sales();
function recordPayment(account,order) {
  const fields = [
    ...(!account ? [select('customer','Customer',[['','Select customer'],...ids(list('customers'))],'',true)] : []),
    ...(!order ? [select('order','Apply remainder to order',[['','Keep remainder as customer credit'],...orderIds(account?.id)])] : []),
    must('amount','Amount (INR)'),must('mode','Mode'),must('reference','Payment reference'),
    field('date','Payment date','',{type:'date'}),text('remark','Notes')
  ];
  const form = open('Record payment'+(account?' · '+account.name:''),fields,data=>execute('payment.record',{
    ...data,...(account?{customer:account.id}:{}),...(order?{order:order.id}:{})
  }),'<p>Each receipt is recorded separately. Verified payments cover older invoice balances first.</p>');
  if (!account && !order) {
    const chooser = form.elements.namedItem('customer');
    const orders = form.elements.namedItem('order');
    chooser.addEventListener('change',()=>{
      orders.replaceChildren(new Option('Keep remainder as customer credit',''),
        ...orderIds(Number(chooser.value)).map(([id,label])=>new Option(label,id)));
    });
  }
}
function customerPayments(account) {
  document.querySelector('#dialog-title').textContent = account.name+' · Payments';
  const {verified,pending,credit}=account.paymentTotals;
  const rows=list('receipts').filter(row=>row.customer===account.id);
  body.innerHTML = '<p>Verified '+e(money(verified))+' · Pending '+e(money(pending))+' · Available credit '+e(money(credit))+'</p>'
    + table('Receipts',['Receipt no.','Reference','Payment date','Amount','Status'],rows.map(row=>[
      serialCell(row),e(row.reference),e(row.date),money(row.amount),status(row.status)
    ]))+(canRecordPayment()?'<button type="button" id="add-customer-receipt">Record payment</button>':'');
  const add=body.querySelector('#add-customer-receipt');
  if (add) add.onclick=()=>recordPayment(account);
  if (!dialog.open) dialog.showModal();
}
function orderTable(filter=()=>true, showParty=false) {
  return table('Order workflow',['Order no.',showParty?'Party and salesperson':'Customer','Total','Old dues','Paid against order','Status','Production','Actions'],list('orders').filter(filter).map(row=>{
    const before = customer(row.customer)?.dues ?? 0;
    const ownInvoice = list('invoices').find(i=>i.order===row.id);
    return [serialCell(row),showParty?partyCell(row.party):e(customer(row.customer)?.name),money(row.total),money(Math.max(0,before-(ownInvoice?.due??0))),money(row.paid)+(row.production==='Waiting'&&row.status==='Confirmed'?'<br><small>50% target '+e(money(Math.ceil(row.total/2)))+'</small>':''),status(row.status),status(row.production),actions(
      canRecordPayment()&&row.paid<row.total&&['Provisional','Confirmed','Invoiced'].includes(row.status)&&h('Record payment',()=>recordPayment(customer(row.customer),row)),
      canRecordPayment()&&row.paid<row.total&&['Provisional','Confirmed','Invoiced'].includes(row.status)&&h('Apply customer credit',()=>open('Apply customer credit',[],()=>execute('payment.applyCredit',{id:row.id}),'<p>Apply existing verified credit to older invoices first, then to this order.</p>')),
      row.status==='Provisional'&&(admin()||sales())&&h('Confirm order',()=>open('Confirm order',[],()=>execute('order.confirm',{id:row.id}),'<p>If no advance is linked, the CRM applies this customer’s verified credit to older invoices first, then to this order.</p>')),
      row.status==='Confirmed'&&row.production==='Waiting'&&(admin()||sales())&&h(admin()?'Override start':'Approve production',()=>edit('Approve production','production.approve',admin()?[must('reason','Override reason')]:[],{id:row.id})),
      row.production==='Complete'&&row.status==='Confirmed'&&finance()&&h('Issue invoice',()=>edit('Issue invoice','invoice.issue',[],{id:row.id})),
      row.status==='Invoiced'&&finance()&&h('Record dispatch',()=>edit('Record dispatch','dispatch.record',[must('courier','Courier'),must('awb','LR/AWB'),field('date','Dispatch date','',{type:'date'}),...(admin()&&row.paid<row.total?[must('reason','Override reason')]:[])],{id:row.id})),
      row.status==='Dispatched'&&h('Confirm delivery',()=>edit('Confirm delivery','delivery.confirm',[],{id:row.id}))
    )];
  }));
}
function partyCell(party) {
  if (!party) return '—';
  return [party.name,party.reference,party.gstin ? 'GSTIN '+party.gstin : '',party.placeOfSupply,'Salesperson: '+(party.salespersonName || 'Unassigned')].filter(Boolean).map(e).join('<br>');
}
function dispatchView() {
  const restricted = state.me.role==='Dispatch';
  const register = table('Dispatch register',['Dispatch no.','Order reference','Party and salesperson','Courier','LR/AWB','Dispatch date',...(!restricted?['Remarks','Actions']:[])],
    list('dispatches').map(row=>[serialCell(row),e(reference('orders',row.order)),
      partyCell(list('orders').find(order=>order.id===row.order)?.party),e(row.courier),e(row.awb),e(row.date),
      ...(!restricted?[row.remarks.map(entry=>e(entry.remark)).join('<br>'),
        (sales()||admin())?h('Add remark',()=>edit('Add dispatch remark','dispatch.remark',[must('remark','Remark')],{id:row.id})):'' ]:[])]));
  if (state.me.role==='Dispatch') {
    return table('Invoiced orders',['Order reference','Party and salesperson','Dispatch readiness'],list('orders').filter(row=>row.status==='Invoiced')
      .map(row=>[serialCell(row),partyCell(row.party),status(row.ready?'Ready for dispatch':'Awaiting clearance')])) + register;
  }
  return register + (finance()?orderTable(row=>row.status==='Invoiced',true):'');
}
function department(kind){
  const stages=kind==='Designing'?{'Waiting':['Design Complete'],'Design Complete':['Label Mailed'],'Label Mailed':['Label Received']}:{'Approved':['In Progress','Hold'],'In Progress':['Hold','Complete'],'Hold':['In Progress']};
  const key=kind==='Designing'?'design':'production';
  const partyColumns=key==='design'?['Party and salesperson']:['Client name','Salesperson'];
  return table(kind+' queue',[...(key==='design'?['Designing no.']:[]),'Order reference',...partyColumns,'Stage','Items / instructions','Actions'],list('orders').filter(row=>row.status!=='Provisional').map(row=>{
    const items=row.items??list('estimates').find(item=>item.id===row.estimate)?.lines??[];
    return [...(key==='design'?[e(row.designSerial)]:[]),serialCell(row),...(key==='design'?[partyCell(row.party)]:[e(row.clientName ?? row.party?.name),e((row.salespersonName ?? row.party?.salespersonName) || 'Unassigned')]),status(row[key]),items.map(x=>e([x.quantity+' × '+x.productName,x.bottleName,x.boxName,x.description].filter(Boolean).join(' · '))).join('<br>')+(row.holdReason?'<br>'+e(row.holdReason):''),actions(...(stages[row[key]]??[]).map(stage=>h(stage,()=>edit(stage,key==='design'?'design.update':'production.update',stage==='Hold'?[must('reason','Hold reason')]:key==='design'?[text('remark','Remark')]:[],{id:row.id,stage}))))];
  }));
}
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
    case 'Recalled Leads':
    case 'Follow-ups': {
      const recall=page==='Recalled Leads';
      const follow=page==='Follow-ups';
      const rows=recall?list('recalled'):follow?list('leads').filter(x=>x.followup).sort((a,b)=>a.followup.localeCompare(b.followup)):list('leads').filter(row=>!leadStage || row.stage===leadStage);
      const tools=!recall&&!follow?actions((admin()||sales())&&h('Add lead',addLead,''),admin()&&h('Import CSV',importLeads),admin()&&invoke('IndiaMART setup',indiaMartSetup),admin()&&h('Lead stages',()=>open('Manage lead stages',[text('labels','Stages, one per line',list('stages').join('\n')),field('moveTo','Fallback stage for migrated leads')],data=>execute('stage.save',{...data,labels:data.labels.split('\n').filter(Boolean)})))):'';
      const header=['Lead no.','Customer name','Company name','Phone','Product requirement','Stage','Sales owner','Follow-up','Actions'];
      if(follow){
        const today = new Date(Date.now()+19800000).toISOString().slice(0,10);
        const label = row => Date.parse(row.followup)<Date.now()?'Overdue':new Date(Date.parse(row.followup)+19800000).toISOString().slice(0,10)===today?'Today':'Upcoming';
        return ['Overdue','Today','Upcoming'].map(group=>table(group,header,leadRows(rows.filter(row=>label(row)===group)))).join('');
      }
      const callRows=list('callRequests').filter(row=>!leadStage || row.lead.stage===leadStage).map(row=>[serialCell(row),e(row.lead.name),e(date(row.at)),'<a href="tel:'+e(row.lead.phone)+'">Open phone dialer</a>',h('Complete call',()=>activity(row.lead,'Call',row.id))]);
      return table(recall?'Recall queue':'Lead queue',header,leadRows(rows,recall),tools,leadStage?'No leads in this stage.':undefined)+(callRows.length?table('Mobile call requests',['Call no.','Enquiry','Requested','Dial','Log'],callRows):'');
    }
    case 'Customers':return table('Customer accounts',['Customer no.','Account','Salesperson','Phone','GSTIN','Old dues','Payments','Contacts & addresses','Actions'],list('customers').map(row=>[serialCell(row),e(row.name),e(assignedName({salesperson:row.owner})),e(row.phone),e(row.gstin||'—'),money(row.dues),h('View payments',()=>customerPayments(row)),[row.billing,...row.addresses,...row.contacts.filter(x=>x.active).map(x=>x.name+' · '+x.phone)].filter(Boolean).map(e).join('<br>'),actions(canRecordPayment()&&h('Record payment',()=>recordPayment(row)),(admin()||sales())&&h('Estimate',()=>estimateForm({customer:row.id})),(admin()||sales())&&h('Add contact',()=>edit('Add contact','customer.contact',[must('name','Name'),must('phone','Phone')],{id:row.id})),(admin()||sales())&&h('Add address',()=>edit('Add address','customer.address',[simpleSelect('kind','Type',['Billing','Shipping']),must('address','Address'),field('gstin','GSTIN')],{id:row.id})),admin()&&h('Reassign account',()=>edit('Reassign customer account','customer.assign',[select('owner','Sales owner',sellerIds(),row.owner,true)],{id:row.id})),admin()&&row.contacts.some(x=>x.active)&&h('Correct contact',()=>edit('Correct contact','customer.contact',[select('contactId','Existing contact',row.contacts.filter(x=>x.active).map(x=>[x.id,x.name+' · '+x.phone])),must('name','Corrected name'),must('phone','Corrected phone')],{id:row.id})))]),h('New customer',()=>newCustomer(),''));
    case 'Estimates':return table('Saved estimates',['Estimate no.','Customer','Salesperson','Line items','Total','Old dues','Status','Actions'],list('estimates').map(row=>[serialCell(row),e(customer(row.customer)?.name),e(assignedName(row)),row.lines.map(x=>e(x.quantity+' × '+x.productName)).join('<br>'),money(row.total),money(customer(row.customer)?.dues),status(row.status),actions(row.status==='Draft'&&h('Edit',()=>estimateForm({id:row.id,customer:row.customer},row)),row.status==='Final'&&!list('orders').some(o=>o.estimate===row.id)&&h('Open order',()=>edit('Open provisional order','order.open',[],{estimate:row.id})),admin()&&row.status==='Final'&&invoke('Print estimate PDF',()=>api('/api/export',{estimate:row.id},true)))]),admin()||sales()?h('New estimate',()=>chooseDocumentCustomer(),''):'');
    case 'Orders':return orderTable();
    case 'Designing':
    case 'Production':return department(page)+(page==='Production'?table('Stock on hand',['Material','Available','Unit'],list('stock').map(s=>[e(s.name),e(s.available/100),e(s.unit)]),admin()?h('Set stock',()=>edit('Set stock on hand','stock.set',[must('name','Material name'),must('unit','Unit'),must('available','Available amount')])):''):'');
    case 'Payments':return table('Payment receipts',['Receipt no.','Customer','Reference','Amount','Payment date','Status','Allocations','Actions'],list('receipts').map(row=>[serialCell(row),e(customer(row.customer)?.name),e(row.reference),money(row.amount),e(row.date),status(row.status),row.allocations.map(a=>e((a.invoice?'Invoice '+reference('invoices',a.invoice):a.order?'Order '+reference('orders',a.order):'Unapplied credit')+' · '+money(a.amount))).join('<br>'),actions(finance()&&row.status==='Pending'&&row.by!==state.me.id&&h('Verify',()=>edit('Verify receipt','payment.review',[],{id:row.id,approve:true})),finance()&&row.status==='Pending'&&row.by!==state.me.id&&h('Reject',()=>edit('Reject receipt','payment.review',[must('reason','Reason')],{id:row.id,approve:false})),finance()&&row.status==='Verified'&&h('Reverse',()=>edit('Reverse receipt','payment.reverse',[must('reason','Reason')],{id:row.id}))) ]),canRecordPayment()?h('Record payment',()=>recordPayment(),''):'');
    case 'Invoices':return table('Invoices',['Invoice no.','Order reference','Customer','Salesperson','Invoice total','Balance due','Actions'],list('invoices').map(row=>[serialCell(row),e(reference('orders',row.order)),e(customer(row.customer)?.name),e(assignedName(row)),money(row.total),money(row.due),actions(admin()&&invoke('Download invoice PDF',()=>api('/api/export',{invoice:row.id},true)),(admin()||sales()&&list('customers').some(account=>account.id===row.customer))&&h('Repeat estimate',()=>edit('Copy invoice to estimate','estimate.repeat',[],{invoice:row.id})))]),finance()?h('New invoice',()=>chooseDocumentCustomer(true),''):'');
    case 'Dispatch':return dispatchView();
    case 'Masters':return productMaster()+table('Packaging',['Name','Type'],list('packaging').map(row=>[e(row.name),e(row.kind)]),admin()?h('Add packaging',()=>edit('Add packaging','packaging.add',[must('name','Name'),simpleSelect('kind','Packaging type',['Bottle','Box'])])):'')+table('Pricing tiers',['Product','Bottle','Box','From quantity','Minimum','Suggested'],list('prices').map(row=>[e(productLabel(productById(row.product))),e(list('packaging').find(x=>x.id===row.bottle)?.name),e(list('packaging').find(x=>x.id===row.box)?.name),e(row.from),money(row.floor),money(row.suggested??row.weighted)]),finance()?h('Set price tier',priceTierForm):'');
    case 'Reports':return reportRows();
    case 'Leave':return table('Leave requests',['Leave no.','Sales user','Start','End','Reason','Status','Actions'],list('leaves').map(row=>[serialCell(row),e(employee(row.user)),e(row.start),e(row.end),e(row.reason),status(row.status),admin()&&row.status==='Pending'?actions(h('Approve',()=>edit('Approve leave','leave.review',[],{id:row.id,approve:true})),h('Reject',()=>edit('Reject leave','leave.review',[],{id:row.id,approve:false}))):'']),h(admin()?'Mark approved leave':'Request leave',()=>edit('Leave period',admin()?'leave.mark':'leave.request',[...(admin()?[select('user','Sales user',sellerIds(),' ',true)]:[]),must('start','Starts','','date'),must('end','Ends','','date'),must('reason','Reason')]),''));
    case 'Notifications':return table('Inbox',['Update','Time'],list('notifications').map(row=>[e(row.text),e(date(row.at))]));
    case 'Security':return table('User access',['Name','Email','Role','Status','Actions'],list('users').map(row=>[e(row.name),e(row.email),status(row.role),status(row.active?'Active':'Disabled'),row.id!==state.me.id?h(row.active?'Disable':'Enable',()=>edit('Change account status','user.toggle',[],{id:row.id})):'']),actions(h('Invite user',()=>edit('Create user','user.create',[must('name','Name'),must('email','ChatGPT sign-in email','','email'),simpleSelect('role','Role',['Sales','Accounts','Designing','Production','Dispatch','Admin'])]),''),invoke('Export workspace',()=>api('/api/export',{},true))))+table('Audit events',['Event','Actor','Record','Time','Details'],list('audit').map(row=>[e(row.event),e(row.actor?employee(row.actor):'System'),e(row.target),e(date(row.at)),e(row.detail)]));
  }
}
function go(next) {location.hash=encodeURIComponent(next);render();}
function leadNavigation() {
  const items = [[null,'All leads'],...list('stages').map(stage=>[stage,stage])];
  const links = items.map(([stage,label])=>{
    const href = '#Leads'+(stage ? '/'+encodeURIComponent(stage) : '');
    const active = page==='Leads' && leadStage===stage;
    return '<li><a href="'+e(href)+'"'+(active?' aria-current="page"':'')+'>'+e(label)+'</a></li>';
  }).join('');
  return '<details class="lead-menu"'+(page==='Leads'?' open':'')+'><summary><b aria-hidden="true">'+icons.Leads+'</b>Leads</summary><ul>'+links+'</ul></details>';
}
function render(){
  const [module,...segments] = location.hash.slice(1).split('/');
  let requested, stage;
  try {
    requested = decodeURIComponent(module);
    stage = decodeURIComponent(segments.join('/'));
  } catch {
    requested = 'Overview';
  }
  page = modules[state.me.role].includes(requested) ? requested : modules[state.me.role][0];
  leadStage = page==='Leads' && list('stages').includes(stage) ? stage : null;
  buttons=[];
  root.className='';
  if(state.gate){
    root.innerHTML='<section class="panel sign"><h1>Daily sales report required</h1><p>Submit your outstanding report for '+e(state.gate)+' to open the CRM.</p>'+h('Submit report',reportForm,'')+'</section>';
    return;
  }
  const nav=modules[state.me.role].map(name=>name==='Leads'?leadNavigation():h(name,()=>go(name),name===page?'active':'').replace('>'+e(name)+'<','><b aria-hidden="true">'+icons[name]+'</b>'+e(name)+'<')).join('');
  const pageTitle=leadStage ?? page;
  const header=page==='Overview'?'':'<div class="pagehead"><div><h1>'+e(pageTitle)+'</h1><p>'+e(descriptions[page])+'</p></div></div>';
  root.innerHTML='<div class="layout"><aside class="sidebar"><button class="menu" id="toggle" aria-expanded="false">Menu</button><div class="brand"><span class="mark">PR</span><span>P R HERBAL<small>CRM WORKSPACE</small></span></div><nav class="nav" aria-label="CRM modules">'+nav+'</nav><div class="profile"><strong>'+e(state.me.name)+'</strong>'+e(state.me.role)+'</div></aside><main class="main"><div class="top"><span>Workspace / '+e(pageTitle)+'</span>'+invoke('Refresh',refresh)+'</div><div class="content">'+header+panel()+'</div></main></div>';
  const categoryFilter=root.querySelector('#product-category-filter');
  if(categoryFilter) categoryFilter.onchange=()=>{productCategoryFilter=categoryFilter.value;render();};
  root.querySelector('#toggle').onclick=event=>event.target.setAttribute('aria-expanded',String(root.querySelector('.sidebar').classList.toggle('open')));
}
root.onclick=event=>{
  const target=event.target.closest('[data-do]');
  if(target)buttons[Number(target.dataset.do)]?.();
};
window.addEventListener('hashchange',()=>{if(state)render();});
refresh().catch(error=>{
```
