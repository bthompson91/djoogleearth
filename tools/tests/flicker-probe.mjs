// Flicker probe: does the vector ground shimmer between two nearby camera
// poses? Reads the WebGL back buffer in-page (right after the sim's render
// in the same frame, so it works with preserveDrawingBuffer=false) at drone
// z, z-0.5, z-1.0 (low FPV, looking across the ground) and counts isolated
// speckle pixels in the distant-ground band. Then repeats with
// camera.near raised live (0.1 -> 1.0) to test the depth-precision theory
// without touching the code.
// Run: node tools/tests/flicker-probe.mjs
import { createRequire } from 'module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('/home/hatch/workspace/whiteboard-audit/.browser-test/node_modules/playwright-core');
const SHELL = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const URL = 'http://127.0.0.1:8901/index.html';

// Speckle metric: pixels in the distant-ground band (rows 30%..65% from the
// top) whose colour jumps hard between two shots while all 4 neighbours
// barely move. Genuine camera motion shifts whole regions smoothly;
// z-fight flicker is isolated single-pixel flips.
function speckle(a, b) {
  const { w, h } = a;
  const y0 = Math.floor(h * 0.30), y1 = Math.floor(h * 0.65);
  let n = 0, tot = 0;
  const d = (x, y) => {
    const i = (y * w + x) * 4;
    return Math.abs(a.px[i] - b.px[i]) + Math.abs(a.px[i + 1] - b.px[i + 1]) + Math.abs(a.px[i + 2] - b.px[i + 2]);
  };
  for (let y = y0 + 1; y < y1 - 1; y++) for (let x = 1; x < w - 1; x++) {
    tot++;
    if (d(x, y) > 90 && d(x - 1, y) < 25 && d(x + 1, y) < 25 && d(x, y - 1) < 25 && d(x, y + 1) < 25) n++;
  }
  return { speckle: n, total: tot, pct: (100 * n / tot).toFixed(3) };
}

const browser = await chromium.launch({ executablePath: SHELL, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 640, height: 400 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message.split('\n')[0]));
await page.goto(URL, { waitUntil: 'load', timeout: 30000 });
await page.waitForSelector('#startCard .card', { timeout: 15000 });
await page.click('#btnStartFree');
// CBD preset area: dense roads/parks in view. Wait for the ring + fades.
await page.evaluate(() => { window.__dje.recenter(-37.813511, 144.96291, 'CBD'); });
for (let i = 0; i < 40; i++) {
  const n = await page.evaluate(() => window.__dje.cells.size);
  if (n >= 20) break;
  await page.waitForTimeout(500);
}
await page.waitForTimeout(3000); // fades (0.7 s) long done
console.log('cells:', await page.evaluate(() => window.__dje.cells.size),
  'near:', await page.evaluate(() => window.__dje.camera.near));

// read the back buffer in-page, right after the sim renders in this frame
async function grab() {
  const b64 = await page.evaluate(() => new Promise(res => {
    requestAnimationFrame(() => {
      const cv = document.querySelector('#scene canvas');
      const gl = cv.getContext('webgl2') || cv.getContext('webgl');
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      const px = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      // flip to top-down rows and drop alpha
      const out = new Uint8Array(w * h * 4);
      for (let y = 0; y < h; y++) out.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
      let s = '';
      for (let i = 0; i < out.length; i += 8192) s += String.fromCharCode.apply(null, out.subarray(i, i + 8192));
      res({ w, h, b64: btoa(s) });
    });
  }));
  return { w: b64.w, h: b64.h, px: Buffer.from(b64.b64, 'base64') };
}

async function threeGrabs(tag) {
  await page.evaluate(() => { const d = window.__dje.drone; d.y = 2; d.heading = 0; d.x = 0; d.z = 0; });
  await page.waitForTimeout(1500);
  const shots = [];
  for (let i = 0; i < 3; i++) {
    shots.push(await grab());
    await page.evaluate(() => { window.__dje.drone.z -= 0.5; });
    await page.waitForTimeout(1500);
  }
  // save shot 0 as a PPM for eyeballing
  const s = shots[0];
  let ppm = `P6\n${s.w} ${s.h}\n255\n`;
  const rgb = Buffer.alloc(s.w * s.h * 3);
  for (let i = 0; i < s.w * s.h; i++) { rgb[i * 3] = s.px[i * 4]; rgb[i * 3 + 1] = s.px[i * 4 + 1]; rgb[i * 3 + 2] = s.px[i * 4 + 2]; }
  fs.writeFileSync(`/tmp/dje-v13/flick-${tag}-0.ppm`, Buffer.concat([Buffer.from(ppm), rgb]));
  const s01 = speckle(shots[0], shots[1]), s12 = speckle(shots[1], shots[2]);
  console.log(tag, 'speckle 0->1:', JSON.stringify(s01), ' 1->2:', JSON.stringify(s12));
  return { s01, s12 };
}

await threeGrabs('near01');
// test the theory live: 10x depth precision from near=1.0 (nothing renders
// closer than ~1.5 m: FPV camera sits 1.55 m above the ground when landed)
await page.evaluate(() => { const c = window.__dje.camera; c.near = 1.0; c.updateProjectionMatrix(); });
await threeGrabs('near10');
console.log('page errors:', errors);
await browser.close();
