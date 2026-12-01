import { readFileSync } from 'node:fs';
import { decodeCell } from './decode.mjs';
// Fixture ships as base64 text: the GitHub push connector only carries UTF-8.
const buf = Buffer.from(readFileSync('cells/14485_-3779.b64', 'utf8').trim(), 'base64');
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
const c = decodeCell(ab);
const hs = c.buildings.map(b=>b.h).sort((a,b)=>a-b);
console.log('buildings:', JSON.stringify(c.buildings.map(b=>({h:b.h, first:b.rings[0][0]}))));
console.log('roads:', c.roads.length, 'rivers:', c.rivers.length, 'parks:', c.parks.length, 'urban:', c.urban.length);
console.log(hs.join()==='6,12,25' && c.buildings.length===3 && c.roads.length===1 ? 'CODEC OK' : 'CODEC FAIL');
