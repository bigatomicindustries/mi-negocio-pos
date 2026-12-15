import type { ComponentProps, ReactNode } from "react";
import styles from "./ui.module.css";

type ButtonProps = ComponentProps<"button"> & {
  tone?: "primary" | "secondary" | "danger";
  busy?: boolean;
};

export function Button({ tone = "primary", busy, disabled, type = "button", className = "", ...props }: ButtonProps) {
  return <button {...props} type={type} className={`${styles.button} ${className}`}
    data-tone={tone} aria-busy={busy} disabled={busy || disabled} />;
}

export function Input({ className = "", ...props }: ComponentProps<"input">) {
  return <input {...props} className={`${styles.input} ${className}`} />;
}

export function Select(props: ComponentProps<"select">) {
  return <select {...props} className={styles.input} />;
}

export function PageHeader({ title, description, children }: {
  title: string; description: ReactNode; children?: ReactNode;
}) {
  return <header className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
    <div className="min-w-0 break-words">
      <h1>{title}</h1>
      <p className="mt-1 text-(--ui-muted)">{description}</p>
    </div>
    {children}
  </header>;
}

export function MetricCard({ label, children, sign }: {
  label: string; children: ReactNode; sign?: number;
}) {
  return <div className={styles.metric} role="group" aria-label={label}>
    <p className="text-sm font-medium text-(--ui-muted)">{label}</p>
    <div data-amount-sign={sign} className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{children}</div>
  </div>;
}

export function DataTable({ label, children }: { label: string; children: ReactNode }) {
  return <div className={styles.table} tabIndex={0} role="region" aria-label={label}>
    <table aria-label={label}>{children}</table>
  </div>;
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="p-6 text-center">
    <p className="font-semibold">{title}</p>
    {children && <div className="mt-1 text-sm text-(--ui-muted)">{children}</div>}
  </div>;
}

export function Notice({ tone, children }: {
  tone: "error" | "success" | "warning" | "info"; children: ReactNode;
}) {
  return <div className={styles.notice} data-tone={tone} role={tone === "error" ? "alert" : "status"}>{children}</div>;
}

export function Skeleton({ label, count = 4, layout = "rows" }: {
  label: string; count?: number; layout?: "metrics" | "rows" | "cards" | "form";
}) {
  return <div role="status" className={styles.skeleton} data-layout={layout}>
    <span className="sr-only">{label}</span>
    {Array.from({length: count}, (_, i) => <div aria-hidden="true" key={i} />)}
  </div>;
}
