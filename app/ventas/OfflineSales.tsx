"use client";

import { useEffect, useState } from "react";
import NativeOfflineSales from "./NativeOfflineSales";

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
      <NativeOfflineSales onClose={() => setOpen(false)} />
    </dialog>}
  </>;
}
