// Spot-check baked cells against real OSM footprints.
// Usage: node spotcheck.mjs <cells-dir> <lon> <lat> <label> [<lon> <lat> <label> ...]
// For each target: finds the nearest building ring in the containing cell and
// reports the distance (m) from the target point to the ring (0 = inside it).
import { readFileSync } from 'node:fs';
import { decodeCell } from './decode.mjs';

const M_LAT = 110540.0;
const M_LON = 111320.0 * Math.cos(-37.784 * Math.PI / 180);
const args = process.argv.slice(2);
const dir = args[0];
const targets = [];
for (let i = 1; i + 2 < args.length + 1; i += 3) targets.push({ lon: +args[i], lat: +args[i + 1], label: args[i + 2] });

function pointToRingDist(px, py, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi) + xi)) inside = !inside;
  }
  if (inside) return 0;
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % ring.length];
    const dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy;
    let t = L2 ? ((px - x1) * dx + (py - y1) * dy) / L2 : 0;
    t = Math.max(0, Math.min(1, t));
    const d = Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
    if (d < best) best = d;
  }
  return best;
}

for (const t of targets) {
  const cx = Math.floor(t.lon / 0.01), cy = Math.floor(t.lat / 0.01);
  const path = `${dir}/${cx}_${cy}.bin`;
  let buf;
  try { buf = readFileSync(path); } catch { console.log(`FAIL ${t.label}: no cell file ${cx}_${cy}.bin`); continue; }
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const c = decodeCell(ab);
  if (!c) { console.log(`FAIL ${t.label}: decode failed`); continue; }
  const w = cx * 0.01, s = cy * 0.01;
  const tu = Math.round((t.lon - w) * M_LON), tv = Math.round((t.lat - s) * M_LAT);
  let best = { d: Infinity, h: null };
  for (const b of c.buildings) {
    const d = pointToRingDist(tu, tv, b.rings[0]);
    if (d < best.d) best = { d, h: b.h };
  }
  const verdict = best.d <= 10 ? 'PASS' : 'FAIL';
  console.log(`${verdict} ${t.label}: nearest building ${best.d.toFixed(1)} m away (height ${best.h} m), cell ${cx}_${cy} has ${c.buildings.length} buildings`);
}
