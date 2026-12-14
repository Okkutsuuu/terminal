// The Launchpad's orbit (DESIGN.md 12, Orbital Motion): eleven rings of short dashes on a tilted
// disc. Every dash keeps its own pace by its own distance from the centre, each ring is a little
// off round and swings slowly about, and a slow ripple runs along it. The dashes give way to the
// pointer, gather at the agent it rests on, and a ripple leaves an agent that is picked.
//
// It is drawn on a canvas. Through v0.1 it was an SVG with one CSS animation per ring, and WebKit
// redrew the whole masked picture for every step: about 80% of a processor core in its GPU
// process for as long as the Launchpad was in front (AUDIT-V0.1.md, A-04). So the cost has rules:
// left alone it is drawn ten times a second, as before; it is drawn with the display only while
// something is answering the pointer or arriving, and goes back as soon as that has settled; the
// canvas covers the orbit and not the window; and a still orbit is drawn once.
export const ORBIT = {
  a0: 150, step: 38, rings: 11, tilt: -16, squash: 0.42,
  calm: 10,     // drawings a second when left alone
  lively: 60,   // the most drawings a second while something is answering
  reach: 130,   // how near the pointer a dash is moved, in points
  push: 16,     // how far it is moved aside at most
  swirl: 6,     // and how far along, so the dashes flow round the pointer
  rest: 1.6,    // seconds a resting pointer holds the dashes apart before they close in again
  well: 150,    // how near an agent's pill the dashes gather
  ripple: 0.9,  // seconds a ripple takes to cross the orbit
  settle: 0.9,  // seconds the orbit takes to arrive
};

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/// Seconds for one turn at radius `a`: radius to the power 1.5, as real orbits do.
export const period = (a) => Math.round(170 * Math.pow(a / ORBIT.a0, 1.5));

const WIDTHS = [2, 3, 2.2, 3.1];

/// Every dash of every ring. The same for a given palette each time: the seeds are fixed.
/// A dash is [angle, radius, half its angular length, colour index, stroke width, opacity,
/// pace against its ring, cos and sin of the half length, index of the width].
/// A ring also has how far off round it is (`e`), where its near point starts and how fast that
/// swings about (`peri`, `drift`), and its ripple (`lobes`, `amp`, `pace`, `phase`).
export function orbitModel(palette) {
  const rand = rng(11), more = rng(29);
  const cols = palette.cols;
  const rings = [];
  for (let k = 0; k < ORBIT.rings; k++) {
    const a = ORBIT.a0 + k * ORBIT.step;
    const n = Math.round(2 * Math.PI * a / 16);
    const fade = 1 - k * 0.05;
    const dashes = [];
    for (let i = 0; i < n; i++) {
      if (rand() < 0.16) continue;
      const th = (i + rand() * 0.8) / n * 2 * Math.PI;
      const rr = a + (rand() - 0.5) * 16;
      let u = rand(), ci = cols.length - 1, acc = 0;
      for (let j = 0; j < cols.length; j++) { acc += cols[j][1]; if (u <= acc) { ci = j; break; } }
      const speck = ci >= 4;
      const len = speck ? 0 : 3 + rand() * 9;
      const sw = speck ? (rand() < 0.5 ? 2 : 3) : (rand() < 0.55 ? 2.2 : 3.1);
      const op = Math.round((speck ? 0.55 : 0.95) * fade * palette.alpha * 100) / 100;
      const half = len / (2 * rr);
      dashes.push([th, rr, half, ci, sw, op, Math.pow(rr / a, -1.5), Math.cos(half), Math.sin(half), WIDTHS.indexOf(sw)]);
    }
    rings.push({
      a, period: period(a), dashes,
      e: 0.012 + more() * 0.03,
      peri: more() * 2 * Math.PI,
      drift: (more() < 0.5 ? -1 : 1) * 2 * Math.PI / (240 + more() * 360),
      lobes: 2 + Math.floor(more() * 2),
      amp: 1.5 + more() * 2.5 + k * 0.15,
      pace: (more() < 0.5 ? -1 : 1) * 2 * Math.PI / (14 + more() * 16),
      phase: more() * 2 * Math.PI,
    });
  }
  return rings;
}

