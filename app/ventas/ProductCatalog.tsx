"use client";
import BarcodeCamera from "./BarcodeCamera";
import {quantityError} from "./sales-cart-rules";
import type { SalesController } from "./useSalesController";

type Props = Pick<SalesController, "sucursalActiva" | "cameraOpen" | "setCameraOpen" | "scanStatus" | "setScanStatus" | "cart" | "loading" | "error" | "catalogWarning" | "catalogPage" | "catalogHasMore" | "previousCatalogPage" | "nextCatalogPage" | "retryCatalog" | "search" | "setSearch" | "productosFiltrados" | "procesarEscaneo" | "agregarProducto" | "formatoDinero">;

export default function ProductCatalog({ sucursalActiva, cameraOpen, setCameraOpen, scanStatus, setScanStatus, cart, loading, error, catalogWarning, catalogPage, catalogHasMore, previousCatalogPage, nextCatalogPage, retryCatalog, search, setSearch, productosFiltrados, procesarEscaneo, agregarProducto, formatoDinero }: Props) {
  return (
          <section>

            {/* BUSCADOR */}

            <div className="flex items-center rounded-xl border border-slate-200 bg-white focus-within:border-green-500">
              <input
                type="text"
                aria-label="Buscar por nombre o código de barras"
                placeholder="Buscar por nombre o código de barras…"
                maxLength={160}
                value={search}
                onChange={(e) => { setSearch(e.target.value); setScanStatus(""); }}
                className="min-w-0 flex-1 rounded-xl bg-transparent px-4 py-3 outline-none"
              />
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

            {/* ERROR */}

            {error && (
              <div className="mt-6 rounded-xl bg-red-50 p-4 text-red-700">
                {error}
                <button type="button" onClick={retryCatalog} className="ml-2 underline font-medium">Reintentar</button>
              </div>
            )}

            {catalogWarning && <p role="status" className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{catalogWarning}</p>}

            {/* CARGANDO */}

            {loading && (
              <p className="mt-8 text-slate-500">
                Cargando productos...
              </p>
            )}

            {!loading && !error && (
              <>
                <div className="mb-4 mt-8 flex items-center justify-between">
                  <h2 className="text-lg font-bold">
                    Productos
                  </h2>

                  <span className="text-sm text-slate-500">
                    {productosFiltrados.length} productos en esta página
                  </span>
                </div>

                {productosFiltrados.length === 0 ? (
                  <div className="rounded-2xl bg-white p-8 shadow-sm">
                    <p className="text-slate-500">
                      No se encontraron productos.
                    </p>
                  </div>
                ) : (
                  <div className="grid gap-4 sm:grid-cols-2">

                    {productosFiltrados.map((product) => {
                      const cartItem = cart.find(
                        (item) => item.id === product.id
                      );

                      const cantidadEnCarrito =
                        cartItem?.quantity ?? 0;

                      const cantidadInvalida=cartItem?.quantityDraft!==undefined && !!quantityError(cartItem);
                      const sinStockDisponible =
                        cantidadEnCarrito >= product.stock;

                      return (
                        <div
                          key={product.id}
                          className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm"
                        >
                          <div className="flex items-start justify-between gap-4">

                            <div>
                              <h3 className="font-bold">
                                {product.name}
                              </h3>

<p className="mt-1 text-sm text-slate-500">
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

  <p className="text-xs text-slate-400">
    {product.sale_unit === "kg" ? "por kg" : "por pieza"}
  </p>
</div>
                          </div>

                          <button
                            onClick={() =>
                              agregarProducto(product)
                            }
                            disabled={
                              product.stock <= 0 ||
                              sinStockDisponible || cantidadInvalida
                            }
                            className="mt-5 w-full rounded-xl bg-slate-900 px-4 py-3 font-medium text-white transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                          >
                            {product.stock <= 0
                              ? "Sin existencias"
                              : cantidadInvalida ? "Corrige cantidad en carrito"
                              : sinStockDisponible
                              ? "Stock máximo"
                              : cantidadEnCarrito > 0
                              ? `Agregar otro (${cantidadEnCarrito})`
                              : "Agregar"}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
                {(catalogPage > 0 || catalogHasMore) && <nav aria-label="Paginación del catálogo" className="mt-5 flex items-center justify-between gap-2">
                  <button type="button" disabled={catalogPage === 0} onClick={previousCatalogPage} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium disabled:opacity-40">Anterior</button>
                  <span className="text-sm text-slate-500">Página {catalogPage + 1}</span>
                  <button type="button" disabled={!catalogHasMore} onClick={nextCatalogPage} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium disabled:opacity-40">Siguiente</button>
                </nav>}
              </>
            )}
          </section>
  );
}
