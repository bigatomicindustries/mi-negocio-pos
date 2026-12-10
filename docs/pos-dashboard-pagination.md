# Dashboard, historial e inventario sin truncamiento

- Dashboard: RPC única con día del negocio (zona horaria configurada), totales brutos y netos de ventas y costos históricos, incluyendo devoluciones, conteos de inventario activo y alertas por sucursal, efectivo esperado de la caja abierta. Cinco ventas y cinco alertas como máximo, orden global determinista. Las cifras netas están también en Reportes. 
- Historial: 50 ventas por página con cursor compuesto (created_at,id), sin descargar el historial. Las sucursales históricas autorizadas siguen disponibles. El detalle se obtiene bajo demanda, con partidas paginadas y costos por identificador exacto.
- Inventario: se mantiene búsqueda local sobre catálogo completo paginado; RPC de filas con costo autorizado y resumen SQL de toda la sucursal. No se descargan costos de productos de otras sucursales. Productos archivados excluidos de ambas consultas.
- Permisos: auth.uid, usuario activo, negocio y sucursal explícitos; costo únicamente para admin/manager; vista global denegada a cajero. Funciones de solo lectura.
- Pruebas: ciclo operacional con 1205 ventas adicionales sintéticas y mismo timestamp, recorrido completo de historial, permisos, totales y más de 1000 movimientos de caja. Índices de ventas por sucursal/fecha/id y sesión de caja para evitar escaneo de todo el histórico. Ejecutar únicamente en DEV/CI con rollback. Aplicar migración antes de publicar frontend.

## Desglose financiero diario

Ventas brutas = suma de subtotales; descuentos = suma de descuentos; ventas después de descuentos = suma de totales persistidos. Ventas netas = totales menos devoluciones de clientes registradas hoy, incluso si la venta fue anterior. Costo neto = costo histórico de las partidas vendidas menos costo histórico de las partidas devueltas; utilidad bruta = ventas netas menos costo neto. Si hay discrepancia de cabeceras, se informa y prevalece el total persistido. El ticket promedio conserva el importe por ticket después de descuentos y antes de devoluciones. Los costos y utilidad no se envían a cajeros. El efectivo esperado no cambia: las devoluciones en efectivo ya están en los movimientos de caja. La vista global incluye únicamente sucursales activas autorizadas. Se usa la zona horaria del negocio, mientras Reportes conserva su configuración actual de Ciudad de México y alcance histórico. No es utilidad neta fiscal/contable.

La vista inicial muestra cuatro indicadores compactos para administradores/gerentes (tres para cajeros), sin descripciones repetidas. El desglose financiero permanece plegado por defecto, con todos los importes y notas accesibles al expandirlo. Se conserva el aviso de conciliación visible y los permisos de costos. No requiere migraciones adicionales.

## Últimas ventas entre sucursales

La RPC `get_pos_dashboard` ya ordena el conjunto completo de ventas autorizadas del día por `created_at DESC, id DESC` **antes** de `LIMIT 5`, y conserva el mismo orden al construir el JSON. No se combinan listas por sucursal en el navegador. La interfaz presenta directamente esos cinco registros y muestra la sucursal de origen en vista global. Se añadió una regresión con ventas intercaladas, empate de timestamp, más de cinco ventas en una sucursal, sucursal inactiva, límites del día y otro negocio; prueba browser verifica orden y cambio de filtro. No requiere una nueva migración.
