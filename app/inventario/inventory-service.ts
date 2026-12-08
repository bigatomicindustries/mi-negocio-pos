import { fetchAllPages } from "@/lib/pagination";
import { supabase } from "@/lib/supabase";
import type { Producto } from "./types";

export async function cargarInventario(branchId: string, puedeAdministrar: boolean) {
const { data: inventarioData, error: inventarioError } =
  await fetchAllPages((from, to) => supabase
    .from("branch_inventory")
    .select(`
      stock,
      minimum_stock,
product:products!inner (
  id,
  name,
  barcode,
  sale_price,
  sale_unit,
  created_at,
  updated_at
)
    `)
    .eq("branch_id", branchId)
    .order("product_id").range(from, to));

if (inventarioError) throw inventarioError;
const { data: resumen, error: resumenError } = await supabase.rpc("get_pos_inventory_summary", { p_branch_id: branchId });
if (resumenError) throw resumenError;
if (!resumen || typeof resumen !== "object") throw new Error("Resumen de inventario inválido");

const productosData = (inventarioData ?? []).map(
  (item: any) => ({
    id: item.product.id,
    name: item.product.name,
    barcode: item.product.barcode,
    sale_price: Number(item.product.sale_price),
    sale_unit: item.product.sale_unit ?? "piece",
    stock: Number(item.stock),
    minimum_stock: Number(item.minimum_stock),
    created_at: item.product.created_at,
    updated_at: item.product.updated_at,
  })
);

productosData.sort((a, b) =>
  a.name.localeCompare(b.name)
);

if (puedeAdministrar) {
  const {
    data: costosData,
    error: costosError,
  } = await fetchAllPages((from, to) => supabase.rpc("get_product_costs").order("id").range(from, to));

  if (costosError) throw costosError;

  const costosPorProducto = new Map<string, number>(
    ((costosData ?? []) as { id: string; cost_price: number }[]).map(
      (item: {
        id: string;
        cost_price: number;
      }): [string, number] => [
        item.id,
        Number(item.cost_price),
      ]
    )
  );

  const productosConCosto: Producto[] =
    (productosData ?? []).map((producto) => ({
      ...producto,
      cost_price:
        costosPorProducto.get(producto.id) ?? 0,
    }));

  return { productos: productosConCosto, resumen };
} else {
  const productosSinCosto: Producto[] =
    (productosData ?? []).map((producto) => ({
      ...producto,
      cost_price: 0,
    }));

  return { productos: productosSinCosto, resumen };
}
}
