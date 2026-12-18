import test from "node:test";
import assert from "node:assert/strict";
import {createDisplayCache} from "../lib/display-cache.ts";
test("display cache expires after 30 seconds and can be invalidated",()=>{
 let now=0;const cache=createDisplayCache(()=>now);
 cache.set("rows",[{id:"a"}]);now=29999;assert.deepEqual(cache.get("rows"),[{id:"a"}]);
 now=30000;assert.equal(cache.get("rows"),undefined);
 cache.set("rows",[]);cache.delete("rows");assert.equal(cache.get("rows"),undefined);
 cache.set("a",1);cache.set("b",2);cache.clear();assert.equal(cache.get("a"),undefined);assert.equal(cache.get("b"),undefined);
});
test("a different scope starts with an empty store, snapshots do not share source state",()=>{
 const a=createDisplayCache(),b=createDisplayCache();const data={items:[1]};
 a.set("list",data);data.items.push(2);
 assert.deepEqual(a.get("list"),{items:[1]});assert.equal(b.get("list"),undefined);
 b.set("list",{items:[3]});assert.deepEqual(a.get("list"),{items:[1]});
});
test("cache is bounded by entry count, entry size and total bytes",()=>{
 const cache=createDisplayCache();
 for(let n=0;n<25;n++)cache.set("k"+n,n);
 assert.equal(cache.get("k0"),undefined);assert.equal(cache.get("k24"),24);
 cache.set("large","x".repeat(600000));assert.equal(cache.get("large"),undefined);
 cache.clear();for(let n=0;n<6;n++)cache.set("b"+n,"x".repeat(450000));
 assert.equal(cache.get("b0"),undefined);assert.ok(cache.get("b5"));
});
