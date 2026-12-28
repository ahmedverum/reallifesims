/* A made-up bedroom, so there is something to look at before my/room.js exists. How each line works: docs/ENGINE.md */
window.MY_ROOM = {
  outline: [[0, 0], [4.2, 0], [4.2, 3.6], [0, 3.6]], height: 2.55,
  windows: [{ wall: 0, from: 1.1, to: 3.1, bottom: .75, top: 2.15, panes: 2, curtains: 'open' }],
  door: { wall: 2, from: .35, to: 1.17, top: 2.03 },
  closet: { wall: 1, from: .7, to: 2.5, top: 2.05, depth: .62, left: .1, right: .1 },
  lights: [[1.1, 1.1], [3.1, 1.1], [1.1, 2.5], [3.1, 2.5]],
  floor: { kind: 'wood', along: 'z' }, walls: { colour: '#e6e1d8' }, curtains: { colour: '#d9d2c4' },
  furniture: [
    { type: 'bed', x: 1.12, z: 1.42, rot: Math.PI / 2, props: { size: 'queen', finish: 'oak', linen: 'white' } },
    { type: 'nightstand', x: .28, z: .4, rot: Math.PI / 2, props: { finish: 'oak' } },
    { type: 'rugRect', x: 1.9, z: 1.5, rot: Math.PI / 2, props: { color: 'cream' } },
    { type: 'desk', x: 1.2, z: 3.2, rot: Math.PI, props: { width: 1.4, finish: 'oak' } },
    { type: 'chair', x: 1.25, z: 2.62, rot: .3, props: { color: 'charcoal' } },
    { type: 'floorLamp', x: 3.85, z: .35, rot: 0 },
    { type: 'plantTall', x: 3.3, z: .36, rot: 0 },
    { type: 'picture', x: .01, z: 1.42, rot: Math.PI / 2, props: { elev: 1.62, width: .7, height: .95 } },
  ],
};
