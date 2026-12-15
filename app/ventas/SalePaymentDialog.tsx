"use client";
import { Modal } from "../components/ui/Modal";
import { Button, Notice } from "../components/ui";
import {useEffect,useState} from "react";
import {supabase} from "@/lib/supabase";
import PointSandbox from "../integraciones/PointSandbox";
import PointQaSale from "./PointQaSale";
import CheckoutPanel from "./CheckoutPanel";
import {quotedItem} from "./sales-cart-rules";
import {parseTender,paymentMethods,paymentLabels,parseMixedPayments} from "@/lib/mixedPayments";
import {manualMethods,manualMeta,manualLabels,manualPaymentAmount,parseManualPolicy,type ManualPaymentPolicy,type ManualPaymentMeta} from "@/lib/manualPayments";
import ActionIcon from "@/components/ActionIcon";
import PromotionSummary from "./PromotionSummary";
import type { SalesController } from "./useSalesController";

type Props = Pick<SalesController, "pointTerminal" | "puedeAdministrar" | "procesandoCobro" | "pendingSale" | "pendingReady" | "cart" | "invalidQuantity" | "mostrarPago" | "metodoPago" | "setMetodoPago" | "efectivoRecibido" | "setEfectivoRecibido" | "paymentSettings" | "whatsappTransferencia" | "setWhatsappTransferencia" | "errorTransferencia" | "setErrorTransferencia" | "manualKind" | "setManualKind" | "manualValue" | "setManualValue" | "setQuoteRetry" | "quote" | "quoteError" | "quoteReady" | "manualInvalid" | "appliedManualKind" | "total" | "discount" | "efectivo" | "cambio" | "efectivoInsuficiente" | "cerrarCobro" | "cerrarCobroDesdeFondo" | "cobrarVenta" | "enviarDatosTransferencia" | "formatoDinero"> & {branchId:string;businessName:string;appliedManualValue:number|null;onLinkCreated:(id:string,concept:string)=>void;draftId:string;assertDraftCurrent:(id:string)=>void;onLinkIntent:(id:string)=>void};

