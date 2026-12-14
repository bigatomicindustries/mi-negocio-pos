import { supabaseAdmin as db } from "@/lib/supabaseAdmin";
import { paymentEnvironment } from "@/lib/mpEnvironment";
import { maxAttempts, nextCheck, scheduledRequest } from "@/lib/paymentRecovery";
import { reconcilePoint } from "@/lib/pointCheckoutServer";
import { reconcileCheckout, sellerToken, verifyPayment } from "@/lib/checkoutServer";

export const runtime="nodejs";
export const maxDuration=120;
export const dynamic="force-dynamic";
const points=()=>db.from("pos_point_orders");
const links=()=>db.from("pos_payment_requests");

async function pointBatch(now:string) {
  const {data,error}=await points().select("operation_id,check_count")
    .not("dispatch_at","is",null).is("reconciled_at",null).is("review_reason",null)
    .lte("next_check_at",now).order("next_check_at").limit(4);
  if (error) throw new Error("point_queue");
  await Promise.all(data.map(async row=>{
    const id=row.operation_id;
    const count=row.check_count+1;
    const claim=await points().update({check_count:count,next_check_at:nextCheck(row.check_count)})
      .eq("operation_id",id).eq("check_count",row.check_count).is("review_reason",null)
      .is("reconciled_at",null).select("*").maybeSingle();
    if (claim.error) throw new Error("point_claim");
    if (!claim.data) return;
    try {
      const result=await reconcilePoint(claim.data);
      if (result.status!=="pending") return;
    } catch { console.warn("MP_POINT_RETRY",{id,count}); }
    if (!claim.data.order_id || count>=maxAttempts) {
      const reason=claim.data.order_id?"retries_exhausted":"unknown_dispatch";
      const review=points().update({review_reason:reason}).eq("operation_id",id)
        .eq("check_count",count).is("reconciled_at",null).is("review_reason",null);
      // A late webhook may have attached the ID since we claimed the row.
      if (!claim.data.order_id) review.is("order_id",null);
      const {data:flagged,error}=await review.select("operation_id").maybeSingle();
      if (error) throw new Error("point_review");
      if (flagged) console.error("MP_POINT_REVIEW",{id,reason});
    }
  }));
}

async function linkBatch(now:string) {
  const states=["pending","processing","rejected"];
  const {data,error}=await links().select("id,reconcile_after,reconcile_failures")
    .in("status",states).not("preference_id","is",null).lt("reconcile_failures",maxAttempts)
    .lte("reconcile_after",now).order("reconcile_after").limit(4);
  if (error) throw new Error("link_queue");
  await Promise.all(data.map(async row=>{
    const id=row.id;
    const count=row.reconcile_failures+1;
    const lease=nextCheck(row.reconcile_failures);
    const claim=await links().update({reconcile_after:lease,reconcile_failures:count,last_checked_at:now})
      .eq("id",id).in("status",states).eq("reconcile_after",row.reconcile_after)
      .select("id,business_id,collector_id,expires_at,status").maybeSingle();
    if (claim.error) throw new Error("link_claim");
    if (!claim.data) return;
    try {
      const r=claim.data;
      await reconcileCheckout(r,await sellerToken(r.business_id,r.collector_id));
      const {data:current,error}=await links().select("status").eq("id",id).single();
      if (error || current.status==="paid_unrecorded") throw new Error("unrecorded");
      const done=await links().update({reconcile_failures:0,reconcile_after:nextCheck(0)})
        .eq("id",id).eq("reconcile_after",lease);
      if (done.error) throw new Error("link_checkpoint");
    } catch {
      if (count>=maxAttempts) console.error("MP_LINK_REVIEW",{id,count});
      else console.warn("MP_LINK_RETRY",{id,count});
    }
  }));
}

// Keep checking credited payments without a sale even after ordinary retries expire.
async function unfulfilledBatch(now:string){
  const next=new Date(Date.parse(now)+15*60*1000).toISOString();
  const states=["paid_unrecorded","review","disputed"];
  const {data,error}=await links().select("id,paid_id,reconcile_after").is("sale_id",null).not("paid_id","is",null)
    .in("status",states).lte("reconcile_after",now).order("reconcile_after").limit(4);
  if(error)throw new Error("unfulfilled_queue");
  await Promise.all(data.map(async r=>{
    const claim=await links().update({reconcile_after:next}).eq("id",r.id).eq("reconcile_after",r.reconcile_after)
      .is("sale_id",null).in("status",states).select("id").maybeSingle();
    if(claim.error)throw claim.error;
    if(claim.data)try{await verifyPayment(r.id,r.paid_id);}catch{console.warn("MP_UNFULFILLED_RETRY",{id:r.id});}
  }));
}

// Previously completed payments can change after the original sale. Poll exact
// stored identities as a backup to authenticated webhooks, with bounded batches.
async function settledBatch(now:string) {
  const next = new Date(Date.parse(now)+86400000).toISOString();
  const [l,p]=await Promise.all([
    links().select("id,paid_id,reconcile_after").not("sale_id","is",null).not("paid_id","is",null)
      .lte("reconcile_after",now).order("reconcile_after").limit(4),
    points().select("*").eq("outcome","paid").not("reconciled_at","is",null).not("order_id","is",null)
      .lte("next_check_at",now).order("next_check_at").limit(4)
  ]);
  if(l.error||p.error) throw new Error("settled_queue");
  await Promise.all([
    ...l.data.map(async r=>{
      const claim=await links().update({reconcile_after:next}).eq("id",r.id).eq("reconcile_after",r.reconcile_after).select("id").maybeSingle();
      if(claim.error)throw claim.error;
      if(claim.data)try{await verifyPayment(r.id,r.paid_id);}catch{console.warn("MP_SETTLED_LINK_RETRY",{id:r.id});}
    }),
    ...p.data.map(async r=>{
      const claim=await points().update({next_check_at:next}).eq("operation_id",r.operation_id).eq("next_check_at",r.next_check_at).select("operation_id").maybeSingle();
      if(claim.error)throw claim.error;
      if(claim.data)try{await reconcilePoint(r,r.order_id);}catch{console.warn("MP_SETTLED_POINT_RETRY",{id:r.operation_id});}
    })
  ]);
}

export async function POST(request:Request) {
  const env=paymentEnvironment();
  const nonce=scheduledRequest(request.headers.get("x-mp-recovery"));
  if (!env || !nonce) return new Response(null,{status:401});
  const auth=await db.rpc("consume_mp_recovery_call",{p_nonce:nonce});
  if (auth.error || auth.data!==true) return new Response(null,{status:401});
  // Only the dedicated QA function may settle simulated Point operations.
  if (env==="preview") return new Response(null,{status:204});
  const now=new Date().toISOString();
  const batches=await Promise.allSettled([pointBatch(now),linkBatch(now),settledBatch(now),unfulfilledBatch(now)]);
  if (batches.some(r=>r.status==="rejected")) {
    console.error("MP_RECONCILIATION_UNAVAILABLE");
    return new Response(null,{status:503});
  }
  return new Response(null,{status:204});
}
