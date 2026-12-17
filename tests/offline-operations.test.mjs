import test from "node:test";
import assert from "node:assert/strict";
import {makeSnapshot,recordCash,pending} from "../public/offline-terminal/core.mjs";
import {assertOfflineIdentity,declareLocalCashCount,localCashSummary,syncOfflineBatch} from "../lib/offline-operations.mjs";
const ids=Array.from({length:9},(_,i)=>"00000000-0000-4000-8000-"+String(i+1).padStart(12,"0"));
const scope={environment:"dev",userId:ids[0],businessId:ids[1],branchId:ids[2],cashId:ids[3],lease:ids[4]};
const now=10000000;
function fixture(){
  let state={...makeSnapshot(scope,[{id:ids[5],name:"Producto",price:1500,stock:5}],now),protocol:2};
  state=recordCash(state,[{product_id:ids[5],quantity:1}],2000,now+1,ids[6]).state;
  state=recordCash(state,[{product_id:ids[5],quantity:1}],2000,now+2,ids[7]).state;
  const h={state};
  return {h,save:async next=>{h.state=next;},check:s=>assertOfflineIdentity(s,scope)};
}
function ack(action,lease,payload){
  return {status:"synced",operation:payload.id,lease,sequence:payload.sequence,total:payload.total,serverId:ids[8]};
}
test("identidad exacta y arqueo local no equivale a cierre central",()=>{
  const {h}=fixture();
  assert.throws(()=>assertOfflineIdentity(h.state,{...scope,branchId:ids[8]}));
  assert.equal(localCashSummary(h.state).captured,3000);
  const counted=declareLocalCashCount(h.state,4000,now+3);
  assert.equal(counted.cashCount.counted,4000);
  assert.equal(counted.finished,undefined);
  assert.equal(pending(counted).length,2);
  assert.throws(()=>recordCash(counted,[{product_id:ids[5],quantity:1}],2000,now+4));
  assert.throws(()=>declareLocalCashCount(counted,4000,now+4));
  assert.throws(()=>declareLocalCashCount({...h.state,restored:true},4000,now+3));
});
test("pérdida de acuse reintenta el mismo UUID y respeta la secuencia",async()=>{
  const f=fixture(),calls=[];
  let first=true;
  const send=async(a,l,p)=>{calls.push(p.id);if(first){first=false;throw Error("network");}return ack(a,l,p);};
  assert.equal((await syncOfflineBatch(f.h,{...f,send})).status,"retry");
  assert.equal(f.h.state.sales[0].status,"queued");
  assert.equal((await syncOfflineBatch(f.h,{...f,send})).remaining,0);
  assert.deepEqual(calls,[ids[6],ids[6],ids[7]]);
  assert.equal(localCashSummary(f.h.state).confirmed,3000);
});
test("rechazo de servidor detiene los siguientes envíos automáticos",async()=>{
  const f=fixture();
  const send=async()=>{throw Object.assign(Error("denegado"),{code:"P0001"});};
  assert.equal((await syncOfflineBatch(f.h,{...f,send})).status,"review");
  assert.equal(f.h.state.sales[1].status,"queued");
  assert.equal((await syncOfflineBatch(f.h,{...f,automatic:true,send:()=>assert.fail()})).status,"review");
});
test("una identidad incorrecta no modifica ni transmite operaciones",async()=>{
  const f=fixture();
  await assert.rejects(syncOfflineBatch(f.h,{...f,check:s=>assertOfflineIdentity(s,{...scope,userId:ids[8]}),send:()=>assert.fail()}));
  assert.equal(f.h.state.sales[0].status,"queued");
});

import {quoteReservedCash} from "../lib/offline-operations.mjs";
test("cotización local y cobro usan los mismos centavos y reserva",()=>{
  const {h}=fixture();
  const items=[{product_id:ids[5],quantity:2}];
  const total=quoteReservedCash(h.state,items);
  assert.equal(total,3000);
  assert.equal(recordCash(h.state,items,total,now+3).sale.total,total);
  assert.throws(()=>quoteReservedCash(h.state,[{product_id:ids[5],quantity:4}]));
  assert.throws(()=>quoteReservedCash(h.state,[...items,...items]));
  assert.throws(()=>quoteReservedCash({...h.state,stopped:true},items));
});
