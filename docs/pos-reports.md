# Reportes POS

Acceso para administradores y gerentes, limitado a sucursales asignadas (incluye históricas en vista global). Todos los agregados se calculan en PostgreSQL, sin límite REST por filas en los totales. Ranking de productos limitado a 100 por ingresos y utilidad, y 100 por unidad de medida para cantidad neta. El selector permite periodos de hasta 366 días, zona horaria Ciudad de México, sin fechas futuras.

- Ventas netas: ventas registradas menos devoluciones registradas durante el periodo. Las devoluciones se atribuyen a su fecha y al vendedor original.
- Ticket promedio: total de ventas con descuentos / número de tickets, antes de devoluciones posteriores.
- Utilidad bruta: ventas netas menos costo histórico de partidas vendidas, más reversión del costo de partidas devueltas. Utilidad operativa estimada resta ajustes negativos a costo vigente y faltantes de arqueo. No es utilidad fiscal ni neta contable: no existen todos los gastos devengados, impuestos o comisiones conciliadas.
- Inventario: valor actual a costo vigente. Rotación estimada: costo neto / promedio de valores inicial y final reconstruidos con movimientos de existencias a costo vigente; no disponible si el promedio es cero, costo negativo o existencias reconstruidas negativas. No sustituye valoración histórica.
- Flujo de caja: venta efectivo + entradas - salidas; devoluciones en efectivo ya están en salidas, sin duplicarlas. No incluye apertura/cierre de fondos. Tarjeta/transferencia netas registradas no equivalen a liquidaciones bancarias.
- Las ventas por producto utilizan partidas persistidas; si no concilian con cabeceras históricas, la interfaz muestra diferencia.

Aplicar migración en DEV, correr suite operacional con rollback y revisar interfaz real antes de desplegar a producción. No altera ventas ni inventario.
