export function checkoutUrl(value: unknown): string {
  if (typeof value !== "string") throw new Error("Enlace de pago inválido.");
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    ![
      "www.mercadopago.com.mx",
      "www.mercadopago.com",
      "sandbox.mercadopago.com.mx",
      "sandbox.mercadopago.com",
    ].includes(url.hostname)
  )
    throw new Error("Enlace de pago inválido.");
  return url.href;
}

export function checkoutPhone(raw: string, country = "52") {
  const phone = raw.trim().replace(/[\s().-]/g, "");
  if (!phone) return "";
  const full = phone.startsWith("+") ? phone.slice(1) : country + phone;
  if (
    !/^[1-9]\d{7,14}$/.test(full) ||
    (full.startsWith("52") && full.length !== 12)
  )
    throw new Error("Revisa el número y el código de país.");
  return full;
}

export function checkoutWhatsApp(
  phone: string,
  business: string,
  concept: string,
  total: number,
  reference: string,
  url: string,
) {
  const money = total.toLocaleString("es-MX", {
    style: "currency",
    currency: "MXN",
  });
  const message = [
    "¡Hola! 👋",
    "Te compartimos el enlace para realizar el pago de tu compra en " +
      business +
      ".",
    "Concepto: " + concept,
    "Total: " + money + " MXN",
    "Referencia: " + reference,
    "Puedes realizar tu pago de forma segura desde el siguiente enlace:",
    checkoutUrl(url),
    "¡Gracias por tu preferencia!",
  ].join("\n\n");
  return (
    "https://wa.me/" +
    (phone ? checkoutPhone("+" + phone) : "") +
    "?text=" +
    encodeURIComponent(message)
  );
}
