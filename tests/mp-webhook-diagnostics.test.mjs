import test from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {checkoutSignatureResult,validCheckoutSignature} from "../lib/checkoutSignature.ts";
test("Webhook diagnostic preserves strict signature verification",()=>{
 const now=1797274970000,id="123456",rid="fixture",secret="synthetic-not-a-real-key",ts=String(now);
 const h=createHmac("sha256",secret).update(`id:${id};request-id:${rid};ts:${ts};`).digest("hex");
 const header=`ts=${ts},v1=${h}`;
 assert.equal(checkoutSignatureResult(id,rid,header,secret,now),"verified");
 assert.equal(validCheckoutSignature(id,rid,header,secret,now),true);
 for(const [args,reason] of [
 [[id,rid,header,undefined,now],"missing_secret"],
 [[id,null,header,secret,now],"missing_request_id"],
 [["",rid,header,secret,now],"invalid_data_id"],
 [[id,rid,null,secret,now],"missing_signature"],
 [[id,rid,header+",ts="+ts,secret,now],"malformed_signature"],
 [[id,rid,header,secret,now+600001],"timestamp_outside_window"],
 [[id,rid,header,"wrong",now],"signature_mismatch"]
 ]) {assert.equal(checkoutSignatureResult(...args),reason);assert.equal(validCheckoutSignature(...args),false);}
});
