# Experiencia móvil del POS web

Cambios de presentación exclusivos para pantallas de hasta 767 px. No se modifican API, autenticación, permisos, consultas, ni estilos preexistentes de escritorio. Los nuevos elementos de navegación se ocultan fuera del breakpoint. Se mantienen las tablas semánticas con desplazamiento localizado, en vez de eliminar columnas.

## Validación antes de publicar
- Ejecutar npm test y la regresión de navegador del repositorio; verificar el build de Next.js.
- Revisar a 320, 375, 390, 430, 767, 768, 1024 y 1440 px en modo claro y oscuro; comparar escritorio contra main.
- En Safari iOS y Chrome Android comprobar teclado, orientación, barras del navegador, áreas seguras, zoom de texto, foco, navegación y cierre de modales.
- Recorrer login/registro/recuperación, ventas/carrito/cobro/ticket, caja e historiales, inventario/conciliaciones, compras, transferencias, movimientos, promociones, CRM y sus formularios, presupuesto/metas/tarjetas/historial, configuración/pagos/tickets, empleados, dispositivos, sucursales, planes, administración SaaS y CRM de plataforma. Comprobar que no se pierdan datos, acciones ni permisos.
- En formularios largos comprobar que las acciones finales sean alcanzables desplazando el contenido con teclado abierto. En tablas comprobar todas las columnas y controles.

No promover a producción hasta completar la revisión visual en dispositivos reales y las pruebas de escritorio.
