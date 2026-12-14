export type CheckoutIntent = {operation:string;branch:string;items:{product_id:string;quantity:number}[];kind:string|null;value:number|null;total:number;customer:string;phone:string;concept:string};
type StorageLike=Pick<Storage,"getItem"|"setItem"|"removeItem">;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function checkoutIntentKey(business?:string,actor?:string,branch?:string){
 return business&&actor&&branch?"pos:checkout:v1:"+[business,actor,branch].join(":"):"";
}
export function readCheckoutIntent(s:StorageLike,key:string):CheckoutIntent|null{
 if(!key)throw new Error("Selecciona una sucursal.");
 const raw=s.getItem(key);if(raw===null)return null;
 const p=JSON.parse(raw) as CheckoutIntent;
 if(!p||!uuid.test(p.operation)||!uuid.test(p.branch)||!key.endsWith(":"+p.branch)||!Array.isArray(p.items)||!p.items.length||
 p.items.some(i=>!uuid.test(i.product_id)||!Number.isFinite(i.quantity)||i.quantity<=0)||!Number.isFinite(p.total)||p.total<=0||
 ![null,"percent","fixed"].includes(p.kind)||(p.value!==null&&!Number.isFinite(p.value))||typeof p.customer!=="string"||typeof p.phone!=="string"||typeof p.concept!=="string")
 throw new Error("Referencia de enlace dañada. Revisa las solicitudes antes de continuar.");
 return p;
}
export function saveCheckoutIntent(s:StorageLike,key:string,p:CheckoutIntent){
 if(readCheckoutIntent(s,key))throw new Error("Recupera primero el enlace pendiente.");
 s.setItem(key,JSON.stringify(p));
 if(JSON.stringify(readCheckoutIntent(s,key))!==JSON.stringify(p))throw new Error("No se pudo guardar la intención de cobro.");
}
export function clearCheckoutIntent(s:StorageLike,key:string,operation:string){
 if(readCheckoutIntent(s,key)?.operation===operation)s.removeItem(key);
}
