"use client";
import type { DurableController } from "@/lib/pos-durable-operation";
export default function OperationRecoveryPanel({operation,onAcknowledged,onResult}:{operation:DurableController;onAcknowledged?:(committed:boolean)=>void;onResult?:()=>void}){
 const {row,ready,error,busy,refresh,retry,acknowledge}=operation;
 if(!row&&ready)return null;
 return <section aria-label="Conciliación de operación" className="my-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-slate-900">
  {error&&<p role="alert">{error}</p>}
  {!ready&&!row&&<p>Verificando operaciones pendientes. No repitas la operación hasta consultar el servidor.</p>}
  {row&&<><strong>{row.status==="pending"?"Operación por confirmar":row.status==="committed"?"Operación registrada correctamente":"Operación rechazada"}</strong><p className="break-all text-xs">Referencia: {row.operation_id}</p>
   {row.message&&<p role="alert">{row.message}</p>}
   <p>{row.status==="pending"?"Recupera la misma solicitud; no generes otra.": "Revisa el resultado antes de continuar."}</p>
   {row.status==="pending"?<button type="button" disabled={busy} className="mt-2 rounded-lg bg-amber-700 px-3 py-2 text-white" onClick={async()=>{const result=await retry();if(result?.status==="committed")onResult?.();}}>Confirmar operación pendiente</button>:
    <button type="button" disabled={busy} className="mt-2 rounded-lg bg-green-700 px-3 py-2 text-white" onClick={async()=>{if(await acknowledge())onAcknowledged?.(row.status==="committed");}}>Entendido, conciliar</button>}
  </>}
  <button type="button" disabled={busy} onClick={()=>void refresh()} className="ml-2 underline">Consultar estado</button>
 </section>;
}
