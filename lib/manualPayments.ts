export type ManualMethod="card"|"transfer";
export type ManualPaymentMeta=Partial<Record<ManualMethod,{reference:string;evidence:string}>>;
export const manualLabels={card:"Tarjeta",transfer:"Transferencia"};
export function manualMethods(method:string,parts?:{card?:number;transfer?:number}|null):ManualMethod[]{
 return method==="card"||method==="transfer"?[method]:method==="mixed"?(["card","transfer"] as const).filter(m=>Number(parts?.[m]??0)>0):[];
}
export function settlementAmounts(gross:number,fee:string,deposit:string){
 const parse=(s:string)=>/^\d+(?:\.\d{1,2})?$/.test(s.trim())?Math.round(Number(s)*100):NaN;
 const f=parse(fee),d=parse(deposit),g=Math.round(gross*100);
 return Number.isSafeInteger(f)&&Number.isSafeInteger(d)&&Number.isSafeInteger(g)&&f>=0&&d>=0&&f+d===g?{fee:f/100,deposited:d/100}:null;
}
export function manualMeta(method:string,parts:{card?:number;transfer?:number}|null|undefined,draft:ManualPaymentMeta):ManualPaymentMeta{
 const result:ManualPaymentMeta={};
 for(const m of manualMethods(method,parts)){
   const v=draft[m];if(v&&(v.reference.trim()||v.evidence.trim()))result[m]={reference:v.reference.trim(),evidence:v.evidence.trim()};
 }
 return result;
}
