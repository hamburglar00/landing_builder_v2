# Historial de incidentes y regresiones

Este registro se consulta al recibir un reporte y se actualiza con cada hallazgo, cambio o verificación del mismo incidente. Las decisiones de producto vigentes están en [Decisiones aprobadas](DECISIONES_APROBADAS_ATRIO_TEMPLATE7_GATEWAYS.md). Los criterios de aprobación y publicación están en [Cierre de etapas](CIERRE_DE_ETAPAS.md).

## Procedimiento ante un reporte nuevo

1. Buscar por producto, recorrido, error, endpoint o síntoma. Si hay una ficha previa, sumar el nuevo hallazgo ahí con su fecha. Conservar las pruebas y versiones anteriores.
2. Identificar la versión que está sirviendo el dominio y comprobar si la solución registrada está presente. Comparar el código, los recursos desplegados y la configuración que interviene. Registrar por separado un cambio local, uno en remoto y uno publicado.
3. Si falta la solución, buscar el primer commit, despliegue o cambio de configuración que la quitó. Si la solución sigue aplicada, reproducir el problema y comparar navegador, versión, cuenta, juego y respuestas del proveedor. Si falta evidencia para fechar la regresión, registrar el último éxito y el primer fallo conocidos.
4. Agregar o actualizar la prueba que cubre el fallo. Registrar corrección, commit, entorno, publicación y resultado del retest. Mantener abierta cualquier combinación que aún no se haya probado físicamente.

Cada ficha conserva síntomas, fecha, evidencia, última versión confirmada, causa comprobada o hipótesis, corrección y pruebas pendientes. Usar hora argentina. El éxito de un slot o un navegador aplica al caso probado.

Para errores entre servicios, guardar el código y el mensaje del cuerpo de la respuesta junto con la operación, el estado HTTP, el entorno y la referencia de la solicitud cuando esté disponible. Quitar credenciales, cookies, tokens, datos personales y enlaces de acceso antes de escribir el log. Si el proveedor no envía un cuerpo aprovechable, dejar registrado por qué. Este criterio aplica a los proyectos del workspace.

## Builder — diagnóstico de reintentos de recargas

**25/12/2026, Argentina.** En la versión local `d510efdb`, la agenda de `bcafe90d` podía registrar una próxima consulta que una escritura condicional no había guardado. Al vencer los siete días, la observación afirmaba que seguía faltando la fecha de la primera compra aun si ya estaba disponible. Se reprodujeron ambos casos en las funciones de Builder con datos sintéticos. Esa agenda todavía no forma parte de la referencia local de `origin/main` en `500c5013`. No se consultó producción.

El cambio local `13eddf21` comprueba el identificador de la fila actualizada antes de registrar la agenda en el envío inicial y en el cron. El vencimiento indica que terminó el plazo de envío. Se conservaron los estados y el límite de siete días. La [ficha del lote 13](validation/repeat-anchor-recovery-20261224.md) detalla las pruebas y la publicación pendiente.

## Builder — reintento de Purchase con el píxel de la cuenta

**18/12/2026, Argentina.** La revisión de `27a3f39b` identificó una diferencia cuando el píxel atribuido figuraba en la cuenta y faltaba su fila individual. Se cotejó el código de producción de `conversions` v201 y `retry-failed-conversions` v68. Con datos simulados, el reintento envió una compra de $700 pese al mínimo de $1.200 de la landing. Con otro píxel predeterminado, el envío inicial podía elegir ese otro destino. No se identificó una compra real afectada.

Se conserva el píxel atribuido de la cuenta cuando coincide con la personalización de la landing. Ambos caminos respetan su mínimo, sus reglas de recarga y el interruptor general. `scripts/test-landing-purchase-delivery.mjs` comprueba también el destino de los pedidos a Meta simulados, la ausencia de tipo de compra y el aislamiento de Business Messaging.

## Builder — demora al consultar el historial de Purchase

**11/12/2026, Argentina.** La cola recibió la compra de la conversión #161185 a las 22:54 y la completó a las 23:04 en el cuarto intento. En los primeros tres intentos la consulta `purchase_account_history` agotó el tiempo de ejecución.

**Medición en producción.** Se ejecutó `EXPLAIN (ANALYZE, BUFFERS)` en transacciones de solo lectura, con plan genérico y los argumentos de la compra #161185. La RPC vigente y el cuerpo SQL anterior por separado agotaron el límite de 2.500 ms. El `EXPLAIN` sin ejecución del cuerpo anterior mostró un acceso por índice que acotaba la búsqueda solo por workspace. El cuerpo optimizado devolvió una fila en 14,2 ms de ejecución y 20,5 ms de planificación. Usó `idx_conversions_purchase_player_username` e `idx_conversions_phone`, con 22 bloques en caché y 5 leídos. La rama de teléfono descartó 16 filas. La prueba reproduce el costo de la lectura por separado del trigger de escritura y sus bloqueos consultivos. La causa exacta de cada vencimiento histórico sigue sin determinarse.

La migración `20261212023526_optimize_purchase_account_history_lookup` separa la búsqueda por usuario del casino de la búsqueda por teléfono que recupera compras históricas. Ambas usan índices existentes. La clasificación por campaña, el alcance por workspace, moneda y gerencia y los permisos de ejecución se conservan. La prueba de PostgreSQL compara los resultados de la función anterior y la nueva, incluidas las coincidencias históricas sin usuario, y comprueba los dos índices con parámetros. La migración se aplicó en producción. Se verificó la versión registrada, el uso de las dos ramas en la función y la conservación de los permisos de ejecución.

**Entrega de usuario en esa misma fila.** En #161185, Builder registró el pedido de usuario a las 22:49 y la compra. El píxel tenía el pedido de usuario sin evento asignado y la entrega configurada como `InitiateCheckout`. Al verificar el recorrido no había fecha ni traza de usuario enviado. La creación de la cuenta avisa al cajero por Telegram. El hito de entrega requiere que el bot observe el mensaje saliente de WhatsApp y lo vincule con el mismo recorrido. Una entrega posterior a la compra conserva la hora real del mensaje. En la simulación con esta configuración se muestra «Usuario enviado» y «omitido · origen no Meta Ads» para `InitiateCheckout`, mientras `Purchase` conserva la etapa principal. La simulación comprueba la proyección de la tabla. La verificación en producción se hizo en modo lectura.

## Builder y Clásica — alta confirmada sin InitiateCheckout

**11/12/2026, Argentina.** Las conversiones #161410 y #161482 tenían alta confirmada, origen Meta Ads y el envío de InitiateCheckout habilitado. El trabajador usaba el origen interno de la preparación y el despachador salía antes de reservar la traza. En #161410 Atrio recibió el saludo automático. En #161482 también registró el primer mensaje humano en su hito independiente.

La preparación conserva el origen público de Builder o Clásica en el pase cifrado y el trabajador lo restituye antes de confirmar el alta. La revisión de Claude detectó que también se perdían el agente del navegador y la IP para CAPI. Se conservan dentro del pase cifrado y la prueba verifica el JSON de envío. El evento sigue sujeto al píxel, al filtro publicitario y al registro único por cuenta. El flujo legado admite pases anteriores. Landing Clásica usa el emisor compartido. Los gateways siguen transportando el pase opaco. La prueba reproduce el fallo anterior y comprueba la reserva y el envío simulado con la URL pública de ambos motores. El escenario del alta adelantada verifica una sola medición al retomar el mismo intento.

Pasaron 226 pruebas focalizadas de Builder, TypeScript y 242 pruebas de preparación entre los cuatro gateways. La corrida ampliada encontró seis fallos en las pruebas de instrumentación, restauración del formulario y comprobación de texto del código de alta. Los seis se reprodujeron antes del cambio en la rama de referencia.

