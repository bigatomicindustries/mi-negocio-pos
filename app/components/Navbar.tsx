"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useAuth } from "@/context/AuthContext";
import { useSidebar } from "./useSidebar";
import { nombreRol } from "@/lib/roles";
import { planLabel } from "@/lib/pos-access";

const icons = {
  paymentLink: "M10 13a5 5 0 0 0 7 .5l4-4a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7-.5l-4 4a5 5 0 0 0 7 7l2-2",
  register: "M4 9h15l3 8v4H2v-4zM2 17h20M8 9V3h8v6M7 13h.5M11 13h.5M15 13h.5",
  report: "M5 3h10l4 4v14H5zM14 3v5h5M8 17v-3M12 17v-6M16 17v-4",
  board: "M3 4h18v16H3zM9 4v16M15 4v16M6 8v6M12 8v2M18 8v4",
  home: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  cart: "M2 3h3l3 12h12l2-9H6M9 21h.01M19 21h.01",
  wallet: "M3 6h16a2 2 0 0 1 2 2v11H5a2 2 0 0 1-2-2V6l14-3v3M21 11h-5a2 2 0 0 0 0 4h5M16 13h.01",
  history: "M3 12a9 9 0 1 0 3-7M3 4v5h5M12 7v5l3 2",
  box: "m12 3 9 5-9 5-9-5 9-5ZM3 8v9l9 5 9-5V8M12 13v9",
  truck: "M3 5h12v13H3zM15 9h4l3 4v5h-7M7 18v2M18 18v2",
  movement: "M4 6h16M4 12h16M4 18h10M17 16l3 2-3 2",
  arrows: "M3 7h17l-4-4M20 7l-4 4M21 17H4l4-4M4 17l4 4",
  users: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM22 21v-2a4 4 0 0 0-3-4M16 3a4 4 0 0 1 0 8",
  budget: "M4 4h16v16H4zM8 15v2M12 10v7M16 7v10",
  store: "M3 10l2-6h14l2 6M3 10v2a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0v-2H3M5 15v6h14v-6M10 21v-5h4v5",
  badge: "M4 4h16v16H4zM8 16a4 4 0 0 1 8 0M12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
  tag: "M3 3h8l10 10-8 8L3 11V3zM7 7h.01",
  settings: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM10 2h4l1 3 3 1 3-1 2 4-2 3 2 3-2 4-3-1-3 1-1 3h-4l-1-3-3-1-3 1-2-4 2-3-2-3 2-4 3 1 3-1z",
  device: "M6 2h12v20H6zM10 18h4",
  plan: "M3 5h18v14H3zM3 10h18M7 15h4",
  shield: "M12 2 3 6v6c0 5 9 10 9 10s9-5 9-10V6l-9-4ZM8 12l3 3 5-6",
  panel: "M3 4h18v16H3zM9 4v16M16 9l-3 3 3 3",
  menu: "M3 6h18M3 12h18M3 18h18",
  close: "M6 6l12 12M18 6 6 18",
  logout: "M10 17l5-5-5-5M15 12H3M15 3h6v18h-6",
  chevron: "m8 10 4 4 4-4",
} as const;

type IconName = keyof typeof icons;
type NavItem = { href: string; name: string; icon: IconName; visible?: boolean };

function Icon({ name }: { name: IconName }) {
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={icons[name]} /></svg>;
}

function isCurrent(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  if (href === "/configuracion") return ["/configuracion", "/sucursales", "/usuarios", "/dispositivos", "/plan", "/contingencia"].some(route => pathname === route || pathname.startsWith(route + "/"));
  return pathname === href || pathname.startsWith(href + "/");
}

