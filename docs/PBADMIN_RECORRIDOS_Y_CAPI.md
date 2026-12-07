# Recorridos de WhatsApp y desempeño por gerente en Builder

Builder mide cuántos recorridos inicia la publicidad, cuántos contactos escriben y cuántos hacen una primera carga o vuelven a cargar. Los resultados se pueden comparar por gerente de PBAdmin. Una gerencia tiene un gerente y un gerente puede tener varias gerencias. Una gerencia puede recibir eventos de distintos bots del mismo gerente.

## Por qué guardamos estas identidades

El flujo histórico enlazaba el `CONTACT` del CTA con el mensaje de WhatsApp a través de `promo_code`. El teléfono identificaba al contacto y el código identificaba su recorrido. El teléfono podía aparecer en varias landings, gerencias y bots. Una búsqueda global del último código por teléfono podía recuperar la campaña equivocada.

Por ejemplo, el jugador entra por la landing X de la gerencia A, habla y carga. Más tarde entra por la landing Y de B, habla y carga. Cuando vuelve a cargar en A, el último código global puede ser el de Y. La compra trae `agency_id` de A y `manager_id` del bot. Builder conserva la operación en A y comprueba el recorrido compatible de A. API2 también pasó a consultar su registro de mensajes por bot, gerencia y teléfono. [Prueba histórica A → B → A](../supabase/functions/conversions/event_attribution_test.ts) · [Auditoría de API2](../../api2/docs/validation/tracking-scope-old-copy-20261030.md)

