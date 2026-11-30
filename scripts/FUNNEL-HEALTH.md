# Salud del recorrido de Template 9

Son consultas de soporte de solo lectura. La primera se ejecuta en la base del colector de Builder o de NexoBet, con la tabla que corresponde a ese producto. La segunda se ejecuta en la base de chat de Atrio o NexoBet. Seleccioná un servicio de conexión de lectura autorizado para la cuenta. Las funciones de estos productos resuelven el propietario de la landing y el asesor al registrar la evidencia.

En ambos informes `since` es inclusivo y `until` exclusivo para el comienzo de un intento. `as_of` permite observar completamientos posteriores al fin del período elegido, hasta la hora actual. Elegí una `grace` de observación adecuada al análisis. Es una duración ingresada para esta consulta. El código no configura alarmas con ese valor.

## Acceso

```sh
psql "service=builder_readonly" -v ON_ERROR_STOP=1 -v events_table=entry_funnel_events -v owner_id="$OWNER_ID" -v landing_id="$LANDING_ID" -v since="$SINCE" -v until="$UNTIL" -v as_of="$AS_OF" -v grace="$ENTRY_GRACE" -v manual_continue=true -f scripts/t9-entry-health.sql
```

Para la landing nativa de NexoBet, usá su conexión y `events_table=nx_entry_funnel_events`. Para ventanas en las que la landing tenía otra modalidad de acceso usá `manual_continue=false`. Si cambió la modalidad en el medio, consultá cada período por separado.

Cada fila corresponde al primer clic observado de un intento con identificador. Los reenvíos del mismo hito y los eventos de otro propietario no completan la secuencia. Los intentos marcados como sintéticos quedan identificados. La procedencia del resto es desconocida. La falta de una marca puede deberse a entrega parcial de telemetría.

- `click_without_observed_account` y `account_without_observed_chat` son candidatos a investigar una vez pasada la gracia.
- `credentials_without_observed_continue` indica que se mostraron credenciales en modalidad manual y falta observar el toque. No permite atribuir esa espera al casino.
- `missing_account_marker` señala que hay evidencia de una etapa posterior. `chat_observed` indica que se registraron el alta y el chat utilizable. `login_at` permite revisar por separado la confirmación del casino.
- `browser` y `device` describen el navegador que hizo el clic a partir de categorías amplias. Los eventos anteriores a la migración, agentes desconocidos y proxies que no comunican ese dato figuran como `unknown`. Un navegador que se identifica como escritorio puede ocultar que corre en una tablet. La base recibe solo la categoría. Para tiempos de servicio y de lectura usá `template9-three-stage-report.sql`, que trabaja con el reloj del intento. Este informe presenta horas de recepción por el colector.

## Comprobantes

```sh
psql "service=atrio_readonly" -v ON_ERROR_STOP=1 -v advisor_id="$ADVISOR_ID" -v since="$SINCE" -v until="$UNTIL" -v as_of="$AS_OF" -v grace="$RECEIPT_GRACE" -f scripts/t9-receipt-health.sql
```

La cohorte corresponde a los chats del asesor. Un asesor puede recibir tráfico de varias landings. No se atribuye el archivo a una landing específica por compartir asesor. Las fotos y archivos sin análisis y los que el lector descartó quedan separados. Un reenvío se agrupa dentro del mismo chat cuando hay lectura exacta del mismo identificador alfanumérico de 22 caracteres. Otros formatos quedan como archivos independientes. El agrupamiento es diagnóstico.

`confirmation_linked` exige un registro de carga confirmada vinculado al mismo comprobante o a un reenvío del grupo, con el mismo asesor, jugador y conversación. `receipt_without_linked_confirmation` indica que falta esa evidencia. Puede haber una carga manual o un vínculo pendiente. No prueba un impago. Los tiempos y estados de API2 se pueden verificar con `scripts/diagnostics/receipt-load-timings.sql` en el proyecto Atrio. La agrupación considera los archivos desde el inicio de la ventana hasta el corte de observación. Una repetición de un comprobante anterior a la ventana puede entrar en ella. Los análisis se leen con su valor almacenado actualmente, no con una instantánea histórica de OCR.

## Entrega de avisos

Builder tiene un envío de Telegram ligado a las preferencias de salud de WhatsApp Cloud de cada propietario. Atrio tiene colas autenticadas para avisos de saldo de OpenAI y configuración de Tracking con destinatarios y textos propios. Estas consultas no reutilizan sus suscripciones para otro motivo.

Para encender avisos del recorrido, la integración propuesta es una preferencia separada del propietario, con los destinos internos habilitados de su cuenta. Un evaluador podría agrupar por propietario, landing, navegador, dispositivo y etapa, con volumen mínimo y umbral acordados. Para la acreditación, el asesor puede abrir la conversación identificada en el informe. Los períodos de lectura, la telemetría incompleta y los intentos sintéticos se distinguen de las pérdidas de servicio. Para avisar, conservar un incidente por grupo y período, actualizarlo con las repeticiones, y enviar una vez al abrir y otra al recuperarse. Hoy no se ejecuta un cron ni se envía un mensaje a partir de estas consultas.
