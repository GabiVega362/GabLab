import unittest

from tests.caddy_fixture import caddy, check_peer_denied, request


class IngressAcceptance(unittest.TestCase):
    def test_ingress_routes_and_denies_an_unlisted_peer(self):
        with caddy(upstreams=(("10.10.20.10", 5173), ("127.0.0.1", 8088), ("192.168.1.4", 8080),
                              ("192.168.1.4", 5055), ("192.168.1.149", 8899))) as tls:
            for host, source, address, upstream in (
                ("esbirros", "10.10.10.2", "10.10.10.254", "10.10.20.10:5173"),
                ("esbirros", "10.10.10.5", "10.10.10.254", "10.10.20.10:5173"),
                ("vegflix", "10.10.10.5", "10.10.10.254", "192.168.1.149:8899"),
                ("seerr", "10.10.10.5", "10.10.10.254", "192.168.1.4:5055"),
                ("pairdrop", "127.0.0.1", "127.0.0.1", "192.168.1.4:8080"),
                ("pihole", "127.0.0.1", "127.0.0.1", "127.0.0.1:8088"),
            ):
                with self.subTest(host=host, source=source):
                    code, headers, body = request(tls, host, source, address)
                    self.assertEqual((code, body), (200, f"{upstream} /__fixture".encode()))
                    self.assertEqual(headers["x-content-type-options"], "nosniff")
                    self.assertIn("includeSubDomains", headers["strict-transport-security"])
            check_peer_denied(tls)
