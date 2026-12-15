# Mi Presupuesto · validación previa a producción

La versión requiere las tres migraciones de diciembre de 2026 terminadas en
`personal_budget_ledger`, `personal_budget_reports` y `personal_budget_session_guard`, en ese orden.
Cada archivo se ejecuta en una transacción. El punto de partida incluye los catálogos de tarjetas
y metas ya existentes en producción. Para una base vacía de pruebas,
`python3 scripts/budget-baseline.py` genera ese punto de partida desde las migraciones históricas
y el fragmento recuperado en `sql/dev/personal_budget_catalogs.sql`. El script rechaza bases que
ya tengan tablas del módulo.

## Contrato

- Un asiento en `personal_entries` contiene ambas cuentas. Un traspaso acredita el destino y
  reduce el origen por el mismo importe. La operación estructurada prevalece sobre la categoría.
  Los abonos históricos sin origen reducen deuda, quedan sin conciliar y nunca generan un cargo
  supuesto en efectivo. Las fechas civiles corresponden a Ciudad de México.
- La vista `personal_ledger` utiliza los permisos de quien consulta y clasifica sin reescribir el
  historial. Los informes excluyen reversiones y movimientos programados. El saldo libre incluye
  efectivo y débito después de reservar ahorro. El patrimonio incorpora el ahorro, los saldos a
  favor y la deuda, también de tarjetas archivadas. Crédito disponible y dinero libre son distintos.
- El cliente envía una clave por intención. El servidor conserva propietario, clave, huella y
  recibo. La escritura toma un bloqueo transaccional por propietario. Una edición requiere la
  revisión vigente. Las funciones con privilegios viven en un esquema privado con ruta de búsqueda
  vacía y toman al propietario de la sesión. No exponer ese esquema en PostgREST.
- El resumen combina agregados diarios del periodo, mes y últimos siete días. El historial se pide
  al abrirlo, 25 filas más un indicador de continuación. Los pagos se asignan primero a los cargos
  más antiguos. Las estimaciones dependen de los datos registrados y no confirman importes bancarios.
- La bitácora conserva importes, referencias, revisión, estado y fecha, sin conceptos, nombres
  ni información bancaria descriptiva. Las reversiones tienen una acción propia y pueden restaurarse.
  Antes de producción se debe aprobar el plazo de retención de bitácora después de una baja de usuario.

## Pruebas

Usar Node 24, PostgreSQL 18 con `initdb` y `pg_ctl` en PATH, Python 3 y Chromium. El
ensayo local necesita los puertos 3100 y 55517 libres, en un entorno de pruebas aislado.
La aplicación se compila con configuración sintética. El navegador intercepta la autenticación
y conecta las RPC de presupuesto con PostgreSQL desechable. El script imprime dónde deja las capturas.

```bash
npm ci
npm test
npm run lint
npx eslint app/mi-presupuesto tests/budget*.mjs scripts/test-budget-browser.mjs scripts/test-pos-browser.mjs
export NEXT_PUBLIC_SUPABASE_URL=https://pos-qa.example.test
export NEXT_PUBLIC_SUPABASE_ANON_KEY=synthetic-test-only-key
export SUPABASE_SERVICE_ROLE_KEY=synthetic-server-only-fixture
npm run build
npx tsc --noEmit
export BUDGET_TEST_TOOLS="$(mktemp -d)"
npm install --prefix "$BUDGET_TEST_TOOLS" --no-save pg@8.23.1 playwright-core@1.66.0
export PW_EXECUTABLE="$(command -v chromium)"
bash scripts/test-budget-local.sh
```

Por separado, en DEV con el esquema ya aplicado, ejecutar `sql/test/personal_budget.sql`
con parada en el primer error. Los dos usuarios de prueba y todos los movimientos quedan
dentro de una transacción con rollback. No ejecutar datos sintéticos en producción.

## Condiciones de entrega y recuperación

1. No promover el Preview de DEV con sus variables. Verificar el proyecto de destino, el
   respaldo restaurable y un ensayo en otro entorno. Aprobar las migraciones y resolver los
   controles pendientes del repositorio antes de cualquier cambio en producción.
2. Coordinar una ventana de mantenimiento exclusiva del módulo. Las versiones antiguas
   escriben directamente y pierden ese permiso con la migración. Antes de abrir las escrituras,
   comprobar los contratos de lectura y escritura, las políticas y el despliegue compatible.
3. Si falla una transacción, conservar su error y comprobar el catálogo antes de reintentar.
   Si una migración anterior ya se confirmó, mantener el módulo sin escrituras. Usar una
   migración correctiva revisada y un frontend compatible. Una reversión aislada del frontend
   anterior no recupera las escrituras.
4. Tras movimientos nuevos, conservar las solicitudes y bitácora. Conciliar por propietario,
   identificador y revisión en un entorno de recuperación con acceso restringido.
   Corregir movimientos individuales mediante reversión o restauración. No truncar tablas,
   restaurar toda la instancia en sitio ni desactivar RLS. Volver a probar antes de reabrir.
