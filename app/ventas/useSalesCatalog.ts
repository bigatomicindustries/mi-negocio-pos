"use client";

import { useEffect, useRef, useState } from "react";
import { loadCatalogPage, loadAffectedProducts } from "./sales-inventory-service";
import { catalogPageKey, patchCatalogPage, SalesCatalogCache, CATALOG_CACHE_TTL_MS, type CatalogPage } from "./sales-catalog-rules";

const cache = new SalesCatalogCache();
type View = { key: string; scope: string; page: CatalogPage | null; error: string };

export function useSalesCatalog(scope: string | null, branchId: string | undefined) {
  const [search, setSearchValue] = useState("");
  const [pageIndex, setPageIndex] = useState(0);
  const [view, setView] = useState<View | null>(null);
  const [warning, setWarning] = useState("");
  const [revision, setRevision] = useState(0);
  const request = useRef<{ controller: AbortController; initial: boolean } | null>(null);
  const refreshing = useRef(false);
  const needsLoad = useRef(false);
  const mounted = useRef(false);
  const term = search.trim();
  const key = scope ? catalogPageKey(scope, term, pageIndex) : null;
  const current = view?.key === key ? view : null;

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (!scope || !branchId || !key) return;
    const cached = cache.get(key);
    let lastLoad = cached?.savedAt ?? 0;
    let hasPage = !!cached;
    let active = true;
    async function load(force = false) {
      if (!active || document.hidden) return;
      if (refreshing.current) { needsLoad.current = true; return; }
      if (request.current && !request.current.controller.signal.aborted) return;
      if (!force && Date.now() - lastLoad < CATALOG_CACHE_TTL_MS) return;
      const controller = new AbortController();
      request.current = { controller, initial: !hasPage };
      try {
        const page = await loadCatalogPage(branchId!, term, pageIndex, controller.signal);
        if (!active || controller.signal.aborted) return;
        lastLoad = Date.now();
        hasPage = true;
        cache.put(key!, scope!, page, lastLoad);
        setView({ key: key!, scope: scope!, page, error: "" });
        setWarning("");
      } catch {
        if (!active || controller.signal.aborted) return;
        cache.delete(key!);
        hasPage = false;
        setView({ key: key!, scope: scope!, page: null, error: "No se pudo cargar el catálogo de la sucursal." });
      } finally {
        if (request.current?.controller === controller) request.current = null;
      }
    }
    const timer = window.setTimeout(() => {
      if (!active) return;
      if (cached) setView({ key, scope, page: cached.page, error: "" });
      void load(!cached || revision > 0);
    }, term ? 200 : 0);
    const onFocus = () => { void load(); };
    const interval = window.setInterval(onFocus, CATALOG_CACHE_TTL_MS);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      active = false;
      window.clearTimeout(timer);
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
      request.current?.controller.abort();
      request.current = null;
    };
  }, [scope, branchId, key, term, pageIndex, revision]);

  function setSearch(value: string) {
    setSearchValue(value);
    setPageIndex(0);
  }

  async function refreshAffected(ids: readonly string[]) {
    if (!scope || !branchId || !ids.length) return;
    // An older page response must not overwrite freshly confirmed stock.
    const initialInterrupted = request.current?.initial;
    request.current?.controller.abort();
    request.current = null;
    refreshing.current = true;
    let failed = false;
    try {
      const fresh = await loadAffectedProducts(branchId, ids);
      cache.patch(scope, ids, fresh);
      if (mounted.current) {
        setView(prev => prev?.scope === scope && prev.page ? { ...prev, page: patchCatalogPage(prev.page, ids, fresh) } : prev);
      }
    } catch {
      failed = true;
      cache.patch(scope, ids, []);
      if (mounted.current) {
        setView(prev => prev?.scope === scope && prev.page ? { ...prev, page: patchCatalogPage(prev.page, ids, []) } : prev);
        setWarning("La venta se registró. No se pudieron actualizar algunas existencias; se volverá a consultar la página.");
      }
    } finally {
      refreshing.current = false;
      // Normally no catalog page is fetched after a sale, only the affected IDs.
      // Recover the current page if its initial request was interrupted or the
      // selective refresh failed. This is still bounded to one page.
      if (mounted.current && (failed || initialInterrupted || !current?.page || needsLoad.current)) {
        setRevision(n => n + 1);
      }
      needsLoad.current = false;
    }
  }

  return {
    search, setSearch,
    productosFiltrados: current?.page?.products ?? [],
    loading: !!scope && !current,
    error: current?.error ?? "",
    catalogWarning: warning,
    catalogPage: pageIndex,
    catalogHasMore: current?.page?.hasMore ?? false,
    previousCatalogPage: () => setPageIndex(p => Math.max(0, p - 1)),
    nextCatalogPage: () => { if (current?.page?.hasMore) setPageIndex(p => p + 1); },
    retryCatalog: () => { if (key) cache.delete(key); setView(null); setRevision(n => n + 1); },
    refreshAffected,
  };
}