/// How much of the orbit shows at a point: it fades out towards the column of text on the left
/// and is dimmed towards the top of the window. `c` is the orbit's centre.
export function fadeAt(x, y, c) {
  const x0 = c.cx - 458, x1 = c.cx - 152, y1 = c.cy + 70, top = 0.62;
  const fx = Math.min(1, Math.max(0, (x - x0) / (x1 - x0)));
  const fy = y >= y1 ? 0 : top * (1 - Math.max(0, y) / y1);
  return fx * (1 - fy);
}

/// How far ring `ring` has turned after `seconds`, in radians.
export const ringAngle = (ring, seconds) => seconds / ring.period * 2 * Math.PI;

/// The part of the window the orbit can reach: the canvas is this large and no larger.
export function orbitBox(c, W, H) {
  const x = Math.max(0, Math.floor(c.cx - 462)), y = Math.max(0, Math.floor(c.cy - 312));
  return { x, y, w: Math.max(1, W - x), h: Math.max(1, Math.min(H, Math.ceil(c.cy + 312)) - y) };
}

const LEVELS = 32;
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - (1 - t) * (1 - t) * (1 - t));
const buckets = [];
const used = [];

/// Draw the orbit as it stands after `seconds`. `ctx` is scaled so one unit is one CSS pixel and
/// its origin is the window's. `live` is what is acting on it just now, all of it optional:
///   shape    0 to 1: how much of each ring's own shape and ripple shows (0 is the still orbit)
///   pointer  { x, y, s }: where the pointer is felt and how strongly, 0 to 1
///   well     { x, y, s }: the agent the dashes gather at
///   ripple   { x, y, age }: a ripple that left (x, y) `age` seconds ago
///   arrived  seconds since the orbit began to arrive
///   leaving  0 to 1: how far it has gone on its way out
/// With none of it, the picture is the still orbit of the approved design.
export function drawOrbit(ctx, rings, palette, c, W, H, seconds, live = null) {
  const tl = ORBIT.tilt * Math.PI / 180, ct = Math.cos(tl), st = Math.sin(tl);
  const shape0 = live && live.shape != null ? live.shape : 0;
  const ptr = live && live.pointer && live.pointer.s > 0.003 ? live.pointer : null;
  const well = live && live.well && live.well.s > 0.003 ? live.well : null;
  const rip = live && live.ripple && live.ripple.age < ORBIT.ripple ? live.ripple : null;
  const arrived = live && live.arrived != null ? live.arrived : null;
  const leaving = live && live.leaving ? live.leaving : 0;
  const R2 = ORBIT.reach * ORBIT.reach, G2 = ORBIT.well * ORBIT.well;
  const front = rip ? 40 + 560 * ease(rip.age / ORBIT.ripple) : 0;
  const fading = rip ? 1 - rip.age / ORBIT.ripple : 0;
  used.length = 0;

  for (let k = 0; k < rings.length; k++) {
    const ring = rings[k];
    // Arriving: the rings open out one after another, from the inside.
    const come = arrived == null ? 1 : ease((arrived - k * 0.035) / (ORBIT.settle - 0.35));
    if (come <= 0) continue;
    const shape = shape0 * come;
    const grow = (0.93 + 0.07 * come) * (1 + 0.08 * leaving);
    const show = come * (1 - leaving);
    const turn = ringAngle(ring, seconds);
    const e = ring.e * shape, near = ring.peri + ring.drift * seconds;
    const amp = ring.amp * shape, wave = ring.phase - ring.pace * seconds;
    const dashes = ring.dashes;
    for (let i = 0; i < dashes.length; i++) {
      const d = dashes[i];
      // Where it is on its ring: a little ahead of its mean place near the ring's near point
      // and a little behind far from it, and nearer the centre there.
      const m = d[0] + turn * d[6];
      const off = m - near;
      const nu = m + 2 * e * Math.sin(off);
      const r = d[1] * (1 - e * Math.cos(off)) * grow;
      const lift = amp === 0 ? 0 : amp * Math.sin(ring.lobes * nu + wave);
      const cn = Math.cos(nu), sn = Math.sin(nu);
      const px = r * cn, py = r * sn * ORBIT.squash - lift;
      let x = c.cx + px * ct - py * st, y = c.cy + px * st + py * ct;
      if (x < -24 || y < -24 || x > W + 24 || y > H + 24) continue;

      let ox = 0, oy = 0, glow = 0;
      if (ptr) {
        const dx = x - ptr.x, dy = y - ptr.y, d2 = dx * dx + dy * dy;
        if (d2 < R2) {
          let f = 1 - d2 / R2; f = f * f * ptr.s;
          const inv = 1 / Math.sqrt(d2 + 1);
          ox += (dx * ORBIT.push - dy * ORBIT.swirl) * inv * f;
          oy += (dy * ORBIT.push + dx * ORBIT.swirl) * inv * f;
          glow += 0.5 * f;
        }
      }
      if (well) {
        const dx = well.x - x, dy = well.y - y, d2 = dx * dx + dy * dy;
        if (d2 < G2) {
          let f = 1 - d2 / G2; f = f * f * well.s;
          ox += dx * 0.2 * f; oy += dy * 0.2 * f;
          glow += 0.7 * f;
        }
      }
      if (rip) {
        // Measured as if on the disc, so the ripple lies on it and is not a circle on the glass.
        const dx = x - rip.x, dy = (y - rip.y) / 0.6, dist = Math.sqrt(dx * dx + dy * dy) + 0.001;
        const g = (dist - front) / 46, f = Math.exp(-g * g) * fading;
        if (f > 0.01) { ox += dx / dist * 7 * f; oy += (y - rip.y) / dist * 7 * f; glow += 0.9 * f; }
      }
      x += ox; y += oy;

      const base = d[5] * fadeAt(x, y, c) * show;
      const level = Math.min(LEVELS, Math.round(base * (1 + glow) * LEVELS));
      if (level <= 0) continue;
      const key = (d[3] * 4 + d[9]) * (LEVELS + 1) + level;
      let b = buckets[key];
      if (!b) b = buckets[key] = { ci: d[3], sw: d[4], level, dot: d[2] === 0, p: [] };
      if (b.p.length === 0) used.push(b);
      if (b.dot) b.p.push(x, y);
      else {
        // The two ends of the dash: the same place on the ring, half its length either way.
        const ch = d[7], sh = d[8];
        const c0 = cn * ch + sn * sh, s0 = sn * ch - cn * sh, c1 = cn * ch - sn * sh, s1 = sn * ch + cn * sh;
        const ax = r * c0, ay = r * s0 * ORBIT.squash - lift, bx = r * c1, by = r * s1 * ORBIT.squash - lift;
        b.p.push(c.cx + ax * ct - ay * st + ox, c.cy + ax * st + ay * ct + oy, c.cx + bx * ct - by * st + ox, c.cy + bx * st + by * ct + oy);
      }
    }
  }

  ctx.clearRect(0, 0, W, H);
  ctx.lineCap = 'round';
  for (const b of used) {
    const p = b.p;
    ctx.globalAlpha = b.level / LEVELS;
    if (b.dot) {
      const r = b.sw / 2;
      ctx.fillStyle = palette.cols[b.ci][0];
      ctx.beginPath();
      for (let i = 0; i < p.length; i += 2) { ctx.moveTo(p[i] + r, p[i + 1]); ctx.arc(p[i], p[i + 1], r, 0, 2 * Math.PI); }
      ctx.fill();
    } else {
      ctx.strokeStyle = palette.cols[b.ci][0];
      ctx.lineWidth = b.sw;
      ctx.beginPath();
      for (let i = 0; i < p.length; i += 4) { ctx.moveTo(p[i], p[i + 1]); ctx.lineTo(p[i + 2], p[i + 3]); }
      ctx.stroke();
    }
    p.length = 0;
  }
  ctx.globalAlpha = 1;
}

