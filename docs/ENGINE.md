# The room

`app/room.js` draws any room from a description. You write that description in `my/room.js`. The example is `example/room.js`; while there is no `my/room.js`, the page shows the example.

It works out real light: daylight through the windows, ceiling lights, lamps, and the light that bounces between surfaces. It settles for a second or two after you stop moving. So look at a view for about four seconds before you judge it or take a screenshot.

## my/room.js

Metres. Looking down on the plan, `x` runs to the right and `z` towards you. Corners go **clockwise as seen from above**, starting at `[0, 0]`. Wall 0 runs from corner 0 to corner 1, and so on. Along a wall, `from` and `to` count from its **left end when you stand in the room and face it**.

```js
window.MY_ROOM = {
  outline: [[0, 0], [4.2, 0], [4.2, 3.6], [0, 3.6]],     // any shape with straight walls, an L-shape too
  height: 2.55,

  windows: [{ wall: 0, from: 1.1, to: 3.1, bottom: .75, top: 2.15, panes: 2, curtains: 'open' }],
      // curtains: 'open', 'closed', 'blind' (with drop: .3 = how far it is down) or leave out. length: 'sill' for short ones
      // bottom: 0 makes it a glass door
  door: { wall: 2, from: .35, to: 1.17, top: 2.03, hinge: 'right', open: false },
  closet: { wall: 1, from: .7, to: 2.5, top: 2.05, depth: .62, left: .1, right: .1, height: 2.4, doors: true },
      // from and to are the opening. left and right: how far the inside goes on behind the wall. doors: false = open closet
  lights: [[1.1, 1.1], [3.1, 1.1], [2.1, 2.5, 'round']],  // [x, z] is a small spot in the ceiling, 'round' a round lamp under it
  slope: { wall: 3, start: 1.2, low: 1.6 },               // sloped ceiling: it starts to come down 1.2 m before wall 3 and is 1.6 m high there

  floor: { kind: 'wood', along: 'z' },                    // or { kind: 'carpet', colour: '#9a938a' }
  walls: { colour: '#e6e1d8' }, ceiling: '#f0ede7', trim: '#f1efe9', doorColour: '#f1efe9', frames: '#f1efe9', curtains: { colour: '#d9d2c4' },
      // floor, walls and curtains can use a picture of the real thing: { picture: 'carpet_c', size: .48, soft: true }
      // size = how many metres one repeat covers. walls also take relief: 'wall_n', reliefSize: .5, strength: .5. soft: true for carpet
  outside: { picture: 'outside', ratio: 2, wide: 22, horizon: .4 },   // the view: width ÷ height of the picture, how many metres wide it is out there, how high up the horizon sits (0 to 1)

  furniture: [
    { type: 'bed', x: 1.12, z: 1.42, rot: Math.PI / 2, props: { size: 'queen', finish: 'oak', linen: 'white' } },
      // x, z = the middle of the piece. rot turns it: 0 = its front looks towards you (+z), Math.PI / 2 = towards +x
  ],
  look: { exposure: 1, warmth: 0 },                       // the camera sets itself. Nudge it here: 1.2 is brighter, warmth 1 is a warm evening
  view: [3.2, 4.4, 3.6],                                  // which side the 3D view looks from: right, up, towards you
};
```

Moving furniture on the page does not change this file. The page remembers the layout. When you change the outline, the height or the furniture list here, the page starts from your new plan, and Undo brings the old layout back. "Back to my real room" always returns to this file.

Colours: use the true daylight colour of the surface. The light in the room does the rest. White paint is about `#ece8e0`, never pure white.

## Pictures of real surfaces

`tools/textures/from_photo.py` turns a photo into a repeating surface or a flat picture, saves it in `my/textures/` and packs everything into `my/textures.js`. Then use the name in `my/room.js` or in a piece of furniture.

