// One pre-authorized cart in the DEV database. The caller cannot supply order data.
const seller = "3732279320";
const orderId = /^ORDTST[A-Z0-9]{26}$/;
const paymentId = /^PAY[A-Z0-9]{26}$/;
const twenty = value => typeof value === "string" && /^20(?:\.0{1,2})?$/.test(value);
const reply = (result, status = 200) => Response.json(result, {status, headers:{"Cache-Control":"no-store"}});
export async function handle(req, {project, service, token, pointOrderBody, pointEventBody, terminal, send = fetch}) {
  if (req.method !== "POST" || project !== "https://pablbrladwjuczhazsms.supabase.co" ||
      !service || !token?.startsWith("APP_USR-") || terminal !== "NEWLAND_N950__SBX0000001")
    return reply({code:"disabled"},403);
  const proof = req.headers.get("x-qa-proof");
  if (!/^[a-f0-9]{64}$/.test(proof ?? "")) return reply({code:"denied"},401);
  let stage = "authorization";
  try {
    const rpc = await send(project + "/rest/v1/rpc/point_qa_authorize", {
      method:"POST", headers:{apikey:service,Authorization:"Bearer "+service,"Content-Type":"application/json"},
      body:JSON.stringify({p_proof:proof}),signal:AbortSignal.timeout(4000),redirect:"error"
    });
    if (!rpc.ok) return reply({code:"rpc_"+rpc.status},503);
    const job = await rpc.json();
    if (!job || !/^qa_[0-9a-f]{48}$/.test(job.reference) || !["create","simulate","read"].includes(job.phase) ||
        (job.phase !== "create" && (!orderId.test(job.id) || !paymentId.test(job.payment))))
      return reply({code:"denied"},401);
    async function mp(path, body, key) {
      const res = await send("https://api.mercadopago.com" + path,{
        method:body ? "POST":"GET",redirect:"error",cache:"no-store",
        headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",...(key ? {"X-Idempotency-Key":key}:{})},
        body:body ? JSON.stringify(body):undefined,signal:AbortSignal.timeout(7000)
      });
      if (!res.ok) throw new Error(String(res.status));
      return res.status === 204 ? null : res.json();
    }
    stage = "seller";
    const me = await mp("/users/me");
    if (String(me?.id) !== seller || me.site_id !== "MLM" || !Array.isArray(me.tags) || !me.tags.includes("test_user"))
      return reply({code:"seller_mismatch"},409);
    stage = job.phase === "create" ? "create" : "read";
    const creating = job.phase === "create";
    const remote = creating
      ? await mp("/v1/orders",pointOrderBody("20.00",job.reference,terminal),job.reference)
      : await mp("/v1/orders/"+job.id);
    const payments = remote?.transactions?.payments;
    const p = payments?.[0];
    if (!orderId.test(remote?.id) || !paymentId.test(p?.id) ||
        (!creating && (remote.id !== job.id || p.id !== job.payment)) ||
        remote.type !== "point" || remote.external_reference !== job.reference ||
        remote.config?.point?.terminal_id !== terminal || !Array.isArray(payments) || payments.length !== 1 ||
        !twenty(p.amount) || (remote.user_id != null && String(remote.user_id) !== seller))
      return reply({code:"identity_mismatch"},409);
    const ids = {id:remote.id,payment:p.id};
    if (creating) return reply({...ids,state:"created"});
    if (remote.currency !== "MXN") return reply({code:"currency_mismatch"},409);
    if (remote.status === "processed") {
      if (String(remote.user_id) !== seller || p.status !== "processed" || p.status_detail !== "accredited" ||
          !twenty(p.paid_amount) || (remote.total_paid_amount != null && !twenty(remote.total_paid_amount)))
        return reply({code:"credit_mismatch"},409);
      return reply({...ids,state:"paid"});
    }
    if (["failed","expired","canceled","refunded"].includes(remote.status))
      return reply({...ids,state:"review"});
    if (job.phase === "simulate" && remote.status === "created") {
      stage = "simulate";
      await mp("/v1/orders/"+job.id+"/events",pointEventBody("processed"));
    }
    return reply({...ids,state:"pending"});
  } catch (err) {
    return reply({code:stage+(/^\d{3}$/.test(err?.message) ? "_"+err.message : "_unavailable")},503);
  }
}
