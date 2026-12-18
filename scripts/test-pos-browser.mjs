// Browser regression using real Next.js UI and a fully intercepted synthetic Supabase API.
// Never run this against a live business. The real RPCs are tested in the SQL CI job.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { readFile } from "node:fs/promises";
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const base = "http://127.0.0.1:3100";
const api = "https://pos-qa.example.test";
const actor = "10000000-0000-4000-8000-000000000001";
const business = "10000000-0000-4000-8000-000000000002";
const branch = "10000000-0000-4000-8000-000000000003";
const product = "10000000-0000-4000-8000-000000000004";
const secondBranch = "10000000-0000-4000-8000-000000000019";
const recentGlobal=[5,4,3,2,1].map((n,i)=>({id:"qa-recent-"+n,number:"QA-RECENT-"+n,total:15,created_at:"2026-12-10T"+(18-i)+":00:00Z",payment_method:"cash",user_id:actor,user_name:"QA admin",user_role:"admin",branch_id:i%2===0?secondBranch:branch}));
let tillOpen=true,rejectCash=false,serverPrice=15;
const dashboardRequests=[];let dashboardCashOpen=false;
const user = { id: actor, aud: "authenticated", role: "authenticated", email: "qa@example.test",
  app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const claims = Buffer.from(JSON.stringify({ sub:actor, aud:"authenticated", role:"authenticated", exp:Math.floor(Date.now()/1000)+3600 })).toString("base64url");
const session = { access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9."+claims+".Zml4dHVyZQ",
  refresh_token: "fixture-only", token_type: "bearer", expires_in:3600, expires_at:Math.floor(Date.now()/1000)+3600, user };
const makePurchase = (id, number) => ({id,number,supplier_id:null,subtotal:10,total:10,status:"completed",notes:null,created_at:"2026-01-01T12:00:00Z"});
const purchases = [makePurchase("10000000-0000-4000-8000-000000000005","QA-CANCEL"),makePurchase("10000000-0000-4000-8000-000000000006","QA-CLOSED")];
const cancellations = [];
let branchPurchaseFixture=false, heldBranch=null, releaseBranchRead=null, onHeldBranchRead=null;
const branchBProduct='10000000-0000-4000-8000-000000000096';
const branchAPurchase=makePurchase('10000000-0000-4000-8000-000000000097','QA-BRANCH-A');
const branchBPurchase=makePurchase('10000000-0000-4000-8000-000000000098','QA-BRANCH-B');
let manualPolicyFixture=false;const manualApprovalAttempts=[];
const purchaseAttempts=[];const purchaseReceipts=new Map();const quickProductAttempts=[];
const quickKg="10000000-0000-4000-8000-000000000093",quickPiece="10000000-0000-4000-8000-000000000094";
const saleAttempts=[];const returnAttempts=[];let returnedQuantity=0;
let quoteReturnFixture=false,failReturnQuote=false,af08Fixture=false;const returnQuoteAttempts=[];
const quoteAttempts=[];
const recoveryJournal=new Map(); let loseSaleResponse=false;
const durableJournal=new Map();let transferHistoryFixture=false;const transferHistoryRequests=[];let loseReturnResponse=false,transferFixture=false,transferStock=100,transferCommits=0,transferAttempts=[],reconciliationFixture=false,cashRecoveryFixture=false,recoveryCash=null;const supervisorRequests=[];
const extraRecovery=Array.from({length:131},(_,i)=>({operation_id:'qa-pending-'+i,user_id:'qa-other-'+i,cashier:'QA cajero '+i,status:i%2?'committed':'pending',created_at:'2026-12-10T12:00:00Z',total:15,payment_method:'cash',sale_number:'QA-REC-'+i,message:null,own:false,args:null}));
const catalogRequests=[];let saleStock=2;let kgFixture=false;const kgProduct="10000000-0000-4000-8000-000000000095";
const extraProducts=Array.from({length:55},(_,i)=>({stock:3,minimum_stock:0,product:{id:"20000000-0000-4000-8000-"+String(i+1).padStart(12,"0"),name:"ZZ extra "+String(i+1).padStart(2,"0"),barcode:String(100000000000+i),sale_price:15,sale_unit:"piece"}}));
const confirmedSaleId="10000000-0000-4000-8000-000000000091";
const confirmedItemId="10000000-0000-4000-8000-000000000092";
const savedLine={id:confirmedItemId,name:"QA product",product_id:product,quantity:1,unit_price:15,unit_cost:5,subtotal:15,sale_unit:"piece"};
const budgetEntries = [160,400,140].map((amount,i) => {
  const day = new Date(new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Mexico_City"}).format(new Date())+"T12:00:00"); day.setDate(day.getDate() + i - 2);
  const date = [day.getFullYear(),String(day.getMonth()+1).padStart(2,"0"),String(day.getDate()).padStart(2,"0")].join("-");
  return {id:"qa-budget-"+i,kind:"Gasto",amount,category:["Transporte","Alimentos","Otros"][i],occurred_at:date+"T12:00:00Z",date_only:date,concept:"QA gasto",method:"Efectivo",card_id:null,goal_id:null};
});
budgetEntries.push({...budgetEntries[2],id:"qa-income",kind:"Ingreso",amount:500,category:"",concept:"QA ingreso"});
const browser = await chromium.launch({headless:true});
try {
  const guest = await browser.newContext();
  for (const route of ["/compras","/ventas","/caja"]) {
    const page = await guest.newPage();
    await page.goto(base+route);
    await page.waitForURL("**/login",{timeout:30000});
    await page.getByRole("button",{name:"Iniciar sesión",exact:true}).waitFor();
    await page.close();
  }
  await guest.close();
  const context = await browser.newContext();
  await context.addInitScript(({session}) => {
    localStorage.setItem("sb-pos-qa-auth-token",JSON.stringify(session));
  },{session});
  let fixtureTier = "basic-v1";
  let fixtureRole = "admin";
  let fixturePlatformAdmin = false;
  let profileName = "QA admin", otherSessionsClosed = false, passwordUpdated = false;
  const accountSession = {id:"qa-session",started_at:"2026-12-16T12:00:00Z",last_activity:"2026-12-16T12:00:00Z",browser:"Chrome/130 Windows",current_session:true};
  let incidentRow={operation_id:"10000000-0000-4000-8000-000000000084",cashier:"QA cajero original",amount:123.45,method:"transfer",created_at:"2026-12-10T12:00:00Z",incident_status:"open",revision:0,responsible_id:null,responsible:null,cash_session_id:"10000000-0000-4000-8000-000000000085",cash_status:"closed",closed_at:"2026-12-10T15:00:00Z",journal_status:"pending",is_point:false,allowed_resolutions:["unpaid","refunded"]};
  const incidentEvents=[];
  let manualFixture=false; let cashEntries=0; let reportsDashboardFixture=false;
  let pointFixture=null, linkFixture=false;
  const financialRows=[];let loseFinancialConfirm=true,loseFinancialPrepare=false;let financialCommits=0;const manualReceipts=new Map();const manualAttempts=[];
  const manualCashId="10000000-0000-4000-8000-000000000077";
  const productWrites = [];const af07Policies=new Map();const af07PolicyWrites=[];let af05Fixture=false;const af05Promos=[];
  const inventoryRows=[{id:product,name:"QA replenishment",barcode:"QA-R",stock:3,minimum_stock:5,sale_price:15,cost_price:5,sale_unit:"piece"},{id:"10000000-0000-4000-8000-000000000078",name:"QA exhausted",barcode:"QA-E",stock:0,minimum_stock:0,sale_price:10,cost_price:5,sale_unit:"piece"},{id:"10000000-0000-4000-8000-000000000079",name:"QA sufficient",barcode:"QA-S",stock:10,minimum_stock:2,sale_price:20,cost_price:5,sale_unit:"piece"}];
  // AF-06: shared mock database, not browser storage.
  const draftBooks=new Map(),draftRetired=new Set();
  const emptyDraftBook=()=>({version:1,active:null,waiting:[]});
  const scopeFor=br=>[business,actor,br].join(":");
  const serverDraft=scope=>draftBooks.get(scope)??{book:emptyDraftBook(),revision:0,updated_at:null};
  const sameDraftBook=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const entries=b=>[...(b.active?[b.active]:[]),...b.waiting];
  const retireDraft=q=>{
    const scope=scopeFor(q.p_branch_id),r=serverDraft(scope),id=q.p_client_operation_id;
    if(r.book.active?.id===id){draftRetired.add(id);draftBooks.set(scope,{...r,book:{...r.book,active:null},revision:r.revision+1});}
  };
  const draftSync=async page=>{await page.locator('main[data-draft-sync="idle"]').waitFor();assert.equal(await page.getByText("Sincronizando borradores con el servidor…",{exact:true}).count(),0,"Routine draft sync must remain silent");assert.equal(await page.getByText(/(?:Verificando|Validando) existencias del borrador/i).count(),0,"Routine inventory verification must remain silent");};
  await context.route(api+"/**", async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    const headers = {"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"GET,POST,PATCH,PUT,DELETE,OPTIONS","content-type":"application/json"};
    const send = (data,status=200) => route.fulfill({status,headers,body:JSON.stringify(data)});
    if(req.method()==="OPTIONS") return route.fulfill({status:204,headers});
    if(path==="/auth/v1/user"){if(req.method()==="PUT"){const q=req.postDataJSON();assert.equal(q.current_password,"QA-current-password");assert.equal(q.password,"QA-new-password");assert.equal(q.email,undefined);passwordUpdated=true;}return send(user);}
    if(path==="/auth/v1/logout"){assert.equal(url.searchParams.get("scope"),"others");otherSessionsClosed=true;return route.fulfill({status:204,headers});}
    if(path==="/rest/v1/rpc/record_my_account_access")return send(null);
    if(path==="/rest/v1/rpc/get_sale_draft_book"){const q=req.postDataJSON();assert.equal(q.p_scope,scopeFor(q.p_branch));return send(serverDraft(q.p_scope));}
    if(path==="/rest/v1/rpc/save_sale_draft_book"){
      const q=req.postDataJSON();assert.equal(q.p_scope,scopeFor(q.p_branch));const r=serverDraft(q.p_scope);let book=q.p_book;
      if(q.p_import){book=structuredClone(r.book);for(const d of entries(q.p_book)){if(draftRetired.has(d.id)||entries(book).some(x=>x.id===d.id))continue;if(!book.active&&d.id===q.p_book.active?.id)book.active=d;else book.waiting.push(d);}}
      else if(q.p_revision!==r.revision&&!sameDraftBook(book,r.book))return send({code:"40001",message:"Los borradores cambiaron en otro dispositivo."},409);
      if(entries(book).some(d=>draftRetired.has(d.id)))return send({code:"40001",message:"Borrador retirado."},409);
      if(sameDraftBook(book,r.book))return send(r);
      for(const d of entries(r.book))if(!entries(book).some(x=>x.id===d.id))draftRetired.add(d.id);
      const next={book,revision:r.revision+1,updated_at:new Date().toISOString()};draftBooks.set(q.p_scope,next);return send(next);
    }
    if(path==="/rest/v1/rpc/get_my_account_sessions")return send([accountSession,...(otherSessionsClosed?[]:[{...accountSession,id:"qa-other-session",browser:"Firefox/130 Linux",current_session:false}])]);
    if(path==="/rest/v1/rpc/get_my_account_access_history")return send([accountSession]);
    const offset = Number(url.searchParams.get("offset") || req.headers()["range"]?.split("-")[0] || 0);
    const list = rows => send(offset>0?[]:rows);
    if(path==="/rest/v1/rpc/list_financial_incidents"){const q=req.postDataJSON();assert.equal(q.p_branch,branch);const rows=q.p_status==="all"||(q.p_status==="resolved")===(incidentRow.incident_status==="resolved")?[incidentRow]:[];return send({rows,total:rows.length,amount:rows.length?incidentRow.amount:0,responsibles:[{id:actor,name:"QA admin"}]});}
    if(path==="/rest/v1/rpc/get_financial_incident_events")return send([...incidentEvents].reverse());
    if(path==="/rest/v1/rpc/update_financial_incident"){const q=req.postDataJSON();assert.equal(q.p_branch,branch);assert.equal(q.p_operation,incidentRow.operation_id);assert.equal(q.p_revision,incidentRow.revision);assert.ok(q.p_reason.length>=10&&q.p_evidence.length>=10);assert.ok(["assign","refunded"].includes(q.p_action));if(q.p_action==="assign")assert.equal(q.p_responsible,actor);const resolved=q.p_action==="refunded";incidentRow={...incidentRow,revision:incidentRow.revision+1,incident_status:resolved?"resolved":"review",responsible_id:actor,responsible:"QA admin",resolution:resolved?"refunded":null,resolved_at:resolved?"2026-12-14T12:00:00Z":null,allowed_resolutions:resolved?[]:["unpaid","refunded"]};incidentEvents.push({revision:incidentRow.revision,actor,actor_name:"QA admin",responsible_id:actor,action:q.p_action,reason:q.p_reason,evidence:q.p_evidence,created_at:"2026-12-14T12:00:00Z"});return send({revision:incidentRow.revision,status:incidentRow.incident_status});}
    if(path==="/rest/v1/rpc/get_manual_payment_policy") return send(manualPolicyFixture?{require_reference:true,approval_threshold:10}:{require_reference:false,approval_threshold:null});
    if(path==="/rest/v1/rpc/request_manual_payment_approval"){manualApprovalAttempts.push(req.postDataJSON().p_args);return send({status:manualPolicyFixture?"pending":"not_required"});}
    if(path==="/rest/v1/rpc/list_manual_payment_approvals") return send([]);
    if(path==="/rest/v1/rpc/checkout_point_terminal") return send(pointFixture);
    if(path==="/rest/v1/rpc/checkout_link_connection") return send({enabled:linkFixture});
    if(path==="/rest/v1/rpc/list_checkout_creation_recovery") return send([]);
    if(path==="/rest/v1/profiles"){if(req.method()==="PATCH"){assert.equal(url.searchParams.get("id"),"eq."+actor);const q=req.postDataJSON();assert.deepEqual(Object.keys(q),["full_name"]);profileName=q.full_name;return send({id:actor,full_name:profileName});}return send({id:actor,full_name:profileName,role:fixtureRole,active:true,business_id:business});}
    if(path==="/rest/v1/businesses") return send({id:business,name:"QA business",slug:"qa",active:true});
    if(path==="/rest/v1/rpc/is_platform_admin") return send(fixturePlatformAdmin);
    if(path==="/rest/v1/rpc/has_operational_subscription") return send(true);
    if(path==="/rest/v1/rpc/get_my_subscription") return send([{plan_slug:fixtureTier,plan_name:fixtureTier,max_users:fixtureTier==="business-v1"?10:fixtureTier==="pro-v1"?3:1,max_products:100,max_branches:fixtureTier==="business-v1"?3:1,status:"active",current_users:1,current_products:1,current_branches:1}]);
    if(af05Fixture&&path==="/rest/v1/rpc/get_inventory_movements")return send([]);
    if(path==="/rest/v1/rpc/get_my_branches_history") return list([{id:branch,name:"QA branch",code:null,is_main:true,active:true},...(transferFixture?[{id:secondBranch,name:"QA second branch",code:"QA2",is_main:false,active:true}]:[])]);
    if(path==="/rest/v1/rpc/get_pos_sales_page") {
      const q=req.postDataJSON();
      assert.equal(q.p_limit,50);
      const rows=Array.from({length:51},(_,i)=>({id:"qa-sale-"+i,number:"QA-V-"+(i+1),total:15,subtotal:15,discount:0,paid_amount:15,change_due:0,payment_method:"cash",created_at:"2026-12-10T12:00:00Z",user_id:actor,user_name:"QA admin",user_role:"admin"}));
      if(q.p_before_id){assert.equal(q.p_before_id,"qa-sale-49");return send({rows:rows.slice(50),has_more:false});}
      return send({rows:rows.slice(0,50),has_more:true});
    }
    if(path==="/rest/v1/rpc/get_pos_dashboard") { const q=req.postDataJSON();dashboardRequests.push(q);return send({day:"2026-12-10",timezone:"America/Mexico_City",sales_count:1205,income:18075,gross_sales:18100,discounts:25,sales_after_discounts:18075,refunds:75,return_count:2,net_sales:18000,sales_cost:6025,returned_cost:25,net_cost:6000,average_ticket:15,gross_profit:12000,sales_reconciliation_difference:0,recent_sales:q.p_all?recentGlobal:recentGlobal.filter(s=>s.branch_id===branch),inventory_count:1205,low_stock_count:0,low_stock:[],branch_alerts:[{id:branch,name:"QA branch",cantidad:0},...(q.p_all?[{id:secondBranch,name:"QA second branch",cantidad:0}]:[])],cash:dashboardCashOpen?{id:"qa-dashboard-cash",status:"open",opening_amount:100,opened_at:"2026-12-10T12:00:00Z"}:null,cash_sales_count:0,cash_expected:dashboardCashOpen?100:0,branch_cash:[{branch_id:branch,name:"QA branch",session:dashboardCashOpen?{id:"qa-dashboard-cash",status:"open",opening_amount:100,opened_at:"2026-12-10T12:00:00Z"}:null},...(q.p_all?[{branch_id:secondBranch,name:"QA second branch",session:{id:"qa-other-cash",status:"open",opening_amount:100,opened_at:"2026-12-10T12:00:00Z"}}]:[])]}); }
    if(path==="/rest/v1/rpc/get_my_branches") return send([{id:branch,name:"QA branch",code:null,is_main:true,active:true},...(transferFixture?[{id:secondBranch,name:"QA second branch",code:"QA2",is_main:false,active:true}]:[])]);
    if(path==="/rest/v1/rpc/my_trial_end" || path==="/rest/v1/rpc/claim_trial_welcome") return send(null);
    if(path==="/rest/v1/crm_acceso_negocios") return send({habilitado:true});
    if(path==="/rest/v1/crm_contactos" && req.method()==="HEAD") return route.fulfill({status:200,headers:{...headers,"content-range":"0-0/1"},body:""});
    if(path==="/rest/v1/rpc/crm_indicadores_negocio") return send({counts:{},amounts:{},agenda:{counts:{},rows:[]}});
    if(path==="/rest/v1/rpc/crm_buscar_contactos_negocio") { const q=req.postDataJSON().p_query; const row={id:"qa-contact",nombre:"Contacto de prueba",apellido:null,empresa:null,direccion:null,notas:null,updated_at:"2026-01-01T12:00:00Z",crm_contacto_medios:[{tipo:"telefono",valor:"5550102030"}]}; return send(q && !row.nombre.toLowerCase().includes(q.toLowerCase())?{total:0,rows:[]}:{total:1,rows:[row]}); }
    if(path==="/rest/v1/rpc/personal_budget_overview") return send({cards:[],entries:budgetEntries,goals:[],general:0,cash_available:-200,reserved:0,unresolved:0,today:budgetEntries[2].date_only});
    if(path==="/rest/v1/rpc/personal_budget_history") return send([]);
    if(path==="/rest/v1/purchases"){
      if(branchPurchaseFixture){
        const id=url.searchParams.get("branch_id")?.slice(3);
        if(offset===0&&heldBranch===id){
          heldBranch=null;
          await new Promise(resolve=>{releaseBranchRead=resolve;onHeldBranchRead?.();});
        }
        return list([id===secondBranch?branchBPurchase:branchAPurchase]).catch(()=>{}); // aborted request is expected
      }
      return list(purchases);
    }
    if (manualFixture && ["/rest/v1/rpc/create_product","/rest/v1/rpc/update_product"].includes(path)) {
      const a = req.postDataJSON();
      productWrites.push(a);
      const old = inventoryRows.find(row => row.id === a.p_product_id);
      assert.equal(a.p_branch_id,branch);
      const row = {
        id: a.p_product_id ?? quickKg, name: a.p_name, barcode: a.p_barcode, sale_unit: a.p_sale_unit,
        stock: old?.stock ?? a.p_initial_stock, minimum_stock: a.p_minimum_stock,
        cost_price: a.p_cost_price, sale_price: a.p_sale_price,
      };
      if (old) Object.assign(old,row);
      else inventoryRows.push(row);
      return send(row);
    }
    if(path==="/rest/v1/rpc/create_product"){
      const a=req.postDataJSON();quickProductAttempts.push(a);
      assert.ok(["piece","kg"].includes(a.p_sale_unit));
      assert.equal(a.p_initial_stock,0);assert.equal(a.p_minimum_stock,0);
      return send({product_id:a.p_sale_unit==="kg"?quickKg:quickPiece,branch_id:a.p_branch_id,name:a.p_name,barcode:a.p_barcode,cost_price:a.p_cost_price,sale_price:a.p_sale_price,sale_unit:a.p_sale_unit,stock:0,minimum_stock:0});
    }
    if(af05Fixture&&path==="/rest/v1/products"){assert.equal(url.searchParams.get("sale_unit"),"in.(piece,kg)");return list([{id:product,name:"QA piece",sale_price:15,cost_price:5,sale_unit:"piece"},{id:kgProduct,name:"QA weight",sale_price:100,cost_price:20,sale_unit:"kg"}]);}
    if(af05Fixture&&path==="/rest/v1/pos_promotions"){if(req.method()==="POST"){const q=req.postDataJSON();const row={...q,id:"qa-promo-"+af05Promos.length};af05Promos.push(row);return send({id:row.id});}return list(af05Promos);}
    if(path==="/rest/v1/branch_inventory") {
      if(branchPurchaseFixture&&url.searchParams.get("branch_id")==="eq."+secondBranch)
        return list([{stock:7,product:{id:branchBProduct,name:"QA product B",barcode:null,sale_price:20,sale_unit:"piece"}}]);
      const row={stock:transferFixture?transferStock:saleStock,minimum_stock:0,product:{id:product,name:"QA product",barcode:null,sale_price:15,sale_unit:"piece"}};
      if(url.searchParams.get("select")?.includes("minimum_stock") && url.searchParams.get("select")?.includes("sale_unit")){
        const ids=url.searchParams.get("product_id");
        const filter=url.searchParams.get("product.or");
        const exact=url.searchParams.get("product.barcode");
        const limit=Number(url.searchParams.get("limit") || 0);
        catalogRequests.push({ids,filter,exact,offset,limit,branch:url.searchParams.get("branch_id")});
        let rows=[row,...extraProducts,...(kgFixture?[{stock:2,minimum_stock:0,product:{id:kgProduct,name:"QA granel",barcode:null,sale_price:15,sale_unit:"kg"}}]:[])];
        if(ids)rows=rows.filter(r=>ids.includes(r.product.id));
        if(exact)rows=rows.filter(r=>"eq."+r.product.barcode===exact);
        if(filter){
          const pattern=filter.match(/name\.ilike\."%([^"]*)%"/)?.[1]?.toLowerCase() ?? "";
          rows=rows.filter(r=>r.product.name.toLowerCase().includes(pattern)||r.product.barcode?.includes(pattern));
        }
        return send(limit?rows.slice(offset,offset+limit):rows.slice(offset));
      }
      return list([row]);
    }
    if(path==="/rest/v1/business_payment_settings") return send({bank_name:null,account_holder:null,clabe:null,account_number:null,transfer_enabled:false});
    if(path==="/rest/v1/rpc/quote_pos_sale"){
      const q=req.postDataJSON();quoteAttempts.push(q);
      const lines=q.p_items.map(i=>({product_id:i.product_id,quantity:i.quantity,unit_price:serverPrice,base_price:serverPrice,subtotal:serverPrice*i.quantity}));
      const total=lines.reduce((sum,i)=>sum+i.subtotal,0);
      return send({subtotal:total,total,discount:0,promotions:[],lines});
    }
    if(path==="/rest/v1/rpc/list_recoverable_web_sales") {
      return send([...recoveryJournal.values()].filter(r=>!r.ack).map(r=>({operation_id:r.args.p_client_operation_id,user_id:actor,cashier:"QA admin",status:r.status,created_at:"2026-12-10T12:00:00Z",total:r.args.p_expected_total,payment_method:r.args.p_payment_method,sale_number:r.response?.number??null,message:null,own:true,args:r.args})));
    }
    if(path==="/rest/v1/rpc/list_recoverable_web_sales_page"){
      const q=req.postDataJSON();
      const all=[...recoveryJournal.values()].filter(r=>!r.ack).map(r=>({operation_id:r.args.p_client_operation_id,user_id:actor,cashier:"QA admin",status:r.status,created_at:"2026-12-10T12:00:00Z",total:r.args.p_expected_total,payment_method:r.args.p_payment_method,sale_number:r.response?.number??null,message:null,own:true,args:null})).concat(reconciliationFixture?extraRecovery.filter(r=>!r.ack):[]);
      const filtered=all.filter(r=>(!q.p_status||r.status===q.p_status)&&(!q.p_search||r.sale_number?.toLowerCase().includes(q.p_search.toLowerCase())||r.operation_id.includes(q.p_search))&&(!q.p_cashier||r.cashier?.toLowerCase().includes(q.p_cashier.toLowerCase()))&&(!q.p_from||r.created_at>=q.p_from)&&(!q.p_to||r.created_at<q.p_to));
      return send({rows:filtered.slice(q.p_offset,q.p_offset+q.p_limit),total:filtered.length,pending_total:all.length});
    }
    if(path==="/rest/v1/rpc/resolve_web_sale_as_supervisor"){
      const q=req.postDataJSON(),r=extraRecovery.find(r=>r.operation_id===q.p_operation_id);
      assert.ok(r&&!r.own);assert.ok(q.p_reason.length>=10&&q.p_payment_evidence.length>=10);
      supervisorRequests.push(q);r.ack=true;return send({status:q.p_action==="reject_unpaid"?"rejected":"committed",acknowledged:true});
    }
    if(path==="/rest/v1/rpc/get_pending_pos_operation"){
      const q=req.postDataJSON();
      const scope=q.p_kind==="purchase"||q.p_kind==="supplier_return"?"purchase":q.p_kind==="sale_return"?"sale_return:"+q.p_subject:q.p_kind==="result_entry"?"result_entry:"+q.p_branch_id:"transfer:"+q.p_branch_id;
      return send([...durableJournal.values()].find(r=>r.scope===scope&&!r.acknowledged_at)??null);
    }
    if(path==="/rest/v1/rpc/prepare_pos_operation"){
      const q=req.postDataJSON();
      const scope=q.p_kind==="purchase"||q.p_kind==="supplier_return"?"purchase":q.p_kind==="sale_return"?"sale_return:"+q.p_subject:q.p_kind==="result_entry"?"result_entry:"+q.p_branch_id:"transfer:"+q.p_branch_id;
      const existing=durableJournal.get(q.p_operation_id);
      if(existing){assert.deepEqual(existing.args,q.p_args);return send(existing);}
      assert.ok(![...durableJournal.values()].some(r=>r.scope===scope&&!r.acknowledged_at));
      const r={scope,kind:q.p_kind,branch_id:q.p_branch_id,operation_id:q.p_operation_id,args:q.p_args,status:"pending",response:null,message:null,acknowledged_at:null};
      durableJournal.set(r.operation_id,r);
      if(r.kind==="result_entry"&&loseFinancialPrepare){loseFinancialPrepare=false;return route.abort("failed");}
      return send(r);
    }
    if(path==="/rest/v1/rpc/confirm_pos_operation"){
      const q=req.postDataJSON(),r=durableJournal.get(q.p_operation_id);assert.ok(r);assert.equal(r.branch_id,q.p_branch_id);
      const a=r.args;
      if(r.kind==="purchase")purchaseAttempts.push(a);
      if(r.kind==="transfer")transferAttempts.push(a);
      if(r.status==="pending"){
        r.status="committed";
        if(r.kind==="sale_return"){assert.equal(a.p_expected_quote.total,15);assert.deepEqual(a.p_expected_quote.lines,a.p_items.map(i=>({...i,subtotal:15})));returnAttempts.push(a);returnedQuantity=1;r.response={total:15};if(loseReturnResponse){loseReturnResponse=false;return route.abort("failed");}}
        else if(r.kind==="result_entry"){
          assert.equal(a.p_id,r.operation_id);assert.equal(a.p_branch,r.branch_id);
          financialCommits++;
          r.response={id:r.operation_id,entry_date:a.p_date,category:a.p_category,amount:a.p_amount,concept:a.p_concept,reference:a.p_reference,cash_movement_id:a.p_cash,created_at:new Date().toISOString(),voided_at:null,void_reason:null};
          financialRows.push(r.response);
          if(loseFinancialConfirm){loseFinancialConfirm=false;return route.abort("failed");}
        }else if(r.kind==="purchase"){
          r.response={status:"committed",id:"10000000-0000-4000-8000-000000000099",number:a.p_number,client_operation_id:a.p_client_operation_id};
          purchaseReceipts.set(a.p_client_operation_id,{args:a,receipt:r.response});purchases.push(makePurchase(r.response.id,r.response.number));
          return send({message:"Simulated lost response",code:"XX000"},503);
        }else if(r.kind==="transfer"){transferCommits++;transferStock-=a.p_items.reduce((sum,i)=>sum+i.quantity,0);r.response={id:r.operation_id};return route.abort("failed");}
      }
      return send(r);
    }
    if(path==="/rest/v1/rpc/ack_pos_operation"){const r=durableJournal.get(req.postDataJSON().p_operation_id);assert.ok(r&&r.status!=="pending");r.acknowledged_at=new Date().toISOString();return send(true);}
    if(path==="/rest/v1/rpc/list_inventory_transfer_history"){
      const q=req.postDataJSON();transferHistoryRequests.push(q);
      const rows=transferHistoryFixture?Array.from({length:61},(_,i)=>({id:"10000000-0000-4000-8000-"+String(i+200).padStart(12,"0"),source_branch_id:branch,destination_branch_id:secondBranch,status:i===60?"cancelled":"received",note:null,sent_at:i===60?"2025-01-01T06:00:00Z":"2026-12-10T06:00:00Z",received_at:null,source_branch:{name:"QA branch"},destination_branch:{name:"QA second branch"},items:[{product_id:product,product_name:i===60?"QA historical product":"QA product",sale_unit:"piece",quantity:1}]})):[];
      const filtered=rows.filter(r=>(!q.p_folio||r.id.includes(q.p_folio))&&(!q.p_product||r.items.some(i=>i.product_name.toLowerCase().includes(q.p_product.toLowerCase())))&&(!q.p_status||r.status===q.p_status)&&(!q.p_counterparty||r.destination_branch_id===q.p_counterparty)&&(!q.p_from||r.sent_at.slice(0,10)>=q.p_from)&&(!q.p_to||r.sent_at.slice(0,10)<=q.p_to));
      return send({rows:filtered.slice(q.p_offset,q.p_offset+q.p_limit),total:filtered.length,branches:transferHistoryFixture?[{id:secondBranch,name:"QA second branch"}]:[]});
    }
    if(transferFixture&&path==="/rest/v1/inventory_transfers")return list([]);
    if(path==="/rest/v1/rpc/prepare_recoverable_web_sale"){
      const q=req.postDataJSON().p_args;
      if(!recoveryJournal.has(q.p_client_operation_id)){retireDraft(q);recoveryJournal.set(q.p_client_operation_id,{args:q,status:"pending"});}
      return send({args:q,status:recoveryJournal.get(q.p_client_operation_id).status});
    }
    if(path==="/rest/v1/rpc/confirm_recoverable_web_sale"){
      const r=recoveryJournal.get(req.postDataJSON().p_operation_id);
      if(!r)throw Error("missing durable operation");
      if(rejectCash&&r.args.p_payment_method==="cash"){
        r.status="rejected";
        return send({status:r.status,message:"QA caja cerrada"});
      }
      if(r.status==="pending"){
        const q=r.args;saleAttempts.push(q);saleStock--;
        r.response={sale_id:confirmedSaleId,number:"QA-CHECKOUT",created_at:"2026-12-10T12:00:00Z",total:15,subtotal:15,discount:0,paid_amount:q.p_paid_amount,change_due:5,payment_method:q.p_payment_method,promotions:[],lines:[{product_id:product,quantity:1}]};
        r.status="committed";
        if(loseSaleResponse){loseSaleResponse=false;return route.abort("failed");}
      }
      return send({status:r.status,response:r.response});
    }
    if(path==="/rest/v1/rpc/acknowledge_recoverable_web_sale"){
      recoveryJournal.get(req.postDataJSON().p_operation_id).ack=true;
      return send(true);
    }
    if(path==="/rest/v1/sale_items")return list([{...savedLine,sale_id:confirmedSaleId}]);
    if(path==="/rest/v1/rpc/get_pos_till_history"){
      const q=req.postDataJSON();
      const time="2026-12-10T12:00:00Z";
      if(!q.p_cash_session_id)return send({total:1,closed:1,current:null,rows:[{id:manualCashId,status:"closed",opened_at:time,closed_at:time,opening_amount:500,closing_amount:500,difference:-123456.78,tickets:3,income:80}]});
      assert.equal(q.p_cash_session_id,manualCashId);
      const rows=["cash","card","mixed"].map((payment_method,i)=>({id:confirmedSaleId,number:"TILL-"+i,payment_method,payment_parts:i===2?{cash:12,card:18}:null,created_at:time,total:[40,10,30][i],paid_amount:[50,10,30][i],change_due:i===0?10:0}));
      return send({rows:rows.map((r,i)=>({...r,id:"qa-till-"+i})),summary:{count:3,cash_total:52,card_total:28,transfer_total:0,payment_link_total:0,received:62,change:10,cash_net:52,entries:50,expenses:102,expected:500,income:80,refunds:15,net_income:65,cost:31.25,returned_cost:5,net_cost:26.25,profit_before_returns:48.75,gross_profit:38.75}});
    }
    if(path==="/rest/v1/rpc/get_cash_movements"&&!cashRecoveryFixture&&!manualFixture)return list([]);
    if(path==="/rest/v1/rpc/get_pos_sale_items"){
      const q=req.postDataJSON();return list([{...savedLine,sale_id:q.p_sale_id}]);
    }
    if(path==="/rest/v1/rpc/quote_purchase_operation"){
      const q=req.postDataJSON();
      const lines=q.p_items.map(i=>({id:i.product_id??i.purchase_item_id,subtotal:Math.round((i.quantity*Math.round((i.unit_cost??5)*100))+1e-8)/100}));
      return send({lines,total:Math.round(lines.reduce((s,l)=>s+l.subtotal,0)*100)/100});
    }
    if(af08Fixture&&["/rest/v1/rpc/quote_sale_return","/rest/v1/rpc/quote_sale_return_allocated"].includes(path)){
      const q=req.postDataJSON(),custom=path.endsWith("_allocated");const lines=q.p_items.map(i=>({...i,subtotal:150*i.quantity}));const total=lines.reduce((n,i)=>n+i.subtotal,0);
      return send({sale_id:q.p_sale_id,payment_method:"mixed",lines,total,refund_parts:custom?q.p_refund_parts:{cash:100,card:50},...(custom?{allocation_mode:"custom"}:{})});
    }
    if(path==="/rest/v1/rpc/quote_sale_return"){
      const q=req.postDataJSON();returnQuoteAttempts.push(q);
      if(failReturnQuote){failReturnQuote=false;return send({message:"QA cotización no disponible",code:"XX000"},503);}
      const lines=q.p_items.map(i=>({...i,subtotal:quoteReturnFixture?Math.round(1005*i.quantity)/100:15*i.quantity}));
      return send({sale_id:q.p_sale_id,payment_method:"cash",lines,total:Math.round(lines.reduce((a,l)=>a+l.subtotal,0)*100)/100,refund_parts:null});
    }
    if(path==="/rest/v1/rpc/get_sale_return_details"){
      if(af08Fixture){const q=req.postDataJSON();return send({sale_id:q.p_sale_id,sale_number:"QA-V-50",branch_id:branch,branch_active:true,payment_method:"mixed",payment_parts:{cash:100,card:200},refunded_parts:{},custom_refund_allowed:true,sale_total:300,total_refunded:0,remaining_refundable_amount:300,can_create_return:true,items:[{sale_item_id:confirmedItemId,product_id:product,product_name:"QA product",sale_unit:"piece",sold_quantity:2,returned_quantity:0,available_quantity:2,unit_price:150,original_amount:300,returned_amount:0,available_amount:300,returnable:true}]});}
      if(quoteReturnFixture){
        const q=req.postDataJSON();
        const items=[confirmedItemId,kgProduct].map((id,i)=>({sale_item_id:id,product_id:i?kgProduct:product,product_name:"QA granel "+(i+1),sale_unit:"kg",sold_quantity:1,returned_quantity:0,available_quantity:1,unit_price:10.05,original_amount:10.05,returned_amount:0,available_amount:10.05,returnable:true}));
        return send({sale_id:q.p_sale_id,sale_number:"QA-V-50",branch_id:branch,branch_active:true,payment_method:"cash",sale_total:20.10,total_refunded:0,remaining_refundable_amount:20.10,can_create_return:true,items});
      }
      const q=req.postDataJSON();return send({sale_id:q.p_sale_id,sale_number:"QA-V-50",branch_id:branch,branch_active:true,payment_method:"cash",sale_total:15,total_refunded:returnedQuantity*15,remaining_refundable_amount:(1-returnedQuantity)*15,can_create_return:returnedQuantity===0,items:[{sale_item_id:confirmedItemId,product_id:product,product_name:"QA product",sale_unit:"piece",sold_quantity:1,returned_quantity:returnedQuantity,available_quantity:1-returnedQuantity,unit_price:15,original_amount:15,returned_amount:returnedQuantity*15,available_amount:(1-returnedQuantity)*15,returnable:returnedQuantity===0}]});
    }
    if(path==="/rest/v1/rpc/create_sale_return"){
      const q=req.postDataJSON();returnAttempts.push(q);returnedQuantity=1;return send({total:15});
    }
    if(path==="/rest/v1/rpc/get_branch_product_costs"){const q=req.postDataJSON();return list(q.p_branch===secondBranch?[{id:branchBProduct,cost_price:8}]:[{id:product,cost_price:5}]);}
    if(path==="/rest/v1/rpc/get_branch_product_policy"){const q=req.postDataJSON(),row=inventoryRows.find(r=>r.id===q.p_product);assert.ok(row);return send(af07Policies.get(q.p_product)??{global_price:row.sale_price,global_cost:row.cost_price,price_override:null,cost_mode:"inherit",cost_override:null,effective_price:row.sale_price,effective_cost:row.cost_price});}
    if(path==="/rest/v1/rpc/set_branch_product_policy"){const q=req.postDataJSON();assert.equal(q.p_branch,branch);af07PolicyWrites.push(q);const p={...q.p_expected,price_override:q.p_price,cost_mode:q.p_cost_mode,cost_override:q.p_cost,effective_price:q.p_price??q.p_expected.global_price,effective_cost:q.p_cost??q.p_expected.global_cost};af07Policies.set(q.p_product,p);return send(p);}
    if(manualFixture&&path==="/rest/v1/rpc/get_pos_inventory_rows")return list(inventoryRows.map(r=>({...r,cost_price:af07Policies.get(r.id)?.effective_cost??r.cost_price,sale_price:af07Policies.get(r.id)?.effective_price??r.sale_price})));
    if(manualFixture&&path==="/rest/v1/rpc/get_pos_inventory_summary")return send({count:3,pieces:inventoryRows.reduce((s,p)=>s+p.stock,0),kg:0,value:65,low_stock:inventoryRows.filter(p=>p.stock<=p.minimum_stock).length});
    if(path==="/rest/v1/cash_sessions"&&url.searchParams.get("select")==="id"&&url.searchParams.get("status")==="eq.open")return send(tillOpen?{id:manualCashId}:null);
    if(cashRecoveryFixture&&path==="/rest/v1/cash_sessions"){const exact=url.searchParams.get("id");return send(exact?recoveryCash:recoveryCash?.status==="open"?recoveryCash:null);}
    if(cashRecoveryFixture&&path==="/rest/v1/rpc/open_cash_session"){const q=req.postDataJSON();recoveryCash={id:manualCashId,status:"open",opening_amount:q.p_opening_amount,opened_by:actor,opened_at:"2026-12-10T12:00:00Z",closing_amount:null,closed_at:null};return route.abort("failed");}
    if(cashRecoveryFixture&&path==="/rest/v1/rpc/close_cash_session"){const q=req.postDataJSON();assert.equal(q.p_cash_session_id,recoveryCash.id);recoveryCash={...recoveryCash,status:"closed",closing_amount:q.p_closing_amount,closed_by:actor,closed_at:"2026-12-10T13:00:00Z"};return route.abort("failed");}
    if(cashRecoveryFixture&&path==="/rest/v1/rpc/get_pos_cash_summary")return send({expected:recoveryCash.opening_amount,count:0});
    if(cashRecoveryFixture&&path==="/rest/v1/rpc/get_cash_movements")return list([]);
    if(manualFixture&&path==="/rest/v1/cash_sessions")return send({id:manualCashId,opened_at:"2026-12-10T12:00:00Z",closed_at:null,opening_amount:1000,status:"open"});
    if(manualFixture&&path==="/rest/v1/rpc/get_pos_cash_summary")return send({expected:1000+cashEntries,entries:cashEntries,count:0});
    if(manualFixture&&path==="/rest/v1/rpc/get_cash_movements")return list([]);
    if(manualFixture&&["/rest/v1/rpc/register_web_inventory_movement","/rest/v1/rpc/register_web_cash_movement"].includes(path)){
      const q=req.postDataJSON();manualAttempts.push(q);
      const previous=manualReceipts.get(q.p_operation_id);
      if(previous){assert.deepEqual(previous.q,q);return send(previous.receipt);}
      let receipt;
      if(path.endsWith("inventory_movement")){const p=inventoryRows.find(p=>p.id===q.p_product_id);const before=p.stock;p.stock+=q.p_quantity;receipt={movement_id:"qa-stock-move",operation_id:q.p_operation_id,stock_before:before,stock_after:p.stock};}
      else {cashEntries+=q.p_amount;receipt={id:"qa-cash-move",reference_id:q.p_operation_id};}
      manualReceipts.set(q.p_operation_id,{q,receipt});
      return route.abort("failed");
    }
    if(manualFixture&&path==="/rest/v1/rpc/list_result_entries")return send({rows:financialRows,cash:[],has_more:false,cash_more:false});
    if(path==="/rest/v1/rpc/register_result_entry")throw new Error("AUD-004: direct financial write must not be used");
    if(manualFixture&&path==="/rest/v1/rpc/get_pos_reports")return send({income_statement:{sales_pos:100,sales_tax:10,revenue:90,cost:30,gross:60,operating_expenses:12,manual_bank_fees:2,external_fees:1,inventory_losses:0,cash_shortages:0,cash_overages:0,operating:45,financial_expenses:3,other_income:2,before_tax:44,income_tax:5,net:39,categories:{rent:12},unclassified_cash:0,unclassified_cash_amount:0,pending_manual_payments:0,estimated:true},summary:{net:100,tickets:1,refunds:20,gross_sales:120,discounts:10,sales_before_discounts:130,sales_cost:35,returned_cost:5,sales_reconciliation_difference:0,average_ticket:120,cost:30,gross_profit:70,profit_after_losses:70,inventory_value:65,average_inventory_value:60,rotation:0.5,losses:0,loss_movements:0,cash_shortages:0,cash_overages:0,return_count:0,line_difference:0},daily:reportsDashboardFixture?[{day:"2026-12-01",net:110,tickets:1},{day:"2026-12-02",net:-10,tickets:0}]:[],hourly:reportsDashboardFixture?[{hour:10,sales:120,tickets:1}]:[],products:reportsDashboardFixture?Array.from({length:6},(_,i)=>({product_id:"qa-"+i,name:"Producto QA "+i,unit:"piece",quantity:6-i,net:30-i,cost:5,profit:25-i})):[],quantity_products:reportsDashboardFixture?[{product_id:"qa-kg",name:"Producto a granel",unit:"kg",quantity:2,net:20,cost:10,profit:10},{product_id:"qa-0",name:"Producto QA 0",unit:"piece",quantity:6,net:30,cost:5,profit:25}]:[],profit_products:[],employees:[],branches:reportsDashboardFixture?[{name:"QA branch",net:80,tickets:1,refunds:20},{name:"QA second branch",net:20,tickets:1,refunds:0}]:[],cash:{sales_cash:62.75,entries:0,exits:0,net_cash:62.75,card_net:0,transfer_net:0,payment_link_net:37.25}});
    if(branchPurchaseFixture&&path==="/rest/v1/cash_sessions")return send(url.searchParams.get("branch_id")==="eq."+branch?{id:manualCashId,status:"open",opening_amount:100,opened_at:"2026-12-10T12:00:00Z"}:null);
    if(path==="/rest/v1/suppliers" || path==="/rest/v1/cash_sessions") return list([]);
    if(path==="/rest/v1/purchase_items") {
      return list([{id:"10000000-0000-4000-8000-000000000007",purchase_id:url.searchParams.get("purchase_id")?.slice(3),product_id:product,name:"QA product",quantity:2,unit_cost:5,subtotal:10}]);
    }
    if(path==="/rest/v1/rpc/register_purchase"){
      const args=req.postDataJSON();purchaseAttempts.push(args);
      const existing=purchaseReceipts.get(args.p_client_operation_id);
      if(existing){assert.deepEqual(args,existing.args);return send(existing.receipt);}
      const receipt={status:"committed",id:"10000000-0000-4000-8000-000000000099",number:args.p_number,client_operation_id:args.p_client_operation_id};
      purchaseReceipts.set(args.p_client_operation_id,{args,receipt});
      purchases.push(makePurchase(receipt.id,receipt.number));
      return send({message:"Simulated lost response",code:"XX000"},503);
    }
    if(path==="/rest/v1/rpc/cancel_purchase") {
      const id=req.postDataJSON().p_purchase_id;
      cancellations.push(id);
      if(id===purchases[1].id) return send({code:"P0001",message:"No se puede cancelar una compra pagada desde una caja cerrada; requiere conciliación de caja",details:null,hint:null},400);
      assert.equal(id,purchases[0].id);
      purchases[0].status="cancelled";
      return send(null);
    }
    return send({message:"Unexpected mocked API path: "+path},404);
  });
  const audit=await context.newPage();
  await audit.route("**/api/mercadopago/point/sandbox",route=>route.fulfill({json:{available:false}}));
  await audit.goto(base+"/historial-cajas");
  const shift=audit.getByRole("button").filter({hasText:/123,456.78/});
  await shift.waitFor();
  for(const width of [320,390,768,1366]){
    await audit.setViewportSize({width,height:870});
    assert.ok(await shift.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&[...el.children].every(c=>c.scrollWidth<=c.clientWidth+1)),"till row fits at "+width);
  }
  await shift.click();
  const shiftDetail=audit.getByRole("dialog",{name:"Detalle de caja"});
  await shiftDetail.getByText("3 tickets · antes de devoluciones",{exact:true}).waitFor();
  for(const amount of ["$52.00","$28.00","$38.75","$65.00"])await shiftDetail.getByText(amount,{exact:true}).first().waitFor();
  const tillScroll=shiftDetail.locator("[data-till-detail-scroll]");
  const tillHeader=shiftDetail.getByRole("heading",{name:"Detalle de caja",exact:true});
  for(const width of [390,1366]){
    await audit.setViewportSize({width,height:650});
    assert.equal(await shiftDetail.evaluate(el=>getComputedStyle(el).overflowY),"hidden");
    assert.ok(await tillScroll.evaluate(el=>el.scrollHeight>el.clientHeight&&getComputedStyle(el).overflowY==="auto"),"Internal scroll at "+width);
    const before=await tillHeader.boundingBox();
    await tillScroll.evaluate(el=>el.scrollTop=el.scrollHeight);
    assert.ok(await tillScroll.evaluate(el=>el.scrollTop>0));
    assert.ok(Math.abs((await tillHeader.boundingBox()).y-before.y)<1,"Header remains fixed");
    assert.ok(await shiftDetail.getByRole("button",{name:"Cerrar",exact:true}).isVisible());
    await tillScroll.evaluate(el=>el.scrollTop=0);
    await tillHeader.click();
    assert.ok(await shiftDetail.isVisible(),"Click inside does not close the dialog");
    const bounds=await shiftDetail.boundingBox();
    const outsideY=Math.max(1,Math.floor(bounds.y/2));
    await audit.mouse.move(bounds.x+bounds.width/2,bounds.y+25);
    await audit.mouse.down();
    await audit.mouse.move(2,outsideY);
    await audit.mouse.up();
    assert.ok(await shiftDetail.isVisible(),"Drag from inside to backdrop does not dismiss");
    await audit.mouse.click(2,outsideY);
    await shiftDetail.waitFor({state:"hidden"});
    await shift.click();
    await shiftDetail.getByText("3 tickets · antes de devoluciones",{exact:true}).waitFor();
  }
  await audit.keyboard.press("Escape");
  await shiftDetail.waitFor({state:"hidden"});
  await shift.click();
  await shiftDetail.getByText("3 tickets · antes de devoluciones",{exact:true}).waitFor();
  await shiftDetail.getByRole("button",{name:"Cerrar",exact:true}).click();
  await shiftDetail.waitFor({state:"hidden"});
  await shift.click();
  await shiftDetail.getByText("3 tickets · antes de devoluciones",{exact:true}).waitFor();
  console.log("PASS: till dialog internal scroll, fixed header and safe backdrop dismissal at desktop and mobile");
  await shiftDetail.getByRole("button",{name:/TILL-2.*Mixto/}).click();
  await audit.getByRole("dialog",{name:"TILL-2"}).waitFor();
  console.log("PASS: till history fits four widths, mixed ticket and net amounts");

  await audit.goto(base+"/ventas");
  await audit.getByRole("heading",{name:"QA product",exact:true}).waitFor();
  await audit.getByRole("button",{name:"Agregar",exact:true}).first().click();
  const auditCart=audit.locator("aside").filter({hasText:"Carrito"});
  await auditCart.getByRole("button",{name:/Cobrar .*15/}).waitFor();
  serverPrice=22;
  await auditCart.getByLabel("Aumentar cantidad de QA product").click();
  await auditCart.getByText(/Precio actualizado de .*15.00 a .*22.00/).waitFor();
  await auditCart.getByText("$44.00",{exact:true}).first().waitFor();
  await auditCart.getByRole("button",{name:/Cobrar .*44/}).click();
  const auditPayment=audit.getByRole("dialog",{name:"Cobrar venta"});
  // Checkout-specific smoke tests run before the unrelated access/navigation suite.
  await auditPayment.getByLabel("Efectivo recibido").waitFor();
  await auditPayment.getByRole("button",{name:"Exacto",exact:true}).click();
  assert.equal(await auditPayment.getByLabel("Efectivo recibido").inputValue(),"44.00");
  assert.equal(await auditPayment.getByRole("spinbutton",{name:"Descuento manual",exact:true}).count(),0);
  await auditPayment.getByRole("button",{name:"Agregar descuento"}).click();
  await auditPayment.getByRole("spinbutton",{name:"Descuento manual",exact:true}).waitFor();
  await auditPayment.getByRole("button",{name:"Agregar descuento"}).click();
  assert.equal(await auditPayment.getByRole("spinbutton",{name:"Descuento manual",exact:true}).count(),0);
  await auditPayment.getByRole("button",{name:"Tarjeta",exact:true}).click();
  assert.equal(await auditPayment.getByRole("button",{name:"Enlace de pago",exact:true}).count(),0);
  await auditPayment.getByRole("button",{name:"Agregar referencia o comprobante"}).click();
  await auditPayment.getByRole("textbox",{name:/Referencia Tarjeta/}).waitFor();
  await auditPayment.getByRole("button",{name:"Cancelar",exact:true}).click();
  pointFixture="QA-POINT";linkFixture=true;
  await auditCart.getByRole("button",{name:/Cobrar .*44/}).click();
  await auditPayment.getByRole("button",{name:"Tarjeta",exact:true}).click();
  const pointOption=auditPayment.getByRole("button",{name:"Terminal Point",exact:true});
  await pointOption.waitFor();
  assert.equal(await pointOption.getAttribute("aria-pressed"),"true");
  await auditPayment.getByRole("button",{name:"Enlace de pago",exact:true}).click();
  await auditPayment.locator("footer").getByRole("button",{name:"Generar enlace de pago",exact:true}).waitFor();
  assert.equal(await auditPayment.getByRole("button",{name:/Confirmar pago/}).count(),0);
  await auditPayment.getByRole("button",{name:"Cancelar",exact:true}).click();
  pointFixture=null;
  await auditCart.getByRole("button",{name:/Cobrar .*44/}).click();
  await auditPayment.getByRole("button",{name:"Tarjeta",exact:true}).click();
  await auditPayment.locator("footer").getByRole("button",{name:"Generar enlace de pago",exact:true}).waitFor();
  assert.equal(await auditPayment.getByRole("button",{name:"Terminal Point",exact:true}).count(),0);
  await auditPayment.getByRole("button",{name:"Cancelar",exact:true}).click();
  linkFixture=false;
  manualPolicyFixture=true;
  await auditCart.getByRole("button",{name:/Cobrar .*44/}).click();
  await auditPayment.getByRole("button",{name:"Tarjeta",exact:true}).click();
  await auditPayment.getByRole("textbox",{name:/Referencia Tarjeta/}).waitFor();
  assert.equal(await auditPayment.getByRole("button",{name:/Confirmar pago/}).isDisabled(),true);
  await auditPayment.getByText(/Se requiere autorización de otro administrador/).waitFor();
  await auditPayment.getByRole("button",{name:"Cancelar",exact:true}).click();
  manualPolicyFixture=false;
  await auditCart.getByRole("button",{name:/Cobrar .*44/}).click();
  for(const width of [375,768,1280]){
    await audit.setViewportSize({width,height:812});
    assert.ok(await auditPayment.evaluate(el=>{const body=el.querySelector("[data-dialog-scroll]"),footer=el.querySelector("footer"),header=el.querySelector("header");if(!body||!footer||!header)return false;const before=footer.getBoundingClientRect().top;body.scrollTop=body.scrollHeight;const r=el.getBoundingClientRect();return r.top>=-1&&r.bottom<=innerHeight+1&&el.scrollWidth<=el.clientWidth+1&&getComputedStyle(el).overflowY==="hidden"&&getComputedStyle(body).overflowY==="auto"&&Math.abs(footer.getBoundingClientRect().top-before)<1;}),"Split checkout fits and keeps actions visible at "+width);
  }
  await audit.setViewportSize({width:1280,height:900});
  console.log("PASS checkout UX: exact cash, optional discount and reference, manual approval, all card connection states, internal scroll and fixed footer");
  await auditPayment.getByRole("button",{name:"Pago mixto"}).click();
  await auditPayment.getByLabel("Importe Efectivo").pressSequentially("0,10");
  await auditPayment.getByLabel("Importe Tarjeta").fill("34");
  assert.ok(await auditPayment.getByRole("checkbox",{name:/Confirmo que recibí/}).isDisabled());
  await auditPayment.getByRole("button",{name:/^Efectivo/}).click();
  await auditPayment.getByLabel("Efectivo recibido").fill("50");
  rejectCash=true;
  const rejected=audit.waitForEvent("dialog");
  const attempt=auditPayment.getByRole("button",{name:"Confirmar cobro",exact:true}).click();
  const rejection=await rejected;
  assert.match(rejection.message(),/recuperar los artículos/);
  await rejection.accept();await attempt;
  await auditPayment.waitFor({state:"hidden"});
  await auditCart.getByRole("button",{name:/Cobrar .*44/}).waitFor();
  const draftKey="pos:sale-drafts:v1:"+[business,actor,branch].join(":");
  await draftSync(audit);
  const restored=serverDraft(scopeFor(branch)).book.active;
  assert.equal(restored.cart[0].quantity,2);
  assert.ok(!recoveryJournal.has(restored.id));
  await audit.reload();
  await auditCart.getByRole("button",{name:/Cobrar .*44/}).waitFor();
  await audit.evaluate(()=>localStorage.clear());await audit.reload();
  await auditCart.getByRole("button",{name:/Cobrar .*44/}).waitFor();
  await auditCart.getByRole("button",{name:"Vaciar",exact:true}).click();await draftSync(audit);await audit.close();
  recoveryJournal.clear();rejectCash=false;serverPrice=15;
  console.log("PASS: repricing, mixed decimal comma and new draft after confirmed cash rejection");

  const navPage = await context.newPage({viewport:{width:1366,height:850},reducedMotion:"reduce"});
  const hydrationErrors = [];
  navPage.on("console", msg => { if (/hydration|did not match|didn't match/i.test(msg.text())) hydrationErrors.push(msg.text()); });
  await navPage.goto(base+"/ventas");
  const navToggle = navPage.getByRole("button",{name:"Expandir navegación"});
  await navPage.getByRole("button",{name:"Contraer navegación"}).waitFor();
  await navPage.getByRole("button",{name:"Contraer navegación"}).click();
  await navToggle.waitFor();
  const sidebar = navPage.locator("#pos-sidebar");
  await sidebar.click({position:{x:3,y:5}});
  const collapseToggle = navPage.getByRole("button",{name:"Contraer navegación"});
  await collapseToggle.waitFor();
  assert.equal(await collapseToggle.getAttribute("aria-expanded"),"true");
  await sidebar.click({position:{x:3,y:5}});
  await navToggle.waitFor();
  assert.equal(await navToggle.getAttribute("aria-expanded"),"false");
  await navToggle.press("Enter");
  await navPage.reload();
  await navPage.getByRole("button",{name:"Contraer navegación"}).waitFor();
  assert.equal(await sidebar.locator('[aria-current="page"]').getAttribute("href"),"/ventas");
  await navPage.getByRole("button",{name:"Contraer navegación"}).press("Space");
  await navPage.setViewportSize({width:375,height:812});
  const opener = navPage.getByRole("button",{name:"Más opciones"});
  await opener.press("Enter");
  await navPage.getByRole("button",{name:"Cerrar navegación"}).waitFor();
  await navPage.keyboard.press("Escape");
  assert.ok(await opener.evaluate(node => document.activeElement === node));
  await navPage.getByRole("button",{name:"Mi cuenta",exact:true}).click();
  const mobileAccount=navPage.locator("#pos-account-menu");
  assert.equal(await mobileAccount.locator('a[href="/superadmin"]').count(),0);
  assert.equal(await mobileAccount.getByRole("link",{name:"Configuración",exact:true}).count(),1);
  assert.equal(await mobileAccount.getByRole("link",{name:"Plan Básico",exact:true}).getAttribute("href"),"/plan");
  assert.equal(await mobileAccount.getByRole("button",{name:"Cerrar sesión",exact:true}).count(),1);
  assert.equal(await sidebar.locator('a[href="/configuracion"],a[href="/plan"]').count(),0);
  assert.equal(await sidebar.getByRole("button",{name:"Cerrar sesión",exact:true,includeHidden:true}).count(),0);
  await navPage.getByRole("button",{name:"Mi perfil",exact:true}).click();
  const profileDialog=navPage.getByRole("dialog",{name:"Mi perfil"});
  await profileDialog.waitFor();
  assert.equal(await profileDialog.getByLabel("Correo electrónico").getAttribute("readonly"),"");
  await profileDialog.getByLabel("Nombre completo").fill("QA cuenta actualizada");
  await profileDialog.getByRole("button",{name:"Guardar cambios"}).click();
  await profileDialog.getByText("Nombre actualizado.").waitFor();
  assert.equal(profileName,"QA cuenta actualizada");
  await profileDialog.getByRole("button",{name:"Cerrar ventana"}).click();
  await navPage.getByRole("button",{name:"Mi cuenta",exact:true}).click();
  await navPage.locator("#pos-account-menu").getByText("QA cuenta actualizada").waitFor();
  await navPage.evaluate(()=>window.dispatchEvent(new CustomEvent("pos-theme-change",{detail:"light"})));
  await navPage.getByRole("button",{name:/Apariencia/}).click();
  await navPage.waitForFunction(()=>document.documentElement.dataset.themePreference==="dark");
  await navPage.getByRole("button",{name:"Seguridad y acceso"}).click();
  const security=navPage.getByRole("dialog",{name:"Seguridad y acceso"});
  await security.getByText("Sesión actual",{exact:true}).waitFor();
  await security.getByText("Firefox · Linux",{exact:true}).waitFor();
  await security.getByRole("button",{name:"Cambiar",exact:true}).click();
  await security.getByLabel("Contraseña actual",{exact:true}).fill("QA-current-password");
  await security.getByLabel("Nueva contraseña",{exact:true}).fill("QA-new-password");
  await security.getByLabel("Confirmar nueva contraseña",{exact:true}).fill("QA-new-password");
  await security.getByRole("button",{name:"Guardar contraseña"}).click();
  await security.getByText("Contraseña actualizada.",{exact:true}).waitFor();
  assert.equal(passwordUpdated,true);
  await security.getByRole("button",{name:"Cerrar otras sesiones"}).click();
  await security.getByRole("button",{name:"Confirmar cierre"}).click();
  await security.getByText("Se revocaron las demás sesiones.",{exact:false}).waitFor();
  assert.equal(otherSessionsClosed,true);
  await security.getByText("Firefox · Linux",{exact:true}).waitFor({state:"hidden"});
  await security.getByRole("button",{name:"Cerrar ventana"}).click();
  // Restore synthetic account fixture so existing tests retain their expected identities.
  profileName="QA admin";
  await navPage.evaluate(()=>window.dispatchEvent(new CustomEvent("pos-theme-change",{detail:"light"})));
  assert.deepEqual(hydrationErrors,[]);
  await navPage.close();
  fixturePlatformAdmin=true;
  const platformNavPage=await context.newPage();
  try {
    await platformNavPage.setViewportSize({width:1366,height:850});
    await platformNavPage.goto(base+"/ventas");
    await platformNavPage.getByRole("button",{name:"Mi cuenta",exact:true}).waitFor();
    for(const width of [1366,375]){
      await platformNavPage.setViewportSize({width,height:850});
      await platformNavPage.getByRole("button",{name:"Mi cuenta",exact:true}).click();
      const platformAccount=platformNavPage.locator("#pos-account-menu");
      const superadmin=platformAccount.getByRole("link",{name:"SUPERADMIN",exact:true});
      await superadmin.waitFor();
      assert.equal(await superadmin.getAttribute("href"),"/superadmin");
      assert.equal(await platformNavPage.locator('#pos-sidebar a[href="/superadmin"]').count(),0);
      assert.equal(await platformNavPage.locator("#pos-sidebar").getByText("Administración SaaS",{exact:true}).count(),0);
      assert.equal(await platformAccount.locator("a,button").first().innerText(),"SUPERADMIN");
      await platformNavPage.keyboard.press("Escape");
    }
  }finally{await platformNavPage.close();fixturePlatformAdmin=false;}
  console.log("PASS: platform-admin shortcut in account menu on desktop and mobile");
  console.log("PASS: account menu, locked email, name edit, direct theme cycle, session revocation and mobile layout");
  console.log("PASS: persistent navigation, background toggle, keyboard, focus and hydration");
  // AF-05: configure fractional product promotion and mixed bundle in the actual UI.
  af05Fixture=true;fixtureTier="business-v1";
  const af05Page=await context.newPage({viewport:{width:1280,height:900}});
  // Hold both independent responses: the UI must show its structure, not false zero data.
  let releaseInitialPromos;
  const initialPromoGate=new Promise(resolve=>releaseInitialPromos=resolve);
  const delayInitialPromo=async route=>{if(route.request().method()==="GET")await initialPromoGate;await route.fallback();};
  await af05Page.route("**/rest/v1/products?**",delayInitialPromo);
  await af05Page.route("**/rest/v1/pos_promotions?**",delayInitialPromo);
  const initialProductRequest=af05Page.waitForRequest(req=>req.method()==="GET"&&new URL(req.url()).pathname==="/rest/v1/products");
  const initialPromoRequest=af05Page.waitForRequest(req=>req.method()==="GET"&&new URL(req.url()).pathname==="/rest/v1/pos_promotions");
  const promoStart=performance.now();
  try{
    await af05Page.goto(base+"/promociones",{waitUntil:"domcontentloaded"});
    await Promise.all([initialProductRequest,initialPromoRequest]);
    await af05Page.getByRole("heading",{name:"Promociones",exact:true}).waitFor();
    await af05Page.getByRole("status").filter({hasText:"Cargando promociones"}).waitFor();
    assert.equal(await af05Page.getByText(/No hay promociones con estos filtros/).count(),0,"No false empty promotions while loading");
    assert.equal(await af05Page.getByText("Cargando acceso…",{exact:true}).count(),0);
    assert.ok(await af05Page.getByRole("button",{name:"+ Nueva promoción",exact:true}).isDisabled());
    console.log("PERF synthetic: promotions structure and parallel reads in "+Math.round(performance.now()-promoStart)+"ms");
  }finally{
    releaseInitialPromos();
  }
  await af05Page.locator('section[aria-busy="false"][class]').filter({has:af05Page.locator("[data-promotions-toolbar]")}).waitFor();
  await af05Page.unroute("**/rest/v1/products?**",delayInitialPromo);
  await af05Page.unroute("**/rest/v1/pos_promotions?**",delayInitialPromo);
  const promoToolbar=af05Page.locator("[data-promotions-toolbar]");
  const promoSearch=promoToolbar.getByRole("textbox",{name:"Buscar promociones"});
  const promoFilter=promoToolbar.getByRole("combobox",{name:"Filtrar estado"});
  const promoCreate=promoToolbar.getByRole("button",{name:"+ Nueva promoción",exact:true});
  const promoInfo=af05Page.getByText(/^Las promociones se aplican automáticamente en el POS web/);
  await promoCreate.waitFor();
  const listSection=promoToolbar.locator("..");
  for(const width of [1440,390]){
    await af05Page.setViewportSize({width,height:900});
    const [searchBox,filterBox,createBox,sectionBox,infoBox]=await Promise.all([promoSearch.boundingBox(),promoFilter.boundingBox(),promoCreate.boundingBox(),listSection.boundingBox(),promoInfo.boundingBox()]);
    assert.ok(infoBox.y>=sectionBox.y+sectionBox.height-1,"Promotion guidance is below the list");
    if(width===1440){
      assert.ok(Math.abs(searchBox.y+searchBox.height/2-createBox.y-createBox.height/2)<2,"Search and action share a row");
      assert.ok(Math.abs(filterBox.y+filterBox.height/2-createBox.y-createBox.height/2)<2,"Filter and action share a row");
      assert.ok(createBox.x>=filterBox.x+filterBox.width,"Action is right of filters");
    }else{
      assert.ok(createBox.y>=filterBox.y+filterBox.height-1,"Mobile action wraps below filters");
      assert.ok([searchBox,filterBox,createBox].every(b=>b.x>=sectionBox.x&&b.x+b.width<=sectionBox.x+sectionBox.width+1),"Mobile controls fit");
    }
  }
  await af05Page.setViewportSize({width:1280,height:900});
  console.log("PASS: promotions toolbar alignment and guidance below list on desktop and mobile");
  await af05Page.getByRole("button",{name:"+ Nueva promoción",exact:true}).click();
  const af05Dialog=af05Page.getByRole("dialog",{name:"Nueva promoción"});
  await af05Dialog.getByRole("textbox",{name:"Nombre",exact:true}).fill("QA descuento kg");
  await af05Dialog.getByRole("combobox").nth(2).selectOption(kgProduct);
  assert.equal(await af05Dialog.getByRole("combobox").nth(1).locator('option[value="buy_pay"]').count(),0);
  await af05Dialog.getByLabel("Cantidad mínima (kg)").fill("2.125");
  await af05Dialog.getByLabel("Descuento (%)").fill("10");
  await af05Dialog.locator('button[type="submit"]').click();
  await af05Page.getByText("Promoción guardada.",{exact:true}).waitFor();
  assert.equal(af05Promos[0].min_quantity,2.125);assert.equal(af05Promos[0].product_id,kgProduct);
  await af05Page.getByRole("button",{name:"+ Nueva promoción",exact:true}).click();
  await af05Dialog.getByRole("textbox",{name:"Nombre",exact:true}).fill("QA paquete mixto");
  await af05Dialog.getByRole("combobox").first().selectOption("bundle");
  await af05Dialog.getByLabel("Producto 1",{exact:true}).selectOption(kgProduct);
  await af05Dialog.getByLabel("Producto 2",{exact:true}).selectOption(product);
  await af05Dialog.getByLabel("Cantidad 1",{exact:true}).fill("0.375");
  const af05PieceQty=af05Dialog.getByLabel("Cantidad 2",{exact:true});
  await af05PieceQty.fill("1.5");
  assert.equal(await af05PieceQty.evaluate(el=>el.validity.stepMismatch),true);
  await af05PieceQty.fill("2");
  await af05Dialog.getByLabel("Precio del grupo o paquete ($)").fill("50");
  await af05Dialog.locator('button[type="submit"]').click();
  await af05Page.getByText("Promoción guardada.",{exact:true}).waitFor();
  assert.deepEqual(af05Promos[1].requirements,[{product_id:kgProduct,quantity:0.375},{product_id:product,quantity:2}]);
  // Re-enter through the real navigation; only the display snapshot may be reused.
  await af05Page.getByRole("button",{name:"+ Nueva promoción",exact:true}).waitFor();
  await af05Page.getByText("QA paquete mixto",{exact:true}).waitFor();
  await af05Page.locator('section[aria-busy="false"]').filter({has:promoToolbar}).waitFor();
  await af05Page.getByRole("link",{name:"Movimientos",exact:true}).click();
  await af05Page.getByRole("heading",{name:"Movimientos de inventario",exact:true}).waitFor();
  await af05Page.getByText("Movimientos registrados",{exact:true}).waitFor();
  let releaseRevalidation;
  const revalidationGate=new Promise(resolve=>releaseRevalidation=resolve);
  const delayRevalidation=async route=>{if(route.request().method()==="GET")await revalidationGate;await route.fallback();};
  await af05Page.route("**/rest/v1/pos_promotions?**",delayRevalidation);
  const revalidationRequest=af05Page.waitForRequest(req=>req.method()==="GET"&&new URL(req.url()).pathname==="/rest/v1/pos_promotions");
  const revisitStart=performance.now();
  try{
    await af05Page.getByRole("link",{name:"Promociones",exact:true}).click();
    await revalidationRequest;
    await af05Page.getByText("QA paquete mixto",{exact:true}).waitFor();
    assert.ok(await af05Page.getByRole("button",{name:"+ Nueva promoción",exact:true}).isDisabled(),"No writes while the cached snapshot is revalidated");
    assert.equal(await af05Page.getByText("Cargando acceso…",{exact:true}).count(),0);
    console.log("PERF synthetic: cached promotions visible in "+Math.round(performance.now()-revisitStart)+"ms with response held");
  }finally{
    releaseRevalidation();
  }
  await af05Page.locator('section[aria-busy="false"]').filter({has:promoToolbar}).waitFor();
  await af05Page.unroute("**/rest/v1/pos_promotions?**",delayRevalidation);
  assert.ok(await af05Page.getByRole("button",{name:"+ Nueva promoción",exact:true}).isEnabled());
  console.log("PASS: parallel reads, stable loading, cached display and fresh write gating");
  await af05Page.close();af05Fixture=false;fixtureTier="basic-v1";
  console.log("PASS AF-05: decimal weight promotion, mixed bundle, integer piece validation");
  // AF-04: exercise af04History beyond 50, combined server filters and mobile layout.
  fixtureTier="business-v1";transferFixture=true;transferHistoryFixture=true;
  const af04HistoryPage=await context.newPage({viewport:{width:1280,height:900}});
  await af04HistoryPage.goto(base+"/transferencias");
  const af04History=af04HistoryPage.getByRole("region",{name:"Historial de transferencias"});
  await af04History.getByText(/1–25 de 61 transferencias/).waitFor();
  await af04History.getByRole("button",{name:"Siguiente"}).click();
  await af04History.getByText(/26–50 de 61 transferencias/).waitFor();
  await af04History.getByRole("button",{name:"Siguiente"}).click();
  await af04History.getByText(/51–61 de 61 transferencias/).waitFor();
  await af04History.getByText("QA historical product",{exact:true}).waitFor();
  assert.ok(await af04History.getByRole("button",{name:"Siguiente"}).isDisabled());
  await af04History.getByRole("button",{name:"Anterior"}).click();
  await af04History.getByText(/26–50 de 61 transferencias/).waitFor();
  await af04History.getByLabel("Folio",{exact:true}).fill("000000000260");
  await af04History.getByLabel("Producto",{exact:true}).fill("historical");
  await af04History.getByLabel("Sucursal de origen o destino").selectOption(secondBranch);
  await af04History.getByLabel("Desde (envío)").fill("2025-01-01");
  await af04History.getByLabel("Hasta (envío)").fill("2025-01-01");
  await af04History.getByLabel("Estado",{exact:true}).selectOption("cancelled");
  await af04History.getByRole("button",{name:"Buscar transferencias"}).click();
  await af04History.getByText(/1–1 de 1 transferencias/).waitFor();
  await af04History.getByText("QA historical product",{exact:true}).waitFor();
  assert.deepEqual(transferHistoryRequests.at(-1),{p_branch_id:branch,p_folio:"000000000260",p_from:"2025-01-01",p_to:"2025-01-01",p_product:"historical",p_counterparty:secondBranch,p_status:"cancelled",p_offset:0,p_limit:25});
  await af04History.getByLabel("Folio",{exact:true}).fill("missing");
  await af04History.getByRole("button",{name:"Buscar transferencias"}).click();
  await af04History.getByText("No hay transferencias que coincidan con los filtros.").waitFor();
  await af04History.getByRole("button",{name:"Limpiar filtros"}).click();
  await af04History.getByText(/1–25 de 61 transferencias/).waitFor();
  await af04HistoryPage.setViewportSize({width:375,height:812});
  assert.ok(await af04HistoryPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"transfer af04History fits mobile");
  await af04HistoryPage.close();transferHistoryFixture=false;transferFixture=false;fixtureTier="basic-v1";
  console.log("PASS AF-04: 61 transfers, old folio, combined filters, clearing, empty results, mobile");
  // AF-006: synthetic closed-shift incident, assignment, documented resolution, audit.
  const incidents=await context.newPage();await incidents.setViewportSize({width:1280,height:900});
  await incidents.goto(base+"/historial");
  await incidents.getByRole("button",{name:"Incidencias financieras",exact:true}).click();
  const center=incidents.getByRole("region",{name:"Centro de incidencias financieras"});
  await center.getByText("Caja cerrada",{exact:true}).waitFor();
  await center.getByText(/Transferencia ·.*123.45/).waitFor();
  await center.getByRole("button",{name:"Gestionar incidencia y bitácora"}).click();
  await center.getByRole("combobox",{name:"Responsable"}).selectOption(actor);
  await center.getByLabel("Motivo",{exact:true}).fill("Asignación para revisar depósito");
  await center.getByLabel(/Evidencia/).fill("Folio de prueba documentado");
  assert.equal(await center.getByRole("button",{name:"Guardar seguimiento"}).isDisabled(),true);
  await center.getByRole("checkbox").check();
  await center.getByRole("button",{name:"Guardar seguimiento"}).click();
  await center.getByText(/Responsable: QA admin/).waitFor();
  await center.getByRole("button",{name:"Gestionar incidencia y bitácora"}).click();
  await center.getByLabel("Acción permitida").selectOption("refunded");
  await center.getByLabel("Motivo",{exact:true}).fill("Devolución externa verificada");
  await center.getByLabel(/Evidencia/).fill("Comprobante de devolución QA");
  await center.getByRole("checkbox").check();
  await center.getByRole("button",{name:"Cerrar incidencia"}).click();
  await center.getByText("No hay incidencias en este estado.").waitFor();
  await center.getByRole("combobox").selectOption("resolved");
  await center.getByText(/Resolución: Devolución externa/).waitFor();
  await center.getByRole("button",{name:"Gestionar incidencia y bitácora"}).click();
  await center.getByText("Evidencia: Comprobante de devolución QA",{exact:true}).waitFor();
  assert.equal(incidentEvents.length,2);assert.equal(saleAttempts.length,0);
  await incidents.close();
  console.log("PASS AF-006: incident center, assignee, evidence, allowed resolution and audit");

  // Assert actual settings and sidebar visibility for each tier and role.
  // Run the report dashboard checks before the unrelated legacy navigation assertions.
  manualFixture=true;reportsDashboardFixture=true;fixtureTier="business-v1";fixtureRole="admin";transferFixture=true;
  const dashboard=await context.newPage();
  await dashboard.goto(base+"/reportes");
  const summaryDashboard=dashboard.getByRole("region",{name:"Resumen del negocio"});
  await summaryDashboard.getByRole("article",{name:"Ventas netas",exact:true}).getByText("$100.00",{exact:true}).waitFor();
  assert.equal(await summaryDashboard.getByRole("article").count(),4);
  assert.equal(await dashboard.getByText("Por atender",{exact:true}).count(),0);
  // A cached report may be read while the same range refreshes, but it cannot be exported.
  await dashboard.getByRole("link",{name:"Inventario",exact:true}).click();
  await dashboard.getByText("QA replenishment",{exact:true}).waitFor();
  let releaseReport;
  const reportGate=new Promise(resolve=>releaseReport=resolve);
  const holdReport=async route=>{if(route.request().method()==="POST")await reportGate;await route.fallback();};
  await dashboard.route("**/rest/v1/rpc/get_pos_reports",holdReport);
  const reportRequested=dashboard.waitForRequest(req=>req.method()==="POST"&&new URL(req.url()).pathname==="/rest/v1/rpc/get_pos_reports");
  try{
    await dashboard.getByRole("link",{name:"Reportes",exact:true}).click();
    await reportRequested;
    await summaryDashboard.getByRole("article",{name:"Ventas netas",exact:true}).getByText("$100.00",{exact:true}).waitFor();
    assert.ok(await dashboard.getByRole("button",{name:"Exportar CSV"}).isDisabled());
  }finally{releaseReport();}
  await dashboard.getByText("Última consulta · Actualizando datos…",{exact:true}).waitFor({state:"hidden"});
  await dashboard.unroute("**/rest/v1/rpc/get_pos_reports",holdReport);
  assert.ok(await dashboard.getByRole("button",{name:"Exportar CSV"}).isEnabled());
  console.log("PASS: cached report read-only until current response");
  const dailyDashboard=dashboard.getByRole("region",{name:"Ventas netas por día"});
  await dailyDashboard.getByRole("button",{name:/dic.*-\$10.00/}).click();
  await dailyDashboard.getByRole("strong").getByText("-$10.00",{exact:true}).waitFor();
  const productsDashboard=dashboard.getByRole("region",{name:"Productos",exact:true});
  await productsDashboard.getByText("Ver detalle de productos",{exact:true}).click();
  await productsDashboard.getByRole("button",{name:"Ver todas (6)",exact:true}).click();
  await productsDashboard.getByRole("cell",{name:"Producto QA 5",exact:true}).waitFor();
  await productsDashboard.getByRole("button",{name:"Por cantidad",exact:true}).click();
  await productsDashboard.getByRole("combobox").selectOption("kg");
  await productsDashboard.getByText("Producto a granel",{exact:true}).first().waitFor();
  assert.equal(await productsDashboard.getByText("Producto QA 0",{exact:true}).count(),0);
  const resultFold=dashboard.locator("details").filter({has:dashboard.locator("summary").getByText("Estado de resultados estimado",{exact:true})}).first();
  assert.equal(await resultFold.getAttribute("open"),null);
  await resultFold.locator("summary").first().click();
  await resultFold.getByRole("group",{name:"Utilidad neta estimada",exact:true}).getByText("$39.00",{exact:true}).waitFor();
  await resultFold.locator("summary").first().click();
  await dashboard.getByRole("button",{name:"7 días",exact:true}).click();
  await summaryDashboard.getByRole("article",{name:"Ventas netas",exact:true}).waitFor();
  const fromValue=await dashboard.getByLabel("Desde",{exact:true}).inputValue(),toValue=await dashboard.getByLabel("Hasta",{exact:true}).inputValue();
  assert.equal((Date.parse(toValue)-Date.parse(fromValue))/86400000,6);
  await dashboard.getByLabel("Comparar con periodo anterior").check();
  await summaryDashboard.getByText(/vs. periodo anterior/).first().waitFor();
  await dashboard.getByLabel("Contenido del CSV").selectOption("products");
  const scopedDownload=dashboard.waitForEvent("download");await dashboard.getByRole("button",{name:"Exportar CSV"}).click();
  const scopedFile=await scopedDownload;const scopedCsv=await readFile(await scopedFile.path(),"utf8");
  assert.ok(scopedCsv.includes("Productos por ingreso")&&!scopedCsv.includes("Estado de resultados estimado"));
  for(const width of [375,768,1366]){
    await dashboard.setViewportSize({width,height:850});
    assert.ok(await dashboard.locator("main").evaluate(el=>el.scrollWidth<=el.clientWidth+2),"Report layout fits "+width);
  }
  await dashboard.close();manualFixture=false;reportsDashboardFixture=false;fixtureTier="basic-v1";transferFixture=false;
  console.log("PASS reports UX: four KPIs, negative bars, compact rankings, quantity units, financial disclosures, presets, comparison, scoped CSV and responsive layout");
  const accessPage=await context.newPage();
  await accessPage.setViewportSize({width:1280,height:900});
  for (const [tier,role,employees,branches,settings] of [["basic-v1","admin",false,false,true],["pro-v1","admin",true,false,true],["business-v1","admin",true,true,true],["business-v1","manager",false,false,true],["business-v1","cashier",false,false,false]]) {
    fixtureTier=tier; fixtureRole=role; transferFixture=tier==="business-v1";
    await accessPage.goto(base+"/configuracion");
    if(settings) await accessPage.locator("main:not([data-page-loading])").getByRole("heading",{name:"Configuración",exact:true}).waitFor({timeout:45000});
    else await accessPage.getByRole("heading",{name:"Esta sección no está disponible"}).waitFor({timeout:45000});
    assert.equal(await accessPage.locator('main a[href="/usuarios"]').count()>0,employees);
    assert.equal(await accessPage.locator('main a[href="/sucursales"]').count()>0,branches);
    assert.equal(await accessPage.locator('.pos-sidebar a[href="/transferencias"]').count()>0,branches);
    assert.equal(await accessPage.locator(".pos-branch").count()>0,tier==="business-v1");
    assert.equal(await accessPage.locator('main a[href="/contingencia"]').count(),0);
    assert.equal(await accessPage.locator('#pos-sidebar a[href="/configuracion"],#pos-sidebar a[href="/plan"]').count(),0);
    assert.equal(await accessPage.locator("#pos-sidebar").getByRole("button",{name:"Cerrar sesión",exact:true,includeHidden:true}).count(),0);
    await accessPage.getByRole("button",{name:"Mi cuenta",exact:true}).click();
    const account=accessPage.locator("#pos-account-menu");
    await account.waitFor();
    assert.equal(await account.locator('a[href="/superadmin"]').count(),0);
    assert.equal(await account.locator('a[href="/configuracion"]').count(),settings?1:0);
    assert.equal(await account.locator('a[href="/plan"]').count(),role==="admin"?1:0);
    assert.equal(await account.getByRole("button",{name:"Cerrar sesión",exact:true}).count(),1);
    await accessPage.keyboard.press("Escape");
  }
  fixtureRole="admin"; fixtureTier="basic-v1"; transferFixture=false;
  await accessPage.goto(base+"/transferencias");
  await accessPage.getByRole("heading",{name:"Esta sección no está disponible"}).waitFor({timeout:45000});
  await accessPage.close();
  console.log("PASS: plan and role navigation, settings and direct route guards");
  const devicePage=await context.newPage();
  const deviceRows=Array.from({length:105},(_,i)=>({id:"revoked-"+i,name:"QA revoked "+i,platform:"android",status:"revoked",branch_id:branch,created_at:"2026-12-10T12:00:00Z",linked_at:null,last_sync_at:null,revoked_at:"2026-12-10T12:01:00Z"}));
  const oldActive={...deviceRows[0],id:"old-active",name:"QA old active",status:"active",created_at:"2025-01-01T12:00:00Z",revoked_at:null};
  let failUsage=false;
  await devicePage.route("**/api/devices?*",async route=>{
    const url=new URL(route.request().url());
    const status=url.searchParams.get("status"),page=Number(url.searchParams.get("page"));
    const rows=[...deviceRows,oldActive].filter(d=>d.status===status);
    return route.fulfill({status:failUsage?500:200,contentType:"application/json",body:JSON.stringify(failUsage?{error:"No se pudo verificar el uso de dispositivos del plan."}:{dispositivos:rows.slice(page*25,page*25+25),activeCount:1,page,status,hasMore:rows.length>(page+1)*25})});
  });
  await devicePage.goto(base+"/dispositivos");
  await devicePage.getByText("1 de 1 dispositivos activos",{exact:true}).waitFor({timeout:45000});
  assert.equal(await devicePage.getByRole("button",{name:"Nuevo dispositivo",exact:true}).isDisabled(),true);
  assert.ok(await devicePage.getByText("QA old active",{exact:true}).isVisible());
  await devicePage.getByRole("button",{name:"Historial de desvinculados",exact:true}).click();
  await devicePage.getByText("QA revoked 24",{exact:true}).waitFor();
  assert.equal(await devicePage.getByText("QA old active",{exact:true}).count(),0);
  assert.ok(await devicePage.getByText("1 de 1 dispositivos activos",{exact:true}).isVisible());
  for(let i=1;i<=4;i++){
    await devicePage.getByRole("button",{name:"Siguiente",exact:true}).click();
    await devicePage.getByText("QA revoked "+(i*25),{exact:true}).waitFor();
  }
  await devicePage.getByText("QA revoked 104",{exact:true}).waitFor();
  assert.equal(await devicePage.getByRole("button",{name:"Siguiente",exact:true}).isDisabled(),true);
  assert.ok(await devicePage.getByText("1 de 1 dispositivos activos",{exact:true}).isVisible());
  failUsage=true;
  await devicePage.getByRole("button",{name:"Actualizar",exact:true}).click();
  await devicePage.getByText("Uso de dispositivos no disponible",{exact:true}).waitFor();
  assert.equal(await devicePage.getByRole("button",{name:"Nuevo dispositivo",exact:true}).isDisabled(),true);
  failUsage=false;
  await devicePage.getByRole("button",{name:"Actualizar",exact:true}).click();
  await devicePage.getByText("1 de 1 dispositivos activos",{exact:true}).waitFor();
  await devicePage.close();
  console.log("PASS: device usage independent of 105 revoked rows, paginated history, fail-closed usage");
  const contactsPage=await context.newPage();
  await contactsPage.setViewportSize({width:390,height:844});
  await contactsPage.goto(base+"/crm?seccion=contactos");
  const contact=contactsPage.getByRole("button",{name:"Ver / editar Contacto de prueba"});
  await contact.waitFor({timeout:45000});
  const crmHeading=contactsPage.locator(".crm-page-heading");
  const crmNav=contactsPage.getByRole("navigation",{name:"Secciones del CRM"});
  const crmTitle=crmHeading.getByRole("heading",{name:"Contactos",exact:true});
  assert.equal(await crmNav.count(),1,"Only one CRM navigation");
  assert.equal(await crmNav.getByRole("link",{name:"Contactos",exact:true}).getAttribute("aria-current"),"page");
  const mobileHeaderBox=await crmHeading.boundingBox(),mobileNavBox=await crmNav.boundingBox(),mobileTitleBox=await crmTitle.boundingBox();
  assert.ok(mobileNavBox.y>=mobileTitleBox.y+mobileTitleBox.height,"Mobile navigation wraps below the heading");
  assert.ok(mobileNavBox.width<=mobileHeaderBox.width+1,"Mobile navigation stays within the header");
  await crmNav.getByRole("link",{name:"Catálogo",exact:true}).scrollIntoViewIfNeeded();
  assert.ok(await crmNav.getByRole("link",{name:"Catálogo",exact:true}).isVisible(),"Last tab remains accessible");
  await contactsPage.setViewportSize({width:1440,height:900});
  const desktopNavBox=await crmNav.boundingBox(),desktopTitleBox=await crmTitle.boundingBox();
  assert.ok(desktopNavBox.x>=desktopTitleBox.x+desktopTitleBox.width-1,"Desktop navigation is to the right of the title");
  assert.ok(desktopNavBox.y<desktopTitleBox.y+desktopTitleBox.height&&desktopNavBox.y+desktopNavBox.height>desktopTitleBox.y,"Desktop navigation shares the title row");
  assert.ok(await crmNav.evaluate(el=>el.scrollWidth<=el.clientWidth+1),"All CRM tabs fit on desktop");
  await contactsPage.setViewportSize({width:390,height:844});
  await crmNav.getByRole("link",{name:"Resumen",exact:true}).scrollIntoViewIfNeeded();
  console.log("PASS: CRM compact desktop header and accessible mobile navigation");
  const contactsToolbar=contactsPage.locator(".crm-contacts-toolbar");
  const searchContacts=contactsPage.getByRole("searchbox",{name:"Buscar contactos"});
  const toolbarBox=await contactsToolbar.boundingBox(), searchBox=await searchContacts.boundingBox();
  assert.ok(searchBox.width>toolbarBox.width-45,"Mobile contact search fills the toolbar");
  assert.equal(await contact.getByText("Sin correo",{exact:false}).isVisible(),false);
  assert.equal(await contactsPage.locator(".crm-contacts-pagination").isVisible(),false);
  await contact.click();
  await contactsPage.getByRole("dialog",{name:"Perfil comercial del contacto"}).waitFor();
  await contactsPage.getByRole("button",{name:"Cerrar",exact:true}).click();
  await searchContacts.fill("No existe");
  await contactsPage.getByText("No se encontraron contactos.").waitFor();
  await searchContacts.fill("");
  await contact.waitFor();
  await contactsPage.setViewportSize({width:1280,height:900});
  assert.equal(await contact.getByText("Sin correo",{exact:false}).isVisible(),true);
  assert.equal(await contactsPage.locator(".crm-contacts-pagination").isVisible(),true);
  await contactsPage.close();
  console.log("PASS: mobile contacts layout, search and profile; desktop preserves details and pagination");
  fixtureTier="business-v1";transferFixture=true;
  const salePage=await context.newPage();
  await salePage.setViewportSize({width:390,height:844});
  await salePage.goto(base+"/");
  const launcher=salePage.locator(".pos-new-sale");
  await launcher.waitFor({timeout:45000});
  await salePage.getByRole("heading",{name:"Punto de venta",exact:true}).waitFor();
  assert.equal(await launcher.count(),1);
  assert.equal(await launcher.getAttribute("data-cash-state"),"closed");
  const operational=salePage.getByRole("region",{name:"Operación de la sucursal activa"});
  await operational.getByRole("link",{name:"Abrir caja",exact:true}).waitFor();
  assert.equal(await operational.getByRole("link",{name:"Abrir caja",exact:true}).getAttribute("href"),"/caja");
  assert.equal(await operational.getByRole("link",{name:"Abrir caja",exact:true}).evaluate(el=>el.classList.contains("border-slate-300")),true);
  assert.equal(await launcher.locator(".pos-sale-cta-plus").count(),0,"no directional arrow");
  assert.equal(await launcher.getByText("Nueva venta",{exact:true}).count(),1,"one visible title in all layouts");
  assert.equal(await launcher.evaluate(el=>getComputedStyle(el).backgroundImage),"none");
  assert.equal(await launcher.innerText(),"Nueva venta");
  assert.ok(await launcher.evaluate(el=>el.getBoundingClientRect().height>=56&&el.getBoundingClientRect().height<=76));
  const salePanel=operational.getByRole("group",{name:"Registrar una venta"});
  await salePanel.getByText("Abre la caja antes de cobrar.",{exact:true}).waitFor();
  assert.equal(await launcher.locator(".pos-sale-cash-note").count(),0,"cash instructions stay outside button");
  const closedSaleBackground=await launcher.evaluate(el=>getComputedStyle(el).backgroundColor);
  await launcher.hover();
  await salePage.waitForTimeout(200);
  assert.notEqual(await launcher.evaluate(el=>getComputedStyle(el).backgroundColor),closedSaleBackground);
  await salePage.mouse.move(0,0);
  await salePage.waitForTimeout(200);
  dashboardCashOpen=true;await salePage.reload();await launcher.waitFor();
  await operational.getByText("Caja abierta",{exact:true}).waitFor();
  assert.equal(await launcher.getAttribute("data-cash-state"),"open");
  assert.equal(await launcher.evaluate(el=>getComputedStyle(el).backgroundColor),closedSaleBackground,"sale stays prominent when cash state changes");
  assert.equal(await salePanel.locator(".pos-sale-cash-note").count(),0);
  assert.equal(await operational.getByRole("link",{name:"Ver caja",exact:true}).count(),1);
  assert.ok(await salePage.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
  const financial= salePage.getByRole("region",{name:"Indicadores financieros de hoy"});
  const summary=financial.locator(".pos-metrics");
  const breakdown=financial.getByLabel("Desglose financiero",{exact:true});
  assert.ok(await launcher.evaluate(el=>el.getBoundingClientRect().top)<await financial.evaluate(el=>el.getBoundingClientRect().top),"Selling comes before analytics");
  await summary.getByRole("group",{name:"Transacciones",exact:true}).getByText("1,205",{exact:true}).waitFor();
  assert.equal(await summary.getByRole("group").count(),4);
  assert.deepEqual(await summary.getByRole("group").evaluateAll(els=>els.map(el=>el.getAttribute("aria-label"))),["Ventas netas","Transacciones","Ticket promedio","Utilidad bruta"]);
  assert.equal(await operational.getByRole("link",{name:"Reportes"}).count(),1);
  assert.equal(await operational.getByRole("link",{name:/Mi Negocio Offline/}).count(),0);
  assert.equal(await salePage.getByRole("region",{name:"Por atender"}).getByText("Todo al día").count(),1);
  assert.equal(await breakdown.count(),0,"Financial details belong in Reports");
  // Main operation columns align; secondary actions use a compact independent grid.
  for(const width of [375,390,640,768,1280,1366,1920]){
    await salePage.setViewportSize({width,height:900});
    const cards=await operational.evaluate(el=>{
      const nodes=[el.querySelector('[aria-label="Registrar una venta"]'),el.querySelector('[aria-label="Estado de caja de la sucursal activa"]'),el.querySelector('[aria-label="Acciones rápidas"] a[href="/historial"]'),el.querySelector('[aria-label="Acciones rápidas"] a[href="/inventario"]')];
      return nodes.map(node=>{const r=node.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width};});
    });
    if(width>=768){
      assert.ok(Math.abs(cards[0].w-cards[1].w)<1,"Main desktop operation columns align at "+width);
      assert.ok(Math.abs(cards[2].w-cards[3].w)<1,"Secondary actions align at "+width);
      assert.ok(Math.abs(cards[0].y-cards[1].y)<1&&Math.abs(cards[2].y-cards[3].y)<1,"Two aligned rows at "+width);
    }else{
      assert.ok(Math.abs(cards[0].w-cards[1].w)<1&&Math.abs(cards[2].w-cards[3].w)<1,"Mobile cash and sale are full width; quick links share a row");
      assert.ok(cards[1].y>cards[0].y&&cards[2].y>cards[1].y&&Math.abs(cards[2].y-cards[3].y)<1&&cards[3].x>cards[2].x,"Mobile operational layout");
    }
    const headerLayout=await salePage.getByRole("heading",{name:"Punto de venta",exact:true}).evaluate(h=>{
      const header=h.closest("header");
      const branches=header.querySelector('[aria-label="Vista de sucursales"]').getBoundingClientRect();
      const date=header.querySelector("time").getBoundingClientRect();
      const title=h.parentElement.getBoundingClientRect();
      return {branches:{top:branches.top,bottom:branches.bottom,left:branches.left,right:branches.right},date:{top:date.top,right:date.right},title:{bottom:title.bottom,right:title.right}};
    });
    assert.ok(headerLayout.date.top>=0,"Date remains visible at "+width);
    if(width===1280){
      assert.ok(headerLayout.title.right<=headerLayout.branches.left,"Title and selector separated");
    }
    assert.ok(await salePage.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),"No page overflow at "+width);
  }
  console.log("PASS: compact mobile operations and aligned desktop cards");
  await salePage.setViewportSize({width:1280,height:900});
  assert.equal(await summary.getByRole("group").count(),4);
  const boxes=await summary.getByRole("group").evaluateAll(els=>els.map(el=>({y:el.getBoundingClientRect().y,height:el.getBoundingClientRect().height})));
  assert.ok(boxes.every(el=>el.y===boxes[0].y&&el.height<150),"Desktop KPIs fit one compact row");
  await salePage.setViewportSize({width:390,height:844});
  assert.equal(await breakdown.count(),0);
  console.log("PASS: four compact dashboard KPIs without financial breakdown on desktop/mobile");
  const recent= salePage.getByRole("region",{name:"Últimas ventas"});
  await recent.getByRole("button").first().waitFor();
  assert.equal(await recent.getByRole("button").count(),2);
  dashboardCashOpen=false;
  await salePage.getByRole("button",{name:"Todas las sucursales",exact:true}).click();
  await recent.getByRole("button").filter({hasText:"QA-RECENT-5"}).waitFor();
  assert.equal(await recent.getByRole("button").count(),5);
  assert.deepEqual(await recent.getByRole("button").locator("p").filter({hasText:/^QA-RECENT-/}).allTextContents(),["QA-RECENT-5","QA-RECENT-4","QA-RECENT-3","QA-RECENT-2","QA-RECENT-1"]);
  assert.match(await recent.getByRole("button").first().innerText(),/QA second branch/);
  assert.equal(dashboardRequests.at(-1).p_all,true);
  assert.equal(await launcher.getAttribute("data-cash-state"),"closed","another branch’s open register must not imply the active register is open");
  await salePage.getByRole("button",{name:"Esta sucursal",exact:true}).click();
  await recent.getByRole("button").filter({hasText:"QA-RECENT-4"}).waitFor();
  assert.equal(await recent.getByRole("button").count(),2);
  assert.equal(dashboardRequests.at(-1).p_all,false);
  console.log("PASS: seller-first dashboard, cash-aware primary action, active-branch isolation, recent sales and mobile layout");
  await launcher.click();
  const quickSale=salePage.getByRole("dialog",{name:"Registrar nueva venta"});
  await quickSale.waitFor();
  await quickSale.getByRole("heading",{name:"Nueva venta",exact:true}).waitFor();
  const quickSearch=quickSale.getByRole("textbox",{name:"Buscar por nombre o código de barras"});
  const quickWaiting=quickSale.getByRole("region",{name:"Borradores de venta"});
  await quickSale.getByRole("button",{name:"Agregar",exact:true}).first().waitFor();
  assert.equal(await quickWaiting.count(),0,"No waiting section with zero saved sales");
  assert.equal(await quickSale.getByRole("button",{name:"Poner venta en espera"}).count(),0);
  assert.equal(new URL(salePage.url()).pathname,"/");
  await quickSale.getByRole("button",{name:"Cerrar nueva venta"}).click();
  await quickSale.waitFor({state:"detached"});
  await launcher.click();
  await quickSale.getByRole("button",{name:"Agregar",exact:true}).first().click();
  assert.equal(await quickWaiting.count(),0,"An active cart alone must not show waiting sales");
  await quickSale.locator(".pos-mobile-cart button").click();
  const quickCart=quickSale.getByRole("dialog",{name:"Carrito",exact:true});
  const mobilePark=quickCart.getByRole("button",{name:"Poner venta en espera"});
  assert.equal(await mobilePark.getAttribute("title"),"Poner venta en espera");
  assert.equal(await mobilePark.innerText(),"");
  assert.equal(await mobilePark.locator("svg").count(),1);
  await mobilePark.click();
  await quickCart.waitFor({state:"detached"});
  await quickWaiting.getByRole("heading",{name:"Ventas en espera (1)"}).waitFor();
  assert.ok(await quickSearch.evaluate(el=>el.getBoundingClientRect().bottom)<=await quickWaiting.evaluate(el=>el.getBoundingClientRect().top),"Search comes before saved sales on mobile");
  const mobileResume=quickWaiting.getByRole("button",{name:"Recuperar venta",exact:true});
  assert.equal(await mobileResume.getAttribute("data-tone"),"primary");
  assert.equal(await mobileResume.evaluate(el=>getComputedStyle(el).textDecorationLine),"none");
  await mobileResume.click();
  await quickWaiting.waitFor({state:"detached"});
  await quickSale.locator(".pos-mobile-cart button").waitFor();
  const closeSale=quickSale.getByRole("button",{name:"Cerrar nueva venta"});
  await draftSync(salePage);await closeSale.click();
  await quickSale.waitFor({state:"detached"});
  assert.equal(new URL(salePage.url()).pathname,"/");
  await salePage.setViewportSize({width:1280,height:900});
  assert.equal(await launcher.getAttribute("href"),"/ventas");
  assert.equal(await launcher.getByText("Nueva venta",{exact:true}).isVisible(),true);
  assert.equal(await launcher.locator(".pos-sale-cta-plus").count(),0);
  assert.equal(await launcher.evaluate(el=>getComputedStyle(el).fontSize),"24px");
  assert.ok(await launcher.evaluate(el=>el.getBoundingClientRect().height>=92&&el.getBoundingClientRect().height<=108));
  await launcher.click();
  await salePage.waitForURL("**/ventas");
  assert.equal(await quickSale.count(),0);
  await salePage.getByText("50 productos en esta página",{exact:true}).waitFor();
  await salePage.locator("aside").getByRole("heading",{name:"QA product",exact:true}).waitFor();
  const desktopSearch=salePage.getByRole("textbox",{name:"Buscar por nombre o código de barras"});
  const desktopWaiting=salePage.getByRole("region",{name:"Borradores de venta"});
  assert.equal(await desktopWaiting.count(),0,"No waiting section with only active cart on desktop");
  const desktopPark=salePage.locator("aside").getByRole("button",{name:"Poner venta en espera"});
  assert.equal(await desktopPark.getAttribute("title"),"Poner venta en espera");
  assert.equal(await desktopPark.innerText(),"");
  assert.equal(await desktopPark.locator("svg").count(),1);
  const cartHeading=salePage.locator("aside").getByRole("heading",{name:"Carrito",exact:true});
  const clearCart=salePage.locator("aside").getByRole("button",{name:"Vaciar",exact:true});
  const clockBounds=await desktopPark.boundingBox();
  const headingBounds=await cartHeading.boundingBox();
  const clearBounds=await clearCart.boundingBox();
  assert.ok(clockBounds.x+clockBounds.width<=headingBounds.x,"Clock is left of the cart title");
  assert.ok(headingBounds.x+headingBounds.width<=clearBounds.x,"Clear is right of the cart title");
  assert.equal(await salePage.getByText("La venta se registrará y actualizará el inventario",{exact:true}).count(),0);
  await desktopPark.click();
  await desktopWaiting.getByText(/Guardadas en el servidor/).waitFor();
  assert.ok(await desktopSearch.evaluate(el=>el.getBoundingClientRect().bottom)<=await desktopWaiting.evaluate(el=>el.getBoundingClientRect().top),"Search comes before waiting sales on desktop");
  await salePage.getByRole("heading",{name:"Ventas en espera (1)"}).waitFor();
  await draftSync(salePage);
  await salePage.evaluate(()=>{for(const k of Object.keys(localStorage))if(k.startsWith("pos:sale-drafts:"))localStorage.removeItem(k);});
  const af06Remote=await context.newPage();await af06Remote.goto(base+"/ventas");
  await af06Remote.getByRole("heading",{name:"Ventas en espera (1)"}).waitFor();
  assert.equal(await af06Remote.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith("pos:sale-drafts:"))),false);
  await af06Remote.close();
  console.log("PASS AF-06: saved waiting cart survives cleared storage and another page");
  await salePage.reload();
  await salePage.getByRole("heading",{name:"Ventas en espera (1)"}).waitFor();
  const desktopResume=salePage.getByRole("button",{name:"Recuperar venta",exact:true});
  assert.equal(await desktopResume.getAttribute("data-tone"),"primary");
  assert.equal(await desktopResume.evaluate(el=>getComputedStyle(el).textDecorationLine),"none");
  await desktopResume.click();
  await desktopWaiting.waitFor({state:"detached"});
  await salePage.locator("aside").getByRole("heading",{name:"QA product",exact:true}).waitFor();
  await draftSync(salePage);await salePage.reload();
  await salePage.locator("aside").getByRole("heading",{name:"QA product",exact:true}).waitFor();
  await salePage.locator("aside").getByRole("button",{name:"Vaciar",exact:true}).click();
  await salePage.getByRole("region",{name:"Borradores de venta"}).waitFor({state:"detached"});
  // A long queue stays compact but every saved sale remains reachable.
  for(let count=1;count<=4;count++){
    await salePage.getByRole("button",{name:"Agregar",exact:true}).first().click();
    await salePage.locator("aside").getByRole("button",{name:"Poner venta en espera"}).click();
    await desktopWaiting.getByRole("heading",{name:`Ventas en espera (${count})`}).waitFor();
  }
  assert.equal(await desktopWaiting.getByRole("listitem").count(),3);
  const moreWaiting=desktopWaiting.getByRole("button",{name:"Ver todas (+1)",exact:true});
  assert.equal(await moreWaiting.getAttribute("aria-expanded"),"false");
  await moreWaiting.click();
  assert.equal(await desktopWaiting.getByRole("listitem").count(),4);
  await desktopWaiting.getByRole("button",{name:"Mostrar menos",exact:true}).click();
  assert.equal(await desktopWaiting.getByRole("listitem").count(),3);
  for(let count=3;count>=0;count--){
    salePage.once("dialog",dialog=>dialog.accept());
    await desktopWaiting.getByRole("button",{name:/Eliminar venta en espera/}).first().click();
    if(count)await desktopWaiting.getByRole("heading",{name:`Ventas en espera (${count})`}).waitFor();
    else await desktopWaiting.waitFor({state:"detached"});
  }
  console.log("PASS: waiting sales list preview, expansion, collapse and removal");
  console.log("PASS AF-004: quick-sale close, waiting sale, reload, restore and explicit clear");
  // A different branch must never open the first cashier's draft.
  fixtureTier="business-v1";transferFixture=true;
  const draftPage=await context.newPage();await draftPage.setViewportSize({width:1280,height:900});
  await draftPage.addInitScript(({business,branch})=>{localStorage.setItem("active-branch:"+business,branch);localStorage.setItem("mybusiness.pos.sidebar","expanded");},{business,branch});
  await draftPage.goto(base+"/ventas");
  await draftPage.getByRole("button",{name:"Agregar",exact:true}).first().click();
  await draftPage.locator("aside").getByRole("heading",{name:"QA product",exact:true}).waitFor();
  const draftSelector=draftPage.getByRole("combobox",{name:"Sucursal activa"});
  await draftSync(draftPage);await draftSelector.selectOption(secondBranch);
  await draftPage.getByText("Tu carrito está vacío",{exact:true}).waitFor();
  await draftPage.getByRole("button",{name:"Agregar",exact:true}).first().click();
  await draftPage.getByRole("button",{name:"Poner venta en espera"}).click();
  await draftPage.getByRole("heading",{name:"Ventas en espera (1)"}).waitFor();
  await draftSync(draftPage);await draftSelector.selectOption(branch);
  await draftPage.locator("aside").getByRole("heading",{name:"QA product",exact:true}).waitFor();
  await draftPage.getByRole("region",{name:"Borradores de venta"}).waitFor({state:"detached"});
  await draftPage.locator("aside").getByRole("button",{name:"Vaciar",exact:true}).click();
  await draftSync(draftPage);await draftSelector.selectOption(secondBranch);
  await draftPage.getByRole("heading",{name:"Ventas en espera (1)"}).waitFor();
  draftPage.once("dialog",dialog=>dialog.accept());
  await draftPage.getByRole("button",{name:/Eliminar venta en espera/}).click();
  await draftPage.getByRole("region",{name:"Borradores de venta"}).waitFor({state:"detached"});
  await draftSync(draftPage);await draftSelector.selectOption(branch);
  await draftPage.close();fixtureTier="basic-v1";transferFixture=false;
  console.log("PASS AF-004: active and waiting carts isolated across actual branch changes");
  // A second device edited this book. Reload the original workspace before new changes.
  await salePage.reload();await salePage.getByText("50 productos en esta página",{exact:true}).waitFor();
  await salePage.getByText("Tu carrito está vacío",{exact:true}).waitFor();
  // Subsequent single-branch assertions apply only to requests after the branch-switch exercise.
  catalogRequests.length=0;

  const pagination=salePage.getByRole("navigation",{name:"Paginación del catálogo"});
  await pagination.getByRole("button",{name:"Siguiente"}).click();
  await salePage.getByText("6 productos en esta página",{exact:true}).waitFor();
  assert.ok(await salePage.getByText("ZZ extra 55",{exact:true}).isVisible());
  await pagination.getByRole("button",{name:"Anterior"}).click();
  await salePage.getByText("50 productos en esta página",{exact:true}).waitFor();
  const searchCatalog=salePage.getByRole("textbox",{name:"Buscar por nombre o código de barras"});
  await salePage.keyboard.press("F2");
  assert.ok(await searchCatalog.evaluate(el => document.activeElement === el));
  await searchCatalog.fill("ZZ extra 55");
  await salePage.getByText("1 productos en esta página",{exact:true}).waitFor();
  assert.ok(await salePage.getByText("ZZ extra 55",{exact:true}).isVisible());
  assert.ok(catalogRequests.some(r=>r.filter?.includes("ZZ extra 55")&&r.offset===0&&r.limit===51));
  await searchCatalog.fill("");
  await salePage.getByText("50 productos en esta página",{exact:true}).waitFor();
  assert.ok(catalogRequests.some(r=>r.offset===50&&r.limit===51));
  assert.ok(catalogRequests.filter(r=>!r.ids&&!r.exact).every(r=>r.limit===51&&r.branch==="eq."+branch));
  await salePage.getByRole("button",{name:"Agregar",exact:true}).first().click();
  const requestsBeforeSale=catalogRequests.length;
  const payButton=salePage.locator("aside").getByRole("button",{name:/Cobrar/});
  // All provider traffic is intercepted here. No real Point API or sale RPC.
  const pointActions=[];
  const qaUrl="**/api/mercadopago/point/sandbox";
  await salePage.route(qaUrl,async route=>{
    const req=route.request();
    if(req.method()==="GET") return route.fulfill({json:{available:true}});
    const cmd=req.postDataJSON();
    pointActions.push(cmd);
    const approved=cmd.action==="read";
    return route.fulfill({json:{order:{id:"ORDTST"+"A".repeat(26),paymentId:"PAY"+"B".repeat(26),
      amount:"15.00",status:approved?"processed":"created",verifiedSandboxPayment:approved}}});
  });
  tillOpen=false;
  const closedNotice=salePage.waitForEvent("dialog");
  const blockedClick=payButton.click();
  const notice=await closedNotice;
  assert.match(notice.message(),/caja está cerrada/);
  await notice.accept();await blockedClick;
  tillOpen=true;
  await payButton.click();
  const payment=salePage.getByRole("dialog",{name:"Cobrar venta",exact:true});
  const cashField=payment.locator("#pos-cash-amount");
  await cashField.pressSequentially("20,50");
  await payment.getByText("$5.50",{exact:true}).first().waitFor();
  await cashField.fill("2,00");
  await payment.getByText("Falta por recibir",{exact:true}).waitFor();
  await payment.getByText("$13.00",{exact:true}).waitFor();
  await payment.getByRole("button",{name:"Exacto",exact:true}).click();
  assert.equal(await cashField.inputValue(),"15.00");
  await cashField.fill("");
  console.log("PASS: closed till preserves cart, decimal comma cash and change");
  await payment.getByRole("button",{name:"Tarjeta",exact:true}).click();
  assert.equal(await payment.getByRole("button",{name:"Enlace de pago",exact:true}).count(),0);
  await payment.getByText("Herramientas de prueba Point",{exact:true}).click();
  await payment.getByRole("button",{name:/Terminal Point · PRUEBA/}).click();
  const lab=salePage.getByRole("dialog",{name:"Cobro Point de prueba"});
  await lab.getByRole("button",{name:"Enviar cobro de prueba"}).click();
  assert.equal(pointActions[0].amount,"15.00");
  await lab.getByRole("button",{name:"Aprobar",exact:true}).click();
  await lab.getByText("Comprobante Point · SOLO PRUEBA",{exact:true}).waitFor();
  assert.deepEqual(pointActions.map(a=>a.action),["create","simulate","read"]);
  assert.equal(new Set(pointActions.map(a=>a.operation)).size,1);
  assert.equal(saleAttempts.length,0);
  for(const [width,theme] of [[390,"dark"],[768,"light"],[1280,"light"]]){
    await salePage.setViewportSize({width,height:850});
    await salePage.evaluate(theme=>window.dispatchEvent(new CustomEvent("pos-theme-change",{detail:theme})),theme);
    await salePage.waitForFunction(theme=>document.documentElement.dataset.theme===theme,theme);
    assert.ok(await lab.evaluate(el=>el.scrollWidth<=el.clientWidth+1),"Point receipt must fit the dialog");
  }
  await lab.getByRole("button",{name:/Cerrar prueba/}).click();
  await lab.waitFor({state:"detached"});
  await salePage.unroute(qaUrl);
  await salePage.setViewportSize({width:1280,height:900});
  await payButton.click();
  console.log("PASS: Point sandbox receipt, same order, three widths and no sale using synthetic responses");
  await payment.getByLabel("Efectivo recibido").fill("20");
  await salePage.keyboard.press("Escape");
  assert.ok(await payment.isVisible(),"Escape must preserve an edited payment");
  for (const width of [375,768,1366,1920]) {
    await salePage.setViewportSize({width,height:812});
    assert.ok(await payment.evaluate(el => {
      const r = el.getBoundingClientRect();
      return r.top >= -1 && r.bottom <= innerHeight+1 && el.scrollWidth <= el.clientWidth+1;
    }), "Payment fits viewport "+width);
    assert.ok(await payment.evaluate(el=>{const body=el.querySelector("[data-dialog-scroll]"),footer=el.querySelector("footer"),header=el.querySelector("header");if(!body||!footer||!header)return false;const before=footer.getBoundingClientRect().top;body.scrollTop=body.scrollHeight;return getComputedStyle(el).overflowY==="hidden"&&getComputedStyle(body).overflowY==="auto"&&Math.abs(footer.getBoundingClientRect().top-before)<1&&header.getBoundingClientRect().bottom<=body.getBoundingClientRect().top+1;}),"Checkout uses internal scrolling and a fixed footer");
  }
  await salePage.setViewportSize({width:1280,height:900});
  await payment.getByRole("button",{name:"Cancelar",exact:true}).focus();
  await salePage.keyboard.press("Tab");
  assert.ok(await payment.evaluate(el => el.contains(document.activeElement) || document.activeElement === document.body));
  await salePage.keyboard.press("Tab");
  assert.ok(await payment.evaluate(el => el.contains(document.activeElement)));
  console.log("PASS: keyboard search, payment focus, dirty dismissal and responsive dialog");
  const confirmQuoteButton=payment.getByRole("button",{name:"Confirmar cobro",exact:true});
  const manualDiscount=payment.getByRole("spinbutton",{name:"Descuento manual",exact:true});
  assert.equal(await manualDiscount.count(),0);
  await payment.getByRole("button",{name:"Agregar descuento"}).click();
  const quoteBeforeBurst=quoteAttempts.length;
  // Three actual input edits within the debounce window.
  await manualDiscount.fill("1");
  await manualDiscount.fill("2");
  await manualDiscount.fill("3");
  assert.equal(await confirmQuoteButton.isDisabled(),true);
  await payment.getByText("Calculando promociones…",{exact:true}).waitFor({state:"hidden"});
  assert.equal(quoteAttempts.length-quoteBeforeBurst,1,"rapid discount edits should produce one RPC");
  assert.equal(quoteAttempts.at(-1).p_manual_value,3);
  assert.equal(await confirmQuoteButton.isEnabled(),true);
  await manualDiscount.fill("3.0");
  await salePage.waitForTimeout(350);
  assert.equal(quoteAttempts.length-quoteBeforeBurst,1,"identical normalized discount must not requote");
  await manualDiscount.fill("101");
  assert.equal(await confirmQuoteButton.isDisabled(),true);
  await salePage.waitForTimeout(350);
  assert.equal(quoteAttempts.length-quoteBeforeBurst,1,"invalid discount must not issue a quote");
  await manualDiscount.fill("3");
  await payment.getByText("Calculando promociones…",{exact:true}).waitFor({state:"hidden"});
  assert.equal(quoteAttempts.length-quoteBeforeBurst,2,"returning from invalid input requires a fresh quote");
  await manualDiscount.fill("");
  await confirmQuoteButton.click();
  assert.equal(quoteAttempts.length-quoteBeforeBurst,3,"clearing discount requires a fresh quote");
  console.log("PASS: quote debounce, normalized deduplication, invalidation and checkout guard");
  const completed=salePage.getByRole("dialog",{name:"Venta completada",exact:true});
  await completed.getByText("QA-CHECKOUT",{exact:true}).waitFor();
  assert.equal(saleAttempts.length,1);
  assert.equal(saleAttempts[0].p_paid_amount,20);
  assert.equal(saleAttempts[0].p_expected_total,15);
  assert.deepEqual(saleAttempts[0].p_items,[{product_id:product,quantity:1}]);
  await completed.getByRole("button",{name:"Nueva venta",exact:true}).click();
  await completed.waitFor({state:"detached"});
  await salePage.getByText("Stock: 1 pieza",{exact:true}).waitFor();
  const postSaleRequests=catalogRequests.slice(requestsBeforeSale);
  assert.ok(postSaleRequests.some(r=>r.ids==="in.("+product+")"&&r.branch==="eq."+branch));
  assert.equal(postSaleRequests.filter(r=>!r.ids).length,0,"checkout must not reload the catalog");
  console.log("PASS: server-side catalog search, pagination and selective stock refresh");
  console.log("PASS: checkout through separated payment and completed ticket dialogs");
  // AF-005: no sale or cart consumption while a manual payment needs approval.
  // Availability changes the UI, never submits a charge by selecting a method.
  await salePage.getByRole("button",{name:"Agregar",exact:true}).first().click();
  pointFixture="QA-POINT";linkFixture=true;
  await payButton.click();
  await payment.getByRole("button",{name:"Tarjeta",exact:true}).click();
  await payment.getByRole("button",{name:"Terminal Point",exact:true}).waitFor();
  assert.equal(await payment.getByRole("button",{name:"Terminal Point",exact:true}).getAttribute("aria-pressed"),"true");
  await payment.getByRole("button",{name:"Enlace de pago",exact:true}).click();
  await payment.getByRole("button",{name:"Generar enlace de pago",exact:true}).waitFor();
  assert.equal(await payment.locator("footer").getByRole("button",{name:"Generar enlace de pago",exact:true}).count(),1);
  assert.equal(saleAttempts.length,1);
  await payment.getByRole("button",{name:"Cancelar",exact:true}).click();
  pointFixture=null;
  await payButton.click();
  await payment.getByRole("button",{name:"Tarjeta",exact:true}).click();
  await payment.getByRole("button",{name:"Generar enlace de pago",exact:true}).waitFor();
  assert.equal(await payment.getByRole("button",{name:"Terminal Point",exact:true}).count(),0);
  await payment.getByRole("button",{name:"Cancelar",exact:true}).click();
  linkFixture=false;
  await salePage.locator("aside").getByRole("button",{name:"Vaciar",exact:true}).click();
  manualPolicyFixture=true;
  await salePage.getByRole("button",{name:"Agregar",exact:true}).first().click();
  await payButton.click();
  await payment.getByRole("button",{name:"Tarjeta",exact:true}).click();
  const refInput=payment.getByRole("textbox",{name:/Referencia Tarjeta/});
  await payment.getByText(/Se requiere autorización de otro administrador/).waitFor();
  const manualConfirm=payment.getByRole("button",{name:/Confirmar pago/});
  assert.equal(await manualConfirm.isDisabled(),true);
  await refInput.fill("QA-AUTH-005");
  salePage.once("dialog",dialog=>dialog.accept());
  await manualConfirm.click();
  await manualConfirm.waitFor();
  await salePage.waitForFunction(()=>[...document.querySelectorAll("button")].some(b=>b.textContent?.includes("Confirmar pago")&&!b.disabled));
  assert.equal(manualApprovalAttempts.at(-1).p_manual_payment_meta.card.reference,"QA-AUTH-005");
  assert.equal(saleAttempts.length,1);
  await payment.getByRole("button",{name:"Cancelar",exact:true}).click();
  await salePage.locator("aside").getByRole("heading",{name:"QA product",exact:true}).waitFor();
  await salePage.locator("aside").getByRole("button",{name:"Vaciar",exact:true}).click();
  manualPolicyFixture=false;
  console.log("PASS AF-005: mandatory reference, approval request and no sale before approval");
  // Lose the response after the server commits, then erase the browser backup.
  loseSaleResponse=true;
  await salePage.getByRole("button",{name:"Agregar",exact:true}).first().click();
  await payButton.click();
  await payment.getByPlaceholder("0.00").fill("20");
  salePage.on("dialog",dialog=>dialog.accept());
  await payment.getByRole("button",{name:"Confirmar cobro",exact:true}).click();
  const pendingDialog=salePage.getByRole("alertdialog",{name:"Venta por confirmar"});
  await salePage.getByRole("status",{name:"Venta pendiente propia"}).getByRole("button",{name:"Recuperar",exact:true}).click();
  await pendingDialog.getByRole("button",{name:"Recuperar ticket"}).waitFor();
  assert.equal(saleAttempts.length,2);
  const recoveryId=saleAttempts.at(-1).p_client_operation_id;
  await salePage.evaluate(()=>{for(const k of Object.keys(localStorage))if(k.startsWith("pos:web-sale:"))localStorage.removeItem(k);});
  await salePage.reload();
  await salePage.getByRole("status",{name:"Venta pendiente propia"}).getByRole("button",{name:"Recuperar",exact:true}).click();
  await pendingDialog.getByRole("button",{name:"Recuperar ticket"}).click();
  await completed.getByText("QA-CHECKOUT",{exact:true}).waitFor();
  assert.equal(saleAttempts.length,2,"server recovery must not execute a second sale");
  assert.equal(recoveryJournal.get(recoveryId).ack,true);
  assert.equal(entries(serverDraft(scopeFor(branch)).book).some(d=>d.id===recoveryId),false,"submitted draft must not reappear");
  console.log("PASS: lost sale response, cleared local storage, server UUID recovery and one commit");
  await salePage.close();
  // POS-007: exercise the real shared cart on both viewport sizes. No payment is submitted.
  kgFixture=true;
  const kgPage=await context.newPage();await kgPage.setViewportSize({width:1280,height:900});
  await kgPage.goto(base+"/ventas");
  // The workspace is keyed by authenticated business, user and branch. Wait for
  // the first real catalog page, not just the textbox of a transient workspace.
  await kgPage.getByText("50 productos en esta página",{exact:true}).waitFor();
  await kgPage.getByRole("heading",{name:"QA product",exact:true}).waitFor();
  const kgSearch=kgPage.getByRole("textbox",{name:"Buscar por nombre o código de barras"});
  const kgSearchResponse=kgPage.waitForResponse(response=>{
    const url=new URL(response.url());
    return url.origin===api && url.pathname==="/rest/v1/branch_inventory" &&
      url.searchParams.get("branch_id")==="eq."+branch &&
      url.searchParams.get("product.or")?.includes("QA granel");
  });
  await kgSearch.fill("QA granel");
  const kgResponse=await kgSearchResponse;
  assert.ok(kgResponse.ok(),"AUD-001: catalog search must succeed");
  const kgRows=await kgResponse.json();
  assert.deepEqual(kgRows.map(r=>({id:r.product.id,name:r.product.name,unit:r.product.sale_unit,stock:r.stock})),
    [{id:kgProduct,name:"QA granel",unit:"kg",stock:2}],"AUD-001: search must return the synthetic kg product with stock");
  await kgPage.getByText("1 productos en esta página",{exact:true}).waitFor();
  assert.equal(await kgSearch.inputValue(),"QA granel");
  const kgHeading=kgPage.getByRole("heading",{name:"QA granel",exact:true});
  await kgHeading.waitFor();
  const kgCard=kgHeading.locator("../../..");
  await kgCard.getByText("Stock: 2.000 kg",{exact:true}).waitFor();
  await kgCard.getByRole("button",{name:"Agregar",exact:true}).click();
  console.log("PASS: AUD-001 synthetic kg catalog response, search and stock rendering");
  const desktop=kgPage.locator("aside").filter({has:kgPage.getByRole("heading",{name:"Carrito",exact:true})});
  const kgInput=desktop.getByRole("textbox",{name:"Cantidad de QA granel (kg)"});
  const desktopPay=desktop.getByRole("button",{name:/Cobrar/});
  const kgSaleCountBefore=saleAttempts.length;
  const kgQuoteStart=quoteAttempts.length;
  await desktopPay.waitFor();await kgPage.waitForFunction(()=>[...document.querySelectorAll("aside button")].some(b=>b.textContent.includes("Cobrar")&&!b.disabled));
  await kgInput.fill("1.900");
  assert.ok(await desktop.getByLabel("Aumentar cantidad de QA granel").isDisabled());
  assert.ok(await kgCard.getByRole("button",{name:"Ajusta el peso en el carrito"}).isDisabled());
  await desktop.getByText(/Quedan 0.100 kg/).waitFor();
  await kgInput.fill("3.500");await kgInput.press("Tab");
  assert.equal(await kgInput.inputValue(),"3.500");assert.equal(await desktopPay.isDisabled(),true);
  await desktop.getByText("Existencias insuficientes. Disponible: 2.000 kg.",{exact:true}).waitFor();
  await kgInput.fill("1.500");await kgPage.waitForFunction(()=>[...document.querySelectorAll("aside button")].some(b=>b.textContent.includes("Cobrar")&&!b.disabled));
  await kgInput.fill("0.0001");assert.equal(await desktopPay.isDisabled(),true);
  await kgPage.setViewportSize({width:390,height:844});
  await kgPage.getByRole("button",{name:/Corrige las cantidades/}).click();
  const mobileInput=kgPage.getByRole("textbox",{name:"Cantidad de QA granel (kg)"}).filter({visible:true});
  const mobilePay=kgPage.getByRole("button",{name:/Cobrar/}).filter({visible:true});
  assert.equal(await mobileInput.inputValue(),"0.0001");
  await mobileInput.fill("3");await mobileInput.press("Tab");
  assert.equal(await mobileInput.inputValue(),"3");assert.equal(await mobilePay.isDisabled(),true);
  await mobileInput.fill("0.500");
  await kgPage.waitForFunction(()=>[...document.querySelectorAll("button")].some(b=>b.textContent.includes("Cobrar")&&!b.disabled&&b.getBoundingClientRect().width>0));
  assert.equal(await mobilePay.isDisabled(),false);
  await mobileInput.fill("");assert.equal(await mobilePay.isDisabled(),true);
  assert.ok(quoteAttempts.slice(kgQuoteStart).some(q=>q.p_items.some(i=>i.product_id===kgProduct&&i.quantity===1.5)),"AUD-001: valid desktop decimal must reach quote RPC");
  assert.ok(quoteAttempts.slice(kgQuoteStart).some(q=>q.p_items.some(i=>i.product_id===kgProduct&&i.quantity===0.5)),"AUD-001: valid mobile decimal must reach quote RPC");
  assert.equal(saleAttempts.length,kgSaleCountBefore,"AUD-001: validation must not register a sale");
  await kgPage.getByRole("button",{name:"Vaciar carrito",exact:true}).click();
  assert.equal(await mobileInput.count(),0);
  await draftSync(kgPage);await kgPage.close();kgFixture=false;
  console.log("PASS: POS-007 invalid quantity persists after blur and resize; checkout blocks until corrected");
  console.log("PASS: mobile quick sale opens and closes on the dashboard; desktop still navigates to sales");
  const historyPage=await context.newPage();
  await historyPage.goto(base+"/historial");
  await historyPage.getByText("QA-V-50",{exact:true}).waitFor({timeout:45000});
  assert.equal(await historyPage.getByText("QA-V-51",{exact:true}).count(),0);
  await historyPage.getByRole("button",{name:"Siguiente",exact:true}).click();
  await historyPage.getByText("QA-V-51",{exact:true}).waitFor();
  assert.equal(await historyPage.getByText("QA-V-50",{exact:true}).count(),0);
  assert.equal(await historyPage.getByRole("button",{name:"Siguiente",exact:true}).isDisabled(),true);
  await historyPage.getByRole("button",{name:"Anterior",exact:true}).click();
  await historyPage.getByText("QA-V-50",{exact:true}).waitFor();
  quoteReturnFixture=true;
  await historyPage.getByText("QA-V-50",{exact:true}).click();
  const saleDetail=historyPage.getByRole("dialog",{name:"QA-V-50",exact:true});
  await saleDetail.getByRole("button",{name:"Registrar devolución",exact:true}).click();
  const quoteDialog=historyPage.getByRole("dialog",{name:"Registrar devolución",exact:true});
  const quoteInputs=quoteDialog.getByLabel(/Cantidad a devolver de/);
  failReturnQuote=true;
  await quoteInputs.nth(0).fill("0.5");
  await quoteDialog.getByText("QA cotización no disponible",{exact:false}).waitFor();
  assert.equal(await quoteDialog.getByRole("button",{name:"Continuar",exact:true}).isDisabled(),true);
  await quoteDialog.getByRole("button",{name:"Reintentar cotización"}).click();
  await quoteDialog.getByText("$5.03",{exact:true}).first().waitFor();
  await quoteInputs.nth(1).fill("0.5");
  await quoteDialog.getByText("$10.06",{exact:true}).waitFor();
  assert.equal(await quoteDialog.getByText("$5.03",{exact:true}).count(),2);
  await quoteDialog.getByRole("button",{name:"Continuar",exact:true}).click();
  const quoteConfirm=historyPage.getByRole("dialog",{name:"Revisa antes de continuar",exact:true});
  await quoteConfirm.getByText("$10.06",{exact:true}).waitFor();
  assert.equal(await quoteConfirm.getByText("$5.03",{exact:true}).count(),2);
  await quoteConfirm.getByRole("button",{name:"Regresar",exact:true}).click();
  await quoteDialog.getByRole("button",{name:"Cancelar",exact:true}).click();
  await saleDetail.getByRole("button",{name:"Cerrar",exact:true}).click();
  assert.equal(returnAttempts.length,0);
  quoteReturnFixture=false;af08Fixture=true;
  await historyPage.getByText("QA-V-50",{exact:true}).click();
  await saleDetail.getByRole("button",{name:"Registrar devolución",exact:true}).click();
  await quoteDialog.getByLabel(/Cantidad a devolver de/).fill("1");
  await quoteDialog.getByRole("radio",{name:"Personalizada",exact:true}).check();
  const cashRefund=quoteDialog.getByRole("textbox",{name:/Reembolso en efectivo/}),cardRefund=quoteDialog.getByRole("textbox",{name:/Reembolso en tarjeta/});
  await cashRefund.fill("101");await cardRefund.fill("49");
  assert.equal(await quoteDialog.getByRole("button",{name:"Continuar",exact:true}).isDisabled(),true);
  await cashRefund.fill("0");await cardRefund.fill("150");
  await quoteDialog.getByRole("button",{name:"Continuar",exact:true}).click();
  await quoteConfirm.getByText("Tarjeta: $150.00",{exact:true}).waitFor();
  await quoteConfirm.getByText(/Distribución personalizada autorizada/).waitFor();
  assert.equal(await quoteConfirm.getByText(/Efectivo: /).count(),0);
  await quoteConfirm.getByRole("button",{name:"Regresar",exact:true}).click();
  await quoteDialog.getByRole("button",{name:"Cancelar",exact:true}).click();await saleDetail.getByRole("button",{name:"Cerrar",exact:true}).click();
  af08Fixture=false;console.log("PASS AF-08: custom allocation, invalid original limit, exact quote and card-only confirmation");
  await historyPage.getByText("QA-V-50",{exact:true}).click();
  console.log("PASS: UD-003 server quote failure blocks continuation, retry, per-line cents and exact confirmation total");
  await saleDetail.getByRole("button",{name:"Registrar devolución",exact:true}).click();
  const saleReturn=historyPage.getByRole("dialog",{name:"Registrar devolución",exact:true});
  const returnField=saleReturn.getByLabel(/Cantidad a devolver de/);
  for(const raw of ["9","1.5","-1"]){
    await returnField.fill(raw);
    assert.equal(await returnField.inputValue(),raw);
    assert.equal(await returnField.getAttribute("aria-invalid"),"true");
    assert.ok(await saleReturn.getByRole("button",{name:"Continuar",exact:true}).isDisabled());
  }
  await returnField.fill("1");
  await saleReturn.getByRole("button",{name:"Continuar",exact:true}).click();
  const confirmReturn=historyPage.getByRole("dialog",{name:"Revisa antes de continuar",exact:true});
  await confirmReturn.locator("textarea").fill("QA refactor");
  loseReturnResponse=true;
  await confirmReturn.getByRole("button",{name:"Confirmar devolución",exact:true}).click();
  await confirmReturn.waitFor({state:"detached"});
  assert.equal(returnAttempts.length,1);
  assert.equal(returnAttempts[0].p_reason,"QA refactor");
  assert.deepEqual(returnAttempts[0].p_items,[{sale_item_id:confirmedItemId,quantity:1}]);
  await saleDetail.getByText("Operación registrada correctamente",{exact:true}).waitFor();
  await historyPage.evaluate(()=>localStorage.clear());await historyPage.reload();
  await historyPage.getByText("QA-V-50",{exact:true}).click();
  await saleDetail.getByRole("button",{name:"Entendido, conciliar"}).click();
  await saleDetail.getByText("Esta venta no tiene productos disponibles para devolución.",{exact:true}).waitFor();
  assert.equal(returnAttempts.length,1,"reload must not register another partial return");
  await saleDetail.getByRole("button",{name:"Cerrar",exact:true}).click();
  await historyPage.close();
  console.log("PASS: sale return recovery after lost response and deleted browser storage");
  // Administrative paging and audited supervisor form (SQL tests validate permissions and money).
  reconciliationFixture=true;
  const reconcilePage=await context.newPage();await reconcilePage.goto(base+"/ventas");
  await reconcilePage.getByRole("heading",{name:"Nueva venta",exact:true}).waitFor();
  assert.equal(await reconcilePage.getByRole("region",{name:"Conciliación de ventas"}).count(),0);
  assert.equal(await reconcilePage.getByRole("status",{name:"Venta pendiente propia"}).count(),0);
  await reconcilePage.goto(base+"/historial");
  await reconcilePage.getByText("QA-V-50",{exact:true}).waitFor({timeout:45000});
  await reconcilePage.getByRole("button",{name:/Conciliación/}).click();
  await reconcilePage.getByRole("heading",{name:"Conciliación de ventas",exact:true}).waitFor();
  const reconciliation=reconcilePage.getByRole("region",{name:"Conciliación de ventas"});
  assert.equal(await reconciliation.getByLabel("Filtrar cajero").count(),0);
  await reconciliation.getByRole("button",{name:"Filtros",exact:true}).click();
  await reconciliation.getByLabel("Filtrar cajero").waitFor();
  await reconciliation.getByRole("button",{name:"Filtros",exact:true}).click();
  await reconciliation.getByText("1–25 de 131",{exact:true}).waitFor();
  for(let i=0;i<5;i++)await reconciliation.getByRole("button",{name:"Siguiente",exact:true}).click();
  await reconciliation.getByText("126–131 de 131",{exact:true}).waitFor();
  await reconciliation.getByLabel("Buscar folio").fill("QA-REC-130");
  await reconciliation.getByText("Folio: QA-REC-130",{exact:true}).waitFor();
  await reconciliation.getByRole("button",{name:"Conciliar como supervisor"}).click();
  const resolution=reconciliation.getByRole("region",{name:"Conciliación excepcional"});
  await resolution.getByLabel("Resultado de la verificación").selectOption("reject_unpaid");
  await resolution.getByLabel("Motivo",{exact:true}).fill("Prueba de conciliación");
  await resolution.getByLabel(/Evidencia de verificación/).fill("Pago no recibido, caja revisada");
  assert.equal(await resolution.getByRole("button",{name:"Rechazar sin pago"}).isDisabled(),true);
  await resolution.getByRole("checkbox").check();await resolution.getByRole("button",{name:"Rechazar sin pago"}).click();
  await resolution.waitFor({state:"hidden"});assert.equal(supervisorRequests.length,1);
  await reconcilePage.getByRole("button",{name:"Ventas registradas",exact:true}).click();
  await reconcilePage.getByText("QA-V-50",{exact:true}).waitFor();
  await reconcilePage.setViewportSize({width:390,height:844});
  await reconcilePage.getByRole("button",{name:/Conciliación/}).click();
  await reconciliation.getByLabel("Buscar folio").waitFor();
  assert.ok(await reconcilePage.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),"mobile reconciliation must not overflow");
  await reconcilePage.close();reconciliationFixture=false;
  console.log("PASS: 131 pending sales, pagination, folio filter and supervisor evidence");
  // The transfer can be recovered even if the browser loses every local reference.
  fixtureTier="business-v1";transferFixture=true;
  const transferPage=await context.newPage();await transferPage.goto(base+"/transferencias");
  await transferPage.getByRole("button",{name:"+ Nueva transferencia",exact:true}).click();
  const transferDialog=transferPage.getByRole("dialog",{name:"Nueva transferencia"});
  await transferDialog.getByRole("button",{name:"Agregar",exact:true}).first().click();
  await transferDialog.locator("select").selectOption(secondBranch);
  await transferDialog.getByRole("button",{name:"Enviar transferencia",exact:true}).click();
  await transferDialog.getByText("Operación registrada correctamente",{exact:true}).waitFor();
  await transferPage.evaluate(()=>localStorage.clear());await transferPage.reload();
  await transferPage.getByRole("button",{name:"Entendido, conciliar"}).click();
  await transferPage.getByText("Transferencia enviada correctamente. El inventario quedó en tránsito.",{exact:true}).waitFor();
  assert.equal(transferCommits,1);assert.equal(transferAttempts.length,1);assert.equal(transferStock,99);
  await transferPage.close();transferFixture=false;fixtureTier="basic-v1";
  console.log("PASS: transfer response lost, server recovery and one stock movement");
  const page=await context.newPage();
  await page.addInitScript(()=>Object.defineProperty(navigator,"locks",{configurable:true,value:undefined}));
  await page.goto(base+"/compras");
  const row1=page.getByRole("button",{name:/QA-CANCEL/});
  await row1.waitFor({timeout:45000});
  // Both themes share typography and geometry; the light shell keeps its original navy.
  for (const theme of ["light", "dark"]) {
    await page.evaluate(theme => window.dispatchEvent(new CustomEvent("pos-theme-change", {detail:theme})), theme);
    await page.waitForFunction(theme => document.documentElement.dataset.theme === theme, theme);
    const styles = await page.evaluate(() => ({
      font: getComputedStyle(document.body).fontFamily,
      numbers: getComputedStyle(document.body).fontVariantNumeric,
      sidebar: getComputedStyle(document.querySelector(".pos-sidebar")).backgroundColor,
      root: getComputedStyle(document.documentElement).getPropertyValue("--background").trim().toLowerCase(),
    }));
    assert.match(styles.font, /inter/i);
    assert.equal(styles.numbers, "tabular-nums");
    assert.equal(styles.sidebar, theme === "light" ? "rgb(17, 27, 43)" : "rgb(19, 22, 26)");
    assert.equal(styles.root, theme === "light" ? "#f5f7f8" : "#0d0f12");
  }
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("pos-theme-change", {detail:"light"})));
  console.log("PASS: shared typography and preserved light/dark palettes");
  await row1.click();
  await page.getByRole("button",{name:"Cancelar compra",exact:true}).click();
  await page.getByRole("heading",{name:"¿Cancelar esta compra?"}).waitFor();
  await page.getByRole("button",{name:"Volver",exact:true}).click();
  assert.equal(cancellations.length,0);
  await page.getByRole("button",{name:"Cancelar compra",exact:true}).click();
  await page.getByRole("button",{name:"Sí, cancelar",exact:true}).click();
  await page.getByRole("heading",{name:"¿Cancelar esta compra?"}).waitFor({state:"hidden"});
  await page.getByRole("button",{name:"Cerrar",exact:true}).click();
  await page.getByRole("button",{name:/QA-CANCEL.*Cancelada/s}).waitFor();
  assert.deepEqual(cancellations,[purchases[0].id]);
  await page.getByRole("button",{name:/QA-CLOSED/}).click();
  await page.getByRole("button",{name:"Cancelar compra",exact:true}).click();
  await page.getByRole("button",{name:"Sí, cancelar",exact:true}).click();
  await page.getByRole("alert").filter({hasText:"caja cerrada"}).waitFor();
  await page.getByRole("button",{name:"Volver",exact:true}).click();
  await page.getByRole("button",{name:"Cerrar",exact:true}).click();
  await page.getByRole("button",{name:/QA-CLOSED.*Completada/s}).waitFor();
  assert.deepEqual(cancellations,[purchases[0].id,purchases[1].id]);
  console.log("PASS: browser auth guard, cancel confirmation, success, failure and preserved status");
  await page.getByRole("button",{name:/Nueva compra/}).first().click();
  await page.getByPlaceholder("Nombre o código de barras").fill("QA kg rápido");
  await page.getByRole("button",{name:"+ Crear nuevo producto",exact:true}).click();
  const quickDialog=page.getByRole("dialog",{name:"Nuevo producto"});
  await quickDialog.getByLabel("Unidad de medida").selectOption("kg");
  await quickDialog.getByLabel("Cantidad a recibir").fill("0.500");
  await quickDialog.getByRole("button",{name:"Crear producto",exact:true}).click();
  await quickDialog.waitFor({state:"hidden"});
  const kgQuantity=page.getByRole("textbox",{name:"Cantidad de QA kg rápido (kg)"});
  assert.equal(await kgQuantity.inputValue(),"0.5");
  await kgQuantity.fill("2.750");
  assert.equal(await kgQuantity.inputValue(),"2.750");
  await page.getByPlaceholder("Nombre o código de barras").fill("QA pieza rápida");
  await page.getByRole("button",{name:"+ Crear nuevo producto",exact:true}).click();
  assert.equal(await quickDialog.getByLabel("Unidad de medida").inputValue(),"piece");
  await quickDialog.getByLabel("Cantidad a recibir").fill("0.5");
  assert.equal(await quickDialog.getByRole("button",{name:"Crear producto",exact:true}).isDisabled(),true);
  await quickDialog.getByLabel("Cantidad a recibir").fill("3");
  await quickDialog.getByRole("button",{name:"Crear producto",exact:true}).click();
  await quickDialog.waitFor({state:"hidden"});
  const pieceQuantity=page.getByRole("textbox",{name:"Cantidad de QA pieza rápida (piezas)"});
  await pieceQuantity.fill("1.5");
  const register=page.getByRole("button",{name:"Registrar compra",exact:true});
  assert.equal(await register.isDisabled(),true);
  await pieceQuantity.fill("3");
  assert.deepEqual(quickProductAttempts.map(a=>a.p_sale_unit),["kg","piece"]);
  await register.click();
  const pendingPurchase=page.getByRole("region",{name:"Operación de compra pendiente"});
  await pendingPurchase.waitFor();
  await page.getByText("Resultado incierto.",{exact:false}).waitFor();
  await page.evaluate(()=>localStorage.clear());await page.reload();
  await pendingPurchase.waitFor({timeout:45000});
  assert.equal(await page.getByRole("button",{name:/Nueva compra/}).first().isDisabled(),true);
  await pendingPurchase.getByRole("button",{name:"Entendido, conciliar"}).click();
  await page.getByText("Compra registrada correctamente:",{exact:false}).waitFor();
  assert.equal(purchaseAttempts.length,1,"a committed purchase must not run again");
  assert.equal(purchaseReceipts.size,1);
  assert.deepEqual(purchaseAttempts[0].p_items.map(i=>[i.product_id,i.quantity]),[[quickKg,2.75],[quickPiece,3]]);
  assert.ok(purchaseAttempts[0].p_items.every(i=>Number.isFinite(i.expected_subtotal)));
  console.log("PASS: POS-006 quick creation, both units, decimal kg and integer pieces");
  await pendingPurchase.waitFor({state:"hidden"});
  console.log("PASS: lost purchase response, erased browser storage, same UUID and no Web Locks");
  // AF-003: real route, same mounted controller, deliberately out-of-order responses.
  fixtureTier="business-v1";transferFixture=true;branchPurchaseFixture=true;
  const switchPage=await context.newPage();
  await switchPage.addInitScript(({business,branch})=>{localStorage.setItem("active-branch:"+business,branch);localStorage.setItem("mybusiness.pos.sidebar","expanded");},{business,branch});
  function holdRead(id){heldBranch=id;return new Promise(resolve=>{onHeldBranchRead=resolve;});}
  let started=holdRead(branch);
  await switchPage.goto(base+"/compras");
  await started;
  const selector=switchPage.getByRole("combobox",{name:"Sucursal activa"});
  const newPurchase=switchPage.getByRole("button",{name:"+ Nueva compra",exact:true});
  await selector.waitFor();
  assert.equal(await newPurchase.isDisabled(),true);
  await selector.selectOption(secondBranch);
  await switchPage.getByRole("button",{name:/QA-BRANCH-B/}).waitFor();
  releaseBranchRead(); // A's old response arrives after B is already visible.
  await switchPage.waitForTimeout(250);
  assert.equal(await switchPage.getByRole("button",{name:/QA-BRANCH-A/}).count(),0);
  await selector.selectOption(branch);
  await switchPage.getByRole("button",{name:/QA-BRANCH-A/}).waitFor();
  await newPurchase.click();
  await switchPage.getByPlaceholder("Nombre o código de barras").fill("QA product");
  await switchPage.getByRole("button",{name:/QA product.*Stock actual/s}).click();
  await switchPage.getByPlaceholder("Ej. Compra semanal").fill("BORRADOR SUCURSAL A");
  await switchPage.getByRole("radio",{name:/Efectivo de caja/}).check();
  started=holdRead(secondBranch);
  // Dispatch the real selector change even while the purchase overlay covers the sidebar.
  await selector.evaluate((el,id)=>{el.value=id;el.dispatchEvent(new Event("change",{bubbles:true}));},secondBranch);
  await started;
  assert.equal(await newPurchase.isDisabled(),true);
  await switchPage.getByRole("button",{name:"Registrar compra",exact:true}).waitFor({state:"hidden"});
  assert.equal(await switchPage.getByRole("button",{name:/QA-BRANCH-A/}).count(),0);
  releaseBranchRead();
  await switchPage.getByRole("button",{name:/QA-BRANCH-B/}).waitFor();
  await newPurchase.click();
  assert.equal(await switchPage.getByPlaceholder("Ej. Compra semanal").inputValue(),"");
  assert.equal(await switchPage.getByRole("radio",{name:/Efectivo de caja/}).isDisabled(),true);
  assert.equal(await switchPage.getByRole("radio",{name:/No afectar caja/}).isChecked(),true);
  assert.equal(await switchPage.getByRole("button",{name:"Registrar compra",exact:true}).isDisabled(),true);
  await switchPage.getByPlaceholder("Nombre o código de barras").fill("QA product");
  await switchPage.getByRole("button",{name:/QA product B.*Stock actual/s}).waitFor();
  assert.equal(await switchPage.getByRole("button",{name:/QA product Stock actual/s}).count(),0);
  assert.equal(purchaseAttempts.length,1,"switching branches must not submit the discarded draft");
  await switchPage.close();branchPurchaseFixture=false;transferFixture=false;fixtureTier="basic-v1";
  await page.evaluate(({business,branch})=>localStorage.setItem("active-branch:"+business,branch),{business,branch});
  console.log("PASS AF-003: stale branch response, blocked transition, discarded draft and isolated catalog/cash");
  // Compare actual primary actions, including the budget's dialog save buttons.
  await page.emulateMedia({reducedMotion:"reduce"});
  const budgetPage = await context.newPage();
  await budgetPage.emulateMedia({reducedMotion:"reduce"});
  await budgetPage.goto(base+"/mi-presupuesto");
  const movement = budgetPage.getByRole("button",{name:/Nuevo movimiento/});
  await movement.waitFor({timeout:45000});
  const hero = budgetPage.getByRole("region",{name:"Disponibilidad del periodo"});
  await hero.waitFor();
  assert.equal(await hero.getByText("Balance de ingresos y gastos").count(),1);
  await budgetPage.getByRole("button",{name:"Metas",exact:true}).click();
  await budgetPage.getByRole("button",{name:"Crear mi primera meta"}).waitFor();
  await budgetPage.getByRole("button",{name:"Tarjetas",exact:true}).click();
  await budgetPage.getByRole("button",{name:"Agregar tarjeta",exact:true}).waitFor();
  await budgetPage.getByRole("button",{name:"Historial",exact:true}).click();
  await budgetPage.getByRole("searchbox",{name:"Buscar movimientos"}).fill("prueba");
  await budgetPage.getByRole("heading",{name:"Sin movimientos",exact:true}).waitFor();
  await budgetPage.getByRole("button",{name:"Inicio",exact:true}).click();
  await hero.waitFor();
  const purchase = page.getByRole("button",{name:/Nueva compra/}).first();
  const ink = locator => locator.evaluate(el => {
    const css = getComputedStyle(el);
    return [css.backgroundColor,css.color];
  });
  for (const theme of ["light","dark"]) {
    for (const p of [page,budgetPage]) {
      await p.evaluate(theme => window.dispatchEvent(new CustomEvent("pos-theme-change",{detail:theme})),theme);
      await p.waitForFunction(theme => document.documentElement.dataset.theme===theme,theme);
      await p.mouse.move(0,0);
    }
    const heroInk = await ink(hero);
    const palette = theme === "light" ? ["rgb(22, 59, 87)","rgb(255, 255, 255)"] : ["rgb(27, 49, 71)","rgb(245, 249, 252)"];
    assert.deepEqual(heroInk,palette);
    const expectedAccent = theme === "light" ? "rgb(30, 86, 123)" : "rgb(36, 71, 100)";
    const expectedMuted = theme === "light" ? "rgb(215, 230, 242)" : "rgb(199, 215, 229)";
    const checkHero = async locator => {
      assert.deepEqual(await ink(locator),palette);
      const visual = await locator.evaluate(el => ({
        gradient: getComputedStyle(el).backgroundImage,
        muted: getComputedStyle(el.querySelector("small")).color,
      }));
      assert.ok(visual.gradient.includes(expectedAccent), visual.gradient);
      assert.equal(visual.muted,expectedMuted);
    };
    await checkHero(hero);
    await budgetPage.getByRole("button",{name:"Metas",exact:true}).click();
    await checkHero(budgetPage.locator(".goal-hero"));
    await budgetPage.getByRole("button",{name:"Inicio",exact:true}).click();
    await budgetPage.mouse.move(0,0);
    const spending = budgetPage.locator(".spending-card");
    const flow = budgetPage.locator(".cash-flow");
    const donut = spending.locator(".ring-center");
    const category = spending.getByRole("button",{name:/Transporte: /});
    await category.waitFor();
    const firstRect = await spending.boundingBox();
    const secondRect = await flow.boundingBox();
    assert.ok(Math.abs(firstRect.height-secondRect.height)<1, "Charts must have the same height");
    assert.ok(Math.abs(firstRect.y-secondRect.y)<1, "Charts must align at the top");
    assert.equal(await flow.getByText("Ver importes",{exact:true}).count(),0);
    assert.match(await donut.innerText(),/Total gastado/);
    assert.match(await donut.innerText(),/\$700\.00/);
    assert.equal(await spending.locator(".ring-slice").count(),3);
    await category.hover();
    assert.match(await donut.innerText(),/Transporte/);
    assert.match(await donut.innerText(),/\$160\.00/);
    assert.equal(await category.getAttribute("aria-pressed"),"true");
    await spending.getByRole("button",{name:/Alimentos: /}).focus();
    assert.match(await donut.innerText(),/\$400\.00/);
    await spending.getByRole("button",{name:"Ver total",exact:true}).click();
    assert.match(await donut.innerText(),/Total gastado/);
    assert.equal(await spending.locator(".ring-slice").first().evaluate(el=>getComputedStyle(el).stroke),theme === "light" ? "rgb(82, 125, 165)" : "rgb(131, 169, 204)");
    const pair = flow.getByRole("button",{name:/ingresos \$500\.00/});
    await pair.hover();
    assert.equal(await pair.getAttribute("aria-pressed"),"true");
    assert.match(await flow.locator(".flow-insight").innerText(),/\$500\.00/);
    assert.equal((await ink(pair.locator(".income-bar")))[0],theme === "light" ? "rgb(38, 139, 118)" : "rgb(109, 198, 172)");
    assert.equal((await ink(pair.locator(".expense-bar")))[0],"rgb(120, 147, 172)");
    assert.equal(await pair.locator(".expense-bar").evaluate(el=>getComputedStyle(el).backgroundImage),"none");
    assert.notEqual(await pair.locator(".income-bar").evaluate(el=>getComputedStyle(el).boxShadow),"none");
    assert.equal(await pair.locator(".income-bar").evaluate(el=>getComputedStyle(el).animationName),"none");
    await flow.getByRole("button",{name:"Ver total",exact:true}).click();
    assert.match(await flow.locator(".flow-insight").innerText(),/Balance del periodo/);
    await budgetPage.mouse.move(0,0);
    const chart = budgetPage.locator(".daily-spending");
    const columns = chart.locator(".daily-column");
    await columns.last().waitFor();
    assert.equal(await columns.count(),7);
    const bar = chart.locator(".daily-bar").last();
    const peak = chart.locator(".daily-peak");
    const insight = chart.locator(".daily-insight");
    assert.equal((await ink(bar))[0],"rgb(120, 147, 172)");
    assert.equal((await ink(peak))[0],theme === "light" ? "rgb(51, 65, 85)" : "rgb(196, 214, 232)");
    assert.equal(await chart.locator(".daily-average-line").evaluate(el=>getComputedStyle(el).borderTopColor),theme === "light" ? "rgb(100, 116, 139)" : "rgb(148, 163, 184)");
    assert.equal(await bar.evaluate(el=>getComputedStyle(el).outlineColor),theme === "light" ? "rgb(30, 86, 123)" : "rgb(164, 200, 234)");
    assert.equal(await bar.evaluate(el=>getComputedStyle(el).animationName),"none");
    await columns.nth(5).hover();
    assert.equal((await ink(columns.nth(5)))[0],"rgba(0, 0, 0, 0)");
    assert.notEqual(await peak.evaluate(el=>getComputedStyle(el).boxShadow),"none");
    assert.equal(await bar.evaluate(el=>getComputedStyle(el).boxShadow),"none");
    assert.match(await insight.innerText(),/\$400\.00/);
    assert.match(await insight.innerText(),/\$300\.00 por encima del promedio/);
    await columns.nth(6).focus();
    assert.match(await insight.innerText(),/\$140\.00/);
    assert.equal(await columns.nth(6).getAttribute("aria-pressed"),"true");
    assert.notEqual(await bar.evaluate(el=>getComputedStyle(el).boxShadow),"none");
    assert.equal(await peak.evaluate(el=>getComputedStyle(el).boxShadow),"none");
    assert.equal((await ink(columns.nth(6)))[0],"rgba(0, 0, 0, 0)");
    await columns.nth(0).click();
    assert.equal(await columns.nth(0).locator(".daily-bar").evaluate(el=>getComputedStyle(el).boxShadow),"none");
    assert.equal(await columns.nth(0).locator(".daily-date").evaluate(el=>getComputedStyle(el).fontWeight),"700");
    assert.match(await insight.innerText(),/\$100\.00 por debajo del promedio/);
    await budgetPage.mouse.move(0,0);
    const normal = await ink(purchase);
    assert.equal(await budgetPage.locator(".budget .primary").count() >= 6,true);
    for (const button of await budgetPage.locator(".budget .primary").all()) {
      if (await button.isEnabled()) assert.deepEqual(await ink(button),normal);
    }
    await purchase.hover();
    await movement.hover();
    assert.deepEqual(await ink(movement),await ink(purchase));
    assert.notEqual((await ink(movement))[0],normal[0]);
  }
  console.log("PASS: POS and budget primary buttons match in both themes and hover states");
  // Desktop keeps the original top navigation; mobile uses the same links at the bottom.
  await budgetPage.setViewportSize({width:1280,height:900});
  assert.equal(await budgetPage.locator(".pos-top-links").evaluate(el => getComputedStyle(el).position), "static");
  assert.equal(await budgetPage.locator(".pos-mobile-more").isVisible(), false);
  await budgetPage.setViewportSize({width:390,height:844});
  assert.equal(await budgetPage.locator(".pos-top-links").evaluate(el => getComputedStyle(el).position), "fixed");
  assert.equal(await budgetPage.locator(".pos-mobile-more").isVisible(), true);
  assert.equal(await budgetPage.locator(".pos-mobile-toggle").isVisible(), false);
  const selectedTab=budgetPage.locator(".pos-top-links [aria-current]");
  assert.equal(await selectedTab.count(),1);
  assert.equal(await selectedTab.evaluate(el=>getComputedStyle(el).color),await budgetPage.evaluate(()=>{const e=document.createElement("span");e.style.color="var(--ui-success)";document.body.append(e);const color=getComputedStyle(e).color;e.remove();return color;}));
  await budgetPage.locator(".pos-mobile-more").click();
  assert.equal(await budgetPage.locator("#pos-sidebar").getAttribute("data-mobile-open"), "true");
  await budgetPage.waitForFunction(()=>{const r=document.querySelector("#pos-sidebar").getBoundingClientRect();return Math.abs(r.bottom-innerHeight)<2&&Math.abs(r.width-innerWidth)<2;});
  await budgetPage.locator(".pos-mobile-group-toggle").first().click();
  assert.equal(await budgetPage.locator(".pos-mobile-group-toggle").first().getAttribute("aria-expanded"), "false");
  await budgetPage.keyboard.press("Escape");
  assert.equal(await budgetPage.locator("#pos-sidebar").getAttribute("data-mobile-open"), "false");
  await budgetPage.locator(".movement-trigger").click();
  const mobileDialog = budgetPage.locator(".movement-dialog[open]");
  await mobileDialog.waitFor({state:"visible"});
  const dialogBox = await mobileDialog.boundingBox();
  assert.ok(dialogBox && Math.abs(dialogBox.width - 390) <= 2 && dialogBox.y + dialogBox.height <= 846, "Mobile movement dialog fits the viewport");
  await mobileDialog.getByRole("button",{name:"Cerrar",exact:true}).click();
  console.log("PASS: desktop navigation preserved, mobile navigation, collapsible menu and responsive movement dialog");
  const mobileSpending = await budgetPage.locator(".spending-card").boundingBox();
  const mobileFlow = await budgetPage.locator(".cash-flow").boundingBox();
  assert.ok(mobileFlow.y >= mobileSpending.y + mobileSpending.height - 1, "Charts must stack on mobile");
  assert.ok(Math.abs(mobileFlow.x-mobileSpending.x)<1);
  console.log("PASS: matching desktop charts, interactive categories and periods in both themes, mobile stacking");
  await budgetPage.close();
  manualFixture=true;fixtureTier="business-v1";fixtureRole="admin";
  const inv=await context.newPage();
  inv.on("dialog",d=>{ throw new Error("Unexpected native confirmation: "+d.type()); });
  await inv.goto(base+"/inventario");
  await inv.getByRole("heading",{name:"Inventario",exact:true}).waitFor({timeout:45000});
  await inv.getByText("QA replenishment",{exact:true}).waitFor();
  // Simulate a slow hard reload: the absence of a branch is not known until auth resolves.
  await inv.addInitScript(()=>{
    window.__inventoryFalseEmpty=false;
    const observe=()=>{if(document.querySelector("main")?.innerText.includes("Sin sucursal activa"))window.__inventoryFalseEmpty=true;};
    new MutationObserver(observe).observe(document,{childList:true,subtree:true,characterData:true});
  });
  let releaseProfile,releaseBranch,profileRequested,branchRequested;
  const profileGate=new Promise(resolve=>releaseProfile=resolve);
  const branchGate=new Promise(resolve=>releaseBranch=resolve);
  const profileStarted=new Promise(resolve=>profileRequested=resolve);
  const branchStarted=new Promise(resolve=>branchRequested=resolve);
  const delayProfile=async route=>{if(route.request().method()==="GET"){profileRequested();await profileGate;}await route.fallback();};
  const delayBranch=async route=>{if(route.request().method()==="POST"){branchRequested();await branchGate;}await route.fallback();};
  await inv.route("**/rest/v1/profiles?**",delayProfile);
  await inv.route("**/rest/v1/rpc/get_my_branches",delayBranch);
  try{
    await inv.reload({waitUntil:"domcontentloaded"});
    await profileStarted;
    await inv.getByRole("status").filter({hasText:"Cargando inventario"}).waitFor();
    assert.equal(await inv.getByRole("main").getByText("Sin sucursal activa",{exact:true}).count(),0);
    releaseProfile();
    await branchStarted;
    await inv.getByRole("status").filter({hasText:"Cargando inventario"}).waitFor();
    assert.equal(await inv.getByRole("main").getByText("Sin sucursal activa",{exact:true}).count(),0);
    releaseBranch();
    await inv.getByText("QA replenishment",{exact:true}).waitFor();
    assert.equal(await inv.evaluate(()=>window.__inventoryFalseEmpty),false,"No false empty state during reload");
  }finally{
    releaseProfile();releaseBranch();
    await inv.unroute("**/rest/v1/profiles?**",delayProfile);
    await inv.unroute("**/rest/v1/rpc/get_my_branches",delayBranch);
  }
  const noBranchPage=await context.newPage();
  await noBranchPage.route("**/rest/v1/rpc/get_my_branches",route=>route.request().method()==="POST"?route.fulfill({status:200,headers:{"access-control-allow-origin":"*","content-type":"application/json"},body:"[]"}):route.fallback());
  await noBranchPage.goto(base+"/inventario");
  await noBranchPage.getByRole("main").getByText("Sin sucursal activa",{exact:true}).waitFor();
  assert.equal(await noBranchPage.getByRole("status").filter({hasText:"Cargando inventario"}).count(),0);
  await noBranchPage.close();
  console.log("PASS: inventory reload waits for session and branch; genuine empty branch still shown");
  // Same authenticated shell: cached inventory is read-only until both fresh queries return.
  await inv.getByRole("link",{name:"Historial de cajas",exact:true}).click();
  await inv.getByRole("heading",{name:"Historial de cajas",exact:true}).waitFor();
  let releaseInventory;
  const inventoryGate=new Promise(resolve=>releaseInventory=resolve);
  let inventoryIntercepted;
  const inventoryRequested=new Promise(resolve=>inventoryIntercepted=resolve);
  const inventoryRoute=url=>url.pathname==="/rest/v1/rpc/get_pos_inventory_rows";
  const holdInventory=async route=>{if(route.request().method()==="POST"){inventoryIntercepted();await inventoryGate;}await route.fallback();};
  await inv.route(inventoryRoute,holdInventory);
  try{
    await inv.getByRole("link",{name:"Inventario",exact:true}).click();
    await inventoryRequested;
    await inv.getByText("QA replenishment",{exact:true}).waitFor();
    await inv.getByText("Última consulta · Actualizando datos…",{exact:true}).waitFor();
    assert.ok(await inv.getByRole("button",{name:"+ Nuevo producto",exact:true}).isDisabled());
    assert.ok(await inv.getByRole("row").filter({hasText:"QA replenishment"}).getByRole("button",{name:"Existencias",exact:true}).isDisabled());
  }finally{releaseInventory();}
  await inv.getByText("Última consulta · Actualizando datos…",{exact:true}).waitFor({state:"hidden"});
  await inv.getByRole("button",{name:"+ Nuevo producto",exact:true}).waitFor();
  await inv.unroute(inventoryRoute,holdInventory);
  assert.ok(await inv.getByRole("button",{name:"+ Nuevo producto",exact:true}).isEnabled());
  console.log("PASS: cached inventory is visible on return, stock and product actions wait for fresh data");
  await inv.getByRole("button",{name:"Por reponer",exact:true}).click();
  assert.equal(await inv.getByText("QA sufficient",{exact:true}).count(),0);
  await inv.getByRole("button",{name:"Agotados",exact:true}).click();
  assert.equal(await inv.getByText("QA replenishment",{exact:true}).count(),0);
  await inv.getByRole("button",{name:"Todos",exact:true}).click();
  const af07Row=inv.getByRole("row").filter({hasText:"QA replenishment"});
  await af07Row.getByRole("button",{name:"Precios y costos"}).click();
  const af07Dialog=inv.getByRole("dialog",{name:"Precios y costos de sucursal"});
  await af07Dialog.getByLabel("Precio de venta específico de esta sucursal").check();
  await af07Dialog.getByLabel("Precio local",{exact:true}).fill("20");
  await af07Dialog.getByLabel("Política de costo").selectOption("last_purchase");
  await af07Dialog.getByLabel("Costo local inicial o actual").fill("14");
  await af07Dialog.getByRole("button",{name:"Guardar política de sucursal"}).click();
  await inv.getByText("Política de sucursal actualizada.",{exact:true}).waitFor();
  await af07Row.getByText("$14.00",{exact:true}).waitFor();await af07Row.getByText("$20.00",{exact:true}).waitFor();
  assert.equal(af07PolicyWrites[0].p_cost,14);assert.equal(af07PolicyWrites[0].p_price,20);
  await af07Row.getByRole("button",{name:"Editar",exact:true}).click();
  const af07Global=inv.getByRole("dialog",{name:"Editar producto"});
  assert.equal(await af07Global.getByLabel("Costo",{exact:true}).inputValue(),"5");assert.equal(await af07Global.getByLabel("Precio de venta").inputValue(),"15");
  await af07Global.getByRole("button",{name:"Cancelar",exact:true}).click();
  await af07Row.getByRole("button",{name:"Precios y costos"}).click();
  await af07Dialog.getByLabel("Precio de venta específico de esta sucursal").uncheck();
  await af07Dialog.getByLabel("Política de costo").selectOption("inherit");
  await af07Dialog.getByRole("button",{name:"Guardar política de sucursal"}).click();
  await af07Row.getByText("$15.00",{exact:true}).waitFor();
  assert.equal(af07PolicyWrites[1].p_cost,null);assert.equal(af07PolicyWrites[1].p_price,null);
  console.log("PASS AF-07: local price, purchase cost policy, global editor separation and inheritance");
  for (const width of [375,768,1366,1920]) {
    await inv.setViewportSize({width,height:812});
    assert.ok(await inv.evaluate(() => document.body.scrollWidth <= innerWidth + 1));
    const table = inv.getByRole("region",{name:"Productos y existencias"});
    assert.ok(await table.evaluate(el => el.getBoundingClientRect().right <= innerWidth + 1));
  }
  await inv.setViewportSize({width:375,height:812});
  await inv.getByRole("button",{name:/Nuevo producto/}).press("Enter");
  const form = inv.getByRole("dialog",{name:"Nuevo producto"});
  const newProductScroll=form.locator("[data-dialog-scroll]");
  const newProductHeading=form.getByRole("heading",{name:"Nuevo producto",exact:true});
  await newProductHeading.waitFor();
  assert.equal(await form.getByRole("button",{name:"Eliminar producto"}).count(),0);
  for(const width of [375,1366]){
    await inv.setViewportSize({width,height:480});
    assert.equal(await form.evaluate(el=>getComputedStyle(el).overflowY),"hidden");
    assert.ok(await newProductScroll.evaluate(el=>el.scrollHeight>el.clientHeight&&getComputedStyle(el).overflowY==="auto"),"New product internal scroll at "+width);
    const y=(await newProductHeading.boundingBox()).y;
    await newProductScroll.evaluate(el=>el.scrollTop=el.scrollHeight);
    assert.ok(await newProductScroll.evaluate(el=>el.scrollTop>0));
    assert.ok(Math.abs((await newProductHeading.boundingBox()).y-y)<1,"New product header stays fixed");
    for(const name of ["Crear producto","Cancelar"]){
      const action=form.locator("footer").getByRole("button",{name,exact:true});
      assert.ok(await action.evaluate(el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight;}),"Fixed action visible: "+name);
    }
    await newProductScroll.evaluate(el=>el.scrollTop=0);
  }
  await inv.setViewportSize({width:375,height:812});
  console.log("PASS: new product internal scroll and fixed footer on mobile and desktop");
  await form.getByRole("button",{name:"Crear producto"}).click();
  await form.getByRole("alert").getByText("Escribe el nombre del producto.").waitFor();
  await form.getByLabel("Nombre",{exact:true}).fill("QA granel nuevo");
  await form.getByLabel("Código de barras").fill("QA-NUEVO");
  await form.getByLabel("Costo",{exact:true}).fill("12");
  await form.getByLabel("Precio de venta").fill("25");
  await form.getByLabel("Stock inicial").fill("1.25");
  await form.getByRole("button",{name:"Crear producto"}).click();
  await form.getByText("Los productos por pieza deben usar cantidades enteras.").waitFor();
  assert.equal(productWrites.length,0);
  await form.getByLabel("Unidad de venta").selectOption("kg");
  await form.getByLabel("Stock mínimo").fill("0.125");
  await form.locator("form").evaluate(el => { el.requestSubmit(); el.requestSubmit(); });
  await inv.getByText("Producto creado.",{exact:true}).waitFor();
  assert.equal(productWrites.length,1);
  assert.equal(productWrites[0].p_initial_stock,1.25);
  const searchProduct = inv.getByRole("searchbox",{name:"Buscar producto"});
  await searchProduct.fill("QA-NUEVO");
  const created = inv.getByRole("row").filter({hasText:"QA granel nuevo"});
  await created.getByRole("button",{name:"Editar"}).click();
  const editor = inv.getByRole("dialog",{name:"Editar producto"});
  const deleteIcon=editor.getByRole("button",{name:"Eliminar producto",exact:true});
  const editorHeading=editor.getByRole("heading",{name:"Editar producto"});
  const editorScroll=editor.locator("[data-dialog-scroll]");
  await editorHeading.waitFor();
  assert.equal(await deleteIcon.count(),1);
  assert.equal(await deleteIcon.innerText(),"");
  assert.equal(await deleteIcon.locator("svg").count(),1);
  assert.equal(await editor.locator("header").getByRole("button",{name:"Eliminar producto"}).count(),1);
  for(const width of [375,1366]){
    await inv.setViewportSize({width,height:540});
    assert.equal(await editor.evaluate(el=>getComputedStyle(el).overflowY),"hidden");
    assert.ok(await editorScroll.evaluate(el=>el.scrollHeight>el.clientHeight&&getComputedStyle(el).overflowY==="auto"),"Product editor internal scroll at "+width);
    const headingBox=await editorHeading.boundingBox(), iconBox=await deleteIcon.boundingBox();
    assert.ok(iconBox.x>=headingBox.x+headingBox.width-1,"Trash icon is right of title");
    await editorScroll.evaluate(el=>el.scrollTop=el.scrollHeight);
    assert.ok(await editorScroll.evaluate(el=>el.scrollTop>0));
    assert.ok(Math.abs((await editorHeading.boundingBox()).y-headingBox.y)<1,"Editor header stays fixed");
    assert.ok(await editor.getByRole("button",{name:"Guardar cambios"}).evaluate(el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight;}),"Save remains onscreen");
    await editorScroll.evaluate(el=>el.scrollTop=0);
  }
  await inv.setViewportSize({width:375,height:812});
  console.log("PASS: product editor internal scrolling, fixed actions and icon-only delete");
  await editor.getByRole("button",{name:"Eliminar producto"}).click();
  const remove = inv.getByRole("alertdialog",{name:"Eliminar producto"});
  await remove.waitFor();
  assert.ok(await remove.getByRole("button",{name:"Cancelar"}).evaluate(el => document.activeElement === el));
  await inv.keyboard.press("Escape");
  await remove.waitFor({state:"detached"});
  assert.ok(await editor.getByRole("button",{name:"Eliminar producto"}).evaluate(el => document.activeElement === el));
  await editor.getByLabel("Nombre",{exact:true}).fill("QA granel editado");
  await editor.getByRole("button",{name:"Guardar cambios"}).click();
  await inv.getByText("Producto actualizado.",{exact:true}).waitFor();
  assert.equal(productWrites.length,2);
  assert.equal(productWrites[1].p_product_id,quickKg);
  assert.equal(productWrites[1].p_sale_unit,"kg");
  assert.equal(productWrites[1].p_minimum_stock,0.125);
  await searchProduct.fill("editado");
  await inv.getByText("QA granel editado",{exact:true}).waitFor();
  await searchProduct.fill("");
  console.log("PASS: responsive inventory, create, duplicate guard, edit, cancel removal and search");
  await inv.getByRole("row").filter({hasText:"QA replenishment"}).getByRole("button",{name:"Existencias",exact:true}).click();
  await inv.locator("#cantidad-existencias").fill("1");
  await inv.getByRole("button",{name:"Registrar movimiento",exact:true}).click();
  const confirmStock = inv.getByRole("alertdialog",{name:"Revisar movimiento"});
  await confirmStock.getByText(/Resultado estimado: 4 pzas/).waitFor();
  await inv.keyboard.press("Escape");
  assert.equal(manualAttempts.length,0);
  await inv.getByRole("button",{name:"Registrar movimiento",exact:true}).click();
  await confirmStock.getByRole("button",{name:"Confirmar movimiento",exact:true}).click();
  await inv.getByRole("button",{name:"Confirmar movimiento pendiente"}).waitFor();
  await inv.reload();
  await inv.getByRole("button",{name:"Confirmar movimiento pendiente"}).click();
  await inv.getByText("Movimiento confirmado. Se actualizan las existencias.").waitFor();
  assert.equal(inventoryRows[0].stock,4);assert.equal(manualAttempts.length,2);assert.deepEqual(manualAttempts[0],manualAttempts[1]);
  await inv.close();
  const cashPage=await context.newPage();
  await cashPage.goto(base+"/caja");
  await cashPage.getByRole("button",{name:"+ Registrar entrada",exact:true}).click();
  await cashPage.locator('input[placeholder="0.00"]:visible').fill("25");
  await cashPage.getByPlaceholder("Ej. Cambio agregado a caja").fill("QA retry");
  await cashPage.getByRole("button",{name:"Registrar entrada",exact:true}).click();
  await cashPage.getByRole("button",{name:"Confirmar movimiento pendiente"}).waitFor();
  await cashPage.reload();
  await cashPage.getByRole("button",{name:"Confirmar movimiento pendiente"}).click();
  await cashPage.getByRole("button",{name:"Confirmar movimiento pendiente"}).waitFor({state:"hidden"});
  assert.equal(cashEntries,25);assert.equal(manualAttempts.length,4);assert.deepEqual(manualAttempts[2],manualAttempts[3]);
  await cashPage.close();
  cashRecoveryFixture=true;
  const cashRecoveryPage=await context.newPage();await cashRecoveryPage.goto(base+"/caja");
  await cashRecoveryPage.getByRole("button",{name:"Abrir caja",exact:true}).click();
  const openDialog=cashRecoveryPage.getByRole("dialog",{name:"Abrir caja"});
  await openDialog.locator("#cash-opening").fill("100");await openDialog.getByRole("button",{name:"Abrir caja",exact:true}).click();
  await cashRecoveryPage.getByText("El servidor confirma una caja abierta con el fondo indicado.",{exact:false}).waitFor();
  await cashRecoveryPage.getByRole("button",{name:"Cerrar caja",exact:true}).click();
  const closeDialog=cashRecoveryPage.getByRole("dialog",{name:"Cerrar caja"});
  await closeDialog.locator("#cash-counted").fill("100");await closeDialog.getByRole("button",{name:"Confirmar cierre",exact:true}).click();
  await cashRecoveryPage.getByText("El servidor confirma el cierre con el efectivo indicado.",{exact:false}).waitFor();
  await cashRecoveryPage.getByRole("heading",{name:"Caja cerrada",exact:true}).waitFor();
  await cashRecoveryPage.close();cashRecoveryFixture=false;
  console.log("PASS: open and close cash response loss recovered via server readback");
  const reports=await context.newPage();
  await reports.goto(base+"/reportes");
  await reports.getByText("Ventas netas",{exact:true}).first().waitFor();
  await reports.getByText("Rentabilidad y desglose financiero",{exact:true}).click();
  await reports.getByText("Estado de resultados estimado",{exact:true}).click();
  const reportBreakdown=reports.getByRole("region",{name:"Desglose financiero"});
  for(const [label,amount] of [["Ventas brutas","130.00"],["Descuentos","10.00"],["Ventas después de descuentos","120.00"],["Devoluciones","20.00"],["Ventas netas","100.00"],["Costo de productos vendidos","35.00"],["Costo recuperado por devoluciones","5.00"],["Costo neto de ventas","30.00"],["Utilidad bruta comercial (sin ajuste de impuestos indirectos)","70.00"]]){
    await reportBreakdown.getByRole("group",{name:label,exact:true}).getByText(amount,{exact:false}).waitFor();
  }
  for(const [label,value] of [["Utilidad bruta ajustada por impuestos indirectos","60.00"],["Utilidad operativa estimada","45.00"],["Utilidad neta estimada","39.00"]])await reports.getByRole("group",{name:label,exact:true}).getByText(value,{exact:false}).waitFor();
  console.log("PASS: POS-009 income statement separates gross, operating and net");
  console.log("PASS: financial breakdown relocated to Reports with exact amounts");
  const downloadPromise=reports.waitForEvent("download");
  await reports.getByRole("button",{name:"Exportar CSV"}).click();
  const download=await downloadPromise;assert.match(download.suggestedFilename(),/^reportes-pos-.*\.csv$/);
  // Read the actual downloaded CSV and compare it against the rendered report.
  const csv=await readFile(await download.path(),"utf8");
  const commercialLabel="Utilidad bruta comercial (sin ajuste de impuestos indirectos)";
  const adjustedLabel="Utilidad bruta ajustada por impuestos indirectos";
  const financialCsvRow=(section,label,amount)=>[section,label,"","","","","","",""].map(v=>'"'+v+'"').join(",")+","+amount;
  const csvLines=csv.replace(/^\uFEFF/,"").split(/\r?\n/);
  for(const [section,label,amount] of [["Caja y pagos","Enlaces de pago netos",37.25],["Resumen",commercialLabel,70],["Resumen",adjustedLabel,60],["Desglose financiero",commercialLabel,70],["Estado de resultados estimado",adjustedLabel,60]]){
    assert.equal(csvLines.filter(l=>l===financialCsvRow(section,label,amount)).length,1,`CSV ${section}: ${label} must equal ${amount}`);
  }
  assert.ok(!csvLines.some(l=>l.includes(',"Utilidad bruta",')),"Ambiguous gross profit label must not be exported");
  for(const [label,value] of [[commercialLabel,"70.00"],[adjustedLabel,"60.00"]]){
    await reports.getByRole("article",{name:label,exact:true}).getByText(value,{exact:false}).waitFor();
  }
  console.log("PASS: AUD-005 commercial and adjusted gross profit agree in visual report and actual CSV with recorded indirect taxes");
  await reports.getByRole("combobox",{name:"Sucursal",exact:true}).selectOption(branch);
  const finance=reports.getByRole("region",{name:"Registro financiero"});
  const submitFinance=finance.getByRole("button",{name:"Registrar concepto financiero"});
  await finance.getByLabel("Importe MXN").fill("5000");
  await finance.getByLabel("Concepto",{exact:true}).fill("QA renta");
  await finance.getByRole("checkbox").check();
  await submitFinance.click();
  const financialRecovery=finance.getByRole("region",{name:"Conciliación de operación"});
  await financialRecovery.getByText("Operación registrada correctamente",{exact:true}).waitFor();
  assert.equal(financialCommits,1);assert.equal(financialRows.length,1);
  await reports.evaluate(()=>localStorage.clear());await reports.reload();
  await reports.getByRole("combobox",{name:"Sucursal",exact:true}).selectOption(branch);
  await financialRecovery.getByText("Operación registrada correctamente",{exact:true}).waitFor();
  await financialRecovery.getByText("Concepto: QA renta",{exact:true}).waitFor();
  assert.equal(await submitFinance.isDisabled(),true);
  await financialRecovery.getByRole("button",{name:"Entendido, conciliar"}).click();
  await financialRecovery.waitFor({state:"hidden"});
  assert.equal(financialCommits,1);
  await finance.getByLabel("Categoría").selectOption("other_income");
  await finance.getByLabel("Importe MXN").fill("125");
  await finance.getByLabel("Concepto",{exact:true}).fill("QA ingreso");
  await finance.getByRole("checkbox").check();
  loseFinancialPrepare=true;
  await submitFinance.click();
  await financialRecovery.getByText("Operación por confirmar",{exact:true}).waitFor();
  assert.equal(financialCommits,1);
  await reports.evaluate(()=>localStorage.clear());await reports.reload();
  await reports.getByRole("combobox",{name:"Sucursal",exact:true}).selectOption(branch);
  await financialRecovery.getByText("Concepto: QA ingreso",{exact:true}).waitFor();
  assert.equal(await submitFinance.isDisabled(),true);
  await financialRecovery.getByRole("button",{name:"Confirmar operación pendiente"}).click();
  await financialRecovery.getByText("Operación registrada correctamente",{exact:true}).waitFor();
  assert.equal(financialCommits,2);assert.deepEqual(financialRows.map(r=>[r.category,r.amount]),[["rent",5000],["other_income",125]]);
  await financialRecovery.getByRole("button",{name:"Entendido, conciliar"}).click();
  await financialRecovery.waitFor({state:"hidden"});
  console.log("PASS: AUD-004 financial register lost confirm and lost prepare, erased browser storage, same operation and no duplicate");
  await reports.close();
  console.log("PASS: inventory alert filters, cash and stock recovery after reload, report CSV download");
  await context.close();
} finally {
  await browser.close();
}
