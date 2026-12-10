"""Optional local backend for Character Engine.

It is deliberately inactive for now: start.bat uses a static local server.
If the Engine later needs live YAML data again, run this file instead.
"""

from __future__ import annotations

import json
import sys
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse


ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "00_tools"))
from build import build  # noqa: E402

HOST = "127.0.0.1"
PORT = 8000


class CharacterEngineHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self) -> None:  # noqa: N802 - required by BaseHTTPRequestHandler
        if urlparse(self.path).path == "/api/characters":
            body = json.dumps(build(), ensure_ascii=False).encode("utf-8")
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()


if __name__ == "__main__":
    print(f"Character Engine backend: http://{HOST}:{PORT}/home-site.html")
    ThreadingHTTPServer((HOST, PORT), CharacterEngineHandler).serve_forever()
