import type { DetalleDevolucionItem } from "./types";
export function normalizeReturnQuantity(item:DetalleDevolucionItem,valor:string):number|null{
  if(!item.returnable)return null;
  if(valor==="")return 0;
  if(!/^(?:\d+(?:[.,]\d{1,3})?|[.,]\d{1,3})$/.test(valor))return null;
  const n=Number(valor.replace(",","."));
  if(!Number.isFinite(n)||n>Number(item.available_quantity)||item.sale_unit==="piece"&&!Number.isInteger(n))return null;
  return n;
}

// Match the SQL numeric calculation with integer cents and thousandths;
// BigInt avoids floating-point half-cent errors (e.g. 10.05 / 2).
const cents = (value:number) => BigInt(Math.round(Number(value)*100));
const units = (value:number) => BigInt(Math.round(Number(value)*1000));
const min = (a:bigint,b:bigint) => a<b?a:b;
const positive = (a:bigint) => a>BigInt(0)?a:BigInt(0);

export function refundAmounts(items:DetalleDevolucionItem[], quantities:Record<string,number>, remaining:number) {
  let balance=positive(cents(remaining));
  const amounts:Record<string,number>={};
  let total=BigInt(0);
  // SQL processes UUIDs in ascending text order when sharing the sale balance.
  for(const item of [...items].sort((a,b)=>a.sale_item_id<b.sale_item_id?-1:a.sale_item_id>b.sale_item_id?1:0)){
    if(!item.returnable)continue;
    const quantity=units(quantities[item.sale_item_id]??0), sold=units(item.sold_quantity);
    if(quantity<=BigInt(0)||sold<=BigInt(0))continue;
    const original=cents(item.original_amount);
    const returned=cents(item.returned_amount);
    const numerator=original*(units(item.returned_quantity)+quantity);
    const entitlement=(BigInt(2)*numerator+sold)/(BigInt(2)*sold);
    const amount=min(min(positive(entitlement-returned),positive(original-returned)),
      min(positive(cents(item.available_amount)),balance));
    amounts[item.sale_item_id]=Number(amount)/100;
    total+=amount;balance-=amount;
  }
  return {amounts,total:Number(total)/100};
}
