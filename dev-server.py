#!/usr/bin/env python3
"""Serves this folder at http://localhost:8765 for testing on this computer.

Unlike plain `python3 -m http.server`, it tells the browser never to keep an old
copy of a file, so every reload runs the latest code. (The plain server lets
the browser keep files for a while, so it can quietly run an old version.)

Run:  python3 dev-server.py        (or give another port: python3 dev-server.py 8000)
      python3 dev-server.py 8765 wifi   (phones on the same Wi-Fi can open it too)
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

    # Never hands out hidden files, such as .git or .env.
    def send_head(self):
        path = os.path.relpath(self.translate_path(self.path), self.directory)
        if any(part.startswith(".") and part != "." for part in path.split(os.sep)):
            self.send_error(404)
            return None
        return super().send_head()


port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
folder = os.path.dirname(os.path.abspath(__file__))
handler = functools.partial(NoCacheHandler, directory=folder)
print(f"Serving {folder} at http://localhost:{port} (Ctrl+C to stop)")
# Only this computer can reach it, unless "wifi" is asked for.
wifi = "wifi" in sys.argv[2:]
if wifi:
    print("Anyone on the same Wi-Fi can open it too, at this computer's Wi-Fi address.")
http.server.ThreadingHTTPServer(("0.0.0.0" if wifi else "127.0.0.1", port), handler).serve_forever()
