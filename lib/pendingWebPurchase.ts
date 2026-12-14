type CommonArgs = {p_client_operation_id:string;p_number:string;p_notes:string|null;p_cash_session_id:string|null;p_branch_id:string};
export type PurchaseArgs=CommonArgs & {p_supplier_id:string|null;p_items:{product_id:string;quantity:number;unit_cost:number;expected_subtotal?:number}[]};
export type ReturnArgs=CommonArgs & {p_purchase_id:string;p_items:{purchase_item_id:string;quantity:number;expected_subtotal?:number}[]};
export type PendingPurchase = {kind:"purchase";args:PurchaseArgs;branchName:string}|{kind:"return";args:ReturnArgs;branchName:string};
export type PurchaseReceipt={status:"committed";id:string;number:string;client_operation_id:string}|{status:"rejected";message:string;number:string;client_operation_id:string};
type StorageLike=Pick<Storage,"getItem"|"setItem"|"removeItem">;
const uuid=(value:unknown):value is string=>typeof value==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
// Quantities are bounded by numeric(12,3). A pending request has no unit metadata;
 // the server revalidates the product's actual sale_unit when registering.
export function isPurchaseQuantity(value: number, saleUnit = "kg"): boolean {
  if (!Number.isFinite(value) || value <= 0 || value > 999999999.999) return false;
  if (saleUnit !== "kg") return Number.isInteger(value);
  return Number(value.toFixed(3)) === value;
}
export type PurchaseSaleUnit = "piece" | "kg";
// Preserve the raw input while editing (e.g. "0." or "0.500") and reject
// invalid quantities instead of rounding a received amount silently.
export function parsePurchaseQuantity(raw:string, saleUnit:string):number|null {
  if (!/^\d+(?:\.\d{0,3})?$/.test(raw) || (saleUnit!=="piece" && saleUnit!=="kg")) return null;
  const n=Number(raw);
  return isPurchaseQuantity(n,saleUnit) ? n : null;
}
export function pendingPurchaseKey(business:string,user:string){return "pos-pending-purchase:v1:"+business+":"+user;}
export function makePurchaseNumber(kind:PendingPurchase["kind"],id:string,date=new Date()){
  return (kind==="purchase"?"C-":"D-")+date.toISOString().slice(0,10).replaceAll("-","")+"-"+id;
}
export function readPendingPurchase(storage:StorageLike,key:string):PendingPurchase|null {
  const raw=storage.getItem(key);if(raw===null)return null;
  const v=JSON.parse(raw) as PendingPurchase;
  const a=v?.args;
  if(!a||!uuid(a.p_client_operation_id)||!uuid(a.p_branch_id)||typeof a.p_number!=="string"||!a.p_number
    ||(a.p_cash_session_id!==null&&!uuid(a.p_cash_session_id))||(a.p_notes!==null&&typeof a.p_notes!=="string")
    ||typeof v.branchName!=="string"||!Array.isArray(a.p_items)||!a.p_items.length
    ||!a.p_items.every(i=>isPurchaseQuantity(i.quantity))
    ||(v.kind==="purchase" ? ((v.args.p_supplier_id!==null&&!uuid(v.args.p_supplier_id))||!v.args.p_items.every(i=>uuid(i.product_id)&&Number.isFinite(i.unit_cost)&&i.unit_cost>=0))
      :v.kind==="return" ? (!uuid(v.args.p_purchase_id)||!v.args.p_items.every(i=>uuid(i.purchase_item_id))) : true))
    throw new Error("Operación pendiente local inválida. No registres otra compra hasta verificar el historial.");
  return v;
}
export function savePendingPurchase(storage:StorageLike,key:string,operation:PendingPurchase) {
  if(readPendingPurchase(storage,key))throw new Error("Ya existe una operación pendiente");
  storage.setItem(key,JSON.stringify(operation));
  // Fail closed if browser storage cannot be read back.
  const saved=readPendingPurchase(storage,key);
  if(saved?.args.p_client_operation_id!==operation.args.p_client_operation_id)throw new Error("No se pudo guardar la operación pendiente");
}
export function clearPendingPurchase(storage:StorageLike,key:string,id:string){
  if(readPendingPurchase(storage,key)?.args.p_client_operation_id===id)storage.removeItem(key);
}
export function confirmPurchaseReceipt(value:unknown,operation:PendingPurchase):PurchaseReceipt{
  const r=value as PurchaseReceipt;
  if(!r||r.client_operation_id!==operation.args.p_client_operation_id||r.number!==operation.args.p_number
    ||!(r.status==="committed"?uuid(r.id):r.status==="rejected"&&typeof r.message==="string"&&r.message.length>0))
    throw new Error("Confirmación incompleta. Reintenta la misma operación.");
  return r;
}
