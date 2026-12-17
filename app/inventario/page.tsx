"use client";
import {useDisplayCache,SnapshotNotice} from "../components/DisplayCache";
import { fetchAllPages } from "@/lib/pagination";

import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import { useAuth } from "@/context/AuthContext";

import type { Producto, TipoMovimiento } from "./types";
import { calcularMovimiento } from "./inventory-rules";
import { cargarInventario } from "./inventory-service";
import { Button, EmptyState, Input, Notice, PageHeader, Skeleton } from "../components/ui";
import { Modal, ConfirmDialog } from "../components/ui/Modal";
import ProductForm from "./ProductForm";
import BranchProductPolicyDialog from "./BranchProductPolicyDialog";
import { InventoryFilters, ProductList, type StockFilter } from "./ProductList";
import InventorySummary from "./InventorySummary";
import { manualScope,readManual,prepareManual,submitManual,manualError,type PendingManual } from "@/lib/pending-manual-operation";

export default function InventarioPage() {
const {
  puedeAdministrar,
  negocio, perfil,
  sucursalActiva,
  cargando, cargandoSucursales,
} = useAuth();
  const [productos, setProductos] = useState<Producto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadedScope,setLoadedScope]=useState<string|null>(null);
  const [summary, setSummary] = useState<Record<string, number> | null>(null);
  const [error, setError] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [filtroStock,setFiltroStock]=useState<StockFilter>("todos");
  const scope=manualScope(negocio?.id,perfil?.id,sucursalActiva?.id,"inventory");
  const cache=useDisplayCache();
  const cacheKey="inventory:"+scope+":"+puedeAdministrar;
  const [pendiente,setPendiente]=useState<PendingManual|null>(null);
  const scopeActual=useRef(scope);
  const inventoryRequest = useRef(0);
  useEffect(()=>{scopeActual.current=scope;try{setPendiente(readManual(localStorage,scope));}catch(e){setError(manualError(e));}},[scope]);
  const [productoSeleccionado, setProductoSeleccionado] =
  useState<Producto | null>(null);

const [cantidadAgregar, setCantidadAgregar] = useState("");
const [guardandoStock, setGuardandoStock] = useState(false);
const [tipoMovimiento, setTipoMovimiento] = useState<TipoMovimiento>("entry");
const [motivoMovimiento, setMotivoMovimiento] = useState("");
const [sucursalMovimiento, setSucursalMovimiento] = useState<string | null>(null);
const pendienteMovimiento = useRef(false);
const pendingProduct = useRef(false);
const [confirmation, setConfirmation] = useState<{
  scope: string;
  title: string;
  action: string;
  message: string;
  danger?: boolean;
  run: () => void;
} | null>(null);

const [mostrarNuevoProducto, setMostrarNuevoProducto] = useState(false);
const [guardandoProducto, setGuardandoProducto] = useState(false);

const [policyProduct,setPolicyProduct]=useState<{product:Producto;scope:string}|null>(null);
const editorRequest=useRef(0);
const [productoEditando, setProductoEditando] = useState<Producto | null>(null);
const [guardandoEdicion, setGuardandoEdicion] = useState(false);
const [cambiandoEstado, setCambiandoEstado] = useState<string | null>(null);
const pendienteEstado = useRef(false);
const [mostrarEliminados, setMostrarEliminados] = useState(false);
const [eliminados, setEliminados] = useState<Array<Pick<Producto, "id" | "name" | "barcode" | "updated_at">>>([]);
const [cargandoEliminados, setCargandoEliminados] = useState(false);
const [errorEliminados, setErrorEliminados] = useState("");
const [revisionEliminados, setRevisionEliminados] = useState(0);
const [aviso, setAviso] = useState("");

useEffect(()=>{setProductoEditando(null);setPolicyProduct(null);editorRequest.current++;},[scope]);
const [productoEditado, setProductoEditado] = useState({
  name: "",
  barcode: "",
  cost_price: "",
  sale_price: "",
  sale_unit: "piece" as "piece" | "kg",
  minimum_stock: "",
});

