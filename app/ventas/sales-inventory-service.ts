import { fetchAllPages } from "@/lib/pagination";
import { supabase } from "@/lib/supabase";
import type { Product } from "./types";

export async function inventarioSucursal(branchId: string): Promise<Product[]> {
  const products: Product[] = [];
  const { data, error } = await fetchAllPages((from, to) => supabase.from("branch_inventory")
      .select("stock,minimum_stock,product:products!inner(id,name,barcode,sale_price,sale_unit)")
      .eq("branch_id", branchId).order("product_id").range(from, to));
    if (error) throw error;
    for (const row of data ?? []) {
      const item = row.product as unknown as Pick<Product, "id" | "name" | "barcode" | "sale_price" | "sale_unit">;
      products.push({ ...item, sale_price: Number(item.sale_price), stock: Number(row.stock), minimum_stock: Number(row.minimum_stock) });
    }
  return products.sort((a, b) => a.name.localeCompare(b.name));
}
