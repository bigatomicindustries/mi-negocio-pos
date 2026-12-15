# Despliegue, monitoreo y reversión

## Estado

La rama feature/offline-first-pos apunta al proyecto Vercel mi-primera-app con URL y clave pública específicas de Preview para Mi Negocio DEV (pablbrladwjuczhazsms). La configuración general de preview comparte URL con producción (jfprzmxwrkbufsbqwvnc). No reutilizar otra rama sin comprobar sus variables. No se cambiaron secretos de servidor. No probar rutas privilegiadas o pagos reales con esta configuración.

Se conservó la definición anterior de offline_pos_v1, idéntica al cuerpo en 20261215180000_offline_pos.sql, y se ensayó reversión transaccional antes de aplicar offline_journal en DEV. Las tablas originales no se sustituyen. El historial de DEV registra la versión 20261215233336. Comparar contenido y nombre antes de sincronizar historiales. La base desechable requiere el guard de escritor AF-02 que DEV ya tenía. sql/test/offline_writer_prerequisite.sql solo reproduce ese requisito en CI.

## Checklist antes de producción

- [ ] Resolver todos los P0 y P1, comprobar que main no avanzó y revisar el diff. Exigir CI verde y pruebas de aceptación completas de los flujos offline y conectados.
- [ ] Verificar dependencias, roles, RLS, funciones privadas y controles de precio de la base objetivo. Si las huellas difieren, detener y revisar cambios upstream.
- [ ] Verificar respaldo completo restaurable, probar restauración aislada, inventariar caja, reservas, ventas y pagos pendientes. La copia de una función no sustituye un respaldo de datos.
- [ ] Verificar variables públicas, funciones privilegiadas, dominio, integración móvil y pagos. Presentar evidencia y obtener autorización expresa del titular.
- [ ] Solo tras autorización, aplicar migración revisada, verificar protocolo anterior, fusionar el PR aprobado y desplegar. Comprobar inicio de sesión, catálogo, inventario, caja y pagos sin efectuar cargos. Mantener allow_v2 en false y NEXT_PUBLIC_OFFLINE_JOURNAL desactivado.
- [ ] Añadir lista de comercios piloto antes de activar. El interruptor actual es global para la base y no basta para un piloto acotado. Conciliar cada caja antes de ampliar.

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
