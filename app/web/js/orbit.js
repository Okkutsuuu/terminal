// The Launchpad's orbit (DESIGN.md 12): eleven rings of short dashes on a tilted disc, each
// turning at its own pace, the inner ones faster, advancing ten times a second.
//
// It is drawn on a canvas. Through v0.1 it was an SVG with one CSS animation per ring, and WebKit
// redrew the whole masked picture for every step: about 80% of a processor core in its GPU
// process for as long as the Launchpad was in front (AUDIT-V0.1.md, A-04). Here a step is about
// 1,200 short strokes, and the fade towards the text column is worked out per dash.
export const ORBIT = { a0: 150, step: 38, rings: 11, tilt: -16, squash: 0.42, stepsPerSecond: 10 };

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/// Seconds for one turn of the ring with radius `a`: radius to the power 1.5, as real orbits do.
export const period = (a) => Math.round(170 * Math.pow(a / ORBIT.a0, 1.5));

/// Every dash of every ring. The same for a given palette each time: the seed is fixed.
/// A dash is [angle, radius, half its angular length, colour index, stroke width, opacity].
export function orbitModel(palette) {
  const rand = rng(11);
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
      dashes.push([th, rr, len / (2 * rr), ci, sw, op]);
    }
    rings.push({ a, period: period(a), dashes });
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

/// How far ring `ring` has turned after `seconds`, in radians. It moves in steps.
export function ringAngle(ring, seconds) {
  const steps = ring.period * ORBIT.stepsPerSecond;
  return (Math.floor(seconds * ORBIT.stepsPerSecond) % steps) / steps * 2 * Math.PI;
}

const LEVELS = 32;

/// Draw the orbit as it stands after `seconds`. `ctx` is scaled so one unit is one CSS pixel.
export function drawOrbit(ctx, rings, palette, c, W, H, seconds) {
  const tl = ORBIT.tilt * Math.PI / 180, ct = Math.cos(tl), st = Math.sin(tl);
  const lines = new Map(), dots = new Map();
  const put = (map, key) => { let l = map.get(key); if (!l) { l = []; map.set(key, l); } return l; };
  for (const ring of rings) {
    const turn = ringAngle(ring, seconds);
    for (const [th, rr, half, ci, sw, op] of ring.dashes) {
      const at = (ang) => {
        const x = rr * Math.cos(ang), y = rr * Math.sin(ang) * ORBIT.squash;
        return [c.cx + x * ct - y * st, c.cy + x * st + y * ct];
      };
      const [mx, my] = at(th + turn);
      if (mx < -8 || my < -8 || mx > W + 8 || my > H + 8) continue;
      const level = Math.round(op * fadeAt(mx, my, c) * LEVELS);
      if (level <= 0) continue;
      const key = `${ci}|${sw}|${level}`;
      if (half === 0) put(dots, key).push(mx, my);
      else { const [x0, y0] = at(th + turn - half), [x1, y1] = at(th + turn + half); put(lines, key).push(x0, y0, x1, y1); }
    }
  }
  ctx.clearRect(0, 0, W, H);
  ctx.lineCap = 'round';
  for (const [key, p] of lines) {
    const [ci, sw, level] = key.split('|');
    ctx.globalAlpha = level / LEVELS;
    ctx.strokeStyle = palette.cols[ci][0];
    ctx.lineWidth = Number(sw);
    ctx.beginPath();
    for (let i = 0; i < p.length; i += 4) { ctx.moveTo(p[i], p[i + 1]); ctx.lineTo(p[i + 2], p[i + 3]); }
    ctx.stroke();
  }
  for (const [key, p] of dots) {
    const [ci, sw, level] = key.split('|');
    const r = Number(sw) / 2;
    ctx.globalAlpha = level / LEVELS;
    ctx.fillStyle = palette.cols[ci][0];
    ctx.beginPath();
    for (let i = 0; i < p.length; i += 2) { ctx.moveTo(p[i] + r, p[i + 1]); ctx.arc(p[i], p[i + 1], r, 0, 2 * Math.PI); }
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/// The canvas and its clock. One is kept for the life of the page, so the orbit carries on from
/// where it was when the Launchpad comes back.
export class OrbitView {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'orbit';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.key = '';
    this.moving = false;
    this.timer = 0;
    this.frame = 0;
    this.steps = 0;   // how many times it has been drawn, for the self-test
  }

  /// Size, palette and place; `moving` is false under reduced motion and when the window is not
  /// in front, and the orbit then stands still.
  show({ palette, name, W, H, c, moving }) {
    const dpr = window.devicePixelRatio || 1;
    const key = `${name}|${W}|${H}|${c.cx}|${c.cy}|${dpr}`;
    if (key !== this.key) {
      this.key = key;
      this.rings = orbitModel(palette);
      Object.assign(this, { palette, W, H, c, dpr });
      this.canvas.width = Math.round(W * dpr);
      this.canvas.height = Math.round(H * dpr);
      this.canvas.style.width = W + 'px';
      this.canvas.style.height = H + 'px';
    }
    this.moving = moving;
    this.stop();
    this.draw();
    if (moving) this.wait();
  }

  draw() {
    const ctx = this.canvas.getContext('2d');
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    drawOrbit(ctx, this.rings, this.palette, this.c, this.W, this.H, this.moving ? performance.now() / 1000 : 0);
    this.steps++;
  }

  /// Sleep until the next tenth of a second, then draw with the display. WebKit holds animation
  /// frames while the window is covered, so nothing is drawn that nobody can see.
  wait() {
    const step = 1000 / ORBIT.stepsPerSecond;
    this.timer = setTimeout(() => {
      this.timer = 0;
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        if (!this.moving || !this.canvas.isConnected) return;
        this.draw();
        this.wait();
      });
    }, step - (performance.now() % step) + 1);
  }

  stop() {
    clearTimeout(this.timer);
    cancelAnimationFrame(this.frame);
    this.timer = 0;
    this.frame = 0;
  }
}
