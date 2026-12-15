import test from "node:test";
import assert from "node:assert/strict";
import {saleDraftKey,readSaleDrafts,writeSaleDrafts,updateSaleDraft,parkSaleDraft,resumeSaleDraft,removeSaleDraft,emptySaleDraftBook} from "../lib/saleDrafts.ts";
const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const item={id:id(10),name:"Arroz",barcode:null,stock:5,minimum_stock:1,sale_price:25,sale_unit:"kg",quantity:1.25,quantityDraft:"1.250"};
const storage=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};};
test("AF-004 drafts are isolated by business, branch and cashier and survive reload",()=>{
 const s=storage(),key=saleDraftKey(id(1),id(2),id(3));
 let b=updateSaleDraft(emptySaleDraftBook(),[item],"fixed","2.5",id(11),100);
 let raw=writeSaleDrafts(s,key,null,b);
 assert.deepEqual(readSaleDrafts(s,key).book,b);
 for(const k of [saleDraftKey(id(4),id(2),id(3)),saleDraftKey(id(1),id(5),id(3)),saleDraftKey(id(1),id(2),id(6))])assert.equal(readSaleDrafts(s,k).book.active,null);
 b=parkSaleDraft(b);raw=writeSaleDrafts(s,key,raw,b);
 b=updateSaleDraft(b,[{...item,quantity:2}],"percent","5",id(12),200);
 b=resumeSaleDraft(b,id(11));raw=writeSaleDrafts(s,key,raw,b);
 assert.equal(b.active.id,id(11));assert.equal(b.active.manualValue,"2.5");assert.equal(b.active.cart[0].quantityDraft,"1.250");assert.equal(b.waiting[0].id,id(12));
 b=removeSaleDraft(b,id(11));writeSaleDrafts(s,key,raw,b);
 assert.equal(readSaleDrafts(s,key).book.active,null);assert.equal(readSaleDrafts(s,key).book.waiting[0].id,id(12));
});
test("AF-004 stale writes cannot overwrite the current book; corrupt data fails closed",()=>{
 const s=storage(),key=saleDraftKey(id(1),id(2),id(3));
 const b=updateSaleDraft(emptySaleDraftBook(),[item],"percent","",id(11),100);
 const raw=writeSaleDrafts(s,key,null,b);
 assert.throws(()=>writeSaleDrafts(s,key,null,emptySaleDraftBook()),/otra pestaña/);
 assert.equal(readSaleDrafts(s,key).raw,raw);
 s.setItem(key,"{broken");assert.throws(()=>readSaleDrafts(s,key));
});
