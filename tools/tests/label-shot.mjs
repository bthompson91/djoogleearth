// One-off visual check: street labels from above (gimbal straight down).
// Run: node tools/tests/label-shot.mjs
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('/home/hatch/workspace/whiteboard-audit/.browser-test/node_modules/playwright-core');
const SHELL = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const browser = await chromium.launch({ executablePath: SHELL, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 800, height: 500 } });
const page = await ctx.newPage();
await page.goto('http://127.0.0.1:8901/index.html', { waitUntil: 'load', timeout: 30000 });
await page.waitForSelector('#startCard .card', { timeout: 15000 });
await page.click('#btnStartFree');
await page.evaluate(() => { window.__dje.recenter(-37.813511, 144.96291, 'CBD'); });
for (let i = 0; i < 40; i++) {
  const s = await page.evaluate(() => ({ cells: window.__dje.cells.size, labels: window.__dje.labelGroup.children.length }));
  if (s.cells >= 20 && s.labels > 0) break;
  await page.waitForTimeout(500);
}
console.log(await page.evaluate(() => ({ cells: window.__dje.cells.size, labels: window.__dje.labelGroup.children.length,
  names: window.__dje.labelGroup.children.map(m => m.userData.label.name + '@' + m.userData.label.angle) })));
await page.evaluate(() => { const d = window.__dje.drone; d.y = 40; d.heading = 0; d.gimbal = -90; });
await page.waitForTimeout(1500);
await page.screenshot({ path: '/tmp/dje-v13/labels-topdown.png' });
console.log('saved /tmp/dje-v13/labels-topdown.png');
await browser.close();
