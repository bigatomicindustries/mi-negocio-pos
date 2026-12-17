import type {CartItem} from "../app/ventas/types";
type StorageLike=Pick<Storage,"getItem"|"setItem">;
export type SaleDraft={id:string;updatedAt:number;cart:CartItem[];manualKind:"percent"|"fixed";manualValue:string};
export type SaleDraftBook={version:1;active:SaleDraft|null;waiting:SaleDraft[]};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_WAITING_SALES=200;
export function saleDraftKey(business?:string,cashier?:string,branch?:string){
 return business&&cashier&&branch?"pos:sale-drafts:v1:"+[business,cashier,branch].join(":"):"";
}
export function emptySaleDraftBook():SaleDraftBook{return {version:1,active:null,waiting:[]};}
function validDraft(d:SaleDraft):boolean{
 return !!d&&uuid.test(d.id)&&Number.isFinite(d.updatedAt)&&["percent","fixed"].includes(d.manualKind)&&typeof d.manualValue==="string"&&d.manualValue.length<=100&&Array.isArray(d.cart)&&d.cart.length>0&&d.cart.length<=1000&&new Set(d.cart.map(i=>i?.id)).size===d.cart.length&&d.cart.every(i=>!!i&&uuid.test(i.id)&&typeof i.name==="string"&&(i.barcode===null||typeof i.barcode==="string")&&["piece","kg"].includes(i.sale_unit)&&Number.isFinite(i.stock)&&i.stock>=0&&Number.isFinite(i.minimum_stock)&&Number.isFinite(i.sale_price)&&i.sale_price>=0&&Number.isFinite(i.quantity)&&i.quantity>0&&(i.quantityDraft===undefined||(typeof i.quantityDraft==="string"&&i.quantityDraft.length<=100)));
}
export function readSaleDrafts(storage:StorageLike,key:string):{book:SaleDraftBook;raw:string|null}{
 if(!key)throw new Error("Selecciona una sucursal.");
 const raw=storage.getItem(key);if(raw===null)return {book:emptySaleDraftBook(),raw};
 const b=JSON.parse(raw) as SaleDraftBook;
 if(!b||b.version!==1||!Array.isArray(b.waiting)||b.waiting.length>MAX_WAITING_SALES||(b.active!==null&&!validDraft(b.active))||b.waiting.some(d=>!validDraft(d))||new Set([...(b.active?[b.active.id]:[]),...b.waiting.map(d=>d.id)]).size!==b.waiting.length+(b.active?1:0))throw new Error("Borradores locales ilegibles.");
 return {book:b,raw};
}
// Compare with the exact last read; a stale tab must not overwrite a newer cart.
export function writeSaleDrafts(storage:StorageLike,key:string,expected:string|null,book:SaleDraftBook):string{
 if(!key||storage.getItem(key)!==expected)throw new Error("Los borradores cambiaron en otra pestaña. Actualiza y revisa el carrito.");
 const raw=JSON.stringify(book);storage.setItem(key,raw);
 if(storage.getItem(key)!==raw)throw new Error("No se pudo guardar el borrador.");
 return raw;
}
export function updateSaleDraft(book:SaleDraftBook,cart:CartItem[],manualKind:"percent"|"fixed",manualValue:string,id:string,now:number):SaleDraftBook{
 if(!cart.length)return {...book,active:null};
 const active={id:book.active?.id??id,updatedAt:now,cart,manualKind,manualValue};
 if(!validDraft(active))throw new Error("El borrador contiene datos inválidos.");
 return {...book,active};
}
export function parkSaleDraft(book:SaleDraftBook):SaleDraftBook{
 if(!book.active)throw new Error("El carrito está vacío.");
 if(book.waiting.length>=MAX_WAITING_SALES)throw new Error("Hay 200 ventas en espera. Recupera o elimina una antes de guardar otra.");
 return {...book,active:null,waiting:[book.active,...book.waiting]};
}
export function resumeSaleDraft(book:SaleDraftBook,id:string):SaleDraftBook{
 const draft=book.waiting.find(d=>d.id===id);
 if(!draft)throw new Error("La venta en espera ya no existe.");
 return {...book,active:draft,waiting:[...(book.active?[book.active]:[]),...book.waiting.filter(d=>d.id!==id)]};
}
export function removeSaleDraft(book:SaleDraftBook,id:string):SaleDraftBook{
 return {...book,active:book.active?.id===id?null:book.active,waiting:book.waiting.filter(d=>d.id!==id)};
}
