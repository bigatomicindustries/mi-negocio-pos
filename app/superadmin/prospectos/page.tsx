"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import CrmModal from "@/components/crm/CrmModal";

const estados = {
  nuevo: "Nuevo",
  contactado: "Contactado",
  demo_agendada: "Demo agendada",
  en_negociacion: "En negociación",
  convertido: "Convertido",
  descartado: "Descartado",
} as const;
const prioridades = { baja: "Baja", media: "Media", alta: "Alta" } as const;
const tiposActividad = {
  llamada: "Llamada",
  whatsapp: "WhatsApp",
  correo: "Correo",
  reunion: "Reunión",
  nota: "Nota",
  seguimiento: "Seguimiento",
  otro: "Otro",
} as const;
const medios = { whatsapp: "WhatsApp", llamada: "Llamada", correo: "Correo", reunion: "Reunión", otro: "Otro" } as const;
type Medio = keyof typeof medios;
type ActivityMode = "nota" | "interaccion" | "seguimiento";

type Estado = keyof typeof estados;
type Prioridad = keyof typeof prioridades;
type TipoActividad = keyof typeof tiposActividad;
type Fuente = "demo" | "lead";
type AgendaFiltro = "todos" | "pendientes" | "vencidos" | "hoy" | "proximos" | "sin_fecha";

type Prospecto = {
  id: string;
  fuente: Fuente;
  origen: string;
  nombre: string | null;
  negocio: string | null;
  whatsapp: string | null;
  email: string | null;
  comentarios: string | null;
  estado: string;
  crm_notas: string | null;
  created_at: string;
  updated_at: string;
  crm_prioridad: Prioridad;
  crm_proximo_contacto: string | null;
  registros: number;
  primer_registro: string;
  ultimo_registro: string;
};
type Actividad = {
  id: string;
  tipo: TipoActividad | "registro";
  fuente: Fuente;
  clase: "registro" | "actividad";
  detalle: string;
  titulo: string | null;
  fecha_seguimiento: string | null;
  medio_seguimiento: Medio | null;
  created_at: string;
};
type Resumen = { total: number; vencidos: number; hoy: number; sinFecha: number };

const pageSize = 50;
const timezone = "America/Mexico_City";

function hoyMexico() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find(p => p.type === type)?.value ?? "";
  return part("year") + "-" + part("month") + "-" + part("day");
}
function sumarDias(fecha: string, dias: number) {
  const date = new Date(fecha + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + dias);
  return date.toISOString().slice(0, 10);
}
function fechaCorta(fecha: string) {
  return new Date(fecha + "T12:00:00Z").toLocaleDateString("es-MX", {
    timeZone: timezone, day: "numeric", month: "short", year: "numeric",
  });
}
function fechaHora(fecha: string) {
  return new Date(fecha).toLocaleString("es-MX", {
    timeZone: timezone, dateStyle: "medium", timeStyle: "short",
  });
}
function fechaRegistro(fecha: string | null) {
  if (!fecha) return "—";
  const date = new Date(fecha);
  if (!Number.isFinite(date.getTime())) return "—";
  return date.toLocaleDateString("es-MX", {
    timeZone: timezone, day: "numeric", month: "short", year: "numeric",
  });
}
function etiquetaAgenda(fecha: string | null, hoy: string) {
  if (!fecha) return "Sin fecha";
  if (fecha < hoy) return "Vencido";
  if (fecha === hoy) return "Hoy";
  return fechaCorta(fecha);
}
function whatsappUrl(value: string | null) {
  const digits = (value ?? "").replace(/\D/g, "");
  const phone = digits.length === 10 ? "52" + digits : /^52\d{10}$/.test(digits) ? digits : null;
  return phone
    ? "https://wa.me/" + phone + "?text=" + encodeURIComponent("Hola, te contacto de Mi Negocio para dar seguimiento a tu solicitud.")
    : null;
}
function etiquetaEstado(value: string) {
  return estados[value as Estado] ?? value;
}
function etiquetaPrioridad(value: Prioridad) {
  return prioridades[value] ?? value;
}

