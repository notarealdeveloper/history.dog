"""Exercise the actual publication inputs entirely offline in a scratch directory."""
from hashlib import sha256
import json
from math import hypot
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import pymupdf as pdf

from book import lulu


ROOT = Path(__file__).resolve().parents[1]


class Paperback(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        scratch = TemporaryDirectory()
        cls.addClassCleanup(scratch.cleanup)
        cls.directory = Path(scratch.name)
        cls.reading = ROOT / 'history-dog.pdf'
        lulu.prepare(cls.reading, cls.directory)
        cls.manifest = json.loads((cls.directory / 'manifest.json').read_text())

    def test_manifest(self):
        self.assertEqual(self.manifest['version'], sha256(self.reading.read_bytes()).hexdigest()[:12])
        self.assertEqual(self.manifest['pod_package_id'], '0600X0900.FC.PRE.PB.080CW444.MXX')
        variants = self.manifest['variants']
        self.assertEqual(set(variants), {'dynasty', 'animals', 'dogs', 'all'})
        self.assertEqual(len({v['interior'] for v in variants.values()}), 4)
        self.assertEqual(len({v['cover'] for v in variants.values()}), 2)
        for path in self.directory.glob('*.pdf'):
            self.assertLess(path.stat().st_size, 14_000_000)
            self.assertTrue(path.stem.endswith('-'+sha256(path.read_bytes()).hexdigest()[:12]))

    def test_variants(self):
        family = list(json.loads((ROOT / 'book/family.json').read_text()))
        with pdf.open(self.reading) as source:
            [opening] = [n for _, title, n in source.get_toc() if title == 'The Encyclopedia']
            for name, item in self.manifest['variants'].items():
                with self.subTest(edition=name), pdf.open(self.directory / item['interior']) as book:
                    expected = [slug for slug in family
                                if (slug not in {'piper', 'buddy'} or name in {'dogs', 'all'})
                                and (slug != 'helen' or name in {'animals', 'all'})]
                    self.assertEqual(item['articles'], expected)
                    self.assertEqual(len(book), item['page_count'])
                    self.assertEqual(len(book), opening+len(expected)+(opening+len(expected))%2)
                    self.assertEqual(book[0].get_text(), '')
                    self.assertFalse(book[0].get_images())
                    for page in book:
                        self.assertEqual(page.rect, pdf.Rect(0, 0, 450, 666))
                        self.assertEqual(page.bleedbox, page.rect)
                        self.assertEqual(page.trimbox, pdf.Rect(9, 9, 441, 657))
                        self.assertFalse(page.get_links())
                        if 0 < page.number < opening:
                            # The first physical leaf keeps the original page numbers and facing pairs.
                            self.assertEqual(page.get_text().split(), source[page.number].get_text().split())
                    for n, slug in enumerate(expected, start=opening):
                        article = book[n]
                        self.assertEqual(article.get_text().split(), ['HISTORY.DOG/WIKI/'+slug.upper(), str(n+1)])
                        [image] = article.get_image_info()
                        self.assertAlmostEqual(image['bbox'][1], 60, places=2)
                    if (opening+len(expected)) % 2:
                        self.assertEqual(book[-1].get_text(), '')
                        self.assertFalse(book[-1].get_images())

    def test_wrap_and_spine(self):
        for item in self.manifest['variants'].values():
            with pdf.open(self.directory / item['cover']) as cover:
                self.assertEqual(len(cover), 1)
                wrap = cover[0]
                self.assertAlmostEqual(wrap.rect.width, 882+72*(item['page_count']/444+.06), places=3)
                self.assertEqual(wrap.rect.height, 666)
                self.assertEqual(wrap.bleedbox, wrap.rect)
                self.assertAlmostEqual(wrap.trimbox.width, wrap.rect.width-18, places=3)
                self.assertEqual(wrap.trimbox.height, 648)
                self.assertFalse(wrap.get_links())
                self.assertGreater(wrap.search_for('The Russell Dynasty')[0].x0, wrap.rect.width/2)
                self.assertLess(wrap.search_for('Yogi')[0].x1, wrap.rect.width/2)
        for count in (30, 45, 802):
            with self.assertRaises(ValueError):
                lulu.cover(None, count)

    def test_print_resources(self):
        for path in self.directory.glob('*.pdf'):
            with self.subTest(pdf=path.name), pdf.open(path) as book:
                self.assertFalse(book.needs_pass)
                fonts = {f[0] for p in book for f in p.get_fonts()}
                self.assertTrue(fonts)
                self.assertTrue(all(book.extract_font(xref)[3] for xref in fonts))
                for page in book:
                    self.assertFalse(any(img[1] for img in page.get_images()))
                    for word in page.get_text('words'):
                        self.assertTrue(pdf.Rect(45, 45, page.rect.width-45, 621).contains(word[:4]))
                    for img in page.get_image_info():
                        a, b, c, d, _, _ = img['transform']
                        for size, points in ((img['width'], hypot(a, b)), (img['height'], hypot(c, d))):
                            self.assertTrue(300 <= size*72/points <= 600, (page.number, size, points))


if __name__ == '__main__':
    unittest.main()
