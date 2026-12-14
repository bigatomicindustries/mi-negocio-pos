import test from "node:test";
import assert from "node:assert/strict";
import {scheduledRequest,nextCheck,maxAttempts} from "../lib/paymentRecovery.ts";
test("scheduled reconciliation requires a strong, exact bearer",()=>{
 const key="k".repeat(40);
 for(const header of [null,"Bearer undefined","Bearer "+key+"x","Bearer "+"z".repeat(40),key])
   assert.equal(scheduledRequest(header,key),false);
 assert.equal(scheduledRequest("Bearer short","short"),false);
 assert.equal(scheduledRequest("Bearer undefined",undefined),false);
 assert.equal(scheduledRequest("Bearer "+key,key),true);
});
test("background retries back off and never exceed an hour between attempts",()=>{
 const minutes=Array.from({length:maxAttempts},(_,i)=>Date.parse(nextCheck(i,0))/60000);
 assert.deepEqual(minutes,[5,10,20,40,60,60,60,60,60,60]);
});
