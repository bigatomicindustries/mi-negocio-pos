import { supabase } from "@/lib/supabase";
export function loadSaleReturnDetails(ventaId:string){return supabase.rpc("get_sale_return_details",{p_sale_id:ventaId});}
export function commitSaleReturn(saleId:string,items:{sale_item_id:string;quantity:number}[],requestId:string,reason:string|null){return supabase.rpc("create_sale_return",{p_sale_id:saleId,p_items:items,p_request_id:requestId,p_reason:reason});}

export function quoteSaleReturn(ventaId:string,items:{sale_item_id:string;quantity:number}[],signal:AbortSignal,parts?:import("@/lib/mixedPayments").PaymentParts){return (parts===undefined?supabase.rpc("quote_sale_return",{p_sale_id:ventaId,p_items:items}):supabase.rpc("quote_sale_return_allocated",{p_sale_id:ventaId,p_items:items,p_refund_parts:parts})).abortSignal(signal);}
