// Crash repro probe: (A) takeoff with the full world loaded, (B) takeoff
// while packs stream in late (route-delayed), at CBD / Crown / MCG.
// Run: node tools/tests/crash-probe.mjs
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('/home/hatch/workspace/whiteboard-audit/.browser-test/node_modules/playwright-core');
const SHELL = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const URL = 'http://127.0.0.1:8901/index.html';
const PRESETS = {
  'CBD': [-37.813511, 144.96291],
  'Crown': [-37.825002, 144.95777],
  'MCG': [-37.818499, 144.983043],
  'Braybrook': [-37.784, 144.857],
};

const browser = await chromium.launch({ executablePath: SHELL, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'] });

async function newPage(delayPacksMs = 0) {
  const ctx = await browser.newContext({ viewport: { width: 800, height: 500 } });
  const page = await ctx.newPage();
  if (delayPacksMs) {
    await page.route('**/data/packs/*.b64', route => setTimeout(() => route.continue(), delayPacksMs));
  }
  await page.goto(URL, { waitUntil: 'load', timeout: 30000 });
  await page.waitForSelector('#startCard .card', { timeout: 15000 });
  await page.click('#btnStartFree');
  await page.waitForTimeout(500);
  return { ctx, page };
}
async function waitForCells(page, n = 20, timeoutMs = 60000) {
  for (let t = 0; t < timeoutMs; t += 500) {
    const c = await page.evaluate(() => window.__dje.cells.size);
    if (c >= n) return c;
    await page.waitForTimeout(500);
  }
  return await page.evaluate(() => window.__dje.cells.size);
}
async function boxReport(page) {
  return await page.evaluate(() => {
    const d = window.__dje.drone;
    const covering = [];
    for (const [key, cell] of window.__dje.cells) {
      for (const b of cell.boxes) {
        if (d.x > b.minX - 0.3 && d.x < b.maxX + 0.3 && d.z > b.minZ - 0.3 && d.z < b.maxZ + 0.3) {
          covering.push({ cell: key, minX: +b.minX.toFixed(1), maxX: +b.maxX.toFixed(1), minZ: +b.minZ.toFixed(1), maxZ: +b.maxZ.toFixed(1), h: b.h,
            w: +(b.maxX - b.minX).toFixed(1), d: +(b.maxZ - b.minZ).toFixed(1) });
        }
      }
    }
    return {
      pos: { x: +d.x.toFixed(1), z: +d.z.toFixed(1), y: +d.y.toFixed(2) },
      blocked15: window.__dje.pointBlockedByBuilding(d.x, d.z, 1.5),
      blocked19: window.__dje.pointBlockedByBuilding(d.x, d.z, 1.9),
      blocked20: window.__dje.pointBlockedByBuilding(d.x, d.z, 2.0),
      blocked30: window.__dje.pointBlockedByBuilding(d.x, d.z, 3.0),
      covering,
    };
  });
}
async function takeoffWatch(page, holdKey, seconds) {
  const crashes0 = await page.evaluate(() => window.__dje.drone.crashes);
  await page.keyboard.press('Space');
  if (holdKey) await page.keyboard.down(holdKey);
  let last = null;
  for (let i = 0; i < seconds * 5; i++) {
    await page.waitForTimeout(200);
    last = await page.evaluate(() => ({ state: window.__dje.drone.state, y: +window.__dje.drone.y.toFixed(2), crashes: window.__dje.drone.crashes, cells: window.__dje.cells.size }));
    if (last.state === 'crashed') break;
  }
  if (holdKey) await page.keyboard.up(holdKey);
  return { ...last, crashed: last.state === 'crashed', delta: last.crashes - crashes0 };
}

// ---------- A. full world loaded, takeoff with no input, then with climb ----------
{
  const { ctx, page } = await newPage(0);
  for (const [name, [lat, lon]] of Object.entries(PRESETS)) {
    await page.evaluate(([la, lo]) => { window.__dje.recenter(la, lo); }, [lat, lon]);
    const n = await waitForCells(page);
    const rep = await boxReport(page);
    console.log(`A ${name}: cells=${n}`, JSON.stringify(rep));
    const r1 = await takeoffWatch(page, null, 4);
    console.log(`A ${name}: takeoff no-input ->`, JSON.stringify(r1));
    if (r1.state === 'flying') { await page.keyboard.press('Space'); await page.waitForTimeout(1500); }
    if (r1.state === 'crashed') { await page.click('#btnCrashRetry'); await page.waitForTimeout(800); }
    const r2 = await takeoffWatch(page, 'ArrowUp', 4);
    console.log(`A ${name}: takeoff + hold climb ->`, JSON.stringify(r2));
    if (r2.state === 'flying') { await page.keyboard.press('Space'); await page.waitForTimeout(1500); }
    if (r2.state === 'crashed') { await page.click('#btnCrashRetry'); await page.waitForTimeout(800); }
  }
  await ctx.close();
}

// ---------- B. packs delayed 4 s: takeoff immediately after recenter ----------
{
  const { ctx, page } = await newPage(4000);
  for (const [name, [lat, lon]] of Object.entries(PRESETS)) {
    await page.evaluate(([la, lo]) => { window.__dje.recenter(la, lo); }, [lat, lon]);
    await page.waitForTimeout(200); // cells have NOT arrived yet
    const before = await page.evaluate(() => ({ cells: window.__dje.cells.size, state: window.__dje.drone.state }));
    const r = await takeoffWatch(page, 'ArrowUp', 12);
    const rep = await boxReport(page).catch(() => null);
    console.log(`B ${name}: cells-at-takeoff=${before.cells} ->`, JSON.stringify(r), 'boxReport:', JSON.stringify(rep));
    if (r.state === 'crashed') { await page.click('#btnCrashRetry'); await page.waitForTimeout(800); }
    else if (r.state === 'flying') { await page.keyboard.press('Space'); await page.waitForTimeout(1500); }
  }
  await ctx.close();
}

await browser.close();
console.log('crash probe done');
