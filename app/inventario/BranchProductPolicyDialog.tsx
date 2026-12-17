"use client";
import {useEffect,useRef,useState} from "react";
import {supabase} from "@/lib/supabase";
import {Button,Input,Notice,Select} from "../components/ui";
import {Modal} from "../components/ui/Modal";
import type {Producto} from "./types";

type Policy={global_price:number;global_cost:number;price_override:number|null;cost_mode:"inherit"|"fixed"|"last_purchase";cost_override:number|null;effective_price:number;effective_cost:number};
const money=(n:number)=>Number(n).toLocaleString("es-MX",{style:"currency",currency:"MXN"});
const valid=(s:string)=>/^[0-9]+([.][0-9]{1,2})?$/.test(s)&&Number(s)<=9999999999.99;
export default function BranchProductPolicyDialog({product,branchId,branchName,onClose,onSaved}:{product:Producto;branchId:string;branchName:string;onClose:()=>void;onSaved:()=>void}){
 const [policy,setPolicy]=useState<Policy|null>(null),[localPrice,setLocalPrice]=useState(false),[price,setPrice]=useState(""),[mode,setMode]=useState<Policy["cost_mode"]>("inherit"),[cost,setCost]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[retry,setRetry]=useState(0);
 const inFlight=useRef(false),live=useRef(true);
 useEffect(()=>{live.current=true;let current=true;
  void (async()=>{try{
   const {data,error}=await supabase.rpc("get_branch_product_policy",{p_branch:branchId,p_product:product.id});
   if(error||!data)throw error||new Error("Política no disponible.");
   if(!current)return;
   const p=data as Policy;setPolicy(p);setLocalPrice(p.price_override!==null);setPrice(String(p.price_override??p.global_price));setMode(p.cost_mode);setCost(String(p.cost_override??p.global_cost));setError("");
  }catch(e){if(current)setError(e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudo consultar la política.");}})();
  return()=>{current=false;live.current=false;};
 },[branchId,product.id,retry]);
 async function save(){
  if(!policy||inFlight.current)return;
  if(localPrice&&!valid(price)||mode!=="inherit"&&!valid(cost)){setError("Ingresa importes no negativos con hasta dos decimales.");return;}
  inFlight.current=true;setBusy(true);setError("");
  try{
   const {data,error}=await supabase.rpc("set_branch_product_policy",{p_branch:branchId,p_product:product.id,p_price:localPrice?Number(price):null,p_cost_mode:mode,p_cost:mode==="inherit"?null:Number(cost),p_expected:policy});
   if(error||!data)throw error||new Error("No se confirmó el cambio.");
   if(live.current)onSaved();
  }catch(e){if(live.current)setError(e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudo guardar la política.");}
  finally{inFlight.current=false;if(live.current)setBusy(false);}
 }
 return <Modal title="Precios y costos de sucursal" busy={busy} onDismiss={()=>{if(!busy)onClose();}}>
  <p className="mb-3 font-semibold">{product.name} · {branchName}</p>
  {!policy?<div className="space-y-3">{error?<Notice tone="error">{error}</Notice>:<p role="status">Consultando valores…</p>}{error&&<Button tone="secondary" onClick={()=>setRetry(n=>n+1)}>Reintentar</Button>}</div>:
  <form noValidate onSubmit={e=>{e.preventDefault();void save();}} className="space-y-3">
   <p className="text-sm text-(--ui-muted)">Globales: precio {money(policy.global_price)} · costo {money(policy.global_cost)}. Los cambios locales no afectan a otras sucursales ni ventas históricas.</p>
   <fieldset disabled={busy} className="space-y-3">
    <label className="flex gap-2 items-center"><input type="checkbox" checked={localPrice} onChange={e=>setLocalPrice(e.target.checked)}/>Precio de venta específico de esta sucursal</label>
    {localPrice&&<label className="grid gap-1">Precio local<Input type="number" min="0" step="0.01" value={price} onChange={e=>setPrice(e.target.value)}/></label>}
    <label className="grid gap-1">Política de costo<Select value={mode} onChange={e=>setMode(e.target.value as Policy["cost_mode"])}>
     <option value="inherit">Heredar costo global</option><option value="fixed">Costo fijo local</option><option value="last_purchase">Última compra de esta sucursal</option>
    </Select></label>
    {mode!=="inherit"&&<label className="grid gap-1">{mode==="fixed"?"Costo local fijo":"Costo local inicial o actual"}<Input type="number" min="0" step="0.01" value={cost} onChange={e=>setCost(e.target.value)}/></label>}
    <p className="text-sm text-(--ui-muted)">{mode==="inherit"?"Las compras conservan el comportamiento global actual.":mode==="fixed"?"El costo se mantiene hasta que un administrador lo cambie.":"Cada compra confirmada actualiza únicamente este costo local. Cancelar una compra restaura el costo anterior cuando corresponde."}</p>
    <Notice tone="info">Precio efectivo: {money(localPrice?Number(price):policy.global_price)} · Costo efectivo: {money(mode==="inherit"?policy.global_cost:Number(cost))}</Notice>
    {error&&<Notice tone="error">{error}</Notice>}
    {error&&<Button tone="secondary" onClick={()=>{setPolicy(null);setRetry(n=>n+1);}}>Consultar valores actuales</Button>}
    <Button type="submit" busy={busy}>Guardar política de sucursal</Button>
   </fieldset>
  </form>}
  <Button tone="secondary" disabled={busy} onClick={onClose}>Cancelar</Button>
 </Modal>;
}
