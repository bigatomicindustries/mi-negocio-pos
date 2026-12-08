import type { PromoQuote } from "./types";

type Props = {
  manualInvalid: boolean;
  quoteError: string;
  onRetry: () => void;
  cartCount: number;
  quoteReady: boolean;
  discount: number;
  quote: PromoQuote | null;
  appliedManualKind: "percent" | "fixed" | null;
  formatoDinero: (cantidad: number) => string;
};

export default function PromotionSummary({ manualInvalid, quoteError, onRetry, cartCount, quoteReady, discount, quote, appliedManualKind, formatoDinero }: Props) {
    return <div className="mt-3 space-y-2 text-sm">
      {manualInvalid?<p role="alert" className="text-red-600">Descuento manual no válido.</p>:quoteError?<div role="alert" className="rounded-xl bg-red-50 p-3 text-red-700"><p>No se pudo validar el precio: {quoteError}</p><button type="button" className="mt-2 font-semibold underline" onClick={onRetry}>Reintentar</button></div>:cartCount>0&&!quoteReady?<p role="status" className="text-slate-500">Calculando promociones…</p>:null}
      {quoteReady&&discount>0&&<><div className="flex justify-between text-slate-500"><span>Subtotal normal</span><span>{formatoDinero(Number(quote?.subtotal))}</span></div>{quote?.promotions.map((p,i)=><div key={p.id??"manual-"+i} className="flex justify-between gap-2 text-green-700"><span>{p.name}</span><span>−{formatoDinero(Number(p.discount))}</span></div>)}<div className="flex justify-between font-semibold text-green-700"><span>Ahorro total</span><span>{formatoDinero(discount)}</span></div></>}
      {quoteReady&&appliedManualKind&&!quote?.promotions.some(p=>p.id===null)&&<p className="text-amber-700">El descuento manual no mejora la oferta actual, no es compatible con el carrito o reduce el precio por debajo del costo.</p>}
    </div>;
}
