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

## Compra confirmada y recepción en Meta

Para auditar primera compra y recompra por operación, ejecutar primero `t9-confirmed-purchases-export.sql` en el chat correspondiente con `advisor_id`, `since` y `until`. El resultado es una sola matriz JSON. Usar esa matriz como variable de psql `confirmed_json` en `t9-purchase-reconciliation.sql`, en la base de Builder, con el UUID `owner_id` del espacio correcto y el corte `as_of`. Ambos archivos son de lectura. El cruce se hace por la referencia exacta enviada, identifica diferencias de importe y moneda y conserva los IDs de evento para auditar reintentos. Si se acreditó desde fuera del sistema se necesita el recibo del casino y la referencia real para incluir el caso. «accepted» significa que el historial guarda la aceptación del evento por Meta. La atribución a una campaña se comprueba por separado.

## Avisos en Telegram

En Notificaciones, la opción **Recorrido de Template 9** usa los destinos Telegram activos del propietario. Está apagada de fábrica. Una evaluación cada cinco minutos busca al menos cinco intentos sin completar una etapa y cero éxitos en una ventana de 30 minutos, con cinco minutos de gracia. Con ingreso manual, la espera del jugador leyendo sus credenciales empieza a contar para el chat recién cuando toca **Continuar**. Se ignoran los intentos identificados como sintéticos. La ausencia de telemetría indica un caso a investigar.

Por cada incidente se guarda una apertura y una recuperación por destino. El sistema cierra el incidente al observar un éxito posterior. Las entregas usan reservas con vencimiento y hasta cinco intentos. Si Telegram acepta el envío y se pierde su respuesta, un reintento puede repetir el mensaje. La configuración usa el bot, los destinos y la credencial de cron que ya tiene Builder.

## Prueba del sitio publicado

El workflow `t9-published-smoke.yml` corre tras recibir un `deployment_status` exitoso de producción o por ejecución manual. Configurá `T9_SMOKE_LANDING_URL` en las variables del repositorio con una landing dedicada, slug `qa-...`, sin publicidad ni píxel de clientes y con un asesor de prueba. Revisá que el proveedor de despliegue publique ese evento en GitHub. Si la URL falta, la comprobación falla de forma visible. Cada ejecución crea una cuenta de prueba, envía el formulario con el teclado, continúa según el modo de ingreso y verifica que se pueda escribir y que el botón de copiar sea accionable. No genera transferencias ni envía mensajes al asesor.
