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

import { createHmac } from "node:crypto";
import { pointSignature } from "../lib/pointSignature.ts";
test("Point verifies exact and lowercase HMAC, rejects replay, duplicate fields and virtual IDs",()=>{
  const id="ORD"+"B".repeat(26),now=1800000000000,ts=String(now/1000);
  for(const value of [id,id.toLowerCase()]) {
    const hash=createHmac("sha256","fixture").update("id:"+value+";request-id:req;ts:"+ts+";").digest("hex");
    const header="ts="+ts+",v1="+hash;
    assert.ok(pointSignature(header,"req",id,"fixture",now));
    assert.ok(!pointSignature(header,"other",id,"fixture",now));
    assert.ok(!pointSignature(header,"req",id,"fixture",now+600001));
    assert.ok(!pointSignature(header+",ts="+ts,"req",id,"fixture",now));
    assert.ok(!pointSignature(header,"req","ORDTST"+"B".repeat(26),"fixture",now));
  }
});
