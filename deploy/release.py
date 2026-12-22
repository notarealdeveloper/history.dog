"""Assemble one release from a clean checkout. Never infer deployed state from HEAD^."""
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
import sys
from urllib.request import urlopen

from press_key import press_key
from publish import github, press_matches, verify

SITE = Path('site')
RELEASE = SITE / 'release.json'


def manifest():
    return {p.relative_to(SITE).as_posix(): sha256(p.read_bytes()).hexdigest()
            for p in sorted(SITE.rglob('*')) if p.is_file() and p != RELEASE}


def previous():
    try:
        with urlopen('https://history.dog/release.json', timeout=5) as r:
            live = json.loads(r.read(512 * 1024))
        if (isinstance(live, dict) and isinstance(live.get('files'), dict)
                and isinstance(live.get('commit'), str)
                and type(live.get('run')) is int and type(live.get('attempt')) is int):
            return live
    except (OSError, ValueError):
        pass
    return {}


def reuse_printer(old, new):
    # The Worker can go live before an image push fails. Only trust a successful
    # direct run, never a catalog by itself or an artifact waiting for pickup.
    if not (new['direct'] and old.get('direct') and new['press'] == old.get('press')):
        return False
    try:
        run = json.loads(github(f"actions/runs/{old['run']}"))
    except (subprocess.CalledProcessError, ValueError):
        return False
    return (run.get('conclusion') == 'success' and run.get('head_branch') == 'master'
            and run.get('path') == '.github/workflows/deploy.yml'
            and run.get('head_sha') == old['commit'] and run.get('run_attempt') == old['attempt']
            and press_matches(new['revision']))


def plan():
    old = previous()
    key = press_key(Path.cwd())
    rev = json.loads(Path('build/approved.json').read_text())['revision']
    new = dict(commit=os.environ['GITHUB_SHA'], run=int(os.environ['GITHUB_RUN_ID']),
               attempt=int(os.environ['GITHUB_RUN_ATTEMPT']), direct=os.environ['DIRECT']=='true',
               press=key, revision=rev, code=os.environ['CODE'], files=manifest())
    changed = [p for p, h in new['files'].items() if old.get('files', {}).get(p) != h]
    for name in changed:
        if name.endswith('.js'):
            subprocess.run(['node', '--check', SITE/name], check=True)
    if 'history-dog.pdf' in changed:
        pdf = SITE / 'history-dog.pdf'
        with pdf.open('rb') as f:
            if f.read(5) != b'%PDF-' or pdf.stat().st_size >= 26214400:
                raise ValueError('Invalid reading PDF')
    Path('build/changed.json').write_text(json.dumps(changed))
    RELEASE.write_text(json.dumps(new, separators=(',', ':'))+'\n')
    skip = reuse_printer(old, new)
    major = old.get('code') != new['code'] or old.get('press') != key
    # A documentation-only push can also be the first push after a lost or
    # superseded deployment. Compare with production instead of the last diff.
    unchanged = (not major and old.get('files') == new['files'] and
                 old.get('direct') == new['direct'] and
                 os.environ.get('GITHUB_EVENT_NAME') == 'push' and
                 (skip if new['direct'] else press_matches(rev)))
    print(f"{len(changed)} public files changed. Print key {key}.")
    with open(os.environ['GITHUB_OUTPUT'], 'a') as out:
        for field, value in dict(press=key, reuse=skip, major=major, unchanged=unchanged).items():
            print(f'{field}={str(value).lower()}', file=out)


if __name__ == '__main__':
    if sys.argv[1] == 'plan':
        plan()
    elif sys.argv[1] == 'verify':
        data = json.loads(RELEASE.read_text())
        files = [RELEASE, *(SITE/p for p in json.loads(Path('build/changed.json').read_text()))]
        verify(SITE, data['revision'], files)
    else:
        sys.exit('Expected plan or verify')
