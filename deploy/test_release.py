"""A matching catalog alone cannot prove that a container rollout succeeded."""
import json
import unittest
from unittest.mock import patch

import release


class Release(unittest.TestCase):
    def test_require_matching_direct_publication(self):
        old = dict(run=1, attempt=2, commit='abc', direct=True, press='A')
        new = dict(direct=True, press='A', revision='R')
        run = dict(conclusion='success', head_branch='master', head_sha='abc',
                   run_attempt=2, path='.github/workflows/deploy.yml')
        with patch.object(release, 'github') as api, patch.object(release, 'press_matches') as matches:
            for previous in ({}, dict(old, direct=False), dict(old, press='B')):
                self.assertFalse(release.reuse_printer(previous, new))
            api.assert_not_called()
            for change in (dict(conclusion='failure'), dict(run_attempt=3), dict(head_sha='other'),
                           dict(head_branch='other'), dict(path='unrelated')):
                api.return_value = json.dumps({**run, **change})
                self.assertFalse(release.reuse_printer(old, new))
            matches.assert_not_called()
            api.return_value = json.dumps(run)
            matches.return_value = False
            self.assertFalse(release.reuse_printer(old, new))
            matches.return_value = True
            self.assertTrue(release.reuse_printer(old, new))
            matches.assert_called_with('R')


if __name__ == '__main__':
    unittest.main()
