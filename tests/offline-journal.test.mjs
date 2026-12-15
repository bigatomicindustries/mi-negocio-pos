import test from "node:test";
import assert from "node:assert/strict";
import {openingIntent,resumeOpening,recordCash,manifest,verifyBackup,reconcileOne,closeLease,MAX_LEASE_MS,cents} from "../public/offline-terminal/core.mjs";
const id=()=>crypto.randomUUID();
const scope={userId:id(),businessId:id(),branchId:id(),cashId:id(),environment:"dev",lease:id()};
const product={id:id(),price:1500,stock:5,name:"Prueba"};
const intent=openingIntent(scope,5);
const opened={protocol:2,lease:scope.lease,startMs:1,expiresMs:1+MAX_LEASE_MS,catalog:[product]};
const base=await resumeOpening(intent,async()=>opened,()=>1);
const sell=(s,now)=>recordCash(s,[{product_id:product.id,quantity:1}],2000,now);
test("la intención detenida conserva UUID y caja tras perder la respuesta",async()=>{
  await assert.rejects(resumeOpening(intent,async()=>{throw Error("red")}));
  assert.throws(()=>sell(intent,2));
  const state=await resumeOpening(intent,async(action,lease,data)=>{
    assert.equal(lease,scope.lease);assert.equal(data.cash,scope.cashId);return opened;
  });
  assert.deepEqual(state,base);
});
test("la secuencia detecta huecos, retroceso del reloj y copias anteriores",async()=>{
  const first=sell(base,3),second=sell(first.state,4);
  assert.throws(()=>sell(second.state,3));
  assert.throws(()=>manifest({...second.state,sales:[second.sale]}));
  await assert.rejects(verifyBackup(first.state,async()=>({lease:scope.lease,manifest:manifest(second.state)})));
  assert.equal(first.sale.cash.net,1500);
});
test("un acuse de otra operación o importe no liquida la venta",async()=>{
  const {sale,state}=sell(base,5);
  const ack={status:"synced",serverId:id(),operation:sale.id,total:1500,sequence:1,lease:scope.lease};
  for(const mismatch of [{operation:id()},{lease:id()},{sequence:2},{total:1600}]){
    await assert.rejects(reconcileOne(state,sale.id,async()=>({...ack,...mismatch})));
  }
  const confirmed=await reconcileOne(state,sale.id,async()=>ack);
  const stopped={...confirmed,stopped:true};
  await assert.rejects(closeLease(stopped,async()=>null));
  const finish=async(action,lease,data)=>{
    assert.deepEqual(data.manifest,[sale.id]);
    return {lease,finished:true};
  };
  await assert.rejects(closeLease({...stopped,restored:true},finish));
  assert.ok((await closeLease(stopped,finish)).finished);
});
test("rechaza importes ambiguos y acepta decimales exactos",()=>{
  for(const input of ["1e4","0.000000001"," ",true,Infinity])assert.throws(()=>cents(input));
  assert.equal(cents("0.29"),29);
});
