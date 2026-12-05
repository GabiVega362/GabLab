import unittest

from tests.support import COMPOSE, MIGRATION, compose


class ComposeComponent(unittest.TestCase):
    def test_service_lifecycle_network_and_persistence(self):
        for path in (COMPOSE, MIGRATION):
            with self.subTest(path=path):
                data = compose(path)
                services = data["services"]
                self.assertEqual(data["name"], "rakazo")
                for name in ("appdata", "pgdata", "webassets"):
                    self.assertEqual(data["volumes"][name]["name"], f"rakazo_{name}")
                self.assertRegex(services["postgres"]["image"], r"^postgres:16@sha256:[0-9a-f]{64}$")
                for name in ("data-init", "computer"):
                    self.assertEqual(services[name]["network_mode"], "none")
                self.assertEqual({name for name, s in services.items() if s.get("ports")}, {"api", "web"})
                for name in ("api", "web"):
                    self.assertEqual([p["host_ip"] for p in services[name]["ports"]], ["127.0.0.1"])
                for name in ("postgres", "api", "worker", "supervisor"):
                    self.assertTrue(services[name]["healthcheck"]["test"])
                for service, dependency, condition in (
                    ("api", "migrate", "service_completed_successfully"),
                    ("api", "data-init", "service_completed_successfully"),
                    ("migrate", "postgres", "service_healthy"),
                    ("worker", "api", "service_healthy"),
                    ("web", "api", "service_healthy"),
                ):
                    dep = services[service]["depends_on"][dependency]
                    self.assertEqual((dep["condition"], dep["required"]), (condition, True))
