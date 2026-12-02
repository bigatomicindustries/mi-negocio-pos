// Official Lucide SVGs (v0.468.0), https://github.com/lucide-icons/lucide
/*
ISC License

Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT). All other copyright (c) for Lucide are held by Lucide Contributors 2022.

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
*/
import { goalIcons } from "./goal-appearance";
import type { Kind } from "./budget";

const icons = {
  "utensils-crossed": <><path d="m16 2-2.3 2.3a3 3 0 0 0 0 4.2l1.8 1.8a3 3 0 0 0 4.2 0L22 8" />
  <path d="M15 15 3.3 3.3a4.2 4.2 0 0 0 0 6l7.3 7.3c.7.7 2 .7 2.8 0L15 15Zm0 0 7 7" />
  <path d="m2.1 21.8 6.4-6.3" />
  <path d="m19 5-7 7" /></>,
  "bus-front": <><path d="M4 6 2 7" />
  <path d="M10 6h4" />
  <path d="m22 7-2-1" />
  <rect width="16" height="16" x="4" y="3" rx="2" />
  <path d="M4 11h16" />
  <path d="M8 15h.01" />
  <path d="M16 15h.01" />
  <path d="M6 19v2" />
  <path d="M18 21v-2" /></>,
  "sparkles": <><path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" />
  <path d="M20 3v4" />
  <path d="M22 5h-4" />
  <path d="M4 17v2" />
  <path d="M5 18H3" /></>,
  "repeat": <><path d="m17 2 4 4-4 4" />
  <path d="M3 11v-1a4 4 0 0 1 4-4h14" />
  <path d="m7 22-4-4 4-4" />
  <path d="M21 13v1a4 4 0 0 1-4 4H3" /></>,
  "shirt": <><path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z" /></>,
  "circle-help": <><circle cx="12" cy="12" r="10" />
  <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
  <path d="M12 17h.01" /></>,
  "arrow-down-left": <><path d="M17 7 7 17" />
  <path d="M17 17H7V7" /></>,
  "gamepad-2": goalIcons["gamepad-2"].drawing,
  "heart-pulse": goalIcons["heart-pulse"].drawing,
  house: goalIcons.house.drawing,
  "piggy-bank": goalIcons["piggy-bank"].drawing,
};

type Appearance = { icon: keyof typeof icons; color: string };
const categoryAppearance: Record<string, Appearance> = {
  alimentos: { icon: "utensils-crossed", color: "#5950AD" },
  transporte: { icon: "bus-front", color: "#0F766E" },
  entretenimiento: { icon: "gamepad-2", color: "#A16207" },
  "cuidado personal": { icon: "sparkles", color: "#BE185D" },
  salud: { icon: "heart-pulse", color: "#2563EB" },
  hogar: { icon: "house", color: "#926126" },
  suscripciones: { icon: "repeat", color: "#7C3AED" },
  ropa: { icon: "shirt", color: "#15803D" },
  otros: { icon: "circle-help", color: "#475569" },
};
export function movementAppearance(kind: Kind, category: string): Appearance {
  if (kind === "Ingreso") return { icon: "arrow-down-left", color: "#15803D" };
  if (kind === "Ahorro") return { icon: "piggy-bank", color: "#2563EB" };
  const key = category.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  return Object.hasOwn(categoryAppearance, key) ? categoryAppearance[key] : categoryAppearance.otros;
}
export function MovementCategoryIcon({kind,category}: {kind: Kind; category: string}) {
  const appearance = movementAppearance(kind, category);
  return <span className="movement-category-icon" style={{color:appearance.color,backgroundColor:appearance.color+"14"}} title={category}>
    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{icons[appearance.icon]}</svg>
    <span className="sr-only">Categoría: {category}</span>
  </span>;
}
