"use client";

import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { Button } from ".";
import styles from "./ui.module.css";

type Props = {
  title: string;
  children: ReactNode;
  onDismiss: () => void;
  busy?: boolean;
  alert?: boolean;
  dismissOutside?: boolean;
  header?: ReactNode;
  headerActions?: ReactNode;
  footer?: ReactNode;
  scrollContent?: boolean;
  onClose?: () => void;
};

export function Modal({ title, children, onDismiss, busy, alert, dismissOutside = true, header, headerActions, footer, scrollContent = false, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const outside = useRef(false);
  const id = useId();
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);

  return <dialog ref={ref} className={`${styles.dialog} ${scrollContent ? styles.splitDialog : ""}`} aria-labelledby={id} aria-modal="true"
    role={alert ? "alertdialog" : "dialog"} aria-busy={busy}
    onCancel={e => { e.preventDefault(); if (!busy) onDismiss(); }}
    onPointerDown={e => { outside.current = e.target === e.currentTarget && e.button === 0; }}
    onClick={e => {
      if (!busy && dismissOutside && outside.current && e.target === e.currentTarget) onDismiss();
      outside.current = false;
    }}>
    {scrollContent ? <div className={styles.dialogLayout}>
      <header className={styles.dialogHeader}>
        <div className="flex items-center justify-between gap-2">
          <h2 id={id}>{title}</h2>
          {headerActions}
          {onClose && <button type="button" aria-label="Cerrar cobro" disabled={busy} onClick={onClose} className="flex size-11 shrink-0 items-center justify-center rounded-lg text-(--ui-muted) hover:bg-(--ui-panel) disabled:opacity-40">
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>
          </button>}
        </div>
        {header}
      </header>
      <div className={styles.dialogBody} data-dialog-scroll="true">{children}</div>
      {footer && <footer className={styles.dialogFooter}>{footer}</footer>}
    </div> : <div className="p-5">
      <h2 id={id} className="mb-3">{title}</h2>
      {children}
    </div>}
  </dialog>;
}

export function ConfirmDialog({ title, children, onDismiss, onConfirm, action, danger }: Props & {
  onConfirm: () => void; action: string; danger?: boolean;
}) {
  return <Modal title={title} alert onDismiss={onDismiss}>
    <p className="whitespace-pre-line">{children}</p>
    <div className="mt-5 flex flex-wrap justify-end gap-2">
      <Button tone="secondary" onClick={onDismiss}>Cancelar</Button>
      <Button tone={danger ? "danger" : "primary"} onClick={onConfirm}>{action}</Button>
    </div>
  </Modal>;
}
