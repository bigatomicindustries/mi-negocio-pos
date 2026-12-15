"use client";
import { Button, EmptyState, Notice, Skeleton } from "../components/ui";
import { useEffect, useId, useRef, type ReactNode } from "react";
import BarcodeCamera from "./BarcodeCamera";
import {quantityError,canIncrement,weightHint} from "./sales-cart-rules";
import type { SalesController } from "./useSalesController";

type Props = Pick<SalesController, "sucursalActiva" | "cameraOpen" | "setCameraOpen" | "scanStatus" | "setScanStatus" | "cart" | "loading" | "error" | "catalogWarning" | "catalogPage" | "catalogHasMore" | "previousCatalogPage" | "nextCatalogPage" | "retryCatalog" | "search" | "setSearch" | "productosFiltrados" | "procesarEscaneo" | "agregarProducto" | "formatoDinero"> & { afterSearch?: ReactNode };

export default function ProductCatalog({ sucursalActiva, cameraOpen, setCameraOpen, scanStatus, setScanStatus, cart, loading, error, catalogWarning, catalogPage, catalogHasMore, previousCatalogPage, nextCatalogPage, retryCatalog, search, setSearch, productosFiltrados, procesarEscaneo, agregarProducto, formatoDinero, afterSearch }: Props) {
  const searchRef = useRef<HTMLInputElement>(null);
  const hint = useId();
  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if (event.key !== "F2" || event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
      if (document.querySelector('dialog[open], [aria-modal="true"]:not(.pos-quick-sale)')) return;
      event.preventDefault();
      searchRef.current?.focus();
      searchRef.current?.select();
    }
    document.addEventListener("keydown", focusSearch);
    return () => document.removeEventListener("keydown", focusSearch);
  }, []);

  return (
          <section className="min-w-0" aria-label="Catálogo">

            {/* BUSCADOR */}

            <div className="flex items-center rounded-xl border border-(--ui-stroke) bg-(--ui-surface) focus-within:border-(--ui-success)">
              <input
                ref={searchRef} aria-keyshortcuts="F2" aria-describedby={hint}
                type="text"
                aria-label="Buscar por nombre o código de barras"
                placeholder="Buscar por nombre o código de barras…"
                maxLength={160}
                value={search}
                onChange={(e) => { setSearch(e.target.value); setScanStatus(""); }}
                className="min-w-0 flex-1 rounded-xl bg-transparent placeholder:text-(--ui-muted) px-4 py-3 outline-none"
              />
              <span id={hint} className="mr-3 hidden rounded-md border border-(--ui-border) px-2 py-1 text-xs text-(--ui-muted) lg:block"><span className="sr-only">Buscar con </span>F2</span>
              <button
                type="button"
                aria-label="Escanear código de barras"
                title="Escanear código de barras"
                disabled={loading || !!error || !sucursalActiva}
                className="mr-1 inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-emerald-700 hover:bg-emerald-50 focus-visible:outline-2 disabled:opacity-50 lg:hidden [@media(pointer:coarse)]:inline-flex"
                onClick={() => { setScanStatus(""); setCameraOpen(true); }}
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" className="size-6">
                  <path d="M3 7h4l2-3h6l2 3h4a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z" />
                  <circle cx="12" cy="13" r="4" />
                </svg>
              </button>
            </div>
            {scanStatus && <p role="status" className="mt-2 text-sm text-slate-700">{scanStatus}</p>}
            {cameraOpen && <BarcodeCamera onClose={() => setCameraOpen(false)} onCode={procesarEscaneo} />}
            {afterSearch}

            {/* ERROR */}

            {error && <div className="mt-3"><Notice tone="error">{error}
              <button type="button" onClick={retryCatalog} className="ml-2 font-semibold underline">Reintentar</button>
            </Notice></div>}
            {catalogWarning && <div className="mt-3"><Notice tone="warning">{catalogWarning}</Notice></div>}
            {loading && <div className="mt-4"><Skeleton label="Cargando productos" layout="cards" count={6}/></div>}

            {!loading && !error && (
              <>
                <div className="mb-3 mt-4 flex flex-wrap gap-2 items-center justify-between">
                  <h2 className="text-lg font-bold">
                    Productos
                  </h2>

                  <span className="text-sm text-(--ui-muted)">
                    {productosFiltrados.length} productos en esta página
                  </span>
                </div>

                {productosFiltrados.length === 0 ? (
                  <EmptyState title="No se encontraron productos.">
                    {search && <Button tone="secondary" onClick={() => { setSearch(""); setScanStatus(""); searchRef.current?.focus(); }}>Limpiar búsqueda</Button>}
                  </EmptyState>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2">

                    {productosFiltrados.map((product) => {
                      const cartItem = cart.find(
                        (item) => item.id === product.id
                      );

                      const cantidadEnCarrito =
                        cartItem?.quantity ?? 0;

                      const cantidadInvalida=cartItem?.quantityDraft!==undefined && !!quantityError(cartItem);
                      const sinStockDisponible =
                        cartItem ? !canIncrement({...cartItem,stock:product.stock}) : product.stock<=0;

                      return (
                        <div
                          key={product.id}
                          className="flex min-w-0 flex-col justify-between rounded-xl border border-(--ui-border) bg-(--ui-surface) p-4 focus-within:border-(--ui-action)"
                        >
                          <div className="flex items-start justify-between gap-4">

                            <div>
                              <h3 className="wrap-anywhere font-bold">
                                {product.name}
                              </h3>

<p className="mt-1 text-sm text-(--ui-muted)">
  Stock:{" "}
  {product.sale_unit === "kg"
    ? `${product.stock.toFixed(3)} kg`
    : `${product.stock} ${product.stock === 1 ? "pieza" : "piezas"}`}
</p>
                            </div>

<div className="text-right">
  <p className="font-bold">
    {formatoDinero(Number(product.sale_price))}
  </p>

  <p className="text-xs text-(--ui-muted)">
    {product.sale_unit === "kg" ? "por kg" : "por pieza"}
  </p>
</div>
                          </div>

                          {cartItem&&weightHint({...cartItem,stock:product.stock})&&<p className="mt-2 text-xs text-amber-800">{weightHint({...cartItem,stock:product.stock})}</p>}
                          <Button tone="secondary" aria-description={product.name}
                            onClick={() =>
                              agregarProducto(product)
                            }
                            disabled={
                              product.stock <= 0 ||
                              sinStockDisponible || cantidadInvalida
                            }
                            className="mt-4 w-full"
                          >
                            {product.stock <= 0
                              ? "Sin existencias"
                              : cantidadInvalida ? "Corrige cantidad en carrito"
                              : sinStockDisponible
                              ? (cantidadEnCarrito<product.stock?"Ajusta el peso en el carrito":"Stock máximo")
                              : cantidadEnCarrito > 0
                              ? `Agregar otro (${cantidadEnCarrito})`
                              : "Agregar"}
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                )}
                {(catalogPage > 0 || catalogHasMore) && <nav aria-label="Paginación del catálogo" className="mt-5 flex items-center justify-between gap-2">
                  <button type="button" disabled={catalogPage === 0} onClick={previousCatalogPage} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium disabled:opacity-40">Anterior</button>
                  <span className="text-sm text-(--ui-muted)">Página {catalogPage + 1}</span>
                  <button type="button" disabled={!catalogHasMore} onClick={nextCatalogPage} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium disabled:opacity-40">Siguiente</button>
                </nav>}
              </>
            )}
          </section>
  );
}
