import test from "node:test";
import assert from "node:assert/strict";
import { saleQuoteKey, scheduleSaleQuote, SALE_QUOTE_DEBOUNCE_MS } from "../app/ventas/sale-quote-request.ts";

const cart=[{id:"a",quantity:1,stock:8,name:"A"},{id:"b",quantity:0.25,stock:3}];
const key=(branch="branch",items=cart,kind=null,value=null,invalid=false,retry=0)=>saleQuoteKey(branch,items,kind,value,invalid,retry);
const flush=async()=>{await Promise.resolve();await Promise.resolve();};

test("quote identity includes exactly the server inputs and retry epoch",()=>{
  const original=key();
  assert.equal(key("branch",cart.map(p=>({...p,stock:99,name:"Other"}))),original);
  assert.notEqual(key("other"),original);
  assert.notEqual(key("branch",[{...cart[0],quantity:2},cart[1]]),original);
  assert.notEqual(key("branch",[...cart].reverse()),original);
  assert.notEqual(key("branch",cart,"percent",5),key("branch",cart,"fixed",5));
  assert.notEqual(key("branch",cart,"percent",5),key("branch",cart,"percent",6));
  assert.notEqual(key("branch",cart,null,null,false,1),original);
  assert.equal(key("branch",[]),null);
  assert.equal(key("branch",cart,null,null,true),null);
  assert.equal(saleQuoteKey(undefined,cart,null,null,false,0),null);
  assert.deepEqual(JSON.parse(original)[0],{p_branch_id:"branch",p_items:[{product_id:"a",quantity:1},{product_id:"b",quantity:0.25}],p_manual_kind:null,p_manual_value:null});
});

test("rapid changes dispatch only the final quote",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const requests=[],results=[];
  const start=n=>scheduleSaleQuote(async()=>{requests.push(n);return n;},v=>results.push(v),assert.fail);
  const first=start(1);t.mock.timers.tick(60);first();
  const second=start(2);t.mock.timers.tick(60);second();
  start(3);t.mock.timers.tick(SALE_QUOTE_DEBOUNCE_MS-1);
  assert.deepEqual(requests,[]);
  t.mock.timers.tick(1);await flush();
  assert.deepEqual(requests,[3]);assert.deepEqual(results,[3]);
});

test("aborted in-flight success and failure cannot publish even if transport ignores abort",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  let resolveOld,rejectOld,signalOld;
  const successes=[],errors=[];
  const stop=scheduleSaleQuote(signal=>{signalOld=signal;return new Promise(resolve=>{resolveOld=resolve;});},v=>successes.push(v),e=>errors.push(e));
  t.mock.timers.tick(SALE_QUOTE_DEBOUNCE_MS);stop();assert.equal(signalOld.aborted,true);
  const stopFailure=scheduleSaleQuote(()=>new Promise((_,reject)=>{rejectOld=reject;}),v=>successes.push(v),e=>errors.push(e));
  t.mock.timers.tick(SALE_QUOTE_DEBOUNCE_MS);stopFailure();
  scheduleSaleQuote(async()=>42,v=>successes.push(v),e=>errors.push(e));
  t.mock.timers.tick(SALE_QUOTE_DEBOUNCE_MS);await flush();
  resolveOld(1);rejectOld(new Error("obsolete"));await flush();
  assert.deepEqual(successes,[42]);assert.deepEqual(errors,[]);
});

test("current failure surfaces and a new request can recover",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const errors=[],results=[];
  scheduleSaleQuote(async()=>{throw new Error("network");},v=>results.push(v),e=>errors.push(e.message));
  t.mock.timers.tick(SALE_QUOTE_DEBOUNCE_MS);await flush();
  assert.deepEqual(errors,["network"]);assert.deepEqual(results,[]);
  scheduleSaleQuote(async()=>15,v=>results.push(v),assert.fail);
  t.mock.timers.tick(SALE_QUOTE_DEBOUNCE_MS);await flush();
  assert.deepEqual(results,[15]);
});
