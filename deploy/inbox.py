"""Review all history.dog edits or post only the public queue as GitHub issues."""

import fcntl
import http.client
import json
import re
import subprocess
import sys
from datetime import datetime
from pathlib import Path
from uuid import UUID

KEY = Path.home() / '.config/history.dog/inbox-key'
OWNER = 'notarealdeveloper'
ISSUES = f'repos/{OWNER}/history.dog/issues'


def inbox(query, ack=None):
    # A direct connection to the archive never follows redirects with the key.
    headers = {'Authorization': 'Bearer ' + KEY.read_text().strip(),
               'Content-Type': 'application/json'}
    connection = http.client.HTTPSConnection('history.dog', timeout=20)
    try:
        connection.request('POST' if ack else 'GET', '/api/edits?' + query,
                           json.dumps(ack) if ack else None, headers)
        response = connection.getresponse()
        if not 200 <= response.status < 300:
            raise RuntimeError(f'Archive returned HTTP {response.status}')
        if not ack:
            return json.loads(response.read(8 * 1024 * 1024 + 1))
    finally:
        connection.close()


def github(path, *flags, data=None):
    command = ['gh', 'api', '--hostname', 'github.com', path, *flags]
    body = None
    if data:
        command.extend(['--method', 'POST', '--input', '-'])
        body = json.dumps(data).encode()
    result = subprocess.run(command, input=body, capture_output=True, check=True, timeout=45)
    return json.loads(result.stdout)


def issue(item):
    if item.get('publicIssue') is not True or item.get('issue') is not None:
        return None
    if str(UUID(item['id'])) != item['id'] or len(json.dumps(item).encode()) > 32_768:
        raise ValueError('Invalid record')
    heading = item['heading']
    if not re.fullmatch(r"[\w .,'’“”–—-]{1,140}", heading):
        raise ValueError('Invalid page heading')
    if not re.fullmatch(r'https://history\.dog/[\w./#-]*', item['url']):
        raise ValueError('Invalid page link')
    datetime.fromisoformat(item['created'].replace('Z', '+00:00'))

    # Indent each line so reader text (including Markdown fences) stays literal.
    def quote(text):
        return '\n'.join('    ' + line for line in text.splitlines())

    fields = ['Anonymous reader submission from the history.dog edit form.',
              item['url'],
              quote('\n'.join((item['created'], item['device'], item['source'], item['passage']))),
              'Original passage', quote(item['before'])]
    if item['before'] != item['after']:
        fields.extend(['Suggested wording', quote(item['after'])])
    if item['note']:
        fields.extend(['Reader comment', quote(item['note'])])
    fields.append(f"<!-- history.dog edit {item['id']} -->")
    return {'title': f'[Reader edit] {heading}', 'body': '\n\n'.join(fields)}


def post():
    # Manual runs and the timer share a lock. Match the marker on GitHub even
    # after a crash between issue creation and acknowledgment at the archive.
    with KEY.open() as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        queue = inbox('queue')
        if queue['items'] == [] and queue.get('closed') is True:
            subprocess.run(['systemctl', '--user', 'disable', '--now', 'history-dog-inbox.timer'],
                           check=True)
            return
        pending = [item for item in queue['items']
                   if item.get('publicIssue') is True and item.get('issue') is None][:4]
        if not pending:
            return
        if github('user')['login'] != OWNER:
            raise RuntimeError('Sign in to GitHub as ' + OWNER)
        pages = github(f'{ISSUES}?creator={OWNER}&state=all&per_page=100', '--paginate', '--slurp')
        known = {(record.get('body') or '').rstrip().rpartition('\n')[2]: record['number']
                 for page in pages for record in page if 'pull_request' not in record}
        for item in pending:
            payload = issue(item)
            marker = payload['body'].rpartition('\n')[2]
            if marker not in known:
                known[marker] = github(ISSUES, data=payload)['number']
            number = known[marker]
            if type(number) is not int or number <= 0:
                raise ValueError('Missing issue number')
            inbox('review', {'id': item['id'], 'issue': number})
            print(f'Confirmed history.dog issue #{number}.')


if __name__ == '__main__':
    try:
        if sys.argv[1:] == ['post']:
            post()
        elif sys.argv[1:] == ['review']:
            print(json.dumps(inbox('review')['items'], indent=2, ensure_ascii=False))
        else:
            sys.exit('Choose review or post.')
    except RuntimeError as error:
        sys.exit(str(error))
    except Exception as error:
        # The journal must never contain submission text or credentials.
        sys.exit(f'Inbox unavailable ({type(error).__name__}). Check the archive and gh login.')