const [nuevoProducto, setNuevoProducto] = useState({
  name: "",
  barcode: "",
  cost_price: "",
  sale_price: "",
  sale_unit: "piece" as "piece" | "kg",
  stock: "",
  minimum_stock: "",
});

useEffect(() => {
  if (cargando || cargandoSucursales) return;

  if (!sucursalActiva) {
    setProductos([]);setLoadedScope(scope);
    setLoading(false);
    return;
  }

  cargarProductos();
}, [
  cargando, cargandoSucursales,
  sucursalActiva?.id, scope, puedeAdministrar,
]);

useEffect(() => {
  if (!mostrarEliminados || !puedeAdministrar || !sucursalActiva) return;
  let vigente = true;
  setCargandoEliminados(true);
  setErrorEliminados("");
  setEliminados([]);
  async function cargarEliminados() {
    try {
      const { data, error } = await fetchAllPages((from, to) => supabase.from("products")
        .select("id,name,barcode,updated_at")
        .not("archived_at", "is", null)
        .order("name").order("id").range(from, to));
      if (!vigente) return;
      if (error) throw error;
      setEliminados(data ?? []);
    } catch (error: any) {
      if (vigente) setErrorEliminados(error?.message || "No se pudieron consultar los productos eliminados.");
    } finally {
      if (vigente) setCargandoEliminados(false);
    }
  }
  void cargarEliminados();
  return () => { vigente = false; };
}, [mostrarEliminados, puedeAdministrar, sucursalActiva?.id, revisionEliminados]);

function revisarEstado(producto: Pick<Producto, "id" | "name" | "updated_at">, eliminar: boolean) {
  if (!puedeAdministrar || !sucursalActiva || guardandoEdicion || pendienteEstado.current) return;
  setConfirmation({
    scope,
    title: eliminar ? "Eliminar producto" : "Restaurar producto",
    action: eliminar ? "Confirmar eliminación" : "Confirmar restauración",
    danger: eliminar,
    message: eliminar
      ? "¿Eliminar el producto «" + producto.name + "» de todas las sucursales? Se conservará su historial. Debe tener cero existencias y no tener operaciones o dispositivos pendientes. Los cambios sin guardar se descartarán."
      : "¿Restaurar el producto «" + producto.name + "» al inventario activo?",
    run: () => void cambiarEstadoProducto(producto, eliminar),
  });
}

async function cambiarEstadoProducto(producto: Pick<Producto, "id" | "name" | "updated_at">, eliminar: boolean) {
  if (!puedeAdministrar || !sucursalActiva || guardandoEdicion || pendienteEstado.current) return;
  pendienteEstado.current = true;
  setCambiandoEstado(producto.id);
  setError(""); setErrorEliminados(""); setAviso("");
  try {
    const { data, error } = await supabase.rpc("set_product_archived", {
      p_product_id: producto.id,
      p_branch_id: sucursalActiva.id,
      p_archived: eliminar,
      p_expected_updated_at: producto.updated_at,
    });
    if (error) throw error;
    if (data !== producto.id) throw new Error("No se confirmó el cambio. Actualiza el inventario antes de reintentar.");
    if (eliminar) setProductoEditando(null);
    setAviso(eliminar ? "Producto eliminado del inventario." : "Producto restaurado.");
    setRevisionEliminados(v => v + 1);
    cache.clear();await cargarProductos();
  } catch (error: any) {
    const message = error?.message || "No se pudo completar la operación.";
    if (eliminar) setError(message); else setErrorEliminados(message);
  } finally {
    pendienteEstado.current = false;
    setCambiandoEstado(null);
  }
}

