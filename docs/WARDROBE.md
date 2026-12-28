# The clothes, the person and the helper

Everything here lives in `my/` (never on GitHub).

## my/wardrobe.json

After every change: `python3 tools/build.py`. It checks the list and says what is missing.

```json
{
  "items": [
    {
      "id": "tee-sage",
      "name": "Sage boxy tee",
      "type": "top",
      "cat": "T-shirts",
      "colour": "sage green", "hex": "#8f9a86",
      "fit": "Boxy", "season": "Summer", "tags": ["basic"],
      "where": "Shelf",
      "cm": 66,
      "look": "boxy t-shirt in soft sage green (about hex 8f9a86, not mint, not khaki), plain crew neck, short wide body ending just below the waistband, loose sleeves to the elbow"
    }
  ],
  "outfits": [
    {
      "name": "Sage tee, dark jeans", "note": "The short boxy tee balances the wide leg.",
      "when": ["Everyday", "Warm days"],
      "top": "tee-sage", "jacket": null, "trousers": "jeans-dark", "shoes": "runners-white",
      "wear": "The tee is untucked and its hem ends just below the waistband. The jeans sit on top of the runners.",
      "scene": 0, "pose": 1
    }
  ]
}
```

| Piece | |
| --- | --- |
| `id` | short, lowercase, only letters, numbers and dashes. The picture is `my/clothes/<id>.webp`, the reference for "on me" pictures `my/refs/<id>.jpg` (`tools/cutout.py` makes both) |
| `type` | `top`, `jacket`, `trousers`, `shoes` or `other` |
| `cat` | T-shirts, Shirts, Knitwear, Sweatshirts, Hoodies · Jackets, Coats · Trousers, Dress trousers, Casual trousers, Jeans, Shorts · Shoes, Boots, Runners, Dress shoes · Hats, Bags, Accessories |
| `cm` | the real height of the trimmed picture in centimetres, so everything is shown at its true size next to everything else. Tops about 66 to 80, trousers about 100 to 110, a pair of shoes about 32 (they are seen from above) |
| `where` | Rail, Low rail, Shelf, Top shelf or Floor: where it hangs or lies in the 3D closet |
| `look` | how it looks **when worn**, in one or two sentences: shape, colour with a hex and what it is *not*, collar, where it ends. This goes into the "on me" request |
| `over` | `true` for a jumper or zip that can go over a shirt |
| `own` | `false` for something to buy. Add `"shop": {"label": "…", "url": "…"}` if you found one |

In an outfit, `jacket` is the layer on top: a jacket, or an `over` piece when the top is one of the Shirts. `when` can be Everyday, Work, Going out, Warm days, Cold days. `scene` and `pose` are numbers from the lists in `helper/look.py`; leave them out to let it choose. Outfit number 3 in the list has its picture in `my/outfits/outfit-3.webp`, so add new outfits at the end.

## my/person.json

```json
{
  "who": "man",
  "say": "he",
  "face": "same face shape, nose, brow, brown eyes and ears, short dark hair with a side parting, light stubble, same skin tone.",
  "cm": 178, "kg": 74,
  "build": "lean with fairly wide shoulders",
  "heads": 7.3,
  "shoulders": 0.27,
  "legs": "The crotch sits just at the middle of the height."
}
```

`who`: man, woman or person. `say`: he, she or they. `face`: only what you see in their photo, in plain words, nothing flattering. `heads`: body height divided by head height (top of the hair to the chin), measured in a full-length photo taken from about five metres. `shoulders`: shoulder width divided by body height.

Photos: `my/me/face.jpg`, `my/me/body-1.jpg`, `my/me/body-2.jpg`, only them in the picture, longest side about 1600 pixels.

## The helper

`start.command` (Mac) or `start.bat` (Windows) starts `helper/server.py` and opens the page. It only listens on this computer, only answers this page (they share a random password, `my/connect.js`), makes at most 20 pictures a day, and stops by itself after three quiet hours. Without it everything works except making new pictures and matching an Inspo picture.

- `/see`: one "on me" picture of a combination, about US$0.18 and one to two minutes. It is saved, so the same combination never costs twice.
- `/match`: finds the closest outfit to an Inspo picture, about US$0.01. The Inspo picture is not saved.

Every request is written to `my/cost.log`. `python3 tools/picture.py --spent` adds it up.

## The page

`index.html` opens straight from disk. That has three consequences: every script is a plain `<script src>` (no local modules, no `fetch` of local files), pictures for the 3D room have to sit inside a script as text (`my/textures.js`), and the page needs the internet once to get three.js.

What someone changes on the page itself (saved outfits, layouts of the room, favourites, pieces they add by hand) is kept by the browser under names that start with `rl.`. Never rename or clear those.
