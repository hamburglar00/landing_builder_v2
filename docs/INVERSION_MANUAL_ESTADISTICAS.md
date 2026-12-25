# Inversión manual en Estadísticas

El titular carga importes en Conversiones → Estadísticas. Se conservan por cuenta, canal, moneda del informe, landing, fecha, campaña y publicista. Una corrección usa la revisión que se leyó al editar. Una segunda alta para la misma combinación se rechaza y la interfaz ofrece editar la original. El valor cero deja constancia de un día sin gasto. Si hay altas o cargas, el costo por resultado de ese día es $0. Un día sin inversión registrada o sin resultados sigue mostrando un guion. El ROAS queda sin valor cuando el gasto es cero.

La fecha sigue el calendario del selector de Estadísticas. Los rangos de hasta 366 días incluyen el período inmediatamente anterior del mismo largo. El importe puede expresarse en la moneda del informe o en USD con una cotización manual del día. Cada fila USD se pasa a moneda del informe y se redondea a centavos antes de sumar. La inversión nunca modifica Purchase, la moneda de Meta ni el saldo de una cuenta.

Para el retorno total se divide el ingreso por la inversión de la selección. Cada landing y campaña usa únicamente su propia inversión. Una campaña debe coincidir con el nombre de la tabla. Cuando falta una campaña, su gasto solo contribuye a la landing y al resumen. Un denominador ausente o cero muestra un guion. Los filtros para los que falta una dimensión de gasto ocultan costos y retornos. El total calculado es parcial si faltan registros.

El costo por jugador recuperado cuenta jugadores con primera carga de un recorrido y al menos otra carga anterior en distinto recorrido de la misma cuenta y gerencia. La medida se limita al historial identificado que está disponible bajo los filtros de Estadísticas.

## Integración

Builder es la fuente de la interfaz y los cálculos. Requiere la migración `20261224213000_manual_ad_spend.sql` y aplica RLS por titular. El administrador que consulta datos de otros usuarios sigue usando una simulación del resumen. NexoBet consume una copia versionada y usa su propia API y base. Las pruebas locales se ejecutan desde `frontend` con `node --import tsx --test tests/manualAdSpend.test.ts`, `node scripts/manual-ad-spend-check.mjs` y, con el proyecto hermano, `node scripts/manual-ad-spend-check.mjs --nexo`.

El flujo `Marketing de Builder` en `.github/workflows/marketing-regression.yml` prueba la vista de Builder en Chromium, los cálculos y permisos, el aislamiento de recorridos y la recuperación de compras. Usa transporte simulado para Meta, PostgreSQL y PostgREST locales. Se ejecuta en las solicitudes de integración y al subir a `main`. La comprobación de NexoBet se hace desde un espacio de trabajo con ambos repositorios.
