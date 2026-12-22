"""Offline tests of the public read-only mirror."""
from copy import deepcopy
import json
from pathlib import Path
import runpy
from tempfile import TemporaryDirectory
import unittest


pull = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'deploy/pull_edits.py'))['pull']
PHOTO = 'upload-12345678-abcd-4321-abcd-123456789012.jpg'
WIKI, PAPERS = 'api/wiki?versions=1', 'api/wiki/papers?versions=1'
ARTICLE, PAPER = 'api/wiki/petie/history', 'api/wiki/papers/story/petie/history'


def revision(n, article):
    return dict(version=n, created='2026-12-22T00:00:00Z', kind='edit', restored=None, article=article)


class PullEdits(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name) / 'live'
        petie = {'name': 'Petie', 'captions': {PHOTO: 'A caption'}, 'identified': [PHOTO]}
        self.api = {
            WIKI: dict(family={'petie': petie}, paths={'petie': 'petie'}, identifications={PHOTO: ['petie']},
                       spots={PHOTO: dict(version=1, points=[dict(x=0.1, y=0.2)], caption='Shared')},
                       groups={}, galleryOnly=[], uploads=[PHOTO], rotations={PHOTO: 90}, versions={'petie': 1}),
            PAPERS: dict(pages={'story/petie': [dict(index=0, before='A', text='B')]}, versions={'story/petie': 2}),
            'edit-catalog.json': {'story/petie': {'fields': [{'text': 'A'}]}},
            ARTICLE: dict(auth=False, version=1, items=[revision(1, petie)], next=None),
            PAPER: dict(version=2, items=[revision(2, [{'text': 'B'}]), revision(1, [{'text': 'A'}])], next=None),
            'api/wiki/photos/' + PHOTO + '?angle=0': b'\xff\xd8abc\xff\xd9',
        }
        self.calls = []

    def fetch(self, path):
        self.calls.append(path)
        return deepcopy(self.api[path])

    def read(self, name):
        return json.loads((self.root / name).read_text())

    def files(self):
        return {p.relative_to(self.root): p.read_bytes() for p in self.root.rglob('*') if p.is_file()}

    def test_public_snapshot_and_incremental_update(self):
        self.assertEqual(pull(self.root, fetch=self.fetch), (1, 1, 1))
        self.assertFalse((self.root / 'photos').exists())
        self.assertEqual(self.read('spots.json')[PHOTO]['caption'], 'Shared')
        self.assertEqual(self.read('rotations.json')[PHOTO], 90)
        self.assertEqual(self.read('papers.json')['story/petie']['fields'], [{'text': 'B'}])
        self.assertEqual(self.read('family.json')['petie']['captions'][PHOTO], 'A caption')
        self.assertEqual(self.read('identifications.json')[PHOTO], ['petie'])
        first = self.files()
        self.calls.clear()
        pull(self.root, fetch=self.fetch)
        self.assertEqual(first, self.files())
        self.assertFalse(any('/history' in path for path in self.calls))
        # Even a change and restore between polls must be represented.
        original = self.api[ARTICLE]['items'][0]['article']
        self.api[ARTICLE]['items'][:0] = [revision(3, original), revision(2, {'name': 'Pete'})]
        self.api[ARTICLE]['version'] = self.api[WIKI]['versions']['petie'] = 3
        pull(self.root, fetch=self.fetch)
        self.assertNotIn(PAPER, self.calls)
        self.assertEqual([r['version'] for r in self.read('history/wiki/petie.json')], [1, 2, 3])

    def test_older_workers_and_overlapping_paper_cursor(self):
        del self.api[WIKI]['versions'], self.api[PAPERS]['versions']
        self.api[PAPER] = dict(version=22, items=[revision(i, [{'text': 'B'}]) for i in range(22, 1, -1)], next=3)
        self.api[PAPER + '?before=2'] = dict(version=22, items=[revision(1, [{'text': 'A'}])], next=None)
        pull(self.root, fetch=self.fetch)
        self.assertEqual(len(self.read('history/papers/story/petie.json')), 22)
        first = self.files()
        pull(self.root, fetch=self.fetch)
        self.assertEqual(first, self.files())
        self.assertEqual(self.calls.count(PAPER + '?before=2'), 1)

    def test_photo_history_upgrades_and_incremental_caption_restore(self):
        pull(self.root, fetch=self.fetch)
        self.assertNotIn('spots', self.read('manifest.json'))
        photo = 'api/wiki/photos/' + PHOTO + '/history'
        plate = 'api/wiki/photos/plate.webp/history'
        self.api[WIKI]['spotHistory'] = True
        origin = {**self.api[WIKI]['spots'][PHOTO], 'created': '2026-12-22T00:00:00Z'}
        self.api[photo] = dict(version=1, items=[origin], next=None)
        self.api[WIKI]['spots']['plate.webp'] = dict(version=1, points=[])
        self.api[plate] = dict(version=1, items=[dict(version=1, created=origin['created'], points=[],
                                                    caption=None, id=100)], next=None)
        pull(self.root, fetch=self.fetch)
        self.assertEqual(self.read('manifest.json')['spots'], {PHOTO: 1, 'plate.webp': 1})
        self.assertNotIn('id', self.read('history/spots/plate.webp.json')[0])
        self.calls.clear()
        self.api[WIKI]['spots'][PHOTO]['version'] = 3
        self.api[photo] = dict(version=3, items=[dict(origin, version=3), dict(origin, version=2, caption='Changed'),
                                               origin], next=None)
        pull(self.root, fetch=self.fetch)
        self.assertNotIn(plate, self.calls)
        self.assertEqual([row['caption'] for row in self.read(f'history/spots/{PHOTO}.json')],
                         ['Shared', 'Changed', 'Shared'])
        first = self.files()
        self.calls.clear()
        pull(self.root, fetch=self.fetch)
        self.assertEqual(first, self.files())
        self.assertFalse(any('/history' in path for path in self.calls))
        del self.api[WIKI]['spots']['plate.webp']
        pull(self.root, fetch=self.fetch)
        self.assertFalse((self.root / 'history/spots/plate.webp.json').exists())

    def test_missing_history_and_invalid_photo_paths_preserve_the_previous_snapshot(self):
        self.api[WIKI]['spotHistory'] = True
        photo = 'api/wiki/photos/' + PHOTO + '/history'
        current = {**self.api[WIKI]['spots'][PHOTO], 'created': '2026-12-22T00:00:00Z'}
        self.api[photo] = dict(version=1, items=[current], next=None)
        pull(self.root, fetch=self.fetch)
        first = self.files()
        del self.api[WIKI]['spotHistory']
        with self.assertRaises(ValueError):
            pull(self.root, fetch=self.fetch)
        self.api[WIKI]['spotHistory'] = True
        self.api[WIKI]['spots'][PHOTO]['version'] = 2
        self.api[photo] = dict(version=2, items=[dict(current, version=2, caption='Wrong')], next=None)
        with self.assertRaises(ValueError):
            pull(self.root, fetch=self.fetch)
        self.api[WIKI]['spots']['../unknown.webp'] = dict(version=1, points=[])
        with self.assertRaises(ValueError):
            pull(self.root, fetch=self.fetch)
        self.assertEqual(self.files(), first)

    def test_photos_opt_in_and_immutable(self):
        url = 'api/wiki/photos/' + PHOTO + '?angle=0'
        pull(self.root, photos=True, fetch=self.fetch)
        self.assertEqual((self.root / 'photos' / PHOTO).read_bytes(), self.api[url])
        pull(self.root, photos=True, fetch=self.fetch)
        self.assertEqual(self.calls.count(url), 1)
        with self.assertRaises(ValueError):
            pull(self.root, fetch=self.fetch)

    def test_retired_plate_stays_in_revision_history_only(self):
        old = {'name': 'Petie', 'captions': {'former.webp': 'Old photograph'}}
        current = self.api[WIKI]['family']['petie']
        self.api[WIKI]['versions']['petie'] = 2
        self.api[ARTICLE] = dict(version=2, items=[revision(2, current), revision(1, old)], next=None)
        pull(self.root, photos=True, fetch=self.fetch)
        self.assertEqual(self.read('history/wiki/petie.json')[0]['article'], old)
        self.assertEqual(self.read('family.json')['petie'], current)
        self.assertEqual(self.read('uploads.json'), [PHOTO])
        self.assertEqual(list((self.root / 'photos').iterdir()), [self.root / 'photos' / PHOTO])

    def test_unrelated_local_files_are_never_replaced(self):
        pull(self.root, fetch=self.fetch)
        (self.root / 'personal.txt').write_text('keep me')
        first = self.files()
        with self.assertRaises(ValueError):
            pull(self.root, fetch=self.fetch)
        self.assertEqual(first, self.files())

    def test_errors_preserve_previous_copy(self):
        pull(self.root, fetch=self.fetch)
        first = self.files()
        self.api['api/wiki/photos/' + PHOTO + '?angle=0'] = b'not a jpeg'
        with self.assertRaises(ValueError):
            pull(self.root, photos=True, fetch=self.fetch)
        self.api[WIKI]['versions']['petie'] = 3
        self.api[ARTICLE] = dict(version=3, items=[revision(3, {'name': 'Pete'})], next=None)
        with self.assertRaises(ValueError):
            pull(self.root, fetch=self.fetch)
        self.assertEqual(first, self.files())

    def test_concurrent_change_or_unsafe_filename_aborts(self):
        def interrupted(path):
            response = self.fetch(path)
            if path == ARTICLE:
                self.api[WIKI]['rotations'][PHOTO] = 180
            return response
        with self.assertRaises(ValueError):
            pull(self.root, fetch=interrupted)
        self.api[WIKI]['uploads'] = ['../file']
        with self.assertRaises(ValueError):
            pull(self.root, fetch=self.fetch)
        self.assertFalse(self.root.exists())


if __name__ == '__main__':
    unittest.main()
