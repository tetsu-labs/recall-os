"""Serve Recall OS and APKG conversion only on a private loopback origin."""
import argparse
import json
import secrets
import tempfile
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.parse import urlsplit
from tools.apkg import import_package, export_package, MAX_BYTES

ROOT = Path(__file__).resolve().parent
TOKEN = secrets.token_urlsafe(32)

class Handler(BaseHTTPRequestHandler):
    def allowed_host(self):
        return self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}"

    def send_data(self, status, body, kind, extra=None):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        for key, value in (extra or {}).items():
            self.send_header(key, value)
        self.end_headers()
        self.wfile.write(body)

    def json_reply(self, status, data):
        self.send_data(status, json.dumps(data, ensure_ascii=False).encode(), "application/json; charset=utf-8")

    def do_GET(self):
        if not self.allowed_host():
            return self.json_reply(403, {"error": "Invalid host"})
        if self.path == "/":
            page = (ROOT / "index.html").read_text(encoding="utf-8")
            page = page.replace("</script></html>", "</script><script>window.recallBridgeToken=" + json.dumps(TOKEN) + ";</script></html>")
            return self.send_data(200, page.encode(), "text/html; charset=utf-8")
        assets = {"/storage.js": "text/javascript", "/scheduler.js": "text/javascript",
                  "/archive.js": "text/javascript", "/sync.js": "text/javascript", "/sql-wasm.js": "text/javascript",
                  "/sql-wasm.wasm": "application/wasm", "/manifest.webmanifest": "application/manifest+json",
                  "/icon.svg": "image/svg+xml", "/sw.js": "text/javascript"}
        if self.path in assets:
            path = ROOT / self.path[1:]
            if path.is_file():
                return self.send_data(200, path.read_bytes(), assets[self.path])
        self.json_reply(404, {"error": "Not found"})

    def do_POST(self):
        self.close_connection = True
        if not self.allowed_host() or self.headers.get("Origin") != f"http://127.0.0.1:{self.server.server_port}" or not secrets.compare_digest(self.headers.get("X-Recall-Token", ""), TOKEN):
            return self.json_reply(403, {"error": "Invalid origin or token"})
        if self.path not in ("/api/apkg/import", "/api/apkg/export"):
            return self.json_reply(404, {"error": "Not found"})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= MAX_BYTES or self.headers.get("Transfer-Encoding"):
                return self.json_reply(413, {"error": "Invalid body size"})
            expected = "application/octet-stream" if self.path.endswith("/import") else "application/json"
            if self.headers.get("Content-Type") != expected:
                return self.json_reply(415, {"error": "Invalid content type"})
            body = self.rfile.read(size)
            if len(body) != size:
                raise ValueError("Incomplete request")
            with tempfile.TemporaryDirectory() as tmp:
                p = Path(tmp)
                if self.path.endswith("/import"):
                    source, output = p / "input.apkg", p / "output.json"
                    source.write_bytes(body)
                    count, skipped = import_package(source, output)
                    data = json.loads(output.read_text(encoding="utf-8"))
                    data.update(imported=count, skipped=skipped)
                    return self.json_reply(200, data)
                source, output = p / "input.json", p / "output.apkg"
                source.write_bytes(body)
                export_package(source, output)
                return self.send_data(200, output.read_bytes(), "application/octet-stream", {"Content-Disposition": 'attachment; filename="recall.apkg"'})
        except Exception:
            return self.json_reply(400, {"error": "Conversion failed. Check format, limits and supported card types."})

    def setup(self):
        super().setup()
        self.connection.settimeout(30)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    with HTTPServer(("127.0.0.1", args.port), Handler) as server:
        print(f"Open http://127.0.0.1:{server.server_port}/", flush=True)
        server.serve_forever()

if __name__ == "__main__":
    main()
