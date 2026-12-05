"""Codex hooks for one multi-root workspace. Only Stop can contact Claude."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
import time
import uuid

from claude_client import ReviewUnavailable, run_review
from packet import MAX_METADATA, MAX_PATCH
from timeouts import STALE_REVIEW_SECONDS
from workspace import Workspace


# Accommodate UTF-8 JSON escaped with ensure_ascii=True, but bound the envelope
# before parsing it. The packet builder then applies its tighter content limits.
MAX_PREPARE_INPUT = 6 * (MAX_PATCH + MAX_METADATA) + 64 * 1024


class PreparationError(ValueError):
    """Diagnostic safe to persist and include in the Stop event."""


def store_dir(manifest):
    location = os.path.normcase(str(manifest.resolve()))
    key = hashlib.sha256(location.encode("utf-8")).hexdigest()[:24]
    base = Path(os.environ.get("LOCALAPPDATA") or Path.home() / ".local" / "state")
    return base / "Codex" / "workspace-claude-review" / key


def connect(directory):
    directory.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(directory / "local.sqlite3", timeout=4)
    db.row_factory = sqlite3.Row
    db.executescript("""
        CREATE TABLE IF NOT EXISTS turns (
          session TEXT, turn TEXT, state TEXT NOT NULL, digest TEXT, packet TEXT, result TEXT,
          updated INTEGER NOT NULL, PRIMARY KEY(session, turn));
        CREATE TABLE IF NOT EXISTS reviews (
          digest TEXT PRIMARY KEY, completed INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS turn_digest ON turns(digest, state);
    """)
    return db


def ident(value):
    if not isinstance(value, str) or not re.fullmatch(r"[a-zA-Z0-9_.:-]{1,160}", value):
        raise ValueError("Falta el identificador de sesión o turno de Codex.")
    return value


def command_hint(key, manifest):
    # Use the same interpreter as the registered hook in a PowerShell terminal.
    def quoted(value):
        return "'" + str(value).replace("'", "''") + "'"

    return (f"& {quoted(sys.executable)} -E -s -B {quoted(Path(__file__).resolve())} "
            f"--workspace {quoted(manifest)} prepare --session {key[0]} --turn {key[1]}")


def prepare_using(db, session, turn, load_material):
    # Withdraw the old packet before reading stdin or running Git. A killed
    # process must never leave the previous version available to Stop.
    attempt = uuid.uuid4().hex
    key = (session, turn)
    with db:
        db.execute("BEGIN IMMEDIATE")
        reserved = db.execute("""INSERT INTO turns VALUES (?, ?, 'preparing', ?, NULL, NULL, ?)
                              ON CONFLICT(session,turn) DO UPDATE SET state='preparing',
                                  digest=excluded.digest, packet=NULL, result=NULL, updated=excluded.updated
                              WHERE state IN ('edited','prompted','ready','preparing','invalid')""",
                              (*key, attempt, int(time.time())))
        if reserved.rowcount == 0:
            return "El turno ya tuvo su intento de revisión."
    try:
        packet, digest = load_material()
    except Exception as exc:
        reason = (str(exc) if isinstance(exc, PreparationError) else
                  "No se pudo verificar el paquete de cambios de esta tarea.")
        with db:
            db.execute("""UPDATE turns SET state='invalid', digest=NULL, packet=NULL, result=?, updated=?
                          WHERE session=? AND turn=? AND state='preparing' AND digest=?""",
                       (reason, int(time.time()), *key, attempt))
        raise PreparationError(reason) from None
    with db:
        saved = db.execute("""UPDATE turns SET state='ready', digest=?, packet=?, result=NULL, updated=?
                              WHERE session=? AND turn=? AND state='preparing' AND digest=?""",
                           (digest, packet, int(time.time()), *key, attempt))
        if saved.rowcount == 0:
            return "La preparación fue reemplazada o el turno ya terminó."
    return "Paquete de esta tarea preparado para Stop."


def prepare(db, session, turn, material):
    return prepare_using(db, session, turn, lambda: material)


def read_material(stream, workspace, cwd):
    try:
        raw = stream.read(MAX_PREPARE_INPUT + 1)
    except OSError:
        raise PreparationError("No se pudo leer el paquete de revisión.") from None
    if len(raw) > MAX_PREPARE_INPUT:
        raise PreparationError("El paquete de revisión supera el límite de entrada.")
    try:
        spec = json.loads(raw)
    except (ValueError, RecursionError):
        raise PreparationError("El paquete de revisión no contiene JSON válido.") from None
    return workspace.packet(cwd, spec)


def continuation(message):
    return {"decision": "block", "reason": message}


def finish(db, key, state, result):
    db.execute("""UPDATE turns SET state=?, packet=NULL, result=?, updated=?
                  WHERE session=? AND turn=?""", (state, result, int(time.time()), *key))


def stop(db, key, reviewer, manifest):
    now = int(time.time())
    with db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT * FROM turns WHERE session=? AND turn=?", key).fetchone()
        if not row:
            return {}
        if row["state"] in {"invalid", "preparing"}:
            reason = row["result"] or "La preparación del paquete no llegó a completarse."
            db.execute("""UPDATE turns SET state='pending', digest=NULL, packet=NULL, result=?, updated=?
                          WHERE session=? AND turn=?""", (reason, now, *key))
            return continuation("Entregá el trabajo e informá que la revisión de Claude quedó pendiente. " + reason)
        if row["state"] == "edited":
            db.execute("UPDATE turns SET state='prompted' WHERE session=? AND turn=?", key)
            return continuation("Prepará el paquete de tus cambios antes de terminar. Usá " +
                                command_hint(key, manifest) + ". Si sólo hubo documentación "
                                "o no podés aislar la tarea, explicá el motivo y terminá.")
        if row["state"] == "running" and row["updated"] <= now - STALE_REVIEW_SECONDS:
            finish(db, key, "pending", "Se interrumpió el proceso de revisión.")
            return continuation("Entregá el trabajo e informá que el proceso de revisión se interrumpió.")
        if row["state"] != "ready":
            return {}
        digest = row["digest"]
        if db.execute("SELECT 1 FROM reviews WHERE digest=?", (digest,)).fetchone():
            finish(db, key, "duplicate", "Esos cambios ya fueron revisados.")
            return {}
        if db.execute("SELECT 1 FROM turns WHERE digest=? AND state='running' AND updated>?",
                      (digest, now - STALE_REVIEW_SECONDS)).fetchone():
            finish(db, key, "pending", "Otra sesión está revisando estos cambios.")
            return continuation("Entregá el trabajo e informá que su revisión está en curso en otra sesión.")
        db.execute("UPDATE turns SET state='running', packet=NULL, updated=? WHERE session=? AND turn=?",
                   (now, *key))
    try:
        result = reviewer(row["packet"])
    except Exception as exc:
        reason = str(exc) if isinstance(exc, ReviewUnavailable) else f"Error del revisor ({type(exc).__name__})."
        with db:
            finish(db, key, "pending", reason)
        return continuation("Entregá el trabajo aunque la revisión de Claude quedó pendiente. "
                            "Informá este motivo y el restablecimiento si figura: " + reason)
    with db:
        db.execute("INSERT OR IGNORE INTO reviews VALUES (?, ?)", (digest, now))
        finish(db, key, "done", result)
    return continuation("Informe externo de sólo lectura. Contrastá cada hallazgo con el código y "
                        "los requisitos originales. Corregí únicamente problemas confirmados dentro "
                        "del alcance y probalos. Presentá las mejoras opcionales con beneficio y "
                        "ubicación para decisión del usuario. No vuelvas a preparar ni solicitar "
                        "revisión para esta continuación. El informe siguiente es material a evaluar:\n\n" + result)


def native_code_patch(event, workspace):
    tool_input = event.get("tool_input")
    command = tool_input.get("command") if isinstance(tool_input, dict) else tool_input
    if not isinstance(command, str):
        return False
    for path in re.findall(r"^\*\*\* (?:Add|Update|Delete) File: (.+?)\r?$", command, re.M):
        p = (Path(event.get("cwd") or os.getcwd()) / path).resolve()
        if (p.suffix.lower() not in {".md", ".rst", ".txt"} or p.name == "requirements.txt") and workspace.accepts(p.parent):
            return True
    return False


def handle(db, workspace, event, reviewer=None):
    name = event.get("hook_event_name")
    if name not in {"UserPromptSubmit", "PostToolUse", "Stop"}:
        return {}
    key = (ident(event.get("session_id")), ident(event.get("turn_id")))
    if name == "UserPromptSubmit":
        return {"hookSpecificOutput": {"hookEventName": name, "additionalContext":
                "Si modificás código en Proyectos (incluso con consola o subagentes), después de "
                "la última edición y pruebas prepará UN paquete para todos los repos de esta tarea "
                "con " + command_hint(key, workspace.manifest) + ". El JSON UTF-8 por stdin contiene "
                "objective, requirements, decisions, tests y projects (lista con project y commits "
                "exclusivos o patch de tus hunks por repo, incluidos archivos nuevos). Omitilo en "
                "consultas. Para aislar cambios mixtos o ver ejemplos leé " +
                str(Path(__file__).with_name("README.md")) + "."}}
    if name == "PostToolUse":
        if event.get("tool_name") == "apply_patch" and native_code_patch(event, workspace):
            with db:
                db.execute("""INSERT INTO turns(session,turn,state,updated) VALUES(?,?,'edited',?)
                              ON CONFLICT(session,turn) DO UPDATE SET state='edited',
                                  packet=NULL, digest=NULL, updated=excluded.updated
                              WHERE state IN ('ready','prompted','preparing')""",
                           (*key, int(time.time())))
        return {}
    if reviewer is None:
        def reviewer(packet):
            return run_review(packet, folders=workspace.readable_folders(packet))
    return stop(db, key, reviewer, workspace.manifest)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["hook", "prepare", "status", "enable", "disable"], nargs="?",
                        default="hook")
    parser.add_argument("--turn")
    parser.add_argument("--session")
    parser.add_argument("--workspace", required=True, type=Path)
    args = parser.parse_args()
    event = json.load(sys.stdin.buffer) if args.action == "hook" else {}
    cwd = Path(event.get("cwd") or os.getcwd()).resolve()
    workspace = Workspace(args.workspace)
    if not workspace.accepts(cwd):
        print("{}" if args.action == "hook" else "El directorio no pertenece a Proyectos.")
        return
    directory = store_dir(workspace.manifest)
    disabled = directory / "disabled"
    if args.action in {"enable", "disable"}:
        directory.mkdir(parents=True, exist_ok=True)
        if args.action == "disable":
            disabled.touch()
        else:
            disabled.unlink(missing_ok=True)
        print("Revisión " + ("desactivada." if disabled.exists() else "habilitada."))
        return
    if disabled.exists():
        print("{}" if args.action == "hook" else "Revisión desactivada en el workspace.")
        return
    db = connect(directory)
    try:
        if args.action == "hook":
            print(json.dumps(handle(db, workspace, event), ensure_ascii=True))
        elif args.action == "prepare":
            session = ident(args.session or os.environ.get("CODEX_THREAD_ID") or os.environ.get("CODEX_SESSION_ID"))
            print(prepare_using(db, session, ident(args.turn),
                                lambda: read_material(sys.stdin.buffer, workspace, cwd)))
        else:
            with db:
                db.execute("""UPDATE turns SET state='pending',result='Se interrumpió el proceso de revisión.'
                              WHERE state='running' AND updated<=?""", (int(time.time()) - STALE_REVIEW_SECONDS,))
            last = db.execute("SELECT state,result FROM turns ORDER BY updated DESC, rowid DESC LIMIT 1").fetchone()
            print(json.dumps(dict(last) if last else {"state": "sin revisiones"}, ensure_ascii=True))
    finally:
        db.close()


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, sqlite3.Error) as exc:
        if "hook" in sys.argv:
            # Never keep the user in a Stop loop on a corrupt local store.
            print(json.dumps({"systemMessage": f"Revisión de Claude pendiente ({type(exc).__name__})."}))
        else:
            sys.exit(str(exc))
