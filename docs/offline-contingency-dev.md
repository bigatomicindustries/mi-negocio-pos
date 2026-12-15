# Mi Negocio Offline

La página /contingencia usa el proyecto Supabase del despliegue. En DEV utilizar solo datos ficticios. En producción usar exclusivamente pos.mybusiness.mx. Cada origen conserva su propia terminal. No trasladar la base del piloto anterior.

1. Iniciar sesión como administrador en un navegador dedicado con almacenamiento persistente, Web Locks y hora automática. Abrir la caja de la sucursal. Conciliar primero los cobros del POS. No activar promociones durante el turno.
2. En Mi Negocio Offline elegir un máximo de 1 a 100 piezas por producto. Se aparta hasta ese máximo de cada producto elegible con existencias. Las demás cajas no pueden consumir las piezas reservadas. No cerrar la caja, cambiar precios, suspender al operador o eliminar productos durante el turno.
3. Establecer una frase local independiente de al menos 12 caracteres. Abrir la terminal, desbloquear y esperar la confirmación de caché antes de desconectar. Guardar el enlace /offline-terminal/index.html. Solo efectivo en MXN, productos por pieza, 8 horas. Si la escritura falla, no dar el cobro por registrado.
4. Descargar respaldos cifrados después de cada operación. No borrar datos del navegador. Reconectar y conciliar desde la misma cuenta y sucursal. El folio del servidor confirma la venta. La fecha contable es la de conciliación. La captura reportada por el equipo y la recepción se conservan por separado. Si no hay respuesta, reintentar con el mismo ticket. No volver a capturar en el POS.
5. Si cambian precio o promociones, corregir la causa y reintentar. Para cancelar una venta aún sin registrar, esperar la respuesta definitiva del servidor antes de devolver el efectivo y conservar constancia. Las ventas confirmadas siguen el proceso ordinario de devoluciones. Finalizar y liberar antes de cerrar caja. Una reserva vencida sigue protegiendo las piezas hasta la conciliación.
6. Si se pierde el equipo, detener su uso. Recuperar el último respaldo desde otro navegador limpio para conciliar únicamente. La liberación de emergencia tras el vencimiento invalida tickets sin enviar. Revisar caja y existencias manualmente antes de usarla. No existe recuperación de la frase ni de registros que no se respaldaron.

## Verificación en DEV

Ejecutar node --test tests/offline*.test.mjs y el script tests/offline-integration-dev.sql en una base de pruebas con caja abierta, administrador y existencias. El script usa ROLLBACK. No ejecutarlo en producción. Comprobar además recarga sin red en el dispositivo de destino, dos pestañas, recuperación de respaldo y reintento de red.
