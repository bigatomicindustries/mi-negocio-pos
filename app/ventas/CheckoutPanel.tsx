"use client";
import { supabase } from "@/lib/supabase";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { checkoutPhone } from "@/lib/checkoutShare";
import { checkoutAction } from "../enlaces-de-pago/CheckoutCard";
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
  onBusyChange?: (busy: boolean) => void;
};
export default function CheckoutPanel(p: Props) {
  const [customer, setCustomer] = useState(""),
    [phone, setPhone] = useState(""),
    [country, setCountry] = useState("52"),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const operation = useRef(""),
    sending = useRef(false);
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
  async function create() {
    if (!enabled || sending.current) return;
    sending.current = true;
    setBusy(true);
    p.onBusyChange?.(true);
    setError("");
    try {
      operation.current ||= crypto.randomUUID();
      const result = await checkoutAction("POST", {
        operation: operation.current,
        branch: p.branch,
        items: p.items,
        kind: p.kind,
        value: p.value,
        total: p.total,
        customer,
        phone: checkoutPhone(phone, country),
      });
      p.onCreated(result.id);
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
          disabled={busy || !!operation.current}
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
            disabled={busy || !!operation.current}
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
            disabled={busy || !!operation.current}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </label>
      </div>
      <button
        disabled={busy || !enabled || !p.ready}
        onClick={create}
        className="w-full rounded-xl bg-green-700 p-3 font-semibold text-white disabled:opacity-40"
      >
        {busy ? "Generando…" : "Generar enlace de pago"}
      </button>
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
