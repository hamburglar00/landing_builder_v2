# Cómo aprobar y cerrar una etapa

Este procedimiento aplica a Builder, Landing Clásica, Atrio, NexoBet, los cuatro gateways, API2 y Panel3. El comportamiento vigente se consulta en [Decisiones aprobadas](DECISIONES_APROBADAS_ATRIO_TEMPLATE7_GATEWAYS.md). Las pruebas del ingreso y chat se registran en [Validación de T9 y gateways](validation/LOTE_T9_20261130.md).

## De la decisión al cierre

1. **Definir el resultado antes del cambio.** Escribir qué verá o podrá hacer el usuario, en qué pantallas, estados, dispositivos y productos. Dejar ejemplos, criterios verificables y una referencia visual cuando importa la UI. Consultar las decisiones anteriores. Si la nueva aprobación cambia una regla, dejar explícito cuál sustituye y desde qué versión.
2. **Fijar la base.** Identificar el commit publicado y el despliegue de cada producto afectado. Partir de la rama de referencia sincronizada con producción. Abrir una rama temporal para el cambio cuando haga falta. Para un lote que cruza repositorios, registrar todos los commits y su orden de publicación en una misma ficha.
3. **Implementar y comprobar en cambios pequeños.** Mantener un flujo común y limitar los adaptadores a diferencias reales de cada casino. Si se corrige una regresión, reproducirla primero con una prueba. Revisar el SDK compartido y el Worker de Ganamos+ cuando corresponda. Un commit debe poder revisarse y revertirse por sí mismo siempre que lo permitan las dependencias. Las migraciones se revisan por separado y se documenta cómo publicar y recuperar el servicio.
4. **Aprobar sobre una versión identificada.** Correr la prueba del cambio y las regresiones de las reglas relacionadas. Para UI, guardar capturas del mismo estado y tamaño antes y después. Si cambia el comportamiento móvil nativo, usar un teléfono real. Registrar «Aprobado», «Falló» o «Pendiente» por caso. Indicar quién aprobó la UI o el flujo y contra qué commit. Una aprobación de la propuesta autoriza implementarla. La aprobación del resultado se registra cuando se ve y se prueba.
5. **Publicar y cerrar.** Integrar la versión aprobada en la rama de producción, aplicar las migraciones del lote cuando corresponda y verificar el despliegue en los dominios reales. Confirmar los recorridos afectados. Si todavía falta probar un entorno obligatorio, dejar el caso pendiente con su responsable y el motivo. En un lote cerrado, el registro debe permitir reconstruir qué versión probar y a cuál volver.

## Lo que debemos proteger en ingreso, chat y juegos

| Regla observable | Qué tiene que probarse |
| --- | --- |
| Formulario de landing | El CTA vacío enfoca el nombre. «Ir» envía como el CTA y crea una sola cuenta. El teclado deja el CTA visible. El formulario conserva la decisión de no enfocar el nombre al abrir la página. |
| Pase al navegador | En modo manual, preparar la sesión mientras se muestran las credenciales. «Continuar» intenta abrir el navegador desde ese toque. Al aceptar, abrir la misma cuenta y el mismo chat. La guía aparece si se cancela o el salto falla, sin superponerse al aviso nativo. Conservar «Copiar enlace» y «Continuar acá». |
| Chat y casino | El jugador puede usar el chat y copiar el CBU. La burbuja aparece en el inicio del casino, se oculta dentro del juego y reaparece al volver al inicio. Probar dos o tres juegos por proveedor en cada casino, en Android e iPhone físicos, y cubrir las distintas rutas de lanzamiento. Si hay menos de dos títulos, registrar y probar los disponibles. Esperar hasta que se vea el tablero completo y comprobar que un control responda, por ejemplo cambiar el importe de la apuesta. Si hay modo demo, comprobar un giro. Registrar por separado la llegada al lanzador, la carga completa, el control probado y la burbuja. |
| Archivos y continuidad | Elegir una imagen o PDF de prueba desde la galería, confirmar una sola recepción y volver al mismo chat al regresar de segundo plano. Probar dentro de Facebook, en el navegador externo y desde la app instalada donde corresponda. |
| Instalación y notificaciones | Validar las instrucciones, posición y estética de cada plataforma. Instalar, abrir desde el ícono, aceptar permiso y recibir una notificación de prueba. Abrir y retomar la misma sesión al salir y volver. |
| Rendimiento | Medir formulario visible, envío, credenciales, inicio del pase, llegada, chat utilizable y CBU copiable. Registrar por separado el tiempo que tarda el jugador en responder. Medir también archivo seleccionado a acuse y toque del juego a pantalla lista. |

## Qué cubre cada entorno

- **Playwright con Chromium y WebKit.** Ejecutar desde Builder `npm --prefix frontend run test:mobile-release`. Cubre escenarios repetibles, recuperación de sesión, archivos controlados y un juego de prueba. El workflow `t9-regression.yml` ejecuta la parte de Builder en GitHub. La suite que necesita varios repositorios se corre desde el workspace hasta que tenga ejecución coordinada en CI.
- **Android físico e iPhone físico.** Confirmar avisos nativos de Facebook, Chrome o Safari real, galería, permisos, instalación, push y regreso de segundo plano. Guardar modelo, versión del sistema, app o navegador, resultado y captura pertinente. BlueStacks complementa Android con otra configuración.
- **Pruebas de fichas.** En el casino publicado, esperar el tablero completo y probar un control que no ejecute una apuesta. Para comprobar el giro y la devolución del saldo, usar modo demo o saldo sin valor real en un entorno de pruebas. Usar archivos de prueba para verificar la subida y conservar capturas sin credenciales ni datos bancarios privados.

## Ficha mínima de cada etapa

| Campo | Qué registrar |
| --- | --- |
| Decisión y alcance | Fecha, comportamiento aprobado, productos y excepciones de proveedor |
| Versión y dependencias | Rama, commit por proyecto, despliegue anterior, migraciones y orden de publicación |
| Pruebas y evidencias | Escenario, dispositivo, estado, captura o traza y tiempos antes/después cuando correspondan |
| Aprobación y salida | Quién aprobó, versión aprobada, confirmación en producción, pendientes y versión de reversión |
