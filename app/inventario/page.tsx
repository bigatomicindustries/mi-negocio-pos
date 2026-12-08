"use client";
import { fetchAllPages } from "@/lib/pagination";

import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import { useAuth } from "@/context/AuthContext";

type Producto = {
  id: string;
  name: string;
  barcode: string | null;
  cost_price: number;
  sale_price: number;
  sale_unit: "piece" | "kg";
  stock: number;
  minimum_stock: number;
  created_at: string;
  updated_at: string;
};

type TipoMovimiento = "entry" | "exit";

function calcularMovimiento(stock: number, unidad: Producto["sale_unit"], texto: string, tipo: TipoMovimiento) {
  const normalizado = texto.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,3})?$/.test(normalizado)) return null;
  const cantidad = Number(normalizado);
  if (!Number.isFinite(cantidad) || cantidad <= 0 || cantidad >= 1_000_000_000 ||
      (unidad === "piece" && !Number.isInteger(cantidad))) return null;
  const delta = tipo === "entry" ? cantidad : -cantidad;
  const resultado = (Math.round(stock * 1000) + Math.round(delta * 1000)) / 1000;
  if (!Number.isFinite(resultado)) return null;
  return { cantidad, delta, resultado, valido: resultado >= 0 && resultado < 1_000_000_000 };
}

export default function InventarioPage() {
const {
  puedeAdministrar,
  sucursalActiva,
  cargandoSucursales,
} = useAuth();
  const [productos, setProductos] = useState<Producto[]>([]);
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<Record<string, number> | null>(null);
  const [error, setError] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [productoSeleccionado, setProductoSeleccionado] =
  useState<Producto | null>(null);

const [cantidadAgregar, setCantidadAgregar] = useState("");
const [guardandoStock, setGuardandoStock] = useState(false);
const [tipoMovimiento, setTipoMovimiento] = useState<TipoMovimiento>("entry");
const [motivoMovimiento, setMotivoMovimiento] = useState("");
const [sucursalMovimiento, setSucursalMovimiento] = useState<string | null>(null);
const pendienteMovimiento = useRef(false);
const inicioClickExterior = useRef(false);

const [mostrarNuevoProducto, setMostrarNuevoProducto] = useState(false);
const [guardandoProducto, setGuardandoProducto] = useState(false);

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
  if (cargandoSucursales) return;

  if (!sucursalActiva) {
    setProductos([]);
    setLoading(false);
    return;
  }

  cargarProductos();
}, [
  cargandoSucursales,
  sucursalActiva?.id,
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

async function cambiarEstadoProducto(producto: Pick<Producto, "id" | "name" | "updated_at">, eliminar: boolean) {
  if (!puedeAdministrar || !sucursalActiva || guardandoEdicion || pendienteEstado.current) return;
  if (!window.confirm(eliminar
    ? "¿Eliminar el producto «" + producto.name + "» de todas las sucursales? Se conservará su historial. Debe tener cero existencias y no tener operaciones o dispositivos pendientes. Los cambios sin guardar se descartarán."
    : "¿Restaurar el producto «" + producto.name + "» al inventario activo?")) return;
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
    await cargarProductos();
  } catch (error: any) {
    const message = error?.message || "No se pudo completar la operación.";
    if (eliminar) setError(message); else setErrorEliminados(message);
  } finally {
    pendienteEstado.current = false;
    setCambiandoEstado(null);
  }
}

