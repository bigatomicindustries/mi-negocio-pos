import test from "node:test";
import assert from "node:assert/strict";
import {checkoutIntentKey,readCheckoutIntent,saveCheckoutIntent,clearCheckoutIntent} from "../lib/pendingCheckoutIntent.ts";
import {recoverCheckoutPreference} from "../lib/checkoutPreferenceRecovery.ts";
import {checkoutUrl} from "../lib/checkoutShare.ts";
const branch="00000000-0000-4000-8000-000000000001",operation="00000000-0000-4000-8000-000000000002",key=checkoutIntentKey("business","actor",branch);
const payload={operation,branch,items:[{product_id:branch,quantity:1}],kind:null,value:null,total:15,customer:"",phone:"",concept:"QA"};
test("POS-004 persists exact original payload, survives remount and never overwrites another intent",()=>{
 const data=new Map();const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 saveCheckoutIntent(storage,key,payload);assert.deepEqual(readCheckoutIntent(storage,key),payload);
 assert.throws(()=>saveCheckoutIntent(storage,key,{...payload,total:99}));
 clearCheckoutIntent(storage,key,branch);assert.deepEqual(readCheckoutIntent(storage,key),payload);
 clearCheckoutIntent(storage,key,operation);assert.equal(readCheckoutIntent(storage,key),null);
 assert.throws(()=>saveCheckoutIntent({...storage,setItem(){}},key,payload));
});
test("POS-004 finds exactly one verified original preference, never creates one",async()=>{
 const r={id:operation,collector_id:"123",amount:15,expires_at:"2026-12-15T00:00:00Z"};
 const candidate={id:"pref",external_reference:r.id,collector_id:123};
 const detail={...candidate,expires:true,expiration_date_to:r.expires_at,items:[{id:r.id,quantity:1,currency_id:"MXN",unit_price:15}],init_point:"https://www.mercadopago.com.mx/checkout/v1/redirect?pref_id=pref"};
 const run=(search,pref=detail)=>recoverCheckoutPreference(r,async path=>path.includes("/search?")?search:pref,checkoutUrl);
 assert.deepEqual(await run({total:1,elements:[candidate]}),{preference_id:"pref",checkout_url:detail.init_point});
 for(const x of [{total:0,elements:[]},{total:2,elements:[candidate,candidate]},{total:1,elements:[{...candidate,collector_id:456}]}])await assert.rejects(run(x));
 await assert.rejects(run({total:1,elements:[candidate]},{...detail,items:[{...detail.items[0],unit_price:16}]}));
});
