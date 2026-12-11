import test from "node:test";
import assert from "node:assert/strict";
import { manualScope,prepareManual,readManual,submitManual } from "../lib/pending-manual-operation.ts";
import { makeCsv } from "../lib/report-csv.ts";
function store(){const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};}
test("manual operation persists before dispatch and exact retry preserves identity",async()=>{
 const s=store(),scope=manualScope("b","u","br","cash"),args={p_cash_session_id:"c",p_amount:10};
 const p=prepareManual(s,scope,"register_web_cash_movement",args,()=>"op");
 await assert.rejects(submitManual(s,p,async()=>{throw new Error("network")}),/network/);
 assert.equal(readManual(s,scope).id,"op");
 assert.equal(prepareManual(s,scope,p.rpc,args,()=>"different").id,"op");
 assert.throws(()=>prepareManual(s,scope,p.rpc,{...args,p_amount:20}),/pendiente/);
 await submitManual(s,p,async(rpc,a)=>{assert.equal(a.p_operation_id,"op");return {data:{id:"movement",reference_id:"op"},error:null}});
 assert.equal(readManual(s,scope),null);
});
test("manual operation remains on uncertain response and clears on explicit rejection",async()=>{
 const s=store(),scope=manualScope("b","u","br","inventory"),p=prepareManual(s,scope,"register_web_inventory_movement",{p_quantity:3},()=>"op");
 await assert.rejects(submitManual(s,p,async()=>({data:{stock_after:3},error:null})),/confirmación/);
 assert.ok(readManual(s,scope));
 await assert.rejects(submitManual(s,p,async()=>({data:null,error:{code:"22023",message:"invalid"}})));
 assert.equal(readManual(s,scope),null);
});
test("CSV escapes quotes and protects text formulas without changing numeric negatives",()=>{
 const c=makeCsv([["a,b",'a"b',"=1+1","  +cmd",-3,0,null]]);
 assert.equal(c,"\uFEFF\"a,b\",\"a\"\"b\",\"'=1+1\",\"'  +cmd\",-3,0,\"\"\r\n");
});