async function cargarProductos() {
  setSummary(null);
  setLoading(true);
  setError("");

  try {
if (!sucursalActiva) {
  setProductos([]);
  setLoading(false);
  return;
}

const { data: inventarioData, error: inventarioError } =
  await fetchAllPages((from, to) => supabase
    .from("branch_inventory")
    .select(`
      stock,
      minimum_stock,
product:products!inner (
  id,
  name,
  barcode,
  sale_price,
  sale_unit,
  created_at,
  updated_at
)
    `)
    .eq("branch_id", sucursalActiva.id)
    .order("product_id").range(from, to));

if (inventarioError) throw inventarioError;
const { data: resumen, error: resumenError } = await supabase.rpc("get_pos_inventory_summary", { p_branch_id: sucursalActiva.id });
if (resumenError) throw resumenError;
if (!resumen || typeof resumen !== "object") throw new Error("Resumen de inventario inválido");

const productosData = (inventarioData ?? []).map(
  (item: any) => ({
    id: item.product.id,
    name: item.product.name,
    barcode: item.product.barcode,
    sale_price: Number(item.product.sale_price),
    sale_unit: item.product.sale_unit ?? "piece",
    stock: Number(item.stock),
    minimum_stock: Number(item.minimum_stock),
    created_at: item.product.created_at,
    updated_at: item.product.updated_at,
  })
);

productosData.sort((a, b) =>
  a.name.localeCompare(b.name)
);

if (puedeAdministrar) {
  const {
    data: costosData,
    error: costosError,
  } = await fetchAllPages((from, to) => supabase.rpc("get_product_costs").order("id").range(from, to));

  if (costosError) throw costosError;

  const costosPorProducto = new Map<string, number>(
    ((costosData ?? []) as { id: string; cost_price: number }[]).map(
      (item: {
        id: string;
        cost_price: number;
      }): [string, number] => [
        item.id,
        Number(item.cost_price),
      ]
    )
  );

  const productosConCosto: Producto[] =
    (productosData ?? []).map((producto) => ({
      ...producto,
      cost_price:
        costosPorProducto.get(producto.id) ?? 0,
    }));

  setProductos(productosConCosto);
} else {
  const productosSinCosto: Producto[] =
    (productosData ?? []).map((producto) => ({
      ...producto,
      cost_price: 0,
    }));

  setProductos(productosSinCosto);
}
setSummary(resumen);

} catch (error: any) {
  console.error(
    "Error al cargar productos:",
    error
  );

  setError(
    error?.message ||
      "No se pudieron cargar los productos."
  );
} finally {
  setLoading(false);
}
}

  const productosFiltrados = useMemo(() => {
    const texto = busqueda.trim().toLowerCase();

    if (!texto) return productos;

    return productos.filter((producto) => {
      return (
        producto.name.toLowerCase().includes(texto) ||
        producto.barcode?.toLowerCase().includes(texto)
      );
    });
  }, [productos, busqueda]);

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
await cargarProductos();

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
  setGuardandoProducto(false);
}
}

