# Decisiones de producto

Producción de Builder: Vercel usa la rama `main`, proyecto `landing-builder-v2-k259`, raíz `frontend`. Los dominios del panel son `constructor.panelbotadmin.com` y `mkt.panelbotadmin.com`. Para entregar un lote productivo, integrar los cambios revisados en `main`, hacer push y comprobar el despliegue READY y los dominios. Un push a una rama de trabajo genera Preview y no acredita publicación en producción. Conservar la versión ya publicada al sincronizar la rama.

Marketing compartido con NexoBet: después de cambiar Template 9, marcas/recursos o Meta, revisar ambos productos. `node scripts/sync-nexobet-marketing.mjs` detecta diferencias del módulo fijado; `--update` actualiza la copia después de revisarlas. Seguir `../NexoBet/docs/MODULOS_COMPARTIDOS.md`, probar los dos proyectos y publicarlos por separado. No copiar secretos ni asumir que un deploy de Builder actualiza NexoBet.

Cada mejora compartida se trabaja como un lote: registrar productos afectados, fuente canónica y excepciones; sincronizar y verificar cada producto. Registrar commit/push y publicación por separado. No cerrar el lote con un producto del alcance pendiente; indicar las dependencias externas. Chat compartido revisa Atrio y NexoBet, además de los cuatro gateways cuando usan el widget. Procedimiento en `../NexoBet/docs/MODULOS_COMPARTIDOS.md`.

Antes de cambiar Template 7, su identidad, los recursos, Atrio o los gateways, leer [las decisiones aprobadas](docs/DECISIONES_APROBADAS_ATRIO_TEMPLATE7_GATEWAYS.md). Conservar ese contrato, actualizarlo cuando el usuario cambie una decisión y validar los comportamientos relacionados antes de publicar.

## Mejoras compartidas: siempre los cuatro gateways

Aplicar y verificar las mejoras comunes en Rey de Ases (`landing-autologuin`), Ases del Norte (`ases-gateway`), Ganamos NET (`ganamos-gateway`) y Ganamos+ (`multi-skin-gateway`) en el mismo lote. Priorizar lógica compartida y documentar excepciones del proveedor. El SDK canónico es `landing-autologuin/public/gateway-app-sdk.js`: ejecutar `node scripts/sync-gateway-app-sdk.mjs` y luego `--check`. Si la mejora vive en Atrio, mantener su implementación única y verificar la integración de los cuatro. Ganamos+ requiere revisar también el Worker público de Cloudflare. Registrar cobertura, configuración y publicación por casino. API2 permanece solo en local.

Para cerrar etapas y comprobar regresiones entre versiones, seguir [el procedimiento de cierre y validación](docs/CIERRE_DE_ETAPAS.md).

La [revisión de Claude Code del workspace Proyectos](scripts/claude_review/README.md) agrupa los cambios de un turno en los repos que participen. Si modificaste código, prepará el paquete después de probarlo, con el comando y los identificadores que entrega el hook de inicio. Incluí sólo tus commits o hunks y los archivos nuevos. En una consulta sin cambios omití la revisión. Evaluá el informe, corregí y probá los hallazgos confirmados dentro del alcance y presentá las mejoras opcionales al usuario.

Ante cada reporte de un problema, consultar primero [el historial de incidentes y regresiones](docs/HISTORIAL_DE_INCIDENTES_Y_REGRESIONES.md). Antes de modificar el flujo, comprobar si la corrección documentada está aplicada en producción y registrar en la ficha del incidente la investigación, el nuevo commit y la verificación.
