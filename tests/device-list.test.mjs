import test from "node:test";
import assert from "node:assert/strict";
import {parseDevicePage,parseDeviceUsage,sliceDevicePage,DEVICE_PAGE_SIZE} from "../lib/device-list.ts";

test("device usage is independent of the historical page",()=>{
  const devices = [{status:"active"},...Array.from({length:105},()=>({status:"revoked"}))].reverse();
  const firstPage=devices.slice(0,100);
  assert.equal(firstPage.filter(d=>d.status==="active").length,0);
  const official=devices.filter(d=>d.status==="active").length;
  const history=parseDevicePage(new URLSearchParams("status=revoked&page=0"));
  const result=sliceDevicePage(devices.filter(d=>d.status==="revoked").slice(history.from,history.to+1),history);
  assert.equal(result.dispositivos.length,25);
  assert.equal(result.hasMore,true);
  assert.equal(parseDeviceUsage(official),1);
  assert.equal(parseDeviceUsage("1"),1);
  const last=parseDevicePage(new URLSearchParams("status=revoked&page=4"));
  assert.deepEqual(sliceDevicePage(devices.filter(d=>d.status==="revoked").slice(last.from,last.to+1),last),{dispositivos:Array.from({length:5},()=>({status:"revoked"})),page:4,status:"revoked",hasMore:false});
});
test("invalid counts never become zero",()=>{
  for(const invalid of [null,undefined,"",false,[],{},-1,1.5,"1.0",Infinity,NaN,Number.MAX_SAFE_INTEGER+1])assert.equal(parseDeviceUsage(invalid),null);
  assert.equal(parseDeviceUsage(0),0);
});
test("bounded and deterministic pagination parameters",()=>{
  assert.deepEqual(parseDevicePage(new URLSearchParams()),{status:"all",page:0,from:0,to:DEVICE_PAGE_SIZE});
  assert.deepEqual(parseDevicePage(new URLSearchParams("status=active&page=1")),{status:"active",page:1,from:25,to:50});
  for(const query of ["page=-1","page=1.5","page=1e3","page=10000000","page=","status=unknown"])assert.equal(parseDevicePage(new URLSearchParams(query)),null);
});
