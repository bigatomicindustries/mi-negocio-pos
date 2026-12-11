# Correcciones de recuperación POS (001, 003–008)

## Contratos
Transferencias y devoluciones de venta preparan un UUID y solicitud inmutable en `pos_internal.web_operation_recovery` antes de mutar inventario o dinero. Compras y devoluciones de proveedor comparten un ámbito por negocio/usuario, independiente de la sucursal activa. Las operaciones de ventas conservan su journal existente. El usuario debe confirmar un pendiente o reconocer explícitamente un resultado terminal; borrar almacenamiento local no borra el journal. Se conservan firmas históricas y se recuperan referencias locales previas de compras cuando existen. Operaciones inciertas de versiones anteriores que nunca fueron journalizadas requieren revisar historial.

El índice parcial y el advisory lock de ámbito impiden dos intenciones abiertas del mismo usuario/ámbito. La confirmación bloquea la fila y ejecuta las RPC transaccionales con sus identificadores originales. Un resultado terminal nunca se ejecuta de nuevo; no deduplica dos operaciones distintas iniciadas después de reconocer la primera ni impide dos usuarios de iniciar operaciones independientes. Las tablas privadas tienen RLS sin políticas directas; las RPC públicas autorizan usuario, negocio, sucursal y rol.

## Supervisor
El administrador/gerente de la sucursal puede resolver una venta de otro cajero con motivo, evidencia de revisión manual del pago y confirmación explícita. Puede reconocer un resultado terminal, rechazar una intención sin pago (si no existe venta) o confirmar una intención pagada. La última opción preserva el perfil, movimientos y snapshot de ticket del cajero original, incluso si está inactivo, siempre que su perfil exista en el negocio. Solo se crea una venta nueva si el turno original permanece abierto y se cumplen validaciones de existencias, importe y permisos. No se contabiliza un pago antiguo en otra caja ni se inicia un nuevo cargo bancario. Casos de turno cerrado, perfil eliminado o diferencias de precio/stock requieren conciliación financiera manual; se conserva el pendiente. El actor supervisor, cajero, acción, estado anterior, motivo, evidencia y fecha se registran en `pos_internal.web_sale_supervisor_audit`. No guardar números de tarjetas ni credenciales en evidencia. El mecanismo no verifica pagos automáticamente con el banco.

El panel usa paginación de 25 filas, conteo total, búsqueda de folio/UUID, cajero, estado y rango de fecha local del equipo. El endpoint antiguo se conserva exclusivamente para localizar la operación propia antes de cobrar.

## Compatibilidad y caja
Los navegadores sin Web Locks reciben aviso al iniciar sesión. Las ventas y compras con journal pueden usar el bloqueo transaccional del servidor; no se debilita el helper para operaciones no protegidas. Apertura/cierre consulta el estado real tras errores; para cierre se consulta el ID original, y para apertura la caja abierta de la sucursal. Si no hay respuesta concluyente, se muestra incertidumbre y se recarga el estado antes de permitir una nueva acción.

## Validación y publicación
Migración canónica: `supabase/migrations/20261211034404_pos_web_operation_recovery_audit.sql`. Aplicar primero en DEV y luego en producción antes del frontend. CI ejecuta suites existentes, la nueva `sql/test/pos_recovery_audit.sql` con rollback y pruebas Playwright contra API sintética. No ejecutar fixtures contra producción. No se alteran filas históricas de ventas/compras ni se realizan pagos reales.

El asesor de seguridad señala las RPC SECURITY DEFINER autenticadas por diseño y las tablas privadas sin políticas (acceso directo revocado); la suite verifica ACL, roles, atribución y aislamiento. Para compatibilidad, POS-002 (integración de pagos reales Point) no forma parte de este cambio.
