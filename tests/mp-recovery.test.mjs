import test from "node:test";
import assert from "node:assert/strict";
import {scheduledRequest,nextCheck,maxAttempts} from "../lib/paymentRecovery.ts";
test("scheduler accepts only well-formed proof for database verification",()=>{
 const key="a".repeat(64);
 for(const header of [null,"Bearer undefined",key+"x","z".repeat(64),key+"\n"])
   assert.equal(scheduledRequest(header),null);
 assert.equal(scheduledRequest(key),key);
});
test("background retries back off and never exceed an hour between attempts",()=>{
 const minutes=Array.from({length:maxAttempts},(_,i)=>Date.parse(nextCheck(i,0))/60000);
 assert.deepEqual(minutes,[5,10,20,40,60,60,60,60,60,60]);
});
