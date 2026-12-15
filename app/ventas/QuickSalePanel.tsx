"use client";
import { Skeleton } from "../components/ui";

import { lazy, Suspense, useEffect, useRef } from "react";
import { createPortal } from "react-dom";

const VentaWorkspace = lazy(() => import("./VentaWorkspace"));
const focusable = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export default function QuickSalePanel({ onClose, onSaleCommitted }: { onClose: () => void; onSaleCommitted: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = panel.current;
    if (!root) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const originalOverflow = document.body.style.overflow;
    // The workspace is portalled to body. Make the dashboard and shell non-interactive,
    // without making subsequent nested camera/payment dialogs inert.
    const background = Array.from(document.body.children)
      .filter((node): node is HTMLElement => node instanceof HTMLElement && node !== root && !node.matches("script,style,link"))
      .map(node => ({ node, inert: node.inert }));
    background.forEach(({ node }) => { node.inert = true; });
    document.body.style.overflow = "hidden";
    root.focus({ preventScroll: true });
    const keydown = (event: KeyboardEvent) => {
      // Nested dialogs retain their own focus and dismissal behavior.
      const nested = Array.from(document.querySelectorAll<HTMLElement>('[aria-modal="true"],dialog[open]'))
        .some(node => node !== root && node.getClientRects().length > 0 && !node.closest("[inert]"));
      if (nested) return;
      if (event.key === "Escape") {
        event.preventDefault();
        root.querySelector<HTMLButtonElement>(".pos-quick-sale-close:not([disabled])")?.click();
      } else if (event.key === "Tab") {
        const nodes = Array.from(root.querySelectorAll<HTMLElement>(focusable)).filter(node => node.getClientRects().length > 0);
        const first = nodes[0], last = nodes.at(-1);
        if (!first || !last) { event.preventDefault(); root.focus(); return; }
        if (event.shiftKey && (document.activeElement === first || !root.contains(document.activeElement) || document.activeElement === root)) {
          event.preventDefault(); last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !root.contains(document.activeElement))) {
          event.preventDefault(); first.focus();
        }
      }
    };
    document.addEventListener("keydown", keydown);
    return () => {
      document.removeEventListener("keydown", keydown);
      document.body.style.overflow = originalOverflow;
      background.forEach(({ node, inert }) => { node.inert = inert; });
      previousFocus?.focus({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <div ref={panel} className="pos-quick-sale" role="dialog" aria-modal="true" aria-label="Registrar nueva venta" tabIndex={-1}>
      <div className="pos-quick-sale-scroll">
        <Suspense fallback={<div className="pos-quick-sale-fallback"><div className="flex-1"><h2>Nueva venta</h2><Skeleton label="Cargando productos" layout="cards"/></div><button type="button" aria-label="Cerrar nueva venta" className="pos-quick-sale-close" onClick={onClose}>×</button></div>}>
          <VentaWorkspace onRequestClose={onClose} onSaleCommitted={onSaleCommitted}/>
        </Suspense>
      </div>
    </div>,
    document.body
  );
}
