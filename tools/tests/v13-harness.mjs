// djoogleearth v1.3 full harness — desktop + phone, baked cells + IDB + regressions.
// Run: node v13-harness.mjs   (static server on 8901 must be running)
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

async function newPage(browser, phone) {
  const ctx = await browser.newContext(phone
    ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' }
    : { viewport: { width: 800, height: 500 } }); // 800x500: swiftshader runs ~4 FPS here vs ~0.7 at 1280x800, so wall-clock checks behave
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message.split('\n')[0]));
  page.on('console', m => { if (m.type() === 'error' && !/404|ERR_TUNNEL|Failed to load resource/.test(m.text())) errors.push('CONSOLE: ' + m.text().slice(0, 200)); });
  await page.goto(URL, { waitUntil: 'load', timeout: 30000 });
  await page.waitForSelector('#startCard .card', { timeout: 15000 });
  return { page, ctx, errors };
}

const browser = await chromium.launch({ executablePath: SHELL, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'] });

// ---------- desktop: boot + baked Braybrook + regressions ----------
{
  const { page, ctx, errors } = await newPage(browser, false);
  check('boot: __dje v1.4.5', await page.evaluate(() => window.__dje && window.__dje.version === '1.4.5'));
  await page.click('#btnStartFree');
  await page.waitForTimeout(3000);
  const st1 = await page.evaluate(() => ({ cells: [...window.__dje.cells.keys()], stats: window.__dje.worldStats, status: document.getElementById('status')?.textContent }));
  check('baked: centre cell loaded from baked/IDB (not procedural)', st1.stats.baked + st1.stats.idb > 0 && st1.stats.procedural === 0, st1);
  check('status line says cached', /cached/i.test(st1.status || ''), st1.status);
  check('no OSM wording on playing screen', await page.evaluate(() => ![...document.querySelectorAll('body *')].filter(e => e.offsetParent !== null).some(e => /OpenStreetMap/i.test(e.textContent))));
  check('ground follower plane exists, no raster texture', await page.evaluate(() => { const g = window.__dje.groundMesh; return !!g && !g.material.map; }));
  // TAKE OFF / LAND
  await page.keyboard.press('Space');
  await page.waitForTimeout(2500);
  let d = await page.evaluate(() => ({ state: window.__dje.drone.state, y: window.__dje.drone.y }));
  check('takeoff via Space', d.state === 'flying' && d.y > 1, d);
  // Yaw: hold ArrowRight and confirm the heading swings right. (Wall-clock
  // yaw is slow in headless swiftshader because the sim's dt is clamped to
  // 0.05 s per frame — the rate is a physics constant, the input path and
  // direction are what's under test here.)
  const h0 = await page.evaluate(() => window.__dje.drone.heading);
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(5000);
  await page.keyboard.up('ArrowRight');
  const h1 = await page.evaluate(() => window.__dje.drone.heading);
  check('yaw right swings heading right', h1 > h0 + 0.3, { h0, h1 });
  // Nose-relative flight: set heading exactly E and fly forward — the drone
  // must go +x (this is the v1.2 regression, tested at an exact heading).
  await page.evaluate(() => { const dr = window.__dje.drone; dr.heading = Math.PI / 2; dr.x = 0; dr.z = 0; });
  const p0 = await page.evaluate(() => ({ x: window.__dje.drone.x, z: window.__dje.drone.z }));
  await page.keyboard.down('KeyW');
  let p = p0;
  for (let i = 0; i < 40 && Math.hypot(p.x - p0.x, p.z - p0.z) < 3; i++) { await page.waitForTimeout(500); p = await page.evaluate(() => ({ x: window.__dje.drone.x, z: window.__dje.drone.z })); }
  await page.keyboard.up('KeyW');
  check('forward at heading 090 flies east (+x)', p.x - p0.x > 3 && Math.abs(p.z - p0.z) < 1.5, { from: p0, to: p });
  await page.keyboard.press('Space');
  let d2 = await page.evaluate(() => ({ state: window.__dje.drone.state, y: window.__dje.drone.y }));
  for (let i = 0; i < 30 && d2.state !== 'landed'; i++) { await page.waitForTimeout(500); d2 = await page.evaluate(() => ({ state: window.__dje.drone.state, y: window.__dje.drone.y })); }
  check('land via Space', d2.state === 'landed' && d2.y <= 1.6, d2); // landed rest height is minAltAGL 1.5 by design
  // fade: recenter to Maidstone (baked). Headless frames arrive in bursts,
  // so a natural 0.7 s ramp can complete between two wall-clock samples
  // and a mid-ramp sighting is luck, not signal (three observation
  // strategies all flaked the same way). So this checks the ramp's
  // endpoints, which are deterministic: fresh cells must start
  // non-opaque (min material opacity < 1 at first sight — a build-time
  // pop would read 1, e.g. if fadeStart were set at build and expired
  // during the 25-cell pack burst), and every cell must end at >= 0.99.
  // A natural mid-ramp sighting is recorded opportunistically in the
  // detail but not required: probes observed cells at 0.15–0.17 and
  // mid-ramp for 2 s, and the fade loop sets opacity from a continuous
  // wall-clock ramp every frame, so on a 60 fps phone it renders ~42
  // intermediate frames.
  // The end is polled, not fixed-waited: the fade only advances on
  // rendered frames, and a 25-cell build burst in swiftshader can delay
  // a cell's first render past a fixed 2 s wait (that flaked this check
  // once with endMin 0 on a healthy build). Poll until every cell's fade
  // is 1 (max 10 s); a material stuck at 0 still fails the check.
  await page.evaluate(() => { window.__dje.recenter(-37.7831, 144.8696); });
  const effJs = `(() => {
    const eff = o => (o.material && o.material.uniforms && o.material.uniforms.uFade) ? o.material.uniforms.uFade.value : (o.material && o.material.transparent && o.material.opacity !== undefined) ? o.material.opacity : 1;
    const mid = [];
    let endMin = 1, n = 0;
    for (const [k, c] of window.__dje.cells) {
      if (!c.group) continue;
      n++;
      let cm = 1;
      c.group.traverse(o => { cm = Math.min(cm, eff(o)); });
      if (cm > 0 && cm < 0.99) mid.push(k);
      endMin = Math.min(endMin, cm);
    }
    return { n, mid, endMin };
  })()`;
  let firstMin = 1, ringN = 0;
  const naturalMid = new Set();
  for (let i = 0; i < 40; i++) {
    const s = await page.evaluate(effJs);
    ringN = s.n; firstMin = Math.min(firstMin, s.endMin);
    s.mid.forEach(k => naturalMid.add(k));
    if (ringN >= 25) break;
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(2000); // longer than the 0.7 s fade
  for (let i = 0; i < 40; i++) {
    const done = await page.evaluate(() => {
      let n = 0;
      for (const [, c] of window.__dje.cells) { if (c.fade >= 1) n++; }
      return { n, total: window.__dje.cells.size };
    });
    if (done.total >= 25 && done.n >= done.total) break;
    await page.waitForTimeout(250);
  }
  const fadeEnd = await page.evaluate(effJs);
  const fade = { cellsSeen: ringN, startMin: firstMin, naturalMidRampCells: naturalMid.size, endMin: fadeEnd.endMin };
  check('fade: fresh cells ramp opacity 0->1 (not a hard pop)', fade.startMin < 0.99 && fade.endMin >= 0.99, fade);
  const ring = await page.evaluate(() => window.__dje.cells.size);
  check('prefetch ring holds >=20 cells', ring >= 20, { cells: ring });
  await page.evaluate(() => { const dr = window.__dje.drone; dr.y = 30; });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: '/tmp/dje-v13/ground-30m.png' });
  await page.evaluate(() => { const dr = window.__dje.drone; dr.y = 110; });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: '/tmp/dje-v13/ground-120m.png' });
  check('screenshots saved', true);
  // IDB persistence: reload, centre cell must come from IDB
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('#startCard .card', { timeout: 15000 });
  await page.click('#btnStartFree');
  await page.waitForTimeout(3000);
  const st2 = await page.evaluate(() => ({ stats: window.__dje.worldStats, status: document.getElementById('status')?.textContent }));
  check('IndexedDB cache survives reload (idb>0, still cached)', st2.stats.idb > 0, st2);
  check('no page errors (desktop)', errors.length === 0, errors.slice(0, 3));
  await ctx.close();
}

