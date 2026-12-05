from ipaddress import IPv4Address, IPv4Network
import unittest

from tests.caddy_fixture import caddy, request
from tests.support import command


class PeerAllowlist(unittest.TestCase):
    def test_only_listed_peers_are_proxied_across_vpn_subnet(self):
        accepted = {IPv4Address("10.10.10.2"), IPv4Address("10.10.10.5")}
        candidates = IPv4Network("10.10.10.0/24")
        with caddy() as tls:
            for ip in candidates:
                with self.subTest(peer=str(ip)):
                    command("ip", "address", "replace", f"{ip}/32", "dev", "lo")
                    status, _, _ = request(tls, source=str(ip))
                    self.assertEqual(status, 200 if ip in accepted else 403)