export default function SalePaymentDialog({ branchId, businessName, appliedManualValue, onLinkCreated, draftId, assertDraftCurrent, onLinkIntent, pointTerminal, puedeAdministrar, procesandoCobro, pendingSale, pendingReady, cart, invalidQuantity, mostrarPago, metodoPago, setMetodoPago, efectivoRecibido, setEfectivoRecibido, paymentSettings, whatsappTransferencia, setWhatsappTransferencia, errorTransferencia, setErrorTransferencia, manualKind, setManualKind, manualValue, setManualValue, setQuoteRetry, quote, quoteError, quoteReady, manualInvalid, appliedManualKind, total, discount, efectivo, cambio, efectivoInsuficiente, cerrarCobro, cerrarCobroDesdeFondo, cobrarVenta, enviarDatosTransferencia, formatoDinero }: Props) {
  const [linkBusy,setLinkBusy]=useState(false);
  const [mixed,setMixed]=useState({cash:"",card:"",transfer:""});
  const [mixedConfirmed,setMixedConfirmed]=useState(false);
  const [paymentMeta,setPaymentMeta]=useState<ManualPaymentMeta>({});
  const [policy,setPolicy]=useState<ManualPaymentPolicy|null>(null),[policyError,setPolicyError]=useState(""),[policyRetry,setPolicyRetry]=useState(0);
  useEffect(()=>{
    if(!mostrarPago)return;
    let live=true;setPolicy(null);setPolicyError("");
    void (async()=>{try{const {data,error}=await supabase.rpc("get_manual_payment_policy");if(error)throw error;const next=parseManualPolicy(data);if(live)setPolicy(next);}catch{if(live)setPolicyError("No se pudo verificar la política de pagos manuales.");}})();
    return()=>{live=false;};
  },[mostrarPago,branchId,policyRetry]);
  useEffect(()=>{if(!mostrarPago)setPaymentMeta({});},[mostrarPago]);
  useEffect(()=>{if(!mostrarPago){setMixed({cash:"",card:"",transfer:""});setMixedConfirmed(false);}},[mostrarPago]);
  useEffect(()=>{setMixedConfirmed(false);},[total,metodoPago]);
  const mixedParts=parseMixedPayments(mixed,total,!!paymentSettings?.transfer_enabled);
  const methods=manualMethods(metodoPago,mixedParts);
  const manualAmount=manualPaymentAmount(metodoPago,total,mixedParts);
  const needsApproval=!!policy?.approval_threshold&&manualAmount>=policy.approval_threshold;
  const manualBlocked=methods.length>0&&(!policy||(policy.require_reference&&methods.some(m=>!paymentMeta[m]?.reference.trim())));
  const invalidCash=efectivoRecibido!==""&&parseTender(efectivoRecibido)===null;
  const invalidMixed=Object.values(mixed).some(v=>v!==""&&parseTender(v)===null);
  const mixedSum=Object.values(mixed).reduce((sum,v)=>sum+Math.round((parseTender(v)??0)*100),0)/100;
  const [qaAvailable,setQaAvailable]=useState(false);
  const [qaCheckout,setQaCheckout]=useState<{amount:string;concept:string}|null>(null);
  useEffect(()=>{
    if (!mostrarPago || !puedeAdministrar) return;
    let active=true;
    void (async()=>{
      try {
        const {data}=await supabase.auth.getSession();
        if (!data.session?.access_token) return;
        const res=await fetch("/api/mercadopago/point/sandbox",{headers:{Authorization:"Bearer "+data.session.access_token},cache:"no-store"});
        const available=res.ok && (await res.json()).available===true;
        if(active) setQaAvailable(available);
      } catch {if(active) setQaAvailable(false);}
    })();
    return ()=>{active=false;};
  },[mostrarPago,puedeAdministrar,branchId]);
  const concept=cart.map(item=>item.quantity+" × "+item.name).join(", ");
  if (qaCheckout && mostrarPago && !pendingSale && pendingReady && puedeAdministrar && !invalidQuantity) return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-black/50 p-3">
      <div role="dialog" aria-modal="true" aria-label="Cobro Point de prueba" className="max-h-[95dvh] w-full max-w-lg overflow-auto rounded-xl bg-white p-3">
        <PointSandbox fixedAmount={qaCheckout.amount} checkoutConcept={qaCheckout.concept} onExit={()=>{setQaCheckout(null);cerrarCobro();}} />
      </div>
    </div>
  );
  return (
    <>
{mostrarPago && !pendingSale && pendingReady && (
  <Modal title="Cobrar venta" busy={procesandoCobro || linkBusy} onDismiss={cerrarCobroDesdeFondo}>
      <div className="sticky top-0 z-10 mb-4 flex flex-wrap items-center justify-between gap-2 bg-(--ui-surface) py-2">
        <span className="text-(--ui-muted)">Total a cobrar</span>
        <strong className="wrap-anywhere text-2xl text-(--ui-success)" aria-live="polite">{invalidQuantity ? "—" : formatoDinero(total)}</strong>
        {(procesandoCobro || linkBusy) && <Notice tone="info">{linkBusy ? "Generando enlace de pago…" : "Procesando el cobro. Espera la confirmación."}</Notice>}
      </div>

      {/* MÉTODO DE PAGO */}

<div className="mb-6">
{invalidQuantity&&<p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-red-700">El carrito tiene cantidades inválidas. Cancela el cobro y corrige las existencias o cantidades antes de continuar.</p>}
<fieldset disabled={procesandoCobro || linkBusy || invalidQuantity} className="contents">
  <p className="mb-3 text-sm font-medium text-slate-700">
    Método de pago
  </p>

<div className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-3">
  <button
    type="button" aria-pressed={metodoPago === "cash"}
    onClick={() => {
          setMetodoPago("cash");
      setWhatsappTransferencia("");
      setErrorTransferencia("");
    }}
    className={`rounded-xl border p-2 text-left sm:p-3 transition ${
      metodoPago === "cash"
        ? "border-green-600 bg-green-50 ring-1 ring-green-600"
        : "border-slate-200 bg-white hover:bg-slate-50"
    }`}
  >
    <div className="text-xl"><ActionIcon name="banknote" /></div>

    <p className="mt-2 font-semibold text-slate-900">
      Efectivo
    </p>

    <p className="mt-1 text-xs text-(--ui-muted)">
      Pago en caja
    </p>
  </button>

  <button
    type="button" aria-pressed={metodoPago === "card"}
    onClick={() => {
      setMetodoPago("card");
      setEfectivoRecibido("");
      setWhatsappTransferencia("");
      setErrorTransferencia("");
    }}
    className={`rounded-xl border p-2 text-left sm:p-3 transition ${
      metodoPago === "card"
        ? "border-green-600 bg-green-50 ring-1 ring-green-600"
        : "border-slate-200 bg-white hover:bg-slate-50"
    }`}
  >
    <div className="text-xl"><ActionIcon name="credit-card" /></div>

    <p className="mt-2 font-semibold text-slate-900">
      Tarjeta
    </p>

    <p className="mt-1 text-xs text-(--ui-muted)">
      Confirmación manual
    </p>
  </button>

  <button
    type="button" aria-pressed={metodoPago === "transfer"}
    onClick={() => {
          setMetodoPago("transfer");
      setEfectivoRecibido("");
      setErrorTransferencia("");
    }}
    disabled={!paymentSettings?.transfer_enabled}
    className={`rounded-xl border p-2 text-left sm:p-3 transition ${
      metodoPago === "transfer"
        ? "border-green-600 bg-green-50 ring-1 ring-green-600"
        : "border-slate-200 bg-white hover:bg-slate-50"
    } ${
      !paymentSettings?.transfer_enabled
        ? "cursor-not-allowed opacity-40"
        : ""
    }`}
  >
    <div className="text-xl"><ActionIcon name="landmark" /></div>

    <p className="mt-2 font-semibold text-slate-900">
      Transferencia
    </p>

    <p className="mt-1 text-xs text-(--ui-muted)">
      {!paymentSettings?.transfer_enabled
        ? "No disponible"
        : "Transferencia bancaria"}
    </p>
  </button>
</div>

<button type="button" aria-pressed={metodoPago==="mixed"} className={`mt-2 w-full rounded-xl border p-3 text-left font-semibold ${metodoPago==="mixed"?"border-green-600 bg-green-50":"border-slate-200"}`} onClick={()=>setMetodoPago("mixed")}>Pago mixto</button>
{metodoPago==="mixed"&&<section className="mt-3 space-y-2 rounded-xl border p-3">
 <p className="text-sm">Distribuye el total entre dos o más métodos. Registra los importes exactos, sin cambio. Confirma tarjeta y transferencia en sus medios externos antes de finalizar.</p>
 {paymentMethods.filter(m=>m!=="transfer"||paymentSettings?.transfer_enabled).map(m=><label key={m} className="flex items-center justify-between gap-3">{paymentLabels[m]}<input aria-label={`Importe ${paymentLabels[m]}`} className="w-32 rounded border p-2 text-right" inputMode="decimal" value={mixed[m]} placeholder="0.00" onChange={e=>{const value=e.target.value;setMixed(v=>({...v,[m]:value}));setMixedConfirmed(false);}}/></label>)}
 {invalidMixed?<p role="alert">Usa un solo separador decimal y hasta dos decimales.</p>:<p>Asignado: {formatoDinero(mixedSum)} · {mixedSum<=total?"Falta":"Excedente"}: {formatoDinero(Math.abs(total-mixedSum))}</p>}
 <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={mixedConfirmed} disabled={!mixedParts} onChange={e=>setMixedConfirmed(e.target.checked)}/> Confirmo que recibí todos los importes indicados.</label>
</section>}
{pointTerminal && <button type="button" aria-pressed={metodoPago === "point"} disabled={procesandoCobro}
  onClick={() => setMetodoPago("point")}
  className={`mt-2 w-full rounded-xl border p-3 text-left ${metodoPago === "point" ? "border-green-600 bg-green-50" : "border-slate-200"}`}>
  <strong>Terminal Mercado Pago</strong><span className="block text-xs">Point · {pointTerminal}</span>
</button>}
{qaAvailable && puedeAdministrar && <button type="button" disabled={!quoteReady || procesandoCobro || !pendingReady || !!pendingSale || total<1 || total>10000 || !cart.length} onClick={()=>setQaCheckout({amount:total.toFixed(2),concept})} className="mt-2 w-full rounded-xl border border-amber-400 p-3 text-left disabled:opacity-40"><strong>Terminal Point · PRUEBA</strong><span className="block text-xs">Sandbox oficial · sin registrar venta ni mover inventario</span></button>}
{qaAvailable && puedeAdministrar && quoteReady && pendingReady && !procesandoCobro && !pendingSale &&
  branchId==="eb45f107-9a13-4de0-8f5a-355e8d924c61" && cart.length===1 &&
  cart[0].id==="364d9d39-58e4-424c-94ca-7e50be441034" && cart[0].quantity===1 && total===20 && discount===0 &&
  <PointQaSale branch={branchId} product={cart[0].id} />}
<button type="button" aria-pressed={metodoPago==="payment_link"} disabled={procesandoCobro} className={`mt-2 w-full rounded-xl border p-3 text-left font-semibold ${metodoPago==="payment_link"?"border-green-600 bg-green-50":"border-slate-200"}`} onClick={()=>setMetodoPago("payment_link")}>Enlace de pago</button>
{metodoPago === "cash" && (
  <>
    <label htmlFor="pos-cash-amount" className="mt-4 block text-sm font-medium text-slate-700">
      Efectivo recibido
    </label>

<input
  type="text"
  inputMode="decimal"
  autoFocus id="pos-cash-amount"
  value={efectivoRecibido}
  onChange={(e) => {
    setEfectivoRecibido(e.target.value);
  }}
  placeholder="0.00"
  className="mt-2 w-full rounded-xl border border-slate-200 px-4 py-4 text-2xl font-bold outline-none focus:border-green-500"
/>

      {invalidCash&&<p role="alert" className="mt-2 text-sm text-red-700">Ingresa un importe válido con punto o coma y hasta dos decimales.</p>}
      <div className="mt-4">
  <p className="mb-2 text-sm font-medium text-(--ui-muted)">
    Pago rápido
  </p>

  <div className="grid grid-cols-3 gap-2">
    {[20, 50, 100, 200, 500].map((billete) => (
      <button
        key={billete} disabled={invalidCash}
        type="button"
        onClick={() => {
          setEfectivoRecibido(((Math.round(efectivo*100)+billete*100)/100).toFixed(2));
        }}
        className="rounded-xl border border-slate-200 bg-white px-3 py-3 font-semibold text-slate-700 transition hover:border-green-500 hover:bg-green-50 motion-safe:active:scale-95"
      >
        ${billete}
      </button>
    ))}

    <button
      type="button"
      onClick={() => setEfectivoRecibido("")}
      className="rounded-xl border border-slate-200 px-3 py-3 font-medium text-(--ui-muted) transition hover:bg-slate-50"
    >
      Limpiar
    </button>
  </div>
</div>

      <div className="mt-6 rounded-xl bg-slate-50 p-4">
        <div className="flex items-center justify-between">
          <span className="text-(--ui-muted)">Total</span>
          <span className="font-semibold">
            {formatoDinero(total)}
          </span>
        </div>

        <div className="mt-3 flex items-center justify-between">
          <span className="text-(--ui-muted)">Cambio</span>
          <span className="text-xl font-bold">
            {formatoDinero(cambio)}
          </span>
        </div>
      </div>

      {efectivoInsuficiente && (
        <p className="mt-3 text-sm font-medium text-(--ui-error)">
          El efectivo recibido es insuficiente.
        </p>
      )}
        </>
)}

{metodoPago === "transfer" && (
  <div className="mt-6">
    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
      <p className="text-sm font-semibold text-slate-900">
        Enviar datos de transferencia
      </p>

      <p className="mt-1 text-sm text-(--ui-muted)">
        Escribe el WhatsApp del cliente para enviarle los
        datos bancarios y el monto exacto.
      </p>

      <label htmlFor="pos-transfer-phone" className="mt-4 block text-sm font-medium text-slate-700">
        WhatsApp del cliente
      </label>

      <div className="mt-2 flex items-center rounded-xl border border-slate-200 bg-white focus-within:border-green-500">
        <span className="border-r border-slate-200 px-4 py-3 font-semibold text-(--ui-muted)">
          +52
        </span>

        <input
          id="pos-transfer-phone" type="tel"
          inputMode="numeric"
          value={whatsappTransferencia}
          onChange={(e) => {
            setWhatsappTransferencia(
              e.target.value
                .replace(/\D/g, "")
                .slice(0, 10)
            );

            setErrorTransferencia("");
          }}
          placeholder="5512345678"
          className="min-w-0 flex-1 bg-transparent px-4 py-3 outline-none"
        />
      </div>

      <div className="mt-2 flex items-center justify-between">
        <p className="text-xs text-(--ui-muted)">
          Número mexicano de 10 dígitos
        </p>

        <p
          className={`text-xs font-semibold ${
            whatsappTransferencia.length === 10
              ? "text-green-600"
              : "text-(--ui-muted)"
          }`}
        >
          {whatsappTransferencia.length}/10
        </p>
      </div>

      {errorTransferencia && (
        <p className="mt-3 text-sm font-medium text-(--ui-error)">
          {errorTransferencia}
        </p>
      )}

      <Button
        onClick={enviarDatosTransferencia}
        disabled={!quoteReady || whatsappTransferencia.length !== 10}
        className="mt-4 w-full"
      >
        Enviar datos por WhatsApp
      </Button>
    </div>

    <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
      <p className="text-sm font-semibold text-amber-900">
        Confirma la transferencia antes de registrar la venta
      </p>

      <p className="mt-1 text-xs leading-5 text-amber-700">
        Enviar los datos por WhatsApp no registra la venta.
        Cuando hayas confirmado que recibiste el pago, pulsa
        el botón de confirmar.
      </p>
    </div>
  </div>
)}

      {manualMethods(metodoPago,mixedParts).length>0&&<section className="mt-4 space-y-3 rounded-xl border border-slate-200 p-3">
        <p className="font-semibold text-amber-900">Pago manual · pendiente de conciliación bancaria</p>
        {!policy&&<p role="status">{policyError||"Consultando política de pagos…"} {policyError&&<button type="button" className="underline" onClick={()=>setPolicyRetry(n=>n+1)}>Reintentar</button>}</p>}
        {needsApproval&&<p role="status" className="rounded-lg bg-amber-50 p-3 text-amber-900">Se requiere autorización de otro administrador o gerente para {formatoDinero(manualAmount)}. Solicita la autorización y vuelve a pulsar confirmar después de su aprobación.</p>}
        <p className="text-xs text-(--ui-muted)">La venta se registra ahora; el depósito bancario queda pendiente de conciliación. No incluyas números completos de tarjeta, CVV ni datos bancarios sensibles.</p>
        {manualMethods(metodoPago,mixedParts).map(m=><div key={m} className="space-y-2">
          <label className="block text-sm">Referencia {manualLabels[m]} ({policy?.require_reference?"obligatoria":"opcional al vender"})<input required={policy?.require_reference} maxLength={160} value={paymentMeta[m]?.reference??""} onChange={e=>setPaymentMeta(v=>({...v,[m]:{reference:e.target.value,evidence:v[m]?.evidence??""}}))} className="mt-1 w-full rounded border p-2" placeholder="Autorización, folio o clave de rastreo"/></label>
          <label className="block text-sm">Evidencia {manualLabels[m]} (opcional)<textarea maxLength={500} value={paymentMeta[m]?.evidence??""} onChange={e=>setPaymentMeta(v=>({...v,[m]:{reference:v[m]?.reference??"",evidence:e.target.value}}))} className="mt-1 w-full rounded border p-2" placeholder="Folio o ubicación del comprobante / nota de evidencia"/></label>
        </div>)}
      </section>}
      {puedeAdministrar&&<div className="mt-6 mb-4 rounded-xl border border-slate-200 p-3">
        <p className="text-sm font-semibold">Descuento manual (opcional)</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <select aria-label="Tipo de descuento manual" disabled={procesandoCobro} value={manualKind} onChange={e=>setManualKind(e.target.value as "percent"|"fixed")} className="rounded-lg border border-slate-200 bg-white p-2"><option value="percent">Porcentaje (%)</option><option value="fixed">Monto ($)</option></select>
          <input aria-label="Descuento manual" type="number" min="0" max={manualKind==="percent"?100:99999999} step="0.01" disabled={procesandoCobro} value={manualValue} onChange={e=>setManualValue(e.target.value)} placeholder="0" className="min-w-0 rounded-lg border border-slate-200 p-2"/>
        </div>
        <p className="mt-2 text-xs text-(--ui-muted)">Solo productos por pieza. Se compara con las promociones existentes y se protege el costo.</p>
      </div>}
      {cart.map(item=>{
        const line=quotedItem(item,quote);
        return line.changed?<p key={item.id} role="status" className="text-sm text-amber-800">{item.name} · Precio actualizado de {formatoDinero(item.sale_price)} a {formatoDinero(line.price)}.</p>:null;
      })}
      {!invalidQuantity&&<PromotionSummary manualInvalid={manualInvalid} quoteError={quoteError} onRetry={() => setQuoteRetry(n => n + 1)} cartCount={cart.length} quoteReady={quoteReady} discount={discount} quote={quote} appliedManualKind={appliedManualKind} formatoDinero={formatoDinero} />}

</fieldset>
{metodoPago==="payment_link" ? <CheckoutPanel draftId={draftId} assertDraftCurrent={assertDraftCurrent} onIntentSaved={onLinkIntent} branch={branchId} business={businessName} items={cart.map(item=>({product_id:item.id,quantity:item.quantity}))} concept={concept} total={total} kind={appliedManualKind} value={appliedManualValue} ready={!invalidQuantity && quoteReady && !procesandoCobro && pendingReady && !pendingSale} admin={puedeAdministrar} onBusyChange={setLinkBusy} onCreated={id=>onLinkCreated(id,concept)}/> : <Button
  busy={procesandoCobro}
  onClick={async () => {
    await cobrarVenta(false,metodoPago==='mixed'?mixedParts??undefined:undefined,manualMeta(metodoPago,mixedParts,paymentMeta));
  }}
  disabled={invalidQuantity || manualBlocked || !pendingReady || !!pendingSale || !quoteReady || procesandoCobro || (metodoPago === "cash" && (efectivoInsuficiente || efectivo <= 0)) || (metodoPago==="mixed"&&(!mixedParts||!mixedConfirmed))}
  className="mt-6 min-h-14 w-full"
>
  {procesandoCobro ? "Procesando cobro…" : metodoPago === "cash"
    ? "Confirmar cobro"
    : metodoPago === "transfer"
    ? `Confirmar transferencia ${formatoDinero(total)}`
    : metodoPago === "point" ? `Enviar ${formatoDinero(total)} a Point`
    : `Confirmar pago ${formatoDinero(total)}`}
</Button>}

<Button tone="secondary"
  onClick={cerrarCobro}
  disabled={procesandoCobro || linkBusy}
  className="mt-3 w-full"
>
  Cancelar
</Button>
</div>
  </Modal>
)}
    </>
  );
}
