"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import { defaultReceiptSettings, receiptHtml, imprimirTicketPrueba, type ReceiptSettings, type ReceiptSnapshot, type VentaTicket, type ProductoTicket } from "@/lib/imprimirTicket";

type BranchSettings = { address: string; phone: string };
const emptyBranch: BranchSettings = {address:"",phone:""};
const fields = [
  ["commercial_name","Nombre comercial",120],["legal_name","Razón social",180],["rfc","RFC",13],
  ["address","Dirección",500],["phone","Teléfono / WhatsApp",60],["email","Correo electrónico",180],
  ["website","Sitio web",250],["footer_message","Mensaje de agradecimiento",240],["policies","Políticas de cambios y devoluciones",500],
] as const;
type StringField = typeof fields[number][0];
const fieldClass = "mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-2 focus:outline-emerald-600 disabled:opacity-60";
const sampleSale: VentaTicket = {number:"PRUEBA-0001",created_at:"2026-12-09T18:00:00Z",payment_method:"cash",total:25,paid_amount:50,change_due:25,user_name:"Cajero de ejemplo"};
const sampleItems: ProductoTicket[] = [{name:"Producto de ejemplo",quantity:1,unit_price:25,subtotal:25,sale_unit:"piece"}];

function readSettings(row: Record<string, unknown> | null): ReceiptSettings {
  const result = {...defaultReceiptSettings};
  for (const [key] of fields) if (typeof row?.[key] === "string") result[key] = row[key] as string;
  if (typeof row?.show_branch === "boolean") result.show_branch = row.show_branch;
  if (typeof row?.show_cashier === "boolean") result.show_cashier = row.show_cashier;
  if (row?.paper_mm === 58 || row?.paper_mm === 80) result.paper_mm = row.paper_mm;
  return result;
}

