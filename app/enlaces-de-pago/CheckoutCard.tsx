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
  "id,branch_id,seller_id,customer,phone,concept,amount,status,checkout_url,created_at,paid_at,expires_at,sale_id";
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
  const [controls, setControls] = useState<{label:string;url:string|null}[]>([]);
  const isDev = process.env.NEXT_PUBLIC_SUPABASE_URL === "https://pablbrladwjuczhazsms.supabase.co";
  const [row, setRow] = useState<CheckoutRow | null>(null),
    [qr, setQr] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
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
        else setRow(data);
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
      setMessage("Estado actualizado.");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "No se pudo actualizar.");
    } finally {
      setBusy(false);
    }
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
        {busy ? "Consultando…" : "Consultar estado"}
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
      {isDev && row && (
        <div className="space-y-2 rounded-lg border p-3 text-sm">
          <p>Diagnóstico DEV: cuatro preferencias de $20 para aislar los campos. No registran ventas. No completes ningún pago.</p>
          <button type="button" className="rounded-lg border px-3 py-2"
            disabled={busy || controls.length>0}
            onClick={async () => {
              setBusy(true);
              try {
                const result = await checkoutAction("PATCH",{id,oauthControl:true});
                setControls(result.variants.map((v:{label:string;url:unknown})=>({label:v.label,url:v.url?checkoutUrl(v.url):null})));
                setMessage("Abre las pruebas A, B, C y D con el comprador de prueba. No pagues.");
              } catch(e) {
                setMessage(e instanceof Error ? e.message : "No se pudo generar la prueba.");
              } finally {setBusy(false);}
            }}>Generar cuatro pruebas de campos</button>
          {controls.map(v=>v.url?<a key={v.label} className="block underline" href={v.url} target="_blank" rel="noreferrer">{v.label}</a>:<p key={v.label}>{v.label}: no se creó la preferencia</p>)}
        </div>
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
