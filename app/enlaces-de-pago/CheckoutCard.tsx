"use client";
import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import QRCode from "qrcode";
import { supabase } from "@/lib/supabase";
import { checkoutUrl, checkoutWhatsApp } from "@/lib/checkoutShare";

export const states: Record<string, string> = {
  creating: "Generando enlace",
  pending: "Pendiente de pago",
  processing: "En procesamiento",
  approved: "Pago aprobado",
  rejected: "Intento rechazado",
  cancelled: "Cancelado",
  expired: "Expirado",
  refunded: "Reembolsado",
  disputed: "En disputa",
  paid_unrecorded: "Pago recibido, pendiente de registrar venta",
  review: "Requiere revisión",
};
export const fields =
  "id,branch_id,seller_id,customer,phone,concept,amount,status,checkout_url,created_at,paid_at,expires_at,sale_id,fulfillment_issue,refund_requested_at,refund_confirmed_at";
export type CheckoutRow = {
  id: string;
  branch_id: string;
  seller_id: string;
  customer: string | null;
  concept: string;
  phone: string | null;
  amount: number;
  status: string;
  checkout_url: string | null;
  created_at: string;
  paid_at: string | null;
  expires_at: string;
  sale_id: string | null;
  fulfillment_issue: string | null;
  refund_requested_at: string | null;
  refund_confirmed_at: string | null;
};

