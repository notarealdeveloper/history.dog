"""Read and manage private history.dog orders. No credentials in arguments or redirects."""
import argparse
from hashlib import sha256
import tempfile
from http.client import HTTPSConnection
import json
import os
from pathlib import Path
import shutil

os.umask(0o077)
shop_name = os.environ.get('ORDER_SHOP','archive')
if shop_name not in ('ld','archive'):
    raise SystemExit('Choose ORDER_SHOP=ld or ORDER_SHOP=archive.')
root = Path(__file__).resolve().parents[1]
private = Path.home()/'.config/history.dog'

def request(path, body=None, *, role='admin', lease=None, destination=None):
    connection = HTTPSConnection('history.dog', timeout=180)
    headers = {}
    if role:
        headers['Authorization'] = 'Bearer '+(private/('order-'+role)).read_text().strip()
    if lease:
        headers['X-Build-Lease'] = lease
    method = 'GET'
    if hasattr(body,'fileno'):
        headers['Content-Length'] = str(os.fstat(body.fileno()).st_size)
        headers['Content-Type'] = 'application/octet-stream'
        method = 'PUT'
    elif body is not None:
        headers['Content-Type'] = 'application/json'
        body = json.dumps(body)
        method = 'POST'
    try:
        prefix = 'ld/' if shop_name=='ld' else ''
        connection.request(method,'/api/order/'+prefix+path,body,headers)
        response = connection.getresponse()
        if response.status not in (200,201,202):
            reason = 'Check the connection and order settings'
            if 'application/json' in response.getheader('Content-Type',''):
                reason = json.load(response).get('error',reason)
            raise SystemExit(f'Order service HTTP {response.status}. {reason}')
        if destination:
            if response.getheader('Content-Type') != 'application/pdf':
                raise SystemExit('Expected a PDF')
            with destination.open('xb') as out:
                shutil.copyfileobj(response,out)
        else:
            return json.load(response)
    finally:
        connection.close()

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='action')
    for command in ['list','pause','resume']:
        commands.add_parser(command)
    commands.add_parser('webhook', help='Check the Stripe account for the shared payment event subscription.')
    commands.add_parser('pricing').add_argument('file',type=Path)
    for command in ['detail','reconcile','refund'] + ([] if shop_name=='ld' else ['download','validate']):
        commands.add_parser(command).add_argument('number', help='Receipt number')
    if shop_name=='ld':
        commands.add_parser('canceltest').add_argument('number', help='Unpaid LD sandbox job')
        for action in ('approve','preflight'):
            commands.add_parser(action).add_argument('book', choices=json.loads((root/'orders/editions.json').read_text()).keys())
    args = parser.parse_args()
    if args.action=='webhook':
        return request('admin/webhook')
    if args.action in ('approve','preflight'):
        return request(f'admin/{args.action}/{args.book}',{})
    shop = request('admin/orders')
    action = args.action
    if action in (None,'list'):
        return shop
    if action in ('pause','resume','pricing'):
        paused = shop['paused'] if action=='pricing' else action=='pause'
        policy = json.loads(args.file.read_text()) if action=='pricing' else shop['policy']
        return request('admin/settings',dict(policy=policy,paused=paused))
    matching = [o for o in shop['orders'] if o['number']==args.number]
    if len(matching)!=1:
        raise SystemExit('Choose one order number from make orders')
    order_id = matching[0]['id']
    if action in ('reconcile','refund','validate','canceltest'):
        if action=='refund' and input('Re-enter the order number to issue a refund: ') != args.number:
            raise SystemExit('Cancelled')
        data = request(f'admin/{action}/{order_id}',{'confirm':args.number})
    else:
        data = request('admin/detail/'+order_id)
    if action=='download':
        if not data.get('files'): raise SystemExit('Files are not ready yet')
        directory = root/'build'/'orders'/args.number
        directory.mkdir(parents=True,exist_ok=True)
        with tempfile.TemporaryDirectory(dir=directory) as pending:
            for name in ('reading.pdf','cover.pdf','interior.pdf'):
                path=Path(pending)/name
                request(data['token']+'/'+name,role=None,destination=path)
                digest = sha256()
                with path.open('rb') as source:
                    for chunk in iter(lambda:source.read(1024*1024),b''):
                        digest.update(chunk)
                if digest.hexdigest()!=data['sha256'][name]:
                    raise SystemExit(f'Unable to verify {name}. Retry the download.')
            for path in Path(pending).iterdir():
                path.replace(directory/path.name)
        print(f'Verified three PDFs in {directory}')
        return
    return {k:v for k,v in data.items() if k not in ('token','files')}

if __name__=='__main__':
    info = main()
    if info is not None:
        print(json.dumps(info,indent=2,ensure_ascii=False))
