"""Build Claude's task-scoped input without sending a checkout or conversation."""

import hashlib
import json
import os
import re
import stat
import subprocess
from threading import Timer
from collections import Counter
from pathlib import Path


MAX_PATCH = 384 * 1024
MAX_METADATA = 24 * 1024
REGULAR = r"100(?:644|755)"
SECTION = re.compile(r"diff --git a/(.+) b/\1")
HUNK = re.compile(r"@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?: .*)?")
NO_LF = r"\ No newline at end of file"
LOCAL_DIRS = {
    ".git", ".ssh", ".aws", ".gnupg", ".vercel", ".next", "node_modules",
    "output", "coverage", "__pycache__", ".venv", ".wrangler", ".terraform",
    ".local", ".cache", ".tmp", ".temp", "tmp", "temp",
    "logs", "backups", "dumps", "subscription_proofs",
}
LOCAL_NAMES = {
    ".gitconfig", ".git-credentials", ".netrc", "_netrc", ".npmrc", ".pypirc",
    "credentials", "credentials.json", "auth.json", "settings.local.json",
    "id_rsa", "id_ed25519", "secrets.json", "secrets.yaml", "secrets.yml",
    "env.dev",
}
PRIVATE_SUFFIXES = (".pem", ".key", ".p12", ".pfx", ".keystore", ".log")
SECRET = re.compile(
    r"-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|"
    r"\b(?:gh[pousr]_[A-Za-z0-9]{25,}|github_pat_[A-Za-z0-9_]{30,}|"
    r"sk-(?:ant-|proj-)?[A-Za-z0-9_-]{30,}|(?:AKIA|ASIA)[A-Z0-9]{16}|"
    r"xox[baprs]-[A-Za-z0-9-]{20,}|eyJ[A-Za-z0-9_-]{10,}\."
    r"[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,})\b|"
    r"\b(?:https?|postgres(?:ql)?|mysql)://[^/\s:@]+:[^/\s@]+@|"
    r"""\b(?:password|passwd|api[_-]?key|client[_-]?secret|access[_-]?token)["']?\s*[:=]\s*["'][A-Za-z0-9+/=_!.-]{12,}["']""",
    re.IGNORECASE,
)


def scoped_git_environment():
    """Keep Git pinned to cwd, its own refs, index, configuration and object store."""
    env = {key: value for key, value in os.environ.items() if not key.upper().startswith("GIT_")}
    return {**env, "GIT_OPTIONAL_LOCKS": "0", "GIT_TERMINAL_PROMPT": "0",
            "GIT_NO_REPLACE_OBJECTS": "1"}


def _git(root, args, *, data=None, accepted=(0,)):
    # Git diagnostics can contain the rejected hunk. Never copy them to Claude.
    cmd = ["git", "--no-pager", "--literal-pathspecs", "-c", "core.quotePath=false", *args]
    try:
        with subprocess.Popen(cmd, cwd=root, stdin=subprocess.PIPE if data is not None else subprocess.DEVNULL,
                              stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=scoped_git_environment()) as proc:
            timer = Timer(25, proc.kill)
            timer.start()
            try:
                # Only git apply --check receives input; it emits no document.
                output = proc.communicate(data)[0] if data is not None else proc.stdout.read(MAX_PATCH + 1)
                if len(output) > MAX_PATCH:
                    proc.kill()
                    raise ValueError("El cambio supera el tamaño permitido para una revisión.")
                code = proc.wait()
            finally:
                timer.cancel()
    except OSError as exc:
        raise ValueError("No se pudo verificar el cambio con Git.") from exc
    if code not in accepted:
        raise ValueError("Git no pudo verificar el origen o la vigencia del parche.")
    return output


def _decoded(data):
    try:
        text = data.decode("utf-8").replace("\r\n", "\n")
    except UnicodeError as exc:
        raise ValueError("Solo se revisan cambios de texto UTF-8.") from exc
    if re.search(r"[\x00-\x08\x0b-\x1f\x7f]", text):
        raise ValueError("El cambio contiene bytes binarios o controles.")
    return text