type Fulfillment = {
  status:string; sale_id:string|null; paid:boolean; issue:string|null;
  refund_requested_at:string|null; refund_confirmed_at:string|null;
  cash_open:boolean; can_request_refund:boolean;
  items:{name:string;unit:string;required:number;available:number;shortage:number}[];
};
export async function checkoutAction(method: string, body: object) {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error("Inicia sesión nuevamente.");
  const res = await fetch("/api/mercadopago/enlaces", {
    method,
    headers: {
      Authorization: "Bearer " + data.session.access_token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const result = await res.json();
  if (!res.ok) throw new Error(result.error);
  return result;
}
export default function CheckoutCard({
  id,
  business,
  concept,
}: {
  id: string;
  business: string;
  concept: string;
}) {
  const [observed, setObserved] = useState(0);
  const [row, setRow] = useState<CheckoutRow | null>(null),
    [qr, setQr] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [fulfillment,setFulfillment]=useState<Fulfillment|null>(null);
  useEffect(() => {
    let active = true;
    async function load() {
      const { data, error } = await supabase
        .from("pos_payment_requests")
        .select(fields)
        .eq("id", id)
        .single();
      if (active) {
        setObserved(Date.now());
        if (error) setMessage("No se pudo consultar la solicitud.");
        else {
          setRow(data);
          if(data.paid_at && !data.sale_id && data.status!=="refunded"){
            const detail=await supabase.rpc("get_checkout_fulfillment",{p_request:id});
            if(active) setFulfillment(detail.error?null:detail.data);
          }else setFulfillment(null);
        }
      }
    }
    void load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 12000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [id]);
  const url = row?.checkout_url;
  useEffect(() => {
    let active = true;
    if (url)
      void QRCode.toDataURL(checkoutUrl(url), { width: 240 })
        .then((v) => {
          if (active) setQr(v);
        })
        .catch(() => {
          if (active) setMessage("No se pudo mostrar el QR.");
        });
    return () => {
      active = false;
    };
  }, [url]);
  async function refresh() {
    setBusy(true);
    try {
      await checkoutAction("PATCH", { id });
      const { data, error } = await supabase
        .from("pos_payment_requests")
        .select(fields)
        .eq("id", id)
        .single();
      if (error) throw error;
      setRow(data);
      if(data.paid_at&&!data.sale_id&&data.status!=="refunded"){
        const detail=await supabase.rpc("get_checkout_fulfillment",{p_request:id});
        setFulfillment(detail.error?null:detail.data);
      }else setFulfillment(null);
      setMessage(data.sale_id?"Venta registrada. Verifica la mercancía antes de entregarla.":data.status==="refunded"?"Reembolso confirmado por Mercado Pago. No se registró una venta.":"Estado actualizado. No realices otro cobro.");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "No se pudo actualizar.");
    } finally {
      setBusy(false);
    }
  }
  async function holdRefund(){
    if(!window.confirm("¿Bloquear el registro de esta venta? Después realiza el reembolso total en Mercado Pago. Esta acción no devuelve dinero y no se puede deshacer desde el POS."))return;
    setBusy(true);
    try{
      const {error}=await supabase.rpc("hold_checkout_for_refund",{p_request:id});
      if(error)throw new Error(error.message);
      const {data,error:readError}=await supabase.rpc("get_checkout_fulfillment",{p_request:id});
      if(readError)throw new Error("Bloqueo solicitado. Consulta el estado antes de operar.");
      setFulfillment(data);
      setMessage("Registro bloqueado. Ahora gestiona el reembolso total en Mercado Pago y verifica su confirmación aquí.");
    }catch(e){setMessage(e instanceof Error?e.message:"No se pudo bloquear el registro.");}
    finally{setBusy(false);}
  }
  const shareable =
    url &&
    row &&
    ["pending", "processing", "rejected"].includes(row.status) &&
    Date.parse(row.expires_at) > observed;
  return (
    <section className="space-y-3 rounded-xl border border-slate-200 p-4">
      <h3 className="font-bold">
        {url ? "Enlace de pago generado" : "Solicitud de pago"}
      </h3>
      <p className="break-all text-sm">Referencia {id}</p>
      {row && (
        <p role="status">
          {states[row.status]} ·{" "}
          {Number(row.amount).toLocaleString("es-MX", {
            style: "currency",
            currency: "MXN",
          })}
        </p>
      )}
      {row?.paid_at && !row.sale_id && row.status !== "refunded" && (
        <div role="region" aria-label="Cobro pendiente de resolución" className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm">
          <p className="font-semibold">Pago recibido · No entregar ni cobrar de nuevo</p>
          {(row.refund_requested_at||fulfillment?.refund_requested_at) ? (
            <p>Registro de venta bloqueado. Realiza el reembolso total del pago original en tu cuenta de Mercado Pago. Después pulsa Verificar reembolso. El bloqueo no devuelve dinero por sí mismo.</p>
          ) : (
            <>
              <p>{row.status==="disputed"?"Disputa abierta: verifica el caso en Mercado Pago antes de entregar mercancía.":"Repón la mercancía faltante mediante Compras o Inventario. Después verifica el pago y reintenta el registro de la venta original."}</p>
              {fulfillment?.items.map((item,i)=><div key={i} className="rounded border border-amber-200 bg-white p-2">
                <strong>{item.name}</strong> · Requerido: {item.required} {item.unit} · Disponible: {item.available}
                {item.shortage>0&&<span className="block font-semibold text-red-700">Faltan {item.shortage} {item.unit}</span>}
              </div>)}
              {fulfillment&&!fulfillment.cash_open&&<p>Abre una caja en esta sucursal para poder registrar la venta.</p>}
              {fulfillment?.issue==="registration"&&<p>Existe otro impedimento de registro. Revisa la sucursal y el catálogo; no generes otro pago.</p>}
              {!fulfillment&&<p>Consulta nuevamente para conocer existencias y acciones disponibles.</p>}
              {fulfillment?.can_request_refund&&<button disabled={busy} onClick={holdRefund} className="rounded-lg border border-amber-600 px-3 py-2 font-semibold">Bloquear venta para reembolsar</button>}
            </>
          )}
        </div>
      )}
      {row?.refund_confirmed_at&&!row.sale_id&&<p className="rounded-lg bg-slate-100 p-3 text-sm">Reembolso total confirmado. Cobro resuelto sin registrar venta ni modificar inventario.</p>}
      {shareable && (
        <>
          <div className="flex justify-center">
            {qr && (
              <Image
                unoptimized
                src={qr}
                alt="Código QR para abrir el pago en Mercado Pago"
                width={200}
                height={200}
              />
            )}
          </div>
          <div className="flex flex-wrap gap-4 text-sm font-semibold text-emerald-700">
            <a
              href={checkoutWhatsApp(
                row.phone ?? "",
                business,
                row.concept || concept,
                row.amount,
                id,
                url,
              )}
              target="_blank"
              rel="noreferrer"
            >
              Enviar por WhatsApp
            </a>
            <button
              onClick={() =>
                void navigator.clipboard
                  .writeText(url)
                  .then(() => setMessage("Enlace copiado."))
                  .catch(() =>
                    setMessage("Usa Abrir enlace para copiar la dirección."),
                  )
              }
            >
              Copiar enlace
            </button>
            <a href={checkoutUrl(url)} target="_blank" rel="noreferrer">
              Abrir enlace de pago
            </a>
          </div>
        </>
      )}
      <button
        disabled={busy}
        onClick={refresh}
        className="rounded-lg border px-3 py-2"
      >
        {busy ? "Consultando…" : (row?.refund_requested_at||fulfillment?.refund_requested_at) ? "Verificar reembolso" : row?.paid_at&&!row.sale_id&&row.status==="paid_unrecorded" ? "Verificar pago y reintentar registro" : "Consultar estado"}
      </button>
      {shareable && ["pending", "rejected"].includes(row.status) && (
        <button
          className="ml-3 underline"
          disabled={busy}
          onClick={async () => {
            if (
              !window.confirm(
                "¿Solicitar a Mercado Pago el vencimiento de este enlace?",
              )
            )
              return;
            setBusy(true);
            try {
              await checkoutAction("DELETE", { id });
              setMessage("Mercado Pago confirmó el vencimiento.");
              setRow({ ...row, status: "expired" });
            } catch (e) {
              setMessage(
                e instanceof Error
                  ? e.message
                  : "No se confirmó el vencimiento.",
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          Vencer enlace
        </button>
      )}
      {row?.sale_id && (
        <Link
          className="ml-3 underline"
          href={
            "/historial?venta=" + row.sale_id + "&sucursal=" + row.branch_id
          }
        >
          Ver venta y ticket
        </Link>
      )}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </section>
  );
}
