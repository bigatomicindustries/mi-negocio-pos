import test from "node:test";
import assert from "node:assert/strict";
import {manualMethods,manualMeta,settlementAmounts} from "../lib/manualPayments.ts";
test("POS-008 per tender metadata excludes Point and cash",()=>{
 assert.deepEqual(manualMethods("mixed",{cash:200,card:100,transfer:50}),["card","transfer"]);
 assert.deepEqual(manualMethods("point"),[]);
 assert.deepEqual(manualMeta("card",null,{card:{reference:" A ",evidence:" folio "},transfer:{reference:"B",evidence:""}}),{card:{reference:"A",evidence:"folio"}});
});
test("POS-008 settlement must match gross in exact cents",()=>{
 assert.deepEqual(settlementAmounts(150,"4.50","145.50"),{fee:4.5,deposited:145.5});
 for(const [f,d] of [["4.501","145.499"],["-1","151"],["0","149.99"],["","150"],["NaN","150"]])assert.equal(settlementAmounts(150,f,d),null);
});
