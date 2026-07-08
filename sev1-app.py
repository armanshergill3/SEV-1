#!/usr/bin/env python3
"""SEV-1 desktop launcher.

Starts the local static server on a free port, opens SEV-1 in a chromeless
Brave "app" window (its own isolated profile, so it never touches your normal
browser), and shuts the server down when the window closes.

Usage:
    python3 sev1-app.py          # launch the app
    python3 sev1-app.py --check  # verify plumbing without opening a window
"""
import os
import shutil
import signal
import socket
import subprocess
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
SERVE = os.path.join(HERE, "serve.py")
PROFILE = os.path.join(HERE, ".app-profile")

BRAVE_CANDIDATES = ["brave-browser", "brave", "brave-browser-stable",
                    "chromium", "chromium-browser", "google-chrome", "google-chrome-stable"]


def find_browser():
    for name in BRAVE_CANDIDATES:
        path = shutil.which(name)
        if path:
            return path
    return None


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


def wait_until_up(url, timeout=8.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            urllib.request.urlopen(url, timeout=0.4)
            return True
        except Exception:
            time.sleep(0.12)
    return False


def main():
    check = "--check" in sys.argv
    browser = find_browser()
    if not browser and not check:
        sys.exit("No Chromium-based browser found (looked for: %s)" % ", ".join(BRAVE_CANDIDATES))

    port = free_port()
    url = "http://localhost:%d/index.html" % port
    server = subprocess.Popen([sys.executable, SERVE, str(port)],
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        if not wait_until_up(url):
            sys.exit("Server failed to start on port %d" % port)

        if check:
            print("OK  server up on %s" % url)
            print("OK  browser: %s" % (browser or "NOT FOUND"))
            return

        subprocess.run([
            browser,
            "--app=%s" % url,
            "--user-data-dir=%s" % PROFILE,
            "--class=SEV-1",
            "--no-first-run",
            "--no-default-browser-check",
            "--window-size=1280,860",
        ])
    finally:
        server.send_signal(signal.SIGTERM)
        try:
            server.wait(timeout=3)
        except Exception:
            server.kill()


if __name__ == "__main__":
    main()
