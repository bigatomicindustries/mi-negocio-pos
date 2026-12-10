import test from "node:test";
import assert from "node:assert/strict";
import { CATALOG_PAGE_SIZE, CATALOG_CACHE_TTL_MS, SalesCatalogCache, catalogPageKey, catalogSearchFilter, barcodeCandidates, patchCatalogPage } from "../app/ventas/sales-catalog-rules.ts";

const product = (id, stock) => ({ id, name: id, barcode: null, stock, sale_price: 10, minimum_stock: 0, sale_unit: "piece" });
const original = { products: [product("a", 10), product("b", 4)], hasMore: true };

test("stock refresh only replaces affected products and does not subtract a retry", () => {
  const updated = patchCatalogPage(original, ["a"], [product("a", 7)]);
  assert.deepEqual(updated.products, [product("a", 7), product("b", 4)]);
  assert.deepEqual(patchCatalogPage(updated, ["a"], [product("a", 7)]), updated);
  assert.equal(original.products[0].stock, 10);
  assert.equal(patchCatalogPage(original, ["a"], []).products[0].stock, 0);
  assert.equal(updated.hasMore, true);
});

test("cache isolates scope, search, and page, expires, and stays bounded", () => {
  const cache = new SalesCatalogCache();
  const scope = "business:user:branch";
  const first = catalogPageKey(scope, "", 0), second = catalogPageKey(scope, "a", 0), other = catalogPageKey("other", "", 0);
  cache.put(first, scope, original, 100);
  cache.put(second, scope, original, 100);
  cache.put(other, "other", original, 100);
  cache.patch(scope, ["a"], [product("a", 7)]);
  assert.equal(cache.get(first, 101).page.products[0].stock, 7);
  assert.equal(cache.get(second, 101).page.products[0].stock, 7);
  assert.equal(cache.get(other, 101).page.products[0].stock, 10);
  assert.equal(cache.get(first, 100 + CATALOG_CACHE_TTL_MS), undefined);
  for (let i = 0; i < 40; i++) cache.put(catalogPageKey(scope, "", i), scope, original, 200);
  assert.equal(cache.get(catalogPageKey(scope, "", 0), 201), undefined);
  assert.ok(cache.get(catalogPageKey(scope, "", 39), 201));
  assert.equal(CATALOG_PAGE_SIZE, 50);
});

test("search safely quotes PostgREST grammar and LIKE metacharacters", () => {
  const term = 'A,(B)"_%\\';
  const pattern = JSON.stringify("%" + term.replace(/[\\%_]/g, "\\$&") + "%");
  assert.equal(catalogSearchFilter(term), "name.ilike." + pattern + ",barcode.ilike." + pattern);
});

test("scanner prefers exact barcode then UPC/EAN equivalent", () => {
  assert.deepEqual(barcodeCandidates(" 123456789012 "), ["123456789012", "0123456789012"]);
  assert.deepEqual(barcodeCandidates("0123456789012"), ["0123456789012", "123456789012"]);
  assert.deepEqual(barcodeCandidates("ABC"), ["ABC"]);
  assert.deepEqual(barcodeCandidates(" "), []);
});
