# Operación de Mercado Pago en Mi Negocio POS

**Estado de la rama al 14 de diciembre de 2026** — Pendiente de autorización y pruebas físicas. El trabajo de esta rama está en Preview. Producción sigue en su versión anterior.

## Separación por entorno

| Parámetro | Preview de la rama | Producción |
| --- | --- | --- |
| Proyecto Supabase | `pablbrladwjuczhazsms` | `jfprzmxwrkbufsbqwvnc` |
| Origen | [Preview](https://mi-primera-app-git-feature-mercadopa-03edec-bigatomicindustries.vercel.app) | [POS](https://pos.mybusiness.mx) |
| Retorno OAuth previsto | `https://mi-primera-app-git-feature-mercadopa-03edec-bigatomicindustries.vercel.app/api/mercadopago/oauth/callback` | `https://pos.mybusiness.mx/api/mercadopago/oauth/callback` |
| Usuario de Mercado Pago | Ficticio de México | Cuenta real de México por negocio |
| Terminal | Virtual y aislada | Física de la cuenta autorizada, en PDV |

Las variables privadas de vendedor son `MERCADOPAGO_CLIENT_ID`, `MERCADOPAGO_CLIENT_SECRET` y `MERCADOPAGO_OAUTH_REDIRECT_URI`. Confirmar la URI registrada en el panel de la aplicación. La presencia de una variable no certifica su valor. Nunca copiar secretos entre entornos ni publicar sus valores en capturas o tickets.

El servidor exige `MP_LINK_LIVE_BUSINESS_IDS` y `MP_POINT_LIVE_BUSINESS_IDS` por separado para iniciar nuevos cobros reales. Admiten listas de UUID de negocios separadas por comas. Ausentes o vacías mantienen pausado el canal correspondiente en esta versión. La recuperación de operaciones ya enviadas sigue disponible. No habilitar comodines ni reutilizar las credenciales de suscripciones.

## Configuración de notificaciones

- Checkout Pro emplea `https://pos.mybusiness.mx/api/mercadopago/enlaces/webhook?source_news=webhooks&request=<UUID>`, generada por preferencia. El evento es **Pagos**. `MP_LINK_WEBHOOK_SECRET` procede de la aplicación OAuth de los vendedores.
- Point en aplicación independiente usa **Order (Mercado Pago)** y `https://pos.mybusiness.mx/api/mercadopago/point/notifications`. Requiere `MP_POINT_WEBHOOK_SECRET` en [Vercel Production](https://vercel.com/bigatomicindustries/mi-primera-app/settings/environment-variables). Esa variable no apareció en la auditoría. Confirmar primero si hay aplicación independiente.
- Si Point comparte la aplicación de suscripciones, conservar `https://pos.mybusiness.mx/api/mercadopago/v1/webhook`, los temas existentes y sus firmas. Revisar la pertenencia de la aplicación antes de agregar el evento de orden. El cambio del receptor compartido se limita a la validación de firmas para eventos `order`. No rotar las variables `MP_V1_*` ni sustituir la URL.
- Los receptores DEV se documentan en [la prueba aislada](point-sandbox.md). No desplegarlos en producción.

## Evidencia previa

El [run de la revisión 5776b76](https://github.com/bigatomicindustries/mi-negocio-pos/actions/runs/49339632069) aprobó 86 pruebas de Node, la base efímera con concurrencia y el navegador con API sintética. El navegador comprobó la misma referencia de Point, el comprobante sin persistencia y tres anchos de pantalla. La tarea manual dev-sql quedó omitida. Las pruebas SQL de Point, enlaces y autorización del programador también se ejecutaron por separado en DEV. El POST externo de Supabase a Preview encontró la protección de Vercel y devolvió HTTP 401 antes de llegar al proceso. Queda pendiente la prueba del programador completo.

La referencia productiva observada el 14 de diciembre fue `15870550cbf336fe600c853dd74073351e3e8946` en `dpl_4iu63M18PhHrNwN3ynNXdkudMhHU`. Esta referencia debe volver a comprobarse antes de desplegar.

## Antes de integrar

1. Confirmar acceso a una copia restaurable de producción, registrar la fecha, la referencia de Vercel actualmente activa y el commit de main. Verificar restauración en un entorno independiente. No se ha efectuado un respaldo productivo en esta revisión.
2. Comparar definiciones y nombres de las migraciones instaladas. Producción ya contenía vinculación y checkout físico. Los sellos horarios de Supabase pueden diferir del repositorio. Revisar y aplicar por orden solo las ausentes, con una transacción por archivo.

   - [20261211000100_checkout_links.sql](../supabase/migrations/20261211000100_checkout_links.sql)
   - [20261211214913_checkout_verified_inventory_movement.sql](../supabase/migrations/20261211214913_checkout_verified_inventory_movement.sql)
   - [20261214161649_point_dispatch_and_reconciliation.sql](../supabase/migrations/20261214161649_point_dispatch_and_reconciliation.sql)
   - [20261214161830_mp_server_permissions_and_retry.sql](../supabase/migrations/20261214161830_mp_server_permissions_and_retry.sql)
   - [20261214164656_mp_one_time_scheduler_auth.sql](../supabase/migrations/20261214164656_mp_one_time_scheduler_auth.sql)

3. Probar OAuth con dos negocios independientes, estado, PKCE, renovación, revocación y bloqueo de cambios con pagos en curso. Revisar la autorización de cada sucursal, la pertenencia de cada terminal y el rechazo de una cuenta cruzada. Los ensayos SQL con negocios sintéticos no sustituyen estas autorizaciones.
4. Validar en GitHub el commit a integrar, la compilación, TypeScript, SQL, concurrencia, navegador y suscripciones. La tarea `dev-sql` depende del lanzamiento manual en main. Nunca contarla como aprobada si aparece omitida.
5. Con los canales pausados, desplegar la versión revisada y confirmar el dominio. Verificar accesos sin sesión, mapa de redirecciones, ventas tradicionales, historial, caja, enlaces pendientes y estado de suscripciones. Después instalar [la tarea de recuperación](../sql/ops/point_recovery_schedule.sql) en el clúster productivo verificado. Requiere pg_cron y pg_net. El horario se administra en Supabase. La tarea solo consulta operaciones existentes y presenta una autorización de uso único válida por 90 segundos. Probar el 204, el rechazo de reutilización y la ejecución con el navegador cerrado. No se ha instalado en producción.

## Piloto bajo autorización expresa

El administrador entra a Configuración → Integraciones → Mercado Pago, conecta la cuenta y valida su identificador. Asocia sucursal y caja en Mercado Pago, actualiza la lista de terminales, asigna el equipo a la sucursal correcta y activa PDV. Reinicia el dispositivo y confirma su serial y su modo. Revisar que un segundo comercio no pueda consultarlo ni cobrar en él.

Autorizar únicamente el negocio piloto por canal tras acordar importe y responsable. Comprobar un enlace por WhatsApp y QR y una orden física desde Ventas. Si hay una interrupción, recuperar la referencia original. Conciliar con los comprobantes del vendedor, el ticket, el inventario y el reporte sin aumentar efectivo. No iniciar reembolsos sin autorización separada. Una devolución financiera verificada se marca para revisión. La devolución de mercancía y el ajuste contable requieren comprobar el alcance y el importe del reembolso.

## Alertas y reversión

- Revisar `MP_POINT_REVIEW`, `MP_POINT_REFUND_REVIEW`, `MP_POINT_SALE_REVIEW`, `MP_LINK_REVIEW` y `MP_RECONCILIATION_UNAVAILABLE` en Vercel. Confirmar un canal de alertas operativo antes del piloto. Revisar `cron.job_run_details` y el estado HTTP en `net._http_response` sin copiar cabeceras.
- Para identificar excepciones consultar solo operación, comercio, sucursal, estado, orden y pago. Revisar `review_reason`, `refund_seen_at`, `paid_unrecorded`, preferencias en creación estancadas y enlaces con diez errores. Si el envío no devolvió un identificador, buscar por la referencia original con el vendedor. No emitir un segundo POST.
- Ante un fallo, retirar primero los UUID de los canales afectados y volver a desplegar. Mantener los receptores y la conciliación de cobros ya emitidos. Conservar tablas, registro de recuperación, identificadores y movimientos. Si es necesario retirar la versión, confirmar antes que la anterior no reactive altas ni abandone pagos. Restaurar únicamente el código compatible con los datos ya conciliados. Una restauración de datos financieros requiere reconciliar primero las operaciones posteriores al respaldo.

## Compatibilidad de inventario móvil antes de publicar

La definición de `set_inventory_movement_business_id` de producción incluye una validación adicional para el inventario inicial de productos creados desde dispositivos vinculados. La migración `20261214183945_checkout_inventory_mobile_compatibility.sql` conserva esa ruta exacta junto a las rutas de venta offline, ajuste móvil y conciliación Checkout Pro. En producción, aplicar esta definición **en sustitución** de la migración de función única `20261211214913_checkout_verified_inventory_movement.sql`, para no dejar una ventana sin la protección móvil. En DEV y CI aplicar la nueva migración después de la anterior. Registrar la sustitución en el historial de publicación. No modificar la lógica de dispositivos ni de suscripciones.
