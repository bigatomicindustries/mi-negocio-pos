"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import { nextTheme, normalizeTheme, selectTheme, subscribeTheme, themeLabels } from "@/lib/pos-theme";
import { nombreRol } from "@/lib/roles";
import { planLabel } from "@/lib/pos-access";
import CrmModal from "@/components/crm/CrmModal";

const input = "mt-1 block min-h-11 w-full rounded-xl border border-(--ui-border) bg-(--ui-surface) px-3 py-2 text-foreground";
const button = "inline-flex min-h-11 items-center justify-center rounded-xl border border-(--ui-border) px-4 py-2 text-sm font-semibold hover:bg-(--ui-panel) disabled:opacity-50";
const primary = button + " bg-green-600 text-white hover:bg-green-700";
const icons = {
  person: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21v-2a8 8 0 0 1 16 0v2",
  shield: "M12 2 3 6v6c0 5 9 10 9 10s9-5 9-10V6l-9-4ZM8 12l3 3 5-6",
  settings: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM10 2h4l1 3 3 1 3-1 2 4-2 3 2 3-2 4-3-1-3 1-1 3h-4l-1-3-3-1-3 1-2-4 2-3-2-3 2-4 3 1 3-1z",
  light: "M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M19 5l-2 2M7 17l-2 2M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z",
  dark: "M21 13a9 9 0 1 1-10-10 7 7 0 0 0 10 10Z",
  auto: "M3 4h18v13H3zM8 21h8M12 17v4",
  lock: "M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3",
  plan: "M3 5h18v14H3zM3 10h18M7 15h4",
  logout: "M10 17l5-5-5-5M15 12H3M15 3h6v18h-6",
} as const;
function Icon({name}:{name:keyof typeof icons}) {
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={icons[name]}/></svg>;
}
function date(value?: string | null) {
  if (!value) return "No disponible";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "No disponible" : new Intl.DateTimeFormat("es-MX",{dateStyle:"medium",timeStyle:"short"}).format(d);
}
function browser(ua:string) {
  const app = /Edg\//i.test(ua) ? "Edge" : /OPR\//i.test(ua) ? "Opera" : /Firefox|FxiOS/i.test(ua) ? "Firefox" : /Chrome|CriOS/i.test(ua) ? "Chrome" : /Safari/i.test(ua) ? "Safari" : "Otro navegador o aplicación";
  const os = /Android/i.test(ua) ? "Android" : /iPhone|iPad/i.test(ua) ? "iOS" : /Windows/i.test(ua) ? "Windows" : /Macintosh|Mac OS/i.test(ua) ? "macOS" : /Linux/i.test(ua) ? "Linux" : "";
  return os ? app + " · " + os : app;
}

function Profile({onClose}:{onClose:()=>void}) {
  const {perfil,user,negocio,sucursalActiva,esPlatformAdmin,actualizarNombre}=useAuth();
  const [name,setName]=useState(perfil?.full_name ?? "");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const dirty=name.trim()!==(perfil?.full_name??"");
  const close=()=>{if(!busy && (!dirty || window.confirm("¿Descartar los cambios sin guardar?")))onClose();};
  async function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(busy||!dirty)return;setBusy(true);setError("");setNotice("");
    try{await actualizarNombre(name);setName(name.trim());setNotice("Nombre actualizado.");}
    catch(e){setError(e instanceof Error?e.message:"No se pudo guardar el nombre.");}
    finally{setBusy(false);}
  }
  return <CrmModal open title="Mi perfil" description="Administra tu información personal." size="sm" onClose={close} busy={busy} backdropDismiss={{dirty}}>
    <form className="space-y-4" onSubmit={save}>
      <div className="flex items-center gap-3"><span className="grid size-14 shrink-0 place-items-center rounded-full bg-emerald-100 text-xl font-bold text-emerald-700">{(perfil?.full_name||"U").charAt(0).toUpperCase()}</span><div className="min-w-0"><p className="break-words font-semibold">{perfil?.full_name}</p><p className="text-sm text-(--ui-muted)">Cuenta de MyBusiness</p></div></div>
      <label className="block text-sm font-medium">Nombre completo<input className={input} autoComplete="name" value={name} onChange={e=>{setName(e.target.value);setNotice("");}} maxLength={100} required disabled={busy}/></label>
      <label className="block text-sm font-medium">Correo electrónico <span className="inline-flex align-middle"><Icon name="lock"/></span><input className={input+" opacity-75"} value={user?.email??""} readOnly aria-readonly="true" autoComplete="email"/><span className="mt-1 block text-xs text-(--ui-muted)">El correo de acceso no se puede modificar.</span></label>
      <dl className="divide-y divide-(--ui-border) rounded-xl border border-(--ui-border) px-3">
        {[["Negocio",negocio?.name??"No asignado"],["Rol",esPlatformAdmin?"Administrador de plataforma":perfil?nombreRol(perfil.role):"No disponible"],["Sucursal activa",sucursalActiva?.name??"No asignada"],["Estado de la cuenta",perfil?.active?"Activa":"Inactiva"]].map(([label,value])=><div key={label} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><dt className="text-(--ui-muted)">{label}</dt><dd className="break-all font-medium">{value}</dd></div>)}
      </dl>
      {error&&<p role="alert" className="text-sm text-(--ui-error)">{error}</p>}
      {notice&&<p role="status" className="text-sm text-(--ui-success)">{notice}</p>}
      <div className="flex justify-end"><button className={primary} type="submit" disabled={busy||!dirty||!name.trim()}>{busy?"Guardando…":"Guardar cambios"}</button></div>
    </form>
  </CrmModal>;
}