def _safe_path(root, name):
    parts = name.split("/")
    for position, part in enumerate(parts):
        key = part.casefold()
        if (not part or part in {".", ".."} or part.endswith((".", " ")) or
            re.search(r'[<>:"\\|?*\x00-\x1f]', part) or key in LOCAL_DIRS | LOCAL_NAMES or
            key.startswith(".env") or key.endswith(PRIVATE_SUFFIXES) or
            re.fullmatch(r"(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?", key)):
            raise ValueError("El paquete contiene una ruta privada o no válida.")
        if key == ".codex" and parts[position + 1:] not in (["config.toml"], ["hooks.json"]):
            raise ValueError("Se excluye el estado local de Codex.")
        if key == ".claude":
            relative = parts[position + 1:]
            if relative != ["settings.json"] and not (
                len(relative) >= 2 and relative[0] in {"commands", "skills", "agents", "rules"}
            ):
                raise ValueError("Se excluye el estado local de Claude.")
    path = root
    for part in parts:
        path = path / part
        if path.is_symlink() or (path.exists() and
            getattr(path.lstat(), "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
            raise ValueError("Se excluyen enlaces simbólicos y puntos de reanálisis.")
    if not path.resolve().is_relative_to(root):
        raise ValueError("El archivo queda fuera del repositorio.")


def _parse(root, patch):
    # No preambles, following prose, binary patches, renames, or user-controlled
    # header fields reach the reviewer. Hunk function names aren't task changes.
    if not patch or len(patch.encode("utf-8")) > MAX_PATCH or not patch.endswith("\n"):
        raise ValueError("Se requiere un parche Git completo y dentro del límite.")
    lines = _decoded(patch.encode("utf-8")).split("\n")[:-1]
    files = {}
    i = 0
    while i < len(lines):
        header = SECTION.fullmatch(lines[i])
        if not header or len(files) >= 128:
            raise ValueError("Se esperaba una sección de diff Git con rutas coincidentes.")
        name = header[1]
        _safe_path(root, name)
        if name in files:
            raise ValueError("Ruta duplicada en el parche.")
        section = [lines[i]]
        changes = Counter()
        i += 1
        modes = []
        while i < len(lines) and re.fullmatch(
            rf"(?:new file mode|deleted file mode|old mode|new mode) {REGULAR}", lines[i]
        ):
            modes.append(lines[i])
            i += 1
        kinds = [m.rsplit(" ", 1)[0] for m in modes]
        if kinds not in ([], ["new file mode"], ["deleted file mode"], ["old mode", "new mode"]):
            raise ValueError("Metadatos de modo inválidos.")
        section.extend(modes)
        if i < len(lines) and re.fullmatch(
            rf"index [a-f0-9]{{4,64}}\.\.[a-f0-9]{{4,64}}(?: {REGULAR})?", lines[i]
        ):
            i += 1
        first_header = "--- " + ("/dev/null" if kinds == ["new file mode"] else "a/" + name)
        next_header = "+++ " + ("/dev/null" if kinds == ["deleted file mode"] else "b/" + name)
        if i < len(lines) and lines[i].startswith("--- "):
            # Git adds a tab sentinel after unquoted filenames containing spaces.
            if [s.removesuffix("\t") for s in lines[i:i+2]] != [first_header, next_header]:
                raise ValueError("Las rutas de las cabeceras no coinciden.")
            section.extend([first_header, next_header])
            i += 2
            if i >= len(lines) or not HUNK.fullmatch(lines[i]):
                raise ValueError("Falta el contenido del cambio.")
            while i < len(lines) and (hunk := HUNK.fullmatch(lines[i])):
                old_start, old_n = int(hunk[1]), int(hunk[2] or 1)
                new_start, new_n = int(hunk[3]), int(hunk[4] or 1)
                if old_n + new_n == 0:
                    raise ValueError("Bloque vacío.")
                section.append(f"@@ -{old_start},{old_n} +{new_start},{new_n} @@")
                i += 1
                while old_n or new_n:
                    if i >= len(lines) or not lines[i] or lines[i][0] not in "+-":
                        raise ValueError("Generá el parche con git diff -U0, sin líneas de contexto.")
                    row = lines[i]
                    if row[0] == "+":
                        new_n -= 1
                    else:
                        old_n -= 1
                    if min(old_n, new_n) < 0:
                        raise ValueError("El tamaño del bloque no coincide.")
                    section.append(row)
                    changes[row] += 1
                    i += 1
                    if i < len(lines) and lines[i] == NO_LF:
                        section.append(NO_LF)
                        i += 1
        elif not modes:
            raise ValueError("Falta un cambio textual o de modo.")
        if i < len(lines) and not SECTION.fullmatch(lines[i]):
            raise ValueError("Metadatos o texto adicional fuera de un bloque.")
        files[name] = ("\n".join(section) + "\n", changes, modes)
    return files


DIFF = ["--no-ext-diff", "--no-textconv", "--no-color", "--no-renames",
        "--src-prefix=a/", "--dst-prefix=b/", "-U0"]


def _commit_patch(root, commits):
    if not isinstance(commits, list) or not 1 <= len(commits) <= 64:
        raise ValueError("Indicá una serie de commits propios.")
    base = previous = None
    for ref in commits:
        if not isinstance(ref, str) or not re.fullmatch(r"[0-9a-fA-F]{7,64}", ref):
            raise ValueError("Usá identificadores hexadecimales de commit.")
        ancestry = _git(root, ["rev-list", "--parents", "-n", "1", ref + "^{commit}"]).split()
        if len(ancestry) != 2:
            raise ValueError("Cada commit debe tener un único padre.")
        commit, parent = [x.decode("ascii") for x in ancestry]
        if previous and parent != previous:
            raise ValueError("Los commits deben ser contiguos y estar en orden.")
        base = base or parent
        previous = commit
    _git(root, ["merge-base", "--is-ancestor", previous, "HEAD"])
    return _decoded(_git(root, ["diff", *DIFF, base, previous, "--"]))


def _check_workspace_patch(root, files, patch):
    _git(root, ["apply", "--reverse", "--check", "--unidiff-zero", "--whitespace=nowarn", "-"],
         data=patch.encode("utf-8"))
    # Reverse application alone cannot establish the authenticity of deleted
    # text. Each submitted line must also occur in an actual Git diff for the
    # same file. Selected hunks in mixed files can omit unrelated changes.
    has_head = bool(_git(root, ["rev-parse", "--verify", "--quiet", "HEAD"], accepted=(0, 1)))
    for name, (_, changes, modes) in files.items():
        tracked = bool(_git(root, ["ls-files", "--", name]))
        candidates = []
        if has_head:
            candidates.append(_git(root, ["diff", *DIFF, "HEAD", "--", name]))
        if tracked:
            candidates.append(_git(root, ["diff", *DIFF, "--", name]))
        elif (root / name).is_file():
            visible = _git(root, ["ls-files", "--others", "--exclude-standard", "-z", "--", name])
            if visible != name.encode("utf-8") + b"\x00":
                raise ValueError("El archivo nuevo está ignorado o no aparece en el árbol de trabajo.")
            candidates.append(_git(root, ["diff", *DIFF, "--no-index", "--", "/dev/null", name], accepted=(1,)))
        for raw in candidates:
            if raw:
                candidate = _parse(root, _decoded(raw)).get(name)
                if candidate and changes <= candidate[1] and (not modes or modes == candidate[2]):
                    break
        else:
            raise ValueError("El parche incluye cambios que Git no confirma para ese archivo.")


def build_packet(root: Path, spec: dict) -> tuple[str, str]:
    root = Path(root).resolve()
    if not isinstance(spec, dict) or spec.keys() - {
        "objective", "requirements", "decisions", "tests", "commits", "patch",
    }:
        raise ValueError("Formato de tarea no válido.")
    if not isinstance(spec.get("objective"), str) or not spec["objective"].strip():
        raise ValueError("Falta el objetivo.")
    meta = {"objective": spec["objective"]}
    for key in ("requirements", "decisions", "tests"):
        items = spec.get(key)
        if not isinstance(items, list) or not all(isinstance(s, str) and s.strip() for s in items):
            raise ValueError(f"{key} requiere una lista de textos.")
        meta[key] = items
    if len(json.dumps(meta, ensure_ascii=False).encode("utf-8")) > MAX_METADATA:
        raise ValueError("El contexto de la tarea excede el límite.")
    if ("commits" in spec) == ("patch" in spec):
        raise ValueError("Usá exactamente una fuente: commits propios o un parche acotado.")
    patch = _commit_patch(root, spec["commits"]) if "commits" in spec else spec["patch"]
    if not isinstance(patch, str):
        raise ValueError("El parche debe ser texto.")
    patch = patch.replace("\r\n", "\n")
    files = _parse(root, patch)
    if "patch" in spec:
        _check_workspace_patch(root, files, patch)
    else:
        _git(root, ["apply", "--reverse", "--check", "--unidiff-zero", "--whitespace=nowarn", "-"],
             data=patch.encode("utf-8"))
    canonical = "".join(files[name][0] for name in sorted(files))
    texts = [meta["objective"], *meta["requirements"], *meta["decisions"], *meta["tests"], canonical]
    if any(SECRET.search(value) for value in texts):
        raise ValueError("El paquete contiene material que parece una credencial.")
    return json.dumps({**meta, "changes": canonical}, ensure_ascii=False), hashlib.sha256(canonical.encode()).hexdigest()
