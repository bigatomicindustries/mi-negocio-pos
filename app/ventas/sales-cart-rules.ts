import type { CartItem,Product,PromoQuote } from "./types";

export function quantityError(item:CartItem):string {
  const raw=item.quantityDraft??String(item.quantity);
  if(!/^\d*\.?\d{0,3}$/.test(raw)||raw===""||raw===".")return "Ingresa una cantidad válida con hasta tres decimales.";
  const n=Number(raw);
  if(!Number.isFinite(n)||n<=0)return "La cantidad debe ser mayor que cero.";
  if(item.sale_unit==="piece"&&!Number.isInteger(n))return "Ingresa una cantidad entera de piezas.";
  if(!Number.isFinite(item.stock)||n>item.stock)return "Existencias insuficientes. Disponible: "+(item.sale_unit==="kg"?item.stock.toFixed(3)+" kg":item.stock+" pza")+".";
  if(n!==item.quantity)return "Confirma la cantidad escrita antes de cobrar.";
  return "";
}

export function editCartQuantity(cart:CartItem[],id:string,raw:string):CartItem[]{
  return cart.map(item=>{
    if(item.id!==id||item.sale_unit!=="kg")return item;
    const quantityDraft=raw.replace(",",".");
    const n=Number(quantityDraft);
    const candidate={...item,quantityDraft,quantity:n};
    return quantityError(candidate)?{...item,quantityDraft}:candidate;
  });
}

export function hasInvalidCart(cart:CartItem[]):boolean {
  return cart.some(item=>!!quantityError(item));
}


export function addToCart(currentCart:CartItem[],product:Product):CartItem[]{

    const existing = currentCart.find(
      (item) => item.id === product.id
    );

const incremento =
  product.sale_unit === "kg" ? 0.250 : 1;

    if (existing) {
      if(existing.quantityDraft!==undefined && quantityError(existing))return currentCart;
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
              quantityDraft: undefined,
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
  return currentCart.map((item) => {
      if (item.id !== id || (item.quantityDraft!==undefined && quantityError(item))) {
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
        quantityDraft: undefined,
      };
    });
}

export function decrementCart(currentCart:CartItem[],id:string):CartItem[]{
  return currentCart
      .map((item) => {
        if (item.id !== id || (item.quantityDraft!==undefined && quantityError(item))) {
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
          quantityDraft: undefined,
        };
      })
      .filter((item) => item.quantity > 0);
}

export function canIncrement(item:CartItem){
  return !quantityError(item) && Math.round((item.stock-item.quantity)*1000)>=(item.sale_unit==="kg"?250:1000);
}

export function weightHint(item:CartItem){
  if(item.sale_unit!=="kg" || quantityError(item) || item.quantity>=item.stock || canIncrement(item))return "";
  return "Quedan "+(item.stock-item.quantity).toFixed(3)+" kg. Escribe el peso total en el carrito para agregar menos de 0.250 kg.";
}

// Discounts may split one product across several lines to distribute cents.
export function quotedItem(item:CartItem,quote:PromoQuote|null){
  const lines=quote?.lines.filter(l=>l.product_id===item.id)??[];
  const price=Number(lines[0]?.base_price??item.sale_price);
  const subtotal=lines.length?lines.reduce((sum,line)=>sum+Math.round(line.subtotal*100),0)/100:price*item.quantity;
  return {price,subtotal,changed:price!==Number(item.sale_price)};
}

export function quoteMatches(items:{product_id:string;quantity:number}[],quote:PromoQuote){
  const remaining=new Map(items.map(i=>[i.product_id,Math.round(i.quantity*1000)]));
  let cents=0;
  for(const line of quote.lines){
    const qty=remaining.get(line.product_id);
    if(qty===undefined || ![line.quantity,line.base_price,line.subtotal].every(n=>Number.isFinite(n)&&n>=0) || line.quantity===0)return false;
    remaining.set(line.product_id,qty-Math.round(line.quantity*1000));
    cents+=Math.round(line.subtotal*100);
  }
  return [...remaining.values()].every(n=>n===0)&&cents===Math.round(quote.total*100);
}
