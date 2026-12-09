import type { CSSProperties } from "react";
import { money } from "./budget";

export const banks = [
  { id:"bbva", name:"BBVA", primary:"#0B2345", secondary:"#175487", text:"#FFFFFF", aliases:/\bbbva\b|\bbancomer\b/ },
  { id:"mercado-pago", name:"Mercado Pago", primary:"#009ED1", secondary:"#54C5E8", text:"#08253A", aliases:/\bmercado\s*pago\b|\bmeli\b|\bmercadopago\b/ },
  { id:"plata", name:"PLATA", primary:"#25252B", secondary:"#5A5A65", text:"#FFFFFF", aliases:/\bplata\b/ },
  { id:"nu", name:"Nu", primary:"#820AD1", secondary:"#B151EC", text:"#FFFFFF", aliases:/\bnu\b|\bnubank\b/ },
  { id:"santander", name:"Santander", primary:"#D91021", secondary:"#FA5861", text:"#FFFFFF", aliases:/\bsantander\b/ },
  { id:"banorte", name:"Banorte", primary:"#A71930", secondary:"#CE4256", text:"#FFFFFF", aliases:/\bbanorte\b/ },
  { id:"hsbc", name:"HSBC", primary:"#C91420", secondary:"#F24951", text:"#FFFFFF", aliases:/\bhsbc\b/ },
  { id:"banamex", name:"Banamex / Citibanamex", primary:"#09689E", secondary:"#349DCB", text:"#FFFFFF", aliases:/\b(?:citi)?banamex\b/ },
  { id:"stori", name:"Stori", primary:"#B7E76B", secondary:"#D8F5A4", text:"#173A20", aliases:/\bstori\b/ },
  { id:"klar", name:"Klar", primary:"#E3DFEE", secondary:"#BBB2D1", text:"#302745", aliases:/\bklar\b/ },
  { id:"rappi", name:"RappiCard", primary:"#FA5A42", secondary:"#FF977F", text:"#32170F", aliases:/\brappi(?:card)?\b/ },
  { id:"other", name:"Otro banco", primary:"#475569", secondary:"#78869B", text:"#FFFFFF", aliases: /$a/ },
] as const;

export const cardColors = [
  {id:"navy",name:"Azul marino",primary:"#111827",secondary:"#475569",text:"#FFFFFF"},
  {id:"slate",name:"Gris",primary:"#475569",secondary:"#8491A5",text:"#FFFFFF"},
  {id:"gold",name:"Dorado",primary:"#927230",secondary:"#D8BD78",text:"#FFFFFF"},
  {id:"green",name:"Verde",primary:"#154C3D",secondary:"#38886D",text:"#FFFFFF"},
  {id:"blue",name:"Azul",primary:"#1D4ED8",secondary:"#638BF2",text:"#FFFFFF"},
  {id:"purple",name:"Morado",primary:"#7C3AED",secondary:"#B18AF4",text:"#FFFFFF"},
  {id:"red",name:"Vino",primary:"#A11342",secondary:"#D9587A",text:"#FFFFFF"},
] as const;
export type BankId = typeof banks[number]["id"];
export type CardColorId = typeof cardColors[number]["id"];
export function bankFor(name: string, id?: string | null) {
  return banks.find(bank => bank.id === id) ?? banks.find(bank => bank.aliases.test(name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,""))) ?? banks[banks.length-1];
}
export function colorFor(id?: string | null): CardColorId | null {
  return cardColors.find(color => color.id === id)?.id ?? null;
}
export function cardStyle(bank: BankId, color: CardColorId | null): CSSProperties {
  const palette = cardColors.find(item => item.id === color) ?? bankFor("",bank);
  return {"--card-main":palette.primary,"--card-accent":palette.secondary,"--card-text":palette.text} as CSSProperties;
}
export function BankSelect({bank,onBank}: {bank: BankId; onBank:(id:BankId)=>void}) {
  return <label>Institución bancaria<select name="bank" value={bank} onChange={event=>onBank(event.target.value as BankId)}>{banks.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>;
}
export function CardColorPicker({bank,color,onColor}: {bank: BankId; color: CardColorId|null; onColor:(id:CardColorId|null)=>void}) {
  const palette = bankFor("",bank);
  return <>
    <div className="bank-color-heading"><b>Personalizar color</b></div>
    <div className="bank-colors" role="group" aria-label="Color de la tarjeta">
      <button type="button" aria-label="Restaurar color predeterminado" title="Color predeterminado de la institución" aria-pressed={color===null} style={{background:palette.primary,color:palette.text}} onClick={()=>onColor(null)}>{color===null?"✓":""}</button>
      {cardColors.map(item=><button key={item.id} type="button" aria-label={item.name} title={item.name} aria-pressed={color===item.id} style={{background:item.primary,color:item.text}} onClick={()=>onColor(item.id)}>{color===item.id?"✓":""}</button>)}
    </div>
  </>;
}
export function CardFace({name,bank,color,type,available,cutoff,children,availabilityPercent,usedAmount}: {name:string;bank:BankId;color:CardColorId|null;type:"Crédito"|"Débito";available:number;cutoff?:number|null;children?:React.ReactNode;availabilityPercent?:number;usedAmount?:number}) {
  const showUsed = type === "Crédito" && availabilityPercent !== undefined && usedAmount !== undefined;
  return <div className={"bank-face" + (availabilityPercent !== undefined ? " bank-face-compact" : "")} style={cardStyle(bank,color)}>
    <div className="bank-decoration" aria-hidden="true"/>
    <div className="bank-face-top"><strong>{name || bankFor("",bank).name}</strong><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18M7 15h4"/></svg></div>
    <span className="bank-chip" aria-hidden="true" />
    <div className="bank-face-balance"><small>{showUsed ? "Crédito utilizado" : type === "Crédito" ? "Crédito disponible" : "Saldo disponible"}</small><strong>{money(showUsed ? usedAmount! : available)}</strong></div>
    {availabilityPercent !== undefined && <div className="bank-face-availability"><progress className="bank-face-progress" aria-label={`${showUsed ? "Utilización" : "Disponibilidad"} de ${name || bankFor("",bank).name}`} value={showUsed ? 100 - availabilityPercent : availabilityPercent} max={100} />{showUsed && <small className="bank-face-available-caption">Disponible: {money(available)} · {Number((100 - availabilityPercent).toFixed(1))}% utilizado</small>}</div>}
    <div className="bank-face-bottom"><span>{bankFor("",bank).name} · {type}</span>{cutoff!=null&&<span>Corte: día {cutoff}</span>}</div>
    {children}
  </div>;
}
