// Real route handlers, signatures and order verification. No database or network.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { createHmac } from "node:crypto";

const mock = "data:text/javascript," + encodeURIComponent(`
  export const io = {};
  export const supabaseAdmin = {from: (...a)=>io.from(...a), rpc: (...a)=>io.rpc(...a)};
  export const pointRequest = (...args)=>io.read(...args);
  export class LinkError extends Error {}
  export const sellerToken = async ()=>'fixture';
  export const createSupabaseUserClient = ()=>{throw Error('No browser session')};
  export const reconcileCheckout = ()=>{throw Error('Unexpected link')};
  export const verifyPayment = (...a)=>io.verifyPayment(...a);
`);
const {io} = await import(mock);
const hooks = registerHooks({resolve(name, context, next) {
  const id = name.split("/").at(-1);
  if (["server-only","supabaseAdmin","pointOrdersServer","supabaseUser","merchantTokenServer","checkoutServer"].includes(id))
    return {shortCircuit:true,url:mock};
  if ((name.startsWith("@/lib/") || name.startsWith("./")) && !name.endsWith(".ts"))
    return {shortCircuit:true,url:new URL("../lib/"+id+".ts",import.meta.url).href};
  return next(name,context);
}});
const {POST:recover} = await import("../app/api/mercadopago/reconcile/route.ts");
const {POST:notify} = await import("../app/api/mercadopago/point/notifications/route.ts");
hooks.deregister();