async function cargarProductos() {
  if (scope !== scopeActual.current) return;
  const request = ++inventoryRequest.current;
  setSummary(null);
  setLoading(true);
  setError("");

  try {
if (!sucursalActiva) {
  setProductos([]);
  setLoading(false);
  return;
}

const { productos: inventario, resumen } = await cargarInventario(sucursalActiva.id, puedeAdministrar);
if (request !== inventoryRequest.current || scope !== scopeActual.current) return;
setProductos(inventario);
setSummary(resumen);setLoadedScope(scope);
cache.set(cacheKey,{products:inventario,summary:resumen});

} catch (error: any) {
  if (request !== inventoryRequest.current || scope !== scopeActual.current) return;
  cache.delete(cacheKey);setLoadedScope(scope);setSummary(null);
  console.error(
    "Error al cargar productos:",
    error
  );

  setError(
    error?.message ||
      "No se pudieron cargar los productos."
  );
} finally {
  if (request === inventoryRequest.current && scope === scopeActual.current) setLoading(false);
}
}

  const productosFiltrados = useMemo(() => {
    const texto = busqueda.trim().toLowerCase();

    return productos.filter((producto) => {
      const match=!texto||producto.name.toLowerCase().includes(texto)||producto.barcode?.toLowerCase().includes(texto);
      const stock=filtroStock==="todos"||(filtroStock==="reposicion"&&producto.stock<=producto.minimum_stock)||(filtroStock==="agotados"&&producto.stock===0);
      return match&&stock;
    });
  }, [productos, busqueda,filtroStock]);

  const totalProductos = Number(summary?.count ?? 0);
const piezasInventario = Number(summary?.pieces ?? 0);
const kilosInventario = Number(summary?.kg ?? 0);

const formatoCantidadKg = (cantidad: number) =>
  new Intl.NumberFormat("es-MX", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  }).format(cantidad);

  const valorInventario = Number(summary?.value ?? 0);
  const productosStockBajo = Number(summary?.low_stock ?? 0);

function hayCambiosNuevoProducto() {
  return nuevoProducto.name !== "" ||
    nuevoProducto.barcode !== "" ||
    nuevoProducto.cost_price !== "" ||
    nuevoProducto.sale_price !== "" ||
    nuevoProducto.sale_unit !== "piece" ||
    nuevoProducto.stock !== "" ||
    nuevoProducto.minimum_stock !== "";
}

function cerrarNuevoProductoDesdeExterior() {
  if (guardandoProducto || hayCambiosNuevoProducto()) return;
  setError("");
  setMostrarNuevoProducto(false);
}

async function crearProducto() {
  if (!puedeAdministrar || pendingProduct.current || guardandoProducto) return;
  const nombre = nuevoProducto.name.trim();
  const costo = Number(nuevoProducto.cost_price);
  const precio = Number(nuevoProducto.sale_price);
  const stock = Number(nuevoProducto.stock);
  const stockMinimo = Number(nuevoProducto.minimum_stock);

  if (!sucursalActiva) {
  setError("No hay una sucursal activa seleccionada.");
  return;
}

  if (!nombre) {
    setError("Escribe el nombre del producto.");
    return;
  }

  if (
    Number.isNaN(costo) ||
    costo < 0 ||
    Number.isNaN(precio) ||
    precio < 0
  ) {
    setError("Revisa el costo y el precio de venta.");
    return;
  }

if (
  !Number.isFinite(stock) ||
  stock < 0 ||
  !Number.isFinite(stockMinimo) ||
  stockMinimo < 0
) {
  setError("Revisa el stock y el stock mínimo.");
  return;
}

if (
  nuevoProducto.sale_unit === "piece" &&
  (!Number.isInteger(stock) || !Number.isInteger(stockMinimo))
) {
  setError("Los productos por pieza deben usar cantidades enteras.");
  return;
}

  try {
    pendingProduct.current = true;
    setGuardandoProducto(true);
    setError("");

const { error } = await supabase.rpc("create_product", {
  p_name: nombre,
  p_barcode: nuevoProducto.barcode.trim() || null,
  p_cost_price: costo,
  p_sale_price: precio,
  p_initial_stock: stock,
  p_minimum_stock: stockMinimo,
  p_branch_id: sucursalActiva.id,
  p_sale_unit: nuevoProducto.sale_unit,
});

if (error) throw error;

// Recargar desde branch_inventory para usar la fuente real
cache.clear();await cargarProductos();

setNuevoProducto({
  name: "",
  barcode: "",
  cost_price: "",
  sale_price: "",
  sale_unit: "piece",
  stock: "",
  minimum_stock: "",
});

    setMostrarNuevoProducto(false);
    setAviso("Producto creado.");
} catch (error: any) {
  console.error("Error al crear producto:", error);

  if (error?.code === "23505") {
    setError(
      "Ese código de barras ya está registrado en otro producto."
    );
  } else {
    setError(
      error?.message ||
      "No se pudo crear el producto."
    );
  }
} finally {
  pendingProduct.current = false;
  setGuardandoProducto(false);
}
}

