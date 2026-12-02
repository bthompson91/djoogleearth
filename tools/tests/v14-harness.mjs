// djoogleearth v1.4.11 harness — preset spawns, spawn guard, street labels,
// delayed-pack takeoffs (v1.4 live defect), deliberate building crash
// (real crashes must still fire), stale autoLand takeoff, v1.4.3 ground
// no-fade (grass flicker fix), v1.4.8 satellite OFF (no tile fetches, no
// plane, procedural ground again — the satellite flickered on phone AND PC
// through v1.4.4–v1.4.7, so the user had it turned off).
// Run: node tools/tests/v14-harness.mjs
//   (static server on 8901 must be running for the default local URL)
// Live: DJE_URL=https://bthompson91.github.io/djoogleearth/ \
//        DJE_PROXY=socks5://127.0.0.1:18080 node tools/tests/v14-harness.mjs
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('/home/hatch/workspace/whiteboard-audit/.browser-test/node_modules/playwright-core');
const SHELL = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const URL = process.env.DJE_URL || 'http://127.0.0.1:8901/index.html';
const PROXY = process.env.DJE_PROXY || '';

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

const launchArgs = ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'];
if (PROXY) launchArgs.push('--proxy-server=' + PROXY);
const browser = await chromium.launch({ executablePath: SHELL, args: launchArgs });
const ctx = await browser.newContext({ viewport: { width: 800, height: 500 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message.split('\n')[0]));
page.on('console', m => { if (m.type() === 'error' && !/404|Failed to load resource/.test(m.text())) errors.push('CONSOLE: ' + m.text().slice(0, 200)); });
await page.goto(URL, { waitUntil: 'load', timeout: 60000 });
await page.waitForSelector('#startCard .card', { timeout: 30000 });
check('version is 1.4.11', await page.evaluate(() => window.__dje.version) === '1.4.11');
check('version pill matches running version', await page.evaluate(() => document.getElementById('verPill') && document.getElementById('verPill').textContent.trim() === 'v' + window.__dje.version));
await page.click('#btnStartFree');
await page.waitForTimeout(1000);

async function waitForCells(pg, n = 20, timeoutMs = 90000) {
  for (let t = 0; t < timeoutMs; t += 500) {
    const c = await pg.evaluate(() => window.__dje.cells.size);
    if (c >= n) return c;
    await pg.waitForTimeout(500);
  }
  return await pg.evaluate(() => window.__dje.cells.size);
}
async function landIfFlying(pg) {
  let d = await pg.evaluate(() => ({ state: window.__dje.drone.state }));
  if (d.state === 'flying') {
    await pg.keyboard.press('Space');
    for (let i = 0; i < 30 && d.state !== 'landed'; i++) {
      await pg.waitForTimeout(500);
      d = await pg.evaluate(() => ({ state: window.__dje.drone.state }));
    }
  }
  return d.state;
}

// ---------- 1. every preset spawns clear and takes off without a crash ----------
for (const [name, [lat, lon]] of Object.entries(PRESETS)) {
  await page.evaluate(([la, lo]) => { window.__dje.recenter(la, lo); }, [lat, lon]);
  const n = await waitForCells(page);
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
  await landIfFlying(page);
}

// ---------- 2. spawn guard: old (in-building) points get nudged, then fly ----------
for (const [name, [lat, lon]] of Object.entries(OLD_BAD)) {
  await page.evaluate(([la, lo]) => { window.__dje.recenter(la, lo); }, [lat, lon]);
  await waitForCells(page);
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
  await landIfFlying(page);
}

// ---------- 3. street labels render near the drone (sprites, readable range) ----------
await page.evaluate(() => { window.__dje.recenter(-37.813511, 144.96291, 'CBD'); });
await waitForCells(page);
let labels = null;
for (let i = 0; i < 20; i++) {
  labels = await page.evaluate(() => ({
    packs: window.__dje.labelPacks.size,
    meshes: window.__dje.labelGroup.children.length,
    names: window.__dje.labelGroup.children.slice(0, 4).map(m => m.userData.label.name),
    sprites: window.__dje.labelGroup.children.filter(m => m.isSprite).length,
  }));
  if (labels.meshes > 0) break;
  await page.waitForTimeout(500);
}
check('labels: packs loaded and meshes rendered near drone', labels.packs > 0 && labels.meshes > 0, labels);
const labelDetail = await page.evaluate(() => {
  const d = window.__dje.drone;
  const ms = window.__dje.labelGroup.children;
  const dists = ms.map(m => Math.hypot(m.position.x - d.x, m.position.z - d.z)).sort((a, b) => a - b);
  return {
    nearest: dists.length ? +dists[0].toFixed(0) : null,
    within100: dists.filter(x => x < 100).length,
    allSprites: ms.length > 0 && ms.every(m => m.isSprite),
    detail: ms.slice(0, 6).map(m => ({ name: m.userData.label.name, opacity: +m.material.opacity.toFixed(2), hasTexture: !!m.material.map })),
  };
});
check('labels: billboard sprites, nearest label readable (<130 m)', labelDetail.allSprites && labelDetail.nearest !== null && labelDetail.nearest < 130, labelDetail);
check('labels: meshes have textures and are visible (opacity > 0)', labelDetail.detail.length > 0 && labelDetail.detail.every(l => l.hasTexture && l.opacity > 0), labelDetail.detail);
// eyeball shot: 25 m up, gimbal straight down over the CBD grid — a street
// name must be legible in the frame, not just present in the scene graph
await page.evaluate(() => { const d = window.__dje.drone; d.y = 25; d.heading = 0; d.gimbal = -90; });
await page.waitForTimeout(1500);
await page.screenshot({ path: '/tmp/dje-v13/labels-cbd-30m.png' });

// ---------- 4. stale autoLand: landing interrupted by a fly-to must not sink the next takeoff ----------
// (v1.4 bug, found by the crash probe: recenter() left autoLand set, so the
//  next takeoff descended under the autoLand override and sagged to ~1.9 m)
await page.evaluate(() => { window.__dje.recenter(-37.813511, 144.96291, 'CBD'); });
await waitForCells(page);
await page.keyboard.press('Space'); // take off
await page.waitForTimeout(1500);
await page.keyboard.press('Space'); // start landing (autoLand=true, descending)
await page.waitForTimeout(300); // still descending, not yet down
await page.evaluate(() => { window.__dje.recenter(-37.813511, 144.96291, 'CBD'); }); // fly-to mid-landing
await waitForCells(page);
await page.keyboard.press('Space'); // take off again
await page.keyboard.down('KeyW'); // climb
await page.waitForTimeout(4000);
await page.keyboard.up('KeyW');
const stale = await page.evaluate(() => ({ state: window.__dje.drone.state, y: +window.__dje.drone.y.toFixed(2), crashes: window.__dje.drone.crashes }));
check('stale autoLand: takeoff after interrupted landing climbs, no crash', stale.state === 'flying' && stale.y > 2.0, stale);
await landIfFlying(page);

// ---------- 5. deliberate flight into a building still crashes ----------
await page.evaluate(() => { window.__dje.recenter(-37.813511, 144.96291, 'CBD'); });
await waitForCells(page);
const approach = await page.evaluate(() => {
  const d = window.__dje.drone;
  const cands = [];
  for (const [, cell] of window.__dje.cells) {
    for (const b of cell.boxes) {
      if (b.h < 10) continue;
      const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
      cands.push({ dist: Math.hypot(cx - d.x, cz - d.z), b, cx, cz });
    }
  }
  cands.sort((a, b) => a.dist - b.dist);
  for (const c of cands) {
    if (c.dist < 30 || c.dist > 150) continue;
    const dx = c.cx - d.x, dz = c.cz - d.z, L = Math.hypot(dx, dz);
    const ux = dx / L, uz = dz / L;
    const half = Math.max(c.b.maxX - c.b.minX, c.b.maxZ - c.b.minZ) / 2 + 20;
    const px = c.cx - ux * half, pz = c.cz - uz * half;
    if (window.__dje.pointBlockedByBuilding(px, pz, 2.0)) continue; // approach must be open ground
    d.x = px; d.z = pz; d.heading = Math.atan2(ux, -uz);
    d.vx = d.vz = d.vy = 0;
    return { targetH: c.b.h, dist: +c.dist.toFixed(0), approach: { x: +px.toFixed(1), z: +pz.toFixed(1) } };
  }
  return null;
});
check('deliberate crash: found a tall building with a clear approach', approach !== null, approach);
if (approach) {
  const crashes0 = await page.evaluate(() => window.__dje.drone.crashes);
  await page.keyboard.press('Space'); // take off at the approach point
  await page.waitForTimeout(800);
  // drive the flight model directly: headless swiftshader renders ~1 fps,
  // so wall-clock key-hold polling would need minutes for the drone to
  // cover 20 m (probe: 1.4 m in 15 s of wall time at 5 m/s sim speed).
  // stepFlight(1/60) is the same code path rAF calls — only the pacing
  // is bypassed — and it reaches the building in ~170 steps.
  const crashed = await page.evaluate(() => {
    const d = window.__dje.drone;
    window.__dje.stick.fwd = 1;
    let steps = 0;
    for (let i = 0; i < 1200; i++) { window.__dje.stepFlight(1 / 60); steps++; if (d.state === 'crashed') break; }
    window.__dje.stick.fwd = 0;
    return { steps, state: d.state, crashes: d.crashes, x: +d.x.toFixed(1), z: +d.z.toFixed(1) };
  });
  const what = await page.evaluate(() => document.querySelector('#crashWhat') ? document.querySelector('#crashWhat').textContent : '');
  check('deliberate crash: flying into a building at speed still crashes', crashed.state === 'crashed' && crashed.crashes === crashes0 + 1, { ...crashed, what });
  await page.click('#btnCrashRetry');
  await page.waitForTimeout(800);
  const after = await page.evaluate(() => ({ state: window.__dje.drone.state, blocked: window.__dje.pointBlockedByBuilding(window.__dje.drone.x, window.__dje.drone.z) }));
  check('deliberate crash: retry resets to open ground, landed', after.state === 'landed' && after.blocked === false, after);
}

// ---------- 6. delayed pack loading: takeoff while cells stream in, 0 crashes ----------
// (v1.4 live defect: cells arrive over the network after takeoff; a box
//  appearing around the climbing drone must nudge, never crash)
{
  const ctx2 = await browser.newContext({ viewport: { width: 800, height: 500 } });
  const pg = await ctx2.newPage();
  pg.on('pageerror', e => errors.push('DELAY PAGEERROR: ' + e.message.split('\n')[0]));
  await pg.route('**/data/packs/*.b64', route => setTimeout(() => route.continue(), 4000));
  await pg.goto(URL, { waitUntil: 'load', timeout: 60000 });
  await pg.waitForSelector('#startCard .card', { timeout: 30000 });
  await pg.click('#btnStartFree');
  await pg.waitForTimeout(500);
  for (const [name, [lat, lon]] of Object.entries({ 'CBD': PRESETS['Melbourne CBD'], 'Crown Melbourne': PRESETS['Crown Melbourne'], 'MCG': PRESETS['MCG'] })) {
    await pg.evaluate(([la, lo]) => { window.__dje.recenter(la, lo); }, [lat, lon]);
    await pg.waitForTimeout(200); // cells have NOT arrived yet
    const cellsAtTakeoff = await pg.evaluate(() => window.__dje.cells.size);
    const crashes0 = await pg.evaluate(() => window.__dje.drone.crashes);
    await pg.keyboard.press('Space');
    await pg.keyboard.down('KeyW'); // climb while the cells stream in
    let last = null;
    for (let i = 0; i < 60; i++) {
      await pg.waitForTimeout(200);
      last = await pg.evaluate(() => ({ state: window.__dje.drone.state, y: +window.__dje.drone.y.toFixed(1), crashes: window.__dje.drone.crashes, cells: window.__dje.cells.size }));
      if (last.state === 'crashed') break;
    }
    await pg.keyboard.up('KeyW');
    check(`delayed packs ${name}: takeoff while cells stream in, 0 crashes`, last.state === 'flying' && last.crashes === crashes0, { ...last, cellsAtTakeoff });
    await landIfFlying(pg);
  }
  await ctx2.close();
}

// ---------- 7. mode pill tap cycles modes; menu auto-hides on selection ----------
{
  // tap the pill and wait for the label to follow the mode (the pill now
  // updates synchronously in cycleMode, but poll anyway — headless frames
  // are ~1 s apart and updateHUD is throttled)
  async function tapModePill(expectMode, expectPill) {
    await page.click('#modePill');
    for (let i = 0; i < 20; i++) {
      const s = await page.evaluate(() => ({ mode: window.__dje.drone.mode, pill: document.querySelector('#modePill').textContent }));
      if (s.mode === expectMode && new RegExp(expectPill).test(s.pill)) return s;
      await page.waitForTimeout(250);
    }
    return await page.evaluate(() => ({ mode: window.__dje.drone.mode, pill: document.querySelector('#modePill').textContent }));
  }
  const mode0 = await page.evaluate(() => window.__dje.drone.mode);
  const mode1 = await tapModePill('sport', 'SPORT');
  const mode2 = await tapModePill('cine', 'CINE');
  const mode3 = await tapModePill('normal', 'NORMAL');
  check('mode pill: tap cycles Normal -> Sport -> Cine -> Normal', mode0 === 'normal' && mode1.mode === 'sport' && mode2.mode === 'cine' && mode3.mode === 'normal', { mode0, mode1, mode2, mode3 });

  await page.click('#btnMenu');
  await page.waitForTimeout(300);
  const menuOpen = await page.evaluate(() => !document.querySelector('#menuPanel').classList.contains('hidden'));
  await page.click('#btnMap');
  await page.waitForTimeout(300);
  const menuClosed = await page.evaluate(() => document.querySelector('#menuPanel').classList.contains('hidden'));
  check('menu auto-hide: picking a menu item closes the menu', menuOpen && menuClosed, { menuOpen, menuClosed });

  await page.click('#btnMenu');
  await page.waitForTimeout(300);
  await page.click('#btnFlyPanel');
  await page.waitForTimeout(300);
  const flyOpen = await page.evaluate(() => !document.querySelector('#flyPanel').classList.contains('hidden'));
  await page.click('#flyPanel [data-fly="-37.784,144.857"]'); // Braybrook
  await page.waitForTimeout(300);
  const flyClosed = await page.evaluate(() => document.querySelector('#flyPanel').classList.contains('hidden'));
  check('fly panel auto-hide: picking a preset closes the fly panel', flyOpen && flyClosed, { flyOpen, flyClosed });
}

// ---------- 8. My location: GPS granted recentres, denied warns and stays ----------
// granted: fresh context with a stubbed position (CBD road, known open ground)
{
  const ctxG = await browser.newContext({
    viewport: { width: 800, height: 500 },
    geolocation: { latitude: -37.813511, longitude: 144.96291 },
    permissions: ['geolocation'],
  });
  const pg = await ctxG.newPage();
  pg.on('pageerror', e => errors.push('GPS PAGEERROR: ' + e.message.split('\n')[0]));
  await pg.goto(URL, { waitUntil: 'load', timeout: 60000 });
  await pg.waitForSelector('#startCard .card', { timeout: 30000 });
  await pg.click('#btnStartFree');
  await pg.waitForTimeout(1000);
  await pg.click('#btnMenu');
  await pg.waitForTimeout(300);
  await pg.click('#btnFlyPanel');
  await pg.waitForTimeout(300);
  await pg.click('#btnGPS');
  let warn = '';
  // read warnMsg, not #warn: the on-screen text only lives 5 s, and a
  // headless evaluate can take 19 s while two swiftshader renderers
  // compete, so polling the DOM text misses the window — warnMsg persists
  for (let i = 0; i < 40; i++) {
    await pg.waitForTimeout(250);
    warn = await pg.evaluate(() => window.__dje.warnMsg);
    if (/GPS ±/.test(warn)) break;
  }
  const after = await pg.evaluate(() => ({ lat: window.__dje.origin.lat, lon: window.__dje.origin.lon }));
  check('GPS granted: moves to the GPS fix and shows accuracy', /GPS ±\d+ m/.test(warn) && Math.abs(after.lat - (-37.813511)) < 0.001 && Math.abs(after.lon - 144.96291) < 0.001, { after, warn });
  await ctxG.close();
}
// denied: default context (no geolocation permission) — must warn and stay put
{
  const ctxD = await browser.newContext({ viewport: { width: 800, height: 500 } });
  const pg = await ctxD.newPage();
  await pg.goto(URL, { waitUntil: 'load', timeout: 60000 });
  await pg.waitForSelector('#startCard .card', { timeout: 30000 });
  await pg.click('#btnStartFree');
  await pg.waitForTimeout(1000);
  const before = await pg.evaluate(() => ({ lat: window.__dje.origin.lat, lon: window.__dje.origin.lon }));
  await pg.click('#btnMenu');
  await pg.waitForTimeout(300);
  await pg.click('#btnFlyPanel');
  await pg.waitForTimeout(300);
  await pg.click('#btnGPS');
  let warn = '';
  for (let i = 0; i < 20; i++) {
    await pg.waitForTimeout(500);
    warn = await pg.evaluate(() => document.querySelector('#warn').textContent);
    if (/denied|unavailable|timed out/i.test(warn)) break;
  }
  const after = await pg.evaluate(() => ({ lat: window.__dje.origin.lat, lon: window.__dje.origin.lon }));
  check('GPS denied: warns and stays where it was', /denied|unavailable|timed out/i.test(warn) && after.lat === before.lat && after.lon === before.lon, { before, after, warn });
  await ctxD.close();
}

// ---------- 8. v1.4.3: ground shapes do not fade (grass flicker fix) ----------
// Video 2 proved the flicker: episodic green/tan bursts while hovering as
// late cells fade in over 0.7 s; settled hover is pixel-frozen. Ground
// shapes (park/urban/road/lines) now render at full opacity from birth;
// only buildings (+ water) still fade.
{
  async function grabBack(pg) {
    const b64 = await pg.evaluate(() => new Promise(res => {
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
  function nearGroundChanged(a, b) {
    const { w, h } = a;
    const y0 = Math.floor(h * 0.60), y1 = Math.floor(h * 0.90);
    const x0 = Math.floor(w * 0.20), x1 = Math.floor(w * 0.80);
    let tot = 0, ch = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * w + x) * 4;
      const d = Math.abs(a.px[i] - b.px[i]) + Math.abs(a.px[i + 1] - b.px[i + 1]) + Math.abs(a.px[i + 2] - b.px[i + 2]);
      tot++;
      if (d > 25) ch++;
    }
    return +(100 * ch / tot).toFixed(2);
  }
  // 8a. hover settled at Emu Road: near ground frozen between grabs 2 s apart
  await page.evaluate(() => { window.__dje.recenter(-37.5527, 144.729, 'Emu Road'); });
  await waitForCells(page, 20);
  await page.waitForTimeout(3000);
  await page.evaluate(() => {
    const d = window.__dje.drone;
    d.state = 'landed'; d.y = 28; d.heading = 85 * Math.PI / 180; d.gimbal = 0; d.vx = 0; d.vz = 0; d.vy = 0;
  });
  await page.waitForTimeout(1500);
  const g1 = await grabBack(page);
  await page.waitForTimeout(2000);
  const g2 = await grabBack(page);
  const hoverCh = nearGroundChanged(g1, g2);
  check('v1.4.3 hover settled: near ground frozen (changed < 0.5%)', hoverCh < 0.5, { changedPct: hoverCh });

  // 8b+8c. delayed packs: ground opaque from birth, buildings still fade —
  // first on arrival, then again after teleporting +900 m east twice
  // (streaming under motion, the phone's case). The check is per NEW cell
  // (keys not present before the move): a whole-scene check would pass
  // vacuously on old cells after a teleport. The building ramp itself was
  // observed directly in probe /tmp/dje-grass9.mjs (opacity 0 -> 0.71 -> 1);
  // swiftshader frames are ~1 s apart during the build burst, so a mid-ramp
  // sample is timing luck — the harness asserts the fade mechanism instead
  // (building material is a transparent fade material, ending at opacity 1).
  async function pollArrival(pg, label, beforeKeys) {
    let groundOpaque = false, bldgFadeMat = false, bldgFinal = null;
    for (let i = 0; i < 200; i++) {
      const s = await pg.evaluate((bk) => {
        const beforeSet = new Set(bk);
        const out = { cells: window.__dje.cells.size, fading: 0, newSeen: 0, parkOk: false, bldgFade: false, bldgOp: null };
        for (const [k, c] of window.__dje.cells) {
          if (c.fade < 1) out.fading++;
          if (beforeSet.has(k)) continue;
          out.newSeen++;
          c.group.traverse(o => {
            const m = o.material;
            if (!m || !m.userData || !m.userData.isCellClone) return;
            const hex = m.color ? m.color.getHex() : 0;
            if (hex === 0x4d7a35 && m.opacity === 1 && !m.transparent) out.parkOk = true;
            if (hex === 0xb8a88e) { if (m.transparent) out.bldgFade = true; out.bldgOp = +m.opacity.toFixed(2); }
          });
        }
        return out;
      }, beforeKeys);
      if (s.parkOk) groundOpaque = true;
      if (s.bldgFade) bldgFadeMat = true;
      if (s.bldgOp !== null) bldgFinal = s.bldgOp;
      if (s.newSeen > 0 && s.fading === 0 && s.cells >= 25) break;
      await pg.waitForTimeout(100);
    }
    check(`v1.4.3 ${label}: ground opaque from birth while cells fade in`, groundOpaque, { groundOpaque });
    check(`v1.4.3 ${label}: buildings still fade (transparent fade material, end opacity 1)`, bldgFadeMat && bldgFinal === 1, { bldgFadeMat, bldgFinal });
  }
  async function cellKeys(pg) {
    return pg.evaluate(() => [...window.__dje.cells.keys()]);
  }
  const ctx3 = await browser.newContext({ viewport: { width: 800, height: 500 } });
  const pg = await ctx3.newPage();
  pg.on('pageerror', e => errors.push('FADE PAGEERROR: ' + e.message.split('\n')[0]));
  await pg.route('**/data/packs/*.b64', route => setTimeout(() => route.continue(), 3000));
  await pg.goto(URL, { waitUntil: 'load', timeout: 60000 });
  await pg.waitForSelector('#startCard .card', { timeout: 30000 });
  await pg.click('#btnStartFree');
  await pg.waitForTimeout(500);
  await pg.evaluate(() => { window.__dje.recenter(-37.5527, 144.729, 'Emu Road'); });
  await pollArrival(pg, 'delayed arrival', []);
  for (const hop of [1, 2]) {
    const before = await cellKeys(pg);
    await pg.evaluate(() => { window.__dje.drone.x += 900; });
    await pollArrival(pg, `teleport +900 m east x${hop}`, before);
  }
  await ctx3.close();
}

async function satState(pg) {
  return pg.evaluate(() => {
    let park = 0, parkHidden = 0, urban = 0, urbanHidden = 0, road = 0, roadHidden = 0;
    window.__dje.scene.traverse(o => {
      const m = o.material;
      if (!m || !m.color) return;
      const hex = m.color.getHex();
      if (hex === 0x4d7a35) { park++; if (!o.visible) parkHidden++; }
      else if (hex === 0x8a8578) { urban++; if (!o.visible) urbanHidden++; }
      else if (hex === 0x3c3f44) { road++; if (!o.visible) roadHidden++; }
    });
    // v1.4.8 invariant: no park/urban shape is EVER hidden — the per-shape
    // hiding was removed in v1.4.7 and the satellite itself is OFF in
    // v1.4.8, so there is no code left that can hide a shape. Any hidden
    // shape is a regression.
    return { active: window.__dje.satActive, loaded: window.__dje.satLoaded, planeVisible: window.__dje.satMesh.visible, planeY: window.__dje.satPlaneY, park, parkHidden, urban, urbanHidden, road, roadHidden };
  });
}

// ---------- 9. v1.4.8: satellite OFF — no fetches, no plane, procedural ground ----------
// v1.4.7 did not fix the flicker: the user tested it on 2 Dec and it still
// flickered, on his PC as well as his phone. His call: turn the satellite
// stuff off, it's unreliable. So SAT_ENABLED=false gates the whole path —
// no tile fetches, no plane, no IndexedDB cache open — and the ground is
// the v1.4.3 procedural vector ground again. This section asserts that:
// (a) zero requests reach the tile host over a full hover session (a route
// that counts + aborts any attempt, plus a request listener as a second net),
// (b) the satellite state stays inert (inactive, 0 loaded, no region, plane
// hidden) while the 700 ms tick runs, (c) no park/urban shape is ever
// hidden, and (d) the ground is pixel-stable while hovering at the Crown
// preset, sampled at full frame rate (rAF, once per rendered frame — 2 fps
// sampling aliased away the video 4 flip and the video 5 flash).
{
  const ctx9 = await browser.newContext({ viewport: { width: 400, height: 250 } });
  const pg = await ctx9.newPage();
  pg.on('pageerror', e => errors.push('SATOFF PAGEERROR: ' + e.message.split('\n')[0]));
  let satRequests = 0, satRequestsSeen = 0;
  pg.on('request', r => { if (r.url().includes('arcgisonline.com')) satRequestsSeen++; });
  await pg.route('**/server.arcgisonline.com/**', route => { satRequests++; return route.abort(); });
  await pg.goto(URL, { waitUntil: 'load', timeout: 60000 });
  await pg.waitForSelector('#startCard .card', { timeout: 30000 });
  await pg.click('#btnStartFree');
  await pg.waitForTimeout(500);
  // hover at the Crown preset, like video 5: ALT ~18 m, heading west
  await pg.evaluate(() => { window.__dje.recenter(-37.825002, 144.95777, 'Crown Melbourne'); });
  await waitForCells(pg, 20);
  await pg.waitForTimeout(3000);
  await pg.evaluate(() => {
    const d = window.__dje.drone;
    d.state = 'flying'; d.y = 18; d.heading = 270 * Math.PI / 180; d.gimbal = 0;
    d.vx = 0; d.vy = 0; d.vz = 0;
  });
  // full-rate sampler: bottom nearest-ground patches (the video 5 flash
  // location) + a centre control patch, every rendered frame.
  await pg.evaluate(() => {
    window.__offLog = [];
    const cv = document.querySelector('#scene canvas');
    const gl = cv.getContext('webgl2') || cv.getContext('webgl');
    function patch(xf, yfTop, wf, hf) {
      const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
      const w = Math.max(4, Math.round(W * wf)), h = Math.max(4, Math.round(H * hf));
      const x = Math.round(W * xf), y = Math.round(H * (1 - yfTop - hf));
      const buf = new Uint8Array(w * h * 4);
      gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      let sr = 0, sg = 0, sb = 0; const n = w * h;
      for (let i = 0; i < n; i++) { sr += buf[i * 4]; sg += buf[i * 4 + 1]; sb += buf[i * 4 + 2]; }
      return { r: +(sr / n).toFixed(1), g: +(sg / n).toFixed(1), b: +(sb / n).toFixed(1) };
    }
    function sample() {
      requestAnimationFrame(sample);
      const dje = window.__dje;
      window.__offLog.push({
        active: dje.satActive, loaded: dje.satLoaded, region: dje.satRegion, planeVis: dje.satMesh.visible,
        bl: patch(0.06, 0.88, 0.10, 0.08),
        bm: patch(0.25, 0.88, 0.10, 0.08),
        bc: patch(0.45, 0.88, 0.10, 0.08),
        ctr: patch(0.38, 0.64, 0.05, 0.08),
      });
    }
    requestAnimationFrame(sample);
  });
  await pg.waitForTimeout(30000);
  const off = await pg.evaluate(() => window.__offLog);
  const st = await satState(pg);
  await ctx9.close();
  // a transient change is a mean-colour move > 20 in any channel between
  // consecutive sampled frames; the settled procedural ground is frozen
  // (section 8), so zero are allowed here.
  const changeOf = (a, b) => Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b));
  const keys = ['bl', 'bm', 'bc', 'ctr'];
  const changes = { bl: 0, bm: 0, bc: 0, ctr: 0 };
  for (let i = 1; i < off.length; i++) for (const k of keys) if (changeOf(off[i - 1][k], off[i][k]) > 20) changes[k]++;
  const maxChanges = Math.max(...Object.values(changes));
  const inert = off.length > 0 && off.every(e => !e.active && e.loaded === 0 && e.region === null && !e.planeVis);
  check('v1.4.8 satellite OFF: zero tile-host requests in 30 s of hovering', satRequests === 0 && satRequestsSeen === 0, { satRequests, satRequestsSeen });
  check('v1.4.8 satellite OFF: state inert (inactive, 0 loaded, no region, plane hidden)', inert && !st.active && st.loaded === 0 && !st.planeVisible, { samples: off.length, inert, st });
  check('v1.4.8 satellite OFF: park/urban shapes always visible', st.park > 0 && st.parkHidden === 0 && st.urban > 0 && st.urbanHidden === 0 && st.roadHidden === 0, st);
  check('v1.4.8 satellite OFF: ground pixel-stable at Crown, full frame rate', off.length >= 5 && maxChanges === 0, { samples: off.length, maxChanges, changes });
}

// ---------- 10. v1.4.10: mid-ground fbm — fine octaves fade with distance ----------
// CORRECTION to the v1.4.10 diagnosis (recorded here so nobody re-litigates
// it): the diagnosis claimed a 1 cm camera move flipped 7% of "mid-ground"
// pixels by fbm aliasing. That measurement was CONFOUNDED. The band it
// used (rows 30-45%) is mostly SKY, and the sky's clouds drift with real
// time (uTime = wall clock) — a static hover with NO camera move changes
// 4.4% of that band in 1.5 s, and the diff image is white across the whole
// sky while the ground stays black. The flat-material A/B is decisive:
// swapping every textured material for a flat one leaves the shimmer
// UNCHANGED (far 4.66% vs 4.84%, mid 0.71% vs 0.66%). The ground fbm is
// NOT the flicker source, and the fwidth attenuation in textured() does
// not move the measured numbers — it is kept as correct distant-ground
// anti-aliasing (sub-pixel octaves are objectively undersampled), not as
// the flicker fix. The ground itself is pixel-frozen when the camera is
// still (0% static). What changes while hovering is the SKY (cloud drift)
// and, secondarily, edge parallax when the camera moves. The user's
// "flickery AF" on desktop is therefore a sky/water issue, not a ground
// fbm issue — the next fix belongs there, not here.
// This section therefore asserts the GROUND truthfully (per-pixel
// readPixels, not patch means): static hover frozen, and the sky band
// free of sharp flips. There is deliberately NO "1 cm move" check here:
// at the harness's 800x500 viewport a 1 cm move flips 7.8% of mid-band
// pixels EVEN WITH FLAT MATERIALS (7.97% flat vs 7.8% textured), so the
// move test measures edge parallax — normal 3D behaviour, strongly
// resolution-dependent (0.66% at 640x400) — not fbm aliasing, and no
// ground-shader fix can make it pass. The fbm contributes ~0% to it at
// either resolution.
{
  async function grabMid(pg) {
    const b64 = await pg.evaluate(() => new Promise(res => {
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
  function bandChanged(a, b, y0f, y1f) {
    const { w, h } = a;
    const y0 = Math.floor(h * y0f), y1 = Math.floor(h * y1f);
    const x0 = Math.floor(w * 0.1), x1 = Math.floor(w * 0.9);
    let tot = 0, ch = 0, sumD = 0, maxD = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * w + x) * 4;
      const d = Math.abs(a.px[i] - b.px[i]) + Math.abs(a.px[i + 1] - b.px[i + 1]) + Math.abs(a.px[i + 2] - b.px[i + 2]);
      tot++; sumD += d; if (d > maxD) maxD = d;
      if (d > 20) ch++;
    }
    return { changedPct: +(100 * ch / tot).toFixed(2), meanD: +(sumD / tot).toFixed(2), maxD };
  }
  // hover at Crown, ALT 18 m, heading west, level gimbal, zero velocity.
  // Wait for the FULL 25-cell ring AND for the count to be stable — a
  // late cell arriving mid-test would pop new ground into the band and
  // read as a flicker (that is what failed this check once at 7.8%).
  await page.evaluate(() => { window.__dje.recenter(-37.825002, 144.95777, 'Crown Melbourne'); });
  for (let i = 0; i < 120; i++) {
    const n = await page.evaluate(() => window.__dje.cells.size);
    if (n >= 25) {
      await page.waitForTimeout(1000);
      if (await page.evaluate(() => window.__dje.cells.size) === n) break;
    }
    await page.waitForTimeout(1000);
  }
  await page.waitForTimeout(3000);
  await page.evaluate(() => {
    const d = window.__dje.drone;
    d.state = 'flying'; d.y = 18; d.heading = -Math.PI / 2; d.gimbal = 0;
    d.vx = 0; d.vz = 0; d.vy = 0; d.x = 0; d.z = 0;
  });
  await page.waitForTimeout(2000);
  const m0 = await grabMid(page);
  await page.waitForTimeout(1500);
  const m1 = await grabMid(page);
  const stat = bandChanged(m0, m1, 0.55, 0.75);
  check('v1.4.10 static hover: ground band pixel-identical (changed 0%)', stat.changedPct === 0, stat);
  // sky: the horizon cloud band is the thing that actually shimmered
  // (4.4% changed per 1.5 s static before the fix, maxD 79-86). The
  // attenuated clouds still drift (that is intended motion, and the
  // changed% varies with how far uTime jumps between headless frames),
  // but the sharp per-pixel flips are gone: assert the worst single-pixel
  // jump stays well below the pre-fix 79-86.
  const skyStat = bandChanged(m0, m1, 0.30, 0.45);
  check('v1.4.10 static hover: sky band has no sharp flips (maxD < 65, was 79-86)', skyStat.maxD < 65, skyStat);
  await landIfFlying(page);
}

// ---------- 11. v1.4.11: baked grain texture replaces per-fragment fbm ----------
// The user said the ground "absolutely flickers" on his phone. The
// per-fragment fbm is gone from the ground/building materials: a 256x256
// value-noise tile baked once at startup is sampled with world-space UVs,
// so distant ground is downsampled by the GPU's mipmaps instead of
// re-rolling noise. Assert the texture exists with the right shape AND
// that a compiled ground material actually carries the uGrain uniform
// (the texture existing alone would prove nothing).
{
  const grain = await page.evaluate(() => {
    const t = window.__dje.grainTex;
    if (!t || !t.isTexture) return null;
    let sampled = false;
    window.__dje.scene.traverse(o => {
      const m = o.material;
      if (m && m.userData && m.userData.shader && m.userData.shader.uniforms && m.userData.shader.uniforms.uGrain) sampled = true;
    });
    return {
      isTexture: t.isTexture,
      w: t.image && t.image.width, h: t.image && t.image.height,
      isCanvas: t.image instanceof HTMLCanvasElement,
      wrapS: t.wrapS, wrapT: t.wrapT,
      mipmaps: t.generateMipmaps,
      minFilter: t.minFilter,
      sampled
    };
  });
  check('v1.4.11 grain texture exists: 256x256 canvas, repeat wrap, mipmaps on', grain && grain.isTexture && grain.isCanvas && grain.w === 256 && grain.h === 256 && grain.wrapS === 1000 && grain.wrapT === 1000 && grain.mipmaps && grain.minFilter === 1008, grain);
  check('v1.4.11 a compiled ground material samples the grain texture (uGrain uniform)', grain && grain.sampled === true, grain);
}

check('no page errors', errors.length === 0, errors.slice(0, 3));
await browser.close();
console.log(`\nv1.4.11 harness: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
