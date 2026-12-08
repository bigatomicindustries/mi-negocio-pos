# Pruebas de regresión operativa POS

## Ejecución local

Node.js 24 y dependencias del lockfile:

```sh
npm ci
npm test
```

GitHub Actions ejecuta las pruebas Node en push a main y ramas test/** y en PR a main.
Incluye las suites previas de precios, presupuesto, venta pendiente y ticket confirmado, más paginación.

## Integración SQL real (solo DEV)

La base debe tener el esquema y migraciones operativas actuales, incluyendo promociones, idempotencia web y unidades de ticket.
El script crea negocios, perfiles, sucursales y producto sintéticos con UUID aleatorios,
ejecuta las RPC como authenticated y comprueba los registros persistidos como administrador de la base.
Todo se ejecuta entre BEGIN y ROLLBACK, con límites de tiempo y aserciones activadas.
No usa datos de clientes ni credenciales externas; no se debe ejecutar en producción.

```sh
PGSSLMODE=require psql "$POS_DEV_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f sql/dev/test_operational_cycle.sql
```

Para ejecutarlo en Actions, un administrador debe configurar el secreto de repositorio
`POS_DEV_DATABASE_URL` con una conexión PostgreSQL exclusivamente de Mi Negocio DEV
y lanzar el workflow **POS regression tests** en main, con run_dev_sql activado.
El workflow rechaza conexiones a otros proyectos. No se incluyen credenciales.
El job SQL es manual y no bloquea los PR hasta contar con un entorno CI aislado y credenciales aprobadas.

## Matriz verificada en DEV

| Área | Escenario |
| --- | --- |
| Caja | Apertura, rechazo de segunda apertura, sucursal ajena, ingreso/egreso, fondos insuficientes, cierre con diferencia, operación sobre caja cerrada |
| Compras | Recepción con cargo en efectivo, stock y costo, rollback por fondos insuficientes |
| Ventas | Venta con promociones habilitadas sin promoción aplicable, cambio, ticket, movimiento de inventario, rechazo por stock o pago insuficiente, venta con tarjeta, rechazo con caja cerrada |
| Idempotencia | Reintento idéntico de venta, rechazo de reintento modificado, reintento de devolución sin duplicar reembolso |
| Devoluciones | Parcial de venta y de compra, rechazo de cantidades excesivas, rechazo de cancelar compra ya devuelta, devolución en efectivo sin caja abierta |
| Seguridad | RPC como authenticated, cajero sin permiso de compra o devolución, sucursal de otro negocio |
| Consistencia | Stock final 88, efectivo esperado 645, efectivo contado 640, diferencia -5; tarjeta no suma al efectivo |

## Defecto reproducido y trabajo pendiente

- [#37](https://github.com/bigatomicindustries/mi-negocio-pos/issues/37): cancelar una compra sin devoluciones falla por SQLSTATE 23505 (inventory_movements_reference_id_unique).
  El reproducer independiente `sql/dev/known-failures/test_purchase_cancellation.sql` **debe pasar después de arreglar el defecto**.
  Está separado del smoke test para no ocultar ni normalizar un fallo conocido.
- Pendientes: concurrencia real en sesiones simultáneas, compras y devoluciones multilínea, promociones y descuentos con combinaciones, devoluciones no efectivo, flujos UI E2E, integración móvil/offline, cobertura de código y CI SQL aislado obligatorio.
- No se deben considerar resueltos todos los riesgos del hallazgo original hasta completar esas pruebas.
