import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

test("recarga sin red desde caché aislada, sin capturar POS ni API",async()=>{
 const root=new URL("../public/offline-terminal/",import.meta.url);
 const origin="https://dev.example/offline-terminal/";
 const events={}, entries=new Map();
 const self={location:{href:origin+"sw.js"},addEventListener:(k,fn)=>events[k]=fn,
   skipWaiting:async()=>{},clients:{claim:async()=>{}}};
 const cache={put:async(url,r)=>entries.set(url,r),match:async r=>entries.get(r.url||r)};
 const caches={open:async()=>cache,keys:async()=>[]};
 let online=true;
 const fetch=async url=>{
   assert.ok(online);
   assert.ok(url.startsWith(origin));
   return new Response(await readFile(new URL(url.slice(origin.length),root)));
 };
 vm.runInNewContext(await readFile(new URL("sw.js",root),"utf8"),{URL,self,caches,fetch});
 let result;
 const waitUntil=p=>{result=p};
 events.install({waitUntil});await result;
 events.activate({waitUntil});await result;
 online=false;
 function load(url,mode="navigate"){
   let response;
   events.fetch({request:{method:"GET",url,mode},respondWith:p=>{response=p}});
   return response;
 }
 assert.equal(entries.size,5);
 assert.match(await (await load(origin+"index.html")).clone().text(),/Mi Negocio Offline/);
 for(const asset of ["core.mjs","terminal.mjs","manifest.webmanifest","icon.svg"])
   assert.ok((await load(origin+asset,"cors")).ok);
 assert.equal(load("https://dev.example/contingencia"),undefined);
 assert.equal(load("https://dev.example/api/ventas","cors"),undefined);
 assert.equal(load("https://other.example/offline-terminal/index.html"),undefined);
});
