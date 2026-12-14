import test from 'node:test';
import assert from 'node:assert/strict';
import { ORBIT, orbitModel, period, fadeAt, ringAngle, drawOrbit, orbitBox } from '../js/orbit.js';
import { LIGHT, DARK } from '../js/tokens.js';

test('eleven rings with the periods the design gives', () => {
  const rings = orbitModel(LIGHT.orbit);
  assert.equal(rings.length, 11);
  assert.equal(rings[0].period, 170);
  assert.equal(rings[10].period, 1129);
  for (let k = 1; k < rings.length; k++) assert.ok(rings[k].period > rings[k - 1].period);
  assert.equal(period(ORBIT.a0), 170);
});

test('the model is the same every time, and is the drawing v0.1 made', () => {
  assert.deepEqual(orbitModel(LIGHT.orbit), orbitModel(LIGHT.orbit));
  const count = (t) => orbitModel(t.orbit).reduce((n, r) => n + r.dashes.length, 0);
  // Counted in the pictures v0.1 drew: 1,242 dashes in the light theme, 1,249 in the dark one.
  assert.equal(count(LIGHT), 1242);
  assert.equal(count(DARK), 1249);
});

test('every dash is inside its ring and has a colour of the palette', () => {
  for (const ring of orbitModel(DARK.orbit)) {
    for (const [th, rr, half, ci, sw, op] of ring.dashes) {
      assert.ok(th >= 0 && th < 2 * Math.PI + 0.1);
      assert.ok(Math.abs(rr - ring.a) <= 8);
      assert.ok(half >= 0 && half < 0.05);
      assert.ok(ci >= 0 && ci < DARK.orbit.cols.length);
      assert.ok([2, 2.2, 3, 3.1].includes(sw));
      assert.ok(op > 0 && op <= 1);
    }
  }
});

test('the fade: gone at the text column, full on the right, dimmed at the top', () => {
  const c = { cx: 1052, cy: 452 };
  assert.equal(fadeAt(c.cx - 458, 600, c), 0);
  assert.equal(fadeAt(c.cx - 500, 600, c), 0);
  assert.equal(fadeAt(c.cx, 600, c), 1);
  assert.ok(Math.abs(fadeAt(c.cx, 0, c) - 0.38) < 1e-9);
  assert.ok(fadeAt(c.cx - 305, 600, c) > 0.49 && fadeAt(c.cx - 305, 600, c) < 0.51);
});

test('a ring comes half round after half its period, and a dash keeps the pace of its own distance', () => {
  const ring = { period: 170 };
  assert.equal(ringAngle(ring, 0), 0);
  assert.ok(Math.abs(ringAngle(ring, 85) - Math.PI) < 1e-9);
  assert.ok(Math.abs(ringAngle(ring, 170) - 2 * Math.PI) < 1e-9);
  for (const r of orbitModel(LIGHT.orbit)) {
    for (const d of r.dashes) {
      // Nearer the centre than its ring: faster. Farther: slower. Never by more than a tenth.
      assert.equal(d[6] > 1, d[1] < r.a);
      assert.ok(Math.abs(d[6] - 1) < 0.1);
    }
    assert.ok(r.e > 0.01 && r.e < 0.045 && r.amp > 1 && r.amp < 6 && (r.lobes === 2 || r.lobes === 3));
  }
});

test('drawing strokes every visible dash once and leaves the context opaque', () => {
  const calls = { moveTo: 0, lineTo: 0, arc: 0, stroke: 0, fill: 0, clearRect: 0, beginPath: 0 };
  const ctx = new Proxy({ globalAlpha: 1 }, {
    get: (t, k) => (k in calls ? () => { calls[k]++; } : t[k]),
    set: (t, k, v) => { t[k] = v; return true; },
  });
  const W = 1440, H = 900, c = { cx: W - 388, cy: 452 };
  const rings = orbitModel(LIGHT.orbit);
  drawOrbit(ctx, rings, LIGHT.orbit, c, W, H, 0);
  assert.equal(calls.clearRect, 1);
  assert.ok(calls.lineTo > 700, `lines drawn: ${calls.lineTo}`);
  assert.ok(calls.arc > 20, `dots drawn: ${calls.arc}`);
  assert.equal(calls.moveTo, calls.lineTo + calls.arc);
  assert.ok(calls.stroke > 0 && calls.stroke < 400);
  assert.equal(ctx.globalAlpha, 1);
  // Later on, the same number of dashes exists, just turned.
  const before = calls.lineTo + calls.arc;
  drawOrbit(ctx, rings, LIGHT.orbit, c, W, H, 30);
  assert.ok(Math.abs((calls.lineTo + calls.arc - before) - before) < before * 0.1);
});

