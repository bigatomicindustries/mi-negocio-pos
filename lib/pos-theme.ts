export const themeStorageKey = "mybusiness.pos.theme";
export const themeLabels = { light: "Claro", dark: "Oscuro", auto: "Automático" } as const;
export type ThemePreference = keyof typeof themeLabels;
export const nextTheme = { light: "dark", dark: "auto", auto: "light" } as const;

export function normalizeTheme(value: unknown): ThemePreference {
  return value === "dark" || value === "light" ? value : "auto";
}

// Runs in the document head before the first paint, including on the login page.
export const themeBootstrap = `(() => {
  const root = document.documentElement;
  const key = ${JSON.stringify(themeStorageKey)};
  const system = matchMedia("(prefers-color-scheme: dark)");
  function apply(value) {
    const preference = value === "dark" || value === "light" ? value : "auto";
    root.dataset.themePreference = preference;
    root.dataset.theme = preference === "auto" ? (system.matches ? "dark" : "light") : preference;
  }
  function restore() {
    let saved;
    try { saved = localStorage.getItem(key); } catch {}
    apply(saved);
  }
  restore();
  system.addEventListener("change", () => apply(root.dataset.themePreference));
  addEventListener("storage", event => {
    if (event.key === key || event.key === null) restore();
  });
  addEventListener("pos-theme-change", event => apply(event.detail));
})();`;

export function selectTheme(preference: ThemePreference) {
  try {
    localStorage.setItem(themeStorageKey, preference);
  } catch {
    // Browser storage may be unavailable. Still apply the choice to this tab.
  }
  window.dispatchEvent(new CustomEvent("pos-theme-change", { detail: preference }));
}

export function subscribeTheme(listener: () => void) {
  const observer = new MutationObserver(listener);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme-preference"] });
  return () => observer.disconnect();
}
