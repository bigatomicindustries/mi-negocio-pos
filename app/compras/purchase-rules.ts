import type { ItemCompra, ItemDevolucion } from "./types";

export function calcularTotalCompra(items: ItemCompra[]) {
  return items.reduce((total, item) => total + Number(item.quantity) * Number(item.unit_cost), 0);
}

export function calcularTotalDevolucion(items: ItemDevolucion[]) {
  return items.reduce((total, item) => total + item.quantity_to_return * item.unit_cost, 0);
}
