"""Exercise the publisher with mock GitHub builds and no deployment credentials."""

import hashlib
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import publish


class Publisher(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.addCleanup(os.chdir, Path.cwd())
        os.chdir(tmp.name)
        publish.CONFIG.write_text("{}")
        Path("wrangler-command").write_text("wrangler")
        self.head = "a" * 40
        self.run = dict(id=1, event="push", head_branch="master", head_sha=self.head,
                        run_attempt=2, status="completed", conclusion="success",
                        head_repository={"full_name": publish.REPO})
        self.bundle()
        for name, target in (("github", publish), ("verify", publish), ("run", publish.subprocess)):
            mock = patch.object(target, name)
            self.addCleanup(mock.stop)
            setattr(self, "deploy" if name == "run" else name, mock.start())
        self.github.side_effect = self.request

    def bundle(self, **extra):
        data = io.BytesIO()
        files = {"worker.js": "worker", "site/index.html": "html", "site/history-dog.pdf": "pdf",
                 "wrangler.jsonc": "{}", "site/wiki/yogi.html": "Yogi", **extra}
        with zipfile.ZipFile(data, "w") as archive:
            for name, value in files.items():
                archive.writestr(name, value)
        self.zip = data.getvalue()
        self.artifact = dict(id=9, name="history-dog-2", size_in_bytes=len(self.zip), expired=False,
                             digest="sha256:" + hashlib.sha256(self.zip).hexdigest())

    def request(self, path):
        if path == "git/ref/heads/master":
            return json.dumps({"object": {"sha": self.head}})
        if path.startswith("actions/workflows/deploy.yml/runs?branch=master&head_sha="):
            return json.dumps({"workflow_runs": [self.run]})
        if path.startswith("actions/runs/1/artifacts?name="):
            return json.dumps({"artifacts": [self.artifact] if self.artifact else []})
        if path == "actions/artifacts/9/zip":
            return self.zip
        self.fail(path)

    def test_retry_verification_without_redeploying(self):
        self.verify.side_effect = [RuntimeError("propagating"), None]
        with self.assertRaises(RuntimeError):
            publish.main()
        publish.main()
        publish.main()
        self.deploy.assert_called_once()
        self.assertIn("--no-bundle", self.deploy.call_args.args[0])
        self.assertEqual(self.verify.call_count, 2)
        self.assertEqual(publish.STATE.read_text(), f"verified {self.head}")

    def test_reject_wrong_run_or_earlier_attempt_and_skip_hosted_deployment(self):
        for fields in (dict(event="pull_request"), dict(head_branch="topic"), dict(head_sha="other"),
                       dict(conclusion="failure"), dict(status="queued"), dict(run_attempt=3),
                       dict(head_repository={"full_name": "someone/fork"})):
            with patch.dict(self.run, fields):
                publish.main()
        self.artifact = None
        publish.main()
        self.deploy.assert_not_called()

    def test_superseded_before_upload(self):
        with patch.object(publish, "master", side_effect=[self.head, "b" * 40]):
            publish.main()
        self.deploy.assert_not_called()

    def test_untrusted_release(self):
        for path in ("site/../../outside", "site/.env", "package.json", "wrangler.jsonc"):
            self.bundle(**{path: "untrusted"})
            with self.assertRaises(ValueError, msg=path):
                publish.main()
        self.artifact["size_in_bytes"] = publish.LIMIT + 1
        with self.assertRaisesRegex(ValueError, "Oversize"):
            publish.main()
        self.bundle()
        self.zip += b"changed"
        with self.assertRaisesRegex(ValueError, "digest"):
            publish.main()
        self.deploy.assert_not_called()


if __name__ == "__main__":
    unittest.main()
