"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { createClient } from "@supabase/supabase-js";

async function abrirEnlace() {
  const params = new URLSearchParams(window.location.hash.slice(1));
  window.history.replaceState(null, "", window.location.pathname);
  const hash = params.get("token_hash");
  const access = params.get("access_token");
  const refresh = params.get("refresh_token");
  if (!hash && !(params.get("type") === "recovery" && access && refresh)) return null;

  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { storageKey: "pos-recovery", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const result = hash
    ? await client.auth.verifyOtp({ type: "recovery", token_hash: hash })
    : await client.auth.setSession({ access_token: access!, refresh_token: refresh! });
  return result.error || !result.data.session ? null : client;
}

const campo = "mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-slate-900";

export default function RestablecerContrasena() {
  const enlace = useRef<ReturnType<typeof abrirEnlace> | null>(null);
  const [estado, setEstado] = useState<"validando" | "invalido" | "listo" | "guardado">("validando");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let activo = true;
    enlace.current ??= abrirEnlace().catch(() => null);
    enlace.current.then(client => {
      if (activo) setEstado(client ? "listo" : "invalido");
    });
    return () => { activo = false; };
  }, []);

  async function guardar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (guardando || estado !== "listo") return;
    const datos = new FormData(event.currentTarget);
    const password = String(datos.get("password"));
    if (password !== datos.get("confirmacion")) {
      setError("Las contraseñas no coinciden.");
      return;
    }
    setGuardando(true);
    setError("");
    try {
      const client = await enlace.current;
      if (!client) { setEstado("invalido"); return; }
      const { error } = await client.auth.updateUser({ password });
      if (error) {
        if (error.status === 401 || error.status === 403) setEstado("invalido");
        else setError(error.code === "same_password" ? "Elige una contraseña diferente a la anterior." :
          error.code === "weak_password" ? "Elige una contraseña más segura." : "No se pudo guardar la contraseña. Intenta nuevamente.");
        return;
      }
      setEstado("guardado");
      enlace.current = null;
      await client.auth.signOut({ scope: "local" });
    } catch {
      setError("No se pudo completar la solicitud. Revisa tu conexión.");
    } finally {
      setGuardando(false);
    }
  }

  return <main className="flex min-h-screen items-center justify-center bg-slate-50 px-6">
    <section className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
      <h1 className="text-2xl font-bold text-slate-900">Restablecer contraseña</h1>
      {estado === "validando" && <p role="status" className="mt-4">Verificando enlace…</p>}
      {estado === "invalido" && <p role="alert" className="mt-4">Este enlace no es válido o ya venció. Solicita otro desde el inicio de sesión.</p>}
      {estado === "guardado" && <p role="status" className="mt-4">Tu contraseña se actualizó. Ya puedes iniciar sesión con ella.</p>}
      {estado === "listo" && <form onSubmit={guardar} className="mt-5 space-y-4">
        <label className="block">Nueva contraseña
          <input name="password" type="password" autoComplete="new-password" minLength={8} required className={campo} aria-describedby="password-help" />
        </label>
        <p id="password-help" className="text-sm text-slate-500">Usa al menos 8 caracteres.</p>
        <label className="block">Confirmar nueva contraseña
          <input name="confirmacion" type="password" autoComplete="new-password" required className={campo} />
        </label>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <button disabled={guardando} className="w-full rounded-xl bg-green-600 px-4 py-3 font-semibold text-white">{guardando ? "Guardando…" : "Guardar contraseña"}</button>
      </form>}
      <a href="/login" className="mt-5 inline-block font-semibold text-green-700 hover:underline">Volver a iniciar sesión</a>
    </section>
  </main>;
}