async function abrirEditor(producto: Producto) {
  if(!sucursalActiva||!puedeAdministrar)return;
  const request=++editorRequest.current,editorScope=scope;
  setError("");
  const {data,error}=await supabase.rpc("get_branch_product_policy",{p_branch:sucursalActiva.id,p_product:producto.id});
  if(request!==editorRequest.current||scopeActual.current!==editorScope)return;
  if(error||!data||data.global_price==null||data.global_cost==null){setError(error?.message||"No se pudieron leer los valores globales.");return;}
  producto={...producto,cost_price:Number(data.global_cost),sale_price:Number(data.global_price)};
  setProductoEditando(producto);

setProductoEditado({
  name: producto.name,
  barcode: producto.barcode ?? "",
  cost_price: String(producto.cost_price),
  sale_price: String(producto.sale_price),
  sale_unit: producto.sale_unit,
  minimum_stock: String(producto.minimum_stock),
});
}

function hayCambiosEdicion() {
  if (!productoEditando) return false;
  return productoEditado.name !== productoEditando.name ||
    productoEditado.barcode !== (productoEditando.barcode ?? "") ||
    productoEditado.cost_price !== String(productoEditando.cost_price) ||
    productoEditado.sale_price !== String(productoEditando.sale_price) ||
    productoEditado.sale_unit !== productoEditando.sale_unit ||
    productoEditado.minimum_stock !== String(productoEditando.minimum_stock);
}

function cerrarEditorDesdeExterior() {
  if (guardandoEdicion || pendienteEstado.current || cambiandoEstado !== null || hayCambiosEdicion()) return;
  setError("");
  setProductoEditando(null);
}

async function guardarEdicion() {
  if (pendingProduct.current || !productoEditando || !puedeAdministrar || guardandoEdicion || pendienteEstado.current) return;
  if (!sucursalActiva) {
  setError("No hay una sucursal activa seleccionada.");
  return;
}

  const nombre = productoEditado.name.trim();
  const costo = Number(productoEditado.cost_price);
  const precio = Number(productoEditado.sale_price);
  const stockMinimo = Number(productoEditado.minimum_stock);

  if (!nombre) {
    setError("Escribe el nombre del producto.");
    return;
  }

  if (
    Number.isNaN(costo) ||
    costo < 0 ||
    Number.isNaN(precio) ||
    precio < 0
  ) {
    setError("Revisa el costo y el precio de venta.");
    return;
  }

if (!Number.isFinite(stockMinimo) || stockMinimo < 0) {
  setError("El stock mínimo debe ser un número válido.");
  return;
}

if (
  productoEditado.sale_unit === "piece" &&
  !Number.isInteger(stockMinimo)
) {
  setError("El stock mínimo de un producto por pieza debe ser entero.");
  return;
}

  try {
    pendingProduct.current = true;
    setGuardandoEdicion(true);
    setError("");

const { error } = await supabase.rpc("update_product", {
  p_product_id: productoEditando.id,
  p_name: nombre,
  p_barcode: productoEditado.barcode.trim() || null,
  p_cost_price: costo,
  p_sale_price: precio,
  p_minimum_stock: stockMinimo,
  p_branch_id: sucursalActiva.id,
  p_sale_unit: productoEditado.sale_unit,
});

if (error) throw error;

// Recargar para obtener los datos globales del producto
// y el inventario específico de la sucursal activa.
cache.clear();await cargarProductos();

    setProductoEditando(null);
    setAviso("Producto actualizado.");

  } catch (error: any) {
    console.error("Error al editar producto:", error);

    if (error?.code === "23505") {
      setError(
        "Ese código de barras ya está registrado en otro producto."
      );
    } else {
      setError(
        error?.message ||
        "No se pudo actualizar el producto."
      );
    }
  } finally {
    pendingProduct.current = false;
    setGuardandoEdicion(false);
  }
}

