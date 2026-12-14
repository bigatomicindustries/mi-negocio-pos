"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
type Status = {
  connected: boolean;
  enabled: boolean;
  account?: string;
  connected_at?: string;
};
export default function CheckoutSettings({ admin }: { admin: boolean }) {
  const [state, setState] = useState<Status | null>(null),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void Promise.resolve(
      supabase.rpc("checkout_link_connection", { p_action: "status" }),
    ).then(({ data, error }) => {
      if (active) {
        if (error) setMessage("No se pudo consultar la vinculación.");
        else setState(data);
      }
    });
    return () => {
      active = false;
    };
  }, []);
  async function change(action: string) {
    if (
      action === "disconnect" &&
      !window.confirm("¿Desvincular esta cuenta de Mercado Pago del POS?")
    )
      return;
    setBusy(true);
    setMessage("");
    try {
      const { data, error } = await supabase.rpc("checkout_link_connection", {
        p_action: action,
      });
      if (error) setMessage(error.message);
      else setState(data);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="mb-5 space-y-2 rounded-xl border p-4">
      <h2 className="font-bold">Mercado Pago · Enlaces de pago</h2>
      <p>Los ingresos llegan directamente a la cuenta de tu negocio.</p>
      <p>
        {state?.connected
          ? state.enabled
            ? "Cuenta vinculada para enlaces"
            : "Enlaces en pausa"
          : state
            ? "Cuenta sin vincular"
            : "Consultando vinculación…"}
      </p>
      {state?.account && (
        <p className="text-sm">
          Cuenta {state.account} ·{" "}
          {state.connected_at &&
            new Date(state.connected_at).toLocaleDateString("es-MX")}
        </p>
      )}
      {admin && (
        <div className="flex flex-wrap gap-4 text-sm font-semibold text-emerald-700">
          <Link href="/integraciones">
            {state?.connected ? "Volver a autorizar" : "Vincular Mercado Pago"}
          </Link>
          {state?.connected && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => void change(state.enabled ? "pause" : "resume")}
              >
                {state.enabled ? "Pausar enlaces" : "Habilitar enlaces"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void change("disconnect")}
              >
                Desvincular cuenta
              </button>
            </>
          )}
        </div>
      )}
      {message && <p role="alert">{message}</p>}
    </section>
  );
}
