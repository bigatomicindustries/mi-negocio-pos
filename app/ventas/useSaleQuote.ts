"use client";

import { useState, useEffect } from "react";
import { supabase } from "@/lib/supabase";
import type { CartItem, PromoQuote } from "./types";
import type { useAuth } from "@/context/AuthContext";
import { saleQuoteKey, scheduleSaleQuote, type SaleQuoteRequest } from "./sale-quote-request";

type QuoteState = { key: string | null; generation: number; data: PromoQuote | null; error: string };

export function useSaleQuote(cart: CartItem[], puedeAdministrar: boolean, sucursalActiva: ReturnType<typeof useAuth>["sucursalActiva"], invalidQuantity=false) {
  const [manualKind, setManualKind] = useState<"percent" | "fixed">("percent");
  const [manualValue, setManualValue] = useState("");
  const [quoteRetry, setQuoteRetry] = useState(0);
  const manualNumber = puedeAdministrar ? Number(manualValue) : 0;
  const manualInvalid = puedeAdministrar && manualValue !== "" &&
    (!Number.isFinite(manualNumber) || manualNumber < 0 || manualNumber > 99999999 || (manualKind === "percent" && manualNumber > 100));
  const appliedManualKind = manualNumber > 0 && !manualInvalid ? manualKind : null;
  const appliedManualValue = appliedManualKind ? manualNumber : null;
  // The key contains only the actual RPC arguments and explicit retry epoch.
  // Stock/name/object identity changes do not invalidate an identical quote.
  const quoteKey = saleQuoteKey(sucursalActiva?.id, cart, appliedManualKind, appliedManualValue, manualInvalid || invalidQuantity, quoteRetry);
  const [result, setResult] = useState<QuoteState>(() => ({ key: quoteKey, generation: 0, data: null, error: "" }));

  // Reset during render, not after the effect: A -> B -> A must not expose
  // an earlier result for A even for one render. No historical quote cache.
  if (result.key !== quoteKey) {
    setResult({ key: quoteKey, generation: result.generation + 1, data: null, error: "" });
  }
  const generation = result.generation;
  const quote = quoteKey !== null && result.key === quoteKey ? result.data : null;
  const quoteError = quoteKey !== null && result.key === quoteKey ? result.error : "";
  const quoteReady = quoteKey !== null && quote !== null;

  useEffect(() => {
    if (quoteKey === null) return;
    const [args] = JSON.parse(quoteKey) as [SaleQuoteRequest, number];
    const publish = (data: PromoQuote | null, error: string) =>
      setResult(current => current.key === quoteKey && current.generation === generation
        ? { ...current, data, error } : current);

    return scheduleSaleQuote(async signal => {
      const request = supabase.rpc("quote_pos_sale", args);
      const { data, error } = await (signal && typeof request.abortSignal === "function"
        ? request.abortSignal(signal) : request);
      if (error) throw error;
      const q = data as PromoQuote;
      if (!q || !Number.isFinite(Number(q.total)) || !Array.isArray(q.lines) || !Array.isArray(q.promotions)) {
        throw new Error("Respuesta de precios inválida");
      }
      return q;
    }, q => publish(q, ""), e => publish(null,
      typeof e === "object" && e && "message" in e ? String(e.message) : "No se pudo verificar el precio"));
  }, [quoteKey, generation]);

  return { manualKind, setManualKind, manualValue, setManualValue, quoteRetry, setQuoteRetry, quote, quoteError, quoteReady, manualInvalid, appliedManualKind, appliedManualValue };
}
