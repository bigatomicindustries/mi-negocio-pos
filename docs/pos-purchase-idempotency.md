# Compras web idempotentes

Desde la auditoría POS-005, las compras y devoluciones de proveedor utilizan el journal persistente del servidor. Consulta [correcciones de recuperación POS](pos-recovery-audit.md). Los UUID previos guardados localmente se recuperan como compatibilidad; no se generan nuevos si existe un pendiente en el servidor. Web Locks es una protección adicional, no un requisito en flujos protegidos por journal. El resultado terminal se conserva hasta reconocimiento explícito.

## Arquitectura histórica (referencia de versiones anteriores)

La versión web guarda en localStorage una única operación pendiente por negocio/usuario, con UUID, folio, sucursal y solicitud exacta (incluida caja). Se persiste antes de llamar RPC. El bloqueo Web Locks evita crear dos pendientes simultáneas entre pestañas; un navegador sin Web Locks no inicia operaciones nuevas. Ante respuesta perdida, recarga o cambio de sucursal se muestra confirmación pendiente. Reintentar no usa el formulario ni la caja actual. No hay opción de borrar una operación incierta. Un error de almacenamiento impide un nuevo envío. Si el usuario borra los datos del navegador, debe consultar el historial antes de repetir. No deduplica operaciones distintas creadas intencionadamente en dispositivos diferentes.

PostgreSQL serializa UUID por negocio con advisory lock de transacción, guarda respuesta original (incluso rechazo definitivo) en tabla privada con RLS, verifica usuario, rol, sucursal y solicitud exacta. Reintentos confirmados no vuelven a tocar inventario, costo ni caja; pueden recuperar el resultado tras cierre de caja. Rechazos conocidos revierten la subtransacción y se guardan como respuesta terminal. Errores inciertos mantienen pendiente. Firmas antiguas se conservan durante despliegue, sin idempotencia si se usan directamente. No se modifican registros históricos.

Pruebas: suite operacional con rollback, carreras concurrentes de compra/devolución en CI, persistencia local y navegador con pérdida simulada de respuesta.

## Bloqueo compartido de operaciones web

Ventas y compras/devoluciones usan `lib/pos-operation-lock.ts` con las mismas reglas: bloqueo exclusivo por la clave pendiente existente, sin esperar en cola (si otra pestaña lo tiene, se informa al usuario), y sin crear operaciones nuevas en navegadores sin Web Locks. Los reintentos sin Web Locks solo recuperan el UUID pendiente mostrado al usuario; ambos controladores vuelven a leer localStorage y rechazan un UUID distinto antes del RPC. Las ventas también verifican la lectura del pendiente tras guardarlo. Se conservan claves, payloads y RPC existentes. Esto protege operaciones simultáneas en el mismo ámbito de almacenamiento, no deduplica ventas distintas entre dispositivos, usuarios o sucursales.
