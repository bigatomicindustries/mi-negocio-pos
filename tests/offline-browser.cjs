const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { createServer } = require("node:http");
const fs = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");

(async()=>{
  const profile=fs.mkdtempSync(path.join(tmpdir(),"offline-qa-"));
  const server=createServer((req,res)=>{
    if(!/^\/(ventas-sw\.js|offline-terminal\/[a-z.-]+)$/.test(req.url))return res.writeHead(404).end();
    const file=path.join(__dirname,"../public",req.url);
    if(!fs.existsSync(file))return res.writeHead(404).end();
    res.setHeader("Content-Type",file.endsWith(".html")?"text/html":file.endsWith(".svg")?"image/svg+xml":file.endsWith(".webmanifest")?"application/manifest+json":"text/javascript");
    res.end(fs.readFileSync(file));
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const origin="http://127.0.0.1:"+server.address().port;
  let context;
  const launch=async()=>{
    context=await chromium.launchPersistentContext(profile,{executablePath:process.env.CHROMIUM_BIN,headless:true});
    const page=context.pages()[0];
    page.setDefaultTimeout(8000);
    page.on("pageerror",e=>console.error(e.message));
    return page;
  };
  const unlock=async page=>{
    await page.fill("#pass","synthetic-only-pass");
    await page.click("#unlock");
    await page.waitForSelector("#workspace");
  };
  try{
    let page=await launch();
    await page.goto(origin+"/offline-terminal/index.html");
    await page.waitForFunction(()=>document.querySelector("#cache").textContent.includes("Puedes desconectar"));
    if(process.env.OFFLINE_SQL_ROUNDTRIP==="1"){
      await require("./offline-roundtrip.cjs")(page,context);
      return;
    }
    await page.evaluate(async()=>{
      const m=await import("/offline-terminal/core.mjs");
      const id=()=>crypto.randomUUID();
      const scope={environment:"dev",userId:id(),businessId:id(),branchId:id(),cashId:id(),lease:id(),cashierName:"QA",businessName:"QA",branchName:"QA"};
      const state=m.makeSnapshot(scope,[{id:id(),name:"Producto QA",barcode:"234",stock:2,price:1500}]);
      state.protocol=2;
      await m.createVault(state,"synthetic-only-pass");
    });
    await context.setOffline(true);
    await page.reload();
    await unlock(page);
    await page.fill("#search","234");
    await page.press("#search","Enter");
    await page.click("#pause");
    await page.waitForFunction(()=>!document.querySelector("#resume").disabled);
    await page.reload();
    await unlock(page);
    await page.click("#resume");
    await page.waitForSelector("#cart button");
    const other=await context.newPage();
    await other.goto(origin+"/offline-terminal/index.html");
    await unlock(other);
    await other.click("#products button");
    await other.fill("#paid","20");
    await page.evaluate(()=>{
      const original=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(...args){
        const req=original.apply(this,args);
        IDBObjectStore.prototype.put=original;
        this.transaction.abort();
        return req;
      };
    });
    await page.fill("#paid","20");
    await page.click("#charge");
    await page.waitForFunction(()=>!document.querySelector("#charge").disabled);
    assert.equal(await page.locator("#sales button").count(),0);
    assert.deepEqual(await page.evaluate(async()=>{
      const m=await import("/offline-terminal/core.mjs");
      const {state}=await m.unlockVault("synthetic-only-pass");
      return [state.sales.length,state.catalog[0].stock];
    }),[0,2]);
    await page.fill("#paid","20");
    await page.click("#charge");
    await page.waitForSelector("#sales button");
    assert.match(await page.textContent("#status"),/5\.00/);
    await other.evaluate(()=>document.querySelector("#charge").click());
    await other.waitForFunction(()=>document.querySelector("#status").textContent.includes("cambiaron"));
    assert.equal(await other.locator("#sales button").count(),1);
    await context.close();
    // A restarted worker may have its own network context. Cut the origin too.
    await new Promise(resolve=>server.close(resolve));
    page=await launch();
    await context.setOffline(true);
    const response=await page.goto(origin+"/ventas");
    assert.ok(response.fromServiceWorker() && response.ok(), "cold start HTTP "+response.status());
    await page.waitForFunction(()=>document.querySelector("#cache").textContent.includes("Puedes desconectar"));
    await unlock(page);
    assert.match(await page.textContent("#sales"),/15\.00/);
    const result=await page.evaluate(async()=>{
      const m=await import("/offline-terminal/core.mjs");
      const pass="synthetic-only-pass";
      const a=await m.unlockVault(pass), b=await m.unlockVault(pass);
      const backup=await m.readBackup(await m.encryptedBackup(),pass);
      await m.saveVault(a,{...a.state,stopped:true});
      let rejected=false;
      try{await m.saveVault(b,b.state)}catch{rejected=true}
      const c=await m.unlockVault(pass);
      return [backup.restored,backup.stopped,c.state.sales.length,c.state.sales[0].cash.net,c.state.catalog[0].stock,rejected,c.state.stopped];
    });
    assert.deepEqual(result,[true,true,1,1500,1,true,true]);
    console.log("PASS offline reload, cash, cold /ventas, encrypted backup, stale writer");
    // New synthetic delegated drawer on the same offline origin, no network.
    await page.evaluate(async()=>{
      const m=await import("/offline-terminal/core.mjs");
      const pass="synthetic-only-pass", h=await m.unlockVault(pass), id=()=>crypto.randomUUID();
      const scope={...h.state.scope,cashId:id(),lease:id()};
      const state={...m.makeSnapshot(scope,[{id:id(),name:"Producto v3 QA",barcode:"345",stock:3,price:1000}]),
        protocol:2,deviceV3:{device:id(),keyHex:"ab".repeat(32),fundCents:5000,movements:[]}};
      await m.saveVault(h,state);
    });
    await page.reload();
    await unlock(page);
    await page.waitForSelector("#activateV3");
    assert.ok(await page.locator("#charge").isDisabled());
    page.once("dialog",d=>d.accept());
    await page.click("#activateV3");
    await page.waitForSelector("#movesV3");
    await page.fill("#moveAmount","5");
    await page.fill("#moveConcept","Entrada QA");
    await page.click("#saveMove");
    await page.waitForFunction(()=>document.querySelector("#cashV3Info").textContent.includes("55.00"));
    await page.fill("#search","345");
    await page.press("#search","Enter");
    await page.fill("#paid","10");
    await page.click("#charge");
    await page.waitForSelector("#sales button");
    await page.fill("#countV3","65");
    page.once("dialog",d=>d.accept());
    await page.click("#saveCount");
    await page.waitForFunction(()=>document.querySelector("#movesV3").hidden);
    await page.reload();
    await unlock(page);
    const v3=await page.evaluate(async()=>{
      const m=await import("/offline-terminal/core.mjs");
      const {state:s}=await m.unlockVault("synthetic-only-pass");
      return [s.deviceV3.activation.fundCents,s.deviceV3.movements.length,s.sales.length,m.deviceCashBalance(s),s.cashCount.counted,s.stopped];
    });
    assert.deepEqual(v3,[5000,1,1,6500,6500,true]);
    assert.ok(await page.locator("#charge").isDisabled());
    console.log("PASS offline v3 activation, movement, sale, cash count and reload");

  }finally{await context?.close();server.close();fs.rmSync(profile,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
