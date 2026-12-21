"""Exercise the reader queue offline. No real key, GitHub account or issue."""

import json
import subprocess
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

import inbox

EDIT = dict(id='1ea50a2d-6324-44f6-adc4-ece79531ae1f', created='2026-12-23T05:00:00Z',
            publicIssue=True, issue=None, device='iPhone · Safari', page='wiki/petie',
            url='https://history.dog/wiki/petie', heading='Petie Mahan Clegg',
            passage='Introduction', source='book/family.json', before='Petie',
            after='Petie Mahan Clegg', note='A correction from the family.')


class InboxTest(unittest.TestCase):
    def test_real_catalog_and_hostile_notes(self):
        path = Path(__file__).resolve().parents[1] / 'site/edit-catalog.json'
        for page, entry in json.loads(path.read_text()).items():
            for field in entry['fields']:
                payload = inbox.issue(dict(EDIT, page=page, heading=entry['heading'], url=entry['url'],
                                           passage=field['label'], source=field.get('source') or entry['source'],
                                           before=field['text']))
                self.assertIn(entry['url'], payload['body'])
                self.assertIn(field['label'], payload['body'])
            payload = inbox.issue(dict(EDIT, heading=entry['heading'], url=entry['url'],
                                       note='\n```\n@someone\r\n<img src=bad>'))
            self.assertEqual(payload['title'], '[Reader edit] ' + entry['heading'])
            self.assertIn('    ```\n    @someone\n    <img src=bad>', payload['body'])
            self.assertIn(EDIT['device'], payload['body'])
            self.assertIn('Suggested wording', payload['body'])
        comment = inbox.issue(dict(EDIT, after=EDIT['before']))
        self.assertNotIn('Suggested wording', comment['body'])
        self.assertIn(EDIT['note'], comment['body'])
        self.assertIn('Anonymous reader', comment['body'])
        for invalid in [dict(note='x' * 32800), dict(url='https://other.net'), dict(heading='@somebody')]:
            with self.assertRaises(ValueError):
                inbox.issue(dict(EDIT, **invalid))

    @patch.object(inbox, 'KEY')
    @patch('http.client.HTTPSConnection')
    def test_no_redirect_with_secret(self, connect, key):
        key.read_text.return_value = 'example'
        request = connect.return_value
        request.getresponse.return_value.status = 302
        with self.assertRaisesRegex(RuntimeError, '302'):
            inbox.inbox('queue')
        connect.assert_called_once_with('history.dog', timeout=20)
        request.request.assert_called_once_with('GET', '/api/edits?queue', None,
                                                {'Authorization': 'Bearer example',
                                                 'Content-Type': 'application/json'})
        request.close.assert_called_once()

    @patch('subprocess.run')
    def test_github_payload_uses_stdin(self, run):
        run.return_value.stdout = b'{"number":42}'
        payload = inbox.issue(EDIT)
        self.assertEqual(inbox.github(inbox.ISSUES, data=payload), {'number':42})
        run.assert_called_once_with(
            ['gh', 'api', '--hostname', 'github.com', 'repos/notarealdeveloper/history.dog/issues',
             '--method', 'POST', '--input', '-'], input=json.dumps(payload).encode(),
            capture_output=True, check=True, timeout=45)


@patch('fcntl.flock')
@patch.object(inbox, 'KEY', new=MagicMock())
@patch.object(inbox, 'inbox')
@patch.object(inbox, 'github')
class QueueTest(unittest.TestCase):
    def test_private_and_completed_never_post(self, github, queue, lock):
        queue.return_value = {'items':[dict(EDIT, publicIssue=value) for value in [False, 'true', 1, None]]}
        queue.return_value['items'].append(dict(EDIT, issue=123))
        inbox.post()
        lock.assert_called_once()
        queue.assert_called_once_with('queue')
        github.assert_not_called()

    def test_wrong_github_login(self, github, queue, lock):
        queue.return_value = {'items':[EDIT]}
        github.return_value = {'login':'someone-else'}
        with self.assertRaises(RuntimeError):
            inbox.post()
        github.assert_called_once_with('user')
        queue.assert_called_once_with('queue')

    def test_retry_after_lost_acknowledgment(self, github, queue, lock):
        account = {'login':inbox.OWNER}
        queue.side_effect = [{'items':[EDIT]}, TimeoutError(), {'items':[EDIT], 'closed':True}, None]
        github.side_effect = [account, [[]], {'number':42}, account,
                              [[], [dict(inbox.issue(EDIT), number=42, state='closed')]]]
        with self.assertRaises(TimeoutError):
            inbox.post()
        with patch('builtins.print'):
            inbox.post()
        queue.assert_called_with('review', {'id': EDIT['id'], 'issue':42})
        writes = [call for call in github.call_args_list if call.kwargs.get('data')]
        self.assertEqual(len(writes), 1)
        self.assertEqual(writes[0].args, (inbox.ISSUES,))

    def test_stop_only_after_explicit_close_and_drain(self, github, queue, lock):
        with patch('subprocess.run') as run:
            queue.side_effect = [{'items':[]}, {'items':[], 'closed':False}, {'items':[], 'closed':True}]
            inbox.post()
            inbox.post()
            run.assert_not_called()
            inbox.post()
            run.assert_called_once_with(['systemctl', '--user', 'disable', '--now',
                                         'history-dog-inbox.timer'], check=True)
        github.assert_not_called()

    def test_failed_creation_never_acknowledged(self, github, queue, lock):
        queue.return_value = {'items':[EDIT]}
        github.side_effect = [{'login':inbox.OWNER}, [[]], subprocess.CalledProcessError(1, 'gh')]
        with self.assertRaises(subprocess.CalledProcessError):
            inbox.post()
        queue.assert_called_once_with('queue')


if __name__ == '__main__':
    unittest.main()
