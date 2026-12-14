"use client";
import type {CartItem} from "./types";
import {quantityError} from "./sales-cart-rules";
export default function CartQuantityInput({item,onChange}:{item:CartItem;onChange:(id:string,raw:string)=>void}){
 const error=quantityError(item);
 return item.sale_unit==="kg"?<input
    type="text" inputMode="decimal" aria-label={`Cantidad de ${item.name} (kg)`}
    aria-invalid={!!error}
    value={item.quantityDraft??String(item.quantity)}
    onChange={e=>onChange(item.id,e.target.value)}
    className={`w-20 rounded border-0 text-center font-semibold outline-none ${error?"bg-red-50 text-red-700 ring-2 ring-red-500":"bg-transparent"}`}
  />:<span className="min-w-10 text-center font-semibold">{item.quantity}</span>;
}
