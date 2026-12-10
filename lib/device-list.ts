export const DEVICE_PAGE_SIZE = 25;
export type DeviceFilter = "active" | "revoked" | "all";
export type DevicePage = { status: DeviceFilter; page: number; from: number; to: number };

export function parseDevicePage(params: URLSearchParams): DevicePage | null {
  const status = params.get("status") ?? "all";
  const raw = params.get("page") ?? "0";
  if (status !== "active" && status !== "revoked" && status !== "all") return null;
  if (!/^(0|[1-9][0-9]{0,6})$/.test(raw)) return null;
  const page = Number(raw);
  const from = page * DEVICE_PAGE_SIZE;
  // Inclusive PostgREST range: one extra row indicates another page.
  return { status, page, from, to: from + DEVICE_PAGE_SIZE };
}

export function parseDeviceUsage(value: unknown): number | null {
  if (typeof value !== "number" && !(typeof value === "string" && /^(0|[1-9][0-9]*)$/.test(value))) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
}

export function sliceDevicePage<T>(rows: T[], pagination: DevicePage) {
  return { dispositivos: rows.slice(0, DEVICE_PAGE_SIZE), page: pagination.page, status: pagination.status, hasMore: rows.length > DEVICE_PAGE_SIZE };
}
