# Dashboard, historial e inventario sin truncamiento

- Dashboard: RPC única con día del negocio (zona horaria configurada), totales de ventas y costos históricos antes de devoluciones, conteos de inventario activo y alertas por sucursal, efectivo esperado de la caja abierta. Cinco ventas y cinco alertas como máximo, orden global determinista. Las cifras netas con devoluciones siguen en Reportes. 
- Historial: 50 ventas por página con cursor compuesto (created_at,id), sin descargar el historial. Las sucursales históricas autorizadas siguen disponibles. El detalle se obtiene bajo demanda, con partidas paginadas y costos por identificador exacto.
- Inventario: se mantiene búsqueda local sobre catálogo completo paginado; RPC de filas con costo autorizado y resumen SQL de toda la sucursal. No se descargan costos de productos de otras sucursales. Productos archivados excluidos de ambas consultas.
- Permisos: auth.uid, usuario activo, negocio y sucursal explícitos; costo únicamente para admin/manager; vista global denegada a cajero. Funciones de solo lectura.
- Pruebas: ciclo operacional con 1205 ventas adicionales sintéticas y mismo timestamp, recorrido completo de historial, permisos y totales. Ejecutar únicamente en DEV/CI con rollback. Aplicar migración antes de publicar frontend.
