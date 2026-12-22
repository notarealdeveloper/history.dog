"""Configure the history.dog Worker from a signed-in publishing computer."""
from getpass import getpass
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys


def configure(mode, command):
    if mode not in ('sandbox', 'live', 'closed') or not command:
        raise SystemExit('Choose PRINT_MODE=sandbox, PRINT_MODE=live or PRINT_MODE=closed.')
    os.umask(0o077)
    values = {'LULU_MODE': mode}
    if mode != 'closed':
        contact = input('Lulu print job contact email > ').strip()
        if '@' not in contact or '\n' in contact:
            raise SystemExit('Check the contact email.')
        client = getpass(f'Lulu {mode} client key > ').strip()
        secret = getpass(f'Lulu {mode} client secret > ').strip()
        if not client or not secret:
            raise SystemExit('Both Lulu credentials are required.')
        key = Path.home() / '.config/history.dog/orders-key'
        key.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        if not key.exists():
            with key.open('x') as stream:
                stream.write(secrets.token_urlsafe(32))
        owner = key.read_text().strip()
        if len(owner) < 40 or key.stat().st_mode & 0o077:
            raise SystemExit('Check the private order key and its file permissions.')
        values.update(LULU_CONTACT_EMAIL=contact, LULU_CLIENT_KEY=client,
                      LULU_CLIENT_SECRET=secret, HISTORY_DOG_ORDERS_KEY=owner)
    subprocess.run([*command, 'secret', 'bulk', '--name', 'history-dog'],
                   input=json.dumps(values), text=True, check=True)


if __name__ == '__main__':
    configure(sys.argv[1], sys.argv[2:])
