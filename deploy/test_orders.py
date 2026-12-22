"""Test owner review and explicit approval without a network, real keys or orders."""

import io
import json
import unittest
from unittest.mock import call, patch

import orders


SAMPLE = dict(id='copy-42', created='2026-12-21', mode='live', status='validated',
              edition='edition-A', variant='family', quantity=2, shipping_option='MAIL',
              currency='USD', total='43.50', shipping_address=dict(
                  name='Example Reader', street1='10 Example Road', city='Waxhaw',
                  state_code='NC', country_code='US', postcode='28173',
                  phone_number='secret-phone', email='secret-address'))


class OrderReview(unittest.TestCase):
    def setUp(self):
        output = patch('sys.stdout', new_callable=io.StringIO)
        self.output = output.start()
        self.addCleanup(output.stop)

    @patch.dict('os.environ', HISTORY_DOG_ORDERS_KEY='mock-only')
    @patch('http.client.HTTPSConnection')
    def test_private_post_rejects_redirects(self, connect):
        connection = connect.return_value
        response = connection.getresponse.return_value
        response.status = 302
        response.read.return_value = b'{"error":"Unexpected redirect"}'
        with self.assertRaisesRegex(RuntimeError, '302.*Unexpected redirect'):
            orders.admin('list')
        connect.assert_called_once_with('history.dog', timeout=60)
        method, path, body, headers = connection.request.call_args.args
        self.assertEqual((method, path), ('POST', '/api/wiki/orders/admin'))
        self.assertEqual(json.loads(body), {'action': 'list'})
        self.assertEqual(headers['Authorization'], 'Bearer mock-only')
        connection.request.assert_called_once()
        connection.close.assert_called_once()

    @patch('orders.admin')
    def test_private_details_only_for_individual_review(self, admin):
        admin.side_effect = [{'items': [SAMPLE]}, SAMPLE]
        orders.main(['list'])
        self.assertNotIn('Example', self.output.getvalue())
        orders.main(['review', SAMPLE['id']])
        self.assertIn('Example Reader, 10 Example Road', self.output.getvalue())
        self.assertNotIn('secret-', self.output.getvalue())

    @patch('orders.admin')
    def test_validate_does_not_submit(self, admin):
        admin.return_value = dict(id='copy-42', status='validating')
        orders.main(['validate', 'copy-42'])
        admin.assert_called_once_with('validate', id='copy-42')
        self.assertIn('validate again', self.output.getvalue())

    @patch('sys.stdin.isatty', return_value=True)
    @patch('builtins.input', return_value='approve live copy-42 USD 43.50')
    @patch('orders.admin')
    def test_approve_binds_reviewed_edition_and_amount(self, admin, answer, tty):
        admin.side_effect = [SAMPLE, dict(id='copy-42', status='submitted', job=123)]
        orders.main(['approve', 'copy-42'])
        self.assertEqual(admin.call_args_list, [call('get', id='copy-42'),
                         call('approve', id='copy-42', edition='edition-A', currency='USD', total='43.50')])
        self.assertIn('Example Reader', self.output.getvalue())
        self.assertIn('Lulu job 123', self.output.getvalue())

    @patch('sys.stdin.isatty', return_value=True)
    @patch('builtins.input', return_value='approve sandbox copy-42 USD 43.50')
    @patch('orders.admin')
    def test_cancel_unvalidated_wrong_mode_or_noninteractive(self, admin, answer, tty):
        for item in [dict(SAMPLE, status='validating'), dict(SAMPLE, id='other'), SAMPLE]:
            admin.return_value = item
            with self.assertRaises(RuntimeError):
                orders.main(['approve', 'copy-42'])
        tty.return_value = False
        with self.assertRaises(RuntimeError):
            orders.main(['approve', 'copy-42'])
        answer.assert_called_once()
        self.assertEqual(admin.call_args_list, [call('get', id='copy-42')] * 4)

    @patch('sys.stdin.isatty', return_value=True)
    @patch('builtins.input', return_value='decline live copy-42 USD 43.50')
    @patch('orders.admin')
    def test_decline(self, admin, answer, tty):
        admin.side_effect = [SAMPLE, dict(id='copy-42', status='declined')]
        orders.main(['decline', 'copy-42'])
        admin.assert_called_with('decline', id='copy-42')


if __name__ == '__main__':
    unittest.main()
