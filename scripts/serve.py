#!/usr/bin/env python3
"""Serve the BLOODTIDE web build locally and open it in the default browser.

Usage: python3 scripts/serve.py [port]
"""
import functools
import http.server
import pathlib
import socketserver
import sys
import webbrowser

ROOT = pathlib.Path(__file__).resolve().parent.parent
WEB = ROOT / "web"


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".wasm": "application/wasm",
        ".js": "text/javascript; charset=utf-8",
    }

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def main():
    start_port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
    handler = functools.partial(Handler, directory=str(WEB))
    httpd = None
    port = start_port
    for port in range(start_port, start_port + 20):
        try:
            httpd = socketserver.TCPServer(("127.0.0.1", port), handler)
            break
        except OSError:
            continue
    if httpd is None:
        raise SystemExit(f"No free port in range {start_port}-{start_port + 19}.")

    url = f"http://127.0.0.1:{port}/"
    print(f"BLOODTIDE is running at {url} (press Ctrl+C to stop)")
    try:
        webbrowser.open(url)
    except Exception:
        pass
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
