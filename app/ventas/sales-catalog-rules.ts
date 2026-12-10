import type { Product } from "./types";

export const CATALOG_PAGE_SIZE = 50;
export const CATALOG_CACHE_TTL_MS = 30_000;
const MAX_CACHED_PAGES = 32;

export type CatalogPage = { products: Product[]; hasMore: boolean };
type CacheEntry = { scope: string; page: CatalogPage; savedAt: number };

export function catalogPageKey(scope: string, term: string, page: number) {
  return JSON.stringify([scope, term, page]);
}

// Quote the entire value for PostgREST's OR grammar and escape LIKE metacharacters.
// PostgREST treats '*' as an alias for '%'; keep it as a search wildcard.
export function catalogSearchFilter(term: string) {
  const literal = term.replace(/[\\%_]/g, "\\$&");
  const pattern = JSON.stringify("%" + literal + "%");
  return "name.ilike." + pattern + ",barcode.ilike." + pattern;
}

export function barcodeCandidates(raw: string): string[] {
  const code = raw.trim();
  if (!code) return [];
  const alternate = /^0[0-9]{12}$/.test(code) ? code.slice(1) : /^[0-9]{12}$/.test(code) ? "0" + code : null;
  return alternate ? [code, alternate] : [code];
}

// Only affected rows are replaced. Missing/inaccessible rows cannot be sold
// from a stale page; a later page refresh removes them.
export function patchCatalogPage(page: CatalogPage, ids: readonly string[], fresh: readonly Product[]): CatalogPage {
  const affected = new Set(ids);
  const byId = new Map(fresh.map(p => [p.id, p]));
  return {
    ...page,
    products: page.products.map(p => affected.has(p.id) ? byId.get(p.id) ?? { ...p, stock: 0 } : p),
  };
}

// Bounded in-memory cache. Keys contain business, user, branch, search and page.
// No catalog data is persisted in localStorage.
export class SalesCatalogCache {
  private entries = new Map<string, CacheEntry>();

  get(key: string, now = Date.now()): CacheEntry | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (now - entry.savedAt >= CATALOG_CACHE_TTL_MS) {
      this.entries.delete(key);
      return undefined;
    }
    return entry;
  }

  put(key: string, scope: string, page: CatalogPage, now = Date.now()) {
    this.entries.delete(key);
    this.entries.set(key, { scope, page, savedAt: now });
    while (this.entries.size > MAX_CACHED_PAGES) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  delete(key: string) { this.entries.delete(key); }

  patch(scope: string, ids: readonly string[], fresh: readonly Product[]) {
    for (const [key, entry] of this.entries) {
      if (entry.scope === scope) {
        this.entries.set(key, { ...entry, page: patchCatalogPage(entry.page, ids, fresh) });
      }
    }
  }
}
