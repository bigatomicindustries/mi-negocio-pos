import test from "node:test";
import assert from "node:assert/strict";
import {parseMixedPayments,refundAllocation} from "../lib/mixedPayments.ts";
test("POS-005 exact cents, multiple methods and transfer settings",()=>{
 assert.deepEqual(parseMixedPayments({cash:"200",card:"150",transfer:""},350,false),{cash:200,card:150});
 assert.deepEqual(parseMixedPayments({cash:"0.1",card:"0.2",transfer:""},0.3,false),{cash:0.1,card:0.2});
 for(const x of [{cash:"200",card:"149.99",transfer:""},{cash:"350",card:"",transfer:""},{cash:"200",card:"",transfer:"150"},{cash:"-1",card:"351",transfer:""}])assert.equal(parseMixedPayments(x,350,false),null);
 assert.deepEqual(refundAllocation({cash:200,card:150},{cash:100},150),{cash:100,card:50});
});

test("mixed tender parses either separator, never a dropped decimal",()=>{
 assert.deepEqual(parseMixedPayments({cash:"0,10",card:"14.90",transfer:""},15,false),{cash:0.1,card:14.9});
 for(const cash of ["0,10","1,000","1.0,0","10,0.0","1e1"]){
   assert.equal(parseMixedPayments({cash,card:"5",transfer:""},15,false),null);
 }
});
