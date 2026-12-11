// Mercado Pago Preferences uses ISO 8601 with milliseconds and explicit UTC offset.
export function checkoutPreferenceDate(value: string): string {
  return new Date(value).toISOString().replace(/Z$/, "+00:00");
}

// Start in the past even if the database and provider clocks disagree.
// Preserve the original expiry: this does not extend the payable window.
export function checkoutPreferenceWindow(createdAt: string, expiresAt: string, now = Date.now()) {
  const created = Date.parse(createdAt), expires = Date.parse(expiresAt);
  if (!Number.isFinite(created) || !Number.isFinite(expires) || !Number.isFinite(now) || expires <= now || expires <= created)
    throw new Error("Vigencia de pago inválida.");
  return {
    expires: true,
    expiration_date_from: checkoutPreferenceDate(new Date(Math.min(created, now) - 60000).toISOString()),
    expiration_date_to: checkoutPreferenceDate(expiresAt),
  };
}
