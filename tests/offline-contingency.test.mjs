import test from "node:test";
import assert from "node:assert/strict";
import {cents,makeSnapshot,recordCash,syncSale,assertSameScope} from "../public/offline-terminal/core.mjs";
const ids=Array.from({length:8},(_,i)=>"00000000-0000-4000-8000-"+String(i+1).padStart(12,"0"));
const scope={environment:"dev",userId:ids[0],businessId:ids[1],branchId:ids[2],cashId:ids[3]};
const now=10_000_000;
const base=()=>makeSnapshot(scope,[{id:ids[4],name:"Test",barcode:"ABC",stock:3,price:1250}],now);
const record=(s=base())=>recordCash(s,[{product_id:ids[4],quantity:2}],3000,now+1,ids[5]);
function fixture(){
 let s=record().state,prepared=0,confirmed=0,acked=0,own=false;
 const quote={total:25,discount:0,lines:[{product_id:ids[4],quantity:2,unit_price:12.5}]};
 const api={scope:async()=>scope,find:async()=>own,quote:async()=>quote,
  prepare:async a=>{assert.equal(a.p_client_operation_id,ids[5]);prepared++;own=true},
  confirm:async a=>{assert.equal(a.p_client_operation_id,ids[5]);confirmed++;return {status:"committed",response:{sale_id:ids[6],total:25,number:"DEV-1"}}},
  ack:async()=>{acked++}};
 return {api,quote,get:()=>s,save:async n=>{s=n},counts:()=>({prepared,confirmed,acked})};
}
test("centavos exactos y fracciones inválidas",()=>{assert.equal(cents("12.50"),1250);assert.throws(()=>cents("0.001"))});
test("venta local modifica una copia del inventario y total",()=>{const original=base(),{state,sale}=record(original);assert.equal(sale.total,2500);assert.equal(state.catalog[0].stock,1);assert.equal(original.catalog[0].stock,3);assert.equal(sale.paid-sale.total,500)});
test("no permite stock ni efectivo insuficiente",()=>{const s=base();assert.throws(()=>recordCash(s,[{product_id:ids[4],quantity:4}],5000,now+1,ids[5]));assert.throws(()=>recordCash(s,[{product_id:ids[4],quantity:2}],200,now+1,ids[5]));assert.equal(s.catalog[0].stock,3)});
test("rechaza duplicados y autorización vencida",()=>{assert.throws(()=>recordCash(base(),[{product_id:ids[4],quantity:1},{product_id:ids[4],quantity:1}],5000,now+1,ids[5]));assert.throws(()=>recordCash(base(),[{product_id:ids[4],quantity:1}],5000,now+8*3600000,ids[5]))});
test("aislamiento de usuario y caja",()=>{assert.throws(()=>assertSameScope(scope,{...scope,cashId:ids[7]}));assert.throws(()=>assertSameScope(scope,{...scope,userId:ids[7]}))});
test("conciliación y reintento de operación sincronizada",async()=>{const f=fixture();await syncSale(f.get(),ids[5],f.api,f.save);assert.equal(f.get().sales[0].status,"synced");assert.equal(f.counts().prepared,1);await syncSale(f.get(),ids[5],f.api,f.save);assert.equal(f.counts().prepared,1)});
test("pérdida de conexión después de preparar conserva UUID",async()=>{const f=fixture(),prep=f.api.prepare;f.api.prepare=async a=>{await prep(a);throw Error("network")};await assert.rejects(syncSale(f.get(),ids[5],f.api,f.save));assert.equal(f.get().sales[0].status,"sending");await syncSale(f.get(),ids[5],f.api,f.save);assert.equal(f.counts().prepared,1);assert.equal(f.get().sales[0].status,"synced")});
test("ACK perdido se reintenta sin confirmar de nuevo",async()=>{const f=fixture(),ack=f.api.ack;f.api.ack=async a=>{await ack(a);throw Error("network")};await assert.rejects(syncSale(f.get(),ids[5],f.api,f.save));assert.equal(f.get().sales[0].status,"committed_needs_ack");f.api.ack=ack;await syncSale(f.get(),ids[5],f.api,f.save);assert.equal(f.counts().confirmed,1);assert.equal(f.get().sales[0].status,"synced")});
test("precio cambiado bloquea preparación",async()=>{const f=fixture();f.quote.total=26;await assert.rejects(syncSale(f.get(),ids[5],f.api,f.save));assert.equal(f.counts().prepared,0);assert.equal(f.get().sales[0].status,"queued")});
test("rechazo se conserva y no se reconoce automáticamente",async()=>{const f=fixture();f.api.confirm=async()=>({status:"rejected",message:"Sin stock"});await assert.rejects(syncSale(f.get(),ids[5],f.api,f.save));assert.equal(f.get().sales[0].status,"review");assert.equal(f.counts().acked,0)});