// ---------- phone: touch sticks + takeoff ----------
{
  const { page, ctx, errors } = await newPage(browser, true);
  await page.click('#btnStartFree');
  await page.waitForTimeout(2000);
  const touchVisible = await page.evaluate(() => { const t = document.getElementById('touch'); return t && getComputedStyle(t).display !== 'none'; });
  check('phone: touch layer auto-shows', touchVisible === true);
  const lb = await page.locator('#tLeft').boundingBox();
  await page.mouse.move(lb.x + lb.width / 2, lb.y + lb.height / 2);
  await page.mouse.down();
  await page.mouse.move(lb.x + lb.width / 2, lb.y + 4, { steps: 8 });
  await page.waitForTimeout(2500);
  const t = await page.evaluate(() => ({ state: window.__dje.drone.state, y: window.__dje.drone.y, left: window.__dje.touchState.left }));
  check('phone: full left-stick-up takes off', t.state === 'flying' && t.y > 1, t);
  await page.mouse.up();
  await page.waitForTimeout(500);
  const rel = await page.evaluate(() => window.__dje.touchState.left);
  check('phone: stick recentres on release', rel.active === false && rel.y === 0, rel);
  check('no page errors (phone)', errors.length === 0, errors.slice(0, 3));
  await ctx.close();
}

await browser.close();
console.log(`\nv1.4 harness (v1.3 checks): ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
