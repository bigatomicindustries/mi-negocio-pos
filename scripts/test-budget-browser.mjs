import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {mkdir} from 'node:fs/promises';
// Isolated runner. The shell script creates this database on loopback and
// supplies a one-time marker. Never connect to a Supabase project from here.
const load=createRequire(resolve(process.env.BUDGET_TEST_TOOLS,'package.json'));
const {chromium}=load('playwright-core');
const {Client}=load('pg');
const connect=()=>new Client({host:'127.0.0.1',port:55517,user:'postgres',database:'postgres'});
const evidence=process.env.BUDGET_SCREENSHOTS;
await mkdir(evidence,{recursive:true});
const actor=randomUUID(), business=randomUUID(), branch=randomUUID();
const db=connect();
await db.connect();
const marker=await db.query('select marker from public.budget_disposable_guard');
assert.equal(marker.rows[0].marker,process.env.BUDGET_DISPOSABLE_MARKER);
await db.query('insert into auth.users(id) values($1)',[actor]);
const identity=async client=>{
 await client.query("set role authenticated");
 await client.query("select set_config('request.jwt.claim.sub',$1,false)",[actor]);
};
await identity(db);
const sendSQL=async (fn, data, client=db)=>{
 const sql = {'personal_budget_post':['request_id','payload'],'personal_budget_open':['request_id','payload'],
 'personal_budget_overview':['start_day','end_day','reference_day'],'personal_budget_history':['start_day','end_day','filter_name','search_text','page_number','account_id']}[fn];
 assert(sql);
 const r=await client.query('select public.'+fn+'('+sql.map((_,i)=>'$'+(i+1)).join(',')+') as result',sql.map(x=>data[x]??null));
 return r.rows[0].result;
};
const req={request_id:randomUUID(),payload:{owner:actor,action:"create",operation:"income",amount:0.01}};
const concurrent=await Promise.all(Array.from({length:10},async()=>{const c=connect();await c.connect();try{await identity(c);return await sendSQL('personal_budget_post',req,c)}finally{await c.end()}}));
assert.equal(new Set(concurrent).size,1);
assert.equal((await db.query('select count(*) n from public.personal_entries')).rows[0].n,'1');
console.log('PASS 10 concurrent sessions, one receipt and one entry');
await sendSQL('personal_budget_post',{request_id:randomUUID(),payload:{action:"reverse",id:concurrent[0],revision:0,owner:actor}});
const create=payload=>sendSQL('personal_budget_open',{request_id:randomUUID(),payload:{...payload,owner:actor}});
const debit=await create({action:"card",name:"Cuenta nómina",bank_id:"bbva",card_type:"Débito",opening_available:0});
const other=await create({action:"card",name:"Cuenta diaria",bank_id:"nu",card_type:"Débito",opening_available:0});
const credit=await create({action:"card",name:"Crédito azul",bank_id:"banorte",card_type:"Crédito",opening_available:5000,credit_limit:10000,cutoff_day:5,payment_day:22});
const goal=await create({action:"goal",name:"Fondo de emergencia",target:500,icon_key:"shield-check",color_key:"blue"});
const api="https://pos-qa.example.test";
const user={id:actor,email:"qa@example.test",aud:"authenticated",role:"authenticated",app_metadata:{},user_metadata:{},created_at:"2026-01-01T00:00:00Z"};
const claims=Buffer.from(JSON.stringify({sub:actor,aud:"authenticated",role:"authenticated",exp:Math.floor(Date.now()/1000)+3600})).toString("base64url");
const session={user,access_token:"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9."+claims+".Zml4dHVyZQ",token_type:"bearer",refresh_token:"fixture-only",expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600};
const browser=await chromium.launch({headless:true,executablePath:process.env.PW_EXECUTABLE});
const context=await browser.newContext({locale:"es-MX",viewport:{width:1440,height:1000},timezoneId:'Asia/Tokyo',reducedMotion:'reduce'});
await context.addInitScript(x=>localStorage.setItem('sb-pos-qa-auth-token',JSON.stringify(x)),session);
let lost=false,attempts=[],errs=[];
await context.route(api+'/**',async route=>{
 const req=route.request(), path=new URL(req.url()).pathname,fn=path.split('/').at(-1);
 const headers={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"GET,POST,PATCH,OPTIONS","content-type":"application/json"};
 const send=(data,status=200)=>route.fulfill({status,headers,body:JSON.stringify(data)});
 if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
 if(fn.startsWith('personal_budget_')){
    try{
      const body=req.postDataJSON();
      const data=await sendSQL(fn,body);
      if(body.payload?.operation==='payment'){
        attempts.push(body.request_id);
        if(!lost){lost=true;return send({message:'simulated lost reply',code:'QA'},400)}
      }
      return send(data);
    }catch(e){console.log('RPC ERROR',fn,e.message);return send({message:e.message,code:e.code},400)}
 }
 const fake={user,profiles:{id:actor,full_name:"Equipo de pruebas",role:"admin",active:true,business_id:business},
   businesses:{id:business,name:"Negocio de prueba",slug:"qa",active:true},is_platform_admin:false,has_operational_subscription:true,
   get_my_subscription:[{plan_slug:'basic-v1',plan_name:'Basic',max_users:1,max_products:100,max_branches:1,status:'active',current_users:1,current_products:1,current_branches:1}],
   get_my_branches:[{id:branch,name:'Centro',code:null,is_main:true,active:true}],my_trial_end:null,claim_trial_welcome:null,
   crm_acceso_negocios:{habilitado:true}};
 if(!(fn in fake))console.log('Unmapped',fn);
 return send(fake[fn]??null);
});
const p=await context.newPage();
p.on('pageerror',e=>errs.push(e.message));p.setDefaultTimeout(6000);
const button=name=>p.getByRole('button',{name,exact:true}).first();
const ready=()=>p.locator('.budget-home .ledger-balances').waitFor();
const submit=async (op,amount,target,source,goalId,fail=false)=>{
 await p.locator('.movement-trigger').click();
 const modal=p.locator('.ledger-dialog[open]');
 await modal.getByLabel('Tipo de movimiento').selectOption(op);
 await modal.locator('input[name=amount]').fill(String(amount));
 if(source)await modal.getByLabel(op==='withdraw'?'Recibir en':'Cuenta de origen').selectOption(source);
 if(target)await modal.locator('[name=account]').selectOption(target);
 if(goalId)await modal.locator('[name=goal]').selectOption(goalId);
 if(op==='expense')await modal.locator('[name=category]').selectOption(target===credit?'Alimentos':'Hogar');
 const response=p.waitForResponse(r=>r.url().endsWith('personal_budget_post'));
 const overview=fail?null:p.waitForResponse(r=>r.url().endsWith('personal_budget_overview'));
 await modal.locator('button[type=submit]').click();await response;
 if(fail){await modal.getByRole('alert').waitFor();return}
 await overview;await ready();await modal.waitFor({state:'hidden'});
};
const total=async n=>assert.equal(await p.locator('.budget-home .budget-hero-main strong').innerText(),n);
try{
 await p.goto('http://127.0.0.1:3100/mi-presupuesto');await ready();
 await submit('income',15000,debit);
 await submit('expense',4000,debit);
 await submit('payment',3000,credit,debit,null,true);
 await p.reload();await ready();
 await submit('payment',3000,credit,debit);
 assert.equal(attempts.length,2);assert.equal(attempts[0],attempts[1]);await total('$8,000.00');
 console.log('PASS A/F actual UI, lost receipt + reload');
 await submit('expense',2000,credit);await total('$8,000.00');
 await submit('transfer',1000,other,debit);await total('$8,000.00');
 await submit('save',500,null,debit,goal);await total('$7,500.00');
 await button('Metas').click();await p.locator('.goal-check').click();
 await p.locator('.goal-history .entry').waitFor();
 await button('Inicio').click();await submit('withdraw',100,null,other,goal);await total('$7,600.00');
 await button('Metas').click();await p.getByText(/Faltan .*100/).waitFor();
 await button('Inicio').click();
 console.log('PASS B C D I purchase, transfer, saving, close and reopen');
 for (const width of [320,375,390,430,768,1024,1440]){
  await p.setViewportSize({width,height:width<500?844:1024});
  for(const section of ['Inicio','Metas','Tarjetas','Historial']){
    await button(section).click();
    if(section==='Historial') await p.locator('.movement-open').first().waitFor();
    await p.waitForTimeout(110);
    const over=await p.evaluate(()=>[...document.querySelectorAll('.budget :is(button,select,input,h1,h2,dl,article,.panel,.budget-hero)')].filter(el=>{let b=el.getBoundingClientRect();return b.width && (b.right>innerWidth+1||b.left< -1)}).map(el=>[el.className,el.textContent.slice(0,25)]));
    assert.deepEqual(over,[],section+" at "+width);
    if(width===390||width===1440)await p.screenshot({path:evidence+'/'+section+'-'+width+'.png',fullPage:width>500});
    if(section==='Inicio'){
      await p.locator('.movement-trigger').click();
      const dialog=p.locator('.ledger-dialog[open]');
      await dialog.getByLabel('Tipo de movimiento').selectOption('payment');
      await dialog.getByLabel('Cuenta de origen').selectOption(debit);
      await dialog.locator('[name=account]').selectOption(credit);
      await dialog.locator('[name=amount]').fill("1000");
      const b=await dialog.boundingBox();assert(b.width<=width+1&&b.x>=-1&&b.y>=-1);
      assert(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth+1));
      if(width===390)await p.screenshot({path:evidence+'/Abono-390.png'});
      await dialog.getByRole('button',{name:'Cerrar'}).click();
    }
  }
  console.log('CHECK',width,'px');
 }
 await p.locator('.movement-open').filter({hasText:'Transferencia'}).first().click();
 await p.locator('.movement-detail-dialog[open]').getByRole('button',{name:'Eliminar movimiento',exact:true}).click();await button('Confirmar eliminación').click();
 await button('Revertidos').click();await p.locator('.movement-open').filter({hasText:'Transferencia'}).first().click();
 await button('Restaurar movimiento').click();await p.locator('.movement-detail dialog[open]').waitFor({state:'hidden'});
 await button('Todos').click();await p.locator('.movement-open').filter({hasText:'Transferencia'}).first().waitFor();
 await button('Inicio').click();await p.setViewportSize({width:390,height:844});await p.locator('.daily-spending').scrollIntoViewIfNeeded();await p.waitForTimeout(250);await p.screenshot({path:evidence+'/Grafica-390.png'});
 await p.locator('.movement-trigger').click();
 const msi=p.locator('.ledger-dialog[open]');
 await msi.locator('[name=account]').selectOption(credit);
 await msi.getByLabel('Modalidad de compra').selectOption('msi');
 await msi.locator('[name=amount]').fill('1200');
 await msi.locator('[name=concept]').fill('QA mensualidades');
 await msi.locator('[name=months]').fill('6');
 await msi.locator('button[type=submit]').click();
 await msi.waitFor({state:'hidden'}); await ready();
 await button('Tarjetas').click();
 await p.getByRole('button',{name:'Ver movimientos de Crédito azul'}).click();
 const activity=p.locator('.card-activity-dialog[open]');
 const purchase=activity.locator('.msi-purchase-toggle').filter({hasText:'QA mensualidades'});
 await purchase.click();
 await activity.getByRole('heading',{name:'Calendario de mensualidades MSI'}).waitFor();
 assert.equal(await activity.locator('.msi-schedule-row').count(),6);
 await purchase.click();
 assert.equal(await purchase.getAttribute('aria-expanded'),'false');
 await activity.getByRole('button',{name:'Ver calendario de QA mensualidades'}).click();
 assert.equal(await purchase.getAttribute('aria-expanded'),'true');
 await activity.getByRole('button',{name:'Cerrar',exact:true}).click();
 await button('Historial').click();
 assert.equal(await p.locator('.movement-row .movement-delete-icon').count(),0);
 await p.locator('.movement-open').filter({hasText:'QA mensualidades'}).first().click();
 const detail=p.locator('.movement-detail-dialog[open]');
 assert.equal(await detail.getByRole('button',{name:'Cerrar detalle',exact:true}).count(),0);
 await detail.getByLabel('Importe original (MXN)').fill('1500');
 await detail.getByLabel('Meses sin intereses').fill('10');
 await detail.getByRole('button',{name:'Guardar cambios',exact:true}).click();
 await detail.waitFor({state:'hidden'});
 await p.locator('.movement-open').filter({hasText:'QA mensualidades'}).first().click();
 assert.equal(await detail.getByLabel('Importe original (MXN)').inputValue(),'1500');
 assert.equal(await detail.getByLabel('Meses sin intereses').inputValue(),'10');
 const headerY=await detail.locator('.movement-detail-header').evaluate(el=>el.getBoundingClientRect().top);
 await detail.locator('.movement-detail-scroll').evaluate(el=>el.scrollTop=el.scrollHeight);
 assert.equal(await detail.locator('.movement-detail-header').evaluate(el=>el.getBoundingClientRect().top),headerY);
 await detail.locator('.movement-detail-header').getByRole('button',{name:'Eliminar movimiento',exact:true}).click();
 await button('Confirmar eliminación').click();
 await button('Revertidos').click();
 await p.locator('.movement-open').filter({hasText:'QA mensualidades'}).first().click();
 await button('Restaurar movimiento').click();
 await p.locator('.movement-detail-dialog[open]').waitFor({state:'hidden'});
 assert.deepEqual(errs,[]);console.log('PASS reverse + restore, MSI calendar and direct deletion, no JS errors');
}catch(e){console.error((await p.locator('body').innerText()).slice(0,1000),errs,e.message);await p.screenshot({path:evidence+'/debug.png'});process.exitCode=1}
finally{await browser.close();await db.end()}