function abrirEditor(producto: Producto) {
  setError("");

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
  if (!productoEditando || !puedeAdministrar || guardandoEdicion || pendienteEstado.current) return;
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
await cargarProductos();

    setProductoEditando(null);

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

async function registrarMovimiento() {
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
  if (!window.confirm(
    etiqueta + " de mercancía: " + productoSeleccionado.name + "\n" +
    "Existencias actuales: " + formatoCantidadKg(productoSeleccionado.stock) + " " + unidad + "\n" +
    "Cantidad: " + formatoCantidadKg(movimiento.cantidad) + " " + unidad + "\n" +
    "Resultado estimado: " + formatoCantidadKg(movimiento.resultado) + " " + unidad + "\n\n¿Registrar movimiento?"
  )) return;
  pendienteMovimiento.current = true;
  setGuardandoStock(true);
  setError("");
  setAviso("");
  try {
    // Match the mobile ledger: entry = stock_in (+), exit = adjustment (-).
    // Existing web RPCs enforce role, subscription, branch and stock locks.
    const { data, error } = await supabase.rpc(
      tipoMovimiento === "entry" ? "add_inventory_stock" : "adjust_inventory_stock",
      {
        p_product_id: productoSeleccionado.id,
        p_quantity: movimiento.delta,
        p_note: etiqueta + " de mercancía desde inventario" + (motivoMovimiento.trim() ? ": " + motivoMovimiento.trim() : ""),
        p_branch_id: sucursalMovimiento,
      }
    );
    if (error) throw error;
    const stock = Number(data?.stock_after);
    if (data?.stock_after == null || !Number.isFinite(stock)) throw new Error("Respuesta sin confirmación");
    setProductos(actuales => actuales.map(producto => producto.id === productoSeleccionado.id ? { ...producto, stock } : producto));
    setProductoSeleccionado(null);
    setSucursalMovimiento(null);
    setCantidadAgregar("");
    setMotivoMovimiento("");
    setAviso(etiqueta + " registrada. Existencias actuales: " + formatoCantidadKg(stock) + " " + unidad + ".");
    await cargarProductos();
  } catch (error: unknown) {
    const mensaje = error && typeof error === "object" && "message" in error ? String(error.message) : "";
    const codigo = error && typeof error === "object" && "code" in error ? String(error.code) : "";
    // A network failure may happen after commit. Never automatically resend.
    if (!codigo || /fetch|network|timeout/i.test(mensaje) || !/^[0-9A-Z]{5}$/.test(codigo) || codigo.startsWith("08")) {
      setProductoSeleccionado(null);
      setSucursalMovimiento(null);
      setCantidadAgregar("");
      setMotivoMovimiento("");
      await cargarProductos();
      setError("No se pudo confirmar el movimiento. Revisa las existencias y el historial de movimientos antes de volver a registrarlo.");
    } else {
      setError(mensaje || "No se pudo registrar el movimiento.");
    }
  } finally {
    pendienteMovimiento.current = false;
    setGuardandoStock(false);
  }
}

  function formatoDinero(valor: number) {
    return new Intl.NumberFormat("es-MX", {
      style: "currency",
      currency: "MXN",
    }).format(valor);
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-slate-50 p-8">
        <div className="mx-auto max-w-7xl">
          <p className="text-slate-500">Cargando inventario...</p>
        </div>
      </main>
    );
  }

  if (sucursalActiva && !summary) return <main className="p-8"><p role="alert">{error || "No se pudo cargar el resumen del inventario."}</p><button onClick={cargarProductos} className="mt-3 underline">Reintentar</button></main>;

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-12">
      <div className="mx-auto max-w-7xl">

        {/* ENCABEZADO */}
<div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">

  <div>
    <h1 className="text-3xl font-bold text-slate-900">
      Inventario
    </h1>

    <p className="mt-2 text-slate-500">
      Administra tus productos y existencias
    </p>
  </div>

{puedeAdministrar && (
  <button
    onClick={() => {
      setError("");
      setMostrarNuevoProducto(true);
    }}
    className="rounded-xl bg-green-600 px-5 py-3 font-semibold text-white transition hover:bg-green-700"
  >
    + Nuevo producto
  </button>
)}

</div>

{/* ERROR */}
{error &&
  !mostrarNuevoProducto &&
  !productoSeleccionado &&
  !productoEditando && (
    <div className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-red-700">
      {error}
    </div>
)}

        {aviso && <div role="status" className="mt-6 rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-800">{aviso}</div>}

        {/* RESUMEN */}
        <div className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-4">

          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <p className="text-sm text-slate-500">
              Productos
            </p>

            <p className="mt-2 text-3xl font-bold text-slate-900">
              {totalProductos}
            </p>
          </div>

<div className="rounded-2xl border border-slate-200 bg-white p-6">
  <p className="text-sm text-slate-500">
    Existencias en inventario
  </p>

  <div className="mt-3 flex flex-wrap items-baseline gap-x-5 gap-y-2">
    <div>
      <p className="text-2xl font-bold text-slate-900">
        {piezasInventario}
      </p>
      <p className="text-xs text-slate-500">
        Piezas
      </p>
    </div>

    <div>
      <p className="text-2xl font-bold text-slate-900">
        {formatoCantidadKg(kilosInventario)}
      </p>
      <p className="text-xs text-slate-500">
        Kilogramos
      </p>
    </div>
  </div>
</div>

