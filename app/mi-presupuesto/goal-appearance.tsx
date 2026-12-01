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
import type { CSSProperties } from "react";

export const goalIcons = {
  "target": { label: "Objetivo", drawing: <><circle cx="12" cy="12" r="10" />
  <circle cx="12" cy="12" r="6" />
  <circle cx="12" cy="12" r="2" /></> },
  "plane": { label: "Viaje", drawing: <><path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z" /></> },
  "house": { label: "Casa", drawing: <><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8" />
  <path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></> },
  "car": { label: "Automóvil", drawing: <><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2" />
  <circle cx="7" cy="17" r="2" />
  <path d="M9 17h6" />
  <circle cx="17" cy="17" r="2" /></> },
  "laptop": { label: "Computadora", drawing: <><path d="M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9m16 0H4m16 0 1.28 2.55a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45L4 16" /></> },
  "smartphone": { label: "Celular", drawing: <><rect width="14" height="20" x="5" y="2" rx="2" ry="2" />
  <path d="M12 18h.01" /></> },
  "shield-check": { label: "Emergencia", drawing: <><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
  <path d="m9 12 2 2 4-4" /></> },
  "graduation-cap": { label: "Educación", drawing: <><path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z" />
  <path d="M22 10v6" />
  <path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5" /></> },
  "gift": { label: "Regalo", drawing: <><rect x="3" y="8" width="18" height="4" rx="1" />
  <path d="M12 8v13" />
  <path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
  <path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5" /></> },
  "heart-pulse": { label: "Salud", drawing: <><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
  <path d="M3.22 12H9.5l.5-1 2 4.5 2-7 1.5 3.5h5.27" /></> },
  "gamepad-2": { label: "Videojuegos", drawing: <><line x1="6" x2="10" y1="11" y2="11" />
  <line x1="8" x2="8" y1="9" y2="13" />
  <line x1="15" x2="15.01" y1="12" y2="12" />
  <line x1="18" x2="18.01" y1="10" y2="10" />
  <path d="M17.32 5H6.68a4 4 0 0 0-3.978 3.59c-.006.052-.01.101-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258-.007-.05-.011-.1-.017-.151A4 4 0 0 0 17.32 5z" /></> },
  "piggy-bank": { label: "Ahorro", drawing: <><path d="M19 5c-1.5 0-2.8 1.4-3 2-3.5-1.5-11-.3-11 5 0 1.8 0 3 2 4.5V20h4v-2h3v2h4v-4c1-.5 1.7-1 2-2h2v-4h-2c0-1-.5-1.5-1-2V5z" />
  <path d="M2 9v1c0 1.1.9 2 2 2h1" />
  <path d="M16 11h.01" /></> },
} as const;
export const goalColors = {
  green: { label: "Verde", hex: "#15803D" },
  blue: { label: "Azul", hex: "#2563EB" },
  purple: { label: "Morado", hex: "#7C3AED" },
  pink: { label: "Rosa", hex: "#DB2777" },
  red: { label: "Rojo", hex: "#DC2626" },
  orange: { label: "Naranja", hex: "#C2410C" },
  amber: { label: "Ámbar", hex: "#A16207" },
  teal: { label: "Turquesa", hex: "#0F766E" },
  slate: { label: "Gris", hex: "#475569" },
  indigo: { label: "Índigo", hex: "#4F46E5" },
} as const;
export type GoalIconKey = keyof typeof goalIcons;
export type GoalColorKey = keyof typeof goalColors;
export const goalIconKeys = Object.keys(goalIcons) as GoalIconKey[];
export const goalColorKeys = Object.keys(goalColors) as GoalColorKey[];

const rules: { words: RegExp; icon: GoalIconKey; color: GoalColorKey }[] = [
  { words: /\b(emergencias?|imprevistos?|contingencia|fondo de seguridad)\b/, icon: "shield-check", color: "teal" },
  { words: /\b(viajes?|vacaciones|cancun|playa|avion|vuelos?|turismo|hotel|europa)\b/, icon: "plane", color: "blue" },
  { words: /\b(coches?|carros?|autos?|automovil|automoviles|vehiculos?|camioneta|moto|motocicleta)\b/, icon: "car", color: "purple" },
  { words: /\b(casas?|hogar|departamento|vivienda|hipoteca|terreno|mudanza)\b/, icon: "house", color: "green" },
  { words: /\b(iphone|celulares?|telefonos?|smartphone|samsung|android|ipad|tablet)\b/, icon: "smartphone", color: "indigo" },
  { words: /\b(pc|computadoras?|laptop|portatil|macbook|ordenador|monitor)\b/, icon: "laptop", color: "slate" },
  { words: /\b(escuela|universidad|colegiatura|estudios|cursos?|educacion|maestria|licenciatura|graduacion)\b/, icon: "graduation-cap", color: "blue" },
  { words: /\b(regalos?|navidad|cumpleanos|aniversario|boda)\b/, icon: "gift", color: "pink" },
  { words: /\b(salud|medicinas?|medico|dentista|hospital|cirugia|tratamiento)\b/, icon: "heart-pulse", color: "red" },
  { words: /\b(videojuegos?|gamer|consolas?|playstation|xbox|nintendo|switch|ps5)\b/, icon: "gamepad-2", color: "purple" },
  { words: /\b(ahorros?|inversion|retiro|jubilacion|alcancia)\b/, icon: "piggy-bank", color: "green" },
];

export function suggestGoalAppearance(name: string): { icon: GoalIconKey; color: GoalColorKey } {
  const normalized = name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const match = rules.find(rule => rule.words.test(normalized));
  return match ? { icon: match.icon, color: match.color } : { icon: "target", color: "slate" };
}
export function resolveGoalAppearance(goal: { name: string; icon_key?: string | null; color_key?: string | null }) {
  const suggested = suggestGoalAppearance(goal.name);
  const icon = goalIconKeys.find(key => key === goal.icon_key) ?? suggested.icon;
  const color = goalColorKeys.find(key => key === goal.color_key) ?? suggested.color;
  return { icon, color };
}
export function goalColorStyle(color: GoalColorKey): CSSProperties {
  return { "--goal-color": goalColors[color].hex } as CSSProperties;
}
export function GoalIcon({ icon }: { icon: GoalIconKey }) {
  return <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{goalIcons[icon].drawing}</svg>;
}
export function GoalIdentity({ goal }: { goal: { name: string; icon_key?: string | null; color_key?: string | null } }) {
  const { icon, color } = resolveGoalAppearance(goal);
  return <span className="goal-identity" style={goalColorStyle(color)}><span className="goal-icon-badge"><GoalIcon icon={icon} /></span><b>{goal.name}</b></span>;
}
