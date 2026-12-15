# POS Offline — piloto aislado
Abrir /offline-lab/index.html en el despliegue preview de esta rama. No usar con clientes reales. No modifica Supabase, permisos, caja, recuperación de cobros ni la aplicación principal. El service worker se limita a /offline-lab/. Los datos son ficticios y se guardan en una base IndexedDB separada. Las ventas y decrementos de stock se escriben en una única transacción, y cada venta tiene UUID. No existe sincronización real: los registros se exportan como JSON para inspección.

## Prueba manual
1. Abrir el laboratorio en Chrome/Edge con conexión y esperar a que indique listo.
2. En DevTools > Network seleccionar Offline y recargar.
3. Registrar dos ventas de efectivo; comprobar cambio, cola y descuento de existencias.
4. Cerrar y abrir la página sin conexión, confirmar persistencia. Exportar respaldo y probar ticket.
5. Reconectar; los registros deben mantenerse pendientes, sin subir datos reales.

## Integración pendiente
- Autorización offline explícita con vencimiento, alcance negocio/sucursal/cajero, revocación y protección de equipo.
- Snapshot de catálogo, existencias, precios y reglas de promociones versionadas y caja previamente abierta.
- Cola IndexedDB atómica y reconciliación idempotente con UUID, adaptada al flujo existente prepareRecoverableSale/confirmRecoverableSale/acknowledgeRecoverableSale. No tratar un cobro incierto como rechazado ni repetirlo.
- RPC transaccional con autorización/RLS, conservación de fecha local, conciliación de stock y caja, políticas de conflicto y rechazo explícito, sin duplicados tras reintentos.
- Pruebas de red intermitente, reinicio, concurrencia, cambio de usuario, pérdida de sesión, inventario insuficiente, cierre de caja, precios cambiados y recuperación.
- Primero piloto de una terminal en ambiente de pruebas; luego despliegue gradual. No habilitar tarjeta, transferencias, devolución o facturación offline hasta diseñar su conciliación.