{puedeAdministrar && (
  <div className="rounded-2xl border border-slate-200 bg-white p-6">
    <p className="text-sm text-slate-500">
      Valor del inventario
    </p>

    <p className="mt-2 text-3xl font-bold text-slate-900">
      {formatoDinero(valorInventario)}
    </p>
  </div>
)}

          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <p className="text-sm text-slate-500">
              Stock bajo
            </p>

            <p
              className={`mt-2 text-3xl font-bold ${
                productosStockBajo > 0
                  ? "text-red-600"
                  : "text-green-600"
              }`}
            >
              {productosStockBajo}
            </p>
          </div>

        </div>

        {/* BUSCADOR */}
        <div className="mt-8">
          <input
            type="text"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar producto o código de barras..."
            className="w-full rounded-xl border border-slate-300 bg-white px-5 py-4 outline-none transition focus:border-green-500"
          />
        </div>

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
                {cargandoEliminados ? <p className="text-sm text-slate-500">Cargando…</p> : !eliminados.length ? <p className="text-sm text-slate-500">No hay productos eliminados.</p> :
                  <div className="divide-y divide-slate-200">
                    {eliminados.map(p => <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div className="min-w-0 break-words"><p className="font-medium">{p.name}</p><p className="text-xs text-slate-500">{p.barcode || "Sin código"}</p></div>
                      <button type="button" disabled={cambiandoEstado !== null} onClick={() => void cambiarEstadoProducto(p, false)}
                        className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-green-700 hover:bg-green-50 disabled:opacity-50">{cambiandoEstado === p.id ? "Restaurando..." : "Restaurar"}</button>
                    </div>)}
                  </div>}
              </section>
            )}
          </div>
        )}

        {/* TABLA */}
        <div className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white">

          <div className="overflow-x-auto">
            <table className="w-full">

              <thead className="border-b border-slate-200 bg-slate-50">
                <tr className="text-left text-xs uppercase tracking-wide text-slate-500">

                  <th className="px-6 py-4">
                    Producto
                  </th>

                  <th className="px-6 py-4">
                    Código
                  </th>

{puedeAdministrar && (
  <th className="px-6 py-4">
    Costo
  </th>
)}

                  <th className="px-6 py-4">
                    Precio
                  </th>

                  <th className="px-6 py-4">
                    Stock
                  </th>

                  <th className="px-6 py-4">
                    Estado
                  </th>

{puedeAdministrar && (
  <th className="px-6 py-4 text-right">
    Acciones
  </th>
)}

