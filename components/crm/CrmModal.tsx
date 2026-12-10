"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";

type CrmModalProps = {
  open: boolean;
  title: string;
  titleActions?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  onClose: () => void;
  closeLabel?: string;
  actions?: ReactNode;
  afterCloseActions?: ReactNode;
  footer?: ReactNode;
  alert?: ReactNode;
  busy?: boolean;
  size?: "sm" | "md" | "lg" | "drawer";
  backdropDismiss?: { dirty: boolean; preserveLayout?: boolean };
};

const focusableSelector =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Ventana de trabajo interna: conserva la ruta y el estado de la tabla,
 * limita el foco al diálogo y evita el desplazamiento del fondo.
 */
export default function CrmModal({
  open, title, titleActions, description, children, onClose, closeLabel = "Cerrar", actions, afterCloseActions, footer, alert, busy = false, size = "md", backdropDismiss,
}: CrmModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose);
  const busyRef = useRef(busy);
  // null also supports a click delivered without a preceding pointer event.
  const backdropGesture = useRef<{ id: number; outside: boolean; released: boolean } | null>(null);

  useEffect(() => {
    closeRef.current = onClose;
    busyRef.current = busy;
  }, [onClose, busy]);

  useEffect(() => {
    backdropGesture.current = null;
    if (!open) return;

    const previousFocus = document.activeElement instanceof HTMLElement
      ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const frame = requestAnimationFrame(() => {
      const firstField = dialogRef.current?.querySelector<HTMLElement>(
        "input:not([disabled]), textarea:not([disabled]), select:not([disabled])"
      );
      (firstField ?? dialogRef.current)?.focus();
    });

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        if (!busyRef.current) {
          event.preventDefault();
          closeRef.current();
        }
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const items = Array.from(dialog.querySelectorAll<HTMLElement>(focusableSelector))
        .filter(item => item.getClientRects().length > 0);
      if (items.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !dialog.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !dialog.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div className={"fixed inset-0 z-[100] flex bg-(--pos-overlay-color)/65 " + (size === "drawer" ? "items-stretch justify-end" : "items-center justify-center px-3 py-4 sm:px-6")}
      onPointerDown={event => {
        backdropGesture.current = { id: event.pointerId, outside: event.button === 0 && event.target === event.currentTarget, released: false };
      }}
      onPointerUp={event => {
        const gesture = backdropGesture.current;
        if (gesture) gesture.released = gesture.id === event.pointerId && event.target === event.currentTarget;
      }}
      onPointerCancel={() => { backdropGesture.current = null; }}
      onClick={event => {
        const gesture = backdropGesture.current;
        backdropGesture.current = null;
        if (event.target !== event.currentTarget) return;
        event.stopPropagation();
        // Ignore drags from or into the dialog, but accept direct backdrop clicks
        // even on browsers/input methods that do not dispatch a pointer sequence.
        if (gesture && (!gesture.outside || !gesture.released)) return;
        if (!backdropDismiss || backdropDismiss.dirty || busy) return;
        if (Array.from(dialogRef.current?.querySelectorAll("input") ?? []).some(input => input.validity.badInput)) return;
        onClose();
      }}
    >
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={
          "flex w-full flex-col overflow-hidden bg-white text-slate-900 shadow-2xl ring-1 ring-slate-200 " +
          (size === "drawer" ? "h-[100dvh] max-w-3xl sm:rounded-l-2xl" : "max-h-[90dvh] rounded-3xl " + (size === "lg" ? "max-w-4xl" : size === "sm" ? "max-w-xl" : "max-w-3xl"))
        }
      >
        <header className="flex shrink-0 flex-wrap items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 sm:px-7 sm:py-5">
          <div className="min-w-0">
            <div className={titleActions ? "flex flex-wrap items-center gap-x-3 gap-y-2" : undefined}>
              <h2 id={titleId} className="min-w-0 break-words text-xl font-bold text-slate-950 sm:text-2xl">{title}</h2>
              {titleActions}
            </div>
            {description && <p className="mt-1 break-words text-sm text-slate-600">{description}</p>}
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {actions}
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              aria-label={closeLabel === "Cerrar" ? "Cerrar ventana" : closeLabel}
              className="shrink-0 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {closeLabel}
            </button>
            {afterCloseActions}
          </div>
        </header>
        {alert && (
          <div role="alert" className="max-h-[32dvh] shrink-0 overflow-y-auto border-b border-slate-200 px-5 py-3 sm:px-7">
            {alert}
          </div>
        )}
        <div className={"min-h-0 space-y-6 overflow-y-auto overscroll-contain " + (backdropDismiss && !backdropDismiss.preserveLayout
          ? "m-2 rounded-2xl px-3 py-3 sm:px-5 sm:py-4 [scrollbar-width:thin] [scrollbar-color:#94a3b8_transparent] [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-400 [&::-webkit-scrollbar-thumb:hover]:bg-slate-500"
          : "px-5 py-5 sm:px-7 sm:py-6")}>
          {children}
        </div>
        {footer && <footer className="shrink-0 border-t border-slate-200 bg-white px-5 py-3 sm:px-7 sm:py-4" style={{paddingBottom:"max(0.75rem, env(safe-area-inset-bottom, 0px))"}}>{footer}</footer>}
      </section>
    </div>,
    document.body
  );
}
