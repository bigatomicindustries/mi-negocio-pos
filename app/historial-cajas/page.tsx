"use client";
import {useDisplayCache,SnapshotNotice} from "../components/DisplayCache";

import {Skeleton as LoadingSkeleton} from "../components/ui";
import { useEffect, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import DetalleVenta from "../components/DetalleVenta";
import { useAuth } from "@/context/AuthContext";
import { nombreRol } from "@/lib/roles";

import type {Venta,ItemVenta} from "../components/sale-detail/types";
import Turnover from "../caja/Turnover";
import {fetchAllPages} from "@/lib/pagination";
import {paymentMethods,paymentLabels} from "@/lib/mixedPayments";

type SesionCaja = {
  tickets:number;
  income:number;
  id: string;
  opened_at: string;
  closed_at: string | null;
  opening_amount: number;
  closing_amount: number | null;
  expected_amount: number | null;
  difference: number | null;
  status: "open" | "closed";

  opened_by: string | null;
  opened_by_name: string | null;
  opened_by_role: "admin" | "manager" | "cashier" | null;

  closed_by: string | null;
  closed_by_name: string | null;
  closed_by_role: "admin" | "manager" | "cashier" | null;
};

type MovimientoCaja = {
  id: string;
  cash_session_id: string;
  movement_type: "income" | "expense";
  amount: number;
  concept: string;
  created_at: string;

  user_id: string | null;
  user_name: string | null;
  user_role: "admin" | "manager" | "cashier" | null;
};

type SucursalHistorial = {
  id: string;
  name: string;
  code: string | null;
  is_main: boolean;
  active: boolean;
};

type History={rows:SesionCaja[];total:number;closed:number;current:SesionCaja|null};
type Details={summary:Record<string,number>;rows:Venta[]};
const currency=new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"});
const money=(amount:number)=>currency.format(amount);
const date=(iso:string)=>new Date(iso).toLocaleString("es-MX",{dateStyle:"medium",timeStyle:"short"});
const user=(name:string|null,role:string|null)=>name?name+" · "+nombreRol(role):"Responsable no registrado";
const methodNames={...paymentLabels,mixed:"Mixto",payment_link:"Enlace de pago"};
const pageSize=20;

function Pages({offset,total,change}:{offset:number;total:number;change:(value:number)=>void}){
  if(total<=pageSize)return null;
  return <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
    <button disabled={!offset} onClick={()=>change(Math.max(0,offset-pageSize))} className="rounded-lg border p-2 disabled:opacity-40">Anterior</button>
    {offset+1}–{Math.min(offset+pageSize,total)} de {total}
    <button disabled={offset+pageSize>=total} onClick={()=>change(offset+pageSize)} className="rounded-lg border p-2 disabled:opacity-40">Siguiente</button>
  </div>;
}

function Amounts({title,rows}:{title:string;rows:[string,number|null][]}){
  return <section className="mt-5 rounded-2xl bg-slate-50 p-5">
    <h3 className="font-bold">{title}</h3>
    <dl className="mt-3 space-y-2">{rows.map(([label,n])=>
      <div key={label} className="flex flex-wrap justify-between gap-x-3">
        <dt>{label}</dt><dd className="font-semibold tabular-nums" data-amount-sign={Math.sign(n??0)}>{n==null?"—":money(n)}</dd>
      </div>)}</dl>
  </section>;
}

function Till({branch,session:h,close}:{branch:string;session:SesionCaja;close:()=>void}){
  const {puedeAdministrar}=useAuth();
  const [details,setDetails]=useState<Details|null>(null);
  const [moves,setMoves]=useState<MovimientoCaja[]>([]);
  const [offset,setOffset]=useState(0);
  const [retry,setRetry]=useState(0);
  const [error,setError]=useState("");
  const [loadingSale,setLoadingSale]=useState(false);
  const [ticket,setTicket]=useState<{venta:Venta;items:ItemVenta[]}|null>(null);
  const dialog=useRef<HTMLDialogElement>(null);
  const backdropPointer=useRef<number|null>(null);
  const backdropReleased=useRef(false);
  function outsideDialog(e:React.PointerEvent<HTMLDialogElement>){
    const r=e.currentTarget.getBoundingClientRect();
    return e.target===e.currentTarget&&(e.clientX<r.left||e.clientX>=r.right||e.clientY<r.top||e.clientY>=r.bottom);
  }
  useEffect(()=>{
    const el=dialog.current;
    if(!ticket)el?.showModal();
    return ()=>el?.close();
  },[ticket]);
  useEffect(()=>{
    let live=true;
    setDetails(null);setError("");
    void Promise.all([
      supabase.rpc("get_pos_till_history",{p_branch_id:branch,p_cash_session_id:h.id,p_offset:offset}),
      fetchAllPages<MovimientoCaja,unknown>((from,to)=>supabase.rpc("get_cash_movements",{p_cash_session_id:h.id})
        .order("created_at",{ascending:false}).order("id").range(from,to)),
    ]).then(([res,m])=>{
      if(!live)return;
      if(res.error||m.error||!res.data?.summary||!Array.isArray(res.data.rows))throw new Error();
      setDetails(res.data);setMoves(m.data??[]);
    }).catch(()=>{if(live)setError("No se pudo consultar esta caja.");});
    return ()=>{live=false;};
  },[branch,h.id,offset,retry]);

  async function inspect(venta:Venta){
    if(loadingSale)return;
    setLoadingSale(true);setError("");
    try{
      const result=await fetchAllPages<ItemVenta,unknown>((from,to)=>supabase.rpc("get_pos_sale_items",{p_sale_id:venta.id}).order("id").range(from,to));
      if(result.error||!result.data?.length)throw new Error();
      setTicket({venta,items:result.data});
    }catch{setError("No se pudo cargar el ticket. Vuelve a seleccionarlo.");}
    finally{setLoadingSale(false);}
  }

  const s=details?.summary;
  if(ticket)return <DetalleVenta {...ticket} onCerrar={()=>{setTicket(null);setRetry(n=>n+1);}}/>;
  return <dialog ref={dialog} aria-label="Detalle de caja" aria-modal="true" onCancel={e=>{e.preventDefault();close();}}
    onPointerDown={e=>{backdropReleased.current=false;backdropPointer.current=e.isPrimary&&e.button===0&&outsideDialog(e)?e.pointerId:null;}}
    onPointerUp={e=>{backdropReleased.current=backdropPointer.current===e.pointerId&&outsideDialog(e);backdropPointer.current=null;}}
    onPointerCancel={()=>{backdropPointer.current=null;backdropReleased.current=false;}}
    onClick={e=>{const dismiss=backdropReleased.current;backdropReleased.current=false;backdropPointer.current=null;if(dismiss&&e.target===e.currentTarget)close();}}
    className="fixed inset-0 m-auto max-h-[90dvh] w-[94vw] max-w-2xl overflow-hidden rounded-2xl bg-white p-0 text-slate-900 backdrop:bg-black/50 [overflow-wrap:anywhere]">
    <div className="flex max-h-[min(90dvh,calc(100dvh_-_env(safe-area-inset-top,0px)_-_env(safe-area-inset-bottom,0px)_-_1.5rem))] min-h-0 flex-col">
    <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-6 sm:py-4">
      <h2 className="text-xl font-bold">Detalle de caja</h2>
      <button className="rounded-lg border px-3 py-2" onClick={close}>Cerrar</button>
    </header>
    <div data-till-detail-scroll="true" className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain [scrollbar-width:thin] [scrollbar-gutter:stable] mx-1 px-3 pb-4 sm:mx-2 sm:px-4 sm:pb-6">
    <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
      <p><strong>Apertura · {date(h.opened_at)}</strong><br/>{user(h.opened_by_name,h.opened_by_role)}</p>
      <p><strong>{h.closed_at?"Cierre · "+date(h.closed_at):"Caja abierta"}</strong><br/>{h.closed_at&&user(h.closed_by_name,h.closed_by_role)}</p>
    </div>
    {error&&!details&&<p role="alert">{error} <button className="underline" onClick={()=>setRetry(n=>n+1)}>Reintentar</button></p>}
    {!error&&!details&&<p role="status">Cargando detalle…</p>}
    {details&&s&&<>
      <Amounts title={s.count+" tickets · antes de devoluciones"} rows={[
        ["Efectivo",s.cash_total],["Tarjeta",s.card_total],["Transferencia",s.transfer_total],
        ["Enlaces de pago",s.payment_link_total],["Total",s.income]]}/>
      <Turnover summary={s} showCosts={puedeAdministrar} money={money}/>
      <Amounts title="Conciliación de efectivo" rows={[
        ["Fondo inicial",h.opening_amount],["Efectivo recibido",s.received],["Cambio entregado",s.change],
        ["Efectivo neto de ventas",s.cash_net],["Entradas",s.entries],["Salidas (incluyen reembolsos)",s.expenses],
        ["Efectivo esperado",h.expected_amount??s.expected],["Efectivo contado",h.closing_amount],["Diferencia",h.difference]]}/>
      <h3 className="mt-6 font-bold">Movimientos de caja</h3>
      {!moves.length&&<p>Sin movimientos.</p>}
      {moves.map(m=><div key={m.id} className="mt-2 border-t py-2 text-sm">
        <strong>{m.movement_type==="income"?"Entrada":"Salida"} · {money(m.amount)}</strong> · {m.concept}
        <p>{date(m.created_at)} · {user(m.user_name,m.user_role)}</p>
      </div>)}
      <h3 className="mt-6 font-bold">Ventas del turno ({s.count})</h3>
      {error&&<p role="alert">{error}</p>}
      {loadingSale&&<p role="status">Cargando ticket…</p>}
      {details.rows.map(t=><button key={t.id} className="mt-2 block w-full rounded-xl border p-3 text-left text-sm hover:bg-slate-50" disabled={loadingSale} onClick={()=>void inspect(t)}>
        <strong>{t.number} · {money(t.total)}</strong> · {methodNames[t.payment_method]}
        {t.payment_method==="mixed"&&paymentMethods.map(m=>t.payment_parts?.[m]?<span key={m}> · {paymentLabels[m]} {money(t.payment_parts[m])}</span>:null)}
        <span className="block">{date(t.created_at)} · {user(t.user_name,t.user_role)}</span>
      </button>)}
      <Pages offset={offset} total={s.count} change={setOffset}/>
    </>}
    </div>
    </div>
  </dialog>;
}

export default function HistorialCajasPage(){
  const {cargando,cargandoSucursales,sucursalActiva,perfil}=useAuth();
  const [branches,setBranches]=useState<SucursalHistorial[]>([]);
  const [branch,setBranch]=useState("");
  const [offset,setOffset]=useState(0);
  const [history,setHistory]=useState<History|null>(null);
  const [loadedKey,setLoadedKey]=useState("");
  const cache=useDisplayCache();
  const [selected,setSelected]=useState<SesionCaja|null>(null);
  const [retry,setRetry]=useState(0);
  const cacheKey="till-history:"+JSON.stringify([branch,offset,retry]);
  const [error,setError]=useState("");
  useEffect(()=>{
    if(cargando||cargandoSucursales)return;
    let live=true;
    setError("");setHistory(null);setSelected(null);
    async function load(){
      const res=await supabase.rpc("get_my_branches_history");
      if(!live)return;
      if(res.error)throw res.error;
      const list:SucursalHistorial[]=res.data??[];
      setBranches(list);
      const id=list.find(b=>b.id===branch)?.id??list.find(b=>b.id===sucursalActiva?.id)?.id??list.find(b=>b.is_main)?.id??list[0]?.id;
      if(!id){setError("No hay sucursales disponibles.");return;}
      if(id!==branch){setBranch(id);setOffset(0);return;}
      const {data,error}=await supabase.rpc("get_pos_till_history",{p_branch_id:id,p_offset:offset});
      if(!live)return;
      if(error||!Array.isArray(data?.rows))throw new Error();
      cache.set(cacheKey,data);setHistory(data);setLoadedKey(cacheKey);
    }
    void load().catch(()=>{if(live){cache.delete(cacheKey);setError("No se pudo cargar el historial de cajas.");}});
    return ()=>{live=false;};
  },[cargando,cargandoSucursales,sucursalActiva?.id,perfil?.id,branch,offset,retry,cache,cacheKey]);
  const freshHistory=loadedKey===cacheKey?history:null;
  const cachedHistory=!freshHistory&&!error&&!cargando&&!cargandoSucursales&&branches.some(b=>b.id===branch)?cache.get<History>(cacheKey):undefined;
  const displayHistory=freshHistory??cachedHistory;
  const labels=["Apertura","Cierre","Tickets","Ventas brutas del turno","Diferencia","Estado"];
  return <main className="min-h-screen bg-slate-50 px-3 py-8 text-slate-900 sm:px-6">
    <div className="mx-auto max-w-6xl [overflow-wrap:anywhere]">
      <h1 className="text-3xl font-bold">Historial de cajas</h1>
      <label className="mt-5 block text-sm">Sucursal
        <select className="mt-1 block w-full max-w-sm rounded-lg border bg-white p-3" value={branch}
          onChange={e=>{setHistory(null);setSelected(null);setBranch(e.target.value);setOffset(0);}}>
          {branches.map(b=><option key={b.id} value={b.id}>{b.name}{b.active?"":" (inactiva)"}</option>)}
        </select>
      </label>
      {error&&<p role="alert" className="mt-5">{error} <button className="underline" onClick={()=>setRetry(n=>n+1)}>Reintentar</button></p>}
      {cachedHistory&&<SnapshotNotice/>}
      {!error&&!displayHistory&&<div className="mt-5"><LoadingSkeleton label="Cargando historial de cajas" count={3}/></div>}
      {displayHistory&&<>
        <div className="my-6 grid gap-3 sm:grid-cols-3">
          <p className="rounded-xl border bg-white p-4">Sesiones registradas <strong>{displayHistory.total}</strong></p>
          <p className="rounded-xl border bg-white p-4">Cajas cerradas <strong>{displayHistory.closed}</strong></p>
          <button className="rounded-xl border bg-white p-4 text-left" disabled={!!cachedHistory||!displayHistory.current} onClick={()=>{if(freshHistory)setSelected(freshHistory.current);}}>
            Caja actual <strong>{displayHistory.current?"Abierta":"Cerrada"}</strong>
          </button>
        </div>
        {!displayHistory.rows.length&&<p>No hay sesiones de caja.</p>}
        <div className="hidden grid-cols-6 gap-3 px-4 text-sm font-semibold lg:grid">{labels.map(l=><span key={l}>{l}</span>)}</div>
        {displayHistory.rows.map(h=><button key={h.id} disabled={!!cachedHistory} onClick={()=>setSelected(h)}
          className="mt-3 grid w-full grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left text-sm hover:border-green-500 lg:grid-cols-6">
          {[date(h.opened_at),h.closed_at?date(h.closed_at):"—",h.tickets,money(h.income),h.difference==null?"—":money(h.difference),h.status==="open"?"Abierta":"Cerrada"].map((value,i)=>
            <span className="min-w-0 [overflow-wrap:anywhere]" key={labels[i]}>
              <span className="block text-xs text-slate-500 lg:sr-only">{labels[i]}</span>
              <strong data-amount-sign={i===4?Math.sign(h.difference??0):undefined}>{value}</strong>
            </span>)}
        </button>)}
        {!cachedHistory&&<Pages offset={offset} total={displayHistory.total} change={setOffset}/>}
      </>}
      {selected&&<Till branch={branch} session={selected} close={()=>{setSelected(null);setRetry(n=>n+1);}}/>}
    </div>
  </main>;
}
