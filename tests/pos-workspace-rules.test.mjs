import test from "node:test";
import assert from "node:assert/strict";
import { addToCart,incrementCart,decrementCart,canIncrement,weightHint,quotedItem,quoteMatches } from "../app/ventas/sales-cart-rules.ts";
import { normalizeReturnQuantity } from "../app/components/sale-detail/return-rules.ts";
const piece={id:"piece",name:"Pieza",barcode:null,stock:2,sale_price:10,minimum_stock:0,sale_unit:"piece"};
const kg={...piece,id:"kg",sale_unit:"kg",stock:0.5};
test("cart rules preserve whole units, stock cap and immutability",()=>{const original=[];const first=addToCart(original,piece);assert.equal(original.length,0);assert.equal(first[0].quantity,1);const full=incrementCart(first,piece.id);assert.equal(full[0].quantity,2);assert.equal(incrementCart(full,piece.id)[0].quantity,2);assert.equal(addToCart(full,piece)[0].quantity,2);assert.deepEqual(decrementCart(first,piece.id),[]);assert.deepEqual(addToCart([],{...piece,stock:0}),[]);});
test("weight rules preserve fractional stock and 250g increments",()=>{const first=addToCart([],kg);assert.equal(first[0].quantity,.25);assert.equal(incrementCart(first,kg.id)[0].quantity,.5);assert.equal(addToCart([],{...kg,stock:.125})[0].quantity,.125);assert.deepEqual(decrementCart(first,kg.id),[]);});
test("return inputs reject invalid quantities without replacing the operator entry",()=>{
  const item={returnable:true,available_quantity:1,sale_unit:"piece"};
  for(const raw of ["9","1.5","-1","invalid","1e0"])assert.equal(normalizeReturnQuantity(item,raw),null);
  assert.equal(normalizeReturnQuantity(item,""),0);
  assert.equal(normalizeReturnQuantity({...item,returnable:false},"1"),null);
  assert.equal(normalizeReturnQuantity({...item,sale_unit:"kg"},"0.1236"),null);
  assert.equal(normalizeReturnQuantity({...item,sale_unit:"kg"},"0,125"),.125);
});
test("quarter kg controls explain and respect the remaining stock",()=>{
 const item={...piece,sale_unit:"kg",quantity:1.9};
 assert.equal(canIncrement(item),false);
 assert.match(weightHint(item),/0.100 kg/);
 assert.equal(canIncrement({...item,quantity:1.75}),true);
});
test("cart displays server base price and reconciles split discounted lines",()=>{
 const item={...piece,quantity:2,sale_price:15};
 const lines=[21.33,21.34].map(subtotal=>({product_id:item.id,quantity:1,subtotal,base_price:22,unit_price:subtotal}));
 const quote={lines,total:42.67};
 const expected=[{product_id:item.id,quantity:2}];
 assert.deepEqual(quotedItem(item,quote),{price:22,subtotal:42.67,changed:true});
 assert.equal(quoteMatches(expected,quote),true);
 assert.equal(quoteMatches(expected,{...quote,total:42.68}),false);
 assert.equal(quoteMatches(expected,{lines:[lines[0]],total:21.33}),false);
});
