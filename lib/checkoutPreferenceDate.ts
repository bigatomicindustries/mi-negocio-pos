// Mercado Pago Preferences uses ISO 8601 with milliseconds and explicit UTC offset.
export function checkoutPreferenceDate(value: string): string {
  return new Date(value).toISOString().replace(/Z$/, "+00:00");
}
