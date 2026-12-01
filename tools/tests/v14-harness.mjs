// djoogleearth v1.4 harness — preset spawns, spawn guard, street labels.
// Run: node tools/tests/v14-harness.mjs (static server on 8901 must be running)
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('/home/hatch/workspace/whiteboard-audit/.browser-test/node_modules/playwright-core');
const SHELL = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const URL = 'http://127.0.0.1:8901/index.html';

let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log('PASS', name, detail !== undefined ? JSON.stringify(detail) : ''); }
  else { fail++; console.log('FAIL', name, detail !== undefined ? JSON.stringify(detail) : ''); }
}

const PRESETS = {
  'Braybrook': [-37.784, 144.857], 'Maidstone': [-37.7831, 144.8696],
  'Crown Melbourne': [-37.825002, 144.95777], 'MCG': [-37.818499, 144.983043],
  'Melbourne CBD': [-37.813511, 144.96291], 'Box Hill North': [-37.755, 145.116],
};
// the OLD preset points — all three inside buildings, must be guarded now
const OLD_BAD = {
  'Crown (old)': [-37.8246, 144.9577], 'MCG (old)': [-37.8199, 144.9834],
  'CBD (old)': [-37.8136, 144.9631],
};

const browser = await chromium.launch({ executablePath: SHELL, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 800, height: 500 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message.split('\n')[0]));
page.on('console', m => { if (m.type() === 'error' && !/404|Failed to load resource/.test(m.text())) errors.push('CONSOLE: ' + m.text().slice(0, 200)); });
await page.goto(URL, { waitUntil: 'load', timeout: 30000 });
await page.waitForSelector('#startCard .card', { timeout: 15000 });
await page.click('#btnStartFree');
await page.waitForTimeout(1000);

async function waitForCells(n = 20, timeoutMs = 60000) {
  for (let t = 0; t < timeoutMs; t += 500) {
    const c = await page.evaluate(() => window.__dje.cells.size);
    if (c >= n) return c;
    await page.waitForTimeout(500);
  }
  return await page.evaluate(() => window.__dje.cells.size);
}
async function landIfFlying() {
  let d = await page.evaluate(() => ({ state: window.__dje.drone.state }));
  if (d.state === 'flying') {
    await page.keyboard.press('Space');
    for (let i = 0; i < 30 && d.state !== 'landed'; i++) {
      await page.waitForTimeout(500);
      d = await page.evaluate(() => ({ state: window.__dje.drone.state }));
    }
  }
  return d.state;
}

// ---------- 1. every preset spawns clear and takes off without a crash ----------
for (const [name, [lat, lon]] of Object.entries(PRESETS)) {
  await page.evaluate(([la, lo]) => { window.__dje.recenter(la, lo); }, [lat, lon]);
  const n = await waitForCells();
  const spawn = await page.evaluate(() => {
    const d = window.__dje.drone;
    return { x: d.x, z: d.z, blocked: window.__dje.pointBlockedByBuilding(d.x, d.z), cells: window.__dje.cells.size };
  });
  check(`preset ${name}: spawn clear of buildings`, spawn.blocked === false && Math.hypot(spawn.x, spawn.z) < 0.01, { ...spawn, cellsLoaded: n });
  const crashes0 = await page.evaluate(() => window.__dje.drone.crashes);
  await page.keyboard.press('Space');
  await page.waitForTimeout(2500);
  const d = await page.evaluate(() => ({ state: window.__dje.drone.state, y: window.__dje.drone.y, crashes: window.__dje.drone.crashes }));
  check(`preset ${name}: takeoff, no crash`, d.state === 'flying' && d.crashes === crashes0, d);
  await landIfFlying();
}

// ---------- 2. spawn guard: old (in-building) points get nudged, then fly ----------
for (const [name, [lat, lon]] of Object.entries(OLD_BAD)) {
  await page.evaluate(([la, lo]) => { window.__dje.recenter(la, lo); }, [lat, lon]);
  await waitForCells();
  const g = await page.evaluate(() => {
    const d = window.__dje.drone;
    return { x: d.x, z: d.z, moved: Math.hypot(d.x, d.z), blocked: window.__dje.pointBlockedByBuilding(d.x, d.z),
      homeMoved: Math.hypot(d.home.x, d.home.z), homeBlocked: window.__dje.pointBlockedByBuilding(d.home.x, d.home.z, 1.5) };
  });
  check(`guard ${name}: spawn nudged out of building`, g.moved > 2 && g.blocked === false && g.homeBlocked === false, g);
  const crashes0 = await page.evaluate(() => window.__dje.drone.crashes);
  await page.keyboard.press('Space');
  await page.waitForTimeout(2500);
  const d = await page.evaluate(() => ({ state: window.__dje.drone.state, crashes: window.__dje.drone.crashes }));
  check(`guard ${name}: takeoff after nudge, no crash`, d.state === 'flying' && d.crashes === crashes0, d);
  await landIfFlying();
}

// ---------- 3. street labels render near the drone ----------
await page.evaluate(() => { window.__dje.recenter(-37.813511, 144.96291, 'CBD'); });
await waitForCells();
let labels = null;
for (let i = 0; i < 20; i++) {
  labels = await page.evaluate(() => ({
    packs: window.__dje.labelPacks.size,
    meshes: window.__dje.labelGroup.children.length,
    names: window.__dje.labelGroup.children.slice(0, 4).map(m => m.userData.label.name),
  }));
  if (labels.meshes > 0) break;
  await page.waitForTimeout(500);
}
check('labels: packs loaded and meshes rendered near drone', labels.packs > 0 && labels.meshes > 0, labels);
const labelDetail = await page.evaluate(() => {
  const ms = window.__dje.labelGroup.children;
  return ms.slice(0, 6).map(m => ({ name: m.userData.label.name, angle: m.userData.label.angle,
    opacity: +m.material.opacity.toFixed(2), hasTexture: !!m.material.map }));
});
check('labels: meshes have textures and are visible (opacity > 0)', labelDetail.length > 0 && labelDetail.every(l => l.hasTexture && l.opacity > 0), labelDetail);
// eyeball shot: 30 m up, looking north over the CBD grid
await page.evaluate(() => { const d = window.__dje.drone; d.y = 30; d.heading = 0; });
await page.waitForTimeout(1500);
await page.screenshot({ path: '/tmp/dje-v13/labels-cbd-30m.png' });

check('no page errors', errors.length === 0, errors.slice(0, 3));
await browser.close();
console.log(`\nv1.4 harness: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
