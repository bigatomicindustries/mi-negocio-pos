import { fetchAllPages } from "@/lib/pagination";
import { supabase } from "@/lib/supabase";
export type SaleItem = {id:string; sale_id:string; product_id:string|null; name:string; quantity:number; unit_price:number; unit_cost:number; subtotal:number; sale_unit:"piece"|"kg"|null};
export async function loadSaleItems(saleId:string): Promise<SaleItem[]> {
  const {data,error}=await fetchAllPages((from,to)=>supabase.rpc("get_pos_sale_items",{p_sale_id:saleId}).order("id").range(from,to));
  if(error) throw error;
  return (data??[]) as SaleItem[];
}
export type SalesCursor = {created_at:string;id:string};
export const HISTORY_PAGE_SIZE=50;
export async function loadSalesPage<T extends SalesCursor>(branchId:string,cursor:SalesCursor|null):Promise<{rows:T[];has_more:boolean}> {
  const {data,error}=await supabase.rpc("get_pos_sales_page",{p_branch_id:branchId,p_before_at:cursor?.created_at??null,p_before_id:cursor?.id??null,p_limit:HISTORY_PAGE_SIZE});
  if(error) throw error;
  if(!data||!Array.isArray(data.rows)||typeof data.has_more!=="boolean") throw new Error("Página de ventas inválida");
  return data as {rows:T[];has_more:boolean};
}
