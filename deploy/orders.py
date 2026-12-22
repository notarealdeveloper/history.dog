"""Review copy requests privately and send only explicitly approved orders to Lulu."""

import argparse
import http.client
import json
import os
from pathlib import Path
import sys


KEY = Path.home() / '.config/history.dog/orders-key'


def display(value):
    """Keep a reader's address on one line, with no terminal control characters."""
    return ''.join(c if c.isprintable() else ' ' for c in str(value))


def admin(action, **fields):
    try:
        key = (os.getenv('HISTORY_DOG_ORDERS_KEY') or KEY.read_text()).strip()
    except OSError:
        key = ''
    if not key:
        raise RuntimeError(f'Set HISTORY_DOG_ORDERS_KEY or install the private key at {KEY}.')
    connection = http.client.HTTPSConnection('history.dog', timeout=60)
    try:
        # Never follow a redirect with the bearer key or retry an ambiguous submission.
        connection.request('POST', '/api/wiki/orders/admin', json.dumps({'action': action, **fields}),
                           {'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json',
                            'User-Agent': 'history.dog private order review'})
        response = connection.getresponse()
        try:
            result = json.loads(response.read(8 * 1024 * 1024))
        except ValueError:
            raise RuntimeError(f'Unexpected response from history.dog (HTTP {response.status}).')
        if not isinstance(result, dict):
            raise RuntimeError('Unexpected reply from the order service.')
        if not 200 <= response.status < 300:
            raise RuntimeError(f'HTTP {response.status} — ' + display(result.get('error', 'Request failed.')))
        return result
    finally:
        connection.close()


def summary(item):
    # List only the data needed to select one request. No names or contact details.
    copies = '1 copy' if item['quantity'] == 1 else display(item['quantity']) + ' copies'
    print(' · '.join(display(item[k]) for k in ('id', 'created', 'mode', 'status', 'variant')),
          '·', copies, '·', display(item['currency']), display(item['total']))
    if item.get('job'):
        print('  Lulu job', display(item['job']))


def review(order_id):
    item = admin('get', id=order_id)
    if item['id'] != order_id:
        raise RuntimeError('Received a different order. No action taken.')
    summary(item)
    print('Edition', display(item['edition']), '· Shipping', display(item['shipping_option']))
    address = item.get('shipping_address')
    if not address:
        print('Shipping address removed.')
        return item
    print('Ship to', ', '.join(display(address[k]) for k in
                            ('name', 'street1', 'street2', 'city', 'state_code', 'postcode', 'country_code')
                            if address.get(k)))
    return item


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='action', required=True)
    commands.add_parser('list', help='List requests without names or addresses.')
    for action, help_text in [('review', 'Show the recipient and shipping details.'),
                              ('validate', 'Start or check Lulu validation.'),
                              ('approve', 'Confirm and submit one validated print job.'),
                              ('decline', 'Confirm and decline one request.')]:
        commands.add_parser(action, help=help_text).add_argument('id')
    args = parser.parse_args(argv)
    if args.action == 'list':
        items = admin('list')['items']
        if not items:
            print('No copy requests.')
        for item in items:
            summary(item)
        return
    if args.action == 'validate':
        result = admin('validate', id=args.id)
        print(display(result['id']), display(result['status']))
        if result['status'] == 'validating':
            print('Run validate again to check progress.')
        return

    item = review(args.id)
    if args.action == 'review':
        return
    fields = {'id': args.id}
    if args.action == 'approve':
        if item['status'] != 'validated':
            raise RuntimeError('Only validated requests can be approved. Check the status with validate.')
        if not all(item.get(k) for k in ('edition', 'mode', 'currency', 'total')) or not (item.get('shipping_address') or {}).get('name'):
            raise RuntimeError('Missing approval details. No order submitted.')
        fields.update({k: item[k] for k in ('edition', 'currency', 'total')})
        if item['mode'] != 'sandbox':
            print('This will place a real print order and may charge your Lulu account.')
        print('Confirm delivery to', display(item['shipping_address']['name']))
    phrase = ' '.join(map(display, (args.action, item['mode'], args.id, item['currency'], item['total'])))
    if not sys.stdin.isatty() or input(f'Type “{phrase}” to confirm\n> ') != phrase:
        raise RuntimeError('Cancelled. No change made.')
    result = admin(args.action, **fields)
    print(display(result['id']), display(result['status']))
    if result.get('job'):
        print('Lulu job', display(result['job']))


if __name__ == '__main__':
    try:
        main()
    except (EOFError, KeyboardInterrupt):
        sys.exit('Interrupted. Check the request status before trying again.')
    except RuntimeError as error:
        sys.exit(str(error) + '\nReview the request before retrying a submission.')
    except (OSError, http.client.HTTPException, ValueError, TypeError, KeyError) as error:
        sys.exit(f'Order service unavailable ({type(error).__name__}). Review the request before retrying.')