</tr>
</thead>

              <tbody className="divide-y divide-slate-200">

                {productosFiltrados.map((producto) => {
                  const sinStock = producto.stock === 0;

                  const stockBajo =
                    producto.stock > 0 &&
                    producto.stock <= producto.minimum_stock;

                  return (
                    <tr
                      key={producto.id}
                      onClick={puedeAdministrar ? (event) => {
                        if (event.defaultPrevented || (event.target instanceof Element &&
                            event.target.closest("button, a, input, select, textarea, label, [role='button']"))) return;
                        abrirEditor(producto);
                      } : undefined}
                      className={`transition hover:bg-slate-50 ${puedeAdministrar ? "cursor-pointer" : ""}`}
                    >

                      <td className="px-6 py-5">
                        <p className="font-semibold text-slate-900">
                          {producto.name}
                        </p>
                      </td>

                      <td className="px-6 py-5 text-sm text-slate-500">
                        {producto.barcode || "—"}
                      </td>

{puedeAdministrar && (
  <td className="px-6 py-5 text-slate-600">
    {formatoDinero(Number(producto.cost_price))}
  </td>
)}

                      <td className="px-6 py-5 font-semibold text-slate-900">
                        {formatoDinero(Number(producto.sale_price))}
                      </td>

<td className="px-6 py-5">
  <span className="text-lg font-bold text-slate-900">
    {producto.sale_unit === "kg"
      ? formatoCantidadKg(producto.stock)
      : producto.stock}
  </span>

  <span className="ml-1 text-sm font-medium text-slate-500">
    {producto.sale_unit === "kg" ? "kg" : "pzas"}
  </span>
</td>

                      <td className="px-6 py-5">

                        {sinStock ? (
                          <span className="rounded-full bg-red-100 px-3 py-1 text-xs font-semibold text-red-700">
                            Sin existencias
                          </span>
                        ) : stockBajo ? (
                          <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-700">
                            Stock bajo
                          </span>
                        ) : (
                          <span className="rounded-full bg-green-100 px-3 py-1 text-xs font-semibold text-green-700">
                            Disponible
                          </span>
                        )}

                      </td>

{puedeAdministrar && (
  <td className="px-6 py-5">
    <div className="flex justify-end gap-2">
      <button
        onClick={() => abrirEditor(producto)}
        className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
      >
        Editar
      </button>

      <button
        type="button"
        onClick={() => abrirExistencias(producto)}
        className="whitespace-nowrap rounded-xl bg-green-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-green-700"
      >
        Existencias
      </button>
    </div>
  </td>
)}

                    </tr>
                  );
                })}

              </tbody>
            </table>
          </div>

          {productosFiltrados.length === 0 && (
            <div className="p-12 text-center">
              <p className="font-medium text-slate-700">
                No encontramos productos
              </p>

              <p className="mt-1 text-sm text-slate-500">
                Intenta con otra búsqueda.
              </p>
            </div>
          )}

        </div>

      </div>

      {mostrarNuevoProducto && (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    onPointerDown={event => { inicioClickExterior.current = event.target === event.currentTarget && event.button === 0; }}
    onClick={event => {
      const exterior = inicioClickExterior.current && event.target === event.currentTarget;
      inicioClickExterior.current = false;
      if (exterior) cerrarNuevoProductoDesdeExterior();
    }}>

    <div role="dialog" aria-modal="true" aria-labelledby="nuevo-producto-titulo" className="w-full max-w-lg overflow-hidden rounded-3xl bg-white p-2 shadow-2xl">
      <div className="max-h-[calc(90vh-1rem)] overflow-y-auto overscroll-contain rounded-2xl p-4 sm:p-5 [scrollbar-width:thin] [scrollbar-color:#94a3b8_transparent] [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-400 [&::-webkit-scrollbar-thumb:hover]:bg-slate-500">

      <p className="text-sm font-semibold uppercase tracking-wide text-green-600">
        Inventario
      </p>

      <h2 id="nuevo-producto-titulo" className="mt-2 text-2xl font-bold text-slate-900">
        Nuevo producto
      </h2>

      <p className="mt-1 text-sm text-slate-500">
        Agrega un producto a tu catálogo.
      </p>

      <div className="mt-6 space-y-4">

        {/* NOMBRE */}
        <div>
          <label className="text-sm font-medium text-slate-700">
            Nombre
          </label>

          <input
            type="text"
            value={nuevoProducto.name}
            onChange={(e) =>
              setNuevoProducto({
                ...nuevoProducto,
                name: e.target.value,
              })
            }
            placeholder="Ej. Coca Cola 600 ml"
            autoFocus
            className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-green-500"
          />
        </div>

        {/* CÓDIGO */}
        <div>
          <label className="text-sm font-medium text-slate-700">
            Código de barras
          </label>

          <input
            type="text"
            value={nuevoProducto.barcode}
            onChange={(e) =>
              setNuevoProducto({
                ...nuevoProducto,
                barcode: e.target.value,
              })
            }
            placeholder="Opcional"
            className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-green-500"
          />
        </div>

        {/* COSTO Y PRECIO */}
        <div className="grid grid-cols-2 gap-4">

          <div>
            <label className="text-sm font-medium text-slate-700">
              Costo
            </label>

            <input
              type="number"
              min="0"
              step="0.01"
              value={nuevoProducto.cost_price}
              onChange={(e) =>
                setNuevoProducto({
                  ...nuevoProducto,
                  cost_price: e.target.value,
                })
              }
              placeholder="0.00"
              className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-green-500"
            />
          </div>

          <div>
            <label className="text-sm font-medium text-slate-700">
              Precio de venta
            </label>

            <input
              type="number"
              min="0"
              step="0.01"
              value={nuevoProducto.sale_price}
              onChange={(e) =>
                setNuevoProducto({
                  ...nuevoProducto,
                  sale_price: e.target.value,
                })
              }
              placeholder="0.00"
              className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-green-500"
            />
          </div>

        </div>

<div>
  <label className="mb-2 block text-sm font-semibold text-slate-700">
    Unidad de venta
  </label>

  <select
    value={nuevoProducto.sale_unit}
    onChange={(e) =>
      setNuevoProducto({
        ...nuevoProducto,
        sale_unit: e.target.value as "piece" | "kg",
      })
    }
    className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-900 outline-none transition focus:border-slate-500"
  >
    <option value="piece">Pieza</option>
    <option value="kg">Kilogramo</option>
  </select>
</div>

        {/* STOCK */}
        <div className="grid grid-cols-2 gap-4">

          <div>
            <label className="text-sm font-medium text-slate-700">
              Stock inicial
            </label>

            <input
              type="number"
              min="0"
              step={nuevoProducto.sale_unit === "kg" ? "0.001" : "1"}
              value={nuevoProducto.stock}
              onChange={(e) =>
                setNuevoProducto({
                  ...nuevoProducto,
                  stock: e.target.value,
                })
              }
              placeholder={nuevoProducto.sale_unit === "kg" ? "0.000" : "5"}
              className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-green-500"
            />
          </div>

          <div>
            <label className="text-sm font-medium text-slate-700">
              Stock mínimo
            </label>

            <input
              type="number"
              min="0"
              step={nuevoProducto.sale_unit === "kg" ? "0.001" : "1"}
              value={nuevoProducto.minimum_stock}
              onChange={(e) =>
                setNuevoProducto({
                  ...nuevoProducto,
                  minimum_stock: e.target.value,
                })
              }
              placeholder={nuevoProducto.sale_unit === "kg" ? "0.000" : "5"}
              className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-green-500"
            />
          </div>

       </div>

    </div>

    {/* ERROR DEL MODAL NUEVO PRODUCTO */}
    {error && (
      <div className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
        {error}
      </div>
    )}

    <button
      onClick={crearProducto}
        disabled={guardandoProducto}
        className="mt-7 w-full rounded-xl bg-green-600 px-5 py-3 font-semibold text-white transition hover:bg-green-700 disabled:opacity-50"
      >
        {guardandoProducto
          ? "Guardando..."
          : "Crear producto"}
      </button>

      <button
        onClick={() => {
  setError("");
  setMostrarNuevoProducto(false);
}}
        disabled={guardandoProducto}
        className="mt-3 w-full rounded-xl bg-slate-100 px-5 py-3 font-medium text-slate-600 transition hover:bg-slate-200"
      >
        Cancelar
      </button>

      </div>
    </div>
  </div>
)}