- **tile** for carpet, wall, curtain, bedding, upholstery. You get `name_c` (colour) and `name_n` (relief), and it tells you how many metres one repeat covers.
- **cut** for a poster, rug, book cover or notice board. You get `name`.
- Give the four corners of something that is really square in the photo. That takes out the slant.
- A visible repeat means the patch is too small or unevenly lit: use a larger one.
- The view out of the window: a photo taken from the window by day, saved as `my/textures/outside.jpg`, about 2000 pixels wide, then run `tools/textures/pack.py`.

Already there, made in code: `weave_n`, `paint_n`, `grain_n`, `leather_n`, `brush_n` (fine relief), `oak_c` with `oak_n` (veneer, 0.9 × 0.45 m).

## Furniture

Built in: bed, desk, chair, nightstand, dresser, cubeShelf, wallShelf, armchair, beanbag, ottoman, sideTable, floorLamp, rugRect, rugRound, plantTall, plantSmall, picture, mirror, whiteboard, coatStand. Their settings are in the list at the end of `app/furniture.js`. `picture` takes any picture from `my/textures.js`: `{ type: 'picture', props: { picture: 'poster', width: .5, height: .7, elev: 1.5 } }`.

Their own things go in `my/furniture.js`:

```js
window.MY_FURNITURE = kit => {
  const { THREE, block, slab, lathe, tube, cloth, C, wood, pic, bake, once } = kit;
  function buildMyDesk(p) { return once('mydesk', () => {
    const g = new THREE.Group();
    slab(g, 1.6, .8, .03, .02, .004, wood('oak'), 0, .71, 0);                       // top: width, depth, height, corner radius, edge radius, material, x, y, z
    for (const s of [-1, 1]) block(g, .06, .71, .7, .006, kit.MAT.black, s * .7, 0, 0);   // legs: width, height, depth, edge radius
    return bake(g, { reach: .16 });
  }); }
  return { myDesk: { name: 'My desk', build: buildMyDesk } };
};
```

- A piece stands on `y = 0`, its middle at the origin, its front towards `+z`. Something on a wall: `wall: true`, its back at `z = 0`, and use `props.elev` for its height. Rugs: `flat: true`.
- `controls` gives it sliders and switches on the page; copy the pattern from the built-in ones.
- A type with "desk" in its name gets the "At the desk" view. Use a built-in name to replace that piece.
- `once` builds it only the first time. `bake` joins it into a few parts and works out the soft shade in its corners: always end with it. `reach` is how far that shade spreads.
- Don't change a type's name later: saved layouts use it.
- `userData.tick = (dt, item) => {…}` on the group animates something, a fan for example. Give moving parts `userData.keep = true`.

The kit, in `app/furniture.js` with a comment at each one: `block` and `slab` (boxes and boards with soft edges), `plate` (any flat outline), `lathe` (turned things: bottles, lamps, legs), `sweep`, `tube` and `loft` (a shape pushed along a line), `grid` (a sheet of points: cloth, cushions, anything soft), `bend` (reshape anything point by point), `noise` (small irregularities), `pillow`, `drape` (shapes from the cloth simulation), `books`, `leaf`, and for materials `C`, `PH`, `cloth`, `wood`, `relief`, `pic`.

What made the real difference:

- Measure from photos, not from memory. Something 10% too tall looks wrong at once.
- No perfectly sharp edges and no perfectly straight cloth. `block` with a 2 mm radius beats a box every time.
- Cloth that hangs or lies: use the simulation. `tools/textures/shapes.py` has a duvet and a cushion; copy `duvet()`, change the sizes and the solids it falls on, run it, then `pack.py out app`.
- Colour and wear come from their own close-ups, not from a stock look.
- The small things on the desk and shelves are what makes it theirs.

## Looking at it

Open `index.html#room`. In the browser console (or from a script that drives a browser):

```js
Room.goView('eye');            // 3d, 3d2, top, eye (at the door), desk, closet, walk
Room.items();                  // what stands in the room
Room.select(Room.items()[0].id); Room.selected();    // its size as built
Room.picture();                // a PNG of the view, as a Blob
```

Error messages about `my/room.js` (corners the wrong way round, openings that overlap, a closet that does not fit) are in the console too.

The rest of the API is the object `window.Room` at the end of `app/room.js`; `app/ui.js` uses all of it.
