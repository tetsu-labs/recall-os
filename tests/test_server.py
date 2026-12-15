import json
import threading
import unittest
import urllib.request
import urllib.error
from http.server import HTTPServer
from server import Handler, TOKEN

class BridgeTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = HTTPServer(("127.0.0.1", 0), Handler)
        cls.origin = f"http://127.0.0.1:{cls.server.server_port}"
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()

    def post(self, path, body, kind, token=TOKEN, origin=None):
        req = urllib.request.Request(self.origin + path, data=body, headers={
            "Content-Type": kind, "X-Recall-Token": token,
            "Origin": self.origin if origin is None else origin})
        with urllib.request.urlopen(req, timeout=10) as res:
            return res.read()

    def test_page(self):
        with urllib.request.urlopen(self.origin) as res:
            self.assertIn(TOKEN.encode(), res.read())
            self.assertEqual(res.headers["Cache-Control"], "no-store")

    def test_reject_cross_origin_and_bad_token(self):
        for token, origin in [("bad", self.origin), (TOKEN, "https://example.com")]:
            with self.assertRaises(urllib.error.HTTPError) as err:
                self.post("/api/apkg/export", b"[]", "application/json", token, origin)
            self.assertEqual(err.exception.code, 403)

    def test_roundtrip(self):
        card = dict(front="質問", back="回答", deck="CCNA", tags="network")
        package = self.post("/api/apkg/export", json.dumps([card]).encode(), "application/json")
        data = json.loads(self.post("/api/apkg/import", package, "application/octet-stream"))
        self.assertEqual(data["imported"], 1)
        self.assertEqual(data["skipped"], 0)
        for key in card:
            self.assertEqual(data["cards"][0][key], card[key])

    def test_invalid_package(self):
        with self.assertRaises(urllib.error.HTTPError) as err:
            self.post("/api/apkg/import", b"invalid", "application/octet-stream")
        self.assertEqual(err.exception.code, 400)
