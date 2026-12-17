import test from "node:test";
import assert from "node:assert/strict";
import {makeQuotePdf,quoteFolio} from "../lib/crmQuotePdf.ts";
const sample={
 folio:42,emisor:"Mi negocio",cliente:"José Núñez",empresa_cliente:"",direccion_cliente:"México",titulo:"Servicio (mantenimiento)",fecha_emision:"2026-12-16",vigencia:"2027-01-15",condiciones:"Pago a 30 días.",logo:"",partidas:[{nombre:"Servicio",cantidad:2,precio:116,iva_tasa:16,subtotal:180,iva:28.8,descuento:20,total:208.8}],subtotal:200,descuento:20,iva:28.8,total:208.8,descuento_pct:10,estado:"enviada"
};
test("folios y PDF descargable con referencias válidas",()=>{
 assert.equal(quoteFolio(42),"COT-000042");
 const pdf=new TextDecoder().decode(makeQuotePdf(sample));
 assert.ok(pdf.startsWith("%PDF-1.4"));
 assert.match(pdf,/\/Type \/Pages \/Count 1 /);
 const xref=Number(pdf.match(/startxref\n(\d+)/)[1]);
 assert.equal(pdf.slice(xref,xref+4),"xref");
 const lines=pdf.slice(xref).split("\n");
 const count=Number(lines[1].split(" ")[1]);
 for(let i=1;i<count;i++){
  const offset=Number(lines[i+2].slice(0,10));assert.ok(pdf.slice(offset).startsWith(i+" 0 obj"));
 }
 assert.ok(pdf.includes("4a6f73e9204efaf1657a")); // José Núñez (WinAnsi)
 assert.ok(pdf.includes("3230382e3830")); // total 208.80
});
test("cotización larga pagina partidas y condiciones",()=>{
 const q={...sample,partidas:Array.from({length:100},(_,i)=>({...sample.partidas[0],nombre:"Servicio "+i+" con descripción muy extensa ".repeat(6)})),condiciones:"Condición comercial larga. ".repeat(150)};
 const pdf=new TextDecoder().decode(makeQuotePdf(q));
 assert.ok(Number(pdf.match(/\/Type \/Pages \/Count (\d+)/)[1])>3);
 assert.ok(pdf.endsWith("%%EOF\n"));
});
