import test from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {handlePointSandboxWebhook} from "../supabase/functions/point-sandbox-webhook-dev/handler.mjs";
const id="ORDTST01M9KJNVWCCWA8ZN4BY7BKWHXY", secret="fake-test-secret", requestId="delivery-1", ts="1797027473863";
const order={id,type:"point",external_reference:"qa_"+"a".repeat(48),config:{point:{terminal_id:"NEWLAND_N950__SBX0000001"}},status:"processed",transactions:{payments:[{amount:"20.00"}]}};
const request=(changes={})=>new Request("https://example.test/?type=order&data.id="+id,{method:"POST",headers:{"x-request-id":requestId,"x-signature":"ts="+ts+",v1="+createHmac("sha256",secret).update("id:"+id.toLowerCase()+";request-id:"+requestId+";ts:"+ts+";").digest("hex"),...changes},body:JSON.stringify({type:"order",data:{id},action:"order.processed"})});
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