**Publicación.** Builder `51db56b0` y Landing Clásica `16b07c2` quedaron en producción. El lote aislado desde `main` pasó 95 pruebas focalizadas en preparación, el emisor de Clásica, seguimiento CAPI y la tabla de conversiones. También se verificaron TypeScript, la generación del bundle de Clásica y los 28 archivos compartidos con NexoBet. [Despliegue de Builder](https://vercel.com/juanclouds-projects/landing-builder-v2-k259/DrEqYP4zFnvMsCFHDLHaFpoUKpAN) · [Despliegue de Clásica](https://vercel.com/juanclouds-projects/public-landing-bl/FMPLHqVJjciJn1mgt4Y2hd55qrPt)

**Recuperación histórica.** El backfill se limitó a #161410 y #161482. Para cada conversión se comprobó un único registro de alta con el mismo workspace, landing y código de promoción. Se verificaron el origen Meta Ads, el píxel original y la configuración vigente del envío. Se tomó `conversion_account_registrations.created_at` en segundos Unix y se calculó el ID igual que en el emisor normal, con SHA-256 de `user_id:InitiateCheckout::provider_account_id`. Antes del envío CAPI se reservó la traza por ese ID con inserción que ignora duplicados. Se envió solo si la reserva fue nueva. La solicitud usó la URL pública y los datos del navegador guardados en el CTA. No se incluyó la IP histórica porque faltaba evidencia para verificarla.

| Conversión | Alta original en Argentina | `event_time` | `event_id` |
| --- | --- | --- | --- |
| #161410 | 11/12/2026 21:17:13 | `1797034633` | `c8e1020aff5346ce195917f7ce33276df35307eafa2d4b631eaf0d8bf82d2394` |
| #161482 | 11/12/2026 21:58:29 | `1797037109` | `7764136dceb208e66842daaf89af3236d62c86460d3f6813eeb68dec5a786c90` |

Meta respondió HTTP 200 y `events_received = 1` por cada alta. La verificación en producción encontró una sola traza canónica por cuenta, vinculada a su conversión, y confirmó el ID y la hora del cuerpo registrado. La consulta de Conversiones devuelve `InitiateCheckout` como último evento de ambas filas. Una segunda verificación previa al envío encontró las dos trazas en `sent` y descartó reenviarlas.

<details>
<summary>Consulta de verificación en producción (solo lectura)</summary>

```sql
with targets as (
  select c.id as conversion_id, c.internal_id, c.user_id, c.landing_id,
    r.created_at as registered_at,
    encode(sha256(convert_to(c.user_id::text || ':InitiateCheckout::' || r.provider_account_id::text, 'UTF8')), 'hex') as canonical_event_id
  from public.conversions c
  join public.conversion_account_registrations r
    on r.user_id = c.user_id and r.landing_id = c.landing_id and r.promo_code = c.promo_code
  where c.internal_id in (161410, 161482)
)
select t.internal_id, t.canonical_event_id,
  floor(extract(epoch from t.registered_at))::bigint as original_event_time,
  to_char(t.registered_at at time zone 'America/Argentina/Buenos_Aires', 'DD/MM/YYYY HH24:MI:SS') as alta_argentina,
  (select count(*) from targets other where other.internal_id = t.internal_id) as matching_registrations,
  (select count(*) from public.atrio_meta_journey_events e where e.event_id = t.canonical_event_id) as canonical_rows,
  (select count(*) from public.atrio_meta_journey_events e where e.conversion_id = t.conversion_id and e.event_name = 'InitiateCheckout') as linked_rows,
  e.event_time as saved_event_time, (e.request_payload #>> '{data,0,event_id}') = t.canonical_event_id as request_id_matches,
  (e.request_payload #>> '{data,0,event_time}') = e.event_time::text as request_time_matches,
  e.source_milestone, e.delivery_status, e.http_status, e.events_received
from targets t
left join public.atrio_meta_journey_events e on e.event_id = t.canonical_event_id
  and e.user_id = t.user_id and e.landing_id = t.landing_id and e.conversion_id = t.conversion_id
order by t.internal_id;
```

</details>

## Builder — Lead de WhatsApp omitido por origen quedaba en Contact

**11/12/2026, Argentina.** La conversión #161185 guardó el primer mensaje como Lead. El filtro de anuncios de Meta registró la omisión `origin_filtered` y dejó vacío el estado histórico de CAPI para Lead. Desde `bde5b86a`, la tabla descartaba las trazas omitidas al calcular el evento visible y quedaba en Contact.

El cambio local `Restore conversion stages for origin-filtered Meta events` usa el evento asignado registrado en la traza. La fila del caso pasa a Lead en ámbar y el estado CAPI muestra el motivo. Los envíos previos siguen visibles en la columna técnica y los hitos sin evento asignado conservan su estado. La prueba reprodujo Contact antes del cambio y verificó la etapa, el color, el motivo y los datos de entrada después. Pasaron 106 pruebas de conversiones en local.

La verificación posterior confirmó en producción que `read_conversion_capi_traces` entrega las trazas por hora ascendente, con desempate por hito e ID del evento. La prueba local comprueba que un Lead omitido y guardado después de un CompleteRegistration enviado queda antes en la respuesta cuando ocurrió primero. La etapa sigue en CompleteRegistration. Pasaron 107 pruebas de conversiones.

Los hitos con evento asignado avanzan cuando la omisión se debe al filtro de anuncios de Meta. Los hitos omitidos porque se desactivó CAPI o porque falta la configuración del píxel conservan el comportamiento anterior. El detalle técnico usa el motivo de la traza y deja disponible su JSON. La migración `20261211221500` restaura el estado histórico de CAPI del primer Lead si la traza lo acredita y no hay un envío registrado. Conserva la etapa, las fechas y las trazas.

## Builder — recuperación del alta adelantada de Template 9

**10/12/2026, Argentina.** El lote local iniciado en `5d855516` dejaba de entregar la clave si el gateway llegaba más de 15 segundos después de terminar el alta. Un proceso interrumpido también podía conservar la reserva durante 50 segundos, por encima de los 34 segundos de espera del servidor. La migración original reprodujo ambos plazos en PGlite.

La misma migración conserva el resultado cifrado hasta el vencimiento del pase inicial y permite recuperar una reserva 12 segundos después de su última renovación. El gateway genera el enlace de entrada al recibir el resultado. PGlite y la prueba del servidor cubren la llegada a los 125 segundos, un fallo al generar el enlace seguido de un reintento, la renovación y la toma de control de una reserva vencida. Los cuatro gateways aprobaron las pruebas focalizadas de ingreso. El lote sigue local y requiere aplicar la migración antes de habilitar el alta adelantada.

El alta adelantada guarda respuestas exitosas y límites de frecuencia. El gateway descuenta el tiempo ya transcurrido antes de devolver un límite guardado. Si ya venció, vuelve a consultar el límite vigente. Ante un fallo transitorio, el gateway puede retomar el intento sin recibir el error anterior. Los registros de `template9_early_account` relacionan al emisor y al gateway mediante `early_account_attempt_id`. Guardan el modo de resolución y la duración total de cada solicitud sin registrar credenciales ni pases. El ahorro end-to-end se mide al habilitar el recorrido.

## Builder — hito de usuario de WhatsApp rechazado antes de CAPI

**06/12/2026, Argentina.** API2 recibió HTTP 503 de Builder al enviar `PLAYER_USERNAME`. En 24 horas, el receptor registró 5.859 respuestas 503 con `tracking_http_503` distribuidas entre 189 identificadores de evento. La marca `requested` se guardaba antes del fallo. La lectura usada para preparar CAPI pedía `workspace_currency` a `public.conversions`, donde la columna se llama `currency`. En `conversion_inbox` sí existe `workspace_currency`. La consulta fallaba antes de llamar a Meta. La etiqueta `UNKNOWN` proviene del logger y el prefijo `PurchaseTracking` identifica el transporte compartido.

El cambio usa `conversions.currency` para consultar si CAPI está habilitado en la moneda del recorrido. La prueba simula la proyección de columnas de producción, reproduce el fallo anterior y verifica que ARS deshabilitado no envía ni reserva el evento aunque PYG esté habilitado. Si la conversión tiene un código de moneda que Builder no reconoce, se aplica `conversions_config.meta_currency`, como en los otros emisores. También se verifican los tres hitos configurables y la deduplicación del envío. La recepción de compras se verificó por separado y el lote no requiere migraciones.

El commit `27b08574` reutiliza el control común por moneda y registra el tipo de hito y el código de error sin guardar el mensaje del proveedor. La prueba de GitHub Actions ejecutó el receptor firmado contra PostgreSQL y PostgREST en Docker. Confirmó que ARS apagado bloquea CAPI y que, al habilitarlo, dos reintentos sobre el mismo hito reservan un solo evento con acuse simulado de Meta. Los 24 archivos de `conversions` v194 coincidieron con la base `968f653c` antes del despliegue. Los 24 de v195 coincidieron con `5b72bd42` después del despliegue. Builder aceptó dos pedidos reales de usuario con HTTP 200 en la ventana observada. En esa misma ventana quedó pendiente confirmar un acuse real de Meta para ese hito. [Prueba de integración](https://github.com/hamburglar00/landing_builder_v2/actions/runs/47623339088)

## Builder — la prueba general de CAPI usa un esquema incompleto

**06/12/2026, Argentina. Resuelto en la suite.** `scripts/check-workspace-capi.mjs` pasaba los tres primeros escenarios y fallaba al procesar el `LEAD` de PYG. El receptor devolvía HTTP 500 y PostgreSQL informaba `42703` al buscar `conversions.cta_clicked_event_id`. El esquema reducido de `scripts/phase0/handler-schema.mjs` carecía de esa columna, que existe en producción desde la migración `20261114185220`. El fallo se reprodujo en Docker en la base `968f653c` y con el arreglo de hitos. [Diagnóstico en Docker](https://github.com/hamburglar00/landing_builder_v2/actions/runs/47623934401)

La suite aplica las migraciones de hitos, trazas, cola de compras e historial de envíos en su base descartable. El escenario `PURCHASE` comprueba el acuse HTTP 202 y ejecuta el proceso de la cola con Meta simulado. Una compra recibida sin `currency` conserva la moneda del recorrido. Con PYG apagado se guarda la compra y se omite CAPI. Con ARS activo se guarda también el envío en el historial. Pasaron los seis escenarios en PostgreSQL y PostgREST con Docker. [Suite corregida](https://github.com/hamburglar00/landing_builder_v2/actions/runs/47667729070)

La prueba posterior hace que el `PURCHASE` sin `currency` mencione otra landing de la misma cuenta de Builder, configurada en la otra moneda. Con el código de promoción original, la compra actualiza el mismo Lead y conserva su moneda. Se comprobó en ambas direcciones, ARS y PYG. [Verificación de las dos landings](https://github.com/hamburglar00/landing_builder_v2/actions/runs/47668360114)

## Builder — píxel distinto en una landing publicada y recompras entre gerencias

**04/12/2026, Argentina.** A las 21:15, Builder había omitido cinco leads y cinco compras de una cuenta. Su editor y CAPI mostraban el mismo píxel. La configuración publicada conservaba el anterior y el enlace público todavía lo servía. Al guardar el editor a las 21:30, los tres valores coincidieron. Hasta las 21:32 se registraron dos recorridos nuevos con el píxel correcto. La secuencia exacta de acciones que produjo la diferencia inicial quedó sin determinar. Antes de la corrección, cambiar el píxel predeterminado actualizaba `landings.pixel_id` y podía dejar desactualizado `landing_config.tracking.pixelId`. Para diagnosticar una repetición, comparar esos dos campos con el HTML público y con el píxel del contacto. El estado CAPI y el acuse del envío permiten verificar por separado la entrega a Meta.

En otras dos cuentas se encontraron 63 recompras omitidas. En 45, las primeras compras de esos jugadores también carecían de píxel. En una, el píxel anterior ya no estaba configurado. En las otras 17, la primera compra se había enviado, pero la recompra llegó desde otra gerencia y sin código de promoción. En los 17 pares de eventos `player_username` repetía el teléfono, un valor que el emisor histórico usa también en ausencia del nombre real de la cuenta. Esa coincidencia no demuestra qué cuenta del casino recibió ambas cargas. En dos recompras se identificó otro código de promoción para ese mismo teléfono, en cinco hubo señales de visitas posteriores y en diez no se encontró evidencia publicitaria posterior.

**Regla confirmada por el usuario.** Cada cuenta de jugador pertenece a una sola gerencia. Si la carga corresponde a otra gerencia, Builder debe evaluar la atribución de esa cuenta con su propio recorrido. Compartir teléfono, nombre de usuario u operador no habilita heredar la promoción o el píxel de otra gerencia. Si la gerencia informada es errónea, hay que verificar el dato en la operación de origen. El paso del WhatsApp publicitario al de ventas de la misma gerencia puede continuar el recorrido del jugador. Un nuevo código de promoción abre otro recorrido.

**Versión del 04/12/2026.** Builder contaba la primera compra por cuenta del casino y gerencia dentro del mismo cliente y moneda. Esta versión también clasificaba como recompra la primera carga de una promoción posterior de la misma cuenta. La regla vigente se detalla en la corrección del 05/12. En siete de los casos anteriores había señales de otra campaña o visita. Su atribución individual queda sin determinar.

**Protección del píxel.** Integraciones muestra qué landings tienen seleccionado o publicado el píxel que el cliente quiere eliminar. Para liberarlo, el cliente asigna otro píxel en las landings enumeradas y guarda la configuración. Cambiar el píxel predeterminado preserva las selecciones existentes. La base vuelve a comprobar las referencias al borrar, incluso si alguien modificó una landing después de abrir el aviso.

**Pruebas de regresión.** `node scripts/check-journey-context-isolation.mjs` comprueba el conteo, la atribución y el cuerpo del envío simulado. `node scripts/test-purchase-account-history.mjs` comprueba seis compras concurrentes en PostgreSQL. `node --test supabase/tests/landing_pixel_usage.test.mjs` comprueba los permisos y el bloqueo al borrar. El recorrido de navegador está en `frontend/tests/metaPixelConnection.browser.test.mjs`.

**Revisión del 04/12, 22:25 h.** De 88.059 compras con evento registrado, 2 tenían gerencia y un usuario real guardado en la compra, 75.153 tenían gerencia sin ese usuario y 12.904 carecían de gerencia identificada. Se cotejaron los dos usuarios con el mensaje original de su operación. En las 20.340 compras de los últimos 30 días, ninguna reunía ambos datos. Una inscripción posterior en el mismo hilo o una coincidencia de teléfono por sí sola es insuficiente para vincular una carga antigua a una cuenta identificada. El ingreso guarda el usuario que indica la propia compra; la solicitud y el registro conservan sus campos de jugador separados.

En PostgreSQL se reprodujeron seis primeras compras simultáneas para un teléfono sin usuario identificado. La migración `20261205012707` coordina las escrituras por cliente, moneda y teléfono antes de consultar el historial aplicable. La misma prueba devuelve una primera y cinco recompras tanto con gerencia como sin ella, y conserva la regla anterior para una promoción válida de un emisor antiguo. Otras pruebas cubren tres pagos sobre un mismo lead y dos intentos de actualización perdidos: la cola vuelve a procesar la misma operación con un solo envío.

Se comprobaron las asignaciones de las 40 landings productivas. Las 40 tenían un píxel de editor y ninguna dependía exclusivamente de una credencial legada. En las tres sin configuración publicada en JSON, la landing usa su selección guardada. La interfaz también informa el bloqueo si la respuesta de la base llega sin la lista de landings.

**Corrección del 05/12/2026.** Una promoción nueva y verificada abre su propia primera compra para el mismo jugador. Builder vincula las cargas siguientes al recorrido original incluso si se vuelve a usar el código después de participar en otra promoción. Cuando el MKT antiguo informaba el teléfono como usuario, una carga posterior con el nombre real podía aparecer como primera por segunda vez dentro de la gerencia. Se comprobó en API2 la restricción única de jugador por identificador y gerencia y la búsqueda por esos datos al cargar. Builder puede consultar ese historial al recibir el nombre real. La tabla muestra el tipo de compra guardado aunque una observación antigua contenga otra etiqueta. La corrección se aplica a cargas nuevas y no reenvía eventos históricos a Meta.

**Verificación posterior del 05/12/2026.** En el receptor de compras se reprodujo una carga que llegaba sin gerencia, con el mismo teléfono y un usuario distinto del que figuraba en el recorrido anterior. El historial por teléfono permitía contar la carga, pero intentar adjuntarle esa promoción podía provocar un rechazo de la base. El receptor normal y el simplificado comprueban la identidad de la compra y del recorrido antes de tomar sus datos publicitarios. El pago incompatible se registra por separado. La prueba de integración `scripts/test-purchase-receiver-postgres.mjs` usa PostgREST y la migración real de PostgreSQL.

También se reprodujo una compra que llegó tarde con hora anterior a la primera registrada. Con plazo CAPI configurado aparecía como un error de fecha y volvía a la cola. El envío inicial y el reintento ahora la identifican como anterior al plazo. Con plazo ilimitado se evalúan las demás condiciones y se conserva la hora original del pago. El caso se verifica con `node scripts/check-purchase-window-order.mjs`. Los envíos históricos conservan su estado.

**Contexto comercial, implementación local del 05/12/2026.** API2 identifica en los mensajes nuevos la administración y el cliente de PBAdmin que tenía asignado el bot. Builder puede así reconocer a un contacto adquirido por publicidad si cambia de bot o de gerencia. El código de promoción, por sí solo, no prueba que hubo un anuncio. La continuidad de una campaña requiere evidencia del origen y un destino CAPI compatible. Las 63 omisiones auditadas son anteriores a estos datos y permanecen con el resultado documentado.

**Desempeño por gerente, implementación local del 05/12/2026.** En un recorrido publicitario verificado, un pago de un jugador que sigue con el mismo gerente de PBAdmin cuenta como recompra aunque la carga ocurra en otra gerencia. Un código nuevo y verificado inicia otro recorrido. La clasificación guardada alimenta los informes y CAPI. Los informes pueden agrupar por gerente y conservar la gerencia de cada operación. [Decisión, ejemplos y contrato JSON](PBADMIN_RECORRIDOS_Y_CAPI.md)

## Atrio — silencio tras una captura del casino y respuesta adicional al reclamar un bono

**04/12/2026.** El 02/12 a las 00:41, dos imágenes en la misma conversación recibieron el acuse de lectura. API2 identificó ambas como capturas del casino (`casino_game_detected`). Su respuesta histórica pedía datos para retirar y el filtro de Atrio la omitió. El siguiente adjunto de esa conversación sí se procesó como comprobante. La corrección local muestra una indicación para enviar el comprobante correcto cuando el bot vinculado es Full Carga y permite el aviso de comprobante inválido. En el Inbox se consulta la referencia extraída del adjunto para acompañar sus estados.

El 03/12 a las 16:50:38, tocar «Reclamar» guardó el reclamo de promoción. El envío de ese mensaje a API2 como texto del jugador generó una respuesta `bonus_info` a las 16:50:41. La corrección local excluye `promotion_claim` de esa entrega. El asesor conserva el reclamo y su aviso. La prueba reproduce el mismo texto enviado con el botón y escrito por el jugador, incluidos los reintentos.

La prueba de la ruta de mensajes reproduce las dos clasificaciones de API2 para la captura. Comprueba el texto que recibe el jugador en el chat y el cuerpo del aviso push. Cuando hay datos bancarios, el aviso dirige al chat para consultarlos. Las pruebas usan conversaciones y servicios simulados. Queda repetir ambos casos luego de la publicación. Los registros anteriores no establecen la fecha en que comenzó cada comportamiento.

## Atrio — apertura del panel y tarjeta de retiro

**04/12/2026.** Se reportaron unos 15 segundos de pantalla blanca al abrir la app instalada y lentitud en escritorio. El panel calculaba el resumen estadístico incluso cuando abría el Inbox o Usuarios. La corrección local obtiene ese resumen al abrir Datos y permite reutilizar en la PWA los scripts y estilos de Next que el servidor ha marcado como inmutables. Las páginas autenticadas siguen cargándose desde la red.

La vista inicial de Datos conserva «Hoy» y todas las plataformas. Se compararon el resumen anterior y el actual para un asesor, un administrador de equipo y un superadministrador con los mismos datos de prueba. La revisión detectó que en un empate de cantidad de chats el orden podía variar. Se recuperó el orden previo por nombre de asesor.

En Chromium móvil, con una sesión de asesor de prueba y una demora controlada de 1,5 s en la consulta estadística, el panel tardó 2,16 s antes y 1,02 s después en la primera apertura. En escritorio, 2,49 s y 0,90 s. Una ejecución por condición. La verificación pendiente para este reporte es la apertura desde el teléfono original después de publicar.

En el chat, Retirar ya se dibujaba dentro del hilo. Al agregarse siempre al final quedaba por debajo de los mensajes posteriores y los campos podían confundirse con la tarjeta. La corrección conserva su posición cronológica. Las pruebas en Chromium y WebKit ejercitan el borrador, un mensaje posterior, la validación del destino y un único envío explícito en las cuatro marcas.

La revisión reprodujo que una guía para adjuntar un comprobante quedaba oculta mientras Retirar estaba abierto. La guía y las confirmaciones de operación vuelven a estar disponibles y el borrador conserva su contenido al cerrarlas.

## Integración Meta CAPI — prueba de conexión y autocompletado del alta

El 04/12/2026 se reportó que al añadir un píxel aparecían un correo y una contraseña ajenos al formulario. El alta inicializaba ambos campos vacíos. La disposición de los campos permitía al navegador o al gestor de contraseñas interpretarlos como un inicio de sesión. En Builder la edición también carecía de acceso a la prueba disponible en el alta. En NexoBet el control quedaba dentro de las credenciales desplegables.

La corrección local distingue el nombre descriptivo y el token de un usuario y contraseña de acceso. Al abrir o reabrir el alta, ambos empiezan vacíos. La prueba queda visible al pie de los dos modales junto a Cancelar y Guardar. El éxito requiere que Meta confirme el evento de diagnóstico. El resultado o motivo se ve en el modal. Probar credenciales editadas no las guarda.

Se verificaron alta, edición, respuesta tardía, rechazo del token y código de prueba con Meta simulada. La captura del reporte documenta el síntoma original. Queda la comprobación del autocompletado en el perfil de navegador donde apareció.

## Ganamos NET — Pragmatic y regreso al chat en /denis

**Estado al 02/12/2026:** corrección `50f6fbc` incluida en `17de91c`, publicada en `dpl_52eeVYPnKaqYpcCDtibTyyCGftJu`. Retest de Pragmatic en iPhone físico pendiente.

| Fecha | Hallazgo |
| --- | --- |
| 22/11/2026 11:27:12 | Primer 403 encontrado en el historial consultado de Vercel para `/pragmatic/game/link`, en `dpl_Ex8xwLxYfmvKRQCn84HTJbXwvJxh`. |
| 25/11/2026 13:37–13:39 | Tres 403 del mismo endpoint en ese despliegue. |
| 02/12/2026 01:45–01:59 | Más 403 del mismo endpoint, en `dpl_DZGxpToim3afD4ET7w13QK9hi1sJ`, antes de publicar la navegación principal de los slots. |
| 02/12/2026 02:16 | El commit `f7818ff` publicó la navegación principal de juegos de Ganamos NET. El recorrido de Android con 5 Lions Megaways llegó al lanzador. |
| 02/12/2026 14:19–14:20 | Video de iPhone desde Facebook. Safari pasó al chat con CBU. El juego quedó cargando y volvió al catálogo. Los logs de esa franja registran 403 en Pragmatic y en `/gr8/game_link`. |
| 02/12/2026, diagnóstico | En WebKit, el pedido a Pragmatic sin la autenticación que usa el cliente recibió 403, estado `1001` y «Authentication data not provided». Con la misma cuenta y el token de su sesión en el encabezado esperado, el pedido recibió 200 y 5 Lions Megaways llegó al lanzador. Otros intentos volvieron al catálogo incluso con HTTP 200. |

**Qué cambió y qué pudimos fechar.** La evidencia sitúa los 403 al menos desde el 22/11, antes de la publicación de la regla de chat y de la navegación principal del 02/12. La fecha de inicio y un posible cambio del proveedor quedan por determinar. Los logs históricos solo guardan el estado HTTP. El diagnóstico del 02/12 confirma la causa del 403 reproducido con cuerpo de respuesta.

**Corrección.** Desde la sesión autenticada del gateway, completar la autenticación de Pragmatic y abrir directamente el enlace oficial en móvil. Si falla, ofrecer «Volver al inicio» y «Abrir el chat». La compilación y las 640 pruebas pasaron. Queda repetir el fallo en iPhone físico con el mismo recorrido. La alerta de deportes y la lentitud del lobby se siguen por separado. [Evidencia del lote](validation/LOTE_T9_20261130.md#ganamos-net-lanzamiento-de-pragmatic-en-móvil-02122026).

**Retest en Chrome Android físico desde /denis.** El CTA vacío enfocó el nombre. En una ejecución se observaron aproximadamente 6,7 s desde el comienzo del envío de prueba hasta las credenciales, incluido el llenado automático del nombre. La entrada llegó a Ganamos NET con Atrio y la tarjeta bancaria. 5 Lions Megaways abrió el tablero completo en el lanzador nativo tras un HTTP 303 del gateway. El control `+` cambió la apuesta de $100 a $125 con crédito $0. Dentro del juego la burbuja se ocultó. Atrás volvió a `/entry` y el chat quedó disponible. Esta ejecución se hizo en Chrome y no mide el aviso nativo de Facebook ni el tiempo de carga del tablero.

| Juego | Proveedor | Control probado en Chrome Android |
| --- | --- | --- |
| 5 Lions Megaways | Pragmatic Play | Tablero completo y apuesta de $100 a $125. |
| Joker's Jewels | Pragmatic Play | Tablero completo y apuesta de $50 a $60. La ruta del gateway devolvió 303 en 608 ms en esa pasada, antes de cargar el tablero. |
| Tango Joker | 123Slots | Tablero completo y apuesta de $20 a $50. |
| GanaDog | 123Slots | Tablero completo y apuesta de $20 a $50. |
| Gana Volcano | RubyPlay | Tablero completo y apuesta de $100 a $150. |
| Clover Super Pot | Amusnet | Tablero completo y apuesta de $80 a $100. |
| Gana 20 Golden Coins | Amusnet | Tablero completo y apuesta de $300 a $350. El icono de Inicio inició una navegación dentro del dominio del proveedor. Se volvió al lobby mediante la URL del gateway. |

Se usó una cuenta de Denis de saldo $0. Se cambió la selección de apuesta sin hacer giros. 5 Lions Megaways se abrió desde el lobby. Los otros juegos se verificaron al abrir la ruta del juego desde la misma sesión. Queda repetir el toque en el catálogo y el regreso para cada caso. En la pasada de Volcano Rising SE, la página de la ruta acumuló 48,8 s hasta `DOMContentLoaded`. El recurso principal `/assets/index-CbS1Zt70.js` duró 45,4 s y el tablero quedó pendiente en esa pasada.

**Alcance por proveedor.** `50f6fbc` modifica `/pragmatic/game/link` y el lanzamiento móvil de `/slots/pragmatic/…`. `/gr8/game_link` respondió 403 dos veces en la prueba de iPhone y sigue abierto. Tango Joker llegó a su lanzador en WebKit con perfil de iPhone. En Chrome Android físico, al abrir su ruta desde una sesión de Denis, 123Slots mostró el tablero completo y `+` cambió la apuesta de $20 a $50 con saldo $0. El control de inicio del juego no volvió al dominio del gateway en aproximadamente 4 s. Se volvió a Inicio mediante la URL del gateway. La validación completa exige dos o tres títulos por proveedor y plataforma, con tablero, control y regreso al chat. Esa matriz sigue abierta.

### iPhone físico · Volcano Rising desde Facebook

**Grabación `IMG_4805.MP4`, 02/12/2026.** Facebook mostró su aviso nativo en inglés al tocar «Acceder a mi cuenta». Safari abrió la cuenta existente y el chat mostró el CBU. La guía de instalación apareció después de minimizarlo. Los tiempos son aproximados y se leen desde el inicio del video.

| Tramo | Evidencia en la grabación | Tiempo |
| --- | --- | --- |
| Facebook → Safari → CBU | Aviso nativo en 00:16 y tarjeta de Atrio visible en 00:22. | Unos 6 s desde el aviso, incluida la confirmación. |
| Minimizar chat → lobby | Tras minimizar, la burbuja se ve en 00:24. El lobby aparece en 00:48. | Unos 24 s. |
| Tocar Volcano Rising → tablero | La tarjeta se ve en 01:00, la pantalla de Ganamos en 01:02, el lanzador RubyPlay en 01:22 y el tablero en 01:30. | Cerca de 30 s. |
| Volver del juego → lobby | En 01:36 vuelve el gateway. La burbuja ya se ve en 01:38 y el lobby reaparece en 02:06. | Cerca de 30 s para el lobby. |
| Rush Fever 7s Deluxe | El toque ocurre entre 02:22 y 02:24. El lanzador aparece en 02:30 y «Empezar» en 02:34. Luego vuelve al gateway con la tarjeta bancaria. | Unos 10–12 s hasta «Empezar». Tablero pendiente. |

**Producción.** En la franja del primer juego, `/rubiplay/open_session` respondió HTTP 200. El video confirma el tablero de Volcano Rising, con saldo 0, sin burbuja dentro del juego y con la burbuja de nuevo en Inicio. Al regresar de ambos juegos reapareció la pantalla de carga de Ganamos. El reporte de un intento anterior que volvió al lobby con la burbuja oculta queda abierto para correlacionación.

**Comparación de recursos.** Los registros muestran `MISS` para `index-CbS1Zt70.js`, `mobile-BuguJo1m.js`, `SlotRedirect-RZWV8poR.js` y `mobile-khs1IIc-.css`. Al solicitar esos cuatro archivos sin sesión desde el origen de Ganamos NET, el origen devolvió HTML. En la segunda solicitud pública de los mismos nombres en Reganamos, Cloudflare devolvió `HIT` en los cuatro y las cabeceras llegaron en 29–78 ms. El archivo principal tiene 1.109.641 bytes sin comprimir en Reganamos. En una muestra de alta emulada en WebKit desde Windows, Denis dejó ver las credenciales a los 11,6 s y el CBU a los 11,3 s desde «Continuar». Chateamos registró 7,5 s y 19,6 s, respectivamente. Son altas nuevas individuales, separadas del reingreso filmado en iPhone, con la red sin limitar.

**Ajustes locales.** En los cuatro gateways, un reproductor incrustado cuyo contenedor se volvió transparente deja de ocultar la burbuja en Inicio. La suite reproduce la ocultación con el reproductor visible y la recuperación al volver transparente el contenedor. En Ganamos NET, los archivos autenticados de `/assets/` empiezan a enviarse mientras llegan del proveedor y conservan `private, no-store`. Falta medir el resultado publicado en iPhone y volver a medir la proporción de archivos servidos desde caché en cada tramo.

**Validación local.** La prueba nueva falló con el código anterior y pasó con la corrección. Pasaron nueve recorridos emulados de Facebook en los cuatro gateways, tres recorridos adicionales de Ganamos NET sin Facebook, 640 pruebas unitarias de Ganamos NET, el chequeo de tipos y la compilación de producción con dependencias instaladas en una copia limpia. En las pruebas de proxy se comprobó que la respuesta comienza antes de que el origen termine de enviar el archivo y que los encabezados privados se conservan. Commits de la burbuja: Ganamos NET `5d86df9`, Ganamos+ `222b083`, Ases del Norte `a892169` y Rey de Ases `cb50b91`. Envío progresivo de archivos de Ganamos NET: `d2248d1`.

### Caché móvil de Ganamos NET en Vercel Preview, 02/12/2026

La vista previa `dpl_GSuLyzJUHF3YffTsaLE4PTZvm8Zx` contiene el checkout de Ganamos NET basado en `d2248d1` con la selección del paquete móvil del proveedor. En las pruebas anteriores el origen entregaba HTML al solicitar estos archivos con los encabezados de escritorio. Con los encabezados móviles del gateway, los cuatro GET públicos devolvieron HTTP 200, el tipo correcto y `x-gateway-public-asset: hashed`. [Despliegue verificado](https://vercel.com/juanclouds-projects/ganamos-net-gateway/GSuLyzJUHF3YffTsaLE4PTZvm8Zx)

Se usó `vercel curl` desde la misma PC con dos identificadores de navegador. La tabla muestra milisegundos hasta el primer byte en la primera lectura de cada combinación y en la siguiente. Vercel indicó `MISS` en las primeras y `HIT` en las segundas, con `Vary: User-Agent` en todas.

| Archivo en `/assets/` | Tipo | Bytes recibidos | Safari iPhone · MISS → HIT | Chrome Android · MISS → HIT |
| --- | --- | ---: | ---: | ---: |
| `index-CbS1Zt70.js` | JavaScript | 1.109.641 | 943 → 224 ms | 319 → 162 ms |
| `mobile-BuguJo1m.js` | JavaScript | 24.866 | 529 → 162 ms | 253 → 180 ms |
| `SlotRedirect-RZWV8poR.js` | JavaScript | 2.101 | 261 → 383 ms | 224 → 156 ms |
| `mobile-khs1IIc-.css` | CSS | 3.296 | 233 → 323 ms | 239 → 163 ms |

Al cambiar de identificador de iPhone a Android, Vercel consultó otra vez por cada archivo. El próximo control es medir en un teléfono el recorrido hasta que el lobby y los controles del juego respondan, incluyendo el regreso al inicio.

### Volcano Rising en el mismo Android, antes de publicar el ajuste móvil

El 02/12/2026 se creó una cuenta de prueba en la landing de Reganamos. Con Chrome en el Android físico conectado, el formulario apareció a los 0,7 s. El envío del nombre hasta las credenciales tomó 2,39 s y desde «Continuar» hasta el botón de copiar CBU visible transcurrieron 7,26 s. Denis reconoció una cuenta existente en ese mismo Chrome y el botón de copiar CBU apareció 1,59 s después de «Continuar». Reganamos midió un alta nueva y Denis un reingreso. El cronómetro del juego arrancó con el toque en el catálogo, después de responder la verificación de edad. [Landing de comparación](https://reganamos.net/landing1)

Se tocó Volcano Rising desde el catálogo en ambos sitios. En Reganamos abrió el tablero, respondió el selector de apuesta y Atrás devolvió la tarjeta del juego al lobby en 3,79 s. En la versión anterior de Denis apareció el logo de Ganamos y siguió sin entrar al proveedor a los 50 s. Chrome registró HTTP 500 en `/assets/index-CbS1Zt70.js` después de 30,95 s y `DOMContentLoaded` a los 38,66 s. El registro del navegador identifica el archivo que falló; no permite atribuir el 500 a una causa interna específica del servidor.

El casino y Reganamos precargaban 49 módulos en su HTML móvil. De los 58 JS/CSS móviles públicos del lobby, 44 devolvían HTML si el gateway los pedía como cliente de escritorio. Con la variante móvil los 58 devolvieron el tipo correcto y coincidieron byte por byte entre Android, iPhone y Reganamos. Cloudflare sirvió los 58 desde caché en la pasada de Reganamos. Con Brotli ocuparon 569.514 bytes transferidos para 2.001.086 bytes descomprimidos. El chat de Reganamos se renderiza en el documento principal. La medición distingue el chat disponible, el catálogo visible y el tablero jugable.

**Aislamiento en el teléfono.** Se recargó la misma ruta de juego con la misma sesión de Denis. Solo los archivos públicos de `/assets/` pasaron por el lector del checkout, que hizo consultas anónimas al origen. Los 77 archivos que aceptó dejaron avanzar al lanzador de RubyPlay en 11,4 s. Se vio el tablero real. Esta prueba aisló la descarga de archivos y no mide el CDN de producción.

**Regreso al lobby.** El navegador podía restaurar el marco de Inicio al pulsar Atrás y el gateway volvía a cargarlo al recibir la señal del chat. En Chromium y WebKit se reprodujeron dos peticiones de `/home` en ese regreso. La versión nueva inserta el marco con su destino definitivo. La regresión exige una petición al entrar, una al volver y la recuperación del chat. Las pruebas incluyen los cuatro gateways y preservan la navegación de los juegos de Ganamos NET en la página principal.

**Versiones publicadas del lote.** Los cuatro dominios respondieron HTTP 200 en salud. No hubo migraciones. Cada referencia identifica el código comprobado.

| Gateway | Commit | Despliegue de producción |
| --- | --- | --- |
| Ganamos NET | `f7a92fb` | Vercel `dpl_BBferkZRYtT2UhtEtunoEV3Tc9HQ` |
| Rey de Ases | `93f0c1f` | Vercel `dpl_CScPrKUPstyFyixnuvgno2C4LFpb` |
| Ases del Norte | `be514a6` | Vercel `dpl_Gay5akasaSU6qtwLGSBQeoYN2ZGk` |
| Ganamos+ | `9496e54` | Vercel `dpl_5FX6aN3eqrdrEjXSjRi3zbBY64wL` y Worker público `cf1732f7-1e8d-4d13-b3fb-59ae372a2635` al 100 % |

**Retest del dominio real con el Android físico.** Tras recargar `/entry` y comprobar la tarjeta del CBU se abrió Volcano Rising desde el catálogo de Denis. El lanzador llegó a los 7,55 s y la pantalla de presentación con la barra de carga a los 20,53 s del toque. Al tocar «Empezar» con el botón ya disponible, apareció el tablero. El control `+` cambió la selección de $100 a $150 con saldo $0, sin apuestas. Al volver con Atrás, la tarjeta del catálogo estuvo disponible en 5,05 s. Se recuperó el chat con el CBU y la burbuja volvió a verse al minimizarlo. En producción el mismo `index-CbS1Zt70.js` respondió HTTP 200 en dos consultas por perfil; la segunda dio `HIT` en 82 ms para el identificador Android y en 61 ms para el de iPhone, medido hasta el primer byte desde la PC. El retest físico en Safari del lote nuevo queda pendiente. [Logo durante el fallo](validation/volcano-rising-android-20261202/denis-antes-logo.jpg) · [Control de apuesta en Denis](validation/volcano-rising-android-20261202/denis-produccion-control.jpg) · [Control en Reganamos](validation/volcano-rising-android-20261202/reganamos-control.jpg)

Pasaron 2.703 pruebas de aplicación en los cuatro proyectos y sus cuatro chequeos de TypeScript. Rey de Ases omitió 15 pruebas. Pasaron los nueve recorridos de Facebook emulado en Chromium/WebKit, los 12 escenarios de entrada/regreso del lobby y las nueve pruebas del bundle, Worker y adaptador de Ganamos+. La cobertura de dispositivos y proveedores de juegos sigue detallada en su propia matriz.

**Comparación de tiempos con «Empezar» visible.** Chrome en el mismo Android, catálogo con sesión iniciada, mismo juego y red. Se excluyeron los avisos de instalación y notificaciones antes del toque. El fin de la medición se verificó en capturas donde se ve el botón verde del juego. Los tiempos de archivo y de API transcurren dentro de los intervalos del recorrido.

| Desde el toque en Volcano Rising | Reganamos | Denis publicado |
| --- | ---: | ---: |
| Llegada a la página del lanzador de RubyPlay | 8,37 s | 9,72 s |
| Botón «Empezar» visible | 27,10 s | 29,73 s |
| Duración de `/rubiplay/open_session` en esa pasada | 0,81 s | 1,01 s |

En Denis, la navegación al documento del slot tardó 2,32 s y el JavaScript principal respondió en 0,37 s. En otra pasada de producción el lanzador llegó a los 34,89 s. Las dos columnas describen observaciones individuales. En la comparación emparejada, aproximadamente 19–20 s transcurrieron entre llegar a RubyPlay y ver «Empezar» en ambos sitios. La variabilidad antes del lanzador sigue abierta. Los resultados previos del iPhone corresponden al video con una versión anterior.

**Auditoría repetible del CDN en producción.** `node scripts/check-ganamos-mobile-public-build.mjs --device=android` y `--device=iphone` leen el listado público vigente y verifican cada archivo por MIME, SHA-256 y estado de caché. El 02/12 los 58 de 58 coincidieron con el original en los dos perfiles. Los 58 dieron `HIT` en la segunda lectura de cada perfil. Desde la PC se midieron 52 ms de mediana hasta el primer byte en ambos, con p90 de 70 ms para Android y de 86 ms para iPhone. El chequeo termina con error si hay una discrepancia. La variante autenticada `scripts/check-ganamos-lobby-cache.mjs` también admite los dos perfiles para cubrir recursos cargados al ejecutar el lobby.

### 02/12/2026, 21:04 ART · Volcano Rising no abrió y el jugador perdió la burbuja

El reporte corresponde a Facebook → Safari → Denis en Ganamos NET, versión `f7a92fb`. El juego era **Volcano Rising** (`rp_558`). Volcano Rising SE (`rp_763`) fue un intento posterior.

| Hora argentina | Evidencia |
| --- | --- |
| 21:03:34–35 | El recorrido registró la llegada a Safari, el chat utilizable y el CBU listo para copiar. |
| 21:03:50 | La página de `rp_558` respondió HTTP 200. Hasta las 21:04:58 no figura una solicitud a `/rubiplay/open_session`. Al arrancar el casino hubo consultas de catálogo que agotaron 30 s y devolvieron 502. Se desconoce cuál impidió que el cliente pidiera la sesión. |
| 21:05:00–04 | Volvieron a aparecer `/entry`, `/home` y las señales de disponibilidad del chat y el CBU. Esas señales vienen del chat incrustado. La visibilidad y la posibilidad de tocar la burbuja se comprueban por separado. |
| 21:05:16 y 21:06:57 | Se pidió la página de la versión SE y luego se volvió a pedir la del juego original. En ambos intentos posteriores sí figura la solicitud a RubyPlay, con HTTP 200. Los registros del servidor no acreditan que el tablero haya respondido. |

**Regreso reproducido.** Al abrir un juego desde el Inicio incrustado, el gateway lo lleva a la ventana principal. En ese cambio de documento se perdía el origen de la navegación. Si el juego fallaba, el casino elegía su destino por defecto, el catálogo de slots, donde la burbuja está oculta por diseño. Además, al usar Atrás, Safari puede reconstruir la entrada en vez de recuperar la página que dejó en memoria. En la reconstrucción, el gateway podía volver a abrir la tarjeta de carga aunque el jugador hubiese minimizado el chat. Los dos casos tienen una prueba propia. La promoción de navegaciones desde el lobby se publicó en `f7a92fb`. La evidencia del servidor no distingue qué pantalla vio el jugador al final de este intento concreto.

**Corrección y criterio de cierre.** Para una entrada a RubyPlay desde Inicio, el gateway conserva ese destino de vuelta y deja que el casino lance el juego por su camino habitual. En el documento inicial, si el lanzamiento sigue detenido a los 20 s, el jugador puede volver al Inicio o abrir su chat. Al reconstruir una entrada mediante Atrás, el gateway conserva la elección de minimizar. La comprobación física en Safari requiere abrir Volcano Rising desde la tarjeta visible, llegar a «Empezar», tocar un control del tablero y volver al Inicio con la burbuja visible y tocable. Se registra por separado el regreso ante un error y el caso en que el servidor entrega HTML pero el juego nunca solicita sesión.

### 02/12/2026, 21:28–21:37 ART · acceso pendiente y segundo juego en Denis

En el iPhone físico el jugador confirmó el pase de Facebook a Safari y la apertura de Volcano Rising. Al volver con Atrás y elegir otro juego apareció «Acceder». Al recargar, el lobby volvió a mostrar la cuenta y el jugador pudo abrir Volcano Rising de nuevo.

| Tramo | Evidencia de producción |
| --- | --- |
| «Continuar» → «Retomar» | Los tres pedidos de ingreso llevan el mismo identificador de recorrido e intento. El primero falló a los 17,5 s. El segundo tardó 27,98 s y el servidor confirmó la cuenta, pero el cliente agotó los 26,66 s que le quedaban. Al retomar, la sesión existente se confirmó en 1,54 s. Del toque a la solicitud de Safari pasaron 51,10 s y hasta el chat utilizable, 56,82 s. |
| Segundo juego | A las 21:30:30 entró Volcano Rising. Tras volver al lobby aparece Deadline Survival, de Mascot, a las 21:31:09. Tanto la consulta de usuario como la apertura de Mascot agotaron los 30 s del gateway sin recibir respuesta del casino. Las dos devolvieron 502. La recarga consiguió comprobar la cuenta. A las 21:33:26 el lanzador de RubyPlay volvió a responder 200. El título de Mascot se identifica por la secuencia horaria. |
| Reproducción en Android | Con una cuenta de prueba, la ruta de Deadline Survival recibió el catálogo de Mascot con 200. La consulta de usuario y la solicitud de la sesión de juego devolvieron 502 y el juego volvió al catálogo. Una consulta de usuario posterior desde el mismo navegador respondió 200 y confirmó la cuenta en 15,78 s. |

**Cambios.** El presupuesto del navegador para iniciar reintentos de acceso sigue acotado. Una autenticación ya admitida recibe tiempo para terminar y el usuario puede abandonar el recorrido. Para los GET de Ganamos NET, el proxy mantiene un único plazo de hasta 52 s frente a los 30 s anteriores. Puede repetir una sola vez la lectura de identidad tras un fallo temporal, dentro de ese plazo. Un lanzamiento de juego que tarda o devuelve 502 conserva una sola petición por toque. Si el casino rechaza el acceso se respeta su respuesta. En los proveedores que usan el lanzador móvil común, el regreso conserva Inicio cuando el jugador salió de ahí. El gateway ofrece volver al chat si se traba el arranque y permite reintentar manualmente cuando falló el documento inicial.

**Regresión repetible.** El comando `npm run test:gateway-game-return` en `landing-builder/frontend` cubre el ciclo Volcano Rising → Atrás → Deadline Survival → Atrás → Volcano Rising en Chromium y WebKit. En la prueba los resultados del casino se simulan sobre las rutas del gateway. Se comprueban la renovación correcta, el 502 de Mascot, el reintento por un nuevo toque y la recuperación del chat. El retest físico exige que responda un control del tablero en ambos juegos y que el lobby conserve el acceso al volver. La matriz de dos o tres juegos por proveedor en cada sistema sigue abierta.

**Retest en producción con Chrome en Android físico, 02/12 por la noche.** Se usó la misma cuenta de prueba y las tarjetas del catálogo de Ganamos NET.

| Caso | Resultado observado |
| --- | --- |
| Deadline Survival, Mascot | En `f6e513d`, el pedido de sesión respondió 200 a los 5,8 s del toque. La página del proveedor se abrió a los 10,2 s. Se tocó «Empezar» y después «Mis apuestas». El tablero cambió a la grilla de historial personal. [Captura del tablero](validation/volcano-rising-android-20261202/denis-mascot-deadline-control.png). |
| Volver del juego | Atrás volvió al catálogo; a los 2,2 s se veía el saldo de la cuenta. En esa misma vista una verificación posterior agotó incluso el plazo de 52 s y apareció «Acceder». También demoraron consultas de datos del casino ajenas al juego. La recarga volvió a verificar la cuenta con HTTP 200 sin pedir credenciales. Ampliar el tiempo del proxy por sí solo resultó insuficiente. |
| Volcano Rising, RubyPlay | Después de recuperar el catálogo, se abrió el título original `rp_558`. El lanzador respondió 200 a unos 8 s del toque. Se llegó al tablero y el selector cambió de $100 a $150. [Captura tras cambiar el importe](validation/volcano-rising-android-20261202/denis-volcano-tras-mascot.png). |
| Volcano Rising → Atrás → Deadline Survival | Se volvió a la misma cuenta, la verificación del casino respondió 200 y se abrió el segundo título sin recargar. El catálogo demoró unos 58 s desde iniciar la búsqueda hasta admitir el toque; el juego respondió en 2,5 s desde el toque y el proveedor se abrió en 3,5 s. El segundo tramo no incluye la espera del catálogo. |
| Deadline Survival → Atrás → Tango Joker, 123Slots | La verificación del jugador respondió 200. Se abrió Tango Joker desde su tarjeta, se llegó al tablero y el botón «+» cambió la apuesta seleccionada de $20 a $50 sin efectuar un giro. [Captura de Tango Joker](validation/volcano-rising-android-20261202/denis-tango-tras-mascot.png). |

Como referencia, se tocó Deadline Survival en Reganamos desde otra cuenta de prueba en ese mismo Android. Tras completarse el toque, su página de juego se abrió en 2,4 s y «Mis apuestas» respondió a los 6,4 s. Una pasada por sitio, con cuentas, cachés y catálogos en estados distintos, no da una media comparable.

El commit `c017a84` de Ganamos NET también corrigió un segundo defecto reproducido con pruebas. Tras una renovación de sesión válida del mismo jugador, RubyPlay y Mascot podían recibir la credencial previa en su petición. Se comprobó la corrección en los alias de producción y se cubrió el rechazo de otra identidad y el caso de error temporal sin duplicar un lanzamiento. Esta prueba de renovación es independiente del timeout observado en el iPhone.

**Recuperación de Inicio y del catálogo.** El commit `91f448a` está publicado en los dos alias de Ganamos NET. Cuando el gateway identifica un fallo temporal en la verificación, aparece «Reintentar conexión» en la pantalla del casino. Reabrir esa vista conserva el proveedor seleccionado. Si una consulta posterior confirma al jugador, se lo indica y mantiene la opción de reabrir la vista por si el casino sigue mostrando «Acceder». Un rechazo de credenciales sigue el circuito de ingreso del casino. La ayuda se oculta en los juegos, con el chat abierto y durante la verificación de edad. Pasaron 679 pruebas de Ganamos NET y 18 recorridos en Chromium/WebKit con respuestas controladas. En Chrome del teléfono se comprobó el archivo publicado, la comprobación real de identidad con 200 y el regreso a Inicio con la burbuja funcional: se abrió el mismo chat y el chip Cargar quedó disponible. Queda repetir esta versión en el iPhone físico y medir la espera del catálogo en más visitas reales.

**Prueba de regresión del plazo de identidad.** En el retest se observó que la consulta aún tenía un corte interno a los 30 s: el segundo intento recibía sólo los 22 s restantes. Una prueba controlada con una respuesta válida a los 36 s reprodujo el falso 502. En `97c7287` se deja que la primera consulta use el plazo disponible y sólo se reintenta tras un fallo real si queda tiempo. En el mismo caso pasó de dos consultas y un 502 a una consulta con 200. Pasaron las 680 pruebas de Ganamos NET y los 18 recorridos emulados. Se conserva el plazo total y el tratamiento separado de los rechazos de acceso.

**Corrida física repetible de la versión publicada `97c7287`.** En el Android se abrieron Deadline Survival y Volcano Rising desde el catálogo y se volvió con Atrás desde cada uno. En Mascot el control de la grilla respondió a los 12,05 s del toque, y en RubyPlay el operador verificó visualmente que el selector pasó de $100 a $150. Después de cada vuelta, el lobby mantuvo la presentación de la cuenta durante un minuto. Se regresó a Inicio y se abrió el chat con su burbuja. La guía especifica la cuenta de QA y las acciones necesarias para repetirlo. [Resultado con tiempos y capturas](validation/volcano-rising-android-20261202/recorrido-dos-juegos/resultado.json) · [Guía de la prueba física](validation/QA_ANDROID_JUEGOS_REALES.md).

**Nueva observación física en iPhone del 02/12.** El usuario informó que Ganamos BonBon, de PopOK Gaming, terminó abriendo mientras se veía la ayuda de juego demorado. A las 22:18:58 empezó el documento del juego. Esa respuesta tomó 29,31 s y la solicitud que entrega el pase de PopOK tomó otros 39,39 s. Transcurrieron 69,16 s hasta terminar el pase. Son duraciones HTTP; el registro del gateway no mide cuándo se dibujó el tablero externo. En las dos vueltas a Inicio próximas al reporte (22:17:19 y 22:20:33), la consulta de identidad respondió 200 y se completó respectivamente 6,56 s y 5,20 s después de pedir Inicio. Concuerda con el relato de que el saldo volvió solo. La pantalla blanca que percibió el jugador no se puede localizar en esos registros. En el recorrido de Denis desde Facebook iOS de las 22:16, el toque de «Continuar» precedió en 17,55 s al pedido de abrir Safari y en 23,72 s al chat utilizable. El primer pedido de acceso agotó la verificación previa a los 2,5 s y el login a los 15 s. El segundo confirmó la sesión original en 2,20 s. Los eventos de acceso se correlacionan por identificador de recorrido; los juegos se identificaron por proveedor, título, sistema y horario.

**Corrección del CTA.** En Ganamos NET `6aa7cdd`, publicado en `8222bb5`, el alta que recupera una cuenta conocida permite que la consulta de esa sesión termine hasta los 5 s. Un alta nueva conserva su recorrido directo. La prueba del endpoint con la misma identidad confirmada a los 3,5 s requirió una consulta y cero envíos de credenciales. Pasaron 686 pruebas y tres recorridos emulados desde Facebook. El ahorro real de «Continuar» a Safari se mide en un nuevo reingreso físico.

**Dos juegos reales de PopOK en el Android conectado.** Partiendo de Inicio autenticado en la página principal, el lanzamiento de Ganamos BonBon se resolvió dentro del lobby existente. El navegador registró el cambio de ruta del casino sin pedir un documento de juego adicional a Ganamos NET. La solicitud de pase de PopOK respondió 200 en 4,58 s. Desde el tablero, el botón «+» cambió el importe seleccionado de $20 a $40 y Atrás devolvió a Inicio con saldo visible en 5,86 s. Luego, en Ganamos Clover, el pase respondió 36,88 s después de iniciar el toque en su tarjeta, se abrió el tablero, su menú lateral respondió y Atrás volvió a Inicio con saldo visible en 4,66 s. Ambos juegos quedaron sin burbuja. Las dos pruebas se realizaron sin girar ni modificar el saldo. Las duraciones de los pases de BonBon y Clover tienen puntos iniciales diferentes. [Control de Ganamos BonBon](validation/volcano-rising-android-20261202/recorrido-dos-juegos/popok-bonbon-control.png) · [Menú del tablero de Ganamos Clover](validation/volcano-rising-android-20261202/recorrido-dos-juegos/popok-clover-menu.png).

**Retorno desde un juego de Inicio.** Ganamos NET publicó `5ba31f0` y `bcc8f31` en los dos dominios del gateway. Si el navegador tiene que reconstruir el Inicio después de un juego abierto desde el chat minimizado, recupera el lobby principal del casino. Conserva el tratamiento del catálogo y sus filtros. Mientras el casino comprueba una sesión de regreso, el control móvil puede indicar «Verificando…» durante un máximo de 4,5 s y cede al saldo o al rechazo del casino. Chromium y WebKit cubren el primer juego, Atrás, el chat recuperado, el tablero y un control de otro proveedor. La prueba cuenta los documentos cargados y las solicitudes de apertura de cada juego.

**Prueba física de esa publicación.** El Android abrió la entrada publicada, se comprobó que contenía el adaptador nuevo y se minimizó el chat. Se tocó Ganamos Clover en Inicio. Al volver con Atrás, el teléfono pidió la entrada marcada, recibió la redirección 303 y abrió directamente el lobby principal. El saldo se vio a los 5,30 s. Desde ese mismo lobby se tocó Ganamos Thunder King (KA Gaming). El navegador pidió el documento del proveedor a los 16,43 s desde el comienzo de la interacción, sin volver a descargar una página de juego a Ganamos NET. Aparecieron los carretes y respondió el menú del tablero. Al volver por segunda vez, el saldo apareció a los 6,27 s y la burbuja abrió el chat con «Cargar» disponible. [Control de Ganamos Thunder King](validation/volcano-rising-android-20261202/recorrido-dos-juegos/ka-thunder-king-menu.png).

**Muestra de referencia de PopOK.** En ese mismo Android también se abrió Ganamos BonBon desde Inicio en Reganamos, con otra cuenta de QA. El pase respondió en 0,38 s y el documento del proveedor respondió a los 11,09 s desde empezar la interacción con la tarjeta. En la pasada de Ganamos NET el pase respondió en 4,58 s y el documento del proveedor a los 11,64 s. Es una apertura por sitio desde un Inicio ya cargado en Chrome. Los 69,16 s del iPhone corresponden a otra visita en Safari y a otro punto de partida.

Ganamos Guava Lock 2 Spin fue el segundo título probado de KA Gaming. Desde la tarjeta se observó la primera solicitud del documento del proveedor a los 6,42 s. Abrió el tablero, respondió el menú y Atrás devolvió el saldo en Inicio en 4,20 s. [Menú de Ganamos Guava](validation/volcano-rising-android-20261202/recorrido-dos-juegos/ka-guava-menu.png).

## Ganamos NET — Evoplay vuelve a Inicio desde una cuenta con sesión

**Reproducción del 02/12/2026.** En Chrome del Android físico, Ganamos Buffalo Song volvió al lobby de Denis. En el mismo dispositivo, con una cuenta de QA de Reganamos, la misma tarjeta abrió el sitio de Evoplay. El gateway devolvía HTTP 422 al pedir el pase; la consulta del jugador en el lobby había devuelto 200. Ganamos Penalty Shoot-Out: Street también recibió 422 indicando que faltaba el campo de autorización en los encabezados. Dragon Of Fortune reprodujo el rechazo. La comprobación en el navegador con Ganamos Penalty Shoot-Out confirmó que la aplicación del casino ya enviaba la credencial legítima de esa misma sesión. El diagnóstico conserva sólo el nombre del campo y el resultado de esa comparación.

**Origen.** El filtro de encabezados del proxy descartaba esa credencial antes de que llegara al servidor del casino. La regla está en el commit inicial del gateway (`d6d6b77`, 12 de octubre). Esto permite fechar la regla, pero los registros no establecen desde cuándo Evoplay exige ese campo ni cuándo falló el primer jugador.

**Primer arreglo y retest.** En `cd87c9e` el adaptador permite la autorización original sólo en el pase de Evoplay cuando corresponde a la misma sesión verificada. Con una sesión de Denis ya abierta se repitió el rechazo 422 aun con esa versión publicada. El navegador había conservado para el lobby un valor distinto al de la sesión restaurada por el gateway. Se comprobó en memoria con resultados booleanos. Después de ingresar por el camino habitual que sincroniza ambos, Ganamos Buffalo Song pasó de 422 a 200 con la misma cuenta. El pase respondió a los 5,34 s y el documento de Evoplay a los 5,93 s desde el comienzo de la interacción. En el Android físico se abrió el tablero, respondió el menú de ajustes y Atrás devolvió a Inicio con saldo visible en 6,51 s. [Tablero y menú de Buffalo Song](validation/volcano-rising-android-20261202/recorrido-dos-juegos/evoplay-buffalo-menu.png).

**Corrección de la desincronización y regresión cubierta.** Ganamos NET publicó `e6b2006` en ambos dominios. Al canjear el pase de navegador o recuperar la cuenta, el gateway restaura en la misma respuesta la sesión privada y la que usa el lobby. Un Inicio o catálogo autenticado también corrige una sesión previa que siga desactualizada. Una prueba parte de una cuenta anterior, canjea el pase de la nueva y pide abrir Evoplay bajo esa misma identidad. Pasaron las 713 pruebas de Ganamos NET. La suite móvil común también aprobó los recorridos de los cuatro casinos con navegadores emulados.

En la prueba física posterior a la publicación, Dragon Of Fortune respondió 200 al pase a los 22,26 s desde iniciar el toque. El documento del proveedor respondió a los 22,72 s. Se verificaron los carretes y que el menú de ajustes respondiera. Se usó la cuenta anterior, ya sincronizada durante la prueba de Buffalo Song. Atrás devolvió al Inicio con saldo visible en 8,70 s y se abrió el mismo chat con «Cargar» disponible. Queda repetir Facebook → Safari en un iPhone físico con la versión final; los tiempos de la página externa y el destello blanco de Safari son observaciones distintas. [Menú de Dragon Of Fortune](validation/volcano-rising-android-20261202/recorrido-dos-juegos/evoplay-dragon-menu.png).

**Medición de las próximas demoras.** Desde `5112ca1`, las respuestas lentas o fallidas de documentos móviles de juegos y del pase de PopOK registran preparación, tiempo hasta las primeras cabeceras y tiempo posterior hasta que el gateway puede responder. El evento `ganamos.game.request_timing` sólo registra la categoría de la ruta, el estado y los tiempos. Para un documento HTML que se transmite por partes, la medición termina al poder empezar a entregarlo. El registro histórico de BonBon sigue expresando el total de la solicitud.

## Ganamos NET · volver de un juego y abrir el siguiente desde Inicio

**03/12/2026.** En el iPhone físico, el jugador pudo seguir abriendo títulos de varios proveedores desde Denis. Al volver con Atrás observó un destello blanco y, algunas veces, «Acceder» antes de que reapareciera el saldo. También vio el aviso «Error al procesar la solicitud» al tocar otro juego que finalmente abrió.

**Fallo reproducido en el gateway.** En la versión `e6b2006`, la tarjeta de un juego ya admitía toques mientras seguía descargándose una imagen del lobby. El gateway esperaba a que terminara la carga del marco para escuchar el toque. Eso podía iniciar dos aperturas, y la entrada por `/entry` podía perder la marca para volver directamente a Inicio. La versión `beb54e1` prepara ambas acciones una sola vez cuando el documento del lobby ya existe. El cambio está publicado en los dos dominios de Ganamos NET. En una vista recuperada, el aviso de reabrir Inicio o el catálogo se retira cuando coinciden la confirmación de identidad del casino y su saldo visible.

**Prueba que protege la corrección.** En Builder, `f52e54ec` añade a la prueba móvil el toque sobre la tarjeta con una imagen todavía pendiente, el tablero interactivo, Atrás con chat en Inicio y la apertura de un segundo tablero. Cuenta las solicitudes para detectar aperturas duplicadas. Pasaron 713 pruebas de Ganamos NET y 24 casos controlados en Chromium y WebKit. El caso del toque temprano y la vuelta también pasó tres veces seguidas en cada motor.

**Comparación con Chateamos en el mismo Android físico.** Se abrió Ganamos BonBon desde Inicio con Chrome y cuentas de prueba propias de cada sitio. Los tiempos de pintura y de saldo parten del comienzo de la navegación de regreso. La última columna mide desde el toque hasta que el documento externo del proveedor llegó a `DOMContentLoaded`. La interacción con los controles del tablero se valida aparte. Las pasadas se hicieron de forma secuencial y con distinta caché.

| Sitio y pasada | Primera pintura al volver | Saldo visible en Inicio | Toque → documento de PopOK listo |
| --- | ---: | ---: | ---: |
| Reganamos, primera | 2,01 s | 5,49 s | 14,68 s |
| Denis, antes de refrescar la publicación | 2,28 s | 5,32 s | 36,09 s |
| Denis, publicación `beb54e1` tras refrescar | 1,71 s | 4,70 s | 26,14 s |
| Reganamos, segunda | 1,80 s | 5,01 s | 11,12 s |

Las cuatro vueltas llegaron a `/home` con saldo y el navegador reconstruyó el documento en las cuatro. Se muestreó el área de contenido a 20 cuadros/s en grabaciones de unos 14 segundos desde poco antes de Atrás. Ningún cuadro tuvo más del 90 % del área casi blanca. Tampoco se reprodujo el blanco en las pruebas de Chromium y WebKit con la hoja de estilos demorada. Esto acota lo comprobado en Android y en emulación. El destello intermitente del iPhone sigue abierto y estas cuatro pasadas no estiman un promedio de producción.

**Qué se sabe de la sesión y el aviso.** En el lobby móvil, Reganamos usa un cargador negro e integra el chat en la página. Su chat recupera errores temporales y contempla que caduque el acceso. En Ganamos NET, un timeout de lectura conserva la sesión. En las dos vueltas históricas de Safari, el casino respondió 200 a los 5,20 y 6,56 segundos de pedir Inicio. En la reproducción controlada con WebKit, «Acceder» quedó disponible a los 4,56 s y las respuestas válidas llegaron a los 5,31 y 6,65 s. Un rechazo auténtico demorado tuvo el mismo aspecto antes de recibirse. El texto del aviso de solicitud existe en el mismo archivo JavaScript del casino servido por los tres sitios. Sigue pendiente identificar la llamada concreta que lo disparó en ese iPhone. [Lobby de Reganamos](https://reganamos.net/home) · [Archivo de Ganamos NET comparado](https://ganamosbet.net/assets/index-CbS1Zt70.js).

**Vencimiento dentro del juego.** En otra apertura desde Denis se llegó al tablero de Ganamos BonBon. Mientras el juego seguía abierto en el dominio de PopOK, apareció «Su sesión expiró. Vuelva a cargar el juego». Atrás devolvió a Inicio con el saldo en 7,66 s. Se volvió a tocar la tarjeta con la misma cuenta, se llegó a los carretes y el botón «+» cambió de $20 a $40. Al volver otra vez, el saldo estaba visible a los 7,15 s. Desde Reganamos también se llegó a los carretes y el mismo control respondió. En ningún caso se hizo un giro. El aviso de PopOK pertenece a la sesión del juego y volver al casino confirmó que la cuenta seguía accesible. [Aviso en el juego](validation/volcano-rising-android-20261202/recorrido-dos-juegos/popok-bonbon-aviso-sesion-20261203.png) · [Control del tablero tras volver a abrirlo](validation/volcano-rising-android-20261202/recorrido-dos-juegos/popok-bonbon-control-20261203.png).

Al repetir en primer plano y esperar cuatro minutos desde la apertura del documento de PopOK en cada sitio, el juego siguió visible en los dos. El botón «−» permitió volver de $40 a $20 tanto en Reganamos como en Denis. En Denis, Atrás devolvió el saldo en 5,15 s y la burbuja abrió el chat con «Cargar» disponible. El momento y la causa del vencimiento anterior quedan indeterminados.

En una apertura adicional de Denis transcurrieron 9,77 s desde el toque hasta el pedido del documento externo. En el propio documento de PopOK pasaron 0,34 s hasta recibir sus cabeceras y 13,28 s hasta `DOMContentLoaded`. Esto permite investigar por separado la espera anterior al proveedor y la carga de su página.

La suite completa `npm run test:mobile-release` terminó con código 0 en Builder. La primera pasada encontró una carrera en la prueba visual de salida al navegador. La propia prueba preparaba un segundo pase además del de la página. El commit de pruebas `899cdbaa` espera el pase que prepara la página. Se reprodujo con una respuesta demorada y después se verificaron las cinco variantes visuales y los recorridos de los cuatro gateways.

## Ganamos+ — pantalla gris al abrir un juego en /318

**Estado al 02/12/2026:** publicado y comprobado en Android físico. iPhone físico pendiente.

- Dentro de Facebook y en Chrome, Gates of Olympus reproducía el bloqueo del lanzador incrustado. En Facebook se vio `net::ERR_BLOCKED_BY_RESPONSE`. El lanzador de `ganamosbet.plus` restringe qué dominios pueden incrustarlo. Con la política actual, una reproducción controlada también falló usando el marco que existía el 03/11. La fecha exacta de inicio en producción sigue abierta.
- El commit `56320a7` obtiene el pase oficial usando la sesión autenticada y abre el lanzador como página principal. Worker publicado `ab665b61-cbba-4be1-9359-2ffdd047a947`.
- Android físico con la publicación nueva. Gates of Olympus abrió dentro de Facebook. En Chrome abrieron Gates of Olympus y Cosmic Cash. Los juegos quedaron sin burbuja. Al volver a Inicio reapareció y el chat conservó la tarjeta del CBU. [Evidencia de publicación](validation/LOTE_T9_20261130.md#ganamos-publicado-y-retest-de-denis-en-iphone-02122026).
- El cambio de Ganamos+ usa la ruta genérica `/api/games/single/:id` y el pase oficial `/fallback/rgs/entry`. Su alcance incluye los juegos que devuelven ese pase. Si devuelven otro tipo de lanzador, el gateway sigue el flujo del casino. Los dos títulos comprobados, Gates of Olympus y Cosmic Cash, figuran en el catálogo oficial de Pragmatic Play. La prueba de ambos títulos no acredita otro proveedor. [Gates of Olympus](https://www.pragmaticplay.com/en/games/gates-of-olympus/) · [Cosmic Cash](https://www.pragmaticplay.com/es/games/cosmic-cash/).

## Ganamos+ — el juego vuelve al lobby y pide recargar saldo

**02/12/2026.** Reproducido con la cuenta de prueba reportada, en Chrome del Android físico. El registro de alta la sitúa en Multi Skin, gerencia `318`, bot `1079`. La sesión del dispositivo correspondía a esa cuenta y la billetera mostraba saldo disponible `0`.

| Juego | Respuesta observada |
| --- | --- |
| Gates of Olympus (`26`, Pragmatic) | El gateway redirigió con 303. La entrada oficial emitió otro 303 y el lanzador de Pragmatic respondió 200. |
| Wanted Dead or a Wild (`1590`, Hacksaw) | `/api/games/single/1590` respondió HTTP 200, `status: false` y «Necesitas recargar saldo para jugar». El navegador volvió al lobby. |
| 5 Joker Hit (`2391`) | Mismo resultado en `/api/games/single/2391`. |

**Causa comprobada para esta cuenta.** Para esos dos títulos la API del casino devolvió un rechazo de saldo y no emitió un pase de juego. Con el mismo saldo, Pragmatic sí emitió un pase. No se hicieron giros ni movimientos de saldo. Para verificar que los otros lanzadores cargan de punta a punta, queda repetir con una cuenta de QA ya habilitada para esos juegos o en el entorno de demostración del proveedor. Una regresión nueva cubre que el rechazo con HTTP 200 quede registrado y que el manejo habitual del casino se conserve.

**Corrección publicada el 02/12/2026.** El commit `2523466` de `reference/ganamos-plus` reconoce el rechazo explícito de saldo, lo registra y devuelve una pantalla de recuperación en el primer intento. «Cargar saldo» abre el chip Cargar del mismo chat. «Volver al inicio» devuelve al lobby. Los rechazos de otro tipo conservan el camino nativo. Worker `50bc8362-32aa-4af0-8ef4-6bd21def12b2` al 100 %. Pasaron 679 pruebas unitarias, el chequeo de tipos y las seis pruebas del bundle.

**Retest publicado.** Con la misma cuenta en Chrome Android, `1590` mostró «Saldo insuficiente» y el CTA abrió la tarjeta bancaria de Atrio. `2391` mostró el aviso y «Volver al inicio» regresó al lobby. `26` llegó al lanzador de Pragmatic como control. `/318` y `/api/health` respondieron 200. La prueba con una cuenta de QA habilitada para `1590` y `2391` sigue pendiente.

**Comparación directa con el casino original, 02/12/2026.** En `ganamosbet.plus`, el inicio de sesión nativo de la misma cuenta respondió 200 y `/api/profile/wallet` confirmó saldo 0. Al tocar `1590` y `2391` en el lobby original, `/api/games/single/:id` respondió HTTP 200 con `status: false` y «Necesitas recargar saldo para jugar». En ambos casos volvió a Inicio sin obtener pase. Con `26`, la API sí entregó un pase y el lanzador de Pragmatic respondió 200. El rechazo de estos dos títulos se reprodujo fuera del gateway. No se hicieron giros ni movimientos de saldo.

**Retest de tablero y controles con $1, 02/12/2026.** Se comprobó el saldo en la misma cuenta de prueba. En Chrome Android físico, Wanted Dead or a Wild (`1590`, Hacksaw) cargó su introducción tras más de un minuto, abrió el tablero al tocar «Continuar» y cambió la apuesta de $50 a $75 con `+`. Atrás devolvió al lobby. 5 Joker Hit (`2391`, EGT Digital) mostró el tablero, abrió «Opciones de apuesta» y cambió la apuesta seleccionada de $2,50 a $5. Dentro de 5 Joker Hit se observó la burbuja de Atrio oculta. El saldo permaneció en $1. Estos controles se comprobaron sin girar.

También se comprobaron tablero completo y controles en Gates of Olympus (`26`, Pragmatic, $60 a $100), Cosmic Cash (`218`, Wild Streak por el lanzador Pragmatic, $10 a $20) y Supreme Zeus (`4534`, Hacksaw, $100 a $90). Gates y Cosmic volvieron al lobby con Atrás. Joker's Jewels (`102`) llegó a su lanzador en la pasada rápida y queda pendiente de validar con el criterio de tablero y controles. El retest de iPhone y la matriz de los demás proveedores siguen pendientes.

40 Joker Hit (`2382`, EGT Digital) abrió completo y cambió la apuesta de $20 a $40 desde «Opciones de apuesta». El control de salida del juego no devolvió al lobby durante la observación. Al navegar a Inicio reapareció la burbuja, que estaba oculta durante el juego. Se comprobó que seguían disponibles la misma cuenta y el chat. El saldo final fue $1. En total se verificaron seis tableros y seis controles de apuesta en Chrome del Android conectado. El catálogo de slots mostró 29 grupos, con rutas y títulos por cubrir fuera de esta muestra.

**Decisión para las altas nuevas.** Ganamos+ debe acreditar $1 como saldo inicial una vez por jugador recién creado. Pendiente de implementación en API2, donde se confirman el alta y los movimientos de fichas. El contrato actual de alta en Multi Skin no recibe un monto inicial. La prueba de aceptación debe cubrir un alta nueva, un reingreso, un reintento del alta y una confirmación perdida del crédito. La operación debe quedar identificada como saldo de bienvenida y excluirse de las compras y de los eventos de depósito. Verificar el alcance por skin antes de habilitarla, porque la integración Multi Skin atiende a más de una marca.

## Cobertura de lanzamiento real y retorno al chat

| Casino | Android físico | iPhone físico | Estado del juego de extremo a extremo |
| --- | --- | --- | --- |
| Ganamos NET | Tableros con controles verificados en ocho proveedores. Pragmatic, 123Slots, RubyPlay, Amusnet, Mascot, PopOK, KA Gaming y Evoplay. | El jugador confirmó que Volcano Rising y Ganamos BonBon abrieron en Safari desde Denis. Queda repetir el regreso a Inicio en la versión corregida y comprobar los controles por proveedor. | Cobertura parcial en ambos teléfonos. |
| Ganamos+ | Seis juegos con tablero y control en cuatro grupos del catálogo de `/318`. Pragmatic, Wild Streak vía Pragmatic, Hacksaw y EGT Digital. | Pendiente con el Worker publicado. | Aprobado en los casos Android registrados. |
| Rey de Ases | Alta, chat, copia del CBU, dos tableros de Pragmatic y regreso a Inicio comprobados en Chrome. | Pendiente. | Validación parcial. [Registro histórico](../../landing-autologuin/ESTADO_E2E_REY_DE_ASES.md). |
| Ases del Norte | Alta, chat, copia del CBU, tableros de Amigo Gaming y Pragmatic, y regreso a Inicio comprobados en Chrome. | Pendiente. | Validación parcial. |

La primera revisión de [Rey de Ases `/272`](https://www.reydeases.fun/272) y [Ases del Norte `/l/asesdelnorte`](https://mkt.panelbotadmin.com/l/asesdelnorte) había comprobado solo los formularios públicos. La pasada autenticada del Android se registra más abajo.

El 02/12/2026, `node scripts/check-gateway-agency-journeys.mjs --facebook` aprobó los nueve recorridos configurados. T9 en los cuatro casinos con Chromium y WebKit, y T7 de Ganamos NET con Chromium. La suite ejercita la misma cuenta y el mismo chat, CBU, adjuntos PNG y PDF, el lanzamiento y giro en un slot simulado, y el regreso al lobby. Los resultados de Chromium y WebKit corresponden a perfiles de navegador emulados con el flujo de Facebook simulado.

Después de ampliar el criterio, los nueve recorridos volvieron a pasar. La suite exige el tablero simulado visible, cambiar la apuesta de 10 a 20 sin ejecutar un giro y comprobar que el giro simulado posterior recibe el nuevo importe una sola vez.

Para aprobar el circuito completo de cada casino, comprobar en ambos teléfonos el alta o reingreso, el pase de Facebook, el mismo chat con CBU, el tablero del juego completamente visible sin burbuja y el regreso a Inicio con la burbuja. Registrar el caso dentro de Facebook y en el navegador externo. Comprobar que un control del juego responda, como cambiar el importe de la apuesta. El giro se prueba en modo demo o con saldo sin valor real.

Para cerrar la cobertura de juegos, inventariar los proveedores y rutas de lanzamiento del catálogo activo de cada casino. Probar dos o tres títulos por proveedor en Android e iPhone físicos e incluir las rutas distintas. Si hay menos de dos títulos para un proveedor, probar los que estén disponibles y anotar la cantidad. Registrar juego, proveedor, navegador, saldo previo, si llegó al lanzador, si apareció el juego, si la burbuja quedó oculta y qué ocurrió al volver a Inicio. Registrar por separado slots, casino en vivo y deportes cuando el catálogo los ofrezca. Revisar con saldo positivo los casos en que el proveedor rechaza la apertura con saldo cero.

### Ampliación en Android físico, 02/12/2026

Entorno de la pasada: Android 13, Chrome 158.0.8127.107 y gateways publicados. Se usaron cuentas de prueba. Se registran por separado las pasadas de Chrome y las pruebas nativas dentro de Facebook.

| Entrada | Resultado de alta, chat y transferencia |
| --- | --- |
| Rey de Ases `/272` | Envío del nombre con Enter. Credenciales visibles en 6,46 s. Desde «Acceder a mi cuenta» hasta `/entry` en 6,97 s. Chat y tarjeta visibles. «Copiar CBU» mostró «CBU copiado». |
| Ases del Norte `/l/asesdelnorte` | El CTA vacío enfocó el nombre. Enter envió el formulario y la landing llegó a `/entry`. El chat quedó utilizable y «Copiar CBU» mostró «CBU copiado». Esta pasada no produjo tiempos de credenciales ni de navegación fiables. |

El inicio de Ases del Norte expuso 45 accesos de catálogo que incluyen proveedores, categorías y deportes. El inicio de Ganamos NET expuso 21 grupos de rutas de slots, incluido un grupo sin nombre de proveedor. Estos conteos describen las pantallas investigadas. La unidad de aprobación sigue siendo cada título con tablero, respuesta a un control y regreso al chat.

| Casino | Juego y proveedor | Observación de tablero y controles |
| --- | --- | --- |
| Ases del Norte | Lucky Mariachi · Amigo Gaming | El proveedor abrió una pestaña. Desde el tablero, la configuración de la apuesta respondió al pasar de $40 a $60. |
| Ases del Norte | 3 Muertos · Amigo Gaming | El proveedor abrió una pestaña. Desde el tablero, el control cambió el importe de $30 a $45. |
| Ases del Norte | 5 Lions Megaways · Pragmatic Play | El lanzador apareció a los 2,89 s del toque en el título. En el tablero, el control cambió el importe de $200 a $210. |
| Ases del Norte | Joker's Jewels · Pragmatic Play | Tras cerrar el aviso de la promoción del juego, el tablero respondió al cambiar el importe de $120 a $150. |
| Rey de Ases | 5 Lions Megaways · Pragmatic Play | Desde el catálogo se observó el lanzador dentro de 7,0 s. Se abrió el tablero y se vio la apuesta seleccionada en $300 después de tocar `+`. Atrás volvió al catálogo. |
| Rey de Ases | Gold Party · Pragmatic Play | Tablero completo. El control `+` cambió el importe de $250 a $375. Atrás devolvió al catálogo. |
| Rey de Ases | Brilliant Gems · RubyPlay | El juego llegó a su introducción. En la pasada, «Start» no avanzó al tablero mediante los toques de Playwright. Queda repetir este caso con el toque físico y sin cambiar de sesión. |
| Ganamos NET | Volcano Rising SE · RubyPlay | El retest abrió desde el catálogo. El lanzador se observó a los 16,62 s. El tablero respondió al cambiar el importe de $100 a $150. Atrás volvió al Inicio, donde reapareció el chat. |

Se usó saldo $0 en estos títulos. La burbuja quedó fuera de la pantalla de juego. En Rey de Ases, Atrás devuelve al catálogo y el enlace Inicio recupera el chat. En Ases del Norte, cerrar la pestaña del juego devuelve al catálogo del proveedor. El enlace Inicio devuelve al lobby principal, donde se reabrió el chat original.

**Adjuntos de prueba.** En los chats de prueba de Ases del Norte y Rey de Ases, el Android recibió un PNG y un PDF sin datos bancarios. Se observó HTTP 200 del envío y cada adjunto apareció en la conversación. La selección se inyectó mediante Playwright en Chrome del dispositivo. Queda comprobar el selector nativo de la galería en ambos casinos, junto con las pruebas dentro de Facebook, instalación y recepción de notificaciones.

**Comprobación de entrada en Ganamos NET.** Se abrió un título de cada uno de los 18 grupos restantes, incluido el caso pendiente de RubyPlay. Ocho llegaron al lanzador y diez volvieron al catálogo al abrir su ruta desde la sesión iniciada. Se repitieron los casos en que la primera pasada confundió un marco de telemetría con el lanzador. Queda repetir los retornos desde la tarjeta visible del catálogo y verificar los tableros y los controles en los casos que llegaron al lanzador.

| Resultado de navegación | Títulos |
| --- | --- |
| Lanzador observado | Volcano Rising SE, MummyLand Treasures, Ganamos Thunder King, Ganamos Swipes: Match3, Ganamos Burning Coins 100, Ganamos Olympian Legends, Balloon, Ganamos Pink Joker: Hold And Win. |
| Volvió al catálogo | 3 Muertos, Lucky Penny 3 Pots: Super Wheel, Ganamos BonBon, Ganamos Joker Millonario, Ganamos Buffalo Song, Vamos, Ganamos!, Kong Crush X2500, Pickaxe Drop, 40 Charming Joker High RTP, Aztec Magic Megaways. |

**Comprobación de entrada en Ases del Norte.** Las 45 rutas de catálogo respondieron HTTP 200 en la primera pasada. Entre ambas pasadas se observaron 38 llegadas a un proveedor. En MaxWiin venció la espera del retest. En Ainsworth, Playtech, OneTouch, BetSoft Gaming, FastGames y OrtizGaming no se observó el destino del proveedor durante la ventana de prueba. Estas incidencias corresponden a la ruta abierta desde una sesión autenticada. Falta reproducirlas tocando la tarjeta en el casino y comprobar dos juegos con controles por cada proveedor restante.

**Comprobación de entrada en Ganamos+.** Con la cuenta de prueba de saldo $1, se abrieron dos títulos por cada uno de los 29 grupos del catálogo de slots. De 58 entradas, 54 llegaron a un lanzador o marco del proveedor. En Phoenix Star Super Pot, Jump!, Hot Spin y Fortune Clover 40 no se vio el destino dentro de la ventana de observación. Al abrir Phoenix Star Super Pot desde su tarjeta, el gateway mostró «No pudimos abrir el juego». «Reintentar» reprodujo HTTP 400 con `status: false` en `/api/games/single/2017`. «Volver al Inicio» devolvió al lobby y recuperó la burbuja de Atrio. El tablero y los controles solo se consideran aprobados para los títulos verificados en la ficha de Ganamos+.

**Comprobación de entrada en Rey de Ases.** Se observaron destinos de Pragmatic Play, RubyPlay, KA Gaming, Boongo y Popok Gaming en la pasada del catálogo. En 3Oaks y AI Generated solo se detectó telemetría externa durante la comprobación programada. El filtro de NetEnt no se pudo volver a localizar al regresar al catálogo. Queda completar la comprobación de los demás filtros y probar los tableros y controles fuera de los casos de Pragmatic registrados.

## Diagnóstico de rechazos de los cuatro gateways

En local, los cuatro proxies usan `casino-upstream-logging.ts`. Ante un HTTP 4xx/5xx se registra casino, ruta, método, estado, duración y los campos de diagnóstico del cuerpo. Para HTML se registra el título o encabezado. El log indica cuando el cuerpo está vacío, supera 8 KiB o no pudo leerse a tiempo. Ganamos NET y Ganamos+ también registran los casos en que una respuesta del lanzador no trae un pase válido pese al éxito HTTP. El módulo se compara con `node scripts/sync-casino-upstream-logging.mjs --check`. Falta publicar y verificar la visibilidad de los logs en los entornos activos. El resto de las aplicaciones y los errores que ocurran directamente en la página del proveedor requieren sus propias comprobaciones.

Commits locales de diagnóstico. Rey de Ases `fa66bf9`, Ases del Norte `a104820`, Ganamos NET `87c9203` y Ganamos+ `d13071a`. Pasaron 2.694 pruebas unitarias, la verificación de tipos y los nueve recorridos emulados de Facebook. Se comprobaron el diagnóstico del 403 de Pragmatic, la preservación de la respuesta original y el filtrado de tokens y credenciales en el módulo compartido.

### 02/12/2026 — revisión del resto de las aplicaciones

| Proyecto | Hallazgo y cobertura local añadida |
| --- | --- |
| Builder y Landing Clásica | El acceso registraba un error genérico al fallar el puente de gateway o el alta en API2. Ambos incorporan el código y mensaje diagnosticables. Se conserva la decisión original de reintento. |
| Atrio y NexoBet | El enlace con PBAdmin presentaba el mensaje al usuario y perdía el diagnóstico en el log del servidor. Se registra el rechazo del puente sin registrar el cuerpo exitoso, el secreto ni los datos de identidad. |
| Panel3 | El cliente registraba el cuerpo completo y la URL de un 500 en la consola. Conserva la operación, el estado y el extracto diagnóstico. Omite parámetros de la URL y el cuerpo crudo. |
| API2 | Resend registraba el cuerpo crudo y objetos de error. El cliente conserva estado y diagnóstico filtrado, con el mismo resultado ante fallos. Los circuitos financieros conservan sus diagnósticos y requieren revisión con el responsable de API2. |

El módulo `upstream-error-diagnostics.ts` se sincroniza con los diez proyectos. La revisión cubre los caminos indicados y mantiene abiertos otros clientes, tareas de fondo y fallos que ocurren directamente fuera de los gateways. Los cambios de este lote siguen locales.

Se verificaron los cuatro casos de integración de Builder, los 53 casos de Landing Clásica, seis comprobaciones de Atrio sin base, 33 pruebas de NexoBet y los casos dirigidos de los cuatro gateways. Ganamos+ tiene un caso específico para el rechazo de saldo con HTTP 200. Pasó el chequeo de tipos de API2 desde su ruta canónica, y los chequeos de Atrio, NexoBet y Panel3. En Builder, el chequeo acotado resolvió las declaraciones de `next/server` desde la instalación de la misma versión de Next disponible en NexoBet. La prueba de base de Atrio requiere Docker, que no está instalado en este entorno.

La suite de extensiones de Panel3 pasó 45 casos y se detuvo esperando el texto «14 gateways». El checkout aislado de la versión anterior reprodujo el mismo fallo después de los mismos 45 casos.

Commits locales de este lote en los otros proyectos. Landing Clásica `88faf1f`, Atrio `14e9f9c`, NexoBet `3d6e3bb`, Panel3 `f74bdd0`, API2 `8ce7b84f`, Rey de Ases `61a9145`, Ases del Norte `837f44d`, Ganamos NET `17de91c` y Ganamos+ `2828b1b`.

## 2026-12-07 · Recarga del inbox del asesor y regreso a Safari

En Chrome, con la sesión del asesor abierta, una recarga de producción volvió a mostrar los filtros y las conversaciones en unos 3,3 segundos. La espera de varios minutos informada por el usuario no se reprodujo en esa medición. El código montaba dos copias del inbox y mantenía las dos suscripciones y sus consultas incluso cuando una copia estaba oculta.

Atrio ahora monta una sola copia. El inbox de Atrio y NexoBet carga las respuestas rápidas que necesita el chat y difiere los datos de Configuración hasta entrar en esa sección. Obtiene el proveedor junto con la conversación y pide únicamente la última conexión del campo de metadatos. Las claves foráneas de ambas relaciones se comprobaron en los dos esquemas desplegados. La indicación de carga usa la presentación existente.

La recuperación del lobby tras una pausa larga en Safari usa el ingreso normal en los cuatro gateways. La prueba local en WebKit y Chromium ejercita el ciclo de visibilidad, la vuelta desde el historial, el chat abierto y una partida en curso. La medición posterior al despliegue y la comprobación con Safari en un iPhone físico quedan pendientes.

Commits locales de esta corrección de recarga. Atrio `7567b337`, NexoBet `ffa2824`, Rey de Ases `2fef485`, Ases del Norte `291cda9`, Ganamos NET `b86950a` y Ganamos+ `ae2617a`. La medición de 3,3 segundos corresponde a la versión que ya estaba publicada.

En el panel de Atrio, al pasar del inbox a Configuración, una acción de lectura comprueba la sesión actual y obtiene los ajustes de ese asesor. La navegación conserva el panel y la URL de la pestaña. La prueba de la acción comprueba que no se consulta el inbox ni se programa el envío de compras. Las pruebas de Chromium y WebKit abren la pestaña, vuelven al inbox mientras se cargan los ajustes y comprueban el reintento después de un fallo.

En los cuatro gateways se reprodujo una excepción al intentar leer el documento del casino durante un cambio de origen. Se cancela ese refresco si el lobby no puede identificarse. También se cancela si el jugador estaba en una partida. El regreso desde segundo plano en un lobby accesible sigue la regla de los cinco minutos.

## 2026-12-08 · El chat queda bloqueado tras una conexión lenta

En los cuatro gateways el documento del chat quedaba inerte tras el error de conexión. La prueba reprodujo el bloqueo con un chat cargado que todavía no había enviado su señal de disponibilidad. Al continuar o cerrar y reabrir, el gateway ahora libera el recuadro. Si el documento seguía cargando, lo presenta al terminar. La prueba verifica esas tres variantes y conserva la confirmación de disponibilidad escrita por el widget.

Corrección en Rey de Ases `a339ddb`, Ases del Norte `2158737`, Ganamos NET `bad5275` y Ganamos+ `dfc996d`. La verificación local de recuperación usa `node scripts/check-gateway-chat-visibility.mjs --recovery-only`. Repetir con `--compat` comprueba los recursos compatibles.

## 2026-12-10 · Resumen de redirección de Atrio durante la consulta

En Builder `5b845f24`, la vista previa mostraba cero destinos al abrir el editor, incluso con una asignación guardada. La prueba retuvo la respuesta de Atrio y reprodujo ese estado. Durante una consulta pendiente o fallida el resumen ahora muestra «Destinos de Atrio por confirmar» hasta cargar las plataformas requeridas. Las filas disponibles se pueden ver mientras se confirma el total.

El commit `Report unresolved Atrio destinations accurately` incluye la prueba de navegador con un destino guardado, una respuesta válida vacía y un error del servicio.

## 2026-12-19 · Entrada por gerencia y regreso al catálogo

Al comparar los enlaces 277, 278, 272 y 282 con cada casino directo se observaron demoras de ingreso, pérdida de posición y una invitación que cortaba el desplazamiento. En Rey se reprodujo el segundo formulario de escritorio. En NET hubo fallas de lectura de saldo. Ganamos+ abre juegos externos fuera del documento que contiene la barra del casino.

La prueba local `node scripts/check-gateway-agency-journeys.mjs --linked-login` comprueba un solo pedido privado de ingreso y una sola autenticación de jugador antes de abrir el chat con la cuenta correcta. Sin el parámetro cubre el alta y regreso. `check-gateway-catalog-return.mjs` prueba la posición en Chromium y WebKit. `check-native-client-install.mjs` comprueba la invitación compacta y los gestos. Para Rey se agrega `scripts/check-rey-desktop-login.mjs` en su repositorio.

En API2, el cliente anterior de Rey confundía fallas de consulta con jugadores inexistentes y el de Ases aceptaba coincidencias parciales. La corrección local se prueba con `npm run test:gateway-membership` usando los clientes reales y respuestas simuladas. La prueba `gateway_agency.mysql.test.ts` cubre también los identificadores históricos de Ganamos+ que MySQL compara sin distinguir mayúsculas. Antes de publicar, verificar el formato de la ficha de Ases, el rechazo de jugador inexistente de Rey y los tiempos reales de `gateway_ownership.durationMs` en el entorno de prueba.

En una comparación posterior, usar la misma cuenta en ambos recorridos, separar ingreso de recepción del catálogo, medir apertura y regreso del juego, desplazamiento y pantallas vacías. El POST de ingreso exitoso ofrece las duraciones `routing`, `bridge`, `casino` y `session` en Server-Timing. Estas duraciones no incluyen el renderizado del lobby. Los ensayos locales con servicios simulados no miden el tiempo de red del celular.

### Control del 21 de diciembre de 2026

La referencia de producción se tomó antes del nuevo lote local con cuatro enlaces de Atrio y uno de NexoBet. El informe y el CSV están en `Auditorias/Gateways-20261221` del workspace. Se separaron las cinco altas reales del ingreso posterior con esas mismas cuentas. En dos altas se interrumpió la observación del primer catálogo al abrirse el aviso de edad. Se confirmó una sola alta por enlace. No hubo cargas ni apuestas.

En el Xiaomi por Wi-Fi, Ganamos NET tardó 14,50 s de mediana desde el envío de credenciales hasta detectar el lobby por gateway y 2,34 s por la web directa. El primer POST del gateway respondió en 1,38 s y la espera desde el cambio de página fue de 12,44 s. En una lectura el saldo y el aviso de edad recién se detectaron a los 11,77 s. El control del aviso también agrega tiempo. En Rey con NexoBet reapareció el segundo formulario en PC. La detección del catálogo puede anteceder al cierre del chat. Son muestras pequeñas con cuentas recién vinculadas.

Al repetir la prueba, separar el alta del ingreso y distinguir una confirmación reciente de la revalidación en API2. Registrar momento del aviso de edad, primera cabecera con saldo, catálogo visible y primer desplazamiento efectivo. En Ganamos NET verificar el trabajo del navegador tras la navegación. En Rey comprobar también el segundo formulario. En NexoBet falta una gerencia de prueba activa de Ganamos+ para verificar el primer ingreso desde WhatsApp en producción.

Las pruebas locales cubren la caída del enrutamiento, las solicitudes concurrentes, la compatibilidad de versiones, la inversión de rol, la reparación de cookie, el aislamiento de WhatsApp y el rollback de Rey. Con PostgreSQL 17 local, la mediana de guardado de una vinculación existente pasó de 57,5 a 43,5 ms y la del primer vínculo de 59 a 38 ms, con 36 muestras por combinación. La prueba de sesión ahorra 344 bytes de JSON en el ejemplo de Rey y conserva la comprobación de la cookie. Estas cifras no miden el ahorro de extremo a extremo.

### 21 de diciembre de 2026 · Enrutamiento concurrente en el Worker de Ganamos+

Con el módulo local previo y una respuesta simulada de pertenencia de 500 ms en workerd 1.20261006.1, finalizar el primer manejador a los 150 ms dejó la segunda y la tercera consulta esperando hasta el límite de prueba de 1,8 s. Cancelar sólo la conexión del cliente no reprodujo el bloqueo. Invalidar una ruta durante la lectura también permitió guardar una respuesta anterior al rechazo.

La prueba local del módulo corregido devolvió 200 en las dos consultas posteriores y resolvió la tercera desde caché. Al invalidar durante la primera lectura devolvió NexoBet a partir de la segunda en lugar de conservar Atrio. Para repetir, usar dos solicitudes a la misma gerencia con la primera lectura demorada. Terminar el primer manejador antes de que reciba la respuesta y consultar una tercera vez. En otra pasada, invalidar antes de la segunda lectura y cambiar la respuesta simulada. Los casos se cubren también en `gateway-chat-backend.test.ts` de los cuatro gateways. Falta verificar la versión desplegada del Worker después de publicar.

## 24/12/2026 · Recarga T9 sin teléfono y protección del ingreso

Se detectaron tres recargas cuyo primer pago estaba fechado y vinculado. La ausencia de teléfono y gerencia cortaba la búsqueda antes de validar ese vínculo. Hubo 1.651 registros de reintento al corte de la auditoría. Las tres corresponden a días posteriores al primer pago. Al aplicar la regla del mismo día de Buenos Aires deben cerrarse como omitidas. El error precede al contacto con Meta. No volver a cargar ni reenviar esas operaciones.

Cobertura en `scripts/check-journey-context-isolation.mjs`, `scripts/check-purchase-deferred-ingest.mjs`, `frontend/tests/metaVisit.test.ts`, `metaJourneyRecovery.test.ts` y `metaJourneyQueue.test.ts`. Verificar que un segundo usuario en el mismo dispositivo no herede correo, teléfono o nombre, que una caída de Pixel no impida avanzar y que el primer envío y el cron no puedan cerrar el mismo evento con reservas diferentes. En Clásica comprobar los dos generadores de servidor además de los recursos del navegador.

En la verificación local del 24/12 se reprodujeron el consumo de intentos por errores de configuración, la acumulación de contexto vencido y la pérdida de la URL de origen para el alta desde una landing de gateway. En un PostgreSQL 17 descartable con PostgREST 14.1 se limpiaron 1.205 filas vencidas, se difirió una sin incrementar el contador y dos procesos entregaron siete eventos distintos con el transporte de Meta simulado. La fila de WhatsApp ajena a esa cola quedó intacta.

`frontend/tests/template7Preparation.test.ts` distingue la solicitud firmada y la cabecera enviada desde un cliente público para el mismo dominio. Se verificaron localmente las dos rutas de alta en los cuatro gateways. `frontend/tests/pixelScope.test.ts` cubre el inicio de T7, T8 y T9 con y sin promesa de identidad. El control `scripts/check-template7-prepare-dependencies.mjs` distingue las dependencias inmediatas de las que se cargan después de responder. Comprueba que el módulo compartido de cookies sea puro y que la preparación no cargue el cliente de base de datos.

## 25/12/2026 · Diagnóstico de la prueba CAPI

En Builder la versión 20 de `conversions-test` devolvía al panel y registraba en consola un diagnóstico con la URL autenticada de Meta, datos de la conversión y respuestas sin filtrar. La revisión del código desplegado confirmó esa ruta. No se consultaron registros de clientes ni se comprobó si una llamada real dejó credenciales en registros históricos.

La corrección `235c9b6e` conserva la autenticación del usuario y el pedido a Meta. El panel recibe el tipo de evento, el origen de la muestra, el estado HTTP y el resultado del acuse. Se quitó el registro del pedido completo. La función de prueba utiliza las dependencias actuales de Builder. En caso de uso anterior, revisar los accesos a los registros y rotar las credenciales que pudieran haberse visto afectadas.

En local pasaron la comprobación de tipos y las cinco pruebas de `submit_test_event_test.ts` con transporte simulado, incluidos errores que reproducen la URL. Supabase confirmó en producción la versión 21 activa y se cotejaron los diez archivos del paquete con las fuentes locales. El GET respondió 405 y el POST sin autorización respondió 401. Ninguna prueba envió eventos a Meta.

### 25/12/2026 · Aislamiento de las muestras de Admin → Tests

La versión 21 todavía elegía una conversión del usuario y podía reenviar identificadores, datos del jugador, fecha e importe originales. [Meta explica que los eventos con `test_event_code` se usan para medición y segmentación](https://developers.facebook.com/documentation/ads-commerce/conversions-api/using-the-api#testEvents). El panel recomienda usar un píxel de prueba. No se comprobó un impacto histórico en las estadísticas.

El commit `27a1747a` limita la consulta a la configuración del titular autenticado. Contact, Lead y Purchase usan una muestra ficticia nueva por solicitud, con la hora actual y sin teléfono, IP ni cookies de jugadores. Purchase simula una primera carga por cero en la moneda configurada. Se respeta la desactivación de CAPI de ese espacio. El token viaja en el encabezado de autorización y el envío rechaza redirecciones, omite caché y vence a los ocho segundos. El flujo productivo de conversiones y la prueba de conexión de Integraciones no cambiaron.

Supabase confirmó activa la versión 22 de `conversions-test`. Se cotejaron los diez archivos con Git y se verificaron GET 405, POST sin autorización 401 y OPTIONS 200. Pasaron 201 pruebas de Deno, 66 escenarios simulados de entrega, el control de tipos del panel y la comprobación del aviso renderizado. No se consultaron conversiones de jugadores ni se enviaron eventos a Meta.
