from functools import cache
import importlib
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

CAFILE = Path("corns/hosts/router/.caddy/CaddyFile")
NFTFILE = Path("corns/hosts/router/.nftables/tables.nft")
COMPOSE = Path("corns/hosts/esbirros/esbirros/docker-compose.images.yml")
MIGRATION = Path("tools/rakazo-migration-v0.12.0/compose.yaml")
FLAKE = "(builtins.getFlake (toString ./.))"
INDEXER = FLAKE + ".nixosConfigurations.spidernet.config.systemd.services.arr-indexers.environment.PYTHONPATH"


def command(*args, **kwargs):
    return subprocess.run(args, check=True, stdout=subprocess.PIPE, text=True, timeout=120, **kwargs).stdout


@cache
def indexer():
    source = command("nix", "build", "--no-link", "--no-write-lock-file",
                     "--print-out-paths", "--impure", "--expr", INDEXER).strip()
    sys.path.insert(0, source)
    try:
        return importlib.import_module("arr_indexers.dontorrent")
    finally:
        sys.path.pop(0)


def require_isolated_network():
    parent = os.environ.get("GABLAB_TEST_PARENT_NETNS")
    if not parent or os.readlink("/proc/self/ns/net") == parent:
        raise RuntimeError("Run via bash tests/run.sh inside the disposable network namespace")
    # /sys may still show the initial namespace without remounting it.
    if [link["ifname"] for link in json.loads(command("ip", "-j", "link", "show"))] != ["lo"]:
        raise RuntimeError("Expected a fresh network namespace with only loopback")


def adapt_caddy(path=CAFILE):
    return json.loads(command("caddy", "adapt", "--adapter", "caddyfile", "--config", path))


def compose(path, **overrides):
    # No inherited environment, implicit .env, Docker daemon or live credentials.
    with TemporaryDirectory() as home:
        env = dict(PATH=os.environ["PATH"], HOME=home,
                   POSTGRES_PASSWORD="fixture-admin", POSTGRES_APP_PASSWORD="fixture-app",
                   SANDBOX_SUPERVISOR_TOKEN="fixture-supervisor", SCREEN_PROXY_SECRET="fixture-screen")
        return json.loads(command("docker-compose", "--env-file", "/dev/null", "-f", path,
                                  "config", "--format", "json", env=env | overrides))
