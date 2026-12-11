# Vinculación productiva Point
Administrador → Integraciones → Conectar Mercado Pago. OAuth solicita token real y vuelve a Integraciones; las conexiones previas sin comprobación de live_mode necesitan renovación. Autorizar con la cuenta del comercio, no con una cuenta de prueba. Las credenciales se conservan en backend.
Iniciar sesión en el equipo físico con esa cuenta, asociar caja/sucursal en Mercado Pago, actualizar terminales y seleccionar una por sucursal del POS. Las asignaciones tienen RLS y no son accesibles desde el navegador; se validan contra la cuenta del comercio en cada vinculación. Cambiar cuenta invalida asignaciones anteriores.

Con la caja abierta, selecciona **Activar modo PDV** en la terminal vinculada, reinicia el equipo y actualiza la lista. En **Ventas → Cobrar → Terminal Mercado Pago**, verifica el importe y pulsa **Enviar a Point**. El cliente paga en el equipo. El POS registra la venta con tarjeta y emite el ticket cuando verifica el pago acreditado. Si la conexión se interrumpe, usa **Recuperar** sobre la misma operación.

## Configuración del servidor

Aplica la migración de Point checkout después de las migraciones de vinculación y recuperación de ventas. En la aplicación Point de Mercado Pago configura el evento de producción **Order** con la URL pública del POS seguida de `/api/mercadopago/point/notifications`. Guarda su firma secreta en la variable privada `MP_POINT_WEBHOOK_SECRET`. La notificación permite registrar el resultado con el navegador cerrado. La caja abierta también consulta el estado de la orden.

Si el pago se acreditó y cambió el precio, el inventario o la caja, la operación conserva las referencias de orden y pago en `pos_point_orders` y queda pendiente para conciliación. Verifica el movimiento en Mercado Pago antes de resolverlo. Cada intento conserva su importe, cuenta, terminal e identificador originales.

En la aplicación compartida de producción, conserva la URL de suscripciones `/api/mercadopago/v1/webhook` y habilita **Order (Mercado Pago)**. El servidor verifica la firma y consulta la orden de Point con la autorización del comercio antes de registrar la venta.
