// Shared POS navigation and entitlement policy. Server/database checks remain authoritative.
export type PlanTier = "basic" | "pro" | "business";
export type PosRole = "admin" | "manager" | "cashier";
export function planTier(slug?: string | null): PlanTier | null {
  const tier = slug?.replace(/-v1$/, "");
  if (tier === "free" || tier === "basic") return "basic";
  return tier === "pro" || tier === "business" ? tier : null;
}
export const planCapabilities = {
  basic: { label: "Básico", users: 1, devices: 1, branches: 1, employees: false, transfers: false },
  pro: { label: "Pro", users: 3, devices: 3, branches: 1, employees: true, transfers: false },
  business: { label: "Business", users: 10, devices: 10, branches: 3, employees: true, transfers: true },
} as const;
const rules = {
  branches: { roles: ["admin"], tiers: ["business"] },
  branchSelector: { roles: ["admin", "manager", "cashier"], tiers: ["business"] },
  employees: { roles: ["admin"], tiers: ["pro", "business"] },
  transfers: { roles: ["admin"], tiers: ["business"] },
  devices: { roles: ["admin"] },
  integrations: { roles: ["admin"] },
  plan: { roles: ["admin"] },
  settings: { roles: ["admin", "manager"] },
  payments: { roles: ["admin", "manager"] },
  receipts: { roles: ["admin", "manager"] },
  purchases: { roles: ["admin", "manager"] },
  promotions: { roles: ["admin", "manager"] },
  reports: { roles: ["admin", "manager"] },
} as const satisfies Record<string, {roles: readonly PosRole[]; tiers?: readonly PlanTier[]}>;
export type PosModule = keyof typeof rules;
export function canAccess(module: PosModule, slug?: string | null, role?: string | null): boolean {
  const rule: { roles: readonly string[]; tiers?: readonly PlanTier[] } = rules[module];
  const tier = planTier(slug);
  return Boolean(role && rule.roles.includes(role) && (!rule.tiers || (tier && rule.tiers.includes(tier))));
}
const routes: readonly [string, PosModule][] = [
  ["/configuracion/pagos", "payments"], ["/configuracion/tickets", "receipts"],
  ["/configuracion", "settings"], ["/sucursales", "branches"], ["/usuarios", "employees"],
  ["/transferencias", "transfers"], ["/dispositivos", "devices"], ["/plan", "plan"],
  ["/integraciones", "integrations"], ["/compras", "purchases"], ["/promociones", "promotions"], ["/reportes", "reports"],
];
export function moduleForPath(pathname: string): PosModule | undefined {
  return routes.find(([path]) => pathname === path || pathname.startsWith(path + "/"))?.[1];
}
export function deviceLimit(slug?: string | null): number {
  const tier = planTier(slug);
  return tier ? planCapabilities[tier].devices : 0;
}
export function planLabel(slug?: string | null): string | null {
  const tier = planTier(slug);
  return tier ? "Plan " + planCapabilities[tier].label : null;
}
