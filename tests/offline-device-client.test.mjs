import test from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {makeSnapshot,activateDeviceCash,captureDeviceMovement,captureDeviceCount,deviceCashBalance,recordCash} from "../public/offline-terminal/core.mjs";
import {signedDeviceRequest,syncDeviceBatch,devicePending,closeDeviceCash} from "../lib/offline-operations.mjs";
const ids=Array.from({length:12},(_,i)=>"00000000-0000-4000-8000-"+String(i+1).padStart(12,"0"));
const scope={environment:"dev",userId:ids[0],businessId:ids[1],branchId:ids[2],cashId:ids[3],lease:ids[4]};
const now=10000000;
function fixture(){
 const state={...makeSnapshot(scope,[{id:ids[5],name:"P",price:1000,stock:5}],now),protocol:2,
 deviceV3:{device:ids[6],keyHex:"ab".repeat(32),fundCents:5000,movements:[]}};
 return state;
}
test("activación con fondo fijo y diario local",()=>{
 let s=fixture();
 assert.throws(()=>recordCash(s,[{product_id:ids[5],quantity:1}],1000,now+1));
 assert.throws(()=>activateDeviceCash(s,4999,now+1));
 s=activateDeviceCash(s,5000,now+1);
 s=recordCash(s,[{product_id:ids[5],quantity:1}],1000,now+2,ids[7]).state;
 s=captureDeviceMovement(s,"expense",500,"retiro",now+3,ids[8]);
 assert.equal(deviceCashBalance(s),5500);
 assert.deepEqual(s.deviceV3.movements[0].payload.salesManifest,[ids[7]]);
 assert.throws(()=>captureDeviceMovement(s,"expense",6000,"retiro",now+4,ids[9]));
 s=captureDeviceCount(s,5500,now+4);
 assert.equal(s.stopped,true);
 assert.throws(()=>recordCash(s,[{product_id:ids[5],quantity:1}],1000,now+5));
});
test("firma WebCrypto compatible con HMAC SHA256",async()=>{
 const s=fixture(),p={test:"café"},r=await signedDeviceRequest(s,"audit",p);
 assert.equal(r.p_mac,createHmac("sha256",Buffer.from(s.deviceV3.keyHex,"hex")).update("mi-negocio-v3:"+scope.lease+":"+s.deviceV3.device+":audit:"+JSON.stringify(p)).digest("hex"));
});
test("sincroniza activación, venta, movimiento, venta posterior; reintenta cierre",async()=>{
 let s=activateDeviceCash(fixture(),5000,now+1);
 s=recordCash(s,[{product_id:ids[5],quantity:1}],1000,now+2,ids[7]).state;
 s=captureDeviceMovement(s,"income",500,"entrada",now+3,ids[8]);
 s=recordCash(s,[{product_id:ids[5],quantity:1}],1000,now+4,ids[9]).state;
 s=captureDeviceCount(s,7500,now+5);
 const h={state:s},calls=[],save=async next=>{h.state=next;},check=()=>{};
 const send=async args=>{
   const p=JSON.parse(args.p_wire);calls.push(args.p_action);
   const common={lease:scope.lease,device:s.deviceV3.device,cashId:scope.cashId};
   if(args.p_action==="activate")return {...common,status:"activated"};
   if(args.p_action==="sale")return {...common,status:"synced",operation:p.id,sequence:p.sequence,total:p.total,serverId:ids[10]};
   if(args.p_action==="movement")return {...common,status:"synced",operation:p.id,sequence:p.sequence,amountCents:p.amountCents};
   return {...common,status:"closed",operation:p.id,sequence:p.sequence,countedCents:p.countedCents,expectedCents:p.expectedCents};
 };
 const r=await syncDeviceBatch(h,{send,save,check});
 assert.equal(r.remaining,0);assert.equal(devicePending(h.state),0);
 assert.deepEqual(calls,["activate","sale","movement","sale"]);
 let first;
 await assert.rejects(closeDeviceCash(h,{save,check,expectedCents:7500,send:async a=>{first=a;throw Error("network");}}));
 await closeDeviceCash(h,{save,check,send:async a=>{assert.deepEqual(a,first);return send(a);}});
 assert.equal(h.state.finished,true);
});
