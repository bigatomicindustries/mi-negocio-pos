"use client";

import {useDisplayCache,SnapshotNotice} from "../components/DisplayCache";
import {PageLoading} from "../components/RouteLoading";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import { nombreRol } from "@/lib/roles";
import { useAuth } from "@/context/AuthContext";

type Movimiento = {
  id: string;
  product_id: string;
  product_name: string | null;
  product_barcode: string | null;

  movement_type:
    | "purchase"
    | "stock_in"
    | "sale"
    | "adjustment"
    | "return"
    | "purchase_cancel";

  quantity: number;
  stock_before: number;
  stock_after: number;

  reference_id: string | null;
  note: string | null;
  created_at: string;

  user_id: string | null;
  user_name: string | null;
  user_role: string | null;
};

type FiltroTipo =
  | "all"
  | "purchase"
  | "stock_in"
  | "sale"
  | "adjustment"
  | "return"
  | "purchase_cancel";

type SucursalHistorial = {
  id: string;
  name: string;
  code: string | null;
  is_main: boolean;
  active: boolean;
};

export default function MovimientosPage() {
  const {
    sucursalActiva,
    cargandoSucursales,
  } = useAuth();

  const cache=useDisplayCache();
  const request=useRef(0);
  const [movimientos, setMovimientos] = useState<Movimiento[]>([]);  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");


const [sucursalesHistorial, setSucursalesHistorial] =
  useState<SucursalHistorial[]>([]);

const [sucursalHistorialId, setSucursalHistorialId] =
  useState<string>("");

  const [busqueda, setBusqueda] = useState("");
  const [filtroTipo, setFiltroTipo] =
    useState<FiltroTipo>("all");

useEffect(()=>{
  if(cargandoSucursales)return;
  let live=true;
  setLoading(true);setError("");setSucursalHistorialId("");setSucursalesHistorial([]);setMovimientos([]);
  async function authorize(){
    try{
      const {data,error}=await supabase.rpc("get_my_branches_history");
      if(!live)return;
      if(error)throw error;
      const branches=(data??[]) as SucursalHistorial[];
      setSucursalesHistorial(branches);
      const initial=branches.find(b=>b.id===sucursalActiva?.id)??branches.find(b=>b.is_main)??branches[0];
      setSucursalHistorialId(initial?.id??"");
      if(!initial)setLoading(false);
    }catch(e){if(live){setError(e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudieron cargar las sucursales.");setLoading(false);}}
  }
  void authorize();return()=>{live=false;request.current++;};
},[cargandoSucursales,sucursalActiva?.id,cache]);
useEffect(()=>{
  if(cargandoSucursales||!sucursalHistorialId||!sucursalesHistorial.some(b=>b.id===sucursalHistorialId))return;
  const id=++request.current, key="movements:"+sucursalHistorialId;
  setLoading(true);setError("");setMovimientos([]);
  void (async()=>{
    try{
      const {data,error}=await supabase.rpc("get_inventory_movements",{p_branch_id:sucursalHistorialId});
      if(id!==request.current)return;
      if(error)throw error;
      const rows=(data??[]) as Movimiento[];
      cache.set(key,rows);setMovimientos(rows);
    }catch(e){if(id===request.current){cache.delete(key);setError(e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudieron cargar los movimientos.");}}
    finally{if(id===request.current)setLoading(false);}
  })();
  return()=>{request.current++;};
},[cargandoSucursales,sucursalHistorialId,sucursalesHistorial,cache]);
const cachedMovements=loading&&!error&&!cargandoSucursales&&sucursalHistorialId&&sucursalesHistorial.some(b=>b.id===sucursalHistorialId)?cache.get<Movimiento[]>("movements:"+sucursalHistorialId):undefined;
const displayMovimientos=cachedMovements??movimientos;
  const movimientosFiltrados = useMemo(() => {
    const texto = busqueda.trim().toLowerCase();

    return displayMovimientos.filter((movimiento) => {
      const coincideTipo =
        filtroTipo === "all" ||
        movimiento.movement_type === filtroTipo;

      const nombre =
  movimiento.product_name?.toLowerCase() ?? "";

const codigo =
  movimiento.product_barcode?.toLowerCase() ?? "";

const nota =
  movimiento.note?.toLowerCase() ?? "";

const usuario =
  movimiento.user_name?.toLowerCase() ?? "";
  
const coincideBusqueda =
  !texto ||
  nombre.includes(texto) ||
  codigo.includes(texto) ||
  nota.includes(texto) ||
  usuario.includes(texto);

      return coincideTipo && coincideBusqueda;
    });
  }, [displayMovimientos, busqueda, filtroTipo]);

  const entradas = displayMovimientos.reduce(
    (total, movimiento) =>
      movimiento.quantity > 0
        ? total + movimiento.quantity
        : total,
    0
  );

  const salidas = displayMovimientos.reduce(
    (total, movimiento) =>
      movimiento.quantity < 0
        ? total + Math.abs(movimiento.quantity)
        : total,
    0
  );

function nombreTipo(tipo: Movimiento["movement_type"]) {
  switch (tipo) {
    case "purchase":
      return "Compra";

    case "stock_in":
      return "Entrada manual";

    case "sale":
      return "Venta";

    case "adjustment":
      return "Ajuste";

    case "return":
      return "Devolución";

    case "purchase_cancel":
      return "Cancelación de compra";

    default:
      return tipo;
  }
}

  function formatoFecha(fecha: string) {
    return new Intl.DateTimeFormat("es-MX", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(fecha));
  }

  if ((loading&&!cachedMovements) || cargandoSucursales) return <PageLoading path="/movimientos"/>;

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-12">
      <div className="mx-auto max-w-7xl">

        {/* ENCABEZADO */}

        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">

          <div>
            <h1 className="text-3xl font-bold text-slate-900">
              Movimientos de inventario
            </h1>

            <p className="mt-2 text-slate-500">
              Historial de entradas y salidas de mercancía
            </p>
          </div>

        </div>

        {cachedMovements&&<SnapshotNotice/>}
        {/* ERROR */}

        {error && (
          <div className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-red-700">
            {error}
          </div>
        )}

        {/* RESUMEN */}

        <div className="mt-10 grid gap-5 md:grid-cols-3">

          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <p className="text-sm text-slate-500">
              Movimientos registrados
            </p>

            <p className="mt-2 text-3xl font-bold text-slate-900">
              {displayMovimientos.length}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <p className="text-sm text-slate-500">
              Unidades de entrada
            </p>

            <p className="mt-2 text-3xl font-bold text-green-600">
              +{entradas}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <p className="text-sm text-slate-500">
              Unidades de salida
            </p>

            <p className="mt-2 text-3xl font-bold text-red-600">
              -{salidas}
            </p>
          </div>

        </div>

        {/* FILTROS */}

        <div className="mt-8 flex flex-col gap-4 lg:flex-row">

<select
  value={sucursalHistorialId}
  onChange={(e) => {
    const branchId = e.target.value;

    setSucursalHistorialId(branchId);
    setBusqueda("");
    setFiltroTipo("all");

    setLoading(true);setMovimientos([]);
  }}
  className="rounded-xl border border-slate-300 bg-white px-5 py-4 outline-none focus:border-green-500"
>
  {sucursalesHistorial.map((sucursal) => (
    <option
      key={sucursal.id}
      value={sucursal.id}
    >
      {sucursal.name}
      {!sucursal.active ? " (Inactiva)" : ""}
    </option>
  ))}
</select>

          <input
            type="text"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar producto, código o movimiento..."
            className="flex-1 rounded-xl border border-slate-300 bg-white px-5 py-4 outline-none transition focus:border-green-500"
          />

          <select
            value={filtroTipo}
            onChange={(e) =>
              setFiltroTipo(e.target.value as FiltroTipo)
            }
            className="rounded-xl border border-slate-300 bg-white px-5 py-4 outline-none focus:border-green-500"
          >
            <option value="all">
              Todos los movimientos
            </option>

            <option value="purchase">
              Entradas
            </option>

            <option value="stock_in">
  Entradas manuales
</option>

            <option value="sale">
              Ventas
            </option>

            <option value="adjustment">
              Ajustes
            </option>

            <option value="return">
              Devoluciones
            </option>
          
          <option value="purchase_cancel">
  Cancelaciones de compra
</option>

</select>

        </div>

        {/* TABLA */}

        <div className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white">

          <div className="overflow-x-auto">

            <table className="w-full">

              <thead className="border-b border-slate-200 bg-slate-50">

                <tr className="text-left text-xs uppercase tracking-wide text-slate-500">

                  <th className="px-6 py-4">
                    Fecha
                  </th>

                  <th className="px-6 py-4">
                    Producto
                  </th>

                  <th className="px-6 py-4">
                    Tipo
                  </th>

                  <th className="px-6 py-4 text-right">
                    Movimiento
                  </th>

                  <th className="px-6 py-4 text-center">
                    Stock
                  </th>

                  <th className="px-6 py-4">
                    Detalle
                  </th>

                  <th className="px-6 py-4">
  Realizado por
</th>

                </tr>

              </thead>

              <tbody className="divide-y divide-slate-200">

                {movimientosFiltrados.map((movimiento) => {

                  const entrada =
                    movimiento.quantity > 0;

                  return (
                    <tr
                      key={movimiento.id}
                      className="transition hover:bg-slate-50"
                    >

                      <td className="whitespace-nowrap px-6 py-5 text-sm text-slate-500">
                        {formatoFecha(movimiento.created_at)}
                      </td>

                      <td className="px-6 py-5">
<p className="font-semibold text-slate-900">
  {movimiento.product_name ?? "Producto"}
</p>

{movimiento.product_barcode && (
  <p className="mt-1 text-xs text-slate-400">
    {movimiento.product_barcode}
  </p>
)}
                      </td>

                      <td className="px-6 py-5">

                        <span
className={`rounded-full px-3 py-1 text-xs font-semibold ${
  movimiento.movement_type === "sale"
    ? "bg-red-100 text-red-700"
    : movimiento.movement_type === "adjustment"
    ? "bg-amber-100 text-amber-700"
    : movimiento.movement_type === "purchase_cancel"
    ? "bg-slate-200 text-slate-700"
    : "bg-green-100 text-green-700"
}`}
                        >
                          {nombreTipo(
                            movimiento.movement_type
                          )}
                        </span>

                      </td>

                      <td
                        className={`px-6 py-5 text-right text-lg font-bold ${
                          entrada
                            ? "text-green-600"
                            : "text-red-600"
                        }`}
                      >
                        {entrada ? "+" : ""}
                        {movimiento.quantity}
                      </td>

                      <td className="whitespace-nowrap px-6 py-5 text-center font-medium text-slate-700">
                        {movimiento.stock_before}
                        {" → "}
                        {movimiento.stock_after}
                      </td>

                      <td className="px-6 py-5 text-sm text-slate-500">
                        {movimiento.note || "—"}
                      </td>

                      <td className="whitespace-nowrap px-6 py-5">
  {movimiento.user_name ? (
    <>
      <p className="font-medium text-slate-900">
        {movimiento.user_name}
      </p>

      {movimiento.user_role && (
        <p className="mt-1 text-xs text-slate-400">
{nombreRol(movimiento.user_role)}
        </p>
      )}
    </>
  ) : (
    <span className="text-slate-400">—</span>
  )}
</td>

                    </tr>
                  );
                })}

              </tbody>

            </table>

          </div>

          {movimientosFiltrados.length === 0 && (
            <div className="p-12 text-center">

              <p className="font-medium text-slate-700">
                No encontramos movimientos
              </p>

              <p className="mt-1 text-sm text-slate-500">
                Prueba con otros filtros.
              </p>

            </div>
          )}

        </div>

      </div>
    </main>
  );
}