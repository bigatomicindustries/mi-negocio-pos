import assert from "node:assert/strict";
import test from "node:test";
import { fetchAllPages } from "../lib/pagination.ts";

test("loads all POS rows with a smaller server-side cap and stable offsets", async () => {
  const rows = Array.from({ length: 1203 }, (_, id) => ({ id, total: id + 0.25 }));
  const ranges = [];
  const result = await fetchAllPages(async (from, to) => {
    ranges.push([from, to]);
    return { data: rows.slice(from, Math.min(to + 1, from + 400)), error: null };
  });
  assert.deepEqual(result, { data: rows, error: null });
  assert.deepEqual(ranges, [[0, 499], [400, 899], [800, 1299], [1200, 1699], [1203, 1702]]);
});

test("returns an error rather than an incomplete financial or inventory report", async () => {
  const failure = { code: "XX000", message: "page failed" };
  const result = await fetchAllPages(async (from) =>
    from === 0 ? { data: [{ id: 1 }], error: null } : { data: null, error: failure }, 1);
  assert.deepEqual(result, { data: null, error: failure });
});

test("supports empty result sets and validates the page size before requesting rows", async () => {
  assert.deepEqual(await fetchAllPages(async () => ({ data: [], error: null })), { data: [], error: null });
  let called = false;
  await assert.rejects(fetchAllPages(async () => { called = true; return { data: [], error: null }; }, 0), /Tamaño/);
  assert.equal(called, false);
});
