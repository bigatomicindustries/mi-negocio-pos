"use client";

import { useState } from "react";
import type { ItemCompra, Producto } from "./types";
import { calcularTotalCompra } from "./purchase-rules";
import {parsePurchaseQuantity} from "@/lib/pendingWebPurchase";

export function usePurchaseCart(productos: Producto[]) {
const [busqueda, setBusqueda] = useState("");
const [itemsCompra, setItemsCompra] = useState<ItemCompra[]>([]);

const productosFiltrados = productos.filter((producto) => {
  const texto = busqueda.toLowerCase().trim();

  if (!texto) return false;

  return (
    producto.name.toLowerCase().includes(texto) ||
    producto.barcode?.toLowerCase().includes(texto)
  );
});

function agregarProducto(producto: Producto) {
  const yaExiste = itemsCompra.some(
    (item) => item.product_id === producto.id
  );

  if (yaExiste) {
    setItemsCompra((actuales) =>
      actuales.map((item) =>
        item.product_id === producto.id
          ? {
              ...item,
              quantity: Math.round((item.quantity + 1) * 1000) / 1000,
              quantityText: undefined,
            }
          : item
      )
    );
  } else {
    setItemsCompra((actuales) => [
      ...actuales,
      {
        product_id: producto.id,
        name: producto.name,
        quantity: 1,
        sale_unit: producto.sale_unit,
        unit_cost: Number(producto.cost_price),
      },
    ]);
  }

  setBusqueda("");
}

function cambiarCantidad(
  productId: string,
  cantidad: string
) {
  setItemsCompra((actuales) =>
    actuales.map((item) =>
      item.product_id === productId
        ? {
            ...item,
            quantityText: cantidad,
            quantity: parsePurchaseQuantity(cantidad,item.sale_unit) ?? 0,
          }
        : item
    )
  );
}

function cambiarCosto(
  productId: string,
  costo: number
) {
  setItemsCompra((actuales) =>
    actuales.map((item) =>
      item.product_id === productId
        ? {
            ...item,
            unit_cost: Math.max(0, costo),
          }
        : item
    )
  );
}

function eliminarProducto(productId: string) {
  setItemsCompra((actuales) =>
    actuales.filter(
      (item) => item.product_id !== productId
    )
  );
}

  const totalCompra = calcularTotalCompra(itemsCompra);
  return { busqueda, setBusqueda, itemsCompra, setItemsCompra, productosFiltrados, agregarProducto, cambiarCantidad, cambiarCosto, eliminarProducto, totalCompra };
}
