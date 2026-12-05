import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import claude_client as client


class ClaudeClientTests(unittest.TestCase):
    def test_success_returns_only_the_report(self):
        raw = json.dumps({"subtype": "success", "result": "  informe\n", "session_id": "metadata"})
        self.assertEqual(client._parse_result(raw, "ignored", 0), "informe")

    def test_records_model_ids_from_usage_without_saving_session_metadata(self):
        raw = json.dumps({
            "subtype": "success", "result": "informe", "session_id": "private-session",
            "modelUsage": {"claude-fable-5-2": {"outputTokens": 10}, "wrong\ntext": {}},
        })
        self.assertEqual(client._parse_result(raw, "", 0),
                         "informe\n\n**Modelos registrados por Claude Code** claude-fable-5-2")

    def test_read_rules_exclude_workspace_environment_and_runtime_files(self):
        blocked = client.READ_SETTINGS["permissions"]["deny"]
        self.assertTrue({"Read(**/env.dev)", "Read(**/files/**)", "Read(**/*.log)",
                         "Read(**/.claude/projects/**)", "Read(**/.codex/sessions/**)"}
                        .issubset(blocked))

    def test_rate_limit_keeps_only_the_reset(self):
        raw = json.dumps({"subtype": "success", "is_error": True,
                          "result": "You've hit your limit · resets 3pm (America/Argentina/Buenos_Aires) [private]"})
        with self.assertRaises(client.ReviewUnavailable) as error:
            client._parse_result(raw, "", 1)
        self.assertIn("3pm (America/Argentina/Buenos_Aires)", str(error.exception))
        self.assertNotIn("private", str(error.exception))

    def test_structured_quota_timestamp(self):
        raw = json.dumps({"subtype": "error", "errors": ["rate_limit"],
                          "rate_limit_info": {"resetsAt": 1704067200000}})
        with self.assertRaisesRegex(client.ReviewUnavailable, r"2024-01-01T00:00:00\+00:00"):
            client._parse_result(raw, "", 1)

    def test_non_json_error_does_not_reflect_debug_or_user_data(self):
        with self.assertRaises(client.ReviewUnavailable) as error:
            client._parse_result("", "Authentication failed for private@example.com", 1)
        self.assertEqual(str(error.exception), "Claude Code necesita autenticación.")

    def test_invalid_and_truncated_results_are_not_reviews(self):
        for raw in ("success", "[]", '{"subtype":"success","result":""}',
                    '{"subtype":"success","stop_reason":"max_tokens","result":"parcial"}'):
            with self.subTest(raw=raw), self.assertRaises(client.ReviewUnavailable):
                client._parse_result(raw, "", 0)

    def test_oversize_packet_never_invokes_claude(self):
        with patch.object(client, "find_claude") as lookup:
            with self.assertRaises(client.ReviewUnavailable):
                client.run_review("x" * (client.MAX_PACKET_BYTES + 1))
            lookup.assert_not_called()

    def test_packet_is_stdin_and_directory_is_empty(self):
        with patch.object(client, "find_claude", return_value=Path("claude.exe")), \
                patch.object(client.subprocess, "Popen") as start:
            def launch(cmd, **options):
                self.assertEqual(list(Path(options["cwd"]).iterdir()), [])
                self.assertNotIn("private packet", cmd)
                self.assertIn("--restricted", cmd)
                self.assertEqual(cmd[cmd.index("--tools") + 1], "")
                self.assertIn("--strict-mcp-config", cmd)
                self.assertIn("mcp__*", cmd)
                self.assertNotIn("--add-dir", cmd)
                options["stdout"].write(b'{"subtype":"success","result":"ok"}')
                proc = start.return_value
                proc.returncode = 0
                return proc
            start.side_effect = launch
            self.assertEqual(client.run_review("private packet"), "ok")
            start.return_value.communicate.assert_called_once_with(input=b"private packet", timeout=300)

    def test_workspace_folders_are_readable_but_nothing_else(self):
        with tempfile.TemporaryDirectory() as tmp:
            project = Path(tmp).resolve()
            with patch.object(client, "find_claude", return_value=Path("claude.exe")), \
                    patch.object(client.subprocess, "Popen") as start:
                def launch(cmd, **options):
                    self.assertEqual(list(Path(options["cwd"]).iterdir()), [])
                    self.assertNotIn("private packet", cmd)
                    self.assertIn("--restricted", cmd)
                    self.assertEqual(cmd[cmd.index("--tools") + 1], "Read,Grep,Glob")
                    self.assertIn("mcp__*", cmd)
                    self.assertNotIn("--permission-mode", cmd)
                    # The missing folder is skipped; the variadic list ends at the next option.
                    position = cmd.index("--add-dir")
                    self.assertEqual(cmd[position + 1], str(project))
                    self.assertTrue(cmd[position + 2].startswith("--"))
                    settings = json.loads(cmd[cmd.index("--settings") + 1])["permissions"]
                    for rule in ("Read(**/.env*)", "Read(**/.git/**)", "Read(**/auth.json)", "Read(**/*.pem)"):
                        self.assertIn(rule, settings["deny"])
                    self.assertEqual(settings["disableBypassPermissionsMode"], "disable")
                    prompt = cmd[cmd.index("--system-prompt") + 1]
                    self.assertIn(f"- Builder: {project}", prompt)
                    self.assertIn("tenés 5 minutos", prompt)
                    self.assertNotIn("Ausente", prompt)
                    options["stdout"].write(b'{"subtype":"success","result":"ok"}')
                    proc = start.return_value
                    proc.returncode = 0
                    return proc
                start.side_effect = launch
                folders = [("Builder", project), ("Ausente", project / "missing")]
                self.assertEqual(client.run_review("private packet", folders=folders), "ok")
                start.return_value.communicate.assert_called_once_with(input=b"private packet", timeout=300)

    def test_timeout_terminates_child(self):
        with patch.object(client, "find_claude", return_value=Path("claude.exe")), \
                patch.object(client.subprocess, "Popen") as start, \
                patch.object(client, "_terminate_tree") as stop:
            start.return_value.communicate.side_effect = client.subprocess.TimeoutExpired("claude", 2)
            with self.assertRaisesRegex(client.ReviewUnavailable, "2 segundos"):
                client.run_review("packet", timeout=2)
            stop.assert_called_once_with(start.return_value)


if __name__ == "__main__":
    unittest.main()
