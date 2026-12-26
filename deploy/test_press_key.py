"""Only a matching edition that passed the same proof checks can be reused."""
import json
from pathlib import Path
import tempfile
import unittest

from press_key import press_key, print_revision


class PressKey(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        for name in ('master.tex', 'group-titles.json', 'Makefile', 'Dockerfile', 'orders/catalog.py',
                     'orders/renderer.py', '.dockerignore', 'deploy/press.Dockerfile',
                     'deploy/press_key.py', 'tests/press.py'):
            self.write(name)
        self.refresh()
        self.original = press_key(self.root)

    def write(self, name, data='source'):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(data)

    def refresh(self):
        self.write('build/approved.json', json.dumps({'revision': print_revision(self.root)}))

    def test_web_changes_reuse_the_edition(self):
        for name in ('site/wiki-edit.js', 'site/index.html', 'site/papers.css', 'site/order.css',
                     'site/history-dog.pdf', 'worker.js', 'docs/cloud.md'):
            self.write(name)
        self.refresh()
        self.assertEqual(self.original, press_key(self.root))

    def test_print_changes_require_a_fresh_catalog_and_build(self):
        previous = self.original
        for name in ('book/family.json', 'group-titles.json', 'include/portrait.png', 'site/wiki/petie.html',
                     'site/plates/petie.webp', 'site/comics/strip.png', 'site/fonts/type.woff',
                     'site/wiki.css', 'site/archive.css', 'site/identify.css', 'site/terrier.svg',
                     'site/grain.svg', 'site/globe.svg', 'orders/renderer.py', 'orders/catalog.py',
                     'Dockerfile', 'Makefile', 'deploy/publisher.mk'):
            with self.subTest(name=name):
                self.write(name, 'changed')
                with self.assertRaisesRegex(ValueError, 'Stale'):
                    press_key(self.root)
                self.refresh()
                current = press_key(self.root)
                self.assertNotEqual(previous, current)
                previous = current

    def test_proof_changes_rebuild_without_changing_the_edition(self):
        self.write('tests/press.py', 'new proof check')
        self.assertNotEqual(self.original, press_key(self.root))
        (self.root / 'tests/press.py').unlink()
        with self.assertRaises(FileNotFoundError):
            press_key(self.root)


if __name__ == '__main__':
    unittest.main()
