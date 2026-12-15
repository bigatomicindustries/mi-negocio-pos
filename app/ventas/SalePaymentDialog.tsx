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

type Props = Pick<SalesController, "pointTerminal" | "pointTerminalStatus" | "puedeAdministrar" | "procesandoCobro" | "pendingSale" | "pendingReady" | "cart" | "invalidQuantity" | "mostrarPago" | "metodoPago" | "setMetodoPago" | "efectivoRecibido" | "setEfectivoRecibido" | "paymentSettings" | "whatsappTransferencia" | "setWhatsappTransferencia" | "errorTransferencia" | "setErrorTransferencia" | "manualKind" | "setManualKind" | "manualValue" | "setManualValue" | "setQuoteRetry" | "quote" | "quoteError" | "quoteReady" | "manualInvalid" | "appliedManualKind" | "total" | "discount" | "efectivo" | "cambio" | "efectivoInsuficiente" | "cerrarCobro" | "cerrarCobroDesdeFondo" | "cobrarVenta" | "enviarDatosTransferencia" | "formatoDinero"> & {branchId:string;businessName:string;appliedManualValue:number|null;onLinkCreated:(id:string,concept:string)=>void;draftId:string;assertDraftCurrent:(id:string)=>void;onLinkIntent:(id:string)=>void};

