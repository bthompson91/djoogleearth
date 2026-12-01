// Flicker probe v2 — tight band on the distant ground only, with a static
// control (two grabs, no camera move) so animation (sky/water) doesn't read
// as flicker. A/B tests, all live in the page with no code change:
//   base   — as shipped (near 0.1, cell materials stay transparent)
//   near10 — camera.near 1.0 (10x depth precision)
//   opaque — cell materials flipped opaque after their fade (sort fix)
//   polyoff— polygonOffset on the ground plane (decal fix)
// Poses: low FPV (y=2, heading N) and elevated look-forward (y=30, gimbal -45).
// Run: node tools/tests/flicker-probe2.mjs
import { createRequire } from 'module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('/home/hatch/workspace/whiteboard-audit/.browser-test/node_modules/playwright-core');
const SHELL = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const URL = 'http://127.0.0.1:8901/index.html';

function speckle(a, b, y0f, y1f) {
  const { w, h } = a;
  const y0 = Math.floor(h * y0f), y1 = Math.floor(h * y1f);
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
function savePpm(shot, path) {
  const { w, h, px } = shot;
  const rgb = Buffer.alloc(w * h * 3);
  for (let i = 0; i < w * h; i++) { rgb[i * 3] = px[i * 4]; rgb[i * 3 + 1] = px[i * 4 + 1]; rgb[i * 3 + 2] = px[i * 4 + 2]; }
  fs.writeFileSync(path, Buffer.concat([Buffer.from(`P6\n${w} ${h}\n255\n`), rgb]));
}

async function measure(tag, y0f, y1f) {
  // static control: two grabs, camera untouched
  const s0 = await grab();
  await page.waitForTimeout(1200);
  const s1 = await grab();
  // moved: 0.5 m forward between grabs
  await page.evaluate(() => { window.__dje.drone.z -= 0.5; });
  await page.waitForTimeout(1200);
  const s2 = await grab();
  await page.evaluate(() => { window.__dje.drone.z -= 0.5; });
  await page.waitForTimeout(1200);
  const s3 = await grab();
  const ctrl = speckle(s0, s1, y0f, y1f);
  const m1 = speckle(s1, s2, y0f, y1f), m2 = speckle(s2, s3, y0f, y1f);
  console.log(`${tag} control(static): ${ctrl.speckle}/${ctrl.total} (${ctrl.pct}%)  moved 0->1: ${m1.speckle} (${m1.pct}%)  moved 1->2: ${m2.speckle} (${m2.pct}%)`);
  return s1;
}

const CONDITIONS = {
  base: `(()=>{ const c=window.__dje.camera; c.near=0.1; c.updateProjectionMatrix(); })()`,
  near10: `(()=>{ const c=window.__dje.camera; c.near=1.0; c.updateProjectionMatrix(); })()`,
  opaque: `(()=>{ let n=0; window.__dje.scene.traverse(o=>{ const m=o.material; if(m && m.userData && m.userData.isCellClone && m.transparent){ m.transparent=false; m.opacity=1; m.needsUpdate=true; n++; } }); return n; })()`,
  polyoff: `(()=>{ const m=window.__dje.groundMesh.material; m.polygonOffset=true; m.polygonOffsetFactor=1; m.polygonOffsetUnits=2; m.needsUpdate=true; return 1; })()`,
};

for (const [pose, setup, band] of [
  ['low-y2', `()=>{ const d=window.__dje.drone; d.y=2; d.heading=0; d.gimbal=0; d.x=0; d.z=0; }`, [0.46, 0.62]],
  ['high-y30', `()=>{ const d=window.__dje.drone; d.y=30; d.heading=0; d.gimbal=-45; d.x=0; d.z=0; }`, [0.20, 0.90]],
]) {
  console.log('--- pose', pose, '---');
  for (const [cond, js] of Object.entries(CONDITIONS)) {
    // reset to shipped state first, then apply this condition
    await page.evaluate(`(()=>{ const c=window.__dje.camera; c.near=0.1; c.updateProjectionMatrix();
      const g=window.__dje.groundMesh.material; g.polygonOffset=false; g.needsUpdate=true;
      window.__dje.scene.traverse(o=>{ const m=o.material; if(m && m.userData && m.userData.isCellClone && !m.transparent){ m.transparent=true; m.opacity=1; m.needsUpdate=true; } });
    })()`);
    await page.evaluate(setup);
    await page.waitForTimeout(1200);
    const r = await page.evaluate(js);
    await page.waitForTimeout(600);
    const shot = await measure(`${pose}/${cond}`, band[0], band[1]);
    if (cond === 'base') savePpm(shot, `/tmp/dje-v13/flick2-${pose}-base.ppm`);
  }
}
console.log('page errors:', errors);
await browser.close();
