import json
import unittest
from unittest.mock import patch

from tests.support import indexer


class PatchedIndexer(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.indexer = indexer()

    def test_discovery_ignores_http_even_when_first(self):
        fixture = b'<a href="http://don-insecure.example/a">1</a><a href="https://don-mirror.example/b">2</a>'
        with patch.object(self.indexer, "http_request", return_value=(fixture, {}, 200)):
            self.assertEqual(self.indexer.discover_dontorrent_base_url(), "https://don-mirror.example")

    def test_discovery_rejects_empty_or_http_only(self):
        for fixture in (b"", b'<a href="http://don-insecure.example/a">1</a>'):
            with self.subTest(fixture=fixture), patch.object(
                self.indexer, "http_request", return_value=(fixture, {}, 200)
            ):
                with self.assertRaisesRegex(RuntimeError, "could not discover"):
                    self.indexer.discover_dontorrent_base_url()

    def resolve(self, response):
        replies = ({"success": True, "challenge": "fixture"}, response)
        with patch.object(self.indexer, "http_request", side_effect=[
            (json.dumps(reply).encode(), {}, 200) for reply in replies
        ]) as http, patch.object(self.indexer, "compute_pow", return_value="fixture-nonce"):
            result = self.indexer.DonTorrentServer.resolve_download_url(
                None, "https://don-mirror.example", "12", "movies"
            )
            self.assertEqual([call.kwargs["data"]["action"] for call in http.call_args_list],
                             ["generate", "validate"])
            return result

    def test_relative_and_same_origin_https_are_allowed(self):
        for url in ("/ok", "https://don-mirror.example/ok"):
            with self.subTest(url=url):
                self.assertEqual(self.resolve({"success": True, "download_url": url}),
                                 "https://don-mirror.example/ok")

    def test_rejects_unexpected_host_or_non_https_scheme(self):
        for url in ("https://other.example/file", "http://don-mirror.example/file"):
            with self.subTest(url=url):
                with self.assertRaisesRegex(RuntimeError, "unexpected download URL"):
                    self.resolve({"success": True, "download_url": url})

    def test_rejects_missing_download_url(self):
        with self.assertRaisesRegex(RuntimeError, "did not include a download URL"):
            self.resolve({"success": True})
