"""Exercise the local hooks and their durable state; no model or production services."""

import concurrent.futures
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import unittest
from unittest.mock import Mock, patch

import review
from packet import build_packet


class ReviewHookTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.git("init", "-q")
        self.git("config", "user.name", "Review test")
        self.git("config", "user.email", "review@example.invalid")
        self.git("config", "core.autocrlf", "false")
        self.write("owner.py", "flag = False\n")
        self.write("someone_else.py", "unchanged\n")
        self.git("add", "--", "owner.py", "someone_else.py")
        self.git("commit", "-qm", "base")
        self.workspace = Mock()
        self.workspace.manifest = self.root / "Proyectos.code-workspace"
        self.workspace.accepts.side_effect = lambda p: p.is_relative_to(self.root)
        self.directory = self.root / ".git" / "review-fixture"
        self.db = review.connect(self.directory)
        self.addCleanup(self.db.close)
        self.reviewer = Mock(return_value="Problemas para corregir: confirmar el contrato. Mejoras opcionales: ninguna.")
        self.transcript = self.root / "full-chat-sentinel.jsonl"
        self.write(self.transcript.name, "PRIVATE_CONVERSATION_ONLY_2581\n")

    def git(self, *args, code=0):
        p = subprocess.run(["git", *args], cwd=self.root, capture_output=True)
        self.assertEqual(code, p.returncode, p.stderr.decode("utf-8", errors="replace"))
        return p.stdout.decode("utf-8").replace("\r\n", "\n")

    def write(self, name, content):
        (self.root / name).write_text(content, encoding="utf-8", newline="\n")

    def payload(self, name, session="s", turn="t", **extra):
        return {"hook_event_name": name, "session_id": session, "turn_id": turn,
                "cwd": str(self.root), "transcript_path": str(self.transcript),
                "last_assistant_message": "PRIVATE_PRIOR_REPLY", **extra}

    def event(self, name, **kwargs):
        return review.handle(self.db, self.workspace, self.payload(name, **kwargs), reviewer=self.reviewer)

    def mark_edit(self, file="owner.py", **kwargs):
        # The editor's event describes the operation, not evidence for Claude.
        command = f"*** Begin Patch\n*** Update File: {file}\n@@\n-old\n+new\n*** End Patch"
        self.event("PostToolUse", tool_name="apply_patch", tool_input={"command": command},
                   tool_response={"success": True}, **kwargs)

    def spec(self, with_new=False):
        self.write("owner.py", "flag = True\n")
        patch = self.git("diff", "-U0", "--", "owner.py")
        if with_new:
            self.write("feature.py", "from owner import flag\n")
            patch += self.git("diff", "--no-index", "-U0", "--", "/dev/null", "feature.py", code=1)
        return {"objective": "Expose flag", "requirements": ["Follow the contract"],
                "decisions": ["Keep the reader"], "tests": ["Ran unit test"], "patch": patch}

    def prepare(self, spec, session="s", turn="t"):
        return review.prepare(self.db, session, turn, build_packet(self.root, spec))

    def state(self, session="s", turn="t"):
        return self.db.execute("SELECT state,packet,result FROM turns WHERE session=? AND turn=?",
                               (session, turn)).fetchone()

    def test_default_reviewer_reads_the_workspace_folders(self):
        self.workspace.readable_folders.return_value = [("Builder", self.root)]
        self.prepare(self.spec())
        with patch.object(review, "run_review", return_value="informe con contexto") as run:
            result = review.handle(self.db, self.workspace, self.payload("Stop"))
        run.assert_called_once()
        packet = run.call_args.args[0]
        self.assertIn("flag = True", packet)
        self.assertEqual(run.call_args.kwargs, {"folders": [("Builder", self.root)]})
        self.workspace.readable_folders.assert_called_once_with(packet)
        self.assertIn("informe con contexto", result["reason"])

    def test_question_skips_review_despite_foreign_edits_and_prompt_history(self):
        self.write("someone_else.py", "FOREIGN_EDIT\n")
        self.write("foreign-new.py", "FOREIGN_NEW\n")
        prompt = self.event("UserPromptSubmit", prompt="PRIVATE_USER_TEXT")
        self.assertNotIn("PRIVATE_", json.dumps(prompt))
        self.event("PostToolUse", tool_name="exec_command", tool_input={"cmd": "git status"})
        self.assertEqual(self.event("Stop"), {})
        self.reviewer.assert_not_called()

    def test_documentation_edit_alone_skips_review(self):
        self.write("notes.md", "some notes")
        self.mark_edit("notes.md")
        self.assertEqual(self.event("Stop"), {})
        self.reviewer.assert_not_called()

    def test_freeform_edit_and_powershell_hint(self):
        self.event("PostToolUse", tool_name="apply_patch",
                   tool_input="*** Begin Patch\n*** Add File: player.py\n+pass\n*** End Patch")
        self.assertEqual(self.state()["state"], "edited")
        hint = review.command_hint(("session-1", "turn-1"), self.root / "Leo's workspace")
        self.assertIn("Leo''s workspace'", hint)
        self.assertTrue(hint.startswith("& '"))
        self.assertIn("prepare --session session-1 --turn turn-1", hint)

    def test_resume_preparation_and_exactly_one_scoped_review(self):
        self.write("someone_else.py", "FOREIGN_EDIT\n")
        self.mark_edit()
        guard = self.event("Stop")
        self.assertEqual("block", guard["decision"])
        self.assertIn("prepare", guard["reason"])
        self.reviewer.assert_not_called()
        self.assertEqual(self.event("Stop", stop_hook_active=True), {})

        spec = self.spec(with_new=True)
        self.prepare(spec)
        result = self.event("Stop", stop_hook_active=True)
        self.assertEqual("block", result["decision"])
        self.assertIn(self.reviewer.return_value, result["reason"])
        self.reviewer.assert_called_once()
        packet = self.reviewer.call_args.args[0]
        self.assertNotIn("PRIVATE_", packet)
        self.assertNotIn("FOREIGN_", packet)
        self.assertNotIn(self.transcript.name, packet)
        data = json.loads(packet)
        for field in ("objective", "requirements", "decisions", "tests"):
            self.assertEqual(data[field], spec[field])
        self.assertIn("flag = True", data["changes"])
        self.assertIn("feature.py", data["changes"])
        self.assertIn("from owner import flag", data["changes"])
        self.assertIsNone(self.state()["packet"])

        self.mark_edit(file="feature.py")  # Codex corrects a finding in its continuation.
        self.prepare(spec)
        self.assertEqual(self.event("Stop", stop_hook_active=True), {})
        self.assertEqual(self.event("Stop"), {})
        self.assertEqual(self.reviewer.call_count, 1)

    def test_another_own_edit_invalidates_the_unsent_packet(self):
        self.prepare(self.spec())
        self.write("feature.py", "from owner import flag\n")
        self.mark_edit(file="feature.py")
        self.assertIn("prepare", self.event("Stop")["reason"])
        self.reviewer.assert_not_called()
        self.prepare(self.spec(with_new=True))
        self.event("Stop", stop_hook_active=True)
        self.assertIn("feature.py", self.reviewer.call_args.args[0])
        self.reviewer.assert_called_once()

    def test_failed_reprepare_drops_stale_packet_and_stop_reports_pending_once(self):
        old = self.spec()
        private = "PRIVATE_MATERIAL_SENTINEL"
        unreadable = Mock()
        unreadable.read.side_effect = OSError(private)
        self.workspace.packet.side_effect = ValueError(private)
        cases = (
            (io.BytesIO(("{" + private).encode()), "JSON"),
            (io.BytesIO(b"\xff\x01"), "JSON"),
            (unreadable, "leer"),
            (io.BytesIO(b"x" * (review.MAX_PREPARE_INPUT + 1)), "límite"),
            (io.BytesIO(b"{}"), "verificar"),
        )
        for i, (stream, expected) in enumerate(cases):
            turn = f"bad{i}"
            self.prepare(old, turn=turn)
            with self.subTest(expected=expected), self.assertRaises(review.PreparationError) as cm:
                review.prepare_using(self.db, "s", turn,
                                     lambda: review.read_material(stream, self.workspace, self.root))
            self.assertIn(expected, str(cm.exception))
            self.assertNotIn(private, str(cm.exception))
            row = self.db.execute("SELECT * FROM turns WHERE turn=?", (turn,)).fetchone()
            self.assertEqual(row["state"], "invalid")
            self.assertIsNone(row["packet"])
            self.assertIsNone(row["digest"])
            self.assertNotIn(private, row["result"])
            first_stop = self.event("Stop", turn=turn)
            self.assertIn("pendiente", first_stop["reason"])
            self.assertNotIn(private, str(first_stop))
            self.assertEqual(self.event("Stop", turn=turn), {})
        self.reviewer.assert_not_called()

    def test_cli_invalid_input_invalidates_persisted_ready_packet(self):
        manifest = self.root / "Proyectos.code-workspace"
        manifest.write_text(json.dumps({"folders": [{"name": "Demo", "path": "demo"}]}), encoding="utf-8")
        env = {**os.environ, "LOCALAPPDATA": str(self.root / "isolated-appdata")}
        with patch.dict(os.environ, {"LOCALAPPDATA": env["LOCALAPPDATA"]}):
            db = review.connect(review.store_dir(manifest))
        self.addCleanup(db.close)
        key = ("s", "cli")
        review.prepare(db, *key, ("PREVIOUS_PRIVATE_PACKET", "former-digest"))
        proc = subprocess.run([sys.executable, "-B", review.__file__, "--workspace", str(manifest),
                               "prepare", "--session", key[0], "--turn", key[1]],
                              cwd=self.root, env=env, input=b'{"PRIVATE_RAW_JSON', capture_output=True)
        self.assertNotEqual(proc.returncode, 0)
        self.assertNotIn(b"PRIVATE", proc.stderr + proc.stdout)
        self.assertIn("pendiente", review.stop(db, key, self.reviewer, manifest)["reason"])
        self.assertEqual(review.stop(db, key, self.reviewer, manifest), {})
        self.reviewer.assert_not_called()

    def test_prepare_failure_without_native_edit_can_be_replaced_before_stop(self):
        # Console edits do not necessarily emit a PostToolUse apply_patch event.
        def broken():
            raise OSError("Private path")
        with self.assertRaises(review.PreparationError):
            review.prepare_using(self.db, "s", "uncorrected", broken)
        self.assertIn("pendiente", self.event("Stop", turn="uncorrected")["reason"])
        self.assertEqual(self.event("Stop", turn="uncorrected"), {})
        with self.assertRaises(review.PreparationError):
            review.prepare_using(self.db, "s", "corrected", broken)
        self.prepare(self.spec(with_new=True), turn="corrected")
        self.event("Stop", turn="corrected")
        self.reviewer.assert_called_once()
        self.assertIn("feature.py", self.reviewer.call_args.args[0])

    def test_stop_during_reprepare_cannot_claim_the_previous_packet(self):
        self.prepare(self.spec())
        def interrupted():
            self.assertIsNone(self.state()["packet"])
            self.assertIn("pendiente", self.event("Stop")["reason"])
            return "must not finish a closed turn", "stale"
        review.prepare_using(self.db, "s", "t", interrupted)
        self.assertEqual(self.state()["state"], "pending")
        self.assertIsNone(self.state()["packet"])
        self.assertEqual(self.event("Stop"), {})
        self.reviewer.assert_not_called()

    def test_newer_preparation_wins_when_previous_finishes_late(self):
        def slower():
            review.prepare(self.db, "s", "t", ("current", "current-digest"))
            return "obsolete", "old-digest"
        review.prepare_using(self.db, "s", "t", slower)
        self.event("Stop")
        self.reviewer.assert_called_once_with("current")

    def test_finished_digest_survives_new_session_and_metadata_wording(self):
        spec = self.spec()
        self.prepare(spec)
        self.event("Stop")
        self.prepare(dict(spec, objective="Same implementation, restated"), session="second", turn="next")
        self.assertEqual(self.event("Stop", session="second", turn="next"), {})
        self.assertEqual(self.state("second", "next")["state"], "duplicate")
        self.assertEqual(self.reviewer.call_count, 1)

    def test_unavailable_quota_or_timeout_is_reported_once_with_reset_if_any(self):
        spec = self.spec()
        for index, message in enumerate(("Fallo de conexión", "Límite de uso. Restablece 14:00 UTC.",
                                         "Claude superó el plazo de 300 segundos.")):
            turn = f"case-{index}"
            with self.subTest(message=message):
                self.prepare(spec, turn=turn)
                self.reviewer.side_effect = review.ReviewUnavailable(message)
                result = self.event("Stop", turn=turn)
                self.assertEqual("block", result["decision"])
                self.assertIn(message, result["reason"])
                self.assertIn("pendiente", result["reason"])
                self.assertEqual(self.state(turn=turn)["state"], "pending")
                self.assertIsNone(self.state(turn=turn)["packet"])
                self.assertEqual(self.event("Stop", turn=turn, stop_hook_active=True), {})
        self.assertEqual(self.reviewer.call_count, 3)

    def test_concurrent_turns_never_send_same_digest_twice(self):
        spec = self.spec()
        self.prepare(spec, session="first")
        self.prepare(spec, session="second")
        started = threading.Event()
        finish = threading.Event()

        def slow_review(_):
            started.set()
            if not finish.wait(10):
                raise AssertionError("Second hook did not finish")
            return "Informe del primer turno"

        def send_first():
            db = review.connect(self.directory)
            try:
                return review.handle(db, self.workspace, self.payload("Stop", session="first"), self.reviewer)
            finally:
                db.close()

        self.reviewer.side_effect = slow_review
        with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
            first = pool.submit(send_first)
            try:
                self.assertTrue(started.wait(5))
                self.assertEqual(self.event("Stop", session="first"), {})
                other = self.event("Stop", session="second")
                self.assertIn("otra sesión", other["reason"])
            finally:
                finish.set()
            self.assertIn("Informe del primer turno", first.result(timeout=5)["reason"])
        self.reviewer.assert_called_once()
        self.assertEqual(self.event("Stop", session="second"), {})

    def test_five_minute_review_remains_active_until_outer_hook_has_finished(self):
        spec = self.spec()
        self.prepare(spec)
        self.prepare(spec, session="second")
        started = 1000
        with self.db:
            self.db.execute("UPDATE turns SET state='running',packet=NULL,updated=? WHERE session='s'",
                            (started,))
        with patch.object(review.time, "time", return_value=started + 300):
            self.assertEqual(self.event("Stop"), {})
            self.assertEqual(self.state()["state"], "running")
            self.assertIn("otra sesión", self.event("Stop", session="second")["reason"])
        with patch.object(review.time, "time", return_value=started + review.STALE_REVIEW_SECONDS):
            self.assertIn("interrumpió", self.event("Stop")["reason"])
            self.assertEqual(self.state()["state"], "pending")
        self.reviewer.assert_not_called()


if __name__ == "__main__":
    unittest.main()
