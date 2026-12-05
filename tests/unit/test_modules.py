import json
from pathlib import Path
import subprocess
import unittest

from tests.support import command


class SharedModules(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.modules = json.loads(command("nix", "eval", "--json", "--file", "tests/unit/modules.nix"))

    def test_ssh_is_key_only_and_separate_from_endlessh(self):
        net = self.modules["network"]
        ssh = net["services"]["openssh"]
        self.assertTrue(ssh["enable"])
        self.assertIs(ssh["settings"]["PasswordAuthentication"], False)
        self.assertIs(ssh["settings"]["KbdInteractiveAuthentication"], False)
        self.assertEqual(ssh["settings"]["PermitRootLogin"], "no")
        self.assertEqual(ssh["ports"], net["networking"]["firewall"]["allowedTCPPorts"])
        self.assertNotIn(net["services"]["endlessh"]["port"], ssh["ports"])

    def test_disk_resize_agrees_with_root_partition(self):
        boot, disk = self.modules["boot"], self.modules["disk"]
        self.assertEqual(disk["type"], "disk")
        self.assertEqual(disk["content"]["type"], "gpt")
        parts = disk["content"]["partitions"]
        self.assertEqual(parts["boot"]["type"], "EF02")
        self.assertEqual(parts["root"]["content"]["format"], "ext4")
        self.assertEqual(parts["root"]["content"]["mountpoint"], "/")
        self.assertIs(boot["boot"]["growPartition"], True)
        self.assertIs(boot["fileSystems"]["/"]["autoResize"], True)

    def test_agenix_manifest_matches_versioned_ciphertexts(self):
        manifest = json.loads(command("nix", "eval", "--json", "--file", "secrets.nix"))
        encrypted = subprocess.check_output(["git", "ls-files", "-z", "--", "*.age"]).split(b"\0")[:-1]
        self.assertEqual(set(manifest), {p.decode() for p in encrypted})
        self.assertTrue(manifest)
        for name, metadata in manifest.items():
            with self.subTest(file=name):
                self.assertTrue(metadata["publicKeys"])
                self.assertEqual(len(set(metadata["publicKeys"])), len(metadata["publicKeys"]))
                with Path(name).open("rb") as stream:
                    self.assertIn(stream.readline().strip(),
                                  {b"age-encryption.org/v1", b"-----BEGIN AGE ENCRYPTED FILE-----"})
