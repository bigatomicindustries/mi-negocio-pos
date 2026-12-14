import { checkoutUrl } from "./checkoutShare.ts";
type RequestRecord={id:string;collector_id:string;amount:number|string;expires_at:string};
export async function recoverCheckoutPreference(r:RequestRecord,read:(path:string)=>Promise<any>){
 const results=await read("/checkout/preferences/search?limit=2&offset=0&external_reference="+encodeURIComponent(r.id));
 if(!Array.isArray(results?.elements)||results.total!==1||results.elements.length!==1)
   throw new Error("La preferencia sigue incierta. No se generará otro enlace.");
 const candidate=results.elements[0];
 if(typeof candidate.id!=="string"||!candidate.id||candidate.external_reference!==r.id||String(candidate.collector_id)!==r.collector_id)
   throw new Error("Referencia de preferencia incorrecta.");
 const p=await read("/checkout/preferences/"+encodeURIComponent(candidate.id));
 const i=p?.items?.[0];
 if(p?.id!==candidate.id||p.external_reference!==r.id||String(p.collector_id)!==r.collector_id||
 p.expires!==true||Date.parse(p.expiration_date_to)!==Date.parse(r.expires_at)||
 !Array.isArray(p.items)||p.items.length!==1||i.id!==r.id||i.quantity!==1||i.currency_id!=="MXN"||Number(i.unit_price)!==Number(r.amount))
 throw new Error("La preferencia recuperada no coincide con el cobro original.");
 return {preference_id:p.id,checkout_url:checkoutUrl(p.init_point)};
}
