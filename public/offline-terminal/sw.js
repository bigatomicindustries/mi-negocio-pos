const root=new URL("/offline-terminal/",self.location.href);
const sales=self.location.href.endsWith("/ventas-sw.js");
const prefix=sales?"mi-negocio-ventas-":"mi-negocio-offline-terminal-";
const CACHE=prefix+"v5";
const assets=["index.html","terminal.mjs","core.mjs","manifest.webmanifest","icon.svg"].map(x=>new URL(x,root).href);
self.addEventListener("install",event=>event.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  for(const url of assets){
    const response=await fetch(url,{cache:"reload",redirect:"error"});
    if(!response.ok)throw Error("No se pudo preparar "+url);
    await cache.put(url,response);
  }
  // Do not replace code in an open cash register.
})()));
self.addEventListener("activate",event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==CACHE)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener("fetch",event=>{
  const request=event.request;
  if(request.method!=="GET")return;
  const url=new URL(request.url);
  if(url.origin!==root.origin)return;
  const cached=async key=>(await caches.open(CACHE)).match(key);
  if(request.mode==="navigate"){
    if(sales && ["/ventas","/ventas/"].includes(url.pathname)){
      event.respondWith(fetch(request).catch(()=>cached(assets[0])));
    }else if(!sales && [root.pathname,root.pathname+"index.html"].includes(url.pathname)){
      event.respondWith(cached(assets[0]).then(response=>response||fetch(request)));
    }
    return;
  }
  if(assets.includes(url.href))event.respondWith(cached(request).then(response=>response||fetch(request)));
});
