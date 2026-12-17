"use client";

import {useDisplayCache,SnapshotNotice} from "../components/DisplayCache";
import {PageLoading} from "../components/RouteLoading";
import {Skeleton as LoadingSkeleton} from "../components/ui";
import ActionIcon from "@/components/ActionIcon";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";
import { useDurableOperation } from "@/lib/pos-durable-operation";
import OperationRecoveryPanel from "@/app/components/OperationRecoveryPanel";

type ProductoTransferencia = {
  id: string;
  name: string;
  barcode: string | null;
  sale_unit: "piece" | "kg";
  stock: number;
};

type ItemTransferencia = ProductoTransferencia & {
  quantity: number;
};

type TransferenciaEntrante = {
  id: string;
  source_branch_id: string;
  destination_branch_id: string;
  status: "in_transit" | "received" | "cancelled";
  note: string | null;
  sent_at: string;
  source_branch: {
    name: string;
  } | null;
  items: {
    product_id: string;
    product_name: string;
    sale_unit: "piece" | "kg";
    quantity: number;
  }[];
};

type TransferenciaHistorial = {
  id: string;
  source_branch_id: string;
  destination_branch_id: string;
  status: "in_transit" | "received" | "cancelled";
  note: string | null;
  sent_at: string;
  received_at: string | null;

  source_branch: {
    name: string;
  } | null;

  destination_branch: {
    name: string;
  } | null;

  items: {
    product_id: string;
    product_name: string;
    sale_unit: "piece" | "kg";
    quantity: number;
  }[];
};

const emptyHistoryFilters={folio:"",from:"",to:"",product:"",counterparty:"",status:""};
const HISTORY_PAGE_SIZE=25;
type HistoryPage={rows:TransferenciaHistorial[];total:number;branches:{id:string;name:string}[]};
const historyInput="mt-1 block min-w-0 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";

