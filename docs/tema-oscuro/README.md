# Tema oscuro de Mi Negocio

El atributo `data-theme="dark"` en el documento activa la paleta. La configuración de Claro, Oscuro y Automático sigue usando el selector existente. Las utilidades de Tailwind, la navegación y Mi Presupuesto comparten los tokens definidos en `app/globals.css`.

| Uso | Token | Valor |
| --- | --- | --- |
| Fondo de página | `--background` | `#0D1110` |
| Tarjetas, navegación y diálogos | `--pos-surface` | `#161C19` |
| Controles secundarios y contenedores de iconos | `--pos-secondary` | `#1F2924` |
| Superficie bajo el puntero | `--pos-hover` | `#26332C` |
| Bordes y separadores | `--pos-border` | `#2B3831` |
| Texto e importes | `--foreground` | `#F4F6F5` |
| Etiquetas y texto secundario | `--pos-muted` | `#A1ADA6` |
| Marca y acción principal | `--pos-primary` | `#22C55E` |
| Acción principal bajo el puntero | `--pos-primary-hover` | `#16A34A` |
| Texto sobre la acción principal | `--pos-primary-text` | `#052E16` |
| Fondo de selección | `--pos-primary-soft` | `#123322` |
| Iconos y foco de teclado | `--pos-accent` | `#86EFAC` |
| Éxito y resultados positivos | `--pos-success` | `#4ADE80` |
| Advertencia | `--pos-warning` | `#FBBF24` |
| Error y pérdida | `--pos-error` | `#F87171` |
| Información | `--pos-info` | `#60A5FA` |
| Fondo de acción destructiva | `--pos-danger-surface` | `#351C20` |
| Fondo detrás de un diálogo | `--pos-overlay` | `rgba(0, 0, 0, 0.65)` |

Los importes usan cifras tabulares. La utilidad bruta conserva el signo y presenta cero en color de texto. Las acciones rápidas usan trazos Lucide de 20 px con grosor de 1.75. Los iconos heredan el color del control. Las tarjetas bancarias y las metas conservan las elecciones de personalización del usuario.

## Contraste

| Par medido | Relación |
| --- | ---: |
| Texto sobre tarjeta | 15.93:1 |
| Texto secundario sobre tarjeta | 7.45:1 |
| Texto sobre botón primario | 6.54:1 |
| Texto sobre botón primario bajo el puntero | 4.52:1 |
| Texto de navegación sobre selección | 6.05:1 |
| Texto destructivo sobre su fondo | 5.67:1 |
| Foco sobre superficie hover | 9.39:1 |

El borde discreto tiene un contraste de 1.41:1 sobre una tarjeta. Sirve para separar superficies. Los campos utilizan el tono de texto secundario para el contorno y el foco añade un anillo de 2 px. La sección activa se identifica también por una línea vertical y por su estado accesible.

## Comparación visual

Las capturas corresponden al mismo entorno local de pruebas, con sesión aislada y sin operaciones registradas. De izquierda a derecha se muestran la versión de partida y el rediseño.

![Panel de ventas, Mi Presupuesto y Configuración antes y después](comparativa.webp)
