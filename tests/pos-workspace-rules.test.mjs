import test from "node:test";
import assert from "node:assert/strict";
import { addToCart,incrementCart,decrementCart } from "../app/ventas/sales-cart-rules.ts";
import { normalizeReturnQuantity } from "../app/components/sale-detail/return-rules.ts";
const piece={id:"piece",name:"Pieza",barcode:null,stock:2,sale_price:10,minimum_stock:0,sale_unit:"piece"};
const kg={...piece,id:"kg",sale_unit:"kg",stock:0.5};
test("cart rules preserve whole units, stock cap and immutability",()=>{const original=[];const first=addToCart(original,piece);assert.equal(original.length,0);assert.equal(first[0].quantity,1);const full=incrementCart(first,piece.id);assert.equal(full[0].quantity,2);assert.equal(incrementCart(full,piece.id)[0].quantity,2);assert.equal(addToCart(full,piece)[0].quantity,2);assert.deepEqual(decrementCart(first,piece.id),[]);assert.deepEqual(addToCart([],{...piece,stock:0}),[]);});
test("weight rules preserve fractional stock and 250g increments",()=>{const first=addToCart([],kg);assert.equal(first[0].quantity,.25);assert.equal(incrementCart(first,kg.id)[0].quantity,.5);assert.equal(addToCart([],{...kg,stock:.125})[0].quantity,.125);assert.deepEqual(decrementCart(first,kg.id),[]);});
test("return quantity clamps and rounds exactly as the original form",()=>{const item={returnable:true,available_quantity:2,sale_unit:"piece"};assert.equal(normalizeReturnQuantity(item,"3"),2);assert.equal(normalizeReturnQuantity(item,"1.9"),1);assert.equal(normalizeReturnQuantity(item,""),0);assert.equal(normalizeReturnQuantity(item,"-1"),0);assert.equal(normalizeReturnQuantity(item,"invalid"),null);assert.equal(normalizeReturnQuantity({...item,returnable:false},"1"),null);assert.equal(normalizeReturnQuantity({...item,sale_unit:"kg"},"0.1236"),.124);});