export default function ReceiptSettingsModal({onClose}:{onClose:(message?:string)=>void}) {
  const {negocio, perfil, puedeAdministrar, cargando, sucursales, sucursalActiva} = useAuth();
  const allowed = puedeAdministrar && !!perfil?.active && !!negocio?.active && !cargando;
  const businessId = negocio?.id;
  const [scope,setScope] = useState("general");
  const [settings,setSettings] = useState<ReceiptSettings>(defaultReceiptSettings);
  const [branchSettings,setBranchSettings] = useState<BranchSettings>(emptyBranch);
  const [saved,setSaved] = useState("");
  const [loaded,setLoaded] = useState("");
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const [saving,setSaving] = useState(false);
  const [retry,setRetry] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const saveLock = useRef(false);
  const backdropPress = useRef(false);
  const scopeKey = businessId + ":" + scope + ":" + retry;
  const current = JSON.stringify(scope==="general"?settings:branchSettings);
  const ready = allowed && !!businessId && loaded===scopeKey;
  const dirty = ready && current!==saved;
  const branches = sucursales.filter(s=>s.active);
  const selectedBranch = branches.find(s=>s.id===scope);
  useEffect(()=>{
    const el=dialog.current;
    if(el&&!el.open)el.showModal();
    return ()=>{if(el?.open)el.close();};
  },[]);
  useEffect(()=>{
    let active=true;
    if(!allowed||!businessId)return;
    async function load(){
      try {
        const {data,error} = await supabase.from("business_receipt_settings").select("*").eq("business_id",businessId).maybeSingle();
        if(error)throw error;
        const general=readSettings(data);
        let branchData=emptyBranch;
        if(scope!=="general"){
          const response=await supabase.from("branch_receipt_settings").select("address,phone").eq("branch_id",scope).maybeSingle();
          if(response.error)throw response.error;
          branchData=response.data??emptyBranch;
        }
        if(!active)return;
        setSettings(general);setBranchSettings(branchData);setSaved(JSON.stringify(scope==="general"?general:branchData));setLoaded(scopeKey);setError("");
      }catch(e){if(active){console.error(e);setError("No se pudo cargar la configuración del ticket.");}}
    }
    void load();
    return ()=>{active=false;};
  },[allowed,businessId,scope,scopeKey]);

  function isBackdrop(event: React.MouseEvent<HTMLDialogElement>){
    if(event.target!==event.currentTarget)return false;
    const rect=event.currentTarget.getBoundingClientRect();
    return event.clientX<rect.left||event.clientX>=rect.right||event.clientY<rect.top||event.clientY>=rect.bottom;
  }
  function close(){
    if(saveLock.current)return;
    if(dirty&&!window.confirm("Tienes cambios sin guardar. ¿Deseas descartarlos?"))return;
    onClose(notice||undefined);
  }
  function switchScope(value:string){
    if(saveLock.current||value===scope)return;
    if(dirty&&!window.confirm("Tienes cambios sin guardar. ¿Deseas descartarlos?"))return;
    setLoaded("");setError("");setNotice("");setScope(value);
  }
  async function save(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!ready||!dirty||!businessId||saveLock.current)return;
    if(scope!=="general"&&!selectedBranch)return;
    saveLock.current=true;setSaving(true);setError("");setNotice("");
    try{
      if(scope==="general"){
        const clean={...settings};
        for(const [key] of fields) clean[key]=clean[key].trim();
        clean.rfc=clean.rfc.toUpperCase();
        if(clean.rfc&&!/^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$/.test(clean.rfc))throw new Error("El RFC debe tener un formato válido de 12 o 13 caracteres.");
        const response=await supabase.from("business_receipt_settings").upsert({business_id:businessId,...clean},{onConflict:"business_id"}).select("*").single();
        if(response.error)throw response.error;
        const confirmed=readSettings(response.data);
        setSettings(confirmed);setSaved(JSON.stringify(confirmed));
      }else{
        const clean={address:branchSettings.address.trim(),phone:branchSettings.phone.trim()};
        const response=await supabase.from("branch_receipt_settings").upsert({branch_id:scope,...clean},{onConflict:"branch_id"}).select("address,phone").single();
        if(response.error)throw response.error;
        setBranchSettings(response.data);setSaved(JSON.stringify(response.data));
      }
      setNotice("La configuración del ticket se guardó correctamente.");
    }catch(e){setError(e instanceof Error?e.message:"No se pudo guardar. Verifica tus permisos e inténtalo nuevamente.");}
    finally{saveLock.current=false;setSaving(false);}
  }

  const preview:ReceiptSnapshot={...settings,
    commercial_name:settings.commercial_name.trim()||negocio?.name||"Mi negocio",
    address:scope==="general"?settings.address:branchSettings.address.trim()||settings.address,
    phone:scope==="general"?settings.phone:branchSettings.phone.trim()||settings.phone,
    branch_name:selectedBranch?.name||sucursalActiva?.name||"Sucursal de ejemplo",
    cashier_name:perfil?.full_name||"Cajero de ejemplo"};
  const businessName=negocio?.name||"Mi negocio";
  return <dialog ref={dialog} aria-labelledby="receipt-settings-title" onCancel={e=>{e.preventDefault();close();}}
    onPointerDown={e=>{backdropPress.current=e.isPrimary&&e.button===0&&isBackdrop(e);}}
    onPointerCancel={()=>{backdropPress.current=false;}}
    onClick={e=>{
      const outside=backdropPress.current&&isBackdrop(e);
      backdropPress.current=false;
      if(outside&&!dirty&&!saveLock.current)close();
    }}
    className="fixed inset-0 m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-4xl overflow-hidden rounded-3xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-black/50">
    <div className="flex max-h-[calc(100dvh-1.5rem)] min-h-0 flex-col overflow-hidden">
    <header className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
      <div><h2 id="receipt-settings-title" className="text-xl font-bold">Tickets de venta</h2><p className="mt-1 text-sm text-slate-500">Personaliza la información y el formato de tus comprobantes.</p></div>
      <button type="button" aria-label="Cerrar" disabled={saving} onClick={close} className="rounded-xl bg-slate-100 px-3 py-2">✕</button>
    </header>
    <div className="mx-2 min-h-0 overflow-y-auto overscroll-contain rounded-xl px-3 py-5 sm:px-5 [scrollbar-width:thin] [scrollbar-color:#94a3b8_transparent] [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-400 [&::-webkit-scrollbar-thumb:hover]:bg-slate-500">
      {!allowed ? <p role="alert">No tienes permiso para administrar esta configuración.</p> : <>
      <label className="block text-sm font-medium">Configuración
        <select className={fieldClass} value={scope} disabled={saving} onChange={e=>switchScope(e.target.value)}>
          <option value="general">Datos generales del negocio</option>
          {branches.map(b=><option key={b.id} value={b.id}>{b.name} — dirección y teléfono</option>)}
        </select>
      </label>
      <p className="mt-2 text-xs text-slate-500">Las sucursales heredan los datos generales. Puedes sustituir su dirección y teléfono de forma individual.</p>
      {error&&<p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {notice&&!dirty&&<p role="status" className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
      {!ready ? <div className="py-6 text-sm text-slate-500">{error?<button className="underline" onClick={()=>{setError("");setLoaded("");setRetry(n=>n+1);}}>Volver a intentar</button>:"Cargando configuración..."}</div> :
      <form id="receipt-settings-form" onSubmit={save} className="mt-5">
        <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <fieldset disabled={saving} className="min-w-0 space-y-3">
            {scope==="general"?<>
              <h3 className="font-semibold">Información comercial</h3>
              {fields.map(([key,label,max])=><label key={key} className="block text-sm font-medium">{label}
                {key==="address"||key==="footer_message"||key==="policies"?
                  <textarea className={fieldClass} rows={2} maxLength={max} value={settings[key]} onChange={e=>setSettings(s=>({...s,[key]:e.target.value}))}/>:
                  <input className={fieldClass} type={key==="email"?"email":key==="phone"?"tel":"text"} maxLength={max} value={settings[key]} placeholder={key==="commercial_name"?businessName:undefined} onChange={e=>setSettings(s=>({...s,[key as StringField]:e.target.value}))}/>}
              </label>)}
              <h3 className="border-t border-slate-200 pt-3 font-semibold">Apariencia e impresión</h3>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.show_branch} onChange={e=>setSettings(s=>({...s,show_branch:e.target.checked}))}/> Mostrar sucursal</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.show_cashier} onChange={e=>setSettings(s=>({...s,show_cashier:e.target.checked}))}/> Mostrar quién atendió</label>
              <label className="block text-sm font-medium">Ancho de papel
                <select className={fieldClass} value={settings.paper_mm} onChange={e=>setSettings(s=>({...s,paper_mm:e.target.value==="58"?58:80}))}><option value={80}>80 mm</option><option value={58}>58 mm</option></select>
              </label>
            </>:<>
              <h3 className="font-semibold">Datos de {selectedBranch?.name}</h3>
              <label className="block text-sm font-medium">Dirección<textarea rows={3} maxLength={500} className={fieldClass} placeholder={settings.address||"Heredar datos generales"} value={branchSettings.address} onChange={e=>setBranchSettings(s=>({...s,address:e.target.value}))}/></label>
              <label className="block text-sm font-medium">Teléfono / WhatsApp<input type="tel" maxLength={60} className={fieldClass} placeholder={settings.phone||"Heredar datos generales"} value={branchSettings.phone} onChange={e=>setBranchSettings(s=>({...s,phone:e.target.value}))}/></label>
              <p className="text-xs text-slate-500">Deja un campo vacío para utilizar la información general del negocio.</p>
            </>}
            <p className="text-xs text-slate-500">Los campos vacíos no se imprimen. Los cambios se aplican a las nuevas ventas.</p>
          </fieldset>
          <aside className="min-w-0 rounded-2xl bg-slate-100 p-3">
            <h3 className="text-center text-sm font-semibold">Vista previa · {settings.paper_mm} mm</h3>
            <p className="mb-3 text-center text-xs text-slate-500">Datos de ejemplo, no registra ventas.</p>
            <iframe title="Vista previa del ticket de venta" sandbox="" srcDoc={receiptHtml(businessName,sampleSale,sampleItems,preview)} className="mx-auto block h-[560px] max-w-full rounded border border-slate-200 bg-white" style={{width:settings.paper_mm+"mm"}}/>
          </aside>
        </div>
      </form>}
      </>}
    </div>
    {ready&&<footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-slate-200 px-5 py-3">
      <button type="button" disabled={saving} onClick={close} className="rounded-xl border border-slate-300 px-4 py-3 font-semibold">Cancelar</button>
      <button type="button" disabled={saving} onClick={()=>imprimirTicketPrueba(businessName,sampleSale,sampleItems,preview)} className="rounded-xl border border-slate-300 px-4 py-3 font-semibold">Imprimir prueba</button>
      <button type="submit" form="receipt-settings-form" disabled={saving||!dirty} className="rounded-xl bg-emerald-700 px-4 py-3 font-semibold text-white disabled:opacity-50">{saving?"Guardando...":"Guardar cambios"}</button>
    </footer>}
    </div>
  </dialog>;
}
