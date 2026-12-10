import { fetchAllPages } from "@/lib/pagination";
import { supabase } from "@/lib/supabase";
import type { PendingWebSale } from "@/lib/pendingWebSale";
export function commitSale(operation:PendingWebSale){return supabase.rpc("create_pos_sale_with_promotions",operation.args);}
export function loadConfirmedSaleItems(saleId:string){
  return fetchAllPages((from,to)=>supabase.from("sale_items").select("id,product_id,name,quantity,unit_price,subtotal,sale_unit").eq("sale_id",saleId).order("id").range(from,to));
}
