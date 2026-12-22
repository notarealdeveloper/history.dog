"""Read history.dog's public pages and revisions into a data-only directory."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory
from urllib.request import HTTPRedirectHandler, Request, build_opener


ORIGIN = 'https://history.dog/'
FORMAT = 'history.dog/public-edits/v1'
WIKI = ('family', 'paths', 'identifications', 'spots', 'groups', 'galleryOnly', 'uploads', 'rotations')
SLUG = re.compile(r'[a-z0-9-]+')
PAPER = re.compile(r'about|(?:story|hero)/[a-z0-9-]+')
UPLOAD = re.compile(r'upload-[0-9a-f-]{36}\.jpg')
PLATE = re.compile(r'[a-z0-9-]+\.webp')
JPEG_LIMIT = 1310720


class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def get(path):
    photo = path.startswith('api/wiki/photos/') and path.endswith('.jpg?angle=0')
    limit = JPEG_LIMIT if photo else 16 * 1024 * 1024
    request = Request(ORIGIN + path, headers={'User-Agent': 'history.dog public edits mirror'})
    with build_opener(NoRedirects).open(request, timeout=30) as response:
        data = response.read(limit + 1)
        mime = 'image/jpeg' if photo else 'application/json'
        if response.status != 200 or response.headers.get_content_type() != mime or len(data) > limit:
            raise ValueError(f'Invalid response for {path}')
    return data if photo else json.loads(data)


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    # Preserve article, fact and section order. Never add a wall-clock timestamp.
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + '\n', encoding='utf8')


def load(path):
    return json.loads(path.read_text(encoding='utf8'))


def index(fetch, pool):
    wiki, changes, papers = pool.map(fetch, ('api/wiki?versions=1', 'api/wiki/papers?versions=1', 'edit-catalog.json'))
    family = wiki['family']
    if (not family or not papers or set(family) != set(wiki['paths']) or
            not all(SLUG.fullmatch(k) for k in family) or not all(PAPER.fullmatch(k) for k in papers)):
        raise ValueError('Missing or invalid public page index')
    for field in WIKI:
        if not isinstance(wiki[field], list if field in ('galleryOnly', 'uploads') else dict):
            raise ValueError(f'Invalid wiki {field}')
    if not all(UPLOAD.fullmatch(file) for file in wiki['uploads']) or len(set(wiki['uploads'])) != len(wiki['uploads']):
        raise ValueError('Invalid upload list')
    for key, edits in changes['pages'].items():
        for edit in edits:
            if type(edit['index']) is not int or edit['index'] < 0:
                raise ValueError('Invalid public passage index')
            field = papers[key]['fields'][edit['index']]
            if field['text'] != edit['before']:
                raise ValueError('Public pages and paper catalog are on different editions')
            field['text'] = edit['text']
    versions = {}
    for group, response, pages in [('wiki', wiki, family), ('papers', changes, papers)]:
        # Older Workers have no version index. Read the first history page for each instead.
        heads = response.get('versions', dict.fromkeys(pages))
        if set(heads) != set(pages) or ('versions' in response and
                not all(type(n) is int and n > 0 for n in heads.values())):
            raise ValueError('Incomplete public version index')
        versions[group] = heads
    for name in ('identifications', 'spots', 'groups', 'rotations', 'paths'):
        wiki[name] = dict(sorted(wiki[name].items()))
    # Older Workers only publish the latest points and shared caption.
    if wiki.get('spotHistory') is True:
        uploads = set(wiki['uploads'])
        versions['spots'] = {}
        for file, row in wiki['spots'].items():
            if ((file not in uploads and not PLATE.fullmatch(file)) or
                    type(row['version']) is not int or row['version'] < 1):
                raise ValueError('Invalid public photo history index')
            versions['spots'][file] = row['version']
    return {k: wiki[k] for k in WIKI}, papers, versions


def history(fetch, group, key, expected, old):
    """Append contiguous public revisions, oldest first, including edit/restore pairs."""
    if any(row['version'] != i for i, row in enumerate(old, 1)):
        raise ValueError(f'Incomplete local history for {key}')
    if expected == len(old):
        return old
    prefix = {'wiki': '', 'papers': 'papers/', 'spots': 'photos/'}[group]
    url = 'api/wiki/' + prefix + key + '/history'
    fields = (('version', 'created', 'points', 'caption') if group == 'spots' else
              ('version', 'created', 'kind', 'restored', 'article'))
    added = []
    cursor = ''
    while True:
        page = fetch(url + cursor)
        if expected is None:
            expected = page['version']
        if (type(expected) is not int or expected < max(1, len(old)) or
                page['version'] != expected or not page['items']):
            raise ValueError(f'Missing or changing history for {key}')
        for item in page['items']:
            if item['version'] != expected - len(added):
                raise ValueError(f'Gap in history for {key}')
            row = {k: item[k] for k in fields}
            if row['version'] == len(old):
                if row != old[-1]:
                    raise ValueError(f'History changed for {key}')
                return old + added[::-1]
            added.append(row)
        if len(added) + len(old) == expected:
            return old + added[::-1]
        if not page['next'] or len(added) + len(old) > expected:
            raise ValueError(f'Truncated history for {key}')
        # before is exclusive. Older paper responses include the extra lookahead
        # revision in items, so following their next cursor would duplicate it.
        cursor = f'?before={added[-1]["version"]}'


def previous(root, photos):
    """Only replace directories owned by this command."""
    if root.is_symlink() or (root.exists() and any(p.is_symlink() for p in root.rglob('*'))):
        raise ValueError('Snapshot cannot contain symlinks')
    if not root.exists() or not any(root.iterdir()):
        return {}
    manifest = load(root / 'manifest.json')
    if manifest['format'] != FORMAT:
        raise ValueError('Unknown snapshot format')
    files = {f'{name}.json' for name in (*WIKI, 'papers', 'manifest')}
    for group in ('wiki', 'papers', 'spots'):
        files.update(f'history/{group}/{key}.json' for key in manifest.get(group, {}))
    if (root / 'photos').exists():
        if not photos:
            raise ValueError('This directory contains photos. Use --photos or a different output directory.')
        files.update('photos/' + f for f in load(root / 'uploads.json'))
    if {str(p.relative_to(root)) for p in root.rglob('*') if p.is_file()} != files:
        raise ValueError('Unexpected or missing snapshot files')
    return manifest


def snapshot(root, stage, photos, fetch):
    prior = previous(root, photos)
    with ThreadPoolExecutor(max_workers=4) as pool:
        wiki, papers, versions = index(fetch, pool)
        if prior.get('spots') and 'spots' not in versions:
            raise ValueError('Public photo history temporarily unavailable')
        for name, data in {**wiki, 'papers': papers}.items():
            write(stage / f'{name}.json', data)

        def page(job):
            group, key, expected = job
            path = f'history/{group}/{key}.json'
            old = load(root / path) if key in prior.get(group, {}) else []
            if len(old) != prior.get(group, {}).get(key, 0):
                raise ValueError(f'Incomplete local history for {key}')
            rows = history(fetch, group, key, expected, old)
            if group == 'spots':
                current = wiki['spots'][key]
                latest = {k: rows[-1][k] for k in ('version', 'points', 'caption') if rows[-1][k] is not None}
            else:
                current = papers[key]['fields'] if group == 'papers' else wiki['family'][key]
                latest = rows[-1]['article']
            if group == 'wiki':
                # The catalog resolves gallery links, portraits and rotations on
                # read, even when the stored article revision has not changed.
                dynamic = ('identified', 'portrait', 'rotations')
                current = {k: v for k, v in current.items() if k not in dynamic}
                latest = {k: v for k, v in latest.items() if k not in dynamic}
            if latest != current:
                raise ValueError(f'History does not match the public page {key}')
            write(stage / path, rows)
            return group, key, len(rows)

        jobs = [(g, k, v) for g, pages in versions.items() for k, v in pages.items()]
        heads = {'format': FORMAT, **{group: {} for group in versions}}
        for group, key, version in pool.map(page, jobs):
            heads[group][key] = version
        write(stage / 'manifest.json', heads)
        if photos:
            (stage / 'photos').mkdir()

            def download(file):
                old = root / 'photos' / file
                data = old.read_bytes() if old.exists() else fetch('api/wiki/photos/' + file + '?angle=0')
                if not data.startswith(b'\xff\xd8') or not data.endswith(b'\xff\xd9') or len(data) > JPEG_LIMIT:
                    raise ValueError(f'Incomplete JPEG {file}')
                (stage / 'photos' / file).write_bytes(data)

            list(pool.map(download, wiki['uploads']))
        if (wiki, papers, versions) != index(fetch, pool):
            raise ValueError('Public edits changed during the pull. Try again.')
    return len(wiki['family']), len(papers), len(wiki['uploads'])


def pull(root, photos=False, fetch=get):
    root.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=root.parent) as tmp:
        stage, backup = Path(tmp) / 'live', Path(tmp) / 'previous'
        counts = snapshot(root, stage, photos, fetch)
        if root.exists():
            root.rename(backup)
        try:
            stage.rename(root)
        except OSError:
            if backup.exists():
                backup.rename(root)
            raise
    return counts


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=Path('build/live'), help='Dedicated snapshot directory')
    parser.add_argument('--photos', action='store_true', help='Also save public uploaded JPEGs')
    args = parser.parse_args()
    print('Read %d articles, %d papers and %d upload records.' % pull(args.output, args.photos))