const id = "ORD"+"A".repeat(26), payment = "PAY"+"B".repeat(26);
const op = "00000000-0000-4000-8000-000000000001", terminal = "TEST__123";
const nonce = "a".repeat(64);
function fixture(t, fields={}) {
  for(const [key,value] of Object.entries({VERCEL_ENV:"production",NEXT_PUBLIC_SUPABASE_URL:"https://jfprzmxwrkbufsbqwvnc.supabase.co",MP_POINT_WEBHOOK_SECRET:"signed-fixture"})){
    const previous=process.env[key];
    process.env[key]=value;
    t.after(()=>{ if(previous===undefined) delete process.env[key]; else process.env[key]=previous; });
  }
  const row={operation_id:op,business_id:"shop",terminal_id:terminal,merchant_id:"42",amount:20,
    order_id:null,payment_id:null,dispatch_at:"2026-01-01",review_reason:"unknown_dispatch",
    reconciled_at:null,outcome:null,refund_seen_at:null,check_count:1,next_check_at:"2000-01-01",...fields};
  const tables={pos_point_orders:[row],pos_payment_requests:[],mercadopago_connections:[
    {business_id:"shop",live_mode:true,mercadopago_user_id:42,access_token:"APP_USR-fixture"}
  ]};
  const state={row,reads:[],sales:0,paid:false,used:new Set()};
  io.from=table=>{
    const filters=[];
    let patch;
    const query={
      select(){return this},order(){return this},limit(){return this},
      update(change){patch=change;return this},
      eq(k,v){filters.push(r=>r[k]===v);return this},
      is(k,v){return this.eq(k,v)},
      not(k,op,v){assert.equal(op,"is");filters.push(r=>r[k]!==v);return this},
      in(k,v){filters.push(r=>v.includes(r[k]));return this},
      lte(k,v){filters.push(r=>r[k]<=v);return this},
      lt(k,v){filters.push(r=>r[k]<v);return this},
      or(expr){
        assert.equal(expr,"review_reason.is.null,review_reason.eq.unknown_dispatch");
        filters.push(r=>[null,"unknown_dispatch"].includes(r.review_reason));return this
      },
      run(){
        if(patch?.review_reason==="unknown_dispatch") state.beforeReview?.();
        return tables[table].filter(r=>filters.every(f=>f(r))).map(r=>({...Object.assign(r,patch)}));
      },
      async maybeSingle(){return {data:this.run()[0]??null}},
      then(resolve){resolve({data:this.run()})}
    };
    return query;
  };
  io.rpc=async (name,args)=>{
    if(name==="consume_mp_recovery_call"){
      const valid=!state.used.has(args.p_nonce);
      state.used.add(args.p_nonce);
      return {data:valid};
    }
    if(name==="record_point_refund"){
      assert.equal(args.p_operation,op);
      assert.equal(args.p_order,id);
      assert.equal(args.p_payment,payment);
      state.refunds ??= [];
      state.refunds.push(args.p_amount);
      row.refund_seen_at ??= "2026-12-14";
      row.review_reason="refund";
      return {data:null};
    }
    assert.equal(name,"finish_point_sale");
    assert.equal(args.p_operation,op);
    assert.equal(row.outcome,"paid");
    state.sales++;
    return {data:{status:"committed"}};
  };
  io.read=async (token,path,body)=>{
    state.reads.push({path,body});
    return {id,type:"point",external_reference:op,user_id:state.foreign?99:42,currency:"MXN",
      status:state.refund===20?"refunded":state.paid?"processed":"created",refunded_amount:state.refund?.toFixed(2),config:{point:{terminal_id:terminal}},
      transactions:{payments:[{id:payment,amount:"20.00",...(state.paid?
        {status:"processed",status_detail:"accredited",paid_amount:"20.00"}:{})}]}};
  };
  return state;
}
const run = (value=nonce)=>recover(new Request("https://example.test",{method:"POST",headers:{"x-mp-recovery":value}}));
function event(){
  const ts=Math.floor(Date.now()/1000);
  const mac=createHmac("sha256","signed-fixture").update("id:"+id+";request-id:req;ts:"+ts+";").digest("hex");
  return notify(new Request("https://example.test?data.id="+id,{method:"POST",
    headers:{"x-signature":"ts="+ts+",v1="+mac,"x-request-id":"req"},
    body:JSON.stringify({type:"order",action:"order.processed",data:{id,external_reference:op}})}));
}
test("late verified identity restarts polling even when the final webhook never comes",async t=>{
  const s=fixture(t);
  assert.equal((await event()).status,204);
  assert.equal(s.row.order_id,id);
  assert.equal(s.row.review_reason,null);
  assert.equal(s.sales,0);
  s.paid=true;
  s.row.next_check_at="2000-01-01";
  assert.equal((await run()).status,204);
  assert.equal(s.sales,1);
  assert.ok(s.row.reconciled_at);
  assert.equal((await run()).status,401);
  assert.equal((await run("b".repeat(64))).status,204);
  assert.equal((await event()).status,204);
  assert.equal(s.sales,1);
  assert.deepEqual(s.reads,Array(3).fill({path:"/"+id,body:undefined}));
});
test("a stale scheduler snapshot cannot quarantine a newly identified order",async t=>{
  const s=fixture(t,{review_reason:null});
  s.beforeReview=()=>Object.assign(s.row,{order_id:id,payment_id:payment});
  assert.equal((await run()).status,204);
  assert.equal(s.row.order_id,id);
  assert.equal(s.row.review_reason,null);
  assert.equal(s.reads.length,0);
});
test("unverified identities, refund holds and missing dispatches never settle",async t=>{
  const s=fixture(t);
  s.foreign=true;
  assert.equal((await event()).status,503);
  assert.equal(s.row.order_id,null);
  assert.equal(s.row.review_reason,"unknown_dispatch");
  s.foreign=false;
  Object.assign(s.row,{review_reason:"refund",refund_seen_at:"2026-01-02"});
  assert.equal((await event()).status,204);
  assert.equal(s.row.review_reason,"refund");
  assert.equal(s.sales,0);
});
test("a scheduler proof in Preview cannot settle a physical order",async t=>{
  const s=fixture(t,{order_id:id,payment_id:payment,review_reason:null});
  process.env.VERCEL_ENV="preview";
  process.env.NEXT_PUBLIC_SUPABASE_URL="https://pablbrladwjuczhazsms.supabase.co";
  assert.equal((await run()).status,204);
  assert.equal(s.reads.length,0);
  assert.equal(s.sales,0);
});
test("two scheduler calls recover a paid order once without a browser or a webhook",async t=>{
  const s=fixture(t,{review_reason:null,order_id:id,payment_id:payment});
  s.paid=true;
  const responses=await Promise.all([run(),run("b".repeat(64))]);
  assert.deepEqual(responses.map(r=>r.status),[204,204]);
  assert.deepEqual(s.reads,[{path:"/"+id,body:undefined}]);
  assert.equal(s.sales,1);
  assert.ok(s.row.reconciled_at);
});
test("absent IDs stay on hold and the last inconclusive check stops retries",async t=>{
  const s=fixture(t,{review_reason:null});
  assert.equal((await run()).status,204);
  assert.equal(s.row.review_reason,"unknown_dispatch");
  assert.equal(s.reads.length,0);
  Object.assign(s.row,{order_id:id,payment_id:payment,review_reason:null,check_count:9,next_check_at:"2000-01-01"});
  assert.equal((await run("c".repeat(64))).status,204);
  assert.equal(s.row.review_reason,"retries_exhausted");
  s.row.next_check_at="2000-01-01";
  assert.equal((await run("d".repeat(64))).status,204);
  assert.equal(s.reads.length,1);
  assert.equal(s.sales,0);
});

test("completed Point order reconciles repeated and increasing refund snapshots without another sale",async t=>{
  const s=fixture(t,{order_id:id,payment_id:payment,review_reason:null,outcome:"paid",reconciled_at:"2026-12-13"});
  s.paid=true;s.refund=3;
  assert.equal((await event()).status,204);
  s.refund=20;
  assert.equal((await event()).status,204);
  assert.deepEqual(s.refunds,[3,20]);assert.equal(s.sales,0);
});
