"""Interactive provisioning. Keys never go in a checkout or a process argument."""
from pathlib import Path
from getpass import getpass
import json
import os
import secrets
import subprocess
import sys

os.umask(0o077)
private = Path.home()/'.config/history.dog'
private.mkdir(parents=True, exist_ok=True, mode=0o700)
os.environ.setdefault('CLOUDFLARE_AUTH_PROFILE', 'history-dog')
command, *wrangler = sys.argv[1:]
values = {}
if command == 'provision':
    for role in ['admin', 'builder']:
        name = private/('order-' + role)
        if not name.exists():
            with name.open('x') as f:
                f.write(secrets.token_urlsafe(36))
        if name.stat().st_mode & 0o077 or name.stat().st_size < 40:
            raise SystemExit(f'Check permissions or length of {name}')
        values['ORDER_' + role.upper()] = name.read_text().strip()
elif command == 'sandbox':
    print('Use the sandbox only. Press Enter to skip an entire provider.')
    print('https://developers.sandbox.lulu.com/user-profile/api-keys')
    key = getpass('Lulu sandbox client key: ').strip()
    if key:
        values['LULU_CLIENT_KEY'] = key
        values['LULU_CLIENT_SECRET'] = getpass('Lulu sandbox client secret: ').strip()
        values['LULU_CONTACT_EMAIL'] = input('Print notification email: ').strip()
        if '@' not in values['LULU_CONTACT_EMAIL']: raise SystemExit('Email required')
    print('https://dashboard.stripe.com/test/apikeys')
    key = getpass('Stripe test secret key: ').strip()
    if key:
        if not key.startswith(('sk_test_', 'rk_test_')): raise SystemExit('Only a Stripe test key is accepted.')
        values['STRIPE_SECRET_KEY'] = key
        print('Create a TEST event destination for checkout.session.completed and')
        print('checkout.session.async_payment_succeeded at https://history.dog/api/order/stripe')
        hook = getpass('Stripe test endpoint signing secret: ').strip()
        if not hook.startswith('whsec_'): raise SystemExit('Missing webhook signing secret.')
        values['STRIPE_WEBHOOK_SECRET'] = hook
    if not values: raise SystemExit('No changes.')
else:
    raise SystemExit('Use provision or sandbox')
if not all(values.values()): raise SystemExit('Missing value. Nothing changed.')
subprocess.run([*wrangler,'secret','bulk','--name','history-dog'], input=json.dumps(values),
               check=True,text=True)
