# API and integration specification

Evidence baseline: Sites project version 23, source commit `758aa5c433f96db4cda280418c5432ba6655f1b6`. Paths refer to that revision. Production data and secrets are excluded.

**SOURCE-CONFIRMED.** The legacy HTTP surface is a small set of routes and an action RPC. Do not assume REST resources exist. All protected routes require platform identity and CRM membership. POST requires JSON with same-origin Origin in hosted mode, excluding the IndiaMART hook. General body cap 180,000 bytes, IndiaMART 32,768 bytes. No source-confirmed per-route request-rate limiter. The front end wraps POST input as `{action,data}` for commands. New implementation must supply independent auth and may provide an equivalent adapter while retaining module-level and object-level guards.

| Route | Access | Input / response / side effects |
|---|---|---|
| GET /, /app.js, /app.css | Public shell assets | HTML/JS/CSS, no-store with contextual security headers |
| GET /api/state | Membership | Role-projected JSON with me, notifications and gate; may bind identity and execute due jobs |
| POST /api/command | Membership and per-action role/scope | JSON action/data; returns id, ok, import results, repeat estimate payload or dedup status as defined in code; mutation and audit |
| POST /api/export | Admin | estimate ID for finalized quotation PDF; invoice ID for invoice PDF; empty object for JSON projection; attachment header, audit |
| GET /api/integrations/indiamart | Admin | webhook setup URL (secret when configured), received lead count and latest created time |
| POST /api/integrations/indiamart/{token} | Provider token | JSON CODE=200, RESPONSE object; query ID, name/company and buyer contact, optional enquiry fields; success and duplicate flag |

Errors use `{error:string}`. 401 identity, 403 membership/role/origin, 404 missing record or route, 405 method, 409 write contention, 413 body cap, 415 media type, 422 validation, 503 unavailable, 507 workspace size. See 08 for command-specific input fields, guards, exact errors, results and effects. Listed action IDs are also present in the machine-readable contract. Live IndiaMART activation and delivery remain UNVERIFIED.

**RECOMMENDED.** Per-user and per-integration quotas sized by load testing, redacted integration telemetry, scoped authenticated webhook dedup, persisted payload digests, retry queue and DLQ. Provider secrets belong in a secret store and must not appear in logs or exports.

#### SOURCE-CONFIRMED · `worker/server.js:1–189`

