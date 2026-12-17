import { supabase } from "@/lib/supabase";
import type { Product } from "./types";
import { CATALOG_PAGE_SIZE, catalogSearchFilter, barcodeCandidates, type CatalogPage } from "./sales-catalog-rules";

function inventoryQuery(branchId: string) {
  return supabase.from("branch_inventory")
    .select("stock,minimum_stock,sale_price_override,product:products!inner(id,name,barcode,sale_price,sale_unit)")
    .eq("branch_id", branchId);
}

function asProduct(row: unknown): Product {
  const item = row as {stock: number|string; minimum_stock: number|string; sale_price_override?:number|string|null; product: Omit<Product, "stock" | "minimum_stock">};
  return { ...item.product, sale_price: Number(item.sale_price_override??item.product.sale_price), stock: Number(item.stock), minimum_stock: Number(item.minimum_stock) };
}

// Server-side filtering on the joined product; the inner join excludes nonmatches.
// The unique product_id breaks name ties and makes offset pagination deterministic.
export async function loadCatalogPage(branchId: string, term: string, page: number, signal?: AbortSignal): Promise<CatalogPage> {
  let query = inventoryQuery(branchId);
  if (term) query = query.or(catalogSearchFilter(term), { referencedTable: "product" });
  const start = page * CATALOG_PAGE_SIZE;
  const ordered = query.order("product(name)").order("product_id").range(start, start + CATALOG_PAGE_SIZE);
  const { data, error } = await (signal ? ordered.abortSignal(signal) : ordered);
  if (error) throw error;
  const rows = data ?? [];
  return { products: rows.slice(0, CATALOG_PAGE_SIZE).map(asProduct), hasMore: rows.length > CATALOG_PAGE_SIZE };
}

// Exact scanner lookup across the whole branch, independent of the current page.
export async function findCatalogBarcode(branchId: string, code: string): Promise<Product | null> {
  for (const candidate of barcodeCandidates(code)) {
    const { data, error } = await inventoryQuery(branchId).eq("product.barcode", candidate).order("product_id").limit(1);
    if (error) throw error;
    if (data?.length) return asProduct(data[0]);
  }
  return null;
}

// Read authoritative stock instead of subtracting locally (safe for retries and
// concurrent cashiers). Bound the IN list to avoid excessively long URLs.
export async function loadAffectedProducts(branchId: string, ids: readonly string[]): Promise<Product[]> {
  const unique = [...new Set(ids)];
  const result: Product[] = [];
  for (let i = 0; i < unique.length; i += 100) {
    const { data, error } = await inventoryQuery(branchId).in("product_id", unique.slice(i, i + 100));
    if (error) throw error;
    result.push(...(data ?? []).map(asProduct));
  }
  return result;
}