// A context that keeps what was drawn: every stroke and dot as [x, y].
function recorder() {
  const pts = [];
  const ctx = new Proxy({ globalAlpha: 1 }, {
    get: (t, k) => (k === 'moveTo' || k === 'lineTo' ? (x, y) => pts.push([x, y]) : k === 'arc' ? () => { pts.pop(); } : (k in t ? t[k] : () => {})),
    set: (t, k, v) => { t[k] = v; return true; },
  });
  return { ctx, pts };
}
const W = 1440, H = 900, C = { cx: W - 388, cy: 452 };
const drawn = (seconds, live) => { const r = recorder(); drawOrbit(r.ctx, orbitModel(LIGHT.orbit), LIGHT.orbit, C, W, H, seconds, live); return r.pts; };

test('the still orbit is the approved drawing: round rings, every dash at its own radius', () => {
  const tl = ORBIT.tilt * Math.PI / 180;
  for (const [x, y] of drawn(0, null)) {
    // Back from the window to the disc: every end of every dash is on a circle of its ring.
    const dx = x - C.cx, dy = y - C.cy;
    const px = dx * Math.cos(tl) + dy * Math.sin(tl), py = (-dx * Math.sin(tl) + dy * Math.cos(tl)) / ORBIT.squash;
    const r = Math.hypot(px, py), k = Math.round((r - ORBIT.a0) / ORBIT.step);
    assert.ok(k >= 0 && k < ORBIT.rings && Math.abs(r - (ORBIT.a0 + k * ORBIT.step)) <= 8.001, `radius ${r}`);
  }
  assert.deepEqual(drawn(0, null), drawn(0, { shape: 0 }));
});

test('the pointer moves the dashes near it aside, and no others', () => {
  const at = { x: C.cx + 120, y: C.cy + 60 };
  const calm = drawn(40, { shape: 1 }), felt = drawn(40, { shape: 1, pointer: { ...at, s: 1 } });
  assert.equal(calm.length, felt.length);
  const far = (pts) => pts.filter(([x, y]) => Math.hypot(x - at.x, y - at.y) >= ORBIT.reach + ORBIT.push + ORBIT.swirl).map(String).sort();
  assert.deepEqual(far(felt), far(calm));
  const within = (pts, r) => pts.filter(([x, y]) => Math.hypot(x - at.x, y - at.y) < r).length;
  assert.ok(within(calm, 14) > 0, 'the test needs dashes under the pointer');
  assert.equal(within(felt, 14), 0);
  assert.ok(within(felt, ORBIT.reach) <= within(calm, ORBIT.reach));
  assert.deepEqual(drawn(40, { shape: 1, pointer: { ...at, s: 0 } }), calm);
});

test('the dashes gather at an agent, and a ripple passes and is gone', () => {
  const at = { x: C.cx - 60, y: C.cy + 150 };
  const calm = drawn(12, { shape: 1 }), held = drawn(12, { shape: 1, well: { ...at, s: 1 } });
  const near = (pts) => pts.filter(([x, y]) => Math.hypot(x - at.x, y - at.y) < 60).length;
  assert.ok(near(held) > near(calm), `${near(held)} against ${near(calm)}`);
  const early = drawn(12, { shape: 1, ripple: { ...at, age: 0.3 } });
  assert.notDeepEqual(early, calm);
  assert.deepEqual(drawn(12, { shape: 1, ripple: { ...at, age: ORBIT.ripple } }), calm);
});

test('arriving: nothing at first, the inner rings before the outer, then the whole orbit', () => {
  assert.equal(drawn(5, { shape: 1, arrived: 0 }).length, 0);
  const part = drawn(5, { shape: 1, arrived: 0.2 }), whole = drawn(5, { shape: 1 });
  assert.ok(part.length > 0 && part.length < whole.length);
  assert.deepEqual(drawn(5, { shape: 1, arrived: ORBIT.settle + 0.1 }), whole);
  assert.equal(drawn(5, { shape: 1, leaving: 1 }).length, 0);
});

test('the canvas holds everything the orbit can draw, whatever acts on it', () => {
  const box = orbitBox(C, W, H);
  assert.ok(box.w * box.h < W * H * 0.45, 'the canvas is well under half the window');
  for (const seconds of [0, 7, 61, 333, 2000, 86400]) {
    for (const live of [null, { shape: 1 }, { shape: 1, pointer: { x: C.cx, y: box.y + 20, s: 1 } }, { shape: 1, pointer: { x: C.cx + 60, y: box.y + box.h - 20, s: 1 }, leaving: 0.9 },
      { shape: 1, well: { x: C.cx - 100, y: C.cy + 200, s: 1 }, ripple: { x: C.cx, y: C.cy, age: 0.6 } }]) {
      for (const [x, y] of drawn(seconds, live)) {
        assert.ok(x >= box.x + 2 || fadeAt(x, y, C) === 0, `left of the canvas at ${seconds}: ${x}`);
        assert.ok(y >= box.y + 2 && y <= box.y + box.h - 2, `above or below the canvas at ${seconds}: ${y}`);
      }
    }
  }
});
