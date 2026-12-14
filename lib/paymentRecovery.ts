export function scheduledRequest(proof:string|null) {
  return proof?.length===64 && /^[a-f0-9]{64}$/.test(proof) ? proof : null;
}
export const maxAttempts=10;
export function nextCheck(count:number,now=Date.now()) {
  const minutes=Math.min(60,5*2**Math.min(count,4));
  return new Date(now+minutes*60000).toISOString();
}
