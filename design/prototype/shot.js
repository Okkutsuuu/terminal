'use strict';
// Screenshots every generated page. Motion is frozen (reduced motion), so the stills are repeatable.
//   node shot.js <pagesDir> <outDir> [scale] [name-filter]
// Needs Playwright with a Chromium it can launch.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

(async () => {
  const dir = process.argv[2], out = process.argv[3];
  if (!dir || !out) { console.error('usage: node shot.js <pagesDir> <outDir> [scale] [name-filter]'); process.exit(1); }
  const scale = Number(process.argv[4] || 1);
  const filter = process.argv[5] || '';
  fs.mkdirSync(out, { recursive: true });
  const files = JSON.parse(fs.readFileSync(path.join(dir, 'zg-manifest.json'), 'utf8')).filter((f) => f.file.includes(filter));
  const browser = await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined });
  const errors = [];
  for (const f of files) {
    const ctx = await browser.newContext({ viewport: { width: f.w, height: f.h }, deviceScaleFactor: scale, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    // a canvas artboard asks for the canvas runtime, which is not here and is not needed for a still
    page.on('requestfailed', (r) => { if (!r.url().includes('support.js')) errors.push(`${f.file}: ${r.url()} ${r.failure() && r.failure().errorText}`); });
    await page.goto('file://' + path.resolve(dir, f.file));
    // only the window is pictured: no backdrop, no outer shadow, clear corners
    await page.addStyleTag({ content: 'html { background: transparent !important; } .zg-window { box-shadow: none !important; }' });
    // wait for every face, then for two frames, so no text is caught mid-swap
    await page.evaluate(async () => { await document.fonts.ready; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); });
    await page.waitForTimeout(400);
    const fonts = await page.evaluate(() => [...document.fonts].filter((x) => x.status === 'loaded').map((x) => `${x.family} ${x.weight}`));
    await page.screenshot({ path: path.join(out, f.file.replace(/(\.dc)?\.html$/, '.png')), omitBackground: true });
    console.log(f.file, 'fonts:', [...new Set(fonts)].sort().join(', '));
    await ctx.close();
  }
  if (errors.length) console.log('FAILED REQUESTS\n' + errors.join('\n'));
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})();
