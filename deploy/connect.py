"""Connect this repository to its existing Worker. Run from a local terminal."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import uuid
import tempfile
import time

REPO = 'notarealdeveloper/history.dog'
GH = ['gh', '--repo', REPO]
CF = ['npx', '--yes', 'cf@1.3.0']
DOMAIN = 'history.dog'
WORKER = 'history-dog'


def output(*args):
    return subprocess.check_output(args, text=True).strip()


def policies(groups, account, zone):
    def allow(resource, *permissions):
        allowed = []
        for names in permissions:
            ids = {g['id'] for g in groups if g['name'] in names and g.get('is_selectable', True)}
            if len(ids) != 1:
                sys.exit('Cannot grant ' + names[0] + '. No deployment token created.')
            allowed.append({'id':ids.pop()})
        return {'effect':'allow', 'resources':{resource:'*'}, 'permission_groups':allowed}

    return [
        allow('com.cloudflare.api.account.' + account,
              ['Workers Scripts Write', 'Workers Scripts Edit'],
              ['Workers Containers Write', 'Containers Write', 'Containers Edit'],
              ['Workers R2 Storage Write', 'Workers R2 Storage Edit']),
        allow('com.cloudflare.api.account.zone.' + zone,
              ['Zone Read'], ['Workers Routes Write', 'Workers Routes Edit'])
    ]


def publisher_hint():
    # Only display the identity that Wrangler reports for the installed service.
    path = Path.home() / '.local/share/history-dog-publish/profile'
    if not path.exists():
        return
    profile = re.search(r'^CLOUDFLARE_AUTH_PROFILE=([\w.-]+)$', path.read_text(), re.M)
    if not profile:
        return
    try:
        who = subprocess.check_output(['npx','--offline','wrangler@4.176.0','whoami','--json'],
            env=dict(os.environ, CLOUDFLARE_AUTH_PROFILE=profile[1], WRANGLER_HIDE_BANNER='true'),
            stderr=subprocess.DEVNULL, timeout=15)
        email = json.loads(who).get('email')
        if email:
            print('The installed publisher is signed in as', email, flush=True)
    except (ValueError, OSError, subprocess.SubprocessError):
        pass


def connect():
    if not sys.stdin.isatty() or os.getenv('CI'):
        sys.exit('Run make connect in your terminal.')
    for key in ('CLOUDFLARE_API_TOKEN','CF_API_TOKEN','CLOUDFLARE_ACCOUNT_ID','CF_ACCOUNT_ID',
                'CLOUDFLARE_AUTH_PROFILE','CLOUDFLARE_API_KEY','CLOUDFLARE_EMAIL'):
        os.environ.pop(key, None)
    os.environ.update(CF_SEND_TELEMETRY='false', WRANGLER_SEND_METRICS='false', NO_COLOR='1')
    publisher_hint()
    profile = 'history-dog-setup-' + uuid.uuid4().hex[:12]
    print('Approve Cloudflare in your usual browser. Only GitHub keeps the site deployment token.', flush=True)
    subprocess.run([*CF,'auth','create',profile,'--no-device','--scopes',
                    'account:read','account-settings.read','account_api_tokens:create','workers-scripts.read',
                    'workers-scripts.write','workers-r2.write','containers.write',
                    'zone.read','workers-routes.write'], check=True)

    def cf(*args):
        data = json.loads(output(*CF,*args,'--profile',profile))
        return data.get('result', data) if isinstance(data, dict) else data

    try:
        zones = [z for z in cf('zones','list','--name',DOMAIN,'--status','active')
                 if z['name'] == DOMAIN and z['status'] == 'active']
        if len(zones) != 1:
            sys.exit('This login does not manage the active history.dog zone. No changes made.')
        account, zone = zones[0]['account']['id'], zones[0]['id']
        os.environ['CLOUDFLARE_ACCOUNT_ID'] = account
        if cf('workers','get',WORKER).get('name') != WORKER:
            sys.exit('Existing history-dog Worker not found. No changes made.')
        rules = policies(cf('accounts','tokens','permission-groups','list'), account, zone)
        token = cf('accounts','tokens','create','--name','history.dog GitHub deployment',
                   '--policies',json.dumps(rules))['value']
        if not isinstance(token,str) or not token.strip():
            sys.exit('Cloudflare returned no token.')
        # Never put the token on the command line, on disk, or in a workflow log.
        for key, value in [('CLOUDFLARE_ACCOUNT_ID',account), ('CLOUDFLARE_API_TOKEN',token)]:
            subprocess.run([*GH,'secret','set',key], input=value, text=True, check=True)
    finally:
        subprocess.run([*CF,'auth','delete',profile], check=True)


def launch():
    def latest():
        return output(*GH,'run','list','--workflow','deploy.yml','--branch','master',
                      '--event','workflow_dispatch','--limit','1','--json','databaseId',
                      '--jq','.[0].databaseId // empty')
    previous = latest()
    subprocess.run([*GH,'workflow','run','deploy.yml','--ref','master'], check=True)
    for _ in range(20):
        run = latest()
        if run and run != previous:
            print(f'https://github.com/{REPO}/actions/runs/{run}', flush=True)
            subprocess.run([*GH,'run','watch',run,'--exit-status'], check=True)
            steps = json.loads(output(*GH,'run','view',run,'--json','jobs'))['jobs'][0]['steps']
            done = {s['name'] for s in steps if s['conclusion']=='success'}
            if {'Deploy from GitHub','Verify the public edition'} <= done:
                print('Verified direct deployment of history.dog. No local publisher needed.')
                return
            sys.exit('No verified direct deployment. Check the Actions run above.')
        time.sleep(3)
    sys.exit('Could not identify the new Actions run.')


def main():
    if subprocess.run(['gh','auth','status','--hostname','github.com'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode:
        subprocess.run(['gh','auth','login','--hostname','github.com','--web'], check=True)
    if output('gh','api','user','--jq','.login') != REPO.split('/')[0]:
        sys.exit('Select the owning GitHub account with gh auth switch --user notarealdeveloper.')
    names = set(output(*GH,'secret','list','--app','actions','--json','name','--jq','.[].name').splitlines())
    if not names.intersection({'CLOUDFLARE_API_TOKEN','CF_API_TOKEN'}):
        connect()
    launch()


if __name__ == '__main__':
    # Do not load a checkout's .env, project settings or local npm packages.
    with tempfile.TemporaryDirectory() as work:
        os.chdir(work)
        try:
            main()
        except subprocess.CalledProcessError as error:
            sys.exit(error.returncode)
