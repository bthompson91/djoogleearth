// Label density measurement: for each preset, how far is the nearest label
// midpoint, and how many labels are within readable range?
// Run: node tools/tests/label-density.mjs
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('/home/hatch/workspace/whiteboard-audit/.browser-test/node_modules/playwright-core');
const SHELL = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const PRESETS = {
  'Braybrook': [-37.784, 144.857], 'Maidstone': [-37.7831, 144.8696],
  'Crown': [-37.825002, 144.95777], 'MCG': [-37.818499, 144.983043],
  'CBD': [-37.813511, 144.96291], 'Box Hill North': [-37.755, 145.116],
};
const browser = await chromium.launch({ executablePath: SHELL, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 800, height: 500 } });
const page = await ctx.newPage();
await page.goto('http://127.0.0.1:8901/index.html', { waitUntil: 'load', timeout: 30000 });
await page.waitForSelector('#startCard .card', { timeout: 15000 });
await page.click('#btnStartFree');
await page.waitForTimeout(500);
for (const [name, [lat, lon]] of Object.entries(PRESETS)) {
  await page.evaluate(([la, lo]) => { window.__dje.recenter(la, lo); }, [lat, lon]);
  let s = null;
  for (let i = 0; i < 40; i++) {
    s = await page.evaluate(() => {
      const d = window.__dje.drone;
      const ds = window.__dje.labelGroup.children.map(m => Math.hypot(m.position.x - d.x, m.position.z - d.z));
      ds.sort((a, b) => a - b);
      return { cells: window.__dje.cells.size, meshes: ds.length, nearest: ds.length ? +ds[0].toFixed(0) : null,
        within100: ds.filter(x => x < 100).length, within50: ds.filter(x => x < 50).length, packs: window.__dje.labelPacks.size };
    });
    if (s.cells >= 20 && s.meshes > 0) break;
    await page.waitForTimeout(500);
  }
  console.log(name, JSON.stringify(s));
}
await browser.close();
