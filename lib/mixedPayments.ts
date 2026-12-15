export const paymentMethods=["cash","card","transfer"] as const;
export type PaymentMethod=typeof paymentMethods[number];
export type PaymentParts=Partial<Record<PaymentMethod,number>>;
export const paymentLabels:Record<PaymentMethod,string>={cash:"Efectivo",card:"Tarjeta",transfer:"Transferencia"};
export function parseTender(raw:string):number|null{
 const value=raw.trim().replace(",",".");
 if(!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(value))return null;
 const cents=Math.round(Number(value)*100);
 return Number.isSafeInteger(cents)&&cents<=999999999999?cents/100:null;
}
export function parseMixedPayments(values:Record<PaymentMethod,string>,total:number,transferEnabled:boolean):PaymentParts|null{
 const parts:PaymentParts={};let sum=0;
 for(const method of paymentMethods){
   const value=values[method].trim();
   if(!value)continue;
   const amount=parseTender(value);
   if(amount===null)return null;
   const cents=Math.round(amount*100);
   if(cents===0)continue;
   if(method==="transfer"&&!transferEnabled)return null;
   parts[method]=cents/100;sum+=cents;
 }
 return Object.keys(parts).length>=2&&sum===Math.round(total*100)&&total>0?parts:null;
}
export function refundAllocation(parts:PaymentParts|undefined,refunded:PaymentParts|undefined,total:number):PaymentParts{
 const result:PaymentParts={};let remaining=Math.round(total*100);
 for(const method of paymentMethods){
  const amount=Math.min(remaining,Math.max(0,Math.round(((parts?.[method]??0)-(refunded?.[method]??0))*100)));
  if(amount>0){result[method]=amount/100;remaining-=amount;}
 }
 return result;
}
