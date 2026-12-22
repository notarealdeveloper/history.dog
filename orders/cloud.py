"""Derive the optional paid press configuration without changing the default release."""
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1]


def configuration():
    config = json.loads((root / 'wrangler.jsonc').read_text())
    if config['main'] != 'worker.js' or config['migrations'][-1]['tag'] != 'v3':
        raise SystemExit('Review the BookPress entry point and v4 migration before publishing.')
    config['main'] = 'orders/cloud-entry.js'
    # Reserve ORDER_MODE for a persistent Worker secret, so a later manuscript
    # release cannot reset the storefront to the local publisher's test mode.
    config['vars']['DEFAULT_ORDER_MODE'] = config['vars'].pop('ORDER_MODE')
    config['durable_objects']['bindings'].append({'name': 'PRESS', 'class_name': 'BookPress'})
    config['migrations'].append({'tag': 'v4', 'new_sqlite_classes': ['BookPress']})
    config.setdefault('r2_buckets', []).append({
        'binding': 'BOOKS', 'bucket_name': 'history-dog-private',
    })
    config.setdefault('containers', []).append({
        'class_name': 'BookPress', 'image': './Dockerfile', 'max_instances': 1,
        'instance_type': 'standard-1', 'observability': {'enabled': False},
    })
    return config


if __name__ == '__main__':
    path = root / 'wrangler.cloud.jsonc'
    path.write_text(json.dumps(configuration(), indent=2) + '\n')
    print(f'Wrote {path.name}. No Cloudflare resources changed.')
