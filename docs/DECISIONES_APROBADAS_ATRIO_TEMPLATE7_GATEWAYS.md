# Decisiones aprobadas de Atrio Template 7 y gateways

Para registrar la aprobación, las pruebas, las capturas y la versión de cada etapa, seguir el [procedimiento de cierre](CIERRE_DE_ETAPAS.md).

En los proyectos del workspace, consultar el [historial de incidentes y regresiones](HISTORIAL_DE_INCIDENTES_Y_REGRESIONES.md) al recibir un reporte y antes de cambiar el recorrido afectado.

## 23/12 — Ingreso por gerencia: «Continuar a mi cuenta» en un dispositivo reconocido

Pedido explícito del usuario para los cuatro gateways (Rey de Ases, Ases del Norte, Ganamos y Ganamos+), con Atrio y con NexoBet como chat. Complementa la regla del 04/12 sobre salir del casino.

- Cuando el navegador ya abrió esa gerencia y creó ahí su cuenta, la pantalla `/<agency_id>` sin sesión abierta muestra «¡Hola de nuevo, usuario!», el botón «Continuar a mi cuenta» y, debajo, el enlace «Ingresar con otra cuenta», que abre el ingreso habitual con usuario y contraseña. Aplica también después de **Salir del casino**.
- Reconocer el dispositivo no abre la sesión: solo muestra el nombre de usuario. La sesión se abre cuando el jugador toca «Continuar a mi cuenta»; el casino valida la clave guardada de esa misma cuenta. No se pide nombre ni se crea otra cuenta.
- **Olvidar mi cuenta en este dispositivo** sigue pidiendo las credenciales: deja una marca que evita ofrecer la cuenta hasta el próximo ingreso verificado en ese dispositivo. Las elecciones de «Olvidar» anteriores a este cambio no tienen esa marca.
- Alcance: cuentas creadas por ese dispositivo en esa gerencia. Una cuenta importada con usuario y contraseña, un dispositivo sin cuenta o una primera visita ven el formulario actual, sin consulta adicional. Un enlace de referido no cambia.
- El chat (Atrio o NexoBet) responde la consulta desde su propia base, sin pedir nada a API2 ni escribir. API2 solo participa al continuar, con el pedido de credenciales que ya usaba el alta. Un chat que todavía no conoce la consulta deja el formulario actual.
- Pedir una cuenta nueva desde un dispositivo que ya tiene una y cerró su sesión informa: «Este dispositivo ya tiene una cuenta. Elegí «Ya tengo usuario» e ingresá con tu usuario y contraseña.»
- Verificación: `node scripts/check-gateway-agency-known-device.mjs` (cuatro gateways, Chromium y WebKit, móvil y escritorio), además de las pruebas de cada gateway, de Atrio y de NexoBet.

## Template 10 · Piloto de WhatsApp

Desde el 12/12, las landings de WhatsApp de `goldencajeros@gmail.com` registran interacciones del formulario y del CTA en `entry_funnel_events`. Constructor y Clásica envían nombres de hitos y tiempos mediante el colector existente. La base verifica el propietario y la plantilla antes de aceptar esos hitos. El colector descarta valores escritos y el seguimiento comercial conserva sus reglas.

El superadministrador habilita Template 10 desde Clientes → Administrar, en los permisos del cliente. El acceso inicial queda habilitado para la cuenta piloto de Golden Cajeros. El superadministrador puede editar Template 10 en las landings de clientes habilitados. Los clientes solo pueden usarla en su propio espacio. Usa la tarjeta, el logo y los colores de Template 9. La página o skin elegida define el diseño. El número, la asignación de gerencia, el mensaje y el envío del email siguen el recorrido de WhatsApp de Template 2.

La landing publicada se sirve en Builder y en Landing Clásica. El selector de páginas sirve para elegir la marca. La versión de diseño compartida conserva el registro de Template 9 en NexoBet.

El permiso controla el uso de Template 10 en el editor. Al revocarlo, las landings ya publicadas siguen disponibles para las campañas. Para volver a guardar una de esas landings corresponde elegir otra plantilla habilitada o restablecer el permiso.

Plantilla 10 conserva los eventos de Meta y el diagnóstico interno de entrada del recorrido de WhatsApp en Constructor y Landing Clásica. El título tiene dos frases en una misma línea y la segunda usa el color de la marca. Información tiene un solo campo. Captura de email agrega un campo opcional con el mismo estilo que WhatsApp en Template 9. El CTA abre WhatsApp sin un formulario intermedio.

## Template 9 · Acceso desde Facebook y ayuda de comprobantes

- En Constructor, Clásica y las landings servidas por el gateway, el CTA de alta puede iniciar el trabajo al emitir el pase y mostrar la misma pantalla de preparación en paralelo. Aplica a T9 con nombre validado y una identidad de navegador ya establecida. El pase conserva el intento si se reemite y el servidor valida la landing publicada y su asignación. Una solicitud por intento hace el alta. El resultado cifrado permanece disponible hasta que vence el pase inicial de cinco minutos o el gateway completa la entrega. El gateway emite en ese momento el enlace de entrada con vigencia propia. Si falla la emisión, el siguiente pedido puede retomar el mismo resultado. Si el proceso se interrumpe, la reserva vence 12 segundos después de la última renovación. Las recargas posteriores a la entrega usan la recuperación habitual de la cuenta. Activar `TEMPLATE9_EARLY_ACCOUNT_ENABLED=1` en los emisores después de aplicar la migración de Builder.

- T9 mantiene el marco, el tamaño y el logo del formulario al esperar y al mostrar las credenciales. «¡Cuenta creada!» usa la escala del título del formulario. El check discreto ocupa el subtítulo. Usuario y clave quedan en las filas de nombre y WhatsApp, con los botones Copiar de la ficha anterior. Con WhatsApp apagado se reserva la segunda fila sin dibujar un campo. El CTA principal conserva su lugar y tamaño, y al confirmar el alta usa mayúsculas y verde con un halo suave. Durante la espera con el botón oculto, la barra de progreso ocupa ese espacio. Las medidas de la landing se reutilizan si el ancho y el alto del viewport coinciden con una tolerancia de un píxel por dimensión. Las acciones de entrada, los modos de credenciales y la copia se conservan. Publicar los cuatro receptores de `/prepare` antes de activar los nuevos emisores de landings.
- Las landings de Builder, Clásica y NexoBet solicitan omitir el autocompletado de nombre. WhatsApp conserva el campo telefónico opcional y su teclado. Atrio y NexoBet solicitan lo mismo para el formulario de mensajes. La hoja nativa depende de Facebook y se verifica en Android físico.
- En Atrio y NexoBet «¿Cómo envío mi comprobante?» abre la guía desde la tarjeta bancaria. Al copiar correctamente el CBU o el alias, se prepara la ayuda para la misma conversación. El gateway la ofrece una sola vez al volver del segundo plano si el comprobante sigue pendiente. Si el navegador descarta la página, la misma pestaña recupera el aviso pendiente de la conversación al volver. Una recarga o navegación no crea un aviso de regreso. Ignora el regreso provocado por el selector y conserva la ayuda si se cancela la selección. Si hay otro diálogo, espera a que se cierre. El selector de archivos y los comprobantes ya adjuntos tienen prioridad. Si el navegador interrumpió un selector, se conserva su recuperación.
- Al volver al navegador interno desde un intento de apertura de Chrome en Android, cerrar el diálogo de espera, habilitar el botón de acceso y preparar otro pase de la misma sesión. El siguiente toque permite elegir abrir el navegador o continuar ahí, incluso si Android ocultó la página mientras mostraba su confirmación. Si la página permaneció visible, se ofrecen ambas opciones en el diálogo existente. El navegador interno conserva su confirmación de salida.

## 04/12 — Salir del casino y volver desde la app instalada

En Rey de Ases, Ases del Norte, Ganamos NET y Ganamos+, la misma regla rige para cuentas que entraron por landing y por gerencia.

- **Salir del casino** cierra la sesión del casino. El jugador puede cerrar la app y, al abrirla desde el ícono en ese dispositivo, volver a su misma cuenta y a su chat mientras conserve un acceso válido. La cuenta se autentica de nuevo con el casino cuando corresponde.
- **Olvidar mi cuenta en este dispositivo** elimina el acceso recordado. La próxima apertura pide las credenciales. Un regreso desde el historial, una recarga o un enlace anterior no deben recuperar esa cuenta automáticamente.
- **Atrás** desde un juego devuelve al lobby con la sesión vigente. Inmediatamente después de salir, Atrás o recargar mantienen la salida. Abrir la app en un teléfono compartido nunca debe cambiar de una cuenta activa a otra que se usó antes.

## 04/12 — Reclamos de promociones, comprobantes y retiros en el chat

Al tocar «Reclamar» en una promoción, el reclamo queda en la conversación para el asesor. Atrio omite el envío de ese mensaje automático al bot de PBAdmin. Una consulta que el jugador escribe sobre un bono sigue el circuito habitual.

Si la revisión identifica que el archivo es una captura del casino, el jugador debe recibir una indicación clara para enviar el comprobante. En el Inbox, la referencia de la transferencia se muestra debajo del adjunto del que se extrajo. Una referencia leída identifica lo que figura en el archivo. La confirmación de la carga sigue dependiendo de API2.

El chip Retirar abre una tarjeta en la conversación. El jugador puede seguir leyendo y escribiendo mientras completa el importe y el destino. Ambos campos deben distinguirse del fondo en los temas del chat. El envío explícito de la solicitud conserva las validaciones habituales.

El asesor configura las respuestas de Full Carga por su finalidad. Un único interruptor de «Procesamiento de archivos» abarca desde el acuse de recepción hasta el aviso de comprobante inválido. El mismo criterio se aplica a las demás respuestas. API2 conserva la clasificación detallada de los mensajes. Las preferencias de entrega del chat son independientes del procesamiento de una carga o un retiro.

La medición de interacciones del gateway es interna. Al abrir «Datos», el panel del asesor y las vistas de equipo y administración omiten tanto la tarjeta como el cálculo de ese desglose. El gateway sigue registrando las interacciones para su diagnóstico.

## 02/12 — Verificación de juegos y diagnóstico de errores

La apertura de juegos es parte del recorrido de los cuatro gateways. Antes de darla por aprobada, verificar dos o tres juegos por proveedor en cada casino, en Android e iPhone físicos. Incluir las distintas rutas de lanzamiento, esperar el tablero completo, comprobar un control que no ejecute una apuesta y volver al mismo chat en el lobby. Comprobar el giro en modo demo o con saldo sin valor real. Registrar el resultado por juego y dispositivo.

Los errores entre servicios deben incluir el detalle diagnóstico del cuerpo además del estado HTTP. Registrar la operación y su referencia sin incluir credenciales, datos privados ni pases de acceso. Si el cuerpo está vacío, su formato impide leerlo o se alcanza un límite de diagnóstico, indicar el motivo en el mismo log.

## 20/11 — Ingreso al gateway, tracking de asesores y saldo en supervisión

Builder muestra «Ingresó al gateway» en ámbar cuando Atrio conserva el saludo automático del jugador asociado al CTA de esa landing. El primer mensaje humano y la carga mantienen sus propias etapas. La métrica usa los clics del período y admite ingresos posteriores. El ingreso es una medición interna.

Al crear un asesor desde PBAdmin, se inicializan Mensajería PBAdmin y, si la administración tiene un destino efectivo de tracking, LandingBuilder. Se respetan las decisiones explícitas de permisos, el destino propio de Atrio y la independencia de la URL POST de PBAdmin. Para un alta sin Builder ni URL de Atrio, la URL POST configurada en PBAdmin puede servir de destino.

El administrador de Atrio puede consultar el saldo del casino al supervisar la conversación de un asesor de su propia administración. El total histórico cargado se muestra por separado.

## 20/11 — Ayuda de instalación en el chat según el dispositivo del jugador

Al cerrar la guía de instalación del gateway sin confirmar la instalación, Atrio guarda la plataforma del jugador en el aviso del chat. El jugador y el asesor ven las mismas indicaciones de Android, iOS o computadora. Cuando se desconoce el dispositivo, incluso en mensajes históricos sin ese dato, se ofrece volver a abrir la guía. La invitación a instalar la app y las confirmaciones de instalación y permiso de notificaciones conservan su funcionamiento.

## 20/11 — Interacción con el WhatsApp opcional en la landing

En T7 y T9, tanto en el motor clásico como en el constructor, queremos saber cuántas visitas ven el campo WhatsApp opcional, lo enfocan, empiezan a completarlo y envían el formulario. Los conteos son internos y se agrupan por landing. La medición registra hitos sin incluir el teléfono ni lo que se escribe y sin enviar eventos a Meta. El informe considera pendiente una visita durante 24 horas desde la última señal del campo o del envío. Si la persona interactuó y pasó ese plazo, figura como «sin envío observado». Si después se recibe el envío para esa misma visita, se actualiza el conteo.

## 20/11 — Copiar el CBU desde el chat del gateway

Los cuatro gateways, incluido el Worker de Ganamos+, deben permitir que el chat copie el CBU cuando el jugador toca «Copiar CBU». La validación comprueba que se puedan pegar los 22 dígitos, incluidos los ceros iniciales. Interesan especialmente los navegadores internos de Instagram y Facebook en Android, por donde entran los jugadores de las campañas.

## 20/11 — Tema de chat de los asesores nuevos de Atrio

Cada asesor nuevo de Atrio, creado desde el panel o automáticamente desde PBAdmin, inicia con el tema WhatsApp. Puede elegir después Atrio, WhatsApp o Página. Los asesores existentes conservan su tema, incluso al volver a vincularlos desde PBAdmin. Los cuatro gateways muestran el tema guardado para ese asesor en el chat del jugador y en sus invitaciones.

## 19/11 — Correo y plan de las cuentas nuevas de Builder creadas desde PBAdmin

Al elegir «Crear cuenta» en Extensiones, Builder usa el correo del administrador autenticado que entrega PBAdmin y asigna el plan Scale activo, con 999 landings, 999 teléfonos y sin vencimiento. Si el correo ya tiene una cuenta, «Ya tengo cuenta» exige sus credenciales para vincularla. Las cuentas existentes conservan su correo y su suscripción, incluidas las altas históricas con correo técnico. El alta manual desde Superadmin mantiene Starter por 30 días. La decisión se implementa y comprueba en local.

## 18/11 ? Ingreso y reintento desde Piliganamos

El navegador recibe el programa de reintentos compilado para el cliente. La misma fuente conserva las etapas, los tiempos y la identidad del intento en los cuatro gateways, incluido el Worker de Ganamos+. La verificaci?n del HTML publicado comprueba el bot?n Retomar y la confirmaci?n de sesi?n con operaciones simuladas.

## 18/11 — Mensajes de API2 e historial del chat del gateway

- Tanto por landing como por gerencia, Atrio entrega las respuestas comunes del bot en todos los flujos. Sólo el éxito de carga agrega la indicación de minimizar el chat con la **X**. El saludo y la atención pueden continuar durante una revisión financiera. Se mantienen las reservas y los controles contra repetir operaciones.
- El chat muestra un separador por día según la hora local del cliente, al entrar y al recuperar historial. Los cuatro gateways comparten el widget de Atrio.
- Con el teclado abierto, conservar visible el campo y respetar la zona segura. Descontar el espacio inferior del dispositivo ya cubierto por el teclado. Verificar la suscripción vigente antes de ofrecer activar notificaciones.
- Validación local en Chromium y WebKit sobre los cuatro gateways, incluida la copia del Worker de Ganamos+. Se verificaron el historial, la X en negrita y el aviso de notificaciones con suscripción activa. El usuario confirmó que el campo y el botón siguen visibles en su iPhone al reabrir el teclado. La comprobación física del ajuste posterior al movimiento queda pendiente. Atrio y la copia compartida de NexoBet referencian el commit local `6386918` para el historial.

## 17/11 — Cuentas de Builder sin vencimiento desde PBAdmin

Las cuentas de cliente que crea PBAdmin nacen sin fecha de vencimiento. La migración quita la fecha a las cuentas de Builder ya vinculadas al momento de aplicarla, incluidas las creadas originalmente en Builder. El alta manual desde Superadmin continúa con 30 días. La regla sólo afecta la fecha de la suscripción de Builder.

## 17/11 — Atrio habilitado en cuentas nuevas creadas desde PBAdmin

Leo precisa expresamente que el permiso `show_atrio` debe comenzar activado para las cuentas nuevas de Builder creadas desde PBAdmin. Este permiso único habilita Atrio y las plantillas 7, 8 y 9. El provisionador de Builder pasa esa opción al inicializador canónico sólo durante el alta; conserva el comportamiento idempotente para permisos ya guardados, altas parciales y vínculos con cuentas nativas existentes. Los demás módulos opcionales, el alta manual desde Superadmin, las columnas visibles y el plan conservan sus valores actuales.

Fuente y alcance: alta de cuentas en el adaptador PBAdmin de Builder. No cambia la identidad, SDK, Worker, motor de ingreso ni lógica compartida de los cuatro gateways; no requiere cambios de fuente en Atrio, NexoBet o API2. No requiere migración ni backfill: el efecto aplica al provisionar nuevas cuentas desde PBAdmin. Validación en [registro del lote](validation/pbadmin-atrio-default-20261117.md).

## 16/11 — Contexto de un único recorrido y entrega duradera en API2

Leo autoriza implementar las dos correcciones auditadas de Builder y el registro previo al envío/recuperación persistente en API2; API2 exclusivamente local en `feature/atrio-integration`. Un promo completo nuevo B sin Contact coincidente no hereda publicidad de A. Una compra/recompra con promo exacto coherente toma su contexto completo de ese recorrido, tanto WhatsApp como Atrio. Conservar hitos operativos, eventos Meta, filtros, IDs, fechas y controles de pertenencia. La evidencia de origen permanece separada del código de recorrido.

En API2, el recorrido recibido es independiente del acuse HTTP. Guardar B antes del envío; fijar el recorrido de cada compra y recuperar la misma notificación sin retroceder de C a B. Mensajes sin código mantienen el recorrido y repetir el código vigente no crea otro. Errores temporales se recuperan desde SQL; conflictos definitivos de cliente receptor quedan bloqueados para revisión. Sin reparación/reenvío masivo de históricos ni cambios financieros. NexoBet continúa en otra sesión; clásico y cuatro gateways/Worker consumen el mismo receptor sin cambios de SDK/ingreso. Fuente, alcance, checkpoint y pruebas en [validación](validation/journey-tracking-20261116.md).

Decisión posterior del 16/11: Leo acepta conservar la captura actual de timestamp al construir el evento en API2 y autoriza publicar exclusivamente Builder. Integrar en main y comprobar función, READY y los dos dominios. API2, su migración y NexoBet continúan fuera de esa publicación. Conservar IDs, fecha recibida y contexto en reintentos; no añadir la extracción de timestamps de mensajes/operaciones a este lote.

## 16/11 — Metadatos del transporte CAPI, sólo Builder

Leo autoriza implementar y publicar únicamente Builder; NexoBet se implementa en otra sesión de VS Code y queda expresamente fuera de esta entrega. Añadir a los logs nuevos versión Graph, estado HTTP real y número de llamada dentro de la ejecución. La versión usa facebook-api-version cuando sea válida y, en su ausencia, la versión solicitada en la ruta; nunca guardar la URL ni tokens en esos campos. Cada ejecución posterior de cron comienza su ordinal HTTP en 1; no inferir un total histórico de intentos.

La pantalla de logs de admin y cliente muestra esos campos cuando existen. Los históricos conservan NULL, sin relleno ni reenvíos. Mantener nombres/IDs/fechas, payload, píxel, matching, políticas de origen, aceptación estricta y reintentos. Clásico y cuatro gateways/Worker consumen el receptor único; no requieren cambios de SDK/ingreso ni publicación independiente. API2/Atrio conservan emisores. Registro: [validación](validation/meta-log-metadata-20261116.md).

## 16/11 — Graph v26 y fecha propia de altas confirmadas

Leo autoriza implementar, comprobar regresiones y publicar ambos cambios. Sustituye la decisión anterior de conservar Graph v25: Pixel/CAPI convencional, comprobación de conexión, configuraciones existentes v25 y nuevos valores predeterminados pasan a v26 tras aceptación controlada. Mantener versiones explícitas diferentes y la configuración propia de WhatsApp Cloud API. No cambia SDK Pixel, nombres/IDs/fechas de eventos ni reglas de origen, recorrido y reintento.

Estadísticas Builder debe incluir altas por la fecha de `conversion_account_registrations`, aunque el CTA y otros hitos de su conversión queden fuera del período. Resolver mediante propietario, landing y promo completos, preservando permisos, ocultos, visibilidad y los filtros posteriores. Nexo usa su reporte propio, que ya incluye `registration_at`; verificarlo y sincronizar sólo las fuentes compartidas revisadas. Su rediseño de recorridos sigue a cargo del lote independiente.

Fuente canónica Builder; revisar Nexo y publicar ambos por separado. Clásico y cuatro gateways/Worker consumen el receptor único de Builder y no requieren cambios de frontend/SDK. API2 y Atrio conservan sus emisores. Checkpoint de 27 worktrees y registro: [validación](validation/graph26-registration-20261116.md).

## 14/11 — Endurecimiento de recibos y contexto Meta

Leo autoriza el lote auditado y un checkpoint previo. Captura/CTA sigue website; Lead de API2 WhatsApp y Purchase confirmado por conversaciones WhatsApp/Atrio/Nexo usan chat según el sobre de su evento. El primer mensaje Atrio sigue exclusivamente interno. Se preservan IDs, fechas, píxel del recorrido y Estadísticas. URL de adquisición desde Contact vinculado, separada de event_source_url; chat no presenta esa landing como lugar de compra. Recibos Meta estrictos, cookies completas con tiempo original, normalización comprobada y trackSingle. Mantener SDK oficial y Graph v25; probar v26 no autoriza cambiar el default. Pruebas sintéticas autorizadas sólo al píxel 989122687083119, sin filas de negocio.

Fuente Builder; revisar y sincronizar Nexo con datos/adaptadores propios y clásico con su bundle. Atrio y cuatro gateways/Worker conservan sus emisores/SDK, verificados mediante el receptor compartido; no requieren cambio de fuente. API2/finanzas y rediseño de identidad Nexo quedan fuera. Checkpoint de once árboles y estado local, pruebas y orden de publicación en [validación](validation/meta-capi-hardening-20261114.md). No se confunde implementación local con publicación.

## 14/11 — Recorrido interno y entrega Meta independientes

- Leo autoriza implementar con cuidado la propuesta auditada y pide un checkpoint previo de los proyectos. Checkpoint local verificado de ocho repositorios: `../.checkpoints/meta-journey-20261114-154737`, con bundles, parches del índice/working tree, archivos nuevos y hashes; no altera los cambios en curso.
- El núcleo operativo sigue siendo Contact (CTA) → primer mensaje humano del recorrido → compra/recompra. Se identifican por `cta_clicked`, `conversation_started` y `purchase_confirmed`; fechas e IDs propios alimentan Estadísticas, filtros y exportación. Una compra no demuestra un mensaje; una captura histórica sin instrumentación no equivale a cero mensajes. Altas confirmadas conservan su medición separada.
- Meta conserva su evento estándar, ID, fecha y estado de entrega. T7/T8/T9 envían Lead o CompleteRegistration al CTA válido según configuración publicada; ese nombre no prueba conversación ni alta. T1–T6 conservan Contact. El CTA CAPI depende del interruptor del evento elegido, no del interruptor de Contact. El primer mensaje de Atrio sólo registra el hito interno y jamás dispara otro Lead a Meta.
- `promo_code` completo continúa siendo el vínculo principal, con los controles de propietario, teléfono, gerencia y jugador. WhatsApp conserva su fallback sin promo por bot y ventana −90/+30 segundos sólo con un candidato. Resolver el píxel no crea un Contact ni prueba publicidad. No elegir una campaña arbitraria en contextos ambiguos ni sustituir el píxel de un recorrido capturado por otro aportado después.
- Nuevos píxeles: filtro Solo Meta Ads activado por defecto, sin alterar preferencias existentes. Mostrar los avisos aprobados al activar/desactivar; ampliar orígenes no habilita tipos de evento apagados. FBC/contexto válido es evidencia principal; parámetros explícitos de fuente Meta y medio pago son evidencia diferente. Un `utm_campaign` aislado deja de bastar. Persistir método, nombres y valores de parámetros utilizados, instante original y recorrido de procedencia. Desconocido no significa orgánico comprobado.
- Mantener el SDK oficial y el aislamiento FBC por landing/workspace/píxel de ambos motores. No cambiar la fecha del clic al reintentar ni recuperar cookies globales ajenas. Sin cambios financieros, API2, capturas de Diagnóstico de ADN ni retiro de PYG en este lote.
- Recuperar tracking abandonado mediante leases y escritura condicionada por token, conservando ID/payload. Consultar acuses de ingestión antes de repetir; trabajos antiguos, agotados o sin identidad pasan a revisión, sin reenvío ciego. Un acuse de ingestión no equivale a aceptación/atribución en Meta.
- Fuente canónica: receptor/estadísticas/cola de Builder; primer mensaje duradero en Atrio. NexoBet conserva servicios y datos propios y adapta los módulos compartidos; nunca envía sus hitos a Builder. Revisar los dos motores y los cuatro gateways, incluido Worker de Ganamos+. SDK/ingreso compartido no requiere cambio para consumir la nueva medición del chat.
- Alcance confirmado durante la implementación: conservar en NexoBet su identidad actual por landing/dispositivo. Separar campañas sucesivas del mismo navegador se tratará en otro lote por su efecto sobre vinculación y deduplicación; las mejoras compartidas y la protección del contexto capturado sí forman parte de éste.
- Estado y validación del lote: [registro de implementación](validation/meta-journey-20261114.md). La publicación y los commits se registran por producto; no confundir implementación local con producción.

### Publicación de Extensiones PBAdmin autorizada (12/11/2026)

- Refuerzo del contrato ya aprobado: Abrir una vinculación exige que su Auth y perfil sigan existiendo, con el rol y administración correctos. No recrear identidades/perfiles borrados sólo porque la reserva siga marcada lista. Con una lectura incierta, conservar el estado y permitir reintentar; con identidad ausente, pedir nueva vinculación. Se comprobaron primero cuatro fallos reales de la orquestación y se agregan guardias y regresiones para ambos peers, sin otra migración ni cambios de cuentas productivas.

- Leo autoriza comitear/pushear Atrio y Builder, aplicar sus migraciones de desvinculación y desplegar ambos. Reemplaza la espera local de estos adaptadores, conservando cuentas, historial, guardias financieras y las configuraciones particulares de cada sistema. API2/Panel3 ya se entregaron por separado; su despliegue y migraciones siguen a cargo del programador.
- Atrio publica también la convención aprobada para las altas nuevas y los adaptadores canónicos pendientes de Tracking/recuperación por gerencia, conservando las pantallas móviles ya publicadas. NexoBet mantiene su identidad y cuentas propias; sus pruebas se retoman después, sin copiar este broker. Los cuatro gateways conservan SDK/Worker e ingreso por proveedor y consumen el backend único de Atrio; no requieren cambios de fuente en este lote.
- La migración de Atrio es `20261112153117_pbadmin_disconnect.sql`; la de Builder `20261112153118_pbadmin_disconnect.sql`. Una por base, antes de publicar los adaptadores. No retirar vínculos ni operar dinero como prueba de publicación. [Alcance y verificación](../../internal-chat/docs/validation/pbadmin-disconnect-release-20261112.md).

### Acceso móvil a las cards de Configuración del asesor (12/11/2026)

- Pedido explícito: organizar el ingreso a las cards de Configuración del asesor como una lista agrupada de accesos, con iconos y flechas, inspirada en WhatsApp pero con el estilo oscuro/dorado de Atrio. Aclaración: sólo celular; conservar el escritorio como está.
- Cada acceso abre su contenido existente y un botón para volver a Configuración. Conservar los borradores durante esa navegación y las acciones/validaciones originales. Conexiones reúne el token/UUID y los bots vinculados, sin un segundo acordeón. En escritorio se mantienen todas las cards y sus dos columnas.
- Pedido anterior conservado en el mismo lote: separar más el nombre/email de la descripción de Disponible/Ausente en el modal del estado del asesor, con espacio y divisor sutil.
- Alcance exclusivo de las superficies internas de Atrio. NexoBet conserva su adaptador propio de Configuración y navegación; el widget y los cuatro gateways no utilizan estos accesos. Sin cambios de SDK/Worker, permisos, datos, API2/Panel3, finanzas ni migraciones. [Validación y entrega](../../internal-chat/docs/validation/advisor-mobile-settings-20261112.md).
- Publicado: fuente canónica `506a548`, fuente aislada `d56fea7`, deployment `dpl_2vg4QHQH4XW6AKNZTTk7HAwHUYia`, READY y promovido a www.atrio.website. Seis recorridos de navegación/configuración, dieciséis casos de los cuatro proveedores y cuatro recorridos de perfil/filtros aprobados, además de TypeScript/ESLint y build productivo. Reversión: `dpl_4xtp1t7F8ZnemFSTDAQ8xv2bPWL4`.

### Perfil interno, logo y filtros de usuarios de Atrio (12/11/2026)

- Pedido explícito: el CTA inferior del perfil muestra el email debajo del nombre al abrir su contenido. En el asesor se conserva el selector de estado y se añade el correo de su sesión; en administración el CTA inferior abre Mi perfil y presenta allí el correo. La foto del administrador queda en el CTA inferior; la cabecera conserva el logo canónico de Atrio.
- Superadmin, Admins: búsqueda de nombre/email y estados Activo/Inactivo, sin filtro de asignación a otro administrador. Asesores: búsqueda y estado Activo/Ausente, más lista de administradores con buscador propio por nombre/email; estado y administrador pueden combinarse. Estados con círculos verde/rojo tanto en opciones como en la selección.
- Aclaración confirmada por Leo: Activo/Inactivo de administradores significa acceso habilitado/bloqueado. Leer el bloqueo vigente de Auth en servidor; no deducirlo de la última conexión, no modificarlo desde el filtro. Datos de acceso no disponibles se presentan como Sin confirmar y quedan fuera de los filtros de estado confirmado.
- Alcance: navegación y administración propias de Atrio. NexoBet conserva sus shells/adaptadores de cuenta y superadmin sin esta jerarquía; el widget de los cuatro gateways no usa estos controles. Sin cambios de SDK/Worker, altas, permisos, RLS, reglas financieras, API2 o Panel3. [Validación y publicación](../../internal-chat/docs/validation/internal-profile-filters-20261112.md).
- Publicado: fuente canónica `52ceb27`, fuente aislada `81dd381`, deployment `dpl_4xtp1t7F8ZnemFSTDAQ8xv2bPWL4`, READY y promovido a www.atrio.website. Pruebas Chromium/WebKit de filtros, perfil y alta; TypeScript/ESLint, lectura Auth y build productivo aprobados. Reversión: `dpl_8nFCStmbLnUdq5wAsT32AZjDCAaY`.

### Nombres y correos creados desde PBAdmin en Atrio (12/11/2026, sólo local)

- El usuario ratifica el ingreso mediante «Ingresar con PBAdmin»: conservar sesiones delegadas y no copiar contraseñas. Corregir los datos generados en las altas nuevas, sin migrar automáticamente las cuentas existentes.
- Administrador: correo de su usuario PBAdmin y nombre de la administración. Asesor personal del administrador: nombre de la administración + « · Asesor» y correo normalizado `nombreAdministracion.asesor@gmail.com`, formato solicitado expresamente. Este identificador no crea un buzón de Gmail ni acredita su propiedad.
- Colaborador: asesor con su correo/nombre PBAdmin, dentro de la administración ya vinculada. Confirmación expresa: el administrador debe vincular primero; no crear un administrador técnico automáticamente desde un colaborador.
- Conservar los UUID, vínculos, credenciales nativas, perfiles existentes y reintentos. Un correo ocupado requiere revisión/vinculación y no permite apropiarse de otra cuenta ni generar otra dirección aleatoria.
- Fuente: adaptador PBAdmin de Atrio. API2/Panel3 ya aportan la identidad; no cambian. Builder y el alta comercial propia de NexoBet permanecen fuera del alcance. Los cuatro gateways conservan ingreso, SDK y Worker. Sin publicación, cuentas productivas modificadas ni nuevas migraciones. [Implementación y validación](../../internal-chat/docs/validation/pbadmin-managed-identity-20261112.md).

### Matriz de permisos de PBAdmin y etiqueta de rol por usuario (12/11/2026, sólo local)

- El nombre opcional del rol personalizado es una etiqueta del usuario; no crea un perfil reutilizable ni concede permisos. Mantener la validación de dependencias, tipos de bot, delegación y recursos propios en API2 y Panel3.
- Ver Finanzas conserva la carga/procesamiento de comprobantes manuales. Editar Tracking queda exclusivo del administrador; el switch de usuarios personalizados se muestra deshabilitado.
- MKT y Full Carga pueden coexistir. La visualización de una gerencia con $0 antes del primer ingreso queda pendiente de discutir con el programador; no implementar cambios de wallets/saldos para ese punto.
- Cambios locales en API2/Panel3 y migración aditiva preparada para la etiqueta. No cambia el login, chat, SDK ni Worker de los cuatro gateways, Atrio, Builder o NexoBet. [Matriz y verificación](../../../../../Documents/GitHub/api2/docs/validation/permission-matrix-20261112.md).

### Activación completa de Full Carga en PBAdmin (12/11/2026, sólo local)

- Al activar Full Carga al crear/editar un usuario, completar el paquete operativo y conservar MKT. Leo confirma retiro/transferencia de saldo y pago/cancelación de descargas sobre recursos propios. Los ajustes posteriores por acción y la delegación siguen vigentes; no conceder gestión de usuarios ni eliminación de recursos.
- El alta guiada de API2 debe separar el identificador interno único del nombre visible para que MKT y Full Carga puedan compartir nombre sin colisionar. No cambiar los bots existentes ni sus métodos de pago, y conservar la recuperación por reintentos. Es una corrección común del orquestador para los cuatro proveedores, sin cambios de SDK, Worker, login, chat ni NexoBet.
- Mostrar gerencias Full Carga/PBAdmin Wallet aunque aún no tengan fila de saldo queda pendiente de discutir con el programador por decisión posterior de Leo. No implementar esta consulta ni crear filas artificiales o movimientos para hacerlas aparecer.
- Preparado en local en API2/Panel3, sin cuentas reales modificadas ni publicación. [Hallazgos, validación y pendiente financiero](../../../../../Documents/GitHub/api2/docs/validation/full-carga-custom-access-20261112.md).

### Desvincular Builder/Atrio desde PBAdmin (12/11/2026, sólo local)

- Pedido explícito: permitir quitar una vinculación incorrecta o cuyo usuario remoto fue eliminado. Conservar las cuentas y sus datos; revocar únicamente el acceso delegado y liberar las reservas para vincular nuevamente.
- Atrio desactiva en API2 los bots asociados al alcance confirmado. El administrador elige su acceso personal o toda la administración; un colaborador sólo puede quitar el propio. Volver a vincular no reactiva ni reasigna los bots anteriores.
- Builder se desvincula por administración y quita de Tracking de PBAdmin su URL completada automáticamente; conservar toda URL personalizada y el estado de los bots. Las selecciones de Tracking en Atrio permanecen independientes.
- Fuente del vínculo y autorización: API2, con confirmación previa en Panel3. Los dos peers incorporan liberación privada y revocación de sesiones conservando los registros de sesión necesarios para bloquear JWT antiguos. Reintentos y solicitudes antiguas no deben afectar una cuenta nueva ni otra administración.
- Lote exclusivamente local en API2, Panel3 y los adaptadores PBAdmin de Builder/Atrio, con una migración propia preparada en cada peer. Sin publicación, cambios de cuentas reales ni reglas financieras. NexoBet conserva su alta propia y su copia fijada del adaptador; no cambia el chat ni el ingreso de los cuatro gateways, sus SDK o Worker. [Validación y orden futuro](../../../../../Documents/GitHub/api2/docs/validation/extensions-disconnect-20261112.md).

### Cerrar el formulario tras crear un asesor en Atrio (12/11/2026)

- Pedido explícito: al confirmar el alta exitosa de un asesor, cerrar el formulario y mostrar un mensaje de éxito. Aplicar al formulario interno compartido con Nuevo admin; conservar su autorización existente.
- Confirmar únicamente ante éxito del servidor, refrescar el listado y mostrar un aviso accesible en móvil/escritorio. Con errores, conservar el formulario y los campos principales; una respuesta de red desconocida no acredita éxito. Deshabilitar cierre y envío mientras la solicitud está pendiente, y limpiar avisos al abrir otra alta.
- Alcance: panel administrativo de Atrio. NexoBet conserva su superadmin adaptado y su copia fijada de `admin-users-shell`; los cuatro gateways no usan este formulario y no requieren publicación. Sin cambios de SDK/Worker, datos, esquema, Auth/RLS, API2, Panel3 ni reglas financieras. [Validación y entrega](../../internal-chat/docs/validation/internal-user-creation-20261112.md).
- Publicado: fuente canónica `4788412`, fuente aislada `aa28689` sobre el frontend productivo anterior. Deployment `dpl_8nFCStmbLnUdq5wAsT32AZjDCAaY`, READY y promovido a www.atrio.website. Ocho escenarios de creación con servicios ficticios y build Next/TypeScript aprobados; sin altas reales de prueba. Reversión: `dpl_5iwLp5PC31kE5pQy3urNsDx4rR9d`.

### Confirmar la suscripción de Telegram desde el bot (12/11/2026)

- Pedido explícito para Atrio y NexoBet: al completarse la vinculación con el bot, enviar una confirmación de éxito con emoji en el mismo chat. Texto común con marca propia: «✅ ¡Vinculación realizada con éxito! 🔔 Ya podés recibir las notificaciones de Atrio/NexoBet por este chat».
- Confirmar sólo después de guardar el destino y habilitar el canal con el token vigente; comprobar la aceptación de Telegram y permitir reintentos ante fallos. Conservar secretos, identidades y la guardia de cuenta activa de NexoBet. No enviar mensajes de prueba a destinos reales.
- Fuente compartida: helper de Atrio y adaptadores de `telegram-webhook` de cada producto. Publicación independiente de esas dos Edge Functions, sin redeploy del frontend, cambios de SDK/Worker, API2, Panel3, datos o reglas financieras. Los cuatro gateways conservan sus canales actuales. [Evidencia y estado por producto](../../internal-chat/docs/validation/telegram-link-confirmation-20261112.md).
- Publicadas las dos Edge Functions en versión 3, `ACTIVE`, conservando el secreto de Telegram y `verify_jwt=false`; fuentes desplegadas verificadas y rechazo 403 sin secreto. Fuente canónica del helper comiteada y pusheada en Atrio: `a7876dc`, rama `release/telegram-link-confirmation-20261112`. La copia revisada de NexoBet agrega sólo ese helper como pin catorce, conservando los anteriores.

- NexoBet comiteado y pusheado en la misma rama de entrega, `348b40d`, con `npm run test:regression` aprobado: 38/38 etapas, cero fallos, incluido el build. Sus secretos y guardias propios se mantienen. El registro local compartido conserva las entradas de otros lotes sin incluirlas en estos commits.

### Respuestas de carga según el titular (12/11/2026)

- Aclaración del usuario: `/titular` debía tomar el nombre del titular de cada billetera, permitiendo elegir una específica entre varias. Generar un atajo por billetera activa, con alias/terminación para distinguirla y sufijos ante titulares repetidos. Configuración los coloca debajo de Bienvenida y Ausencia.
- El envío manual identifica la billetera por ID y revalida pertenencia/vigencia mediante la sesión RLS de la conversación. No reemplazar una opción pausada/eliminada por otra. Conservar el chip automático y la autoridad bancaria de Full Carga/PBAdmin, sin tocar reglas financieras ni API2/Panel3.
- Fuente canónica Atrio, mismo alcance del pedido actual. Los cuatro casinos consumen ese chat; SDK y Worker no cambian. Publicado desde `f6ab484`, deployment `dpl_5iwLp5PC31kE5pQy3urNsDx4rR9d`, READY y promovido a www.atrio.website. Se excluyen Tracking y gateway-agency; NexoBet conserva su copia y adaptadores. [Validación y publicación](../../internal-chat/docs/validation/wallet-holder-quick-replies-20261112.md).

### Modal compacto de Atrio y publicación de `/titular` (11/11/2026)

- El usuario pide la invitación a notificaciones completa sin scroll, con aire superior e inferior en móvil/PC. Más tarde y Finalizar comparten fila; cabecera, contador y progreso sólo se muestran cuando hay varios pasos.
- Ajustar únicamente la guía inicial de Atrio, conservando consentimiento explícito, confirmaciones reales, navegación/foco y recuperación ante errores. NexoBet conserva su onboarding propio; no cambia la tarjeta compartida de notificaciones.
- Gera tiene una billetera activa; el dominio publicado sigue en `dcd5497`, previo al commit `/titular` `02f0e28`. Publicar la respuesta y el modal desde esa base productiva, sin incorporar el adaptador Tracking `b350b93` de otro lote. Los cuatro casinos reciben el mismo chat de Atrio, sin cambios de SDK/Worker, reglas financieras, API2 ni Panel3.
- Publicado el 12/11: fuente `d721097` en `release/atrio-setup-titular-20261112`, deployment `dpl_cvprb4TsNfYkLKdVxv8VJowwjqTN`, READY y promovido a www.atrio.website. 124 escenarios de la guía y 90 adicionales con CSS/fuentes productivas aprobados. Evidencia, comprobaciones y reversión: [validación](../../internal-chat/docs/validation/setup-fit-titular-release-20261111.md).

### Respuesta rápida `/titular` en Atrio (11/11/2026, implementación local)

- Pedido: «En este proyecto» generar automáticamente `/titular` cuando el asesor tenga una billetera configurada, para enviar la tarjeta del chip Cargar sin esperar que el cliente lo toque. Elegir el atajo prepara el envío; el asesor lo confirma con Enviar.
- La respuesta usa los datos vigentes y la selección existente de `resolveClientLoadWallet`; Full Carga conserva su consulta a PBAdmin, sin usar billeteras manuales como alternativa ante errores. No modifica lógica financiera, API2 ni Panel3.
- Fuente canónica: inbox/API de Atrio y atajo virtual, sin migración. Los cuatro casinos consumen la misma tarjeta del widget, con sus identidades actuales; no cambia SDK ni Worker. NexoBet se revisó como consumidor con adaptadores propios, sin cambios de su copia en este pedido al proyecto actual; su importación y publicación no se dan por realizadas.
- Evidencia y estado por producto: [validación local](../../internal-chat/docs/validation/wallet-quick-reply-20261111.md). Sin commit/push ni despliegue en este turno.

### Completar Tracking al vincular Builder y Atrio desde PBAdmin (11/11/2026, sólo local)

- Leo descarta múltiples URL y switches. Conservar la única URL POST de cada sistema, sus configuraciones personalizadas y su independencia. API2 conserva su guardado administrativo existente; entregar a Atrio la URL canónica del Builder vinculado a la misma administración, únicamente para completar un destino faltante.
- Atrio guarda `meta_tracking.config.eventUrl` a nivel administrativo, de donde sus asesores ya heredan el destino. Guardar la URL no habilita la integración ni concede permisos: mantener los flags actuales y crear una configuración ausente con `enabled=false`. La habilitación posterior conserva y recupera la URL guardada.
- Cubrir ambos órdenes de vinculación, nuevas cuentas/asesores, reintentos y cuentas ya vinculadas mediante el reconciliador existente. No sobrescribir una URL guardada ni una edición concurrente. No cambiar el despacho, las atribuciones, los identificadores, fechas o importes de los eventos.
- Alcance: API2 y adaptador PBAdmin de Atrio. Builder conserva su proveedor actual; Panel3, NexoBet, los SDK y los cuatro gateways/Worker no requieren cambios. NexoBet conserva su alta y marketing propios. Todos los casinos usan la configuración única de Atrio, sin reglas por proveedor.
- Preparado exclusivamente en local; sin commit/push, despliegue ni cambios de cuentas reales. No agrega esquema, migraciones ni variables de entorno. Validación y orden futuro de publicación en [la evidencia del lote](../../internal-chat/docs/validation/pbadmin-builder-tracking-20261111.md).

### Seguimiento de lotes y cobertura de medición (10/11/2026)

- El usuario acepta los cuatro puntos de la siguiente mejora: adelantar la precarga, medir y acelerar servidor/transporte, revisar la caché de ambos motores y medir el número listo al clic. Solicita trabajar en lotes mayores sin que se pierdan pendientes; esta revisión registra el alcance, sin iniciar su implementación.
- Mantener un único [registro de seguimiento](optimization/entry-roadmap.json) con identificadores, estados, productos, dependencias y criterios de cierre. No retirar ideas silenciosamente ni llamar publicado a un cambio sólo preparado o validado en local. Los nuevos hallazgos se agregan al registro sin desplazar puntos acordados.
- Completar los huecos de medición del recorrido en el mismo lote: navegación frente a recorrido/intento, correlación con solicitudes backend, versiones por componente, resultado bancario explícito y fiabilidad de recepción. La telemetría actual tiene hitos de extremo a extremo, pero no equivale a una traza completa de todas las peticiones ni garantiza recepción de cada evento.
- Mantener separada la entrega operativa pendiente de NexoBet/API2/Panel3 y los experimentos apagados. Una entrega conjunta puede tener commits y regresiones intermedias para identificar fallos y permitir reversión, conservando Pixel, reparto y las restricciones de publicación vigentes.

### Login de Builder: CTA y despegue (10/11/2026)

- Ajuste aprobado: dejar un solo cohete visible en la transición, el de la espiral (o su variante inmóvil al reducir movimiento). Quitar el isotipo que acompañaba al nombre y centrar el texto «LandingBuilder» debajo, conservando blanco/verde. La trayectoria y el acceso permanecen iguales.
- Mostrar en mayúsculas los CTA del login, incluido PBAdmin cuando esté habilitado. Al ingresar por credenciales, usar el cohete de la marca con una trayectoria suave en espiral ascendente, llama, vapor y humo de despegue. Mantener la animación durante autenticación, lectura del rol y navegación, hasta que Inicio haya pintado su contenido o su estado de error. No agregar una demora mínima para completar el vuelo.
- Conservar el acceso por rol y todos los controles de autenticación. Cancelar la transición y permitir reintentar ante credenciales inválidas, errores de red o regreso al login; revelar también errores de permisos/plan/acceso. El indicador bloquea dobles envíos y la interacción con la pantalla cubierta, conserva un estado accesible y usa una presentación inmóvil con movimiento reducido.
- Alcance exclusivo del login y la llegada a Inicio de Builder, para cliente y administrador. Reutilizar los SVG oficiales sin modificarlos; sin cambios de marca pública, motores de landing, NexoBet, Atrio, gateways, Worker, API2 ni esquemas. [Validación](validation/login-launch-20261110.md).

### Encabezados uniformes y jerarquía de Redirección (10/11/2026)

- Al ordenar, paginar o filtrar Redirección, reutilizar las métricas reales de Atrio ya obtenidas en la sesión/workspace por hasta cinco minutos; solicitar solamente los asesores nuevos o vencidos de la página. Invalidar al sincronizar, realizar acciones, refrescar automáticamente o cambiar usuario, permisos/workspace; no compartir caché entre propietarios ni persistirla. Conservar la ordenación global en servidor y el límite de 50 por demanda.
- Sustituir los textos visibles «Cargando…» del panel por el logo de LandingBuilder o tres puntos, centrados y dimensionados para pantalla, panel o botón. En la tabla de Redirección, usar el isotipo como cohete avanzando de izquierda a derecha, centrado respecto al área visible incluso en móvil. Conservar las etiquetas accesibles, los errores y las acciones; respetar movimiento reducido. [Validación del lote](validation/sort-cache-loaders-20261110.md).
- Ordenar GERENCIA e ID desde botones con triángulo a la derecha del texto, alternando ascendente/descendente, con indicador del orden activo y soporte de teclado. Gerencia ordena por nombre e ID por el número mostrado; N.A. queda al final. El servidor ordena antes de paginar, devuelve como máximo 50 grupos y calcula detalles/métricas solo para la página solicitada. Cambiar el orden vuelve a la página 1; conservarlo al paginar, filtrar y refrescar. Mantener la consulta previa compatible con pestañas ya abiertas y conservar RLS/permisos.
- En la columna TIPO, normalizar visualmente MKT/mkt como «mkt», tanto en filas principales como desplegadas y para WhatsApp/Atrio. Conservar los valores guardados y los demás tipos. Ordenación: una migración de lectura propia de Builder; normalización de tipo: solo UI. [Validación del lote](validation/redirection-sorting-20261110.md).
- Quitar de todas las secciones del panel el rótulo verde que antecede al título («Constructor», «Workspace», etc.) y mostrar sus títulos en mayúsculas, tanto en cliente como administrador. Aplicar al componente común, Documentación y vistas previas del editor; conservar descripciones y acciones. El cambio no incluye títulos de las landings públicas ni etiquetas de los modales.
- Dar más jerarquía a la cabecera de la tabla de Redirección con fondo verde más contrastado, contorno de marca, texto de mayor peso y altura adicional. Mantener los grupos separados, su tamaño de fila, las columnas alineadas, los filtros, todas las acciones y la paginación de 50 por demanda. En móvil, el desplazamiento horizontal queda dentro de la tabla.
- Ajuste posterior: «WhatsApp y Atrio por gerencia» ocupa una línea propia; debajo se muestra el estado/hora de sincronización, la cuenta regresiva y «Sincronizar ahora». Aplicar también cuando solo se habilita WhatsApp, conservando los CTA de administración junto al bloque y el ajuste a pantallas estrechas. No cambiar temporizadores, handlers ni estados deshabilitados.
- Indicador de carga del panel: mostrar únicamente el logo animado y los tres puntos; ocultar visualmente el texto de carga, manteniéndolo para lectores de pantalla. Aplicar al componente común en su variante de sección y de pantalla completa, conservando movimiento reducido y comportamiento de carga. [Validación](validation/loading-without-caption-20261110.md).
- Alcance exclusivo del panel Builder. Sin cambios del clásico, NexoBet, Atrio, gateways, recursos de marca, tracking ni datos. [Validación](validation/panel-headings-20261110.md).

### Favicon de LandingBuilder en ambos motores (10/11/2026)

- Usar el favicon SVG de LandingBuilder en las nueve plantillas del constructor y del motor clásico, incluidas sus páginas legales. El usuario elige este recurso común en lugar de los logos particulares de las landings. Optimizar sin cambiar su apariencia y servir un archivo estático con nombre basado en su contenido y caché prolongada.
- Fuente canónica: `frontend/public/favicon.svg` y generador `scripts/build-public-landing-favicon.mjs` de Builder. Compartir el enlace de cabecera y copiar el recurso generado al clásico con su sincronizador existente. Conservar título, contenido, estilos, eventos, identidad y comportamiento de cada landing. Publicar Builder y clásico por separado.
- El favicon pertenece a las landings de estos dos motores. NexoBet conserva su propia identidad; sus 24 archivos de marketing fijados no cambian. No modificar el widget, los SDK, los cuatro gateways, el Worker, Atrio ni API2. [Validación](validation/public-favicon-20261110.md).

### CTA de WhatsApp y edición de vínculos (10/11/2026)

- Templates 4, 5 y 6: aumentar el texto del CTA y su peso, aprovechar mejor su espacio y ampliar el icono de WhatsApp, conservando las dimensiones de los botones. Aplicar al constructor, al motor clásico y a la vista previa del editor. Contener textos excepcionalmente largos con elipsis, sin desbordes. Template 8 conserva su presentación anterior.
- Ajuste posterior del logo: ampliar a 32 px en 4/5 y 24 px en 6, y reforzar el contorno blanco con trazo de 0,6 unidades y uniones redondeadas. Conservar los paths originales de WhatsApp y usar las mismas dos capas de marca en las vistas previas de 4/5. Mantener tamaño del botón y texto; el refuerzo queda limitado a estos CTA, sin modificar el recurso de marca compartido ni otros productos.
- En Redirección, distinguir las etiquetas del modal «Editar vínculo de Atrio» de los valores editables mediante separación, fondo y borde propios de los inputs y foco visible. Mantener los mismos campos, validaciones y guardado para ambos roles.
- Fuente canónica de los CTA: CSS público de Builder; sincronizar renderer y recurso versionado hacia `landing-prueba-1`. Publicar ambos productos por separado. El modal es exclusivo del panel Builder. No hay cambios de eventos, redirección, proveedores, Meta, recursos de marca, NexoBet ni gateways. [Validación del lote](validation/cta-modal-ui-20261110.md).

### Redirección: gerencias separadas, avisos y borrado por lotes (09/11/2026)

- Mantener la tabla compacta con columnas comunes, pero presentar cada gerencia como un bloque separado mediante espacio, borde y esquinas; al desplegarla, resaltar la cabecera y el borde del grupo completo. Redirección va inmediatamente debajo de Landings en ambos menús laterales.
- Compactación visual posterior: quitar el borde exterior que engloba todas las gerencias, conservando los bloques individuales. Reducir el espacio vertical de las celdas de 11 a 7 px por lado y conservar la cabecera más amplia. En la columna Uso mostrar «Publicitario» o «Ventas». Mantener tamaño de letra, acciones y alineación; en pantallas estrechas, el desplazamiento horizontal pertenece a la tabla y no a la página.
- Separar la cabecera de la tabla de la primera gerencia con el mismo espacio de 12 px de los grupos. Darle un contorno propio verde de 2 px y fondo destacado, sin restaurar un marco alrededor de toda la tabla.
- Al recargar el panel de LandingBuilder, mostrar su logo vertical original con una flotación suave y puntos de progreso. Usar el mismo indicador en la comprobación inicial de sesión, la carga de secciones y los editores de ambos roles. Respetar movimiento reducido, conservar mensajes accesibles y quitarlo al completar la carga, sin retardos artificiales. Es identidad propia de Builder, sin modificar recursos SVG, orquestadores, sesión o flujos públicos de las landings. [Validación](validation/brand-loading-table-header-20261109.json).
- Corrección posterior del usuario: WhatsApp admite exclusivamente números válidos de `gerencia_phones`, sincronizados desde el JSON telefónico de API2 y con su tipo original. No crear filas desde el inventario general de bots, aunque esté activo o traiga un número; no mostrar nombres técnicos, IDs de manager ni «sin teléfono» en las filas de WhatsApp. El inventario puede aportar metadatos de plataforma, pero no teléfonos ni su tipo/uso. Conservar el historial de teléfonos reales, estados manuales y borrado de inactivos. Atrio conserva su directorio propio.
- El borrado global debe cubrir todo el workspace, incluso otras páginas, con la misma autorización y RLS. Corregir su timeout mediante índices de las referencias al teléfono y una función invoker que borra hasta 25 teléfonos inactivos por llamada. El servidor recorre lotes y devuelve continuación tras su presupuesto temporal; el cliente completa las continuaciones. No informar éxito si falla un lote; reintentar completa los pendientes. Conservar las acciones existentes de las claves foráneas y los teléfonos activos.
- Usar avisos verdes para resultados exitosos y rojos para errores. Ajuste del 11/11/2026: unificar el feedback de guardado y edición en todo el panel, visible 3 segundos y con desvanecimiento de 300 ms. Conservar el aviso al navegar después de guardar; repetir un resultado idéntico reinicia su tiempo, pero las actualizaciones automáticas de la pantalla no lo reinician. Los CTA de eliminar y quitar elementos usan rojo y papelera, incluida Administrar gerencia. El componente común no bloquea el scroll ni desplaza el foco del formulario. Alcance de esta interfaz: Builder; las validaciones permanentes de campos conservan su ubicación.
- Alcance exclusivo de LandingBuilder; dos migraciones aditivas de Builder, sin cambios de Atrio, NexoBet, gateways, Worker ni finanzas. Las verificaciones productivas de borrado usan transacciones revertidas. [Validación](validation/redirection-cleanup-20261109.json).

### Template 4: indicador compacto en ambos motores (11/11/2026)

- Reducir a la mitad el texto, punto, separación y relleno del indicador «X personas están escribiendo en este momento». Conservar el texto y el resto de los ajustes de chat, fondo y adaptación a pantallas chicas.
- Fuente canónica: CSS público y vista previa de Builder. Sincronizar el renderizador y el recurso versionado de `landing-prueba-1`; publicar Builder y el motor clásico por separado. El feedback de administración pertenece solo al panel de Builder, sin cambios en el chat de Atrio, NexoBet ni gateways.
- [Validación del lote](validation/unified-action-feedback-20261111.json).

### Editor cerrado y columnas de Redirección en Builder (09/11/2026)

- Todas las tarjetas colapsables del editor arrancan cerradas en las nueve plantillas, tanto para cliente como para administrador. Ocultar temporalmente Resetear y Exportar JSON, conservando su implementación. Colocar una sola pareja de acciones al pie, alineadas a la derecha: Eliminar landing con papelera roja y Guardar con disquete. Conservar validaciones, borradores, permisos y confirmación de borrado, también en landings externas.
- Redirección muestra cada celda en una línea, con desplazamiento horizontal contenido. Separar ID después de Gerencia y Plataforma antes de Bot. En Atrio, Bot contiene el número de manager y Tipo su clasificación; el asesor conserva su slug en la ayuda. Cabeceras y celdas se alinean a la izquierda, los datos no aplicables usan N.A. y el encabezado de chats es CHATS. Conservar métricas, ceros, detalle desplegable, todas las acciones y paginación por demanda de 50 grupos.
- Ajuste posterior del usuario: quitar del menú «Abrir asesor» y «Abrir chat del bot». Conservar Editar vínculo, reinicios y Quitar asesor. Compactar las columnas según su contenido, sin anchos mínimos arbitrarios; mantener texto completo en una línea, la tipografía actual y 8 px de espacio interior por lado.
- Unificar el teléfono ausente del origen bajo «Sin managers activos», con el tono amarillo existente. Conservar «Inactivo» para la desactivación manual. La plataforma de WhatsApp se conserva en el snapshot visual al importar/sincronizar; si el inventario anterior no la incluye, mostrar N.A. hasta su próxima actualización, sin inferirla.
- Alcance exclusivo de la UI y del inventario visual de Builder. No requiere migraciones ni cambios en Atrio, NexoBet, gateways o Worker. La migración previa de Atrio correspondía al reinicio diario ya solicitado para ambos canales. El usuario solicita commit y push; producción sigue main y se comprueba por separado. [Validación del lote](validation/editor-redirection-ui-20261109.json).

### Lector de comprobantes y avisos de crédito de Atrio (09/11/2026)

- El usuario autoriza conservar OpenAI, gobernado por un switch global de Super Admin. Se usa sólo con clave y switch activo; apagado, sin configurar o ante fallo, consumir el lector existente de API2. Un resultado válido que descarta el archivo como comprobante no dispara otra lectura. Mantener el modal MKT, su revisión y CTA manual; la lectura no acredita.
- Avisar al Super Admin por push y su Telegram cuando OpenAI rechace por crédito agotado. No confundir un 429 temporal con falta de crédito. Habilitar suscripciones y vinculación propias de ese rol, agrupar avisos por hora y canal y reintentar fallos de transporte con una cola privada.
- API2: adaptador autenticado de lectura exclusivamente, con asesor/manager/gerencia exactos y archivo recibido por multipart. Reutiliza `FileProcessorHelper.processFileFromUrl` y su configuración Bedrock sin modificar OCR, clasificación, validación o finanzas del programador. Trabajo local en la rama ya autorizada `feature/atrio-integration`; publicación por el programador. Aplicar la migración de Atrio antes de publicar su web. Conservar OpenAI activo inicialmente para mantener el servicio hasta que se publique el adaptador de API2.
- Atrio atiende a los cuatro gateways con una implementación única, sin cambios de SDK o Worker. Builder conserva su recorrido. NexoBet se revisa pero conserva su adaptador independiente de `integration-events.ts`, su autenticación/superadmin propios (`nx_settings`) y el módulo 1.6.1 fijado; su superadmin no accede al panel de integraciones de Atrio. Este lote administra proveedores y avisos globales de Atrio, sin extenderlos al producto ni a los pagos de implementación de NexoBet.

### Edición del acceso Cargar (09/11/2026)

- El usuario pide quitar el lápiz del chip Cargar porque abre una edición sin campos útiles. Conservar «Administrar billeteras» como única acción de edición del chip, sus estados y los interruptores de las billeteras. Los demás chips conservan su edición.
- Cambio compartido: fuente canónica en Atrio y copia revisada en NexoBet, sin cambios de envío de billeteras, operaciones financieras ni SDK/gateways.

### Tamaño visible del favicon de Atrio (09/11/2026)

- El usuario pide igualar el tamaño visible del favicon de Atrio al de LandingBuilder y NexoBet. Ampliar 1,5 veces el símbolo canónico dentro del lienzo del favicon, conservando sus proporciones y colores; generar SVG y PNG de 16/32/48 px con rutas nuevas para renovar la caché del navegador.
- Cambio exclusivo de identidad de Atrio en las pestañas. Conservar el logo dentro de la app, iconos de instalación/PWA y las identidades de Builder, NexoBet y los cuatro gateways. Sin cambios de SDK, servicios ni finanzas.

### Hora y recibos de las invitaciones (09/11/2026)

- El usuario pide alinear hora y doble check a la derecha dentro de las tarjetas de invitación, igual que en las burbujas. Aplicar a perfil, instalación, push y promociones, conservando la alineación del título/contenido y la dirección de envío/recepción de la tarjeta.
- Fuente canónica en Atrio; sincronizar la copia compartida de NexoBet y revisar ambos temas y móvil/escritorio. Los cuatro gateways reciben el widget único de Atrio; conservar SDK y adaptadores, incluido el Worker de Ganamos+. Sólo presentación: sin cambiar estados de entrega/lectura, acciones, permisos o finanzas. La hora de perfil del cliente ya estaba a la derecha y se conserva.

### Autoridad financiera exclusiva del programador (09/11/2026)

- El usuario establece que manda el código del programador en lo financiero: flujo de cargas/retiros, lectura/validación de comprobantes, OCR, saldos, wallets, HG, conciliación, duplicados y reintentos. Los agentes no modifican ni reimplementan esos comportamientos.
- Atrio, LandingBuilder, Panel3 y NexoBet sólo consumen los endpoints/servicios existentes y presentan su resultado, sin trasladar decisiones financieras a lógica propia de los adaptadores o la UI. Los posibles defectos o incompatibilidades se documentan con evidencia para el programador.
- El ajuste posterior al pull de API2 fue exclusivamente un fixture: ejecutar los nuevos métodos reales del servicio de retiros, manteniendo las mismas expectativas de débito, reserva y no repetición de transferencias. No se cambió el servicio financiero del programador. Las pruebas se adaptan al contrato real; nunca se cambia el motor ni se debilitan controles para obtener un resultado verde.
- Esta regla rige los próximos trabajos de integración y la revisión de los lotes pendientes; no autoriza revertir cambios preexistentes ni publicar o ejecutar operaciones financieras.

### Bots de Builder: rediseño visual sin pérdida funcional (09/11/2026)

- El usuario aporta maqueta y especificación para reorganizar Bots con encabezado compacto, filtros, menú de acciones y una tabla común. La referencia es estética; la implementación actual determina todas las funciones que deben conservarse, incluidas las omitidas por la maqueta. Preparar el resultado para revisión visual del usuario.
- Reutilizar datos, endpoints, handlers, permisos, cron, scopes, límites y confirmaciones. Conservar también altas manuales de teléfonos, estado, comentarios, uso administrado, vínculos/administración y bots pendientes de sincronización; reubicarlos en el diseño. Añadir la confirmación visual pedida para los reinicios de WhatsApp, sin cambiar sus operaciones.
- Una implementación para cliente y administrador de Builder, conservando sus diferencias de permisos. La ampliación posterior pedida por el usuario incorpora paginación real por demanda de 50 grupos y reinicio diario de WhatsApp y Atrio; estas dos funciones requieren migraciones y un adaptador privado de Atrio. Mantener las acciones generales sobre todo el workspace, incluso fuera de la página/filtros actuales. Reinicio automático a las 00:00 de Buenos Aires, conservando históricos y sin repetir el reinicio ante reintentos de entrega.
- La sección se llama «Redirección», también en la navegación de administrador/cliente, con icono de flechas. Conservar las rutas existentes. Eliminar «Constructor de landings» bajo el logo. Teléfonos argentinos con formato `54 9 1125 78-7449`; chips de canal con borde y selección rellena; «Solo activos». CTA de grupos/vinculación bajo el título. Reinicio automático después de los reinicios de Atrio y antes del borrado; iconos de reinicio y papelera roja junto a sus acciones.
- Fuente canónica: pantalla/consulta en Builder; ventanas operativas y deduplicación diaria en Atrio para los cuatro proveedores, incluido Multi Skin. NexoBet no usa este directorio ni el adaptador de reinicio privado de Builder, y conserva sus permisos/contadores propios. Gateways y Worker consumen la misma implementación de Atrio; no cambian SDK, identidad, chat ni recorridos públicos. API2/Panel3 no cambian. El usuario autoriza después commit/push, migraciones y publicación integral a producción. Generar una credencial exclusiva para el reinicio diario sin copiar las claves generales entre productos. [Alcance y checklist funcional](validation/bots-redesign-20261109.md) y [registro productivo](validation/redirection-production-20261109.md).

### Editor de Builder: canal y permiso global de Atrio (09/11/2026)

- Colocar la tarjeta «Canal» antes de Plantilla, con WhatsApp y Atrio como selector y sus logos originales. WhatsApp muestra plantillas 1–6; Atrio muestra 7–9. Quitar la elección de canal de Tracking; mantener allí Pixel, eventos y país. Plataforma/skin se configuran junto al canal, conservando sus valores y los borradores por plantilla al cambiar de canal.
- Un único permiso administrado `client_module_permissions.show_atrio` habilita Atrio y todas sus plantillas. Quitar controles individuales de plantillas 7/9 y 8. Aplicar la misma regla en lectura del editor, comprobación al guardar y RLS de ambos JSON; los indicadores históricos por plantilla dejan de conceder acceso. No conceder Atrio a partir de esos indicadores ni eliminar/publicar de nuevo landings existentes al migrar. Mantener propiedad, suscripción y excepción de administrador.
- Cambio propio del editor/permisos de Builder. NexoBet conserva su canal propio, sin copiar el selector ni estos permisos; revisar el módulo de marketing fijado. Renderers públicos, Template 7/9 y los cuatro gateways conservan sus contratos y se verifican por regresión. Incluido en la publicación integral autorizada por el usuario, con migración y comprobaciones de permisos.

### Sincronización por cambios y confirmación de billetera (09/11/2026, local)

- El usuario pidió implementar avisos por alta/edición/baja con reintentos y respaldo. Sustituye la recomendación anterior de conservar el cron. API2 registra el pendiente en la misma transacción mediante triggers sobre las fuentes del inventario; agrupa por administración/proveedor y conserva revisiones concurrentes. El worker consulta sólo la cola cada cinco segundos; el inventario estable se comprueba cada quince minutos, sin POST si no cambió.
- Migración aditiva exclusiva de Extensiones, sin cambios de schema o motores financieros. API2 sigue local en `feature/atrio-integration`, sin push/despliegue ni migración productiva. Preparar migración y permisos de triggers antes del worker. Preservar cambios Nexo y de marca/estructura de Panel3.
- COMENZAR YA ya selecciona PBAdmin Wallet para Full Carga. Agregar cuarta etapa «Tu billetera», espera «Conectando billetera…» y confirmación con titular legal, CBU/CVU y alias reales del receptor. Es informativo: no crear billeteras, reservar cuentas ni cambiar rotación, saldos o movimientos. Sin titular legal, informarlo; no usar el alias como titular. MKT conserva tres etapas y su billetera propia en Atrio.
- Complementar el diagnóstico entre servidores con una regresión de navegador sobre los componentes completos de widget e inbox, los cuatro gateways, móvil/escritorio y Chromium/WebKit. HTTP/Realtime simulados; la comprobación productiva se hace después de publicar con identidades técnicas acordadas. No certificar servicios productivos ni fondos con una prueba local.
- Importar y el sync automático alimentan el mismo inventario de Builder. `sync-phones` mantiene el pool de teléfonos; `landing-phone` conserva filtros de WhatsApp activo, captación y reglas de reparto. No se modifica ese runtime ni se promete que un cambio de inventario sustituya inmediatamente el refresco de teléfonos.

### Diagnóstico automático del alta PBAdmin → Atrio (09/11/2026)

- El usuario pidió implementar la comprobación final de vínculo, medio de ingreso e intercambio técnico bidireccional. Ejecutarla al finalizar COMENZAR YA y en sus reintentos, sin agregar datos al formulario ni ejecutar operaciones monetarias.
- Sólo ofrecer el enlace del gateway cuando estén confirmados el bot/asesor/gerencia exactos, un medio de ingreso configurado y la respuesta técnica persistida. Un HTTP 200 o un contrato antiguo incompleto no alcanzan. MKT sin billetera queda pendiente con acceso a Atrio; después se verifica el mismo bot.
- Registrar el intercambio técnico en una tabla privada, sin crear clientes, conversaciones operativas, notificaciones, tracking ni estadísticas. La prueba acredita configuración y transporte entre servidores, no recepción de dinero, navegador, instalación o push.
- Alcance: Atrio como fuente de diagnóstico, API2 y Panel3 en local sobre la rama ya autorizada. Revisión para los cuatro proveedores con una implementación única. NexoBet conserva su activación propia y el retorno diferido de su adaptador; este lote no lo incorpora al onboarding de Extensiones. Preservar los cambios paralelos de marca y del proveedor compartido de COMENZAR YA.
- Sobre el cron, el usuario consultó eficiencia: recomendar avisos por edición con cola persistente y reconciliación de respaldo menos frecuente. No cambiar aquí el cron ni el motor de sincronización. Builder conserva separados el inventario de bots y la disponibilidad de teléfonos WhatsApp.

### Ingreso PBAdmin y billetera inicial de MKT (09/11/2026)

- PBAdmin es la entrada al conjunto Atrio/Builder mediante Extensiones: conservar vínculos, UUID, tokens y sincronización de bots detrás del recorrido del cliente. Auditar el cron de reconciliación y distinguirlo del cron de teléfonos de WhatsApp; no prometer actualización instantánea por cada edición.
- Atrio debe ofrecer, al ingresar, el formulario existente de Configuración → Cargas cuando el asesor tiene un bot MKT activo y ninguna billetera activa. Cubrir también el administrador PBAdmin con asesor personal, verificando el actor en servidor. Reutilizar formulario/validación; no pedir billetera propia a Full Carga. Posponer sólo descarta el aviso en la visita actual.
- El usuario reemplaza la prueba Multi Skin con un jugador aportado por el cliente: generar/reutilizar una cuenta técnica de prueba en servidor, sin pedir sus credenciales al cliente, sin acreditaciones, retiros ni jugadores reales durante las verificaciones. API2/Panel3 quedan locales para el programador; respetar la rama autorizada y los cambios preexistentes.
- Alcance: modal de onboarding exclusivo de Atrio, ligado a Extensiones de PBAdmin. NexoBet conserva su alta propia Full Carga; revisar/sincronizar únicamente el formulario de billetera compartido sin incorporar ese modal. Gateways conservan su widget y flujo de ingreso. Estado de esta entrega: implementación local, sin publicación.

### Identidad de LandingBuilder (09/11/2026)

- El usuario renombra «PANEL BOT ADMIN» a «LandingBuilder» y aporta su kit de marca. Incorporar el kit al proyecto y usar su logo de cohete, colores, íconos e imagen social en el panel, ingreso, metadatos e instalación.
- El canal del editor debe mostrar el logo de WhatsApp en las plantillas 1–6 y el logo de Atrio en las 7–9, reemplazando el globo genérico. Reutilizar el recurso WhatsApp de Builder y copiar exactamente el SVG canónico de Atrio; una implementación para administrador y cliente, sin cambiar los canales ni el recorrido público. NexoBet conserva su canal e identidad propios.
- Fuente canónica: `frontend/assets/landingbuilder`; integración en [Identidad de LandingBuilder](IDENTIDAD_LANDINGBUILDER.md). Alcance exclusivo de Builder: NexoBet conserva su marca y se revisa con el sincronizador de marketing; Atrio, landings de clientes, Sorteos Golden y los cuatro gateways conservan sus identidades. No cambia el módulo compartido ni requiere sincronizar SDK/Worker.
- PBAdmin sigue siendo el nombre del proveedor externo; conservar ingreso, integraciones, dominios, UUID, tokens y claves existentes. El usuario solicita commit/push del lote el 09/11/2026; entrega Git en `fix/template7-session-reentry`, publicación pendiente. [Validación](validation/landingbuilder-brand-20261109.md).

### NexoBet: alta temporal sin correo y revisión de UI (07/11/2026)

- El usuario autorizó habilitar su alta de cliente de prueba en la web publicada de NexoBet mientras se prepara el correo. La excepción se limita a emails exactos configurados en servidor; no se publica la lista ni se desactiva globalmente la confirmación de Supabase.
- Se conserva contraseña de al menos diez caracteres, rol cliente, suspensión, pertenencia, pago y activación real. No confirmar ni cambiar la contraseña de una cuenta existente mediante un reintento de registro.
- Desde el alta se ofrece una vista privada de la UI con datos ficticios y controles deshabilitados, únicamente para clientes autorizados con sesión confirmada. No habilita el inbox operativo ni crea gerencias, bots o pagos.
- Vaciar la lista o configurar correo listo desactiva el bypass y cierra la vista de prueba en producción. La cuenta de prueba existente conserva su identidad. Publicación limitada a NexoBet; API2/Panel3 y los cuatro gateways no requieren cambios para esta excepción.

### Continuidad funcional de NexoBet: instalación y push (07/11/2026, local)

- El usuario ratificó que NexoBet conserva todas las funciones operativas de Atrio y los gateways, incluida PWA, push y detección de instalación; de Landing incorpora crear/editar/publicar landings, Meta Pixel/CAPI, tabla de conversiones y estadísticas, con servicios y datos propios.
- El receptor canónico de acuses de push debe aceptar NexoBet además de Atrio y el propio origen del worker. Conservar el endpoint exacto `/api/push/received`, sin parámetros/fragmentos/credenciales, y la comprobación firmada del mensaje y destinatario. Sincronizado en los cuatro gateways dentro del mismo lote y cubierto por pruebas.
- El botón de push del asesor sólo informa estado activo después de guardar la suscripción. La corrección única de Atrio se comparte con NexoBet; una falla conserva el intento manual disponible.
- Trabajo exclusivamente local, sin publicación ni modificaciones de API2/Panel3. Una publicación posterior debe incluir los cuatro gateways y el Worker de Ganamos+; al definir dominio propio de NexoBet, actualizar antes la lista canónica de destinos. Alcance y pendientes: `../NexoBet/docs/COBERTURA_FUNCIONAL.md`.

### Acceso directo sin código de landing (06/11/2026)

- Corregir el fallo confirmado del alta por `/286`: la cuenta se creó y Atrio devolvió la identidad, pero Rey rechazó `landing_promo_code = ''` al guardar el vínculo. La ausencia de landing debe llegar como `null` al adaptador de sesión.
- Normalizar sólo código vacío/ausente en ingreso por gerencia y recuperación manual compartidos por los cuatro gateways; conservar intactos los códigos válidos, la identidad, validaciones y el recorrido template → gateway. Mantener la restricción de la base y no inventar una campaña.
- Reintentar debe reutilizar la cuenta y el vínculo existentes. No cambiar datos, contraseñas ni crear otro jugador para reparar el incidente. Probar el adaptador real de Rey con PostgreSQL local y publicar también Ganamos+ en Worker. API2/Panel3 no requieren cambios ni migraciones para este arreglo.
- Publicado en los cuatro gateways y el Worker de Ganamos+, con pruebas de PostgreSQL aisladas y verificación de las páginas públicas. [Pruebas, versiones y reversión](validation/gateway-promo-20261106/README.md).

### Logos de ingreso un 50 % más grandes (06/11/2026)

- Ampliar los logos de los cuatro gateways a 1,5 veces su tamaño anterior, conservando las proporciones y el ancho disponible en pantallas angostas. Mantener las dimensiones de las tarjetas de ingreso y registro mediante un ajuste del espacio vertical.
- Conservar margen exterior, controles legibles y ausencia de scroll horizontal/vertical. Comprobar móvil, escritorio y horizontal; usar la presentación compartida y publicar también Ganamos+ en su Worker.
- Sólo presentación: sin cambios de ingreso, altas, sesiones, API2 ni Panel3.
- Publicado en los cuatro gateways, incluido Worker Ganamos+: 480 comprobaciones responsive y comparación antes/después sin variaciones de tamaño de tarjeta. [Capturas, versiones y verificación pública](validation/gateway-logo-20261106/README.md).

### Corrección del contrato API2 en enlaces por gerencia (06/11/2026)

- El usuario autorizó corregir el bloqueo de `reydeases.fun/286`: API2 devuelve los datos directamente, sin `success: true`; el puente compartido de Atrio exigía ese campo y convertía una respuesta válida en HTTP 503.
- Aceptar el objeto de datos real conservando todas las comprobaciones de gerencia, plataforma, bot, asesor, cuenta y pertenencia. Rechazar errores HTTP, fallos explícitos, cuerpos inválidos y cualquier identidad distinta. Aplicar la corrección única en Atrio a consulta de destino, ingreso y recuperación de credenciales después del alta.
- Las pruebas deben representar el contrato real sin el campo inventado, cubrir los cuatro proveedores y comprobar que los errores nunca vinculan cuentas. Verificar los enlaces públicos de los cuatro gateways después de publicar Atrio, incluido Ganamos+ servido por Worker.
- No modificar el recorrido template → gateway ni agregar consultas. API2 y Panel3 permanecen locales; este ajuste no necesita migraciones ni funciones Edge.
- Publicado en Atrio con el commit `b088a11`: 94 pruebas y 16 comprobaciones de navegador en los dominios públicos. Los cuatro enlaces de gerencias válidas responden 200; una gerencia de otra plataforma conserva el rechazo. [Evidencia, alcance y reversión](validation/gateway-agency-contract-20261106/README.md).

### Entrega integral y publicación de API2/Panel3 en Git (05/11/2026)

- El usuario autorizó mantener Builder, Atrio y los cuatro gateways completamente publicados, incluidas funciones y migraciones; además autorizó pull, integración, commit y push de API2 y Panel3. Reemplaza la restricción previa de no subir estos dos repositorios. Su base productiva y despliegue quedan a cargo del programador con la guía de migraciones de API2.
- Auditar también las funciones de Builder con imports compartidos. Publicadas `conversions-test` v15 y `whatsapp-cloud-send-message` v4 desde las fuentes existentes; conservar autenticación y configuración productivas. Las aplicaciones ya publicadas y las migraciones actuales no requieren republicaciones sin cambios.
- El mapa manual de clientes no se restaura: la vinculación continúa siendo explícita por el usuario. No modificar contraseñas, cuentas reales ni operaciones financieras para validar el release.

### Confirmaciones del widget, chips y lenguaje de Builder (05/11/2026)

- Además del mensaje de chat, mostrar «¡Fichas cargadas!» al acreditar una carga y «¡Premio pagado!» al confirmar un pago, con felicitación y sin instrucciones de actualizar en el premio. Adaptar el modal al tema del asesor: Atrio, WhatsApp o plataforma. Cierre con X, Escape o «ENTENDIDO», sin recargar ni ejecutar operaciones.
- Usar marcadores protegidos del servidor: carga vinculada a su registro confirmado, retiro manual completado con comprobante, o evento exacto `withdrawal_paid` del envío de pago confirmado de API2. `withdraw_success` sólo confirma la creación de una solicitud y NO habilita el modal. No inferir pagos por el texto, un resultado promocional o un estado genérico de éxito.
- Una sola notificación por operación, incluso cuando se actualiza el comprobante y llega su confirmación en chat. No reactivar modales al abrir el historial o recargar; si el widget está cerrado, esperar a que se abra. Sin consultas nuevas al polling, sin cambios financieros ni modificaciones de API2/Panel3. Aplicación común en Atrio para los cuatro gateways.
- Chips en mayúsculas, con altura mínima de 44 px y Cargar destacado mediante relleno del color del tema, con texto contrastante. Conservar las etiquetas guardadas, mensajes, acciones y permisos.
- En el editor de Builder usar «Plataforma» en etiquetas, ayudas y validaciones. Separar «Resumen de gerencias asignadas» de la tarjeta de vista previa: tarjeta independiente debajo, con margen exterior, para cliente y administrador. Conservar la vista nítida de Template 9.
- Publicado en Atrio y Builder, con migración de marcadores aplicada y recursos públicos verificados. Validación: 22 pruebas de avisos/DB/recordatorios, 10 de Template 9, 26 escenarios de widget y 32 de editor en Chromium/WebKit. API2 y Panel3 conservan su estado local. [Capturas, pruebas y versiones](validation/widget-feedback-20261105/README.md).

### Vista previa del editor con margen y Template 9 legible (05/11/2026)

- Dejar margen inferior visible en la tarjeta de vista previa, tanto en el editor de cliente como en el de administrador. Mantener el borde exterior completo y el contenido desplazable para alcanzar el resumen de gerencias, incluso en ventanas bajas.
- Template 9 usa el ancho disponible como viewport real, sin el doble escalado del editor que achicaba y difuminaba los textos. Mantener el HTML y CSS públicos, el formulario, el pie legal y el aviso de cookies; permitir recorrer su contenido sin ejecutar scripts, altas ni tracking.
- Conservar la composición propia de las miniaturas de galería y las demás plantillas. Este cambio sólo afecta al editor de Builder; no requiere cambios de gateways, Atrio, renderer clásico, API2, Panel3, migraciones ni funciones Edge.
- Publicado en Builder tras TypeScript, las 10 pruebas de Template 9 y 32 comprobaciones visuales en Chromium/WebKit, con ambas variantes del editor, cinco tamaños y los cuatro proveedores. [Captura, validación y versión](validation/editor-preview-20261105/README.md).

### Formulario de gateways dentro de la pantalla (05/11/2026)

- Ajustar los cuatro gateways para que ingreso y registro entren sin scroll vertical ni horizontal, conservando margen exterior arriba y a los costados. Espaciado y logo se adaptan a la altura; en ventanas horizontales bajas, marca/ayuda y formulario se distribuyen en dos columnas. No ocultar el desborde del documento para recortar controles ni reducir los inputs por debajo de 16 px o los objetivos táctiles de 44 px.
- Fondo con degradados orgánicos del color de cada marca hacia negro, sin la cuadrícula anterior. Conservar logos transparentes, proporciones y paletas de proveedor/skin. Cambiar el texto a «Tu plataforma y tu asesor, en el mismo lugar.» y mostrar los CTA de ingreso y registro en mayúsculas, incluidos estados de espera.
- Implementación compartida en `gateway-auth-view.ts`, `gateway-login-page.ts` y `gateway-agency-page.ts`, sincronizada en los cuatro. Sin cambios de identidad, recuperación, llamadas, creación de cuentas o validación de gerencia; sin migraciones ni funciones Edge.
- Validación: 480 comprobaciones de navegador aisladas, dos motores, cuatro proveedores, diez tamaños (320×480 a 1920×1080; horizontal desde 568×320), incluyendo errores y registro; márgenes y cero desbordes comprobados. Además, 52 pruebas de ingreso/gerencia y TypeScript por gateway. Publicar Vercel y Worker Ganamos+; API2 y Panel3 siguen locales.
- Publicado en los cuatro dominios, incluido Worker Ganamos+ al 100 %. CSS productivo y texto verificados contra la fuente probada; [versiones, capturas y rollback](validation/gateway-auth-fit-20261105/README.md).

### Publicación del lote acumulado (05/11/2026, segunda entrega)

- Autorización expresa: hacer commit, push, migrar y desplegar todo lo pendiente de Atrio, Landing Builder (incluido el renderer clásico) y los cuatro gateways, con Ganamos+ también en Cloudflare. Reemplaza las notas de estado «local» de los apartados de este lote; conservar sus decisiones funcionales.
- API2 y Panel3 permanecen locales, sin commits, push, migraciones ni despliegues. Extensiones y las validaciones de gerencia que dependen de esos proyectos seguirán sujetas a su publicación posterior. Los subdominios nuevos por skin siguen pendientes de que el usuario elija el dominio.
- Alinear el nombre local de `entry_funnel_chat_diagnostics` con la versión remota `20261031132341`: SQL comparado e idéntico, sin reejecutarlo ni modificar el historial productivo. Actualizar únicamente sus referencias de pruebas.
- Publicar desde archivos de los commits sin `.env` ni `.dev.vars`; conservar las variables productivas y las versiones previas para rollback. Aplicar las tres migraciones nuevas antes de promover las aplicaciones. Verificar producción con lecturas, sin crear jugadores ni ejecutar operaciones financieras o eliminaciones de usuarios de prueba.
- Publicación completada: siete aplicaciones Vercel READY y promovidas, Ganamos+ Worker al 100 %, tres migraciones aplicadas y Edge Functions verificadas idénticas a sus fuentes. Pili recuperó sus tres chips; Gera conserva cuatro. API2 y Panel3 conservan exactamente su HEAD y cambios locales. [Versiones, pruebas, dependencias y rollback](validation/complete-release-20261105/README.md).

### Perfil interno, Conexiones y altas incompletas (05/11/2026, local)

- Administrador y superadmin pueden subir su propia foto desde «Mi perfil», en escritorio y móvil. Conservar las fotos de asesores. El RPC existente mantiene su firma, actualiza exclusivamente el perfil autenticado y rechaza sesiones PBAdmin revocadas; Storage limita la ruta de avatar al UUID del usuario. Mostrar la foto también en la navegación y el listado de usuarios.
- Al crear o vincular Atrio desde Extensiones, completar un token ausente y registrarlo en el broker PBAdmin. Conservar todo token válido existente y los demás ajustes; escrituras condicionales evitan reemplazos entre solicitudes concurrentes. No habilitar una integración expresamente deshabilitada. API2 ya guarda el token cifrado y completa las credenciales del bot por el usuario asignado; Panel3 indica la configuración automática sin exponer el token. Ninguna llamada nueva al recorrido landing → gateway.
- Renombrar «Conexión con PBAdmin» a «Conexiones», explicando UUID para Landing Builder y AtrioToken para PBAdmin. Analíticas abre en «Hoy», con el día de Argentina y sin cambiar las opciones de período existentes.
- Ocultar de la UI el enlace directo del asesor: retirar la card «Mi link», compartir/copiar y la columna de enlace. Conservar el slug, las rutas públicas y los enlaces ya emitidos. En administración, el slug queda como identificador interno sin dominio; no borrar ni regenerar identidades.
- Diagnóstico productivo de Pili (`pilar.asesor@gmail.com`, slug `pili`): perfil existente, dos respuestas rápidas y cero chips. La función `invalidate_gateway_chat_preparations` ejecutaba DELETE sin WHERE y safeupdate lo rechazaba; afectaba guardado de estilo y creación de chips. Logs mostraron 364 rechazos con ese error en la ventana consultada. Gera conserva los chips creados anteriormente; no es un permiso especial de ese asesor.
- Migración correctiva `20261105201307_internal_profile_setup_fixes.sql`: invalidación con condición explícita, sin desactivar safeupdate; restaurar defaults exclusivamente cuando el conjunto de chips está completamente vacío. El alta nativa y PBAdmin comprueban errores de inicialización y preservan configuraciones personalizadas. Reproducción y corrección verificadas en PostgreSQL Supabase desechable con safeupdate real; sin cambios de datos productivos.
- Validación: TypeScript, 22 pruebas de analíticas, 17 escenarios Auth/PostgreSQL/PostgREST (incluye vincular una integración vacía y conservar su token al reintentar), 8 escenarios visuales de foto para ambos roles en móvil/escritorio Chromium/WebKit. Lote local, sin publicación ni migración productiva. API2 y Panel3 no se modificaron en este ajuste.

### Medición completa de entrada y eliminación de equipos Atrio (05/11/2026, local)

- Ampliar la trazabilidad común de templates 7/8/9 hasta el compositor del chat visible y utilizable. Conservar identidad, cuentas, firmas, deduplicación y el criterio de `chat_usable`; bienvenida y billetera pueden terminar después y se miden por separado. La telemetría permanece asíncrona y no añade viajes bloqueantes al ingreso.
- Agregar DOM/load, primera pintura, instantánea de LCP y bloqueo del navegador cuando las APIs lo permiten; solicitudes conocidas por duración total, navegación/renderizado del iframe y tiempo visible → utilizable. La primera visita empieza en el origen temporal de navegación. Conservar separación por intento, cuenta nueva/recuperada, proveedor y skin. No recoger URLs, parámetros, nombres ni credenciales; ni atribuir a un proveedor visibilidad sobre su procesamiento interno.
- Corregir el envío al ocultar/salir: enviar todos los lotes pendientes, también en fallback keepalive, conservar IDs al reintentar y deduplicar en SQL. El reporte `scripts/entry-performance-report.sql` ofrece cobertura, percentiles, errores y línea temporal. Las etapas se solapan y no deben sumarse para inventar un total; una medición ausente no demuestra abandono. LCP/bloqueos son instantáneas del ingreso, no métricas de toda la sesión.
- Lectura productiva del 05/11: 18 recorridos T7 con un único clic y chat utilizable en siete días, mediana clic → utilizable de 11,5 s y p90 de 18,4 s. Muestra pequeña, potencialmente incluye pruebas; no hubo muestra completa T8/T9 para comparar. No se reprodujo un alta real en el sitio mencionado por el usuario.
- Confirmación explícita del usuario: superadmin puede eliminar admins y asesores; admin, sólo sus asesores. Eliminar un admin incluye su equipo. Se permiten borrar chats y contactos, mostrando alcance y exigiendo escribir `ELIMINAR`. No se eliminan superadmins ni la propia cuenta. Si cambia el alcance, se exige revisarlo otra vez.
- La eliminación de datos relacionales, accesos Auth, rutas y vínculos PBAdmin de Atrio es atómica. Los archivos se retiran mediante Storage API con cola durable y reintento visible también tras recargar; no se eliminan objetos de Storage directamente con SQL. Los JWT antiguos no mantienen permiso de subir archivos y los UUID eliminados no pueden recrearse por una autorización PBAdmin antigua. Conservar datos y archivos compartidos de otras cuentas. Bots de API2 y cuentas del casino permanecen; sus enlaces al asesor eliminado dejan de funcionar.
- Implementación local: aplicar primero Builder `20261105193317_entry_render_timings.sql` y Atrio `20261105193319_internal_user_deletion.sql`, luego publicar Builder/clásico, Atrio y los cuatro gateways (incluido Worker Multi Skin). Ninguna migración productiva, eliminación real, commit, push ni publicación se realizó en este lote. API2 y Panel3 permanecen locales.

### Tarjetas de canal, ejemplos de teléfono e ingreso de gateways (05/11/2026, local)

- Restaurar en el editor la tarjeta informativa de canal: WhatsApp en templates 1–6 y Atrio en 7–9. Conservar el canal fijo por plantilla y los selectores de casino existentes; la tarjeta no modifica el destino ni aparece como información técnica en la landing pública.
- Usar `11 0000-0000` como ejemplo ficticio en la captura de teléfono de T7/T8/T9 y en los formularios de cliente/configuración de asesor de Atrio. No precargarlo como valor ni modificar teléfonos guardados. La revisión de fuentes encontró también el teléfono anterior como contacto de soporte en `Otros/landing-venta-asistente/configuracion.js` y `link_ganamos_multiowner/config/soporte.json` (deshabilitado); se conservan esos destinos funcionales y se informa al usuario.
- Mejorar formulario, tarjeta y fondo del ingreso genérico y por gerencia en los cuatro gateways. Presentación canónica en `landing-autologuin/src/lib/gateway-auth-view.ts`, incluida en `scripts/sync-gateway-login.mjs`. Conservar logos transparentes, colores por marca, las 14 skins, campos/autocompletado, recuperación, cookies, verificación del circuito y alta exclusivamente por gerencia. Ajustar contraste del texto del CTA según su color y respetar movimiento reducido.
- El dominio genérico recupera la sesión o valida las credenciales del casino y resuelve exclusivamente la vinculación existente de Atrio. Tener sólo un usuario del casino no crea esa vinculación: el primer acceso debe hacerse por el enlace de gerencia del asesor.
- Validación local: 52 pruebas de ingreso/gerencia por gateway (208), TypeScript en los cuatro gateways, Builder y Atrio; 26 pruebas de render público/T8/T9; 48 escenarios de gerencia y 68 de ingreso genérico en Chromium/WebKit, móvil/escritorio, usando respuestas ficticias. Se verificaron las nueve tarjetas de canal, los placeholders de T7/T8/T9, sincronización SDK/ingreso y renderer clásico. Sin consultas de red adicionales en producción ni cambios en el recorrido template → gateway.
- La galería de prueba aprobada se conserva. Este ajuste permanece local; no se realizó commit, push, despliegue ni cambios de datos productivos.

### Subdominio por skin y detalle de Descargas (05/11/2026, sólo local)

- El usuario eligió subdominios por skin: `bet30.<dominio>/<agency_id>`. Multi Skin conserva una sola gerencia operativa, bot, asesor y cuenta compartida; la skin fija presentación y destino, no autoriza cambiar la pertenencia.
- La galería enumera una tarjeta por gerencia + skin (las 14 actuales), con filtro, marca y enlace propios. Administrador ve su administración; Marketing, sus bots. Sin dominio configurado, las skins nuevas quedan visibles con «Dominio pendiente» y sin acciones de abrir/copiar. Ganamos+ conserva su dominio actual como compatibilidad.
- Configurar el mismo `MULTI_SKIN_GATEWAY_BASE_DOMAIN` (dominio sin protocolo/ruta) en API2, Builder, motor clásico, Atrio y Multi Skin gateway. El catálogo canónico está en `frontend/lib/multi-skin-origins.ts`; `scripts/sync-multi-skin-origins.mjs --check` verifica sus copias. Panel3 recibe el dominio desde API2; no requiere una variable pública independiente.
- Templates 7/8/9 y el motor clásico resuelven el subdominio sin consultas de red adicionales. Las URLs anteriores siguen funcionando. Los nuevos hosts fijan la skin y rechazan pases/sesiones de otra skin. Cookies y recuperación permanecen por host. Atrio comprueba origen, proveedor y skin firmada; su CSP de `/embed` permite exclusivamente los hosts configurados.
- Activación pendiente: elegir dominio, configurar DNS/HTTPS y los 14 custom domains del Worker Multi Skin (o el alojamiento elegido), cargar la variable antes del build de Atrio/Builder/clásico y en el runtime de API2/gateway, publicar coordinadamente y verificar ingreso/chat reales. No modificar los dominios existentes ni habilitar un wildcard de confianza. Los cuatro gateways mantienen los módulos comunes sincronizados.
- Descargas: guardar motivo, proceso/usuario, fecha y resultado conocido de fichas junto con la cancelación. Pedir motivo en la cancelación manual y conservarlo al forzar. No reconstruir motivos históricos. Un solo estado principal de pago; la información de billetera permanece en el detalle. Un pago incierto nunca se presenta como pagado.
- El estado y las decisiones monetarias no se alteran: saldo de agencia insuficiente conserva pendiente y usa el aviso existente de retiros, sujeto a la configuración de Telegram. El rechazo HG mantiene pendiente; no se convierte en cancelación. Los mensajes humanos de recepción de comprobantes ya están incluidos en API2 y se verificaron.
- Esta entrega permanece completamente local, sin commit, push, despliegue ni operaciones reales. Descargas requiere aplicar `20261105000001_add_withdrawal_cancellation_details.ts` antes de publicar API2 y coordinar el formulario Panel3. No se ejecutó esa migración fuera de la base desechable de pruebas.

### Vinculación elegida por el usuario y galería de gateways (05/11/2026, local)

- El usuario reemplazó el mapa previo de cuentas y sus exclusiones por autoservicio: nadie se vincula por coincidencia de email ni por correspondencias precargadas. «Ya tengo cuenta» verifica las credenciales nativas y vincula esa cuenta; «Crear cuenta» prepara una identidad nueva. No borrar vínculos realmente creados ni datos existentes para simular este estado inicial.
- Elección explícita de contraseña: usar la identidad PBAdmin mediante «Ingresar con PBAdmin», sin copiar su contraseña ni pedir otra para las altas nuevas. Las cuentas anteriores conservan sus credenciales nativas y sesiones independientes. El autologin sólo abre vínculos existentes; no crea una cuenta al navegar por el login.
- Builder mantiene un cliente por administración y accesos por persona. Atrio mantiene un administrador por administración y un asesor por persona; al vincular un administrador nativo se elige un asesor propio o se crea uno nuevo. Un asesor Marketing sólo puede vincularse al administrador Atrio ya enlazado a su administración PBAdmin. No reubicar asesores ni chats.
- Las credenciales nativas se usan exclusivamente para verificar propiedad durante la vinculación; no se guardan en el broker, URL ni navegador. Conservar autorización breve de un solo uso, PKCE, comprobación del rol y unicidad entre administraciones. Un error de contraseña de la extensión no cierra la sesión PBAdmin.
- Conservar ARS, defaults actuales del constructor, importación/reconciliación de bots y URL Post personalizada. Las landings de prueba y los asesores compartidos anteriormente no se trasladan; los conflictos de importación siguen requiriendo revisión.
- La galería de gateways adopta proporción 3:4, grilla de hasta cuatro columnas, imagen estática, degradado inferior y animaciones de elevación/zoom como la galería del constructor; respetar movimiento reducido. Conservar «Abrir»/«Copiar», estados y permisos existentes.
- Este ajuste está implementado y validado sólo en local en API2, Panel3, Builder y Atrio. Requiere publicar coordinadamente el nuevo endpoint privado `/api/pbadmin/connect` y el broker con intención persistida antes de activar. Sin altas reales, limpieza de cuentas, migraciones productivas, commit ni push en este lote.

### Galería de gateways en Extensiones (05/11/2026, local)

- Agregar la cuarta tarjeta «Gateways» y una galería con «Abrir gateway» y «Copiar enlace». Administrador: gateways de su administración. Marketing: únicamente las gerencias operativas de sus bots Atrio; no usar la referencia histórica. Superadmin conserva alcance global. Cajero sigue sin Atrio, ya que sus roles de bot son Ads/Asistente.
- El alcance se comprueba en API2; una tarjeta por gerencia, sin credenciales en la respuesta. Los cuatro dominios públicos y sus logos transparentes se conservan. La galería usa vistas estáticas, sin sesiones, iframes ni llamadas a casinos/Atrio; no cambia el recorrido template → gateway.
- La presentación distingue configuración local, pausas, datos incompletos y vínculos duplicados. El gateway sigue verificando el circuito real al ingresar. El listado no depende de activar el autologin de Extensiones.
- API2 y Panel3 permanecen locales. La vista de prueba de la galería muestra datos ficticios identificados como tales; no suplanta la galería de la cuenta real.

### Template 9: logos de los gateways, Ases azul y galería (05/11/2026)

- Usar los mismos logos transparentes y visibles del ingreso de los gateways, conservando sus proporciones, también para las skins. Reemplaza los iconos cuadrados anteriores de T9; conservar las otras paletas, salvo Ases del Norte.
- Ases del Norte adopta la paleta del login público indicado por el usuario: fondo `#071b2c`, acento/CTA `#36a8eb` y texto del botón `#08080b`. Reemplaza la elección anterior negro/plateado para T9.
- La miniatura debe llenar el ancho de la tarjeta de galería, como las otras plantillas, mostrando la marca y el formulario con escala legible. En la galería no se muestran el pie y el aviso de cookies; ambos permanecen completos en la vista previa del editor y en la landing pública. Sin interacción, scroll independiente ni llamadas de alta/tracking desde la miniatura.
- Presentación canónica de Builder compartida con el renderer clásico. Verificar los cuatro proveedores y las skins; sin cambios en API2, Panel3, ingreso, tracking o finanzas.

### Publicación del trabajo pendiente (05/11/2026)

- El usuario autorizó hacer commit, push y despliegue de todo lo implementado en Landing Builder, Atrio y los cuatro gateways, incluidas las migraciones y funciones necesarias. Esta autorización reemplaza la condición de mantener locales esos proyectos en las entradas anteriores.
- API2 y Panel3 permanecen exclusivamente en local: sin commit, push, despliegue ni migraciones productivas. No activar Extensiones hasta configurar y publicar ambos extremos. El ingreso `/<agency_id>` muestra «Enlace no disponible» mientras API2 no provea el circuito requerido.
- Publicar también Ganamos+ en su Cloudflare Worker, además de Vercel. Verificar los dominios públicos sin crear jugadores, vincular clientes excluidos ni ejecutar operaciones financieras.
- La comprobación productiva detectó que Workers no admite `fetch` con `redirect: "error"`. Usar `manual` en los dos puentes compartidos de ingreso y rechazar toda respuesta no exitosa, incluidos 3xx, sin seguir ubicaciones ni reenviar secretos. Aplicar a los cuatro gateways. Compilar Cloudflare desde un archivo del commit sin archivos de entorno locales; verificar que `next-env.mjs` no incorpore valores y conservar sólo los bindings productivos del Worker.

### Usuario dentro de la confirmación de Full Carga (05/11/2026, local)

- El usuario pidió integrar el usuario acreditado dentro de la misma frase, con monto y usuario en negrita: «Listoo 🙌 ya te quedaron acreditados **$10.000** en tu usuario: **pepe123**». Aplicar a las variantes automáticas con y sin bono, reemplazando la línea separada «👤 Usuario».
- El cambio vive en el texto compartido de API2 para los canales de Full Carga y los cuatro gateways. Conservar el importe/bono separado, el cierre de instrucciones de juego en Atrio y la confirmación sin usuario cuando no se pueda recuperar ese dato. Los textos manuales de Atrio y los retiros conservan su formato.
- Sólo presentación, en local; no modifica ejecución financiera, credenciales, destinatarios ni mensajes históricos. Pendiente de despliegue de API2.

### Extensiones PBAdmin, identidad y altas (04/11/2026, decisión inicial)

Las correspondencias y exclusiones automáticas de esta entrada fueron reemplazadas por la decisión de autoservicio del 05/11/2026 registrada arriba. Se conserva esta entrada como antecedente; sus demás restricciones siguen vigentes.

- El usuario autorizó implementar con sumo cuidado el hub «Extensiones» en Panel3. Builder aparece para administrador de administración (rol 0); Atrio para administrador y marketing (rol 3). Cajero sólo tiene Ads/Asistente y conserva Tracking, sin alta de Atrio. El superadmin conserva sus herramientas de gestión; no se crea un constructor personal para él.
- Un constructor por ID de administración, con la persona identificada por sesión. El administrador PBAdmin entra como `client` de Builder. Las cuentas nuevas usan identidad PBAdmin; los logins de Builder/Atrio ofrecen «Ingresar con PBAdmin» y solicitan las credenciales exclusivamente en Panel3. Las credenciales nativas existentes se conservan.
- Autologin mediante código opaco de 60 segundos, canje único, PKCE y estado del navegador. Secretos permanentes sólo entre servidores. Reservas durables, UUID estable y reintentos sin reemplazar cuentas. Nueva configuración del constructor mediante la misma rutina de alta manual, respetando los defaults de módulos y del plan. ARS en altas; conservar workspaces PYG existentes.
- Atrio nuevo: administrador por administración y asesor personal por usuario, también para el administrador. Marketing puede iniciar el alta antes que su administrador. Acceso de administrador con cambio a su propio asesor y retorno sin contraseña. Las credenciales del bot se resuelven para su usuario asignado; se mantienen las validaciones de token, gerencia operativa y manager actuales.
- Corresponden nueve clientes Builder: morejorge→37, fabi→23, diego→25, ailuc→43, tuga→6, elmueca→32, goldencajeros→18, ducklucknuevageneracion→14 y chiva77→7. Las correspondencias por UUID revisadas viven en API2; no inferir nuevas uniones por email. Andres (owner 19) y Golden independientes.
- No vincular por ahora los Atrio existentes de Gera, Diana, Bianca–Colo ni Cunia. Gera/Chiva (7) y DianaAgencias (33) confirmados; 8 y 18 son candidatos sin confirmar y requieren revisión antes de un alta nueva. Conservar también Gera y Diana en las landings de prueba del constructor Golden; no moverlos ni reemplazarlos al importar Chiva.
- Importación inicial y reconciliación de bots en segundo plano, conservando landings, configuración propia y el botón manual de vinculación. No agregar llamadas al recorrido template → gateway. Los conflictos se informan como pendientes de revisión, sin apropiarse de registros de otro workspace.
- Completar URL Post sólo si está vacía; preservar URL existente y toda edición manual, incluso el vaciado posterior a vincular. Acción explícita para restaurar la URL del constructor. Conservar las restricciones de los cuatro gateways; este lote se limita a las cuentas internas.
- Todo este lote permanece local: sin altas reales, migraciones productivas, despliegue, commit ni push. Las banderas de activación requieren migraciones y configuración de ambos extremos antes de habilitarse.

### Enlace del gateway por gerencia (04/11/2026, preparado en local)

- El usuario autorizó `/<agency_id>` para los cuatro gateways. Antes de mostrar ingreso/alta, validar dominio/proveedor, gerencia operativa activa en API2, un único bot Atrio, su asesor, token vigente con `messages.write`, conexión activa y cuenta real de Atrio habilitada. Sin circuito completo, mostrar enlace no disponible, sin elegir otro destino.
- El ingreso comprueba usuario, clave y pertenencia a esa gerencia con el casino antes de vincular. Reutilizar la cuenta/chat existente y rechazar reasignaciones. Un jugador procedente de WhatsApp conserva su ID, creador e historial; API2 registra una autorización explícita por jugador/bot/gerencia. No duplicar su registro ni reiniciar bonos/saldos. Esta excepción no modifica las reglas del login genérico, que continúa recuperando sólo cuentas previamente vinculadas.
- «Crear cuenta» pide el nombre y reutiliza la provisión durable por bot. Reintentos conservan el identificador privado del navegador; no crear otra cuenta para resolver un error. Se ingresa al casino con el widget; las credenciales permanecen disponibles mediante el perfil privado existente, sin agregarlas a URL ni almacenamiento público.
- Logo transparente y visible en los cuatro formularios de ingreso. Se reutilizan recursos existentes, sin el icono de aplicación con fondo sólido.
- Las validaciones nuevas se ejecutan sólo desde el enlace por gerencia y su endpoint. El recorrido template → preparación → gateway conserva sus consultas y contratos. La comprobación de permisos de los jugadores originales conserva la salida sin consulta adicional.
- API2 sigue exclusivamente local y a cargo del programador. No se aplicaron migraciones productivas ni se publicó este lote. [Implementación, pruebas y orden de activación](validation/gateway-agency-20261104/README.md).

### Ajuste de jugadores, visibilidad y origen en Estadísticas (04/11/2026)

- En Recorrido, «Primeras cargas» y «Cargas -> recargas del periodo» muestran jugadores distintos del canal y período, no operaciones ni cantidad de recorridos publicitarios. Una persona que recarga varias veces cuenta una vez en esa última etapa. El ejemplo de 51 jugadores y 38 recargas de 16 jugadores se muestra como 51 → 16 (31,4 %). En Resumen general se mantienen operaciones con subtítulos de jugadores.
- Ocultar CompleteRegistration/«Crearon usuario» de toda la estadística general de WhatsApp: sólo aplica a Full Carga, por lo que no debe ser una etapa ni condicionar tasas de los demás bots. Conservar su captura y sus eventos existentes. Atrio conserva su medición interna de altas confirmadas.
- Si el cliente tiene `show_atrio` apagado, no mostrar chips y usar exclusivamente WhatsApp, incluso si había una selección anterior de Atrio. Superadmin conserva ambos canales.
- Atrio sólo admite origen Landing: al seleccionar su chip fijar ese origen, bloquear el selector en Landing y excluir registros de WhatsApp Cloud API/Chatrace de sus estadísticas. WhatsApp conserva los tres orígenes.
- Restaurar tarjetas compactas en una sola fila de escritorio para Resumen general (siete) y Embudo de conversión (cuatro en WhatsApp, tres en Atrio), adaptándolas a móvil. «Sin medición» usa la mitad del tamaño del valor numérico. No modificar tracking, migraciones, ingresos/operaciones financieras ni API2.
- [Validación del ajuste](validation/conversion-statistics-refinements-20261104.md).

### Estadísticas por canal y significado de los eventos (04/11/2026)

- Los chips «WhatsApp» y «Atrio» filtran toda la card de Estadísticas: resumen, recorrido, porcentajes, ingresos, gasto/ROAS, mapa, tablas, gráficos y contexto del asistente. No mezclar ambos canales. Ocultar «Frecuencia de mensajes por cliente» y mostrar el importe gastado y su input en negrita; mantener gastos independientes por canal durante la consulta.
- «Plataforma de origen» ofrece únicamente Landing, Chatrace y WhatsApp Cloud API (más Todas, mostrando los valores presentes). Atrio es el canal de atención, no una cuarta opción de origen. Ambos filtros se combinan.
- WhatsApp general: CTA Contact → mensaje Lead real → primera carga Purchase. CompleteRegistration sigue disponible para Full Carga, pero no se muestra ni condiciona el embudo general. Atrio: CTA con Lead/CompleteRegistration elegido → Purchase; no interpretar el nombre del evento del CTA como alta o mensaje humano. El resumen distingue «Solicitaron usuario» de «Crearon usuario».
- Contar altas de Atrio sólo desde la respuesta positiva de creación nueva de API2, mediante una medición interna posterior a la respuesta, sin otro evento Meta, credenciales ni cambios en acceso o finanzas. Compartir el registrador en Builder y clásica y verificar Rey, Ases, NET y Multi Skin. Las cuentas existentes no generan altas. WhatsApp depende del emisor preparado sólo en local en API2.
- Preservar el destino capturado de cada recorrido y su pertenencia por propietario, landing y gerencia; nunca reclasificar historia usando la configuración actual de una landing. Las nuevas visitas guardan su canal en inserción. Los históricos inciertos quedan señalados y excluidos; falta de medición no equivale a cero.
- Filtrar cada hito por su fecha, deduplicar entregas/operaciones y calcular tasas sobre etapas compatibles del mismo recorrido, sin inferir mensajes ni altas por una compra. No reconstruir registros históricos ni emitir eventos para probar esta mejora.
- Validación y publicación: [estadísticas por canal](validation/conversion-statistics-channels-20261104.md).

### Vincular Bots: modal y controles (04/11/2026)

- El acceso y el título pasan a «Vincular Bots». Usar selector personalizado, campos visibles del tema y ancho compacto, conservando Agency ID, Owner ID, gerencia manual y vínculo Atrio con sus permisos actuales.
- Corregir la pérdida de foco al escribir o seleccionar mediante callbacks de cierre estables del componente local. No cambiar importación, sincronización ni servicios externos.
- [Validación](validation/bots-link-modal-20261104.md).

### Template 9: páginas legales y proporciones finales (04/11/2026)

- El usuario autorizó terminar/publicar T9 y después preparar sólo en local el evento de alta exitosa de Full Carga WhatsApp. API2 sigue sin commit/push/despliegue.
- Conservar el tamaño de tarjeta/logo/campo/CTA de la referencia en escritorio, limitar el ajuste compacto a móvil y mostrar la página completa en las miniaturas y vista previa, incluido el pie.
- Los cuatro enlaces legales abren páginas propias por landing, con la marca/skin y país del workspace. Usar texto adaptado al funcionamiento real, sin contactos ni condiciones comerciales ajenas. No iniciar cuentas ni medición publicitaria desde esas páginas. Conservar el runtime/tracking y las demás plantillas.
- [Implementación, validación y publicación](validation/template9-legal-release-20261104.md).

### Evento del CTA y mensajes internos de Atrio (04/11/2026)

- El usuario cambió explícitamente el disparador: en T7/T8/T9 emitir el evento elegido al enviar un formulario válido con el CTA, antes del resultado de creación, igual que la referencia pública. El selector ofrece Lead o CompleteRegistration, uno solo por acción; conservar ID, captura, FBC por landing/píxel y deduplicación. Sin elección guardada, usar Lead para preservar las campañas existentes. No cambiar Contact de T1–T6.
- La captura interna del clic mantiene su registro y lineage actuales. El nombre enviado a Meta se guarda con el evento, de modo que un reintento no lo cambie por una edición posterior. El servidor decide el evento desde la configuración publicada; ignorar marcadores aportados por el navegador. CompleteRegistration agrega status registered. Conservar las preferencias CAPI, las rutas de WhatsApp y Purchase.
- Ni la llegada visible, ni el primer mensaje humano ni sus reintentos emiten eventos a Meta desde Atrio. Conservar mensajes, bot, avisos y estadísticas internas de personas que escribieron; excluir mensajes automáticos de esa métrica. Una única implementación cubre widget, chat completo y los cuatro gateways.
- API2 permanece sólo en local: cron de cierre confirmado cada cinco minutos y logs HG observacionales, acotados y sin datos de cuenta o credenciales. No modificar saldos, estados, reintentos monetarios ni filas históricas para verificar el diagnóstico.

### Editor y presentación responsive de Template 9 (04/11/2026)

- Ocultar el campo «País donde circulará la landing» en todos los editores. Conservar la asignación automática AR/PY por workspace y su persistencia; no cambiar tracking ni validación de teléfonos.
- Template 9: Rey de Ases usa negro/dorado; Ases del Norte usa negro/plateado, incluidas superficies, textos y contraste de botones. Conservar los logos, las paletas de NET/Plus y las demás skins.
- La galería usa una miniatura sin scroll ni interacción propia que impida abrir la landing. La landing pública adapta espacios y tamaños a celulares; el aviso de cookies participa del layout y no cubre el formulario o el pie. Mantener todos los contenidos legales en la página pública y permitir desplazamiento accesible si el teclado o contenido personalizado excede la altura disponible.
- Implementación canónica de presentación en Builder, compartida con el renderer clásico. No cambia el runtime T7, redirecciones, gateways, API2 ni operaciones financieras. Verificación y límites: [validación visual](validation/template9-layout-20261104/README.md).

### Directorio unificado Bots y checkpoint del constructor (04/11/2026)

- El usuario aprobó reunir Teléfonos, Atrio y Gerencias en una única pestaña «Bots», con la estética de Teléfonos y su administración por gerencia. Antes de comenzar pidió un checkpoint: commit local `027d4db`, etiqueta `checkpoint/constructor-pre-bots-20261104`, que incluye las modificaciones locales anteriores de visibilidad.
- Agregar gerencia permite importar por Agency ID o por Owner ID de PBAdmin, además de conservar la gerencia manual y el vínculo manual a un asesor existente. La importación enlaza asesores existentes; no crea asesores, jugadores ni cuentas de plataformas. Conservar nombres editados, asignaciones, teléfonos y contadores existentes.
- Mantener una sola entrada de navegación en cliente y superadmin; las seis rutas antiguas redirigen a Bots. «Bots de Atrio» sigue controlado por el permiso opcional `show_atrio`; deshabilitarlo no oculta la administración de WhatsApp. El superadmin conserva sus propios módulos.
- Agrupar Atrio por propietario del workspace y gerencia operativa de cada conexión; los IDs sintéticos de gerencias manuales no identifican gerencias PBAdmin. Mantener visibles los asesores sin bots y las conexiones sin gerencia registrada, sin registrarlas automáticamente en la sincronización de teléfonos.
- El directorio privado de API2 devuelve metadatos por gerencia/propietario, incluyendo bots inactivos o sin teléfono. Conservar la asociación MKT mediante `purchase_settings` y la gerencia operativa de MKT Atrio; el endpoint público `random-contact` no cambia. Atrio aporta el nombre y slug actuales del asesor mediante un puente autenticado.
- Los snapshots `gerencias.pbadmin_bots` y `atrio_clients.pbadmin_bots` son exclusivamente visuales. Los bots de Atrio sin conexión real se muestran como pendientes, sin habilitarles acciones por ese snapshot. No habilita teléfonos, redirecciones, credenciales ni operaciones. Cargarlo sólo al pedir el inventario desde Bots, no desde los lectores de gerencias del editor de landings. La sincronización manual puede refrescarlo; no agrega un cron.
- Los reinicios mantienen sus implementaciones existentes y confirman el alcance: WhatsApp por número/gerencia; Atrio por asesor o workspace completo, conservando históricos. Los filtros no reducen el alcance de un reinicio global. Este lote no modifica lógica financiera ni de ingreso; API2 permanece local y a cargo del programador para desplegar.
- Implementación, límites de transporte, evidencia y publicación pendiente: [validación del lote](validation/unified-bots-20261104/README.md).

### Secciones opcionales del constructor (04/11/2026)

- Ocultar el acceso a Planes en los menús de cliente y superadmin, tanto en escritorio como en móvil. Conservar las reglas de suscripción existentes.
- El superadmin administra por cliente la visibilidad de WhatsApp API, Seguimientos y Notificaciones, junto con Atrio, Kommo y Chatrace. Notificaciones usa el mismo mecanismo de persistencia y protección de pantallas que los otros módulos.
- Todas las opciones de visibilidad parten deshabilitadas cuando falta una habilitación guardada, incluido Logs. Conservar los valores ya guardados; no realizar un apagado masivo de cuentas existentes. Las integraciones y tareas en segundo plano conservan su funcionamiento.
- El superadmin conserva disponibles sus propias secciones e integraciones. Los valores por defecto deshabilitados se aplican al espacio de los clientes y a su formulario de configuración.

### Entrada paralela, sesión reutilizada y catálogo privado (03/11/2026)

- Autorización expresa posterior: «Implementa todo. Luego comittea y pushea. Aplica migraciones y deploya si hace falta». Incluye terminar y publicar la medición local, herramientas diferidas, preparación anticipada, independencia del HTML del casino, reutilización de sesión y catálogo sincronizado. Conservar el trabajo autorizado de T9 pendiente en el mismo conjunto; API2 sigue a cargo del programador.
- Tras validar el pase y resolver su cuenta exacta, preparar el chat en paralelo con el login. Es la precarga oculta existente: sin bienvenida, CBU, LEAD ni actividad financiera. La caché privada dura 30 s, guarda únicamente estructura/configuración y vuelve a consultar mensajes actuales; no almacena contraseñas ni copias del historial. Revalida la pertenencia que ya exigía el bootstrap y se invalida al editar configuración. Los fallos de preparación no bloquean el login.
- El acceso automático autenticado abre `/entry`: el chat conserva su implementación y el casino carga en un iframe del mismo gateway, independientemente de su HTML. Suprimir exclusivamente el chat duplicado en ese iframe, mediante comprobación del padre y mismo origen. La navegación a login/logout abandona la envoltura; entradas manuales, adaptadores, validaciones de HTML y sesiones del proveedor conservan su funcionamiento. Medir la navegación del casino por separado de la envoltura. Cubrir Rey, Ases, NET, todas las skins y el Worker público.
- Reutilizar exclusivamente una sesión del mismo jugador/cuenta/asesor/proveedor/skin que el pase autorizado, comprobándola contra el casino. Ante rechazo, falta de confirmación o cambio de cuenta, usar el login existente. Conservar activación inicial de NET, verificación completa de Ases, relay de Multi Skin, consumo/auditoría y sesión persistida de Rey. No agregar bloqueos operativos ni cambios financieros.
- El catálogo privado reside en Atrio y agrupa referencias de landing/plataforma/skin, asesores permitidos, pools, conexiones, gerencia/agencia y opciones de ingreso. Builder publica cambios versionados desde una cola durable; las ediciones de Atrio actualizan su proyección en la misma transacción. Confirmar solo la versión almacenada; conservar tombstones para impedir resurrecciones por respuestas antiguas. Permisos, asignación por dispositivo, métricas de distribución y operaciones siguen en sus fuentes vigentes, con fallback ante catálogo ausente o viejo.
- Reconciliar cada cinco minutos, con exclusión y vencimiento recuperable. Despachar inmediatamente al editar Builder; secreto específico en Vault y entorno de servidor, sin credenciales en el SQL del cron. Actualizar inventario PBAdmin de los asesores usados mediante la integración de lectura existente, con máximo 20 asesores por lote y cuatro solicitudes concurrentes. No consultar saldos, crear cuentas ni ejecutar cargas/retiros. Los cambios externos de API2 se reflejan con esa reconciliación o su sincronización existente.
- El chat firmado no descarga el SDK legacy de Supabase al arrancar: se carga al usar una acción que lo necesita. Mantener compatibilidad directa/legacy, respuestas RPC, adjuntos, recuperación de chunks y el resto de controles previos. [Pruebas y publicación](validation/entry-parallel-release-20261103.md).

### Medición por intento y herramientas del chat diferidas (03/11/2026)

- El usuario autorizó ampliar la medición para reunir datos, distinguir cuenta nueva/recuperada y reintentos, diferir herramientas secundarias del chat y revisar consultas repetidas. También propuso un catálogo de configuración sincronizado por cambios y una reconciliación periódica: documentar qué datos pueden agruparse y qué operaciones requieren respuesta en vivo antes de introducir esa nueva fuente.
- Conservar identidad, destino, sesión, comportamiento financiero y tracking comercial. Los UUID de diagnóstico no son autoridad ni idempotencia. Las fases tienen nombres cerrados y duraciones acotadas; no guardar texto libre, parámetros publicitarios, cuentas ni credenciales en telemetría. Mantener límites, ownership, permisos y retención del colector.
- Implementación común de Builder/clásico y los cuatro gateways, incluido Ganamos+ Worker: navegación, destino, resolución, cuenta, subetapas numéricas de API2 cuando estén disponibles, login y confirmación de sesión. Conservar los hitos históricos, separar sus significados y evitar sumar tiempos que se solapan. En preparación reutilizar el contexto de `/complete`, sin otra lectura de cookie en paralelo.
- Atrio usa una única implementación para chat completo y widget: emojis, selector de stickers y animaciones de promociones se descargan al abrirlos. Conservar contexto/envío/idempotencia de stickers, pestaña seleccionada, tema y compositor. No modificar API2 ni introducir cachés de credenciales o nuevas reglas operativas.
- Publicado en el lote de entrada paralela, junto con T9 y sus migraciones compatibles. El documento de medición conserva la evidencia de su primera etapa local; el estado final está en la [publicación verificada](validation/entry-parallel-release-20261103.md). [Contrato y mapa entre servicios](validation/entry-performance-20261103.md).

### Consumo de consultas del chat y cierre de pruebas (03/11/2026)

- El usuario autorizó corregir las consultas repetitivas detectadas durante el bloqueo de Vercel: detenerlas ante una sesión rechazada, reducir las consultas sin novedades y cerrar los navegadores de prueba. No modificar operaciones financieras, creación de cuentas, permisos del servidor ni tracking comercial.
- Implementación única en Atrio para los cuatro gateways, chat completo firmado y acceso legacy. Una respuesta 401 detiene los trabajos de mensajes y presencia de ese token en memoria; un token nuevo vuelve a habilitar su conversación. No renovar identidad ni crear una cuenta como respuesta al rechazo. Un 403 de una acción individual no invalida todo el chat.
- Mensajes cada 2 s mientras hay actividad reciente y cada 10 s tras un minuto sin cambios/interacciones. Widget cerrado: consulta cada 30 s para conservar avisos y contador; presencia suspendida. Pestaña oculta, pagehide o sin conexión: pausar y cancelar las consultas pendientes, reanudando al volver. Una sola lectura en curso, plazo de 12 s incluyendo el cuerpo y espera creciente ante fallos transitorios, respetando Retry-After. Conservar presentación, introducción ordenada y mensajes no leídos; no marcar como visto mientras esté cerrado u oculto.
- Las verificaciones de navegador de Atrio tienen cierre en finally, límite de duración y cierre ante las señales de terminación admitidas por Playwright. Sus transportes están aislados antes de navegar. No ejecutar pruebas de carga ni sesiones sintéticas persistentes en producción.
- Publicado en Atrio `eabf24f`, deployment `dpl_CV6hsor9mZJqTRoC9q6u1BT6UHzs`, con commit productivo coincidente y login público HTTP 200. Pasaron 55 pruebas focales, 44 escenarios Chromium/WebKit, tipos, lint y build. Sin migración, API2 ni nueva publicación de los padres de los gateways. Las páginas abiertas deben recibir el JavaScript nuevo. [Evidencia y verificaciones](../../internal-chat/docs/validation/chat-polling-20261103.json).

### Template 9 con la presentación de Ganamos Mayor (03/11/2026)

- El usuario pidió una nueva Plantilla 9 con la UI de `https://ganamosmayor.com/landing`: tarjeta compacta, logo cuadrado, título, nombre, CTA, pie y aviso de cookies. El casino se elige en el editor; no agregar otro selector de plataforma al recorrido del cliente. Ganamos NET y Ganamos+ comparten el logo y los violetas de la referencia; Rey de Ases, Ases del Norte y las demás skins usan su marca/paleta.
- Conservar el circuito de Template 7: identidad, cuenta existente/alta, destino y bot guardados, Contact/FBC por landing y píxel, deduplicación, recuperación y handoff. Continuar conserva su ajuste actual del gateway. No modificar operaciones financieras ni API2.
- Implementación visual única para Builder, clásico y vista previa. Logos locales WebP de 152 px para mostrar a 76 px, con dimensiones reservadas. Borrador de T9 independiente; el editor conserva el permiso de ingreso administrado de T7 para T7/9 y lo identifica así en el panel de permisos. Los controles visuales de otros templates no alteran esta tarjeta.
- Reusar el runtime funcional T7; identificar la presentación como `entryTemplate: 9` en diagnósticos. Actualizar el contrato compartido en los cuatro gateways, incluido Ganamos+ con su Worker. La migración local de Builder amplía sólo la admisión de T9 y el permiso correspondiente, conservando íntegro el resto de las funciones, sus grants y límites. No reescribir landings ni eventos históricos.
- Preparado y verificado en local, **sin commit, push ni publicación de este lote**. Producción fue consultada sólo para verificar las firmas/guardas de las tres funciones que usará la migración. [Alcance, pruebas, capturas y pasos de publicación](validation/template9-20261103/README.md).

### Flujo de retiro separado de avisos en Full Carga (03/11/2026)

- El usuario separó los pedidos de monto/CBU/CVU y confirmación de la solicitud por chat de los avisos operativos. Incorporar «Flujo de retiro» como switch independiente, apagado por defecto también en bots existentes; el usuario confirmó expresamente este valor. «Avisos de retiro» conserva su preferencia y comprende procesamiento, pendientes, pagos, errores, restricciones y cancelaciones.
- El formulario del chip sigue enviando monto y destino estructurados. Esta preferencia controla la entrega de respuestas automáticas: no habilita/deshabilita el parser ni cambia la ejecución financiera, el chip, bonos, límites, pagos o reintentos. No introducir un bloqueo financiero para aplicar una preferencia visual.
- API2 identifica el flujo con `withdrawal_flow`. Atrio reconoce además los eventos explícitos de las versiones anteriores que usaban `withdrawal_status`, sin inferir por palabras del mensaje. Conservar idempotencia, mensajes manuales, MKT, sin clasificar y decisiones históricas de entrega.
- Implementación única en Atrio para los cuatro gateways, widget y chat completo. El usuario autorizó commit, push y publicación, y aclaró que API2 la despliega el programador. La migración productiva de Atrio `20261103175034` fue aplicada antes de publicar la web. API2 se entrega en Git para su despliegue; no requiere migración propia. No se ejecutan operaciones financieras ni se generan mensajes productivos para probarlo. [Alcance y validación](../../internal-chat/docs/validation/withdrawal-flow-replies-20261103.md).

### URL de origen de PURCHASE por recorrido (31/10/2026)

- El usuario autorizó corregir el Purchase que enviaba `event_source_url` como raíz del dominio después de resolver una conversión de una landing concreta. El alcance comprende todas las landings y los cuatro proveedores en el handler central de Builder, incluidas primeras compras, recompras y reintentos legítimos. No depende de conectar Facebook con OpenAI.
- Conservar la URL HTTP(S) explícita válida del emisor; cuando falta, usar la URL específica del contacto o lineage ya autorizado. Si esa columna fue sobrescrita por una raíz, recuperar el `contact_payload_raw` original del mismo contexto, con JSON válido. Cualquier consulta adicional debe estar acotada a los IDs de lineage persistidos y al mismo `user_id`; no buscar otra persona por teléfono ni recorrer el inbox.
- Sólo si no existe una URL original utilizable y se conoce una landing resuelta o matched confiable, construir el fallback con `settings.url_base` y su nombre validado. Respetar los prefijos configurados, incluido `/l/`, sin deducir el motor por host ni fabricar una URL raíz cuando falta la landing. Una raíz solicitada explícitamente por el emisor mantiene su precedencia.
- Preservar la URL capturada de Contact: `/gast` continúa siendo `/gast` aunque un override haya resuelto Diana. Este lote no cambia el contrato de captura que excluye queries, no inventa parámetros descartados y conserva los marcadores propios de WhatsApp Business Messaging y su routing.
- No modificar montos, fechas, identidad, píxeles, FBC, atribución first/repeat, deduplicación ni políticas CAPI. No hacer backfill de filas históricas ni reenviar eventos para verificarlo. Probar con los handlers y reintentos reales, DB/HTTP aislados, antes de publicar las funciones Edge afectadas; sin migraciones ni cambios de los gateways, Worker o API2.
- Publicado y verificado: fuente `1c4387d`, `conversions` v173 y `retry-failed-conversions` v48 activas, con sus 11 y 5 archivos idénticos al commit y autenticación conservada. Pasaron 68 casos Deno del lote, 21 verificaciones de handlers reales con IO aislado y ambos OPTIONS públicos. La implementación única cubre todas las landings y los cuatro proveedores. [Evidencia, límites y rollback](validation/purchase-source-url-20261031.md).

### Caché del runtime público de todas las landings (31/10/2026)

- El pedido de atribución FBC comprende todas las landings y templates de ambos motores. La auditoría encontró que Builder 1–6 seguía publicando el mismo nombre `landing-runtime-v6.js` con caché inmutable anual: un visitante anterior podía conservar el programa previo aunque recibiera HTML nuevo.
- Generar también ese programa compartido con hash de contenido en cada prebuild, sin incorporar configuración de una landing al archivo. Conservar URLs anteriores para HTML ya emitido y los cuatro programas T7/T8 sin cambios. La clásica 1–6 continúa usando sus componentes React en chunks de Next con hash.
- Verificación: HTML de los seis templates, hash/programa sin configuración, 29 pruebas focales, TSC y caché HTTP real en Chromium/WebKit. Contact y journey descartan FBC ajeno y conservan el `fbclid` actual. Publicado en Builder `0bb42f5`; GET público confirma el hash nuevo en T5, sin ejecutar eventos reales ni crear cuentas. Una pestaña ya abierta requiere recibir el HTML nuevo. [Evidencia](validation/public-runtime-cache-20261031.md).

### Estado guardado de Meta en Atrio (31/10/2026)

- La tarjeta de Meta del Admin muestra «Configurada» en verde sólo cuando tiene guardada una `eventUrl` propia válida; escribir un borrador no activa ese estado. Los asesores heredan la configuración del Admin y no requieren URL propia. Conservar permisos, configuración global y tarjetas de Super Admin.
- Validación: `internal-chat/docs/validation/meta-integration-status-20261031.md`.
- Publicado en Atrio `b425cad`, con guardado, borrador, permisos y herencia verificados en Chromium/WebKit.

### Procedencia de FBC por landing y píxel (31/10/2026)

- El usuario aclara que sus accesos fueron orgánicos y que la publicidad de Diana comenzó el día anterior. La investigación encontró el mismo FBC anterior en otras landings, monedas y píxeles: su persistencia no acredita un anuncio de Diana ni el origen publicitario de ese identificador. Corregir esa atribución compartida en constructor y clásico.
- Guardar una procedencia nueva y versionada por UUID de landing, workspace/moneda y píxel desde la configuración efectiva. Una cookie global histórica sin esa procedencia queda fuera de la atribución de la nueva landing; no borrar la cookie común ni reasignarle un origen que no conocemos.
- Priorizar un `fbclid` válido de la entrada actual, validar formato y antigüedad del FBC y conservar el timestamp original durante reingresos y reintentos. Un regreso directo mantiene una atribución válida de su mismo contexto; la llegada actual y la procedencia histórica se registran por separado.
- Mantener el SDK oficial para sus funciones existentes y aceptar sólo una señal nueva cuya recolección pueda observarse en el contexto actual. No rescatar el FBC global desconocido mediante un merge o fallback. Para conservar EBP aunque exista una cookie ajena, usar `collectParams` del SDK oficial mediante un helper acotado que consulta el bridge sin leer ni escribir cookies. Cargarlo en paralelo sin demorar el CTA.
- Conservar los disparadores, deduplicación y políticas de Contact, LEAD y Purchase. Revisar también ingreso del dato y herencia en servidor; no modificar por este diagnóstico las conversiones históricas ni reemitir eventos. Implementación y pruebas aisladas antes de publicar.
- Publicación completada: Builder `ec71dae`, clásico `f689bbe` y conversions v171; smoke público 12/12. El guard Contact V2 compara scope con la landing real de DB y descarta FBC inconsistente sin rechazar el contacto. [Evidencia y límites](validation/scoped-fbc-release-20261031.md).

### Todas las skins y fuente efectiva de Template 7/8 (31/10/2026)

- La revisión solicitada abarca las catorce skins, sus logos/paletas y el ingreso de ambos motores, no una excepción para Bet30. Continuar activado debe mostrar usuario, clave y botón con la marca de la página elegida; desactivado conserva el ingreso automático. No cambiar el ajuste productivo para verificarlo ni crear cuentas en las pruebas de esta auditoría.
- La auditoría encontró otra divergencia: el HTML usa el borrador del template activo, mientras los handlers de ingreso todavía podían tomar una skin raíz desfasada. Unificar esa lectura con la misma resolución efectiva pública. Conservar los campos globales de la raíz y no utilizar borradores inactivos, parámetros del navegador ni la skin de una sesión previa como autoridad.
- Para T7 histórico, cuando falta la skin en la configuración efectiva puede conservarse `landing_config.tracking.skin_code`; si tampoco existe, continúa Ganamos+. Un valor explícito nulo o inválido no autoriza otra skin. T8 conserva su selección por tarjeta y el contrato SQL existente: no se habilitan tarjetas sólo publicadas cuando faltan en la configuración guardada, ni se sustituye un proveedor o gerencia si el contexto autorizado contradice la selección efectiva.
- Publicación coordinada completada: Builder `5a774474bbe63d675823768eebf321d070176584`, clásico `3f9c1bf6877936bef8dff9e30ae6934947d73e7f` y `builder-config` v36 `ACTIVE` con `verify_jwt=false`. Ambos destinos Vercel están `READY` con el commit esperado; el smoke posterior pasó 6/6 GET públicos, sin ejecutar negocio. Validación de las catorce skins, los cuatro proveedores, límites, deployments, SHA256 y rollback: [auditoría de las catorce skins y Continuar](validation/all-skin-entry-presentation-20261031.md). No requiere migración ni cambios de API2. Las pruebas aisladas y el smoke HTML no certifican el E2E del proveedor ni Instagram/Facebook en iPhone.

### Acceso directo por bot y prueba Multi Skin 1045 (31/10/2026)

- Achicar el selector Usuario/Soporte de «Acceso rápido del cliente», conservando la superficie táctil y el comportamiento de guardado. No cambiar las dimensiones de los demás selectores.
- Agregar «Abrir chat» en cada tarjeta activa de Bots de PBAdmin. El enlace público identifica asesor y bot; abre Atrio sin pasar por el gateway. La primera entrada pide el nombre y resuelve la cuenta de ese bot. El regreso y los reintentos conservan la misma identidad y vínculo; ningún bot inactivo, parámetro del cliente o ruta predeterminada puede sustituir el destino.
- Las credenciales permanecen en servidor. El acceso directo usa identidad privada de navegador y sesión de chat firmada; MKT conserva Usuario/Soporte y sus operaciones, Full Carga conserva su gestión automática. La implementación única de Atrio sirve a los cuatro proveedores.
- El usuario confirmó el despliegue de API2 por el programador y creó el bot 1045, Multi Skin (Test), para verificar el recorrido y las operaciones. Verificar su configuración real, el alta y el chat con una identidad de prueba explícita. Distinguir pruebas aisladas, consultas reales y movimientos efectivos; una prueba del proveedor no certifica una transferencia bancaria automática. API2 continúa bajo despliegue del programador.
- La auditoría encontró que `builder-config` reemplazaba Bet30 por Ganamos+ y omitía las skins de las tarjetas T8. Corregir la fuente compartida y los lectores de ambos motores para conservar la skin guardada y rechazar selecciones explícitamente inválidas, sin cambiar cuenta, proveedor ni gerencia.

### Configuración móvil y períodos de Datos (31/10/2026)

- Corregir el desborde de la vista previa de Retirar en Configuración móvil: la descripción, tarjeta y controles deben quedar dentro de su contenedor, con el contenido completo legible. Conservar la presentación de la solicitud real y las operaciones de retiro existentes.
- En Datos agregar Hoy y Ayer y ordenar las opciones: Hoy, Ayer, Últimos 7 días, Este mes, Mes pasado y Máximo. Conservar el filtro de casino y los cálculos/comparaciones en servidor. La implementación única del panel de Atrio sirve a los cuatro gateways.
- Implementado y publicado en Atrio (`d629f8d`), sin migración. Hoy/Ayer usan el calendario argentino; el valor inicial sigue en siete días. Pasaron 22 pruebas focales, TypeScript, lint y 22 casos de navegador en Chromium/WebKit. Tarjeta, edición y solicitud real sin desbordes desde 320 px; filtros probados en los tres roles y gráfico diario visible en móvil. Evidencia y deployment: [Configuración móvil y Datos](validation/atrio-mobile-settings-daily-filters-20261031.json).

### Inicio automático al llegar al chat visible (31/10/2026)

- Publicación completada: migración `20261031154810_gateway_visible_entry` aplicada en Atrio; siete proyectos Vercel promovidos y Worker Multi Skin al 100%. Padres publicados y verificados antes de activar Atrio. Evidencia, pruebas, hashes públicos, commits y rollback: [inicio visible](validation/gateway-visible-entry-20261031.md).
- Publicación autorizada posteriormente por el usuario: aplicar la migración y desplegar el lote completo. Publicar primero los cuatro padres gateway, incluido Worker Multi Skin, y después Atrio para que el inicio requiera visibilidad comprobada. Constructor y clásico incorporan los recursos compartidos del lote.
- El usuario aprobó enviar una solicitud inicial automática al llegar al chat visible y utilizable, seguida de la bienvenida existente y los datos bancarios. Usar variantes argentinas sin signos de apertura, por ejemplo «Hola! Me pasás mi usuario y los datos para cargar?». Conservar la cuenta, asesor y conversación de la skin autorizada.
- CONTACT conserva su disparador actual al tocar el CTA; LEAD corresponde a la llegada al chat visible y utilizable. Una precarga oculta, redirección iniciada o iframe todavía cubierto por la transición no cuentan. Conservar la deduplicación por jugador y `promo_code`, el tracking habilitado y la atribución existente.
- Identificar el inicio automático en metadatos y mostrar un ícono de bot sutil en su burbuja del asesor. Extender el indicador a automatizaciones reconocidas por sus metadatos. No tratar el inicio automático como escritura real del cliente en analíticas, recordatorios o sugerencias de instalación; no enviarlo al bot como otro pedido ni duplicar sus respuestas.
- Guardar el inicio una sola vez por conversación/skin, seguido de bienvenida y datos de carga, con reintentos idempotentes. Recargar, minimizar o volver conserva el historial. Las conversaciones anteriores no reciben una introducción retroactiva; si el cliente ya escribió durante la preparación, se conserva ese intercambio real.
- Aplicar el contrato de visibilidad a los cuatro gateways y la implementación de mensajes/analíticas a Atrio compartido. Ganamos+ incluye su Worker. El acceso directo de Atrio mantiene su comportamiento previo. No modificar API2, Panel3 ni operaciones financieras.


### Misma cuenta e historial independiente por skin (30/10/2026)

- El usuario autorizó crear Template 7 reales en Goldencajeros para corroborar Bet30 → Ganamos+ → Bet30 y confirmó que cada skin debe mostrar su propia conversación/avatar/bienvenida, conservando por detrás la misma cuenta/saldo. Volver a una skin recupera su historial y no repite automáticamente su bienvenida/tarjeta. No separar bonos ni deduplicación financiera por skin.
- La base y el inbox ya separan conversaciones por cuenta y skin. Se reforzó únicamente la preparación privada de `{{clave}}` de la primera bienvenida en una segunda skin mediante `20261030204822_multi_skin_welcome_context.sql`, aplicada en Atrio/Supabase con RLS/grants conservados. Pasaron 17 pruebas, incluida concurrencia e historiales separados en Postgres aislado.
- Creadas y publicadas `golden-e2e-bet30` y `golden-e2e-ganamosplus` en Goldencajeros/ARS, con Gera, logos propios y sin píxel de prueba. El navegador real recibió 503 al seleccionar destino en ambas: falta un bot Multi Skin conectado para ese recorrido. No se alcanzó alta/gateway y no se certifica todavía el E2E completo. Se pidió al usuario el bot/gerencia a utilizar; no se configuró una conexión ficticia ni se modificaron bots anteriores.
- Evidencia y estado: `internal-chat/docs/validation/multi-skin-chat-scope-20261030.md`. No hay migraciones nuevas de API2/Panel3 en esta revisión; su activación/configuración siguen siendo requisitos del E2E real.

### Fluidez del widget en escritorio (30/10/2026, después de la publicación completa)

- El usuario confirmó que Ganamos NET sigue abriendo/cerrando a saltos en Chrome de escritorio después de Ctrl+F5; en móvil funciona bien. La observación de negrita quedó descartada por el propio usuario: ese mensaje no llevaba formato.
- Ajuste de rendimiento compartido en los cuatro gateways: conservar el tamaño interno del iframe cerrado en escritorio, oculto/inert y sin capturar clics; evitar el desenfoque de pantalla completa en dispositivos con puntero fino y hover, conservando el oscurecimiento. Touch y pantallas compactas mantienen su superficie cerrada de tamaño cero y el desenfoque original.
- Conservar tiempos, curva, escala hacia el botón, maximización/restauración, iframe montado, movimiento reducido y contratos de identidad. No requiere cambios de API2, Atrio ni migraciones. Medir con burbujas reales de Atrio además del fixture simple; no equiparar una medición sintética a los FPS del equipo físico del usuario.
- Implementado, comiteado/pusheado y publicado en los cuatro gateways, incluido el Worker Multi Skin. Pasaron 56 escenarios de navegador y 47 pruebas de assets; salud y hashes públicos verificados. Evidencia, commits y despliegues: [fluidez en escritorio](validation/desktop-chat-motion-20261030.md).

### Entrega completa y publicación autorizadas (30/10/2026)

- El usuario autorizó comitear/pushear todo el lote implementado y publicar lo que podemos completar desde nuestro lado. Reemplaza las restricciones de preparación local de los apartados históricos para esta entrega. API2 y Panel3 quedan comiteados/pusheados para el despliegue del programador; el resto se publica desde los proyectos existentes, sin comprar dominios ni cambiar cuentas de proveedor.
- Aplicada en Atrio la migración `20261030185100_multi_skin_shared_provider.sql`, alineando el nombre del borrador anterior con el historial real de Supabase. Se verificaron roles/grants/RLS y la regresión local de Postgres; incluye el reinicio de métricas Multi Skin antes omitido. Constructor no tiene migraciones pendientes de este lote. Dos migraciones nuevas MySQL de API2 y ninguna de Panel3, detalladas en `api2/docs/validation/deploy-handoff-20261030.md`.
- Publicar Builder/clásico antes de los cuatro gateways para conservar la renovación del pase. Multi Skin incluye Vercel, Worker público y relay privado. Conservar variables/secretos y no cambiar claves de cifrado. Los flujos nuevos de proveedor/RTP se activan operativamente después del despliegue/configuración de API2; no certificar ese recorrido completo solo por tener el frontend publicado.
- Publicación completada: siete proyectos Vercel promovidos, Worker público y relay Multi Skin actualizados al 100%, migración de Atrio aplicada. Verificación pública de salud y 38 archivos por hash satisfactoria. API2 y Panel3 están entregados en Git para el despliegue/configuración del programador. Resultado, hashes y estados definitivos: `docs/release/full-release-20261030/README.md` y su manifest.

### Adaptación RTP y entrega independiente de la hora del inbox (30/10/2026)

- El usuario autorizó implementar RTP con el contrato actual del panel: enviar action/username/rtp sin `provider_code`, admitir respuesta mínima con identidad/RTP y conservar la distinción entre aceptación y aplicación. Se implementó en API2/Atrio: verificación confirmada, pendiente o no informada, sin suponer proveedor/boosts ausentes ni alcance sobre todos los juegos. El formulario compartido muestra aceptación amarilla o confirmación verde y conserva los controles de scope, rango y ausencia de reintentos. Sin migraciones nuevas; sigue local para entregar junto con API2 antes que Atrio. Validación: sesenta pruebas y TypeScript de ambos proyectos. Evidencia en `internal-chat/docs/validation/multi-skin-rtp-current-contract-20261030.md` y el documento homónimo de API2.
- El usuario pidió comitear/pushear específicamente la corrección de la hora del inbox. Entregada en `internal-chat/fix/atrio-inbox-validation`, commit `ed3461e3fa7a0ecd69deda7396993ac59d2985be`, remoto verificado. El commit contiene solo las tres expresiones de hora y su documentación; los cambios de avatar/RTP/identidad y el resto del lote continúan sin entregar. No se afirma despliegue productivo por el mero push.

### Hora del inbox y revisión de Contact/RTP (30/10/2026)

- La hora de las listas móvil/escritorio y «Últ. mensaje» de la ficha debe tomar el último mensaje, no `updated_at` de la conversación. La última conexión permanece como dato independiente. Implementado y validado localmente en el componente compartido de Atrio; sin publicación en esta revisión.
- El usuario confirmó el enlace de anuncio `/gast` con el parámetro `landing=diana` y una prueba propia llamada Elsa. Se verificó que el override público muestra Diana y que Contact se emite después del nombre/destino válido y antes del alta, sin alterar su política. Evidencia y límites: `docs/validation/diana-template7-contact-20261030.md`.
- El usuario aportó capturas del panel Multi Skin y confirmó que son más actuales que el PDF. El contrato mostrado envía action/username/rtp sin `provider_code`, y la respuesta mínima exitosa contiene status 1 e identidad/RTP, sin exigir proveedor ni boosts. Las capturas no demuestran un alcance sobre todos los proveedores. La prueba real anterior también devuelve verificación pendiente: conservar la distinción entre orden aceptada y aplicación confirmada. Esta revisión no adapta todavía el botón/cliente RTP ni realiza cambios reales adicionales; queda pendiente compatibilizarlo con el contrato actual antes de publicarlo.

### Avatar de Atrio según la skin elegida (30/10/2026)

- El usuario solicita que el avatar represente la skin que vio/eligió en Template 7/8, aunque comparta usuario/saldo con las otras trece páginas. Usar `provider_skin_code` de la conversación, nunca cambiar la identidad de la cuenta ni inferir la skin desde otro acceso.
- Conservar los cuatro avatares originales e incorporar los logos oficiales de las trece skins restantes, centrados y proporcionados dentro del círculo. Usar recursos locales de Atrio, en lista, chat, ficha y avatar predeterminado de difusiones. Identificar también cada skin con su nombre en la ficha.
- Esto reemplaza el pendiente visual del apartado anterior de RTP. No cambia filtros, operaciones financieras ni la selección de cuenta. No hay migraciones nuevas; implementación y verificación locales sin publicación.
- Aclaración de RTP: el PDF admite `provider_code` y predetermina `PRAGMATIC`, sin enumerar otros valores. El control implementado solo utiliza Pragmatic; no se afirma que el proveedor carezca de otros códigos ni se inventan valores.
- Evidencia: `internal-chat/docs/validation/player-skin-avatars-20261030.md`.

### OLD: pedidos de alias, saludos y RTP Multi Skin (30/10/2026)

- Implementar solamente los puntos 1 y 3 de la revisión de OLD: variantes corteses de pedidos de alias/CBU y saludo con oferta de ayuda usando la copy NEW. Conservar un flujo activo al saludar. El usuario postergó la modificación de recolección/persistencia del retiro y el plazo propuesto de treinta minutos; no aplicar ese punto en esta entrega.
- En el panel del asesor de Atrio, agregar Cambiar RTP junto a las operaciones para cuentas Multi Skin de MKT/Full Carga. Usar el endpoint común del proveedor, rango 75–98 y Pragmatic, con bot/gerencia/cuenta autorizados y clave exclusivamente del servidor. No habilitar movimientos manuales de Full Carga ni repetir automáticamente cambios inciertos. Se publica desde el componente único de Atrio, sin modificar los cuatro gateways.
- La consulta del avatar se respondió con el comportamiento actual: Ganamos+ tiene imagen/nombre propios; el resto conserva su código de skin pero todavía presenta imagen y etiqueta genéricas. Este lote no cambia esos avatares.
- Implementación y pruebas locales, sin cambios reales de RTP, migraciones nuevas, commits ni publicación. Primero desplegar el endpoint de API2 y luego Atrio. Entrega: `api2/docs/validation/old-saludos-alias-multi-skin-rtp-20261030.md`.

### Logos y paletas oficiales de las skins (30/10/2026)

- El usuario autorizó obtener los logos y colores desde los enlaces públicos de cada skin y utilizarlos en las transiciones y el fondo del gateway. Se reemplazan los identificadores de texto de las 13 skins restantes por sus logos reales; Ganamos+ conserva los assets ya aprobados. No inventar marcas ni asumir colores distintos cuando los sitios comparten la misma plantilla.
- Los assets oficiales se guardan en `multi-skin-gateway/public/skins`: AVIF/WebP transparentes e íconos PNG 192/512. No se consulta el sitio remoto para obtener imágenes durante el ingreso. Las fuentes, hashes y colores observados están en `multi-skin-gateway/docs/validation/skin-brand-sources-20261030.json`; vista previa en `skin-brand-preview-20261030.png` del mismo directorio.
- `skin-branding.ts` es el catálogo visual canónico y se sincroniza con constructor, clásico y Atrio. Cada pase conserva su cuenta/proveedor/skin firmados: los colores y logos solo cambian la presentación. Aplicar la marca a preparación, credenciales, conexión, apariencia del gateway, manifest y formulario manual de su skin predeterminada. Las URLs antiguas de wordmark redirigen al logo local.
- Template 8 actualiza paleta, imagen y fuente AVIF al cambiar de tarjeta, evitando que un `<picture>` conserve el logo de la tarjeta anterior. Las mejoras del renderer y formulario compartidos se sincronizan y verifican en los cuatro gateways. Los tres casinos anteriores conservan sus valores predeterminados.
- Validación local: 60 comprobaciones visuales nuevas en Chromium/WebKit, más 56 de la presentación compartida y perfil; 1.034 pruebas aprobadas en los cuatro gateways (dos pruebas previas omitidas en Rey), TypeScript de los seis proyectos web afectados y sincronización de catálogos/renderers. Sin cuentas nuevas, operaciones financieras, cambios DNS ni despliegues en este lote visual.
- Un dominio puede dar lugar a subdominios por skin; la configuración/publicación debe asociar cada dirección a su skin, configurar DNS/alojamiento y HTTPS. El usuario todavía no indicó esas direcciones. No confundir el código visual preparado localmente con una publicación ya disponible.

### Prueba real y skins por tarjeta (30/10/2026)

- El usuario autorizó crear cuentas de prueba de Multi Skin y usar hasta 5.000 fichas para validar cargas y retiros. Esta autorización reemplaza la restricción previa de no realizar altas/movimientos reales para esta prueba acotada; no autoriza despliegues ni migraciones productivas.
- Template 8 permite elegir proveedor y skin por tarjeta. Constructor y clásico resuelven la skin desde la tarjeta guardada, nunca desde la atribución enviada por el navegador ni desde el selector global de Template 7. Las tarjetas históricas sin skin conservan Ganamos+.
- La API real omite `source` en `player_balance`, a diferencia del PDF. El usuario confirmó posteriormente que debemos adaptarnos a la API existente sin requerir cambios del proveedor. Conservar `unknown` y permitir preparar el retiro; confirmar solo con HTTP 200/status 1, identidad e importes válidos y saldo posterior igual al saldo previo menos el importe solicitado. Guardar evidencia antes del envío. La consulta por sí sola no autoriza pago: un recibo inconsistente o incierto conserva la reserva, sin replay ni pago. Un saldo explícitamente `local` continúa bloqueado para retiro; Bonus V2 no adquiere certificación exacta por esta compatibilidad.
- Prueba del endpoint real: `pbmtb5ba95b4` (ID 2123478) autenticó en Ganamos+ y Bet30 con el mismo ID. Una carga de 5.000 y un retiro de 5.000 confirmados dejaron al jugador en cero y devolvieron las fichas al agente. Fue una comprobación explícita del proveedor basada en el crédito recién confirmado, no una habilitación ni prueba productiva del flujo automático de PBadmin/Atrio. Evidencia sanitizada: `api2/docs/validation/multi-skin-live-20261030.json`.
- Prueba posterior del servicio de operaciones real, con el mismo jugador y reutilizando las 5.000 fichas: carga/retiro confirmados sin `source`, replay devuelve el recibo sin otro POST, saldo final cero y fichas restauradas al agente. Se utilizó un registro local durable, sin modificar la base productiva. Evidencia: `api2/docs/validation/multi-skin-service-live-20261030.json`. No se publicaron estos cambios. Las skins distintas de Ganamos+ conservan identificación de texto; incorporar logos oficiales/configurar dominios y publicar no forma parte de esta prueba.

### Una misma cuenta durante todo el ingreso (29/10/2026)

- Recuperar la cuenta ya vinculada al navegador para ese asesor/proveedor antes de volver a pedir el nombre. Un nombre nuevo escrito no cambia esa cuenta. Conservar nombre y promo del regreso autorizado, tanto en constructor como en clásico.
- La pantalla de credenciales, el login del casino y el contexto firmado del chat deben corresponder al mismo acceso. Un pase inválido, vencido o consumido no autoriza continuar con otra sesión vigente. Esto reemplaza el fallback anterior de `/start`; el reingreso normal sin pase conserva su circuito existente.
- Vincular mediante pruebas cifradas de cinco minutos la cuenta mostrada con el pase exacto y su continuación, y la autenticación con la cookie concreta que emitió el gateway. Confirmar esa cookie justo antes de navegar, también al terminar una espera configurada. Una cookie activa cualquiera no acredita la cuenta elegida. Usar un header estándar de autorización además del header propio para conservar el contrato a través del Worker de Plus; nunca incluir estas pruebas en URLs o registros.
- Si el pase falla o vence y existe una continuación válida, renovarlo una vez automáticamente para la cuenta ya resuelta, sin volver a crear jugadores ni cambiar nombre, gerencia, asesor o proveedor. Volver a verificar el vínculo y emitir un pase nuevo; no devolver el pase consumido guardado en la continuación. Conservar los límites y el feedback del recorrido existente.
- La recuperación general conserva la prioridad de la cookie vigente sobre un respaldo antiguo. Solo una confirmación explícita del ingreso puede reparar su propia cookie perdida o sobrescrita usando el recibo cifrado de esa misma sesión recién autenticada. Después de una reparación, leer la cookie nuevamente sin enviar un respaldo: escribir `Set-Cookie` no confirma que el navegador la haya guardado. No restaurar sesiones revocadas ni aceptar un respaldo de otra cuenta como confirmación.
- Ignorar callbacks de preparaciones anteriores tanto al recuperar automáticamente como al enviar el formulario. Las respuestas tardías no deben navegar, desbloquear ni reemplazar la cuenta de un intento posterior. Aplicar el flujo compartido a los cuatro gateways; mantener los adaptadores de autenticación de cada proveedor.
- Registrar internamente `gateway.entry` con un `entry_id` común, etapa, resultado, motivo y usuario esperado/observado cuando corresponda. No registrar claves, cookies, pases, pruebas cifradas ni cuerpos del proveedor. La UI conserva mensajes generales.
- Preparar y verificar en local. Esta corrección no autoriza publicar el lote funcional pendiente ni ejecutar migraciones. Evidencia, límites y orden de entrega: [consistencia de cuenta en el ingreso](validation/entry-identity-consistency-20261029.md).

### Multi Skin como proveedor de PBadmin y Atrio (29/10/2026)

- Integrar Multi Skin como proveedor propio de API2/Panel3, con una API key generada por cada gerente y configurada en su agency. Incluir catálogo, permisos de usuarios/administradores, gerencias, bots y operaciones. Este acuerdo reemplaza la exclusión anterior de Ganamos+ de PBadmin; Ganamos NET conserva su proveedor independiente.
- El endpoint operativo pertenece a Multi Skin (`https://agentes.plus/api.php`), no a una skin. Ganamos+, Bet30 y los demás enlaces comparten cuenta/saldo del proveedor. Mantener un gateway genérico y selección explícita de skin, sin aceptar destinos arbitrarios ni reasignar cuentas al cambiar de presentación.
- Guardar la API key cifrada y no devolverla ni registrarla. Conservar ownership y deduplicación; registrar cada envío financiero de Multi Skin de forma durable, sin reintentar un POST incierto. Un saldo local no acredita una lectura fresca del proveedor. No fingir métodos que la documentación no ofrece.
- Preparar y probar el lote en local, sin altas ni movimientos monetarios reales, sin desplegar API2/Panel3 ni ejecutar migraciones productivas. Actualizar API2 por fast-forward antes de editar, conservando los cambios del programador.
- Desplegar primero la migración API2 `20261029000001_add_multi_skin_provider.ts` y API2; en Atrio aplicar `20261029195500_multi_skin_shared_provider.sql` antes del lote web. Mantener también las migraciones anteriores pendientes. La entrega operativa y validación están en `PROJECT_CONTEXT.md` de API2, sección Multi Skin del 29/10/2026.
- Ganamos+ conserva sus assets actuales. Para otras skins sin imágenes oficiales adjuntas, usar su nombre como identificación de texto, sin atribuirles el logo de Ganamos+. El parámetro cosmético `skin` de `/prepare` no decide la cuenta: esa autoridad sigue en el pase opaco y la configuración guardada.

### Maximizar y restaurar con movimiento continuo (29/10/2026)

- Mantener el alto maximizado y la apertura/compresión ya aprobados. Maximizar y restaurar deben ser fluidos: ajustar el tamaño interno una sola vez por cambio y animar la transformación visual, sin una transición de altura que reacomode todo el chat en cada cuadro.
- Conservar ancho, anclaje inferior, margen superior móvil de 8 px, teclado, movimiento reducido e iframe montado. Una inversión rápida parte de la posición visible y cerrar durante el cambio continúa hacia el botón. Los cambios nativos de viewport cancelan cualquier transformación de tamaño antigua.
- Sincronizar, probar y publicar los dos assets de UI en los cuatro gateways, incluido el Worker de Plus, conservando pendiente el lote funcional que depende de API2.

Validación y publicación: [maximizar y restaurar](validation/smooth-chat-resize-20261029.md).

### Movimiento continuo y altura del teclado (28/10/2026, ajuste posterior)

- Mantener la duración de 520 ms de apertura y cierre, con una curva continua en ambos sentidos. Preparar el tamaño completo del iframe antes de iniciar la escala desde el botón, sin animar la restauración desde altura cero. Conservar el iframe, inversión rápida, foco/teclado, paletas, accesibilidad y paso de toques al cerrar.
- Maximizado móvil: alcanzar el margen superior de 8 px usado por el chat cuando aparece el teclado, conservando ancho y separación inferior de la paleta del gateway. El teclado sigue ajustando el chat al área realmente visible. Este acuerdo reemplaza el margen previo de 32 px.
- Aplicar y comprobar en los cuatro gateways, incluido el fuente de Plus. Estos assets de UI son independientes del deploy pendiente de API2; su publicación debe conservar el código funcional actualmente desplegado.

Validación y publicación: [movimiento continuo y altura](validation/smooth-chat-motion-20261028.md).

### Entrega completa autorizada a Git (28/10/2026, instrucción posterior)

- El usuario autorizó comitear y pushear todo el lote pendiente, incluido API2. Las menciones previas de trabajo local describen la preparación; esta autorización permite su entrega en las ramas actuales, sin cambiar ramas ni publicar API2.
- Primero aplicar las dos migraciones nuevas de altas y desplegar API2; después publicar la recuperación de cuentas en Atrio, constructor, clásico y los cuatro gateways, incluido el Worker de Plus. La conciliación histórica de Kobe no es automática ni forma parte de las migraciones.

### Cargas independientes y publicación separada del widget (28/10/2026)

- Una carga pendiente protege esa transferencia, sin impedir validar otra distinta. Mantener deduplicación por el movimiento verificado, reservas ante resultados inciertos y una sola solicitud activa por jugador. No reintentar el dinero de una operación en revisión. Si se perdieron IDs históricos, distinguir por evidencia del banco/HG, nunca por otro archivo o fecha OCR. El bono único incierto permanece protegido sin retener el capital nuevo.
- La UI de altura y compresión se publica ahora, por separado: commits de dos assets por gateway, Vercel y Worker de Plus. El lote de recuperación de cuentas sigue local y depende de API2/migraciones. Publicar UI no confirma un despliegue del backend financiero.

Evidencia: [UI del widget en producción](validation/widget-ui-production-20261028.md).

### Sustituir altas no vinculadas y ajuste del widget (28/10/2026, acuerdo posterior)

- Este acuerdo reemplaza la obligación anterior de conservar indefinidamente un username incierto. El usuario acepta cuentas huérfanas en el proveedor: intentar recuperar brevemente y, si no se confirma, archivar el candidato como reemplazado y crear otra variante del mismo nombre. Una cuenta ya vinculada permanece estable. Solo una cuenta se vincula a la identidad del navegador; las respuestas viejas no pueden reemplazarla.
- Recuperación de proveedor de hasta 1,8 s por candidato y alta de hasta 8 s por llamada en el recorrido foreground de Atrio. Hasta tres intentos; el éxito inicial conserva una única creación. Persistencia del vínculo y sustitución serializadas sobre la misma fila; historial cifrado y transiciones condicionadas por username. Ante un fallo de vinculación local, primero reintentar esa vinculación y solo sustituir si sigue sin credenciales asociadas. La ventana del worker sigue siendo interna, nunca una espera normal del cliente.
- Aplica a los tres adaptadores de alta PBAdmin utilizados por los dos motores y a la recuperación compartida de los cuatro gateways. Ganamos+ conserva su integración propia, sin alta PBAdmin ni sustitución por NET.
- Cierre del chat: volver de 720 a 520 ms, manteniendo el contenido durante la compresión. Maximizado móvil: reducir el margen superior de 64 a 32 px (más safe area), conservando ancho, restauración, teclado y movimiento reducido. Fuente sincronizada en los cuatro gateways, incluido el código servido por el Worker de Plus.
- Kobe: revisar el bloqueo de carga sin tratarlo como un pendiente de creación. Atrio Full Carga NET usa un único crédito API, con autenticación/búsqueda antes de armar la guarda persistente. Un error previo al crédito no consume el bono ni genera una incertidumbre financiera falsa; un resultado monetario incierto sigue bloqueado y no se reintenta. Los demás canales conservan el recorrido anterior. La conciliación del incidente histórico es explícita, acotada a Kobe, respaldada por lecturas frescas del proveedor y sin enviar dinero.
- El lote funcional de altas/API2 permanece local hasta el despliegue coordinado de API2/migraciones por el programador y la posterior publicación web. La UI independiente de compresión/altura se publicó por separado por instrucción posterior del usuario.

Entrega vigente: [altas, widget y conciliación de Kobe](validation/safe-entry-widget-kobe-20261028.md).

### Alta rápida con nombre y variantes numéricas (28/10/2026)

- Mantener el recorrido que ya crea la cuenta en pocos segundos: un primer intento exitoso no agrega búsquedas ni verificaciones remotas. Las altas nuevas de Atrio usan el nombre normalizado más seis cifras; conservar los usuarios existentes y los intentos pendientes con su usuario reservado.
- Ante un rechazo explícito de nombre ocupado, primero comprobar si esa cuenta corresponde al mismo intento y su clave. Recuperarla si coincide. Si se confirma la ausencia o un rechazo explícito de sus credenciales, reservar otra variante del mismo nombre y clave, dentro del mismo intento. Cambiar la reserva de forma atómica, con exclusión entre procesos y protección contra respuestas tardías de otra variante.
- No interpretar un timeout, HTML de protección, suspensión, correo repetido o error genérico como nombre ocupado. Un resultado incierto conserva su usuario y se concilia. Hasta tres intentos cortos por solicitud, sin pausa artificial por una colisión confirmada; conservar los presupuestos web acotados y la recuperación durable como mecanismo interno.
- Aplica a los adaptadores de altas Atrio de Rey, Ases y NET, usados por ambos motores. Los bots anteriores conservan sus métodos y el sufijo predeterminado de cuatro cifras. Ganamos+ conserva su integración actual y no adquiere un alta PBAdmin. No cambiar cargas, retiros, datos bancarios ni cuentas ya creadas.
- No se implementa una reserva de cuentas precreadas. El objetivo es entregar una cuenta con el nombre del cliente durante el ingreso; las recuperaciones prolongadas no son el recorrido normal de alta.

### Retomar altas pendientes al volver a la landing (28/10/2026)

- Reconocer el navegador con su identidad estable y buscar tanto la cuenta vinculada como el intento de alta pendiente. No pedir otro nombre para recuperar el intento. Conservar asesor, bot, gerencia, proveedor, identidad, usuario/clave reservados y promo originales. Cubrir constructor y clásico, con y sin pool de managers. No adoptar una cuenta de otro navegador por coincidencia de nombre.
- Una identidad recordada sin cuenta vinculada solo se retoma automáticamente tras consultar el estado privado de API2 para ese jugador, asesor, bot, gerencia y proveedor. La consulta no crea usuarios ni devuelve credenciales. Una cuenta pendiente no se presenta como lista. Reutilizar la conciliación existente: verificar pertenencia y clave; únicamente NET permite volver a solicitar el mismo usuario/clave después de confirmar su ausencia. Conservar la protección contra altas inciertas de los demás proveedores.
- El límite interno de 24 horas corresponde a una ventana de recuperación, no a la edad de la cuenta. Un regreso autorizado puede abrir otra ventana para un intento detenido, manteniendo fecha e identidad originales. Los reintentos simultáneos no reinician ni extienden una ventana activa. Mantener exclusión entre trabajadores y alertas internas existentes.
- Limitar los reintentos del navegador a 30 segundos en total y cada petición a 15 segundos. Mostrar feedback tras 8 segundos. Si el recorrido completo del gateway sigue pendiente a los 45 segundos, ofrecer «Retomar mi acceso» y explicar que no hace falta completar los datos nuevamente. Ignorar resultados tardíos de una ejecución anterior; reintentar con el mismo token. Conservar paletas, usuario/clave, espera configurada y ausencia de avisos de autoredirección.
- Misma página y transporte compartidos para los cuatro gateways, incluido el Worker de Ganamos+. Plus conserva su falta de altas PBAdmin; no crear una cuenta NET para ese destino. No cambiar cargas, retiros, saldos ni operaciones bancarias.
- Requiere una columna nueva en API2 (`recovery_started_at`). API2 y su migración quedan para el programador; este lote no publica ni reintenta cuentas reales. Publicar la parte web después de API2 para disponer del endpoint privado de estado.

Entrega y verificación: [recuperación de intentos antiguos](validation/entry-recovery-20261028.md).

### Stickers en los chats (28/10/2026)

- Cliente y asesor tienen el botón de stickers con el símbolo de hoja/cuadrado y esquina doblada, junto al selector de emojis. Un selector compartido ofrece Recientes, Mis stickers y Añadir sticker. Abrir uno cierra el selector de emojis; conservar paletas, teclado, ancho y espacio del compositor.
- Añadir imágenes PNG/JPG/WebP/GIF y guardar stickers recibidos tocándolos o desde sus opciones. Enviar desde la grilla, quitar de Mis stickers y conservar los usados entre los 30 más recientes. Colecciones personales persistidas por jugador o usuario interno; se recuperan al abrir desde otro navegador con la misma identidad. No intentar acceder a la colección privada de WhatsApp.
- Preparar WebP de 512 × 512 manteniendo encuadre, transparencia y animación cuando la entrada la tiene. Entrada máxima 4 MB; salida máxima 1 MB. Validar formato real, dimensiones y cantidad de cuadros en el servidor, retirar metadatos y deduplicar archivos por hash. Los stickers se presentan sin la burbuja rectangular, con horario y tildes; conservar reacciones y respuestas.
- Guardar la colección y los recientes en Supabase. El jugador se resuelve desde la sesión firmada del chat y el usuario interno desde su sesión; autorizar la conversación del asesor con RLS. El navegador elige únicamente un sticker de su colección o un mensaje recibido de su conversación. Nunca aceptar una URL ni un propietario elegidos por el cliente. Las tablas no tienen acceso directo por anon/authenticated y el RPC de envío es exclusivo del servidor.
- El envío y la actualización de recientes son atómicos e idempotentes por intento, conversación, sticker y participante. Una respuesta perdida conserva el identificador al reintentar. Mantener actividad del mensaje, notificaciones y LEAD según sus reglas existentes; excluir stickers de inferencia de carga, análisis de comprobantes y archivos enviados a la automatización de API2.
- Implementación única de Atrio para cliente, ambas vistas del inbox, los tres temas y los cuatro gateways, incluido el embed servido por Ganamos+ desde su Worker. No requiere modificar ni volver a desplegar los padres de los gateways.

Validación y publicación: [stickers del chat](validation/chat-stickers-20261028.md).

### Tamaño del widget, agrupación y respuestas a mensajes (28/10/2026)

- Entre Perfil y Cerrar, el widget tiene Maximizar/Restaurar, con los íconos de un cuadrado y dos cuadrados. Amplía solo su altura, conservando ancho, paleta, espacio superior y adaptación al teclado. El padre valida origen y ventana antes de aceptar la acción; devuelve el tamaño vigente al iframe. Fuente compartida de movimiento para los cuatro gateways, incluido el Worker de Ganamos+.
- La apertura conserva 520 ms. El cierre tarda 720 ms y mantiene visible el contenido durante la compresión hacia el botón; el desvanecimiento ocurre al final. Conservar inversión rápida, iframe montado, ausencia de bloqueo táctil estando cerrado y movimiento reducido.
- La separación entre mensajes consecutivos del mismo emisor pasa de 6 a 3 px; entre emisores distintos se mantiene en 6 px. Respetar los separadores de fecha y los avisos. Aplica a cliente, asesor, móvil, escritorio y los tres temas.
- Cliente y asesor pueden mantener presionada una burbuja para reaccionar con 👍, ❤️, 😂, 😮, 😢 o 🙏, cambiar/quitar su reacción y deslizar horizontalmente para responder. En escritorio, ofrecer también controles al pasar el cursor y con teclado. El scroll vertical, los enlaces y la copia se conservan.
- Guardar una reacción por participante y mensaje; actualizar de forma atómica sin sobrescribir las de otros. Las respuestas muestran una cita validada por servidor dentro de la burbuja, con vista previa en el compositor, cancelación y acceso al original si está cargado. Conservar ambos datos al recargar y mostrarlos al otro participante mediante los canales existentes. No generar mensajes, LEAD ni tracking por reaccionar.
- Rechazar referencias a otra conversación, avisos internos y mensajes no visibles. El gateway deriva jugador y conversación exclusivamente de su sesión firmada; el asesor usa su sesión y permisos de jerarquía. Los RPC anónimos conservan exclusivamente la identidad legacy y no acceden a conversaciones vinculadas a una plataforma. La lógica privilegiada nueva reside en un schema privado no expuesto; las fachadas públicas son invokers. No modificar API2.

Validación y publicación: [interacciones del chat](validation/chat-interactions-20261028.md).

### Recordatorios de invitaciones (28/10/2026)

- En los cuatro gateways, las invitaciones de instalar, completar perfil y activar notificaciones usan «Recordármelo después». La primera postergación habilita el recordatorio dos horas después del envío original; cada postergación posterior inicia otras dos horas desde el clic.
- Reaparecer solo tras un nuevo mensaje/acción del cliente posterior al plazo y su respuesta. El paso del tiempo, una recarga o una respuesta antigua no alcanzan. Esperar el cierre de cargas/retiros pendientes y de formularios abiertos. La primera instalación conserva la tarjeta contextual dentro del chat, sin modal al ingresar.
- Revalidar instalación/suscripción push en el gateway y consultar el perfil existente antes de repetir su invitación. Una acción completada cancela su recordatorio; un fallo de comprobación no significa que esté pendiente. Conservar las promociones fuera de este mecanismo.
- Estado por jugador y tipo en el almacenamiento del navegador de Atrio, con reserva entre pestañas cuando Web Locks está disponible. Mantener el texto de la invitación para poder recordarla aunque salga de la ventana de mensajes. El gateway conserva un recibo transitorio de postergación para recuperarlo si se recarga antes de que lo reciba el iframe. No sincroniza otros dispositivos; borrar el almacenamiento elimina este recuerdo. Sin DB, migraciones, tracking nuevo ni cambios de API2.
- Los gateways conservan una única fuente sincronizada para presentación y puente de recordatorios. Ganamos+ incluye Vercel y su Worker público.

Validación y publicación: [recordatorios de invitaciones](validation/invitation-reminders-20261028.md).

Actualizado el 23 de octubre de 2026. Este registro conserva los requisitos acordados con el usuario para que una mejora no elimine comportamientos ya aprobados. Se aplica a `landing-builder`, `landing-prueba-1`, `internal-chat`, `landing-autologuin`, `ases-gateway`, `ganamos-gateway` y `multi-skin-gateway`. API2 conserva su propio lote local.

Una decisión nueva reemplaza una anterior solo cuando el usuario cambia explícitamente ese requisito. Registrar el cambio aquí y verificar los comportamientos relacionados antes de publicar. Un build correcto o una prueba con sesión insertada artificialmente no demuestran que el navegador real conserve la cuenta.

Última publicación del ingreso real y retiro de bypass: [alcance, mediciones y validación del 17/10](./release/template7-real-entry-20261017/README.md). API2 y Panel3 permanecen locales.

SDK y notificaciones pospuestos hasta los datos de carga, junto con la corrección de hidratación de horarios: [publicación y pruebas del 17/10](./release/template7-deferred-app-20261017/README.md). Para cambios posteriores en este arranque, ejecutar `scripts/check-deferred-gateway-app.mjs` y `scripts/check-client-chat-hydration.mjs`, además de la sincronización del SDK y la prueba con CSS/JavaScript del casino retenidos.

## Regla obligatoria para mejoras compartidas en gateways

### Alcance confirmado por el usuario el 19/10, durante las pruebas posteriores al despliegue

Ganamos+ **no está integrado en PBAdmin y no tiene managers**. No equipararlo con Ganamos NET por el nombre o por una coincidencia de plataforma: la plataforma 2 de PBAdmin se vincula únicamente con Ganamos NET. No ofrecer Ganamos+ como elección de manager ni crear una cuenta de NET para ese destino. El recorrido real de alta por API2 se valida en Rey de Ases, Ases del Norte y Ganamos NET; el alta de Ganamos+ queda pendiente de una integración propia. Las mejoras comunes de UI, chat, instalación y notificaciones siguen aplicándose a los cuatro gateways.

El botón «Usar en accesos directos al gateway» selecciona la ruta sin landing para cuentas nuevas de ese asesor y casino. No reasigna cuentas existentes ni reemplaza el destino explícito de una landing. Si no hay contexto que identifique al asesor, ese botón no habilita por sí solo un alta anónima desde el dominio del gateway.

En las operaciones manuales de Atrio, un HTTP 2xx no constituye prueba de acreditación o descuento. Para Rey se exige el recibo del proveedor con transacción, jugador, tipo, importe y saldo posterior coincidentes. Un retiro con saldo posterior contradictorio queda en revisión, conserva su clave y bloquea otra operación sobre ese jugador. Persistir la evidencia; no repetir el POST ante una respuesta incierta. No modificar los métodos usados por los bots anteriores ni el motor de HG Cash. Estas correcciones de API2 quedan locales y no necesitan nuevas migraciones.

Las mediciones del recorrido deben permitir reutilizar los recursos precargados con la caché normal del navegador. Si la automatización desactiva la caché al interceptar solicitudes, indicarlo y no atribuir sus tiempos al comportamiento normal del prewarm. Medir con contexto nuevo y conservar la identidad al reintentar una prueba.

La pantalla de Configuración debe mostrar el mismo HTML inicial en servidor y navegador antes de consultar permisos de notificaciones. Leer capacidades del navegador después de hidratar; la comprobación no solicita permisos automáticamente.

LEAD conserva su disparador de primer mensaje del cliente. Los avisos push y Telegram se ejecutan independientemente del envío de tracking; su lentitud o rechazo no pueden impedirlo. Si landing-builder procesa un LEAD pero la respuesta llega después del timeout, recuperar la misma entrega persistida con el mismo `action_event_id`, fecha y payload. No generar otro LEAD por el siguiente mensaje para reemplazar una entrega fallida. Usar una reserva en DB para impedir reintentos simultáneos, conservar la pertenencia al administrador y recuperar entregas pendientes abandonadas. El reintento inmediato corre después de responder; el cron existente conserva un respaldo acotado.

La emisión del pase de transición comparte un módulo liviano para las páginas: criptografía, identidad, validación y selección del gateway, sin cargar servicios de DB o creación. El pase conserva el formato y las comprobaciones de integridad, expiración y ownership del flujo completo. Esta separación no habilita ningún bypass.

Excepción del proveedor Ases del Norte: el HTML original invoca jQuery desde su LiveChat anterior antes de cargarlo; ese bloque ya reemplazado por Atrio se retira del gateway. Su `main.js` también llama una API de placeholders que el módulo actual no expone: conservar la llamada y sus opciones solo cuando esa API exista. No aplicar cambios de ese script PHP a los casinos con otro proveedor.

Toda mejora compartida debe aplicarse y verificarse en los cuatro gateways en el mismo lote: Rey de Ases (`landing-autologuin`), Ases del Norte (`ases-gateway`), Ganamos NET (`ganamos-gateway`) y Ganamos+ (`multi-skin-gateway`). No darla por terminada tras actualizar un solo casino. Esto incluye ingreso y recuperación, transición, imágenes, instalación, permisos y notificaciones, chat y sus recursos/configuración.

- Antes de editar, identificar qué parte es común y qué depende del proveedor. Priorizar módulos compartidos; no copiar contratos de autenticación incompatibles entre casinos.
- El SDK común tiene como fuente `landing-autologuin/public/gateway-app-sdk.js`. Ejecutar `node scripts/sync-gateway-app-sdk.mjs` desde `landing-builder` al cambiarlo y `node scripts/sync-gateway-app-sdk.mjs --check` antes de publicar. No editar sus cuatro copias por separado.
- Cuando la funcionalidad reside en Atrio, los cuatro gateways utilizan la misma implementación: modificarla una vez allí y verificar su integración. Para las demás piezas repetidas, mantener sincronizadas las implementaciones y registrar la cobertura de los cuatro casinos; extraer lógica común cuando pueda hacerse sin alterar los contratos de cada proveedor.
- La validación debe registrar por casino qué código/configuración cambió, qué se verificó y qué se publicó. Ganamos+ incluye tanto Vercel como el Worker que sirve su dominio público. Un despliegue de Vercel por sí solo no acredita que el Worker esté actualizado.
- Si existe una excepción propia de un proveedor, documentar su motivo y verificar que los demás conservan su comportamiento. La creación separada de Ganamos NET no cambia el acceso de Ganamos+ ni reemplaza la API completa existente.
- API2 continúa exclusivamente en local hasta autorización explícita para publicar ese lote. Esta regla no autoriza su despliegue.

## Identidad y acceso

### Selección de landing por URL (19/10/2026)

El motor constructor admite `?landing=<slug>` en la raíz, `/l` y `/l/<slug>`;
el parámetro tiene prioridad sobre la ruta, igual que en el motor clásico.
Resolver mediante reescritura interna antes del HTML, conservar atribución y
caché por la landing seleccionada, y mostrar la explicación en ambos editores
para los dos motores. No aplicar esta selección al panel, API, promociones o
recursos. Sin parámetro o con uno vacío, conservar el comportamiento anterior;
valores inválidos, repetidos o una landing inexistente devuelven 404. Template 7
conserva su identidad y el destino configurado en la landing seleccionada.

La comprobación de sesión de Template 7 debe regresar a la ruta canónica de
la landing que realmente se renderizó, también si el ingreso fue por la raíz,
`/l` u otra ruta con `?landing=...`. El gateway recibe solo esa ruta y el nonce
de retorno. Al volver sin sesión, restaurar la URL original y su atribución
desde el almacenamiento del mismo origen, sin cambiar la landing, el asesor
o el casino ni emitir otro Contact por la comprobación de sesión.

### Origen publicitario por URL (19/10/2026)

Los templates 1 a 7, en clásico y constructor, admiten `facebook`, `portofolio`
y `cp` (con esa escritura exacta). Identifican el Facebook, portofolio y cuenta
publicitaria usados en el anuncio. Los valores los proporciona el enlace;
pueden ser nombres o IDs y se guardan como texto en `conversions`, conservando
ceros iniciales. No inferirlos del usuario que abre la landing.

Conservar el origen del contacto cuando se vinculan Lead, CompleteRegistration
y Purchase, incluidas compras recurrentes. Un evento posterior no reemplaza
un dato original ya conocido; puede completar un campo faltante. Valores
ausentes permanecen NULL, sin inventar atribución histórica.

En las tablas de conversiones de Admin y cliente, el orden es Landing,
Resolución de landing, Facebook, Portofolio, Cuenta publicitaria, Campaña, Conjunto de anuncios y
Anuncio. Incluir los tres campos en búsqueda y exportación y en la ayuda del
editor. Template 7 usa la misma captura para Rey de Ases, Ases del Norte,
Ganamos NET y Ganamos+, sin cambiar su identidad ni acceso.

Al crear un cliente, Facebook, Portofolio y Cuenta publicitaria quedan
desmarcadas por defecto; el administrador puede habilitarlas. Las vistas
reducida y técnica incluyen estas columnas cuando están habilitadas para el
cliente. La ayuda del editor no muestra la explicación de persistencia ni
compatibilidad con `utm_campaign`.

### Resolución de landing (19/10/2026)

Registrar en `conversions.landing_resolution` cómo se eligió la landing original:
`url_parameter` (Parámetro URL), `path` (Ruta) o `automatic` (Automática).
El parámetro `landing` tiene prioridad, incluso desde la raíz. La selección
automática corresponde exclusivamente al fallback del clásico; el constructor
conserva el login en la raíz sin selección. Capturar el resultado antes de perder
el origen en redirecciones y conservarlo en Lead, CompleteRegistration y Purchase.
No inferir datos históricos desde la URL de un evento posterior: mostrar «Sin dato».
La columna va inmediatamente después de Landing en ambas vistas y exportación.
Su visibilidad inicial acompaña a Landing; el administrador puede configurarla.
La marca interna del fallback clásico se consume al capturar el dato y no es un
parámetro publicitario para configurar en los anuncios.

| Decisión | Comportamiento que debe conservarse |
| --- | --- |
| Una cuenta por identidad y destino | Reabrir la landing, cambiar el nombre escrito, abrir otra pestaña o reintentar una solicitud no debe crear otra cuenta del mismo jugador/destino. El nombre no identifica el dispositivo. |
| Reingreso por landing y gateway | Con identidad guardada, recuperar la cuenta existente y entrar con chat utilizable, sin volver a pedir el nombre. El dominio sin `www` debe conservar el acceso mediante su dominio canónico. |
| Persistencia real | La relación asesor, identidad, cuenta, manager, gerencia y casino se guarda en DB. Una sesión del casino vencida se renueva usando esa relación; no se interpreta como necesidad de crear otra cuenta. |
| Navegadores internos | Probar expresamente cerrar y reabrir el enlace desde WhatsApp en iPhone, además de Safari. No equiparar una cookie inyectada en Chromium con esta comprobación. Si el navegador elimina o aísla todo su almacenamiento, documentar el límite y ofrecer una recuperación segura; no identificar a una persona solo por IP o nombre. |
| Ingreso real único | Se retiran los bypass, las cuentas compartidas configuradas y las rutas de demo `/testing`. Solo se crean o recuperan cuentas reales mediante API2. Un fallo muestra un error y conserva el intento recuperable; jamás sustituye la cuenta por una de prueba. Conservar las cuentas y mensajes históricos. |
| Recuperación de la prueba del usuario | El usuario eligió `guille1075` como cuenta que debe recuperar. Conservar `guille2101` y `cami1766`; no fusionarlas, eliminarlas ni crear una cuarta cuenta para resolver el acceso. Los enlaces de recuperación son credenciales temporales y no se guardan en este documento. |
| Entrada inmediata | Entrar apenas estén listos el login y el chat; no reinstalar la espera fija de cuatro segundos. Medir por separado formulario, creación, login y chat hidratado. |

## Carga inicial e imágenes

Continuar la optimización del recorrido real completo: preparar en segundo plano sin bloquear el formulario ni crear jugadores antes de confirmar el nombre; ejecutar en paralelo las tareas independientes y cargar el chat sin esperar scripts ajenos del casino. Conservar ownership, persistencia e idempotencia. Medir alta, login, navegación y compositor hidratado; no presentar una prueba aislada del proveedor como tiempo completo. El orden de scripts debe conservar instalación, permisos y notificaciones nativas incluso cuando el SDK cargue después del cliente.

Montar el iframe antes de asignarle `src` para conservar compatibilidad con WebKit. La navegación usa el siguiente frame, con un timer de respaldo de 100 ms y una guarda de ejecución única: el CSS lento del casino no puede retener el inicio del chat. Verificar este caso reteniendo tanto el script como el stylesheet del proveedor.

Prioridad explícita del usuario: el SDK de instalación y las notificaciones se descargan e inicializan después de que el casino esté autenticado y Atrio haya renderizado los datos para cargar. Retirar su preload/prefetch del formulario, transición y casino. Mantener solo la captura inline mínima de los eventos tempranos de instalación, sin red ni service worker. Atrio comunica la disponibilidad real de la tarjeta después del render; no usar una espera fija como sustituto. Una acción explícita de instalar puede iniciar esas funciones a pedido. Conservar el tracking por su circuito independiente, sin esperar al SDK. Si no hay billetera configurada, la disponibilidad del chat permite continuar sin inventar datos de carga.

Conservar la hora local del cliente sin provocar que React reconstruya el widget: el HTML y la primera hidratación usan el mismo formato UTC; luego se presentan las horas del navegador mediante el estado de hidratación de React. No cambiar timestamps de DB, tracking ni payloads de Meta por un ajuste visual. La validación debe incluir servidor UTC y navegador en Argentina, además de una zona coincidente.

Template 7 debe mostrar su formulario y permitir escribir enseguida, como prioridad principal. Asesor, identidad, ruta de manager y recursos pueden prepararse en paralelo. La preparación no bloquea la carga inicial ni crea la cuenta del casino antes de confirmar el nombre. Las reservas abandonadas vencen y se limpian; no dejan chats vacíos.

Los fondos y logos deben tener derivados livianos, preferentemente AVIF cuando reduzca el peso conservando calidad y transparencia. Conservar los originales y los formatos exigidos por compatibilidad para íconos de instalación, manifest y notificaciones. No convertir SVG, animaciones o imágenes de usuarios a ciegas. Los derivados no deben cambiar encuadre, proporciones o colores aprobados.

Las transiciones entregan AVIF con fallback WebP. No asumir que todos los motores WebKit decodifican AVIF. Los avatares públicos del asesor pueden servirse reducidos y con negociación de AVIF/WebP, manteniendo intactos los comprobantes, adjuntos privados y originales.

La recuperación del navegador conserva HttpOnly como cookie principal y puede restaurarla con un respaldo cifrado y autenticado del mismo origen. Ese respaldo es una credencial de acceso y no debe enviarse a analytics, URLs, logs o terceros. La identidad de la landing usa un sobre cifrado; no publica el UUID en JSON ni HTML. Una cookie vigente tiene prioridad sobre un respaldo antiguo. La recuperación del gateway revalida la sesión del servidor y no puede revivir una revocada. Si no existe ningún almacenamiento recuperable, hace falta Safari con persistencia, la app instalada o una verificación de identidad; no prometer reconocimiento físico del teléfono.

## Presentación aprobada

| Elemento | Decisión vigente |
| --- | --- |
| Logo de transición | La instrucción del 17/10 reemplaza el límite compacto aplicado previamente: recuperar el logo grande y con jerarquía de la cuarta captura del usuario, con resplandor suave que siga su silueta, sin recuadro visible. No volver a reducirlo para igualar la caja compacta del formulario de Template 7. |
| Zonas seguras en iPhone | La transición y el gateway deben usar el color de la página en fondo raíz, tema y zonas seguras. Conservar `viewport-fit=cover` y espacio suficiente para los controles; no dejar franjas blancas. |
| Botón de saldo | En celular debe verse un solo texto, también mientras consulta. El spinner y los cambios de estado no deben superponer el texto anterior y el nuevo. |
| Ficha móvil | Ocultar metadatos. Información de usuario y contacto colapsables y cerradas inicialmente. Promos debajo de Total cargado. |
| Credenciales | Mostrar la clave oculta con un ojito y un botón de copiar discretos. Mostrar el casino y, cuando se conozca, la gerencia entre paréntesis. |
| Nombre en inbox | Mostrar emoji únicamente si el jugador tiene al menos una carga confirmada por API2. Sin cargas confirmadas, mostrar solo el nombre, sin emoji ni espacio reservado. Desde la primera carga, anteponer emoji según Total cargado confirmado: menos de 1.000 💩; 5.000 🟢; 10.000 🟡; 50.000 🟠; 100.000 🔴; 300.000 ⚫; 500.000 🔥; desde 500.000 💣. Aplicar el mismo criterio en listas y encabezados del chat, tanto móvil como escritorio. El saldo disponible no determina el emoji; los retiros no eliminan el historial de cargas. |
| Navegación del asesor | Difusiones debajo de Promos en escritorio y a su derecha en el footer móvil. Cerrar sesión al final de Configuración en celular. |
| Contadores del inbox | El badge junto a Inbox cuenta conversaciones con mensajes del cliente sin leer, no mensajes ni conversaciones totales. El contador del chat se oculta en el mismo clic que lo abre; guardar la lectura en DB sin bloquear la UI y reconciliar con el servidor. |
| Presencia en inbox | El círculo de conexión se ancla a la esquina del avatar con dimensiones fijas. Agregar o quitar etiquetas CARGA, RETIRO, SOPORTE o promociones no desplaza ese círculo, en móvil ni escritorio. |
| Estados del mensaje | En ambos chats: un check para enviado, doble para recibido y doble azul para visto. Un read_at existente implica doble check aunque falte delivered_at en datos históricos. Registrar entrega y lectura también en el gateway y avisos enviados por el asesor. Una pestaña oculta no marca como visto; al volver al chat visible, persistir su lectura. |
| Configuración | Conexión con PBAdmin y Bots de PBAdmin colapsables y cerradas inicialmente en móvil; abiertas en escritorio. Mantener tarjetas oscuras, íconos y acentos dorados y botones coherentes. Retirar muestra una vista representativa de la solicitud real, con ícono; Soporte también tiene ícono. |
| Marca del panel | Duplicar el tamaño del logo superior izquierdo de Super Admin, Admin y Asesor (36 a 72 px), con nombre y rol acordes. No aplicar este cambio al logo de Template 7 ni a sus transiciones. |
| Difusiones | Desplegables con estética propia, con teclado y cierre por Escape. Consultar contactos en DB de a 50 por página; cambiar de página pide el siguiente bloque y no acumula toda la agenda en el navegador. Mantener la selección de contactos al paginar. Mostrar foto de perfil o imagen del casino como en el inbox, y el emoji de nivel solo si existen cargas confirmadas, usando el mismo acumulado y escala. |
| Textos de Datos y perfil | Total cargado: «Suma de cargas confirmadas». La comparación usa el período inmediatamente anterior de igual cantidad de días, calculado en servidor y aclarado con fechas. Variaciones positivas verdes y negativas rojas, incluida su flecha. El aviso de perfil varía según falte WhatsApp, email o ambos. |

## Managers operaciones y conversiones

- Un asesor puede tener varios managers. Cada chat conserva su propia cuenta, manager, gerencia y casino. El token del asesor no selecciona arbitrariamente un único manager.
- Cada manager pertenece a una agencia/página en PBAdmin. Cuando haya varios candidatos del mismo casino, la landing define el manager por asesor y casino. Las cuentas ya creadas conservan su relación.
- En MKT con gerencia operativa estándar aparecen consultar saldo, cargar y retirar. Full Carga funciona automáticamente. Evitar una tarjeta de modo manual/automático que contradiga las capacidades reales.
- Solo cargas confirmadas exitosamente por API2 incrementan Total cargado y generan PURCHASE. Una operación se cuenta una vez, aun con reintentos. No contar comprobantes detectados, cargas pendientes/fallidas ni descontar retiros del acumulado.
- Esta regla pertenece al canal Atrio (MKT y Full Carga). Los MKT de otros transportes con gerencias de referencia conservan su lógica actual basada en comprobantes. API2 no emite LEAD/PURCHASE directos para Atrio; sí envía la confirmación financiera que Atrio necesita para registrar el total y emitir PURCHASE.
- Full Carga con Atrio reutiliza el motor de comprobantes y retiros de API2, incluido el pago automático por HG Cash cuando corresponda. El formulario de retiro envía monto y cuenta estructurados, sin otra extracción de IA; conserva validaciones de saldo, bonos, límites y horarios. No afirmar pago exitoso por recibir la solicitud o aceptar HG el POST: esperar confirmación del proveedor. Persistir solicitudes y respuestas, y no repetir efectos financieros por reintentar un mensaje o una entrega.
- Alcance acordado después de la revisión: adaptar nuestros endpoints, colas, recuperación y avisos de Atrio al motor existente. No modificar la lógica de pagos, reservas, devoluciones ni conciliación de HG Cash del programador; documentar las incidencias de ese motor para su responsable. Los resultados inciertos conservan su intento original y no habilitan otra operación cambiando la clave. Solo una confirmación persistida de la misma operación permite cerrar nuestra solicitud en revisión. La preparación y entrega de comprobantes tiene reintento propio, sin repetir pagos ni mensajes ya entregados.
- Al cargar en Full Carga, la tarjeta consulta el CBU del flujo de depósito de API2. No debe elegir las billeteras manuales del asesor ni inventar un alias o titular faltante. Habilitar el acceso a cargar aunque no haya billeteras manuales; si API2 no entrega una cuenta válida, mostrar un fallo y conservar el chat utilizable. MKT mantiene la selección de sus billeteras.
- La IA puede identificar comprobantes y extraer emisor, transaction_id y coelsa_id para enriquecer el evento. Detectar el archivo no confirma una carga.
- LEAD/PURCHASE deben conservar origen inicial y distinguir emisor del evento. Incluir los identificadores disponibles de jugador, manager, gerencia, action_event_id, timestamp y dateTime; no inventar teléfono de bot para Atrio.
- Atrio y PBAdmin usan una integración global administrada por Super Admin. El asesor ve su UUID completo con copiar y puede crear, ver/ocultar y regenerar su AtrioToken; no necesita configurar otra External Request a API2.
- En Datos: cálculos en backend, filtro de casino antes del de fechas, visitas globales para todos los gateways, términos App y tasas de instalación app/chat y app/visita, sin card Mensajes. Total cargado deriva del mismo registro confirmado de la ficha; las barras diarias tienen leyenda.

### Revisión manual de comprobantes y retiros

Solo managers MKT habilitados usan estos flujos. Full Carga conserva su automatización. Las solicitudes y los intentos de operación se guardan en DB, vinculados al asesor, conversación, cuenta y mensaje de origen. Cambiar de chat, cerrar un modal o reintentar no debe cambiar esa vinculación ni generar otra operación para el mismo intento.

- Analizar archivos entrantes del cliente aunque no haya tocado Cargar. Guardar detección, monto, emisor, fecha, Coelsa ID y número de operación. Un comprobante detectado crea la solicitud y etiqueta CARGA; el chip de carga conserva su comportamiento.
- Al abrir el chat, mostrar «CARGA - USERNAME», datos y enlace al comprobante, y monto precargado editable antes del primer envío. La confirmación depende de API2; solo entonces se contabiliza y genera PURCHASE.
- Comparar identificadores bancarios normalizados con comprobantes en proceso o procesados del mismo asesor/administración, sin revelar datos de otros clientes. **Decisión explícita:** advertir y permitir continuar solamente tras aceptar la advertencia; guardar esa aceptación. El mismo mensaje/solicitud ya completado no se vuelve a ejecutar.
- Toda carga manual exitosa, desde modal o botón, genera un mensaje al cliente con monto y usuario. Guardar un único aviso por operación confirmada y conservar la misma clave al reintentar un aviso pendiente.
- **Retiro en dos pasos, aprobado explícitamente:** primero consultar saldo, rechazar insuficiencia y descontar fichas en PBAdmin. Después el asesor hace la transferencia bancaria, sube imagen/PDF y confirma el envío del comprobante y la felicitación al cliente. La segunda etapa no llama al endpoint de retiro ni vuelve a descontar fichas. El estado «descontado, comprobante pendiente» debe sobrevivir al cierre y reapertura.
- El modal de retiro debe ser compacto y no tener scroll vertical interno. Mantener visibles cuenta para copiar, monto, saldo disponible, errores relevantes y la acción de la etapa correspondiente, tanto en móvil como escritorio.
- La cruz de un retiro pendiente sin descuento descarta esa solicitud de forma persistente, elimina su aviso y quita RETIRO cuando no queda otra solicitud activa del jugador. No borrar el mensaje del cliente ni registrar el descarte como retiro exitoso. No reactivar una solicitud descartada por recarga, reintento o relectura del mensaje. Una solicitud en proceso o ya descontada conserva su seguimiento y ofrece posponer la revisión, sin cancelar el descuento ni perder el comprobante pendiente.
- La clasificación atrasada de un mensaje o su aviso push no puede volver a etiquetar una solicitud ya descartada/completada. Agregar etiquetas desde el estado actual en DB y conservar las de otras solicitudes activas del jugador, incluso en otra conversación; no sobrescribirlas usando una copia antigua del contacto.
- Conservar etiquetas de solicitudes pendientes al abrir el chat; la lectura no las completa. Limpiarlas al resolver la solicitud. Los botones deben retomar un intento pendiente o dirigir al modal de su solicitud, sin iniciar otro intento que lo duplique.

La demora inicial de los botones fue comunicada por el usuario como observación: se conserva la comprobación de manager y permisos. La pantalla de carga periódica del inbox sigue sin diagnóstico confirmado; no registrarla como revalidación de sesión comprobada.

### Ajustes del chat y revisión manual aprobados el 18/10

- Cada mensaje nuevo de texto o archivo, del cliente o del asesor, lleva el hilo al final dentro del área del chat. Conservar esa posición cuando la imagen termina de cargar o cambia el alto del footer; permitir leer mensajes anteriores hasta que llegue otro mensaje. La lógica de desplazamiento se comparte entre el cliente y el inbox, incluidos los cuatro gateways.
- La revisión de CARGA, igual que RETIRO, debe ser compacta y no tener scroll vertical interno en móvil, escritorio u orientación horizontal. Mantener los datos del comprobante, monto, advertencia de duplicados y confirmación accesibles. El texto introductorio es «Revisá el comprobante y el importe extraído antes de confirmar.». Quitar la explicación sobre conservar el monto original sin cambiar la idempotencia ni permitir editar un intento ya iniciado.
- Todos los avisos al asesor deben ser breves y en castellano. Las validaciones y rechazos esperables del servidor se devuelven como datos; no lanzar excepciones que React oculta en producción. No mostrar errores técnicos de React, DB o Storage ni atribuir un error genérico a falta de fichas sin confirmación del proveedor.
- Cerrar una revisión con la cruz, Escape o el fondo quita persistentemente su aviso y su etiqueta CARGA/RETIRO, salvo que otra solicitud visible del mismo jugador todavía necesite esa etiqueta. Una solicitud sin iniciar queda descartada. Si ya está en proceso o descontada, solo se descarta la atención visual: conservar estado, monto, clave y operación para retomarla desde Cargar/Retirar, sin consultar saldo como requisito para volver a abrirla ni repetir el descuento. El cierre no cuenta como éxito ni envía un mensaje al cliente. La recarga, un análisis atrasado o un aviso push no deben volver a mostrar la notificación descartada.

## Publicación y validación

### Mensajes, comprobantes y entrega aprobados el 20/10

- Los avisos de carga manual exitosa llevan emojis acordes (✅, 💰, 🎉), monto y usuario. La confirmación del premio/retiro manual lleva 🏆 y ✅ y se envía con su comprobante después del segundo paso; descontar fichas por sí solo no anuncia el pago bancario.
- El loader dentro del widget hereda su paleta: fondo, superficie, texto, logo y anillo. WhatsApp usa sus tonos claros y verdes, y el modo página respeta la marca configurada. El panel conserva la identidad visual de Atrio.
- Cerrar la revisión de un comprobante pendiente con X descarta persistentemente el aviso y la etiqueta CARGA cuando no queda otra solicitud activa. No carga fichas ni borra el archivo del historial. El asesor puede realizar luego la operación con Cargar. Una operación ya iniciada conserva su identidad y recuperación; cerrar no habilita otro débito/crédito sobre un resultado incierto.
- Una carga confirmada vinculada a su comprobante agrega una marca sutil «Comprobante cargado» al archivo original, visible para cliente y asesor y persistente al recargar. Detectar un comprobante, cerrar el modal o fallar la carga nunca agrega esa marca. El navegador no puede falsificar la confirmación mediante metadata.
- Enviado: un tick. Entregado: dos ticks neutros cuando el dispositivo receptor recibe el mensaje, también mediante push en segundo plano. Visto: dos ticks azules cuando abre el chat. Aceptar el envío en el servidor push no equivale a entrega; el service worker acusa recibo del mensaje exacto con prueba firmada, vencimiento y validación del destinatario. El acuse modifica únicamente `delivered_at`, sin marcar lectura ni cambiar etiquetas.
- La recepción push comparte `internal-chat/public/atrio-push-delivery.js`, sincronizada a los cuatro gateways con `node scripts/sync-push-delivery.mjs` y comprobada con `--check`. Se ejecuta en segundo plano al recibir push y no se agrega a las dependencias de Template 7, login o chat listo.

### Instalación y notificaciones aprobadas el 17/10

- Los cuatro gateways comparten `gateway-app-sdk.js` y la captura temprana `gateway-app-capture.ts`; las fuentes canónicas viven en `landing-autologuin` y se sincronizan con `scripts/sync-gateway-app-sdk.mjs` del constructor. Cada repositorio conserva su copia para desplegarse por separado. El cliente del chat carga asíncrono con precarga; el SDK no se precarga ni se descarga hasta la señal de entrada lista de Atrio, salvo una solicitud explícita del usuario. El SDK carga a baja prioridad y prepara instalación/push después. Conservar la captura de eventos tempranos y el gesto del CTA para los permisos nativos.
- En Android, el CTA Instalar utiliza el aviso nativo cuando el navegador entrega `beforeinstallprompt`. La cancelación no cuenta como instalación y la disponibilidad tardía actualiza el botón. Conservar la guía cuando el navegador no habilite la instalación nativa. No afirmar que existe una instalación silenciosa.
- Manifest: cada casino usa su propio logo, íconos PNG de 192 y 512 px, una variante maskable con margen seguro y Apple Touch de 180 px. Estos archivos son independientes de los logos grandes y el resplandor de la transición; normalizar los íconos no autoriza a achicar la transición.
- El CTA de campanita «Activar notificaciones» solicita el permiso nativo directamente desde el clic, antes de esperar service worker o red. Preparar el worker en segundo plano. No pedir consentimiento por tocar otra parte del chat. Solo mostrar activación exitosa después de guardar la suscripción del cliente en DB; conservar reintentos ante fallas de red.
- En iOS el permiso web push exige abrir la app desde Inicio, con iOS 16.4 o posterior. Si todavía está en Safari como pestaña, conservar el instructivo de instalación. En Android se usa el permiso nativo del navegador compatible. Un permiso bloqueado requiere la configuración del sistema; no insistir con solicitudes nativas.
- Al abrir el formulario de retiro del cliente o la revisión del asesor, mostrar sutilmente el saldo disponible y el estado de consulta. La lectura usa la cuenta y el manager persistidos en la conversación, nunca identificadores enviados por el navegador. No bloquea la apertura del formulario ni reemplaza la comprobación fresca al descontar. Un intento ya iniciado conserva su clave aunque el saldo actual sea menor tras un descuento de resultado incierto.
- API2: optimizar Ases del Norte con el mismo formulario PHP autenticado por HTTP, preservando campos y selecciones del proveedor. El fallback a navegador solo se permite antes de intentar el POST de creación. Después de un resultado incierto, reconciliar la misma cuenta; nunca crear otra por esa incertidumbre. Ganamos conserva creación y activación de clave, con conexiones reutilizadas dentro de una única alta, sin compartir sesiones entre managers ni alterar operaciones financieras.

Las nuevas mediciones son muestras individuales desde el equipo local: Ases del Norte 13,801 → 3,366 ms y Ganamos 4,285 → 2,547 ms. Ambas altas optimizadas se verificaron contra el proveedor con pertenencia al manager y contraseña originales. No representan promedios ni el tiempo completo hasta el chat. API2 sigue sin publicarse por esta validación.

### Creación separada de Ganamos para Template 7

Decisión posterior del usuario: conservar la API y el método completos que usan los bots existentes, y agregar una vía que solo cree la cuenta para Template 7. El modo predeterminado continúa siendo completo; no quitarle sus pasos de acceso y activación de clave.

- API2 conserva `createPlayerComplete` y `createPlayerDetailed`. Agrega `createPlayerOnly` y `createPlayerOnlyDetailed`, que autentican al manager —necesario para autorizar el alta— y crean el jugador, sin iniciar sesión como jugador ni activar su contraseña.
- La nueva ruta `POST /api/v1/bot/managers/:manager_id/players/create-only` comparte validación, API key/secret, ownership y persistencia idempotente con la existente. El endpoint anterior también admite `creation_mode: "create_only"`; sin ese campo sigue usando el flujo completo.
- Template 7 solicita ese modo para `ganamos_net` mediante el endpoint existente. La versión de API2 que está en producción ignora el campo adicional y conserva su flujo completo; cuando el programador publique el lote local comenzará a usar solo creación. No probar otra ruta ni otra identidad después de una respuesta incierta.
- Ganamos NET devuelve `changed_password: false` para una cuenta recién creada. El gateway completa esa activación dentro del primer login, reutilizando su sesión y la contraseña elegida. Solo lo hace si el usuario devuelto por el proveedor coincide con el solicitado y la marca es exactamente falsa. Ante un error no declara el ingreso listo; un reintento con la marca verdadera no vuelve a activar la clave.
- No aplicar este contrato por coincidencia de número de plataforma a Ganamos+: su gateway tiene otro protocolo de acceso. Mantener el recorrido de Rey, Ases del Norte y Ganamos+.

Prueba real acotada: una cuenta nueva en Ganamos, alta sola en 1.179 ms, primer ingreso con el código del gateway NET en 1.813 ms y reingreso en 1.617 ms. La activación ocurrió una sola vez; se verificó `changed_password: true` y la contraseña original. Son tramos individuales medidos desde Windows mediante el proxy del cliente de API2, no tiempos del recorrido completo ni promedios de producción. No se movieron fichas, no se escribieron players en la DB productiva de API2 y no se publicaron cambios de API2. No hay otra migración por este ajuste.

API2 permanece **solo local** hasta que el usuario autorice otra cosa. El programador tiene pendiente publicar el lote acumulado con estas cuatro migraciones:

1. `20261016000001_create_atrio_player_provisions.ts`.
2. `20261016000002_create_atrio_confirmed_load_notifications.ts`.
3. `20261017000001_allow_multiple_atrio_managers.ts`.
4. `20261018000001_create_atrio_automation_queues.ts` (recepción y respuestas persistentes de Full Carga; no ejecutar contra producción en esta tarea).

Atrio, constructor, motor clásico y gateways pueden publicarse dentro del alcance autorizado. Ganamos+ requiere actualizar también su Worker de Cloudflare, que sirve el dominio público. Preservar los cambios locales existentes al generar snapshots de publicación.

Antes de publicar un cambio relacionado con acceso, comprobar: alta única, recuperación cambiando el nombre, reintentos, reapertura de pestaña/navegador con almacenamiento persistente, cookie del casino vencida, entrada directa por dominio canónico y sin `www`, acceso desde la landing y widget realmente hidratado. Verificar aislamiento entre asesores/managers/casinos y rechazo de credenciales adulteradas. El escenario WhatsApp/iPhone necesita evidencia del dispositivo real o una limitación expresamente indicada.

Para cambios visuales, revisar celular, escritorio y orientación horizontal; estados de carga/error y zonas seguras. Para imágenes, registrar bytes antes/después y verificar transparencia y dimensiones. Conservar evidencia y despliegue anterior para rollback. Informar qué se probó realmente, sin presentar una simulación como validación del dispositivo del usuario.

## Evidencia manual comunicada por el usuario

### Validación y correcciones posteriores al despliegue del 20/10/2026

El programador ya publicó el lote anterior de API2 y Panel3. La prohibición de publicar API2 sigue vigente para las correcciones nuevas: confirmación financiera estricta de Atrio/Rey y recuperación de credenciales Lucid. Este lote no agrega migraciones ni modifica el motor de HG Cash. El registro de publicación anterior es histórico; no ejecutar nuevamente sus migraciones por leerlo.

Se verificó el recorrido real del constructor desde Template 7 hasta casino autenticado y chat hidratado con CBU para 1035/Rey, 1040/Ases del Norte, 1041/Ganamos NET MKT y 1042/Ganamos NET Full Carga. Se comprobó una cuenta persistida por identidad, manager/gerencia correctos y reingreso desde landing y dominio del gateway. Ganamos+ no tiene manager ni integración de altas en PBAdmin; no declarar esa prueba realizada.

Las muestras nuevas duran aproximadamente 9–11 segundos desde el clic de confirmación hasta el chat con datos para cargar, sin limitación artificial de red y con caché normal del navegador. No equivalen a un promedio ni a validación en el navegador interno de WhatsApp/iPhone. No afirmar que el recorrido ya es instantáneo ni confundir creación de cuenta con disponibilidad completa del chat.

La preparación de Template 7 emite el mismo pase cifrado sin cargar dependencias de DB o creación de cuentas. Mantener los controles de identidad, vencimiento, asesor y tracking. Las notificaciones y el SDK continúan sujetos al evento de recorrido utilizable, comprobado en los cuatro gateways con Chromium/WebKit.

LEAD se entrega independientemente de los avisos push/Telegram. Un fallo o timeout conserva el payload y su `action_event_id`; reintentar esa misma entrega bajo una reserva atómica, sin generar otra conversión ni cambiar su fecha. La validación real confirmó los cuatro LEAD en builder con origen `landing` y estado CAPI `enviado`; un timeout se recuperó conservando el mismo evento. PURCHASE de una carga manual confirmada no necesita una imagen de comprobante; conservar `is_valid_receipt: null` si no existe.

Referencia histórica del backend: el predeterminado es por asesor y casino para integraciones antiguas sin selección de landing. La UI que permitía elegirlo se retiró por la decisión posterior de simplificación; los gateways públicos recuperan la cuenta existente y no lo usan para crear otra. No reasigna cuentas existentes ni sobreescribe el manager configurado en una landing. Las cuentas mantienen su conexión persistida con manager y gerencia.

El retiro histórico de `prueba8339` fue corregido el 20/10/2026 después de verificar el historial completo del proveedor: no existía el retiro original de 100. Se hizo una única corrección por el endpoint de API2, operación 12, con clave `reconcile-atrio-operation-11-prueba8339-20261020` y transacción del proveedor 237150568. Historial y consulta independiente confirmaron saldo 0. La operación 11 conserva su respuesta histórica incorrecta y queda vinculada documentalmente con la correctiva; no repetir ninguno de esos retiros. El intento original de alta de Ganamos 1041 permanece incierto; las altas nuevas de prueba sí funcionaron sin cambiar esa identidad.

### Destinos por manager y optimización aprobados el 20/10

- En Atrio del constructor, agrupar los managers por asesor y mostrar casino, gerencia, modalidad MKT/Full Carga, estado, asignaciones y chats iniciados. Las métricas se calculan en backend por bot. Un chat cuenta al recibir al menos un mensaje del cliente; sus mensajes posteriores no incrementan chats iniciados.
- En el editor de Template 7, seleccionar explícitamente los managers habilitados del casino elegido: un bot seleccionado como destino único, reparto aleatorio con pesos o equitativo por asignaciones/chats iniciados de esta landing. MKT y Full Carga solo se mezclan si el usuario selecciona ambos. Ganamos+ continúa sin integración de managers en PBAdmin.
- En Redirección, cada modalidad tiene un botón «i» accesible por toque y teclado con su explicación. Agrupar los managers por asesor en secciones colapsables inicialmente cerradas, con la cantidad seleccionada visible en el encabezado. El texto introductorio es «Elegí cada manager que participará en la redirección de la landing.»; quitar el párrafo general sobre contadores, mensajes y reingresos. La ayuda no cambia el modo ni guarda destinos.
- Guardar reparto y asignación en DB. Resolver de forma atómica antes del alta mientras la persona escribe, sin bloquear la presentación inicial de la landing. Una identidad existente conserva asesor, cuenta y manager; cambiar el reparto no mueve jugadores ni crea otras cuentas. Constructor y motor clásico comparten la lógica de selección.
- El contador del directorio representa asignaciones persistidas al bot, incluidas las de otras landings. Es informativo: la selección equitativa usa exclusivamente asignaciones o chats iniciados de la landing actual. Reabrir la misma landing con la misma identidad no vuelve a incrementar esa asignación. Preparar la entrada no crea una cuenta del casino ni un mensaje del cliente.
- El casino debe recibir el chat con los datos iniciales ya disponibles: reutilizar el bootstrap validado en servidor y preparar la tarjeta de carga auténtica dentro de ese flujo. Conservar la comprobación de cuenta/manager, los estados de lectura y el seguimiento de conversiones. Full Carga obtiene su CBU de API2; MKT de las billeteras activas del asesor.
- La acción inicial de carga viaja dentro del token firmado de los cuatro gateways. No aceptar acciones adulteradas ni marcar el chat utilizable antes de la hidratación. SDK, instalación y notificaciones siguen pospuestos hasta que el recorrido esté utilizable.

### Rendimiento y recursos públicos verificados el 20/10

- La comprobación de persistencia de la cookie y la selección del destino comparten la misma promesa del navegador. No iniciar una cuenta si la identidad no se pudo verificar. El formulario sigue disponible mientras se prepara la entrada.
- El contexto del destino y sus límites se resuelven mediante una sola RPC interna. Conservar los límites existentes de 60 por IP y 6 por dispositivo por minuto, sus claves HMAC generadas en servidor y el comportamiento de constructor/clásico ante un límite agotado. La RPC sólo es ejecutable por `service_role`; no aceptar claves ni límites enviados por el navegador.
- Builder conserva PDX para sus rutas generales. Sólo las rutas de destino, emisión de preparación y resolución de cuenta de Template 7 están configuradas en GRU. La comparación mostró mejora en muestras calientes y variabilidad al arrancar; no presentar un cambio de región como una garantía de latencia.
- Medir separadamente contexto, identidad, resolución de cuenta por API2, vinculación, handoff y tiempo total mediante `Server-Timing`, sin identificadores ni credenciales. El tiempo de la llamada a API2 incluye su coordinación y no equivale exclusivamente al tiempo que tarda el proveedor en crear la cuenta.
- Mantener las verificaciones del usuario autenticado y la activación inicial de contraseña al reducir pasos de login. Ganamos+ conserva su obtención de CSRF; no copiarle un protocolo de otra plataforma.
- Los archivos públicos de construcción del casino usan un helper común: `landing-autologuin/src/lib/public-provider-assets.ts`, sincronizado con `node scripts/sync-public-provider-assets.mjs` y comprobado con `--check`. Solicitar esos archivos sin cookies ni credenciales del jugador y cachear únicamente respuestas públicas válidas. HTML, APIs, adjuntos privados y respuestas de sesión conservan su acceso autenticado.
- Los archivos con hash tienen una vida máxima de un día, respetando un plazo menor del proveedor. Ases del Norte usa archivos sin hash: conservar su parche de JavaScript y una caché máxima de cinco minutos. No convertirlos en recursos inmutables.
- El Worker público de Ganamos+ utiliza Cache API; los gateways de Vercel usan su caché CDN. Aumentar la versión del espacio de caché compartido cuando cambie una transformación o política para evitar conservar una reparación antigua. Verificar HIT, igualdad de contenido y ausencia de cookies en los cuatro dominios después de publicar.
- Conservar todas las tandas de medición, incluidos los casos lentos. Informar muestras individuales como tales; no afirmar que el recorrido es instantáneo, que se probó Ganamos+ con un manager inexistente o que Chromium de escritorio certifica WhatsApp/iPhone.

La última tanda, posterior a la publicación de estas optimizaciones, registró 8,879 s para Rey MKT, 7,981 s para Ases del Norte MKT, 9,135 s para Ganamos NET MKT y 7,773 s para Ganamos NET Full Carga desde confirmar el nombre hasta chat utilizable con CBU. Los reingresos de esa tanda conservaron la misma cuenta y demoraron entre 1,199 y 2,452 s. Son muestras individuales de Chromium, no promedios ni una garantía para WhatsApp/iPhone. Las tandas anteriores y sus casos lentos se conservan.

La evidencia actualizada se conserva en `docs/validation/template7-manager-routing-20261020.json`. `atrio-corrections-20261020.json` es la referencia previa a esta última optimización; `atrio-postdeploy-20261020.json` es una medición todavía anterior. No presentar ninguno de ellos como resultado del despliegue final.

La comprobación de seguimiento está en `docs/validation/second-wave-identity-wallet-tracking-20261020.json`: CONTACT y LEAD recibidos por Meta, una conversión por identidad y reintento sin duplicación; sin PURCHASE cuando no existe carga. La tarjeta inicial de CBU no genera un mensaje del cliente ni un LEAD artificial. Los reingresos finales incluyen un error JavaScript del iframe deportivo externo de Ganamos, documentado por separado del funcionamiento del chat; no declararlo corregido por este lote.

El 17/10/2026 el usuario informó que abrió Template 7 directamente desde Safari y creó únicamente `probando3540`. Cerró la pestaña, volvió a abrir Template 7 y fue redirigido al gateway con la misma cuenta. Después ingresó directamente al gateway y también conservó esa cuenta. Esto valida esos dos reingresos en Safari según su prueba manual, sin demostrar conservación de identidad al cerrar y reabrir la ventana interna de WhatsApp. La diferencia entre ambos recorridos apunta al almacenamiento del navegador interno; no confirma por sí sola su mecanismo de borrado o aislamiento.


### Simplificación de bots, canales y recuperación aprobada el 20/10

Esta decisión reemplaza las referencias anteriores a predeterminados públicos, mensajes individuales y selección de canal de las plantillas.

- En la UI de Atrio usar Bot/Bots; conservar los nombres técnicos de API y DB. Configuración muestra los bots vinculados al asesor con casino, gerencia, modalidad y badge de estado. Retirar el botón y la explicación del predeterminado para accesos directos; no reasignar cuentas existentes.
- En el constructor, agrupar los bots por asesor. Mostrar contador y chats iniciados; no mostrar la suma de mensajes individuales. El reparto equitativo compara asignaciones o chats iniciados dentro de la landing, con desempate por asignaciones y selección atómica. Los totales del directorio son informativos y no mezclan la distribución de distintas landings.
- Redirección de Template 7 sigue la presentación de WhatsApp: selección por asesor y bot, aleatoria con pesos o equitativa por contador/chats iniciados. Una sola selección equivale a destino único sin otro modo Fijo. Conservar las ayudas accesibles y la selección explícita de MKT/Full Carga. Guardar destinos desde el guardado general del editor.
- Templates 1–6 usan WhatsApp y Template 7 usa Atrio. Retirar Destino del CTA y aplicar la regla también al guardar, cambiar plantilla y publicar en constructor y motor clásico. Conservar los accesos de soporte secundarios ya aprobados.
- Los cuatro gateways intentan recuperar la sesión automáticamente. Sin recuperación muestran ingreso con usuario y contraseña: validar contra el casino y recuperar exclusivamente la cuenta de Atrio ya vinculada, su asesor, bot y conversación. No crear cuentas, no adivinar asesor ni reasignar por nombre. Rechazar cuentas no vinculadas o ambiguas y limitar intentos. Mantener cookies HttpOnly y respaldo cifrado; no publicar contraseñas ni identificadores privados en URLs o storage.
- Ganamos+ conserva su protocolo y Worker público; sin integración PBAdmin no se declara probada un alta inexistente. API2 continúa solo local y no se modifica HG Cash.


### Evidencia de la simplificación y recuperación manual

El lote quedó publicado en Atrio, constructor, motor clásico y los cuatro gateways, incluido el Worker público de Ganamos+. La evidencia está en `docs/validation/bots-channels-and-manual-login-20261020.json`.

Se probaron cuatro ingresos manuales reales desde navegadores vacíos, con las cuentas de prueba existentes de los bots 1035, 1040, 1041 y 1042. El casino validó sus credenciales y el chat usó el mismo jugador y cuenta firmados, conservó la conversación y no creó LEAD/PURCHASE. No se crearon cuentas del casino ni se movieron fichas. También se verificaron ocho reingresos desde landing/dominio directo con los mismos usuarios y CBU visible. Son pruebas de Chromium; no certifican WhatsApp/iPhone físico.

Las interfaces de configuración y constructor se verificaron en Chromium/WebKit, móvil y escritorio. El guardado del editor se validó con escrituras interceptadas: dos bots, criterio de chats iniciados, pesos conservados y guardado con Redirección cerrada. No se modificaron los destinos de las landings productivas durante esa prueba. La sección conserva montado su borrador al colapsar y carga su configuración aun estando cerrada. Guardar Template 7 no reescribe las gerencias de WhatsApp.

La concurrencia, aislamiento entre tenants, contadores independientes por landing, un chat con múltiples mensajes, recuperación ambigua y permisos de servicio se probaron en Postgres aislado. La migración aplicada es `internal-chat/supabase/migrations/20261020163516_landing_bot_chat_fairness.sql`; el lookup no puede ejecutarse por anon ni authenticated. No se agregaron hallazgos respecto de los avisos de seguridad preexistentes.

El ingreso manual común vive en `landing-autologuin/src/lib/gateway-login.ts` y `gateway-login-page.ts`, con pruebas compartidas. Sincronizar los cuatro mediante `node scripts/sync-gateway-login.mjs` y comprobar `--check` antes de publicar; conservar los adaptadores de login propios del casino. No agregar estas dependencias al alta de Template 7.

Ganamos+ tuvo validación del formulario, recursos y contrato compartido, pero no ingreso con cuenta real de PBAdmin porque esa integración no existe. API2 permanece local y Panel3/HG Cash no se modificaron.

### Reinicios de métricas y presentación de redirección (20/10/2026)

- En Atrio del constructor, reunir título, buscador, filtro de bots activos y botones globales en una sola fila. Si no entra en el ancho disponible, permitir desplazamiento horizontal dentro de esa cabecera, sin mostrar la barra ni ensanchar la página (21/10/2026).
- En Atrio del constructor, ofrecer «Reiniciar contadores» y «Reiniciar mensajes» para el workspace, además de los mismos controles por asesor. El alcance incluye todos sus bots aunque la búsqueda o el filtro de activos oculten filas; describirlo en la confirmación. No reiniciar métricas reales al validar la interfaz.
- «Reiniciar mensajes» reinicia la métrica de chats iniciados, no cuenta cada mensaje individual. Cada conversación participa una vez, desde su primer mensaje del cliente. Los mensajes posteriores de un chat previo al reinicio no lo convierten en un chat nuevo. Conservar y mostrar los chats históricos.
- Guardar ventanas independientes para asignaciones y chats, sin borrar asignaciones, jugadores, cuentas, conversaciones, mensajes ni atribución. Los reingresos mantienen su bot. El reparto equitativo respeta estas ventanas y conserva su comparación por landing. Proteger los reinicios con la sesión del constructor, ownership de sus asesores y puente de servicio; ningún navegador puede aportar otro asesor por ID.
- Los selectores Aleatoria/Equitativa y Por contador/Chats iniciados de Template 7 utilizan el control segmentado oscuro, selección clara y tamaño compacto de los templates 1–6. Conservar las ayudas «i», pesos y borrador del editor.
- La etiqueta CARGA expresa una solicitud de carga, no una acreditación. El envío inicial automático de CBU no agrega esa intención. Los chats de medición antiguos pueden conservar etiquetas de la acción de carga ejecutada por el flujo anterior; no eliminar solicitudes reales ni modificar su historial al explicar ese estado.

Validación y publicación: [reinicios de bots y selectores del 20/10](validation/atrio-bot-metric-resets-20261020.json). La migración `20261020172854_builder_bot_metric_resets.sql` está aplicada y su versión coincide entre local y remoto. Los reinicios funcionales se probaron en Postgres aislado; en las cuatro pruebas de interfaz productiva se interceptaron las escrituras para conservar los contadores reales.

### Jerarquía visual del directorio Atrio en el constructor (22/10/2026)

- Separar las tarjetas de asesores del contenedor general para evitar recuadros anidados. Destacar el nombre y avatar de inicial, con la dirección pública y workspace como información secundaria; el UUID completo queda disponible en «Ver UUID».
- Mantener la cabecera de búsqueda, filtro de activos y acciones globales en una sola fila con scroll interno sin barra cuando no entra. Distinguir Actualizar de los reinicios, que mantienen su alcance global y su confirmación.
- Cada asesor conserva sus bots colapsables, totales de asignaciones y chats, columnas por bot y chats históricos. «Asignaciones» expresa el mismo contador de nuevas cuentas, sin cambiar su cálculo. Usar encabezados de tabla sobrios, nombres de casino destacados, modalidad con color, estado con texto y punto, y cifras alineadas para comparar.
- Colocar los reinicios del asesor al pie de su tarjeta. Editar y eliminar mantienen sus funciones y confirmaciones; no ejecutar reinicios ni eliminar asesores durante la validación. Conservar búsqueda por asesor/bot/casino/gerencia, filtro, moneda, permisos y sincronización existentes. El cambio vive solo en el directorio del constructor, compartido por las vistas de cliente y admin; no modifica el runtime de Atrio, gateways ni API2.

Validación y publicación: [directorio Atrio con jerarquía visual](validation/builder-atrio-directory-ui-20261022.json). Se renderizaron los componentes y estilos reales con datos simulados en Chromium y WebKit, anchos 320/390/768/1366; se comprobaron búsqueda, filtro, UUID, colapsado con teclado, formularios y confirmaciones de reinicio global/individual sin escrituras.

### Tipografía compacta, comprobantes e información del inbox (22/10/2026)

- En el directorio Atrio del constructor, reducir nombres, iniciales y totales a 14 px como máximo, también en móvil. Los números de la tabla usan 13 px. Ningún nombre ni métrica supera el título de la pantalla; conservar la organización, filtros y acciones aprobados.
- El check y el texto «Comprobante cargado» utilizan el mismo verde sutil en el inbox. En los widgets, adaptar el verde al color de texto de cada burbuja para mantener su lectura en los tres temas. Conservar las condiciones de confirmación existentes: el estilo no marca una carga como confirmada ni cambia el estado financiero.
- «Info de usuario» e «Info de contacto» son secciones independientes, colapsables y cerradas por defecto tanto en escritorio como en móvil. Cambiar de conversación vuelve a cerrarlas. El saldo y las operaciones permanecen visibles fuera de esas secciones, sin consultar claves al desplegarlas ni modificar el guardado de contacto.
- Los botones de promoción, perfil, instalación y activación de notificaciones comparten Manrope, tamaño de 12,5 px, peso 600 e interlineado 1,4, con altura de 40 px en ambos layouts. Una regla común evita heredar tamaños diferentes de las tarjetas; no cambiar textos, destinatarios ni flujos de invitación.

Validación y publicación: [ajustes de tipografía e inbox](validation/atrio-builder-ui-refinements-20261022.json). Se verificaron los componentes y JSX reales con datos simulados en Chromium y WebKit, móvil y escritorio: tamaños bajo el título, apertura/cierre con teclado, edición sin guardar, cierre al cambiar de chat, operaciones visibles, tipografía idéntica de invitaciones y comprobantes en los tres temas. No se enviaron invitaciones, mensajes ni operaciones financieras reales. La implementación de Atrio es compartida por los cuatro gateways.

### Operaciones manuales y navegación entre chats (20/10/2026)

- Las lecturas de bot, saldo y solicitudes pendientes del panel usan GET autenticado, sin caché y con ownership de la conversación. No ponerlas en la cola serial de Server Actions: una consulta o mutación lenta de un jugador no debe impedir preparar los botones del siguiente. Al salir del chat, cancelar sus lecturas, conservando siempre las operaciones financieras iniciadas y sus claves persistidas. Mostrar preparación o reintento si falla la consulta del bot, en lugar de ocultar indefinidamente los controles.
- En el formulario manual de retiro, indicar que se descuentan fichas y que la transferencia bancaria se realiza aparte; no pedir revisar un comprobante inexistente. En carga por botón, pedir revisar el monto y aclarar que se acredita en la cuenta del jugador.
- API2 permanece local. Sus optimizaciones son explícitas para el adaptador de Atrio: Ganamos utiliza sus métodos API ya existentes, Ases consulta saldo por HTTP y sus mutaciones omiten lecturas informativas y esperas de un modal transitorio, conservando la confirmación real. El saldo validado por el servidor antes del retiro se transmite al adaptador del proveedor para evitar una segunda consulta idéntica. Los demás callers mantienen su comportamiento anterior; no modificar HG Cash. Un resultado incierto no habilita un nuevo POST automático.
- La consulta de saldo actual de Ganamos dio 504 a los 30,65 s. La operación 13 de carga por 1.000 sigue en processing: no repetirla ni marcarla como exitosa o fallida sin evidencia del proveedor. El saldo consultado por API fue 0; ese dato aislado no sustituye la conciliación del historial. La carga y retiro de Ases registrados por el usuario duraron aproximadamente 25 y 29 s; Rey, 1 y 2 s. Las nuevas pruebas reales de optimización solo consultan saldos y no acreditan tiempos de una carga o retiro optimizado.

Evidencia: [operaciones manuales y navegación entre chats](validation/atrio-manual-operations-20261020.json). Chromium y WebKit, móvil y escritorio, abrieron los botones del segundo chat con la consulta del anterior retenida. La validación conserva su carácter simulado para esa demora; las lecturas del proveedor y los registros de operaciones se verificaron por separado, sin iniciar nuevas cargas ni retiros.

### Widget y saldo de Full Carga (20/10/2026)

- La X para cerrar el widget debe tener contraste y tamaño visibles en los tres temas. Los textos y enlaces largos deben permanecer dentro de la burbuja sin perder copia ni saltos de línea.
- El asesor puede consultar saldo de las cuentas Full Carga vinculadas a sus conversaciones. Es una lectura autenticada; las cargas y retiros manuales siguen limitados a MKT y no se habilitan para Full Carga.
- No ocultar respuestas genéricas de API2 según palabras del texto. La clasificación semántica completa y la política de entrega siguen pendientes de definir; conservar mensajes y avisos financieros actuales.

Evidencia y conciliación pendiente de la operación 13: [widget y Full Carga](validation/atrio-widget-full-carga-20261020.md). API2 permanece local.

### Formato de mensajes de WhatsApp (28/10/2026)

- Cliente y asesor interpretan `*negrita*`, `_cursiva_`, `~tachado~`, monoespaciado con tres acentos graves, código con uno, viñetas (`- ` o `* `), listas numeradas y citas (`> `). Usar la sintaxis documentada por WhatsApp, sin convertir HTML del mensaje en HTML ejecutable.
- La presentación única de Atrio aplica a mensajes actuales y anteriores, automáticos y manuales, chat independiente y los cuatro gateways. Mantener el texto almacenado, las cuentas, sus claves, enlaces HTTP/HTTPS/wa.me, copia, paletas, contención y horarios. No interpretar marcadores interiores de URLs, emails, nombres con guiones bajos o fragmentos de código.
- Verificación: [formato de WhatsApp](validation/chat-formatting-20261028.md). No requiere migraciones ni cambios de API2 o de los gateways; estos cargan el chat compartido de Atrio.

### Enlaces del chat y color del navegador (21/10/2026)

- Reconocer enlaces HTTP/HTTPS, dominios sin protocolo y `wa.me` en los mensajes del cliente y del asesor. Los enlaces se distinguen con subrayado, heredan el color de texto del tema y abren su destino en otra pestaña o aplicación, conservando el chat. Mantener el texto completo, saltos de línea, copia y contención de direcciones largas. No interpretar HTML ni convertir protocolos ejecutables en enlaces.
- La representación se comparte entre inbox, chat independiente y widget, incluidos los tres temas y los cuatro gateways. También aplicar enlaces a los textos de promociones e invitaciones del chat.
- En los cuatro gateways, unificar `theme-color`, el manifest y el fondo real con el color de fondo de cada casino; reemplazar metadatos contradictorios del proveedor y declarar esquema oscuro. La implementación compartida vive en `landing-autologuin/src/lib/gateway-browser-appearance.ts`; sincronizar con `node scripts/sync-gateway-browser-appearance.mjs` y verificar con `--check`. Ganamos+ incluye su Worker público.
- La interfaz nativa del navegador puede ignorar o adaptar el color indicado. Las pruebas de Chromium/WebKit de escritorio no certifican el color de la barra de Chrome en un iPhone físico.

### Separación de las burbujas del chat (21/10/2026)

- Reducir a 6 px la separación vertical entre mensajes en el chat del cliente, el widget y el inbox del asesor, tanto en móvil como en escritorio. Conservar los separadores de fecha, el contenido, los horarios y las tildes. La implementación única de Atrio aplica a los tres temas y a los cuatro gateways.

Validación y publicación: [separación de burbujas](validation/atrio-chat-spacing-20261021.json). Se verificó la geometría en Chromium y WebKit con mensajes simulados, y la configuración compartida y los accesos públicos de los cuatro gateways. No se enviaron mensajes ni operaciones financieras reales.

### Adjuntos y tarjeta de retiro en el chat (21/10/2026)

- Los nombres e íconos de los adjuntos respetan el color del texto de su burbuja en los tres temas, tanto para el cliente como para el asesor. Conservar los enlaces al archivo, horarios y confirmaciones.
- Mostrar la solicitud de retiro como una tarjeta dentro de la conversación del asesor, con monto y CBU/CVU/Alias para copiar, en MKT y Full Carga y en móvil y escritorio. Darle un ancho estable que se adapte a la burbuja. El usuario confirmó que Full Carga no debe abrir un aviso adicional; conserva su retiro automático y no recibe controles manuales nuevos.

Validación y publicación: [adjuntos y tarjeta de retiro](validation/atrio-attachments-withdrawals-20261021.json). Se probaron los renderizadores reales de mensajes con datos simulados en Chromium y WebKit, los tres temas y anchos móvil/escritorio; copiar conserva monto y cuenta. La implementación compartida está publicada para los cuatro gateways. No se iniciaron retiros ni envíos financieros.

### Saldo consultado, porcentaje de carga e instalación inicial (21/10/2026)

- Conservar en DB la última consulta exitosa de saldo de cada cuenta, con su asesor, bot, gerencia y fecha. Al volver al chat, mostrar ese valor y «Última consulta» con fecha y hora local en formato de 24 horas. Un saldo cero también se conserva. Una actualización fallida mantiene el último valor y su fecha. El valor es informativo e histórico: cargas y retiros siempre realizan sus comprobaciones frescas existentes. Las consultas viejas que responden tarde no reemplazan una consulta posterior; el navegador no puede escribir snapshots ni sustituir su ownership.
- En Datos, el porcentaje de carga es la proporción de clientes únicos que escribieron y tuvieron al menos una carga confirmada en el mismo período, sobre los clientes únicos que escribieron en ese período. Aplicar primero el filtro de casino, deduplicar mensajes y cargas del mismo cliente y usar la misma fórmula en totales, asesores, administradores y período de comparación. LEAD no determina esta métrica.
- La instalación inicial del gateway usa el mismo texto completo y título de la invitación de Atrio, incluidos los pasos aprobados por plataforma. Conservar un texto personalizado si lo envía la invitación. La copia inicial se comparte desde `installationInstructions` en el SDK canónico, sincronizado para los cuatro gateways. Verificar igualdad con `node scripts/check-gateway-installation-copy.mjs`; conservar el arranque diferido, los permisos nativos y el gesto de instalación.
- El usuario confirmó que kobe5483 solo agregó el acceso a Inicio en iOS. No existe todavía una señal `standalone_open` ni `appinstalled` y su estado permanece `unknown`; no crear una instalación histórica artificial. Se confirmará cuando abra la app desde el ícono y llegue la señal correspondiente.

Validación y publicación: [saldo, instalación y Datos](validation/atrio-balance-install-data-20261021.json). La migración `20261021200503_advisor_balance_snapshots.sql` está aplicada y permite al asesor leer su historial, pero solo el servidor puede guardarlo. La prueba aislada en Postgres 17 verificó permisos, saldo cero, respuestas tardías y vinculación de cuenta/bot; no ejecutó operaciones financieras. Se verificó la restauración del saldo con los componentes reales en Chromium y WebKit, móvil y escritorio, y la igualdad de las instrucciones por plataforma en los cuatro gateways. API2 no se modificó en este lote.

### Clasificación compatible y mediciones locales (20/10/2026)

- Las respuestas nuevas de API2 pueden incorporar un descriptor opcional y versionado: categoría, evento de origen y estado. Atrio lo valida y guarda como `metadata.api2_reply`, sin convertirlo en prueba financiera ni generar conversiones. La clasificación usa señales explícitas del origen, nunca palabras del mensaje.
- Categorías iniciales: procesamiento de archivo, estado de carga, estado de retiro, cuenta, soporte, conversación, promoción y sin clasificar. Conservar todos los mensajes y los callers antiguos; esta etapa no habilita filtros de entrega. Las respuestas adicionales sin señal inequívoca no heredan un éxito financiero.
- El outbox conserva el descriptor en su JSON y los reintentos conservan la misma clave de entrega. Un despliegue gradual puede recibir mensajes sin descriptor y no debe rechazarlos ni duplicarlos. No reescribir el historial ni modificar HG Cash u otros canales.
- Para medir localmente se puede ejecutar el adaptador real contra las cuentas de prueba autorizadas, cargar una ficha, verificarla, retirarla con consulta previa y confirmar el saldo inicial. Persistir los intentos antes de ejecutarlos y detenerse ante un resultado incierto. La operación 13 pendiente queda excluida. Estos tiempos no incluyen el circuito HTTP completo desde Atrio.

Evidencia: [clasificación y ciclos locales](validation/atrio-classification-and-local-cycles-20261020.json). API2 y Panel3 permanecen locales; el receptor compatible de Atrio se publica por su circuito habitual.

### Transición continua, preferencias de Full Carga y HTTP de Ases (20/10/2026)

- Ambos motores muestran una transición de marca al confirmar el nombre, incluida la espera de identidad/destino. El CTA conserva su texto. Una consulta de destino todavía pendiente o ya válida se reutiliza al enviar; sólo se reemplaza un resultado fallido. Reutilizar también el calentamiento del mismo gateway y detener la recuperación en segundo plano cuando la persona ya confirmó.
- Conservar los protocolos de identidad de cada motor. El clásico entrega su pase ya creado a `/prepare`; el constructor conserva el pase cifrado `p1`. La página común admite ambos y no vuelve a crear la cuenta del clásico. No añadir otro viaje de creación ni cambiar el bot, la cuenta o la atribución para igualar la presentación.
- Tras autenticar el casino, mantener una capa de marca mientras carga Atrio, con el casino detrás. Quitarla únicamente con el aviso del iframe autorizado de conversación utilizable y preparación de CBU terminada, o sin billetera configurada. La carga del iframe o una señal de otro origen no bastan. No añadir una demora mínima. Un fallo de CBU o una espera prolongada ofrece reintentar el mismo chat o continuar; no crea otra cuenta ni repite operaciones financieras. SDK y notificaciones siguen sujetos a su señal de disponibilidad existente.
- En Configuración → Bots de PBAdmin, cada bot Full Carga tiene un engranaje que abre sus switches en un modal de Atrio. Las ocho categorías comienzan activadas, incluidas las respuestas sin clasificación. El cambio sólo afecta futuras respuestas automáticas de API2 para ese bot; no modifica chips, operaciones, mensajes manuales, MKT ni mensajes históricos. Omitir un mensaje se registra atómicamente con su clave de entrega y no lo reactiva un reintento o un cambio posterior de preferencias. No enviar push de mensajes omitidos.
- La X del widget utiliza el tamaño de botón del perfil vecino; el UUID usa una fila compacta. Los cuatro ingresos manuales quitan el subtítulo, usan ojo para mostrar/ocultar y centran el texto inferior en una o dos líneas.
- Ases de Atrio puede cargar/retirar por el mismo formulario autenticado mediante HTTP, conservando campos exitosos del proveedor, sesión aislada, saldo fresco, importe, jugador y bot. El POST debe devolver su confirmación nativa coincidente y el saldo posterior debe verificar el movimiento con aritmética decimal exacta. HTTP 200 por sí solo no confirma. No seguir redirecciones ni reintentar un POST financiero; sólo antes de enviarlo puede emplearse el navegador anterior. Mantener la reserva persistida y el mismo intento ante incertidumbre. No modificar HG Cash ni otros canales.
- El login HTTP de Ases conserva cookies y comprueba el formulario autenticado de la cuenta; evita descargar home/avisos que no intervienen en la operación. Registrar tiempos de login, formulario, envío y comprobación, con el ID persistido de operación cuando está disponible. La verificación financiera tiene prioridad sobre el tiempo.
- No incorporar Redis por ahora: primero medir los procesos existentes. API2 y Panel3 siguen locales. La última muestra real del adaptador local dio carga 2,379 s y retiro 2,684 s incluida la consulta previa; terminó con las 500 fichas iniciales. No equivale al circuito completo de Atrio ni a un promedio o tiempo certificado de producción.

Revisión de los cinco puntos del programador y validación: [transición, preferencias y Ases HTTP](validation/template7-transition-full-carga-and-ases-http-20261020.md).

### Espera configurable antes del ingreso automático (21/10/2026)

- En Integraciones del Super Admin, agregar una tarjeta «Ingreso desde Template 7» con switch global y segundos enteros entre 1 y 60. Comienza desactivada y propone 4 segundos al activarla. Admins y asesores no pueden cambiarla.
- La espera es un tiempo mínimo de exposición de la tarjeta de usuario, contado desde que aparece. El autologin sigue en paralelo: esperar el mayor de los dos tiempos, sin sumar una pausa completa después de autenticar. Continuar permite adelantar la navegación una vez confirmada la cookie de sesión.
- Aplicar el mismo comportamiento a constructor y clásico, y los cuatro gateways. El clásico puede mostrar el usuario obtenido del handoff autenticado; no vuelve a crear la cuenta ni transmite usuario/contraseña por URL. Conservar el protocolo de cada proveedor y el Worker de Ganamos+.
- La configuración viaja en el JSON existente de preactivación. Su lectura privada comienza en paralelo con el login, tiene timeout acotado y ante un fallo conserva el acceso inmediato. No agregar un fetch del navegador ni bloquear el formulario inicial. La recuperación directa de sesiones y el login manual no incorporan esta espera.
- Esta decisión reemplaza la ausencia de pausa mínima únicamente en la tarjeta de usuario; la capa posterior del casino/chat conserva sus etapas reales, sin otra demora artificial. No cambiar API2, Panel3, atribución, bots ni operaciones financieras.

Evidencia y detalles: [espera de ingreso configurable](validation/template7-entry-wait-20261021.md).

### Template 8: selección de página antes del flujo de Atrio (22/10/2026)

- El usuario autorizó su implementación E2E con pruebas. Es un permiso independiente por cliente, administrado por superadmin como el del 7.
- Al publicarlo, Template 8 comienza deshabilitado para todos los clientes. También queda deshabilitado para clientes nuevos; el superadmin debe habilitarlo explícitamente por cuenta.
- Reutilizar el editor de tarjetas del 6: entre una y seis tarjetas, dos columnas y última tarjeta impar centrada. Cada tarjeta elige una página y conserva sus imágenes, texto y CTA.
- Es exclusivo de Atrio. Después de elegir una página se reutiliza el circuito del 7, con el mismo comportamiento en clásico y constructor. No crear otra landing para el paso intermedio ni duplicar el flujo hacia gateway/chat/CBU.
- Mantener la grilla hasta una selección explícita, incluso si se reconoce una cuenta durante la preparación. Después de seleccionar se recupera la cuenta de esa página y su vinculación existente; se ofrece ingreso manual cuando haga falta.
- Preparar por landing, página y visitante. Cada página utiliza sus bots y criterio de reparto; no se elige un asesor global para todas. Deduplicar recursos comunes y las tarjetas que apuntan a una misma página.
- En el editor, Template 8 usa una sola sección «Redirección», con la misma lista de asesores/bots y los controles de reparto del 7. No dividir la interfaz en bloques por página. La selección y el criterio son comunes; internamente cada tarjeta usa únicamente los bots seleccionados de su casino. Mantener las selecciones y los pesos guardados al reabrir.
- Una landing recién creada existe inicialmente como Template 1/WhatsApp. Al cambiarla a 7 u 8, permitir consultar los bots del cliente/workspace antes del primer guardado. Consultar no escribe destinos, asignaciones ni permisos; configurar mantiene la validación de la plantilla guardada y el ownership.
- El prewarm no crea cuentas, chats ni conversiones y no incrementa asignaciones. Sólo reserva IDs con expiración. Confirmar una única asignación al seleccionar, y verificarla en el inicio sin volver a repartir.
- Ganamos+ continúa pendiente de integración; no usar las conexiones ni la plataforma de Ganamos NET como reemplazo.
- Analíticas por tarjeta como en el 6, con página y texto preservados en el evento. Conservar el tracking y la deduplicación del flujo existente de Meta; la preparación no es una conversión.
- API2, Panel3 y las implementaciones de los gateways no cambian por Template 8. Las comprobaciones financieras siguen intactas.

Implementación, migraciones y prueba repetible: [template8-e2e.txt](template8-e2e.txt).

### Feedback de ingreso y movimiento del widget (23/10/2026)

- Al tocar Continuar después de crear la cuenta, mostrar inmediatamente un spinner y el estado en el propio botón, deshabilitado durante el ingreso. La navegación automática muestra el mismo feedback. Mantener la tarjeta, la espera configurable y su adelanto, la confirmación de cookie y el login único; no agregar demoras ni llamadas ni crear otra cuenta. El renderer común sirve clásico y constructor en los cuatro gateways.
- El chat se expande desde la posición real del botón flotante y se contrae hacia él al cerrar. Mantener el iframe montado y reutilizarlo; los cierres y aperturas rápidos no deben ejecutar un timer viejo contra un chat abierto. Quitar interacción y foco del panel desde el cierre y reducir su superficie a cero al terminar la contracción, conservando el acceso a los controles del casino. Respetar reducción de movimiento.
- Conservar una base oscura opaca en el borde inferior desde el HTML inicial, independiente del tema claro del widget y de los modales del proveedor. Reservar ese espacio en el chat móvil y mantener las zonas seguras. La capa no captura toques ni foco y no requiere SDK, cookies ni JavaScript. No cambiar el tema interior del chat.
- La animación común tiene fuente canónica en Rey y se sincroniza mediante `scripts/sync-gateway-chat-motion.mjs`; comprobar `--check` junto con las sincronizaciones de transición, apariencia y SDK. Conservar las identidades y los adaptadores de cada proveedor.
- Verificar CTA pendiente y recuperación de interacción con fixtures reales en navegador. El color de la barra nativa de Safari no se certifica con Playwright/WebKit: requiere la prueba física del iPhone del usuario. WebKit documenta que los paneles fijos pueden cambiar el tinte de su interfaz: https://bugs.webkit.org/show_bug.cgi?id=302272 y https://bugs.webkit.org/show_bug.cgi?id=301756.

Validación y publicación: [feedback y movimiento del gateway](validation/gateway-entry-ux-20261023.md). No modificar API2, Panel3, Atrio ni las verificaciones financieras por este ajuste de presentación.

### Paleta de la página y credenciales del cliente (23/10/2026)

- El borde y el fondo del navegador siguen el color propio de la página. Esta corrección reemplaza cualquier tono neutro fijo introducido en la mejora anterior. Usar una variable de paleta independiente del tema del widget, y conservarla desde el HTML inicial y al abrir/cerrar. El CSS común no debe sobrescribirla. Rey utiliza el gris de su página, Ases su azul y Ganamos sus tonos de marca. La barra nativa de Safari requiere validación en el iPhone real.
- En Mi perfil, el cliente puede consultar el usuario y la clave de la cuenta con la que ingresó al casino, con la clave oculta inicialmente, ojo y copiar. Obtenerlos solo a pedido mediante la sesión HttpOnly del gateway y el iframe autorizado. No incorporarlos al bootstrap público, URLs, almacenamiento del navegador ni analytics.
- En Configuración → Bots de PBAdmin, cada bot MKT/manual permite elegir Usuario o Soporte. Usuario comienza seleccionado, también para los bots existentes. Full Carga conserva sus chips y sus preferencias de respuestas de API2. No cambiar Cargar ni Retirar.
- El chip Usuario devuelve un mensaje del asesor con «👤 Te paso tu usuario y clave», «🆔 Usuario: …» y «🔑 Clave: …», usando la vinculación existente. El servidor valida una prueba cifrada, con vencimiento y ligada al jugador, cuenta, asesor, casino, conversación e intento. El navegador no elige la cuenta ni puede aportar una clave sin validar. Un reintento del mismo pedido devuelve el mensaje ya guardado. No crear usuarios, mensajes ficticios del cliente, LEAD, PURCHASE ni operaciones financieras.
- Conservar los protocolos de sesión de los cuatro gateways; Ganamos+ admite la consulta del perfil de una cuenta existente, sin inventar una integración MKT/PBAdmin. La configuración llega en el bootstrap existente, sin un viaje adicional al entrar.

Migración de Atrio: `20261023220427_manual_client_credentials.sql`. Pruebas y publicación: [paleta, perfil y chip Usuario](validation/client-credentials-palette-20261023.md).

### Movimiento del chat más pausado (23/10/2026)

- Ampliar de 280 a 520 ms la expansión desde el botón y la contracción hacia él en los cuatro gateways, conservando el recorrido y la curva existentes. Acompañar la duración con el desvanecimiento del botón y el fondo; completar el cierre antes de mostrar avisos aplazados.
- Mantener el iframe reutilizado, los controles del casino disponibles durante el cierre, la inversión rápida del movimiento y la preferencia de movimiento reducido. La paleta de cada página se conserva.

Validación y publicación: [animación del chat a 520 ms](validation/chat-motion-520-20261023.md).

### Transiciones sin cuenta regresiva (23/10/2026)

- Conservar la espera configurable de ingreso automático, incluido Continuar para adelantarla, pero retirar los segundos visibles. Corrección explícita del 26/10: no mostrar ningún texto referido a la redirección automática, tampoco un aviso fijo. El feedback del botón durante el ingreso real se conserva.
- En las transiciones y el CTA usar «plataforma» en lugar de «casino», tanto en clásico como en constructor y en los cuatro gateways. Conservar las rutas técnicas y nombres propios.
- Mantener el logo grande y su resplandor, paletas por marca y una jerarquía común de título, descripción y acción. Las descripciones y errores conservan al menos 12 px y pueden ocupar varias líneas centradas; no reducirlos a una tipografía diminuta para forzar una línea. Los títulos y nombres de usuario conservan el ajuste de ancho existente.

Pruebas y publicación: [transiciones de acceso](validation/entry-platform-20261023.md).

Corrección del aviso de redirección: [espera sin aviso](validation/entry-silent-20261026.md).

### CAPI por workspace y configuración del píxel (26/10/2026)

- En Integraciones → Meta CAPI, el interruptor «Enviar eventos por CAPI» aplica al workspace seleccionado (ARS o PYG), por cliente, por encima de los píxeles. Guardar una moneda no cambia la otra; la configuración existente conserva CAPI activo por defecto.
- Desactivar PYG de goldencajeros y conservar ARS. Los demás clientes conservan su estado. La pausa afecta Contact, Lead, CompleteRegistration y Purchase por servidor, incluidos reintentos y orígenes Atrio, Chatrace y WhatsApp. No modifica el píxel del navegador ni el registro interno de conversiones, valores, monedas o atribución.
- Registrar la omisión como `skipped_workspace_capi_disabled`, sin presentarla como un fallo de Meta. Al reactivar, procesar eventos nuevos; no reenviar los que fueron omitidos durante la pausa. Los eventos ya enviados o en vuelo no se cancelan retroactivamente.
- El modal del píxel usa cuatro pestañas: General, Eventos, Purchase y Ubicación. Una opción por fila, con interruptores alineados a la derecha. Dentro de cada pestaña se permiten tarjetas para agrupar opciones relacionadas, evitando sucesivas capas de tarjetas; Purchase separa clasificación, plazo de recargas y monto mínimo. Conservar las validaciones, credenciales protegidas, botones de ayuda y guardado/cancelación. El borrador se conserva al cambiar de pestaña; abrir el modal comienza siempre en General. Guardar y Cancelar quedan visibles y el motivo de una selección de Purchase inválida se muestra desde cualquier pestaña.

Pruebas y publicación: [CAPI por workspace](validation/workspace-capi-20261026.md).

### Paleta, cuenta creada y perfil del cliente (27/10/2026)

- Mientras se muestra la transición, el fondo raíz y el tema del navegador siguen la página seleccionada, tanto en clásico como en constructor. La creación usa fondo opaco sin blur; al cancelar o fallar y volver al formulario se recupera el tema anterior. Rey usa `#141414`, Ases `#071b2c`, NET `#11001f` y Ganamos+ `#121212`. Las barras nativas, especialmente Chrome/iOS en incógnito, pueden conservar su propio tinte: no afirmar que una prueba de WebKit de escritorio certifica el iPhone.
- La tarjeta de cuenta creada muestra Usuario y Clave, visibles y con copia independiente. La clave se consulta exclusivamente desde la sesión HttpOnly ya autenticada, sin IDs elegidos por el cliente, sin guardarla en storage, URLs o tracking. La consulta no demora el ingreso ni altera la espera configurada o Continuar; si no responde, queda disponible desde Mi perfil. No mostrar un aviso de redirección automática.
- Mi perfil conserva la paleta elegida por el asesor en sus tres temas y cambia «Tu cuenta del casino» por «Tu cuenta». Allí la clave sigue oculta inicialmente, con ojo y copia. Los campos deben caber dentro del modal.
- Los avisos de invitaciones comparten logo centrado sobre el título en los cuatro gateways. Se conserva íntegro el instructivo de instalación.
- No modificar todavía cuándo se ofrece instalar la app. El usuario pidió una explicación y propuesta; cambiar el disparador requiere una decisión posterior.

Validación y textos del recorrido: [revisión de presentación](validation/entry-presentation-20261027.md).

### Perfil e instalación contextual (27/10/2026)

- En Mi perfil, Usuario y Clave tienen tarjetas interiores independientes dentro de Tu cuenta, con fondo y borde sutiles de la paleta elegida. Conservar el ojo, copiar y el tamaño compacto.
- Reemplazar el ofrecimiento automático de instalación al entrar o cerrar el chat por una tarjeta discreta dentro de la conversación: «Guardá tu acceso en este teléfono» y «Instalar app». Aparece después de un mensaje enviado por el cliente y una respuesta del asesor/API2. No requiere una carga; bienvenida, CBU inicial, ausencia, promociones e invitaciones no cuentan como respuesta.
- Posponer la tarjeta durante el envío, un formulario de retiro abierto o estados de procesamiento/pago pendientes visibles en los mensajes. Usar exclusivamente los metadatos existentes; no inferir resultados financieros por palabras ni añadir consultas o eventos. Ante un estado pendiente sin resolución visible, conservar oculta la sugerencia.
- El instructivo existente se abre al tocar Instalar app. Se puede ocultar la sugerencia; recordar esa decisión en el navegador del gateway. No ofrecerla en modo app o cuando el navegador ya registró la instalación. Mantener las invitaciones explícitas del asesor, las notificaciones y el arranque diferido del SDK. Aplicar a los cuatro gateways y a ambos motores mediante el chat compartido.
- La consulta sobre aprovechar la clave devuelta al crear el usuario es una revisión técnica: no cambia todavía el contrato de credenciales ni la consulta autenticada existente.

Pruebas y publicación: [perfil e instalación contextual](validation/profile-contextual-install-20261027.md).

### Clave reutilizada del autologin (27/10/2026)

- La pantalla de cuenta creada obtiene la clave del JSON privado de preactivación del gateway, usando las credenciales del mismo pase con el que acaba de autenticarse. Reemplaza la consulta adicional de entrada a `/api/session/credentials`; no agrega lecturas de base de datos.
- Entregar la clave solo después del login y creación de sesión exitosos, en una petición JSON del mismo origen. La respuesta no admite caché ni CORS. No incluirla en redirecciones, HTML inicial, URLs, logs, tracking ni almacenamiento del navegador. La UI valida que corresponda al usuario mostrado y usa texto, nunca HTML.
- Conservar la confirmación de cookie, recuperación cifrada, Continuar y la espera configurable. Una respuesta antigua, un origen no verificable o un reintento sin credenciales conserva el acceso y muestra «Disponible en Mi perfil», sin otra consulta.
- Mantener el endpoint autenticado de Mi perfil y la compatibilidad con páginas anteriores. Aplicar a ambos motores y los cuatro gateways, incluido el Worker de Ganamos+. No habilita altas PBAdmin para Ganamos+, que aún no tiene esa integración.

Pruebas y publicación: [clave reutilizada del autologin](validation/entry-credentials-20261027.md).

### Teléfono, contraste y variables de respuestas (27/10/2026)

- Mi perfil muestra «Tu teléfono» cuando falta WhatsApp. Los inputs móviles usan 16 px para evitar zoom automático; al cambiar el espacio disponible, el modal mantiene visible el campo enfocado mediante scroll interior. Conservar las tres paletas y las tarjetas de Usuario/Clave.
- En el tema WhatsApp, Perfil y Cerrar tienen borde blanco; la silueta de Perfil también es blanca. Implementación compartida en Atrio para los cuatro gateways.
- Respuestas rápidas, bienvenida y ausencia admiten `{{nombre}}` (nombre del cliente), `{{usuario}}` y `{{clave}}`. Se sustituyen al enviar, usando exclusivamente la cuenta vinculada a esa conversación. La sustitución es literal y de una sola pasada. Si faltan datos de acceso, mostrar «Disponible en Mi perfil»; nunca otra cuenta ni los marcadores sin completar.
- La clave de cuentas PBAdmin necesita un endpoint privado de lectura en API2, con asesor, manager, agencia y jugador explícitos. No crea cuentas, no cambia claves ni consulta saldos/proveedores. API2 queda local; su despliegue corresponde al programador. No agregar una caché de claves.
- Bienvenidas sin clave y chats existentes conservan un solo viaje de bootstrap; únicamente una bienvenida nueva con clave necesita la lectura privada y la segunda fase atómica. Mantener deduplicación, CBU inicial y las demás verificaciones.
- Investigar el intento de Benja en `/diana` del 27/10 a las 14:35 sin crear/reintentar ni modificar su provisión. El estado incierto exige conciliación, no asumir éxito ni fracaso del proveedor.

Validación y dependencia de API2: [perfil y respuestas rápidas](validation/profile-quick-replies-20261027.md).

### Recuperación del alta sin bloqueo de 45 segundos (27/10/2026)

- Ante una falla temporal, recuperar automáticamente el mismo intento de creación. Conservar usuario, clave, identidad, asesor, página y atribución; nunca inventar credenciales ni duplicar cuentas para aparentar éxito. Errores de permisos/configuración no se reintentan. Una caída persistente del proveedor puede impedir completar el alta; mostrar recuperación manual sin el antiguo bloqueo fijo de 45 s.
- API2 fue actualizado por pull hasta `ee8924b1` preservando el trabajo anterior; sus cambios siguen exclusivamente locales para el programador. Recupera hasta tres veces el intento durable. Distingue un alta no enviada de una respuesta incierta. NET solo reenvía el mismo username/clave tras ausencia comprobada; todos los proveedores requieren pertenencia y clave válidas para conciliar. No modificar operaciones financieras.
- Ambos motores y los cuatro gateways comparten `request-recovery.ts`: hasta cuatro solicitudes ante fallos temporales, mismo cuerpo/token, pausas breves y respeto de Retry-After. Conservar transición, usuario/clave, tracking y espera configurada de cuenta creada. Ganamos+ comparte la UI y su Worker; sigue sin integración de altas PBAdmin.
- La migración Builder `20261027184155_template7_resumable_attempt_limits.sql` cambia solo las ventanas de recuperación de T7/T8 a 4 solicitudes/10 s. Mantiene límite global por IP 120/60 s, validación de asesor/cliente y RPC privados. Aplicada en Supabase; no requiere migración nueva de API2.
- Validación: `frontend/tests/entryRecovery.test.ts` y regresiones de entrada (49 pruebas); `scripts/check-entry-recovery.mjs` (36 escenarios Chromium/WebKit, código real compilado, sin solicitudes de negocio externas); `scripts/phase0/entry-recovery-database.mjs` (RPC reales, concurrencia y permisos en PostgreSQL desechable). Gateways: 34 pruebas Rey y 33 por cada otro proveedor. API2: 43 provisión, 19 proveedores y 13 MySQL real; sin datos productivos mutados. La funcionalidad completa depende del despliegue de API2 por el programador.

Publicación del lote: Builder `0d7c96e` (`dpl_7jKkueVayfcfdySrAhZ8AeubjW4B`), clásico `256278f` (`dpl_CPcVw27KXf5K14Vw6XqjscmqQH3U`), Rey `1bfd0c2` (`dpl_8o4DhJa5cAD1c8niPypBB6xd9o74`), Ases `e86a3a7` (`dpl_6kb5pRkGEnkjJZJDGJE7BFy6xPLL`), NET `a01b977` (`dpl_GXCjPHK8ntS8sfpjYSVFEuogBTqR`) y Plus `ca07a96` (`dpl_3c3S793iQKyW9Z7dEBCuMJm7no4h`). Worker público de Plus: `da48127a-b2da-4a51-95f1-388e3cb8e76c`. Todos en `fix/template7-session-reentry`; API2 no publicado. Compilaciones Vercel/OpenNext y lectura de las páginas públicas verificadas; el código compilado de recuperación se ejecutó con HTTP simulado, sin crear jugadores ni emitir conversiones reales.


### Recuperación durable y respuestas truncadas (27/10/2026)

- El usuario autorizó completar el refuerzo antes del despliegue conjunto del programador. La autorización previa de commit/push de API2 sigue vigente en `feature/atrio-integration`; este lote no implica publicar producción ni crear cuentas reales de prueba.
- API2 conserva una recuperación persistida del mismo intento de alta simple para Ases, NET y Rey, aunque termine la solicitud, cierre el navegador o se reinicie el proceso. Reserva exclusiva con vencimiento, revalidación de permisos/destino, reintentos acotados y revisión interna ante fallo permanente. No generar otra identidad, cambiar de asesor/bot ni modificar operaciones financieras. Los intentos anteriores se incorporan mediante un nuevo reintento autorizado, sin reactivación masiva al migrar.
- El navegador de Ases no repite un formulario después de un envío potencialmente efectuado: primero se concilian pertenencia y clave. NET mantiene su requisito de ausencia confirmada y conserva el usuario/clave originales.
- Clásico, constructor y los cuatro gateways consideran confirmado el transporte solo cuando termina el JSON. Mantener el timeout durante la lectura del cuerpo y recuperar un corte/JSON truncado usando exactamente el mismo token/cuerpo. Un error HTTP permanente no se reintenta, incluso si su cuerpo falla. Conservar tracking, selección previa de T8, usuario/clave y espera configurada. Ganamos+ comparte la mejora web; no se habilita su alta PBAdmin.
- Una migración API2 nueva: `20261027000001_add_atrio_provision_recovery.ts`, antes del arranque del código. Sin migración Builder nueva ni cambios de Panel3/internal-chat. Entrega detallada en `api2/docs/validation/atrio-entry-recovery-20261027.md`.
- Validación local: API2 109 pruebas aisladas y 15 en MySQL real descartable; web 3 pruebas de recuperación y 56 escenarios Chromium/WebKit con los HTML/funciones compiladas reales. Sin llamadas de negocio externas. La prueba con proveedor real y la verificación del siguiente intento de Benja quedan para después del despliegue.
- Publicar juntos Builder, clásico, Rey, Ases, NET y Plus (incluido Worker). Esta revisión prepara el código y Git; no promueve despliegues a producción.

### Publicación web de la recuperación durable (27/10/2026)

- Autorización posterior explícita del usuario: publicar todo lo que podemos desplegar; API2 queda a cargo del programador. Esta decisión habilita la promoción web que el apartado anterior dejaba pendiente.
- Publicados Builder, clásico y los cuatro gateways en Vercel; también el Worker de Ganamos+. No hubo cambios adicionales de aplicación, migraciones ni despliegues de API2, Panel3 o Atrio en este paso.
- Verificación de versiones activas y 48 escenarios Chromium/WebKit sobre las funciones descargadas de las páginas públicas. Solo lecturas HTTP en producción; solicitudes del navegador simuladas. Sin altas, activación de pases, conversiones ni operaciones financieras reales.
- La verificación del alta completa depende del código activo de API2 y del proveedor; la publicación web no confirma que API2 esté ejecutando `2752ebe3`. Ganamos+ sigue sin integración PBAdmin para altas.

Versiones publicadas, evidencia y referencias de rollback: [publicación de recuperación](validation/entry-recovery-production-20261027.md).

### Entrada desde Meta Ads y trazabilidad de Template 7/8 (30/10/2026)

- El usuario autorizó implementar el paquete completo después de revisar el caso Eduardo. El ingreso continúa en Facebook, Instagram y el navegador actual; abrir otro navegador queda como recuperación ante una limitación comprobada, sin un paso obligatorio.
- Los parámetros publicitarios no invalidan el pase, aunque su nombre sea nuevo o desconocido. Se validan los campos funcionales declarados de cada ruta; los extras se ignoran para autenticar y no eligen cuentas, credenciales ni destinos. Se conservan las comprobaciones de firma, expiración, identidad, skin, duplicados de campos funcionales y destinos autorizados. La atribución original, incluidos `fbclid`/`fbc`, permanece en su recorrido existente; no se transforma en autoridad de acceso.
- El formulario se muestra sin el viaje obligatorio al gateway para visitantes nuevos. Las señales locales de visita previa son solo una optimización; la recuperación del servidor sigue verificando la identidad. Una respuesta en segundo plano no interrumpe a quien ya escribe. Multi Skin recupera desde la landing y respeta la skin seleccionada, sin usar la skin de una sesión anterior como destino.
- La cuenta confirmada, el asesor y la identidad se conservan ante errores de transición, login o chat. Los reintentos son acotados y reutilizan la misma operación; no se crean cuentas adicionales por una respuesta cortada. Rey incorpora una capacidad de reintento en memoria vinculada al primer consumo y al vencimiento original, con exclusión de concurrencia; el pase consumido por sí solo no se vuelve reutilizable.
- Se desactiva la espera artificial de 20 segundos, conservando el ajuste configurable y las credenciales en Mi perfil. Aplicado en Atrio el 30/10 a las 23:46 UTC: `redirect_wait_enabled=false`, `redirect_wait_seconds=20` conservado.
- Los tiempos de lectura incluyen el cuerpo completo de las respuestas y la cancelación exterior se respeta. El límite de recuperación no representa una espera mínima: un ingreso exitoso continúa inmediatamente.
- Template 7/8 usan recursos compartidos con nombre por contenido y caché; la configuración específica permanece fuera del archivo compartido. Se conservan versiones anteriores de archivos publicadas para HTML cacheado. Se prepara el chat al interactuar con el formulario. Template 8 prioriza las imágenes y preparación de la selección actual, sin esperar otra tarjeta.
- Se agregan eventos internos de formulario visible, foco, inicio de escritura, nombre válido, CTA, destino, cuenta lista, login, gateway y chat disponible. No se guardan teclas, nombres incompletos, credenciales, pases, IP ni parámetros publicitarios en esta telemetría. Una ausencia de eventos posteriores indica una interrupción observada, no demuestra por sí sola su motivo. El cierre/ocultamiento puede reanudarse.
- La telemetría es asíncrona, acotada e idempotente. El contexto viaja separado de la autorización mediante un sobre cifrado y una cookie privada del gateway; no concede acceso. Los datos se conservan 90 días, con permisos exclusivos de servicio. Contact conserva su significado y deduplicación.
- Alcance: constructor, clásico, Rey, Ases, NET y Multi Skin, incluido su Worker. Los templates 1–5 conservan su comportamiento. Este lote no cambia API2, Panel3 ni operaciones financieras; no declara concluido el E2E real Multi Skin pendiente de su integración desplegada.

### Parámetros nuevos de anuncios y prioridad de landing (30/10/2026)

- Aclaración posterior del usuario: no mantener una lista cerrada de parámetros publicitarios aceptados. Meta puede agregar campos nuevos y su presencia no debe interrumpir el ingreso. Validar únicamente los datos funcionales del acceso y descartar los extras al construir la solicitud de autenticación.
- `landing=diana` conserva prioridad sobre el slug del enlace, por ejemplo `/gast?landing=diana`. Se resuelve en la landing antes de preparar el acceso y se conserva al volver desde el gateway, junto con los parámetros de atribución. No reinterpretar `landing` dentro del gateway como permiso para cambiar una cuenta, un asesor o una skin ya confirmados.
- No registrar nombres arbitrarios de parámetros ni sus valores en el diagnóstico; usar categorías y contadores. Conservar límites sobre los campos funcionales y las restricciones del servidor de alojamiento, sin rechazos de la aplicación por cantidad o tamaño de campos extra.
- Verificar ambos motores y los cuatro gateways, incluidos parámetros desconocidos/repetidos, override por `landing`, conservación de atribución y rechazo de pases inválidos o ambiguos.
- La verificación pública detectó además un defecto de serialización de consultas del adaptador OpenNext en Cloudflare. Se corrigió exclusivamente su reconstrucción de `req.url` mediante un parche verificable del bundle generado, aplicado en build/deploy y Wrangler directo. Conservar parámetros repetidos, codificar valores anidados y detener la publicación si cambia el adaptador; no relajar nonce ni orígenes autorizados. Publicación y evidencia finales en `validation/entry-funnel-20261030.md`, apartado de parámetros desconocidos.
### Recuperación acotada y diagnóstico por etapa (31/10/2026)

- El usuario autorizó implementar los refuerzos encontrados en la auditoría posterior del ingreso. Mantener la cuenta, el asesor y la skin del intento; una recuperación no puede sustituirlos por otra sesión del navegador.
- Un fallo de bootstrap o de resolución de destino no debe quedar cacheado indefinidamente. Acotar también la lectura del cuerpo, cancelar el trabajo anterior y descartar respuestas tardías al reintentar o cambiar de tarjeta.
- La comprobación del navegador en `/resume` debe terminar dentro de un plazo total, incluida la lectura de vuelta de la cookie, y volver a la landing autorizada cuando no pueda completar la recuperación.
- Reintentar tras el vencimiento requiere autorización vigente para la misma cuenta. No aceptar pruebas vencidas ni crear una cuenta como consecuencia de renovar un pase o un iframe.
- Un fallo transitorio de red, del proveedor o de persistencia durante la verificación diferida de Rey no debe revocar una sesión por sí solo. Conservar la comprobación de identidad y revocar ante un rechazo inequívoco; diagnosticar las verificaciones que quedaron sin confirmar.
- Separar en la telemetría interna los hitos de iframe, bootstrap del chat, bienvenida y datos de carga. Los errores usan etapa, categoría y estado HTTP acotados; no registrar respuestas arbitrarias, credenciales, pases, URLs ni nombres del cliente. Contact conserva su significado y deduplicación.
- Alcance: ambos motores T7/T8, Atrio y los cuatro gateways, incluido el Worker. No modifica API2, Panel3 ni operaciones financieras. Las simulaciones de navegador no equivalen a una certificación en las aplicaciones nativas de Facebook e Instagram.

### Menor peso, chat disponible y Continuar opcional (31/10/2026)

- El usuario aprobó implementar las mejoras de la auditoría de T7/T8. Medir por separado el chat visible que ya permite escribir (`chat_usable`) y los datos de carga (`wallet_ready`); conservar el significado previo de `chat_ready` para compatibilidad. El iframe oculto o precargado no cuenta como chat utilizable. No agregar datos personales ni alterar Contact, LEAD o Purchase.
- Adelantar el chat autenticado respecto de la descarga completa del HTML del proveedor, conservando la confirmación de la misma sesión, las reescrituras por casino y una alternativa al comportamiento anterior cuando no haya evidencia suficiente. Coordinar los plazos de las etapas y los reintentos sin reiniciar un presupuesto por cada intento ni cambiar la cuenta.
- Excepción de Ases del Norte: su verificación de sesión busca también un formulario de login que puede aparecer al final del HTML. Conservar la inspección completa antes de exponer el chat hasta contar con una validación independiente del proveedor; un marcador temprano de saldo/usuario no basta. Recibe el resto de las mejoras compartidas en este lote.
- Solapar las lecturas independientes de bienvenida y banco después de validar identidad. Persistir introducción, bienvenida y tarjeta en su orden, revalidando el vínculo antes de usar el resultado bancario. No considerar un CBU histórico como una lectura actual.
- Agregar en Configuración de Super Admin de Atrio un interruptor global «Mostrar botón Continuar», independiente de la espera configurable. Por defecto desactivado: conserva el ingreso automático actual. Activado: mostrar las credenciales de la sesión y esperar el clic; volver a confirmar esa misma sesión antes de ingresar. La espera humana no consume el plazo de una solicitud de red.
- El editor optimiza las imágenes estáticas al subirlas y guarda un derivado liviano para el consumo público. Conservar el original por separado, proporción, transparencia y apariencia; admitir formatos habituales sin exigir una conversión manual previa. Validar autenticación, formato y límites antes de procesar; no convertir SVG o animaciones a ciegas. Los archivos originales ya publicados no se sobrescriben.
- Reservar el espacio del logo de T7 y evitar recursos de Next innecesarios en la clásica, conservando diseño, parámetros publicitarios y comportamiento de los demás templates. Aplicar las mejoras compartidas a ambos motores y los cuatro gateways, incluido el Worker.
- El usuario dispone únicamente de iPhone y probará las aplicaciones nativas cuando reciba la publicidad. Esa prueba queda pendiente y no bloquea la implementación, las simulaciones ni la publicación autorizada. No presentar emulación de escritorio como certificación de Instagram/Facebook en iPhone.

### Fecha original de PURCHASE y entregas tardías (31/10/2026)

- El usuario autorizó corregir el caso 126018: una entrega tardía de una carga confirmada no constituye una nueva operación monetaria. Conservar la identidad de la carga, transacción, acción y reservas de deduplicación; no generar otro evento por el cambio de fecha ni reactivar envíos históricos.
- Atrio debe emitir `event_time` en segundos desde el timestamp original. Para entregas pendientes o preparadas anteriormente, derivarlo primero de `confirmed_at` autoritativo y después de `timestamp`/`dateTime` originales válidos. Si ninguna fecha original es válida, fallar sin fabricar la fecha con `Date.now()`. Conservar los demás campos persistidos, IDs y fechas originales.
- Builder conserva `event_time` explícito válido y normaliza segundos, milisegundos e ISO. Si un alias válido de la acción discrepa, lo alinea con ese instante explícito para mantener coherencia con los handlers que leen primero el alias. Si falta `event_time` válido, usa la fecha específica de la acción; en PURCHASE prioriza después `confirmed_at` antes de los campos genéricos originales. La recepción es únicamente el último fallback cuando no existe ninguna fecha original válida. Una fecha antigua permanece antigua y se somete a la política CAPI existente de siete días; no modificar filtros de origen, montos, atribución, lineage ni deduplicación.
- `created_at` conserva su significado de creación/recepción de la fila. La columna Fecha y los filtros que ya usan ese campo no se reinterpretan como fecha de la carga; `purchase_event_time` identifica cuándo ocurrió el hecho. No reescribir filas históricas, reenviar los casos investigados ni crear nuevas operaciones para verificar este arreglo.
- Alcance del lote: normalización de fechas en Atrio y Builder, pruebas aisladas sin Meta ni transferencias y documentación del incidente. Sin migraciones, cambios de API2 ni operaciones financieras.
- Publicado: Atrio `a7f7920`, Builder `0bb42f5`, Edge `conversions` v172 activo y sus diez archivos verificados contra la fuente comprometida. Pasaron 46 pruebas Deno, diez comprobaciones aisladas de recepción/política CAPI, 19 casos únicos de Atrio y el smoke público de cinco GET. Los servicios centrales sirven a los cuatro proveedores sin cambiar sus gateways ni el Worker. [Publicación y rollback](validation/purchase-runtime-release-20261031.md).

### Imágenes del chat y recepción durable de Purchase (31/10/2026)

- El usuario pidió que las imágenes del chat tengan la presentación de la referencia de WhatsApp: imagen completa con esquinas redondeadas, sin marco grueso ni nombre de archivo visible, con hora y estado superpuestos. Conservar captions explícitos, documentos, stickers, confirmaciones reales del comprobante, reacciones, respuestas y apertura accesible. Implementación única en Atrio para cliente e inbox, los tres temas y los cuatro gateways; no modificar copias del SDK.
- Aclaración explícita posterior: la captura y el mensaje de error del comprobante aportan contexto al incidente financiero. No cambiar esa respuesta ni explicar detalles técnicos al cliente. Este lote no modifica API2 ni vuelve a ejecutar operaciones financieras.
- Builder debe guardar el Purchase completo antes de confirmar su recepción con HTTP 202. La respuesta confirma recepción durable, no acredita dinero ni declara que Meta aceptó la conversión. Si no se puede confirmar el guardado, devolver un error reintentable; no ocultar un fallo de recepción con un 2xx.
- El procesamiento posterior conserva fecha original, IDs, monto, moneda, destinatario, atribución, URL, pixel y políticas CAPI existentes. Reintentar el mismo recibo reutiliza su identidad; incluso los emisores sin IDs conservan una clave interna estable durante su recuperación. No importar ni reenviar filas históricas para activar esta cola.
- La cola privada tiene exclusión atómica, leases de diez minutos, recuperación tras interrupciones y ocho intentos con espera progresiva. La ejecución inmediata en segundo plano es una optimización; un cron autenticado cada minuto recupera trabajo pendiente. El envío CAPI existente espera mientras un recibo sigue activo. El traspaso a la espera de un Lead debe confirmar la persistencia del inbox antes de completar el recibo; el replay interno se autentica y no toma autoridad de campos públicos.
- Estado de este lote: implementación y pruebas locales; requiere migración y publicación coordinada de `retry-failed-conversions`, `conversions` y Atrio. No declarar corregida la producción antes de completar esa publicación. [Validación y orden de publicación](validation/purchase-durable-acceptance-local-20261031.md).
- El usuario autorizó después completar commits, push, migración y publicación del lote. También pidió paridad fuera del widget: el perfil del acceso directo debe mostrar el usuario y la clave de su cuenta ya vinculada, mediante lectura privada autenticada por sesión de conversación y cookie HttpOnly del bot exacto. No inventar una cuenta para conversaciones sin vínculo, no incluir contraseñas en bootstrap, URL o almacenamiento público, y conservar el puente privado del widget. Las entradas directas deben respetar la presentación configurada igual que el widget. La publicación común de Atrio cubre los cuatro proveedores.
- Publicado el 01/11: Builder `fd8b5b9`, conversions v174, retry v49 y Atrio `af93430` promovido. Migraciones de cola e índice aplicadas; el índice adicional corrigió timeouts de la nueva consulta detectados en tráfico real. Se recuperó un recibo aceptado del lote manteniendo su evento y payload; a las 15:30:46 UTC había 249 completados y cero pendientes/fallidos. [Publicación, alcance de garantías y reversión](validation/purchase-profile-production-20261101.md).


### Permisos, recepción del asistente y claridad visual (05/11/2026)

- El usuario autorizó implementar lo debatido y agregar pruebas de regresión. Los usuarios existentes conservan sus roles; los nuevos colaboradores usan permisos explícitos, dependencias entre funciones y alcance sobre sus bots y gerencias. Finanzas distingue consulta, retiro de saldo y transferencia. API2 y Panel3 permanecen locales, incluida la nueva migración de permisos.
- El cajero ve Finanzas de las gerencias que creó, dentro de su administración. Su administrador conserva la visión de todas las gerencias de esa administración. El saldo sigue perteneciendo a la gerencia.
- El asistente puede recibir por PBAdmin Wallet. No habilita conversación, recolección de CBU/monto ni pagos automáticos de premios.
- API2 clasifica más eventos internamente sin agregar un interruptor por evento. Atrio separa «Datos para cargar» de «Avisos de carga». Si el asesor no eligió todavía la nueva opción, conserva su elección anterior de avisos de carga. La creación de un retiro es pendiente; únicamente el evento de pago confirmado representa premio pagado.
- La vista previa del editor es una maqueta completa escalada proporcionalmente, sin desplazamiento interno. La landing real se consulta desde su enlace. Se mantiene el resumen de gerencias fuera de la tarjeta de vista previa y se unifican los fondos de las tarjetas.
- Los chips de Atrio usan letra de 14 px, mayúsculas y al menos 44 px de alto. La distribución se adapta al ancho sin reducir nuevamente el texto; CARGAR conserva su jerarquía. La implementación única se verificó en los cuatro gateways y los tres temas.
- Validación visual: 64 escenarios del editor en Chromium/WebKit, nueve plantillas y cuatro proveedores; 24 escenarios reales del widget con los modales y sus temas. La migración de preferencias se probó en PostgreSQL aislado, incluyendo concurrencia, idempotencia y RLS. No se realizaron cargas ni pagos reales para estas verificaciones.
- Publicados Atrio `6cecca8` y Builder `1fd0bde`, con la migración de preferencias de Atrio aplicada. API2 y Panel3 permanecen locales. Versiones, pruebas, alcance y reversión: `validation/permissions-wallet-editor-20261105.json`.

### Compatibilidad de Agency ID y perfiles de permisos (05/11/2026)

- Se detectó una regresión al exigir el nuevo directorio de API2 para el vínculo histórico por Agency ID. Cuando el puente informa que ese endpoint todavía no está publicado, ofrecer el vínculo explícito de la gerencia mediante la sesión y las políticas existentes y sincronizar sus teléfonos de WhatsApp por `sync-phones`. No inventar bots, IDs ni asesores a partir de teléfonos.
- Mantener la importación completa cuando el directorio responda. Owner ID no se interpreta como Agency ID; los errores de autenticación, permisos y transporte no habilitan esta alternativa. Los vínculos existentes conservan nombres, workspace, contadores y asignaciones; ningún conflicto permite reubicar una gerencia.
- El inventario visual opcional no convierte una sincronización válida de teléfonos en un error cuando el endpoint está ausente. Otras fallas se siguen mostrando. Atrio conserva la opción de vincular un asesor existente.
- El usuario aprobó perfiles iniciales editables Cajero / Asistente, Marketing, Full Carga, Descargas y Personalizado en Panel3. Se muestran dependencias de permisos y se rechazan acciones de crear/editar/eliminar bots sin un tipo elegido en ambos extremos. Los perfiles respetan los permisos delegables; no cambian roles antiguos. Descargas habilita pagar/cancelar explícitamente, ningún perfil habilita retiros de saldo ni transferencias.
- API2 y Panel3 permanecen locales. La corrección de Builder no requiere migraciones ni funciones Edge; pruebas y publicación en `validation/agency-link-permission-presets-20261105.json`.


## 2026-11-05 — Uso de WhatsApp MKT administrado en PBAdmin
Aprobado por el usuario: los usuarios de marketing eligen en el alta/edición de sus bots MKT WhatsApp entre **WhatsApp publicitario** (default) y **WhatsApp de venta**. API2 es la autoridad después de una importación inicial de las clasificaciones manuales de Builder. La importación compara teléfono y gerencia; preserva ventas actuales, rechaza contradicciones y deja publicitarios los bots sin antecedente. No aplica a Atrio, Full Carga, Ads, Asistente ni teléfonos manuales.

Builder sigue admitiendo el contrato anterior durante el despliegue escalonado, sin sobreescribir clasificaciones manuales. Al recibir `mkt.whatsapp_details` usa el valor explícito y guarda `pbadmin_manager_id`: el campo pasa a verse como administrado en PBAdmin. Se mantienen estado manual activo/inactivo, contadores y restricciones publicitarias de los teléfonos de venta. La sincronización no agrega llamadas al flujo público de creación de usuario/gateway.

### Simplificación aprobada de la entrega (05/11/2026)

El usuario pidió volver al procedimiento de migrar y desplegar, sin archivos privados ni exportaciones para el programador. Se tomó una captura de Builder a las 22:50 de Argentina y se incorporó al código de la migración de API2: 111 bots identificados, siete de venta y 39 bots adicionales sin antecedente que quedan publicitarios. Se validan bot, administración, hash del teléfono y gerencia antes de escribir; no se guardan teléfonos en texto plano ni claves en el repositorio. La captura no caduca y solo se importa una vez.

Se retiran el endpoint privado de exportación y su clave dedicada. El autologin sigue con su configuración independiente pendiente del despliegue de API2; no es un requisito para importar estos usos. El programador ejecuta el lote de nueve migraciones y despliega API2 y Panel3. Si se edita manualmente un uso en Builder antes del despliegue, actualizar la captura incorporada antes de aplicar; después la autoridad es PBAdmin.

### Tabla de WhatsApp y clasificación MKT (07/11/2026)

- El usuario pidió retirar la leyenda «Se administra en PBAdmin · Bot #…» y compactar la tabla de Bots para conservar teléfonos completos, estados, métricas y fechas en una línea. Se reducen espacios y se abrevian encabezados, conservando sus nombres completos accesibles. En teléfonos se permite desplazamiento horizontal dentro de la tabla.
- Se conserva la autoridad de PBAdmin sobre el uso de los bots vinculados; retirar la leyenda no habilita su edición en Builder. Los teléfonos manuales mantienen sus controles.
- El usuario autorizó corregir API2 sólo en local: su consulta pública omitía `whatsapp_usage`, por lo que el serializador devolvía el default publicitario. Seleccionar `id` y `whatsapp_usage` exclusivamente para MKT WhatsApp, sin modificar filtros de publicación ni suscripciones. No requiere migración ni repetir la importación inicial. El programador publica API2; Builder refleja el uso guardado en la siguiente sincronización.
- Validación y entrega: [tabla y clasificación MKT](validation/bots-table-mkt-20261107.md). No requiere cambios en Panel3, funciones Edge ni gateways.

### Alta guiada de gateway e instalación interna de Atrio (06/11/2026)

- Aprobado «COMENZAR YA» en PBAdmin: modal responsive de tres pasos para plataforma/tipo/nombre, gerencia y cuenta de Atrio. Permite elegir una gerencia libre o darla de alta dentro del mismo recorrido, probar la conexión y crear un bot Full Carga o MKT con canal Atrio. Guarda los registros normales; conserva permisos, cupos, categorías y unicidad de gerencia Atrio. Full Carga usa PBAdmin Wallet automáticamente.
- Crear/vincular Atrio reutiliza Extensiones sin salir del asistente: identidad PBAdmin para cuentas nuevas, credenciales propias para vincular existentes, asesor y token automáticos. No copiar contraseñas de PBAdmin. Configuraciones avanzadas conservan sus valores habituales y se editan posteriormente en Gerencias/Bots.
- Finalizar con enlace para abrir/copiar solo después de confirmar en Atrio el bot, asesor y gerencia concretos. Un fallo de sincronización conserva el alta y ofrece verificar de nuevo, sin duplicar registros. Las skins sin dominio configurado permanecen pendientes. La comprobación de Multi Skin usa la consulta de saldo de un usuario existente, sin operaciones financieras.
- Administradores, superadmin y asesores reciben el ofrecimiento de instalar la PWA interna de Atrio. Usar el diálogo nativo del navegador cuando esté disponible; en otros casos explicar la instalación. «Más tarde» posterga siete días. No mostrarlo en modo app, tras instalación detectada ni encima de otro diálogo. Este cambio no modifica la oferta contextual de instalación para clientes ni los cuatro gateways.
- API2 y Panel3 permanecen exclusivamente locales, sin commit, push, migración ni despliegue. Este lote no necesita nuevas migraciones ni Edge Functions. El contrato de sincronización de Atrio es aditivo y mantiene el recorrido anterior.

### Configuración de Extensiones en código de API2 (06/11/2026)

- El usuario pidió eliminar las nuevas variables de entorno de Extensiones en API2 y dejar su configuración en código. `config/extensions.ts` contiene habilitación, orígenes y Tracking; servicio y cron usan la misma fuente. No cambia el contrato de identidad, los permisos, la vinculación explícita ni las credenciales de usuarios existentes.
- Implementación local: claves de servicio separadas y estables derivadas de la `APP_KEY` privada existente, con contexto por proveedor/origen/versión; ninguna clave real queda en Git. Una exportación privada permite instalar los valores correspondientes en Builder y Atrio una vez. No entregarles `APP_KEY`. Estos dos proyectos conservan su configuración de servidor actual.
- Sin migraciones nuevas ni cambios de runtime en Builder, Atrio, gateways o Panel3 para este ajuste. API2 queda local; la activación coordinada sigue pendiente de instalar la configuración en los otros servicios y desplegar API2.

### Builder y Atrio preparados en producción para Extensiones (06/11/2026)

- El usuario autorizó completar nuestro lado. Se comprobó la clave privada disponible contra un registro cifrado productivo de API2; se derivaron las dos claves con el helper local vigente y se instalaron como valores sensibles de Production en Vercel. No se exportó la clave maestra ni se guardaron secretos en Git, archivos de entrega o comandos.
- Builder y Atrio fueron recompilados y publicados conservando sus fuentes productivas anteriores. Ambos muestran «Ingresar con PBAdmin», redirigen al autorizador de Panel3 con cookie privada y rechazan claves incorrectas; una solicitud incompleta con la clave correcta llega a la validación del formulario. No se crearon cuentas ni vínculos reales.
- Pasaron 17 escenarios aislados con Auth/PostgreSQL/PostgREST, incluidos defaults, credenciales nativas, pertenencia, revocación y cambio entre administrador y asesor propio. Las tablas productivas ya existen, no hay migraciones ni funciones pendientes para esta preparación.
- Sólo queda que el programador publique el cambio local de API2: ya no necesita exportar archivos ni cargar nuevas variables de Extensiones. Conservar la `APP_KEY` actual. API2/Panel3 permanecieron locales; API2 productivo continúa respondiendo `extension_unavailable` hasta ese despliegue. Evidencia y reversión: `docs/validation/extensions-production-20261106.json`.

### NexoBet como producto independiente (07/11/2026)

- El usuario autorizó implementar NexoBet en su propia carpeta, repositorio, Vercel y Supabase. Aprobó la organización existente, USD 10/mes de Supabase y `online.ngp3@gmail.com` como superadmin exclusivamente administrativo. API2 y Panel3 permanecen locales.
- Atrio completo es la base funcional y visual. NexoBet cambia su paleta central a Violeta real/Turquesa; no reemplaza el inbox por una maqueta ni copia los chats a otra base. Su identidad comercial es propia; cada cliente opera únicamente como el asesor exacto vinculado.
- Alta guiada con una gerencia por proveedor, Full Carga canal Atrio y PBAdmin Wallet; Multi Skin comparte gerencia/bot entre sus skins. Se rechazan gerencias previas de PBAdmin. Pago de implementación único opcional, sin slots ni vencimiento, con reanudación y comprobantes deduplicados. No probar con dinero ni clientes reales.
- Builder se conecta después, de manera opcional, para píxel, Template 9, conversiones y estadísticas. Los clientes nuevos exclusivos de NexoBet no reciben un vencimiento de prueba de Builder. La excepción se aplica una sola vez al vincular la nueva identidad gestionada; no reactiva clientes suspendidos ni altera constructores anteriores.
- La clave `ATRIO_EXTERNAL_REQUEST_SECRET` no está disponible y no se rota. NexoBet solicita las operaciones que requieren ese cifrado al servidor de Atrio mediante firma Ed25519, sesión verificada, asesor exacto y rutas permitidas. No se exporta la clave maestra; los endpoints de los clientes existentes conservan su contrato.
- Las migraciones nuevas de Atrio/Builder agregan tablas y RPC privados del producto. El cambio no modifica templates ni lógica compartida de los cuatro gateways; sus enlaces y widgets siguen utilizando la implementación existente. Registrar NexoBet no habilita dominios pendientes de Multi Skin.
- Mantener registros cerrados hasta publicar el puente de API2 y comprobar el correo de alta/recuperación. Una prueba local con proveedores simulados no se presenta como un alta financiera real de extremo a extremo.

### NexoBet: conexiones directas (07/11/2026)

- El usuario pidió quitar intermediarios entre NexoBet y API2, Atrio, Builder y gateways; autorizó cambiar variables privadas si fuera necesario. Se retiran los relays de operaciones, credenciales e inventario. Las comprobaciones de firma, sesión, pertenencia y revocación se mantienen en los servicios correspondientes.
- No fue necesario rotar `ATRIO_EXTERNAL_REQUEST_SECRET`: Atrio conserva la única lectura del token que necesita descifrado propio. Chat/Realtime/archivos siguen conectados directamente a su Supabase. Las operaciones de API2 usan el nuevo dispatcher firmado y acotado, reutilizando sus controladores y reglas existentes.
- Builder recibe contexto obtenido directamente de API2 y un perfil leído directamente de Atrio por el servidor de NexoBet; valida su vínculo local y conserva edición/publicación/acceso comercial. Se elimina su clave privada de consulta a API2, ahora innecesaria.
- Rey incorpora un lector firmado exclusivo para NexoBet, con verificación del asesor del registro cifrado. Es una excepción propia del proveedor: no cambia formularios, SDK, login ni comportamiento común de los cuatro gateways. Los demás proveedores conservan sus credenciales en API2; sus despliegues no necesitan modificarse.
- API2 y Panel3 siguen locales. No hay migraciones ni Edge Functions nuevas para este ajuste. No afirmar mejoras en milisegundos hasta medir operaciones reales después del despliegue de API2.


### NexoBet: servicios propios y módulos versionados (07/11/2026)

- El usuario reemplazó expresamente la arquitectura anterior: NexoBet incorpora el chat completo en su propio Supabase y el marketing acotado en su propio servidor. No crea cuentas operativas en Atrio ni clientes de Builder. No copia conversaciones, clientes ni secretos de esos productos. API2 permanece externo y local hasta la publicación del programador.
- La identidad de acceso y del asesor de NexoBet coincide; el superadmin sólo administra. Se usa cifrado, claves push y bot de Telegram propios. La clave maestra de Atrio permanece intacta.
- Template 9 y módulos de Atrio se distribuyen como código versionado, con manifiestos, revisión y pruebas antes de actualizar. Los productos conservan publicaciones independientes.
- Los cuatro gateways admiten ambas bases de chat. La gerencia se resuelve en servidor; el handoff autenticado, la sesión cifrada o el vínculo persistido guardan el backend. No se acepta un origen de chat arbitrario del navegador. Las sesiones anteriores siguen en Atrio y conservan sus marcas, temas, credenciales y enlaces.
- El ingreso manual sin gerencia recupera exclusivamente identidades existentes después de autenticar en la plataforma. Si hay ambigüedad entre bases, se rechaza. El proceso de template existente no realiza la consulta adicional de propiedad usada en /agency_id.
- Tema global Violeta real/Turquesa en Configuración del superadmin, sin selector en el ingreso. Se incorporan los logos entregados. Los gateways mantienen obligatoriamente la identidad de cada plataforma.
- Registro cerrado hasta API2 publicado y correo transaccional comprobado. No se hacen altas reales ni movimientos de dinero como pruebas.
- Publicado NexoBet con sus 11 migraciones y funciones propias de push/Telegram, más los cuatro gateways en Vercel y Ganamos+ en Worker. La consulta de propiedad usa redirección manual compatible con Cloudflare y sólo acepta `{owned:false}` explícito para conservar Atrio; el lector legado de credenciales de Rey queda limitado a Atrio.
- Validación al recuperar la sesión: 1.887 pruebas de gateways, TypeScript en los cuatro, 6 pruebas PostgreSQL descartables, prueba real Worker y 6 del adaptador; manifiestos versionados y pruebas de servicios NexoBet aprobados. [Estado, versiones, límites y reversión](../../NexoBet/docs/ENTREGA.md). API2/Panel3 permanecen locales; dominio y correo siguen pendientes.

### NexoBet: alta centrada y obligatoria (07/11/2026)

- El usuario pidió primer paso sólo nombre; segundo email, contraseña y repetir contraseña, con mínimo de ocho caracteres según su decisión anterior. Conservar los datos al retroceder, sin persistir contraseñas en el navegador.
- Registro y primera activación aparecen en un modal centrado sobre el dashboard completo desenfocado e inerte. No hay X, omisión ni cierre por Escape/clic afuera; se conserva el foco. Se retira el enlace de exploración que permitía abandonar el alta. Una cuenta creada retoma su paso pendiente; no se pide otra vez su contraseña.
- Se mantienen validación de email y excepción temporal exacta de prueba, permisos, pagos y condiciones de activación. Los clientes ya activos conservan la posibilidad de agregar plataformas. Este cambio vive sólo en NexoBet, sin cambios de API2, Panel3 ni los cuatro gateways.

### NexoBet: dominio, estética y cierre operativo (07/11/2026)

- Dominio definitivo comunicado por el usuario: `https://nexobet.fun`, ya vinculado a Vercel. Actualizar origen principal, callbacks de Auth y push; conservar compatibilidad del alias anterior. El correo sigue pendiente de SMTP; no desactivar confirmación global ni borrar la identidad de prueba.
- Todas las listas abiertas, opciones seleccionadas y focos siguen la paleta global. Atrio es referencia de las cinco pestañas, inbox, etiquetas, ficha de contacto, acciones, respuestas rápidas, chips, guardar/editar/cancelar/borrar y modales. Guía permanente en `NexoBet/design-system/README.md`. Las esperas usan el símbolo animado de NexoBet con movimiento reducido.
- Configuración de implementación: interruptor on/off del superadmin; al activarlo aparece importe y guardado. Después se puede editar, volver a guardar o cancelar. Conservar pago único, permisos y verificación de capacidades de API2.
- Agregar resumen de ingresos/egresos de billetera con estética propia, a partir del ledger existente y scope inmutable del cliente. No sumar sólo la página visible ni modificar saldos.
- Meta Pixel/CAPI comparte código canónico de Builder distribuido con manifiestos, sincronización y pruebas. Botón Probar conexión: diferenciar lectura del píxel de envío CAPI; usar el código real de Probar eventos para pruebas de eventos, sin inventarlo ni generar conversiones productivas de comprobación. Credenciales sólo en servidor y fuera de logs/Git.
- El usuario autorizó publicar el ajuste pendiente de PWA/push de nuestro lado en los cuatro gateways, incluido Worker Ganamos+. La lista estricta de receptores agrega `nexobet.fun` y conserva Atrio/alias anterior; prueba firmada, ruta exacta y pertenencia permanecen obligatorias.
- Se deben prever promociones reclamables: importe fijo en fichas o porcentaje de la próxima carga, con API2 como autoridad. Investigar y reutilizar contratos existentes, con unicidad, idempotencia y estados confirmados; no inferir una acreditación por mostrar o reclamar una promoción. Los cambios de API2 autorizados para este lote son locales, pequeños y paralelos a operaciones ya existentes; no habilitan producción ni rediseñar el motor financiero.

### Meta: Probar conexión sin pedir un código al cliente (08/11/2026)

- El usuario pidió que el CTA funcione inicialmente sólo con ID del píxel y token. Se verificó contra Graph v25.0: el código real facilitado y uno generado devolvieron HTTP 200 con `events_received: 1`; también pasó la prueba final del comprobador generando el código en servidor sin recibirlo del cliente. Esta decisión sustituye la condición anterior de exigir siempre un código real.
- La implementación canónica compartida con NexoBet prueba envío CAPI mediante `ConnectionTest`, siempre con `test_event_code` y código automático generado en servidor. No usa lectura de metadatos como prueba suficiente de escritura; no registra Lead, CompleteRegistration ni Purchase de comprobación ni escribe conversiones propias.
- El formulario muestra resultado de la prueba. Sólo si Meta rechaza explícitamente el código automático aparece el campo del código real y la guía: Administrador de eventos → píxel → Probar eventos. Un token inválido o una caída de Meta no obliga a buscar ese código.
- La aceptación del código generado es evidencia empírica del endpoint actual, sin prometer que sea un contrato oficial permanente ni que certifique atribución de campañas. Mantener el fallback, errores filtrados, límite de intentos, aislamiento y protección de credenciales; cambiar ID/token invalida el estado y elimina el código anterior. Sin cambios en API2 ni gateways.

### Soporte humano, Telegram y Finanzas de NexoBet (08/11/2026)

- El usuario pidió «nombre - soporte» en las burbujas enviadas por una persona, visibles para jugador y asesor. Atrio lo aplica exclusivamente a Full Carga; MKT conserva su presentación. NexoBet utiliza el nombre de alta, editable junto con su foto en el perfil. Usar el origen persistido del mensaje; no inferir autor humano por texto ni atribuir respuestas automáticas a soporte.
- La mejora del widget vive en los componentes únicos de Atrio usados por Rey, Ases del Norte, Ganamos NET y Ganamos+. NexoBet consume la versión revisada con su adaptador de alcance. Mantener marca, paleta, hora, recibos, adjuntos y copiado de los cuatro proveedores.
- NexoBet ofrece vincular su Telegram desde un modal del dashboard. Conexión confirmada por el servidor; abrir el enlace no basta. No volver a mostrarlo mientras esté vinculado. Posponer por cuenta durante dos horas, también después de recargar; evitar superposición con otros diálogos y conservar los ajustes de notificaciones existentes.
- Finanzas de NexoBet se nutre de PBAdmin sin cambiar bajo ningún punto de vista su lógica financiera. Billeteras por gerencia, historial con fecha/hora, importe, titular e identificadores bancarios disponibles. Transferir y retirar delegan al controlador existente de PBAdmin con el actor real y alcance verificado. Sin cambios de motor, schema financiero, reservas, comisiones, saldos ni webhooks. API2 sigue local para el programador; sin pruebas monetarias reales.

### Mejoras compartidas entre productos (08/11/2026)

- El usuario pidió avanzar con ideas reutilizables entre NexoBet, Builder y Atrio y guardar los cambios de Atrio/Builder en sus repositorios remotos. Cada idea compartida se registra como un lote con productos afectados, fuente común y excepciones; no finalizar una mejora con un producto de ese alcance omitido.
- Meta/marketing tiene fuente en Builder y revisa ambos formularios y adaptadores de Builder/NexoBet. Chat tiene fuente en Atrio y revisa Atrio/NexoBet y los cuatro gateways cuando usan su widget. Conservar excepciones aprobadas como firma de soporte sólo Full Carga en Atrio y en todos los chats de NexoBet.
- Mantener una implementación común versionada cuando sea posible, sincronizarla después de revisar diferencias y verificar los adaptadores propios. No mezclar cuentas, conversaciones, bases, configuraciones privadas ni secretos.
- Cada entrega registra pruebas, commit/push y publicación por producto como estados separados. Se pueden registrar ideas nuevas durante una verificación; si cambian el código del lote, repetir las pruebas afectadas antes de cerrar. Procedimiento permanente en `NexoBet/docs/MODULOS_COMPARTIDOS.md`, enlazado desde los tres `AGENTS.md`.
- API2/Panel3 conservan su autorización previa y publicación por el programador. Esta organización no amplía permisos financieros ni modifica la lógica de PBAdmin.

### Perfil del jugador, invitaciones y comprobantes (08/11/2026)

- Atrio es la fuente compartida con NexoBet. El perfil del jugador presenta dos tarjetas: datos de contacto editables arriba y usuario/clave compactos al final. Los campos deben distinguirse por etiqueta, fondo, borde y foco; evitar una tarjeta independiente por dato. Conservar consulta autorizada, ocultamiento y copiado de credenciales.
- Unificar los colores y componentes de las invitaciones de perfil entre widget y chat directo, sin fondos negros fijos que contradigan la paleta. Ordenar el encabezado directo y estabilizar los chips al aparecer canales o cambiar el alto disponible.
- «Recordar más tarde» pospone la invitación actual y sus recordatorios automáticos. Un envío nuevo explícito del asesor debe poder llegar inmediatamente, aunque sea del mismo tipo. Conservar aislamiento por jugador, comprobación del estado real y deduplicación de una misma invitación.
- Copiar CBU muestra confirmación sólo después de copiar correctamente. Aproximadamente un segundo después, ofrecer una guía clara para transferir, guardar captura del comprobante y subirlo desde la galería, con CTA destacado y X de cierre. Reutilizar el flujo de adjuntos; copiar o cerrar no envía un comprobante ni ejecuta operaciones financieras.
- Aplicar y verificar en Atrio y NexoBet y en los cuatro contextos de gateway, con su marca y paleta. El diseño y la ubicación de los enlaces de WhatsApp/Telegram quedan para discusión: el usuario pidió expresamente no modificarlos en este lote.

### Analíticas de perfil y CTA de comprobante (08/11/2026)

- La guía posterior a copiar CBU reutiliza exactamente el botón «Subir comprobante» de la burbuja de Cargar: mismo componente, icono, texto, altura y colores de la marca. Reutiliza el selector existente y no envía archivos automáticamente.
- Agregar «Analíticas por perfil» en Datos de Atrio y NexoBet, con porcentaje de clientes únicos que hoy tienen un número de WhatsApp válido y porcentaje dentro del grupo que ingresó con «Pedir WhatsApp» encendido. Mostrar numerador y denominador; sin clientes se muestra «Sin datos». Cada porcentaje usa su propio grupo y nunca supera 100%; no forzar que el segundo sea mayor.
- Respetar período, plataforma y permisos del panel. El período selecciona clientes por su fecha de alta; un mismo perfil se cuenta una vez. Añadir referencia del grupo con el switch apagado para comparar resultados observados.
- Guardar el estado del switch en el primer ingreso que crea el perfil, en la misma transacción de identidad, a partir de configuración guardada y leída en servidor. Reingresos, reintentos y cambios de configuración no reclasifican perfiles. Builder comparte esta captura para Template 7/9 y los cuatro proveedores; NexoBet usa la configuración de su landing propia.
- Los perfiles anteriores o sin un estado conocido cuentan en el porcentaje general y se informan como «sin registro del switch», excluidos de los grupos encendido/apagado. No reconstruir el pasado usando la configuración actual ni afirmar verificación de WhatsApp por tener un número válido. API2 permanece sin cambios.

### Ficha de App/push, invitaciones y regreso del alta (09/11/2026)

- Atrio y NexoBet comparten una sola tarjeta «App y notificaciones» en la ficha de contacto, conservando plataforma y acciones de instalación/push. Quitar la repetición entre tarjetas. Mostrar «App instalada» y «Push activadas» con tilde y verde sólo ante confirmación guardada; enviar una invitación no confirma instalación ni suscripción. Conservar los estados sin confirmar, envío y error y la independencia entre ambas acciones.
- Las invitaciones enviadas por el asesor se alinean a la derecha de su chat; el cliente las recibe a la izquierda. Conservar contenido, recibos, CTA, reenvío y recordatorios. Los avisos automáticos propios del cliente conservan su tratamiento de sistema.
- En NexoBet el alta obligatoria no puede cerrarse por Escape ni dejar el dashboard desenfocado e inerte sin formulario. Los desplegables aparecen debajo de su campo o arriba si falta espacio, sin superponer el disparador, y respetan el viewport y el tema.
- Aclaración posterior del usuario el 9/11: conservar el regreso entre nombre y credenciales antes de «Crear mi cuenta», con campos en memoria. Una vez creada la cuenta, no volver a esos pasos desde plataforma; se retira el regreso a edición de la cuenta. Atrás entre gerencia y plataforma conserva borradores. Navegar no repite el registro ni cambia el acceso del usuario, conexiones o pagos. Esta aclaración sustituye la decisión inicial de permitir editar la cuenta desde el alta; no guardar claves en almacenamiento del navegador.
- Los borradores de acceso a gerencia se conservan en memoria por plataforma al volver antes de verificar. Reutilizar la conexión guardada y su verificación habitual al corregir credenciales; conservar idempotencia, pagos y avance. API2 no se modifica y no se realizan operaciones financieras reales como prueba.

### Marca hexagonal y advertencia de gerencias de NexoBet (09/11/2026)

- El usuario eligió el kit local `nexobet-marca-hexagonal`: reemplazar logo, isotipo de carga, favicon, iconos PWA y vista social de NexoBet en sus dos temas con los archivos originales. Conservar proporciones, animaciones existentes y movimiento reducido. No cambiar la identidad de Atrio, Builder ni los gateways; conservar la identidad y las rutas de inicio de las apps instaladas.
- Quitar del alta la leyenda anticipada «Para comenzar, la gerencia no debe estar vinculada a PBAdmin». Mostrar «Esta gerencia ya está vinculada a PBAdmin. Usá otra gerencia para continuar» sólo cuando la verificación detecte ese caso, permitiendo corregir los datos. Conservar los controles de pertenencia y reanudación.
- El superadmin sigue siendo administrativo y no tiene cuenta operativa ni gerencia. El alta de clientes no puede completar una verificación ni activar plataformas mientras API2 no esté publicado y conectado; conservar borradores y errores recuperables. Este lote no autoriza publicar ni modificar API2.

### Invitaciones sincronizadas, CTA en negrita e ingreso adaptable (09/11/2026)

- Completar datos desde una invitación actualiza todas las tarjetas del mismo perfil en el chat. Una invitación vieja, incluso desde otra pestaña, sólo puede completar datos faltantes: nunca reemplazar ni borrar datos ya guardados ni el nombre. Mi perfil conserva su edición explícita. Reutilizar la identidad canónica por WhatsApp y permisos existentes, sin crear perfiles por invitación.
- Todos los textos de CTA de Atrio y NexoBet usan negrita: botones, sus estados de espera y enlaces presentados como acción. Conservar etiquetas, colores, iconos y dimensiones accesibles; no aplicar esta regla al contenido de los mensajes. Mantener una hoja compartida para los controles y la adaptación propia de Nexo.
- Los ingresos deben caber en una pantalla en escritorio y celular, adaptando espacios al alto disponible y al modo horizontal. No recortar campos, acciones, errores ni foco ni impedir desplazamiento necesario con teclado virtual o zoom. Conservar autenticación, redirecciones y bloqueo de sesión.
- Fuente compartida de chat y tipografía en Atrio, sincronizada con NexoBet; sus cuatro gateways consumen el mismo widget, con marcas propias. El ajuste del ingreso es propio de cada producto. API2 permanece sin cambios ni despliegue; sin ella no se completa la activación del cliente de prueba.
- Las solicitudes antiguas sin modo de edición explícito sólo completan campos vacíos. Las páginas actualizadas de Mi perfil declaran la edición intencional; una pestaña anterior al despliegue debe recargarse para editar datos existentes. Nexo conserva su guardia de cuenta activa/suspensión también en la nueva operación de completar perfil, sin exponer su función interna.

### NexoBet: sidebar, conexiones y formularios (09/11/2026)

- Sidebar en negrita para superadmin y cliente. Al tocar una sección, mostrar feedback estático inmediato; quitar el texto «Cargando» y la animación del enlace. Conservar las esperas de acciones que requieren respuesta.
- La lista administrativa de implementaciones se presenta como «Conexiones», con una explicación del alta por gerencia y plataforma. Distinguir servicio no disponible de credenciales o gerencia incorrectas, sin modificar el estado persistido ni declarar una conexión verificada.
- El usuario de acceso no es el nombre confirmado de la gerencia. Hasta verificarla, indicarlo explícitamente; luego usar su identificador confirmado hasta disponer de nombre autoritativo. Añadir marcas originales sutiles junto al nombre de plataforma; Multi Skin reúne Ganamos+ y Bet30.
- Alinear campos en tarjetas paralelas considerando el alto de títulos y descripciones; en móvil se apilan. Los regresos llevan flecha y destino explícito, con aspecto de botón.
- Avanzar con componentes reales, contratos simulados y PostgreSQL descartable; agrupar la entrega de integración al programador. Los cambios propios de NexoBet se publican independientemente. Sin despliegue de API2 no se certifican credenciales, activación ni operación financiera real. Este lote no modifica ni publica API2, Panel3, Atrio ni gateways.

### Panel3: configuración inicial y marcas de Extensiones (09/11/2026)

- «Comenzar ya» se ofrece sólo en la sidebar, inmediatamente antes del pie con usuario y logout, también en el menú móvil y colapsado. Reutilizar un solo formulario global y reemplazar el cohete del acceso por un icono de inicio, para distinguirlo de LandingBuilder.
- Al ingresar sin bots configurados, abrir el formulario centrado automáticamente. Consultar el listado autorizado existente, contando también bots pausados; un error o respuesta desconocida no equivale a cero bots. Conservar permisos, avance y reintentos; no crear bots ni cuentas al abrir el aviso. Una cuenta nueva sin bots queda cubierta por la misma condición. No volver a abrir por cada navegación si se cierra durante la visita.
- En Extensiones, «Ya tengo cuenta» de Atrio y LandingBuilder usa la misma variante secundaria que Ver Tracking y Ver gateways. Mostrar «LandingBuilder» todo junto y los SVG originales de ambas marcas, también en los diálogos de vinculación. Conservar proveedores internos, tokens, cuentas y rutas. Entrega local de Panel3, sin publicación ni cambios de API2.

### Contención del texto en columnas (09/11/2026)

- Regla general: ningún texto de una columna puede invadir la siguiente. Permitir saltos de línea y corte de valores largos, acotar bloques interiores y conservar el texto completo; usar desplazamiento dentro de la tabla cuando sea necesario. No solucionar el solapamiento ocultando la explicación.
- Corrección inicial en todas las tablas propias de NexoBet, incluido el estado de Conexiones junto a Último control. Verificar límites geométricos de cada texto con descripciones y usuarios extensos, ambos temas, móvil y escritorio.

### Conexión desde PBAdmin e inventario por administración (09/11/2026)

- Al abrir Atrio o LandingBuilder desde Extensiones de PBAdmin, mostrar el logo original del destino animado y «Conectando con…» durante el ingreso. Evitar la tarjeta genérica anterior, respetar movimiento reducido y ofrecer reintento ante error. Mantener el canje de acceso de un solo uso, cookies, permisos y destinos; no añadir una espera artificial. No enviar el código de ingreso como Referer al cargar el logo.
- Vincular una cuenta existente de LandingBuilder sincroniza los bots de la administración vinculada y conserva los de otras administraciones. Un asesor compartido mantiene ambos inventarios; actualizar o retirar un bot de la administración actual no borra los de otra. Conservar workspaces ARS/PYG, nombres manuales, landings, credenciales y configuración existente. Proteger también actualizaciones concurrentes. No requiere migración de base.
- Extensiones de Panel3 usa un icono de piezas para distinguirlo del cohete de LandingBuilder. El cambio queda local, junto al lote previo de onboarding, para publicación por el programador.
- La instalación automática sin intervención fue una consulta: este lote no cambia invitaciones ni instalación de la PWA.
- Alcance: callbacks privados de PBAdmin en Atrio/Builder e inventario de Builder. NexoBet tiene ingreso propio; el chat, widget, SDK y los cuatro gateways no cambian. API2 permanece sin modificaciones ni publicación. Los cambios locales de otras tareas se excluyen del despliegue.

### Instalación directa de Android para clientes de Atrio y NexoBet (09/11/2026)

- Nueva autorización del usuario: ofrecer el aviso nativo de instalación en Android cuando el navegador lo habilite, desde el CTA de la invitación. Requiere un toque del cliente y la confirmación del navegador; recibir una invitación no abre ni instala automáticamente una app. Mantener el instructivo de Android accesible y el instructivo actual de iOS.
- La invitación con instalación directa muestra «Instalar app» y permite desplegar «Ver instructivo de instalación». Si el navegador no ofrece la opción, conservar la guía completa. Cancelar o fallar el aviso nativo conserva la guía, sin dejar un botón que prometa una opción ya consumida. Un evento que aparece más tarde actualiza el CTA. No duplicar el aviso por toques repetidos ni cerrar una invitación nueva al resolver una anterior.
- Aceptar el aviso no confirma que la app esté instalada. Mantener la confirmación por `appinstalled` o apertura standalone, el estado independiente de push y los recordatorios/reenvíos existentes.
- Fuente única: SDK y presentación de Rey de Ases; sincronizar a Ases del Norte, Ganamos NET y Ganamos+, incluido su Worker. La capa sirve a los chats de Atrio y NexoBet y conserva la selección aislada de backend y la marca del casino. Los componentes del chat y los instructivos del ingreso directo no requieren cambios ni un nuevo deploy de Atrio/NexoBet para recibir este ajuste del host. No crear una PWA de cliente con la identidad del panel de asesores.
- La consulta de asesor compartido se resuelve por lectura del código: el vínculo manual por token permite reutilizar un asesor para varios bots; Extensiones conserva el ámbito de su administración. No se afirma que exista un caso real en las cuentas del usuario. Se conserva la protección del inventario de Builder. Sin cambios de API2, Panel3, finanzas, esquema, cuentas ni credenciales.


### Lote aprobado API2, Panel3 y NexoBet (09/11/2026)

- Autorización expresa: hacer pull preservando cambios locales, implementar el lote acordado, comitear y pushear API2 y Panel3 en sus ramas actuales. Despliegue de API2/Panel3 y migraciones productivas a cargo del programador. No ejecutar operaciones financieras reales.
- El pago único de implementación reutiliza el procesamiento de comprobantes de Suscripciones (OCR, MP, duplicados, bloqueo y acumulación). Compartir el algoritmo existente; conservar sus reglas y los efectos de slots/vencimientos de suscripciones. El efecto específico de implementación sólo habilita la compra, sin slots ni vencimientos. Retirar el validador financiero paralelo.
- Sólo canal Atrio: un asesor usa bots de la administración de su usuario PBAdmin y una combinación única de asesor/plataforma/tipo. Validar nuevas asignaciones y cambios de identidad de manera transaccional; WhatsApp está exento. Conservar la unicidad previa por gerencia operativa, bots pausados y cuentas existentes, sin reasignaciones ni borrados automáticos. Una vinculación manual nueva requiere demostrar la administración mediante Extensiones; NexoBet usa su vínculo de cuenta propio. Builder conserva su inventario de múltiples administraciones.
- NexoBet: carga sin tarjeta, logo cuatro veces mayor y texto debajo, conservando animación, movimiento reducido y ajuste al ancho/alto móvil.
- Panel3: selector de suscripción ordenado alfabéticamente por el nombre mostrado, lupa adyacente y búsqueda por nombre/correo con los mismos permisos. Sidebar «Descargas» pasa a «Premios», conservando ruta y funcionalidad.

### Optimización integral autorizada (09/11/2026)

- La autorización posterior mantiene API2 y Panel3 **sólo en local**: prevalece sobre la autorización de push del lote anterior. No publicar sus ramas ni desplegarlos. No modificar algoritmos de comprobantes, cargas, retiros, saldos o suscripciones.
- Checkpoint previo verificado en `C:/Users/Leo/Desktop/V2/checkpoints/2026-11-09_222409_pre-optimizacion`: diez repositorios, veinte worktrees, bundles y snapshots de trabajo/configuración privada. No incluye una copia de la base productiva; cualquier migración remota requiere respaldo y verificación propios.
- Optimizar ambas entregas (clásico y constructor) para las nueve plantillas. Compartir renderer, imágenes, recursos versionados y medición cuando corresponde; conservar el adaptador de identidad/endpoints del clásico. Toda mejora común debe alcanzar las cuatro familias de gateways, incluido el Worker de Ganamos+.
- Meta Pixel y CAPI son condición de aceptación: no retrasar Pixel, retirar eventos ni perder atribución/deduplicación. Conservar `fbclid`, `fbc`, `fbp`, UTM y `event_id`; no registrar credenciales, nombres ni datos bancarios en diagnósticos.
- Evitar consultas obligatorias de configuración antes de la caché HTML. Versionar/minificar el programa final y estilos, conservar recursos antiguos para HTML ya cacheado y originales de imágenes. No usar precarga de módulos para scripts que no son ESM.
- Chat progresivo: presentar el saludo y el chat utilizable antes de los datos bancarios; incorporar luego la burbuja de carga. Conservar recuperación, persistencia e idempotencia; no crear jugadores antes del nombre y CTA finales. No alterar la asignación de billetera.
- Medir por separado pantalla, CTA, cuenta, ingreso, chat utilizable y billetera lista, con motor, versión, entorno, origen de muestra y correlación de intento. No comparar pruebas sintéticas con tráfico desconocido ni inventar procedencia histórica.
- Pruebas de regresión antes y después, en entornos y fixtures aislados. Producción con una rama estable `main` por repositorio y ramas temporales; no borrar trabajo pendiente ni mezclar cambios ajenos. Los experimentos de anticipación y región se habilitan sólo con evidencia de paridad y medición total.

### Persistencia canónica del CTA de Atrio (10/11/2026)

- El usuario aprobó corregir el guardado, tabla, filtros, métricas, exportación e históricos del CTA de las landings con destino Atrio. Lead usa `estado=lead` y `lead_*`; CompleteRegistration usa `estado=registration` y `registration_*`, incluido su resultado CAPI. El envío conserva el evento elegido desde la configuración publicada y su ID/fecha originales.
- Conservar `contact_event_id/time/payload_raw` como captura del CTA para atribución y deduplicación; no representan una segunda entrega Contact. Su estado CAPI queda vacío en estos casos. Los contadores de reintento de esa captura se conservan como control de la misma entrega, también para CompleteRegistration. No cambiar los disparadores ni preferencias existentes.
- El CTA canónico no prueba un mensaje humano ni un alta exitosa. Las cuentas confirmadas siguen midiéndose mediante `conversion_account_registrations`. Purchase y las operaciones financieras conservan sus reglas e identidades.
- Corregir únicamente capturas de Atrio con envelope v1 e identidad coincidente. Para un `enviado` anterior, exigir payload CAPI con el nombre/ID exactos y respuesta `events_received>0`. Conservar compras posteriores, eventos diferentes, logs originales y campos anteriores en una auditoría privada. La reparación no envía solicitudes a Meta.
- Fuente canónica: receptor y retry worker de Builder; cobertura T7/T8/T9 y los cuatro proveedores. Atrio y los gateways consumen el mismo receptor sin cambios de su código. Revisar NexoBet: su adaptador ya persiste `event_name` por evento; los 24 archivos de marketing 1.2.0 permanecen iguales, por lo que no requiere copia ni despliegue de este ajuste. API2/Panel3 permanecen fuera del lote.
- Evidencia, publicación y reversión: [validación del lote](validation/atrio-cta-canonical-events-20261110.md).

### Reintentos de Meta y espera del número autorizados (10/11/2026)

- Reparar el acceso a la cola canónica de reintentos mediante un índice adicional compatible con Contact, Lead y CompleteRegistration. Conservar el selector, elegibilidad, límites, orden, payloads, identidad de eventos y deduplicación; no cambiar Purchase ni reglas financieras. Construir el índice concurrentemente en la tabla productiva poblada, validar su definición/estado y registrar la migración sin bloquear las escrituras. Conservar el índice anterior y un procedimiento de reversión acotado.
- Registrar fase y código cerrado cuando falla la selección de una cola, sin mensajes SQL libres, detalles, credenciales ni payloads. Validar con servicios ficticios; observar las ejecuciones programadas normales después de publicar, sin reenviar eventos históricos manualmente como prueba.
- Conservar las reglas que eligen el número: uso publicitario, filtros, disponibilidad, gerencias, cuotas y reparto. Este lote no modifica la función Edge `landing-phone`, sus RPC ni API2. El cambio se limita a espera, coordinación de solicitudes, estados de pantalla y diagnóstico.
- Compartir una consulta pendiente por landing entre precarga y CTA. Espera visible de 15 segundos desde el clic; al agotarse, conservar la solicitud en curso y permitir continuar sin lanzar otra simultánea. Una respuesta tardía queda disponible para el próximo clic y no navega ni dispara Pixel automáticamente. Diferenciar demora, error HTTP/red, respuesta inválida y falta real de número. Conservar endpoint, headers, identidad/atribución y reglas de renovación de la asignación, incluido T6 al regresar de WhatsApp.
- Aplicar el resolver común en constructor y clásico, manteniendo compatibilidad con HTML/precargas cacheados. Verificar las nueve plantillas y los destinos Atrio de los cuatro proveedores; no alterar sus rutas de ingreso. Nexo utiliza un resolver propio y el módulo compartido de marketing no cambia; verificar esa exclusión. API2 y Panel3 permanecen exclusivamente locales.
- Trabajar desde checkouts aislados para conservar la tarea simultánea de tipografía. Checkpoint incremental previo: `C:/Users/Leo/Desktop/V2/checkpoints/20261110T144114Z_pre-entry-reliability`; el checkpoint integral anterior permanece intacto.

### Recuperar sesión antes del alta por gerencia (12/11/2026)

- Motivo ratificado por Leo: el enlace genérico identifica el casino pero no una gerencia para crear una cuenta nueva; el enlace `/<agency_id>` permite validar ese destino y ofrecer el alta por nombre sin elegir un bot/asesor por defecto. Ambos pueden recuperar una sesión válida, pero el genérico conserva el ingreso limitado a cuentas ya vinculadas. En el enlace por gerencia se intenta recuperar primero la sesión compatible para reducir la fricción.
- «Ya tengo usuario» se conserva para quien tiene cuenta en la página original del casino, dentro de esa gerencia, pero todavía no la vinculó al gateway, y para quien ya la vinculó pero perdió la sesión. Verificar usuario, contraseña y pertenencia; completar/reutilizar los vínculos internos e iniciar sesión con la misma cuenta de casino, sin crear otra ni reiniciar saldo u operaciones. No reconocer la sesión no prueba que la persona no tenga cuenta. [Motivo y casos del recorrido](validation/gateway-agency-resume-20261112.md#por-qué-elegimos-este-flujo).
- Pedido expreso: implementar y después comitear/pushear. Abrir `/<agency_id>` intenta recuperar primero la sesión del jugador del mismo gateway; si es válida para esa gerencia, proveedor, backend y skin, entra con su cuenta y chat existentes. No usa la sesión de PBAdmin para identificar jugadores.
- Sin sesión recuperable, mostrar el nombre y «Crear usuario», con «Ya tengo usuario. Ingresar» visible. No crear cuentas al abrir el enlace. El ingreso manual conserva la comprobación de credenciales y pertenencia existente; registrar sigue exigiendo una acción explícita y conserva su idempotencia.
- Atrio valida exclusivamente identidades autenticadas enviadas por el gateway, la conexión vigente y el estado de la cuenta mediante endpoints existentes de API2. La recuperación no vincula, reasigna ni provisiona jugadores. Un error no confirma una sesión ni interpreta la cuenta como inexistente; informar y permitir reintentar/ingresar manualmente.
- Mantener el token cifrado de recuperación por origen, prioridad de la cookie vigente, claves anteriores de Rey, aislamiento de skin y backend, y confirmación de la cookie exacta antes de navegar. No exponer claves en URL, logs o almacenamiento público. Incógnito u otro navegador pueden carecer de la sesión anterior.
- Fuente canónica del ingreso: Rey; sincronizar y comprobar los cuatro gateways. Conservar adaptadores de proveedor y el Worker de Ganamos+. Atrio incorpora la validación; NexoBet recibe la adaptación equivalente con transporte y activación propios. Builder sólo cambia sincronizador, pruebas y documentación; SDK y widget permanecen iguales.
- No requiere cambios, migraciones ni despliegue nuevo de API2/Panel3. Autorización de Git para este lote; no ejecutar operaciones reales ni incluir los cambios locales de slots. Publicación y comprobación productiva se registran separadamente de commit/push. Orden futuro: Atrio/NexoBet antes de los gateways, incluido Worker.


### Template 9: logo de Rey de Ases a 1,5× (13/11/2026)

- Pedido confirmado: aumentar sólo el logo de Rey de Ases un 50 % en los motores clásico y constructor. Fuente canónica: `frontend/lib/landing/template9.ts` y CSS compartido de Template 9; clásico recibe el bundle generado.
- Revisar y sincronizar también NexoBet (módulo Builder 1.2.1). La galería y la vista previa siguen el mismo tamaño. Ajustar espacios de Rey en ventanas compactas para mantener formulario, pie y cookies accesibles. Las demás marcas conservan sus medidas.
- Excepciones: los cuatro gateways, Atrio y sus guías no presentan esta landing; no requieren cambios ni publicación. Sin cambios en recursos, configuración guardada, ingreso, Meta, API2/Panel3 o bases de datos. Las páginas legales mantienen su cabecera.
- Validación y publicación por producto: `docs/validation/template9-rey-logo-20261113.md`.


## NexoBet: paleta y Marketing independientes — 14/11/2026

El usuario pide la paleta de Builder y sus vistas de galería/editor (Template 8 y 9), Funnel/Tabla reducida/Estadísticas y formulario/modal Meta, adaptados a NexoBet, solo Atrio y ARS por ahora. Ratifica explícitamente que JAMÁS se cruzan datos entre NexoBet, Builder y Atrio. Se comparte código versionado, no bases, cuentas, sesiones, tokens ni conversiones. Nexo publica imágenes únicamente en su propio almacenamiento. Se extrae el renderer HTML puro de Template 8 como módulo canónico reutilizable; Builder conserva su salida y runtime existentes (seis pruebas Template 8 aprobadas). No cambia el ingreso, SDK ni configuración pública de los cuatro gateways; no requiere publicarlos por este refactor. Fuente canónica versionada para NexoBet; este refactor conserva la salida de Builder y no requiere un despliegue nuevo de su panel. Guía de Nexo en ../NexoBet/docs/UI_UX.md.

### Ingreso configurable por landing — ampliación aprobada el 14/11/2026

Leo confirmó incluir el control en el editor de cada landing de Builder y NexoBet: ingreso directo, o credenciales + Continuar + ingreso automático tras X segundos (1–60). Nuevas en directo; las antiguas sin política persistida conservan el respaldo global de Atrio/Nexo, sin convertirlas al guardar otros campos. El borrador no modifica la versión pública. La política publicada y autorizada viaja con el handoff autenticado, ligada a ese pase y origen; no confiar en valores del navegador ni agregar una consulta de configuración al recorrido. Mantener identidad, sesión confirmada, atribución y deduplicación. Adaptar clásico/constructor y los cuatro gateways, incluido Worker, con lectores compatibles antes de los nuevos productores.

La barra debe tener estética propia y coherencia de marca entre pantallas: degradado discreto, etapas Cuenta · Acceso · Chat, geometría y tipografía estables, movimiento reducido, sin porcentaje ficticio ni pausas añadidas. La UI/UX de gateways aprobada previamente se conserva como base. Estas decisiones autorizan implementación; publicación y comprobaciones se acreditan por separado en la evidencia del lote.

### Motor Gateway y comparación del recorrido — 14/11/2026

Leo autorizó sumar Gateway como tercer motor optativo para Templates 7 y 9 con destino Atrio, conservando Clásico y Constructor. Builder sigue siendo el editor y dueño de sus datos; publica el formulario bajo `/l/{slug}` del gateway configurado. Nexo conserva su base, publicación y adaptadores propios; su alcance actual es Template 9 y usa `/l/nexobet/{slug}` para evitar colisiones. Builder reserva el nombre `nexobet` sólo en este motor. No se elige backend mediante cookies, parámetros libres ni prueba de bases alternativas.

Reutilizar renderer, identidad, atribución, Pixel/CAPI y conversiones. Gateway requiere contexto firmado entre servidores, host/proveedor/skin/configuración vigente exactos y operaciones permitidas explícitamente. La sesión del casino no se reenvía a Builder. Documento público sin identidad con propagación máxima de 15 segundos; APIs sin caché. No cambiar automáticamente los motores de campañas existentes ni prometer una mejora sin medir el recorrido completo.

La presentación de ingreso se decide por landing. Se retira el control global visible de Atrio/Nexo y se comprueba que el modo directo no agregue un CTA de confirmación. Se preservan los formatos antiguos de handoff necesarios para compatibilidad; no se confía en una política enviada libremente desde el navegador. Las cuentas, saldos, comprobantes, conciliación y reglas financieras permanecen fuera del lote.

Comparar los tres motores por proveedor y separar muestras nuevas/recurrentes, regiones y componentes. Un ensayo regional sin mejora consistente no se publica. Las pruebas y despliegues se registran por producto y por los cuatro gateways, incluido Ganamos+ Worker. [Contrato y validación de Builder/Clásico](validation/gateway-engine-20261114.md).

El lote queda delimitado por once puntos: checkpoint y referencia Clásico/Constructor; tercer motor Gateway T7/T9; ruta pública en el gateway sin migrar el editor; reutilización de render/recursos/formulario/preparación/progreso; paridad de identidad, sesión y tracking; piloto Ganamos NET T9 y extensión a los cuatro gateways/Worker y Nexo T9; revisión de esperas por proveedor; ensayo regional del alta clásica; medición sintética de consultas/transferencia/concurrencia; pruebas, publicación y UX por producto; retiro del control global y política explícita directa en las tres landings de prueba. El detalle y las mediciones se conservan en `../internal-chat/docs/validation/gateway-engine-20261114.md` (durante el trabajo, su checkout aislado homónimo).

Se conserva la UI/UX aprobada, la secuencia chat utilizable → bienvenida → datos bancarios y Subir comprobante operativo, y los controles de autorización y reintento. Gateway para Template 8, sustituir el iframe del chat, polling fijo, mover bases, finanzas/API2/Panel3 y compartir datos entre productos quedan fuera. El namespace Nexo `/l/nexobet/{slug}` es una decisión de implementación para aislar nombres y backend; no cambia el namespace Builder aprobado. El ensayo São Paulo no mostró una mejora consistente y no se incorpora a la publicación.

### Optimización de recursos y arranque autorizada — 16/11/2026

Leo autoriza implementar las cuatro líneas pendientes conservando la UI/UX aprobada y los motores actuales de las landings. Compartir los programas públicos versionados y logos desde el CDN propio del publicador, sin datos privados ni cruce de productos; las APIs/identidad y el colector EBP mantienen sus rutas autorizadas. Preservar las URLs anteriores para HTML ya cacheado. Separar carga de renderizado/handlers y del módulo privado de credenciales que sólo necesita la bienvenida directa. Nexo puede ejecutar en paralelo conexión/píxel tras autorizar al propietario, conservando filtros y respuestas. No se cachean permisos ni se crean cuentas antes del CTA.

Comparar los estados de caché reales y el arranque con pruebas acotadas, sin atribuir toda variación de DNS/servidor al cambio de código. La revisión de login/banco por proveedor no autoriza alterar APIs, motores financieros ni omitir la confirmación de la cookie. Mantener Clásico y la región actuales. La consulta sobre `/n/` para Nexo no autoriza implementarlo; sigue `/l/nexobet/{slug}`. Resultado y publicaciones: `../internal-chat-gateway-engine-20261114/docs/validation/entry-followup-20261116.md`.

### Recuperación y paridad de los accesos por gerencia — 16/11/2026

Leo solicita restaurar la recuperación de sesión en todos los gateways, incluida Ganamos+ Worker, y exige conservar la UI/UX aprobada también al entrar por gerencia. Se confirma la ausencia del intento en los HTML públicos de Ases, NET y Ganamos+. Restaurar la implementación autorizada y sus validaciones; no reasignar cuentas ni retirar el bloqueo de vinculación incompatible. Mantener login como alternativa cuando no hay sesión y destacar Crear cuenta, con textos blancos y contraste.

Ganamos+ adopta el login de NET, con su wordmark y paleta; la pica permanece como icono de instalación. Declarar manifest/Apple/favicon en los HTML del acceso, pintar el fondo de marca del login en áreas seguras y utilizar el fondo del casino después del ingreso (Ases #101114). Conservar chat, modales, teclado, footer, temporizadores, SDK y adaptadores de los cuatro, también con NexoBet.

Sincronizar fuentes y ejecutar pruebas contra los worktrees candidatos explícitos, incluido resolveDir y sus assets, evitando validar otra copia. La barra compartida comienza al enviar el formulario. No se prometen tiempos nuevos de primera vinculación ni se omiten validaciones; las mejoras de API2 siguen pendientes del programador. Sin migraciones, cambios de datos reales ni reglas financieras. UX-029 y validación: ../../internal-chat-gateway-engine-20261114/docs/validation/agency-recovery-ui-20261116.md. Commit, candidato y publicación pública son estados separados y se registran al cierre.

## Seguimiento de regresiones de teclado e ingreso — 16/11/2026

Al enfocar y volver a enfocar la escritura, el chat debe permanecer entre la zona segura superior y el teclado en iPhone y Android, navegador y app instalada. El padre del iframe administra su geometría con VisualViewport; el historial se desplaza dentro del panel. No cambia la UI aprobada. Aplicación común a los cuatro gateways, Ganamos+ Worker y ambos productos de chat.

La recuperación usa el acceso persistente del recorrido existente y la ruta registrada v1 de API2. No se permite cambiar de cuenta o gerencia durante una recuperación. Se retira el CTA de reintentar recuperación; ante un fallo permanece el ingreso manual.

El progreso es indicativo: arranca cerca de 70 %, llega a 90 % en aproximadamente 1,4 s y sólo completa al confirmar que el chat es utilizable. Conserva logos, paleta, etapas, tracking y confirmaciones existentes. Las transiciones entre documentos continúan desde 90 %.

## Fluidez visual del recorrido — 16/11/2026

Leo confirma corregida la recuperación de Ases y pide conservarla. Autoriza: integrar los extremos del degradado de login con sus zonas seguras; mantener el color del casino desde el primer ingreso por gerencia (Ases gris #101114), incluso con chat abierto; acompañar el teclado desde el primer desplazamiento sin salto de umbral ni rebote; barra de 9 px y avance continuo desacelerado, sin demoras artificiales y completando sólo con la confirmación existente. Revisar los cuatro gateways y Worker, además de los renderizadores Builder/Clásico/Nexo. Se conservan UI restante, branding, eventos, sesiones, redirecciones y finanzas. Sustituye el arranque instantáneo de la barra en 70 %.

Checkpoint limpio de nueve worktrees: ../.checkpoints/visual-smoothing-20261116-214246/manifest.json. Alcance y evidencia en ../../internal-chat-gateway-engine-20261114/docs/validation/visual-flow-20261116.md.

### Recuperación independiente por gerencia (18/11/2026)

Un navegador puede mantener cuentas de varias gerencias del mismo casino. Al volver a un enlace, recuperar la cuenta de ese destino tras verificar su sesión y su vínculo vigente con la gerencia, asesor, proveedor, backend y skin. Los ingresos por template y por enlace recuerdan la misma cuenta. Con varias cuentas conocidas en un destino o sin una sesión verificable, ofrecer ingreso con credenciales y creación explícita. Conservar la compatibilidad con sesiones anteriores y el cierre de sesión. Este criterio se aplica a los cuatro gateways y al Worker de Ganamos+.

Al reabrir un template, la landing comprueba su asignación y la cuenta existente de ese navegador por el circuito de recuperación propio. Un ingreso reciente en otro enlace del mismo casino no acredita la cuenta de ese template. El retorno conserva la URL autorizada de la landing y su atribución.

Si dos landings del mismo casino comparten navegador, cada una comprueba en qué landing se dio de alta la cuenta y qué gerencias siguen habilitadas para ese enlace. Un registro de visita por sí solo no prueba un alta. Una landing nueva para ese cliente muestra el formulario. Al volver a la landing de origen, recupera su cuenta y conversación si el vínculo sigue vigente.

Para verificar este recorrido en futuras entregas de ingreso, ejecutar `npm run test:gateway-journeys` desde `frontend`. La prueba usa el mismo navegador para crear una cuenta en A, abrir por primera vez B y volver a A. La suite de PostgreSQL de Atrio (`tests/builder-manager-database.test.mjs`) verifica también la elección de gerencia cuando ya existe una visita incorrecta en B.

### Alta desde Template 7 y Template 9 (18/11/2026)

Las landings nuevas de estos dos templates se crean con «Mostrar credenciales» activo. La elección sigue siendo editable. Cada landing existente conserva su configuración publicada, incluido el ingreso directo.

Al enviar el nombre se bloquea el formulario y aparece «Creando tu cuenta…» con progreso animado. En el modo de credenciales, el alta confirmada permite completar esa barra y mostrar «¡Cuenta creada!», usuario, clave y «Continuar a mi cuenta» juntos. El gateway prepara en paralelo la sesión de esa misma cuenta. Un clic temprano espera el resultado y continúa automáticamente cuando la sesión está confirmada. Un clic posterior entra enseguida. Se respeta el plazo de ingreso automático configurado.

Esta presentación corresponde al alta por landing. La recuperación verifica la cuenta y el asesor del destino y conserva su ingreso directo. Medimos desde el envío del nombre hasta las credenciales y desde «Continuar» hasta que el chat permite escribir y enviar. Los datos bancarios se pueden completar después.

### Credenciales y regreso por landing y gerencia (19/11/2026)

En un enlace de gerencia, «No tengo usuario. Crear cuenta» presenta el usuario y la clave juntos en cuanto el alta queda confirmada. «Continuar a mi cuenta» puede tocarse mientras se prepara la sesión. El primer clic espera la confirmación y abre el casino con el chat del asesor correspondiente.

Al reconocer una cuenta de ese destino, el ingreso por gerencia y los templates 7 y 9 con credenciales muestran «¡Hola de nuevo, {usuario}!» y «Acceder a mi cuenta». La preparación empieza en paralelo y se espera el clic. Se respeta el modo directo de las landings configuradas así. Se conserva la elección manual en caso de ambigüedad y el cierre explícito de sesión. Una cuenta de otra gerencia sigue teniendo su propio acceso.

Este criterio actualiza el regreso directo descrito el 18/11. Abarca Rey de Ases, Ases del Norte, Ganamos NET y Ganamos+, incluido su Worker, tanto para los recorridos de Atrio como para los disponibles en NexoBet.

### Espera del alta y saludo al volver (19/11/2026)

En el modo de credenciales de los templates 7 y 9 y en el alta de gerencia, desde el envío del nombre hasta la confirmación del alta se muestra «Creando tu cuenta…» con una barra simple. Al cruzar al dominio del casino continúa ese mismo mensaje. Las etapas «Cuenta · Acceso · Chat» quedan fuera de esa espera.

Al volver, se ve el logo mientras se comprueba la cuenta de ese destino. Si la verificación supera 300 ms puede aparecer «Verificando tu cuenta…». En cuanto se confirma el usuario del casino se muestra «¡Hola de nuevo, {usuario}!» con el saludo y los signos blancos y el usuario en el color de la marca. «Acceder a mi cuenta» deja avanzar en cuanto esté preparada la sesión. El ingreso directo conserva el recorrido configurado.

### Feedback al ingresar y abrir el chat (19/11/2026)

Al tocar «Continuar a mi cuenta», «Acceder a mi cuenta» o «Ingresar» con usuario y contraseña en la gerencia, el mismo botón muestra «Ingresando a tu cuenta…» y un indicador mientras se confirma la sesión. Un clic basta. Si la confirmación falla, el cliente ve la explicación y puede volver a intentar.

Al abrir el casino con el chat, el gateway muestra su logo y «Conectando con tu asesor…» hasta que el chat esté listo para mostrarse. La barra simple sigue acompañando la creación del usuario hasta que se muestran las credenciales. Las etapas «Cuenta · Acceso · Chat» se retiran del tramo posterior al clic.

Los pases desde una landing al gateway conservan el modo de ingreso firmado al navegar o reintentar. La pantalla genérica de ingreso y la espera para verificar una cuenta también usan el texto de su etapa, sin las etiquetas «Cuenta · Acceso · Chat». El modo directo sigue entrando automáticamente.

### Regreso por landing tras la baja de un asesor (19/11/2026)

La baja de un asesor en Atrio se refleja en el directorio de Builder mediante el aviso inmediato y la reconciliación periódica. La cuenta de un cliente cuyo asesor sigue vigente debe recuperar la misma gerencia y conversación aunque otro asesor de su administración haya sido eliminado. Si se dio de baja su propio asesor y se reconoce ese acceso, se muestra «Tu acceso está temporalmente fuera de servicio.». No se crea una cuenta ni se reasigna el chat a otro asesor. El mismo criterio rige para el motor clásico y el constructor.

En Panel3, **Extensiones → Mis Apps** permite archivar una tarjeta pausada y recuperarla desde «Ver archivadas». Archivar solo afecta el listado. Si después se restablece una vinculación operativa entre la gerencia, su bot y un asesor válido, la misma tarjeta vuelve automáticamente con su URL original.

En **Usuarios y Roles**, un administrador puede consultar sus usuarios directos y los de las administraciones hijas que gestiona. El listado identifica la administración de cada usuario. La visibilidad del listado conserva las reglas vigentes para editar usuarios y permisos.

### Directorio de Redirección y advertencias de PBAdmin (19/11/2026)

Redirección y el editor excluyen las bajas confirmadas de Atrio, incluso si la pestaña estaba abierta al eliminar al asesor. Los asesores vigentes que aún esperan un bot siguen visibles. Una consulta fallida conserva los vínculos para reintentar.

La tarjeta de LandingBuilder en Panel3 omite el aviso por un bot inactivo cuando Atrio confirma la baja de su asesor. Un bot activo sin asesor válido requiere revisión e identifica su bot y gerencia dentro de la administración. La revisión de los vínculos se actualiza en la auditoría de 15 minutos, incluso si el inventario de PBAdmin sigue igual. Una falla de conexión conserva el último estado confirmado.

### Textos de etapa y logo de la landing Ganamos+ (19/11/2026)

En las pantallas oscuras de Rey de Ases, Ases del Norte, Ganamos NET y Ganamos+, los textos de etapa se leen en blanco. «Creando tu cuenta…», «Verificando tu cuenta…» y los mensajes de ingreso y conexión mantienen la misma tipografía al pasar de la landing al gateway y al abrir el chat. El saludo «¡Hola de nuevo, {usuario}!» mantiene el nombre de usuario en el color del casino. El logo de Ases del Norte se integra sobre el fondo con transparencia.

Las landings T7 y T9 de Ganamos+ usan el mismo logo de GANAMOS que Ganamos NET donde la landing muestra la marca automática. En T7 se respeta el logo que haya cargado el cliente en el formulario. La identidad del casino y sus íconos de aplicación siguen asociados a la skin elegida.

### Ases del Norte en gris oscuro y blanco (19/11/2026)

Leo elige una base gris oscuro y blanco para Template 9 y el gateway de Ases del Norte. El texto de los botones y los estados de ingreso se leen en blanco. El fondo del botón es gris también al pasar el puntero. La página, las zonas seguras y la barra del navegador parten del gris del casino `#101114`. La barra de progreso usa un degradado gris y blanco. El saludo conserva el formato «¡Hola de nuevo, {usuario}!». Se conserva el logo transparente y su proporción.

Esta decisión sustituye la paleta azul del 5 de noviembre. Se aplica al constructor, al motor clásico, al renderer y editor de NexoBet y a las pantallas propias del gateway, incluido el ingreso de gerencia. El casino conserva su diseño y el chat respeta la plantilla elegida por el asesor. Las demás marcas mantienen sus colores.

### Interacciones del chat de gateway

Las estadísticas deben permitir ver, para una landing en circulación, cuántos clientes tocan los chips, «Copiar CBU» o el botón para subir un comprobante. Abrir el selector de archivos cuenta como interacción aunque el cliente lo cierre. La entrega del comprobante se distingue del clic inicial. Las métricas usan la atribución comprobada de la entrada y categorías de acción. Los datos bancarios, nombres de archivos y contenido del chat quedan fuera de estos eventos.

## Instalaci?n, Inbox y eventos de Meta ? 25/11/2026

ViewContent se habilita por p?xel para visitas actuales de Meta Ads en landings de Atrio; Pixel y CAPI conservan el mismo identificador una vez por sesi?n y landing. InitiateCheckout corresponde a un alta nueva confirmada y se env?a por servidor una vez por cuenta. Ambos interruptores arrancan apagados. Purchase conserva su origen actual. El historial guarda resultados de env?os nuevos sin reprocesar compras hist?ricas.

Atrio y NexoBet comparten los filtros del Inbox y las preferencias de instalaci?n. El bloqueo opcional difiere la primera tarjeta bancaria y est? apagado por defecto. La difusi?n de texto y promociones se limita a suscripciones push activas. La bandeja inicial usa solicitudes manuales de carga. Los hitos de retiro se muestran cuando la operaci?n correspondiente est? confirmada.


### Retiro en el chat y medición de ingreso (26/11/2026, local)

El chip Retirar abre el formulario dentro del historial del jugador en Atrio y NexoBet. La consulta firmada toma el saldo y el mínimo de la cuenta y gerencia asociadas al chat. El formulario acepta CBU o CVU. La solicitud usa el envío y los estados del circuito vigente.

El recorrido de preparación distingue credenciales visibles, clic en Continuar, acceso preparado y sesión confirmada. La medición compartida llega a los cuatro gateways, al Worker de Ganamos+ y a los colectores de Builder, Clásico y NexoBet. Las fases de creación se trasladan mediante tiempos numéricos permitidos. El alta evita repetir la consulta de destino y la validación de gerencia consulta en paralelo dos fuentes antes de comprobar su coincidencia.

### Hitos de WhatsApp y Meta CAPI (26/11/2026)

En Builder, el primer mensaje atribuido, la solicitud de usuario y la primera entrega de una cuenta nueva son hitos independientes. Cada píxel puede asignar Lead, CompleteRegistration o InitiateCheckout a un hito, con un uso por evento y la opción de desactivarlo. Las configuraciones existentes conservan su envío previo hasta editar la asignación. Las estadísticas conservan la conversación iniciada como base del porcentaje de primera carga y el alta confirmada como evidencia de cuenta creada.

API2 envía FIRST_CUSTOMER_MESSAGE, PLAYER_USERNAME y WHATSAPP_ACCOUNT_CREATED al receptor de Builder. Los receptores personalizados conservan su contrato. Builder también acepta los nombres anteriores. La entrega de Full Carga se vincula al pedido original y requiere confirmación del canal. La integración usa claves de webhook derivadas de la configuración existente. PageView, ViewContent, Contact, Purchase y las recompras mantienen sus recorridos; Atrio y NexoBet conservan sus asignaciones y servicios.

### Recordatorios de escritorio en Atrio y NexoBet (26/11/2026)

La instalación del panel se ofrece automáticamente solo en dispositivos móviles. La activación de notificaciones y la conexión de Telegram conservan los controles de Configuración.

### Ingreso de Template 9 con un asesor único (29/11/2026)

En una landing con un solo asesor elegible, adelantar la preparación del destino mientras el jugador completa el formulario. El servidor comprueba al enviar que la cuenta, la gerencia y el asesor correspondan a ese ingreso. Los datos privados siguen asociados a la sesión. Las optimizaciones comunes cubren los cuatro gateways y sus motores correspondientes.

Leo eligió una exhibición de credenciales de **2 segundos solo para Denis**. El cambio se publicó el 29/11/2026 a las 22:15, hora argentina. El jugador puede copiar la cuenta o tocar Continuar mientras el casino prepara el acceso. Para medir el impacto se toma el tiempo desde el clic hasta poder escribir en el mismo chat. [Mediciones y condiciones de la comparación](optimization/template9-chateamos-20261129.html).

### Ingreso de cuentas nuevas de Denis (29/11/2026)

Denis muestra las credenciales de cada alta y espera siempre que el jugador toque «Continuar». La preparación del acceso puede comenzar apenas se crea la cuenta. El modo se elige por landing y distingue la espera del toque del ingreso automático con temporizador.

Para medir el recorrido completo, el punto final requiere la sesión del casino confirmada, el chat utilizable y el botón «Copiar CBU» de la tarjeta vigente visible y habilitado. El informe conserva por separado el tiempo que el jugador dedica a completar el formulario y a leer las credenciales. La cuenta bancaria pública de PBAdmin se lee desde la configuración de Panel3. El mínimo y las instrucciones siguen correspondiendo a cada gerencia y asesor.

### Cambios de cuenta de PBAdmin Wallet en el chat (30/11/2026)

Al guardar una modificación de la cuenta para jugadores en Panel3, API2 comunica los nuevos datos a Atrio y a NexoBet. Las tarjetas de esa billetera enviadas en las últimas 24 horas deben mostrar los datos vigentes, también en las conversaciones abiertas. El jugador que toque «Copiar CBU» o «Copiar alias» debe obtener el valor vigente para su cuenta y gerencia. Las billeteras propias de cada asesor o proveedor conservan sus datos. El guardado inicia la actualización y las entregas pendientes se pueden reintentar.

La restricción de agregar triggers aplica exclusivamente a API2 (MySQL). En Atrio y NexoBet se pueden usar triggers de PostgreSQL cuando aporten una ventaja concreta. Para este flujo, API2 registra el cambio en la misma transacción que guarda la configuración y cada chat aplica la revisión recibida mediante una llamada explícita.


### Pase al navegador y prioridad del chat (30/11/2026)

Cuando la landing está configurada para esperar «Continuar», la sesión del casino y el pase pueden prepararse mientras el jugador lee las credenciales. Si toca antes de que termine la preparación, se conserva ese toque para la cuenta y el chat que acaba de abrir. Si Android requiere un nuevo gesto para abrir el navegador, se ofrece «Abrir en el navegador» junto a «Continuar acá».

En iPhone, desde Facebook o Instagram, la guía señala el menú ··· y explica cómo elegir «Abrir en el navegador». Se puede copiar el enlace temporal o continuar en el navegador interno. Cuando la salida se inicia desde la guía para subir un comprobante, el navegador de destino vuelve a mostrar esa guía en el mismo chat. La llegada se registra cuando la sesión se canjeó correctamente en el navegador externo y el chat ya se puede usar.

En los cuatro gateways, al ingresar con el chat abierto se priorizan el chat y los datos bancarios. El casino comienza a cargar cuando está lista la tarjeta o al minimizar el chat. Si el chat tarda en responder, el casino arranca igualmente.

### Formulario y diagnóstico de Template 9 (30/11/2026)

En Builder, Landing Clásica y la landing nativa de NexoBet, al tocar el botón con el nombre vacío se enfoca ese campo. Con un nombre válido, la tecla «Ir» y el botón envían el mismo formulario. El teclado debe dejar accesible el botón y un doble toque debe producir una sola solicitud.

El diagnóstico de acceso distingue una cuenta lista sin chat de una cuenta que espera «Continuar». Para las nuevas muestras guarda la familia del navegador y el dispositivo del clic. Los comprobantes que tienen una confirmación vinculada se distinguen de los que aún necesitan conciliación. Los [informes de salud del recorrido](../scripts/FUNNEL-HEALTH.md) se consultan con la ventana y el alcance elegidos.

### Pruebas privadas, acreditación e invitaciones (30/11/2026)

La selección de un asesor Full Carga para una landing de Atrio es exclusiva. Las landings de MKT pueden distribuir entre varios asesores. Los experimentos del editor de Atrio se habilitan para la cuenta de prueba de Leo. El formulario simplificado, la tarjeta bancaria junto a las credenciales y el botón experimental de Safari se evalúan por visita. El modo de ingreso de cada landing sigue controlando su presentación. El casino y el chat pueden prepararse mientras se muestran las credenciales.

Si falla la salida al navegador externo, el jugador puede seguir en el actual y volver a intentar desde el chat. En los cuatro gateways, una imagen o un PDF compartidos desde Android se asocian al chat autorizado y se confirma una vez el envío. Al cambiar la cuenta de PBAdmin Wallet debe evitarse copiar un dato vencido.

Tras la confirmación del casino se avisa de la acreditación sin aguardar una consulta posterior de saldo para el bono. Al ofrecer instalación, push o referidos debe mediar una acción del jugador entre dos invitaciones. Para instalación y push se prefieren finales de flujo como una carga confirmada o un retiro pagado. Para incidentes del recorrido se usa el Telegram del propietario en Builder; para un comprobante concreto, el del asesor responsable.

[Implementación, cobertura y pruebas pendientes](validation/LOTE_T9_20261130.md).

### Salida al navegador según el modo de ingreso (01/12/2026)

En el modo manual de Denis se preparan y verifican la cuenta y la sesión mientras el jugador lee. El toque en «Continuar» mantiene el pase de esa misma cuenta. En el modo con segundos, Facebook e Instagram ofrecen «Abrir en el navegador» durante la presentación. En dispositivos compatibles, al vencer el plazo el ingreso sigue su curso. En modo directo el chat abre enseguida y permite salir al navegador desde su cabecera. Cuando se identifica una incompatibilidad conocida del lobby se ofrece el pase antes de cargarlo. La primera regla cubre Ganamos NET en Android con Chromium anterior a 80 dentro de Meta. Para agregar otro proveedor se requiere evidencia de su incompatibilidad.

### Tracking por landing y envíos por servidor (30/11/2026)

En Tracking se muestra primero «Enviar ViewContent por Pixel» y después el switch del CTA. En WhatsApp el CTA envía Contact por Pixel. En las plantillas Atrio se conserva la elección ya disponible. Integraciones → Meta CAPI controla el envío de ViewContent por servidor. Ambos transportes verifican la evidencia de la visita actual y comparten el identificador de la sesión. La migración conserva en cada landing los envíos por Pixel que ya estaban habilitados. Landing Clásica y Gateway leen la misma configuración de Builder. NexoBet usa el mismo orden y su propia base, con sus plantillas Atrio.

### Pase desde WhatsApp y Telegram (01/12/2026)

Los cuatro gateways reutilizan el pase del navegador cuando WhatsApp o Telegram identifican su navegador interno móvil. El pase conserva la sesión y el chat. En Android se ofrece la apertura externa desde el toque. En iPhone se ofrece la guía del menú, la copia del enlace temporal y «Continuar acá». La flecha hacia los tres puntos corresponde a Facebook e Instagram. Cuando la aplicación no expone una señal propia, el acceso habitual sigue disponible.

En iOS 17 o superior, Template 9 y los enlaces de gerencia usan el mismo pase a Safari cuando reconocen un navegador interno. Se prepara mientras el jugador ve la cuenta. Si está listo, el mismo toque en «Continuar» o «Acceder a mi cuenta» intenta abrir Safari. Si el pase termina de prepararse después del toque o se pierde la activación, se ofrece «Abrir en Safari». Se conserva la guía, la copia y «Continuar acá». En Template 9 se habilita desde el experimento privado de la landing. La prueba en iPhone debe confirmar aplicación por aplicación la misma cuenta y el mismo chat.

El ingreso manual de Ganamos+ y las demás skins de Multi Skin recupera sólo una cuenta ya vinculada al chat y al asesor de la gerencia elegida. API2 confirma la pertenencia con la API del proveedor y devuelve la identidad existente por el circuito privado. El gateway valida la clave con el mismo login que usa «Continuar» y establece la sesión a partir de ese resultado. Atrio y NexoBet anuncian este recorrido al gateway cuando API2 confirma que lo admite. Así pueden publicar el pase al navegador y mantener el login anterior hasta que se despliegue API2. El cambio no requiere migraciones ni variables de entorno.

Al continuar después de crear una cuenta desde un enlace de gerencia, los cuatro gateways abren el chat con la tarjeta bancaria igual que Template 9, tanto al pasar al navegador externo como al seguir en el actual. El chat determina si la cuenta tiene datos bancarios disponibles. Atrio y NexoBet muestran «Copiar CBU» y «Copiar alias» juntos, con cada etiqueta en una sola línea.

La guía de Safari se muestra cerca del margen superior seguro, con una flecha animada hacia el menú en Facebook e Instagram. Al entrar para cargar, el casino espera la señal de la tarjeta bancaria, su indisponibilidad confirmada o que el jugador minimice el chat. Si la conexión no llega a ese punto, el casino arranca después de 12 segundos.

### Preparación compartida del alta por gerencia (01/12/2026)

El alta de los cuatro gateways comparte con Template 9 el aprovisionamiento bajo el asesor autorizado y el preparador privado de chat. Al enfocar el nombre se adelantan los recursos públicos del chat. Una vez vinculada la cuenta exacta, se prepara el chat mientras se muestran las credenciales. La sesión y el pase al navegador se preparan antes de «Continuar» y la apertura conserva el alcance de gerencia, proveedor y cuenta. Los datos de carga siguen saliendo del flujo visible y vigente de Atrio o NexoBet.

En los enlaces de gerencia, la primera pantalla de cada marca define la posición y el tamaño de la tarjeta, el logo y el botón principal. La espera de alta muestra el progreso en el lugar del botón. Al crear la cuenta, el título conserva su escala, el check ocupa el subtítulo y las credenciales usan la zona de campos con sus botones Copiar. Continuar usa el mismo espacio, con verde y un halo suave. El saludo de regreso conserva el mismo marco y el enlace con referido mantiene sus campos propios.

Las credenciales de una cuenta nueva se pueden copiar enseguida. «Continuar» acepta el primer toque a partir de los 400 ms para evitar que un segundo toque sobre el botón de alta salte la pantalla. Los botones Copiar tienen un contorno más compacto y mantienen un área táctil de 44 px de alto. La reserva de espacio se activa al iniciar JavaScript.

Las mediciones del alta por gerencia son independientes del embudo de las landings y de Meta. Se registran en Atrio o NexoBet al quedar utilizable el chat y al habilitarse «Copiar CBU». El cliente de cada gateway deriva el origen de sus mensajes del mismo identificador de aplicación que el chat espera en la sesión. Las marcas de tiempos y de llegada al navegador externo usan ese origen. La prueba de cada marca exige que el chat acepte ese identificador y reciba ambas marcas del mismo recorrido. [Consulta de mediciones y pruebas](validation/LOTE_T9_20261130.md#mediciones-de-altas-por-gerencia).

### Presentación del pase a Safari y del perfil (01/12/2026)

Si el toque del jugador puede abrir Safari, se intenta la apertura sin montar la guía web. Cuando la app devuelve el foco o el jugador vuelve a la página tras una apertura fallida, la guía ofrece el menú, el enlace temporal y «Continuar acá». Si el navegador interno no comunica el cierre del aviso nativo, la acción «Ver cómo abrir en Safari» aparece cuando el jugador vuelve a tocar la página y la guía todavía está cerrada. La misma regla se aplica al ingreso por gerencia y desde landings. Se mantiene una sola sesión para el pase y la alternativa interna.

En los cuatro gateways la guía usa la tarjeta, insignia, pasos y botones de instalación. Ganamos NET y Ganamos+ comparten su paleta. Rey de Ases, Ases del Norte y las demás skins usan su marca. Los logos de transición conservan sus recursos transparentes y el brillo se pinta en el fondo. En Android, el aviso «Abriendo tu cuenta en el navegador» usa la misma tarjeta de instalación y un fondo desenfocado. La tarjeta se centra en la pantalla y tiene más espacio vertical. Su contenido admite desplazamiento si la pantalla es baja. Desde landings y enlaces de gerencia conserva el botón principal para abrir el navegador y la opción de continuar en la app actual. El estilo se carga al abrir el aviso sin demorar el intento de salida.

El perfil del jugador abre dentro del marco ya visible del chat. En Atrio, NexoBet y sus gateways, el chat permanece detrás con desenfoque y el formulario queda enfocado.

### Instalación al minimizar y tarjeta de carga anticipada (02/12/2026)

Los cuatro gateways aplican la misma regla para entradas por landing y por gerencia. En móvil, al minimizar el chat, la invitación para instalar espera cuatro segundos con el lobby libre de avisos, incluida la confirmación de mayoría de edad. Si hay un aviso abierto, el plazo se cuenta desde que cierra. Se conserva el intervalo de treinta minutos entre avisos automáticos. La invitación corresponde a la web móvil cuando la app aún puede instalarse.

Atrio y NexoBet anticipan la validación de la última tarjeta de PBAdmin Wallet para la conversación abierta. Si coincide la cuenta y la revisión de la tarjeta, al tocar «Cargar» en el chat embebido se muestra de inmediato y el registro del toque continúa en segundo plano. «Copiar CBU» y «Copiar alias» toman de la tarjeta visible la misma revisión confirmada por API2, durante un máximo de 60 segundos. Si el chat se oculta, pierde conexión, cambia la tarjeta o vence la confirmación, se verifica antes de copiar hasta que el chat vuelva a tener una revisión confirmada. Una actualización de CBU o alias cambia los datos visibles y lo que copian los botones. La confirmación de copia depende del portapapeles.

### Chat en el lobby e instalación en Android (02/12/2026)

En el acceso por landing y por gerencia, el chat y su burbuja se muestran en el inicio del casino. Al abrir un juego se ocultan y se cancela cualquier invitación automática pendiente. Al volver al inicio se recupera la misma conversación. La decisión usa la página visible del casino, incluso cuando la dirección exterior conserva `/entry`.

La invitación propia para instalar en Android va centrada. Mientras Chrome muestra su confirmación nativa se oculta la guía del gateway. Si el jugador necesita los pasos manuales, la guía de Android indica el menú ⋮ y la opción de instalación o de agregar a la pantalla principal.

En el pase a Safari, «Continuar» puede aprovechar un toque real todavía activo aunque el pase haya terminado de prepararse justo después. Si el navegador ya consumió ese gesto, la guía ofrece «Abrir en Safari» para que el jugador pueda autorizar la apertura con un nuevo toque.

En Template 9, si la visita tiene asignada la apertura de Safari con un toque, el alta y el reingreso a la misma cuenta usan esa asignación. La guía manual sigue disponible cuando la apertura falla o el jugador cancela. La opción de mostrar datos bancarios junto a las credenciales se evalúa por separado y solo al crear la cuenta.

### Apertura del lobby y regreso de juegos en los cuatro gateways (02/12/2026)

Al entrar y al volver desde un juego, cada navegación pide el documento de Inicio una sola vez. El chat conserva la prioridad al entrar para cargar. En Ganamos NET, el lanzador móvil de slots sigue abriendo en la página principal. En los demás casinos se conserva el comportamiento del proveedor. La regresión de Chromium y WebKit comprueba el conteo de peticiones al usar Atrás, además de la visibilidad del chat y del tablero.

Ganamos NET entrega archivos distintos a teléfonos y a computadoras. Las pruebas de caché deben pedir la variante del dispositivo y verificar el tipo y el contenido antes de contar un acierto. Solo se comparte la respuesta obtenida anónimamente que cumple la política de archivos públicos. La sesión del jugador, los pases de juego y las respuestas privadas siguen fuera de la caché compartida. [Comparación y pruebas físicas](HISTORIAL_DE_INCIDENTES_Y_REGRESIONES.md#volcano-rising-en-el-mismo-android-antes-de-publicar-el-ajuste-móvil)

### Tabla de conversiones de Builder (04/12/2026)

El hito interno y el evento elegido para Meta se consultan por separado. Un recorrido conserva su fila al avanzar hasta la primera compra. Cada recompra conserva su fila propia. El color identifica el evento alcanzado y la columna de estado indica por separado el resultado del envío por CAPI.

| Evento | Color de la fila |
| --- | --- |
| ViewContent | Azul |
| Contact | Gris |
| Lead / LeadSubmitted | Ámbar |
| CompleteRegistration | Celeste |
| InitiateCheckout | Esmeralda |
| Purchase, primera compra | Rosa |
| Purchase, recompra | Violeta |

Desde la vista técnica, el cliente y el administrador pueden consultar el identificador, la fecha, el estado y el detalle disponible por evento. El detalle diferencia el hito de origen, los datos enviados y la respuesta de Meta. Un envío exclusivo del píxel del navegador carece de recibo CAPI. Para mostrar un evento en una fila hace falta un vínculo comprobable con ese recorrido. Los faltantes históricos se muestran como tales.

Si una visita tiene un ViewContent enviado y después llega un primer mensaje con el evento Meta desactivado, la fila sigue azul y «Etapa interna» muestra el mensaje recibido. Una solicitud asociada a InitiateCheckout pasa la fila a esmeralda. El estado de CAPI permite distinguir la espera, el éxito y el fallo de ese envío. Las compras y recompras conservan sus colores habituales.

El canal de atención aparece después del ID, con el logo y el nombre de WhatsApp o Atrio cuando el recorrido permite identificarlo. La plataforma de origen sigue siendo un dato independiente. Cada hito visible tiene a su lado su evento Meta asociado y se resalta el hito más avanzado. La vista técnica permite consultar el JSON registrado para ese hito cuando está habilitado y distingue los resúmenes técnicos. El selector de clientes conserva las claves de visibilidad y explica el origen de cada columna. Los estados CAPI se agrupan en orden ViewContent, Contact, Lead, CompleteRegistration, InitiateCheckout y Purchase.

El canal se muestra en un chip amarillo para Atrio o verde para WhatsApp. El hito actual usa un chip esmeralda y su texto indica si se registró o permite ver el JSON. La fecha exacta se consulta al posar el cursor o en el detalle. Los datos faltantes aparecen con un guion y los motivos de omisión siguen disponibles en la celda del evento. Los campos repetidos se ocultan en la tabla interactiva. «JSON de hitos» conserva los permisos de las antiguas columnas de entrada. El detalle junto al ID conserva la entrada histórica y la trazabilidad CAPI que corresponda consultar por separado.

Al publicar, aplicar primero `20261204160520_conversion_capi_traces.sql` y comprobar con un usuario autenticado del panel que `read_conversion_capi_traces` acepta la llamada con una lista vacía y devuelve cero filas. El esquema es aditivo y admite los emisores anteriores. Después actualizar la función Edge `conversions`, Builder y Landing Clásica. Para volver a la versión anterior del código, conservar la migración y las evidencias ya registradas.

### Builder · Primera compra por recorrido y píxeles asignados (05/12/2026)

Un código de promoción válido abre un recorrido con su propia primera compra, aunque el jugador ya haya cargado en otra promoción de la misma gerencia. Las cargas siguientes de ese recorrido cuentan como recompras. Si Ana carga con A, vuelve a cargar con A, entra por B y carga, el resultado es primera en A, recompra en A y primera en B. Volver a usar A da una recompra en A.

Cuando la carga llega sin código nuevo, Builder continúa el recorrido compatible que puede identificar. En ausencia de un recorrido publicitario verificable, consulta el historial del jugador dentro del mismo cliente, moneda y gerencia. API2 vincula el teléfono a un solo jugador por gerencia. Una carga anterior guardada con ese teléfono puede contar para la misma cuenta cuando después llega su usuario real. Cada gerencia conserva su historial y atribución. Si también falta la gerencia se mantiene el criterio histórico por cliente, moneda y teléfono. Los envíos históricos conservan su estado.

Antes de eliminar un píxel CAPI se comprueban tanto la selección guardada en cada landing como su configuración publicada. El cliente recibe la lista de landings afectadas y puede eliminar el píxel cuando las haya actualizado. El píxel que se elige como predeterminado sirve para las próximas altas. Las landings existentes conservan la selección que guardó el cliente.

### Builder · Origen publicitario del contacto en PBAdmin (05/12/2026)

Los ejemplos, la clasificación compartida con CAPI y el contrato de los campos de API2 están registrados en [Recorridos de WhatsApp y desempeño por gerente](PBADMIN_RECORRIDOS_Y_CAPI.md).

API2 puede agregar dos identificadores numéricos al JSON que envía a Builder. `pbadmin_administration_id` identifica la administración del bot y `pbadmin_user_id` al cliente de PBAdmin que lo tiene asignado. El mensaje conserva `manager_id`, `agency_id`, `phone` y `player_username` con su significado habitual. Los dos identificadores se toman para el evento y quedan fijados para sus reintentos. El correo del cliente puede cambiar sin afectar su historial.

Builder vincula el primer mensaje firmado con el contacto de la promoción y guarda la evidencia de adquisición por anuncio para el mismo cliente de Builder, administración, cliente de PBAdmin y teléfono. Una compra que trae un código heredado puede seguir su circuito habitual, pero por sí sola no acredita quién adquirió el contacto. Si cambia el bot o la gerencia, la cuenta del casino se evalúa en su propia gerencia. Para atribuir una carga a una campaña se comprueba el recorrido de esa carga. Si falta un recorrido directo, se admite una única campaña compatible de la misma moneda, con evidencia anterior a la operación y con su píxel configurado. Con dos campañas posibles se conserva el origen conocido del contacto y se deja la campaña sin asignar. Una promoción nueva con evidencia propia abre su propio recorrido.

Si una compra llega antes del primer mensaje firmado de la promoción, Builder registra quién informó el pago y permite identificar al dueño del contacto después. El mensaje que solo coincide por teléfono y horario registra el hito según el flujo habitual. El dueño del contacto se confirma con el código exacto de la promoción. Al registrarlo, la compra conserva su clasificación, identificador y destino CAPI.

Los identificadores se verifican con la firma de API2 sobre el destino y el cuerpo exacto del mensaje. Los emisores anteriores siguen el circuito histórico. Para habilitar esta función en producción, primero se aplican `20261205052732_pbadmin_commercial_contact_origin.sql` y `20261205055634_protect_pbadmin_purchase_sender.sql`, luego se publican `conversions` y `retry-failed-conversions`, y por último se habilita el emisor de API2 con la clave compartida de la integración. Las compras históricas conservan su clasificación y su estado de envío.

## 7 de diciembre de 2026 · De Template 9 al chat utilizable

La persona que toca el CTA espera crear una cuenta y hablar con el asesor para cargar. En Builder y en la landing clásica, un corte recuperable indica qué botón volver a tocar usando su etiqueta real. El reintento conserva el intento original. Los cuatro gateways muestran el avance hasta recibir las credenciales. Si la creación demora, avisan a los 6 y 12 segundos y ofrecen reintentar a los 25. El límite global sigue siendo 120 segundos.

La cuenta creada tiene un único título. La clave y el usuario se recuperan en **Mi perfil**. Facebook e Instagram en Android ofrecen **Abrir en el navegador**. La confirmación nativa sigue a cargo de la aplicación. **Continuar acá** está disponible como alternativa en el diálogo. Al volver desde Chrome se ofrece **Volver a mi cuenta**. El traspaso, la entrada y el widget usan «Abriendo tu chat…» y el tema del gateway correspondiente.

El traspaso puede preparar una bienvenida privada de corta duración y adelantar la consulta del destino bancario de la cuenta vinculada. La entrada visible comprueba que siguen vigentes el jugador, la conversación y la plantilla antes de registrar la bienvenida. El historial de mensajes y la medición de llegada se generan en la entrada visible. La copia de datos bancarios sigue la regla de la tarjeta confirmada de PBAdmin Wallet. La indicación «está escribiendo…» dura como máximo cuatro segundos. La guía de comprobantes queda disponible en la tarjeta y se ofrece al regresar después de copiar según la regla del apartado de ayuda.

En Android se omite el precalentamiento del iframe del navegador interno cuando está previsto saltar a otro navegador. La cuenta confirmada por el casino es necesaria para vincular la identidad y emitir el pase. Se conservó ese orden. En una preparación pública observada en Chrome hubo tres solicitudes de telemetría y ninguna se superpuso con una carga de iframe medida. Se conservó el envío de los eventos.

### Verificación del lote local

En el Android físico se probó el campo de nombre del formulario local dentro de Facebook. Abrió el teclado sin hoja de autocompletado. Con la cuenta de prueba existente se comprobó el aviso nativo y la apertura de Chrome. Con el componente nuevo y un pase ficticio se comprobó que al regresar a Facebook se ofrecen «Volver a mi cuenta» y «Continuar acá». En la prueba local de copia se usaron datos bancarios ficticios y se comprobó que la guía seguía cerrada.

Una corrida por entorno, en el mismo teléfono, con respuestas de proveedor simuladas. Tiempos desde **Continuar** hasta el chat utilizable y el botón de CBU listo para copiar, respectivamente.

| Entorno | Base local | Lote local |
| --- | --- | --- |
| Facebook en Android | 3,39 s / 3,46 s | 3,55 s / 3,61 s |
| Chrome en Android | 3,36 s / 3,42 s | 3,72 s / 3,81 s |

Estas corridas sirven para reproducir el recorrido. Queda por medir el efecto de la preparación anticipada con latencias reales de PBAdmin y del casino después del despliegue. Las 16 capturas comparativas de 720 × 1600 están en la carpeta de evidencia del plan. El cierre de producción requiere publicar los cuatro gateways, incluido el Worker de Multi Skin, y verificar la versión servida de sus recursos. La migración de preparación privada se aplica en Atrio y NexoBet antes de publicar los chats.

El indicador «está escribiendo…» aparece en la primera entrada visible si la conversación sigue pendiente, está vacía y el asesor tiene habilitada una bienvenida. La configuración se vuelve a leer incluso al reutilizar una preparación. La entrada visible decide el mensaje definitivo.

Para desplegar este lote, publicar primero la consulta de totales de API2. En Atrio y NexoBet aplicar `20261207045418_prepare_visible_chat_welcome.sql` y después `20261207054209_gateway_welcome_expected.sql` antes de publicar los chats. Si API2 solo informa el total retirado, el asesor puede verlo. Las cargas disponibles únicamente en la conversación se identifican con «En este chat». El resultado se calcula cuando ambos totales provienen de la misma cuenta en API2.

## Regreso al lobby desde Safari

En los cuatro gateways, después de cinco minutos en segundo plano, el lobby vuelve a pedir su página al servidor con la sesión vigente. La vuelta breve conserva la pantalla. Si el jugador dejó el chat abierto, el refresco espera hasta minimizarlo, para conservar el mensaje o comprobante que esté preparando. Una partida abierta continúa en su propia pantalla. La actualización pendiente se ejecuta al regresar al lobby. Si hay un aviso o modal abierto, el lobby espera al menos un segundo y medio después de detectar su cierre. El regreso al lobby minimizado conserva esa elección.

El ingreso usa el mismo control de sesión que la recarga manual. Casino y chat vuelven a resolverse juntos para la cuenta actual del navegador. La reanudación no registra cuentas ni reenvía operaciones.

## Zona horaria del píxel y referencia del comprobante

En Builder, el modo de Purchase por día calendario propone Buenos Aires (Argentina) al seleccionarlo por primera vez y conserva la zona guardada al editar el píxel. La base valida la zona al guardar. Si una pestaña abierta antes del cambio intenta guardar días sobre un píxel que ya usa el calendario, la base conserva la configuración y devuelve un aviso para recargar. El envío inicial y el reintento registran la zona. Si el emisor no reconoce la zona configurada, omite el evento con ese motivo para que no se repita en cada corrida.

En el Inbox de Atrio, el COELSA exacto se muestra en la misma línea que la coincidencia. Si API2 encontró la transferencia por otro criterio, la referencia que se leyó del comprobante queda en la línea anterior a la coincidencia. Confirmar la acreditación no mueve esa referencia. Los gateways muestran el widget del jugador. NexoBet usa su propio detalle de referencia y conserva una copia del seguimiento de Atrio para sus pruebas.

La ficha del asesor de Atrio y NexoBet muestra Total cargado, Total retirado y Resultado en tres columnas con el título encima del importe. Se conserva «En este chat» para las cargas que sólo se conocen por la conversación. Una cifra sin datos se muestra con un guion y el resultado usa los totales de PBAdmin para la misma cuenta.

## Entrada y comprobantes en los cuatro gateways

El saludo de regreso y el título del alta reciben foco para tecnologías de asistencia. El título conserva su aspecto al recibir el foco y los controles mantienen su indicador de teclado. Usuario y clave tienen botones secundarios con confirmación «Copiado». La acción principal sigue siendo continuar a la cuenta.

Las páginas públicas de ingreso y de gerencia incluyen una imagen para compartir. Un enlace no disponible de un gateway reconocido conserva su miniatura. Cada gateway versiona en `public/social-preview` un PNG de 1200 × 630 a partir del logo público existente, centrado dentro del recorte cuadrado. El script `node scripts/build-gateway-social-previews.mjs` permite regenerar las miniaturas al actualizar una marca. En Multi Skin se usa el logo y la paleta de la marca configurada para cada dominio. El fondo claro de Bet30 conserva el contraste de su logo azul y rosa. El Worker de Ganamos+ recibe los mismos PNG estáticos.

El título del push de mensajes al asesor usa el mismo emoji que el Inbox según las cargas confirmadas de la cuenta, seguido del usuario. Si el total no asigna emoji o no responde dentro de 800 ms, muestra el usuario solo. Telegram conserva su título y el cuerpo del mensaje se mantiene. Atrio y NexoBet consultan sus propios totales.


## Espera del chat en el gateway

En los cuatro gateways, una entrada autorizada que abre el chat muestra el recuadro de chat desde el documento de llegada y usa ese mismo recuadro para presentar la conversación. «Abriendo tu chat…» se muestra mientras se habilita el chat. Las etapas anteriores de verificación, alta y salida al navegador externo conservan su presentación. El regreso a un lobby minimizado conserva esa elección.

El chat utilizable puede aparecer antes de la bienvenida y de los datos de carga. «Está escribiendo…» corresponde a una bienvenida pendiente. La consulta de datos de carga y su error aparecen en el chat. La acción Cargar permite reintentar esos datos. Se registra el tiempo hasta el recuadro, el chat utilizable y el CBU disponible. La medición distingue ingresos desde landings y accesos de gerencia. Si el origen no está disponible, se registra como desconocido. El origen no interviene en la verificación de la cuenta ni en el destino de la sesión. Al tocar Cargar para reintentar tras un error, el chat muestra «Buscando los datos de carga…» hasta recibir el resultado.

Si vence la espera y el jugador elige «Continuar al chat», el recuadro deja de bloquear el chat. Si minimiza antes de que aparezca, al reabrir puede usarlo en cuanto el documento termine de cargar. La señal del widget sigue siendo necesaria para iniciar la bienvenida y la consulta automática de los datos de carga.

### Reingreso de gerencia con chat y casino en paralelo

Al ingresar con credenciales válidas o recuperar una cuenta existente desde su gerencia, los cuatro gateways abren el mismo panel con «Abriendo tu chat…» desde el documento de llegada. El lobby se solicita en paralelo y el panel puede minimizarse mientras Atrio responde. El regreso a la cuenta usa el historial del chat. Los datos de transferencia se solicitan al tocar Cargar. Los recorridos que ya abrían Cargar automáticamente conservan su acción explícita.

El pase al navegador externo conserva ese recorrido en entradas de gerencia. Se reutilizan la sesión validada, la identidad de chat y las reglas de navegación de cada casino, incluido el retorno desde slots de Ganamos NET. En Ganamos+, OpenNext empaqueta el handler de Next para `/entry` en el Worker de Cloudflare. Si la sesión es válida y el chat no está configurado o no se puede leer su vinculación, se abre el lobby del casino. Los rechazos de inicio pertenecen a la verificación previa y se investigan por separado.

## Ayuda de comprobantes y resumen de redirección

La tarjeta bancaria de Atrio y NexoBet centra la ayuda de comprobantes en la misma fila que la hora, alineada a la derecha. La firma de soporte, cuando existe, se muestra encima de esa fila. La cabecera muestra «Mi perfil» junto al icono. El perfil y el cierre usan iconos más gruesos con foco visible y conservan su área táctil.

Al volver después de copiar los datos bancarios, Atrio y NexoBet muestran «Ya transferí · Enviar comprobante». El botón se conserva durante 30 minutos desde el regreso, incluso al recargar la pestaña. Si la recarga deja el chat minimizado, aparece al reabrir la misma conversación. Cancelar el selector conserva el acceso y el envío confirmado lo retira. Los cuatro gateways aceptan la confirmación del chat actual y la apertura de la guía en versiones anteriores durante el despliegue. La guía que el jugador abre desde la tarjeta conserva su comportamiento.

Al volver después de copiar los datos bancarios, Atrio y NexoBet muestran «Ya transferí · Enviar comprobante». El botón se conserva durante 30 minutos desde el regreso, incluso al recargar la pestaña. Si la recarga deja el chat minimizado, aparece al reabrir la misma conversación. Cancelar el selector conserva el acceso y el envío confirmado lo retira. Los cuatro gateways aceptan la confirmación del chat actual y la apertura de la guía en versiones anteriores durante el despliegue. La guía que el jugador abre desde la tarjeta conserva su comportamiento.

En el editor de Builder, edición y vista previa desplazan por separado en escritorio bajo la cabecera del panel. En móvil comparten un solo desplazamiento. El resumen muestra los números elegibles y permite desplegar los adicionales. Los destinos de Atrio seleccionados aparecen en una línea por bot con gerencia, asesor, plataforma y tipo. Las columnas existentes de conversiones se ordenan por recorrido.

La importación reutiliza el inventario guardado en el primer pedido. Si la operación guarda WhatsApp para una sola gerencia, sincroniza sus teléfonos por ID local. La importación de varias gerencias usa la sincronización general una vez. La sincronización manual mantiene su alcance y actualización de inventario.

## Clave elegida por el jugador en Plantilla 9

Constructor y Clásica pueden pedir la clave en el alta mediante un ajuste por landing. El ajuste queda apagado por defecto y usa la clave automática habitual. Con el ajuste activo, el formulario, Builder y API2 validan de 6 a 12 letras ASCII o números y conservan las mayúsculas y minúsculas. La clave viaja en el POST de preparación y en el pase cifrado. La reserva cifrada de API2 conserva la misma clave durante los reintentos. Las cuentas existentes usan sus credenciales vigentes.

Los cuatro gateways reservan el espacio del formulario cuando la landing pide clave y WhatsApp. NexoBet comparte el renderizador y conserva su alta nativa. Para publicar, actualizar API2 y los cuatro gateways, incluido el Worker de Ganamos+, antes de habilitar el ajuste en Builder o Clásica. Este cambio usa la configuración y los trabajos de alta existentes.

La integración en `main` conserva la clave automática. Antes de habilitar la elección de clave, verificar API2 y los cuatro gateways. Publicar `builder-config` con el mismo control de activación que los servidores de Builder y Clásica. Los tres requieren `TEMPLATE9_PLAYER_PASSWORD_ENABLED=true` para aceptar la opción guardada. Cuando falta ese permiso, una configuración anterior se conserva, pero no se pide la clave ni se usa para crear la cuenta.

Para mostrar el interruptor en ambos editores, compilar Builder con `NEXT_PUBLIC_TEMPLATE9_PLAYER_PASSWORD_ENABLED=true`. Cambiar esta variable requiere recompilar. El ajuste de cada landing se activa por separado.

## 18 de diciembre de 2026 · Configuración avanzada de Purchase en Atrio

En Golden Cajeros, los editores de cliente y administración permiten personalizar Purchase en Tracking para T7, T8 y T9. Por defecto se hereda la configuración del píxel. Cada landing puede ajustar clasificación, primera carga, recargas, ventana y monto mínimo. Se mantienen el interruptor general de Purchase, los hitos de Atrio, el evento seleccionado del CTA y la clasificación interna de las compras.

La captura del CTA guarda las opciones de la landing publicada para las nuevas conversiones y sus reintentos. Si cambia el píxel se usan las opciones del nuevo píxel. Si cambia su moneda, se usa el mínimo del píxel. El navegador del jugador no recibe estas opciones. WhatsApp y Business Messaging conservan sus reglas.

La migración `20261212143129` del piloto ya está aplicada en producción. Esta entrega incorpora su archivo al historial de main sin ejecutarla nuevamente. La base admite T11 para el piloto. El editor y los flujos públicos de esta entrega mantienen T11 y la matriz de hitos de WhatsApp deshabilitados. Publicar primero `builder-config`, `retry-failed-conversions` y `conversions`, luego el editor de Builder.

Cambiar de píxel conserva el ajuste anterior en el borrador para que el operador pueda volver a seleccionarlo. Solo se publica el ajuste del píxel elegido. Para borrarlo, seleccionar ese píxel, desactivar la personalización y guardar la landing.

## 19 de diciembre de 2026 · Acceso y navegación de los cuatro gateways

El usuario pidió reducir la espera al ingresar por gerencia, evitar interrupciones y recuperar la posición del catálogo al volver de un juego. El cambio abarca Rey de Ases, Ases del Norte, Ganamos NET y Ganamos+. API2 se mantiene local en `feature/atrio-integration`. En NexoBet sólo se ajustan el adaptador de servidor con su huella y las pruebas.

- Para «Ya tengo usuario» con vínculo exacto, el gateway solicita la comprobación en el mismo pedido privado de intento. API2 debe anunciar la capacidad y verificar la pertenencia actual. Atrio y NexoBet validan origen, proveedor, gerencia, bot, asesor, cuenta e identificador externo. Se conservan ambas comprobaciones de límite de intentos. La clave se valida una vez en el gateway contra el casino y ese resultado inicia la sesión. Este recorrido no modifica la contraseña guardada en API2. La confirmación de la cookie sigue siendo obligatoria.
- Los servicios anteriores conservan el contrato de dos pedidos. Una identidad ausente sólo puede pasar al alta del vínculo anterior donde ya estaba permitida. Multi Skin conserva la excepción de primer ingreso por WhatsApp de Atrio. Una respuesta ambigua, una cuenta de otra gerencia o una pertenencia rechazada no habilitan la importación. La creación y la recuperación de sesiones guardadas se mantienen separadas.
- Al verificar la pertenencia en API2, Rey distingue la ausencia explícita del jugador de un error de la gerencia o de red. Ases consulta la ficha por HTTP dentro de la sesión de la gerencia y exige el nombre completo en los enlaces de la cuenta. Si el proveedor no permite confirmar la pertenencia, el servicio comunica indisponibilidad (503). Ganamos+ mantiene la comparación histórica de MySQL y el identificador exacto de la credencial.
- La sugerencia automática para instalar espera cuatro segundos sin interacción y deja el casino utilizable. La guía completa se abre a pedido. La medición del espacio libre para el chat se limita al borde inferior.
- El catálogo recuerda la fila al abrir el juego y trata de volver a ella al regresar con Atrás. Se detiene ante una interacción del jugador. El dato de posición no lleva parámetros, tickets ni credenciales. En Ganamos+ el juego externo necesita la ventana principal. Antes de salir se indica cómo volver con Atrás.
- En escritorio, Rey puede cerrar el segundo formulario de acceso si está intacto y la sesión coincide con el usuario de la cabecera. En NET se puede repetir una lectura de saldo tras un fallo de transporte o 502–504 sin Retry-After. Sólo se renueva la sesión ante evidencia de vencimiento. Se mantienen los rechazos de acceso y se evitan reenvíos de juegos u operaciones financieras.

Para habilitar el ingreso optimizado, actualizar primero API2, después los servidores de Atrio y NexoBet y por último los cuatro gateways, incluido el Worker de Ganamos+. No hay migraciones ni variables nuevas. Medir nuevamente en los mismos equipos tras el despliegue.

## 21 de diciembre de 2026 · Ingreso con una cuenta vinculada

El lote conserva la confianza de 24 horas y los tiempos internos ya publicados en los chats. El control de contraseña del casino sigue siendo obligatorio.

- En Node, los cuatro gateways pueden compartir una consulta de enrutamiento en curso por origen, proveedor y gerencia. En Cloudflare Workers, cada solicitud realiza su propia lectura si todavía no hay resultado. Sólo se comparte el resultado resuelto. La invalidación descarta también las lecturas anteriores que sigan en curso para que no vuelvan a guardar una ruta rechazada. La ausencia explícita en NexoBet se recuerda 30 segundos y la pertenencia, 60. Un error de red no determina destino. Ante un rechazo 404 o 409 del servicio elegido, el siguiente intento vuelve a consultar la ruta. Nunca se repite el alta ni se reenvían credenciales al otro servicio por ese motivo.
- Cuando una cuenta vinculada requiere renovar su pertenencia, Atrio y NexoBet pueden consultar directamente `/membership` si API2 ya anunció `membership_destination` y `linked_login_membership`. Cada instancia recuerda esa capacidad hasta cinco minutos. API2 comprueba de nuevo el destino y devuelve el tipo de bot. Se validan asesor, bot, tipo, gerencia, proveedor, cuenta y jugador. Una versión anterior sigue usando la consulta de destino previa.
- El POST de confirmación de sesión verifica que el navegador conservó la cookie correcta. En la vía normal viaja sólo la prueba de ingreso. El respaldo completo se usa ante una discrepancia recuperable y se comprueba la reparación. Se mantiene la compatibilidad con el formato anterior.
- Rey guarda vínculo, sesión y auditoría en una transacción. Los demás proveedores conservan sus adaptadores.
- Para el primer ingreso desde WhatsApp en Ganamos+, NexoBet transmite el usuario únicamente en la consulta firmada de destino. La importación requiere un vínculo comprobado por API2 con el tándem de esa gerencia, ausencia de una cuenta previa y validación del casino. Una cuenta de otro asesor o ambigua se rechaza.

Cambios locales sin migraciones ni variables nuevas. Reunir en un despliegue de API2 las modificaciones de pertenencia y WhatsApp. Después actualizar los servidores de Atrio y NexoBet y los cuatro gateways. Publicar Ganamos+ en el Worker de Cloudflare desde una copia limpia. Repetir las mediciones de ingreso vinculadas a API2 después del despliegue de Pantera.

## 23 de diciembre de 2026 · Nombres de Ganamos en Builder y Atrio

Builder y Atrio muestran **Ganamos** para la plataforma 2 (`ganamos_net`) y **Ganamos+** para la marca `ganamos_plus` de Multi Skin. Cuando la selección abarca todas las marcas del grupo, el filtro de Datos y el selector de gerencias muestran **Multi Skin**. El cambio alcanza las etiquetas propias de estos dos productos. Se respetan los textos personalizados, los identificadores de plataforma, los filtros, las rutas y los logos.

## 24/12/2026 · Lote 4.1 · Identidad y entrega de Meta

T9 de webchat mantiene el teléfono opcional. `InitiateCheckout` sigue en la creación efectiva de cuenta. Una cuenta recuperada no es un alta nueva. No se modifican fichas, pagos, premios ni el estado bancario. Los tres casos observados en Builder son de medición y quedan fuera del día calendario configurado.

- Builder mantiene la fuente de `frontend/lib/tracking/metaBrowser.ts`. Clásica consume los recursos generados. NexoBet fija una copia con `scripts/sync-builder-meta-origin.mjs`. Comparten la identidad de la visita, la gestión de excepciones de Pixel, la validación de código de prueba y los cinco minutos de protección por destino. NexoBet mantiene su dispositivo por landing, su autenticación y su cola privada.
- El navegador descarta datos personales de visitas anteriores. En las cargas del webchat se conserva el titular bancario en el comprobante y se evita usarlo como identidad publicitaria. El identificador externo del navegador se mantiene en los hitos de la visita. Se conserva la fecha original de las cookies y el sufijo del SDK. Una visita directa no genera una nueva vista publicitaria por una cookie anterior.
- En T8 se distinguen las tarjetas y se prepara el destino al seleccionarlo. T9 puede iniciar Pixel mientras resuelve el destino. Una indisponibilidad de medición no permite omitir validaciones de identidad ni de publicación. Los campos opcionales de campaña se acotan al presupuesto de entrada.
- La entrega de contactos de ambos motores usa la misma reserva, el acuse de recepción y los reintentos. `ViewContent` e `InitiateCheckout` guardan un contexto temporal solo para el servicio en el mismo registro de evento de Builder. Sin token de Meta. Se permiten tres envíos iniciales ante errores transitorios y hasta cuatro recuperaciones de una sola llamada. El cron de tracking puede retomar una reserva abandonada a los 90 segundos. Revalida la configuración antes de reintentar y conserva el ID y la hora. Limpia el contexto al confirmar, cortar o agotar la recuperación. Pasado un día, el siguiente barrido cierra la fila sin emitirla.
- La recarga sin teléfono se resuelve por la primera compra enlazada y la identidad verificada del webchat. Se controla la compatibilidad de cuenta, titular del espacio, moneda, promoción y jugador. Nunca se busca otra compra por teléfono vacío. Si falta el contacto se usa la cola de ingreso. Si falta la fecha original, el reintento de la recarga vence a las dos horas desde su registro.
- Publicar primero la migración de Builder `20261224183000_web_meta_recovery.sql`. Verificar las reservas existentes de tracking, la configuración de servicio y la invocación de `/api/track/retry`. Publicar las dos funciones de conversiones y los motores actualizados. NexoBet conserva sus migraciones propias del lote 4, incluida `20261224170400` ajustada en local. Ninguna de estas acciones se ejecutó en producción como parte de la implementación.

### Verificación local del lote 4.1

- Cada barrido cierra en conjunto los eventos web pendientes con 24 horas cumplidas y borra su contexto, incluso si tenían reintentos programados para más tarde. Las reservas vigentes se procesan en tandas de cinco, con un máximo de 50 por invocación y 35 segundos para iniciar tandas. Si falla la consulta de configuración, se difiere un minuto sin gastar un intento. Tanto el contador como la fecha seleccionada deben coincidir al reservar.
- La landing de gateway lleva su origen y el navegador en la preparación cifrada solo después de validar la firma, la publicación y el destino de la landing. El alta reconstruye la URL canónica sin parámetros en las dos rutas de finalización. El navegador no puede atribuirse ese origen por cabecera. No cambian el ingreso ni el hito de alta.
- T8 de Clásica conserva la espera de identidad si hay una promesa en curso. T8 del constructor mantiene su inicio previo. T9 inicia Pixel inmediatamente en ambos motores.

### Opcionales para decidir al cierre del plan

| Ubicación | Propuesta y beneficio |
| --- | --- |
| `PublicLandingRuntimeScript.tsx`, `sendTrackBestEffort` | Evaluar un reintento acotado ante HTTP 429 respetando la pausa del servidor para recuperar mediciones durante picos. |
| `metaBrowser.ts`, `metaPixelHtml.ts`, `metaVisit.ts` y runtime | Centralizar la validación del UUID de visita para evitar diferencias entre canales. |
| `supabase/functions/conversions/meta_cookies.ts`, reexportado en `metaCookies.ts` | Unificar el formato final de fbc y fbp para evitar divergencias y conservar la validación propia de cada uno. |
| `atrioMetaJourney.server.ts`, `WebContext` | Tipar fbp, IP y agente de usuario para hacer explícito qué datos se conservan temporalmente. |
| `metaJourneyQueue.test.ts` | Conservar las pruebas de restricciones y evitar duplicar la lógica de reserva que ya ejecuta `metaJourneyRecovery.test.ts`. |

### 24/12/2026 · Meta · Primera compra y reintentos en webchat

Primera compra significa la primera carga confirmada de un recorrido publicitario. Builder mantiene la decisión del 05/12. Volver a usar el promo_code A después del B conserva el origen y la primera fecha de A. NexoBet T8 y T9 mantienen un solo recorrido activo por jugador y gerencia. Al verificar un clic nuevo B se cierra A para las siguientes cargas. Reabrir la URL original de A mantiene B. Un nuevo clic identificable en el mismo anuncio puede iniciar otro recorrido. Las cargas ya confirmadas conservan su origen aunque se informen con demora. Los ingresos directos y las cookies guardadas por sí solos no abren un recorrido. NexoBet calcula el código internamente. El clic de Meta se valida por visita, landing y píxel. Cuando solo se recibe la combinación válida de fuente, medio pago y campaña, esa combinación agrupa la captación. No se identifica un anuncio individual a partir de una campaña genérica.

El teléfono sigue siendo opcional en webchat. Al medir una primera carga de Atrio sin teléfono, la referencia de landing, asesor, jugador y gerencia comprobada permite vincular el CTA con la compra. Se mantiene InitiateCheckout en la creación de la cuenta. Lead o CompleteRegistration en el botón dependen de la configuración publicada y de un destino verificado. El resultado del casino se procesa por separado.

La política común de Meta se mantiene en supabase/functions/conversions/meta_receipt.ts. La reutilizan la entrega web de Builder y Clásica y el adaptador de NexoBet. Cada proyecto usa su propia cola y sus propios permisos. La agenda de Purchase del webchat requiere aplicar en Builder la migración 20261224201000 antes de actualizar conversions y retry-failed-conversions. Las reservas cuentan despachos preparados, incluida la tanda inicial. El tratamiento de mensajes y compras de WhatsApp se conserva. Los reintentos no crean un nuevo ID de evento ni reinician su edad. Las migraciones de NexoBet se mantienen exclusivamente en su proyecto.

Cuando Meta rechaza explícitamente una compra de webchat por sesión o permisos, se interrumpe la tanda y se vuelve a leer la configuración en el siguiente intento programado. Se reconocen HTTP 400, 401 o 403 con código 102, 190, 10 o 200 a 299 sin acuse positivo ni contradictorio. Las esperas sucesivas son 15 minutos, 45 minutos, 3 horas, 8 horas, 12 horas, 24 horas, 48 horas y 48 horas. La posición depende de las reservas ya usadas por el evento. Se mantienen el máximo de nueve reservas y el vencimiento a los siete días. Un error de parámetros como el código 100 sigue siendo definitivo. Se conservan las preferencias del píxel. Los eventos que ya estaban cerrados quedan fuera del cambio.

Trabajo local. Antes de publicar deben confirmarse los módulos de Builder, renovarse sus manifiestos en NexoBet y verificarse las revisiones. La recepción y deduplicación definitivas de navegador y servidor se comprueban en el Administrador de eventos de Meta.

## 24/12/2026 · Lote 5 de NexoBet y acceso a los cuatro gateways

Validación local en Rey de Ases, Ases del Norte, Ganamos y Ganamos+. Se conserva la presentación compartida de Ganamos y Ganamos+ y la configuración del autologin de Ganamos+. No se modifican permisos, vínculos, perfiles ni movimientos.

- Al recuperar una gerencia se ofrece el ingreso manual tras 1,5 segundos. Elegirlo cancela la consulta y descarta respuestas tardías. Sin esa elección se mantiene el límite de 12 segundos. El foco en usuario o clave también permite precargar los recursos públicos del chat una sola vez y respeta el ahorro de datos.
- Con el teclado abierto se procura mantener el campo y el botón visibles juntos cuando caben. El gesto del jugador interrumpe el ajuste pendiente. El ingreso por referido conserva su formulario.
- En el catálogo, una interacción posterior a una salida cancelada descarta la posición pendiente del mismo lobby. Al comenzar la navegación, el observador temporal de `beforeunload` se retira y se deja de interpretar un gesto como cancelación. Se probó un segundo toque mientras el servidor retenía el juego y se comprobó la posición al volver. Si al volver solo aparece una copia promocionada lejos de la tarjeta elegida, se conserva provisionalmente el desplazamiento mientras se monta la original.
- En el puente de landing, solo alta y recuperación de NexoBet admiten hasta 50 segundos para recibir la respuesta del servidor, dentro del límite de 60 segundos de la ruta. El navegador admite 55 segundos. Las demás llamadas conservan sus plazos. No se repite el alta automáticamente.

Ensayos con HTTP aislado mediante `check-gateway-agency-browser.mjs`, `check-gateway-agency-known-device.mjs`, `check-gateway-agency-journeys.mjs` con y sin `--linked-login` y `check-gateway-catalog-return.mjs`. Comprobar también con `--check` la sincronización del ingreso, runtime, SDK y puente. En Android físico se comprobó con respuestas de prueba el alta, el ingreso y el regreso al catálogo. Las mediciones públicas son de apertura anónima. Falta cronometrar el ingreso y los juegos reales con cuentas dedicadas en el entorno de destino.

## 24/12/2026 · Lote 5.1 · Teclado y posición en el catálogo

- El ajuste de teclado de los cuatro formularios de gerencia y las landings T8 y T9 de NexoBet sale de `landing-autologuin/src/lib/gateway-form-keyboard.ts`. Cada formulario entrega sus propios elementos. Desde Builder, ejecutar `node scripts/sync-gateway-login.mjs --keyboard-only` para copiarlo a los otros tres gateways y NexoBet. Tanto `--keyboard-only --check` como el control habitual `--check` verifican el teclado en los cuatro gateways y NexoBet sin escribir. Al sincronizar sin opciones se escribe solo en los otros tres gateways. Para actualizar la copia de NexoBet hay que indicar `--keyboard-only`.
- Al volver de un juego, si el enlace era único y sigue siéndolo, el catálogo comprueba dos lecturas consecutivas de altura y la distancia al final de la lista. Si coinciden dentro de dos píxeles, corrige la posición sin agotar la espera por tarjetas repetidas. Con duplicados, listas inestables o marcas antiguas conserva la espera. No modifica la navegación del proveedor.
- El ensayo de `scripts/check-gateway-catalog-return.mjs` agrega y quita un banner de 300 px. Valida la tarjeta original en menos de un segundo desde `popstate` en Chromium y WebKit locales. Este plazo mide la corrección del desplazamiento en una página de prueba, no la carga de un juego real.

### Control en Xiaomi del lote 5.1

Chrome de Android con páginas locales recuperó las siete posiciones de catálogo y las ocho variantes de banner por separado. En Ganamos y Ganamos+ se comprobó también la secuencia normal de tres aperturas por proveedor, con cambios de banner tras la primera vuelta. Las cuatro correcciones siguientes tardaron entre 109 y 115 ms desde `pageshow`.

Límite de la medición en los dos Ganamos. Al simular un salto interno con `pushState` en el marco después de volver desde un juego de página completa restaurado de la memoria del navegador, el segundo Atrás no produjo el `popstate` esperado en la prueba. La URL del marco quedó en el juego simulado. No se considera validada esa combinación. No se fuerza otra navegación desde el gateway.

## 24/12/2026 · Recargas e inversión por landing

- El lote 6.4 reemplaza el cierre a las dos horas de las recargas de WhatsApp y Atrio cuya ventana exige una fecha de primera compra que todavía falta. Se consulta con frecuencia decreciente hasta siete días desde el evento original. La búsqueda de fecha no consume intentos de entrega. Se mantienen las reglas por recorrido y los cierres previos. Ver [agenda y pruebas](validation/repeat-anchor-recovery-20261224.md).
- El lote 7 incorpora [inversión manual por día y landing](INVERSION_MANUAL_ESTADISTICAS.md) en Estadísticas. Builder es la fuente de la vista y de sus cálculos. NexoBet guarda sus gastos por separado. La cotización del gasto en USD corresponde al día del gasto. La opción de convertir Purchase automáticamente con CriptoYa pertenece a NexoBet.
- Se conservan los eventos del CTA y el momento de InitiateCheckout. La opción de landing sin Meta pertenece únicamente a NexoBet.

## Lote 18 · 25/12/2026 · Regreso al catálogo

Los cuatro gateways conservan el destino por tarjeta y posición. Si una tarjeta única se desplaza, deben coincidir tres lecturas consecutivas de la misma tarjeta, contenedor, altura y posición. Al perder la referencia inferior se acorta la espera solo cuando la tarjeta sigue siendo única y estable. Un duplicado conocido conserva la espera original.

En los escenarios de `scripts/check-gateway-catalog-return.mjs`, Chromium y WebKit pasaron los 14 recorridos de los cuatro gateways, 16 cambios de banner y 32 comprobaciones de estabilidad y duplicados. La tarjeta única sin anclaje inferior pasó de 3,8–4,1 segundos a 1,63–1,67 segundos en el servidor de pruebas. Con anclaje válido se recuperó en 214–288 ms. Los tiempos miden restauración local. Quedan pendientes Safari en iPhone y las mediciones en casinos reales.

## Lote 20 · 25/12/2026 · Marcas anteriores de regreso al catálogo

Rey de Ases, Ases del Norte, Ganamos y Ganamos+ usan la misma regla de `gateway-entry-shell.ts`. El catálogo anterior solo guardaba `remaining` cuando había un enlace único. Si faltan tanto `remaining` como `repeated`, una promoción puede ser la primera copia en mostrarse. Esa marca se trata como ambigua y conserva la espera de doce intentos para una tarjeta lejana. La corrección puede terminar antes si aparece la fila original. Cualquier gesto del jugador sigue interrumpiendo el ajuste.

La espera de siete intentos requiere una distancia inferior válida guardada al salir, un enlace único y tres lecturas estables de la misma tarjeta, lista, altura y posición. Se aplica cuando cambió el pie de la lista. Si el anclaje inferior coincide dentro de dos píxeles, se mantiene la corrección temprana. Esto precisa el alcance de los tiempos del lote 18.

En la prueba local de `scripts/check-gateway-catalog-return.mjs`, a los 2050 ms el lote 18 había desplazado la lista de 630 a 150 px. La regresión comprueba que se conserven los 630 px hasta montar la tarjeta original y que la posición se ajuste a 730 px cuando esa fila reaparece 100 px más abajo.

En Chromium y WebKit locales pasaron los 14 recorridos y las ocho reproducciones de la marca antigua con promoción. Sin la fila duplicada y con una marca ambigua, el ensayo de espera completa tardó entre 3650 y 3706 ms. Las tarjetas únicas con un cambio al pie tardaron entre 1631 y 1676 ms. Los 16 cambios de banner con anclaje válido tardaron entre 211 y 263 ms. Son tiempos de reposicionamiento en páginas de prueba.
