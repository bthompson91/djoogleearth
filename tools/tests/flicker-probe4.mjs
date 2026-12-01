// Flicker probe v4 — aliasing test. Move the camera by a SUB-PIXEL amount
// (0.05 m): a properly resolved texture barely changes anywhere, while an
// undersampled procedural noise re-samples completely in the far band.
// A/B: as-shipped textured materials vs flat replacements (noise off).
// Metric: changed% (delta > 25) in the far band only, where parallax from a
// 0.05 m move is far below a pixel.
// Run: node tools/tests/flicker-probe4.mjs
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('/home/hatch/workspace/whiteboard-audit/.browser-test/node_modules/playwright-core');
const SHELL = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const URL = 'http://127.0.0.1:8901/index.html';

function analyze(a, b, y0f, y1f) {
  const { w, h } = a;
  const y0 = Math.floor(h * y0f), y1 = Math.floor(h * y1f);
  let tot = 0, changed = 0, strong = 0;
  for (let y = y0; y < y1; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const d = Math.abs(a.px[i] - b.px[i]) + Math.abs(a.px[i + 1] - b.px[i + 1]) + Math.abs(a.px[i + 2] - b.px[i + 2]);
    tot++;
    if (d > 25) changed++;
    if (d > 90) strong++;
  }
  return { changedPct: (100 * changed / tot).toFixed(2), strongPct: (100 * strong / tot).toFixed(2), total: tot };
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

// far band: low pose rows 46-56% (distant ground strip just below horizon);
// high pose rows 12-35% (far ground). Both are >150 m out at these poses.
async function subpixelTest(tag, y0f, y1f) {
  const a = await grab();
  await page.evaluate(() => { window.__dje.drone.z -= 0.05; });
  await page.waitForTimeout(1200);
  const b = await grab();
  const r = analyze(a, b, y0f, y1f);
  console.log(`${tag}: sub-pixel move, far band changed=${r.changedPct}% strong=${r.strongPct}% (n=${r.total})`);
  await page.evaluate(() => { window.__dje.drone.z += 0.05; }); // back
  await page.waitForTimeout(600);
}

// low pose
await page.evaluate(() => { const d = window.__dje.drone; d.y = 2; d.heading = 0; d.gimbal = 0; d.x = 0; d.z = 0; });
await page.waitForTimeout(1200);
await subpixelTest('low/textured', 0.46, 0.56);
// flat materials: the injected noise lives in onBeforeCompile.
// Neutralise it by swapping each textured material for a fresh
// MeshStandardMaterial of the same colour (scene traversal).
await page.evaluate(() => {
  let n = 0;
  const scene = window.__dje.scene;
  const seen = new Set();
  scene.traverse(o => {
    const m = o.material;
    if (!m || seen.has(m)) return;
    seen.add(m);
    const isTex = m.userData && (m.userData.shader || m.userData.isCellClone);
    const isGround = o === window.__dje.groundMesh;
    if (isTex || isGround) {
      const params = { color: m.color ? m.color.getHex() : 0x888888 };
      if (m.isMeshStandardMaterial) params.roughness = 1;
      const nm = new (m.constructor)(params);
      // keep transparency/opacity behaviour of the original
      nm.transparent = !!m.transparent; nm.opacity = m.opacity === undefined ? 1 : m.opacity;
      o.material = nm; n++;
    }
  });
  window.__flatCount = n;
});
console.log('flattened materials:', await page.evaluate(() => window.__flatCount));
await page.waitForTimeout(1200);
await subpixelTest('low/flat', 0.46, 0.56);
// high pose, textured again (reload to restore materials)
await page.reload({ waitUntil: 'load' });
await page.waitForSelector('#startCard .card', { timeout: 15000 });
await page.click('#btnStartFree');
await page.evaluate(() => { window.__dje.recenter(-37.813511, 144.96291, 'CBD'); });
for (let i = 0; i < 40; i++) {
  if (await page.evaluate(() => window.__dje.cells.size) >= 20) break;
  await page.waitForTimeout(500);
}
await page.waitForTimeout(3000);
await page.evaluate(() => { const d = window.__dje.drone; d.y = 30; d.heading = 0; d.gimbal = -45; d.x = 0; d.z = 0; });
await page.waitForTimeout(1200);
await subpixelTest('high/textured', 0.12, 0.35);
console.log('page errors:', errors);
await browser.close();