{productoEditando && (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    onPointerDown={event => { inicioClickExterior.current = event.target === event.currentTarget && event.button === 0; }}
    onClick={event => {
      const exterior = inicioClickExterior.current && event.target === event.currentTarget;
      inicioClickExterior.current = false;
      if (exterior) cerrarEditorDesdeExterior();
    }}>

    <div role="dialog" aria-modal="true" aria-labelledby="editar-producto-titulo" className="w-full max-w-lg overflow-hidden rounded-3xl bg-white p-2 shadow-2xl">
      <div className="max-h-[calc(90vh-1rem)] overflow-y-auto overscroll-contain rounded-2xl p-4 sm:p-5 [scrollbar-width:thin] [scrollbar-color:#94a3b8_transparent] [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-400 [&::-webkit-scrollbar-thumb:hover]:bg-slate-500">

      <p className="text-sm font-semibold uppercase tracking-wide text-green-600">
        Inventario
      </p>

      <h2 id="editar-producto-titulo" className="mt-2 text-2xl font-bold text-slate-900">
        Editar producto
      </h2>

      <p className="mt-1 text-sm text-slate-500">
        Modifica la información del producto.
      </p>

      <div className="mt-6 space-y-4">

        <div>
          <label className="text-sm font-medium text-slate-700">
            Nombre
          </label>

          <input
            type="text"
            value={productoEditado.name}
            onChange={(e) =>
              setProductoEditado({
                ...productoEditado,
                name: e.target.value,
              })
            }
            className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-green-500"
          />
        </div>

        <div>
          <label className="text-sm font-medium text-slate-700">
            Código de barras
          </label>

          <input
            type="text"
            value={productoEditado.barcode}
            onChange={(e) =>
              setProductoEditado({
                ...productoEditado,
                barcode: e.target.value,
              })
            }
            placeholder="Opcional"
            className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-green-500"
          />
        </div>

        <div className="grid grid-cols-2 gap-4">

          <div>
            <label className="text-sm font-medium text-slate-700">
              Costo
            </label>

            <input
              type="number"
              min="0"
              step="0.01"
              value={productoEditado.cost_price}
              onChange={(e) =>
                setProductoEditado({
                  ...productoEditado,
                  cost_price: e.target.value,
                })
              }
              className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-green-500"
            />
          </div>

          <div>
            <label className="text-sm font-medium text-slate-700">
              Precio de venta
            </label>

            <input
              type="number"
              min="0"
              step="0.01"
              value={productoEditado.sale_price}
              onChange={(e) =>
                setProductoEditado({
                  ...productoEditado,
                  sale_price: e.target.value,
                })
              }
              className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-green-500"
            />
          </div>

        </div>

<div>
  <label className="mb-2 block text-sm font-semibold text-slate-700">
    Unidad de venta
  </label>

  <select
    value={productoEditado.sale_unit}
    onChange={(e) =>
      setProductoEditado({
        ...productoEditado,
        sale_unit: e.target.value as "piece" | "kg",
      })
    }
    className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-900 outline-none transition focus:border-slate-500"
  >
    <option value="piece">Pieza</option>
    <option value="kg">Kilogramo</option>
  </select>
</div>

        <div>
          <label className="text-sm font-medium text-slate-700">
            Stock mínimo
          </label>

          <input
            type="number"
            min="0"
            step={productoEditado.sale_unit === "kg" ? "0.001" : "1"}
            value={productoEditado.minimum_stock}
            onChange={(e) =>
              setProductoEditado({
                ...productoEditado,
                minimum_stock: e.target.value,
              })
            }
            className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-green-500"
          />
        </div>

        <div className="rounded-xl bg-slate-50 p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm text-slate-500">
              Existencias actuales
            </span>

            <span className="font-bold text-slate-900">
              {productoEditando.stock}
            </span>
          </div>

          <p className="mt-1 text-xs text-slate-400">
            Las entradas y salidas se registran desde “Existencias”.
          </p>
        </div>

      </div>

      {error && (
        <div className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          {error}
        </div>
      )}

      <button
        onClick={guardarEdicion}
        disabled={guardandoEdicion || cambiandoEstado !== null}
        className="mt-6 w-full rounded-xl bg-green-600 px-5 py-3 font-semibold text-white transition hover:bg-green-700 disabled:opacity-50"
      >
        {guardandoEdicion
          ? "Guardando..."
          : "Guardar cambios"}
      </button>

      {puedeAdministrar && (
        <button type="button" onClick={() => void cambiarEstadoProducto(productoEditando, true)}
          disabled={guardandoEdicion || cambiandoEstado !== null}
          className="mt-3 w-full rounded-xl border border-red-200 bg-white px-5 py-3 font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-50">
          {cambiandoEstado === productoEditando.id ? "Eliminando..." : "Eliminar producto"}
        </button>
      )}

      <button
        onClick={() => {
          setError("");
          setProductoEditando(null);
        }}
        disabled={guardandoEdicion || cambiandoEstado !== null}
        className="mt-3 w-full rounded-xl bg-slate-100 px-5 py-3 font-medium text-slate-600 transition hover:bg-slate-200"
      >
        Cancelar
      </button>

      </div>
    </div>
  </div>
)}

