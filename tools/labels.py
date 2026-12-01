#!/usr/bin/env python3
"""Bake street-name labels for djoogleearth — GeoJSONSeq -> data/labels/<px>_<py>.bin/.b64

One streaming pass over tools/data/victoria.geojsonseq (1.7 GB, never
loaded into memory). Output mirrors the DJEP pack grid: pack region
(px, py) covers cells cx in [px*10, px*10+9], cy in [py*10, py*10+9]
(floor division, same as tools/pack.py).

Rules (see task):
  * Only LineString features with highway in HIGHWAYS and a non-empty
    string `name`. Everything else is skipped.
  * Only features whose bbox intersects the metro bbox.
  * Ways shorter than MIN_LEN_M (25 m) are dropped.
  * Chunking: one label per ~CHUNK_M (250 m by default, see the note
    at CHUNK_M) of along-way distance, at the chunk midpoint, with
    the chunk's direction as the label angle.
    Chunks are [0,250), [250,500), ...; a trailing chunk shorter than
    half the spacing (125 m) emits no label — its direction is too
    noisy to be worth a label. So a 25-374 m way yields 1 label,
    375-624 m yields 2, etc.
  * Dedupe: same name (case-insensitive, stripped) within DEDUPE_M
    (200 m by default, see the note at CHUNK_M) of an already-emitted
    label is skipped. Spatial hash on a DEDUPE_M grid, 3x3
    neighbourhood, Euclidean check.
  * Names longer than MAX_NAME_CHARS (48) are skipped. Names are stripped.
  * Angle: compass bearing of the chunk direction, 0 = north, 90 = east,
    modulo 180 (undirected), stored as an integer 0-179.
  * Only labels whose midpoint falls inside the metro bbox are emitted
    (a way may straddle the boundary; the bbox test is the coarse filter).

File format "DJEL" (mirrors DJE1 varint style; uvarint/zigzag helpers
are imported from tools/tile.py, with local copies as fallback):
  magic 'DJEL', uvarint N (label count), then per label:
    uvarint name byte-length + UTF-8 name bytes
    zigzag-varint cx, zigzag-varint cy (absolute cell indices)
    uvarint u, uvarint v (integer metres east/north of the cell SW
      corner: u = round((lon - cx*0.01) * M_LON),
      v = round((lat - cy*0.01) * M_LAT))
    uvarint angle (0-179)
Labels within a region are sorted by (cy, cx, name, u, v) so output is
deterministic. Only regions with >= 1 label are written. The .bin files
are local build output (gitignored, like data/packs/*.bin); the .b64
files (base64 -w0 equivalent, no wrapping) are what ships in the repo.

Usage:
  python3 tools/labels.py [--in tools/data/victoria.geojsonseq]
                          [--out data/labels] [--chunk 250] [--dedupe 200]
"""
import argparse
import base64
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
try:
    from tile import M_LAT, M_LON, uvarint, zigzag
except ImportError:  # standalone copy: same constants/helpers as tile.py
    M_LAT = 110540.0
    M_LON = 111320.0 * math.cos(math.radians(-37.784))

    def uvarint(n):
        out = bytearray()
        while True:
            b = n & 0x7F
            n >>= 7
            if n:
                out.append(b | 0x80)
            else:
                out.append(b)
                return bytes(out)

    def zigzag(n):
        return (n << 1) if n >= 0 else ((-n << 1) - 1)

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CELL_DEG = 0.01
PACK_SIZE = 10

LON_W, LAT_S, LON_E, LAT_N = 144.30, -38.60, 145.70, -37.30
HIGHWAYS = {'motorway', 'trunk', 'primary', 'secondary', 'tertiary',
            'unclassified', 'residential'}
