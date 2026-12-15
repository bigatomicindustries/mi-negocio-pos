// Committed transactions in a disposable Actions service only. Never use DEV or PROD.
const assert = require("node:assert/strict");
const {execFileSync}=require("node:child_process");
const {readFileSync}=require("node:fs");

module.exports=async function roundtrip(page,context){
  assert.equal(process.env.GITHUB_ACTIONS,"true");
  assert.equal(process.env.PGHOST,"127.0.0.1");
  assert.equal(process.env.PGDATABASE,"pos_test");
  assert.equal(process.env.PGUSER,"postgres");
  const run=input=>execFileSync("psql",["-X","-qAt","-v","ON_ERROR_STOP=1"],{input,encoding:"utf8",maxBuffer:8000000}).trim();
  assert.equal(run("select current_database()"),"pos_test");
  const template=readFileSync(__dirname+"/offline-stress.sql","utf8");
  const boundary=template.indexOf(" select jsonb_agg(value) into list");
  assert.ok(boundary>0);
  const fixture=JSON.parse(run(template.slice(0,boundary)+`
    perform set_config('qa.snapshot',jsonb_build_object('scope',jsonb_build_object(
       'userId',u,'branchId',br,'businessId',b,'cashId',c,'lease',l,'environment','dev'),
       'opening',r)::text,true);
    end $qa$;
    select current_setting('qa.snapshot');
    commit;`));
  const {userId,branchId,cashId,lease}=fixture.scope;
  for(const id of [userId,branchId,cashId,lease])assert.match(id,/^[0-9a-f-]{36}$/);
  await context.setOffline(true);
  await page.reload();
  const payloads=await page.evaluate(async({scope,opening})=>{
    const m=await import("/offline-terminal/core.mjs");
    const intent=m.openingIntent(scope,100);
    const state=await m.resumeOpening(intent,async()=>opening);
    const h=await m.createVault(state,"synthetic-only-pass");
    for(const item of state.catalog.filter(p=>p.stock===100)){
      for(let i=0;i<100;i++){
        const next=m.recordCash(h.state,[{product_id:item.id,quantity:1}],2000);
        await m.saveVault(h,next.state);
      }
    }
    return h.state.sales.map(({id,createdAt,lines,total,paid,sequence})=>({id,createdAt,lines,total,paid,sequence}));
  },fixture);
  assert.equal(payloads.length,1000);
  assert.equal(new Set(payloads.map(x=>x.id)).size,1000);
  await page.reload();
  await context.setOffline(false);
  const auth=`set request.jwt.claim.sub='${userId}';
    set request.jwt.claims='{"sub":"${userId}","role":"authenticated"}';
    set role authenticated;\n`;
  const rpc=(action,data)=>`select public.offline_pos_v1('${branchId}','${action}','${lease}',convert_from(decode('${Buffer.from(JSON.stringify(data)).toString("hex")}','hex'),'UTF8')::jsonb);\n`;
  const sales=payloads.map(p=>rpc("sale",p)).join("");
  // psql autocommits each request. Discard all original acknowledgements.
  run(auth+sales);
  const replies=run(auth+sales).split("\n").map(line=>JSON.parse(line));
  assert.equal(replies.length,1000);
  const ids=await page.evaluate(async replies=>{
    const m=await import("/offline-terminal/core.mjs");
    const h=await m.unlockVault("synthetic-only-pass");
    for(const sale of h.state.sales){
      const next=await m.reconcileOne(h.state,sale.id,async(action,lease,payload)=>{
        const result=replies[payload.sequence-1];
        if(action!=="sale"||lease!==result.lease)throw Error("Incorrect scope");
        return result;
      });
      await m.saveVault(h,next);
    }
    if(m.pending(h.state).length)throw Error("Unacknowledged tickets");
    await m.saveVault(h,{...h.state,stopped:true});
    return m.manifest(h.state);
  },replies);
  assert.deepEqual(ids,payloads.map(x=>x.id));
  const finish=JSON.parse(run(auth+rpc("finish",{manifest:ids})));
  assert.equal(finish.finished,true);
  const summary=JSON.parse(run(auth+`select public.get_pos_cash_summary('${cashId}');`));
  assert.equal(Number(summary.expected),15100);
  assert.equal(Number(summary.cash_net),15000);
  assert.equal(run(`select count(*),count(distinct client_operation_id),sum(total)::int from public.sales where cash_session_id='${cashId}';`),"1000|1000|15000");
  assert.equal(run(`select count(*),sum(quantity)::int from public.inventory_movements where branch_id='${branchId}' and movement_type='sale';`),"1000|-1000");
  console.log("PASS 1000 IndexedDB sales, 1000 independent SQL commits, 1000 retries, verified acknowledgements and register");
};
