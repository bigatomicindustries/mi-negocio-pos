import { timingSafeEqual } from "node:crypto";
export function scheduledRequest(header:string|null,secret:string|undefined) {
  if (!header || !secret || secret.length<32) return false;
  const expected=Buffer.from("Bearer "+secret);
  const given=Buffer.from(header);
  return expected.length===given.length && timingSafeEqual(expected,given);
}
export const maxAttempts=10;
export function nextCheck(count:number,now=Date.now()) {
  const minutes=Math.min(60,5*2**Math.min(count,4));
  return new Date(now+minutes*60000).toISOString();
}
