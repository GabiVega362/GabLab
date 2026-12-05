import ipaddress
import json
from pathlib import Path
import unittest

from tests.support import CAFILE, COMPOSE, FLAKE, NFTFILE, adapt_caddy, command, compose


def sites(config):
    for server in config["apps"]["http"]["servers"].values():
        for route in server["routes"]:
            for match in route["match"]:
                for host in match["host"]:
                    yield host, (server["listen"], route)


def proxies(route):
    for handler in route["handle"]:
        if handler["handler"] == "reverse_proxy":
            yield from (upstream["dial"] for upstream in handler["upstreams"])
        for nested in handler.get("routes", ()):
            yield from proxies(nested)


class InfrastructureContracts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.cfg = json.loads(command("nix", "eval", "--impure", "--json",
                                     "--expr", f"(import ./tests/contract/config.nix) {FLAKE}"))
        cls.router, cls.lab, cls.media = (cls.cfg[n] for n in ("router", "esbirros", "spidernet"))
        cls.caddy = adapt_caddy()

    def test_dns_tls_and_vpn_listener_agree_for_each_site(self):
        domain = self.router["acme"]["domain"]
        self.assertIn(f"*.{domain}", self.router["acme"]["extraDomainNames"])
        self.assertEqual(self.router["acme"]["environmentFile"].rsplit("/", 1)[-1], "acme.env")
        tls = self.caddy["apps"]["tls"]["certificates"]["load_files"]
        self.assertEqual([(t["certificate"], t["key"]) for t in tls],
                         [(f"/var/lib/acme/{domain}/cert.pem", f"/var/lib/acme/{domain}/key.pem")])
        dns = {}
        for record in self.router["dnsHosts"]:
            ip, *names = record.split()
            for name in names:
                dns.setdefault(name, set()).add(ip)
        wg = str(ipaddress.ip_interface(self.router["wg"][0]).ip)
        lan = self.router["lan"]
        rendered = list(sites(self.caddy))
        self.assertTrue(rendered)
        self.assertEqual(len(rendered), len(dict(rendered)), "duplicate Caddy host")
        for host, (listen, _) in rendered:
            with self.subTest(host=host):
                self.assertEqual(host.split(".", 1)[1], domain)
                self.assertIn(host, dns)
                self.assertTrue(len(listen) == 1 and listen[0].endswith(":443"))
                ip = listen[0].removesuffix(":443")
                self.assertIn(ip, ("", wg), "unexpected explicit bind")
                self.assertEqual(dns[host], {ip or lan})

    def test_proxy_targets_match_service_configuration(self):
        routes = dict(sites(self.caddy))
        router, media = self.router, self.media
        services = compose(COMPOSE, RAKAZO_WEB_BIND=self.lab["lab"])["services"]
        web_port, = services["web"]["ports"]
        self.assertEqual(web_port["host_ip"], self.lab["lab"])
        self.assertEqual(web_port["protocol"], "tcp")
        pihole_port, = str(router["piholePorts"]).split(",")
        targets = {
            "pihole": f"127.0.0.1:{int(pihole_port)}",
            "pairdrop": f'{media["lan"]}:{media["pairdrop"]}',
            "esbirros": f'{self.lab["lab"]}:{web_port["published"]}',
            **{name: f'{media["lan"]}:{port}' for name, port in media["arrPorts"].items()},
        }
        for service, target in targets.items():
            with self.subTest(service=service):
                self.assertEqual(list(proxies(routes[f"{service}.gablab.wtf"][1])), [target])

    def test_router_and_rakazo_boot_order_match_topology(self):
        self.assertEqual(self.lab["gw"], self.router["lab"])
        self.assertEqual(self.router["forwarding"], 1)
        self.assertTrue(self.router["nft"])
        self.assertFalse(self.router["firewall"] or self.router["nat"])
        self.assertEqual(self.router["ruleset"], NFTFILE.read_text())
        self.assertEqual(Path(self.router["caddy"]).read_bytes(), CAFILE.read_bytes())
        self.assertIn("firewall.service", self.lab["dockerRequires"])
        self.assertIn("firewall.service", self.lab["dockerAfter"])
        self.assertEqual(Path(self.lab["compose"]).read_bytes(), COMPOSE.read_bytes())
        # Inspect actual service argv without running Compose or reading its env file.
        for phase, verb in (("ExecStart", "up -d"), ("ExecStop", "stop")):
            self.assertTrue(self.lab[phase].endswith(f" -f /var/lib/rakazo/docker-compose.images.yml {verb}"))
            self.assertIn("--env-file /var/lib/rakazo/.env", self.lab[phase])
        self.assertIn("rakazo.service", self.lab["supervisorRequires"])
        self.assertTrue(self.lab["timer"]["Persistent"])

    def test_nfs_boot_and_indexer_sandbox(self):
        data = self.media["homeMedia"]
        self.assertEqual(data["fsType"], "nfs")
        self.assertTrue({"x-systemd.automount", "noauto", "_netdev", "nofail"} <= set(data["options"]))
        self.assertEqual(self.media["mediaGid"], 10)
        for groups in self.media["users"].values():
            self.assertIn("nas-media", groups)
        indexer = self.media["indexer"]
        for key in ("DynamicUser", "NoNewPrivileges", "PrivateTmp", "ProtectHome"):
            self.assertTrue(indexer[key], key)
        self.assertIn("--host 127.0.0.1", indexer["ExecStart"])
        self.assertEqual(indexer["CapabilityBoundingSet"], "")