export default function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { perfil, negocio, sucursales, sucursalActiva, cambiarSucursal, cargandoSucursales,
    cerrarSesion, canAccessModule, planSlug, esPlatformAdmin } = useAuth();
  const [collapsed, setCollapsed] = useSidebar();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileGroups, setMobileGroups] = useState<Record<string, boolean>>({});
  const mobileOpener = useRef<HTMLButtonElement | null>(null);
  const sidebar = useRef<HTMLElement>(null);
  const mobileToggle = useRef<HTMLButtonElement>(null);
  const toggleSidebar = () => setCollapsed(!collapsed);
  const onSidebarBackgroundClick = (event: MouseEvent<HTMLElement>) => {
    if (!window.matchMedia("(min-width: 1100px)").matches || event.defaultPrevented) return;
    const target = event.target;
    // Only empty layout surfaces toggle; links, controls and their contents keep their own behavior.
    if (!(target instanceof HTMLElement) || !target.matches(".pos-sidebar, .pos-brand-row, .pos-platform, .pos-side-scroll, .pos-group, .pos-group-links, .pos-account")) return;
    // Avoid toggling when interacting with the navigation scrollbar.
    if (target.matches(".pos-side-scroll") && event.clientX >= target.getBoundingClientRect().left + target.clientLeft + target.clientWidth) return;
    toggleSidebar();
  };
  const closeMobile = () => setMobileOpen(false);
  const restoreMobileFocus = () => (mobileOpener.current ?? mobileToggle.current)?.focus();
  const openMobile = (event: MouseEvent<HTMLButtonElement>) => { mobileOpener.current = event.currentTarget; setMobileGroups({}); setMobileOpen(true); };
  const inPlatform = esPlatformAdmin && isCurrent(pathname, "/superadmin");
  const businessName = negocio?.name || "Mi Negocio";
  const sidebarName = inPlatform ? "SUPERADMIN" : businessName;
  const accountName = esPlatformAdmin ? "SUPERADMIN" : perfil?.full_name || "Mi cuenta";

  useEffect(() => {
    if (!mobileOpen) return;
    const media = window.matchMedia("(min-width: 1100px)");
    const onResize = () => { if (media.matches) setMobileOpen(false); };
    const onBack = () => setMobileOpen(false);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileOpen(false);
        (mobileOpener.current ?? mobileToggle.current)?.focus();
      } else if (event.key === "Tab") {
        const nodes = Array.from(sidebar.current?.querySelectorAll<HTMLElement>("a[href],button:not([disabled]),select:not([disabled])") || [])
          .filter(node => node.getClientRects().length > 0);
        const first = nodes[0], last = nodes[nodes.length - 1];
        if (!first || !last) return;
        if (event.shiftKey && (document.activeElement === first || !sidebar.current?.contains(document.activeElement))) {
          event.preventDefault(); last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !sidebar.current?.contains(document.activeElement))) {
          event.preventDefault(); first.focus();
        }
      }
    };
    sidebar.current?.querySelector<HTMLButtonElement>(".pos-mobile-close")?.focus();
    media.addEventListener("change", onResize);
    window.addEventListener("popstate", onBack);
    document.addEventListener("keydown", onKey);
    return () => {
      media.removeEventListener("change", onResize);
      window.removeEventListener("popstate", onBack);
      document.removeEventListener("keydown", onKey);
    };
  }, [mobileOpen]);

  async function logout() {
    closeMobile();
    await cerrarSesion();
    router.push("/login");
    router.refresh();
  }

  const inSalesModule = !["/crm", "/mi-presupuesto", "/superadmin"].some(route => isCurrent(pathname, route));
  const topLinks: NavItem[] = inPlatform ? [{ href: "/", name: "Volver al POS", icon: "store" }] : [
    { href: "/", name: "Ventas", icon: "home" },
    { href: "/crm", name: "CRM", icon: "users" },
    { href: "/mi-presupuesto", name: "Mi Presupuesto", icon: "budget" },
  ];
  const groups: { name: string; items: NavItem[] }[] = inPlatform ? [
    { name: "Plataforma", items: [
      { href: "/superadmin", name: "Inicio", icon: "home" },
      { href: "/superadmin/negocios", name: "Negocios", icon: "store" },
      { href: "/superadmin/analitica", name: "Analítica", icon: "budget" },
      { href: "/superadmin/suscripciones", name: "Suscripciones", icon: "plan" },
    ] },
    { name: "Comercial", items: [
      { href: "/superadmin/tablero", name: "Tablero CRM", icon: "board" },
      { href: "/superadmin/prospectos", name: "Prospectos", icon: "users" },
      { href: "/superadmin/oportunidades", name: "Oportunidades", icon: "arrows" },
      { href: "/superadmin/centro-trabajo", name: "Centro de trabajo", icon: "history" },
      { href: "/superadmin/contactos", name: "Contactos", icon: "badge" },
    ] },
  ] : [
    { name: "Operación", items: [
      { href: "/", name: "Inicio", icon: "home" },
      { href: "/ventas", name: "Nueva venta", icon: "cart" },
      { href: "/caja", name: "Caja", icon: "wallet" },
      { href: "/historial", name: "Historial de ventas", icon: "history" },
      { href: "/enlaces-de-pago", name: "Enlaces de pago", icon: "paymentLink" },
      { href: "/historial-cajas", name: "Historial de cajas", icon: "register" },
    ] },
    { name: "Administración", items: [
      { href: "/reportes", name: "Reportes", icon: "report", visible: canAccessModule("reports") },
      { href: "/inventario", name: "Inventario", icon: "box" },
      { href: "/transferencias", name: "Transferencias", icon: "arrows", visible: canAccessModule("transfers") },
      { href: "/compras", name: "Compras", icon: "truck", visible: canAccessModule("purchases") },
      { href: "/movimientos", name: "Movimientos", icon: "movement" },
      { href: "/promociones", name: "Promociones", icon: "tag", visible: canAccessModule("promotions") },
    ] },
    { name: "Preferencias", items: [
      { href: "/configuracion", name: "Configuración", icon: "settings", visible: canAccessModule("settings") },
    ] },
  ];
  const visibleGroups = groups.map(group => ({ ...group, items: group.items.filter(item => item.visible !== false) })).filter(group => group.items.length > 0);
  const platformItem: NavItem = { href: "/superadmin", name: "Administración SaaS", icon: "shield" };
  function navLink(item: NavItem) {
    return <Link key={item.href} href={item.href} onClick={closeMobile} title={item.name} aria-label={item.name}
      aria-current={(inPlatform && item.href === "/superadmin" ? pathname === "/superadmin" : isCurrent(pathname, item.href)) ? "page" : undefined} className="pos-side-link">
      <Icon name={item.icon} /><span className="pos-side-text">{item.name}</span>
    </Link>;
  }

  return <>
    <style>{`
      .pos-sidebar { position:fixed; inset:0 auto 0 0; width:248px; height:100dvh; z-index:60; background:var(--ui-sidebar); color:var(--foreground-dark, #e2e8f0); display:flex; flex-direction:column; padding:14px 12px; border-right:1px solid var(--pos-border, #263449); font-size:14px; }
      :root .pos-sidebar :focus-visible { outline:2px solid #86efac; outline-offset:-2px; }
      .pos-sidebar .pos-side-link[aria-current="page"] { box-shadow:inset 3px 0 #86efac; }
      .pos-sidebar .pos-mobile-group-toggle { color:var(--ui-muted, #bfcbdb); }
      :root:not([data-theme=dark]) .pos-sidebar .pos-mobile-group-toggle { color:#bfcbdb; }
      .pos-top-link[aria-current="location"] { box-shadow:inset 0 -3px var(--ui-action); }
      .pos-sidebar svg,.pos-topbar svg { flex-shrink:0; }
      .pos-sidebar a,.pos-sidebar button { -webkit-tap-highlight-color:transparent; }
      .pos-sidebar :focus-visible,.pos-topbar :focus-visible { outline:2px solid var(--pos-primary, #34d399); outline-offset:2px; }
      .pos-brand-row { display:flex; align-items:center; gap:8px; min-height:38px; margin-bottom:10px; }
      .pos-brand { display:flex; align-items:center; justify-content:center; text-align:center; gap:10px; min-width:0; flex:1; color:#22C55E; font-weight:800; font-size:15px; letter-spacing:.09em; text-transform:uppercase; }
      .pos-brand-mark { display:none; background:#123A25; border-radius:10px; color:var(--pos-success, #BBF7D0); width:38px; height:38px; align-items:center; justify-content:center; flex:none; letter-spacing:0; }
      .pos-brand .pos-side-text { overflow-wrap:anywhere; }
      .pos-side-link { display:flex; align-items:center; gap:10px; min-height:44px; border-radius:9px; padding:8px 10px; color:var(--foreground-dark, #dbe5ef); font-weight:500; line-height:1.3; text-decoration:none; }
      .pos-side-link:hover,.pos-side-link:focus-visible { background:var(--pos-secondary, #243247); color:white; }
      .pos-side-link[aria-current="page"] { background:var(--pos-primary, #15803D); color:var(--pos-primary-text, white); font-weight:500; }
      .pos-platform { margin-bottom:10px; }
      .pos-platform .pos-side-link { border:1px solid var(--pos-border, #335b4b); background:#123A25; color:var(--pos-success, #BBF7D0); }
      .pos-platform .pos-side-link[aria-current="page"] { background:var(--pos-primary, #15803D); color:var(--pos-primary-text, white); }
      .pos-branch { background:var(--pos-secondary, #202e41); border:1px solid var(--pos-border, #334257); padding:10px; border-radius:10px; margin-bottom:12px; min-width:0; }
      .pos-branch-label { color:var(--pos-muted, #aebed0); font-size:11px; font-weight:600; display:block; margin-bottom:5px; }
      .pos-branch select { display:block; width:100%; min-width:0; font:inherit; font-weight:650; color:var(--foreground-dark, #f1f5f9); background:var(--pos-secondary, #202e41); border:1px solid var(--pos-border, #44546a); border-radius:7px; padding:7px 5px; color-scheme:dark; }
      .pos-branch-name { font-weight:650; color:var(--foreground-dark, #f1f5f9); overflow-wrap:anywhere; display:block; }
      .pos-branch-compact { display:none; width:100%; justify-content:center; padding:10px 0; color:var(--foreground-dark, #dbe5ef); border-radius:9px; background:var(--pos-secondary, #202e41); margin-bottom:12px; }
      .pos-side-scroll { min-height:0; overflow-y:auto; overscroll-behavior:contain; scrollbar-width:thin; scrollbar-color:var(--pos-border, #455469) transparent; flex:1; padding:0 1px 6px; }
      .pos-group + .pos-group { margin-top:14px; }
      .pos-group-title { color:var(--pos-muted, #adbdcf); text-transform:uppercase; font-size:10px; letter-spacing:.08em; font-weight:700; margin:0 0 4px 10px; }
      .pos-group-links { display:grid; gap:2px; }
      .pos-account { border-top:1px solid var(--pos-border, #354257); margin-top:10px; padding-top:10px; }
      .pos-account-info { display:flex; gap:10px; align-items:center; min-width:0; padding:4px 5px 8px; }
      .pos-avatar { flex:none; display:grid; place-items:center; border-radius:50%; background:#123A25; color:var(--pos-success, #BBF7D0); width:36px; height:36px; font-weight:800; }
      .pos-account-name { font-size:13px; font-weight:700; color:var(--foreground-dark, #f1f5f9); overflow-wrap:anywhere; }
      .pos-account-role { font-size:11px; color:var(--pos-muted, #9eafc3); }
      .pos-logout { width:100%; text-align:left; color:#fecaca; background:none; border:0; cursor:pointer; }
      .pos-topbar { position:sticky; top:0; z-index:40; display:flex; gap:12px; align-items:center; min-height:56px; padding:8px 18px; border-bottom:1px solid var(--pos-border, #dbe3ed); background:var(--pos-surface, #fff); color:var(--foreground-dark, #26354b); }
      .pos-toggle,.pos-mobile-close { display:grid; place-items:center; width:40px; height:40px; border:1px solid var(--pos-border, #dbe3ed); border-radius:9px; cursor:pointer; background:var(--pos-secondary, #f8fafc); }
      .pos-toggle:hover { background:var(--pos-secondary, #e9eef4); }
      .pos-mobile-close { border-color:var(--pos-border, #354257); background:var(--pos-secondary, #202e41); color:var(--foreground-dark, #e2e8f0); flex:none; }
      .pos-topbar-name { font-size:14px; font-weight:500; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .pos-toggle { flex-shrink:0; }
      .pos-top-links { margin-left:auto; display:flex; align-items:center; gap:8px; flex-shrink:0; }
      .pos-top-link { display:flex; align-items:center; justify-content:center; gap:7px; min-height:40px; padding:8px 13px; border-radius:9px; border:1px solid var(--pos-border, #D9E5DD); background:var(--pos-secondary, #F1F7F3); color:var(--pos-success, #123A25); font-size:14px; font-weight:500; white-space:nowrap; text-decoration:none; }
      .pos-top-link:hover { background:var(--pos-secondary, #E2F1E7); border-color:var(--pos-border, #A9C9B4); }
      .pos-top-link[aria-current="page"] { background:#123A25; color:#25D366; border-color:var(--pos-success, #123A25); }
      .pos-top-link[aria-current="page"]:hover { background:var(--pos-primary-text, #0B2117); border-color:var(--pos-primary-text, #0B2117); }
      .pos-top-link svg { width:17px; height:17px; }
      @media (max-width:640px) {
        .pos-topbar { flex-wrap:wrap; gap:8px; }
        .pos-topbar-name { flex:1; }
        .pos-top-links { width:100%; gap:6px; }
        .pos-top-link { flex:1; padding:8px 5px; font-size:12px; gap:4px; min-width:0; }
        .pos-top-link svg { width:15px; height:15px; }
      }
      @media (max-width:350px) { .pos-top-link svg { display:none; } }
      .pos-desktop-toggle,.pos-mobile-only,.pos-mobile-more,.pos-mobile-group-toggle { display:none; }
      .pos-backdrop { display:none; }
      @media (min-width:1100px) {
        .pos-expanded-branch-name { display:none !important; }
        body:has(#pos-sidebar) { padding-left:248px; }
        body:has(#pos-sidebar[data-collapsed="true"]) { padding-left:72px; }
        .pos-sidebar { z-index:45; cursor:pointer; }
        .pos-sidebar .pos-group-title,.pos-sidebar .pos-branch,.pos-sidebar .pos-account-info,.pos-sidebar div.pos-side-link { cursor:default; }
        .pos-sidebar a,.pos-sidebar button,.pos-sidebar select { cursor:pointer; }
        .pos-sidebar[data-collapsed="true"] { width:72px; padding-inline:10px; }
        .pos-sidebar[data-collapsed="true"] .pos-side-text { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap; }
        .pos-sidebar[data-collapsed="true"] .pos-brand { justify-content:center; }
        .pos-sidebar[data-collapsed="true"] .pos-brand-mark { display:flex; }
        .pos-sidebar[data-collapsed="true"] .pos-side-link { justify-content:center; padding-inline:0; }
        .pos-sidebar[data-collapsed="true"] .pos-group-title { display:none; }
        .pos-sidebar[data-collapsed="true"] .pos-group + .pos-group { border-top:1px solid var(--pos-border, #334155); margin-top:8px; padding-top:8px; }
        .pos-sidebar[data-collapsed="true"] .pos-branch { display:none; }
        .pos-sidebar[data-collapsed="true"] .pos-branch-compact { display:flex; }
        .pos-sidebar[data-collapsed="true"] .pos-account-info { justify-content:center; padding-inline:0; }
        .pos-mobile-toggle,.pos-mobile-close { display:none; }
        .pos-desktop-toggle { display:grid; }
      }
      @media (max-width:1099px) {
        .pos-sidebar { width:min(290px,calc(100vw - 42px)); transform:translateX(-100%); visibility:hidden; }
        .pos-sidebar[data-mobile-open="true"] { transform:translateX(0); visibility:visible; }
        .pos-backdrop[data-mobile-open="true"] { display:block; position:fixed; inset:0; z-index:55; background:light-dark(rgba(15,23,42,.55), rgb(0 0 0 / .65)); }
        html:has(#pos-sidebar[data-mobile-open="true"]),body:has(#pos-sidebar[data-mobile-open="true"]) { overflow:hidden; }
        .pos-topbar { padding-inline:12px; }
        .pos-brand-row { display:grid; grid-template-columns:40px minmax(0,1fr) 40px; }
        .pos-brand-row .pos-brand { grid-column:2; }
        .pos-brand-row .pos-mobile-close { grid-column:3; }
      }
      @media (prefers-reduced-motion:no-preference) {
        .pos-side-link,.pos-top-link { transition:color .12s,background-color .12s; }
        @media (max-width:1099px) { .pos-sidebar { transition:transform .2s ease,visibility .2s; } }
      }
    `}</style>
    <header className="pos-topbar">
      <button type="button" className="pos-toggle pos-desktop-toggle" aria-label={collapsed ? "Expandir navegación" : "Contraer navegación"}
        aria-expanded={!collapsed} aria-controls="pos-sidebar" title={collapsed ? "Expandir navegación" : "Contraer navegación"}
        onClick={toggleSidebar}><Icon name="panel" /></button>
      <button type="button" ref={mobileToggle} className="pos-toggle pos-mobile-toggle" aria-label="Abrir navegación"
        aria-expanded={mobileOpen} aria-controls="pos-sidebar" onClick={openMobile}><Icon name="menu" /></button>
      {!inPlatform && <span className="pos-topbar-name" title={businessName}><span className="pos-business-name">{businessName}</span>{sucursalActiva && <><span className={`hidden md:inline ${canAccessModule("branchSelector") && sucursales.length > 1 && !collapsed ? "pos-expanded-branch-name" : ""}`}> · {sucursalActiva.name}</span><span className="pos-mobile-branch-name">{sucursalActiva.name}</span></>}</span>}
      {inPlatform && <span className="pos-topbar-name pos-mobile-only">Superadmin</span>}
      <nav className="pos-top-links" aria-label="Accesos principales">
        {inPlatform && <><Link href="/superadmin" className="pos-top-link pos-mobile-only" aria-current={pathname === "/superadmin" ? "page" : undefined} onClick={closeMobile}><Icon name="home"/><span>Inicio</span></Link><Link href="/superadmin/negocios" className="pos-top-link pos-mobile-only" aria-current={isCurrent(pathname, "/superadmin/negocios") ? "page" : undefined} onClick={closeMobile}><Icon name="store"/><span>Negocios</span></Link></>}
        {topLinks.map(item => <Link key={item.href} href={item.href} onClick={closeMobile}
          aria-current={isCurrent(pathname, item.href) ? "page" : item.href === "/" && inSalesModule ? "location" : undefined}
          className="pos-top-link" title={item.name}>
          <Icon name={item.icon} /><span>{item.name}</span>
        </Link>)}
        <button type="button" className="pos-top-link pos-mobile-more" aria-label="Más opciones" aria-expanded={mobileOpen} aria-controls="pos-sidebar" onClick={openMobile}><Icon name="menu"/><span>Más</span></button>
      </nav>
    </header>
    <div className="pos-backdrop" data-mobile-open={mobileOpen} aria-hidden="true" onClick={() => { closeMobile(); restoreMobileFocus(); }} />
    <aside id="pos-sidebar" ref={sidebar} className="pos-sidebar" data-collapsed={collapsed} data-mobile-open={mobileOpen} aria-label="Menú de navegación"
      role={mobileOpen ? "dialog" : undefined} aria-modal={mobileOpen || undefined} onClick={onSidebarBackgroundClick}>
      <div className="pos-brand-row">
        <Link href={inPlatform ? "/superadmin" : "/"} className="pos-brand" onClick={closeMobile} title={sidebarName} aria-label={sidebarName}>
          <span className="pos-brand-mark" aria-hidden="true">{sidebarName.charAt(0).toUpperCase()}</span><span className="pos-side-text">{sidebarName}</span>
        </Link>
        <button type="button" className="pos-mobile-close" aria-label="Cerrar navegación" onClick={() => { closeMobile(); restoreMobileFocus(); }}><Icon name="close" /></button>
      </div>
      {esPlatformAdmin && !inPlatform && <div className="pos-platform">{navLink(platformItem)}</div>}
      {!inPlatform && canAccessModule("branchSelector") && (sucursales.length > 1 || cargandoSucursales || !sucursalActiva) && <><div className="pos-branch">
        <span className="pos-branch-label">Sucursal actual</span>
        {cargandoSucursales ? <span className="pos-branch-name">Cargando…</span> : sucursalActiva && sucursales.length > 1 ?
          <select aria-label="Sucursal activa" value={sucursalActiva.id} onChange={event => cambiarSucursal(event.target.value)}>
            {sucursales.map(sucursal => <option key={sucursal.id} value={sucursal.id}>{sucursal.name}</option>)}
          </select> : <span className="pos-branch-name">{sucursalActiva?.name || "Sin sucursal activa"}</span>}
      </div>
      <button type="button" className="pos-branch-compact" onClick={() => {
        setCollapsed(false);
        requestAnimationFrame(() => (sidebar.current?.querySelector<HTMLElement>(".pos-branch select") ?? document.querySelector<HTMLElement>(".pos-desktop-toggle"))?.focus());
      }} title={sucursalActiva?.name || "Sucursal actual"} aria-label="Expandir selector de sucursal"><Icon name="store" /></button></>}
      <nav className="pos-side-scroll" aria-label="Navegación principal">
        {visibleGroups.map((group, index) => {
          const groupOpen = mobileGroups[group.name] ?? (index === 0 || group.items.some(item => inPlatform && item.href === "/superadmin" ? pathname === "/superadmin" : isCurrent(pathname, item.href)));
          return <div className="pos-group" key={group.name} data-mobile-expanded={groupOpen}>
            <p className="pos-group-title">{group.name}</p>
            <button type="button" className="pos-mobile-group-toggle" aria-expanded={groupOpen} aria-controls={`pos-group-${index}`} onClick={() => setMobileGroups(previous => ({ ...previous, [group.name]: !groupOpen }))}><span>{group.name}</span><Icon name="chevron"/></button>
            <div id={`pos-group-${index}`} className="pos-group-links">{group.items.map(navLink)}</div>
          </div>;
        })}
      </nav>
      {perfil && <div className="pos-account">
        <div className="pos-account-info" title={accountName}>
          <span className="pos-avatar" aria-hidden="true">{esPlatformAdmin ? "A" : accountName.charAt(0).toUpperCase()}</span>
          <div className="pos-side-text"><div className="pos-account-name">{accountName}</div>
            <div className="pos-account-role">{esPlatformAdmin ? "Administrador de plataforma" : nombreRol(perfil.role)}</div>
          </div>
        </div>
        {!inPlatform && planLabel(planSlug) && (canAccessModule("plan") ? <Link href="/plan" onClick={closeMobile} className="pos-side-link" title={planLabel(planSlug) ?? "Plan y uso"}><Icon name="plan"/><span className="pos-side-text">{planLabel(planSlug)}</span></Link> : <div className="pos-side-link" title={planLabel(planSlug) ?? undefined}><Icon name="plan"/><span className="pos-side-text">{planLabel(planSlug)}</span></div>)}
        <button type="button" className="pos-side-link pos-logout" onClick={logout} title="Cerrar sesión" aria-label="Cerrar sesión"><Icon name="logout" /><span className="pos-side-text">Cerrar sesión</span></button>
      </div>}
    </aside>
  </>;
}
