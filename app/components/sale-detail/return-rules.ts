import type { DetalleDevolucionItem } from "./types";
export function normalizeReturnQuantity(item:DetalleDevolucionItem,valor:string):number|null{
  if(!item.returnable)return null;
  if(valor==="")return 0;
  const numero=Number(valor);
  if(!Number.isFinite(numero))return null;
  const cantidad=Math.min(Math.max(numero,0),Number(item.available_quantity));
  return item.sale_unit==="piece"?Math.floor(cantidad):Math.round(cantidad*1000)/1000;
}
