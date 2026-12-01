// Flicker probe v3 — elevated look-forward pose (y=30, gimbal -45), where
// the distant ground fills the frame. Sensitive metric (delta > 45, neighbours
// < 15) plus a gross changed-fraction, so even low-contrast park-vs-ground
// flicker would show. Conditions: base, near=1.0, opaque-flip.
// Run: node tools/tests/flicker-probe3.mjs
import { createRequire } from 'module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('/home/hatch/workspace/whiteboard-audit/.browser-test/node_modules/playwright-core');
const SHELL = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const URL = 'http://127.0.0.1:8901/index.html';

function analyze(a, b, y0f, y1f) {
  const { w, h } = a;
  const y0 = Math.floor(h * y0f), y1 = Math.floor(h * y1f);
  let n = 0, tot = 0, changed = 0;
  const d = (x, y) => {
    const i = (y * w + x) * 4;
    return Math.abs(a.px[i] - b.px[i]) + Math.abs(a.px[i + 1] - b.px[i + 1]) + Math.abs(a.px[i + 2] - b.px[i + 2]);
  };
  for (let y = y0 + 1; y < y1 - 1; y++) for (let x = 1; x < w - 1; x++) {
    tot++;
    const dd = d(x, y);
    if (dd > 25) changed++;
    if (dd > 45 && d(x - 1, y) < 15 && d(x + 1, y) < 15 && d(x, y - 1) < 15 && d(x, y + 1) < 15) n++;
  }
  return { speckle: n, changed, total: tot, specklePct: (100 * n / tot).toFixed(3), changedPct: (100 * changed / tot).toFixed(2) };
}

const browser = await chromium.launch({ executablePath: SHELL, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 640, height: 400 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message.split('\n')[0]));
await page.goto(URL, { waitUntil: 'load', timeout: 30000 });
await page.waitForSelector('#startCard .card', { timeout: 15000 });
await page.click('#btnStartFree');
await page.evaluate(() => { window.__dje.recenter(-37.813511, 144.96291, 'CBD'); });
for (let i = 0; i < 40; i++) {
  if (await page.evaluate(() => window.__dje.cells.size) >= 20) break;
  await page.waitForTimeout(500);
}
await page.waitForTimeout(3000);
console.log('cells:', await page.evaluate(() => window.__dje.cells.size));

async function grab() {
  const b64 = await page.evaluate(() => new Promise(res => {
    requestAnimationFrame(() => {
      const cv = document.querySelector('#scene canvas');
      const gl = cv.getContext('webgl2') || cv.getContext('webgl');
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      const px = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const out = new Uint8Array(w * h * 4);
      for (let y = 0; y < h; y++) out.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
      let s = '';
      for (let i = 0; i < out.length; i += 8192) s += String.fromCharCode.apply(null, out.subarray(i, i + 8192));
      res({ w, h, b64: btoa(s) });
    });
  }));
  return { w: b64.w, h: b64.h, px: Buffer.from(b64.b64, 'base64') };
}

async function measure(tag, y0f, y1f) {
  const s0 = await grab();
  await page.waitForTimeout(1200);
  const s1 = await grab();
  await page.evaluate(() => { window.__dje.drone.z -= 0.5; });
  await page.waitForTimeout(1200);
  const s2 = await grab();
  const ctrl = analyze(s0, s1, y0f, y1f);
  const m1 = analyze(s1, s2, y0f, y1f);
  console.log(`${tag} control: speckle=${ctrl.speckle} changed=${ctrl.changedPct}% | moved: speckle=${m1.speckle} changed=${m1.changedPct}%`);
  return s1;
}

// high pose: 30 m, gimbal -45, heading north. Band 15-95% is all ground.
await page.evaluate(() => { const d = window.__dje.drone; d.y = 30; d.heading = 0; d.gimbal = -45; d.x = 0; d.z = 0; });
await page.waitForTimeout(1200);
const first = await grab();
{
  const { w, h, px } = first;
  const rgb = Buffer.alloc(w * h * 3);
  for (let i = 0; i < w * h; i++) { rgb[i * 3] = px[i * 4]; rgb[i * 3 + 1] = px[i * 4 + 1]; rgb[i * 3 + 2] = px[i * 4 + 2]; }
  fs.writeFileSync('/tmp/dje-v13/flick3-high-base.ppm', Buffer.concat([Buffer.from(`P6\n${w} ${h}\n255\n`), rgb]));
}
await measure('high/base', 0.15, 0.95);
await page.evaluate(() => { const c = window.__dje.camera; c.near = 1.0; c.updateProjectionMatrix(); });
await measure('high/near10', 0.15, 0.95);
await page.evaluate(() => { const c = window.__dje.camera; c.near = 0.1; c.updateProjectionMatrix();
  let n = 0; window.__dje.scene.traverse(o => { const m = o.material; if (m && m.userData && m.userData.isCellClone && m.transparent) { m.transparent = false; m.opacity = 1; m.needsUpdate = true; n++; } }); return n; });
await measure('high/opaque', 0.15, 0.95);
console.log('page errors:', errors);
await browser.close();
