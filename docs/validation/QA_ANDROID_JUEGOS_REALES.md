# QA de juegos de Ganamos NET en Android físico

Esta prueba reproduce el paso de Deadline Survival a Volcano Rising por el catálogo. Usa Chrome del teléfono conectado por USB y una cuenta de QA con sesión iniciada. La suite emulada de CI se ejecuta por separado con `npm run test:gateway-game-return` desde `frontend`.

## Preparación

1. En el Android, abrí el gateway Ganamos NET en Chrome con la cuenta de QA. Completá personalmente cualquier aviso de edad. Dejá una sola pestaña de ese gateway en Inicio o Slots, con el saldo visible y el chat minimizado.
2. Desde la raíz de Builder, conectá un puerto local a Chrome del dispositivo físico con `adb -d forward tcp:9222 localabstract:chrome_devtools_remote`. Si hay un puerto diferente ya conectado, indicá su número con `--cdp-port`.
3. Podés ver el plan sin conectar el teléfono con `node scripts/check-ganamos-android-games.mjs --dry-run`.
4. Para ejecutar la prueba, corré `node scripts/check-ganamos-android-games.mjs --run-on-qa-android`. Opcionalmente, agregá `--release=SHA` con el commit publicado que comprobaste o `--adb="C:\ruta\adb.exe"` si ADB está fuera de PATH.

## Qué comprueba

- El programa busca el título completo en el buscador de Slots y hace clic en su tarjeta. Si la lista usa otra presentación, tenés 90 segundos para usar el filtro o desplazarla en el teléfono. Dejá que el programa toque la tarjeta. Si un indicador de carga la tapa, el programa espera a que admita el toque.
- Para Deadline Survival espera el tablero de Mascot y toca «Mis apuestas». Verifica que la pestaña quede seleccionada y que «Tiempo» sustituya a «Jugador». Puede guardar un recorte pequeño que muestra solamente el encabezado «Tiempo».
- Para Volcano Rising verifica el dominio conocido de RubyPlay, el título y el lienzo visible. En el teléfono, tocá «Empezar» si hace falta y cambiá el importe seleccionado. Escribí `CONTROL` en la terminal si viste los carretes y cambió el importe. Para guardar una imagen, confirmá que el centro de los carretes esté libre de datos personales. El recorte abarca del 35 al 65 % del ancho y del 37 al 55 % del alto del lienzo. Enter omite la imagen. Si no confirmás el control, el resultado queda pendiente. Evitá los controles de giro, apuesta automática y compra.
- Después de cada juego usa Atrás y observa durante un minuto que el lobby conserve la presentación de la cuenta. Al terminar vuelve a Inicio, toca «Abrir chat de Atrio» y comprueba que el chat se abra. Un cambio de dominio del proveedor requiere verificar primero el nuevo destino.

El informe `resultado.json` queda en la carpeta temporal indicada en la terminal. Separa la espera de la tarjeta, su clic, la llegada a la superficie del proveedor y el retorno al lobby. Para Mascot también registra la respuesta del control. En RubyPlay distingue la confirmación visual del operador. El informe excluye usuario, saldo, cookies y enlaces de sesión. El código de salida es cero al completar ambos juegos o al consultar el plan. Una ejecución con casos pendientes o fallidos devuelve uno.

Para comprobar el verificador con dos páginas locales simuladas, corré `node scripts/test-ganamos-android-games.mjs`. Chrome se ejecuta aislado del dispositivo. La prueba incluye un indicador que tapa la tarjeta, el cambio de grilla en Mascot y el rechazo de un lobby que vuelve a mostrar «Acceder».

Si creaste el reenvío de puerto solo para esta prueba, podés retirarlo al terminar con `adb -d forward --remove tcp:9222`.
