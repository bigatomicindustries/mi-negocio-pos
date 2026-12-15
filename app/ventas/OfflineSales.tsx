"use client";

import { useEffect, useState } from "react";

export default function OfflineSales() {
  const [offline, setOffline] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener("offline", update);
    window.addEventListener("online", update);
    return () => {
      window.removeEventListener("offline", update);
      window.removeEventListener("online", update);
    };
  }, []);

  return <>
    <button type="button" className="rounded-xl border px-3 py-2 text-sm font-semibold"
      onClick={() => setOpen(true)}>
      {offline ? "Sin conexión · " : ""}Venta en efectivo sin conexión
    </button>
    {open && <dialog ref={node => { if (node && !node.open) node.showModal(); }}
      onClose={() => setOpen(false)} aria-label="Cobro local"
      className="m-auto h-[95dvh] w-[96vw] rounded-2xl p-3 backdrop:bg-black/50">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
        <p>Carrito local independiente. No repitas cobros pendientes del POS.</p>
        <button className="rounded-lg border px-4 py-2" onClick={() => setOpen(false)}>Volver al POS</button>
      </div>
      <iframe className="h-[80dvh] w-full" title="Venta en efectivo" src="/offline-terminal/index.html" />
    </dialog>}
  </>;
}
