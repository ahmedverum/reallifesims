# Puts every picture in a folder into one script the page can load straight from disk (a page opened by double-click may not read picture files into 3D).
#   python3 pack.py                 my/textures/  ->  my/textures.js     (yours: run it after adding or changing a picture)
#   python3 pack.py out app         tools/textures/out/  ->  app/textures.js     (the ones made in code)
import base64, json, os, sys
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.join(here, '..', '..'); app = sys.argv[1:] == ['out', 'app']
folder = os.path.join(here, 'out') if app else os.path.join(root, 'my', 'textures'); target = os.path.join(root, 'app' if app else 'my', 'textures.js')
kinds = {'.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png'}; rows = []
for f in sorted(os.listdir(folder)):
    name, ext = os.path.splitext(f); raw = open(os.path.join(folder, f), 'rb').read()
    if ext in kinds: rows.append(f"  {json.dumps(name)}: 'data:{kinds[ext]};base64,{base64.b64encode(raw).decode()}'")
    elif ext == '.json': rows.append(f"  {json.dumps(name)}: {raw.decode().strip()}")
text = "/* Pictures for the room and the furniture. Made by tools/textures/pack.py: do not edit by hand. */\nwindow.ROOM_TEX = Object.assign(window.ROOM_TEX || {}, {\n" + ',\n'.join(rows) + "\n});\n"
open(target + '.tmp', 'w', encoding='utf-8').write(text); os.replace(target + '.tmp', target); print(f'{len(rows)} items, {len(text)/1e6:.2f} MB -> {os.path.relpath(target, root)}')
