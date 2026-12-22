"""Public print-review and approval against temporary exports only."""
import io
from contextlib import redirect_stdout
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'orders'))
import catalog


class Approval(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        local = patch.multiple(catalog, ROOT=root, family_path=root/'book/family.json',
                               publication=root/'book/publication.json')
        local.start()
        self.addCleanup(local.stop)
        self.history = root/'build/wiki-exports/20260101T000000Z/history.json'
        self.plates = root/'site/plates'
        self.plates.mkdir(parents=True)
        for file in ('mare.webp', 'foal.webp', 'other.webp'):
            (self.plates/file).touch()
        self.family = {'unidentified':dict(portrait=['mare', 0, 0, 1], role='The mare.',
                         gallery=[dict(file='foal.webp', caption='The foal.')])}
        catalog.dump(catalog.family_path, self.family)
        catalog.dump(catalog.publication, dict(categories={}, exclude=[], approvals={}))
        self.slug = 'entry-fawn'
        self.article = dict(name='Fawn', kind='animal', role='Fawn', lead='A small horse.',
                            facts={}, sections={}, references={'lead':[]},
                            identified=['mare.webp','foal.webp'], portrait=['../../unsafe',1,0,1],
                            gallery=[{'file':'untrusted.webp'}], print=False)
        self.seed = dict(id=7, version=1, kind='identify', slug=self.slug, seed=None,
                         article=self.article)
        self.log = io.StringIO()
        output = redirect_stdout(self.log)
        output.__enter__()
        self.addCleanup(output.__exit__, None, None, None)

    def test_only_a_reviewed_revision_can_enter_the_snapshot(self):
        later = dict(self.seed, id=12, version=2, kind='edit',
                     article=dict(self.article, lead='The latest text.'))
        catalog.dump(self.history, [self.seed, later])
        catalog.review('review')
        self.assertIn('entry-fawn REVISION=12', self.log.getvalue())
        self.assertIn('The latest text.', self.log.getvalue())
        self.assertEqual(catalog.read(catalog.family_path), self.family)
        for slug, revision in [(self.slug, '13'), ('entry-other','12')]:
            with self.assertRaises(SystemExit):
                catalog.review('approve', slug, revision)
        catalog.review('approve', self.slug, '7')
        added = catalog.read(catalog.family_path)[self.slug]
        self.assertEqual(added['lead'], 'A small horse.')
        self.assertEqual(added['portrait'], ['mare',0,0,1])
        self.assertEqual(added['gallery'], self.family['unidentified']['gallery'])
        self.assertNotIn('print', added)
        policy = catalog.read(catalog.publication)
        self.assertEqual(policy['approvals'], {self.slug:7})
        self.assertEqual(policy['categories'][self.slug], 'Other Animals')
        catalog.review('approve', self.slug, '12')
        self.assertEqual(catalog.read(catalog.family_path)[self.slug]['lead'], 'The latest text.')

    def test_unsupported_photos_sources_and_names_are_withheld(self):
        for bad in [dict(identified=[]), dict(identified=['../foal.webp']),
                    dict(identified=['other.webp']), dict(identified=['mare.webp']*2),
                    dict(references={'lead':['unknown']}), dict(kind='human'),
                    dict(name=r'\input{bad}')]:
            with self.subTest(change=bad):
                catalog.dump(self.history, [dict(self.seed, article=dict(self.article, **bad))])
                with self.assertRaises(SystemExit):
                    catalog.review('approve', self.slug, '7')
        self.assertEqual(catalog.read(catalog.family_path), self.family)
        self.assertEqual(catalog.read(catalog.publication)['approvals'], {})

    def test_non_reader_entry_and_retired_photograph(self):
        for row in (dict(self.seed, kind='original'), dict(self.seed, slug='entry-../bad')):
            catalog.dump(self.history, [row])
            with self.assertRaises(SystemExit):
                catalog.review('approve', row['slug'], '7')
        (self.plates/'foal.webp').unlink()
        catalog.dump(self.history, [self.seed])
        catalog.review('review')
        self.assertIn('Withheld', self.log.getvalue())
        with self.assertRaises(SystemExit):
            catalog.review('approve', self.slug, '7')


if __name__ == '__main__':
    unittest.main()
