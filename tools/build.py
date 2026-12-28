#!/usr/bin/env python3
"""Turns my/wardrobe.json into what the page reads: my/wardrobe.js, small copies of the pictures, and my/sprites.js for the Inspo screen.
Run it after every change to the list or the pictures. It says what is missing. How the list works: docs/WARDROBE.md"""
import base64, json, os, sys
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); MY = os.path.join(ROOT, 'my'); here = lambda p: os.path.join(ROOT, p); TYPES = ('top', 'jacket', 'trousers', 'shoes', 'other')
d = json.load(open(os.path.join(MY, 'wardrobe.json'), encoding='utf8')); items, bad = [], []
for it in d['items']:
    it = {'fit': '', 'season': 'All year', 'tags': [], 'where': '', 'notes': '', 'own': True, **it}; p = f'my/clothes/{it["id"]}.webp'; it['photo'] = p
    if it.get('type') not in TYPES: bad.append(f'{it["id"]}: type must be one of {", ".join(TYPES)}')
    if os.path.exists(here(p)):
        with Image.open(here(p)) as im: it['w'], it['h'] = im.size; s = f'my/clothes/small/{it["id"]}.webp'
        if not os.path.exists(here(s)) or os.path.getmtime(here(s)) < os.path.getmtime(here(p)):
            os.makedirs(os.path.dirname(here(s)), exist_ok=True); im = Image.open(here(p)); im.thumbnail((720, 720), Image.LANCZOS); im.save(here(s), quality=84, method=6)      # a light copy, so the grid and the builder stay smooth
        it['small'] = s
    else: print('no picture yet:', it['id'])
    items.append(it)
kind = {i['id']: i['type'] for i in items}; over = {i['id'] for i in items if i.get('over')}; shirts = {i['id'] for i in items if i['cat'] == 'Shirts'}; outfits = []
for n, o in enumerate(d.get('outfits', []), 1):
    for t in ('top', 'jacket', 'trousers', 'shoes'):
        k = o.get(t)
        if not k and t == 'jacket': continue
        if kind.get(k) != t and not (t == 'jacket' and k in over and o.get('top') in shirts): bad.append(f'outfit {n} ({o.get("name")}): {k} can\'t be the {t}')
    outfits.append({**{k: v for k, v in o.items() if v and k not in ('wear', 'scene', 'pose')}, 'id': f'o-{n}', 'when': o.get('when', []), 'photo': f'my/outfits/outfit-{n}.webp'})
if bad: sys.exit('\n'.join(['Fix these in my/wardrobe.json first:'] + bad))
def write(name, var, data):
    with open(os.path.join(MY, name), 'w', encoding='utf8') as f: f.write(f'// Written by tools/build.py: do not edit by hand.\nwindow.{var} = {json.dumps(data, indent=1, ensure_ascii=False)};\n')
write('wardrobe.js', 'WARDROBE', {'items': items, 'outfits': outfits})
write('sprites.js', 'SPRITES', {i['id']: 'data:image/webp;base64,' + base64.b64encode(open(here(i['small']), 'rb').read()).decode() for i in items if i.get('small')})      # the same small pictures as text: the graphics card may not use picture files on a page opened from disk
print(f'{len(items)} pieces ({sum(bool(i.get("small")) for i in items)} with a picture), {len(outfits)} outfits ({sum(os.path.exists(here(o["photo"])) for o in outfits)} with a picture)')
