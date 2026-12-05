from contextlib import chdir
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from workspace import Workspace


class WorkspaceTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.temp = Path(temp.name).resolve()
        self.root = self.temp / "proyectos"
        self.root.mkdir()
        self.cursor = self.temp / "CURSOR"
        self.cursor.mkdir()
        self.builder = self.cursor / "landing-builder"
        self.atrio = self.root / "internal-chat"
        self.init(self.builder)
        self.init(self.atrio)
        self.public = self.root / self.builder.name
        self.git(self.builder, "worktree", "add", "-qb", "published", str(self.public))
        self.manifest = self.root / "Proyectos.code-workspace"
        self.folders = [{"name": "Builder", "path": "landing-builder"},
                        {"name": "Atrio", "path": "internal-chat"}]
        self.write_manifest(self.folders)
        self.workspace = Workspace(self.manifest)
        self.meta = {"objective": "Revisar la tarea", "tests": [], "requirements": [], "decisions": []}

    def write_manifest(self, folders):
        self.manifest.write_text(json.dumps({"folders": folders}), encoding="utf-8-sig")

    def git(self, directory, *args, expected=0):
        proc = subprocess.run(["git", *args], cwd=directory, capture_output=True)
        self.assertEqual(expected, proc.returncode, proc.stderr.decode(errors="replace"))
        return proc.stdout.decode("utf-8")

    def init(self, directory):
        directory.mkdir(parents=True)
        self.git(directory, "init", "-q")
        self.git(directory, "config", "user.name", "Test")
        self.git(directory, "config", "user.email", "test@example.invalid")
        (directory / "base.py").write_text("value = 0\n", encoding="utf-8", newline="\n")
        self.git(directory, "add", "base.py")
        self.git(directory, "commit", "-qm", "initial")

    def change(self, checkout, content):
        (checkout / "base.py").write_text(content + "\n", encoding="utf-8", newline="\n")
        return self.git(checkout, "diff", "-U0")

    def test_relative_manifest_from_root_and_member_selects_same_projects(self):
        with chdir(self.root):
            from_root = Workspace(Path(self.manifest.name))
        with chdir(self.public):
            from_member = Workspace(Path("..") / self.manifest.name)
        self.assertEqual(from_member.manifest, self.manifest)
        self.assertEqual(from_member.root, from_root.root)
        self.assertEqual(from_member.projects, from_root.projects)

    def test_membership_and_nested_or_other_checkouts(self):
        for yes in (self.root, self.public, self.builder, self.atrio):
            self.assertTrue(self.workspace.accepts(yes))
        subdir = self.builder / "src"
        subdir.mkdir()
        self.assertTrue(self.workspace.accepts(subdir))
        nested = self.public / "nested"
        self.init(nested)
        temp_worktree = self.cursor / "restored-backup"
        self.git(self.builder, "worktree", "add", "--detach", str(temp_worktree))
        wrong_repo = self.cursor / "internal-chat"
        self.init(wrong_repo)
        for no in (temp_worktree, wrong_repo, nested, self.public / ".git", self.temp):
            self.assertFalse(self.workspace.accepts(no), str(no))

    def test_multi_repo_one_packet_selects_own_hunks_and_active_checkout(self):
        a = self.change(self.builder, "value = 'from CURSOR'")
        self.change(self.public, "value = 'unrelated project checkout'")
        b = self.change(self.atrio, "value = 'Atrio'")
        (self.atrio / "private.txt").write_text("private file", encoding="utf-8")
        scope = [{"project": "Builder", "patch": a}, {"project": "Atrio", "patch": b}]
        packed, digest = self.workspace.packet(self.builder, {**self.meta, "projects": scope})
        self.assertEqual([p["project"] for p in json.loads(packed)["projects"]], ["Atrio", "Builder"])
        self.assertIn("from CURSOR", packed)
        self.assertNotIn("private file", packed)
        self.assertNotIn("unrelated project checkout", packed)
        scope[0]["checkout"] = str(self.builder)
        self.assertEqual(digest, self.workspace.packet(self.root, {
            **self.meta, "tests": ["again"], "projects": list(reversed(scope)),
        })[1])
        with self.assertRaises(ValueError):
            self.workspace.packet(self.root, {**self.meta, "projects": [{"project": "Builder", "patch": a}]})

    def test_same_diff_different_projects_gets_separate_fingerprint(self):
        a = self.change(self.public, "value = 1")
        self.change(self.atrio, "value = 1")
        first = self.workspace.packet(self.root, {**self.meta, "projects": [{"project": "Builder", "patch": a}]})
        second = self.workspace.packet(self.root, {**self.meta, "projects": [{"project": "Atrio", "patch": a}]})
        self.assertNotEqual(first[1], second[1])

    def test_env_pointing_at_another_repo_does_not_redirect_git(self):
        a = self.change(self.public, "value = 'own change'")
        self.change(self.atrio, "value = 'different unrelated checkout'")
        foreign = self.atrio / ".git"
        with patch.dict(os.environ, {"GIT_DIR": str(foreign), "GIT_WORK_TREE": str(self.atrio),
                                     "GIT_INDEX_FILE": str(foreign / "index"),
                                     "GIT_OBJECT_DIRECTORY": str(foreign / "objects")}):
            self.assertTrue(self.workspace.accepts(self.public))
            packet, _ = self.workspace.packet(self.public, {**self.meta, "projects": [
                {"project": "Builder", "patch": a},
            ]})
            self.assertIn("own change", packet)
            self.assertNotIn("different unrelated checkout", packet)

    def test_reviewer_reads_every_project_plus_the_checkout_of_each_diff(self):
        a = self.change(self.builder, "value = 3")
        packed, _ = self.workspace.packet(self.builder, {**self.meta, "projects": [
            {"project": "Builder", "patch": a},
        ]})
        self.assertEqual(Path(json.loads(packed)["projects"][0]["root"]), self.builder)
        folders = self.workspace.readable_folders(packed)
        self.assertEqual([path for _, path in folders], [self.public, self.atrio, self.builder])
        self.assertEqual([name for name, _ in folders[:2]], ["Builder", "Atrio"])
        # A forged root, another project's folder or a malformed packet never widens access.
        for root in (str(self.temp), str(self.atrio), str(self.atrio / ".git"), "relative"):
            forged = json.dumps({"projects": [{"project": "Builder", "root": root}]})
            self.assertEqual(self.workspace.readable_folders(forged), folders[:2], root)
        for invalid in ("", "not json", "[]", '{"projects": 3}', '{"projects": [1]}'):
            self.assertEqual(self.workspace.readable_folders(invalid), folders[:2], invalid)

    def test_reject_invalid_metadata_foreign_root_and_mismatched_checkouts(self):
        a = self.change(self.builder, "value = 2")
        entry = {"project": "Builder", "patch": a}
        for entries in ([], [entry, entry], [{"project": "Elsewhere", "patch": a}],
                        [{**entry, "checkout": str(self.atrio)}], [{**entry, "checkout": "other"}],
                        [{**entry, "checkout": str(self.temp)}], [{**entry, "extra": 2}]):
            with self.subTest(), self.assertRaises(ValueError):
                self.workspace.packet(self.root, {**self.meta, "projects": entries})
        with self.assertRaises(ValueError):
            self.workspace.packet(self.temp, {**self.meta, "projects": [entry]})

    def test_manifest_cannot_expand_to_parent_or_unc_path(self):
        for invalid in ["../CURSOR/landing-builder", ".", "..", "/other", r"\\server\share", "dir/child",
                        r"C:\outside", "x:escape"]:
            self.write_manifest([{"name": "Builder", "path": invalid}])
            with self.subTest(path=invalid), self.assertRaises(ValueError):
                Workspace(self.manifest)

    @unittest.skipUnless(os.name == "nt", "Windows junction")
    def test_junction_then_parent_cannot_select_an_external_manifest(self):
        outside = self.temp / "outside"
        target = outside / "child"
        target.mkdir(parents=True)
        foreign = json.dumps({"folders": [{"name": "Foreign", "path": "private"}]})
        for folder in (outside, target):
            (folder / self.manifest.name).write_text(foreign, encoding="utf-8")
        junction = self.root / "shortcut"
        subprocess.run(["cmd.exe", "/d", "/c", "mklink", "/J", junction.name, str(target)],
                       cwd=self.root, capture_output=True, check=True)
        with chdir(self.root):
            through_parent = Workspace(Path(junction.name) / ".." / self.manifest.name)
            self.assertEqual(through_parent.manifest, self.manifest)
            self.assertEqual(through_parent.projects, self.workspace.projects)
            with self.assertRaises(ValueError):
                Workspace(Path(junction.name) / self.manifest.name)
        self.assertFalse(through_parent.accepts(target))

    @unittest.skipUnless(os.name == "nt", "Windows junction")
    def test_exact_api2_junction_supported_and_other_target_rejected(self):
        fake_home = self.temp / "home"
        base = fake_home / "Desktop" / "V2" / "proyectos"
        base.mkdir(parents=True)
        target = fake_home / "Documents" / "GitHub" / "api2"
        self.init(target)
        branch = base / "api2"
        def link(name, dest):
            result = subprocess.run(["cmd.exe", "/d", "/c", "mklink", "/J", name, str(dest)],
                                    cwd=base, capture_output=True)
            self.assertEqual(result.returncode, 0)
        link("api2", target)
        manifest = base / "Proyectos.code-workspace"
        manifest.write_text(json.dumps({"folders": [{"name": "API2", "path": "api2"}]}), encoding="utf-8")
        with patch.object(Path, "home", return_value=fake_home):
            workspace = Workspace(manifest)
            self.assertTrue(workspace.accepts(branch))
            self.assertTrue(workspace.accepts(target))
            a = self.change(target, "value = 2")
            result, _ = workspace.packet(branch, {**self.meta, "projects": [{"project": "API2", "patch": a}]})
            self.assertIn("value = 2", result)
            branch.rmdir()
            link("api2", self.atrio)
            self.assertFalse(workspace.accepts(branch))
            with self.assertRaises(ValueError):
                Workspace(manifest)


if __name__ == "__main__":
    unittest.main()