MIN_LEN_M = 25.0
# Defaults tightened after measuring the first pass: at the originally
# specified 250 m chunk / 200 m dedupe the bake was 153,102 labels /
# 4.83 MiB base64 — over the ~3 MiB budget — and chunk spacing alone
# barely moves it (400 m -> 4.14 MiB, 1000 m -> 3.55 MiB), because most
# labels are one per short OSM way, not one per chunk of a long way:
# OSM splits a street into many short ways, each yielding a label, and
# consecutive midpoints sit just outside a 200 m dedupe radius. The
# dedupe radius is the lever that actually collapses those (same
# street, neighbouring segments). Measured curve (base64 total):
#   250/200 -> 4.83 MiB | 350/200 -> 4.29 MiB | 350/350 -> 3.30 MiB
#   400/400 -> 3.16 MiB | 500/500 -> 2.98 MiB (95,590 labels)
# v1.4 shipped the 500/500 bake and the live check found no street names
# anywhere: a flat label is edge-on from FPV at 2 m, and 500 m spacing
# put the nearest midpoint 130-150 m from most spawns. v1.4.1 switched
# to 250/200 (and billboard sprites) — density beats the size budget
# when the alternative is labels nobody can read. Override with --chunk /
# --dedupe to reproduce the 500/500 bake.
CHUNK_M = 250.0
DEDUPE_M = 200.0
MAX_NAME_CHARS = 48


def decode_uvarint(data, pos):
    """Inverse of uvarint: returns (value, new_pos)."""
    result, shift = 0, 0
    while True:
        b = data[pos]
        pos += 1
        result |= (b & 0x7F) << shift
        if not (b & 0x80):
            return result, pos
        shift += 7


def decode_zigzag(n):
    return (n >> 1) if (n & 1) == 0 else -((n >> 1) + 1)


def decode_djel(data):
    """Decode a DJEL blob -> list of (name, cx, cy, u, v, angle)."""
    if data[:4] != b'DJEL':
        raise ValueError('bad magic: %r' % data[:4])
    n, pos = decode_uvarint(data, 4)
    labels = []
    for _ in range(n):
        ln, pos = decode_uvarint(data, pos)
        name = data[pos:pos + ln].decode('utf-8')
        pos += ln
        cx, pos = decode_uvarint(data, pos)
        cx = decode_zigzag(cx)
        cy, pos = decode_uvarint(data, pos)
        cy = decode_zigzag(cy)
        u, pos = decode_uvarint(data, pos)
        v, pos = decode_uvarint(data, pos)
        angle, pos = decode_uvarint(data, pos)
        labels.append((name, cx, cy, u, v, angle))
    if pos != len(data):
        raise ValueError('trailing bytes: decoded %d of %d' % (pos, len(data)))
    return labels


def encode_region(labels):
    """labels: list of (name, cx, cy, u, v, angle) -> DJEL bytes."""
    buf = bytearray(b'DJEL')
    buf += uvarint(len(labels))
    for name, cx, cy, u, v, angle in labels:
        nb = name.encode('utf-8')
        buf += uvarint(len(nb)) + nb
        buf += uvarint(zigzag(cx)) + uvarint(zigzag(cy))
        buf += uvarint(u) + uvarint(v) + uvarint(angle)
    return bytes(buf)


def way_lengths_m(coords):
    """coords: [(lon, lat)...] -> (segment lengths in m, total m).

    Lengths are computed in equirectangular metres with the app's
    constants (same as tile.py), segment by segment.
    """
    segs = []
    total = 0.0
    for (lon1, lat1), (lon2, lat2) in zip(coords, coords[1:]):
        dx = (lon2 - lon1) * M_LON
        dy = (lat2 - lat1) * M_LAT
        d = math.hypot(dx, dy)
        segs.append(d)
        total += d
    return segs, total


def point_at(coords, segs, dist):
    """Interpolate the (lon, lat) at `dist` metres along the way."""
    if dist <= 0:
        return coords[0]
    acc = 0.0
    for (lon1, lat1), (lon2, lat2), d in zip(coords, coords[1:], segs):
        if d == 0:
            continue
        if acc + d >= dist:
            t = (dist - acc) / d
            return (lon1 + (lon2 - lon1) * t, lat1 + (lat2 - lat1) * t)
        acc += d
    return coords[-1]