function abrirExistencias(producto: Producto) {
  if (!puedeAdministrar || !sucursalActiva || pendienteMovimiento.current) return;
  setError("");
  setAviso("");
  setProductoSeleccionado(producto);
  setSucursalMovimiento(sucursalActiva.id);
  setTipoMovimiento("entry");
  setCantidadAgregar("");
  setMotivoMovimiento("");
}

function cerrarExistencias() {
  if (pendienteMovimiento.current) return;
  setProductoSeleccionado(null);
  setSucursalMovimiento(null);
  setCantidadAgregar("");
  setMotivoMovimiento("");
  setError("");
}

function cerrarExistenciasDesdeExterior() {
  if (guardandoStock || pendienteMovimiento.current ||
      tipoMovimiento !== "entry" || cantidadAgregar !== "" || motivoMovimiento !== "") return;
  cerrarExistencias();
}

const vistaMovimiento = productoSeleccionado
  ? calcularMovimiento(productoSeleccionado.stock, productoSeleccionado.sale_unit, cantidadAgregar, tipoMovimiento)
  : null;

function registrarMovimiento(confirmado = false) {
  if (!productoSeleccionado || !puedeAdministrar || pendienteMovimiento.current) return;
  if (!sucursalActiva || sucursalActiva.id !== sucursalMovimiento) {
    setError("La sucursal cambió. Cierra y vuelve a abrir el producto.");
    return;
  }
  const movimiento = calcularMovimiento(productoSeleccionado.stock, productoSeleccionado.sale_unit, cantidadAgregar, tipoMovimiento);
  if (!movimiento?.valido) {
    setError("Verifica la cantidad y las existencias disponibles.");
    return;
  }
  const unidad = productoSeleccionado.sale_unit === "kg" ? "kg" : "pzas";
  const etiqueta = tipoMovimiento === "entry" ? "Entrada" : "Salida";
  if (!confirmado) {
    setConfirmation({
      scope,
      title: "Revisar movimiento",
      action: "Confirmar movimiento",
      danger: tipoMovimiento === "exit",
      message: [
        etiqueta + " de mercancía: " + productoSeleccionado.name,
        "Existencias actuales: " + formatoCantidadKg(productoSeleccionado.stock) + " " + unidad,
        "Cantidad: " + formatoCantidadKg(movimiento.cantidad) + " " + unidad,
        "Resultado estimado: " + formatoCantidadKg(movimiento.resultado) + " " + unidad,
        "Sucursal: " + sucursalActiva.name,
      ].join("\n"),
      run: () => registrarMovimiento(true),
    });
    return;
  }
  try {
    const op=prepareManual(localStorage,scope,"register_web_inventory_movement",{
      p_product_id:productoSeleccionado.id,p_quantity:movimiento.delta,
      p_note:etiqueta+" de mercancía desde inventario"+(motivoMovimiento.trim()?": "+motivoMovimiento.trim():""),
      p_branch_id:sucursalMovimiento!,
    });
    setPendiente(op);
    void confirmarMovimiento(op);
  } catch(e) { setError(manualError(e)); }
}
async function confirmarMovimiento(op:PendingManual){
  if(!puedeAdministrar||op.scope!==scope||pendienteMovimiento.current)return;
  pendienteMovimiento.current=true;setGuardandoStock(true);setError("");setAviso("");
  try{
    await submitManual(localStorage,op,(rpc,args)=>supabase.rpc(rpc,args));
    if(scopeActual.current!==op.scope)return;
    setPendiente(null);setProductoSeleccionado(null);setSucursalMovimiento(null);setCantidadAgregar("");setMotivoMovimiento("");
    setAviso("Movimiento confirmado. Se actualizan las existencias.");
    cache.clear();await cargarProductos();
  }catch(e){
    if(scopeActual.current!==op.scope)return;
    let retry:PendingManual|null=op;
    try{retry=readManual(localStorage,scope);}catch{}
    setPendiente(retry);
    if(retry){setProductoSeleccionado(null);setSucursalMovimiento(null);setCantidadAgregar("");setMotivoMovimiento("");}
    setError((retry?"Movimiento pendiente de confirmación. Reintenta la misma operación. ":"")+manualError(e));
  }finally{pendienteMovimiento.current=false;setGuardandoStock(false);}
}

  function formatoDinero(valor: number) {
    return new Intl.NumberFormat("es-MX", {
      style: "currency",
      currency: "MXN",
    }).format(valor);
  }

  const cached=(loading||loadedScope!==scope)&&!cargando&&!cargandoSucursales&&sucursalActiva&&scope?cache.get<{products:Producto[];summary:Record<string,number>}>(cacheKey):undefined;
  if(cached) return <main aria-busy="true" className="min-h-screen bg-background px-6 py-6 text-foreground"><div className="mx-auto max-w-7xl">
    <PageHeader title="Inventario" description={<>Productos y existencias · <strong>{sucursalActiva?.name}</strong></>}>{puedeAdministrar&&<Button disabled>+ Nuevo producto</Button>}</PageHeader>
    <SnapshotNotice/>
    <InventorySummary totalProductos={Number(cached.summary.count??0)} piezasInventario={Number(cached.summary.pieces??0)} kilosInventario={Number(cached.summary.kg??0)} valorInventario={Number(cached.summary.value??0)} productosStockBajo={Number(cached.summary.low_stock??0)} puedeAdministrar={puedeAdministrar} formatoCantidadKg={formatoCantidadKg} formatoDinero={formatoDinero}/>
    <div className="mt-5"><ProductList products={cached.products} canManage={puedeAdministrar} readOnly filtered={false} onClear={()=>{}} onEdit={()=>{}} onPolicy={()=>{}} onStock={()=>{}} money={formatoDinero} quantity={formatoCantidadKg}/></div>
  </div></main>;
  if (cargando || cargandoSucursales || loading || loadedScope!==scope) return (
    <main aria-busy="true" className="mx-auto w-full max-w-7xl space-y-4 p-6">
      <PageHeader title="Inventario" description="Productos y existencias"/>
      <Skeleton label="Cargando inventario" layout="metrics" count={puedeAdministrar ? 4 : 3}/>
      <Skeleton label="Cargando productos" count={6}/>
    </main>
  );

  if (!sucursalActiva) return <main><EmptyState title="Sin sucursal activa">Selecciona una sucursal para consultar sus productos.</EmptyState></main>;
  if (!summary) return <main className="space-y-3 p-8">
    <Notice tone="error">{error || "No se pudo cargar el resumen del inventario."}</Notice>
    <Button tone="secondary" onClick={cargarProductos}>Reintentar</Button>
  </main>;

  return (
    <main className="min-h-screen bg-background px-6 py-6 text-foreground">
      <div className="mx-auto max-w-7xl">
        <PageHeader title="Inventario" description={<>Productos y existencias · <strong>{sucursalActiva.name}</strong></>}>
          {puedeAdministrar && <Button onClick={() => {
            setError(""); setAviso(""); setMostrarNuevoProducto(true);
          }}>+ Nuevo producto</Button>}
        </PageHeader>
        {error && !mostrarNuevoProducto && !productoSeleccionado && !productoEditando &&
          <div className="mt-4"><Notice tone="error">{error}</Notice></div>}
        {aviso && <div className="mt-4"><Notice tone="success">{aviso}</Notice></div>}

        {puedeAdministrar&&pendiente?.scope===scope&&<div role="status" className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-900"><span>Hay un movimiento de inventario pendiente de confirmación.</span><button type="button" disabled={guardandoStock} onClick={()=>void confirmarMovimiento(pendiente)} className="rounded-lg border border-amber-400 px-3 py-2 font-semibold disabled:opacity-50">Confirmar movimiento pendiente</button></div>}
        {/* RESUMEN */}
        <InventorySummary totalProductos={totalProductos} piezasInventario={piezasInventario} kilosInventario={kilosInventario} valorInventario={valorInventario} productosStockBajo={productosStockBajo} puedeAdministrar={puedeAdministrar} formatoCantidadKg={formatoCantidadKg} formatoDinero={formatoDinero} />

        <InventoryFilters query={busqueda} onQuery={setBusqueda} filter={filtroStock}
          onFilter={setFiltroStock} count={productosFiltrados.length} />
        {puedeAdministrar && (
          <div className="mt-3">
            <button type="button" aria-expanded={mostrarEliminados}
              onClick={() => setMostrarEliminados(v => !v)}
              className="text-sm font-medium text-slate-600 hover:text-green-700">
              {mostrarEliminados ? "Ocultar productos eliminados" : "Ver productos eliminados"}
            </button>
            {mostrarEliminados && (
              <section className="mt-3 space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
                <h2 className="font-bold text-slate-900">Productos eliminados</h2>
                <p className="text-sm text-slate-500">Puedes restaurar un producto para volver a utilizarlo o registrar una devolución. Se conserva su historial.</p>
                {errorEliminados && <p role="alert" className="text-sm text-red-700">{errorEliminados}</p>}
                {cargandoEliminados ? <Skeleton label="Cargando productos eliminados" count={2}/> : errorEliminados ? <Button tone="secondary" onClick={() => setRevisionEliminados(v => v+1)}>Reintentar</Button> : !eliminados.length ? <p className="text-sm text-slate-500">No hay productos eliminados.</p> :
                  <div className="divide-y divide-slate-200">
                    {eliminados.map(p => <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div className="min-w-0 break-words"><p className="font-medium">{p.name}</p><p className="text-xs text-slate-500">{p.barcode || "Sin código"}</p></div>
                      <button type="button" disabled={cambiandoEstado !== null} onClick={() => revisarEstado(p, false)}
                        className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-green-700 hover:bg-green-50 disabled:opacity-50">{cambiandoEstado === p.id ? "Restaurando..." : "Restaurar"}</button>
                    </div>)}
                  </div>}
              </section>
            )}
          </div>
        )}

        <div className="mt-3">
          <ProductList products={productosFiltrados} canManage={puedeAdministrar}
            filtered={!!busqueda.trim() || filtroStock !== "todos"}
            onClear={() => { setBusqueda(""); setFiltroStock("todos"); }}
            onEdit={abrirEditor} onPolicy={product=>{setError("");setPolicyProduct({product,scope});}} onStock={abrirExistencias} money={formatoDinero} quantity={formatoCantidadKg}/>
        </div>
      </div>

      {puedeAdministrar && mostrarNuevoProducto && <ProductForm
        value={nuevoProducto} saving={guardandoProducto} error={error}
        onChange={patch => setNuevoProducto(prev => ({ ...prev, ...patch }))}
        onSubmit={crearProducto} onDismiss={cerrarNuevoProductoDesdeExterior}
        onCancel={() => { setError(""); setMostrarNuevoProducto(false); }}
      />}
      {puedeAdministrar && productoEditando && <ProductForm
        value={productoEditado} product={productoEditando} saving={guardandoEdicion}
        deleting={cambiandoEstado !== null} error={error}
        onChange={patch => setProductoEditado(prev => ({ ...prev, ...patch }))}
        onSubmit={guardarEdicion} onDismiss={cerrarEditorDesdeExterior}
        onCancel={() => { setError(""); setProductoEditando(null); }}
        onDelete={() => revisarEstado(productoEditando, true)}
      />}

      {puedeAdministrar&&policyProduct?.scope===scope&&<BranchProductPolicyDialog key={scope+policyProduct.product.id} product={policyProduct.product} branchId={sucursalActiva.id} branchName={sucursalActiva.name} onClose={()=>setPolicyProduct(null)} onSaved={()=>{if(scopeActual.current!==scope)return;setPolicyProduct(null);setAviso("Política de sucursal actualizada.");cache.clear();void cargarProductos();}}/>}
      {puedeAdministrar && productoSeleccionado && <Modal title="Gestionar existencias"
        busy={guardandoStock} onDismiss={cerrarExistenciasDesdeExterior}>
      <p className="mt-2 text-sm text-slate-500">{productoSeleccionado.name}</p>
      <div className="mt-5 flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-4">
        <span className="text-sm text-slate-600">Existencias actuales</span>
        <strong className="text-lg text-slate-900">{formatoCantidadKg(productoSeleccionado.stock)} {productoSeleccionado.sale_unit === "kg" ? "kg" : "pzas"}</strong>
      </div>
      <fieldset disabled={guardandoStock} className="mt-5 space-y-3">
        <legend className="sr-only">Tipo de movimiento</legend>
        {([
          { tipo: "entry", titulo: "Entrada (+)", detalle: "Agregar mercancía al inventario." },
          { tipo: "exit", titulo: "Salida (-)", detalle: "Retirar mercancía del inventario." },
        ] as const).map(opcion => (
          <label key={opcion.tipo} className={`flex cursor-pointer items-center gap-3 rounded-xl border p-4 transition ${tipoMovimiento === opcion.tipo ? "border-green-600 bg-green-50" : "border-slate-200 bg-white hover:bg-slate-50"}`}>
            <input type="radio" name="tipo-existencias" value={opcion.tipo} checked={tipoMovimiento === opcion.tipo} onChange={() => { setTipoMovimiento(opcion.tipo); setError(""); }} className="h-4 w-4 shrink-0 accent-green-700" />
            <span><span className="block font-semibold text-slate-900">{opcion.titulo}</span><span className="block text-sm text-slate-500">{opcion.detalle}</span></span>
          </label>
        ))}
      </fieldset>
      <div className="mt-5">
        <label htmlFor="cantidad-existencias" className="text-sm font-semibold text-slate-700">Cantidad ({productoSeleccionado.sale_unit === "kg" ? "kg" : "pzas"})</label>
        <Input id="cantidad-existencias" aria-invalid={!!cantidadAgregar.trim() && !vistaMovimiento?.valido} type="text" inputMode={productoSeleccionado.sale_unit === "kg" ? "decimal" : "numeric"} value={cantidadAgregar} onChange={e => { setCantidadAgregar(e.target.value); setError(""); }} disabled={guardandoStock}
          placeholder={productoSeleccionado.sale_unit === "kg" ? "Ej. 1.250" : "Ej. 2"}
          className="mt-2" />
        {cantidadAgregar.trim() && !vistaMovimiento && <p className="mt-2 text-xs text-red-700">Ingresa una cantidad positiva {productoSeleccionado.sale_unit === "kg" ? "con hasta 3 decimales" : "en piezas completas"}.</p>}
        {vistaMovimiento && !vistaMovimiento.valido && <p className="mt-2 text-xs text-red-700">{vistaMovimiento.resultado < 0 ? "No hay existencias suficientes para esta salida." : "La cantidad supera el límite permitido."}</p>}
      </div>
      <div className="mt-4">
        <label htmlFor="motivo-existencias" className="text-sm font-medium text-slate-700">Motivo (opcional)</label>
        <Input id="motivo-existencias" value={motivoMovimiento} onChange={e => setMotivoMovimiento(e.target.value)} disabled={guardandoStock} maxLength={250} placeholder="Ej. Reposición, merma o daño" className="mt-2" />
      </div>
      <div className="mt-5 flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4" aria-live="polite">
        <span className="text-sm font-semibold text-slate-700">Resultado estimado</span>
        <strong className={vistaMovimiento?.valido ? "text-xl text-green-700" : "text-xl text-slate-500"}>{vistaMovimiento?.valido ? formatoCantidadKg(vistaMovimiento.resultado) + (productoSeleccionado.sale_unit === "kg" ? " kg" : " pzas") : "—"}</strong>
      </div>
      {error && <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <Button onClick={() => registrarMovimiento()} busy={guardandoStock}
          disabled={!vistaMovimiento?.valido || sucursalActiva.id !== sucursalMovimiento} className="mt-5 w-full">
          {guardandoStock ? "Guardando..." : "Registrar movimiento"}
        </Button>
        <Button tone="secondary" onClick={cerrarExistencias} disabled={guardandoStock} className="mt-3 w-full">Cerrar</Button>
      </Modal>}
      {puedeAdministrar && confirmation?.scope === scope && <ConfirmDialog
        title={confirmation.title} action={confirmation.action} danger={confirmation.danger}
        onDismiss={() => setConfirmation(null)}
        onConfirm={() => {
          setConfirmation(null);
          if (confirmation.scope === scopeActual.current) confirmation.run();
        }}>
        {confirmation.message}
      </ConfirmDialog>}
    </main>
  );
}
