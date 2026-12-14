import { paymentEnvironment } from "@/lib/mpEnvironment";
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { adminBusiness, liveConnection, listPhysicalTerminals, physicalTerminal, LinkError, uuid } from "@/lib/pointLinkServer";
export const runtime = "nodejs";
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
function failure(e:unknown){return e instanceof LinkError?reply({error:e.message},e.status):reply({error:"No se pudo verificar la vinculación."},503);}
export async function GET(request:Request){
  try {
    const business=await adminBusiness(request);
    const connection=await liveConnection(business);
    const terminals=await listPhysicalTerminals(connection.access_token);
    const {data:assignments,error}=await supabaseAdmin.from("mercadopago_point_assignments").select("branch_id,terminal_id,store_id,pos_id").eq("business_id",business).eq("mercadopago_user_id",connection.mercadopago_user_id);
    if(error)throw new LinkError(503,"No se pudieron consultar las asignaciones.");
    return reply({terminals,total:terminals.length,assignments});
  }catch(e){return failure(e);}
}
export async function POST(request:Request){
  try{
    const business=await adminBusiness(request);
    if (paymentEnvironment() !== "production")
      return reply({error:"Las terminales físicas solo se configuran en producción. Usa la terminal virtual para las pruebas."},403);
    const body=await request.json().catch(()=>null);
    if(!body||typeof body.branchId!=="string"||!uuid.test(body.branchId)||!["link","unlink","enable_pdv"].includes(body.action))return reply({error:"Solicitud inválida."},400);
    if(body.action==="unlink"){
      const {error}=await supabaseAdmin.from("mercadopago_point_assignments").delete().eq("business_id",business).eq("branch_id",body.branchId);
      if(error)throw new LinkError(503,"No se pudo quitar la asignación.");
      return reply({success:true});
    }
    if(!physicalTerminal(body.terminalId))return reply({error:"Selecciona una terminal física."},400);
    const {data:branch,error:be}=await supabaseAdmin.from("branches").select("id").eq("id",body.branchId).eq("business_id",business).eq("active",true).maybeSingle();
    if(be||!branch)throw new LinkError(403,"Sucursal no autorizada.");
    const connection=await liveConnection(business);
    const terminals=await listPhysicalTerminals(connection.access_token);
    const terminal=terminals.find(t=>t.id===body.terminalId);
    if(!terminal)throw new LinkError(404,"La terminal no está disponible en la cuenta autorizada.");
    if(!terminal.store_id||!terminal.pos_id)throw new LinkError(409,"Asocia primero la terminal a una sucursal y caja en Mercado Pago.");
    if (body.action === "enable_pdv") {
      const {data} = await supabaseAdmin.from("mercadopago_point_assignments").select("terminal_id")
        .eq("business_id",business).eq("branch_id",branch.id).eq("terminal_id",terminal.id).maybeSingle();
      if (!data) throw new LinkError(409,"Primero vincula esta terminal a la sucursal.");
      const result = await fetch("https://api.mercadopago.com/terminals/v1/setup", {
        method: "PATCH", headers: {Authorization:"Bearer " + connection.access_token, "Content-Type":"application/json"},
        body: JSON.stringify({terminals:[{id:terminal.id,operating_mode:"PDV"}]}), signal:AbortSignal.timeout(12000)
      });
      if (!result.ok) throw new LinkError(502,"Mercado Pago no confirmó el cambio de modo.");
      return reply({success:true});
    }
    const {error}=await supabaseAdmin.from("mercadopago_point_assignments").upsert({branch_id:branch.id,business_id:business,mercadopago_user_id:connection.mercadopago_user_id,terminal_id:terminal.id,store_id:terminal.store_id,pos_id:terminal.pos_id,updated_at:new Date().toISOString()},{onConflict:"branch_id"});
    if(error)throw new LinkError(error.code==="23505"?409:503,error.code==="23505"?"Esta terminal ya está asignada a otra sucursal. Desvincúlala primero.":"No se pudo guardar la asignación. Actualiza la conexión.");
    return reply({success:true});
  }catch(e){return failure(e);}
}
