'use strict';
// Drawn pictures: the Launchpad orbit and the two stand-in video stills.
const { rng, r1, r2 } = require('./lib');

// ---------- Launchpad orbit ----------
// Eleven rings of small dashes on a tilted disc. Each ring turns at its own
// speed, inner rings faster (period grows with radius^1.5, as real orbits do).
const ORBIT = { a0: 150, step: 38, rings: 11, tilt: -16, squash: 0.42 };

function orbitPoint(c, a, deg) {
  const th = deg * Math.PI / 180, tl = ORBIT.tilt * Math.PI / 180;
  const x = a * Math.cos(th), y = a * Math.sin(th) * ORBIT.squash;
  return [r1(c.cx + x * Math.cos(tl) - y * Math.sin(tl)), r1(c.cy + x * Math.sin(tl) + y * Math.cos(tl))];
}

function orbitField(t, c, o = {}) {
  const rand = rng(o.seed || 11);
  const cols = t.orbit.cols;
  let rings = '';
  for (let k = 0; k < ORBIT.rings; k++) {
    const a = ORBIT.a0 + k * ORBIT.step;
    const n = Math.round(2 * Math.PI * a / 16);
    const buckets = new Map();
    for (let i = 0; i < n; i++) {
      if (rand() < 0.16) continue;
      const th = (i + rand() * 0.8) / n * 2 * Math.PI;
      const rr = a + (rand() - 0.5) * 16;
      let u = rand(), ci = cols.length - 1, acc = 0;
      for (let j = 0; j < cols.length; j++) { acc += cols[j][1]; if (u <= acc) { ci = j; break; } }
      const speck = ci >= 4;
      const len = speck ? 0.01 : 3 + rand() * 9;
      const sw = speck ? (rand() < 0.5 ? 2 : 3) : (rand() < 0.55 ? 2.2 : 3.1);
      const d = len / (2 * rr);
      const p = (ang) => `${r1(rr * Math.cos(ang))} ${r1(rr * Math.sin(ang))}`;
      const key = `${ci}|${sw}`;
      buckets.set(key, (buckets.get(key) || '') + `M${p(th - d)}L${p(th + d)}`);
    }
    const fade = 1 - k * 0.05;
    let paths = '';
    for (const [key, d] of buckets) {
      const [ci, sw] = key.split('|');
      const speck = Number(ci) >= 4;
      const op = r2((speck ? 0.55 : 0.95) * fade * t.orbit.alpha);
      paths += `<path d="${d}" stroke="${cols[ci][0]}" stroke-width="${sw}" stroke-linecap="round" vector-effect="non-scaling-stroke" opacity="${op}"></path>`;
    }
    const T = Math.round(170 * Math.pow(a / ORBIT.a0, 1.5));
    rings += `<g class="zg-m" style="animation: zg-spin ${T}s steps(${T * 10}) infinite">${paths}</g>`;
  }
  const disc = `<g transform="translate(${c.cx} ${c.cy}) rotate(${ORBIT.tilt}) scale(1 ${ORBIT.squash})">${rings}</g>`;
  // The disc fades out toward the text column and the top bar. The fade is a mask that
  // stays still while the rings turn under it. It belongs to the drawing: gradient boxes laid
  // over the SVG left dark patches in the design canvas viewer, a masked drawing does not.
  const id = o.uid;
  const fade = o.fade && id
    ? `<defs><linearGradient id="${id}-fx" gradientUnits="userSpaceOnUse" x1="${o.fade.x0}" y1="0" x2="${o.fade.x1}" y2="0"><stop offset="0" stop-color="#000000"></stop><stop offset="1" stop-color="#FFFFFF"></stop></linearGradient><linearGradient id="${id}-fy" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${o.fade.y1}"><stop offset="0" stop-color="#000000" stop-opacity="${o.fade.top}"></stop><stop offset="1" stop-color="#000000" stop-opacity="0"></stop></linearGradient><mask id="${id}-fade" maskUnits="userSpaceOnUse" x="0" y="0" width="1440" height="900"><rect width="1440" height="900" fill="url(#${id}-fx)"></rect><rect width="1440" height="900" fill="url(#${id}-fy)"></rect></mask></defs><g mask="url(#${id}-fade)">${disc}</g>`
    : disc;
  return `<svg aria-hidden="true" width="1440" height="900" viewBox="0 0 1440 900" fill="none" style="position: absolute; left: 0; top: 0; pointer-events: none">${fade}</svg>`;
}

