export type QuoteLine = { nombre:string; cantidad:number; precio:number; iva_tasa:number; subtotal:number; iva:number; descuento:number; total:number };
export type QuoteDocument = { folio:number; emisor:string; cliente:string; empresa_cliente:string; direccion_cliente:string; titulo:string; fecha_emision:string; vigencia:string; condiciones:string; logo:string; partidas:QuoteLine[]; subtotal:number; descuento:number; iva:number; total:number; descuento_pct:number; estado:string };
const money=(value:number)=>new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(Number(value));
export const quoteFolio=(folio:number)=>"COT-"+String(folio).padStart(6,"0");
// Built-in PDF fonts use WinAnsi; Mexican Spanish and common punctuation are supported.
const extra:Record<string,number>={"€":128,"‘":145,"’":146,"“":147,"”":148,"–":150,"—":151,"…":133,"•":149};
function hexText(value:string){return Array.from(value.replace(/[\x00-\x1f\x7f]/g," ")).map(ch=>{const n=ch.codePointAt(0)!;return (extra[ch]??(n>=32&&n<=255?n:63)).toString(16).padStart(2,"0");}).join("");}
function wrap(value:string,width:number):string[]{
 const result:string[]=[];
 for(const paragraph of value.split(/\r?\n/)){
  let line="";
  for(const word of paragraph.split(/\s+/)){
   if(!word)continue;
   if(line&&line.length+word.length+1>width){result.push(line);line="";}
   let rest=word;while(rest.length>width){result.push(rest.slice(0,width));rest=rest.slice(width);}
   if(rest)line+=(line?" ":"")+rest;
  }
  result.push(line);
 }
 return result;
}
export function makeQuotePdf(q:QuoteDocument):Uint8Array {
 const pages:string[]=[];let commands:string[]=[];let y=0;
 const logo=q.logo.startsWith("data:image/jpeg;base64,")?q.logo.slice(23):"";
 const text=(s:string,x:number,top:number,size=10,bold=false)=>commands.push("BT /"+(bold?"F2":"F1")+" "+size+" Tf 1 0 0 1 "+x+" "+(792-top)+" Tm <"+hexText(s)+"> Tj ET");
 const line=(top:number)=>commands.push("0.80 0.84 0.83 RG 0.6 w 42 "+(792-top)+" m 570 "+(792-top)+" l S");
 function page(){
  if(commands.length)pages.push(commands.join("\n"));
  commands=[];commands.push("0.08 0.29 0.23 rg");
  text("COTIZACIÓN",42,47,22,true);text(quoteFolio(q.folio),42,65,12,true);
  if(logo)commands.push("q 120 40 450 719 cm /Logo Do Q");
  y=91;line(y);y+=18;
 }
 function ensure(h:number){if(y+h>744)page();}
 function paragraph(s:string,width=84,size=10,bold=false){for(const row of wrap(s,width)){ensure(15);text(row,42,y,size,bold);y+=15;}}
 function header(){ensure(34);text("Producto / servicio",42,y,10,true);text("Cant.",322,y,9,true);text("P. unit. c/IVA",365,y,9,true);text("IVA",456,y,9,true);text("Importe",506,y,9,true);y+=9;line(y);y+=15;}
 page();
 paragraph(q.emisor,65,15,true);paragraph("Emisión: "+q.fecha_emision+"   |   Vigencia: "+q.vigencia);
 y+=7;paragraph("Cliente: "+q.cliente,82,11,true);
 if(q.empresa_cliente&&q.empresa_cliente!==q.cliente)paragraph(q.empresa_cliente);
 if(q.direccion_cliente)paragraph(q.direccion_cliente);
 paragraph("Referencia: "+q.titulo,80);y+=13;header();
 for(const item of q.partidas){
  const rows=wrap(item.nombre,44);const height=Math.max(1,rows.length)*13+11;
  if(y+height>744){page();header();}
  rows.forEach((row,i)=>text(row,42,y+i*13,10));
  text(String(item.cantidad),322,y,9);text(money(item.precio),365,y,9);text(item.iva_tasa+"%",456,y,9);text(money(item.total),506,y,9);
  y+=height-5;line(y);y+=5;
 }
 ensure(115);y+=12;
 for(const [name,amount] of [["Subtotal sin IVA",q.subtotal],["Descuento sin IVA ("+q.descuento_pct+"%)",q.descuento],["IVA",q.iva],["Total MXN",q.total]] as [string,number][]){
  text(name,310,y,10,name==="Total MXN");text((name.startsWith("Descuento")?"-":"")+money(amount),490,y,11,name==="Total MXN");y+=19;
 }
 y+=12;paragraph("Condiciones comerciales",80,12,true);
 paragraph(q.condiciones||"Sin condiciones adicionales.",85);
 y+=8;paragraph("Documento comercial. No es factura fiscal ni comprobante de pago.",88,9);
 pages.push(commands.join("\n"));
 const objects:string[]=["","<< /Type /Catalog /Pages 2 0 R >>","","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"];
 let logoId=0;
 if(logo){
  const raw=atob(logo);let jpeg="";for(let i=0;i<raw.length;i++)jpeg+=raw.charCodeAt(i).toString(16).padStart(2,"0");
  jpeg+=">";logoId=objects.length;
  objects.push("<< /Type /XObject /Subtype /Image /Width 480 /Height 160 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCIIHexDecode /DCTDecode] /Length "+jpeg.length+" >>\nstream\n"+jpeg+"\nendstream");
 }
 const kids:number[]=[];
 for(const [i,body] of pages.entries()){
  const pageId=objects.length,streamId=pageId+1;kids.push(pageId);
  const stream=body+"\n0.35 0.35 0.35 rg BT /F1 9 Tf 1 0 0 1 42 22 Tm <"+hexText(quoteFolio(q.folio)+" | Página "+(i+1)+" de "+pages.length)+"> Tj ET\n";
  objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>"+(logoId?" /XObject << /Logo "+logoId+" 0 R >>":"")+" >> /Contents "+streamId+" 0 R >>");
  objects.push("<< /Length "+stream.length+" >>\nstream\n"+stream+"endstream");
 }
 objects[2]="<< /Type /Pages /Count "+kids.length+" /Kids ["+kids.map(id=>id+" 0 R").join(" ")+"] >>";
 let pdf="%PDF-1.4\n";const offsets=[0];
 for(let i=1;i<objects.length;i++){offsets.push(pdf.length);pdf+=i+" 0 obj\n"+objects[i]+"\nendobj\n";}
 const start=pdf.length;
 pdf+="xref\n0 "+objects.length+"\n0000000000 65535 f \n"+offsets.slice(1).map(n=>String(n).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size "+objects.length+" /Root 1 0 R >>\nstartxref\n"+start+"\n%%EOF\n";
 return new TextEncoder().encode(pdf);
}
export function downloadQuotePdf(q:QuoteDocument){
 const bytes=makeQuotePdf(q);const blob=new Blob([new Uint8Array(bytes)],{type:"application/pdf"});
 const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=quoteFolio(q.folio)+".pdf";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
