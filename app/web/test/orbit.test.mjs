import test from 'node:test';
import assert from 'node:assert/strict';
import { ORBIT, SIZES, orbitModel, period, fadeAt, ringAngle, drawOrbit, orbitBox, orbitPoint } from '../js/orbit.js';
import { LIGHT, DARK } from '../js/tokens.js';

test('eleven rings with the periods the design gives', () => {
  const rings = orbitModel(LIGHT.orbit);
  assert.equal(rings.length, 11);
  assert.equal(rings[0].period, 170);
  assert.equal(rings[10].period, 1129);
  for (let k = 1; k < rings.length; k++) assert.ok(rings[k].period > rings[k - 1].period);
  assert.equal(period(ORBIT.a0), 170);
});

test('the model is the same every time: grains, most of them the ink and a few the blue', () => {
  assert.deepEqual(orbitModel(LIGHT.orbit), orbitModel(LIGHT.orbit));
  const all = (t) => orbitModel(t.orbit).flatMap((r) => r.grains);
  // The seeds are fixed and both palettes weigh their colours alike, so both draw the same grains.
  assert.equal(all(LIGHT).length, all(DARK).length);
  assert.ok(all(LIGHT).length > 3500 && all(LIGHT).length < 5200, `grains: ${all(LIGHT).length}`);
  const blue = all(LIGHT).filter((g) => g[2] === 1).length;
  assert.ok(blue > 20 && blue < 120, `of the blue: ${blue}`);
});

test('every grain is by its ring, has a colour of the palette and one of the sizes', () => {
  for (const ring of orbitModel(DARK.orbit)) {
    for (const [th, rr, ci, size, op] of ring.grains) {
      assert.ok(th >= 0 && th < 2 * Math.PI + 0.1);
      assert.ok(Math.abs(rr - ring.a) <= ORBIT.step / 2);
      assert.ok(ci >= 0 && ci < DARK.orbit.cols.length);
      assert.ok(size >= 0 && size < SIZES.length);
      assert.ok(op > 0 && op <= 1);
    }
  }
});

test('the fade: whole inside the round window, gone before its hairline', () => {
  const c = { cx: 1052, cy: 452, R: 250 };
  assert.equal(fadeAt(c.cx, c.cy, c), 1);
  assert.equal(fadeAt(c.cx + 0.86 * c.R, c.cy, c), 1);
  assert.equal(fadeAt(c.cx, c.cy - 0.94 * c.R, c), 0);
  assert.equal(fadeAt(c.cx + c.R, c.cy + c.R, c), 0);
  assert.ok(Math.abs(fadeAt(c.cx - 0.9 * c.R, c.cy, c) - 0.5) < 1e-9);
});

test('a ring comes half round after half its period, and a grain keeps the pace of its own distance', () => {
  const ring = { period: 170 };
  assert.equal(ringAngle(ring, 0), 0);
  assert.ok(Math.abs(ringAngle(ring, 85) - Math.PI) < 1e-9);
  assert.ok(Math.abs(ringAngle(ring, 170) - 2 * Math.PI) < 1e-9);
  for (const r of orbitModel(LIGHT.orbit)) {
    for (const d of r.grains) {
      // Nearer the centre than its ring: faster. Farther: slower. Never by more than a quarter.
      assert.equal(d[5] > 1, d[1] < r.a);
      assert.ok(Math.abs(d[5] - 1) < 0.25);
    }
    assert.ok(r.e > 0.01 && r.e < 0.045 && r.amp > 1 && r.amp < 6 && (r.lobes === 2 || r.lobes === 3));
  }
});

test('drawing fills every visible grain once and leaves the context opaque', () => {
  const calls = { rect: 0, fill: 0, clearRect: 0, beginPath: 0 };
  const ctx = new Proxy({ globalAlpha: 1 }, {
    get: (t, k) => (k in calls ? () => { calls[k]++; } : t[k]),
    set: (t, k, v) => { t[k] = v; return true; },
  });
  const rings = orbitModel(LIGHT.orbit);
  drawOrbit(ctx, rings, LIGHT.orbit, C, W, H, 0);
  assert.equal(calls.clearRect, 1);
  assert.ok(calls.rect > 1500, `grains drawn: ${calls.rect}`);
  // One filling for each colour, size and strength: tens of them, never one for each grain.
  assert.ok(calls.fill > 0 && calls.fill < 200, `fillings: ${calls.fill}`);
  assert.equal(calls.fill, calls.beginPath);
  assert.equal(ctx.globalAlpha, 1);
  // Later on, about the same number of grains is in the window, just turned.
  const before = calls.rect;
  drawOrbit(ctx, rings, LIGHT.orbit, C, W, H, 30);
  assert.ok(Math.abs((calls.rect - before) - before) < before * 0.1);
});

// A context that keeps what was drawn: the middle of every grain as [x, y].
function recorder() {
  const pts = [];
  const ctx = new Proxy({ globalAlpha: 1 }, {
    get: (t, k) => (k === 'rect' ? (x, y, w, h) => pts.push([x + w / 2, y + h / 2]) : (k in t ? t[k] : () => {})),
    set: (t, k, v) => { t[k] = v; return true; },
  });
  return { ctx, pts };
}
const W = 1440, H = 900, C = { cx: 1062, cy: 340, R: 250 }, Z = C.R / ORBIT.view;
const drawn = (seconds, live) => { const r = recorder(); drawOrbit(r.ctx, orbitModel(LIGHT.orbit), LIGHT.orbit, C, W, H, seconds, live); return r.pts; };

