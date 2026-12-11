export type CashReadback={id:string;status:string;opening_amount?:number|string|null;closing_amount?:number|string|null;opened_by?:string|null;closed_by?:string|null};
export const definitiveCashError=(error:unknown)=>!!error&&typeof error==="object"&&"code" in error&&["P0001","22023","22P02","42501","23505","23514"].includes(String(error.code));
export function cashReadbackMessage(kind:"open"|"close",row:CashReadback|null,amount:number,actor:string|undefined,error:unknown){
 if(kind==="open"&&row?.status==="open")return {resolved:true,message:Number(row.opening_amount)===amount&&row.opened_by===actor?"El servidor confirma una caja abierta con el fondo indicado. Revisa el arqueo antes de continuar.":"El servidor confirma que ya hay una caja abierta. Verifica el fondo y quién la abrió."};
 if(kind==="close"&&row?.status==="closed")return {resolved:true,message:Number(row.closing_amount)===amount&&row.closed_by===actor?"El servidor confirma el cierre con el efectivo indicado.":"El servidor confirma que esta caja ya está cerrada. Revisa el importe y quién la cerró en el historial."};
 if(definitiveCashError(error))return {resolved:false,message:"El servidor rechazó la solicitud. El estado actual fue verificado."};
 return {resolved:false,message:"Resultado incierto: no se pudo confirmar el cambio. Se actualizó el estado de caja; consulta el historial antes de repetir."};
}
