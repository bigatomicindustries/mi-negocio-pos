import { ticketQuantity, type ConfirmedTicketItem } from "@/lib/confirmedTicket";
import { supabase } from "@/lib/supabase";
import {paymentLabels,type PaymentParts,type PaymentMethod} from "@/lib/mixedPayments";

export type ReceiptSettings = {
  commercial_name: string; legal_name: string; rfc: string; address: string; phone: string;
  email: string; website: string; footer_message: string; policies: string;
  show_branch: boolean; show_cashier: boolean; paper_mm: 58 | 80;
};
export const defaultReceiptSettings: ReceiptSettings = {
  commercial_name: "", legal_name: "", rfc: "", address: "", phone: "", email: "", website: "",
  footer_message: "¡Gracias por su compra!", policies: "", show_branch: true, show_cashier: true, paper_mm: 80,
};
export type ReceiptSnapshot = ReceiptSettings & { branch_name: string; cashier_name: string };
export type VentaTicket = {
  id?: string; number: string; total: number; discount?: number; paid_amount: number; change_due: number;
  payment_method: "cash" | "card" | "transfer" | "payment_link" | "mixed"; payment_parts?:PaymentParts|null; created_at: string; user_name: string | null;
  user_role?: "admin" | "manager" | "cashier" | null;
};
export type ProductoTicket = Pick<ConfirmedTicketItem, "name" | "quantity" | "unit_price" | "subtotal" | "sale_unit">;