export default function TransferenciasContent({ soloRegistro = false, onClose }: { soloRegistro?: boolean; onClose?: (message?: string) => void }) {
const {
  perfil,
  sucursales,
  sucursalActiva,
  cargandoSucursales,
} = useAuth();

  const [productos, setProductos] = useState<
    ProductoTransferencia[]
  >([]);

  const [mostrarRegistro, setMostrarRegistro] = useState(soloRegistro);
  const modal = useRef<HTMLDialogElement>(null);
  const [destinoId, setDestinoId] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [items, setItems] = useState<ItemTransferencia[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

const operation=useDurableOperation("transfer",sucursalActiva?.id,null,perfil?.role==="admin"?perfil.id:undefined);
const enviando=operation.busy;

const [cancelandoId, setCancelandoId] = useState<string | null>(null);

const [mensajeExito, setMensajeExito] = useState("");

useEffect(() => {
  const dialog = modal.current;
  if (mostrarRegistro && dialog && !dialog.open) dialog.showModal();
  return () => { if (dialog?.open) dialog.close(); };
}, [mostrarRegistro, loading, cargandoSucursales, perfil?.role]);

function cerrarRegistro(explicit = false) {
  if (enviando) return;
  const dirty = Boolean(destinoId) || items.length > 0;
  if (dirty && (!explicit || !window.confirm("¿Descartar los datos de esta transferencia?"))) return;
  setItems([]); setDestinoId(""); setBusqueda(""); setError("");
  setMostrarRegistro(false);
  if (soloRegistro) onClose?.();
}

const [
  transferenciasEntrantes,
  setTransferenciasEntrantes,
] = useState<TransferenciaEntrante[]>([]);

const [
  cargandoTransferencias,
  setCargandoTransferencias,
] = useState(false);

const [
  recibiendoId,
  setRecibiendoId,
] = useState<string | null>(null);

const [historyDraft,setHistoryDraft]=useState(emptyHistoryFilters);
const [historyFilters,setHistoryFilters]=useState(emptyHistoryFilters);
const [historyPage,setHistoryPage]=useState(0);
const [historyRevision,setHistoryRevision]=useState(0);
const [historyValidation,setHistoryValidation]=useState("");
const [historyResult,setHistoryResult]=useState<{key:string;branch:string;data:HistoryPage|null;error:string}|null>(null);
const historyBranch=sucursalActiva?.id??"";
const historyKey=JSON.stringify([perfil?.id,historyBranch,historyFilters,historyPage,historyRevision]);
const cache=useDisplayCache();
const historyCacheKey="transfers:"+historyKey;
const currentHistory=historyResult?.key===historyKey?historyResult:null;
const cachedHistory=!currentHistory&&!soloRegistro&&!cargandoSucursales&&perfil?.role==="admin"&&historyBranch?cache.get<HistoryPage>(historyCacheKey):undefined;
const displayHistory=currentHistory?.data??cachedHistory;
const historialTransferencias=displayHistory?.rows??[];
const historyTotal=displayHistory?.total??0;
const historyBranches=historyResult?.branch===historyBranch?historyResult.data?.branches??[]:[];
const cargandoHistorial=!currentHistory;

useEffect(()=>{
  if(soloRegistro||cargandoSucursales||!historyBranch||perfil?.role!=="admin")return;
  let active=true;
  void (async()=>{
    try {
      const {data,error}=await supabase.rpc("list_inventory_transfer_history",{
        p_branch_id:historyBranch,p_folio:historyFilters.folio.trim()||null,p_from:historyFilters.from||null,
        p_to:historyFilters.to||null,p_product:historyFilters.product.trim()||null,
        p_counterparty:historyFilters.counterparty||null,p_status:historyFilters.status||null,
        p_offset:historyPage*HISTORY_PAGE_SIZE,p_limit:HISTORY_PAGE_SIZE,
      });
      if(error)throw error;
      if(!Array.isArray(data?.rows)||!Array.isArray(data?.branches)||!Number.isSafeInteger(data?.total)||data.total<0)throw new Error("Respuesta de historial inválida");
      if(!active)return;
      const last=Math.max(0,Math.ceil(data.total/HISTORY_PAGE_SIZE)-1);
      if(historyPage>last){setHistoryPage(last);return;}
      const normalized:HistoryPage={...data,rows:data.rows.map((t:TransferenciaHistorial)=>({...t,items:(t.items??[]).map(i=>({...i,quantity:Number(i.quantity)}))}))};
      cache.set(historyCacheKey,normalized);setHistoryResult({key:historyKey,branch:historyBranch,data:normalized,error:""});
    }catch(e){
      if(active){cache.delete(historyCacheKey);setHistoryResult({key:historyKey,branch:historyBranch,data:null,error:e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudo cargar el historial."});}
    }
  })();
  return()=>{active=false;};
},[historyKey,historyBranch,historyFilters,historyPage,soloRegistro,cargandoSucursales,perfil?.role,cache,historyCacheKey]);

function cargarHistorialTransferencias(){if(!soloRegistro){cache.clear();setHistoryRevision(n=>n+1);}}
function applyHistoryFilters(){
  if(historyDraft.from&&historyDraft.to&&historyDraft.from>historyDraft.to){setHistoryValidation("La fecha inicial debe ser anterior o igual a la final.");return;}
  setHistoryValidation("");setHistoryPage(0);setHistoryFilters({...historyDraft});cargarHistorialTransferencias();
}
function clearHistoryFilters(){setHistoryValidation("");setHistoryDraft(emptyHistoryFilters);setHistoryFilters(emptyHistoryFilters);setHistoryPage(0);cargarHistorialTransferencias();}
useEffect(()=>{
  setHistoryDraft(emptyHistoryFilters);setHistoryFilters(emptyHistoryFilters);setHistoryPage(0);setHistoryValidation("");
},[historyBranch,perfil?.id]);

  const sucursalesDestino = useMemo(
    () =>
      sucursales.filter(
        (sucursal) =>
          sucursal.id !== sucursalActiva?.id
      ),
    [sucursales, sucursalActiva?.id]
  );

  const productosFiltrados = useMemo(() => {
    const texto = busqueda.trim().toLowerCase();

    if (!texto) return productos;

    return productos.filter(
      (producto) =>
        producto.name
          .toLowerCase()
          .includes(texto) ||
        producto.barcode
          ?.toLowerCase()
          .includes(texto)
    );
  }, [productos, busqueda]);

  useEffect(() => {
    if (cargandoSucursales) return;

    setDestinoId("");
    setItems([]);

    if (!sucursalActiva) {
      setProductos([]);
      setLoading(false);
      return;
    }

cargarInventarioOrigen();
if (!soloRegistro) { cargarTransferenciasEntrantes(); }

  }, [
    cargandoSucursales,
    sucursalActiva?.id,
    soloRegistro,
  ]);

async function recibirTransferencia(
  transferId: string
) {
  if (recibiendoId) {
    return;
  }

  setRecibiendoId(transferId);
  setError("");
  setMensajeExito("");

  try {
    const {
      data,
      error: recepcionError,
    } = await supabase.rpc(
      "receive_inventory_transfer",
      {
        p_transfer_id: transferId,
      }
    );

    if (recepcionError) {
      throw recepcionError;
    }

    if (!data) {
      throw new Error(
        "No se recibió el identificador de la transferencia."
      );
    }

await Promise.all([
  cargarInventarioOrigen(),
  cargarTransferenciasEntrantes(),
  cargarHistorialTransferencias(),
]);

    setMensajeExito(
      "Transferencia recibida correctamente. El inventario de la sucursal fue actualizado."
    );
  } catch (error: any) {
    console.error(
      "Error recibiendo transferencia:",
      error
    );

    setError(
      error?.message ||
        "No se pudo recibir la transferencia."
    );
  } finally {
    setRecibiendoId(null);
  }
}

async function cancelarTransferencia(
  transferId: string
) {
  if (cancelandoId) {
    return;
  }

  const confirmar = window.confirm(
    "¿Cancelar esta transferencia? El inventario enviado regresará a la sucursal de origen."
  );

  if (!confirmar) {
    return;
  }

  setCancelandoId(transferId);
  setError("");
  setMensajeExito("");

  try {
    const {
      data,
      error: cancelacionError,
    } = await supabase.rpc(
      "cancel_inventory_transfer",
      {
        p_transfer_id: transferId,
      }
    );

    if (cancelacionError) {
      throw cancelacionError;
    }

    if (!data) {
      throw new Error(
        "No se recibió el identificador de la transferencia."
      );
    }

    await Promise.all([
      cargarInventarioOrigen(),
      cargarTransferenciasEntrantes(),
      cargarHistorialTransferencias(),
    ]);

    setMensajeExito(
      "Transferencia cancelada correctamente. El inventario regresó a la sucursal de origen."
    );
  } catch (error: any) {
    console.error(
      "Error cancelando transferencia:",
      error
    );

    setError(
      error?.message ||
        "No se pudo cancelar la transferencia."
    );
  } finally {
    setCancelandoId(null);
  }
}

  async function cargarTransferenciasEntrantes() {
  if (!sucursalActiva) {
    setTransferenciasEntrantes([]);
    return;
  }

  setCargandoTransferencias(true);

  try {
    const {
      data,
      error: transferenciasError,
    } = await supabase
      .from("inventory_transfers")
      .select(`
        id,
        source_branch_id,
        destination_branch_id,
        status,
        note,
        sent_at,
        source_branch:branches!inventory_transfers_source_branch_id_fkey (
          name
        ),
        items:inventory_transfer_items (
          product_id,
          product_name,
          sale_unit,
          quantity
        )
      `)
      .eq(
        "destination_branch_id",
        sucursalActiva.id
      )
      .eq("status", "in_transit")
      .order("sent_at", {
        ascending: false,
      });

    if (transferenciasError) {
      throw transferenciasError;
    }

    const normalizadas: TransferenciaEntrante[] =
      (data ?? []).map((transferencia: any) => ({
        ...transferencia,
        items: (transferencia.items ?? []).map(
          (item: any) => ({
            ...item,
            quantity: Number(item.quantity),
          })
        ),
      }));

    setTransferenciasEntrantes(normalizadas);
  } catch (error: any) {
    console.error(
      "Error cargando transferencias entrantes:",
      error
    );

    setError(
      error?.message ||
        "No se pudieron cargar las transferencias pendientes."
    );

    setTransferenciasEntrantes([]);
  } finally {
    setCargandoTransferencias(false);
  }
}

  async function cargarInventarioOrigen() {
    if (!sucursalActiva) return;

    setLoading(true);
    setError("");

    try {
      const {
        data,
        error: inventarioError,
      } = await supabase
        .from("branch_inventory")
        .select(`
          stock,
          product:products!inner (
            id,
            name,
            barcode,
            sale_unit
          )
        `)
        .eq("branch_id", sucursalActiva.id);

      if (inventarioError) {
        throw inventarioError;
      }

      const inventario =
        (data ?? [])
          .map((item: any) => ({
            id: item.product.id,
            name: item.product.name,
            barcode: item.product.barcode,
            sale_unit:
              item.product.sale_unit ?? "piece",
            stock: Number(item.stock),
          }))
          .filter(
            (producto) => producto.stock > 0
          )
          .sort((a, b) =>
            a.name.localeCompare(b.name)
          );

      setProductos(inventario);
    } catch (error: any) {
      console.error(
        "Error cargando inventario para transferencia:",
        error
      );

      setError(
        error?.message ||
          "No se pudo cargar el inventario."
      );

      setProductos([]);
    } finally {
      setLoading(false);
    }
  }

  function agregarProducto(
  producto: ProductoTransferencia
) {
  setError("");

  setItems((actuales) => {
    const yaExiste = actuales.some(
      (item) => item.id === producto.id
    );

    if (yaExiste) {
      return actuales;
    }

    return [
      ...actuales,
      {
        ...producto,
        quantity:
          producto.sale_unit === "kg"
            ? Math.min(1, producto.stock)
            : 1,
      },
    ];
  });
}

function quitarProducto(productId: string) {
  setItems((actuales) =>
    actuales.filter(
      (item) => item.id !== productId
    )
  );
}

function cambiarCantidad(
  productId: string,
  valor: string
) {
  if (valor === "") {
    setItems((actuales) =>
      actuales.map((item) =>
        item.id === productId
          ? {
              ...item,
              quantity: 0,
            }
          : item
      )
    );

    return;
  }

  const cantidad = Number(valor);

  if (
    !Number.isFinite(cantidad) ||
    cantidad < 0
  ) {
    return;
  }

  setItems((actuales) =>
    actuales.map((item) => {
      if (item.id !== productId) {
        return item;
      }

      let nuevaCantidad = cantidad;

      if (item.sale_unit === "piece") {
        nuevaCantidad = Math.trunc(
          nuevaCantidad
        );
      }

      if (nuevaCantidad > item.stock) {
        nuevaCantidad = item.stock;
      }

      return {
        ...item,
        quantity: nuevaCantidad,
      };
    })
  );
}

async function enviarTransferencia() {
 if(!sucursalActiva||!destinoId||!items.length||enviando||!operation.ready||operation.row)return;
 if(!items.every(item=>item.quantity>0&&item.quantity<=item.stock&&(item.sale_unit!=="piece"||Number.isInteger(item.quantity)))){setError("Revisa las cantidades de los productos.");return;}
 setError("");setMensajeExito("");
 const id=crypto.randomUUID();
 const result=await operation.submit(id,{p_transfer_id:id,p_source_branch_id:sucursalActiva.id,p_destination_branch_id:destinoId,p_items:items.map(item=>({product_id:item.id,quantity:item.quantity})),p_note:null});
 if(result?.status==="committed")await Promise.all([cargarInventarioOrigen(),cargarHistorialTransferencias()]);
}
async function finishTransfer(committed:boolean){
 if(!committed)return;
 setItems([]);setDestinoId("");setBusqueda("");setMostrarRegistro(false);
 const mensaje="Transferencia enviada correctamente. El inventario quedó en tránsito.";
 if(soloRegistro)onClose?.(mensaje);else{setMensajeExito(mensaje);await Promise.all([cargarInventarioOrigen(),cargarHistorialTransferencias()]);}
}
const transferenciaValida =
  Boolean(destinoId) &&
  items.length > 0 &&
  items.every(
    (item) =>
      item.quantity > 0 &&
      item.quantity <= item.stock &&
      (item.sale_unit !== "piece" ||
        Number.isInteger(item.quantity))
  );

  const dialogoRegistro = mostrarRegistro && (
    <dialog ref={modal} aria-labelledby="transfer-registration-title"
      className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-5xl overflow-y-auto rounded-3xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-(--pos-overlay-color)/55"
      onCancel={event => { event.preventDefault(); cerrarRegistro(true); }}
      onClick={event => { if (event.target === event.currentTarget) { const r = event.currentTarget.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) cerrarRegistro(); } }}>
      <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-4 sm:px-6">
        <h2 id="transfer-registration-title" className="text-xl font-bold">Nueva transferencia</h2>
        <button type="button" disabled={enviando} onClick={() => cerrarRegistro(true)} className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Cerrar</button>
      </div>
      <div className="p-4 sm:p-6">
        {perfil?.role==="admin"&&sucursalActiva&&<OperationRecoveryPanel operation={operation} onAcknowledged={committed=>void finishTransfer(committed)} onResult={()=>void Promise.all([cargarInventarioOrigen(),cargarHistorialTransferencias()])}/>}
        {error && <p role="alert" className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {perfil?.role !== "admin" ? <p className="text-slate-600">No tienes permiso para gestionar transferencias.</p> :
          cargandoSucursales || loading ? <p className="text-slate-500">Cargando inventario...</p> :
          !sucursalActiva ? <p className="text-slate-600">Selecciona una sucursal activa para registrar una transferencia.</p> :
          <fieldset disabled={enviando||!operation.ready||!!operation.row} className="min-w-0 border-0 p-0">
          <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,340px)]">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Sucursal origen
                </p>

                <h2 className="mt-1 text-xl font-bold text-slate-900">
                  {sucursalActiva.name}
                </h2>
              </div>

              <div className="mt-6">
                <label className="text-sm font-semibold text-slate-700">
                  Buscar producto
                </label>

                <input
                  type="text"
                  value={busqueda}
                  onChange={(e) =>
                    setBusqueda(e.target.value)
                  }
                  placeholder="Nombre o código de barras"
                  className="mt-2 w-full rounded-xl border border-slate-200 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-green-400 focus:ring-4 focus:ring-green-100"
                />
              </div>

              <div className="mt-5 overflow-hidden rounded-xl border border-slate-200">
                {productosFiltrados.length === 0 ? (
                  <div className="p-6 text-center text-sm text-slate-500">
                    No hay productos con existencias disponibles.
                  </div>
                ) : (
                  productosFiltrados.map(
                    (producto) => (
                      <div
                        key={producto.id}
                        className="flex items-center justify-between gap-4 border-b border-slate-100 px-4 py-4 last:border-b-0"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-900">
                            {producto.name}
                          </p>

                          <p className="mt-1 text-xs text-slate-500">
                            Disponible:{" "}
                            {producto.stock}{" "}
                            {producto.sale_unit ===
                            "kg"
                              ? "kg"
                              : producto.stock === 1
                                ? "pieza"
                                : "piezas"}
                          </p>
                        </div>

<button
  type="button"
  onClick={() =>
    agregarProducto(producto)
  }
  disabled={items.some(
    (item) => item.id === producto.id
  )}
  className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
    items.some(
      (item) => item.id === producto.id
    )
      ? "cursor-not-allowed bg-slate-100 text-slate-400"
      : "bg-green-50 text-green-700 hover:bg-green-100"
  }`}
>
  {items.some(
    (item) => item.id === producto.id
  )
    ? "Agregado"
    : "Agregar"}
</button>
                      </div>
                    )
                  )
                )}
              </div>
            </section>

            <aside className="h-fit rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-lg font-bold text-slate-900">
                Datos de envío
              </h2>

              <div className="mt-5">
                <label className="text-sm font-semibold text-slate-700">
                  Sucursal destino
                </label>

                <select
                  value={destinoId}
                  onChange={(e) =>
                    setDestinoId(e.target.value)
                  }
                  className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none"
                >
                  <option value="">
                    Selecciona una sucursal
                  </option>

                  {sucursalesDestino.map(
                    (sucursal) => (
                      <option
                        key={sucursal.id}
                        value={sucursal.id}
                      >
                        {sucursal.name}
                      </option>
                    )
                  )}
                </select>
              </div>

<div className="mt-6">
  <div className="flex items-center justify-between">
    <p className="text-sm font-semibold text-slate-700">
      Productos seleccionados
    </p>

    <span className="text-xs text-slate-400">
      {items.length}
    </span>
  </div>

  {items.length === 0 ? (
    <div className="mt-3 rounded-xl bg-slate-50 p-4">
      <p className="text-sm text-slate-500">
        Todavía no has agregado productos.
      </p>
    </div>
  ) : (
    <div className="mt-3 space-y-3">
      {items.map((item) => (
        <div
          key={item.id}
          className="rounded-xl border border-slate-200 p-3"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900">
                {item.name}
              </p>

              <p className="mt-1 text-xs text-slate-500">
                Disponible: {item.stock}{" "}
                {item.sale_unit === "kg"
                  ? "kg"
                  : item.stock === 1
                    ? "pieza"
                    : "piezas"}
              </p>
            </div>

            <button
              type="button"
              onClick={() =>
                quitarProducto(item.id)
              }
              className="text-xs font-semibold text-red-600 hover:text-red-700"
            >
              Quitar
            </button>
          </div>

          <div className="mt-3">
            <label className="text-xs font-medium text-slate-500">
              Cantidad a enviar
            </label>

            <div className="mt-1 flex items-center gap-2">
              <input
                type="number"
                min={
                  item.sale_unit === "kg"
                    ? "0.001"
                    : "1"
                }
                max={item.stock}
                step={
                  item.sale_unit === "kg"
                    ? "0.001"
                    : "1"
                }
                value={
                  item.quantity === 0
                    ? ""
                    : item.quantity
                }
                onChange={(e) =>
                  cambiarCantidad(
                    item.id,
                    e.target.value
                  )
                }
                className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none focus:border-green-400 focus:ring-4 focus:ring-green-100"
              />

              <span className="w-14 text-xs text-slate-500">
                {item.sale_unit === "kg"
                  ? "kg"
                  : "pzas."}
              </span>
            </div>
          </div>
        </div>
      ))}
    </div>
  )}
</div>

<button
  type="button"
  onClick={enviarTransferencia}
  disabled={
    !transferenciaValida || enviando
  }
  className={`mt-5 w-full rounded-xl px-4 py-3 font-semibold transition ${
    transferenciaValida && !enviando
      ? "bg-green-600 text-white hover:bg-green-700"
      : "cursor-not-allowed bg-slate-200 text-slate-500"
  }`}
>
  {enviando
    ? "Enviando..."
    : "Enviar transferencia"}
</button>

          </aside>
        </div>
          </fieldset>}
      </div>
    </dialog>
  );

  if (soloRegistro) return dialogoRegistro;

  if ((cargandoSucursales || loading) && !mostrarRegistro) return <PageLoading path="/transferencias"/>;

  if (perfil?.role !== "admin") {
    return (
      <main className="min-h-screen bg-slate-50 p-4 sm:p-6">
        <div className="mx-auto max-w-7xl">
          <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-xl">
              <ActionIcon name="lock-keyhole" />
            </div>

            <h1 className="mt-5 text-2xl font-bold text-slate-900">
              Sin acceso a transferencias
            </h1>

            <p className="mt-2 max-w-xl text-sm leading-6 text-slate-500">
              No tienes permiso para gestionar transferencias de inventario
              entre sucursales.
            </p>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 p-4 sm:p-6">
      <div className="mx-auto max-w-7xl">
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div><h1 className="text-3xl font-bold tracking-tight text-slate-900">Transferencias</h1>
          <p className="mt-2 text-slate-500">Envía mercancía entre las sucursales de tu negocio.</p></div>
          <button type="button" disabled={!sucursalActiva || loading || enviando} onClick={() => { setError(""); setMostrarRegistro(true); }} className="rounded-xl bg-green-600 px-5 py-3 font-semibold text-white hover:bg-green-700 disabled:opacity-50">+ Nueva transferencia</button>
        </div>

        {!mostrarRegistro&&<OperationRecoveryPanel operation={operation} onAcknowledged={committed=>void finishTransfer(committed)} onResult={()=>void Promise.all([cargarInventarioOrigen(),cargarHistorialTransferencias()])}/>}
        {error && (
          <div className="mb-6 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

{mensajeExito && (
  <div className="mb-6 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
    {mensajeExito}
  </div>
)}

        {!sucursalActiva && (<div className="rounded-2xl border border-slate-200 bg-white p-6">
            <p className="font-semibold text-slate-900">
              No hay una sucursal activa
            </p>

            <p className="mt-1 text-sm text-slate-500">
              Selecciona una sucursal para administrar sus transferencias.
            </p>
          </div>)}
        {dialogoRegistro}


      {sucursalActiva && (
        <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">

  <div>
    <h2 className="mt-1 text-xl font-bold text-slate-900">
      Transferencias por recibir
    </h2>

    <p className="mt-1 text-sm text-slate-500">
      Mercancía enviada a {sucursalActiva.name}.
    </p>
  </div>

  {cargandoTransferencias ? (
    <div className="mt-6"><LoadingSkeleton label="Cargando transferencias" count={2}/></div>
  ) : transferenciasEntrantes.length === 0 ? (
    <div className="mt-6 rounded-xl bg-slate-50 p-5">
      <p className="text-sm text-slate-500">
        No hay transferencias pendientes de recepción.
      </p>
    </div>
  ) : (
    <div className="mt-6 space-y-4">
      {transferenciasEntrantes.map(
        (transferencia) => (
          <div
            key={transferencia.id}
            className="rounded-xl border border-slate-200 p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-semibold text-slate-900">
                  Desde{" "}
                  {transferencia.source_branch?.name ??
                    "Sucursal"}
                </p>

                <p className="mt-1 text-xs text-slate-500">
                  {new Date(
                    transferencia.sent_at
                  ).toLocaleString("es-MX",{timeZone:"America/Mexico_City"})}
                </p>
              </div>

              <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700">
                En tránsito
              </span>
            </div>

            <div className="mt-4 divide-y divide-slate-100 rounded-lg bg-slate-50 px-3">
              {transferencia.items.map(
                (item) => (
                  <div
                    key={item.product_id}
                    className="flex items-center justify-between gap-4 py-3"
                  >
                    <span className="text-sm font-medium text-slate-700">
                      {item.product_name}
                    </span>

                    <span className="text-sm font-semibold text-slate-900">
                      {item.quantity}{" "}
                      {item.sale_unit === "kg"
                        ? "kg"
                        : item.quantity === 1
                          ? "pieza"
                          : "piezas"}
                    </span>
                  </div>
                )
              )}
            </div>
<button
  type="button"
  onClick={() =>
    recibirTransferencia(
      transferencia.id
    )
  }
  disabled={recibiendoId !== null}
  className={`mt-4 w-full rounded-xl px-4 py-3 text-sm font-semibold transition ${
    recibiendoId === null
      ? "bg-emerald-600 text-white hover:bg-emerald-700"
      : "cursor-not-allowed bg-slate-200 text-slate-500"
  }`}
>
  {recibiendoId === transferencia.id
    ? "Recibiendo..."
    : "Recibir transferencia"}
</button>
          </div>
        )
      )}
    </div>
  )}
        </section>
      )}

{sucursalActiva && (
  <section aria-label="Historial de transferencias" className="mt-8 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
    <div>
      <h2 className="mt-1 text-xl font-bold text-slate-900">
        Historial de transferencias
      </h2>

      <p className="mt-1 text-sm text-slate-500">
        Todas las transferencias enviadas o recibidas por{" "}
        {sucursalActiva.name}.
      </p>
    </div>

    <form aria-label="Filtros de historial" className="mt-5 space-y-3" onSubmit={e=>{e.preventDefault();applyHistoryFilters();}}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="text-sm font-medium">Folio<input className={historyInput} maxLength={100} value={historyDraft.folio} placeholder="Folio completo o parcial" onChange={e=>setHistoryDraft(v=>({...v,folio:e.target.value}))}/></label>
        <label className="text-sm font-medium">Producto<input className={historyInput} maxLength={200} value={historyDraft.product} placeholder="Nombre, código de barras o ID" onChange={e=>setHistoryDraft(v=>({...v,product:e.target.value}))}/></label>
        <label className="text-sm font-medium">Sucursal de origen o destino<select aria-label="Sucursal de origen o destino" className={historyInput} value={historyDraft.counterparty} onChange={e=>setHistoryDraft(v=>({...v,counterparty:e.target.value}))}><option value="">Todas las relacionadas</option>{historyBranches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <label className="text-sm font-medium">Desde (envío)<input className={historyInput} type="date" value={historyDraft.from} onChange={e=>setHistoryDraft(v=>({...v,from:e.target.value}))}/></label>
        <label className="text-sm font-medium">Hasta (envío)<input className={historyInput} type="date" value={historyDraft.to} onChange={e=>setHistoryDraft(v=>({...v,to:e.target.value}))}/></label>
        <label className="text-sm font-medium">Estado<select aria-label="Estado" className={historyInput} value={historyDraft.status} onChange={e=>setHistoryDraft(v=>({...v,status:e.target.value}))}><option value="">Todos</option><option value="in_transit">En tránsito</option><option value="received">Recibida</option><option value="cancelled">Cancelada</option></select></label>
      </div>
      <p className="text-xs text-slate-500">Fechas de envío · horario de Ciudad de México. La búsqueda incluye transferencias antiguas.</p>
      {historyValidation&&<p role="alert" className="text-sm text-red-700">{historyValidation}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="rounded-lg bg-green-700 px-4 py-2 text-sm font-semibold text-white">Buscar transferencias</button>
        <button type="button" onClick={clearHistoryFilters} className="rounded-lg border px-4 py-2 text-sm font-semibold">Limpiar filtros</button>
        <button type="button" onClick={cargarHistorialTransferencias} className="rounded-lg border px-4 py-2 text-sm font-semibold">Actualizar historial</button>
      </div>
    </form>
    {cachedHistory&&<SnapshotNotice/>}
    {currentHistory?.error ? <p role="alert" className="mt-4 text-sm text-red-700">{currentHistory.error} <button type="button" className="underline" onClick={cargarHistorialTransferencias}>Reintentar</button></p> : cargandoHistorial&&!cachedHistory ? (
      <p className="mt-6 text-sm text-slate-500">
        Cargando historial...
      </p>
    ) : historialTransferencias.length === 0 ? (
      <div className="mt-6 rounded-xl bg-slate-50 p-5">
        <p className="text-sm text-slate-500">
          No hay transferencias que coincidan con los filtros.
        </p>
      </div>
    ) : (
      <div className="mt-6 space-y-4">
        {historialTransferencias.map(
          (transferencia) => {
            const esSalida =
              transferencia.source_branch_id ===
              sucursalActiva.id;

            const sucursalContraria = esSalida
              ? transferencia.destination_branch?.name ??
                "Sucursal"
              : transferencia.source_branch?.name ??
                "Sucursal";

            return (
              <div
                key={transferencia.id}
                className="rounded-xl border border-slate-200 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                          esSalida
                            ? "bg-green-50 text-green-700"
                            : "bg-emerald-50 text-emerald-700"
                        }`}
                      >
                        {esSalida ? "Salida" : "Entrada"}
                      </span>

                      <p className="font-semibold text-slate-900">
                        {esSalida ? "Hacia" : "Desde"}{" "}
                        {sucursalContraria}
                      </p>
                    </div>

                    <p className="mt-2 break-all text-xs text-slate-500">Folio: {transferencia.id}</p>
                    <p className="mt-2 text-xs text-slate-500">
                      Enviada:{" "}
                      {new Date(
                        transferencia.sent_at
                      ).toLocaleString("es-MX",{timeZone:"America/Mexico_City"})}
                    </p>

                    {transferencia.received_at && (
                      <p className="mt-1 text-xs text-slate-500">
                        Recibida:{" "}
                        {new Date(
                          transferencia.received_at
                        ).toLocaleString("es-MX",{timeZone:"America/Mexico_City"})}
                      </p>
                    )}
                  </div>

<span
  className={`rounded-full px-3 py-1 text-xs font-semibold ${
    transferencia.status === "received"
      ? "bg-emerald-50 text-emerald-700"
      : transferencia.status === "cancelled"
        ? "bg-red-50 text-red-700"
        : "bg-amber-50 text-amber-700"
  }`}
>
  {transferencia.status === "received"
    ? "Recibida"
    : transferencia.status === "cancelled"
      ? "Cancelada"
      : "En tránsito"}
</span>
                </div>

                <div className="mt-4 divide-y divide-slate-100 rounded-lg bg-slate-50 px-3">
                  {transferencia.items.map((item) => (
                    <div
                      key={item.product_id}
                      className="flex items-center justify-between gap-4 py-3"
                    >
                      <span className="text-sm font-medium text-slate-700">
                        {item.product_name}
                      </span>

                      <span className="text-sm font-semibold text-slate-900">
                        {item.quantity}{" "}
                        {item.sale_unit === "kg"
                          ? "kg"
                          : item.quantity === 1
                            ? "pieza"
                            : "piezas"}
                      </span>
                    </div>
                  ))}
                </div>

                {transferencia.note && (
                  <div className="mt-3 rounded-lg bg-slate-50 px-3 py-2">
                    <p className="text-xs text-slate-500">
                      Nota
                    </p>

                    <p className="mt-1 text-sm text-slate-700">
                      {transferencia.note}
                    </p>
                  </div>
                )}

{esSalida &&
  transferencia.status === "in_transit" && (
    <div className="mt-4 flex justify-end">
      <button
        type="button"
        onClick={() =>
          cancelarTransferencia(transferencia.id)
        }
        disabled={!!cachedHistory||cancelandoId !== null}
        className="rounded-xl border border-red-200 bg-white px-4 py-2 text-sm font-semibold text-red-600 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {cancelandoId === transferencia.id
          ? "Cancelando..."
          : "Cancelar transferencia"}
      </button>
    </div>
  )}
  
              </div>
            );
          }
        )}
      </div>
    )}
    {currentHistory?.data&&<nav aria-label="Paginación de transferencias" className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
      <p role="status" className="text-sm text-slate-600">{historyTotal?historyPage*HISTORY_PAGE_SIZE+1:0}–{Math.min((historyPage+1)*HISTORY_PAGE_SIZE,historyTotal)} de {historyTotal} transferencias · Página {historyPage+1} de {Math.max(1,Math.ceil(historyTotal/HISTORY_PAGE_SIZE))}</p>
      <div className="flex gap-2">
        <button type="button" disabled={historyPage===0} onClick={()=>setHistoryPage(p=>Math.max(0,p-1))} className="rounded-lg border px-4 py-2 text-sm font-semibold disabled:opacity-50">Anterior</button>
        <button type="button" disabled={(historyPage+1)*HISTORY_PAGE_SIZE>=historyTotal} onClick={()=>setHistoryPage(p=>p+1)} className="rounded-lg border px-4 py-2 text-sm font-semibold disabled:opacity-50">Siguiente</button>
      </div>
    </nav>}
  </section>
)}
      
    </div>
  </main>
  );
}