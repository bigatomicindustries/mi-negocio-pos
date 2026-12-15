"use client";

import CheckoutSettings from "./CheckoutSettings";
import ManualPaymentPolicySettings from "./ManualPaymentPolicySettings";
import SettingsBackLink from "@/app/configuracion/SettingsBackLink";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";

type ConfiguracionPagos = {
  business_id: string;
  bank_name: string | null;
  account_holder: string | null;
  clabe: string | null;
  account_number: string | null;
  transfer_enabled: boolean;
};

export default function PaymentSettings({ modal = false, onClose }: { modal?: boolean; onClose?: (message?: string) => void }) {
  const {
    negocio, perfil,
    puedeAdministrar,
    cargando: cargandoAuth,
  } = useAuth();

  const [banco, setBanco] = useState("");
  const [titular, setTitular] = useState("");
  const [clabe, setClabe] = useState("");
  const [numeroCuenta, setNumeroCuenta] = useState("");
  const [transferenciasActivas, setTransferenciasActivas] =
    useState(false);

  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [mensaje, setMensaje] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [loadedBusiness, setLoadedBusiness] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const current = JSON.stringify([banco, titular, clabe, numeroCuenta, transferenciasActivas]);
  const dirty = saved !== null && current !== saved;
  const ready = !cargandoAuth && !cargando && !loadFailed && puedeAdministrar && !!negocio?.id && loadedBusiness === negocio.id;

  useEffect(() => {
    const element = dialog.current;
    if (modal && element && !element.open) element.showModal();
    return () => { if (element?.open) element.close(); };
  }, [modal]);

  function close(explicit = false) {
    if (guardando) return;
    if (dirty && (!explicit || !window.confirm("Tienes cambios sin guardar. ¿Deseas descartarlos?"))) return;
    onClose?.(mensaje || undefined);
  }

  useEffect(() => {
    let active = true;
    if (cargandoAuth) return;
    setLoadedBusiness(null);
    setSaved(null);
    setMensaje("");
    setLoadFailed(false);
    if (!negocio?.id || !puedeAdministrar) {
      setCargando(false);
      return;
    }
    const businessId = negocio.id;
    setCargando(true);
    setError("");
    async function cargarConfiguracion() {
      try {
        const { data, error } = await supabase.from("business_payment_settings")
          .select("business_id,bank_name,account_holder,clabe,account_number,transfer_enabled")
          .eq("business_id", businessId).maybeSingle();
        if (!active) return;
        if (error) throw error;
        const config = data as ConfiguracionPagos | null;
        const bank = config?.bank_name ?? "";
        const holder = config?.account_holder ?? "";
        const key = config?.clabe ?? "";
        const account = config?.account_number ?? "";
        const enabled = config?.transfer_enabled ?? false;
        setBanco(bank); setTitular(holder); setClabe(key);
        setNumeroCuenta(account); setTransferenciasActivas(enabled);
        setSaved(JSON.stringify([bank, holder, key, account, enabled]));
        setLoadedBusiness(businessId);
      } catch (error: any) {
        if (active) { setLoadFailed(true); setError(error?.message || "No se pudo cargar la configuración."); }
      } finally { if (active) setCargando(false); }
    }
    void cargarConfiguracion();
    return () => { active = false; };
  }, [cargandoAuth, negocio?.id, puedeAdministrar, retry]);

  async function guardarConfiguracion() {
    if (!ready || !negocio?.id || guardando) return;

    setError("");
    setMensaje("");

    const bancoLimpio = banco.trim();
    const titularLimpio = titular.trim();
    const clabeLimpia = clabe.replace(/\D/g, "");
    const cuentaLimpia = numeroCuenta
      .replace(/\D/g, "")
      .trim();

    if (!bancoLimpio) {
      setError("Escribe el nombre del banco.");
      return;
    }

    if (!titularLimpio) {
      setError("Escribe el titular de la cuenta.");
      return;
    }

    if (clabeLimpia.length !== 18) {
      setError(
        "La CLABE debe contener exactamente 18 dígitos."
      );
      return;
    }

    try {
      setGuardando(true);

      const { error } = await supabase
        .from("business_payment_settings")
        .upsert(
          {
            business_id: negocio.id,
            bank_name: bancoLimpio,
            account_holder: titularLimpio,
            clabe: clabeLimpia,
            account_number:
              cuentaLimpia || null,
            transfer_enabled:
              transferenciasActivas,
          },
          {
            onConflict: "business_id",
          }
        );

      if (error) {
        throw error;
      }

      setBanco(bancoLimpio);
      setTitular(titularLimpio);
      setClabe(clabeLimpia);
      setNumeroCuenta(cuentaLimpia);
      setSaved(JSON.stringify([bancoLimpio, titularLimpio, clabeLimpia, cuentaLimpia, transferenciasActivas]));

      setMensaje(
        "La configuración de transferencias se guardó correctamente."
      );
    } catch (error: any) {
      console.error(
        "Error guardando configuración de pagos:",
        error
      );

      setError(
        error?.message ||
          "No se pudo guardar la configuración."
      );
    } finally {
      setGuardando(false);
    }
  }

  const saveButton = <button type="button" onClick={guardarConfiguracion} disabled={!ready || guardando || !dirty}
    className="rounded-xl bg-emerald-700 px-5 py-3 font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50">{guardando ? "Guardando..." : modal ? "Guardar" : "Guardar cambios"}</button>;

  const body = <>
    {error && <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>}
    {mensaje && !dirty && <p role="status" className="mb-4 rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-700">{mensaje}</p>}
    {cargandoAuth || cargando ? <p className="text-slate-500">Cargando configuración...</p> :
      !puedeAdministrar ? <p className="text-slate-700">No tienes permiso para administrar esta configuración. <Link href="/" className="text-emerald-700 underline">Volver al inicio</Link></p> :
      !negocio?.id ? <p className="text-slate-500">No hay un negocio activo.</p> :
      loadFailed ? <button type="button" className="rounded-xl border border-slate-200 px-4 py-2 font-semibold" onClick={() => setRetry(value => value + 1)}>Reintentar</button> :
      ready ? <fieldset disabled={guardando} className="min-w-0 border-0 p-0">
          <CheckoutSettings key={negocio.id} admin={perfil?.role==="admin"}/>
          {perfil?.role==="admin"&&<ManualPaymentPolicySettings key={negocio.id}/> }
          <div className="border-b border-slate-100 pb-5">
            <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-xl font-bold text-slate-900">
                  Transferencias bancarias
                </h2>

                <p className="mt-1 text-sm text-slate-500">
                  Permite recibir pagos mediante transferencia.
                </p>
              </div>

              <label className="flex cursor-pointer items-center gap-3">
                <input
                  type="checkbox"
                  checked={transferenciasActivas}
                  onChange={(e) =>
                    setTransferenciasActivas(
                      e.target.checked
                    )
                  }
                  className="h-5 w-5 rounded border-slate-300 accent-emerald-700"
                />

                <span className="text-sm font-semibold text-slate-700">
                  Aceptar transferencias
                </span>
              </label>
            </div>
          </div>

          <div className="space-y-5 pt-5">
            <div>
              <label htmlFor="payment-bank" className="text-sm font-semibold text-slate-700">
                Banco
              </label>

              <input
                type="text"
                id="payment-bank"
                value={banco}
                onChange={(e) =>
                  setBanco(e.target.value)
                }
                placeholder="Ej. BBVA"
                className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-900 outline-none transition focus:border-green-500 focus:ring-2 focus:ring-green-100"
              />
            </div>

            <div>
              <label htmlFor="payment-holder" className="text-sm font-semibold text-slate-700">
                Titular de la cuenta
              </label>

              <input
                type="text"
                id="payment-holder"
                value={titular}
                onChange={(e) =>
                  setTitular(e.target.value)
                }
                placeholder="Nombre del titular"
                className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-900 outline-none transition focus:border-green-500 focus:ring-2 focus:ring-green-100"
              />
            </div>

            <div>
              <label htmlFor="payment-clabe" className="text-sm font-semibold text-slate-700">
                CLABE
              </label>

              <input
                type="text"
                inputMode="numeric"
                id="payment-clabe"
                value={clabe}
                onChange={(e) =>
                  setClabe(
                    e.target.value
                      .replace(/\D/g, "")
                      .slice(0, 18)
                  )
                }
                placeholder="18 dígitos"
                maxLength={18}
                className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 font-mono text-slate-900 outline-none transition focus:border-green-500 focus:ring-2 focus:ring-green-100"
              />

              <div className="mt-2 flex justify-between gap-4">
                <p className="text-xs text-slate-500">
                  CLABE interbancaria de 18 dígitos.
                </p>

                <p
                  className={`text-xs font-semibold ${
                    clabe.length === 18
                      ? "text-green-600"
                      : "text-slate-400"
                  }`}
                >
                  {clabe.length}/18
                </p>
              </div>
            </div>

            <div>
              <label htmlFor="payment-account" className="text-sm font-semibold text-slate-700">
                Número de cuenta
                <span className="ml-2 font-normal text-slate-400">
                  Opcional
                </span>
              </label>

              <input
                type="text"
                inputMode="numeric"
                id="payment-account"
                value={numeroCuenta}
                onChange={(e) =>
                  setNumeroCuenta(
                    e.target.value.replace(/\D/g, "")
                  )
                }
                placeholder="Número de cuenta"
                className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 font-mono text-slate-900 outline-none transition focus:border-green-500 focus:ring-2 focus:ring-green-100"
              />
            </div>

            <div className="rounded-2xl bg-slate-50 p-5">
              <p className="text-sm font-semibold text-slate-800">
                Vista previa para el cliente
              </p>

              <div className="mt-4 space-y-2 text-sm">
                <p className="text-slate-600">
                  Banco:{" "}
                  <span className="font-semibold text-slate-900">
                    {banco || "—"}
                  </span>
                </p>

                <p className="text-slate-600">
                  Titular:{" "}
                  <span className="font-semibold text-slate-900">
                    {titular || "—"}
                  </span>
                </p>

                <p className="text-slate-600">
                  CLABE:{" "}
                  <span className="font-mono font-semibold text-slate-900">
                    {clabe || "—"}
                  </span>
                </p>

                {numeroCuenta && (
                  <p className="text-slate-600">
                    Cuenta:{" "}
                    <span className="font-mono font-semibold text-slate-900">
                      {numeroCuenta}
                    </span>
                  </p>
                )}
              </div>
            </div>
          </div>


      <p className="mt-4 text-xs text-slate-500">Estos datos se utilizarán al preparar el mensaje de WhatsApp para el cliente.</p>
    </fieldset> : <p className="text-slate-500">Cargando configuración...</p>}
  </>;

  if (modal) return <dialog ref={dialog} aria-labelledby="payment-settings-title"
    className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-3xl overflow-hidden rounded-3xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-(--pos-overlay-color)/55"
    onCancel={event => {event.preventDefault();close(true);}}
    onClick={event => {if(event.target === event.currentTarget) {const r=event.currentTarget.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom) close();}}}>
    <div className="flex max-h-[90dvh] flex-col">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:px-7">
        <h2 id="payment-settings-title" className="text-xl font-bold sm:text-2xl">Pagos y transferencias</h2>
        <div className="flex items-center gap-2">
          <button type="button" disabled={guardando} onClick={() => close(true)} className="rounded-xl border border-slate-200 px-4 py-3 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Cerrar</button>
          {saveButton}
        </div>
      </header>
      <div className="min-h-0 overflow-y-auto overscroll-contain p-5 sm:p-7">{body}</div>
    </div>
  </dialog>;

  return <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6 sm:py-12">
    <div className="mx-auto max-w-4xl">
      <SettingsBackLink />
      <h1 className="text-3xl font-bold text-slate-900">Pagos y transferencias</h1>
      <p className="mt-2 text-slate-500">Configura los datos bancarios que se utilizarán cuando un cliente elija pagar mediante transferencia.</p>
      <div className="mt-8 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">{body}<div className="mt-6 flex justify-end">{saveButton}</div></div>
    </div>
  </main>;
}