type RegistroContexto = {
  consentimiento?: boolean; pais?: string | null; estado?: string | null; ciudad?: string | null;
  dispositivo?: string | null; sistema?: string | null; navegador?: string | null; idioma?: string | null;
  pagina?: string; segundos?: number | null;
  visitas?: {fecha:string; pagina:string; segundos:number|null}[];
};
function fechaExacta(value:string) {
  const date=new Date(value);
  return Number.isFinite(date.getTime())?date.toLocaleString("es-MX",{timeZone:timezone,year:"numeric",month:"short",day:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit"}):"No disponible";
}
function duracion(value:number|null|undefined) {
  if(typeof value!=="number"||!Number.isFinite(value)||value<0)return "No disponible";
  const n=Math.round(value),h=Math.floor(n/3600),m=Math.floor(n%3600/60),sec=n%60;
  return [h?h+" h":"",m?m+" min":"",sec+" s"].filter(Boolean).join(" ");
}
function paisNombre(code:string|null|undefined) {
  if(!code)return "No disponible";
  try{return new Intl.DisplayNames(["es-MX"],{type:"region"}).of(code)||code;}catch{return code;}
}
function estadoNombre(pais:string|null|undefined,estado:string|null|undefined) {
  if(!estado)return "No disponible";
  const mx:Record<string,string>={AGU:"Aguascalientes",BCN:"Baja California",BCS:"Baja California Sur",CAM:"Campeche",CHP:"Chiapas",CHH:"Chihuahua",CMX:"Ciudad de México",COA:"Coahuila",COL:"Colima",DUR:"Durango",GUA:"Guanajuato",GRO:"Guerrero",HID:"Hidalgo",JAL:"Jalisco",MEX:"Estado de México",MIC:"Michoacán",MOR:"Morelos",NAY:"Nayarit",NLE:"Nuevo León",OAX:"Oaxaca",PUE:"Puebla",QUE:"Querétaro",ROO:"Quintana Roo",SLP:"San Luis Potosí",SIN:"Sinaloa",SON:"Sonora",TAB:"Tabasco",TAM:"Tamaulipas",TLA:"Tlaxcala",VER:"Veracruz",YUC:"Yucatán",ZAC:"Zacatecas"};
  return pais==="MX"?mx[estado.replace(/^MX-/,"")]||estado:estado;
}
function ProspectRegistration({prospecto}:{prospecto:Prospecto}) {
  const [context,setContext]=useState<RegistroContexto|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState(false);
  useEffect(()=>{
    let cancelled=false;
    async function load(){
      try{
        const {data,error:err}=await supabase.from(prospecto.fuente==="demo"?"demo_requests":"leads").select("contexto_registro").eq("id",prospecto.id).maybeSingle();
        if(cancelled)return;
        if(err||!data){setError(true);return;}
        const value=data.contexto_registro as RegistroContexto|null;
        setContext(value?.consentimiento===true?value:null);
      }catch{if(!cancelled)setError(true);}
      finally{if(!cancelled)setLoading(false);}
    }
    void load();
    return ()=>{cancelled=true;};
  },[prospecto.fuente,prospecto.id]);
  const fields=[
    ["Fecha y hora de registro (CDMX)",fechaExacta(prospecto.created_at)],
    ["País aproximado",paisNombre(context?.pais)],
    ["Estado / región",estadoNombre(context?.pais,context?.estado)],
    ["Ciudad aproximada",context?.ciudad],
    ["Dispositivo",context?.dispositivo],["Sistema operativo",context?.sistema],
    ["Navegador",context?.navegador],["Idioma",context?.idioma],
    ["Tiempo visible hasta el registro",duracion(context?.segundos)],
  ];
  return <section aria-label="Datos del registro" className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:p-5">
    <h3 className="text-lg font-bold text-slate-900">Datos del registro</h3>
    {loading&&<p role="status" className="text-sm text-slate-500">Consultando información del registro…</p>}
    {error&&<p role="alert" className="text-sm text-amber-800">No se pudo consultar la información técnica.</p>}
    {!loading&&!error&&!context&&<p className="text-sm text-slate-500">No se recopilaron datos técnicos para esta solicitud o el visitante no autorizó compartirlos.</p>}
    <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{fields.map(([label,value])=><div key={label} className="rounded-xl border border-slate-200 bg-white p-3"><dt className="text-xs font-medium text-slate-500">{label}</dt><dd className="mt-1 break-words text-sm font-semibold text-slate-900">{value||"No disponible"}</dd></div>)}</dl>
    {context&&<p className="text-xs text-slate-500">Ubicación inferida por la red; dispositivo y navegador estimados. El tiempo se mide únicamente con la página visible y el permiso de medición activo.</p>}
    <div className="border-t border-slate-200 pt-4">
      <h4 className="font-bold text-slate-900">Visitas anteriores</h4>
      <p className="mt-1 text-xs text-slate-500">Últimas 20 visitas compartidas de los últimos 30 días en el mismo navegador. No identifica a una persona en otros dispositivos.</p>
      {!loading&&!error&&(context?.visitas?.length?<ol className="mt-3 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">{context.visitas.map((visit,i)=><li key={visit.fecha+"-"+i} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"><div><p className="font-semibold">{visit.pagina==="/"?"Landing": "Formulario"}</p><time dateTime={visit.fecha} className="text-xs text-slate-500">{fechaExacta(visit.fecha)}</time></div><span className="font-medium text-slate-700">{duracion(visit.segundos)}</span></li>)}</ol>:<p className="mt-3 text-sm text-slate-500">No hay visitas anteriores compartidas.</p>)}
    </div>
  </section>;
}

export default function ProspectosPage() {
  const router = useRouter();
  const { cargando: authLoading, esPlatformAdmin } = useAuth();

  const [hoy, setHoy] = useState(hoyMexico);
  const [rows, setRows] = useState<Prospecto[]>([]);
  const [linkedKeys, setLinkedKeys] = useState<Set<string>>(() => new Set());
  const [linkListError, setLinkListError] = useState("");
  const [openingOpportunity, setOpeningOpportunity] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [source, setSource] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [agendaFilter, setAgendaFilter] = useState<AgendaFiltro>("todos");
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<Resumen>({ total: 0, vencidos: 0, hoy: 0, sinFecha: 0 });
  const [summaryError, setSummaryError] = useState("");
  const [selected, setSelected] = useState<Prospecto | null>(null);
  const [editStatus, setEditStatus] = useState<Estado>("nuevo");
  const [editPriority, setEditPriority] = useState<Prioridad>("media");
  const [nextContact, setNextContact] = useState("");
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);

  const [activities, setActivities] = useState<Actividad[]>([]);
  const [activitiesLoading, setActivitiesLoading] = useState(false);
  const [activityPage, setActivityPage] = useState(0);
  const [activityTotal, setActivityTotal] = useState(0);
  const [activitiesError, setActivitiesError] = useState("");
  const [activityMode, setActivityMode] = useState<ActivityMode>("nota");
  const [activityChannel, setActivityChannel] = useState<Medio | "">("");
  const [activityTitle, setActivityTitle] = useState("");
  const [activityDue, setActivityDue] = useState("");
  const [activityText, setActivityText] = useState("");
  const pendingSave = useRef(false);
  const [activityNotice, setActivityNotice] = useState("");
  const [activityRevision, setActivityRevision] = useState(0);

  const reload = useCallback(() => {
    setHoy(hoyMexico());
    setRevision(value => value + 1);
  }, []);

  useEffect(() => {
    if (!authLoading && !esPlatformAdmin) router.replace("/");
  }, [authLoading, esPlatformAdmin, router]);

  useEffect(() => {
    if (authLoading || !esPlatformAdmin) return;
    let cancelled = false;
    async function loadSummary() {
      const base = () => supabase.from("crm_prospectos_unicos").select("id", { count: "exact", head: true });
      const [all, overdue, today, undated] = await Promise.all([
        base(),
        base().lt("crm_proximo_contacto", hoy),
        base().eq("crm_proximo_contacto", hoy),
        base().is("crm_proximo_contacto", null),
      ]);
      if (cancelled) return;
      if (all.error || overdue.error || today.error || undated.error) {
        setSummaryError("No se pudo actualizar el resumen de seguimiento.");
        return;
      }
      setSummaryError("");
      setSummary({
        total: all.count ?? 0,
        vencidos: overdue.count ?? 0,
        hoy: today.count ?? 0,
        sinFecha: undated.count ?? 0,
      });
    }
    void loadSummary();
    return () => { cancelled = true; };
  }, [authLoading, esPlatformAdmin, hoy, revision]);

  useEffect(() => {
    if (authLoading || !esPlatformAdmin) return;
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError("");
      let request = supabase.from("crm_prospectos_unicos").select("*", { count: "exact" });
      if (status) request = request.eq("estado", status);
      if (source) request = request.eq("fuente", source);
      if (priorityFilter) request = request.eq("crm_prioridad", priorityFilter);
      if (agendaFilter === "pendientes") request = request.lte("crm_proximo_contacto", hoy);
      if (agendaFilter === "vencidos") request = request.lt("crm_proximo_contacto", hoy);
      if (agendaFilter === "hoy") request = request.eq("crm_proximo_contacto", hoy);
      if (agendaFilter === "proximos") request = request.gte("crm_proximo_contacto", hoy).lte("crm_proximo_contacto", sumarDias(hoy, 7));
      if (agendaFilter === "sin_fecha") request = request.is("crm_proximo_contacto", null);
      // Escapar operadores de PostgREST para que el buscador no cambie la consulta.
      const term = query.trim().replace(/[^\p{L}\p{N}\s@.+_-]/gu, " ").trim()
        .replace(/_/g, "\\_").slice(0, 100);
      if (term) request = request.or(["nombre", "negocio", "whatsapp", "email"]
        .map(field => field + ".ilike.%" + term + "%").join(","));
      const { data, error: err, count } = await request
        .order("crm_proximo_contacto", { ascending: true, nullsFirst: false })
        .order("ultimo_registro", { ascending: false })
        .order("fuente").order("id")
        .range(page * pageSize, (page + 1) * pageSize - 1);
      if (cancelled) return;
      if (err) {
        setError("No se pudieron cargar los prospectos: " + err.message);
        setRows([]); setTotal(0);
      } else {
        const prospectos = (data ?? []) as Prospecto[];
        const demos = prospectos.filter(p => p.fuente === "demo").map(p => p.id);
        const leads = prospectos.filter(p => p.fuente === "lead").map(p => p.id);
        const [demoLinks, leadLinks] = await Promise.all([
          demos.length ? supabase.from("crm_prospecto_contactos").select("demo_request_id").in("demo_request_id", demos)
            : Promise.resolve({ data: [] as { demo_request_id: string | null }[], error: null }),
          leads.length ? supabase.from("crm_prospecto_contactos").select("lead_id").in("lead_id", leads)
            : Promise.resolve({ data: [] as { lead_id: string | null }[], error: null }),
        ]);
        if (cancelled) return;
        if (demoLinks.error || leadLinks.error) {
          setLinkedKeys(new Set());
          setLinkListError("No se pudo consultar qué prospectos tienen contacto vinculado.");
        } else {
          setLinkListError("");
          setLinkedKeys(new Set([
            ...(demoLinks.data ?? []).filter(v => v.demo_request_id).map(v => "demo:" + v.demo_request_id),
            ...(leadLinks.data ?? []).filter(v => v.lead_id).map(v => "lead:" + v.lead_id),
          ]));
        }
        setRows(prospectos);
        setTotal(count ?? 0);
      }
      setLoading(false);
    }
    void load();
    return () => { cancelled = true; };
  }, [authLoading, esPlatformAdmin, query, status, source, priorityFilter, agendaFilter, hoy, page, revision]);

  useEffect(() => {
    if (!selected || authLoading || !esPlatformAdmin) return;
    let cancelled = false;
    const prospect = selected;
    async function loadActivities() {
      setActivitiesLoading(true);
      setActivitiesError("");
      const { data, error: err, count } = await supabase.from("crm_prospectos_historial")
        .select("id, fuente, clase, tipo, detalle, created_at, titulo, fecha_seguimiento, medio_seguimiento", {count: "exact"})
        .eq("principal_fuente", prospect.fuente).eq("principal_id", prospect.id)
        .order("created_at", { ascending: false }).order("clase").order("fuente").order("id")
        .range(activityPage * 50, (activityPage + 1) * 50 - 1);
      if (cancelled) return;
      if (err) {
        setActivitiesError("No se pudo cargar el historial: " + err.message);
        setActivities([]);
      } else {
        setActivities((data ?? []) as Actividad[]);
        setActivityTotal(count ?? 0);
      }
      setActivitiesLoading(false);
    }
    void loadActivities();
    return () => { cancelled = true; };
  }, [selected, authLoading, esPlatformAdmin, activityRevision, activityPage]);

  useEffect(() => {
    if (authLoading || !esPlatformAdmin) return;
    const params = new URLSearchParams(window.location.search);
    const fuente = params.get("fuente");
    const id = params.get("id");
    if ((fuente !== "demo" && fuente !== "lead") || !id ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return;
    let cancelled = false;
    async function openLinkedProspect() {
      const { data: member, error: memberError } = await supabase.from("crm_prospectos_miembros")
        .select("principal_id,principal_fuente").eq("fuente", fuente).eq("id", id).maybeSingle();
      if (cancelled) return;
      if (memberError || !member) {
        setError(memberError?.message || "No se encontró la solicitud vinculada.");
        return;
      }
      const { data, error: err } = await supabase.from("crm_prospectos_unicos")
        .select("*").eq("fuente", member.principal_fuente).eq("id", member.principal_id).maybeSingle();
      if (cancelled) return;
      if (err || !data) {
        setError(err?.message || "No se encontró la solicitud vinculada.");
        return;
      }
      open(data as Prospecto);
    }
    void openLinkedProspect();
    return () => { cancelled = true; };
  }, [authLoading, esPlatformAdmin]);

  function changeAgenda(value: AgendaFiltro) {
    setAgendaFilter(value);
    setPage(0);
  }

  async function openOpportunity(p: Prospecto) {
    const key = p.fuente + ":" + p.id;
    if (openingOpportunity) return;
    if (!linkedKeys.has(key)) {
      open(p);
      setLinkListError("Primero vincula este prospecto con un contacto desde su ficha de seguimiento; después podrás crear la oportunidad.");
      return;
    }
    setOpeningOpportunity(key);
    setLinkListError("");
    const foreignKey = p.fuente === "demo" ? "demo_request_id" : "lead_id";
    const { data, error: relationError } = await supabase.from("crm_prospecto_contactos")
      .select("contacto_id").eq(foreignKey, p.id).maybeSingle();
    if (relationError || !data?.contacto_id) {
      setLinkListError("No se pudo obtener el contacto vinculado. Actualiza la página y vuelve a intentarlo.");
    } else {
      router.push("/superadmin/oportunidades?contacto=" + encodeURIComponent(data.contacto_id));
    }
    setOpeningOpportunity(null);
  }

  function open(p: Prospecto) {
    setSelected(p);
    setEditStatus(p.estado in estados ? p.estado as Estado : "nuevo");
    setEditPriority(p.crm_prioridad in prioridades ? p.crm_prioridad : "media");
    setNextContact(p.crm_proximo_contacto ?? "");
    setEditError("");
    setActivityNotice("");
    setActivitiesError("");
    setActivities([]);
    setActivityPage(0);
    setActivityTotal(0);
    resetActivity();
    setNotice("");
  }

  function resetActivity() {
    setActivityMode("nota");
    setActivityChannel("");
    setActivityTitle("");
    setActivityDue("");
    setActivityText("");
  }

  const metadataDirty = Boolean(selected && (
    editStatus !== (selected.estado in estados ? selected.estado : "nuevo") ||
    editPriority !== (selected.crm_prioridad in prioridades ? selected.crm_prioridad : "media") ||
    nextContact !== (selected.crm_proximo_contacto ?? "")
  ));
  const activityDirty = activityMode !== "nota" || activityChannel !== "" ||
    activityTitle !== "" || activityText !== "" || activityDue !== "";
  const followupDirty = metadataDirty || activityDirty;
  const selectedWhatsappUrl = selected ? whatsappUrl(selected.whatsapp) : null;
  const canRegister = activityMode === "seguimiento"
    ? Boolean(activityTitle.trim() && activityDue)
    : Boolean(activityText.trim() && (activityMode !== "interaccion" || activityChannel));

  async function save(registerActivity: boolean) {
    if (!selected || pendingSave.current || !esPlatformAdmin) return;
    if (registerActivity && !canRegister) return;
    if (!registerActivity && !metadataDirty) return;
    const type = registerActivity ? activityMode === "interaccion" ? activityChannel : activityMode : null;
    const due = registerActivity && activityMode === "seguimiento" ? activityDue : nextContact;
    const detail = activityText.trim() || (activityMode === "seguimiento" ? activityTitle.trim() : "");
    pendingSave.current = true;
    setSaving(true);
    setEditError("");
    setActivityNotice("");
    try {
      const { data, error: err } = await supabase.rpc("crm_guardar_actividad_prospecto", {
        p_fuente: selected.fuente, p_id: selected.id, p_estado: editStatus,
        p_notas: selected.crm_notas, p_prioridad: editPriority,
        p_proximo_contacto: due || null, p_updated_at: selected.updated_at,
        p_tipo: type, p_titulo: registerActivity ? activityTitle.trim() || null : null,
        p_detalle: registerActivity ? detail : null,
        p_medio: registerActivity && activityMode === "seguimiento" ? activityChannel || null : null,
      });
      if (err) { setEditError(err.message); return; }
      if (typeof data !== "string" || !data) {
        setEditError("No se pudo confirmar el guardado. Cierra y vuelve a abrir la ficha antes de reintentar.");
        return;
      }
      setSelected({...selected, estado: editStatus, crm_prioridad: editPriority,
        crm_proximo_contacto: due || null, updated_at: data});
      setNextContact(due);
      if (registerActivity) {
        resetActivity();
        setActivityPage(0);
        setActivityRevision(value => value + 1);
      }
      setActivityNotice(registerActivity
        ? type === "seguimiento" ? "Seguimiento programado correctamente." : "Actividad registrada en el historial."
        : "Cambios guardados.");
      reload();
    } catch {
      setEditError("No se pudo confirmar el guardado. Verifica el historial antes de reintentar.");
    } finally {
      pendingSave.current = false;
      setSaving(false);
    }
  }

  if (authLoading || !esPlatformAdmin) return null;
  const resumenCards = [
    { label: "Todos los prospectos", count: summary.total, filtro: "todos" as AgendaFiltro, tone: "text-slate-900" },
    { label: "Pendientes (hoy + vencidos)", count: summary.hoy + summary.vencidos, filtro: "pendientes" as AgendaFiltro, tone: "text-amber-700" },
    { label: "Vencidos", count: summary.vencidos, filtro: "vencidos" as AgendaFiltro, tone: "text-red-700" },
    { label: "Sin fecha", count: summary.sinFecha, filtro: "sin_fecha" as AgendaFiltro, tone: "text-slate-600" },
  ];

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-6 sm:px-6">
      <div className="mx-auto max-w-7xl space-y-4">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Seguimiento comercial</h1>
            <p className="mt-2 text-slate-500">Prioriza contactos, organiza tu agenda y registra cada interacción.</p>
          </div>
          <button type="button" onClick={reload} className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">Actualizar</button>
        </header>

        <section aria-label="Resumen de seguimiento" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {resumenCards.map(card => (
            <button key={card.filtro} type="button" onClick={() => changeAgenda(card.filtro)}
              aria-pressed={agendaFilter === card.filtro}
              className={"rounded-2xl border bg-white p-3 text-left transition hover:border-green-500 " +
                (agendaFilter === card.filtro ? "border-green-600 ring-1 ring-green-600" : "border-slate-200")}>
              <p className="text-sm text-slate-500">{card.label}</p>
              <p className={"mt-1 text-2xl font-bold " + card.tone}>{card.count}</p>
            </button>
          ))}
        </section>
        {summaryError && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">{summaryError}</p>}
        {linkListError && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">{linkListError}</p>}

        <section aria-label="Filtros de prospectos" className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-6">
          <label className="text-sm font-medium text-slate-700 lg:col-span-2">Buscar
            <input value={query} onChange={e => { setQuery(e.target.value); setPage(0); }}
              placeholder="Nombre, negocio o contacto" className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100" />
          </label>
          <label className="text-sm font-medium text-slate-700">Estado
            <select value={status} onChange={e => { setStatus(e.target.value); setPage(0); }} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100">
              <option value="">Todos</option>
              {Object.entries(estados).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700">Fuente
            <select value={source} onChange={e => { setSource(e.target.value); setPage(0); }} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100">
              <option value="">Todas</option><option value="demo">Solicitud rápida</option><option value="lead">Formulario completo</option>
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700">Prioridad
            <select value={priorityFilter} onChange={e => { setPriorityFilter(e.target.value); setPage(0); }} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100">
              <option value="">Todas</option>
              {Object.entries(prioridades).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700">Agenda
            <select value={agendaFilter} onChange={e => changeAgenda(e.target.value as AgendaFiltro)} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100">
              <option value="todos">Todos</option><option value="pendientes">Pendientes</option>
              <option value="vencidos">Vencidos</option><option value="hoy">Hoy</option>
              <option value="proximos">Próximos 7 días</option><option value="sin_fecha">Sin fecha</option>
            </select>
          </label>
        </section>

        {notice && <p role="status" className="rounded-xl bg-green-50 p-4 text-green-800">{notice}</p>}
        {error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-800">{error}</p>}
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm" aria-label="Lista de prospectos">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-2 py-2.5">
            <h2 className="font-bold text-slate-900">Prospectos</h2>
            <p className="text-sm text-slate-500">{loading ? "Cargando…" : total + " resultados"}</p>
          </div>
          {loading ? <p className="p-8 text-slate-500">Cargando prospectos…</p> : !error && rows.length === 0
            ? <p className="p-8 text-slate-500">No hay prospectos con estos filtros.</p>
            : !error && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>{["Prospecto", "Contacto", "Estado", "Prioridad", "Fecha de registro", "Próximo contacto", "Fuente", "Acciones"].map(h => <th key={h} scope="col" className={"whitespace-nowrap px-2 py-2.5 " + (h === "Acciones" ? "sticky right-0 z-10 bg-slate-50" : "")}>{h}</th>)}</tr>
                  </thead>
                  <tbody>{rows.map(p => {
                    const agendaLabel = etiquetaAgenda(p.crm_proximo_contacto, hoy);
                    const overdue = p.crm_proximo_contacto !== null && p.crm_proximo_contacto < hoy;
                    return <tr key={p.fuente + ":" + p.id} className="cursor-pointer border-t border-slate-100 transition hover:bg-slate-50" onClick={event=>{
                      if(event.defaultPrevented||(event.target instanceof Element&&event.target.closest("a,button,input,select,textarea,label")))return;
                      open(p);
                    }}>
                      <td className="px-2 py-2.5"><button type="button" onClick={()=>open(p)} aria-label={"Ver ficha de "+(p.negocio||p.nombre||"solicitud de demo")} className="text-left font-semibold text-slate-900 hover:text-emerald-700 focus-visible:outline-2 focus-visible:outline-emerald-600">{p.negocio || p.nombre || "Solicitud de demo"}</button><p className="text-xs text-slate-500">{p.nombre || "Sin nombre"}</p></td>
                      <td className="max-w-[180px] px-2 py-2.5 text-slate-600"><p>{p.whatsapp || "—"}</p><p className="break-all">{p.email || ""}</p>
                        {linkedKeys.has(p.fuente + ":" + p.id) && <span className="mt-1 inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">Contacto vinculado</span>}
                      </td>
                      <td className="px-2 py-2.5"><span className="whitespace-nowrap rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-700">{etiquetaEstado(p.estado)}</span></td>
                      <td className="px-2 py-2.5"><span className={"whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold " + (p.crm_prioridad === "alta" ? "bg-red-50 text-red-700" : p.crm_prioridad === "media" ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600")}>{etiquetaPrioridad(p.crm_prioridad)}</span></td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-slate-600">{fechaRegistro(p.primer_registro)}</td>
                      <td className={"whitespace-nowrap px-2 py-2.5 font-medium " + (overdue ? "text-red-700" : "text-slate-600")}>{agendaLabel}</td>
                      <td className="px-2 py-2.5 text-slate-600">{p.fuente === "demo" ? "Landing" : p.origen}</td>
                      <td className="sticky right-0 bg-white px-2 py-2.5 shadow-[-2px_0_6px_rgba(15,23,42,0.06)]"><div className="flex gap-2">
                        <button type="button" disabled={Boolean(openingOpportunity)} onClick={() => void openOpportunity(p)} className="whitespace-nowrap rounded-lg bg-emerald-50 px-3 py-2 font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50">{openingOpportunity === p.fuente + ":" + p.id ? "Abriendo…" : "+ Oportunidad"}</button>
                      </div></td>
                    </tr>;
                  })}</tbody>
                </table>
              </div>
            )}
          <div className="flex items-center justify-between border-t border-slate-100 p-4 text-sm text-slate-600">
            <button type="button" disabled={page === 0 || loading} onClick={() => setPage(v => v - 1)} className="rounded-lg border border-slate-200 px-3 py-2 disabled:opacity-40">Anterior</button>
            <span>Página {page + 1} de {Math.max(1, Math.ceil(total / pageSize))}</span>
            <button type="button" disabled={loading || (page + 1) * pageSize >= total} onClick={() => setPage(v => v + 1)} className="rounded-lg border border-slate-200 px-3 py-2 disabled:opacity-40">Siguiente</button>
          </div>
        </section>

        {selected && <CrmModal
          open={true}
          title={selected.negocio || selected.nombre || "Solicitud de demo"}
          titleActions={selectedWhatsappUrl && <a href={selectedWhatsappUrl} target="_blank" rel="noopener noreferrer" aria-label="Abrir conversación de WhatsApp con el prospecto" className="shrink-0 rounded-lg bg-green-50 px-3 py-2 text-sm font-semibold text-green-700 transition-colors hover:bg-green-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600">WhatsApp</a>}
          description={`${selected.whatsapp || "Sin WhatsApp"} · ${selected.email || "Sin correo"} · ${selected.registros} ${selected.registros === 1 ? "registro" : "registros"}`}
          onClose={() => { if (!saving && (!followupDirty || window.confirm("Hay cambios sin guardar. ¿Quieres descartarlos?"))) setSelected(null); }}
          busy={saving}
          backdropDismiss={{ dirty: followupDirty }}
          afterCloseActions={
            <button type="button" disabled={saving || !metadataDirty} onClick={() => void save(false)}
              aria-busy={saving}
              className="shrink-0 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-50">
              Guardar
            </button>
          }
          size="drawer"
        >
          {selected.comentarios && <p className="whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{selected.comentarios}</p>}
          <div className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
              <div className="min-w-0 flex-1 basis-40 text-sm text-slate-600">
                <p className="font-semibold text-slate-700">Próximo contacto</p>
                <div className="mt-1 flex min-h-10 flex-wrap items-center gap-2">
                  <strong className="text-slate-900">{nextContact ? fechaCorta(nextContact) : "Sin fecha"}</strong>
                  {nextContact && <button type="button" disabled={saving} onClick={() => setNextContact("")} className="text-xs font-semibold text-slate-500 underline hover:text-slate-800 disabled:opacity-50">Quitar fecha</button>}
                </div>
              </div>
              <div className="ml-auto grid w-full max-w-sm grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] gap-3">
                <label className="block min-w-0 text-sm font-semibold text-slate-700">Prioridad
                  <select value={editPriority} disabled={saving} onChange={e => setEditPriority(e.target.value as Prioridad)} className="mt-1 block min-h-10 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100 disabled:opacity-50">
                    {Object.entries(prioridades).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                <label className="block min-w-0 text-sm font-semibold text-slate-700">Estado comercial
                  <select value={editStatus} disabled={saving} onChange={e => setEditStatus(e.target.value as Estado)} className="mt-1 block min-h-10 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100 disabled:opacity-50">
                    {Object.entries(estados).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
              </div>
            </div>
          </div>
          <section aria-label="Registrar actividad" className="min-w-0 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:p-5">
            <h3 className="text-lg font-bold text-slate-900">Registrar actividad</h3>
            <p className="mt-1 text-xs text-slate-500">Agrega una nota, registra una interacción o programa un seguimiento para este prospecto.</p>
            <form className="mt-4 space-y-3" onSubmit={e => { e.preventDefault(); void save(true); }}>
              <fieldset disabled={saving} className="min-w-0 space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-sm font-semibold">Tipo de actividad
                    <select value={activityMode} onChange={e => { const mode=e.target.value as ActivityMode; setActivityMode(mode); setActivityChannel(""); setActivityDue(""); setEditError(""); setActivityNotice(""); }} className="mt-1 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100">
                      <option value="nota">Nota</option><option value="interaccion">Interacción</option><option value="seguimiento">Seguimiento</option>
                    </select>
                  </label>
                  <label className="block text-sm font-semibold">Tipo de interacción
                    <select value={activityChannel} disabled={activityMode==="nota" || saving} required={activityMode==="interaccion"} onChange={e => setActivityChannel(e.target.value as Medio | "")} className="mt-1 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100 disabled:bg-slate-100 disabled:text-slate-500">
                      <option value="">{activityMode==="nota"?"No aplica":activityMode==="seguimiento"?"Sin especificar (opcional)":"Selecciona una interacción"}</option>
                      {Object.entries(medios).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </label>
                </div>
                <label className="block text-sm font-semibold">Título{activityMode==="seguimiento"?"":" (opcional)"}
                  <input value={activityTitle} onChange={e => setActivityTitle(e.target.value)} maxLength={240} required={activityMode==="seguimiento"} placeholder={activityMode==="seguimiento"?"Ej. Confirmar propuesta":"Ej. Consulta del cliente"} className="mt-1 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100"/>
                </label>
                {activityMode==="seguimiento" && <label className="block text-sm font-semibold">Fecha de seguimiento (hora de México)
                  <input type="date" value={activityDue} onChange={e => setActivityDue(e.target.value)} required className="mt-1 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100"/>
                  <span className="mt-1 block text-xs font-normal text-slate-500">Esta fecha actualizará el próximo contacto en la agenda.</span>
                </label>}
                <label className="block text-sm font-semibold">Descripción{activityMode==="seguimiento"?" (opcional)":""}
                  <textarea value={activityText} onChange={e => setActivityText(e.target.value)} maxLength={2000} rows={3} required={activityMode!=="seguimiento"} placeholder="¿Qué ocurrió y cuál es el siguiente paso?" className="mt-1 block w-full rounded-xl border border-slate-200 bg-white p-3 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100"/>
                </label>
                <div className="flex justify-end">
                  <button type="submit" disabled={saving || !canRegister} className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">{saving?"Guardando…":activityMode==="seguimiento"?"Programar seguimiento":"Registrar actividad"}</button>
                </div>
              </fieldset>
            </form>
          </section>
          {editError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{editError}</p>}
          {activityNotice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{activityNotice}</p>}
          {selected.crm_notas?.trim() && <section className="rounded-xl border border-slate-200 bg-white p-4"><h3 className="text-sm font-semibold">Notas internas anteriores</h3><p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-700">{selected.crm_notas}</p></section>}
          <ProspectRegistration key={"registro:"+selected.fuente+":"+selected.id} prospecto={selected}/>
          <div className="border-t border-slate-100 pt-5">
            <h3 className="text-lg font-bold text-slate-900">Historial de actividades</h3>
            <p className="mt-1 text-xs text-slate-500">Registros de solicitudes e interacciones comerciales, del más reciente al más antiguo.</p>
            {activitiesLoading ? <p className="mt-4 text-sm text-slate-500">Cargando historial…</p>
              : activitiesError ? <p role="alert" className="mt-4 text-sm text-red-700">{activitiesError}</p>
              : activities.length === 0 ? <p className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-500">Todavía no hay actividades registradas.</p>
              : <ol className="mt-4 space-y-3">{activities.map(activity => (
                <li key={activity.clase + ":" + activity.fuente + ":" + activity.id} className="rounded-xl border border-slate-200 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-sm text-slate-900">{activity.tipo === "registro" ? "Solicitud registrada" : activity.tipo === "nota" || activity.tipo === "seguimiento" ? tiposActividad[activity.tipo] : "Interacción · " + (tiposActividad[activity.tipo] ?? activity.tipo)}</strong>
                    <time dateTime={activity.created_at} className="text-xs text-slate-500">{fechaExacta(activity.created_at)}</time>
                  </div>
                  {activity.titulo && <p className="mt-2 break-words text-sm font-semibold text-slate-900">{activity.titulo}</p>}
                  {activity.fecha_seguimiento && <p className="mt-1 text-xs font-medium text-emerald-700">Programado: {fechaCorta(activity.fecha_seguimiento)}{activity.medio_seguimiento ? " · "+medios[activity.medio_seguimiento] : ""}</p>}
                  {activity.detalle !== activity.titulo && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-700">{activity.detalle}</p>}
                </li>
              ))}</ol>}
            {!activitiesLoading && !activitiesError && activityTotal > 50 && <div className="mt-4 flex items-center justify-between gap-2 text-sm text-slate-600"><button type="button" disabled={activityPage===0} onClick={()=>setActivityPage(v=>v-1)} className="rounded-lg border border-slate-200 px-3 py-2 disabled:opacity-40">Anterior</button><span>Página {activityPage+1} de {Math.ceil(activityTotal/50)}</span><button type="button" disabled={(activityPage+1)*50>=activityTotal} onClick={()=>setActivityPage(v=>v+1)} className="rounded-lg border border-slate-200 px-3 py-2 disabled:opacity-40">Siguiente</button></div>}
          </div>
        </CrmModal>}
      </div>
    </main>
  );
}
