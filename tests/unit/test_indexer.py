import hashlib
import unittest
from xml.etree import ElementTree

from tests.support import indexer


class IndexerUnit(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.module = indexer()

    def test_movie_and_series_results_preserve_torznab_metadata(self):
        base = "https://don-mirror.example"
        fixture = (
            b'<p><span><a href="/pelicula/42/example">A &amp; B</a> <span>(1080p)</span>'
            b'<span class="badge">Pelicula</span></p>'
            b'<a href="/serie/10/51/chapter-one"><img src="[720p]-[DonTorrent]" data-popover-type="Serie"></a>'
        )
        results = self.module.parse_results(base, fixture + fixture)
        self.assertEqual(len(results), 2)
        root = ElementTree.fromstring(self.module.build_feed_xml(base, "http://127.0.0.1:9696/", results))
        self.assertEqual(root.tag, "rss")
        items = root.findall("./channel/item")
        self.assertEqual(len(items), 2)
        for item, title, path, query, category, size in (
            (items[0], "A & B [1080p]", "/pelicula/42/example", "id=42&tabla=peliculas", "2040", 4),
            (items[1], "chapter one [720p]", "/serie/10/51/chapter-one", "id=51&tabla=series", "5040", 1),
        ):
            with self.subTest(path=path):
                self.assertEqual(item.findtext("title"), title)
                self.assertEqual(item.findtext("guid"), base + path)
                self.assertEqual(item.findtext("category"), category)
                url = "http://127.0.0.1:9696/download?" + query
                self.assertEqual(item.findtext("link"), url)
                self.assertEqual(item.find("enclosure").attrib, {
                    "url": url, "length": str(size * 1024**3), "type": "application/x-bittorrent",
                })
        self.assertEqual(self.module.parse_results(base, b"<html>\xff</html>"), [])

    def test_size_units_and_invalid_input(self):
        for value, expected in ((None, 0), ("unknown", 0), ("1 KB", 1024),
                                ("1,5 MB", 1572864), ("0.5 GB", 536870912), ("2 TB", 2**41)):
            with self.subTest(value=value):
                self.assertEqual(self.module.parse_size_to_bytes(value), expected)

    def test_pow_returns_first_valid_nonce(self):
        challenge = "fixture"
        nonce = self.module.compute_pow(challenge, difficulty=2)
        self.assertLess(nonce, 4096)

        def valid(n):
            return hashlib.sha256(f"{challenge}{n}".encode()).digest()[0] == 0

        self.assertTrue(valid(nonce))
        self.assertFalse(any(valid(n) for n in range(nonce)))
