import type { Producto, TipoMovimiento } from "./types";

export function calcularMovimiento(stock: number, unidad: Producto["sale_unit"], texto: string, tipo: TipoMovimiento) {
  const normalizado = texto.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,3})?$/.test(normalizado)) return null;
  const cantidad = Number(normalizado);
  if (!Number.isFinite(cantidad) || cantidad <= 0 || cantidad >= 1_000_000_000 ||
      (unidad === "piece" && !Number.isInteger(cantidad))) return null;
  const delta = tipo === "entry" ? cantidad : -cantidad;
  const resultado = (Math.round(stock * 1000) + Math.round(delta * 1000)) / 1000;
  if (!Number.isFinite(resultado)) return null;
  return { cantidad, delta, resultado, valido: resultado >= 0 && resultado < 1_000_000_000 };
}
