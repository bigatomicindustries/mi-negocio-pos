import { supabase } from "@/lib/supabase";

// Keep only an opaque key and a digest on the device. If the response is lost,
// resubmitting the same intent after a reload recovers the original receipt.
export async function post(owner: string, payload: Record<string, unknown>) {
  const bytes = new TextEncoder().encode(JSON.stringify([owner, payload]));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const slot = "budget:pending:" + Array.from(digest, n => n.toString(16).padStart(2, "0")).join("");
  const request_id = localStorage.getItem(slot) || crypto.randomUUID();
  localStorage.setItem(slot, request_id);
  const fn = payload.action === "card" || payload.action === "goal" ? "personal_budget_open" : "personal_budget_post";
  const { data, error } = await supabase.rpc(fn, { request_id, payload: { ...payload, owner } });
  if (error || !data) {
    if (error?.code === "P0001" && ["Saldo insuficiente","Ahorro insuficiente","Aún no se puede confirmar",
      "Registro no disponible o modificado","Cuenta archivada","Plan MSI inválido","Fecha inválida","Configura corte y pago de la tarjeta","El plan MSI no admite edición directa"].includes(error.message)) {
      throw new BudgetError(error.message + ".");
    }
    throw new Error("No se pudo verificar el recibo.");
  }
  if (localStorage.getItem(slot) === request_id) localStorage.removeItem(slot);
  return data as string;
}

export class BudgetError extends Error {}