test('the still figure: round rings, every grain at its own radius, all of it inside the round window', () => {
  const tl = ORBIT.tilt * Math.PI / 180;
  const pts = drawn(0, null);
  for (const [x, y] of pts) {
    // Back from the page to the disc: every grain is within half a step of a ring.
    const dx = (x - C.cx) / Z, dy = (y - C.cy) / Z;
    const px = dx * Math.cos(tl) + dy * Math.sin(tl), py = (-dx * Math.sin(tl) + dy * Math.cos(tl)) / ORBIT.squash;
    const r = Math.hypot(px, py), k = Math.round((r - ORBIT.a0) / ORBIT.step);
    assert.ok(k >= 0 && k < ORBIT.rings && Math.abs(r - (ORBIT.a0 + k * ORBIT.step)) <= ORBIT.step / 2 + 0.001, `radius ${r}`);
    assert.ok(Math.hypot(x - C.cx, y - C.cy) < C.R * 0.94, 'outside the window');
  }
  assert.deepEqual(pts, drawn(0, { shape: 0 }));
  // The outer rings are wider than the window: they pass out of sight at its sides.
  assert.ok((ORBIT.a0 + (ORBIT.rings - 1) * ORBIT.step) > ORBIT.view);
});

test('a place on the disc is where its grains are drawn', () => {
  const [x, y] = orbitPoint(C, 264, 208);
  assert.ok(Math.hypot(x - C.cx, y - C.cy) < C.R * 0.86, 'an agent\'s place is inside the window');
  assert.deepEqual(orbitPoint(C, 0, 0), [C.cx, C.cy]);
});

test('the pointer moves the grains near it aside, and no others', () => {
  const at = { x: C.cx + 70, y: C.cy + 30 };
  const reach = (ORBIT.reach + ORBIT.push + ORBIT.swirl) * Z;
  const calm = drawn(40, { shape: 1 }), felt = drawn(40, { shape: 1, pointer: { ...at, s: 1 } });
  const far = (pts) => pts.filter(([x, y]) => Math.hypot(x - at.x, y - at.y) >= reach).map(String).sort();
  assert.deepEqual(far(felt), far(calm));
  const within = (pts, r) => pts.filter(([x, y]) => Math.hypot(x - at.x, y - at.y) < r).length;
  assert.ok(within(calm, 8) > 0, 'the test needs grains under the pointer');
  assert.equal(within(felt, 8), 0);
  assert.ok(within(felt, ORBIT.reach * Z) <= within(calm, ORBIT.reach * Z));
  assert.deepEqual(drawn(40, { shape: 1, pointer: { ...at, s: 0 } }), calm);
});

test('the grains gather at an agent, and a ripple passes and is gone', () => {
  const [ax, ay] = orbitPoint(C, 264, 208);
  const at = { x: ax, y: ay };
  const calm = drawn(12, { shape: 1 }), held = drawn(12, { shape: 1, well: { ...at, s: 1 } });
  const near = (pts) => pts.filter(([x, y]) => Math.hypot(x - at.x, y - at.y) < 36).length;
  assert.ok(near(held) > near(calm), `${near(held)} against ${near(calm)}`);
  const early = drawn(12, { shape: 1, ripple: { ...at, age: 0.3 } });
  assert.notDeepEqual(early, calm);
  assert.deepEqual(drawn(12, { shape: 1, ripple: { ...at, age: ORBIT.ripple } }), calm);
});

test('arriving: nothing at first, the inner rings before the outer, then the whole figure', () => {
  assert.equal(drawn(5, { shape: 1, arrived: 0 }).length, 0);
  const part = drawn(5, { shape: 1, arrived: 0.2 }), whole = drawn(5, { shape: 1 });
  assert.ok(part.length > 0 && part.length < whole.length);
  assert.deepEqual(drawn(5, { shape: 1, arrived: ORBIT.settle + 0.1 }), whole);
  assert.equal(drawn(5, { shape: 1, leaving: 1 }).length, 0);
});

test('the canvas is the square about the round window and holds everything drawn, whatever acts on it', () => {
  const box = orbitBox(C, W, H);
  assert.deepEqual(box, { x: C.cx - C.R, y: C.cy - C.R, w: 2 * C.R, h: 2 * C.R });
  assert.ok(box.w * box.h < W * H * 0.45, 'the canvas is well under half the window');
  for (const seconds of [0, 7, 61, 333, 2000, 86400]) {
    for (const live of [null, { shape: 1 }, { shape: 1, pointer: { x: C.cx, y: box.y + 20, s: 1 } }, { shape: 1, pointer: { x: C.cx + 60, y: box.y + box.h - 20, s: 1 }, leaving: 0.9 },
      { shape: 1, well: { x: C.cx - 100, y: C.cy + 120, s: 1 }, ripple: { x: C.cx, y: C.cy, age: 0.6 } }]) {
      for (const [x, y] of drawn(seconds, live)) {
        assert.ok(x >= box.x + 2 && x <= box.x + box.w - 2, `beside the canvas at ${seconds}: ${x}`);
        assert.ok(y >= box.y + 2 && y <= box.y + box.h - 2, `above or below the canvas at ${seconds}: ${y}`);
      }
    }
  }
});
