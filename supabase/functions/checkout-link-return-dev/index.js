Deno.serve((request) => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  const message = "Mi Negocio · Pago de prueba\n\nPuedes cerrar esta página. Consulta el estado de tu pago con la tienda.";
  return new Response(request.method === "HEAD" ? null : message, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
