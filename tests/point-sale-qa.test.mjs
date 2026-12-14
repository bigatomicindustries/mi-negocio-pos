import test from "node:test";
import assert from "node:assert/strict";
import {handle} from "../supabase/functions/point-sale-qa-dev/handler.mjs";
import {pointOrderBody,pointEventBody,VIRTUAL_TERMINAL as terminal} from "../lib/pointOrders.ts";

const job = {phase:"read",reference:"qa_"+"1".repeat(48),id:"ORDTST"+"A".repeat(26),payment:"PAY"+"B".repeat(26)};
const me = {id:3732279320,site_id:"MLM",tags:["test_user"]};
const payment = {id:job.payment,status:"processed",status_detail:"accredited",amount:"20.00",paid_amount:"20"};
const order = {id:job.id,user_id:me.id,type:"point",currency:"MXN",status:"processed",
  external_reference:job.reference,config:{point:{terminal_id:terminal}},transactions:{payments:[payment]}};
async function call({project="https://pablbrladwjuczhazsms.supabase.co",proof="a".repeat(64),account=me,task=job,remote=order}={}) {
  const calls=[];
  const response=await handle(new Request("https://example.test",{method:"POST",headers:{"x-qa-proof":proof}}),
    {project,service:"fixture",token:"APP_USR-fixture",pointOrderBody,pointEventBody,terminal,send:async(url,options)=>{
      calls.push([url,options]);
      if(url.includes("/rpc/")) return Response.json(task);
      if(url.endsWith("/users/me")) return Response.json(account);
      if(url.endsWith("/events")) return new Response(null,{status:204});
      return Response.json(remote);
    }});
  return {status:response.status,body:await response.json(),calls};
}
test("DEV proof and seller are required before even reading the virtual terminal",async()=>{
  for(const options of [{project:"https://other.supabase.co"},{proof:""}])
    assert.equal((await call(options)).calls.length,0);
  assert.equal((await call({task:null})).status,401);
  for(const account of [{...me,tags:[]},{...me,id:1},{...me,site_id:"MLA"}])
    assert.equal((await call({account})).calls.length,2);
});
test("only a matching GET can settle the DEV order",async()=>{
  const verified=await call();
  assert.equal(verified.body.state,"paid");
  assert.equal(verified.calls.at(-1)[1].method,"GET");
  for(const diff of [{id:"ORD"+"C".repeat(26)},{user_id:2},{user_id:null},{currency:"USD"},{external_reference:"other"},
    {config:{}},{transactions:{payments:[payment,payment]}},{total_paid_amount:"15"},
    ...[{status:"failed"},{status_detail:"pending"},{id:"PAY"+"C".repeat(26)},{amount:"10"},{paid_amount:"19.99"}]
      .map(change=>({transactions:{payments:[{...payment,...change}]}}))])
    assert.equal((await call({remote:{...order,...diff}})).status,409);
  assert.equal((await call({remote:{...order,status:"refunded"}})).body.state,"review");
});
test("creation is idempotent, event acknowledgement never means payment",async()=>{
  const result=await call({task:{...job,phase:"create"}});
  assert.equal(result.body.state,"created");
  assert.equal(result.calls.at(-1)[1].headers["X-Idempotency-Key"],job.reference);
  const created={...order,status:"created"};
  const simulated=await call({task:{...job,phase:"simulate"},remote:created});
  assert.equal(simulated.body.state,"pending");
  assert.ok(simulated.calls.at(-1)[0].endsWith("/events"));
  assert.equal((await call({remote:created})).calls.at(-1)[1].method,"GET");
});
