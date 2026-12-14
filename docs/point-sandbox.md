# Mercado Pago Point: laboratorio de integración

Acceso: Integraciones → Laboratorio Point (administradores). El modo local no requiere cuenta, tarjeta ni terminal. Crea una orden y prueba aprobación, rechazo, cancelación, acción requerida y devolución. No registra ventas, modifica inventario, caja ni utiliza el token OAuth de un comercio.

## Sandbox oficial (solo local de desarrollo o Vercel Preview)
Configurar como variables de servidor, nunca NEXT_PUBLIC:
- MP_POINT_SANDBOX_ENABLED=true
- MP_POINT_TEST_ACCESS_TOKEN: Access Token de PRUEBA de una aplicación Point, obtenido en Mercado Pago Developers.
- MP_POINT_SANDBOX_BUSINESS_IDS: UUID de los negocios de QA autorizados, separados por coma.

La ruta está cerrada por defecto y bloqueada en Vercel Production y servidores compilados que no son Preview. No configurar en producción. Usa exclusivamente NEWLAND_N950__SBX0000001. El identificador de operación genera una referencia e idempotencia vinculadas al negocio y al usuario. La orden se consulta y valida antes de cada simulación. La aprobación se confirma con GET; aceptar una simulación no equivale a acreditar un pago. La sesión del laboratorio no persiste al recargar. No se utilizan datos de tarjetas.

Pruebas: npm test, npm run build; en Preview comprobar escenarios local/oficial y acceso denegado a usuarios no admin y negocios fuera de la lista. Los webhooks oficiales requieren configurar el tópico Orders y un endpoint separado del webhook de suscripciones; este laboratorio usa consulta directa y no valida entrega de webhooks.

## Pendiente antes de activar cobros reales
- Persistir una asignación de terminal PDV por sucursal/caja, validar pertenencia al comercio y renovar OAuth de forma segura.
- Crear una intención persistente en servidor a partir de la cotización autorizada y caja abierta; guardar referencia, idempotencia, orden y pago. Bloquear intentos simultáneos por terminal y operación.
- Consultar Orders API en backend y recibir webhooks firmados con reconciliación. Verificar importe, referencia, terminal, estado y pago acreditado antes de registrar venta. Recuperar cobros tras recarga y errores; nunca cobrar otra vez si hay resultado incierto.
- Integrar con la RPC idempotente de ventas y resolver de forma explícita cobros aprobados que no puedan registrar venta (stock/precio/caja cambiados), con conciliación y devolución autorizada. Mantener modo manual separado y no permitir que una simulación liquide ventas.
- Validar operación con terminal física y pruebas de concurrencia, cortes de red, devoluciones y seguridad multinegocio.

Documentación oficial:
https://www.mercadopago.com.mx/developers/es/docs/mp-point/integration-test
https://www.mercadopago.com.mx/developers/es/docs/mp-point/payment-processing

## Prueba desde Ventas
Los administradores pueden seleccionar Tarjeta → Abrir simulador Point. El monto se toma de la cotización del carrito; mientras está abierto, la confirmación real queda deshabilitada. Salir de la prueba no liquida ni registra la venta. El modo oficial no se muestra en producción ni a negocios no autorizados; el simulador local permanece disponible. Se añadió expiración al conjunto de pruebas.

## Prueba desde el carrito de Ventas
En Preview con Supabase DEV y el administrador de QA autorizado, abre Ventas, agrega productos, pulsa Cobrar y elige **Terminal Point · PRUEBA**. El importe procede de la cotización del carrito y queda fijo. El diálogo solo usa la terminal virtual oficial; espera la confirmación mediante GET de la orden y muestra un comprobante de prueba únicamente cuando el pago acreditado, identificadores de sandbox, moneda y monto coinciden. No registra ventas, no descuenta existencias y no altera la caja. Al salir vuelve al carrito sin confirmar una venta real. El SQL de conciliación de ventas físicas se prueba independientemente con `sql/test/point_checkout.sql`, usando datos sintéticos revertidos. No se considera una certificación extremo a extremo de persistencia real ni de webhook automático.
