const roots = {
  preview:"https://pablbrladwjuczhazsms.supabase.co",
  production:"https://jfprzmxwrkbufsbqwvnc.supabase.co"
};
export function paymentEnvironment(env=process.env.VERCEL_ENV,url=process.env.NEXT_PUBLIC_SUPABASE_URL) {
  if (env !== "preview" && env !== "production") return null;
  return url === roots[env] || url === roots[env]+"/" ? env : null;
}
export function enabledForBusiness(id:string,list:string|undefined) {
  return /^[0-9a-f-]{36}$/.test(id) && !!list?.split(",").some(value => value.trim() === id);
}
export function matchesMerchant(account:{id?:unknown;tags?:unknown;site_id?:unknown}|null,collector:string,env:string|null) {
  if (!account || account.site_id !== "MLM" || !/^\d+$/.test(collector) ||
    String(account.id) !== collector || !Array.isArray(account.tags)) return false;
  const test = account.tags.includes("test_user");
  return env === "preview" ? test : env === "production" && !test && collector !== "3732279320";
}