type SessionRow={id:string;started_at:string;last_activity:string;browser:string;current_session:boolean};
function Security({onClose}:{onClose:()=>void}) {
  const {user}=useAuth();
  const [sessions,setSessions]=useState<SessionRow[]|null>(null);
  const [sessionError,setSessionError]=useState("");
  const [history,setHistory]=useState<Pick<SessionRow,"id"|"started_at"|"browser">[]|null>(null);
  const [historyError,setHistoryError]=useState("");
  const [sessionLoading,setSessionLoading]=useState(true);
  const [reload,setReload]=useState(0);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [editing,setEditing]=useState(false);
  const [current,setCurrent]=useState("");
  const [password,setPassword]=useState("");
  const [confirm,setConfirm]=useState("");
  const [nonce,setNonce]=useState("");
  const [needsNonce,setNeedsNonce]=useState(false);
  const [confirmOthers,setConfirmOthers]=useState(false);
  const [factors,setFactors]=useState<number|null>(null);
  const dirty=!!(current||password||confirm||nonce);
  function close(){if(!busy&&(!dirty||window.confirm("¿Descartar los cambios de contraseña?")))onClose();}
  function clearPassword(){setCurrent("");setPassword("");setConfirm("");setNonce("");setNeedsNonce(false);setEditing(false);}
  useEffect(()=>{
    let active=true;
    void (async()=>{
      try{
        const {error:recordError}=await supabase.rpc("record_my_account_access");
        const [{data,error},{data:historyData,error:historyQueryError}]=await Promise.all([supabase.rpc("get_my_account_sessions"),supabase.rpc("get_my_account_access_history")]);
        if(!active)return;
        if(recordError||historyQueryError||!Array.isArray(historyData)){setHistory(null);setHistoryError("No se pudo consultar el historial de accesos.");}
        else{setHistory(historyData);setHistoryError("");}
        if(error||!Array.isArray(data)){setSessionError("No se pudieron consultar las sesiones.");setSessions(null);}
        else{setSessions(data as SessionRow[]);setSessionError("");}
      }catch{if(active){setSessionError("No se pudieron consultar las sesiones.");setSessions(null);setHistoryError("No se pudo consultar el historial de accesos.");setHistory(null);}}
      finally{if(active)setSessionLoading(false);}
    })();
    return()=>{active=false;};
  },[reload,user?.id]);
  useEffect(()=>{
    let active=true;
    void supabase.auth.mfa.listFactors().then(({data,error})=>{if(active&&!error&&data)setFactors(data.all.filter(f=>f.status==="verified").length);}).catch(()=>{});
    return()=>{active=false;};
  },[user?.id]);
  function refresh(){setSessionLoading(true);setReload(v=>v+1);}
  async function sendCode(){
    const {error}=await supabase.auth.reauthenticate();
    if(error)throw error;
    setNeedsNonce(true);setNotice("Enviamos un código de verificación a tu correo.");setNonce("");
  }
  async function changePassword(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(busy)return;setError("");setNotice("");
    if(password.length<8||password!==confirm||password===current){setError("Usa al menos 8 caracteres, una contraseña distinta y confirma que coincida.");return;}
    setBusy(true);
    try{
      const attributes={password,current_password:current,...(needsNonce?{nonce:nonce.trim()}:{})};
      const {error}=await supabase.auth.updateUser(attributes);
      if(error){
        if(error.code==="reauthentication_needed"){await sendCode();return;}
        setError("No se pudo cambiar la contraseña. Verifica la contraseña actual, el código y los requisitos de seguridad.");
        return;
      }
      clearPassword();setNotice("Contraseña actualizada.");refresh();
    }catch{setError("No se pudo completar la operación. Revisa tu conexión e inténtalo de nuevo.");}
    finally{setBusy(false);}
  }
  async function closeOthers(){
    if(busy||!confirmOthers)return;setBusy(true);setError("");setNotice("");
    try{
      const {error}=await supabase.auth.signOut({scope:"others"});
      if(error)throw error;
      setConfirmOthers(false);setNotice("Se revocaron las demás sesiones. Tu sesión actual permanece abierta.");refresh();
    }catch{setError("No se pudieron cerrar las otras sesiones. Intenta nuevamente.");}
    finally{setBusy(false);}
  }
  return <CrmModal open title="Seguridad y acceso" description="Protege tu cuenta personal y revisa tus accesos." size="sm" onClose={close} busy={busy} backdropDismiss={{dirty:dirty||confirmOthers}}>
    <div className="space-y-5">
      {error&&<p role="alert" className="rounded-lg border border-(--ui-border) p-3 text-sm text-(--ui-error)">{error}</p>}
      {notice&&<p role="status" className="rounded-lg border border-(--ui-border) p-3 text-sm text-(--ui-success)">{notice}</p>}
      <section className="space-y-1"><h3 className="font-semibold">Correo electrónico</h3><p className="break-all text-sm">{user?.email??"No disponible"}</p><p className="text-xs text-(--ui-muted)">{user?.email_confirmed_at?"Correo verificado":"Correo no verificado"} · Solo lectura</p></section>
      <section className="space-y-3 border-t border-(--ui-border) pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-semibold">Contraseña</h3><p className="text-sm text-(--ui-muted)">Actualiza tu contraseña de acceso.</p></div>{!editing&&<button className={button} onClick={()=>{setEditing(true);setError("");setNotice("");}} disabled={busy}>Cambiar</button>}</div>
        {editing&&<form className="space-y-3" onSubmit={changePassword}>
          <label className="block text-sm font-medium">Contraseña actual<input type="password" className={input} autoComplete="current-password" required value={current} onChange={e=>setCurrent(e.target.value)} disabled={busy}/></label>
          <label className="block text-sm font-medium">Nueva contraseña<input type="password" className={input} autoComplete="new-password" minLength={8} required value={password} onChange={e=>setPassword(e.target.value)} disabled={busy}/></label>
          <label className="block text-sm font-medium">Confirmar nueva contraseña<input type="password" className={input} autoComplete="new-password" minLength={8} required value={confirm} onChange={e=>setConfirm(e.target.value)} disabled={busy}/></label>
          {needsNonce&&<label className="block text-sm font-medium">Código recibido por correo<input className={input} autoComplete="one-time-code" inputMode="numeric" required value={nonce} onChange={e=>setNonce(e.target.value)} disabled={busy}/></label>}
          <p className="text-xs text-(--ui-muted)">Usa al menos 8 caracteres. Si olvidaste tu contraseña, utiliza la recuperación desde el inicio de sesión.</p>
          <div className="flex flex-wrap justify-end gap-2"><button type="button" className={button} disabled={busy} onClick={clearPassword}>Cancelar</button><button className={primary} type="submit" disabled={busy}>{busy?"Guardando…":"Guardar contraseña"}</button></div>
        </form>}
      </section>
      <section className="space-y-1 border-t border-(--ui-border) pt-4"><h3 className="font-semibold">Verificación en dos pasos</h3><p className="text-sm text-(--ui-muted)">{factors===null?"No se pudo consultar el estado.":factors>0?"Factor de autenticación registrado.":"Sin factores registrados."} La administración de factores aún no está disponible en MyBusiness.</p></section>
      <section className="space-y-3 border-t border-(--ui-border) pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-semibold">Sesiones activas</h3><p className="text-xs text-(--ui-muted)">Último inicio de sesión: {date(user?.last_sign_in_at)}</p></div><button className={button} onClick={refresh} disabled={sessionLoading||busy}>Actualizar</button></div>
        {sessionLoading?<p role="status" className="text-sm text-(--ui-muted)">Consultando sesiones…</p>:sessionError?<p role="alert" className="text-sm text-(--ui-error)">{sessionError}</p>:sessions?.length?<ul className="divide-y divide-(--ui-border) rounded-xl border border-(--ui-border) px-3">{sessions.map(s=><li key={s.id} className="py-3 text-sm"><div className="flex flex-wrap items-center justify-between gap-1"><strong>{browser(s.browser)}</strong>{s.current_session&&<span className="text-xs font-semibold text-(--ui-success)">Sesión actual</span>}</div><p className="text-xs text-(--ui-muted)">Inicio: {date(s.started_at)}</p><p className="text-xs text-(--ui-muted)">Última renovación: {date(s.last_activity)}</p></li>)}</ul>:<p className="text-sm text-(--ui-muted)">No se encontraron sesiones vigentes.</p>}
        <p className="text-xs text-(--ui-muted)">Estas son sesiones personales, no equipos vinculados al negocio. Los tokens ya emitidos pueden seguir funcionando hasta su vencimiento.</p>
        {confirmOthers?<div className="space-y-2 rounded-xl border border-(--ui-border) p-3"><p className="text-sm">¿Cerrar las sesiones de los demás navegadores y dispositivos? La sesión actual se conservará.</p><div className="flex flex-wrap justify-end gap-2"><button className={button} onClick={()=>setConfirmOthers(false)} disabled={busy}>Cancelar</button><button className={button+" text-(--ui-error)"} onClick={()=>void closeOthers()} disabled={busy}>{busy?"Cerrando…":"Confirmar cierre"}</button></div></div>:<button className={button+" w-full text-(--ui-error)"} onClick={()=>setConfirmOthers(true)} disabled={busy}>Cerrar otras sesiones</button>}
      </section>
      <section className="space-y-3 border-t border-(--ui-border) pt-4">
        <h3 className="font-semibold">Historial de accesos</h3>
        <p className="text-xs text-(--ui-muted)">Últimos 50 accesos registrados en los últimos 90 días. El historial comienza con las sesiones observadas desde esta versión web.</p>
        {sessionLoading?<p role="status" className="text-sm text-(--ui-muted)">Consultando historial…</p>:historyError?<p role="alert" className="text-sm text-(--ui-error)">{historyError}</p>:history?.length?<ul className="divide-y divide-(--ui-border) rounded-xl border border-(--ui-border) px-3">{history.map(s=><li key={s.id} className="flex flex-wrap justify-between gap-1 py-3 text-sm"><strong>{browser(s.browser)}</strong><span className="text-xs text-(--ui-muted)">{date(s.started_at)}</span></li>)}</ul>:<p className="text-sm text-(--ui-muted)">Sin accesos registrados.</p>}
      </section>
    </div>
  </CrmModal>;
}

