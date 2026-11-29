import tempfile
import unittest
from io import BytesIO
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError

from workspace_auth import SupabaseAuth, WorkspaceAuth


class SupabaseTests(unittest.TestCase):
    def setUp(self):
        test_dir = tempfile.TemporaryDirectory()
        self.addCleanup(test_dir.cleanup)
        self.provider = SupabaseAuth('https://test.supabase.co', 'sb_publishable_test')
        self.auth = WorkspaceAuth(Path(test_dir.name) / 'owner.json', supabase=self.provider)

    @patch('workspace_auth.post_json')
    def test_provider_sessions_are_isolated_and_expire(self, post):
        post.return_value = {'user': {'id': 'f2b39cb4-240b-43aa-8957-5d3c58293360'},
                             'expires_in': 12, 'access_token': 'synthetic'}
        status, token = self.auth.sign_in('Owner@example.invalid', 'fixture', None)
        self.assertEqual(status, 'approved')
        data = self.auth.active_session(token)
        self.assertEqual(set(data), {'workspace', 'demo', 'migrateLegacy'})
        self.assertFalse(data['migrateLegacy'])
        self.assertLessEqual(self.auth.lifetime(token), 12)
        url, credentials, headers = post.call_args.args
        self.assertEqual(url, 'https://test.supabase.co/auth/v1/token?grant_type=password')
        self.assertEqual(credentials, {'email': 'owner@example.invalid', 'password': 'fixture'})
        self.assertEqual(headers, {'apikey': 'sb_publishable_test'})
        _, replacement = self.auth.sign_in('Owner@example.invalid', 'fixture', token)
        self.assertIsNone(self.auth.active_session(token))
        self.assertEqual(self.auth.active_session(replacement), data)
        post.return_value['user']['id'] = 'f9a120dd-007e-4d2c-b408-2d3a315cc146'
        _, different = self.auth.sign_in('another@example.invalid', 'fixture', None)
        self.assertNotEqual(self.auth.active_session(different)['workspace'], data['workspace'])

    @patch('workspace_auth.post_json')
    def test_failed_provider_login_does_not_issue_a_session(self, post):
        for code, result in [(400, 'invalid'), (429, 'limited'), (500, 'unavailable')]:
            with self.subTest(code=code):
                post.side_effect = HTTPError(self.provider.url, code, 'synthetic', None, BytesIO())
                self.assertEqual(self.auth.sign_in('owner@example.invalid', 'fixture', None), (result, None))
        self.assertEqual(self.auth.sessions, {})
