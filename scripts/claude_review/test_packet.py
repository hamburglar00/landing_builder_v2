import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

from packet import build_packet


class ReviewPacketTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.git("init", "-q")
        self.git("config", "user.name", "Test")
        self.git("config", "user.email", "test@example.invalid")
        self.git("config", "core.autocrlf", "false")
        self.write("original.py", "a = 0\nother = 0\n" + "\n" * 8 + "b = 0\n")
        self.git("add", "original.py")
        self.git("commit", "-qm", "initial")
        self.meta = {"objective": "Adjust value", "decisions": [], "requirements": ["Keep b"], "tests": []}

    def git(self, *args, code=0):
        p = subprocess.run(["git", "-c", "core.quotePath=false", *args], cwd=self.root,
                           capture_output=True, check=False)
        self.assertEqual(p.returncode, code)
        return p.stdout.decode().replace("\r\n", "\n")

    def write(self, name, data):
        target = self.root / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(data, encoding="utf-8", newline="\n")

    def addition(self, name):
        return self.git("diff", "--no-index", "-U0", "--", "/dev/null", name, code=1)

    def packet(self, **source):
        return build_packet(self.root, {**self.meta, **source})

    def test_selected_hunks_and_new_file_exclude_unrelated_changes(self):
        initial = (self.root / "original.py").read_text()
        self.write("original.py", initial.replace("a = 0", "a = 1"))
        partial = self.git("diff", "-U0", "--", "original.py")
        self.write("original.py", initial.replace("a = 0", "a = 1").replace("b = 0", "b = 'foreign'"))
        self.write("nuevo archivo.py", "propio = True\n")
        self.write("foreign.py", "foreign data\n")
        new = self.addition("nuevo archivo.py")
        packet, digest = self.packet(patch=partial + new)
        data = json.loads(packet)
        self.assertIn("propio", data["changes"])
        self.assertIn("a = 1", data["changes"])
        self.assertNotIn("foreign", packet)
        self.assertNotIn("other = 0", packet)
        self.meta["tests"] = ["another test"]
        self.assertEqual(digest, self.packet(patch=new + partial)[1])
        self.assertEqual(digest, self.packet(patch=(partial + new).replace("\n", "\r\n"))[1])

    def test_owned_commits_omit_uncommitted_work_and_hashes_and_match_patch(self):
        self.write("a.py", "x = 1\n")
        a_patch = self.addition("a.py")
        self.git("add", "a.py")
        self.git("commit", "-qm", "foreign discussion in commit message")
        a = self.git("rev-parse", "HEAD").strip()
        self.write("b.py", "y = 1\n")
        b_patch = self.addition("b.py")
        self.git("add", "b.py")
        self.git("commit", "-qm", "b")
        b = self.git("rev-parse", "HEAD").strip()
        self.write("private.py", "private")
        packet, digest = self.packet(commits=[a[:8], b])
        self.assertNotIn("foreign discussion", packet)
        self.assertNotIn("private.py", packet)
        self.assertNotIn(a, packet)
        self.assertIn("x = 1", packet)
        self.assertIn("y = 1", packet)
        # The same canonical additions in a dirty tree have the same review fingerprint.
        self.git("reset", "-q", "--mixed", "HEAD~2")
        self.assertEqual(digest, self.packet(patch=a_patch + b_patch)[1])
        with self.assertRaises(ValueError):
            self.packet(commits=[a, b])

    def test_invalid_commit_order_and_stale_commit(self):
        self.write("a.py", "x\n")
        self.git("add", "a.py")
        self.git("commit", "-qm", "a")
        a = self.git("rev-parse", "HEAD").strip()
        self.write("a.py", "y\n")
        self.git("commit", "-qam", "b")
        b = self.git("rev-parse", "HEAD").strip()
        with self.assertRaises(ValueError):
            self.packet(commits=[b, a])
        with self.assertRaises(ValueError):
            self.packet(commits=[a])
        for value in (["HEAD"], [], [a, "not-a-commit"]):
            with self.subTest(value=value), self.assertRaises(ValueError):
                self.packet(commits=value)

    def test_rejects_fabricated_context_and_deleted_lines(self):
        self.write("original.py", (self.root / "original.py").read_text().replace("a = 0", "a = 1"))
        diff = self.git("diff", "-U0", "--", "original.py")
        for bad in ("explain\n" + diff, diff + "tail\n", diff.replace("-a = 0", "-invented"),
                    diff.replace("+a = 1", "+wrong"), diff.replace("+++ b/original.py", "+++ b/foreign.py"),
                    diff.replace("index ", "arbitrary "), self.git("diff", "--", "original.py")):
            with self.subTest(), self.assertRaises(ValueError):
                self.packet(patch=bad)

    def test_forbidden_paths_content_and_inputs(self):
        self.write("normal.py", "x\n")
        diff = self.addition("normal.py")
        for path in ("../outside.py", ".git/config", ".env.production", ".codex/sessions/test",
                     "secret.key", "folder/aux.txt", ".claude/projects/records.jsonl", "output/session",
                     ".local/archive", "tmp/debug"):
            with self.subTest(path=path), self.assertRaises(ValueError):
                self.packet(patch=diff.replace("normal.py", path))
        self.meta["objective"] = "gh" + "p_" + "x" * 40
        with self.assertRaises(ValueError):
            self.packet(patch=diff)
        self.meta["objective"] = "Normal"
        with self.assertRaises(ValueError):
            self.packet(patch=diff, commits=["12345678"])
        self.write(".gitignore", "normal.py\n")
        with self.assertRaises(ValueError):
            self.packet(patch=diff)
        with self.assertRaises(ValueError):
            self.packet(patch=diff.replace("x\n", "\x00\n"))

    def test_private_agent_records_are_excluded_at_any_package_depth(self):
        for folder in ("apps/ui/.claude/projects", "packages/lib/.codex/sessions"):
            with self.subTest(folder=folder):
                name = folder + "/sample.jsonl"
                self.write(name, "unrelated historical conversation fixture\n")
                patch = self.addition(name)
                with self.assertRaisesRegex(ValueError, "estado local"):
                    self.packet(patch=patch)
                self.git("add", "--", name)
                self.git("commit", "-qm", "fixture")
                with self.assertRaisesRegex(ValueError, "estado local"):
                    self.packet(commits=[self.git("rev-parse", "HEAD").strip()])

    def test_private_environment_and_runtime_files_are_excluded(self):
        for name in ("apps/api/env.dev", "apps/api/logs/example.txt", "apps/api/example.log",
                     "apps/api/subscription_proofs/example.txt"):
            with self.subTest(name=name):
                self.write(name, "synthetic fixture\n")
                with self.assertRaisesRegex(ValueError, "ruta privada"):
                    self.packet(patch=self.addition(name))

    def test_project_agent_configuration_remains_reviewable_in_subpackages(self):
        for name in ("apps/ui/.codex/hooks.json", "apps/ui/.claude/skills/sample/SKILL.md"):
            with self.subTest(name=name):
                self.write(name, "example config\n")
                self.assertIn(name, self.packet(patch=self.addition(name))[0])

    def test_missing_final_newline_and_deletion(self):
        self.write("plain.txt", "sin salto")
        patch = self.addition("plain.txt")
        result, _ = self.packet(patch=patch)
        self.assertIn("No newline at end of file", result)
        (self.root / "original.py").unlink()
        result, _ = self.packet(patch=self.git("diff", "-U0", "--", "original.py"))
        self.assertIn("deleted file mode", result)

    def test_symlink_not_sent(self):
        try:
            os.symlink(self.root / "original.py", self.root / "link.py")
        except OSError:
            self.skipTest("OS doesn't grant creation of symlinks")
        with self.assertRaises(ValueError):
            self.packet(patch=self.addition("link.py"))

    @unittest.skipUnless(os.name == "nt", "Windows junction")
    def test_windows_junction_not_sent(self):
        target = self.root / "original_dir"
        target.mkdir()
        self.write("original_dir/example.py", "x\n")
        proc = subprocess.run(["cmd.exe", "/d", "/c", "mklink", "/J", "linked", "original_dir"],
                              cwd=self.root, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if proc.returncode != 0:
            self.skipTest("Junction creation unavailable")
        patch = self.addition("original_dir/example.py").replace("original_dir/", "linked/")
        with self.assertRaisesRegex(ValueError, "reanálisis"):
            self.packet(patch=patch)


if __name__ == "__main__":
    unittest.main()
