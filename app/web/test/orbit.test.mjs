import test from 'node:test';
import assert from 'node:assert/strict';
import { ORBIT, orbitModel, period, fadeAt, ringAngle, drawOrbit } from '../js/orbit.js';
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

test('rings turn in steps of a tenth of a second and come round after one period', () => {
  const ring = { period: 170 };
  assert.equal(ringAngle(ring, 0), 0);
  assert.equal(ringAngle(ring, 0.09), 0);
  assert.ok(ringAngle(ring, 0.1) > 0);
  assert.equal(ringAngle(ring, 0.1), ringAngle(ring, 0.19));
  assert.ok(Math.abs(ringAngle(ring, 85) - Math.PI) < 1e-9);
  assert.equal(ringAngle(ring, 170), 0);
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
