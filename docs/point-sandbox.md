# Mercado Pago Point en DEV

Hay tres pruebas independientes. El simulador local y la terminal oficial de Integraciones solo emiten comprobantes. El botón ámbar de Ventas también prueba el importe del carrito sin efectos en el POS. La sección **Point · Venta única de prueba en DEV** conserva una sola venta en la base de prueba.

## Venta de aceptación del 14 de diciembre de 2026

| Dato | Resultado |
| --- | --- |
| Proyecto | Mi Negocio DEV, `pablbrladwjuczhazsms` |
| Vendedor ficticio y terminal | `3732279320` · `NEWLAND_N950__SBX0000001` |
| Artículo | 1 × Producto TEST Android, $20.00 MXN |
| Operación | `1b9c49e1-970c-41cb-945f-edd6c4c8dde3` |
| Orden | `ORDTST01M9TN2QH23HEWJQKC1HVTZH7R` |
| Pago | `PAY01M9TN2QHGAM8HAQHQVAXHNTFK` |
| Venta | `08a9154e-6e41-4981-a95a-4f506adfb463` |
| Ticket | `V-20261214-161012-129` |
| Inventario | 10 → 9, un movimiento de −1 |
| Caja y reporte del día | Caja original, tarjeta $20, cambio $0, efectivo neto $0, un ticket |
| Historial | La consulta autenticada devolvió el folio y una partida. La venta conserva el comprobante. |

Se inició desde el servidor con la cotización de DEV. Se ejecutaron tres pasos de la tarea SQL entre las 16:09:55 y las 16:10:13 UTC. La función verificó el titular y consultó la orden en Mercado Pago. El pago se acreditó antes de ejecutar la conciliación del POS. Tres consultas adicionales en paralelo devolvieron `committed`. El conteo posterior siguió en una venta y un movimiento. La ejecución se hizo con consultas explícitas al trabajador. En la sesión autenticada de Preview se abrió el diálogo de cobro con una pieza, se confirmó que reconocía el folio existente y se consultó el detalle en Historial. Se retiró la pieza del carrito sin confirmar otro pago. Esto comprueba la consulta posterior a la venta. Queda pendiente ejecutar el ciclo completo mediante el programador.

Para comprobarlo, ejecutar [las consultas de evidencia](../sql/dev/point_sale_evidence.sql) únicamente en DEV. En [Preview](https://mi-primera-app-git-feature-mercadopa-03edec-bigatomicindustries.vercel.app/ventas), entrar como administrador de Tienda Demo, abrir la sucursal de prueba, agregar exactamente una pieza sin descuento y pulsar **Cobrar**. La sección de venta única debe mostrar el folio existente. Buscar ese folio en Historial. No confirmar otra venta. La prueba conserva el carrito actual.

## Aislamiento y operación

- El laboratorio solo aparece en DEV. La API exige Vercel Preview, la URL exacta de DEV, administrador activo y negocio autorizado en `MP_POINT_SANDBOX_BUSINESS_IDS`. Conservar `MP_POINT_SANDBOX_ENABLED` y `MP_POINT_TEST_ACCESS_TOKEN` en la rama de Preview.
- El instalador manual [point_sale_qa.sql](../sql/dev/point_sale_qa.sql) exige el identificador del clúster DEV. Queda fuera de migraciones. La orden, referencia, sucursal, caja, vendedor, producto y usuario se fijan en la base. Nunca insertar una terminal virtual en las asignaciones físicas.
- La función `point-sale-qa-dev` valida la prueba HMAC de cada paso mediante una RPC exclusiva del servidor. El despliegue incluye su directorio y `lib/pointOrders.ts` con las rutas del repositorio. No enviar el token en el cuerpo de una solicitud. El receptor firmado `point-sandbox-webhook-dev` permanece separado y de solo lectura.
- Si la fase es `review`, examinar `point_qa.events` y consultar la orden original. No borrar la fila, repetir la simulación ni reiniciar existencias. El programador de este caso se retiró al terminar. La fila final impide que otra pestaña vuelva a descontar. No reinstalar para repetir la venta.
- Las pruebas SQL de regresión crean datos temporales, verifican las restricciones y revierten sus cambios. El caso de aceptación anterior sí se conserva en DEV.

## Incidente de notificación automática

**Pendiente de diagnóstico del proveedor.** El 14 de diciembre de 2026 se comprobó el destino `https://pablbrladwjuczhazsms.supabase.co/functions/v1/point-sandbox-webhook-dev` y el evento **Order (Mercado Pago)** en modo productivo del perfil de prueba. La captura del vendedor corresponde a [la aplicación 1828409440383126](https://www.mercadopago.com.mx/developers/panel/app/1828409440383126/webhooks). La aplicación principal [Point DEV 744879397207730](https://www.mercadopago.com.mx/developers/panel/app/744879397207730/webhooks) también tenía el destino DEV y ese evento. Se verificó la configuración después de la operación. Falta confirmar qué aplicación resolvió el proveedor al crear la orden.

| Hora UTC del 14 de diciembre | Evidencia |
| --- | --- |
| 15:33:18 | La simulación manual firmada de **otra orden** obtuvo HTTP 200. |
| 16:10:12 | La orden de aceptación quedó acreditada. El servidor consultó la API de órdenes y el POS registró la venta. |
| 16:52:20 | La prueba manual sin firma con el ID de la venta obtuvo HTTP 401, como se esperaba. |
| Hasta las 17:34 | En los registros de entrada de la función DEV no apareció ningún otro POST para esa orden. El panel principal no registró entregas. El titular confirmó que el historial de la cuenta ficticia estaba vacío con Todas, Últimos 7 días y Productivo. Una consulta SQL confirmó una venta, un movimiento y nueve piezas. |

### Solicitud preparada para [Soporte de Mercado Pago](https://www.mercadopago.com.mx/developers/es/support/center)

> En la prueba oficial de Point México con el vendedor ficticio 3732279320 y la terminal NEWLAND_N950__SBX0000001, la orden ORDTST01M9TN2QH23HEWJQKC1HVTZH7R y el pago PAY01M9TN2QHGAM8HAQHQVAXHNTFK por 20.00 MXN quedaron acreditados el 14 de diciembre de 2026 a las 16:10 UTC. El GET confirmó el pago, pero no encontramos el evento order.processed ni en el historial de Webhooks ni en las solicitudes automáticas al receptor. La simulación manual anterior para otra orden respondió HTTP 200. ¿Qué aplicación procesó esta orden, la 744879397207730 o la 1828409440383126? ¿Se generó el evento para la terminal virtual? En caso afirmativo, agradeceríamos la hora UTC, el identificador del intento y el resultado de entrega. Si se omitió, ¿qué condición lo impidió?

El texto anterior queda como borrador. No adjuntar credenciales, firmas, cabeceras ni información de compradores. No cambiar la clave por la ausencia de solicitudes. Si se identifica un intento, correlacionar su hora y el estado HTTP con los registros antes de tocar la configuración. No repetir el cobro ni modificar existencias. Para cerrar el incidente se necesita una notificación automática firmada de una orden identificada y su verificación contra la API.

Fuentes oficiales de Mercado Pago México
- [Pruebas de integración](https://www.mercadopago.com.mx/developers/es/docs/mp-point/integration-test)
- [Configuración de notificaciones de Point](https://www.mercadopago.com.mx/developers/es/docs/mp-point/notifications)
