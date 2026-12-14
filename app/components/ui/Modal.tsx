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
};

export function Modal({ title, children, onDismiss, busy, alert, dismissOutside = true }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const outside = useRef(false);
  const id = useId();
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);

  return <dialog ref={ref} className={styles.dialog} aria-labelledby={id} aria-modal="true"
    role={alert ? "alertdialog" : "dialog"} aria-busy={busy}
    onCancel={e => { e.preventDefault(); if (!busy) onDismiss(); }}
    onPointerDown={e => { outside.current = e.target === e.currentTarget && e.button === 0; }}
    onClick={e => {
      if (!busy && dismissOutside && outside.current && e.target === e.currentTarget) onDismiss();
      outside.current = false;
    }}>
    <div className="p-5">
      <h2 id={id} className="mb-3">{title}</h2>
      {children}
    </div>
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