def chunk_labels(name, hw, coords):
    """Yield (lon, lat, angle) for each chunk of a way.

    Chunks are CHUNK_M windows from the way start; the label sits at
    the chunk midpoint and the angle is the bearing of the chunk's
    start->end direction. A trailing chunk under half a spacing long
    emits nothing.
    """
    segs, total = way_lengths_m(coords)
    if total < MIN_LEN_M:
        return None, total  # (labels, total length); None = too short
    labels = []
    start = 0.0
    while start < total:
        end = min(start + CHUNK_M, total)
        if end - start < CHUNK_M / 2 and start > 0:
            break  # short tail: skip, its direction is noise
        p0 = point_at(coords, segs, start)
        p1 = point_at(coords, segs, end)
        pm = point_at(coords, segs, (start + end) / 2)
        dx = (p1[0] - p0[0]) * M_LON
        dy = (p1[1] - p0[1]) * M_LAT
        angle = int(round(math.degrees(math.atan2(dx, dy)))) % 180
        labels.append((pm[0], pm[1], angle))
        start = end
    return labels, total


def main():
    global CHUNK_M, DEDUPE_M
    ap = argparse.ArgumentParser()
    ap.add_argument('--in', dest='inp',
                    default=os.path.join(REPO, 'tools', 'data',
                                         'victoria.geojsonseq'))
    ap.add_argument('--out', dest='out',
                    default=os.path.join(REPO, 'data', 'labels'))
    ap.add_argument('--chunk', type=float, default=CHUNK_M,
                    help='label spacing in metres (default 250)')
    ap.add_argument('--dedupe', type=float, default=DEDUPE_M,
                    help='same-name dedupe radius in metres (default 200)')
    args = ap.parse_args()
    CHUNK_M = args.chunk
    DEDUPE_M = args.dedupe

    regions = {}  # (px, py) -> [(name, cx, cy, u, v, angle)]
    # Dedupe spatial hash: DEDUPE_M grid cell -> [(norm_name, x_m, y_m)]
    grid = {}
    stats = {'lines': 0, 'candidates': 0, 'ways': 0, 'too_short': 0,
             'too_long_name': 0, 'dropped_dedupe': 0, 'dropped_outside': 0,
             'emitted': 0}
    by_highway = {}

    def is_dupe(norm, x, y):
        gx, gy = int(math.floor(x / DEDUPE_M)), int(math.floor(y / DEDUPE_M))
        for ax in (gx - 1, gx, gx + 1):
            for ay in (gy - 1, gy, gy + 1):
                for (n2, x2, y2) in grid.get((ax, ay), ()):
                    if n2 == norm and math.hypot(x - x2, y - y2) < DEDUPE_M:
                        return True
        grid.setdefault((gx, gy), []).append((norm, x, y))
        return False

    with open(args.inp, 'r', encoding='utf-8') as f:
        for line in f:
            stats['lines'] += 1
            # Fast pre-filter before JSON parsing: must be a LineString
            # carrying a highway tag and a name. (The file's lines start
            # with a \x1e record separator; strip() removes it.)
            if '"LineString"' not in line:
                continue
            if '"highway"' not in line or '"name"' not in line:
                continue
            line = line.strip().lstrip('\x1e')
            if not line:
                continue
            try:
                feat = json.loads(line)
            except json.JSONDecodeError:
                continue
            stats['candidates'] += 1
            props = feat.get('properties') or {}
            hw = props.get('highway')
            if hw not in HIGHWAYS:
                continue
            name = props.get('name')
            if not isinstance(name, str):
                continue
            name = name.strip()
            if not name:
                continue
            if len(name) > MAX_NAME_CHARS:
                stats['too_long_name'] += 1
                continue
            coords = (feat.get('geometry') or {}).get('coordinates')
            if not coords or len(coords) < 2:
                continue
            # Coarse bbox filter: feature must intersect the metro bbox.
            lons = [p[0] for p in coords]
            lats = [p[1] for p in coords]
            if (max(lons) < LON_W or min(lons) > LON_E
                    or max(lats) < LAT_S or min(lats) > LAT_N):
                continue
            stats['ways'] += 1
            labels, total = chunk_labels(name, hw, coords)
            if labels is None:
                stats['too_short'] += 1
                continue
            norm = name.casefold()
            for lon, lat, angle in labels:
                if not (LON_W <= lon <= LON_E and LAT_S <= lat <= LAT_N):
                    stats['dropped_outside'] += 1
                    continue
                x, y = lon * M_LON, lat * M_LAT
                if is_dupe(norm, x, y):
                    stats['dropped_dedupe'] += 1
                    continue
                cx = int(math.floor(lon / CELL_DEG))
                cy = int(math.floor(lat / CELL_DEG))
                u = int(round((lon - cx * CELL_DEG) * M_LON))
                v = int(round((lat - cy * CELL_DEG) * M_LAT))
                px, py = cx // PACK_SIZE, cy // PACK_SIZE
                regions.setdefault((px, py), []).append(
                    (name, cx, cy, u, v, angle))
                by_highway[hw] = by_highway.get(hw, 0) + 1
                stats['emitted'] += 1

    os.makedirs(args.out, exist_ok=True)
    total_bin = total_b64 = 0
    sizes = []
    for (px, py), labels in sorted(regions.items()):
        labels.sort(key=lambda t: (t[2], t[1], t[0], t[3], t[4]))
        blob = encode_region(labels)
        b64 = base64.b64encode(blob)
        bin_path = os.path.join(args.out, '%d_%d.bin' % (px, py))
        b64_path = os.path.join(args.out, '%d_%d.b64' % (px, py))
        with open(bin_path, 'wb') as fh:
            fh.write(blob)
        with open(b64_path, 'wb') as fh:
            fh.write(b64)
        total_bin += len(blob)
        total_b64 += len(b64)
        sizes.append((len(blob), len(b64), px, py, len(labels)))
    sizes.sort(reverse=True)

    print('lines scanned: %d  JSON-parsed candidates: %d  named ways '
          'in-highway-set intersecting metro: %d'
          % (stats['lines'], stats['candidates'], stats['ways']))
    print('dropped: too short (<%.0f m): %d  name >%d chars: %d  '
          'dedupe (same name within %.0f m): %d  chunk midpoint '
          'outside metro: %d'
          % (MIN_LEN_M, stats['too_short'], MAX_NAME_CHARS,
             stats['too_long_name'], DEDUPE_M, stats['dropped_dedupe'],
             stats['dropped_outside']))
    print('labels emitted: %d  regions: %d' % (stats['emitted'], len(sizes)))
    print('total binary: %d bytes (%.2f MiB)  total base64: %d bytes '
          '(%.2f MiB)' % (total_bin, total_bin / 1048576,
                          total_b64, total_b64 / 1048576))
    if sizes:
        print('largest region: %d_%d  %d labels  %d bin bytes  %d b64 bytes'
              % (sizes[0][2], sizes[0][3], sizes[0][4], sizes[0][0],
                 sizes[0][1]))
    print('labels by highway:')
    for hw in sorted(by_highway, key=lambda h: -by_highway[h]):
        print('  %-12s %d' % (hw, by_highway[hw]))

    # Round-trip verification: decode the largest region back and check
    # it re-encodes byte-identical, then print 5 sample labels.
    if sizes:
        _, _, px, py, _ = sizes[0]
        path = os.path.join(args.out, '%d_%d.bin' % (px, py))
        with open(path, 'rb') as fh:
            blob = fh.read()
        decoded = decode_djel(blob)
        assert encode_region(decoded) == blob, 'round-trip mismatch'
        assert len(decoded) == sizes[0][4]
        print('round-trip OK: %d_%d.bin decodes to %d labels and '
              're-encodes byte-identical' % (px, py, len(decoded)))
        print('sample labels from %d_%d:' % (px, py))
        step = max(1, len(decoded) // 5)
        for lab in decoded[::step][:5]:
            print('  name=%r cell=(%d,%d) u=%d v=%d angle=%d'
                  % (lab[0], lab[1], lab[2], lab[3], lab[4], lab[5]))
    return 0


if __name__ == '__main__':
    sys.exit(main())
