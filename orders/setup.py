"""Interactive provisioning. Keys never go in a checkout or a process argument."""
from pathlib import Path
from getpass import getpass, GetPassWarning
from http.client import HTTPSConnection
from urllib.parse import urlencode
import re
import json
import os
import secrets
import subprocess
import sys
import warnings

def stripe_webhook(key, *, live=False):
    """Register a single endpoint in the selected Stripe account."""
    profile = 'live' if live else 'sandbox'
    prefix = 'live' if live else 'test'
    if not key.startswith((f'rk_{prefix}_', f'sk_{prefix}_')):
        raise SystemExit(f'This operation requires a Stripe {prefix} key.')
    url='https://history.dog/api/order/stripe'
    version='2026-12-16.endive'
    events=['checkout.session.completed','checkout.session.async_payment_succeeded']
    def stripe(payload=None):
        connection=HTTPSConnection('api.stripe.com',timeout=30)
        headers={'Authorization':'Bearer '+key,'Stripe-Version':version}
        path='/v1/webhook_endpoints'
        if payload:
            headers.update({'Content-Type':'application/x-www-form-urlencoded',
                            'Idempotency-Key':f'history.dog/{profile}-endpoint/v1'})
        try:
            connection.request('POST' if payload else 'GET',path if payload else path+'?limit=100',
                               urlencode(payload,doseq=True) if payload else None,headers)
            response=connection.getresponse()
            if response.status!=200:
                raise SystemExit(f'Stripe returned HTTP {response.status}. Check the webhook permissions.')
            return json.load(response)
        finally:
            connection.close()
    page=stripe()
    if page.get('has_more') or any(row['url']==url for row in page['data']):
        raise SystemExit(f'Check existing Stripe destinations. Use make order-{profile} with the correct signing secret.')
    webhook=stripe({'url':url,'enabled_events[]':events,'api_version':version,
                    'description':f'history.dog {profile} orders'})
    if webhook['livemode'] is not live or webhook['url']!=url or set(webhook['enabled_events'])!=set(events):
        raise SystemExit(f'Review the {profile} endpoint in Stripe before continuing.')
    return webhook['secret']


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
elif command == 'stripe-test':
    file=os.environ.get('STRIPE_TEST_FILE')
    if file:
        path=Path(file)
        if path.is_symlink() or not path.is_file() or path.stat().st_mode & 0o077:
            raise SystemExit('Use a private regular file readable only by you.')
        keys=re.findall(r'(?<![A-Za-z0-9_])(?:sk|rk)_test_[a-zA-Z0-9_]{16,}',path.read_text())
        if len(keys)!=1: raise SystemExit('Expected one Stripe test key.')
        key=keys[0]
    else:
        key=getpass('Stripe test secret key: ').strip()
    values['STRIPE_SECRET_KEY']=key
    values['STRIPE_WEBHOOK_SECRET']=stripe_webhook(key)
elif command == 'live':
    if not sys.stdin.isatty():
        raise SystemExit('Run make order-live in a private terminal.')
    warnings.simplefilter('error', GetPassWarning)
    print('Stage five production credentials in Cloudflare. Checkout settings stay unchanged.')
    print('https://developers.lulu.com/user-profile/api-keys')
    values['LIVE_LULU_CLIENT_KEY'] = getpass('Lulu production client key: ').strip()
    values['LIVE_LULU_CLIENT_SECRET'] = getpass('Lulu production client secret: ').strip()
    email = getpass('Print notification email: ').strip()
    if not all(values.values()) or not re.fullmatch(r'[^@\s]+@[^@\s]+\.[^@\s]+', email):
        raise SystemExit('Enter both Lulu credentials and a valid notification email.')
    values['LIVE_LULU_CONTACT_EMAIL'] = email
    print('https://dashboard.stripe.com/apikeys')
    key = getpass('Stripe live secret key: ').strip()
    if not key.startswith(('sk_live_', 'rk_live_')) or len(key) <= 8:
        raise SystemExit('Only a Stripe live key is accepted.')
    values['LIVE_STRIPE_SECRET_KEY'] = key
    print('Live Stripe destination https://history.dog/api/order/stripe')
    print('Events checkout.session.completed and checkout.session.async_payment_succeeded')
    choice = input('Press Enter to reuse the existing endpoint or type CREATE to register it: ').strip()
    if choice == 'CREATE':
        hook = stripe_webhook(key, live=True)
    elif not choice:
        hook = getpass('Stripe live endpoint signing secret: ').strip()
    else:
        raise SystemExit('Cancelled. No changes.')
    if not hook.startswith('whsec_') or len(hook) <= 6:
        raise SystemExit('Missing webhook signing secret.')
    values['LIVE_STRIPE_WEBHOOK_SECRET'] = hook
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
    raise SystemExit('Use provision, stripe-test, sandbox or live')
if not all(values.values()): raise SystemExit('Missing value. Nothing changed.')
subprocess.run([*wrangler,'secret','bulk','--name','history-dog'], input=json.dumps(values),
               check=True,text=True)
