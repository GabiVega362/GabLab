from contextlib import ExitStack, contextmanager
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import socket
import ssl
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread
import time

from tests.support import adapt_caddy, command, CAFILE, require_isolated_network


class Upstream(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.end_headers()
        self.wfile.write(f"{self.server.server_address[0]}:{self.server.server_port} {self.path}".encode())

    def log_message(self, *_):
        pass


@contextmanager
def caddy(path=CAFILE, *, upstreams=(("10.10.20.10", 5173),)):
    require_isolated_network()
    command("ip", "link", "set", "lo", "up")
    for address in ("10.10.10.2", "10.10.10.5", "10.10.10.254", *(ip for ip, _ in upstreams)):
        command("ip", "address", "replace", address + "/32", "dev", "lo")

    with TemporaryDirectory() as temp, ExitStack() as stack:
        root = Path(temp)
        cert, key = root / "cert.pem", root / "key.pem"
        command("openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
                "-subj", "/CN=*.gablab.wtf", "-addext", "subjectAltName=DNS:*.gablab.wtf",
                "-out", cert, "-keyout", key, stderr=subprocess.DEVNULL)
        config = adapt_caddy(path)
        # Keep listeners, routing, authorization and headers intact; replace only
        # certificate material and disable unrelated admin/automatic redirects.
        config["admin"] = {"disabled": True}
        for item in config["apps"]["tls"]["certificates"]["load_files"]:
            item.update(certificate=str(cert), key=str(key))
        for server in config["apps"]["http"]["servers"].values():
            server["automatic_https"] = {"disable": True}
        fixture_config = root / "caddy.json"
        fixture_config.write_text(json.dumps(config))
        for address in upstreams:
            server = stack.enter_context(ThreadingHTTPServer(address, Upstream))
            worker = Thread(target=server.serve_forever, kwargs={"poll_interval": .05}, daemon=True)
            worker.start()
            stack.callback(server.shutdown)
        with (root / "log").open("w+") as log, subprocess.Popen(
            ["caddy", "run", "--config", fixture_config],
            stdout=log, stderr=log,
            env={"PATH": os.environ["PATH"], "HOME": temp, "XDG_DATA_HOME": temp, "XDG_CONFIG_HOME": temp},
        ) as process:
            try:
                for _ in range(100):
                    if process.poll() is not None:
                        break
                    try:
                        with socket.create_connection(("10.10.10.254", 443), timeout=.05):
                            break
                    except OSError:
                        time.sleep(.025)
                else:
                    raise RuntimeError("Caddy did not start listening")
                if process.poll() is not None:
                    log.seek(0)
                    raise RuntimeError(log.read())
                yield ssl.create_default_context(cafile=str(cert))
            finally:
                process.terminate()
                try:
                    process.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()


def request(context, host="esbirros", source="127.0.0.1", address="10.10.10.254"):
    hostname = f"{host}.gablab.wtf"
    with socket.create_connection((address, 443), timeout=2, source_address=(source, 0)) as tcp:
        with context.wrap_socket(tcp, server_hostname=hostname) as tls:
            tls.sendall(f"GET /__fixture HTTP/1.1\r\nHost: {hostname}\r\nConnection: close\r\n\r\n".encode())
            with http.client.HTTPResponse(tls) as response:
                response.begin()
                return response.status, {k.lower(): v for k, v in response.getheaders()}, response.read()


def check_peer_denied(tls):
    status, _, body = request(tls)
    if status != 403:
        raise AssertionError(f"unlisted peer got HTTP {status}")
    if b"/__fixture" in body:
        raise AssertionError("upstream content reached the unlisted peer")