export default function AccountMenu({disabled=false,showPlan=true,onLogout}:{disabled?:boolean;showPlan?:boolean;onLogout:()=>Promise<void>}) {
  const {perfil,user,canAccessModule,esPlatformAdmin,planSlug,cerrandoSesion}=useAuth();
  const currentPlan=showPlan?planLabel(planSlug):null;
  const [open,setOpen]=useState(false);
  const [modal,setModal]=useState<"profile"|"security"|null>(null);
  const wrapper=useRef<HTMLDivElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const pathname=usePathname();
  const theme=useSyncExternalStore(subscribeTheme,()=>normalizeTheme(document.documentElement.dataset.themePreference),()=>"auto" as const);
  useEffect(()=>{
    if(!open)return;
    const outside=(e:PointerEvent)=>{if(e.target instanceof Node&&!wrapper.current?.contains(e.target))setOpen(false);};
    const escape=(e:KeyboardEvent)=>{if(e.key==="Escape"){e.preventDefault();setOpen(false);trigger.current?.focus();}};
    document.addEventListener("pointerdown",outside);document.addEventListener("keydown",escape);
    return()=>{document.removeEventListener("pointerdown",outside);document.removeEventListener("keydown",escape);};
  },[open]);
  // Keep the account trigger in the layout while authentication loads.
  const accountReady=Boolean(perfil&&user&&perfil.id===user.id&&!cerrandoSesion);
  const accountDisabled=disabled||!accountReady;
  const item="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-(--ui-panel) focus-visible:outline-2 focus-visible:outline-emerald-600";
  function show(which:"profile"|"security"){setOpen(false);setModal(which);}
  function closeModal(){setModal(null);requestAnimationFrame(()=>trigger.current?.focus());}
  return <div ref={wrapper} className="relative shrink-0 border-l border-(--ui-border) pl-2">
    <button ref={trigger} type="button" aria-label="Mi cuenta" aria-expanded={open&&!accountDisabled} aria-controls="pos-account-menu" title="Mi cuenta" disabled={accountDisabled} onClick={()=>setOpen(v=>!v)} className="grid size-10 place-items-center rounded-full border border-(--ui-border) bg-(--ui-surface) text-foreground hover:bg-(--ui-panel) disabled:opacity-50"><Icon name="person"/></button>
    {open&&!accountDisabled&&perfil&&user&&<div key={pathname} id="pos-account-menu" className="absolute right-0 top-full z-10 mt-2 max-h-[calc(100dvh-5rem)] w-[min(290px,calc(100vw-24px))] overflow-y-auto rounded-xl border border-(--ui-border) bg-(--ui-surface) p-2 text-foreground shadow-xl">
      <div className="flex items-center gap-3 px-3 py-3"><span className="grid size-10 shrink-0 place-items-center rounded-full bg-emerald-100 font-semibold text-emerald-700">{(perfil.full_name||"U").charAt(0).toUpperCase()}</span><div className="min-w-0"><p className="break-words text-sm font-semibold">{perfil.full_name}</p><p className="break-all text-xs text-(--ui-muted)">{user.email}</p><p className="text-xs text-(--ui-muted)">{esPlatformAdmin?"Administrador de plataforma":nombreRol(perfil.role)}</p></div></div>
      <div className="border-t border-(--ui-border) pt-1">
        {esPlatformAdmin&&<Link href="/superadmin" aria-current={pathname==="/superadmin"?"page":undefined} onClick={()=>setOpen(false)} className="mb-1 flex min-h-11 w-full items-center gap-3 rounded-lg border border-(--ui-success)/40 bg-(--ui-success-bg) px-3 py-2 text-sm font-bold tracking-wide text-(--ui-success) hover:border-(--ui-success) hover:brightness-95 focus-visible:outline-2 focus-visible:outline-emerald-600"><Icon name="shield"/><span>SUPERADMIN</span></Link>}
        <button className={item} onClick={()=>show("profile")}><Icon name="person"/>Mi perfil</button>
        <button className={item} onClick={()=>show("security")}><Icon name="shield"/>Seguridad y acceso</button>
        {canAccessModule("settings")&&<Link href="/configuracion" className={item} onClick={()=>setOpen(false)}><Icon name="settings"/>Configuración</Link>}
        {currentPlan&&(canAccessModule("plan")?<Link href="/plan" className={item} onClick={()=>setOpen(false)}><Icon name="plan"/>{currentPlan}</Link>:<div className="flex min-h-11 items-center gap-3 px-3 py-2 text-sm text-(--ui-muted)"><Icon name="plan"/>{currentPlan}</div>)}
        <button className={item} onClick={()=>selectTheme(nextTheme[theme])} title={"Cambiar a "+themeLabels[nextTheme[theme]]}><Icon name={theme}/>Apariencia<span className="ml-auto text-xs text-(--ui-muted)">{themeLabels[theme]}</span></button>
      </div>
      <div className="mt-1 border-t border-(--ui-border) pt-1">
        <button type="button" className={item+" text-(--ui-error) disabled:opacity-50"} disabled={cerrandoSesion} onClick={()=>{setOpen(false);void onLogout();}}><Icon name="logout"/>Cerrar sesión</button>
      </div>
    </div>}
    {accountReady&&modal==="profile"&&<Profile onClose={closeModal}/>}
    {accountReady&&modal==="security"&&<Security onClose={closeModal}/>}
  </div>;
}
