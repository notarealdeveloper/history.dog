"""Prepare a one-time public content restore. Read the trusted live-edits branch as data only."""
import argparse
from datetime import datetime
import json
from pathlib import Path
import re
import subprocess
import uuid


BRANCH = 'refs/remotes/origin/live-edits'


def git(*args):
    return subprocess.check_output(['git', *args], text=True, encoding='utf8').strip()


def snapshot(at, commit, directory):
    if at:
        when = datetime.fromisoformat(at)
        if when.utcoffset() is None:
            raise ValueError('Use an explicit offset, e.g. 2026-12-21T18:00:00-05:00')
        commit = git('rev-list', '-1', '--before=' + when.isoformat(), BRANCH)
        if not commit:
            raise ValueError('No captured snapshot at or before that time')
    elif commit:
        commit = git('rev-parse', '--verify', '--end-of-options', commit + '^{commit}')
        subprocess.run(['git', 'merge-base', '--is-ancestor', commit, BRANCH], check=True)

    def read(name):
        if directory:
            return json.loads((directory / (name + '.json')).read_text(encoding='utf8'))
        return json.loads(git('show', f'{commit}:live/{name}.json'))

    manifest = read('manifest')
    if manifest['format'] != 'history.dog/public-edits/v1':
        raise ValueError('Unknown public snapshot format')
    wiki, papers = manifest['wiki'], manifest['papers']
    uploads, rotations = read('uploads'), read('rotations')
    spots = {file: row['version'] for file, row in read('spots').items()}
    upload = re.compile(r'upload-[0-9a-f-]{36}\.jpg')
    if (set(wiki) != set(read('family')) or set(papers) != set(read('papers')) or
            not set(json.loads(Path('book/family.json').read_text())) <= set(wiki) or
            set(json.loads(Path('site/edit-catalog.json').read_text())) != set(papers) or
            not all(re.fullmatch('[a-z0-9-]+', key) for key in wiki) or
            not all(type(n) is int and n >= 1 for d in (wiki, papers, spots) for n in d.values()) or
            not all(upload.fullmatch(file) for file in uploads) or
            not all(file in uploads or re.fullmatch(r'[a-z0-9-]+\.webp', file) for file in spots.keys() | rotations.keys()) or
            not all(n in (90, 180, 270) for n in rotations.values())):
        raise ValueError('Incomplete public snapshot or different book edition')
    print(directory if directory else git('show', '-s', '--format=%H %cI', commit))
    return dict(id=(commit or 'reviewed') + '.' + uuid.uuid4().hex, wiki=wiki, papers=papers, uploads=uploads,
                spots=spots, rotations=rotations)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--at', help='Last saved state at or before an ISO timestamp with UTC offset')
    source.add_argument('--commit', help='Exact commit on origin/live-edits')
    source.add_argument('--directory', type=Path, help='Reviewed live/ directory from the same mirror')
    parser.add_argument('--write', action='store_true', help='Write recovery.json for the next deployment')
    args = parser.parse_args()
    plan = snapshot(args.at, args.commit, args.directory)
    print(', '.join(f'{len(plan[k])} {k}' for k in ('wiki', 'papers', 'uploads', 'spots', 'rotations')))
    if args.write:
        Path('recovery.json').write_text(json.dumps(plan, indent=2) + '\n', encoding='utf8')
        print('Prepared recovery.json', plan['id'])
    else:
        print('Dry run. Use --write to prepare recovery.json.')