El incidente de Ailuc empezó con un píxel anterior en la landing publicada. La auditoría posterior encontró compras de otros clientes sin atribución verificable. En 17 casos había una primera compra enviada y una compra posterior con otra gerencia y sin código. Esos registros históricos carecían del contexto necesario para comprobar que pertenecían al mismo gerente. [Registro del incidente](HISTORIAL_DE_INCIDENTES_Y_REGRESIONES.md#builder--píxel-distinto-en-una-landing-publicada-y-recompras-entre-gerencias)

La identidad comercial es el cliente de PBAdmin dentro de su administración y del workspace de Builder. El nombre visible ayuda a elegirlo. El cambio de nombre, bot o gerencia conserva su identidad. La gerencia identifica dónde ocurrió cada operación. El ID del bot identifica la línea que la informó.

## Ejemplos de clasificación

| Secuencia | Resultado |
| --- | --- |
| Pepito recibe un primer mensaje firmado con `X-123` en A. El jugador carga dos veces en A. | Primera compra y recompra del recorrido `X-123`. |
| El mismo jugador sigue con Pepito y carga en B después de la primera compra en A. Existe una sola campaña publicitaria compatible y verificable. | Recompra del mismo recorrido. La operación y la cuenta del casino se registran en B. |
| Después llega un primer mensaje firmado con `Y-456` y la carga corresponde a ese recorrido. | Primera compra de `Y-456`. Una carga posterior con evidencia de `X-123` puede volver a ese recorrido. |
| El mismo teléfono llega a B con dos campañas compatibles del mismo gerente y sin código. | Se conserva la evidencia de origen del contacto. La compra queda sin una campaña comercial inferida. |
| Otro gerente informa una compra del mismo teléfono. | Builder evalúa la evidencia propia de ese gerente y conserva la cuenta y la gerencia informadas en la operación. |
| Llega un Lead después del pago. | Se agrega el hito y, cuando hay evidencia, el origen del contacto. El pago conserva su importe, identificador, clasificación y estado CAPI ya guardados. |

Builder guarda una sola clasificación de cada compra. Estadísticas, Desempeño, el envío CAPI y los reintentos leen ese resultado. La primera carga y las recargas respetan los switches del píxel y el plazo de envío. Los eventos históricos conservan sus resultados previos.

## Filtros y costo

En Filtros globales, **Gerente** reduce las opciones de **Gerencia (ID)** al gerente elegido. Con Todos los gerentes se muestran todas las gerencias del workspace. En la tabla de Desempeño, el costo por mensaje se guarda por gerente, moneda y mes. Si Pepito fija $100 y recibe 60 mensajes en A y 40 en B, su gasto combinado es $10.000. Al filtrar A, se muestran $6.000.

El informe distingue el gerente que captó el contacto del que informó el pago. Para un CTA todavía sin mensaje, Builder puede usar una gerencia asignada si, dentro de ese workspace y moneda, hay una sola asociación observada con un gerente. Un registro sin evidencia suficiente queda en **Sin gerente identificado**. Las opciones de gerencia reflejan las relaciones disponibles en el conjunto consultado. Disponibilidad combina las muestras de las gerencias incluidas en la consulta.

## Campos del JSON de API2

| Clave | Uso |
| --- | --- |
| `action` | Hito interno en Builder. `FIRST_CUSTOMER_MESSAGE` es el primer mensaje por WhatsApp. Builder acepta `LEAD` de emisores históricos. `PLAYER_USERNAME` informa que se solicitó o entregó un usuario. `PURCHASE` registra la compra, cuya clasificación calcula Builder. |
| `action_event_id` | Identificador estable del hito para deduplicación y trazabilidad en los reintentos. |
| `promo_code`, `promo_code_prefix`, `promo_code_suffix` | Código completo del recorrido, prefijo asociado a la landing y sufijo de la visita. El código completo permite vincular el mensaje con el contacto que guardó Builder. |
| `phone` | Identificador del contacto en WhatsApp. El ámbito incluye el workspace y el cliente de PBAdmin. |
| `agency_id` | Gerencia de casino que recibió el hito o la operación. Evita atribuir una carga de A a la campaña de B cuando un código anterior viene en el mensaje. |
| `manager_id`, `bot_phone` | ID del bot y su número. En un tándem, el evento puede conservar el bot de captación para continuar la atribución. |
| `observed_manager_id`, `mkt_pair_id` | Línea que vio el evento y tándem de WhatsApp, cuando corresponde. |
| `pbadmin_administration_id` | ID de la administración PBAdmin. En API2 proviene de la asignación del bot. |
| `pbadmin_user_id` | ID del usuario de PBAdmin asignado al bot. Es la identidad estable del gerente de los informes. |
| `pbadmin_user_name` | Etiqueta del gerente para Builder. API2 toma el nombre de `users.full_name` y usa el correo de la cuenta de PBAdmin cuando falta. |
| `player_username` | Usuario de la cuenta del jugador en la gerencia de la carga, cuando API2 encuentra la credencial de esa gerencia. Emisores históricos pueden traer el teléfono. |
| `amount`, `currency` | Importe y moneda cuando el emisor la informa. Las compras pueden resolver su moneda a partir del workspace y de la asignación. |
| `full_name`, `is_valid_receipt` | Nombre detectado para el jugador y resultado de lectura de comprobante, cuando están disponibles. |
| `transaction_id`, `coelsa_id` | Referencias de la operación para deduplicación. Pueden llegar nulas según la fuente. |
| `dateTime`, `timestamp`, `event_time` | Hora ISO, milisegundos y segundos, respectivamente, según el contrato del emisor. Builder conserva la hora del evento al reintentar. |
| `milestone`, `first_customer_message_action_event_id`, `occurred_at`, `observation_proof` | En `PLAYER_USERNAME`, indican `requested` o `sent`, el ID del primer mensaje, la hora y la prueba del hito. |

La cabecera `X-PBAdmin-Tracking-Signature` vincula el JSON enviado con su destino en Builder. Los IDs y la etiqueta del gerente son datos internos de Builder. Meta recibe el evento y la clasificación configurados para el hito.

El nombre de un usuario existente se puede cambiar en **Usuarios → Editar → Nombre visible** en Panel3. Builder recibe la etiqueta en el próximo hito firmado elegible de ese usuario. Usa la más reciente entre los eventos consultados. Los eventos anteriores conservan la etiqueta con la que se registraron. Si Builder conoce el ID pero todavía carece de etiqueta, muestra **Gerente N**.

### Ejemplo abreviado de una recarga en B

El primer mensaje y la primera compra se registraron en A con el código `X-123`. El comprobante siguiente llega al bot 914 de B sin un código explícito. Si Builder verifica un único recorrido pagado de Pepito para ese teléfono, guarda la compra en B y la contabiliza como recompra de `X-123`.

```json
{
  "action": "PURCHASE",
  "action_event_id": 152535,
  "phone": "5491100000100",
  "promo_code": null,
  "agency_id": 157,
  "manager_id": 914,
  "pbadmin_administration_id": 10,
  "pbadmin_user_id": 76,
  "pbadmin_user_name": "Pepito",
  "player_username": "ana_en_b",
  "amount": 10000,
  "currency": "ARS",
  "event_time": 1796303197
}
```

## Verificación de la consulta de compras

Se midió la búsqueda del pago anterior de `20261205163041` con `EXPLAIN (ANALYZE, BUFFERS)` sobre 240.000 registros sintéticos en PostgreSQL 17.11. Se probaron la primera compra, una recompra con recorrido PBAdmin y una recompra con vínculo histórico. La consulta usó los índices existentes, leyó entre 9 y 10 bloques en caché y tardó entre 0,16 y 0,24 ms. En 50 transacciones por caso, desde el candado concedido hasta confirmar la transacción de la prueba, la mediana fue de unos 2 ms y el percentil 95 de 3,1 a 4,2 ms. La prueba cubre la búsqueda bajo el candado en una base local, sin escrituras concurrentes ni la operación completa del receptor. Se conservaron los índices actuales. [Referencia de EXPLAIN](https://www.postgresql.org/docs/17/using-explain.html)

## Orden de publicación

Aplicar las migraciones pendientes de Builder en orden. Este cambio requiere `20261205052732`, `20261205055634` y `20261205163041`. Después se publican el receptor, el reintento y el panel. El alta de usuarios requiere que MySQL tenga la migración existente de `users.full_name` antes de ofrecer el campo en Panel3. La implementación de API2 se entrega en local para su despliegue por el programador.

## Omisiones CAPI de hitos de WhatsApp

El pedido o la entrega de usuario y el primer mensaje son hitos de Builder. Si su configuración prevé un evento de Meta, el emisor evalúa el píxel, el workspace y el filtro de origen antes de enviarlo. Para los recorridos verificados, una omisión queda en la trazabilidad del hito como `skipped`. El detalle aparece en la columna del hito en Conversiones → Vista técnica. La omisión conserva los datos técnicos que recibió Builder, el motivo y, cuando se puede determinar, el nombre del evento configurado. Un píxel ausente o sin configuración puede impedir identificar ese nombre. Los hitos sin evento muestran su motivo en tono neutro. La omisión carece de solicitud, estado HTTP y acuse de Meta.

Una omisión y un envío usan la misma identidad del hito. La omisión queda fuera de los reintentos automáticos de Meta. Si API2 vuelve a entregar el aviso dentro de la ventana de siete días y la configuración ya permite el envío, Builder puede reclamar el mismo evento una sola vez. La omisión se muestra en tono neutro y no modifica el color de la fila.

## Entrega y reintentos CAPI de WhatsApp

El receptor y `retry-failed-conversions` usan el mismo transporte HTTP y criterio de acuse para Purchase, Lead, Contact y los eventos configurados para hitos de WhatsApp. Cada origen prepara su JSON. Los eventos derivados de WhatsApp guardan el cuerpo de envío en la cola privada, sin credenciales. El panel lee únicamente la proyección de trazabilidad autorizada. Tras un fallo transitorio, el proceso programado reenvía el mismo cuerpo, con el mismo ID y la misma hora, al píxel original con su credencial vigente. Comprueba el mapeo y los interruptores antes de reservar el intento. Luego del envío inicial hay hasta cinco reintentos, con esperas de 5 minutos, 30 minutos, 2 horas, 12 horas y 48 horas desde el fallo anterior. La cola permite enviar hasta siete días desde el hito. Un acuse confirmado, un rechazo definitivo, el último intento fallido o el vencimiento elimina el cuerpo privado de la cola.

Para desplegar, aplicar `20261206155145` y `20261206161338` en orden. Después publicar el frontend de Builder, `retry-failed-conversions` y `conversions`. La tarea programada que ya existe ejecuta los reintentos.


### Lectura de la tabla y de la redirección — 06/12/2026

En Tabla → Aplicar filtros, «Evento de Meta actual» selecciona filas por el evento que muestra su estado. El selector vive en Tabla y la selección se conserva al volver desde las demás vistas. Un hito alcanzado muestra su nombre y abre el detalle si el JSON está disponible. El más avanzado queda en esmeralda y los anteriores en grafito. La columna contigua sigue mostrando el evento asociado.

El resumen de redirección reúne en una fila el nombre, ID, modo, tipo y, cuando corresponde, horario y cuota o peso de cada gerencia. El indicador toma la disponibilidad de números publicitarios activos del tipo asignado, según el directorio de Builder. Hasta confirmar la lectura se muestra en gris.
