import http.client
import json
import socket
import unittest
from unittest.mock import patch
from xml.etree import ElementTree

from tests.support import indexer


# Deliver real HTTP bytes to the handler over an unnamed Unix socket pair:
# no TCP listener and no contact with a live indexer or upstream.
def get(handler, path):
    client, server = socket.socketpair()
    with client, server:
        client.settimeout(2)
        server.settimeout(2)
        client.sendall(f"GET {path} HTTP/1.1\r\nHost: indexer.example\r\nConnection: close\r\n\r\n".encode())
        handler(server, ("fixture", 0), None)
        server.shutdown(socket.SHUT_WR)
        with http.client.HTTPResponse(client) as response:
            response.begin()
            return response.status, response.headers, response.read()


class IndexerHTTP(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.module = indexer()

        class Handler(cls.module.DonTorrentServer):
            api_key = "synthetic"
            configured_base_url = "https://don-mirror.example"

        cls.handler = Handler

    def test_routes_validate_site_key_and_arguments_before_upstream(self):
        for path, code in (
            ("/health", 200), ("/dontorrent/health", 200),
            ("/missing", 404), ("/dontorrent", 404),
            ("/api", 400), ("/api?site=other", 400),
            ("/dontorrent/api?t=caps", 403),
            ("/download", 400), ("/dontorrent/download", 403),
            ("/dontorrent/download?apikey=synthetic&id=bogus&tabla=peliculas", 400),
            ("/dontorrent/download?apikey=synthetic&id=5&tabla=bogus", 400),
        ):
            with self.subTest(path=path), patch.object(self.module, "http_request") as upstream:
                status, _, body = get(self.handler, path)
                self.assertEqual(status, code)
                if code == 200:
                    self.assertEqual(body, b"ok\n")
                upstream.assert_not_called()

    def test_caps_for_both_supported_routing_forms(self):
        for path in ("/api?site=DonTorrent", "/dontorrent/api"):
            with self.subTest(path=path), patch.object(self.module, "http_request") as upstream:
                status, headers, body = get(self.handler, path + ("&" if "?" in path else "?") +
                                            "t=caps&apikey=synthetic")
                self.assertEqual(status, 200)
                self.assertEqual(headers.get_content_type(), "application/xml")
                caps = ElementTree.fromstring(body)
                self.assertEqual(caps.tag, "caps")
                self.assertEqual(caps.find("./searching/movie-search").get("supportedParams"), "q")
                self.assertIn("2040", {c.get("id") for c in caps.findall("./categories/category")})
                upstream.assert_not_called()

    def test_search_enriches_result_and_returns_local_download_link(self):
        search = (b'<p><span><a href="/pelicula/7/title">A Tale</a>'
                  b'<span class="badge">Pelicula</span></p>')
        detail = (b"<b>Formato:</b> 1080p<br><b>A&ntilde;o:</b><a>2024</a>"
                  b"<b>Fecha:</b> 2024-01-02<br><b>Tama&ntilde;o:</b> 1,5 GB<br>"
                  b"<b>Total Descargas:</b> 1.234")
        with patch.object(self.module, "http_request", side_effect=[(search, {}, 200), (detail, {}, 200)]) as upstream:
            status, _, body = get(self.handler, "/dontorrent/api?apikey=synthetic&q=A+Tale+2024")
        self.assertEqual(status, 200)
        first, second = upstream.call_args_list
        self.assertEqual(first.args, ("https://don-mirror.example/buscar",))
        self.assertEqual(first.kwargs, {"method": "POST", "data": {"valor": "A Tale", "Buscar": "Buscar"}})
        self.assertEqual(second.args, ("https://don-mirror.example/pelicula/7/title",))
        item = ElementTree.fromstring(body).find("./channel/item")
        self.assertEqual(item.findtext("title"), "A Tale 2024 SPANISH 1080p")
        self.assertEqual(item.findtext("size"), str(1610612736))
        self.assertEqual(item.findtext("category"), "2040")
        self.assertEqual(item.findtext("pubDate"), "Tue, 02 Jan 2024 00:00:00 +0000")
        self.assertEqual(item.findtext("link"), "http://indexer.example/dontorrent/download?id=7&tabla=peliculas")
        grabs = item.find("{http://torznab.com/schemas/2015/feed}attr[@name='grabs']")
        self.assertEqual(grabs.get("value"), "1234")

    def test_auto_discovery_refreshes_once_on_upstream_failure(self):
        class AutoHandler(self.handler):
            configured_base_url = "auto"
            proxy_source_url = "https://discovery.example"
            base_url = None

        replies = [
            (b'<a href="https://don-first.example">first</a>', {}, 200),
            TimeoutError("fixture timeout"),
            (b'<a href="https://don-second.example">second</a>', {}, 200),
            (b"<html></html>", {}, 200),
        ]
        with patch.object(self.module, "http_request", side_effect=replies) as upstream, self.assertLogs(level="WARNING"):
            status, _, body = get(AutoHandler, "/dontorrent/api?apikey=synthetic")
        self.assertEqual(status, 200)
        root = ElementTree.fromstring(body)
        self.assertEqual(root.findtext("./channel/link"), "https://don-second.example")
        self.assertFalse(root.findall("./channel/item"))
        self.assertEqual([call.args[0] for call in upstream.call_args_list], [
            "https://discovery.example", "https://don-first.example/",
            "https://discovery.example", "https://don-second.example/",
        ])

    def test_fixed_proxy_failure_returns_error_without_retry(self):
        with patch.object(self.module, "http_request", side_effect=TimeoutError("fixture timeout")) as upstream, \
                self.assertLogs(level="ERROR"):
            status, headers, body = get(self.handler, "/dontorrent/api?apikey=synthetic")
        self.assertEqual(status, 500)
        self.assertEqual(headers.get_content_type(), "application/json")
        self.assertEqual(json.loads(body), {"error": "fixture timeout"})
        upstream.assert_called_once_with("https://don-mirror.example/")

    def test_download_redirects_without_fetching_file(self):
        replies = ({"success": True, "challenge": "fixture"}, {"success": True, "download_url": "/file"})
        with patch.object(self.module, "http_request", side_effect=[
            (json.dumps(reply).encode(), {}, 200) for reply in replies
        ]) as upstream, patch.object(self.module, "compute_pow", return_value=0):
            status, headers, body = get(self.handler, "/dontorrent/download?apikey=synthetic&id=7&tabla=peliculas")
        self.assertEqual((status, headers["Location"], body), (302, "https://don-mirror.example/file", b""))
        self.assertEqual(upstream.call_count, 2)
