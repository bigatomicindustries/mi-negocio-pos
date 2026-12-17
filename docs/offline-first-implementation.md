# Implementación y riesgos pendientes

Rama feature/offline-first-pos, PR 125. Base 6579aa64. El primer incremento conserva el flujo de contingencia y el módulo de ventas conectado.

|Componente|Responsabilidad|
|---|---|
|public/offline-terminal/core.mjs|Intención, cifrado, escritura con revisión, cola y manifiesto. Las ventas v1 conservan su formato de reintento.|
|public/offline-terminal/terminal.mjs|Desbloqueo, carrito, código de barras, suspensión, venta e impresión.|
|public/ventas-sw.js y public/offline-terminal/sw.js|Dos ámbitos independientes con cinco activos explícitos por caché.|
|app/ventas/OfflineSales.tsx|Abre la terminal dentro de /ventas. No convierte automáticamente un cobro conectado en uno local.|
|app/contingencia/page.jsx|Identidad remota por RPC, preparación, estado, lotes, revisión y cierre.|
|supabase/migrations/20261215193000_offline_journal.sql|Protocolo 2 optativo sobre offline_pos_v1. El ejecutor de Supabase lo registró en DEV como 20261215233336 offline_journal. No reaplicar por diferencia de fecha.|

## Informe de seguridad

En DEV se verificó que offline_sessions, offline_stock, offline_events, offline_policy y offline_abandoned tienen RLS y que authenticated carece de SELECT directo. Las funciones offline_post y offline_write no conceden EXECUTE a anon ni a authenticated. La entrada pública exige usuario, negocio, sucursal y rol. Las funciones revisadas usan search_path vacío. El control de precio y secuencia reside en PostgreSQL. El cliente no autoriza tarjetas ni crea pagos externos offline.

La frase local protege confidencialidad e integridad del archivo cifrado. Una persona que conoce la frase y controla el navegador podría modificar datos locales. El servidor no puede certificar la hora real de una venta aislada. Se detecta retroceso respecto de la última captura persistida. No se garantiza resistencia a clonación, extracción con sesión abierta o retroceso conjunto de reloj y bóveda. El usuario debe bloquear también la página de conciliación. Los reintentos no sustituyen la revisión humana ante discrepancias.

## Informe de integridad

Una sesión v2 sin promociones conserva el precio reservado. Se exige caja original, producto por pieza y cantidad disponible. El asiento de efectivo local se deriva del recibido menos el cambio. Se concilia mediante las ventas del arqueo existente sin crear una segunda entrada manual. El coste es el del producto al contabilizar. La fecha contable corresponde a conciliación. Comprobar con contabilidad la política de costo e impuestos antes del piloto.

Los auxiliares SQL especializados se congelan al instalar. Revisar las diferencias en cada migración de ventas, especialmente controles financieros, redondeos, promociones y pagos. No omitir la comprobación de huellas si cambia el esquema.

## Dependencias antes de ampliar

- Delegar sesiones de caja y permisos por dispositivo, asegurar revocación y definir la autoridad local para devoluciones, compras y movimientos. La sesión offline actual exige una caja abierta en línea.
- Validar paridad de cotización por peso, impuestos, descuentos y promociones vigentes con PostgreSQL. Hasta entonces quedan fuera del catálogo autorizado.
- Diseñar reservas por terminal y probar transferencias, compras, ajustes, cambios de unidad, móvil y cierres concurrentes. La autorización exclusiva por sucursal sigue siendo necesaria.
- Validar restauración completa y el traspaso entre dispositivos. Completar auditoría independiente de seguridad y pagos. No usar esta rama para operaciones comerciales.
