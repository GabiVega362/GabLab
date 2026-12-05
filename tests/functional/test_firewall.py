from contextlib import contextmanager, ExitStack
import select
import subprocess
import sys
import unittest

from tests.support import NFTFILE, command, require_isolated_network

# These helpers run only in the disconnected peer namespaces.
LISTEN = """
import selectors, socket, sys
selector = selectors.DefaultSelector()
for spec in sys.argv[1:]:
    host, port, proto = spec.split("/")
    sock = socket.socket(type=socket.SOCK_DGRAM if proto == "udp" else socket.SOCK_STREAM)
    sock.bind((host, int(port)))
    if proto == "tcp":
        sock.listen()
    selector.register(sock, selectors.EVENT_READ, proto)
print("ready", flush=True)
while True:
    for key, _ in selector.select():
        sock = key.fileobj
        if key.data == "udp":
            data, peer = sock.recvfrom(1024)
            sock.sendto(data + b":" + peer[0].encode(), peer)
        else:
            conn, peer = sock.accept()
            with conn:
                conn.sendall(peer[0].encode())
"""
CONNECT = """
import socket, sys
host, port, proto, source = sys.argv[1:]
with socket.socket(type=socket.SOCK_DGRAM if proto == "udp" else socket.SOCK_STREAM) as sock:
    sock.settimeout(.35)
    sock.bind((source, 0))
    try:
        sock.connect((host, int(port)))
        if proto == "udp":
            sock.send(b"dns")
        print(sock.recv(1024).decode())
    except TimeoutError:
        print("DROP")
"""


@contextmanager
def process(*argv):
    with subprocess.Popen(argv, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as child:
        try:
            if not select.select([child.stdout], [], [], 5)[0] or child.stdout.readline().strip() != "ready":
                raise RuntimeError(f"Fixture did not start: {argv[0]}")
            yield child
        finally:
            child.kill()
            child.wait()


def peer(stack, iface, router, address):
    child = stack.enter_context(process(
        "unshare", "-n", sys.executable, "-c", "print('ready', flush=True); input()"
    ))
    prefix = ("nsenter", "-t", str(child.pid), "-n")
    command("ip", "link", "add", iface, "type", "veth", "peer", "name", "eth0", "netns", str(child.pid))
    command("ip", "addr", "add", router + "/24", "dev", iface)
    command("ip", "link", "set", iface, "up")
    command(*prefix, "ip", "addr", "add", address + "/24", "dev", "eth0")
    command(*prefix, "ip", "link", "set", "eth0", "up")
    command(*prefix, "ip", "route", "add", "default", "via", router)
    return prefix


class RouterFirewall(unittest.TestCase):
    def test_forwarding_nat_and_isolation(self):
        require_isolated_network()
        cases = (
            ("lab", "10.10.20.10", "1.1.1.1", 53, "udp", "dns:192.168.1.1"),
            ("lab", "10.10.20.10", "9.9.9.9", 53, "tcp", "192.168.1.1"),
            ("lab", "10.10.20.10", "203.0.113.1", 53, "udp", "DROP"),
            ("lab", "10.10.20.10", "203.0.113.1", 80, "tcp", "192.168.1.1"),
            ("lab", "10.10.20.10", "203.0.113.1", 443, "tcp", "192.168.1.1"),
            ("lab", "10.10.20.10", "203.0.113.1", 8443, "tcp", "DROP"),
            ("lab", "10.10.20.11", "203.0.113.1", 443, "tcp", "DROP"),
            ("lab", "10.10.20.10", "192.168.1.2", 443, "tcp", "DROP"),
            ("vpn", "10.10.10.2", "203.0.113.1", 443, "tcp", "192.168.1.1"),
            ("vpn", "10.10.10.2", "192.168.1.2", 443, "tcp", "DROP"),
        )
        with ExitStack() as stack:
            wan = peer(stack, "ens18", "192.168.1.1", "192.168.1.2")
            origins = {
                "lab": peer(stack, "ens20", "10.10.20.1", "10.10.20.10"),
                "vpn": peer(stack, "wireguard", "10.10.10.254", "10.10.10.2"),
            }
            command(*origins["lab"], "ip", "addr", "add", "10.10.20.11/32", "dev", "eth0")
            for address in ("1.1.1.1", "9.9.9.9", "203.0.113.1"):
                command(*wan, "ip", "addr", "add", address + "/32", "dev", "eth0")
                command("ip", "route", "add", address + "/32", "via", "192.168.1.2", "dev", "ens18")
            listeners = sorted({f"{host}/{port}/{proto}" for _, _, host, port, proto, _ in cases})
            stack.enter_context(process(*wan, sys.executable, "-c", LISTEN, *listeners))
            command("sysctl", "-qw", "net.ipv4.ip_forward=1")

            def connect(origin, source, host, port, proto):
                return command(*origins[origin], sys.executable, "-c", CONNECT,
                               host, str(port), proto, source).strip()

            # Control: a timeout only proves a firewall drop if the same path
            # reaches a listening endpoint before the rules are loaded.
            for origin, source, host, port, proto, expected in cases:
                if expected == "DROP":
                    with self.subTest(control=True, origin=origin, source=source, host=host, port=port):
                        self.assertEqual(connect(origin, source, host, port, proto),
                                         ("dns:" if proto == "udp" else "") + source)
            command("nft", "-f", NFTFILE)
            for origin, source, host, port, proto, expected in cases:
                with self.subTest(origin=origin, source=source, host=host, port=port, proto=proto):
                    self.assertEqual(connect(origin, source, host, port, proto), expected)
