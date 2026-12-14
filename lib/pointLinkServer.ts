import "server-only";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { createSupabaseUserClient } from "@/lib/supabaseUser";

import { LinkError, sellerToken } from "./merchantTokenServer";
export { LinkError } from "./merchantTokenServer";
export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function physicalTerminal(id: unknown): id is string {
  return typeof id === "string" && /^[A-Z0-9_]+__[A-Z0-9-]+$/i.test(id) && id.length <= 160 && !/__SBX/i.test(id);
}
export type Terminal = { id: string; pos_id: string | null; store_id: string | null; external_pos_id: string | null; operating_mode: string | null };
export async function adminBusiness(request: Request) {
  const header = request.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) throw new LinkError(401,"Inicia sesión nuevamente.");
  const token = header.slice(7);
  const { data: { user }, error } = await createSupabaseUserClient(token).auth.getUser(token);
  if (error || !user) throw new LinkError(401,"Sesión no válida.");
  const { data: profile, error: pe } = await supabaseAdmin.from("profiles").select("business_id,role,active").eq("id",user.id).maybeSingle();
  if (pe || !profile?.active || profile.role !== "admin" || !profile.business_id) throw new LinkError(403,"Solo administradores pueden vincular terminales.");
  const { data: business, error: be } = await supabaseAdmin.from("businesses").select("active").eq("id",profile.business_id).maybeSingle();
  if (be || !business?.active) throw new LinkError(403,"Negocio no disponible.");
  return String(profile.business_id);
}
export async function liveConnection(businessId: string) {
  const { data, error } = await supabaseAdmin.from("mercadopago_connections").select("mercadopago_user_id,access_token,expires_at,live_mode").eq("business_id",businessId).maybeSingle();
  if (error) throw new LinkError(503,"No se pudo consultar la conexión.");
  if (!data?.live_mode || !data.access_token?.startsWith("APP_USR-")) throw new LinkError(409,"Conecta o renueva la autorización de producción de Mercado Pago.");
  const access_token = await sellerToken(businessId, String(data.mercadopago_user_id));
  return {...data, access_token} as {mercadopago_user_id:string;access_token:string;expires_at:string|null;live_mode:boolean};
}
export async function listPhysicalTerminals(token: string): Promise<Terminal[]> {
  const terminals: Terminal[] = [];
  for (let offset=0;offset<1000;offset+=50) {
    const res=await fetch("https://api.mercadopago.com/terminals/v1/list?limit=50&offset="+offset,{headers:{Authorization:"Bearer "+token},cache:"no-store",signal:AbortSignal.timeout(12000)});
    if (!res.ok) throw new LinkError(res.status===401?409:502,res.status===401?"Renueva la autorización de Mercado Pago.":"Mercado Pago no permitió consultar las terminales. Revisa los permisos de Point.");
    const body=await res.json();
    const page=body?.data?.terminals;
    if (!Array.isArray(page)) throw new LinkError(502,"Respuesta de terminales inválida.");
    const str=(v:unknown)=>typeof v==="string"||typeof v==="number"?String(v):null;
    for(const t of page) if (physicalTerminal(t?.id)) terminals.push({id:t.id,pos_id:str(t.pos_id),store_id:str(t.store_id),external_pos_id:str(t.external_pos_id),operating_mode:str(t.operating_mode)?.toUpperCase()??null});
    if (page.length<50 || (Number.isFinite(body.paging?.total)&&offset+page.length>=body.paging.total)) return terminals;
  }
  throw new LinkError(502,"Demasiadas terminales; consulta con soporte.");
}
