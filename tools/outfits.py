#!/usr/bin/env python3
"""Makes the "on me" pictures of outfits in my/wardrobe.json.   python3 tools/outfits.py 1 2 5      (outfit numbers, counted from the top; about US$0.18 each)
Add --again to make one that already exists once more, or --show 3 to read the request without making anything."""
import os, sys
from concurrent.futures import ThreadPoolExecutor
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path[:0] = [os.path.join(ROOT, 'helper'), os.path.join(ROOT, 'tools')]
import look, picture
from PIL import Image
def run(n, again=False):
    d = look.data(); by = {i['id']: i for i in d['items']}; o = d['outfits'][n - 1]; g = {k: by.get(o.get(k)) for k in ('top', 'jacket', 'trousers', 'shoes')}; out = os.path.join(ROOT, 'my', 'outfits', f'outfit-{n}.webp')
    if os.path.exists(out) and not again: return f'outfit {n}: already made'
    try: cost = look.make(g, out, o.get('wear', ''), o.get('scene'), o.get('pose'))
    except picture.Problem as e: return f'outfit {n}: FAILED {e}'
    return f'outfit {n}: ok, US${cost:.3f}'
if __name__ == '__main__':
    nums = [int(a) for a in sys.argv[1:] if a.isdigit()]
    if not nums: sys.exit(__doc__)
    if '--show' in sys.argv: d = look.data(); by = {i['id']: i for i in d['items']}; o = d['outfits'][nums[0] - 1]; sys.exit(print(look.prompt(*(by.get(o.get(k)) for k in ('top', 'jacket', 'trousers', 'shoes')), o.get('wear', ''), o.get('scene'), o.get('pose'))))
    with ThreadPoolExecutor(6) as ex:
        for r in ex.map(lambda n: run(n, '--again' in sys.argv), nums): print(r, flush=True)
