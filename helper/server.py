#!/usr/bin/env python3
"""The helper. Runs only on this computer. When the page asks, it makes one "on me" picture (about US$0.18)
or finds the outfit closest to an inspo picture (about US$0.01). Nothing is sent anywhere until then."""
import hashlib, json, os, re, secrets, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE); sys.path.insert(0, HERE)
import look, match
from picture import Problem
PORT = 4747
DAILY_LIMIT = 20            # pictures a day, so a mistake can never run up a bill
QUIET_HOURS = 3             # stops by itself after this long without being used
MY = look.MY; CONNECT = os.path.join(MY, 'connect.js'); MADE = os.path.join(MY, 'outfits', 'made.js'); LOG = os.path.join(MY, 'made.log')
os.makedirs(os.path.join(MY, 'outfits'), exist_ok=True)
VERSION = int(max(os.path.getmtime(os.path.join(HERE, f)) for f in ('server.py', 'look.py', 'match.py')))   # start.py compares this with the files

def token():
    """A random password shared only with the page, so no website can use the helper."""
    m = re.search(r'token:"([\w-]{20,})"', open(CONNECT).read()) if os.path.exists(CONNECT) else None
    if m: return m[1]
    t = secrets.token_urlsafe(24)
    with open(CONNECT, 'w') as f: f.write(f'window.HELPER={{url:"http://127.0.0.1:{PORT}",token:"{t}"}};\n')
    return t
def made():
    if not os.path.exists(MADE): return {}
    s = open(MADE, encoding='utf8').read(); return json.loads(s[s.index('{'):s.rindex('}') + 1])
def remember(key, photo):
    m = made(); m[key] = photo; t = MADE + '.new'
    with open(t, 'w', encoding='utf8') as f: f.write('window.MADE = ' + json.dumps(m, indent=1) + ';\n')
    os.replace(t, MADE)
def today():
    d = time.strftime('%Y-%m-%d'); return sum(l.startswith(d) for l in open(LOG)) if os.path.exists(LOG) else 0

TOKEN = token(); lock = threading.Lock(); jobs = {}; last = [time.time()]

def make(ids):
    items = {i['id']: i for i in look.data()['items']}
    want = [('top', ids.get('top')), ('jacket', ids.get('jacket')), ('trousers', ids.get('trousers')), ('shoes', ids.get('shoes'))]
    got = {}
    for kind, i in want:
        if kind == 'jacket' and not i: got[kind] = None; continue
        ok = i in items and (items[i]['type'] == kind or (kind == 'jacket' and items[i].get('over') and got['top']['cat'] == 'Shirts'))
        if not ok: raise Problem('One of these pieces has no proper picture yet, so I can\'t show it on you.')
        got[kind] = items[i]
    key = look.key(got['top']['id'], got['jacket'] and got['jacket']['id'], got['trousers']['id'], got['shoes']['id'])
    old = made().get(key)
    if old and not ids.get('again') and os.path.exists(os.path.join(ROOT, old)): return key, old
    if not all(os.path.exists(look.ref(p)) for p in got.values() if p): raise Problem('One of these pieces has no proper picture yet, so I can\'t show it on you.')
    with lock:
        if today() >= DAILY_LIMIT: raise Problem(f'That is {DAILY_LIMIT} new pictures today, which is the daily limit. Try again tomorrow.')
        with open(LOG, 'a') as f: f.write(time.strftime('%Y-%m-%d %H:%M') + ' ' + key + '\n')
    photo = 'my/outfits/mix-' + hashlib.sha1(key.encode()).hexdigest()[:10] + (f'-{int(time.time())}' if ids.get('again') else '') + '.webp'
    look.make(got, os.path.join(ROOT, photo))
    with lock: remember(key, photo)
    return key, photo

class H(BaseHTTPRequestHandler):
    def reply(self, code, body=None):
        self.send_response(code)
        if self.headers.get('Origin') == 'null': self.send_header('Access-Control-Allow-Origin', 'null')      # a page opened from disk
        self.send_header('Access-Control-Allow-Headers', 'content-type, x-room-token'); self.send_header('Access-Control-Allow-Methods', 'GET, POST')
        self.send_header('Access-Control-Allow-Private-Network', 'true'); self.send_header('Vary', 'Origin'); self.send_header('Cache-Control', 'no-store')
        b = json.dumps(body).encode() if body is not None else b''
        self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(b))); self.end_headers()
        try: self.wfile.write(b)
        except BrokenPipeError: pass
    def local(self): return self.headers.get('Host', '') in (f'127.0.0.1:{PORT}', f'localhost:{PORT}')
    def do_OPTIONS(self): self.reply(204)
    def do_GET(self):
        last[0] = time.time(); self.reply(200, {'ok': True, 'version': VERSION, 'pid': os.getpid(), 'busy': bool(jobs)}) if self.path == '/ping' and self.local() else self.reply(404, {'ok': False})
    def do_POST(self):
        last[0] = time.time()
        if self.path not in ('/see', '/match') or not self.local(): return self.reply(404, {'ok': False})
        if not secrets.compare_digest(self.headers.get('X-Room-Token', ''), TOKEN): return self.reply(403, {'ok': False, 'message': 'This page is not connected to the helper. Close it and open it again.'})
        try: ids = json.loads(self.rfile.read(min(int(self.headers.get('Content-Length', 0)), 4000 if self.path == '/see' else 12000000)) or b'{}')
        except ValueError: return self.reply(400, {'ok': False, 'message': 'Something went wrong with that request.'})
        if self.path == '/match': return self.closest(ids)
        k = json.dumps([ids.get(x) for x in ('top', 'jacket', 'trousers', 'shoes')])
        with lock:
            if k in jobs: job, mine = jobs[k], False
            else: job, mine = jobs.setdefault(k, {'done': threading.Event()}), True
        if mine:                                    # pressing twice never pays twice
            try: key, photo = make(ids); job['out'] = {'ok': True, 'key': key, 'photo': photo}
            except Problem as e: job['out'] = {'ok': False, 'message': str(e)}
            except Exception as e: print(repr(e), flush=True); job['out'] = {'ok': False, 'message': 'The picture could not be made this time. Try again in a minute.'}
            finally:
                job['done'].set()
                with lock: jobs.pop(k, None)
        else: job['done'].wait(620)
        last[0] = time.time(); self.reply(200, job.get('out') or {'ok': False, 'message': 'That took too long. Try again.'})
    def closest(self, asked):
        try: out = {'ok': True, **match.match(asked.get('image'), asked.get('added') or (), asked.get('gone') or ())}
        except match.Problem as e: out = {'ok': False, 'message': str(e)}
        except Exception as e: print(repr(e), flush=True); out = {'ok': False, 'message': 'The match did not work this time. Try again in a minute.'}
        last[0] = time.time(); self.reply(200, out)
    def log_message(self, *a): pass

if __name__ == '__main__':
    s = ThreadingHTTPServer(('127.0.0.1', PORT), H)
    def tidy():
        while True:
            time.sleep(60)
            if not jobs and time.time() - last[0] > QUIET_HOURS * 3600: os._exit(0)
    threading.Thread(target=tidy, daemon=True).start(); print('ready', flush=True); s.serve_forever()