function escapeHtml(value: unknown) {
  return String(value ?? "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
}
const money = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" });
export function legacyReceipt(negocio: string, venta: VentaTicket): ReceiptSnapshot {
  return { ...defaultReceiptSettings, commercial_name: negocio, show_branch: false, branch_name: "", cashier_name: venta.user_name ?? "" };
}

export function receiptHtml(negocio: string, venta: VentaTicket, items: ProductoTicket[], config: ReceiptSnapshot) {
  const width = config.paper_mm === 58 ? 58 : 80;
  const moneyText = (n: number) => escapeHtml(money.format(Number(n)));
  const line = (label: string, value: number, cls = "") => `<div class="row ${cls}"><span>${escapeHtml(label)}</span><span>${moneyText(value)}</span></div>`;
  const detail = (value: unknown) => String(value ?? "").trim() ? `<div class="detail">${escapeHtml(value)}</div>` : "";
  const freeSale=Number(venta.total)===0&&Number(venta.paid_amount)===0;
  const method = freeSale?"Sin cobro (cortesía)":venta.payment_method==="mixed"?"Mixto":venta.payment_method === "card" ? "Tarjeta" : venta.payment_method === "transfer" ? "Transferencia" : venta.payment_method==="payment_link"?"Enlace de pago":"Efectivo";
  const date = new Date(venta.created_at).toLocaleString("es-MX", {day:"2-digit",month:"short",year:"numeric",hour:"numeric",minute:"2-digit"});
  const products = items.map(item => `<div class="product"><div class="row"><span>${escapeHtml(item.name)}</span><span>${moneyText(item.subtotal)}</span></div><div class="detail">${escapeHtml(ticketQuantity(item))} × ${moneyText(item.unit_price)}</div></div>`).join("");
  return `<!doctype html><html lang="es"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ticket ${escapeHtml(venta.number)}</title><style>
    *{box-sizing:border-box}html,body{margin:0;background:#fff;color:#111}body{font-family:Arial,sans-serif;font-size:${width===58?10:12}px;line-height:1.3;padding:2mm}
    .ticket{width:100%;max-width:${width-10}mm;margin:0 auto;overflow-wrap:anywhere}.center{text-align:center}
    h1{font-size:${width===58?15:18}px;line-height:1.15;margin:0 0 2mm;font-weight:700}
    .detail{white-space:pre-wrap;margin:1px 0;font-size:.92em}.rule{border-top:1px dashed #333;margin:2mm 0}
    .row{display:flex;justify-content:space-between;align-items:flex-start;gap:2mm;margin:1mm 0}.row>span:first-child{min-width:0;flex:1}.row>span:last-child{white-space:nowrap;flex-shrink:0;font-variant-numeric:tabular-nums}
    .product{margin:0 0 1.5mm;break-inside:avoid}.total{font-size:1.35em;font-weight:700}.footer{white-space:pre-wrap;text-align:center;margin-top:2mm}
    @page{margin:0} @media print{body{padding:2mm 0}.ticket{margin:0 auto;max-width:${width-10}mm}.product,.total{break-inside:avoid}}
  </style></head><body><main class="ticket"><header class="center">
    <h1>${escapeHtml(config.commercial_name.trim() || negocio)}</h1>
    ${detail(config.legal_name)}${detail(config.rfc.trim() ? "RFC: "+config.rfc : "")}
    ${config.show_branch ? detail(config.branch_name) : ""}${detail(config.address)}${detail(config.phone ? "Tel. "+config.phone : "")}
    ${detail(config.email)}${detail(config.website)}
    <div class="rule"></div><strong>TICKET DE VENTA</strong>${detail(venta.number)}${detail(date)}
    ${detail("Método: "+method)}${config.show_cashier && config.cashier_name ? detail("Atendió: "+config.cashier_name) : ""}
    </header><div class="rule"></div>${products}<div class="rule"></div>
    ${Number(venta.discount)>0 ? line("Ahorro aplicado",Number(venta.discount)) : ""}${line("TOTAL",venta.total,"total")}
    ${freeSale ? line("Importe recibido",0) : venta.payment_method==="mixed" ? Object.entries(venta.payment_parts??{}).map(([m,a])=>line(paymentLabels[m as PaymentMethod],Number(a))).join("") : venta.payment_method==="cash" ? line("Efectivo recibido",venta.paid_amount)+line("Cambio",venta.change_due) : line(venta.payment_method==="card"?"Pago con tarjeta":venta.payment_method==="payment_link"?"Pago por enlace":"Pago por transferencia",venta.paid_amount)}
    ${config.footer_message.trim() || config.policies.trim() ? '<div class="rule"></div>' : ""}
    ${config.footer_message.trim() ? `<div class="footer">${escapeHtml(config.footer_message)}</div>` : ""}
    ${config.policies.trim() ? `<div class="footer detail">${escapeHtml(config.policies)}</div>` : ""}
  </main></body></html>`;
}
function openPrintWindow() {
  const win = window.open("", "_blank", "width=420,height=700");
  if (!win) { alert("El navegador bloqueó la ventana del ticket. Permite ventanas emergentes e inténtalo de nuevo."); return null; }
  win.opener = null;
  return win;
}
function writeAndPrint(win: Window, html: string) {
  if (win.closed) return;
  win.document.open(); win.document.write(html); win.document.close();
  win.focus(); win.print();
}
export function imprimirTicketPrueba(negocio: string, venta: VentaTicket, items: ProductoTicket[], config: ReceiptSnapshot) {
  const win = openPrintWindow();
  if (win) writeAndPrint(win, receiptHtml(negocio, venta, items, config));
}
export async function imprimirTicket(negocio: string, venta: VentaTicket, items: ProductoTicket[]) {
  const win = openPrintWindow(); // Open synchronously before awaiting to avoid popup blockers.
  if (!win) return;
  try {
    if (!venta.id) throw new Error("Falta el identificador de venta");
    const {data,error} = await supabase.from("sales").select("receipt_snapshot").eq("id",venta.id).single();
    if (error || !data) throw error ?? new Error("Venta no disponible");
    const config = data.receipt_snapshot === null ? legacyReceipt(negocio,venta) : data.receipt_snapshot as ReceiptSnapshot;
    writeAndPrint(win, receiptHtml(negocio,venta,items,config));
  } catch (error) {
    win.close(); console.error("No se pudo recuperar el ticket",error);
    alert("No se pudo recuperar el ticket. Intenta imprimirlo de nuevo desde el historial. La venta no se modifica.");
  }
}
