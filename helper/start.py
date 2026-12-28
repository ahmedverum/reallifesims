#!/usr/bin/env python3
"""Starts the helper if it is not running yet (or the one that runs is older than its files), then opens the page. start.command and start.bat run this."""
import json, os, subprocess, sys, time, urllib.request, webbrowser
from pathlib import Path
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE); WIN = os.name == 'nt'
own = os.path.join(ROOT, '.venv', *(('Scripts', 'python.exe') if WIN else ('bin', 'python'))); python = own if os.path.exists(own) else sys.executable
want = int(max(os.path.getmtime(os.path.join(HERE, f)) for f in ('server.py', 'look.py', 'match.py')))
def ask():
    try: return json.load(urllib.request.urlopen('http://127.0.0.1:4747/ping', timeout=1))
    except Exception: return None
now = ask()
if now and now.get('version') != want and now.get('pid') and not now.get('busy'):
    try: os.kill(int(now['pid']), 15); time.sleep(.6)
    except OSError: pass
    now = ask()
if not now:
    os.makedirs(os.path.join(ROOT, 'my'), exist_ok=True); log = open(os.path.join(ROOT, 'my', 'helper.log'), 'w')
    subprocess.Popen([python, os.path.join(HERE, 'server.py')], stdin=subprocess.DEVNULL, stdout=log, stderr=log, **({'creationflags': 0x00000008 | 0x00000200} if WIN else {'start_new_session': True}))      # goes on by itself after this window closes
    for _ in range(20):
        time.sleep(.25)
        if ask(): break
    else: print('The helper did not start. What it said:'); print(open(os.path.join(ROOT, 'my', 'helper.log')).read())
if 'quiet' not in sys.argv: webbrowser.open(Path(ROOT, 'index.html').as_uri())
