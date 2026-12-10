import { fetchAllPages } from "@/lib/pagination";
import { supabase } from "@/lib/supabase";
import type { Producto } from "./types";

export async function cargarInventario(branchId:string,puedeAdministrar:boolean) {
  const [{data,error},{data:resumen,error:resumenError}]=await Promise.all([
    fetchAllPages((from,to)=>supabase.rpc("get_pos_inventory_rows",{p_branch_id:branchId}).order("id").range(from,to)),
    supabase.rpc("get_pos_inventory_summary",{p_branch_id:branchId}),
  ]);
  if(error)throw error;
  if(resumenError)throw resumenError;
  if(!resumen||typeof resumen!=="object")throw new Error("Resumen de inventario inválido");
  const productos:Producto[]=((data??[]) as Producto[]).map(row=>({...row,stock:Number(row.stock),minimum_stock:Number(row.minimum_stock),sale_price:Number(row.sale_price),cost_price:puedeAdministrar?Number(row.cost_price):0,sale_unit:row.sale_unit??"piece"}));
  productos.sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
  return {productos,resumen};
}
