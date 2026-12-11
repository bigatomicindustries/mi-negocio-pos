import test from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {handlePointSandboxWebhook} from "../supabase/functions/point-sandbox-webhook-dev/handler.mjs";
const id="ORDTST01M9KJNVWCCWA8ZN4BY7BKWHXY", secret="fake-test-secret", requestId="delivery-1", ts="1797027473863";
const order={id,type:"point",external_reference:"qa_"+"a".repeat(48),config:{point:{terminal_id:"NEWLAND_N950__SBX0000001"}},status:"processed",transactions:{payments:[{amount:"20.00"}]}};
const request=(changes={}, signedId=id)=>new Request("https://example.test/?type=order&data.id="+id,{method:"POST",headers:{"x-request-id":requestId,"x-signature":"ts="+ts+",v1="+createHmac("sha256",secret).update("id:"+signedId+";request-id:"+requestId+";ts:"+ts+";").digest("hex"),...changes},body:JSON.stringify({type:"order",data:{id},action:"order.processed"})});
const env={projectUrl:"https://pablbrladwjuczhazsms.supabase.co",secret,token:"APP_USR-fake",log:()=>{},read:async()=>Response.json(order)};
test("signed sandbox notification reads provider and acknowledges without writes",async()=>{
  assert.equal((await handlePointSandboxWebhook(request(),env)).status,200);
});
test("invalid signature, wrong environment, mismatched order and unavailable provider fail closed",async()=>{
  const noRead=()=>{throw Error("unexpected provider access")};
  assert.equal((await handlePointSandboxWebhook(request({"x-signature":"bad"}),{...env,read:noRead})).status,401);
  assert.equal((await handlePointSandboxWebhook(request(),{...env,projectUrl:"https://prod.example",read:noRead})).status,503);
  assert.equal((await handlePointSandboxWebhook(request(),{...env,read:async()=>Response.json({...order,config:{}})})).status,409);
  assert.equal((await handlePointSandboxWebhook(request(),{...env,read:async()=>new Response(null,{status:404})})).status,503);
});

test("accepts exact SDK manifest and documented lowercase for the same ID only",async()=>{
  assert.equal((await handlePointSandboxWebhook(request({},id),env)).status,200);
  assert.equal((await handlePointSandboxWebhook(request({},id.toLowerCase()),env)).status,200);
  assert.equal((await handlePointSandboxWebhook(request({},id.slice(0,-1)+"Z"),env)).status,401);
  const logs=[];
  const result=await handlePointSandboxWebhook(request({"x-signature":""}),{...env,log:(...args)=>logs.push(args),read:()=>{throw Error("unexpected lookup")}});
  assert.equal(result.status,401);
  assert.equal(JSON.parse(logs[0][1]).reason,"missing_signature");
});
