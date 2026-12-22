"""Identify a prepared, tested press after make archive, independent of the Git commit."""
from hashlib import sha256
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'orders'))
from catalog import print_revision


def press_key(root):
    approved = (root / 'build/approved.json').read_bytes()
    if json.loads(approved)['revision'] != print_revision(root):
        raise ValueError('Stale print catalog. Run make archive first.')
    # A change to how we test or package a proof also requires a fresh build,
    # without changing the edition recorded on existing receipts.
    digest = sha256(approved)
    for name in ('.dockerignore', 'deploy/press.Dockerfile', 'deploy/press_key.py', 'tests/press.py'):
        digest.update(sha256((root / name).read_bytes()).digest())
    return digest.hexdigest()


if __name__ == '__main__':
    print(press_key(ROOT))
