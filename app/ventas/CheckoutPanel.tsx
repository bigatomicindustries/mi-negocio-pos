"use client";
import { supabase } from "@/lib/supabase";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "../components/ui";
import Link from "next/link";
import { checkoutPhone } from "@/lib/checkoutShare";
import { checkoutAction } from "../enlaces-de-pago/CheckoutCard";
import { useAuth } from "@/context/AuthContext";
import { checkoutIntentKey,readCheckoutIntent,saveCheckoutIntent } from "@/lib/pendingCheckoutIntent";
import {readPendingSale} from "@/lib/pendingWebSale";
import { runProtectedOperation } from "@/lib/pos-operation-lock";
type Props = {
  branch: string;
  business: string;
  items: { product_id: string; quantity: number }[];
  concept: string;
  total: number;
  kind: string | null;
  value: number | null;
  admin: boolean;
  ready: boolean;
  onCreated: (id: string) => void;
  draftId:string;
  assertDraftCurrent:(id:string)=>Promise<void>;
  onIntentSaved:(id:string)=>Promise<void>;
  onBusyChange?: (busy: boolean) => void;
  actionContainer?: HTMLElement | null;
};
export default function CheckoutPanel(p: Props) {
  const [customer, setCustomer] = useState(""),
    [phone, setPhone] = useState(""),
    [country, setCountry] = useState("52"),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const {negocio,perfil}=useAuth();
  const key=checkoutIntentKey(negocio?.id,perfil?.id,p.branch);
  const sending = useRef(false);
  const [pending,setPending]=useState(true);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    void Promise.resolve(
      supabase.rpc("checkout_link_connection", { p_action: "status" }),
    ).then(({ data, error }) => {
      if (active) setEnabled(Boolean(!error && data?.enabled));
    });
    return () => {
      active = false;
    };
  }, [p.branch]);
  useEffect(()=>{
    let active=true;
    async function check(){
      try{
        const local=readCheckoutIntent(window.localStorage,key);
        const {data,error}=await supabase.rpc("list_checkout_creation_recovery",{p_branch:p.branch});
        if(error||!Array.isArray(data))throw new Error("No se pudo consultar la recuperación.");
        if(active)setPending(!!local||data.length>0);
      }catch{if(active)setPending(true);}
    }
    void check();
    const sync=()=>void check();
    window.addEventListener("storage",sync);window.addEventListener("checkout-recovery",sync);
    return()=>{active=false;window.removeEventListener("storage",sync);window.removeEventListener("checkout-recovery",sync);};
  },[key,p.branch]);
  async function create() {
    if (!enabled || sending.current || pending || !p.ready || !key || !p.draftId) return;
    sending.current = true;
    setBusy(true);
    p.onBusyChange?.(true);
    setError("");
    try {
      // Share the sale handoff lock across cash/Point and payment-link creation.
      const saleKey="pos:web-sale:v1:"+[negocio?.id,perfil?.id,p.branch].join(":");
      await runProtectedOperation(navigator.locks,saleKey,"new",()=>runProtectedOperation(navigator.locks,key,"new",async()=>{
        if(readCheckoutIntent(window.localStorage,key))throw new Error("Recupera primero la intención pendiente.");
        const {data,error}=await supabase.rpc("list_checkout_creation_recovery",{p_branch:p.branch});
        if(error||!Array.isArray(data)||data.length)throw new Error("Recupera primero la solicitud pendiente.");
        if(readPendingSale(window.localStorage,saleKey))throw new Error("Recupera primero la venta pendiente.");
        await p.assertDraftCurrent(p.draftId);
        const intent={operation:p.draftId,branch:p.branch,items:p.items,kind:p.kind,value:p.value,total:p.total,customer,phone:checkoutPhone(phone,country),concept:p.concept};
        saveCheckoutIntent(window.localStorage,key,intent);
        setPending(true);
        window.dispatchEvent(new Event("checkout-recovery"));
        const result=await checkoutAction("POST",intent);
        await p.onIntentSaved(intent.operation);
        if(typeof result.id!=="string")throw new Error("Respuesta sin referencia.");
        if(result.recovery)throw new Error("Existe otra solicitud sin confirmar. Recupérala antes de continuar.");
        p.onCreated(result.id);
      },true),true);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "No se pudo generar el enlace.",
      );
    } finally {
      sending.current = false;
      setBusy(false);
      p.onBusyChange?.(false);
    }
  }

  const generateButton = <Button disabled={busy || !enabled || !p.ready || pending} onClick={create} className="w-full min-h-12">
    {busy ? "Generando…" : "Generar enlace de pago"}
  </Button>;
  return (
    <div className="space-y-3">
      <p className="text-sm">{p.concept}</p>
      {enabled === false && (
        <p role="status">
          Los enlaces no están disponibles para este negocio.{" "}
          {p.admin ? (
            <Link className="underline" href="/configuracion/pagos">
              Configurar Mercado Pago
            </Link>
          ) : (
            "Consulta al administrador."
          )}
        </p>
      )}
      <label className="block">
        Cliente (opcional)
        <input
          className="block w-full rounded-lg border p-2"
          value={customer}
          disabled={busy || pending}
          maxLength={120}
          onChange={(e) => setCustomer(e.target.value)}
        />
      </label>
      <div className="flex gap-2">
        <label className="w-24">
          País (+)
          <input
            className="w-full rounded-lg border p-2"
            inputMode="numeric"
            disabled={busy || pending}
            maxLength={3}
            value={country}
            onChange={(e) => setCountry(e.target.value)}
          />
        </label>
        <label className="flex-1">
          WhatsApp (opcional)
          <input
            className="w-full rounded-lg border p-2"
            type="tel"
            disabled={busy || pending}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </label>
      </div>
      {p.actionContainer ? createPortal(generateButton,p.actionContainer) : generateButton}
      {pending && <p role="status">Recupera la solicitud pendiente desde Nueva venta antes de generar otro enlace. Cierra este diálogo para continuar.</p>}
      {error && (
        <p role="alert">
          {error}{" "}
          {p.admin && (
            <Link className="underline" href="/integraciones">
              Configurar Mercado Pago
            </Link>
          )}
        </p>
      )}
    </div>
  );
}
