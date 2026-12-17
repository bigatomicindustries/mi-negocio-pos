# Protocolo de caja offline v3 — incremento SQL experimental

Compatible con las ventas v2. **Deshabilitado por defecto** mediante offline_policy.allow_cash_v3. No activar hasta validar el cliente y el despliegue DEV. No se sustituyen las RPC de ventas, móvil o caja existentes.

## Contrato de la nueva RPC

public.offline_cash_v3(p_branch, p_lease, p_device, p_action, p_data).

- enroll: sesión v2 previamente autorizada, caja central abierta, administrador original, piloto activo, sin eventos de venta recibidos. p_data = {}. Devuelve ámbito, vencimiento, fondo y saldo central inicial. La respuesta es idempotente. El UUID del dispositivo identifica la delegación, no prueba criptográficamente posesión del equipo.
- audit: p_data = {}. Devuelve manifiestos de ventas y movimientos, saldo esperado central y estado de caja.
- movement: id, sequence, createdAt, salesManifest, movementType (income/expense), amountCents (entero), concept. La secuencia del diario de caja es independiente de las ventas v2. salesManifest debe coincidir exactamente con las ventas/cancelaciones recibidas hasta ese momento. Enviar en orden de captura. El servidor reutiliza register_web_cash_movement; no se confía en el saldo local.
- close: id, sequence, createdAt, salesManifest, cashManifest (UUID de movimientos en orden), countedCents, expectedCents (último saldo central revisado), confirmSharedDrawer=true. Los dos manifiestos son obligatorios. Se revisan cobros web, Point y enlaces no resueltos conocidos. Se registra el evento, libera la reserva y cierra la caja central en la misma transacción; cualquier error revierte todo. Reintentos con UUID y payload exactos devuelven el acuse persistido.

La desactivación de nuevas altas no impide reintentar una delegación existente con el mismo operador activo. El cierre v2 ordinario no puede eludir el diario v3. La liberación de emergencia sigue siendo una incidencia excepcional. No habilitar v3 sobre una terminal v2 que haya comenzado a capturar ventas locales.

## Límites y siguientes dependencias

Esta migración NO crea una caja central desde una terminal totalmente desconectada. Requiere caja y reserva preparadas en línea. No delega un saldo exclusivo: otros operadores web/móvil pueden modificar el mismo cajón. Los retiros se validan contra el saldo del servidor y pueden requerir revisión si cambió. No se promete conciliación automática de retiros físicamente ejecutados sin fondos confirmados. El cierre requiere revisión del saldo al reconectar, no se ejecuta sin confirmación. Los manifiestos no detectan información nunca transmitida o respaldada. No resuelve autenticación firmada, revocación del operador, suscripción vencida, pérdida de equipo ni permisos por rol. Tampoco se ha integrado la interfaz: mantener la bandera apagada.

## Validación

El workflow aplica la migración en PostgreSQL desechable y ejecuta tests/offline-cash-v3.sql con fixtures sintéticos y ROLLBACK. Incluye bandera apagada, identidad de dispositivo, aislamiento entre negocios, prevención de cierre v2, venta v2, ingreso y retiro, UUID y payload, secuencia, manifiestos incompletos, arqueo obsoleto, cierre atómico y reintento. Antes de activar: comprobar carreras móvil/web, pagos, reversión al fallar el escritor de caja, pruebas E2E con usuario QA, recuperación de respuestas y restauración. No aplicar en producción sin aprobación.
