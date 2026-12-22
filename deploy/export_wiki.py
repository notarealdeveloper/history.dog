"""Export one consistent snapshot, even if readers save during the download."""
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import tempfile
from urllib.request import Request, urlopen


def photos(directory, files):
    target = directory / 'photos'
    target.mkdir()
    for file in files:
        if not re.fullmatch(r'upload-[a-f0-9-]{36}\.jpg', file):
            raise ValueError('Invalid photo filename')
        with urlopen('https://history.dog/api/wiki/photos/' + file + '?angle=0', timeout=60) as response:
            data = response.read(1310721)
        if len(data) > 1310720 or not data.startswith(b'\xff\xd8') or not data.endswith(b'\xff\xd9'):
            raise ValueError(f'Incomplete photo {file}')
        (target / file).write_bytes(data)
    (directory / 'uploads.json').write_text(json.dumps(files, indent=2) + '\n', encoding='utf-8')


def history(path, key, through=None):
    """Stream one revision log, using the original article snapshot for both limits."""
    url = 'https://history.dog/api/wiki/export.json'
    spots = through is not None
    after = 0
    with path.open('w', encoding='utf-8') as out:
        out.write('[\n')
        while through is None or after < through:
            query = '' if through is None else f'?after={after}&through={through}'
            if spots:
                query += '&spots=1'
            request = Request(url + query, headers={'User-Agent': 'history.dog wiki export', 'Authorization': 'Bearer ' + key})
            with urlopen(request, timeout=60) as response:
                page = json.load(response)
            if through is None:
                through = page['through']
            if not page['items'] or page['through'] != through:
                raise ValueError('Incomplete wiki export')
            for item in page['items']:
                if not after < item['id'] <= through:
                    raise ValueError('Invalid wiki revision order')
                if after:
                    out.write(',\n')
                json.dump(item, out, ensure_ascii=False, indent=2)
                after = item['id']
            yield page
        out.write('\n]\n')


def export(directory, key):
    family = {}
    for page in history(directory / 'history.json', key):
        if not family:
            family = dict.fromkeys(page['slugs'])
            uploads = page.get('uploads', [])
            rotations = page.get('rotations', {})
            through = page.get('spotsThrough', 0)
        for item in page['items']:
            if item['slug'] in family:
                family[item['slug']] = item['article']
    if None in family.values():
        raise ValueError('Missing article')
    spots = {}
    for page in history(directory / 'spot-history.json', key, through):
        for item in page['items']:
            spots[item['file']] = {'version': item['version'], 'points': item['points']}
            if item.get('caption'):
                spots[item['file']]['caption'] = item['caption']
    (directory / 'spots.json').write_text(json.dumps(spots, indent=2) + '\n', encoding='utf-8')
    # Keep pristine JPEGs and the matching edit state from the same snapshot.
    photos(directory, uploads)
    (directory / 'rotations.json').write_text(json.dumps(rotations, indent=2) + '\n', encoding='utf-8')
    (directory / 'family.json').write_text(json.dumps(family, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    key = os.environ.get('WIKI_EXPORT_KEY') or (Path.home() / '.config/history.dog/wiki-export-key').read_text().strip()
    root = Path('build/wiki-exports')
    root.mkdir(parents=True, exist_ok=True)
    destination = root / datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        export(Path(tmp), key)
        Path(tmp).rename(destination)
    print(f'Saved articles, spots, history and uploads in {destination}')