```javascript
async function transact(env, update) {
  requireThat(env.DB,'Workspace database is unavailable',503);
  for (let attempt = 0; attempt < 10; attempt++) {
    const record = await env.DB.prepare('SELECT revision, body FROM workspace WHERE id = 1').first();
    const state = record ? JSON.parse(record.body) : initialState();
    const documentsMigrated = migrateDocumentSerials(state,Date.now());
    const departmentsMigrated = migrateDepartmentSerials(state);
    const result = await update(state);
    if (!result.changed && !documentsMigrated && !departmentsMigrated) return result.value;
    const body = JSON.stringify(state);
    requireThat(new TextEncoder().encode(body).length < 1800000,'Workspace storage limit reached. Contact your administrator.',507);
    const write = record
      ? await env.DB.prepare('UPDATE workspace SET body = ?, revision = revision + 1 WHERE id = 1 AND revision = ?').bind(body,record.revision).run()
      : await env.DB.prepare('INSERT OR IGNORE INTO workspace (id, body) VALUES (1, ?)').bind(body).run();
    if (write.meta.changes === 1) return result.value;
  }
  throw new Rejection('Workspace is busy. Retry your request.',409);
}
const security = {
  'Cache-Control':'no-store',
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'"
};
function reply(value, status = 200, headers = {}) {
  return new Response(JSON.stringify(value),{status,headers:{...security,'Content-Type':'application/json; charset=utf-8',...headers}});
}
function asset(body, type) {
  return new Response(body,{headers:{...security,'Content-Type':type + '; charset=utf-8'}});
}
function identify(request, env) {
  if (env.localIdentity) return env.localIdentity(request);
  const id = request.headers.get('oai-authenticated-user-id');
  const email = request.headers.get('oai-authenticated-user-email')?.toLowerCase();
  requireThat(id && email,'Sign in to open this workspace',401);
  return {id,email};
}
async function payload(request, limit = 180000) {
  requireThat(request.headers.get('Content-Type')?.split(';')[0] === 'application/json','JSON required',415);
  const reader = request.body?.getReader();
  requireThat(reader,'Request body required',400);
  const decoder = new TextDecoder();
  let size = 0;
  let data = '';
  for (;;) {
    const {done,value} = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) { await reader.cancel(); throw new Rejection('Request is too large',413); }
    data += decoder.decode(value,{stream:true});
  }
  try {
    const result = JSON.parse(data + decoder.decode());
    requireThat(result && typeof result === 'object' && !Array.isArray(result),'Object required',400);
    return result;
  } catch { throw new Rejection('Invalid JSON payload',400); }
}
async function runJobs(env, now) {
  return transact(env,state => {
    const sequence = state.sequence;
    jobs(state,now);
    return {changed:sequence !== state.sequence,value:{ok:true}};
  });
}
const indiaMartPath = '/api/integrations/indiamart';
function indiaMartToken(env) {
  const token = env.INDIAMART_WEBHOOK_TOKEN;
  return typeof token === 'string' && /^[a-f0-9]{64}$/.test(token) ? token : null;
}
async function receiveIndiaMart(request, env, token) {
  requireThat(request.method === 'POST','Use POST',405);
  const expected = indiaMartToken(env);
  requireThat(expected && token.length === expected.length,'Route unavailable',404);
  let mismatch = 0;
  for (let i=0;i<expected.length;i++) mismatch |= token.charCodeAt(i) ^ expected.charCodeAt(i);
  requireThat(mismatch === 0,'Route unavailable',404);
  const input = await payload(request,32768);
  return transact(env,state => {
    const result = importIndiaMartLead(state,input,Date.now());
    return {changed:!result.duplicate,value:reply({status:'success',duplicate:result.duplicate})};
  });
}
async function handle(request, env) {
  const url = new URL(request.url);
  const {pathname} = url;
  if (request.method === 'GET') {
    if (pathname === '/') return asset(assets.html,'text/html');
    if (pathname === '/app.js') return asset(assets.js,'text/javascript');
    if (pathname === '/app.css') return asset(assets.css,'text/css');
  }
  if (pathname.startsWith(indiaMartPath + '/')) {
    return receiveIndiaMart(request,env,pathname.slice(indiaMartPath.length+1));
  }
  const now = Date.now();
  const identity = identify(request,env);
  requireThat(request.method === 'GET' || request.method === 'POST','Method unavailable',405);
  if (request.method === 'POST' && !env.localIdentity) requireThat(request.headers.get('Origin') === url.origin,'Invalid request origin',403);
  const needsBody = request.method === 'POST';
  const input = needsBody ? await payload(request) : null;
  return transact(env,state => {
    const sequence = state.sequence;
    const ownerEmail = env.CRM_OWNER_EMAIL?.trim().toLowerCase();
    const isOwner = Boolean(ownerEmail && identity.email === ownerEmail);
    const openingWorkspace = request.method === 'GET' && pathname === '/api/state';
    const legacyBootstrap = ownerEmail && state.audit.find(event => event.event === 'user.create' && event.actor === null);
    const unverifiedBootstrap = legacyBootstrap && state.users.find(row => row.id === legacyBootstrap.target && row.email !== ownerEmail);
    let user = state.users.find(row => row.identity === identity.id && row.email === identity.email);

    if (isOwner && openingWorkspace) {
      user = state.users.find(row => row.email === ownerEmail);
      if (unverifiedBootstrap?.active) {
        unverifiedBootstrap.active = false;
        audit(state,null,'security.bootstrapDisabled',unverifiedBootstrap.id,now);
      }
      if (!user) {
        const created = createUser(state,{id:null,role:'Admin'},{name:env.CRM_ADMIN_NAME || 'P R Herbal Admin',email:identity.email,identity:identity.id,role:'Admin'},now);
        user = state.users.find(row => row.id === created.id);
        audit(state,user,'session.ownerAccessRestored',user.id,now);
      } else if (user.identity !== identity.id || !user.active || user.role !== 'Admin') {
        Object.assign(user,{identity:identity.id,role:'Admin',active:true});
        audit(state,user,'session.ownerAccessRestored',user.id,now);
      }
    } else if (!user && openingWorkspace) {
      user = state.users.find(row => !row.identity && row.email === identity.email && row.active);
      if (user && user.id !== unverifiedBootstrap?.id) {
        user.identity = identity.id;
        audit(state,user,'session.firstAccess',user.id,now);
      }
    }
    requireThat(user?.active && user.id !== unverifiedBootstrap?.id,'This account has no active CRM membership. Sign in with your invited email or contact your CRM administrator.',403);
    jobs(state,now);
    let value;
    if (pathname === '/api/state' && request.method === 'GET') {
      value = reply(view(state,user,now));
    } else if (pathname === indiaMartPath && request.method === 'GET') {
      allow(user,'Admin');
      const token = indiaMartToken(env);
      const leads = state.leads.filter(row => row.source === 'IndiaMART');
      value = reply({webhook:token ? new URL(indiaMartPath + '/' + token,url.origin).href : null,
        received:leads.length,lastReceived:leads.at(-1)?.created ?? null});
    } else if (pathname === '/api/command' && request.method === 'POST') {
      const data = input.data ?? {};
      if (input.action === 'user.create') {
        allow(user,'Admin');
        value = reply(createUser(state,user,{name:data.name,email:data.email,role:data.role},now));
      } else if (input.action === 'user.toggle') {
        toggleUser(state,user,data.id,now);
        value = reply({ok:true});
      } else if (input.action === 'lead.import') {
        allow(user,'Admin');
        requireThat(Array.isArray(data.rows) && data.rows.length > 0 && data.rows.length <= 500,'Supply 1–500 mapped rows');
        const results = data.rows.map(row => command(state,user,'lead.add',{...row,externalId:clean(row.externalId) ? 'csv:'+clean(row.externalId) : '',source:'Import',owner:data.owner},now));
        audit(state,user,'lead.import',null,now, JSON.stringify({rows:results.length,duplicates:results.filter(row => row.duplicate).length}));
        value = reply({results});
      } else {
        value = reply(command(state,user,input.action,data,now));
      }
    } else if (pathname === '/api/export' && request.method === 'POST') {
      allow(user,'Admin');
      if (input.estimate) {
        const estimate = find(state,'estimates',input.estimate);
        requireThat(estimate.status === 'Final','Finalize the estimate first');
        audit(state,user,'export.quotation',estimate.id,now);
        value = new Response(exportEstimate(estimate,find(state,'customers',estimate.customer)),{headers:{...security,'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="estimate-' + estimateNumber(estimate).replaceAll('/','-') + '.pdf"'}});
      } else if (input.invoice) {
        const invoice = find(state,'invoices',input.invoice);
        const filename = 'invoice-' + (invoice.serial ?? invoice.id).toString().replaceAll('/','-') + '.pdf';
        audit(state,user,'export.invoice',invoice.id,now);
        value = new Response(exportInvoice(invoice,find(state,'customers',invoice.customer),invoiceDue(state,invoice)),
          {headers:{...security,'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="'+filename+'"'}});
      } else {
        audit(state,user,'export.workspace',null,now);
        value = reply(view(state,user,now),200,{'Content-Disposition':'attachment; filename="crm-workspace.json"'});
      }
    } else throw new Rejection('Route unavailable',404);
    return {changed:sequence !== state.sequence,value};
  });
}
export default {
  async fetch(request,env) {
    try { return await handle(request,env); }
    catch (error) {
      if (error instanceof Rejection) return reply({error:error.message},error.status);
      console.error('CRM request failure',error?.name,error?.message);
      return reply({error:'Workspace service unavailable'},503);
    }
  },
  async scheduled(event,env) { await runJobs(env,event.scheduledTime); }
};
```
