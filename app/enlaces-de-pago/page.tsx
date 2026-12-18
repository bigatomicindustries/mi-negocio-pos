"use client";
import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import CheckoutCard, { fields, states, type CheckoutRow } from "./CheckoutCard";

export default function CheckoutHistory() {
  const { negocio, sucursalActiva } = useAuth();
  const [rows, setRows] = useState<CheckoutRow[]>([]),
    [state, setState] = useState(""),
    [date, setDate] = useState(""),
    [search, setSearch] = useState(""),
    [page, setPage] = useState(0),
    [selected, setSelected] = useState(""),
    [error, setError] = useState(""),
    [unresolved,setUnresolved]=useState<number|null>(null);
  const branch = sucursalActiva?.id;
  useEffect(() => {
    let active = true;
    async function load() {
      if (!branch) return;
      let q = supabase
        .from("pos_payment_requests")
        .select(fields)
        .eq("branch_id", branch);
      if(state==="unresolved") q=q.is("sale_id",null).not("paid_at","is",null).in("status",["paid_unrecorded","review","disputed"]);
      else if (state) q = q.eq("status", state);
      if (date) {
        const start = new Date(date + "T00:00:00"),
          end = new Date(start);
        end.setDate(end.getDate() + 1);
        q = q
          .gte("created_at", start.toISOString())
          .lt("created_at", end.toISOString());
      }
      if (search.trim())
        q = /^[a-f0-9-]{36}$/i.test(search)
          ? q.eq("id", search)
          : q.ilike("customer", "%" + search.trim() + "%");
      const [result,pending] = await Promise.all([
        q.order("created_at", { ascending: false }).range(page * 30, page * 30 + 29),
        supabase.from("pos_payment_requests").select("id",{count:"exact",head:true}).eq("branch_id",branch).is("sale_id",null).not("paid_at","is",null).in("status",["paid_unrecorded","review","disputed"])
      ]);
      if (active) {
        setUnresolved(pending.error?null:pending.count??0);
        setError(result.error ? "No se pudieron cargar las solicitudes." : "");
        setRows(result.data ?? []);
      }
    }
    void load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 20000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [branch, state, date, search, page]);
  return (
    <main className="mx-auto max-w-4xl space-y-4 p-4">
      <h1 className="text-2xl font-bold">Enlaces de pago</h1>
      <p>Sucursal {sucursalActiva?.name}</p>
      {unresolved!==null&&unresolved>0&&<button className="w-full rounded-xl border border-amber-300 bg-amber-50 p-3 text-left font-semibold" onClick={()=>{setState("unresolved");setPage(0);setDate("");setSearch("");}}>Atención: {unresolved} cobro(s) sin venta registrada · Ver pendientes de resolución</button>}
      <div className="flex flex-wrap gap-3">
        <input
          aria-label="Cliente o referencia"
          placeholder="Cliente o referencia completa"
          className="rounded-lg border p-2"
          value={search}
          onChange={(e) => {
            setPage(0);
            setSearch(e.target.value);
          }}
        />
        <input
          aria-label="Fecha de creación"
          type="date"
          value={date}
          onChange={(e) => {
            setPage(0);
            setDate(e.target.value);
          }}
        />
        <select
          aria-label="Estado"
          value={state}
          onChange={(e) => {
            setPage(0);
            setState(e.target.value);
          }}
        >
          <option value="">Todos los estados</option>
          <option value="unresolved">Cobros pendientes de resolución</option>
          {Object.entries(states).map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {error && <p role="alert">{error}</p>}
      {rows.map((r) => (
        <section key={r.id} className="rounded-xl border bg-white p-3">
          <button
            className="w-full break-words text-left"
            onClick={() => setSelected(selected === r.id ? "" : r.id)}
          >
            <strong>
              {r.customer || "Venta de mostrador"} ·{" "}
              {Number(r.amount).toLocaleString("es-MX", {
                style: "currency",
                currency: "MXN",
              })}
            </strong>
            <p>{r.concept}</p>
            <p>
              {r.refund_requested_at&&!r.refund_confirmed_at?"Reembolso por confirmar":states[r.status]} ·{" "}
              {new Date(r.created_at).toLocaleString("es-MX")}
            </p>
            <p className="break-all text-sm">{r.id}</p>
          </button>
          {selected === r.id && (
            <p className="break-all text-sm">
              Vendedor {r.seller_id}
              {r.paid_at &&
                " · Pago recibido " +
                  new Date(r.paid_at).toLocaleString("es-MX")}
            </p>
          )}
          {selected === r.id && (
            <CheckoutCard
              id={r.id}
              business={negocio?.name ?? ""}
              concept="Compra en punto de venta"
            />
          )}
        </section>
      ))}
      {!rows.length && !error && <p>Sin solicitudes para estos filtros.</p>}
      <div className="flex gap-4">
        <button disabled={!page} onClick={() => setPage(page - 1)}>
          Anterior
        </button>
        <button disabled={rows.length < 30} onClick={() => setPage(page + 1)}>
          Siguiente
        </button>
      </div>
    </main>
  );
}
