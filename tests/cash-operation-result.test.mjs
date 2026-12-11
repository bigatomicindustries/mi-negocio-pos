import test from "node:test";
import assert from "node:assert/strict";
import {cashReadbackMessage} from "../lib/cash-operation-result.ts";
test("cash recovery distinguishes actual open/closed state from uncertainty",()=>{
 assert.equal(cashReadbackMessage("open",{id:"1",status:"open",opening_amount:"100",opened_by:"u"},100,"u",{}).resolved,true);
 assert.match(cashReadbackMessage("open",{id:"1",status:"open",opening_amount:200,opened_by:"other"},100,"u",{}).message,/Verifica el fondo/);
 assert.equal(cashReadbackMessage("close",{id:"1",status:"closed",closing_amount:100,closed_by:"u"},100,"u",{}).resolved,true);
 assert.match(cashReadbackMessage("close",{id:"1",status:"open"},100,"u",{code:"P0001"}).message,/rechazó/);
 assert.match(cashReadbackMessage("close",null,100,"u",{code:"XX000"}).message,/incierto/);
});
