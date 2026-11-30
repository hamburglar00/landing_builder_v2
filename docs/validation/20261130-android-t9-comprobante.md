# Android físico · T9 y selector de comprobantes

Prueba del 30 de noviembre de 2026 en un Xiaomi 2310FPCA4G con Android 13 y Chrome Mobile 143. La persona usó el teclado y el selector del teléfono. La página sirvió el formulario y los recursos reales de Builder por USB en localhost. Los destinos de alta y seguimiento eran locales. La política de contenido bloqueaba conexiones externas.

| Hora argentina | Observación registrada por la PC |
| --- | --- |
| 17:09:33.997 | Chrome del Android solicitó el formulario T9. |
| 17:09:49.339 | El formulario observó la tecla Enter del teclado. |
| 17:09:49.349 | El código de la landing invocó una vez el Pixel de prueba con el evento Lead. |
| 17:09:49.354 | El receptor local de seguimiento recibió un Contact. |
| 17:09:49.359 | El servidor local recibió una sola solicitud válida de preparación para Template 9. |
| 17:10:17.914 | El selector devolvió una imagen PNG. El hash de su contenido coincidió con el de la muestra. |

Entre observar Enter y recibir la solicitud local transcurrieron 20 ms. Esta medida cubre la prueba por USB hasta el servidor de prueba. El tiempo al casino y la aceptación de eventos por Meta requieren mediciones en sus servicios. La primera carga del HTML desde la PC quedó excluida de la tabla.

La imagen de prueba pesaba 14.835 bytes y tenía SHA-256 `a4f9d419fb3939d9180ea05c408d95ee8a67ffc02019fbef0a65d4e92a855740`. La selección envió al verificador solo el hash y el tipo. El navegador informa el archivo seleccionado y su tipo. La identidad de la aplicación proveedora de la imagen no quedó registrada.

## Reproducir

Desde `frontend`, ejecutar `node --import tsx scripts/template9-android-fixture.ts`. Habilitar el túnel con `adb reverse --no-rebind tcp:28747 tcp:28747`. En el teléfono abrir `http://localhost:28747/l/fixture`, escribir un nombre de prueba y usar «Ir» en el teclado. En `/picker`, descargar el PNG verde y elegirlo desde el selector. El servidor imprime los hitos recibidos. Al finalizar, detener el servidor y ejecutar `adb reverse --remove tcp:28747`.

## Cobertura complementaria del gateway

El ensayo de Chromium de escritorio recibe un PDF sin extensión en el destino de compartir, comprueba la conversación autorizada, espera la confirmación, entrega los mismos bytes y elimina el borrador al recibir el acuse. Verifica también que un cambio de cuenta bancaria durante la copia exija un segundo toque con el CBU actualizado. Se ejecuta con `node scripts/test-share-target-browser.mjs` en Rey de Ases, indicando `BUILDER_FRONTEND_PATH` si las dependencias de Playwright están en otra copia.

El ensayo separado `node scripts/test-share-target-android.mjs` intenta ejecutar el comprobante de prueba en Chrome del teléfono. En esta sesión su URL automática no llegó al servidor. Se mantiene abierta la prueba con la PWA instalada en el menú Compartir de una billetera, al igual que la verificación de Safari físico y el paso entre Facebook o Instagram y el navegador externo.
