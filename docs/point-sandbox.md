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

Se inició desde el servidor con la cotización de DEV. Se ejecutaron tres pasos de la tarea SQL entre las 16:09:55 y las 16:10:13 UTC. La función verificó el titular y consultó la orden en Mercado Pago. El pago se acreditó antes de ejecutar la conciliación del POS. Tres consultas adicionales en paralelo devolvieron `committed`. El conteo posterior siguió en una venta y un movimiento. La ejecución se hizo con consultas explícitas al trabajador. No demuestra una corrida autónoma del programador ni el recorrido autenticado en el navegador.

Para comprobarlo, ejecutar [las consultas de evidencia](../sql/dev/point_sale_evidence.sql) únicamente en DEV. En [Preview](https://mi-primera-app-git-feature-mercadopa-03edec-bigatomicindustries.vercel.app/ventas), entrar como administrador de Tienda Demo, abrir la sucursal de prueba, agregar exactamente una pieza sin descuento y pulsar **Cobrar**. La sección de venta única debe mostrar el folio existente. Buscar ese folio en Historial. No confirmar otra venta. La prueba conserva el carrito actual.

## Aislamiento y operación

- El laboratorio solo aparece en DEV. La API exige Vercel Preview, la URL exacta de DEV, administrador activo y negocio autorizado en `MP_POINT_SANDBOX_BUSINESS_IDS`. Conservar `MP_POINT_SANDBOX_ENABLED` y `MP_POINT_TEST_ACCESS_TOKEN` en la rama de Preview.
- El instalador manual [point_sale_qa.sql](../sql/dev/point_sale_qa.sql) exige el identificador del clúster DEV. Queda fuera de migraciones. La orden, referencia, sucursal, caja, vendedor, producto y usuario se fijan en la base. Nunca insertar una terminal virtual en las asignaciones físicas.
- La función `point-sale-qa-dev` valida la prueba HMAC de cada paso mediante una RPC exclusiva del servidor. El despliegue incluye su directorio y `lib/pointOrders.ts` con las rutas del repositorio. No enviar el token en el cuerpo de una solicitud. El receptor firmado `point-sandbox-webhook-dev` permanece separado y de solo lectura.
- Si la fase es `review`, examinar `point_qa.events` y consultar la orden original. No borrar la fila, repetir la simulación ni reiniciar existencias. El programador de este caso se retiró al terminar. La fila final impide que otra pestaña vuelva a descontar. No reinstalar para repetir la venta.
- Las pruebas SQL de regresión crean datos temporales, verifican las restricciones y revierten sus cambios. El caso de aceptación anterior sí se conserva en DEV.

## Incidente de notificación automática

El receptor registró una verificación firmada a las 15:33:18 UTC, anterior a esta venta. La consulta de registros de entrada posterior a las 16:09:55 UTC no mostró llamadas al receptor para la nueva prueba. La conciliación se obtuvo mediante GET. Falta confirmar en el panel si Mercado Pago generó el evento.

1. En [Tus integraciones](https://www.mercadopago.com.mx/developers/panel/app), revisar los datos de prueba de la aplicación Point DEV `744879397207730`. Entrar con la cuenta del vendedor ficticio `3732279320`.
2. En la aplicación del vendedor `1828409440383126`, abrir **Webhooks → Configurar notificaciones → Modo productivo**. Se trata del modo de la cuenta ficticia. Seleccionar **Order (Mercado Pago)** y comprobar la URL `https://pablbrladwjuczhazsms.supabase.co/functions/v1/point-sandbox-webhook-dev`.
3. Revisar entregas de la orden anterior y el evento `order.processed`. Solo si la firma cambió, guardar la clave de ese webhook en [Secretos de Supabase DEV](https://supabase.com/dashboard/project/pablbrladwjuczhazsms/settings/functions) como `MP_POINT_TEST_WEBHOOK_SECRET`. No restablecer la clave como parte del diagnóstico.
4. Si no hay entrega con la configuración correcta, abrir un caso de soporte con fecha UTC, aplicaciones, vendedor, orden, pago, serial virtual y resultado HTTP de la simulación manual. Excluir cabeceras, firmas, tokens y datos del comprador. No usar la prueba manual como evidencia de entrega automática.

Fuentes oficiales de Mercado Pago México
- [Pruebas de integración](https://www.mercadopago.com.mx/developers/es/docs/mp-point/integration-test)
- [Configuración de notificaciones de Point](https://www.mercadopago.com.mx/developers/es/docs/mp-point/notifications)
