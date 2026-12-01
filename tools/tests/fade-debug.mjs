// Fade debug: after recenter + settle, list every material still below full fade.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('/home/hatch/workspace/whiteboard-audit/.browser-test/node_modules/playwright-core');
const SHELL = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const browser = await chromium.launch({ executablePath: SHELL, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 800, height: 500 } })).newPage();
page.on('pageerror', e => console.log('PAGEERROR:', e.message.split('\n')[0]));
await page.goto('http://127.0.0.1:8901/index.html', { waitUntil: 'load', timeout: 30000 });
await page.waitForSelector('#startCard .card', { timeout: 15000 });
await page.click('#btnStartFree');
// measure FPS over 3 s
const fps = await page.evaluate(async () => {
  let n = 0;
  const t0 = performance.now();
  await new Promise(res => { const tick = () => { n++; if (performance.now() - t0 < 3000) requestAnimationFrame(tick); else res(); }; requestAnimationFrame(tick); });
  return (n / 3).toFixed(2);
});
console.log('FPS (800x500, Braybrook start):', fps);
await page.evaluate(() => { window.__dje.recenter(-37.7831, 144.8696); });
await page.waitForTimeout(6000); // ring fills + fades settle
const stuck = await page.evaluate(() => {
  const eff = o => (o.material && o.material.uniforms && o.material.uniforms.uFade !== undefined) ? o.material.uniforms.uFade.value : (o.material && o.material.transparent && o.material.opacity !== undefined) ? o.material.opacity : 1;
  const out = [];
  for (const [k, c] of window.__dje.cells) {
    if (!c.group) continue;
    c.group.traverse(o => {
      if (!o.isMesh) return;
      const v = eff(o);
      if (v < 0.99) {
        const g = o.geometry;
        out.push({ cell: k, fade: +v.toFixed(3), cellFade: +c.fade.toFixed(3), geo: g.type, verts: g.attributes.position ? g.attributes.position.count : 0, mat: o.material.type, transparent: !!o.material.transparent, hasUfade: !!(o.material.uniforms && o.material.uniforms.uFade !== undefined) });
      }
    });
  }
  return { cells: window.__dje.cells.size, stuckCount: out.length, sample: out.slice(0, 12) };
});
console.log('stuck materials after 6s settle:', JSON.stringify(stuck, null, 1));
await browser.close();
