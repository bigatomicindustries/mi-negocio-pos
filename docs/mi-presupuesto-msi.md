# MSI (propuesta de integración)
- Una compra nueva registra el importe original una sola vez. Un plan importado registra exclusivamente el saldo pendiente como ajuste inicial, no gasto histórico. El usuario debe verificar que no esté incluido en el saldo inicial.
- Se conserva el día de corte/pago del plan al registrarlo. Fecha de corte configurable para reflejar el procesamiento real del emisor; vencimientos por mes natural, con ajuste de días en meses cortos.
- Se distribuyen centavos exactos; la última mensualidad absorbe el resto. Los abonos se asignan de forma estimada por antigüedad de corte. Los abonos anticipados pueden reducir mensualidades futuras en el modelo; el banco puede aplicar otro criterio.
- Un plan se revierte/restaura como una unidad. No se edita importe o plazo sobre un asiento ya registrado; para corregir, revisar primero abonos y revertir/recrear. Los estados de cuenta manuales sustituyen la estimación del mes, no se suman a ella.
- Antes de publicar: probar migración en DEV, pruebas unitarias y navegador, permisos, restauración y conciliación, respaldos y variables de Vercel; no promover preview con base DEV.

- El detalle de cada tarjeta muestra la estimación del próximo vencimiento aunque pertenezca a otro mes. El indicador global conserva el mes natural. El fixture SQL `sql/test/personal_budget_msi.sql` se ejecuta solo en una base desechable.
