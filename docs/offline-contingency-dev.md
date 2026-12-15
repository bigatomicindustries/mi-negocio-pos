# Contingencia offline — piloto integrado DEV

## Alcance y puesta en marcha
- Rama basada en main actualizado: feature/offline-contingency.
- URL /contingencia (requiere iniciar sesión como administrador de Mi Negocio DEV; no usar clientes, dinero o datos comerciales reales).
- Configuración de preview con URL y anon key del proyecto Mi Negocio DEV, sin cambios en producción. La ruta se desactiva si NEXT_PUBLIC_SUPABASE_URL no es la de DEV.
- Con una caja DEV abierta y sin promociones activas/programadas, preparar la terminal y definir una frase de acceso local de al menos 12 caracteres. El catálogo se limita a productos por pieza con precio positivo y stock entero. La autorización local dura ocho horas; una terminal dedicada, un usuario y una sucursal.
- Abrir /offline-terminal/index.html, desbloquear y esperar la confirmación de caché. Desconectar Internet y recargar. Registrar efectivo ficticio y revisar tickets y cola. La base IndexedDB guarda catálogo y transacciones en un único registro cifrado AES-GCM con derivación PBKDF2 y revisión optimista. Web Locks serializa la escritura entre pestañas.
- Reconectar, abrir /contingencia, desbloquear y conciliar. La opción de reintento en evento online funciona solo mientras la pantalla está abierta y desbloqueada. No se ejecuta un agente en segundo plano ni se suben credenciales a la base offline.
- Los UUID de las operaciones permanecen estables. Se utilizan las RPC prepare/confirm/acknowledge ya existentes, con comprobación de usuario, sucursal, caja abierta y cotización exacta. Si cambia el precio, no se manda una nueva venta; el rechazo queda en review y no se reconoce sin resolución. Si se pierde la respuesta, el usuario debe reintentar el mismo UUID.
- El respaldo cifrado es exportable; la importación y recuperación administrativa todavía no están implementadas. La actualización de catálogo solo se permite sin operaciones pendientes. La aplicación no guarda claves de Supabase ni contraseñas de usuario dentro del almacén offline.

## Pruebas
npm test incluye tests/offline-contingency.test.mjs; se deben probar además en un navegador real:
1. Acceso solo DEV y admin, caja abierta, no promociones; cambio de usuario/sucursal.
2. Preparar catálogo con usuario de prueba, bloquear y desbloquear; comprobar cache, reload y reapertura sin red.
3. Dos pestañas intentando vender el último producto, pérdida de energía durante escritura, cuota de disco, contraseña incorrecta y vencimiento.
4. Venta con efectivo ficticio, sincronización DEV, confirmar exactamente un folio y un movimiento de inventario/caja en la base. Probar pérdida de conexión durante prepare, confirm y ack.
5. Cambiar precio/stock, cerrar o cambiar caja antes de sincronizar, rechazo sin perder el registro, revisión manual.

## Impedimentos para producción
- La comprobación de caja y precio en el cliente no reemplaza una validación transaccional del servidor. Existe una ventana de carrera entre la comprobación y la RPC; la fecha oficial de venta actual es la de confirmación del servidor, no la de captura offline.
- Hace falta una reserva/autorización emitida por servidor con límite y expiración, vincular transaccionalmente a la sesión de caja y política de stock, registrar fecha de captura auditada, evitar cierre de caja con operaciones offline pendientes, y definir resolución de conflicto y devolución.
- El vencimiento local usa el reloj del dispositivo y no constituye garantía criptográfica de autorización. La frase local no sustituye la sesión autenticada al sincronizar.
- No incluye apertura/cierre de caja offline, promociones, venta por peso, cambios de turno, devoluciones, tarjeta/Point, transferencias, CFDI, ni servidor de red local.
- Validar integración DEV de extremo a extremo y seguridad de preview antes de plantear producción. No copiar este piloto a producción sin esos controles.
