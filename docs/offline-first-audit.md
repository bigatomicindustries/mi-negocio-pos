# Auditoría inicial · 15 dic 2026

Base 6579aa64. Líneas anteriores al cambio. Prioridad P0 = riesgo de pérdida o publicación insegura, P1 = bloqueo comercial, P2 = limitación operativa, P3 = mejora. SQL corresponde a supabase/migrations/20261215180000_offline_pos.sql.

|Nivel|Archivo y líneas|Problema y riesgo|Corrección y dependencia|Aceptación|Estado inicial|
|---|---|---|---|---|---|
|P0 OFF-005|app/contingencia/page.jsx 66–89, SQL 61–91|UUID en memoria y liberación a ciegas ante fallo de apertura. Reserva huérfana o liberada|Persistir intención antes de RPC, repetir apertura y cierre por UUID, verificar resultado|Perder ambas respuestas y reabrir sin duplicar|Abierto|
|P0 OFF-006|app/contingencia/page.jsx 109–125, SQL 88–91|Copia parcial puede liberar reservas|Manifiesto ordenado de eventos, copia solo para conciliar, intervención en emergencias|Omitir un UUID impide cierre|Abierto|
|P0 OFF-002|SQL 94–126, public/offline-terminal/core.mjs 158–180|Reintento usa el UUID correcto, falta bloquear colisión con ruta web y correlacionar acuse|Compartir bloqueo de operación, comprobar identidad e importe en versión nueva|Resultado perdido, reintento, un solo movimiento|Parcial|
|P0 DEV|app/contingencia/page.jsx 6–7, Vercel Preview|URL predeterminada compartida con producción|Variables específicas para la rama verificadas contra DEV|Verificar también build y servicios privilegiados|Parcial|
|P1 OFF-001|public/offline-terminal/core.mjs 21–38, 95–145|Bóveda AES-GCM con CAS atómico, sin secuencia ni verificación de persistencia|Añadir secuencia, desglose y movimiento en el mismo registro, verificar storage|Abortar escritura y reabrir|Parcial|
|P1 OFF-003|SQL 110–124|Precio actual invalida efectivo recibido|Cotizar desde precio reservado, mantener controles SQL|Cambiar precio después de abrir, validar detalle y caja|Abierto|
|P1 OFF-004|SQL 8–41|Guardas para inventario y caja, una autorización por sucursal|Probar bloqueo y colisiones con móvil, compras y transferencias antes de multicaja|Ensayo concurrente sin sobreventa|Parcial|
|P1 POS|app/ventas/useSalesController.ts 25–97, useSalesCatalog.ts 1–28, useSaleQuote.ts 42, sales-checkout-service.ts 4, sales-recovery-service.ts 17–45|Catálogo en memoria y cobro remoto. Riesgo de recaptura|Compartir terminal sin reenviar pagos inciertos. Conservar recuperación web|Arranque frío, mismo carrito y cajero|Abierto|
|P1 permisos y caja|app/components/AuthGuard.tsx 24–49, context/AuthContext.tsx 88–214, app/caja/page.tsx 100–107|Sesión y caja remotas|Permisos firmados por dispositivo y caja delegada|Revocar, probar caducidad y arqueo|Abierto|
|P2 caché|public/offline-terminal/sw.js 1–4, terminal.mjs 10–15|Activación forzada mezcla versiones|Esperar cierre de clientes y verificar caché|Actualizar con pendientes|Abierto|
|P2 CI|.github/workflows/pos-regression.yml 93–94, tests/offline-integration-dev.sql 1–6|Migración ausente, prueba elige primera caja|Crear negocio sintético y ejecutar en PostgreSQL desechable|CI verde|Abierto|
|P3 tickets|public/offline-terminal/terminal.mjs 24–28|Faltan terminal y operador|Ampliar reimpresión local|Distinguir folio y UUID|Abierto|

No migrar lib/pendingWebSale.ts, lib/pos-durable-operation.ts ni lib/pos-operation-lock.ts a otra cola sin conciliar primero sus operaciones. El protocolo prepare/confirm/ack de web y los cobros externos permanecen independientes.

## Reevaluación de la rama

|Hallazgo|Evidencia actual|Pendiente para cerrar|
|---|---|---|
|OFF-001|IndexedDB con durabilidad estricta, número de operación, movimiento de efectivo, producto y precio en el mismo registro cifrado. Chromium abortó una escritura sin cambios parciales.|Impuestos desglosados, disco lleno real, cortes eléctricos.|
|OFF-002|Servidor serializa UUID web y sesión, compara solicitud y devuelve acuse con identidad, secuencia y total. 1,000 ventas repetidas sin duplicar en SQL.|Carreras entre móvil, web, operaciones nuevas y desconexiones reales.|
|OFF-003|El servidor usa el precio de la reserva de piezas sin descuento en v2. DEV aceptó 15 tras subir a 18 y rechazó 10 enviado por el cliente.|Promociones, impuestos y peso. Verificar deriva de las funciones privadas antes de actualizar.|
|OFF-004|Pruebas de guardas de cierre, stock y límite. Permanece el índice de una reserva por sucursal.|Multicaja simultánea y pruebas de cada ruta de inventario.|
|OFF-005|Intención cifrada antes del RPC, reintento de apertura y cierre, descarte confirmado sin reserva y bloqueo de apertura tardía.|Renovación y transición entre versiones antiguas.|
|OFF-006|Se verifica prefijo de UUID, secuencia y manifiesto final. Una copia restaurada no vende ni finaliza normalmente.|Copia perdida sin evidencia remota, clonación del perfil y procedimiento de revisión de excepciones.|
|DEV y CI|URL y clave pública específicas de rama. Terminal y caché verificadas en preview. SQL y Chromium incluidos en CI.|Operación completa con identidad de prueba, validar funciones privilegiadas y pago externo en sandbox.|
|POS, caché y tickets|Arranque frío en /ventas con shell público, carrito local independiente, escáner, suspensión, identificación y estado en ticket.|No transfiere carrito web. Prueba física de impresora y actualización con transacciones en curso.|
|Permisos y caja|Guardas originales y frase local. La caja se abre y cierra en línea.|Autorización por dispositivo y rol, revocación al reconectar y ciclo de caja delegado.|


## Prepublicación del piloto

Se identificó una sola sucursal activa para el comercio autorizado. Al revisar producción había dos cajas abiertas en total, una de ellas en el comercio piloto, sin reservas offline ni ventas web pendientes de acuse. Repetir esta comprobación en la ventana de mantenimiento. El panel de Supabase no mostró respaldos programados. La verificación de restauración sigue abierta y bloquea la publicación.

El control de piloto se probó en DEV con rechazo previo al alta y comprobación de que no quedaron reservas. Después del alta se permitió abrir. Tras vencer la elegibilidad se pudo conciliar y finalizar. La actualización del escritor anterior se prueba ahora directamente en CI con la migración versionada. Se eliminó el requisito de modificar la base de pruebas mediante un archivo dedicado.
