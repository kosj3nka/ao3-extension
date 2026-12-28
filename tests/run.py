#!/usr/bin/env python3
"""Runs tests/history.html in headless Chrome and reports the results.

Usage: python3 tests/run.py
Needs only Python 3 and Chrome. Set CHROME to use another Chromium-based browser.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EXPECTED = 25  # so a test that silently stops running counts as a failure
PARTS = 5      # groups in history.html, each in its own Chrome at the same time
TIMEOUT_S = 60

results = []
finished = threading.Semaphore(0)


class Server(ThreadingHTTPServer):
    request_queue_size = 128  # the browsers all connect at once; the default 5 drops some


class Handler(SimpleHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers.get('Content-Length', 0)))
        results.extend(json.loads(body))
        self.send_response(204)
        self.end_headers()
        finished.release()

    def log_message(self, *args):
        pass


def find_chrome():
    candidates = [
        os.environ.get('CHROME'), 'google-chrome', 'chromium', 'chromium-browser',
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ]
    for name in filter(None, candidates):
        path = shutil.which(name)
        if path:
            return path
    sys.exit('Chrome not found. Install it, or set CHROME to its path.')


def main():
    page = ROOT / 'tests' / 'history.html'
    if not page.is_file():
        sys.exit(f'{page} is missing.')
    chrome = find_chrome()
    server = Server(('127.0.0.1', 0), partial(Handler, directory=str(ROOT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()

    profiles = tempfile.mkdtemp()
    browsers = []
    try:
        for n in range(PARTS):
            browsers.append(subprocess.Popen([
                chrome, '--headless=new', f'--user-data-dir={profiles}/{n}',
                '--no-first-run', '--no-default-browser-check', '--disable-gpu',
                f'http://127.0.0.1:{server.server_port}/tests/history.html?part={n}',
            ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
        deadline = time.monotonic() + TIMEOUT_S
        done = all(finished.acquire(timeout=max(0, deadline - time.monotonic()))
                   for _ in range(PARTS))
    finally:
        for browser in browsers:
            browser.terminate()
        for browser in browsers:
            browser.wait()
        server.shutdown()
        shutil.rmtree(profiles, ignore_errors=True)

    print('\n'.join(results))
    if not done:
        sys.exit(f'Not all tests finished within {TIMEOUT_S} seconds.')
    passed = sum(r.startswith('PASS ') for r in results)
    print(f'\n{passed} of {EXPECTED} passed')
    if passed != EXPECTED or len(results) != EXPECTED:
        sys.exit(1)


if __name__ == '__main__':
    main()