// Ease towards a value, and be there once the rest could not be seen: the last hundredths
// would otherwise keep the orbit drawing with the display for seconds.
const towards = (now, want, dt, seconds) => {
  const next = now + (want - now) * (1 - Math.exp(-dt / seconds));
  return Math.abs(want - next) < 0.02 ? want : next;
};
const glide = (now, want, dt, seconds) => now + (want - now) * (1 - Math.exp(-dt / seconds));

/// The canvas and its clock. One is kept for the life of the page, so the orbit carries on from
/// where it was when the Launchpad comes back.
export class OrbitView {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'orbit';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.key = '';
    this.moving = false;
    this.answering = false;
    this.timer = 0;
    this.frame = 0;
    this.t = 0;          // the orbit's own seconds: they pass only while it moves
    this.last = 0;
    this.ptr = { x: 0, y: 0, tx: 0, ty: 0, s: 0, over: false, at: 0 };
    this.at = { x: 0, y: 0, s: 0, on: false };
    this.rip = null;
    this.arrivedAt = 0;
    this.leftAt = 0;
    // For the tests and the measurements: drawings so far, how many of them were with the
    // display, and what one costs in script time.
    this.steps = 0;
    this.quick = 0;
    this.cost = 0;
    this.worst = 0;
  }

  /// Size, palette and place. `moving` is false under reduced motion and when the window is not
  /// in front: the orbit then stands still, as designed, and answers nothing. `arrive` lets it
  /// open out, for when the Launchpad has just come. With `answering` false it turns at its
  /// calm pace and nothing more (Low Power Mode): no pointer, no agents, no opening out.
  show({ palette, name, W, H, c, moving, arrive = false, answering = true }) {
    const dpr = window.devicePixelRatio || 1;
    const key = `${name}|${W}|${H}|${c.cx}|${c.cy}|${dpr}`;
    if (key !== this.key) {
      this.key = key;
      this.rings = orbitModel(palette);
      const box = orbitBox(c, W, H);
      Object.assign(this, { palette, W, H, c, dpr, box });
      this.canvas.width = Math.round(box.w * dpr);
      this.canvas.height = Math.round(box.h * dpr);
      Object.assign(this.canvas.style, { left: box.x + 'px', top: box.y + 'px', width: box.w + 'px', height: box.h + 'px' });
    }
    this.stop();
    this.moving = moving;
    this.answering = moving && answering;
    this.leftAt = 0;
    this.last = performance.now();
    if (!this.answering) { this.ptr.s = 0; this.ptr.over = false; this.at.s = 0; this.at.on = false; this.rip = null; this.arrivedAt = 0; }
    else if (arrive) this.arrivedAt = this.last;
    this.draw();
    if (moving) this.next();
  }

  /// The pointer is at (x, y) in the window. Felt only where the orbit is.
  pointer(x, y) {
    const b = this.box, p = this.ptr;
    if (!this.answering || !b) return;
    const over = x > b.x - ORBIT.reach && y > b.y - ORBIT.reach && y < b.y + b.h + ORBIT.reach;
    if (!over) { this.pointerOut(); return; }
    if (p.s < 0.02) { p.x = x; p.y = y; }
    p.tx = x; p.ty = y; p.over = true; p.at = performance.now();
    this.wake();
  }

  pointerOut() {
    if (!this.ptr.over) return;
    this.ptr.over = false;
    this.wake();
  }

  /// The dashes gather at (x, y): an agent's pill under the pointer or holding the focus.
  /// With no place, they let go.
  well(x, y) {
    if (!this.answering) return;
    if (x == null) this.at.on = false;
    else { if (this.at.s < 0.02) { this.at.x = x; this.at.y = y; } Object.assign(this.at, { x, y, on: true }); }
    this.wake();
  }

  /// A ripple leaves (x, y): an agent was picked.
  ripple(x, y) {
    if (!this.answering) return;
    this.rip = { x, y, at: performance.now() };
    this.wake();
  }

  /// The Launchpad is going: the orbit opens out and fades with it.
  leave() {
    if (!this.answering) return;
    this.leftAt = performance.now();
    this.wake();
  }

  /// True while something is still changing faster than the orbit's own slow turning.
  get lively() {
    const p = this.ptr, a = this.at, now = performance.now();
    const felt = p.over && now - p.at < ORBIT.rest * 1000 && !a.on ? 1 : 0;
    return felt !== p.s || (p.s > 0 && Math.abs(p.tx - p.x) + Math.abs(p.ty - p.y) > 0.3)
      || (a.on ? 1 : 0) !== a.s || !!this.rip || !!this.arrivedAt || !!this.leftAt;
  }

  advance(now) {
    const dt = Math.min(0.25, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.t += dt;
    const p = this.ptr, a = this.at;
    // An agent that holds the dashes has them to itself: the pointer on its pill pushes nothing.
    const felt = p.over && now - p.at < ORBIT.rest * 1000 && !a.on ? 1 : 0;
    p.s = towards(p.s, felt, dt, felt ? 0.12 : 0.3);
    p.x = glide(p.x, p.tx, dt, 0.08);
    p.y = glide(p.y, p.ty, dt, 0.08);
    a.s = towards(a.s, a.on ? 1 : 0, dt, a.on ? 0.16 : 0.28);
    if (this.rip && now - this.rip.at >= ORBIT.ripple * 1000) this.rip = null;
    if (this.arrivedAt && now - this.arrivedAt >= (ORBIT.settle + 0.1) * 1000) this.arrivedAt = 0;
  }

  draw() {
    const began = performance.now();
    const ctx = this.canvas.getContext('2d');
    const b = this.box;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, -b.x * this.dpr, -b.y * this.dpr);
    const live = this.moving ? {
      shape: 1,
      pointer: this.ptr,
      well: this.at,
      ripple: this.rip && { x: this.rip.x, y: this.rip.y, age: (began - this.rip.at) / 1000 },
      arrived: this.arrivedAt ? (began - this.arrivedAt) / 1000 : null,
      leaving: this.leftAt ? Math.min(1, (began - this.leftAt) / 180) : 0,
    } : null;
    drawOrbit(ctx, this.rings, this.palette, this.c, this.W, this.H, this.moving ? this.t : 0, live);
    this.steps++;
    const ms = performance.now() - began;
    this.cost = this.cost ? this.cost * 0.9 + ms * 0.1 : ms;
    if (ms > this.worst) this.worst = ms;
  }

  /// Wait for the next drawing. Left alone that is the next tenth of a second; while something
  /// is answering it is the display's next frame. WebKit holds animation frames while the window
  /// is covered, so nothing is drawn that nobody can see.
  next() {
    if (!this.moving) return;
    const turn = (now) => {
      this.frame = 0;
      if (!this.moving || !this.canvas.isConnected) return;
      // A display much faster than sixty frames a second is not followed frame for frame.
      if (now - this.last >= 700 / ORBIT.lively) { this.advance(now); this.draw(); if (this.timer === -1) this.quick++; }
      this.timer = 0;
      this.next();
    };
    if (this.lively) { this.timer = -1; this.frame = requestAnimationFrame(turn); return; }
    const step = 1000 / ORBIT.calm;
    this.timer = setTimeout(() => { this.timer = 0; this.frame = requestAnimationFrame(turn); }, step - (performance.now() % step) + 1);
  }

  /// Something changed: do not sit out the rest of a tenth of a second.
  wake() {
    if (!this.moving || this.timer <= 0) return;
    clearTimeout(this.timer);
    this.timer = 0;
    this.next();
  }

  stop() {
    if (this.timer > 0) clearTimeout(this.timer);
    cancelAnimationFrame(this.frame);
    this.timer = 0;
    this.frame = 0;
  }

  /// Not on the page any more: it stands still and answers nothing until it is shown again.
  rest() {
    this.stop();
    this.moving = false;
    this.answering = false;
  }
}
