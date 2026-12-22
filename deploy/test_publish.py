"""Exercise the publisher with mock GitHub builds and no deployment credentials."""

import hashlib
import io
import json
import os
import stat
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

    def request(self, path, output=None):
        if path == "git/ref/heads/master":
            return json.dumps({"object": {"sha": self.head}})
        if path.startswith("actions/workflows/deploy.yml/runs?branch=master&head_sha="):
            return json.dumps({"workflow_runs": [self.run]})
        if path.startswith("actions/runs/1/artifacts?name="):
            return json.dumps({"artifacts": [self.artifact] if self.artifact else []})
        if path == "actions/artifacts/9/zip":
            output.write(self.zip)
            return
        self.fail(path)

    def cloud_bundle(self, **extra):
        config = json.dumps({"main": "orders/cloud-entry.js", "containers": [{"image": "./Dockerfile"}]})
        publish.CONFIG.write_text(config)
        Path("Dockerfile").write_text("FROM scratch\nCOPY press /archive\n")
        self.revision = "c" * 64
        self.bundle(**{
            "wrangler.jsonc": config,
            "press/build/approved.json": json.dumps({"revision": self.revision}),
            "press/build/history-dog.pdf": "press PDF",
            "press/book/custom.py": "raise AssertionError()",
            "press/orders/renderer.py": "raise AssertionError()",
            "press/include/Yogi & Whiskers’ holiday (2).jpg": "photo",
            "press/site/plates/album.jpg": "album",
            **extra,
        })

    def test_cloud_release(self):
        self.cloud_bundle()
        # The larger limit applies only when the reviewed config enables Docker.
        self.artifact["size_in_bytes"] = publish.LIMIT + 1

        def deploy(argv, cwd, check):
            self.assertTrue(check)
            self.assertIn("--no-bundle", argv)
            self.assertEqual(argv[argv.index("--config") + 1], "wrangler.jsonc")
            self.assertEqual((cwd / "wrangler.jsonc").read_bytes(), publish.CONFIG.read_bytes())
            self.assertEqual((cwd / "compiled/worker.js").read_text(), "worker")
            self.assertEqual((cwd / "Dockerfile").read_bytes(), Path("Dockerfile").read_bytes())
            self.assertEqual((cwd / "press/include/Yogi & Whiskers’ holiday (2).jpg").read_text(), "photo")

        self.deploy.side_effect = deploy
        publish.main()
        self.deploy.assert_called_once()
        self.verify.assert_called_once()
        self.assertEqual(self.verify.call_args.args[1], self.revision)

    def test_reuse_only_verified_unchanged_printer(self):
        self.cloud_bundle()
        with patch.object(publish, 'press_matches', return_value=True):
            publish.main()
            self.assertNotIn("--containers-rollout", self.deploy.call_args.args[0])
            self.assertEqual(publish.PRESS.read_text(), self.revision)
            publish.STATE.unlink()
            publish.main()
            self.assertEqual(self.deploy.call_args.args[0][-2:], ["--containers-rollout", "none"])
            publish.STATE.unlink()
            publish.PRESS.write_text("b" * 64)
            self.deploy.side_effect = RuntimeError("Upload interrupted")
            with self.assertRaises(RuntimeError):
                publish.main()
            self.assertNotIn("--containers-rollout", self.deploy.call_args.args[0])
            self.assertFalse(publish.PRESS.exists())

    def test_cloud_requires_reviewed_config_and_complete_press(self):
        self.bundle(**{"press/build/approved.json": "{}"})
        with self.assertRaisesRegex(ValueError, "Unexpected"):
            publish.main()
        for replacement in ({"wrangler.jsonc": "{}"}, {"press/orders/renderer.py": ""},
                            {"press/build/approved.json": '{"revision":"wrong"}'}):
            with self.subTest(replacement=replacement), self.assertRaises(ValueError):
                self.cloud_bundle(**replacement)
                publish.main()
        self.cloud_bundle()
        self.artifact["size_in_bytes"] = publish.CLOUD_LIMIT + 1
        with self.assertRaisesRegex(ValueError, "Oversize"):
            publish.main()
        self.deploy.assert_not_called()

    def test_cloud_rejects_untrusted_paths_and_links(self):
        for path in ("Dockerfile", "press/../Dockerfile", "press/./book/custom.py", "press//x",
                     "press/.env", "press/test\\..\\file", "/press/absolute", "press/C:/root"):
            with self.subTest(path=path), self.assertRaisesRegex(ValueError, "Unexpected"):
                self.cloud_bundle(**{path: "untrusted"})
                publish.main()
        link = zipfile.ZipInfo("press/book/link")
        link.external_attr = (stat.S_IFLNK | 0o777) << 16
        self.cloud_bundle()
        data = io.BytesIO(self.zip)
        with zipfile.ZipFile(data, "a") as archive:
            archive.writestr(link, "../../Dockerfile")
        self.zip = data.getvalue()
        self.artifact.update(size_in_bytes=len(self.zip), digest="sha256:" + hashlib.sha256(self.zip).hexdigest())
        with self.assertRaisesRegex(ValueError, "Unexpected"):
            publish.main()
        self.deploy.assert_not_called()

    def test_live_cloud_catalog(self):
        self.cloud_bundle()
        response = self.deploy.return_value
        response.returncode = 0
        for enabled, revision, expected in [(True, self.revision, True), (False, self.revision, False),
                                             (True, "b" * 64, False)]:
            response.stdout = json.dumps({"generating": enabled, "revision": revision})
            self.assertEqual(publish.press_matches(self.revision), expected)
        response.stdout = b"loading"
        self.assertFalse(publish.press_matches(self.revision))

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