export default function SalePaymentDialog({ branchId, businessName, appliedManualValue, onLinkCreated, draftId, assertDraftCurrent, onLinkIntent, pointTerminal, pointTerminalStatus, puedeAdministrar, procesandoCobro, pendingSale, pendingReady, cart, invalidQuantity, mostrarPago, metodoPago, setMetodoPago, efectivoRecibido, setEfectivoRecibido, paymentSettings, whatsappTransferencia, setWhatsappTransferencia, errorTransferencia, setErrorTransferencia, manualKind, setManualKind, manualValue, setManualValue, setQuoteRetry, quote, quoteError, quoteReady, manualInvalid, appliedManualKind, total, discount, efectivo, cambio, efectivoInsuficiente, cerrarCobro, cerrarCobroDesdeFondo, cobrarVenta, enviarDatosTransferencia, formatoDinero }: Props) {
  const [linkBusy,setLinkBusy]=useState(false);
  const [linkStatus,setLinkStatus]=useState<"loading"|"enabled"|"disabled"|"error">("loading");
  const [linkRetry,setLinkRetry]=useState(0);
  const [discountOpen,setDiscountOpen]=useState(false);
  const [referenceOpen,setReferenceOpen]=useState(false);
  const [transferOpen,setTransferOpen]=useState(false);
  const [manualFallback,setManualFallback]=useState(false);
  const [actionContainer,setActionContainer]=useState<HTMLDivElement|null>(null);
  useEffect(()=>{
    if(!mostrarPago){setLinkStatus("loading");setDiscountOpen(false);setReferenceOpen(false);setTransferOpen(false);setManualFallback(false);return;}
    let live=true;setLinkStatus("loading");
    void Promise.resolve(supabase.rpc("checkout_link_connection",{p_action:"status"})).then(({data,error})=>{
      if(live)setLinkStatus(error?"error":data?.enabled?"enabled":"disabled");
    }).catch(()=>{if(live)setLinkStatus("error");});
    return()=>{live=false;};
  },[mostrarPago,branchId,linkRetry]);
  const pointAvailable=pointTerminalStatus==="ready"&&!!pointTerminal;
  const linkAvailable=linkStatus==="enabled";
  const cardLoading=pointTerminalStatus==="loading"||linkStatus==="loading";
  const cardError=pointTerminalStatus==="error"||linkStatus==="error";
  const cardSelected=["card","point","payment_link"].includes(metodoPago);
  const cardIntegrated=pointAvailable||linkAvailable;
  const cardManualBlocked=metodoPago==="card"&&(cardLoading||cardIntegrated||(cardError&&!manualFallback));
  function chooseCard(){
    setMetodoPago(pointAvailable?"point":linkAvailable?"payment_link":"card");
    setManualFallback(false);
    setEfectivoRecibido("");setWhatsappTransferencia("");setErrorTransferencia("");
  }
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
  const discountExpanded=discountOpen||manualInvalid;
  const referencesExpanded=referenceOpen||!!policy?.require_reference;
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
  const freeSale=quoteReady&&total===0;
  const busy=procesandoCobro||linkBusy;
  const confirmDisabled=invalidQuantity||!pendingReady||!!pendingSale||!quoteReady||busy||
    (freeSale ? !puedeAdministrar : manualBlocked||cardManualBlocked||
    (metodoPago==="point"&&!pointAvailable)||(metodoPago==="cash"&&(invalidCash||efectivoInsuficiente||efectivo<=0))||
    (metodoPago==="mixed"&&(!mixedParts||!mixedConfirmed)));
  const methodsUI=[{id:"cash",label:"Efectivo",icon:"banknote"},{id:"card",label:"Tarjeta",icon:"credit-card"},{id:"transfer",label:"Transferencia",icon:"landmark"}] as const;
  return (
    <>
    {mostrarPago && !pendingSale && pendingReady && (
      <Modal title="Cobrar venta" busy={busy} onDismiss={cerrarCobroDesdeFondo} onClose={cerrarCobro} scrollContent
        header={<div className="flex flex-wrap items-center justify-between gap-2 py-1">
          <span className="text-sm text-(--ui-muted)">Total a cobrar</span>
          <strong className="wrap-anywhere text-2xl text-(--ui-success)" aria-live="polite">{invalidQuantity?"—":formatoDinero(total)}</strong>
          {busy&&<div className="w-full"><Notice tone="info">{linkBusy?"Generando enlace de pago…":"Procesando el cobro. Espera la confirmación."}</Notice></div>}
        </div>}
        footer={<div className="flex flex-col gap-2">
          {!freeSale&&metodoPago==="payment_link" ? <div ref={setActionContainer}/> : <Button busy={procesandoCobro} disabled={confirmDisabled} className="min-h-12 w-full"
            onClick={async()=>{await cobrarVenta(false,!freeSale&&metodoPago==="mixed"?mixedParts??undefined:undefined,freeSale?undefined:manualMeta(metodoPago,mixedParts,paymentMeta));}}>
            {procesandoCobro?"Procesando venta…":freeSale?"Confirmar entrega sin cobro":metodoPago==="cash"?"Confirmar cobro":metodoPago==="transfer"?`Confirmar transferencia ${formatoDinero(total)}`:metodoPago==="point"?`Enviar ${formatoDinero(total)} a Point`:`Confirmar pago ${formatoDinero(total)}`}
          </Button>}
          <button type="button" onClick={cerrarCobro} disabled={busy} className="min-h-11 w-full rounded-lg text-sm font-semibold text-(--ui-muted) hover:bg-(--ui-panel) disabled:opacity-40">Cancelar</button>
        </div>}>
        {invalidQuantity&&<p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-red-700">Corrige las cantidades del carrito antes de cobrar.</p>}
        <fieldset disabled={busy||invalidQuantity} className="min-w-0 space-y-3">
          <legend className="sr-only">Método de pago</legend>
          {freeSale?<Notice tone="info">{puedeAdministrar?"Cortesía: confirma la entrega sin recibir dinero. Se descontarán las existencias y se emitirá un ticket de $0.00.":"Solo un administrador o gerente puede confirmar una venta sin importe por cobrar."}</Notice>:<div className="grid grid-cols-3 gap-2">
            {methodsUI.map(m=>{
              const selected=m.id==="card"?cardSelected:metodoPago===m.id;
              return <button key={m.id} type="button" aria-pressed={selected}
                disabled={(m.id==="transfer"&&!paymentSettings?.transfer_enabled)||(m.id==="card"&&cardLoading)}
                onClick={()=>{if(m.id==="card"){chooseCard();return;}setMetodoPago(m.id);if(m.id!=="cash")setEfectivoRecibido("");if(m.id==="cash")setWhatsappTransferencia("");setErrorTransferencia("");}}
                className={`flex min-h-16 min-w-0 flex-col items-center justify-center gap-1.5 rounded-xl border p-2 text-center transition disabled:opacity-40 ${selected?"border-green-600 bg-green-50 ring-1 ring-green-600":"border-slate-200 bg-white hover:bg-slate-50"}`}>
                <span className="text-xl"><ActionIcon name={m.icon}/></span><span className="text-xs font-semibold sm:text-sm">{m.label}</span>
              </button>;
            })}
          </div>}
          <div className="flex flex-wrap items-center justify-between gap-1">
            {!freeSale&&<button type="button" aria-pressed={metodoPago==="mixed"} onClick={()=>setMetodoPago("mixed")}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-medium hover:bg-(--ui-panel) ${metodoPago==="mixed"?"text-(--ui-success) bg-(--ui-success-bg)":"text-(--ui-muted)"}`}>
              <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20v-6m0 0 7-7m-7 7L5 7m0 0v5m0-5h5m9 0h-5m5 0v5"/></svg>Pago mixto
            </button>}
            {puedeAdministrar&&<button type="button" aria-expanded={discountExpanded} onClick={()=>setDiscountOpen(v=>!v)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-(--ui-muted) hover:bg-(--ui-panel)">
              <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M20 13l-7 7L3 10V3h7z"/><circle cx="7.5" cy="7.5" r="1"/></svg>
              {manualValue?"Editar descuento":"Agregar descuento"}{manualValue&&<span className="text-(--ui-success)">{manualKind==="percent"?manualValue+"%":formatoDinero(Number(manualValue)||0)}</span>}
              <span aria-hidden="true">{discountExpanded?"⌃":"⌄"}</span>
            </button>}
          </div>
          {puedeAdministrar&&discountExpanded&&<section className="space-y-2 rounded-lg border border-(--ui-border) p-3">
            <div className="grid grid-cols-2 gap-2">
              <select aria-label="Tipo de descuento manual" value={manualKind} onChange={e=>setManualKind(e.target.value as "percent"|"fixed")} className="min-w-0 rounded-lg border border-slate-200 bg-white p-2"><option value="percent">Porcentaje (%)</option><option value="fixed">Monto ($)</option></select>
              <input aria-label="Descuento manual" type="number" min="0" max={manualKind==="percent"?100:99999999} step="0.01" value={manualValue} onChange={e=>setManualValue(e.target.value)} placeholder="0" className="min-w-0 rounded-lg border border-slate-200 p-2"/>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-(--ui-muted)">Solo piezas. Se protege el costo salvo cortesías autorizadas del 100 %.</p>{manualValue&&<button type="button" onClick={()=>{setManualValue("");setDiscountOpen(false);}} className="min-h-11 text-xs font-medium text-(--ui-error)">Quitar descuento</button>}</div>
          </section>}
          {!freeSale&&cardLoading&&<p role="status" className="text-xs text-(--ui-muted)">Consultando opciones de tarjeta…</p>}
          {!freeSale&&cardSelected&&<section className="space-y-2">
            {cardIntegrated&&<><div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold">Mercado Pago</p><span className="text-xs text-(--ui-success)">Disponible</span></div>
              <div className="grid gap-2 sm:grid-cols-2">
                {pointAvailable&&<Button tone="secondary" aria-pressed={metodoPago==="point"} onClick={()=>setMetodoPago("point")} className="min-w-0 text-left"><ActionIcon name="credit-card"/>Terminal Point</Button>}
                {linkAvailable&&<Button tone="secondary" aria-pressed={metodoPago==="payment_link"} onClick={()=>setMetodoPago("payment_link")} className="min-w-0 text-left">Enlace de pago</Button>}
              </div></>}
            {cardError&&<p role="status" className="text-xs text-(--ui-warning)">No se pudieron comprobar todas las opciones de Mercado Pago. <button type="button" onClick={()=>setLinkRetry(n=>n+1)} className="min-h-11 font-semibold underline">Reintentar enlaces</button></p>}
            {metodoPago==="card"&&!cardIntegrated&&cardError&&!cardLoading&&<Button tone="secondary" aria-pressed={manualFallback} onClick={()=>setManualFallback(true)} className="w-full">Registrar tarjeta manualmente</Button>}
            {metodoPago==="point"&&pointAvailable&&<p className="text-sm text-(--ui-muted)">Confirma para enviar el cobro a la terminal Point.</p>}
            {metodoPago==="point"&&!pointAvailable&&<p role="alert" className="text-sm text-(--ui-error)">Terminal no disponible. Selecciona otro método.</p>}
            {metodoPago==="payment_link"&&!linkAvailable&&<p role="alert" className="text-sm text-(--ui-error)">Enlace no disponible. Selecciona otro método.</p>}
            {qaAvailable&&puedeAdministrar&&<details className="rounded-lg border border-(--ui-border) p-2">
              <summary className="cursor-pointer text-xs text-(--ui-muted)">Herramientas de prueba Point</summary>
              <button type="button" disabled={!quoteReady||procesandoCobro||!pendingReady||!!pendingSale||total<1||total>10000||!cart.length} onClick={()=>setQaCheckout({amount:total.toFixed(2),concept})} className="mt-2 w-full rounded-xl border border-amber-400 p-3 text-left disabled:opacity-40"><strong>Terminal Point · PRUEBA</strong><span className="block text-xs">Sandbox oficial · sin registrar venta ni mover inventario</span></button>
              {quoteReady&&pendingReady&&!procesandoCobro&&!pendingSale&&branchId==="eb45f107-9a13-4de0-8f5a-355e8d924c61"&&cart.length===1&&cart[0].id==="364d9d39-58e4-424c-94ca-7e50be441034"&&cart[0].quantity===1&&total===20&&discount===0&&<PointQaSale branch={branchId} product={cart[0].id}/>}
            </details>}
          </section>}
          {!freeSale&&metodoPago==="cash"&&<section className="space-y-2">
            <label htmlFor="pos-cash-amount" className="block text-sm font-medium">Efectivo recibido</label>
            <input type="text" inputMode="decimal" autoFocus id="pos-cash-amount" value={efectivoRecibido} onChange={e=>setEfectivoRecibido(e.target.value)} placeholder="0.00" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-2xl font-bold outline-none focus:border-green-500"/>
            {invalidCash&&<p role="alert" className="text-sm text-(--ui-error)">Ingresa un importe válido con hasta dos decimales.</p>}
            <div className="grid grid-cols-3 gap-2">
              <Button tone="secondary" onClick={()=>setEfectivoRecibido(total.toFixed(2))} disabled={!quoteReady||total<=0}>Exacto</Button>
              {[20,50,100,200,500].map(billete=><Button tone="secondary" key={billete} disabled={invalidCash} onClick={()=>setEfectivoRecibido(((Math.round(efectivo*100)+billete*100)/100).toFixed(2))}>${billete}</Button>)}
            </div>
            <div className="flex items-center justify-between gap-2"><button type="button" onClick={()=>setEfectivoRecibido("")} className="min-h-11 px-2 text-sm text-(--ui-muted)">Limpiar</button><div className="flex flex-1 items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2">
              <span className="text-sm text-(--ui-muted)">{efectivoInsuficiente?"Falta por recibir":"Cambio"}</span>
              <strong className={`text-xl ${efectivoInsuficiente&&efectivoRecibido?"text-(--ui-error)":"text-(--ui-success)"}`}>{invalidCash?"—":formatoDinero(efectivoInsuficiente?Math.max(0,total-efectivo):cambio)}</strong>
            </div></div>
          </section>}
          {!freeSale&&metodoPago==="mixed"&&<section className="space-y-2 rounded-lg border border-(--ui-border) p-3">
            <p className="text-sm text-(--ui-muted)">Divide el total entre dos o más métodos, sin cambio.</p>
            {paymentMethods.filter(m=>m!=="transfer"||paymentSettings?.transfer_enabled).map(m=><label key={m} className="flex items-center justify-between gap-3 text-sm">{paymentLabels[m]}<input aria-label={`Importe ${paymentLabels[m]}`} className="w-28 rounded-lg border p-2 text-right" inputMode="decimal" value={mixed[m]} placeholder="0.00" onChange={e=>{setMixed(v=>({...v,[m]:e.target.value}));setMixedConfirmed(false);}}/></label>)}
            {invalidMixed?<p role="alert" className="text-sm text-(--ui-error)">Usa un separador decimal y hasta dos decimales.</p>:<div className="flex flex-wrap justify-between gap-2 text-sm"><span>Asignado: {formatoDinero(mixedSum)}</span><strong>{mixedSum<=total?"Falta":"Excedente"}: {formatoDinero(Math.abs(total-mixedSum))}</strong></div>}
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={mixedConfirmed} disabled={!mixedParts} onChange={e=>setMixedConfirmed(e.target.checked)}/>Confirmo que recibí todos los importes indicados.</label>
          </section>}
          {!freeSale&&metodoPago==="transfer"&&<section className="space-y-2">
            <p className="text-sm text-(--ui-muted)">Confirma que recibiste la transferencia antes de registrar la venta.</p>
            <button type="button" aria-expanded={transferOpen} onClick={()=>setTransferOpen(v=>!v)} className="flex min-h-11 w-full items-center justify-between rounded-lg border border-(--ui-border) px-3 text-sm font-medium"><span>Enviar datos bancarios por WhatsApp</span><span aria-hidden="true">{transferOpen?"⌃":"⌄"}</span></button>
            {transferOpen&&<div className="space-y-2 rounded-lg border border-(--ui-border) p-3">
              <label htmlFor="pos-transfer-phone" className="block text-sm">WhatsApp del cliente</label>
              <div className="flex items-center rounded-lg border border-slate-200"><span className="px-3 text-sm">+52</span><input id="pos-transfer-phone" type="tel" inputMode="numeric" value={whatsappTransferencia} onChange={e=>{setWhatsappTransferencia(e.target.value.replace(/\D/g,"").slice(0,10));setErrorTransferencia("");}} placeholder="5512345678" className="min-w-0 flex-1 bg-transparent px-2 py-2"/></div>
              {errorTransferencia&&<p role="alert" className="text-sm text-(--ui-error)">{errorTransferencia}</p>}
              <Button tone="secondary" onClick={enviarDatosTransferencia} disabled={!quoteReady||whatsappTransferencia.length!==10} className="w-full">Enviar datos por WhatsApp</Button>
              <p className="text-xs text-(--ui-muted)">Enviar los datos no registra la venta.</p>
            </div>}
          </section>}
          {!freeSale&&methods.length>0&&<section className="space-y-2">
            {metodoPago==="card"&&<p className="text-sm text-(--ui-muted)">Confirma que recibiste el pago con tarjeta antes de continuar.</p>}
            {!policy&&<p role="status" className="text-sm">{policyError||"Consultando política de pagos…"} {policyError&&<button type="button" className="min-h-11 underline" onClick={()=>setPolicyRetry(n=>n+1)}>Reintentar</button>}</p>}
            {needsApproval&&<p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Se requiere autorización de otro administrador o gerente para {formatoDinero(manualAmount)}. Solicítala y confirma después de su aprobación.</p>}
            <button type="button" aria-expanded={referencesExpanded} disabled={!!policy?.require_reference} onClick={()=>setReferenceOpen(v=>!v)} className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-(--ui-border) px-3 text-sm font-medium">
              {policy?.require_reference?"Referencia obligatoria":methods.some(m=>!!paymentMeta[m]?.reference||!!paymentMeta[m]?.evidence)?"Editar referencia o comprobante":"Agregar referencia o comprobante"}<span aria-hidden="true">{referencesExpanded?"⌃":"⌄"}</span>
            </button>
            {referencesExpanded&&<div className="space-y-2 rounded-lg border border-(--ui-border) p-3">
              {methods.map(m=><div key={m} className="space-y-2">
                <label className="block text-sm">Referencia {manualLabels[m]} ({policy?.require_reference?"obligatoria":"opcional"})<input required={policy?.require_reference} maxLength={160} value={paymentMeta[m]?.reference??""} onChange={e=>setPaymentMeta(v=>({...v,[m]:{reference:e.target.value,evidence:v[m]?.evidence??""}}))} className="mt-1 w-full rounded-lg border p-2" placeholder="Folio o autorización"/></label>
                <label className="block text-sm">Evidencia {manualLabels[m]} (opcional)<textarea rows={2} maxLength={500} value={paymentMeta[m]?.evidence??""} onChange={e=>setPaymentMeta(v=>({...v,[m]:{reference:v[m]?.reference??"",evidence:e.target.value}}))} className="mt-1 w-full rounded-lg border p-2" placeholder="Nota del comprobante"/></label>
              </div>)}
              <p className="text-xs text-(--ui-muted)">No incluyas números completos de tarjeta, CVV ni datos bancarios sensibles.</p>
            </div>}
          </section>}
          {cart.map(item=>{const line=quotedItem(item,quote);return line.changed?<p key={item.id} role="status" className="text-sm text-amber-800">{item.name} · Precio actualizado de {formatoDinero(item.sale_price)} a {formatoDinero(line.price)}.</p>:null;})}
          {!invalidQuantity&&<PromotionSummary manualInvalid={manualInvalid} quoteError={quoteError} onRetry={()=>setQuoteRetry(n=>n+1)} cartCount={cart.length} quoteReady={quoteReady} discount={discount} quote={quote} appliedManualKind={appliedManualKind} formatoDinero={formatoDinero}/>}
        </fieldset>
        {!freeSale&&metodoPago==="payment_link"&&linkAvailable&&<div className="mt-3"><CheckoutPanel actionContainer={actionContainer} draftId={draftId} assertDraftCurrent={assertDraftCurrent} onIntentSaved={onLinkIntent} branch={branchId} business={businessName} items={cart.map(item=>({product_id:item.id,quantity:item.quantity}))} concept={concept} total={total} kind={appliedManualKind} value={appliedManualValue} ready={!invalidQuantity&&quoteReady&&!busy&&pendingReady&&!pendingSale&&linkAvailable} admin={puedeAdministrar} onBusyChange={setLinkBusy} onCreated={id=>onLinkCreated(id,concept)}/></div>}
      </Modal>
    )}
    </>
  );
}
