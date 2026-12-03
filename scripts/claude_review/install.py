"""Register one workspace-scoped reviewer in Codex's user hooks (Python 3.11+)."""

import argparse
import json
import os
from pathlib import Path
import shlex
import stat
import subprocess
import sys
import tempfile
import tomllib

from timeouts import STOP_TIMEOUT_SECONDS

STATUS = "Revisión Claude del workspace (codex-claude-review)"
EVENTS = {"UserPromptSubmit": 8, "PostToolUse": 8, "Stop": STOP_TIMEOUT_SECONDS}


def command_for(runner, manifest):
    args = [str(Path(sys.executable).resolve()), "-E", "-s", "-B",
            str(runner), "--workspace", str(manifest), "hook"]
    if os.name != "nt":
        return shlex.join(args)
    # list2cmdline handles Windows argv quotes and spaces; shell expansion must
    # not reinterpret metacharacters from a workspace or executable path.
    if any(any(c in a for c in '%!&|^<>"`$\r\n') for a in args):
        raise ValueError("La ruta contiene caracteres de expansión de shell de Windows.")
    return subprocess.list2cmdline(args)


def registration(event, command):
    handler = {"type": "command", "command": command, "statusMessage": STATUS,
               "timeout": EVENTS[event]}
    group = {"hooks": [handler]}
    if event == "PostToolUse":
        group["matcher"] = "^apply_patch$"
    return group


def _groups(config):
    if not isinstance(config, dict):
        raise ValueError("La colección hooks debe ser un objeto.")
    for event, groups in config.items():
        if not isinstance(groups, list):
            raise ValueError(f"Formato de grupos inválido para {event}.")
        for group in groups:
            if not isinstance(group, dict) or not isinstance(group.get("hooks"), list):
                raise ValueError(f"Grupo incompleto en {event}.")
            for handler in group["hooks"]:
                if not isinstance(handler, dict):
                    raise ValueError(f"Handler inválido en {event}.")
                yield event, group, handler


def _unique_keys(pairs):
    obj = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError(f"Clave JSON duplicada: {key}.")
        obj[key] = value
    return obj


def configure(action, manifest, runner_dir, codex_home):
    manifest = Path(manifest).resolve()
    runner = (Path(runner_dir) / "review.py").resolve()
    if action not in {"install", "uninstall"}:
        raise ValueError("Acción de instalación desconocida.")
    if manifest.suffix.lower() != ".code-workspace" or (
        action == "install" and (not manifest.is_file() or not runner.is_file())
    ):
        raise ValueError("Indicá un .code-workspace válido y el directorio que contiene review.py.")
    command = command_for(runner, manifest)
    home = Path(codex_home).expanduser().resolve()
    home.mkdir(parents=True, exist_ok=True)
    target = home / "hooks.json"
    lock = home / ".codex-claude-review-install.lock"
    try:
        lock_handle = lock.open("x")
    except FileExistsError:
        raise ValueError(f"Hay otra instalación en curso. Revisá {lock} antes de reintentar.") from None
    try:
        lock_handle.close()
        if target.is_symlink():
            raise ValueError("hooks.json es un enlace simbólico; no se puede reemplazar con seguridad.")
        original = target.read_bytes() if target.exists() else None
        document = json.loads(original.decode("utf-8-sig"), object_pairs_hook=_unique_keys) if original is not None else {}
        if not isinstance(document, dict):
            raise ValueError("hooks.json debe contener un objeto JSON.")
        hooks = document.setdefault("hooks", {})

        def resembles_ours(handler):
            if handler.get("statusMessage", handler.get("status_message")) == STATUS:
                return True
            for key in ("command", "commandWindows", "command_windows"):
                cmd = str(handler.get(key, "")).replace("\\", "/").casefold()
                if str(runner).replace("\\", "/").casefold() in cmd and "--workspace" in cmd:
                    return True
            return False

        inline_file = home / "config.toml"
        if action == "install" and inline_file.is_file():
            inline = tomllib.loads(inline_file.read_text(encoding="utf-8-sig")).get("hooks", {})
            # Hook trust/settings tables are not event registrations.
            if not isinstance(inline, dict):
                raise ValueError("La tabla [hooks] de config.toml no es válida.")
            events = {event: groups for event, groups in inline.items() if isinstance(groups, list)}
            for event, _, handler in _groups(events):
                if resembles_ours(handler):
                    raise ValueError(f"El revisor ya está en config.toml (hooks.{event}); "
                                     "agregarlo a hooks.json duplicaría la ejecución.")

        # Upgrade only the exact Stop group written by the previous installer.
        previous_stop = registration("Stop", command)
        previous_stop["hooks"][0]["timeout"] = 105
        upgraded_stop = False
        found = set()
        for event, group, handler in _groups(hooks):
            if not resembles_ours(handler):
                continue
            if event == "Stop" and group == previous_stop:
                handler["timeout"] = STOP_TIMEOUT_SECONDS
                upgraded_stop = True
            if event not in EVENTS or group != registration(event, command) or event in found:
                raise ValueError(f"Conflicto en hooks.json ({event}): registro de revisión diferente o duplicado.")
            found.add(event)
        if action == "install":
            if found == set(EVENTS) and not upgraded_stop:
                return False
            for event in EVENTS:
                if event not in found:
                    hooks.setdefault(event, []).append(registration(event, command))
        else:
            if not found:
                return False
            for event in found:
                hooks[event].remove(registration(event, command))
                if not hooks[event]:
                    del hooks[event]

        encoded = (json.dumps(document, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
        temp = None
        try:
            with tempfile.NamedTemporaryFile(dir=home, prefix=".claude-hooks-",
                                             suffix=".tmp", delete=False) as handle:
                temp = Path(handle.name)
                handle.write(encoded)
                handle.flush()
                os.fsync(handle.fileno())
            if original is not None:
                temp.chmod(stat.S_IMODE(target.stat().st_mode))
            if (target.read_bytes() if target.exists() else None) != original:
                raise ValueError("hooks.json cambió durante la operación. Volvé a intentarlo.")
            os.replace(temp, target)
        finally:
            if temp is not None:
                temp.unlink(missing_ok=True)
        return True
    finally:
        lock.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("install", "uninstall"))
    parser.add_argument("--workspace", type=Path, required=True)
    parser.add_argument("--runner", type=Path, default=Path(__file__).resolve().parent)
    parser.add_argument("--codex-home", type=Path,
                        default=Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex"))
    args = parser.parse_args()
    try:
        changed = configure(args.action, args.workspace, args.runner, args.codex_home)
    except (OSError, ValueError) as exc:
        parser.exit(1, f"No se aplicó la configuración: {exc}\n")
    print("Configuración actualizada." if changed else "La configuración ya estaba en el estado pedido.")


if __name__ == "__main__":
    main()
