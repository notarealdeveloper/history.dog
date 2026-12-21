"""Connect this computer to the review inbox without putting credentials in Git."""
import ipaddress
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys

os.umask(0o077)
key = Path.home() / '.config/history.dog/inbox-key'
key.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
if not key.exists():
    with key.open('x') as stream:
        stream.write(secrets.token_urlsafe(32))
secret = key.read_text().strip()
if len(secret) < 40 or key.stat().st_mode & 0o077:
    raise SystemExit('Check the private inbox key and its file permissions.')

# Match the household even when the city assigned to its network is inaccurate.
addresses = []
for family in ('-4', '-6'):
    response = subprocess.run(['curl', family, '-fsS', '--max-time', '8',
                               'https://www.cloudflare.com/cdn-cgi/trace'],
                              capture_output=True, text=True)
    if response.returncode == 0:
        trace = dict(line.split('=', 1) for line in response.stdout.splitlines() if '=' in line)
        addresses.append(str(ipaddress.ip_address(trace['ip'])))
if not addresses:
    raise SystemExit('Cloudflare could not confirm the current network.')
values = {'EDIT_INBOX_KEY': secret, 'EDIT_NETWORKS': ','.join(addresses)}
subprocess.run([*sys.argv[1:], 'secret', 'bulk', '--name', 'history-dog'],
               input=json.dumps(values), text=True, check=True)
