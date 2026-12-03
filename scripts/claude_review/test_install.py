import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import install


class InstallTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name).resolve()
        self.config = self.base / "fake-codex"
        self.config.mkdir()
        self.runner = self.base / "tool container"
        self.runner.mkdir()
        (self.runner / "review.py").touch()
        self.manifest = self.base / "My Projects.code-workspace"
        self.manifest.write_text('{"folders":[]}', encoding="utf-8")
        self.target = self.config / "hooks.json"

    def run_action(self, action="install"):
        return install.configure(action, self.manifest, self.runner, self.config)

    def read(self):
        return json.loads(self.target.read_bytes())

    def write(self, data):
        self.target.write_text(json.dumps(data), encoding="utf-8")

    def test_idempotent_registration_and_removal_preserve_foreign_configuration(self):
        foreign = {"description": "existing", "hooks": {
            "Stop": [{"matcher": "custom", "hooks": [{"type": "command", "command": "other"}]}],
            "SessionStart": [{"hooks": [{"type": "command", "command": "startup"}]}]}}
        self.write(foreign)
        inline = b'[[hooks.PreToolUse]]\n[[hooks.PreToolUse.hooks]]\ntype="command"\ncommand="custom"\n'
        toml = self.config / "config.toml"
        toml.write_bytes(inline)
        self.assertTrue(self.run_action())
        first = self.target.read_bytes()
        self.assertFalse(self.run_action())
        self.assertEqual(first, self.target.read_bytes())
        doc = self.read()
        self.assertEqual(list(install.EVENTS), ["UserPromptSubmit", "PostToolUse", "Stop"])
        for event, timeout in install.EVENTS.items():
            group = doc["hooks"][event][-1]
            handler, = group["hooks"]
            self.assertEqual(group.get("matcher"), "^apply_patch$" if event == "PostToolUse" else None)
            self.assertEqual(handler["timeout"], timeout)
            self.assertEqual(handler["command"], install.command_for(self.runner / "review.py", self.manifest))
            self.assertIn(str(self.manifest), handler["command"])
            self.assertIn(str(self.runner / "review.py"), handler["command"])
        self.assertTrue(self.run_action("uninstall"))
        self.assertFalse(self.run_action("uninstall"))
        self.assertEqual(self.read(), foreign)
        self.assertEqual(toml.read_bytes(), inline)

    def test_fresh_only_registers_the_three_hooks(self):
        self.assertTrue(self.run_action())
        self.assertEqual(set(self.read()["hooks"]), set(install.EVENTS))
        self.assertFalse((self.config / "config.toml").exists())

    def previous_config(self):
        self.run_action()
        doc = self.read()
        current, = doc["hooks"]["Stop"]
        current["hooks"][0]["timeout"] = 105
        foreign = {"hooks": [{"type": "command", "command": "other-review", "timeout": 105}]}
        doc["hooks"]["Stop"] = [foreign, current]
        doc["description"] = "preserve custom configuration"
        self.write(doc)
        return doc

    def test_upgrades_old_stop_in_place_and_second_install_preserves_bytes(self):
        expected = self.previous_config()
        self.assertTrue(self.run_action())
        expected["hooks"]["Stop"][1]["hooks"][0]["timeout"] = 330
        self.assertEqual(self.read(), expected)
        first = self.target.read_bytes()
        self.assertFalse(self.run_action())
        self.assertEqual(self.target.read_bytes(), first)

    def test_uninstalls_legacy_stop_and_keeps_neighboring_hooks(self):
        doc = self.previous_config()
        self.assertTrue(self.run_action("uninstall"))
        self.assertEqual(self.read(), {"description": doc["description"],
                                       "hooks": {"Stop": doc["hooks"]["Stop"][:1]}})

    def test_conflict_after_legacy_stop_leaves_original_file_untouched(self):
        doc = self.previous_config()
        duplicate = install.registration("Stop", install.command_for(self.runner / "review.py", self.manifest))
        doc["hooks"]["Stop"].append(duplicate)
        self.write(doc)
        previous = self.target.read_bytes()
        for action in ("install", "uninstall"):
            with self.assertRaisesRegex(ValueError, "Conflicto"):
                self.run_action(action)
            self.assertEqual(self.target.read_bytes(), previous)

    def test_invalid_config_stays_byte_identical(self):
        for bad in (b"bad json", b'{"hooks":{},"hooks":{}}', b'{"hooks":{"Stop":{}}}',
                    b'{"hooks":{"Stop":[{"hooks":[4]}]}}'):
            with self.subTest(bad=bad):
                self.target.write_bytes(bad)
                with self.assertRaises(ValueError):
                    self.run_action()
                self.assertEqual(self.target.read_bytes(), bad)

    def test_inline_collision_requires_resolution_before_install(self):
        cmd = install.command_for(self.runner / "review.py", self.manifest)
        inline = f'[[hooks.Stop]]\n[[hooks.Stop.hooks]]\ntype="command"\ncommand={json.dumps(cmd)}\n'.encode()
        toml = self.config / "config.toml"
        toml.write_bytes(inline)
        with self.assertRaisesRegex(ValueError, r"config.toml .*hooks.Stop"):
            self.run_action()
        self.assertEqual(toml.read_bytes(), inline)
        self.assertFalse(self.target.exists())

    def test_no_overwrite_or_uninstall_on_ambiguous_handler(self):
        self.run_action()
        doc = self.read()
        doc["hooks"]["Stop"][0]["hooks"][0]["command"] = "user-customized"
        self.write(doc)
        old = self.target.read_bytes()
        for action in ("install", "uninstall"):
            with self.assertRaisesRegex(ValueError, "Conflicto"):
                self.run_action(action)
            self.assertEqual(old, self.target.read_bytes())

    def test_partial_registration_recovers_missing_hook_without_duplicates(self):
        self.run_action()
        doc = self.read()
        del doc["hooks"]["UserPromptSubmit"]
        self.write(doc)
        self.assertTrue(self.run_action())
        self.assertTrue(all(len(groups) == 1 for groups in self.read()["hooks"].values()))

    def test_interrupted_replace_keeps_previous_file_and_cleans_temporary_lock(self):
        self.write({"hooks": {}})
        old = self.target.read_bytes()
        with patch.object(install.os, "replace", side_effect=PermissionError):
            with self.assertRaises(PermissionError):
                self.run_action()
        self.assertEqual(old, self.target.read_bytes())
        self.assertEqual(list(self.config.iterdir()), [self.target])

    def test_competing_installer_is_not_overwritten(self):
        lock = self.config / ".codex-claude-review-install.lock"
        lock.write_text("another process", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "otra instalación"):
            self.run_action()
        self.assertFalse(self.target.exists())
        self.assertEqual(lock.read_text(encoding="utf-8"), "another process")


if __name__ == "__main__":
    unittest.main()
