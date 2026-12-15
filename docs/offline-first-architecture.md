# Arquitectura y límites de confianza

La preparación en /contingencia exige usuario administrador, sucursal, negocio y caja abierta. La sesión reserva una parte del inventario durante ocho horas de captura. El vencimiento detiene ventas locales y conserva la reserva hasta la conciliación. El modo v2 está limitado a pesos mexicanos, efectivo y artículos por pieza sin promociones activas al abrir.

## Camino de una operación

1. Web Locks serializa la bóveda del origen. IndexedDB contiene una sola instantánea cifrada con AES-GCM. La revisión se compara en la transacción de escritura. Un carrito suspendido no genera ingreso ni modifica disponibilidad.
2. El cliente cifra primero la intención de reserva con su UUID. El servidor comprueba ámbito y política, toma el bloqueo de caja y conserva la respuesta inicial. El reintento de una apertura solo devuelve el catálogo inicial si no existen eventos recibidos. Una solicitud descartada queda invalidada para evitar su ejecución tardía.
3. El cobro actualiza una copia del catálogo, ticket, secuencia y efectivo neto. Solo después de completar la escritura se informa éxito. La colección de ventas es también la cola. No se guarda otra copia financiera en localStorage.
4. El cliente autenticado manda hasta diez operaciones por bloqueo. Al volver a abrir se requiere desbloqueo. Se conserva la preferencia de reintento. La falta de respuesta conserva el UUID. El servidor bloquea la sesión y operación, exige secuencia contigua y registra venta y evento en una transacción.
5. La reserva vincula la versión comercial al UUID de sesión. El precio proviene de offline_stock. Las funciones privadas offline_post y offline_write se derivan de las rutinas auditadas al migrar. No heredan cambios posteriores automáticamente. El servidor rechaza cambios de unidad, archivo de producto, importes distintos y cantidades superiores a la asignación.
6. Para liberar, el cliente detiene las ventas y presenta todos los UUID en orden, incluidas cancelaciones. La restauración solo admite conciliación. El servidor desconoce tickets nunca enviados.

## Red y arranque

Con internet, /ventas solicita la navegación al servidor. Si la solicitud falla, el worker de /ventas entrega el HTML estático. La lista de caché se limita a cinco recursos de /offline-terminal. No hay caché para HTML de Next, RSC, RPC, tokens ni datos del negocio. Se conserva el ciclo de espera del service worker. Mantener versiones en sincronía al editar recursos.

Con LAN sin internet y con aislamiento total rige la misma asignación individual. No existe coordinador LAN. Para compartir stock se necesita un servicio local con registro durable, asignaciones exclusivas cedidas por el servidor, identificación mutua y reconciliación por secuencia. Ante pérdida del coordinador solo se puede gastar la asignación exclusiva ya delegada. No habilitar dos copias de la misma sesión.
