import type { CartItem,Product } from "./types";

export function addToCart(currentCart:CartItem[],product:Product):CartItem[]{

    const existing = currentCart.find(
      (item) => item.id === product.id
    );

const incremento =
  product.sale_unit === "kg" ? 0.250 : 1;

    if (existing) {
const nuevaCantidad =
  product.sale_unit === "kg"
    ? Number((existing.quantity + incremento).toFixed(3))
    : existing.quantity + incremento;

      if (nuevaCantidad > product.stock) {
        return currentCart;
      }

      return currentCart.map((item) =>
        item.id === product.id
          ? {
              ...item,
              quantity: nuevaCantidad,
            }
          : item
      );
    }

if (product.stock <= 0) {
  return currentCart;
}

if (
  product.sale_unit === "kg" &&
  product.stock < 0.250
) {
  return [
    ...currentCart,
    {
      ...product,
      quantity: Number(product.stock.toFixed(3)),
    },
  ];
}

    return [
      ...currentCart,
      {
        ...product,
quantity:
  product.sale_unit === "kg"
    ? 0.250
    : 1,
      },
    ];

}

export function incrementCart(currentCart:CartItem[],id:string):CartItem[]{
  return
    currentCart.map((item) => {
      if (item.id !== id) {
        return item;
      }

const incremento =
  item.sale_unit === "kg" ? 0.250 : 1;

const nuevaCantidad =
  item.sale_unit === "kg"
    ? Number((item.quantity + incremento).toFixed(3))
    : item.quantity + incremento;

      if (nuevaCantidad > item.stock) {
        return item;
      }

      return {
        ...item,
        quantity: nuevaCantidad,
      };
    })
;
}

export function decrementCart(currentCart:CartItem[],id:string):CartItem[]{
  return
    currentCart
      .map((item) => {
        if (item.id !== id) {
          return item;
        }

const decremento =
  item.sale_unit === "kg" ? 0.250 : 1;

const nuevaCantidad =
  item.sale_unit === "kg"
    ? Number((item.quantity - decremento).toFixed(3))
    : item.quantity - decremento;

        return {
          ...item,
          quantity: nuevaCantidad,
        };
      })
      .filter((item) => item.quantity > 0)
;
}
