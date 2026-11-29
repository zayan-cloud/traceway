"""Isolated tests for the public-only trade feed cache and scheduler."""
import tempfile
import time
import unittest
import json
from pathlib import Path
from threading import Event
from unittest.mock import patch

from tools import trade_updates as trade


class TradeTest(unittest.TestCase):
    def test_discovery_date_and_publication_date_are_distinct(self):
        response = {'articles': [{
            'url': 'https://publisher.example/article?utm_source=example',
            'title': 'Trade review', 'seendate': '20261128T141500Z',
            'publishedAt': '2026-11-27T19:00:00Z',
            'sourcecountry': 'Canada', 'language': 'English',
        }]}
        with patch.object(trade, 'fetch', return_value=(json.dumps(response), 200)):
            records, count, status, _ = trade.gdelt(trade.GDELT)
        self.assertEqual((count, status), (1, 200))
        item = records[0]
        self.assertEqual(item['published'], '2026-11-27')
        self.assertEqual(item['discoveredAt'], '2026-11-28T14:15:00+00:00')
        self.assertEqual(item['url'], 'https://publisher.example/article')
        self.assertEqual(item['jurisdiction'], 'Unverified')
        self.assertEqual(item['publisherCountry'], 'Canada')
        self.assertEqual(item['status'], 'Media coverage')

    def test_normalization_and_revision(self):
        self.assertEqual(trade.policy('Consultation opens', 'Proposed Rule', None), 'Proposed')
        self.assertEqual(trade.policy('This release proposes the following provisions', 'Guidance', None),
                         'Proposed')
        self.assertEqual(trade.policy('Rule is withdrawn', 'Rule', '2000-01-01'), 'Needs verification')
        self.assertEqual(trade.policy('Official rule', 'Rule', '2099-01-01'), 'Final · future date')
        self.assertEqual(trade.explicit_date('effective June 2, 2025 effective March 1, 2026', r'effective'), None)
        url = trade.public_url('https://www.cbp.gov/ref?utm_source=track&id=17')
        self.assertEqual(url, 'https://www.cbp.gov/ref?id=17')
        self.assertIsNone(trade.public_url('https://www.cbp.gov@invalid.test/ref', official=True))
        self.assertIsNone(trade.public_url('javascript:alert(1)'))
        older = trade.record('cbp', 'CUSMA notice', url, kind='Guidance', verified=True)
        revision = trade.record('cbp', 'CUSMA notice', url, kind='Guidance', verified=True, revision='2026-11-28')
        records = trade.merge_records({}, [older, older, revision], '2026-11-28T15:00:00+00:00')
        self.assertEqual(len(records), 2)
        first_seen = records[older['id']]['firstSeen']
        records = trade.merge_records(records, [older], '2026-11-28T16:00:00+00:00')
        self.assertEqual(records[older['id']]['firstSeen'], first_seen)

    def test_cooldown_failure_and_recovery_with_persisted_cache(self):
        hold = Event()
        source = trade.SOURCES['gdelt']
        article = trade.record('gdelt', 'Generic CUSMA article', 'https://publisher.example/story')
        failure = False

        def loader(_):
            hold.wait(timeout=2)
            if failure:
                raise trade.ProviderError('Provider returned HTTP 429.', 429, 600)
            return [article], 1, 200, 0

        with tempfile.TemporaryDirectory() as directory, patch.dict(trade.SOURCES, clear=True, gdelt=source):
            path = Path(directory) / 'cache.json'
            feed = trade.TradeUpdates(path, loader=loader)
            self.assertEqual(feed.refresh(manual=True), 'started')
            self.assertEqual(feed.refresh(manual=True), 'running')
            hold.set()
            self.wait(feed)
            self.assertEqual(feed.refresh(manual=True), 'cooldown')
            self.assertEqual(feed.refresh(manual=False), 'backoff')
            self.assertEqual(trade.TradeUpdates(path).snapshot()['updates'][0]['title'], article['title'])
            failure = True
            feed.update('gdelt')
            offline = feed.snapshot()
            self.assertEqual(offline['sources'][0]['state'], 'stale')
            self.assertEqual(offline['sources'][0]['httpStatus'], 429)
            self.assertEqual(len(offline['updates']), 1)
            self.assertEqual(feed.refresh(manual=False), 'backoff')
            failure = False
            feed.update('gdelt')
            self.assertEqual(feed.snapshot()['sources'][0]['state'], 'ready')
            self.assertEqual(len(feed.snapshot()['updates']), 1)

    @staticmethod
    def wait(feed):
        deadline = time.monotonic() + 3
        while feed.snapshot()['running'] and time.monotonic() < deadline:
            time.sleep(.01)
        assert not feed.snapshot()['running']


if __name__ == '__main__':
    unittest.main()
