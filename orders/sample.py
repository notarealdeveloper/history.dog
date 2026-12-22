"""Upload ONE editor-selected demonstration proof when the Cloudflare press is offline.

This never accepts or fetches customer jobs. Needs Docker and the editor's
separate order-builder credential. Use the regular web form after activation.
"""
from pathlib import Path
import json
import os
import ssl
import subprocess
import sys
import tempfile
import time

from admin import request, root

os.umask(0o077)
image='history-dog-printer:proof'
catalog=request('catalog',role=None)
if catalog['generating']:
    raise SystemExit('The press is running. Use the website.')
if catalog['revision']!=json.loads((root/'build/approved.json').read_text())['revision']:
    raise SystemExit('Use the same reviewed sources as the website.')
config=json.loads(Path(sys.argv[1]).read_text())
config['revision']=catalog['revision']
info=request('runner/sample', config, role='builder')
job=info['job']
lease=job.pop('lease')
def send(action,body,filename=''):
    request(f'runner/{action}/{job["id"]}'+filename,body,role='builder',lease=lease)
with tempfile.TemporaryDirectory() as tmp:
    directory=Path(tmp)
    try:
        subprocess.run(['docker','run','--rm','-i','--network','none','--read-only','--tmpfs','/tmp',
                        '--memory=1536m','--cpus=2','--user',f'{os.getuid()}:{os.getgid()}',
                        '--mount',f'type=bind,source={directory},target=/out',image,
                        'python3','-B','orders/renderer.py','render'],
                       input=json.dumps(job).encode(),timeout=300,check=True)
        for name in ['reading','cover','interior','pages']:
            with (directory/(name+('.bin' if name=='pages' else '.pdf'))).open('rb') as file:
                print(f'Uploading {name}', flush=True)
                for attempt in range(3):
                    try:
                        file.seek(0)
                        send('upload',file,'/'+name)
                        break
                    except (ConnectionError,TimeoutError,ssl.SSLError) as error:
                        if isinstance(error, ssl.SSLCertVerificationError):
                            raise
                        if attempt==2:
                            raise
                        time.sleep(2**attempt)
        send('complete',json.loads((directory/'manifest.json').read_text()))
    except (Exception,SystemExit):
        send('fail',{})
        raise
    destination=root/'build'/('proof-'+info['number']+'.txt')
    destination.write_text('https://history.dog/order#order='+info['token']+'\n')
    print(f'Private preview link saved in {destination}')
