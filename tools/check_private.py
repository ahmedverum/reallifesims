#!/usr/bin/env python3
"""Looks for anything personal in the files git would share. Run it before every commit you want to push, and look at every line it reports.

  python3 tools/check_private.py                                 names, home folders, emails, phone numbers, addresses, keys, photos that know where they were taken
  python3 tools/check_private.py "Example Street" Smith          also these words: a street, a surname, a workplace"""
import getpass, json, os, re, subprocess, sys
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); run = lambda *a: subprocess.run(a, cwd=ROOT, capture_output=True, text=True).stdout
LOOK = {'home folder': r'/(?:Users|home)/[a-z][\w.-]+|[A-Z]:\\+Users\\+\w+', 'email': r'[\w.+-]+@[\w-]+\.[a-z]{2,}', 'key': r'\b(?:sk-|gh[pousr]_|github_pat_|AKIA)[\w-]{16,}', 'phone number': r'(?<![\w.#-])(?:\+\d{1,3}[ -]?|0)\d{1,3}[ -]\d{3}[ -]?\d{3,4}(?![\w.])',
        'address': r'\b\d{1,4}[a-z]?,? (?:[A-Z][a-z]+ ){1,3}(?:Street|St|Road|Rd|Avenue|Ave|Drive|Dr|Lane|Ln|Place|Pl|Crescent|Cres|Court|Ct|Terrace|Tce|Way|Close|Boulevard|Blvd)\b', 'map position': r'(?<![\d.])-?\d{2}\.\d{4,}, ?-?\d{1,3}\.\d{4,}'}
FINE = re.compile(r'@(?:example\.com|users\.noreply\.github\.com|anthropic\.com)|/(?:Users|home)/you\b')
def own_words():
    """The computer's account name, the name git signs with, and the words that only fit this person."""
    w = {getpass.getuser(), os.path.basename(os.path.expanduser('~')), run('git', 'config', 'user.email').strip().split('@')[0], *run('git', 'config', 'user.name').split()}; f = os.path.join(ROOT, 'my', 'connect.js')
    if os.path.exists(f): w |= set(re.findall(r'token:"([^"]+)"', open(f).read()))
    return {x for x in w if len(x) > 3}
def check(words):
    names = [f for f in run('git', 'ls-files', '-co', '--exclude-standard', '-z').split('\0') if f and os.path.exists(os.path.join(ROOT, f))]; found = []
    each = [re.compile(r'(?<![A-Za-z])' + re.escape(w) + r'(?![A-Za-z])', re.I) for w in words]
    for f in names:
        p = os.path.join(ROOT, f)
        if f.startswith('my/') and f != 'my/README.txt': found.append((f, 'everything in my/ is private: git must ignore it'))
        if any(w.search(f) for w in each): found.append((f, 'personal word in the file name'))
        if f.lower().endswith(('.jpg', '.jpeg', '.png', '.webp', '.heic', '.gif')):
            found.append((f, 'a picture: open it and make sure nothing in it is yours'))
            try: info = Image.open(p).getexif()
            except Exception: info = None
            if info: found.append((f, 'this picture still says when, where or with what it was taken'))
            continue
        t = open(p, encoding='utf8', errors='replace').read(); n = len(re.findall(r'data:image/[a-z]+;base64,[A-Za-z0-9+/=]{2000,}', t)); t = re.sub(r'base64,[A-Za-z0-9+/=]{200,}', 'base64,', t)
        if n: found.append((f, f'{n} pictures inside: make sure none was cut from your own photos'))
        for i, line in enumerate(t.split('\n'), 1):
            for what, r in LOOK.items(): found += [(f'{f}:{i}', f'{what}: {m[0]}') for m in re.finditer(r, line) if not FINE.search(m[0])]
            found += [(f'{f}:{i}', f'personal word: {m[0]}') for w in each for m in w.finditer(line)]
    return names, found
if __name__ == '__main__':
    names, found = check(own_words() | set(sys.argv[1:])); [print(f'{a}  {b}') for a, b in found]; print(f'{len(names)} files looked at, {len(found)} things to look at yourself')
