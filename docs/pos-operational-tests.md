# Pruebas de regresión operativa POS

## Ejecución Node
Node.js 24:
```sh
npm ci
npm test
```

## CI sin credenciales de producción o DEV

GitHub Actions **POS regression tests** ejecuta en push a main, test/** y fix/** y en PR a main:
- Node: suites de precios, presupuesto, venta pendiente, ticket confirmado y paginación.
- Integración SQL: PostgreSQL 18 desechable, snapshot histórico, shim de autenticación, definiciones de RPC operativas tomadas de DEV y migraciones de referencia. Ejecuta las dos suites reales y dos carreras de transacciones en sesiones independientes. No usa datos de clientes ni conexión a Supabase.
- Navegador: Next.js real en localhost con Playwright y API sintética interceptada. Comprueba protección de rutas operativas, confirmación/abandono de cancelación, éxito, error visible y preservación del estado. No llama servicios reales.

El snapshot local no representa todos los servicios, triggers y políticas de Supabase. Mantenerlo sincronizado cuando cambien los RPC operativos, y ejecutar también las pruebas sobre DEV.

## Integración contra DEV
Solo en una base DEV migrada, nunca en producción:
```sh
PGSSLMODE=require psql "$POS_DEV_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f sql/dev/test_operational_cycle.sql
PGSSLMODE=require psql "$POS_DEV_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f sql/dev/test_purchase_cancellation.sql
```

Las suites crean datos sintéticos aleatorios dentro de BEGIN / ROLLBACK. Verifican como administrador y ejercen RPC con el rol authenticated. El workflow opcional run_dev_sql en main requiere el secreto POS_DEV_DATABASE_URL (solo proyecto DEV). El CI normal no necesita ese secreto.

## Matriz SQL validada

| Área | Escenario |
| --- | --- |
| Caja | Apertura, segunda apertura rechazada, sucursal ajena, ingresos/egresos, fondos insuficientes, diferencia de cierre, operaciones con caja cerrada |
| Compras | Recepción, stock y costo, compra multilínea, rollback por fondos insuficientes, cancelación multilínea y reintegro exacto |
| Ventas | Venta con promociones sin regla aplicable, cambio, ticket, movimiento de inventario, rechazo por stock o pago insuficiente, tarjeta y caja cerrada |
| Idempotencia | Reintento idéntico de venta, rechazo de reintento modificado, reintento de devolución sin duplicar reembolso |
| Devoluciones | Parcial de venta y compra, compra multilínea devuelta, duplicados y exceso rechazados, compra devuelta no cancelable, devolución en efectivo sin caja abierta |
| Seguridad | Cajero sin permiso de compra o devolución, sucursal de otro negocio, RPC de compra restringido a autenticados |
| Concurrencia CI | Dos ventas de la última unidad: una confirmada. Dos cancelaciones simultáneas: un solo reintegro y una sola reversión |
| Consistencia | Ciclo original: stock 88, caja esperada 645, contada 640, diferencia -5 |

## Corrección #37
Se mantienen los índices únicos utilizados por la sincronización móvil. Las referencias de inventario de compras y devoluciones apuntan a sus partidas; las cancelaciones generan una referencia distinta y preservan el documento en la nota. El ingreso de caja por cancelación referencia el egreso original. Las filas de compra se bloquean para evitar dobles reversiones. Las compras pagadas desde una caja cerrada requieren conciliación previa: no se altera un arqueo cerrado ni se cancela sin reintegro. El reproductor histórico se conserva como referencia; el nuevo test_purchase_cancellation.sql se ejecuta obligatoriamente.

Migraciones canónicas en supabase/migrations. Aplicadas el 8 de diciembre de 2026 en DEV (20261208221330, 20261208221459) y producción (20261208221607, 20261208221609) por nombre; los identificadores de ejecución son independientes. Las definiciones y ACL de las tres RPC coincidieron tras aplicar.

## Límites
La suite no sustituye pruebas E2E con sesión real y toda la infraestructura Supabase, ni cubre todas las combinaciones de promociones, sincronización offline/móvil o devolución no efectivo. No mide cobertura de ramas y no configura políticas administrativas de protección de main. No ejecutar pruebas con datos reales.
