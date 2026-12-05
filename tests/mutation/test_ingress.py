from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from tests.caddy_fixture import caddy, check_peer_denied
from tests.support import CAFILE


class IngressMutation(unittest.TestCase):
    def test_allowlist_and_deny_status_mutants_are_detected(self):
        original = CAFILE.read_text()
        with caddy() as tls:
            check_peer_denied(tls)
        mutations = (
            ("remote_ip 10.10.10.2/32 10.10.10.5/32",
             "remote_ip 10.10.10.2/32 10.10.10.5/32 127.0.0.1/32"),
            ('respond "YOU SHALL NOT PASS!" 403', 'respond "YOU SHALL NOT PASS!" 200'),
        )
        with TemporaryDirectory() as temp:
            path = Path(temp) / "Caddyfile"
            for before, after in mutations:
                with self.subTest(mutation=after):
                    self.assertEqual(original.count(before), 1, "mutation no longer matches source")
                    path.write_text(original.replace(before, after, 1))
                    with caddy(path) as tls:
                        with self.assertRaisesRegex(AssertionError, r"unlisted peer got HTTP 200"):
                            check_peer_denied(tls)
