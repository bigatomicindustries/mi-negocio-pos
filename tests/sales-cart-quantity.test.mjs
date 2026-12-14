import test from "node:test";
import assert from "node:assert/strict";
import {editCartQuantity,quantityError,hasInvalidCart,incrementCart,decrementCart,addToCart} from "../app/ventas/sales-cart-rules.ts";
const item={id:"kg",name:"Arroz",stock:2,sale_price:20,sale_unit:"kg",quantity:0.25};
test("POS-007 invalid drafts remain visible and block the cart without changing the last valid quantity",()=>{
 for(const raw of ["3","0","","-1","0.0001",".","NaN","1e2","2.001"]){
  const cart=editCartQuantity([item],item.id,raw);
  assert.equal(cart[0].quantityDraft,raw);assert.equal(cart[0].quantity,.25);assert.equal(hasInvalidCart(cart),true);
  assert.deepEqual(incrementCart(cart,item.id),cart);assert.deepEqual(decrementCart(cart,item.id),cart);
  assert.deepEqual(addToCart(cart,item),cart);
 }
 const invalid=editCartQuantity([item],item.id,"3");
 const valid=editCartQuantity(invalid,item.id,"1,500");
 assert.equal(valid[0].quantityDraft,"1.500");assert.equal(valid[0].quantity,1.5);assert.equal(hasInvalidCart(valid),false);
 assert.equal(incrementCart(valid,item.id)[0].quantityDraft,undefined);
 assert.equal(hasInvalidCart([]),false);
});
test("POS-007 stock refresh invalidates the cart and never silently reduces the requested amount",()=>{
 const cart=editCartQuantity([item],item.id,"1.5");
 const updated=[{...cart[0],stock:1}];assert.match(quantityError(updated[0]),/Disponible: 1.000 kg/);
 const corrected=editCartQuantity(updated,item.id,"1.000");assert.equal(hasInvalidCart(corrected),false);
 assert.equal(hasInvalidCart([{...item,sale_unit:"piece",quantity:2,stock:1}]),true);
 assert.equal(hasInvalidCart([{...item,sale_unit:"piece",quantity:1,stock:2}]),false);
});
