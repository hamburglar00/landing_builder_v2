# Revisión del workspace Proyectos con Claude Code

La instalación registra tres entradas en el archivo de hooks del usuario de Codex, respetando sus otras entradas. Todas consultan el mismo filtro de alcance. Sólo los proyectos de `Proyectos.code-workspace` participan. El directorio padre del workspace también sirve como punto de partida de una conversación. Las copias canónicas vinculadas de `CURSOR` se comprueban contra Git. El código del revisor se mantiene una sola vez en Builder, junto con las pruebas compartidas.

Desde cualquier conversación de **Proyectos** en la extensión Codex de VS Code, abrí **Hooks**, recargá la lista y revisá las tres entradas que llaman a `scripts/claude_review/review.py` con este workspace. Si figuran pendientes, tocá **Confiar** en esas entradas. Claude Code usa su autenticación instalada en Windows.

| Momento | Qué hace |
| --- | --- |
| UserPromptSubmit | Le da a Codex el identificador del turno y el comando para preparar el paquete. |
| PostToolUse de `apply_patch` | Recuerda que hubo una edición de código. Si se edita después de preparar el paquete, pide actualizarlo. |
| Stop | Si hay un paquete de ese turno, llama una vez a Claude para todos los proyectos incluidos. Entrega el informe a Codex para que compruebe los hallazgos antes de la respuesta final. |

En un turno de preguntas, los cambios que ya estuvieran en el disco no generan una revisión. Para las ediciones vía consola, generadores o delegación, Codex prepara el paquete según AGENTS.md. Si se detecta una edición con `apply_patch` y falta el paquete, Stop le recuerda a Codex que lo prepare. El hook nunca envía el estado global de Git, el historial del chat ni el transcript.

### Cómo prepara Codex la tarea

El comando que Codex recibe al empezar el turno incluye el ejecutable, el workspace, la sesión y el turno. Desde PowerShell, Codex puede preparar un JSON UTF-8 como éste con los SHA exclusivos de la tarea. Cada nombre de proyecto es el que muestra el explorador de VS Code.

```powershell
$reviewSpec = @{
    objective = 'Recuperar Inicio al volver del juego'
    requirements = @('Conservar la cuenta del jugador')
    decisions = @('Reutilizar el listener de navegación existente')
    tests = @('Prueba de dos juegos consecutivos en WebKit: aprobada')
    projects = @(
        @{project = 'Ganamos NET'; commits = @('0123456789abcdef')}
        @{project = 'Builder'; commits = @('fedcba9876543210')}
    )
}
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$reviewSpec | ConvertTo-Json -Depth 5 -Compress | python -B $runner --workspace $workspace prepare --session $sesion --turn $turno
```

Cada proyecto también admite `patch` en lugar de `commits`. Para archivos existentes construí el diff con `git diff --no-ext-diff --no-textconv --no-renames -U0 HEAD -- ruta`. Para uno nuevo usá `git diff --no-index -U0 -- /dev/null ruta` (el código de salida 1 indica diferencias). Conservá los saltos de línea y el salto final. Si un archivo contiene trabajo ajeno, seleccioná sólo los hunks propios antes de armar el JSON. Si varias copias están abiertas, se puede indicar `checkout` en la entrada del proyecto para verificar el parche en el directorio correcto. El revisor valida cada uno contra Git. Se rechazan entre otros los archivos privados, los diffs binarios y los cambios que no se pueden verificar. Si la tarea excede la capacidad del paquete, informá la cobertura pendiente.

Codex identifica cuáles de sus ediciones pertenecen a la tarea. Git comprueba que ese contenido existe. Si un commit mezcla cambios de dos tareas, usá los bloques propios. Si no podés aislarlos, informá que quedó pendiente esa revisión.

Claude recibe por stdin la descripción y el diff verificado, con la ruta (`root`) de la copia donde se verificó cada proyecto. Corre en un directorio temporal vacío, sin MCP ni persistencia de sesión. Con Read, Grep y Glob puede leer las carpetas de `Proyectos.code-workspace` y la copia de cada diff, para confirmar llamadores, implementaciones de referencia, copias sincronizadas y reglas del proyecto. No tiene herramientas para escribir, ejecutar comandos ni usar la red. Igual que el paquete, las reglas de denegación excluyen los `.env`, las claves, las credenciales y las carpetas locales como `.git` y `node_modules`. El revisor no fija `--model`, así que usa el modelo predeterminado de la cuenta de Claude Code. Claude tiene hasta cinco minutos para responder. En cuanto llega el informe, Codex continúa. Si se agota el plazo o el cupo, la revisión queda pendiente y Codex entrega el trabajo con el motivo y la hora de restablecimiento cuando Claude la informa.

El estado y la deduplicación del workspace quedan en `%LOCALAPPDATA%\Codex\workspace-claude-review`. Mientras se espera a Stop, allí queda el paquete. Al iniciar el intento se descarta la copia preparada y se guarda el resultado o el motivo de la revisión pendiente. Cada respuesta de Claude es una propuesta que Codex debe evaluar. En una conversación fuera del workspace el hook se omite antes de crear estado o consultar los cambios.

### Consultar o desactivar

Desde la carpeta Proyectos en PowerShell:

```powershell
$workspace = (Resolve-Path .\Proyectos.code-workspace).Path
$runner = '.\landing-builder\scripts\claude_review\review.py'
python -B $runner --workspace $workspace status
python -B $runner --workspace $workspace disable
python -B $runner --workspace $workspace enable
```

La desactivación surte efecto en los diez proyectos. Para quitar únicamente estas entradas, usá el instalador con `uninstall`. Para volver a registrarlas, usá `install`. También podés desactivar las tres entradas en el panel **Hooks** de Codex. Para verificar la instalación desde Proyectos:

```powershell
python -B .\landing-builder\scripts\claude_review\install.py install --workspace $workspace
python -B -m unittest discover -s .\landing-builder\scripts\claude_review -p "test_*.py"
```

Después de confiar en las entradas, abrí **Estadísticas de hooks → Historial de ejecuciones** debajo de un turno nuevo en VS Code. En una consulta, Stop termina enseguida. En un turno de código, el primer Stop que recibe el informe puede figurar como **Bloqueado** mientras Codex evalúa los hallazgos. El siguiente Stop cierra el turno. La ejecución y el resultado de la revisión son comprobaciones distintas.

El informe guardado incluye los identificadores de los modelos que Claude Code reporta para esa ejecución. Las reglas de lectura también excluyen `env.dev`, los archivos operativos en `files/`, los logs y el historial de sesiones de los agentes.
