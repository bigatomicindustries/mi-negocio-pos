import { fetchAllPages } from "@/lib/pagination";
import { supabase } from "@/lib/supabase";
import type { Producto, ItemDevolucion } from "./types";

export async function loadPurchases(branchId: string, signal: AbortSignal) {
      const { data: comprasData, error: comprasError } =
        await fetchAllPages((from, to) => supabase
          .from("purchases")
          .select(
            `
            id,
            number,
            supplier_id,
            subtotal,
            total,
            status,
            notes,
            created_at
            `
          )
          .eq("branch_id", branchId)
          .order("created_at", { ascending: false }).order("id").range(from, to).abortSignal(signal));

      if (comprasError) throw comprasError;
  return comprasData ?? [];
}

export async function loadPurchaseProducts(branchId: string, signal: AbortSignal): Promise<Producto[]> {
      const {
        data: inventarioData,
        error: productosError,
      } = await fetchAllPages((from, to) => supabase
        .from("branch_inventory")
        .select(`
          stock,
          sale_price_override,
          product:products!inner (
            id,
            name,
            barcode,
            sale_price,
            sale_unit
          )
        `)
        .eq("branch_id", branchId).order("product_id").range(from, to).abortSignal(signal));

      if (productosError) throw productosError;

      const {
        data: costosData,
        error: costosError,
      } = await fetchAllPages((from, to) => supabase.rpc("get_branch_product_costs",{p_branch:branchId}).order("id").range(from, to).abortSignal(signal));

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
        (inventarioData ?? [])
          .map((item: any) => ({
            id: item.product.id,
            name: item.product.name,
            barcode: item.product.barcode,
            stock: Number(item.stock),
            sale_price: Number(item.sale_price_override??item.product.sale_price),
            sale_unit: item.product.sale_unit,
            cost_price:
              costosPorProducto.get(item.product.id) ?? 0,
          }))
          .sort((a, b) =>
            a.name.localeCompare(b.name, "es")
          );
  return productosConCosto;
}

export async function loadSuppliers(signal: AbortSignal) {
      const {
        data: proveedoresData,
        error: proveedoresError,
      } = await fetchAllPages((from, to) => supabase
        .from("suppliers")
        .select("id, name, phone, email, notes")
        .order("name").order("id").range(from, to).abortSignal(signal));

      if (proveedoresError) throw proveedoresError;
  return proveedoresData ?? [];
}

export async function loadPurchaseCash(branchId: string, signal: AbortSignal) {
      const {
        data: sesionCajaData,
        error: sesionCajaError,
      } = await supabase
        .from("cash_sessions")
        .select(
          "id, status, opening_amount, opened_at"
        )
        .eq("status", "open")
        .eq("branch_id", branchId)
        .order("opened_at", { ascending: false })
        .limit(1)
        .abortSignal(signal).maybeSingle();

      if (sesionCajaError) throw sesionCajaError;
  return sesionCajaData ?? null;
}

export async function loadSupplierReturnItems(purchaseId: string, signal: AbortSignal): Promise<ItemDevolucion[]> {
    // Items originales de esta compra
    const { data: itemsOriginales, error: itemsError } =
      await fetchAllPages((from, to) => supabase
        .from("purchase_items")
        .select(
          "id, product_id, name, quantity, unit_cost, product:products!purchase_items_product_id_fkey(sale_unit)"
        )
        .eq(
          "purchase_id",
          purchaseId
        ).order("id").range(from, to).abortSignal(signal));

    if (itemsError) throw itemsError;

    // Devoluciones que ya existen para esta compra
    const { data: devoluciones, error: devolucionesError } =
      await fetchAllPages((from, to) => supabase
        .from("purchase_returns")
        .select("id")
        .eq(
          "purchase_id",
          purchaseId
        ).order("id").range(from, to).abortSignal(signal));

    if (devolucionesError) throw devolucionesError;

    let itemsYaDevueltos: {
      purchase_item_id: string;
      quantity: number;
    }[] = [];

    if (devoluciones && devoluciones.length > 0) {
      const idsDevoluciones =
        devoluciones.map((d) => d.id);

      for (let i = 0; i < idsDevoluciones.length; i += 100) {
        const { data, error } = await fetchAllPages((from, to) => supabase
          .from("purchase_return_items")
          .select("purchase_item_id, quantity")
          .in("purchase_return_id", idsDevoluciones.slice(i, i + 100))
          .order("id").range(from, to).abortSignal(signal));
        if (error) throw error;
        itemsYaDevueltos.push(...(data ?? []));
      }
    }

    const preparados: ItemDevolucion[] =
      (itemsOriginales ?? []).map((item) => {
        const cantidadDevuelta =
          itemsYaDevueltos
            .filter(
              (devuelto) =>
                devuelto.purchase_item_id === item.id
            )
            .reduce(
              (total, devuelto) =>
                total + Math.round(Number(devuelto.quantity) * 1000),
              0
            );

        const disponible =
          Math.max(0, Math.round(Number(item.quantity) * 1000) - cantidadDevuelta) / 1000;

        return {
          purchase_item_id: item.id,
          product_id: item.product_id,
          name: item.name,
          quantity_purchased: Number(item.quantity),
          sale_unit: (item as any).product?.sale_unit ?? "piece",
          quantity_returned: cantidadDevuelta / 1000,
          quantity_available: disponible,
          quantity_to_return: 0,
          unit_cost: Number(item.unit_cost),
        };
      });
  return preparados;
}

export async function loadPurchaseDetails(purchaseId: string, signal: AbortSignal) {
    const { data, error } = await fetchAllPages((from, to) => supabase
      .from("purchase_items")
      .select(
        `
        id,
        purchase_id,
        product_id,
        name,
        quantity,
        unit_cost,
        subtotal
        `
      )
      .eq("purchase_id", purchaseId)
      .order("created_at", { ascending: true }).order("id").range(from, to).abortSignal(signal));

    if (error) throw error;
  return data ?? [];
}
