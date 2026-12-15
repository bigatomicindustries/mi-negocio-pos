"use client";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import { loadCatalogPage } from "../ventas/sales-inventory-service";
import { listRecoverableSales, prepareRecoverableSale, confirmRecoverableSale, acknowledgeRecoverableSale } from "../ventas/sales-recovery-service";
import { makeSnapshot, cents, hasVault, createVault, unlockVault, saveVault, refreshVault, exclusive, syncSale, assertSameScope, pending } from "../../public/offline-terminal/core.mjs";

const DEV = process.env.NEXT_PUBLIC_SUPABASE_URL === "https://pablbrladwjuczhazsms.supabase.co";
const money = n => new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(n/100);
function must(result){if(result.error)throw Error(result.error.message);return result.data;}
export default function Contingencia(){
  const auth=useAuth(), {user,perfil,negocio,sucursalActiva,puedeOperar,cargando,cargandoSucursales}=auth;
  const scopeKey=JSON.stringify([user?.id,negocio?.id,sucursalActiva?.id,perfil?.role]);
  const authRef=useRef(auth);authRef.current=auth;
  const scopeRef=useRef(scopeKey);scopeRef.current=scopeKey;
  const vault=useRef(null), busyRef=useRef(false);
  const [local,setLocal]=useState(null),[exists,setExists]=useState(false),[pass,setPass]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[auto,setAuto]=useState(false);
  useEffect(()=>{vault.current=null;setLocal(null);setPass("");setAuto(false);setMessage("");if(DEV)hasVault().then(setExists).catch(e=>setMessage(e.message));},[scopeKey]);
  async function currentScope(expected){
    if(!DEV||scopeRef.current!==expected)throw Error("Ámbito de desarrollo no disponible");
    const a=authRef.current;
    if(a.cargando||a.cargandoSucursales||!a.user||!a.perfil?.active||a.perfil.role!=="admin"||!a.negocio?.active||!a.sucursalActiva?.active||!a.puedeOperar)throw Error("Se requiere administrador activo de DEV, sucursal y suscripción operativa");
    const u=must(await supabase.auth.getUser()).user;
    if(u?.id!==a.user.id||a.perfil.id!==u.id)throw Error("La sesión cambió");
    const [profile,sub,access,cash]=await Promise.all([
      supabase.from("profiles").select("id,business_id,role,active").eq("id",u.id).single(),
      supabase.rpc("has_operational_subscription"),
      supabase.rpc("has_branch_access",{p_branch_id:a.sucursalActiva.id}),
      supabase.from("cash_sessions").select("id,business_id,branch_id,status").eq("business_id",a.negocio.id).eq("branch_id",a.sucursalActiva.id).eq("status","open").maybeSingle()
    ]);
    const p=must(profile),c=must(cash);
    if(!p?.active||p.role!=="admin"||p.business_id!==a.negocio.id||must(sub)!==true||must(access)!==true||!c||scopeRef.current!==expected)throw Error("No hay acceso vigente o caja abierta en DEV");
    return {environment:"dev",userId:u.id,businessId:a.negocio.id,branchId:a.sucursalActiva.id,cashId:c.id,businessName:a.negocio.name,branchName:a.sucursalActiva.name,cashierName:a.perfil.full_name};
  }
  function assertUser(state,expected){
    const a=authRef.current;
    if(!DEV||scopeRef.current!==expected||!a.puedeOperar||a.perfil?.role!=="admin"||state.scope.userId!==a.user?.id||state.scope.businessId!==a.negocio?.id||state.scope.branchId!==a.sucursalActiva?.id)throw Error("La terminal corresponde a otra sesión o sucursal");
  }
  async function run(fn){
    if(busyRef.current)return;busyRef.current=true;setBusy(true);setMessage("");const expected=scopeRef.current;
    try{await exclusive(()=>fn(expected))}catch(e){if(scopeRef.current===expected)setMessage(e?.message||"No se pudo completar la operación")}finally{busyRef.current=false;setBusy(false)}
  }
  async function prepare(expected){
    if(vault.current){await refreshVault(vault.current);assertUser(vault.current.state,expected);if(pending(vault.current.state).length)throw Error("Primero concilia todas las operaciones. No se sobrescribe la cola.");}
    else if(await hasVault())throw Error("Desbloquea la terminal existente antes de actualizar");
    const scope=await currentScope(expected);
    const promotions=must(await supabase.from("pos_promotions").select("id").eq("business_id",scope.businessId).eq("active",true).limit(1));
    if(promotions.length)throw Error("Este piloto no admite promociones activas ni programadas");
    const rows=await listRecoverableSales(scope.branchId);
    if(rows.some(x=>x.own)||localStorage.getItem("pos:web-sale:v1:"+scope.businessId+":"+scope.userId+":"+scope.branchId))throw Error("Recupera primero los cobros existentes en Nueva venta");
    const products=[];
    for(let page=0;page<250;page++){
      const result=await loadCatalogPage(scope.branchId,"",page);
      for(const p of result.products){if(p.sale_unit==="piece"&&Number.isSafeInteger(p.stock)&&p.stock>=0&&Number(p.sale_price)>0)products.push({id:p.id,name:p.name,barcode:p.barcode,price:cents(p.sale_price),stock:p.stock})}
      if(!result.hasMore)break;
      if(page===249)throw Error("Catálogo excede el límite de contingencia");
    }
    assertSameScope(scope,await currentScope(expected));
    const snapshot=makeSnapshot(scope,products);
    if(vault.current)await saveVault(vault.current,snapshot);else vault.current=await createVault(snapshot,pass);
    setPass("");setExists(true);setLocal(vault.current.state);
    try{await navigator.storage.persist()}catch{}
    setMessage("Terminal DEV preparada. Abre la aplicación offline y verifica que la caché esté lista.");
  }
  async function unlock(expected){
    const h=await unlockVault(pass);assertUser(h.state,expected);vault.current=h;setLocal(h.state);setPass("");setMessage("Terminal desbloqueada.");
  }
  async function reconcile(expected){
    const h=vault.current;if(!h)throw Error("Desbloquea la terminal");
    await refreshVault(h);assertUser(h.state,expected);
    const stored=h.state.scope;
    const scope=()=>currentScope(expected);
    const operation=args=>({args,products:[]});
    const checked=async()=>{assertUser(h.state,expected);assertSameScope(stored,await scope())};
    const api={
      scope,
      find:async id=>{await checked();const localPending=localStorage.getItem("pos:web-sale:v1:"+stored.businessId+":"+stored.userId+":"+stored.branchId);if(localPending)throw Error("Hay una venta pendiente en Nueva venta; recupérala primero.");const rows=await listRecoverableSales(stored.branchId);if(rows.some(r=>r.own&&r.operation_id!==id))throw Error("Hay otra operación pendiente en el servidor");return rows.find(r=>r.own&&r.operation_id===id);},
      quote:async args=>{await checked();return must(await supabase.rpc("quote_pos_sale",{p_items:args.p_items,p_branch_id:args.p_branch_id,p_manual_kind:null,p_manual_value:null}))},
      prepare:async args=>{await checked();await prepareRecoverableSale(operation(args))},
      confirm:async args=>{await checked();return confirmRecoverableSale(operation(args))},
      ack:async args=>{await checked();await acknowledgeRecoverableSale(operation(args))}
    };
    const key="pos:web-sale:v1:"+stored.businessId+":"+stored.userId+":"+stored.branchId;
    const remaining=pending(h.state);
    if(!remaining.length){setMessage("No hay operaciones por conciliar.");return}
    await navigator.locks.request(key,{mode:"exclusive",ifAvailable:true},async lock=>{
      if(!lock)throw Error("Otra pestaña procesa un cobro");
      for(const sale of remaining){
        await syncSale(h.state,sale.id,api,async next=>{await saveVault(h,next);if(scopeRef.current===expected)setLocal(next)});
      }
    });
    setMessage("Conciliación DEV terminada. Verifica los folios del servidor.");
  }
  useEffect(()=>{
    if(!auto||!local||!DEV)return;
    const onOnline=()=>{if(vault.current)void run(reconcile)};
    window.addEventListener("online",onOnline);return()=>window.removeEventListener("online",onOnline);
  // The active scope and unlocked vault are required; no background sync while the page is closed.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[auto,scopeKey,!!local]);
  if(!DEV)return <main className="mx-auto max-w-3xl p-6"><h1 className="text-2xl font-bold">Contingencia offline</h1><p>Disponible únicamente en el entorno Mi Negocio DEV. La operación de producción no ha sido habilitada.</p></main>;
  if(cargando||cargandoSucursales)return <main className="p-6">Verificando acceso…</main>;
  if(perfil?.role!=="admin"||!puedeOperar||!sucursalActiva)return <main className="p-6">Requiere administrador de DEV con sucursal activa.</main>;
  return <main className="mx-auto max-w-4xl space-y-5 p-6"><header><h1 className="text-2xl font-bold">Contingencia offline</h1><p>{negocio?.name} · {sucursalActiva.name} · {perfil.full_name}</p></header>
  <p className="rounded-xl bg-amber-50 p-4 text-amber-900"><strong>Solo DEV:</strong> no cobres a clientes reales. El piloto registra efectivo ficticio, solo productos por pieza sin promociones, con caja abierta y vigencia local de ocho horas. No cierra ni abre caja sin conexión.</p>
  <section className="space-y-3 rounded-xl border p-4"><h2 className="font-semibold">Terminal local cifrada</h2>
  {!local&&<><label htmlFor="offline-pass">Frase local (mínimo 12 caracteres, distinta de tu contraseña)</label><input id="offline-pass" className="block w-full rounded-lg border p-2" type="password" autoComplete="off" value={pass} onChange={e=>setPass(e.target.value)}/></>}
  <div className="flex flex-wrap gap-2">
  {!local&&exists&&<button className="rounded-lg border p-3 font-semibold" disabled={busy||pass.length<12} onClick={()=>void run(unlock)}>Desbloquear</button>}
  {(!exists||local)&&<button className="rounded-lg bg-emerald-700 p-3 font-semibold text-white disabled:opacity-40" disabled={busy||(!local&&pass.length<12)||(local&&pending(local).length>0)} onClick={()=>void run(prepare)}>{local?"Actualizar catálogo y autorización":"Preparar terminal"}</button>}
  {local&&<><button className="rounded-lg border p-3" disabled={busy} onClick={()=>{vault.current=null;setLocal(null);setAuto(false);setMessage("Terminal bloqueada.")}}>Bloquear</button><a className="rounded-lg border p-3 font-semibold" href="/offline-terminal/index.html" target="_blank" rel="noopener">Abrir terminal offline ↗</a></>}
  </div><p role="status">{busy?"Procesando…":message}</p></section>
  {local&&<section className="space-y-3 rounded-xl border p-4"><h2 className="font-semibold">Conciliación DEV</h2><p>Caducidad: {new Date(local.expiresAt).toLocaleString("es-MX")} · {local.catalog.length} productos · {pending(local).length} operaciones pendientes.</p>
  <button className="rounded-lg bg-emerald-700 p-3 font-semibold text-white disabled:opacity-40" disabled={busy} onClick={()=>void run(reconcile)}>Conciliar operaciones locales</button>
  <label className="block"><input type="checkbox" checked={auto} onChange={e=>setAuto(e.target.checked)}/> Reintentar cuando vuelva la conexión mientras esta pantalla siga abierta y desbloqueada</label>
  <div className="divide-y">{local.sales.map(s=><div className="py-3" key={s.id}><p className="font-semibold">{money(s.total)} · {s.status}</p><p className="break-all text-sm">{s.id} · {new Date(s.createdAt).toLocaleString("es-MX")}</p>{s.serverNumber&&<p>Folio servidor: {s.serverNumber}</p>}{s.reason&&<p className="text-red-700">{s.reason}</p>}</div>)}</div></section>}
  </main>;
}