import {assertCartCurrent} from "../public/offline-terminal/core.mjs";
test("impide cobrar una selección anterior tras cambios en otra pestaña", () => {
  for (const change of [
    s => s.scope.cashId = ids[7],
    s => s.catalog[0].price++,
    s => s.catalog[0].stock--,
    s => s.preparedAt++
  ]) {
    const before = base(), after = structuredClone(before);
    change(after);
    assert.throws(() => assertCartCurrent(before, after));
  }
  assert.doesNotThrow(() => assertCartCurrent(base(), structuredClone(base())));
});

import {reconcileOne,pending} from "../public/offline-terminal/core.mjs";
test("producción exige reserva y detiene ventas al finalizar",()=>{
 const s=base();s.scope={...scope,environment:"prod"};
 assert.throws(()=>record(s));s.scope.lease=ids[7];
 assert.equal(record(s).sale.total,2500);
 s.stopped=true;assert.throws(()=>record(s));
});
test("respuesta perdida y cancelación concurrente respetan el folio confirmado", async()=>{
 const s=record().state;s.scope={...scope,environment:"prod",lease:ids[7]};
 let first;
 await assert.rejects(reconcileOne(s,ids[5],async(a,l,d)=>{first=d;throw Error("sin red")}));
 const next=await reconcileOne(s,ids[5],async(a,l,d)=>{
   assert.equal(a,"refund");assert.equal(l,ids[7]);assert.deepEqual(d,first);
   return {status:"synced",serverId:ids[6]};
 },"refund");
 assert.equal(next.sales[0].status,"synced");assert.equal(pending(next).length,0);
 assert.equal(pending(s).length,1);
});
test("cancelar conserva ticket y no permite enviarlo de nuevo",async()=>{
 const s=record().state;
 const next=await reconcileOne(s,ids[5],async()=>({status:"refunded"}),"refund");
 assert.equal(next.sales[0].status,"refunded");
 assert.equal(await reconcileOne(next,ids[5],()=>assert.fail()),next);
});

import {cancelPendingSale,withStatus} from "../public/offline-terminal/core.mjs";
test("cancelación con cola obsoleta: venta ya conciliada no autoriza devolver efectivo",async()=>{
 const s=withStatus(record().state,ids[5],"synced");
 await assert.rejects(cancelPendingSale(s,ids[5],()=>assert.fail("no enviar")) , /flujo de devoluciones/);
});
test("cancelación repetida o venta ausente nunca autoriza devolver efectivo",async()=>{
 const s=withStatus(record().state,ids[5],"refunded");
 await assert.rejects(cancelPendingSale(s,ids[5],()=>assert.fail("no enviar")), /no lo devuelvas dos veces/);
 await assert.rejects(cancelPendingSale(s,ids[6],()=>assert.fail("no enviar")), /ya no está/);
});
test("cancelación explícita persiste el resultado real, incluso si el servidor ya concilió",async()=>{
 const s=record().state;
 const canceled=await cancelPendingSale(s,ids[5],async(action)=>{assert.equal(action,"refund");return {status:"refunded"}});
 assert.equal(canceled.sales[0].status,"refunded");
 const committed=await cancelPendingSale(s,ids[5],async()=>({status:"synced",serverId:ids[6]}));
 assert.equal(committed.sales[0].status,"synced");
 await assert.rejects(cancelPendingSale(s,ids[5],async()=>({status:"pending"})), /Sin confirmación/);
});
