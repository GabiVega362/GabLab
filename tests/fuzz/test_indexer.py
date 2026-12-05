from random import Random
import unittest
from unittest.mock import patch

from tests.support import indexer


class IndexerFuzz(unittest.TestCase):
    def test_discovery_ignores_noise_and_ineligible_links(self):
        module = indexer()
        rng = Random(26025)
        anchor = b'<a href="https://don-mirror.example/results">fixture</a>'
        ineligible = (
            b'<a href="http://don-insecure.example/a">',
            b'<a href="https://donproxies.com/a">',
            b'<a href="https://t.me/don">',
            b'<a href="https://don.onion/a">',
            b'<a href="https://example.test/a">',
            b'<a href="   ">',
            b'<a href=/don/unquoted>',
        )
        with patch.object(module, "http_request") as http:
            for case in range(256):
                with self.subTest(seed=26025, case=case):
                    links = list(ineligible)
                    rng.shuffle(links)
                    noise = rng.randbytes(rng.randrange(513)).replace(b"<", b"").replace(b"=", b"")
                    fixture = b"\n".join([noise, *links, noise])
                    http.return_value = (fixture + anchor if case % 2 else fixture, {}, 200)
                    if case % 2:
                        self.assertEqual(module.discover_dontorrent_base_url(), "https://don-mirror.example")
                    else:
                        with self.assertRaisesRegex(RuntimeError, "could not discover"):
                            module.discover_dontorrent_base_url()
