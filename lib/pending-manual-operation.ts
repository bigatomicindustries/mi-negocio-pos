export type ManualRpc = "register_web_inventory_movement" | "register_web_cash_movement";
type Args = Record<string, string | number>;
type StorageLike = Pick<Storage,"getItem"|"setItem"|"removeItem">;
export type PendingManual = {scope:string; id:string; rpc:ManualRpc; args:Args};
const key = (scope:string) => "pos:manual:v1:"+scope;
export function manualScope(business:string|undefined,actor:string|undefined,branch:string|undefined,kind:"cash"|"inventory") {
  return business&&actor&&branch ? [business,actor,branch,kind].join(":") : "";
}
export function readManual(storage:StorageLike,scope:string):PendingManual|null {
  if(!scope)return null;
  const raw=storage.getItem(key(scope));
  if(!raw)return null;
  const p=JSON.parse(raw) as PendingManual;
  const expected=scope.endsWith(":cash")?"register_web_cash_movement":"register_web_inventory_movement";
  if(!p||p.scope!==scope||p.rpc!==expected||typeof p.id!=="string"||!p.id||!p.args||typeof p.args!=="object"||Array.isArray(p.args)||Object.values(p.args).some(v=>typeof v!=="string"&&(typeof v!=="number"||!Number.isFinite(v))))throw new Error("No se puede recuperar el movimiento pendiente. Revisa el historial antes de registrar otro.");
  return p;
}
export function prepareManual(storage:StorageLike,scope:string,rpc:ManualRpc,args:Args,uuid=()=>crypto.randomUUID()):PendingManual {
  if(!scope)throw new Error("No hay una sesión y sucursal activas.");
  const old=readManual(storage,scope);
  if(old){
    if(old.rpc!==rpc||JSON.stringify(old.args)!==JSON.stringify(args))throw new Error("Confirma primero el movimiento pendiente.");
    return old;
  }
  const p={scope,id:uuid(),rpc,args};
  storage.setItem(key(scope),JSON.stringify(p));
  return p;
}
export function clearManual(storage:StorageLike,p:PendingManual) {
  if(readManual(storage,p.scope)?.id===p.id)storage.removeItem(key(p.scope));
}
export async function submitManual(storage:StorageLike,p:PendingManual,invoke:(rpc:ManualRpc,args:Args)=>PromiseLike<{data:unknown;error:unknown}>) {
  const {data,error}=await invoke(p.rpc,{...p.args,p_operation_id:p.id});
  if(error){
    const code=error&&typeof error==="object"&&"code" in error?String(error.code):"";
    if(["22023","P0001","23514","22P02"].includes(code))clearManual(storage,p);
    throw error;
  }
  const r=data as Record<string,unknown>|null;
  const confirmed=p.rpc==="register_web_cash_movement"?r?.reference_id===p.id&&typeof r.id==="string":r?.operation_id===p.id&&typeof r.movement_id==="string"&&r.stock_after!=null&&Number.isFinite(Number(r.stock_after));
  if(!confirmed)throw new Error("Respuesta sin confirmación del movimiento.");
  clearManual(storage,p);
  return r!;
}
export function manualError(error:unknown) {
  return error&&typeof error==="object"&&"message" in error?String(error.message):"No se pudo confirmar el movimiento.";
}
