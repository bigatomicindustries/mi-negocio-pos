# Despliegue, monitoreo y reversión

## Estado

La rama feature/offline-first-pos apunta al proyecto Vercel mi-primera-app con URL y clave pública específicas de Preview para Mi Negocio DEV (pablbrladwjuczhazsms). La configuración general de preview comparte URL con producción (jfprzmxwrkbufsbqwvnc). No reutilizar otra rama sin comprobar sus variables. No se cambiaron secretos de servidor. No probar rutas privilegiadas o pagos reales con esta configuración.

Se conservó la definición anterior de offline_pos_v1, idéntica al cuerpo en 20261215180000_offline_pos.sql, y se ensayó reversión transaccional antes de aplicar offline_journal en DEV. Las tablas originales no se sustituyen. El historial de DEV registra la versión 20261215233336. Comparar contenido y nombre antes de sincronizar historiales. La migración 20261215191500_offline_writer_guard reconoce únicamente las dos versiones revisadas. Si encuentra la de producción (ab3c07e9), añade el control de importe cero y exige que el resultado sea idéntico al escritor de DEV (2c77dadc). Si la versión ya coincide, no la modifica. Cualquier otro resultado detiene la transacción. Esta migración no cambia quote_pos_sale. Las cotizaciones de ambas bases siguen teniendo huellas distintas.

En una instalación que ya tiene offline_pos_v1, ejecutar por orden offline_writer_guard, offline_journal y offline_pilot. Verificar que allow_v2 permanezca en false hasta haber aplicado las tres. No ejecutar el lote en producción sin respaldo restaurado y evidencia de aceptación. En DEV el conector registró el prerrequisito idempotente como 20261215235616 y offline_pilot como 20261215235617. Se autorizó durante siete días únicamente la sucursal activa de DEV. Las pruebas usan negocios independientes con rollback.

## Precondiciones del piloto

El servidor exige pertenencia del operador, sucursal activa, plan operativo, rol administrador, interruptor global y una fila no vencida de pos_internal.offline_pilots para el par negocio y sucursal. La tabla es privada y arranca vacía. Revocar el alta detiene nuevas reservas v2 y deja disponibles los reintentos y el cierre de la sesión existente. La interfaz comprueba public.offline_pilot_enabled y la base vuelve a comprobar el permiso al guardar la apertura.

No guardar IDs de producción en Git. Tras los controles y la autorización, resolver el par de UUID por coincidencia exacta, contrastar la sucursal y ejecutar con parámetros ligados en la base aprobada. El plazo requiere aprobación operativa. No añadir una fila por defecto para cada negocio.

```sql
begin;
insert into pos_internal.offline_pilots(business_id,branch_id,valid_until)
select business_id,id, :'until'::timestamptz from public.branches
 where business_id=:'business'::uuid and id=:'branch'::uuid and active;
update pos_internal.offline_policy set allow_v2=true
 where singleton and allow_open and exists (
   select from pos_internal.offline_pilots
   where business_id=:'business'::uuid and branch_id=:'branch'::uuid and valid_until>now()
 );
commit;
```

Verificar el alta en la aplicación y comprobar el rechazo para otra sucursal. Publicar el cliente únicamente tras validar la ruta de recuperación. El plan gratuito de producción no mostró respaldos programados al revisar el panel. La publicación sigue detenida hasta comprobar una copia externa restaurable.

## Checklist antes de producción

- [ ] Resolver todos los P0 y P1, comprobar que main no avanzó y revisar el diff. Exigir CI verde y pruebas de aceptación completas de los flujos offline y conectados.
- [ ] Verificar dependencias, roles, RLS, funciones privadas y controles de precio de la base objetivo. Si las huellas difieren, detener y revisar cambios upstream.
- [ ] Verificar respaldo completo restaurable, probar restauración aislada, inventariar caja, reservas, ventas y pagos pendientes. La copia de una función no sustituye un respaldo de datos.
- [ ] Verificar variables públicas, funciones privilegiadas, dominio, integración móvil y pagos. Presentar evidencia y obtener autorización expresa del titular.
- [ ] Solo tras autorización, aplicar migración revisada, verificar protocolo anterior, fusionar el PR aprobado y desplegar. Comprobar inicio de sesión, catálogo, inventario, caja y pagos sin efectuar cargos. Mantener allow_v2 en false y NEXT_PUBLIC_OFFLINE_JOURNAL desactivado.
- [ ] Verificar la lista privada de sucursales, el plazo y el interruptor global antes de activar. Conciliar cada caja antes de ampliar.

## Contención y rollback

1. En la base autorizada ejecutar UPDATE pos_internal.offline_policy SET allow_open=false, allow_v2=false WHERE singleton; y comprobar la fila. Las operaciones existentes siguen conciliando. Un cliente aislado mantiene su autorización hasta el vencimiento.
2. Congelar altas y conservar el despliegue compatible en el mismo origen. Verificar pendientes, respaldos, operaciones web y pagos inciertos. No borrar IndexedDB, cachés o reservas ni restaurar código v1 sobre una bóveda v2 activa.
3. Conciliar los UUID, comparar totales con get_pos_cash_summary y movimientos. Finalizar desde el equipo original. Si quedan tickets incompatibles, conservar el lector actual y corregir hacia delante.
4. Tras confirmar que no quedan sesiones pendientes, revertir Vercel a la versión estable validada y comprobar las rutas. Versionar de nuevo los workers si se necesita reemplazar cachés. Cerrar pestañas después de guardar respaldos. No revertir tablas ni registros financieros.

## Vigilancia

Ejecutar con acceso administrativo de solo lectura. Escalar inmediatamente reservas vencidas, cierres de emergencia y secuencias incompletas. No liberar por tiempo ni incluir datos personales en avisos.

```sql
select count(*) filter(where finished is null) as activas,
       count(*) filter(where finished is null and expires<now()) as vencidas,
       count(*) filter(where emergency and finished>now()-interval '24 hours') as emergencias
from pos_internal.offline_sessions;

select count(*) as sesiones_con_huecos from (
 select session_id from pos_internal.offline_events
 where request ? 'sequence' group by session_id
 having max((request->>'sequence')::bigint)<>count(*)
) gaps;
```

No hay alertas externas automáticas configuradas. Los intentos y errores sin transmisión solo se ven en la terminal. El servidor desconoce ventas no recibidas.