// ---------- stills ----------
// Original drawings that stand in for whatever the site is playing. They are
// pictures of a video, never a copy of a site's own interface.
function ridgePath(rand, w, h, base, amp) {
  const p1 = rand() * 6.28, p2 = rand() * 6.28, p3 = rand() * 6.28;
  const f1 = 0.006 + rand() * 0.004, f2 = 0.017 + rand() * 0.008, f3 = 0.05 + rand() * 0.02;
  let d = `M0 ${h}`;
  for (let x = 0; x <= w; x += 8) {
    const y = base - amp * (0.55 * Math.sin(x * f1 + p1) + 0.3 * Math.sin(x * f2 + p2) + 0.08 * Math.sin(x * f3 + p3)) - amp * 0.5 * Math.abs(Math.sin(x * f1 * 1.7 + p2));
    d += `L${x} ${r1(y)}`;
  }
  return d + `L${w} ${h}Z`;
}

function stillRidge(uid, w, h) {
  const rand = rng(31);
  const VW = 560, VH = 315;
  let stars = '';
  for (let i = 0; i < 54; i++) {
    const x = rand() * VW, y = rand() * VH * 0.56;
    if (Math.hypot(x - 398, y - 88) < 60) continue;
    stars += `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r2(0.5 + rand() * 0.7)}" fill="#F4F1E8" opacity="${r2(0.3 + rand() * 0.6)}"></circle>`;
  }
  const layers = [[176, 26, '#7384B8'], [202, 30, '#586A9D'], [228, 28, '#3E5082'], [256, 24, '#283865'], [288, 20, '#121A33']];
  const ridges = layers.map(([b, a, c]) => `<path d="${ridgePath(rand, VW, VH, b, a)}" fill="${c}"></path>`).join('');
  return `<svg role="img" aria-label="Video still: moonlit ridges above cloud" width="${w}" height="${h}" viewBox="0 0 ${VW} ${VH}" preserveAspectRatio="xMidYMid slice" style="display: block"><defs><linearGradient id="${uid}-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#131A33"></stop><stop offset="0.45" stop-color="#25356A"></stop><stop offset="0.8" stop-color="#6072AB"></stop><stop offset="1" stop-color="#B9B4CF"></stop></linearGradient></defs><rect width="${VW}" height="${VH}" fill="url(#${uid}-sky)"></rect>${stars}<circle cx="398" cy="88" r="78" fill="#F4F1E8" opacity="0.04"></circle><circle cx="398" cy="88" r="48" fill="#F4F1E8" opacity="0.07"></circle><circle cx="398" cy="88" r="24" fill="#F4F1E8"></circle>${ridges}<rect y="196" width="${VW}" height="44" fill="#B9B4CF" opacity="0.08"></rect></svg>`;
}

function stillTrails(uid, w, h) {
  const rand = rng(77);
  const VW = 360, VH = 640, cx = 236, cy = 214;
  const tones = ['#F4F1E8', '#A7B7DF', '#A9C9BA', '#F4F1E8', '#A7B7DF', '#E8C9B0'];
  let arcs = '';
  for (let i = 0; i < 132; i++) {
    const r = 7 + i * 4.3 + rand() * 3;
    const count = r > 120 ? 2 : 1;
    for (let j = 0; j < count; j++) {
      const circ = 2 * Math.PI * r, arc = circ * (34 / 360);
      arcs += `<circle cx="${cx}" cy="${cy}" r="${r1(r + j * 1.9)}" stroke="${tones[Math.floor(rand() * tones.length)]}" stroke-width="${r2(0.6 + rand() * 0.9)}" stroke-linecap="round" stroke-dasharray="${r1(arc)} ${r1(circ)}" transform="rotate(${Math.round(rand() * 360)} ${cx} ${cy})" opacity="${r2(0.3 + rand() * 0.65)}"></circle>`;
    }
  }
  let pines = '';
  for (let i = 0; i < 26; i++) {
    const x = rand() * VW, base = 574 + Math.sin(x * 0.02 + 1) * 10 + rand() * 6, ht = 22 + rand() * 40, hw = ht * 0.2;
    pines += `<path d="M${r1(x)} ${r1(base - ht)}L${r1(x + hw)} ${r1(base)}L${r1(x - hw)} ${r1(base)}Z" fill="#090E1E"></path>`;
  }
  return `<svg role="img" aria-label="Video still: star trails over a pine ridge" width="${w}" height="${h}" viewBox="0 0 ${VW} ${VH}" preserveAspectRatio="xMidYMid slice" style="display: block"><defs><linearGradient id="${uid}-night" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0C1226"></stop><stop offset="0.62" stop-color="#1A2952"></stop><stop offset="1" stop-color="#3B4D84"></stop></linearGradient></defs><rect width="${VW}" height="${VH}" fill="url(#${uid}-night)"></rect><g fill="none">${arcs}</g><circle cx="${cx}" cy="${cy}" r="1.6" fill="#F4F1E8"></circle><path d="${ridgePath(rand, VW, VH, 560, 22)}" fill="#17223F"></path>${pines}<path d="${ridgePath(rand, VW, VH, 600, 14)}" fill="#090E1E"></path></svg>`;
}

module.exports = { ORBIT, orbitPoint, orbitField, stillRidge, stillTrails };
