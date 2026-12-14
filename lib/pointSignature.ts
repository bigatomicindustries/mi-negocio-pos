import { createHmac, timingSafeEqual } from "node:crypto";
// Point sends alphanumeric IDs. Authenticate the exact SDK manifest or the
// documented lowercase equivalent of that same ID, never an unsigned body.
export function pointSignature(header:string|null,requestId:string|null,id:string,secret?:string,now=Date.now()) {
  if (!secret || !header || !requestId || requestId.length>200 || /[;\r\n]/.test(requestId) ||
      !/^ORD(?!TST)[a-z0-9]{26}$/i.test(id)) return false;
  const fields=new Map<string,string>();
  for (const pair of header.split(",")) {
    const [key,value,extra]=pair.trim().split("=");
    if (!value || extra!==undefined || fields.has(key)) return false;
    fields.set(key,value);
  }
  const ts=fields.get("ts")??"",signature=fields.get("v1")??"";
  if (!/^(\d{10}|\d{13})$/.test(ts) || !/^[a-f0-9]{64}$/i.test(signature) ||
      Math.abs(now-Number(ts)*(ts.length===10?1000:1))>600000) return false;
  for (const value of new Set([id,id.toLowerCase()])) {
    const expected=createHmac("sha256",secret).update("id:"+value+";request-id:"+requestId+";ts:"+ts+";").digest();
    if (timingSafeEqual(expected,Buffer.from(signature,"hex"))) return true;
  }
  return false;
}
