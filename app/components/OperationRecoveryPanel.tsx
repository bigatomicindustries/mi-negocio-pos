"use client";
import type { DurableController } from "@/lib/pos-durable-operation";
import {resultCategories,type ResultCategory} from "@/lib/incomeStatement";
export default function OperationRecoveryPanel({operation,onAcknowledged,onResult}:{operation:DurableController;onAcknowledged?:(committed:boolean)=>void;onResult?:()=>void}){
 const {row,ready,error,busy,refresh,retry,acknowledge}=operation;
 if(!row&&ready)return null;
 return <section aria-label="Conciliación de operación" className="my-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-slate-900">
  {error&&<p role="alert">{error}</p>}
  {!ready&&!row&&<p>Verificando operaciones pendientes. No repitas la operación hasta consultar el servidor.</p>}
  {row&&<><strong>{row.status==="pending"?"Operación por confirmar":row.status==="committed"?"Operación registrada correctamente":"Operación rechazada"}</strong><p className="break-all text-xs">Referencia: {row.operation_id}</p>
   {row.message&&<p role="alert">{row.message}</p>}
   {Array.isArray(row.args.p_items)&&<details className="mt-2"><summary className="cursor-pointer">Ver solicitud original ({row.args.p_items.length} partidas)</summary>{typeof row.args.p_destination_branch_id==="string"&&<p className="break-all">Sucursal destino: {row.args.p_destination_branch_id}</p>}{typeof row.args.p_reason==="string"&&<p>Motivo: {row.args.p_reason}</p>}<ul className="list-disc pl-4">{row.args.p_items.map((item,index)=><li key={index} className="break-all">Cantidad: {String(item.quantity??"")} · Referencia: {String(item.product_id??item.sale_item_id??item.purchase_item_id??"")}</li>)}</ul></details>}
   {row.kind==="result_entry"&&<div className="mt-2 rounded border border-amber-200 bg-white p-3 space-y-1" aria-label="Solicitud financiera original">
    <p><strong>{resultCategories[row.args.p_category as ResultCategory]??String(row.args.p_category??"")}</strong> · {new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(Number(row.args.p_amount))}</p>
    <p>Fecha: {String(row.args.p_date??"")}</p><p className="break-words">Concepto: {String(row.args.p_concept??"")}</p>
    {typeof row.args.p_reference==="string"&&row.args.p_reference&&<p className="break-words">Comprobante: {row.args.p_reference}</p>}
    <p>{row.args.p_cash?"Vinculado a caja":"Registro independiente"}</p>
   </div>}
   <p>{row.status==="pending"?"Recupera la misma solicitud; no generes otra.": "Revisa el resultado antes de continuar."}</p>
   {row.status==="pending"?<button type="button" disabled={busy} className="mt-2 rounded-lg bg-amber-700 px-3 py-2 text-white" onClick={async()=>{const result=await retry();if(result?.status==="committed")onResult?.();}}>Confirmar operación pendiente</button>:
    <button type="button" disabled={busy} className="mt-2 rounded-lg bg-green-700 px-3 py-2 text-white" onClick={async()=>{if(await acknowledge())onAcknowledged?.(row.status==="committed");}}>Entendido, conciliar</button>}
  </>}
  <button type="button" disabled={busy} onClick={()=>void refresh()} className="ml-2 underline">Consultar estado</button>
 </section>;
}
