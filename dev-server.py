#!/usr/bin/env python3
"""Serves this folder at http://localhost:8765 for testing on this computer.

Unlike plain `python3 -m http.server`, it tells the browser never to keep an old
copy of a file, so every reload runs the latest code. (The plain server lets
the browser keep files for a while, so it can quietly run an old version.)

Run:  python3 dev-server.py        (or give another port: python3 dev-server.py 8000)
Stop: Ctrl+C
"""
import functools
import http.server
import os
import sys


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
folder = os.path.dirname(os.path.abspath(__file__))
handler = functools.partial(NoCacheHandler, directory=folder)
print(f"Serving {folder} at http://localhost:{port} (Ctrl+C to stop)")
# Only this computer can reach it.
http.server.ThreadingHTTPServer(("127.0.0.1", port), handler).serve_forever()
