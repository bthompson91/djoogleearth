// Flicker probe v5 — mid-ground fbm aliasing baseline/verification.
// Hover at the Crown preset, ALT 18 m, heading west (gimbal level), sample
// the mid-ground band (rows 55-75%, the ground 50-250 m out) at full frame
// rate with readPixels, move the camera 1 cm forward, and report the
// per-pixel change. A properly filtered ground barely changes; an aliased
// procedural fbm re-rolls a large share of mid pixels.
// Run: node tools/tests/flicker-probe5.mjs
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('/home/hatch/workspace/whiteboard-audit/.browser-test/node_modules/playwright-core');
const SHELL = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const URL = 'http://127.0.0.1:8901/index.html';

// mid band: rows 55-75% (ground ~50-250 m out at ALT 18, level camera)
function analyze(a, b, y0f = 0.55, y1f = 0.75, x0f = 0.1, x1f = 0.9) {
  const { w, h } = a;
  const y0 = Math.floor(h * y0f), y1 = Math.floor(h * y1f);
  const x0 = Math.floor(w * x0f), x1 = Math.floor(w * x1f);
  let tot = 0, changed = 0, sumD = 0, maxD = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * w + x) * 4;
    const d = Math.abs(a.px[i] - b.px[i]) + Math.abs(a.px[i + 1] - b.px[i + 1]) + Math.abs(a.px[i + 2] - b.px[i + 2]);
    tot++; sumD += d; if (d > maxD) maxD = d;
    if (d > 20) changed++;
  }
  return { changedPct: +(100 * changed / tot).toFixed(2), meanD: +(sumD / tot).toFixed(2), maxD, total: tot };
}

const browser = await chromium.launch({ executablePath: SHELL, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 640, height: 400 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message.split('\n')[0]));
await page.goto(URL, { waitUntil: 'load', timeout: 30000 });
await page.waitForSelector('#startCard .card', { timeout: 15000 });
console.log('version:', await page.evaluate(() => window.__dje.version));
await page.click('#btnStartFree');
await page.evaluate(() => { window.__dje.recenter(-37.825002, 144.95777, 'Crown Melbourne'); });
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

async function moveTest(tag, dx, dz) {
  const a = await grab();
  await page.evaluate(([mx, mz]) => { const d = window.__dje.drone; d.x += mx; d.z += mz; }, [dx, dz]);
  await page.waitForTimeout(1500);
  const b = await grab();
  const r = analyze(a, b);
  console.log(`${tag}: mid band changed=${r.changedPct}% meanD=${r.meanD} maxD=${r.maxD} (n=${r.total})`);
  return r;
}

// hover: ALT 18, heading west (-90 deg), level gimbal, zero velocity
await page.evaluate(() => {
  const d = window.__dje.drone;
  d.state = 'flying'; d.y = 18; d.heading = -Math.PI / 2; d.gimbal = 0;
  d.vx = 0; d.vz = 0; d.vy = 0; d.x = 0; d.z = 0;
});
await page.waitForTimeout(2000);
// static control: two grabs with no move must be identical
{
  const a = await grab();
  await page.waitForTimeout(1500);
  const b = await grab();
  console.log('static control:', JSON.stringify(analyze(a, b)));
}
// 1 cm forward (west, the view direction)
await moveTest('1cm fwd', -0.01, 0);
// 10 cm forward
await moveTest('10cm fwd', -0.10, 0);
console.log('page errors:', errors);
await browser.close();
