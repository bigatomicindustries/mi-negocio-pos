# Evidencia de pruebas · 15 diciembre 2026

## Reproducción

Ejecutar node --test tests/offline*.test.mjs con Node 24. Para la regresión completa usar npm ci y npm test. El flujo .github/workflows/pos-regression.yml instala Playwright separado del proyecto y prepara PostgreSQL desechable. El script tests/offline-browser.cjs necesita el módulo playwright y Chromium. Usar npm ci solo en un checkout completo.

En DEV con migraciones ya aplicadas, ejecutar por separado con psql -X -v ON_ERROR_STOP=1 -f cada uno de tests/offline-integration-dev.sql, tests/offline-journal.sql y tests/offline-stress.sql. No ejecutar en producción. Cada prueba crea usuarios y negocio sintéticos y termina en ROLLBACK. Las dos últimas modifican la política en su transacción. Evitar concurrencia con pruebas de configuración.

## Resultados observados

- 23 pruebas locales offline aprobadas. GitHub Actions, ejecución 49676568186, 144 pruebas Node aprobadas y trabajo SQL aprobado.
- Protocolo anterior en DEV aprobado, incluidas guardas de inventario y caja, repetición, cancelación y liberación.
- Protocolo 2 en DEV aprobado. Apertura repetida, descarte con solicitud tardía, manipulación de precio, salto de secuencia, manifiesto parcial, reintento de cierre y desactivación de nuevas autorizaciones. Se vendió a 15 con precio posterior 18 y se rechazó precio enviado de 10.
- Estrés SQL en DEV aprobado. 1,000 operaciones de una pieza y 1,000 reintentos, 1,000 UUID y filas de venta, 1,000 movimientos de salida por 1,000 unidades. Efectivo neto 15,000 MXN, fondo 100, esperado 15,100, costo 5,000, utilidad bruta 10,000. El lote corre en una transacción sintética. No mide rendimiento de 1,000 escrituras cifradas ni fallos de transporte entre transacciones independientes.
- Chromium en CI, ejecución 49676099853. Pasó el paso específico de recarga offline, suspensión y reanudación, aborto de transacción IndexedDB, dos pestañas, reinicio real con origen apagado, arranque en /ventas, lectura del respaldo y rechazo de escritor obsoleto. Usa bóveda y servidor local sintéticos. El trabajo completo de esa ejecución falló después en selectores de reportes.
- Preview DEV. Se observó la confirmación de caché en Chrome y el identificador del proyecto DEV en los recursos publicados. No se realizó venta comercial ni se usó identidad real para probar cobros.

## Pruebas pendientes para aceptación

Completar una venta con un usuario de QA desde la preview hasta Supabase, verificar sesión expirada, almacenamiento lleno físico, cambio de versión durante cobro, revocación, cambios de sucursal y caja, presión de 1,000 registros en IndexedDB, caídas entre commits, pérdida de equipo y respaldo antiguo. Probar cada operación ampliada, concurrencia móvil y Mercado Pago en sandbox antes de liberar. No extrapolar la prueba SQL a una certificación de todo el POS.

## Validación de la ruta de actualización y persistencia

- La ejecución 49678899240 completó las pruebas Node, navegador y SQL con la migración del escritor original, la tabla de pilotos y la autorización por sucursal. La preview 88231784 respondió HTTP 200 y sirvió el control offline_pilot_enabled con la URL de DEV.
- La ejecución 49679082762, trabajo 153023245365, verificó 1,000 ventas generadas por recordCash en Chromium sin red y persistidas una por una en la bóveda cifrada de IndexedDB. Se recargó la página, se enviaron las ventas a un PostgreSQL desechable, se descartaron los primeros 1,000 acuses y se repitieron todas las solicitudes en transacciones independientes. Se validó cada acuse de reintento con reconcileOne y se persistió el resultado. El manifiesto de cierre coincidió. El arqueo arrojó 15,100 MXN con fondo de 100. Se verificaron 1,000 ventas, 1,000 UUID distintos y 1,000 movimientos de salida.
- Esta prueba conecta los módulos de la terminal y PostgreSQL mediante psql en CI. No automatiza 1,000 clics ni emplea la sesión web de un cajero real o la red externa de Supabase. La prueba solo admite GitHub Actions y la base local pos_test. No ejecutar contra comercios.
