// Fetch all rows in bounded requests. Callers must use a unique, stable order.
export async function fetchAllPages<T, E>(
  query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: E | null }>,
  pageSize = 500,
): Promise<{ data: T[] | null; error: E | null }> {
  if (!Number.isSafeInteger(pageSize) || pageSize < 1) throw new Error("Tamaño de página inválido");
  const rows: T[] = [];
  for (let offset = 0; ;) {
    const { data, error } = await query(offset, offset + pageSize - 1);
    if (error) return { data: null, error };
    if (!data?.length) return { data: rows, error: null };
    rows.push(...data);
    // A server-side cap may be smaller than pageSize. Continue until empty.
    offset += data.length;
  }
}
