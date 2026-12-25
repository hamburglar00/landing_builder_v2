# Recuperación de recargas con primera compra sin fecha

## Lote 6.4 de Builder

La regla sustituye el cierre a las dos horas para las recargas de WhatsApp y Atrio con ventana de envío por días o por calendario. Si falta la fecha verificable de la primera compra, se respeta el recorrido y se vuelve a consultar. La edad se cuenta desde el evento original de la recarga. Para registros antiguos sin esa hora se toma la fecha de registro.

| Edad de la recarga | Próxima consulta |
| --- | --- |
| Menos de 2 horas | Siguiente pasada del cron |
| Desde 2 hasta menos de 6 horas | En 30 minutos |
| Desde 6 hasta menos de 24 horas | En 2 horas |
| Desde 1 hasta menos de 3 días | En 6 horas |
| Desde 3 hasta menos de 7 días | En 12 horas, con tope al séptimo día |
| 7 días cumplidos | Cierre con `skipped_repeat_missing_first_time` si seguía pendiente de fecha |

La selección aplica ambas agendas antes de limitar el lote a 100 filas. Las consultas de fecha no consumen reservas de envío. Cuando aparece la primera compra se comparan ambas fechas originales y se conserva la identidad del evento. Se mantienen los controles de titular, jugador, moneda, gerencia y promoción. Las compras cerradas previamente permanecen cerradas.

La fuente es `supabase/functions/conversions/shared.ts`. NexoBet tiene su propia resolución por cuenta verificada y sus propias tablas. El módulo visual de Builder que usa NexoBet no incluye estos archivos. No cambia el procesamiento del dinero.

## Lote 13 de Builder

En `13eddf21`, el envío inicial y el cron registran `retry_at` únicamente cuando la escritura devuelve el identificador de la recarga. Si otro proceso ya cambió la agenda, su actualización prevalece. Al vencer los siete días se mantiene el estado `skipped_repeat_missing_first_time` y se informa que venció el plazo. Ese cierre puede ejecutarse sin una consulta final a la fecha de la primera compra. Cuando la propia recarga carece de una hora válida y de una fecha de registro utilizable, se informa esa condición por separado.

Se reprodujo la pérdida de la escritura condicional en el emisor inicial y entre dos cron simultáneos. Se probó que solo queda un registro por fecha efectivamente guardada y que una recarga recuperada conserva el identificador y la hora del evento. También se hizo reaparecer la primera compra antes del vencimiento, con la configuración del píxel ausente al cierre. Se comprobó que el motivo es el plazo vencido. Las pruebas usaron datos locales y Meta simulado.

## Publicación pendiente

Aplicar primero `20261225010000_repeat_purchase_anchor_recovery.sql` en Builder y luego publicar juntas las funciones `conversions` y `retry-failed-conversions`. Si se revierte el código, conservar la columna hasta que ambos despliegues dejen de consultarla. La versión anterior vuelve a cerrar pendientes después de dos horas.

## Verificación local

- `deno test --cached-only supabase/functions/conversions/shared_test.ts` verifica los límites de la agenda.
- `node scripts/check-journey-context-isolation.mjs` comprueba el envío inicial, los reintentos y el vencimiento con entregas simuladas.
- `node scripts/check-atrio-purchase-delivery.mjs --postgres` usa PostgreSQL y PostgREST aislados. Cubre una reserva concurrente, un proceso interrumpido, un acuse tardío y 120 esperas delante de una recarga disponible.
- Se probaron los scripts de recibos de Meta, ingestión diferida, fecha original y origen de la compra sin solicitudes reales a Meta.
- En el lote 13 pasaron 76 escenarios de aislamiento y 66 de acuses, los 29 casos de Deno de `shared_test.ts` y los dos pasos de reintentos de WhatsApp de `mkt_whatsapp_username_meta_test.ts`. Pasaron las pruebas de PostgreSQL y PostgREST aislados, la verificación de tipos de las dos funciones, la política de la landing, el origen y la fecha original de Purchase.
- El módulo fijado de NexoBet pasó la verificación interna de sus 28 archivos. El contraste con las fuentes actuales de Builder detectó una diferencia previa en la etiqueta de Ganamos de T9. Queda fuera del lote de agendas.
