"use client";

import ActionIcon from "@/components/ActionIcon";
import { useEffect, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import { useAuth } from "@/context/AuthContext";
import { nombreRol } from "@/lib/roles";

type SesionCaja = {
  id: string;
  opened_at: string;
  closed_at: string | null;
  opening_amount: number;
  closing_amount: number | null;
  expected_amount: number | null;
  difference: number | null;
  status: "open" | "closed";
};

type Venta = {
  id: string;
  total: number;
  paid_amount: number;
  change_due: number;
payment_method: "cash" | "card" | "transfer";
  created_at: string;
};

type MovimientoCaja = {
  id: string;
  cash_session_id: string;
  movement_type: "income" | "expense";
  amount: number;
  concept: string;
  reference_id: string | null;
  created_at: string;

  user_id: string | null;
  user_name: string | null;
  user_role: "admin" | "manager" | "cashier" | null;
};

 type ItemVenta = {
  quantity: number;
  unit_cost: number;
};

function isCashBackdrop(event: { currentTarget: HTMLDialogElement; target: EventTarget; clientX: number; clientY: number }) {
  if (event.target !== event.currentTarget) return false;
  const rect = event.currentTarget.getBoundingClientRect();
  return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
}

export default function CajaPage() {
const {
  puedeAdministrar,
  sucursalActiva,
  cargando: cargandoAuth,
  cargandoSucursales,
} = useAuth();
  const [ventas, setVentas] = useState<Venta[]>([]);
  const [items, setItems] = useState<ItemVenta[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sesionCaja, setSesionCaja] = useState<SesionCaja | null>(null);
const [fondoInicial, setFondoInicial] = useState("");
const [abriendoCaja, setAbriendoCaja] = useState(false);
const cashDialog = useRef<HTMLDialogElement>(null);
const cashPending = useRef(false);
const backdropPressed = useRef(false);
const [errorOperacionCaja, setErrorOperacionCaja] = useState("");
const [sucursalCargada, setSucursalCargada] = useState<string | null>(null);
const [efectivoContado, setEfectivoContado] = useState("");
const [cerrandoCaja, setCerrandoCaja] = useState(false);
const [movimientosCaja, setMovimientosCaja] =
  useState<MovimientoCaja[]>([]);

const [mostrarMovimiento, setMostrarMovimiento] = useState(false);

const [tipoMovimiento, setTipoMovimiento] =
  useState<"income" | "expense">("income");

const [montoMovimiento, setMontoMovimiento] = useState("");
const [conceptoMovimiento, setConceptoMovimiento] = useState("");
const [guardandoMovimiento, setGuardandoMovimiento] = useState(false);

useEffect(() => {
  if (cargandoAuth || cargandoSucursales) return;

  setSucursalCargada(null);
  if (!sucursalActiva) {
    setSesionCaja(null);
    setVentas([]);
    setItems([]);
    setMovimientosCaja([]);
    setLoading(false);
    return;
  }

  const branchId = sucursalActiva.id;

  async function cargarCaja() {
      setLoading(true);
      setError("");
const { data: sesionData, error: sesionError } = await supabase
  .from("cash_sessions")
  .select("*")
.eq("branch_id", branchId)
  .eq("status", "open")
  .maybeSingle();

if (sesionError) {
  console.error(sesionError);
  setError(sesionError.message);
  setLoading(false);
  return;
}

setSesionCaja(sesionData);

let movimientosData: MovimientoCaja[] = [];

if (sesionData) {
  const { data, error: movimientosError } =
    await supabase.rpc("get_cash_movements", {
      p_cash_session_id: sesionData.id,
    });

  if (movimientosError) {
    console.error(movimientosError);
    setError(movimientosError.message);
    setLoading(false);
    return;
  }

  movimientosData =
    (data as MovimientoCaja[]) ?? [];
}

setMovimientosCaja(movimientosData);

      // Inicio del día actual
// Ventas pertenecientes a la sesión de caja actual
let ventasData: Venta[] = [];
let ventasError = null;

if (sesionData) {
  const resultado = await supabase
    .from("sales")
    .select(
  "id, total, paid_amount, change_due, payment_method, created_at"
)
    .eq("cash_session_id", sesionData.id)
    .order("created_at", { ascending: false });

  ventasData = resultado.data ?? [];
  ventasError = resultado.error;
}

      if (ventasError) {
        console.error(ventasError);
        setError(ventasError.message);
        setLoading(false);
        return;
      }

      const ventasHoy = ventasData ?? [];
      setVentas(ventasHoy);

      // Obtener costos solamente de las ventas de hoy
if (ventasHoy.length > 0 && puedeAdministrar) {
  const idsVentas = ventasHoy.map((venta) => venta.id);

  const { data: itemsData, error: itemsError } =
    await supabase.rpc("get_sale_item_costs", {
      p_sale_ids: idsVentas,
    });

  if (itemsError) {
    console.error(itemsError);
    setError(itemsError.message);
    setLoading(false);
    return;
  }

setItems(
  (itemsData ?? []).map(
    (item: { quantity: number; unit_cost: number }) => ({
      quantity: Number(item.quantity),
      unit_cost: Number(item.unit_cost),
    })
  )
);
} else {
  setItems([]);
}

      setSucursalCargada(branchId);
      setLoading(false);
    }

cargarCaja();
}, [
  cargandoAuth,
  cargandoSucursales,
  puedeAdministrar,
  sucursalActiva?.id,
]);

const cajaDisponible = !loading && !cargandoAuth && !cargandoSucursales && !!sucursalActiva && sucursalCargada === sucursalActiva.id;
const operandoCaja = abriendoCaja || cerrandoCaja;

function abrirModalCaja() {
  if (!cajaDisponible || operandoCaja || cashPending.current || guardandoMovimiento || cashDialog.current?.open) return;
  setFondoInicial("");
  setEfectivoContado("");
  setErrorOperacionCaja("");
  backdropPressed.current = false;
  cashDialog.current?.showModal();
}

function cerrarModalSinCambios() {
  const modal = cashDialog.current;
  if (!modal?.open || operandoCaja || cashPending.current) return;
  const dirty = (sesionCaja ? efectivoContado : fondoInicial) !== "" ||
    Array.from(modal.querySelectorAll("input")).some(input => input.validity.badInput);
  if (!dirty) modal.close();
}

async function abrirCaja() {
  if (cashPending.current || operandoCaja || !cajaDisponible || sesionCaja) return;
  if (cargandoSucursales) {
  setErrorOperacionCaja("Espera a que termine de cargar la sucursal");
  return;
}

if (!sucursalActiva) {
  setErrorOperacionCaja("No hay una sucursal activa seleccionada");
  return;
}
  const monto = Number(fondoInicial);

  if (fondoInicial === "" || !Number.isFinite(monto) || monto < 0) {
    setErrorOperacionCaja("Ingresa un fondo inicial válido");
    return;
  }

  try {
    cashPending.current = true;
    setAbriendoCaja(true);
    setErrorOperacionCaja("");

const { data, error } = await supabase.rpc(
  "open_cash_session",
  {
    p_opening_amount: monto,
    p_branch_id: sucursalActiva.id,
  }
);

    if (error) {
      throw error;
    }

    cashDialog.current?.close();
    setSesionCaja(data);
    setMovimientosCaja([]);
    setFondoInicial("");
    setVentas([]);
setItems([]);
  } catch (error: any) {
    console.error("ERROR AL ABRIR CAJA:", error);

    setErrorOperacionCaja(
      error?.message ||
        error?.details ||
        error?.hint ||
        JSON.stringify(error)
    );
  } finally {
    cashPending.current = false;
    setAbriendoCaja(false);
  }
}

async function registrarMovimiento() {
  if (!sesionCaja) return;

  const monto = Number(montoMovimiento);
  const concepto = conceptoMovimiento.trim();

  if (
    montoMovimiento === "" ||
    Number.isNaN(monto) ||
    monto <= 0
  ) {
    setError("Ingresa una cantidad válida.");
    return;
  }

  if (!concepto) {
    setError("Escribe el concepto del movimiento.");
    return;
  }

if (tipoMovimiento === "expense" && monto > efectivoEsperado) {
  setError(
    `No puedes retirar ${formatoDinero(monto)}. ` +
    `El efectivo disponible en caja es ${formatoDinero(efectivoEsperado)}.`
  );
  return;
}

  try {
    setGuardandoMovimiento(true);
    setError("");

const { data, error } = await supabase.rpc(
  "register_cash_movement",
  {
    p_cash_session_id: sesionCaja.id,
    p_movement_type: tipoMovimiento,
    p_amount: monto,
    p_concept: concepto,
    p_reference_id: null,
  }
);

    if (error) throw error;

const { data: movimientosActualizados, error: movimientosError } =
  await supabase.rpc("get_cash_movements", {
    p_cash_session_id: sesionCaja.id,
  });

if (movimientosError) {
  console.error(
    "Error actualizando movimientos de caja:",
    movimientosError
  );
} else {
  setMovimientosCaja(
    (movimientosActualizados as MovimientoCaja[]) ?? []
  );
}

    setMontoMovimiento("");
    setConceptoMovimiento("");
    setMostrarMovimiento(false);
  } catch (error: any) {
    console.error("Error al registrar movimiento:", error);

    setError(
      error?.message ||
        "No se pudo registrar el movimiento."
    );
  } finally {
    setGuardandoMovimiento(false);
  }
}

async function cerrarCaja() {
  if (!sesionCaja || cashPending.current || operandoCaja || !cajaDisponible || guardandoMovimiento) return;

  if (
    efectivoContado === "" ||
    !Number.isFinite(Number(efectivoContado)) ||
    Number(efectivoContado) < 0
  ) {
    setErrorOperacionCaja(
      "Ingresa una cantidad válida de efectivo contado."
    );
    return;
  }

  const contadoFinal = Number(efectivoContado);

  try {
    cashPending.current = true;
    setCerrandoCaja(true);
    setErrorOperacionCaja("");

    const { error } = await supabase.rpc(
      "close_cash_session",
      {
        p_cash_session_id: sesionCaja.id,
        p_closing_amount: contadoFinal,
      }
    );

    if (error) {
      throw error;
    }

    cashDialog.current?.close();
    setSesionCaja(null);
    setMovimientosCaja([]);
    setEfectivoContado("");
    setVentas([]);
    setItems([]);
  } catch (error: any) {
    console.error(
      "Error al cerrar caja:",
      error
    );

    setErrorOperacionCaja(
      error?.message ||
        "No se pudo cerrar la caja."
    );
  } finally {
    cashPending.current = false;
    setCerrandoCaja(false);
  }

  }

const ingresos = ventas.reduce(
  (suma, venta) => suma + Number(venta.total),
  0
);

const ventasEfectivo = ventas.filter(
  (venta) => venta.payment_method === "cash"
);

const ventasTarjeta = ventas.filter(
  (venta) => venta.payment_method === "card"
);

const ventasTransferencia = ventas.filter(
  (venta) => venta.payment_method === "transfer"
);

const totalVentasEfectivo = ventasEfectivo.reduce(
  (suma, venta) => suma + Number(venta.total),
  0
);

const totalVentasTarjeta = ventasTarjeta.reduce(
  (suma, venta) => suma + Number(venta.total),
  0
);

const totalVentasTransferencia = ventasTransferencia.reduce(
  (suma, venta) => suma + Number(venta.total),
  0
);

const efectivoRecibido = ventasEfectivo.reduce(
  (suma, venta) => suma + Number(venta.paid_amount),
  0
);

const cambioEntregado = ventasEfectivo.reduce(
  (suma, venta) => suma + Number(venta.change_due),
  0
);

  const efectivoNeto = efectivoRecibido - cambioEntregado;

const entradasCaja = movimientosCaja
  .filter(
    (movimiento) => movimiento.movement_type === "income"
  )
  .reduce(
    (suma, movimiento) =>
      suma + Number(movimiento.amount),
    0
  );

const salidasCaja = movimientosCaja
  .filter(
    (movimiento) => movimiento.movement_type === "expense"
  )
  .reduce(
    (suma, movimiento) =>
      suma + Number(movimiento.amount),
    0
  );

const efectivoEsperado =
  Number(sesionCaja?.opening_amount ?? 0) +
  efectivoNeto +
  entradasCaja -
  salidasCaja;

const contado = Number(efectivoContado) || 0;

const diferencia = contado - efectivoEsperado;

  const costoProductos = items.reduce(
    (suma, item) =>
      suma + Number(item.unit_cost) * Number(item.quantity),
    0
  );

  const utilidadBruta = ingresos - costoProductos;

  const ticketPromedio =
    ventas.length > 0 ? ingresos / ventas.length : 0;

  const formatoDinero = (cantidad: number) =>
    new Intl.NumberFormat("es-MX", {
      style: "currency",
      currency: "MXN",
    }).format(cantidad);

  if (loading) {
    return (
      <main className="min-h-screen bg-slate-50 p-10">
        <div className="mx-auto max-w-6xl">
          <p className="text-slate-500">Cargando caja...</p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 p-5 text-slate-900 md:p-10">
      <div className="mx-auto max-w-6xl">

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold">Caja</h1>
            <p className="mt-2 text-slate-500">Resumen de ventas de hoy</p>
          </div>
          <button type="button" aria-haspopup="dialog" aria-controls="cash-operation-dialog"
            onClick={abrirModalCaja} disabled={!cajaDisponible || operandoCaja || guardandoMovimiento}
            className={`rounded-xl px-5 py-3 font-semibold text-white transition disabled:opacity-50 ${sesionCaja ? "bg-slate-900 hover:bg-slate-800" : "bg-green-600 hover:bg-green-700"}`}>
            {sesionCaja ? "Cerrar caja" : "Abrir caja"}
          </button>
        </div>

        {/* ESTADO DE CAJA */}
        <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-6">
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className={`h-3 w-3 rounded-full ${sesionCaja ? "bg-green-500" : "bg-red-500"}`}></span>
            <h2 className="text-lg font-bold">{sesionCaja ? "Caja abierta" : "Caja cerrada"}</h2>
          </div>
          <p className="mt-2 text-sm text-slate-500">
            {sesionCaja ? "Abierta el " + new Date(sesionCaja.opened_at).toLocaleString("es-MX") : "Abre la caja para comenzar el turno."}
          </p>
        </div>

        {/* MOVIMIENTO DE EFECTIVO */}
        {sesionCaja?.status === "open" && cajaDisponible && (
<div className="mt-8 rounded-2xl border border-slate-200 bg-white p-6">
  <h2 className="text-lg font-bold">
    Movimiento de efectivo
  </h2>

  <div className="mt-6 space-y-4">
    <div className="flex justify-between">
      <span className="text-slate-500">
        Efectivo recibido
      </span>

      <span className="font-semibold">
        {formatoDinero(efectivoRecibido)}
      </span>
    </div>

    <div className="flex justify-between">
      <span className="text-slate-500">
        Cambio entregado
      </span>

      <span className="font-semibold">
        {formatoDinero(cambioEntregado)}
      </span>
    </div>

    <div className="flex justify-between border-t border-slate-200 pt-4">
      <span className="font-bold">
        Efectivo neto de ventas
      </span>

      <span className="text-xl font-bold">
        {formatoDinero(efectivoNeto)}
      </span>
    </div>

        <div className="flex justify-between border-t border-slate-200 pt-4">
          <span className="text-slate-500">
            Entradas adicionales
          </span>

          <span data-amount-sign={Math.sign(entradasCaja)} className="font-semibold text-green-600">
            +{formatoDinero(entradasCaja)}
          </span>
        </div>

        <div className="flex justify-between">
          <span className="text-slate-500">
            Salidas de efectivo
          </span>

          <span data-amount-sign={Math.sign(salidasCaja)} className="font-semibold text-red-600">
            -{formatoDinero(salidasCaja)}
          </span>
        </div>

        <div className="flex justify-between border-t border-slate-200 pt-4">
          <span className="font-bold">
            Efectivo esperado
          </span>

          <span className="text-xl font-bold">
            {formatoDinero(efectivoEsperado)}
          </span>
        </div>

        <div className="grid gap-3 pt-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => {
              setTipoMovimiento("income");
              setMontoMovimiento("");
              setConceptoMovimiento("");
              setMostrarMovimiento(true);
            }}
            className="rounded-xl bg-green-600 px-5 py-3 font-semibold text-white transition hover:bg-green-700"
          >
            + Registrar entrada
          </button>

          <button
            type="button"
            onClick={() => {
              setTipoMovimiento("expense");
              setMontoMovimiento("");
              setConceptoMovimiento("");
              setMostrarMovimiento(true);
            }}
            className="rounded-xl bg-red-600 px-5 py-3 font-semibold text-white transition hover:bg-red-700"
          >
            − Registrar salida
          </button>
        </div>
  </div>
</div>
        )}

        {error && (
          <div className="mt-6 rounded-xl bg-red-50 p-4 text-red-700">
            {error}
          </div>
        )}

        <div className="mt-10 grid gap-5 md:grid-cols-3">

          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <p className="text-sm text-slate-500">
              Ventas realizadas
            </p>

            <p className="mt-2 text-3xl font-bold">
              {ventas.length}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <p className="text-sm text-slate-500">
              Ingresos
            </p>

            <p className="mt-2 text-3xl font-bold">
              {formatoDinero(ingresos)}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <p className="text-sm text-slate-500">
              Ticket promedio
            </p>

            <p className="mt-2 text-3xl font-bold">
              {formatoDinero(ticketPromedio)}
            </p>
          </div>

{puedeAdministrar && (
  <>
    <div className="rounded-2xl border border-slate-200 bg-white p-6">
      <p className="text-sm text-slate-500">
        Costo de productos
      </p>

      <p className="mt-2 text-3xl font-bold">
        {formatoDinero(costoProductos)}
      </p>
    </div>

    <div className="rounded-2xl border border-slate-200 bg-white p-6">
      <p className="text-sm text-slate-500">
        Utilidad bruta
      </p>

      <p data-amount-sign={Math.sign(utilidadBruta)} className="mt-2 text-3xl font-bold text-green-600">
        {formatoDinero(utilidadBruta)}
      </p>
    </div>
  </>
)}

        </div>

        {/* VENTAS POR MÉTODO DE PAGO */}

<div className="mt-8 rounded-2xl border border-slate-200 bg-white p-6">
  <div>
    <h2 className="text-lg font-bold">
      Ventas por método de pago
    </h2>

    <p className="mt-1 text-sm text-slate-500">
      Distribución de las ventas de esta sesión.
    </p>
  </div>

<div className="mt-6 grid gap-4 sm:grid-cols-3">

    {/* EFECTIVO */}
    <div className="rounded-2xl bg-slate-50 p-5">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm text-slate-500">
            Efectivo
          </p>

          <p className="mt-1 text-2xl font-bold text-slate-900">
            {formatoDinero(totalVentasEfectivo)}
          </p>
        </div>

        <div className="text-3xl">
          <ActionIcon name="banknote" />
        </div>
      </div>

      <p className="mt-3 text-sm text-slate-500">
        {ventasEfectivo.length}{" "}
        {ventasEfectivo.length === 1 ? "venta" : "ventas"}
      </p>
    </div>

    {/* TARJETA */}
    <div className="rounded-2xl bg-slate-50 p-5">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm text-slate-500">
            Tarjeta
          </p>

          <p data-amount-sign={Math.sign(totalVentasTarjeta)} className="mt-1 text-2xl font-bold text-green-600">
            {formatoDinero(totalVentasTarjeta)}
          </p>
        </div>

        <div className="text-3xl">
          <ActionIcon name="credit-card" />
        </div>
      </div>

      <p className="mt-3 text-sm text-slate-500">
        {ventasTarjeta.length}{" "}
        {ventasTarjeta.length === 1 ? "venta" : "ventas"}
      </p>
    </div>

{/* TRANSFERENCIA */}

<div className="rounded-2xl bg-slate-50 p-5">
  <div className="flex items-center justify-between">
    <div>
      <p className="text-sm text-slate-500">
        Transferencia
      </p>

      <p data-amount-sign={Math.sign(totalVentasTransferencia)} className="mt-1 text-2xl font-bold text-green-600">
        {formatoDinero(totalVentasTransferencia)}
      </p>
    </div>

    <div className="text-3xl">
      <ActionIcon name="landmark" />
    </div>
  </div>

  <p className="mt-3 text-sm text-slate-500">
    {ventasTransferencia.length}{" "}
    {ventasTransferencia.length === 1
      ? "venta"
      : "ventas"}
  </p>
</div>

  </div>
</div>

{/* HISTORIAL DE MOVIMIENTOS DE CAJA */}

{sesionCaja && (
  <div className="mt-8 overflow-hidden rounded-2xl border border-slate-200 bg-white">
    <div className="border-b border-slate-200 px-6 py-5">
      <h2 className="text-lg font-bold">
        Movimientos de caja
      </h2>

      <p className="mt-1 text-sm text-slate-500">
        Entradas y salidas adicionales de esta sesión.
      </p>
    </div>

    {movimientosCaja.length === 0 ? (
      <div className="px-6 py-10 text-center text-sm text-slate-500">
        Todavía no hay movimientos adicionales.
      </div>
    ) : (
      movimientosCaja.map((movimiento) => (
        <div
          key={movimiento.id}
          className="flex items-center justify-between border-b border-slate-200 px-6 py-4 last:border-b-0"
        >
          <div>
            <p className="font-semibold">
              {movimiento.concept}
            </p>

            <p className="mt-1 text-xs text-slate-500">
              {new Date(
                movimiento.created_at
              ).toLocaleString("es-MX")}
            </p>

{movimiento.user_name ? (
  <p className="mt-1 text-xs text-slate-500">
    {movimiento.user_name}
    {movimiento.user_role && (
      <>
        {" · "}
        {nombreRol(movimiento.user_role)}
      </>
    )}
  </p>
) : (
  <p className="mt-1 text-xs text-slate-400">
    Responsable no registrado
  </p>
)}

          </div>

          <p
            className={`font-bold ${
              movimiento.movement_type === "income"
                ? "text-green-600"
                : "text-red-600"
            }`}
          >
            {movimiento.movement_type === "income"
              ? "+"
              : "−"}

            {formatoDinero(Number(movimiento.amount))}
          </p>
        </div>
      ))
    )}
  </div>
)}
      </div>

      {mostrarMovimiento && sesionCaja && (
  <div
    className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    onClick={() => setMostrarMovimiento(false)}
  >
    <div
      className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl"
      onClick={(e) => e.stopPropagation()}
    >
      <p
        className={`text-sm font-semibold ${
          tipoMovimiento === "income"
            ? "text-green-600"
            : "text-red-600"
        }`}
      >
        {tipoMovimiento === "income"
          ? "ENTRADA DE EFECTIVO"
          : "SALIDA DE EFECTIVO"}
      </p>

      <h2 className="mt-1 text-2xl font-bold">
        {tipoMovimiento === "income"
          ? "Agregar dinero a caja"
          : "Retirar dinero de caja"}
      </h2>

      <label className="mt-6 block text-sm font-medium text-slate-700">
        Cantidad
      </label>

      <div className="relative mt-2">
        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500">
          $
        </span>

        <input
          type="number"
          min="0.01"
          step="0.01"
          autoFocus
          value={montoMovimiento}
          onChange={(e) =>
            setMontoMovimiento(e.target.value)
          }
          placeholder="0.00"
          className="w-full rounded-xl border border-slate-300 px-8 py-3 text-lg font-semibold outline-none focus:border-green-500"
        />
      </div>

      <label className="mt-5 block text-sm font-medium text-slate-700">
        Concepto
      </label>

      <input
        type="text"
        value={conceptoMovimiento}
        onChange={(e) =>
          setConceptoMovimiento(e.target.value)
        }
        placeholder={
          tipoMovimiento === "income"
            ? "Ej. Cambio agregado a caja"
            : "Ej. Pago a proveedor"
        }
        className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-green-500"
      />

      <button
        type="button"
        onClick={registrarMovimiento}
        disabled={guardandoMovimiento}
        className={`mt-6 w-full rounded-xl px-5 py-3 font-semibold text-white disabled:opacity-50 ${
          tipoMovimiento === "income"
            ? "bg-green-600 hover:bg-green-700"
            : "bg-red-600 hover:bg-red-700"
        }`}
      >
        {guardandoMovimiento
          ? "Guardando..."
          : tipoMovimiento === "income"
          ? "Registrar entrada"
          : "Registrar salida"}
      </button>

      <button
        type="button"
        onClick={() => setMostrarMovimiento(false)}
        disabled={guardandoMovimiento}
        className="mt-2 w-full rounded-xl px-5 py-3 font-medium text-slate-500 hover:bg-slate-50"
      >
        Cancelar
      </button>
    </div>
  </div>
)}

      <dialog id="cash-operation-dialog" ref={cashDialog} aria-labelledby="cash-operation-title"
        className="fixed inset-0 m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-md overflow-hidden rounded-3xl border border-slate-200 bg-white p-2 text-slate-900 shadow-2xl backdrop:bg-black/50"
        onCancel={event => { event.preventDefault(); cerrarModalSinCambios(); }}
        onClose={() => { backdropPressed.current = false; setErrorOperacionCaja(""); }}
        onPointerDown={event => { backdropPressed.current = event.isPrimary && event.button === 0 && isCashBackdrop(event); }}
        onPointerCancel={() => { backdropPressed.current = false; }}
        onClick={event => { const startedOutside = backdropPressed.current; backdropPressed.current = false; if (startedOutside && isCashBackdrop(event)) cerrarModalSinCambios(); }}>
        <div className="max-h-[calc(100dvh_-_3rem_-_2px)] overflow-y-auto overscroll-contain rounded-2xl p-4 [scrollbar-width:thin] [scrollbar-color:#94a3b8_transparent] [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-400 [&::-webkit-scrollbar-thumb:hover]:bg-slate-500">
        <div className="flex items-center justify-between gap-3">
          <h2 id="cash-operation-title" className="text-2xl font-bold">{sesionCaja ? "Cerrar caja" : "Abrir caja"}</h2>
          <button type="button" aria-label="Cerrar ventana" disabled={operandoCaja}
            className="rounded-lg px-3 py-2 text-xl text-slate-600 hover:bg-slate-100 disabled:opacity-50"
            onClick={() => { if (!cashPending.current) cashDialog.current?.close(); }}>×</button>
        </div>
        <p className="mt-2 text-sm text-slate-500">{sesionCaja ? "Ingresa cuánto dinero hay físicamente en caja." : "Ingresa el fondo inicial para comenzar el turno."}</p>
        <form onSubmit={event => { event.preventDefault(); if (sesionCaja) void cerrarCaja(); else void abrirCaja(); }}>
          {sesionCaja ? <>
<div className="mt-6 space-y-3 rounded-2xl bg-slate-50 p-5">

  {/* FONDO INICIAL */}
  <div className="flex justify-between">
    <span className="text-slate-500">
      Fondo inicial
    </span>

    <span className="font-semibold">
      {formatoDinero(Number(sesionCaja.opening_amount))}
    </span>
  </div>

  {/* VENTAS EN EFECTIVO */}
  <div className="flex justify-between">
    <span className="text-slate-500">
      Ventas en efectivo
    </span>

    <span className="font-semibold">
      {formatoDinero(efectivoNeto)}
    </span>
  </div>

  {/* VENTAS CON TARJETA */}
  <div className="flex justify-between">
    <span className="text-slate-500">
      Ventas con tarjeta
    </span>

    <span data-amount-sign={Math.sign(totalVentasTarjeta)} className="font-semibold text-green-600">
      {formatoDinero(totalVentasTarjeta)}
    </span>
  </div>

{/* VENTAS POR TRANSFERENCIA */}
<div className="flex justify-between">
  <span className="text-slate-500">
    Ventas por transferencia
  </span>

  <span data-amount-sign={Math.sign(totalVentasTransferencia)} className="font-semibold text-green-600">
    {formatoDinero(totalVentasTransferencia)}
  </span>
</div>

  {/* VENTAS TOTALES */}
  <div className="flex justify-between border-t border-slate-200 pt-3">
    <span className="font-medium text-slate-700">
      Ventas totales
    </span>

    <span className="font-semibold">
      {formatoDinero(ingresos)}
    </span>
  </div>

  {/* ENTRADAS */}
  <div className="flex justify-between">
    <span className="text-slate-500">
      Entradas
    </span>

    <span data-amount-sign={Math.sign(entradasCaja)} className="font-semibold text-green-600">
      +{formatoDinero(entradasCaja)}
    </span>
  </div>

  {/* SALIDAS */}
  <div className="flex justify-between">
    <span className="text-slate-500">
      Salidas
    </span>

    <span data-amount-sign={Math.sign(salidasCaja)} className="font-semibold text-red-600">
      -{formatoDinero(salidasCaja)}
    </span>
  </div>

  {/* EFECTIVO FÍSICO ESPERADO */}
  <div className="flex justify-between border-t border-slate-200 pt-3">
    <span className="font-bold">
      Efectivo físico esperado
    </span>

    <span className="text-xl font-bold">
      {formatoDinero(efectivoEsperado)}
    </span>
  </div>

</div>

      <label htmlFor="cash-counted" className="mt-6 block text-sm font-medium text-slate-700">
        Efectivo contado
      </label>

      <div className="relative mt-2">
        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500">
          $
        </span>

        <input
          id="cash-counted"
          type="text"
          inputMode="decimal"
          disabled={operandoCaja}
          value={efectivoContado}
          onChange={(e) => {
            const valor = e.target.value;

            if (/^\d*\.?\d{0,2}$/.test(valor)) {
              setEfectivoContado(valor);
            }
          }}
          placeholder="0.00"
          className="w-full rounded-xl border border-slate-300 px-8 py-4 text-2xl font-bold outline-none focus:border-green-500"
        />
      </div>

      {efectivoContado !== "" && (
        <div className="mt-5 rounded-2xl border border-slate-200 p-4">
          <div className="flex items-center justify-between">
            <span className="font-medium">Diferencia</span>

            <span
              className={`text-xl font-bold ${
                diferencia === 0
                  ? "text-green-600 amount-zero"
                  : diferencia < 0
                  ? "text-red-600"
                  : "text-amber-600"
              }`}
            >
              {diferencia > 0 ? "+" : ""}
              {formatoDinero(diferencia)}
            </span>
          </div>

          <p className="mt-1 text-sm text-slate-500">
            {diferencia === 0
              ? "La caja está cuadrada."
              : diferencia < 0
              ? "Hay un faltante de efectivo."
              : "Hay un sobrante de efectivo."}
          </p>
        </div>
      )}


          </> : <>
            <label htmlFor="cash-opening" className="mt-6 block text-sm font-medium text-slate-700">Fondo inicial (MXN)</label>
            <div className="relative mt-2">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500">$</span>
              <input id="cash-opening" type="number" inputMode="decimal" min="0" step="0.01" required
                value={fondoInicial} onChange={event => setFondoInicial(event.target.value)}
                disabled={operandoCaja} placeholder="500.00"
                className="w-full rounded-xl border border-slate-300 px-8 py-3 outline-none focus:border-green-500" />
            </div>
          </>}
          {errorOperacionCaja && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{errorOperacionCaja}</p>}
          <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
            <button type="button" disabled={operandoCaja} onClick={() => { if (!cashPending.current) cashDialog.current?.close(); }}
              className="rounded-xl px-4 py-3 font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50">Cancelar</button>
            <button type="submit" disabled={!cajaDisponible || operandoCaja || (sesionCaja ? efectivoContado === "" : fondoInicial === "")}
              className={`rounded-xl px-5 py-3 font-semibold text-white disabled:opacity-50 ${sesionCaja ? "bg-slate-900 hover:bg-slate-800" : "bg-green-600 hover:bg-green-700"}`}>
              {sesionCaja ? (cerrandoCaja ? "Cerrando..." : "Confirmar cierre") : (abriendoCaja ? "Abriendo..." : "Abrir caja")}
            </button>
          </div>
        </form>
        </div>
      </dialog>

    </main>
  );
}