{productoSeleccionado && (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    onPointerDown={event => { inicioClickExterior.current = event.target === event.currentTarget && event.button === 0; }}
    onClick={event => {
      const exterior = inicioClickExterior.current && event.target === event.currentTarget;
      inicioClickExterior.current = false;
      if (exterior) cerrarExistenciasDesdeExterior();
    }}>
    <div role="dialog" aria-modal="true" aria-labelledby="existencias-titulo" className="w-full max-w-md overflow-hidden rounded-3xl bg-white p-2 shadow-2xl">
      <div className="max-h-[calc(90vh-1rem)] overflow-y-auto overscroll-contain rounded-2xl p-4 sm:p-5 [scrollbar-width:thin] [scrollbar-color:#94a3b8_transparent] [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-400 [&::-webkit-scrollbar-thumb:hover]:bg-slate-500">
      <h2 id="existencias-titulo" className="text-2xl font-bold text-slate-900">Gestionar existencias</h2>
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
        <input id="cantidad-existencias" type="text" inputMode={productoSeleccionado.sale_unit === "kg" ? "decimal" : "numeric"} value={cantidadAgregar} onChange={e => { setCantidadAgregar(e.target.value); setError(""); }} disabled={guardandoStock}
          placeholder={productoSeleccionado.sale_unit === "kg" ? "Ej. 1.250" : "Ej. 2"}
          className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-green-500" />
        {cantidadAgregar.trim() && !vistaMovimiento && <p className="mt-2 text-xs text-red-700">Ingresa una cantidad positiva {productoSeleccionado.sale_unit === "kg" ? "con hasta 3 decimales" : "en piezas completas"}.</p>}
        {vistaMovimiento && !vistaMovimiento.valido && <p className="mt-2 text-xs text-red-700">{vistaMovimiento.resultado < 0 ? "No hay existencias suficientes para esta salida." : "La cantidad supera el límite permitido."}</p>}
      </div>
      <div className="mt-4">
        <label htmlFor="motivo-existencias" className="text-sm font-medium text-slate-700">Motivo (opcional)</label>
        <input id="motivo-existencias" value={motivoMovimiento} onChange={e => setMotivoMovimiento(e.target.value)} disabled={guardandoStock} maxLength={250} placeholder="Ej. Reposición, merma o daño" className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-green-500" />
      </div>
      <div className="mt-5 flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4" aria-live="polite">
        <span className="text-sm font-semibold text-slate-700">Resultado estimado</span>
        <strong className={vistaMovimiento?.valido ? "text-xl text-green-700" : "text-xl text-slate-500"}>{vistaMovimiento?.valido ? formatoCantidadKg(vistaMovimiento.resultado) + (productoSeleccionado.sale_unit === "kg" ? " kg" : " pzas") : "—"}</strong>
      </div>
      {error && <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <button type="button" onClick={registrarMovimiento} disabled={guardandoStock || !vistaMovimiento?.valido || sucursalActiva?.id !== sucursalMovimiento}
        className="mt-5 w-full rounded-xl bg-green-600 px-5 py-3 font-semibold text-white transition hover:bg-green-700 disabled:opacity-50">{guardandoStock ? "Guardando..." : "Registrar movimiento"}</button>
      <button type="button" onClick={cerrarExistencias} disabled={guardandoStock} className="mt-3 w-full rounded-xl bg-slate-100 px-5 py-3 font-medium text-slate-600 hover:bg-slate-200 disabled:opacity-50">Cerrar</button>
      </div>
    </div>
  </div>
)}

    </main>
  );
}