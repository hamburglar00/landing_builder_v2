"""Resolve task sources against the explicit VS Code multi-root workspace."""

import hashlib
import json
import os
from pathlib import Path
import re
import subprocess

from packet import MAX_PATCH, build_packet, scoped_git_environment


def _git_location(directory):
    try:
        probe = subprocess.run(
            ["git", "-C", str(directory), "rev-parse", "--path-format=absolute",
             "--show-toplevel", "--git-common-dir"],
            capture_output=True, timeout=8, env=scoped_git_environment(),
        )
        if probe.returncode == 0:
            top, common = probe.stdout.decode("utf-8").splitlines()
            return Path(top).resolve(), Path(common).resolve()
    except (OSError, UnicodeError, ValueError, subprocess.TimeoutExpired):
        pass
    return None


class Workspace:
    def __init__(self, manifest: Path):
        manifest = Path(os.path.abspath(manifest))
        self.manifest = manifest
        self.root = manifest.parent
        self.projects = {}
        try:
            if (manifest.name.casefold() != "proyectos.code-workspace" or
                    manifest.resolve() != manifest or manifest.stat().st_size > 96 * 1024):
                raise ValueError("Archivo de workspace inesperado.")
            folders = json.loads(manifest.read_bytes())["folders"]
            if not isinstance(folders, list) or not 1 <= len(folders) <= 64:
                raise ValueError("Listado de proyectos no válido.")
        except (OSError, UnicodeError, KeyError, TypeError, json.JSONDecodeError) as exc:
            raise ValueError("No se pudo leer el workspace de Proyectos.") from exc
        labels, paths = set(), set()
        for entry in folders:
            if not isinstance(entry, dict) or set(entry) != {"name", "path"}:
                raise ValueError("Carpeta de workspace no válida.")
            name, path = entry["name"], entry["path"]
            if (not isinstance(name, str) or not name.isprintable() or not name.strip() or
                    name != name.strip() or len(name) > 100 or name.casefold() in labels or
                    not isinstance(path, str) or not re.fullmatch(r"[\w-][\w. -]{0,90}", path) or
                    path.endswith((".", " ")) or path.casefold() in paths):
                raise ValueError("Las carpetas deben ser hijas inmediatas y únicas de Proyectos.")
            public = self.root / path
            physical = public.resolve()
            # The existing API2 folder is a Windows junction to this precise
            # checkout. Pin both ends so changing the junction cannot enlarge scope.
            trusted_api = (
                name == "API2" and public == Path.home() / "Desktop" / "V2" / "proyectos" / "api2"
                and physical == Path.home() / "Documents" / "GitHub" / "api2"
            )
            if physical != public and not trusted_api:
                raise ValueError("Una carpeta del manifiesto resuelve fuera de su ubicación.")
            labels.add(name.casefold())
            paths.add(path.casefold())
            self.projects[name] = (public, physical)

    def _locate(self, cwd):
        """Return the matching checkout only for paths inside its actual Git root."""
        cwd = Path(cwd)
        if not cwd.is_absolute() or ".." in cwd.parts:
            return None
        for name, (public, physical) in self.projects.items():
            alternate = self.root.parent / "CURSOR" / public.name
            for candidate in dict.fromkeys((public, physical, alternate)):
                if not cwd.is_relative_to(candidate):
                    continue
                suffix = cwd.relative_to(candidate)
                if ".git" in (part.casefold() for part in suffix.parts):
                    return None
                expected = alternate if candidate == alternate else physical
                if candidate.resolve() != expected or not cwd.is_dir() or cwd.resolve() != expected / suffix:
                    return None
                location = _git_location(cwd)
                if not location or location[0] != expected:
                    return None
                if candidate == alternate:
                    original = _git_location(physical)
                    if not original or original[0] != physical or original[1] != location[1]:
                        return None
                return name, expected
        return None

    def accepts(self, cwd: Path) -> bool:
        cwd = Path(cwd)
        return cwd == self.root or self._locate(cwd) is not None

    def readable_folders(self, packet: str) -> list[tuple[str, Path]]:
        """Folders the reviewer may read: every project, plus each checkout a diff came from."""
        folders = [(name, public) for name, (public, _) in self.projects.items()]
        try:
            document = json.loads(packet)
        except (ValueError, TypeError):
            return folders
        entries = document.get("projects") if isinstance(document, dict) else None
        known = {path.resolve() for _, path in folders}
        for entry in entries if isinstance(entries, list) else []:
            name = entry.get("project") if isinstance(entry, dict) else None
            root = entry.get("root") if isinstance(entry, dict) else None
            if not isinstance(name, str) or not isinstance(root, str):
                continue
            # The stored packet is re-checked: only a real checkout of that same project.
            located = self._locate(Path(root))
            if located and located[0] == name and located[1] not in known:
                known.add(located[1])
                folders.append((f"{name} (copia donde se verificó el diff)", located[1]))
        return folders

    def packet(self, cwd: Path, spec: dict) -> tuple[str, str]:
        cwd = Path(cwd)
        active = None if cwd == self.root else self._locate(cwd)
        if cwd != self.root and not active:
            raise ValueError("El turno no pertenece a Proyectos.")
        if not isinstance(spec, dict) or set(spec) != {
            "objective", "requirements", "decisions", "tests", "projects"
        }:
            raise ValueError("El paquete necesita contexto de tarea y la lista projects.")
        entries = spec["projects"]
        if not isinstance(entries, list) or not 1 <= len(entries) <= len(self.projects):
            raise ValueError("Seleccioná sólo los proyectos modificados en esta tarea.")
        meta = {key: spec[key] for key in ("objective", "requirements", "decisions", "tests")}
        selected = {}
        total = 0
        for entry in entries:
            if not isinstance(entry, dict) or set(entry) - {"project", "checkout", "patch", "commits"}:
                raise ValueError("Entrada de proyecto no válida.")
            name = entry.get("project")
            if not isinstance(name, str) or name not in self.projects or name in selected:
                raise ValueError("Nombre de proyecto desconocido o repetido.")
            public, _ = self.projects[name]
            if "checkout" in entry:
                value = entry["checkout"]
                if not isinstance(value, str):
                    raise ValueError("El checkout debe indicar la ruta absoluta de su raíz.")
                directory = Path(value)
            else:
                directory = active[1] if active and active[0] == name else public
            resolved = self._locate(directory)
            if not resolved or resolved[0] != name or directory.resolve() != resolved[1]:
                raise ValueError("La raíz solicitada no corresponde al proyecto.")
            source = {key: entry[key] for key in ("patch", "commits") if key in entry}
            packed, fingerprint = build_packet(resolved[1], {**meta, **source})
            changes = json.loads(packed)["changes"]
            total += len(changes.encode("utf-8"))
            if total > MAX_PATCH:
                raise ValueError("El conjunto de cambios de la tarea supera el límite.")
            selected[name] = (changes, fingerprint, resolved[1])
        # root tells the reviewer which checkout to read: the one the diff was verified in.
        projects = [{"project": name, "root": str(selected[name][2]), "changes": selected[name][0]}
                    for name in sorted(selected)]
        document = json.dumps({**meta, "projects": projects}, ensure_ascii=False)
        keys = [[name, selected[name][1]] for name in sorted(selected)]
        digest = hashlib.sha256(json.dumps(keys, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()
        return document, digest
