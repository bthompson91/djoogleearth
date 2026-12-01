#!/usr/bin/env python3
"""djoogleearth cell tiler — GeoJSONSeq (osmium export) -> data/cells/<cx>_<cy>.bin

Binary cell format "DJE1" (see also decodeCell() in index.html — keep in sync):
  magic "DJE1", then uvarint counts: nBuildings nRoads nWaterPolys nRivers nParks nUrban
  building: heightDm uvarint, nRings uvarint, ring: nPts uvarint, points
  road:     widthDm uvarint, nPts uvarint, points
  waterPoly / park / urban: nRings uvarint, ring: nPts uvarint, points
  river:    widthDm uvarint, nPts uvarint, points
  points: first (u,v) absolute uvarints, rest zigzag-varint deltas.
  (u,v) are integer metres east/north of the cell SW corner (lon=cx*0.01,
  lat=cy*0.01), using the app's constants M_LAT=110540 and
  M_LON=111320*cos(-37.784) so the JS decoder is exact: x = llToLocal(cellSW).x + u,
  z = llToLocal(cellSW).z - v.

Heights are baked here (estimated where OSM has none — see infer_height):
  height tag > building:levels*3 > type+area rule > 8 m fallback.
Polygons are clipped to each cell they overlap (Sutherland-Hodgman);
polylines are split at cell boundaries (Liang-Barsky per segment).
Outlines are simplified after clipping (Douglas-Peucker, SIMPLIFY_TOL
metres) so wiggly footprints lose redundant corners — same shape from
the air, far fewer points. Buildings under DROP_SMALL_M2 are dropped
entirely (sheds, kiosks, bins mapped as buildings).

Usage:
  osmium export -f geojsonseq metro.osm.pbf | python3 tile.py --cells 14485,-3779 ... --out data/cells
  (or --bbox lonS,latS,lonE,latN to tile every cell in a box)
  then: python3 tools/pack.py --in data/cells --out data/packs (ship the packs, not the cells)
"""
import argparse, json, math, os, sys

M_LAT = 110540.0
M_LON = 111320.0 * math.cos(math.radians(-37.784))
CELL_DEG = 0.01
SIMPLIFY_TOL = 1.5   # metres — Douglas-Peucker tolerance on clipped outlines
DROP_SMALL_M2 = 25.0  # buildings smaller than this are dropped from the bake

ROAD_WIDTHS = {'motorway': 12, 'trunk': 10, 'primary': 9, 'secondary': 8,
               'tertiary': 7, 'residential': 6, 'service': 4, 'footway': 2,
               'path': 2, 'cycleway': 2}
PARK_LANDUSE = {'grass', 'meadow', 'forest', 'recreation_ground'}
URBAN_LANDUSE = {'residential', 'commercial', 'industrial', 'retail'}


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
    return (n << 1) ^ (n >> 31) if n >= 0 else ((-n << 1) - 1)


def enc_points(buf, pts):
    """pts: [(u,v) ints]. First absolute, rest delta zigzag."""
    buf += uvarint(len(pts))
    pu, pv = pts[0]
    buf += uvarint(pu) + uvarint(pv)
    for (u, v) in pts[1:]:
        buf += uvarint(zigzag(u - pu)) + uvarint(zigzag(v - pv))
        pu, pv = u, v


def enc_ring(buf, ring):
    enc_points(buf, ring)


def clamp(v, a, b):
    return max(a, min(b, v))


def parse_height_m(props):
    h = props.get('height')
    if h:
        try:
            m = float(str(h).strip().rstrip('m').strip())
            if 2 < m < 200:
                return m
        except ValueError:
            pass
    lv = props.get('building:levels')
    if lv:
        try:
            return clamp(float(lv) * 3, 6, 90)
        except ValueError:
            pass
    return None


def infer_height(props, area_m2):
    m = parse_height_m(props)
    if m is not None:
        return m
    if props.get('leisure') == 'stadium':
        return 25.0
    if props.get('leisure') == 'sports_centre':
        return 12.0
    b = (props.get('building') or '').strip()
    if b in ('house', 'detached', 'semidetached_house', 'terrace',
             'bungalow', 'cabin', 'hut'):
        return 6.0
    if b in ('apartments', 'flat', 'dormitory'):
        return 9.0
    if b == 'residential':
        return 9.0 if area_m2 >= 300 else 6.0
    if b in ('commercial', 'retail', 'office', 'public', 'civic',
             'school', 'church', 'hospital', 'hotel'):
        return 12.0 if area_m2 > 2000 else 9.0
    if b in ('industrial', 'warehouse', 'factory', 'storage_tank', 'silo'):
        return 10.0 if area_m2 > 5000 else 8.0
    if b in ('garage', 'garages', 'shed', 'roof', 'carport'):
        return 3.5
    return 8.0


def ring_area_m2(ring_lonlat):
    """Shoelace area in m^2 (equirectangular, app constants)."""
    if len(ring_lonlat) < 3:
        return 0.0
    lon0, lat0 = ring_lonlat[0]
    pts = [((lon - lon0) * M_LON, (lat - lat0) * M_LAT)
           for lon, lat in ring_lonlat]
    a = 0.0
    for i in range(len(pts)):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % len(pts)]
        a += x1 * y2 - x2 * y1
    return abs(a) / 2.0


# ---- clipping (lon/lat space, cell rect is axis-aligned) ----
def clip_poly_to_rect(ring, w, s, e, n):
    """Sutherland-Hodgman; ring is a list of (lon,lat), closed or not."""
    def clip_edge(pts, inside, intersect):
        if not pts:
            return []
        out = []
        for i, p in enumerate(pts):
            q = pts[i - 1]
            pin, qin = inside(p), inside(q)
            if pin:
                if not qin:
                    out.append(intersect(q, p))
                out.append(p)
            elif qin:
                out.append(intersect(q, p))
        return out
    pts = list(ring)
    if len(pts) > 1 and pts[0] == pts[-1]:
        pts = pts[:-1]
    pts = clip_edge(pts, lambda p: p[0] >= w,
                    lambda a, b: (w, a[1] + (b[1] - a[1]) * (w - a[0]) / (b[0] - a[0] or 1e-12)))
    pts = clip_edge(pts, lambda p: p[0] <= e,
                    lambda a, b: (e, a[1] + (b[1] - a[1]) * (e - a[0]) / (b[0] - a[0] or 1e-12)))
    pts = clip_edge(pts, lambda p: p[1] >= s,
                    lambda a, b: (a[0] + (b[0] - a[0]) * (s - a[1]) / (b[1] - a[1] or 1e-12), s))
    pts = clip_edge(pts, lambda p: p[1] <= n,
                    lambda a, b: (a[0] + (b[0] - a[0]) * (n - a[1]) / (b[1] - a[1] or 1e-12), n))
    return pts


def clip_segment_to_rect(a, b, w, s, e, n):
    """Liang-Barsky; returns (p,q) clipped segment or None."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    t0, t1 = 0.0, 1.0
    for p, q in ((-dx, a[0] - w), (dx, e - a[0]),
                 (-dy, a[1] - s), (dy, n - a[1])):
        if abs(p) < 1e-15:
            if q < 0:
                return None
        else:
            t = q / p
            if p < 0:
                if t > t1:
                    return None
                t0 = max(t0, t)
            else:
                if t < t0:
                    return None
                t1 = min(t1, t)
    if t0 > t1:
        return None
    return ((a[0] + dx * t0, a[1] + dy * t0),
            (a[0] + dx * t1, a[1] + dy * t1))


def to_cell_uv(lon, lat, w, s):
    return (int(round((lon - w) * M_LON)), int(round((lat - s) * M_LAT)))


def dedupe(pts):
    out = []
    for p in pts:
        if not out or out[-1] != p:
            out.append(p)
    return out


def simplify_dp(pts, tol):
    """Douglas-Peucker on integer-metre points; iterative (rings can have
    thousands of points). Keeps first/last; drops points within tol of the
    chord. Returns the simplified list (unchanged if <3 points)."""
    if len(pts) < 3 or tol <= 0:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = pts[a]
        bx, by = pts[b]
        dx, dy = bx - ax, by - ay
        seg2 = dx * dx + dy * dy
        far_i, far_d = -1, tol
        for i in range(a + 1, b):
            px, py = pts[i]
            if seg2 == 0:
                d = math.hypot(px - ax, py - ay)
            else:
                # perpendicular distance |cross| / |seg|
                d = abs((px - ax) * dy - (py - ay) * dx) / math.sqrt(seg2)
            if d > far_d:
                far_d, far_i = d, i
        if far_i >= 0:
            keep[far_i] = True
            stack.append((a, far_i))
            stack.append((far_i, b))
    return [p for p, k in zip(pts, keep) if k]


def cells_for_bbox(w, s, e, n):
    cx0, cx1 = int(math.floor(w / CELL_DEG)), int(math.floor(e / CELL_DEG))
    cy0, cy1 = int(math.floor(s / CELL_DEG)), int(math.floor(n / CELL_DEG))
    for cx in range(cx0, cx1 + 1):
        for cy in range(cy0, cy1 + 1):
            yield cx, cy


def feature_bbox(coords):
    """coords: nested lon/lat lists -> (w,s,e,n)."""
    flat = []

    def walk(c):
        if isinstance(c[0], (int, float)):
            flat.append(c)
        else:
            for x in c:
                walk(x)
    walk(coords)
    lons = [p[0] for p in flat]
    lats = [p[1] for p in flat]
    return min(lons), min(lats), max(lons), max(lats)


class CellBuilder:
    def __init__(self):
        self.buildings = []   # (heightDm, [rings...]) rings are [(u,v)...]
        self.roads = []       # (widthDm, [(u,v)...])
        self.water = []       # [rings...]
        self.rivers = []      # (widthDm, [(u,v)...])
        self.parks = []       # [rings...]
        self.urban = []       # [rings...]
        # Dedupe: osmium export emits some features twice — once as the
        # assembled (Multi)Polygon (relation) and once as the member way
        # (a closed LineString with the same tags). Signature = the outer
        # ring's point set, so start point / direction don't matter.
        self.seen_poly = set()

    def add_poly(self, store, rings, sig):
        key = (store, sig)
        if key in self.seen_poly:
            return
        self.seen_poly.add(key)
        getattr(self, store).append(rings)

    def is_empty(self):
        return not (self.buildings or self.roads or self.water
                    or self.rivers or self.parks or self.urban)

    def to_bytes(self):
        buf = bytearray(b'DJE1')
        buf += uvarint(len(self.buildings))
        buf += uvarint(len(self.roads))
        buf += uvarint(len(self.water))
        buf += uvarint(len(self.rivers))
        buf += uvarint(len(self.parks))
        buf += uvarint(len(self.urban))
        for hdm, rings in self.buildings:
            buf += uvarint(hdm)
            buf += uvarint(len(rings))
            for r in rings:
                enc_ring(buf, r)
        for wdm, pts in self.roads:
            buf += uvarint(wdm)
            enc_points(buf, pts)
        for rings in self.water:
            buf += uvarint(len(rings))
            for r in rings:
                enc_ring(buf, r)
        for wdm, pts in self.rivers:
            buf += uvarint(wdm)
            enc_points(buf, pts)
        for rings in self.parks:
            buf += uvarint(len(rings))
            for r in rings:
                enc_ring(buf, r)
        for rings in self.urban:
            buf += uvarint(len(rings))
            for r in rings:
                enc_ring(buf, r)
        return bytes(buf)


def add_polygon_feature(cells, geom_rings, w, s, e, n, emit, want=None):
    """Clip a (possibly multi-ring) polygon to every overlapped cell.
    geom_rings: [outer, hole, ...] in lon/lat. emit(cx, cy, clipped_rings)."""
    for cx, cy in cells_for_bbox(w, s, e, n):
        if want is not None and (cx, cy) not in want:
            continue
        cw, cs, ce, cn = cx * CELL_DEG, cy * CELL_DEG, (cx + 1) * CELL_DEG, (cy + 1) * CELL_DEG
        clipped = []
        for ring in geom_rings:
            c = clip_poly_to_rect(ring, cw, cs, ce, cn)
            if len(c) >= 3:
                uv = dedupe([to_cell_uv(lon, lat, cw, cs) for lon, lat in c])
                uv = simplify_dp(uv, SIMPLIFY_TOL)
                if len(uv) >= 3:
                    clipped.append(uv)
        if clipped:
            emit(cx, cy, clipped)


def add_line_feature(cells, line, w, s, e, n, emit, want=None):
    """Split a polyline at cell boundaries; emit (cx, cy, [(u,v)...])."""
    for cx, cy in cells_for_bbox(w, s, e, n):
        if want is not None and (cx, cy) not in want:
            continue
        cw, cs, ce, cn = cx * CELL_DEG, cy * CELL_DEG, (cx + 1) * CELL_DEG, (cy + 1) * CELL_DEG
        pieces, cur = [], []
        for a, b in zip(line, line[1:]):
            seg = clip_segment_to_rect(a, b, cw, cs, ce, cn)
            if seg is None:
                if cur:
                    pieces.append(cur)
                    cur = []
                continue
            p, q = seg
            if cur and cur[-1] == p:
                cur.append(q)
            else:
                if cur:
                    pieces.append(cur)
                cur = [p, q]
        if cur:
            pieces.append(cur)
        for piece in pieces:
            if len(piece) >= 2:
                uv = dedupe([to_cell_uv(lon, lat, cw, cs) for lon, lat in piece])
                uv = simplify_dp(uv, SIMPLIFY_TOL)
                if len(uv) >= 2:
                    emit(cx, cy, uv)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--in', dest='inp', default='-')
    ap.add_argument('--out', required=True)
    ap.add_argument('--bbox', help='lonS,latS,lonE,latN — only tile these cells')
    ap.add_argument('--cells', help='comma list cx,cy — only tile these cells')
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)
    want = None
    if args.bbox:
        ws, ss, es, ns = [float(x) for x in args.bbox.split(',')]
        want = set(cells_for_bbox(ws, ss, es, ns))
    elif args.cells:
        want = set(tuple(int(v) for v in c.split(',')) for c in args.cells.split())
    cells = {}
    stats = {'features': 0, 'buildings': 0, 'roads': 0, 'water': 0,
             'parks': 0, 'urban': 0, 'skipped': 0, 'dropped_small': 0}

    def cell(cx, cy):
        if want is not None and (cx, cy) not in want:
            return None
        return cells.setdefault((cx, cy), CellBuilder())

    def emit_line(store, width_dm):
        def f(cx, cy, pts):
            c = cell(cx, cy)
            if c is not None:
                getattr(c, store).append((width_dm, pts))
        return f

    inp = sys.stdin if args.inp == '-' else open(args.inp, 'r', encoding='utf-8')
    for line in inp:
        # Fast pre-filter: skip JSON parsing for lines that can't be used.
        # Tagged nodes are Points (never rendered); every feature the sim
        # uses carries one of these tag keys in its properties.
        if '"type":"Point"' in line:
            continue
        if not any(k in line for k in ('"building"', '"highway"', '"natural"',
                                       '"waterway"', '"leisure"', '"landuse"')):
            continue
        line = line.strip()
        if not line:
            continue
        try:
            feat = json.loads(line)
        except json.JSONDecodeError:
            continue
        stats['features'] += 1
        geom = feat.get('geometry') or {}
        gtype = geom.get('type')
        props = feat.get('properties') or {}
        coords = geom.get('coordinates')
        if not coords:
            stats['skipped'] += 1
            continue
        try:
            w, s, e, n = feature_bbox(coords)
        except (ValueError, TypeError):
            stats['skipped'] += 1
            continue
        if want is not None and not any((cx, cy) in want for cx, cy in cells_for_bbox(w, s, e, n)):
            stats['skipped'] += 1
            continue
        btype = props.get('building')
        leisure = props.get('leisure')
        # Normalise any polygon-ish geometry to a list of polys
        # (each poly = [outer ring, hole, ...] in lon/lat). osmium export
        # emits closed ways as LineStrings, not Polygons — a closed ring
        # with >=4 points is a polygon here.
        def polys_of():
            if gtype == 'MultiPolygon':
                return list(coords)
            if gtype == 'Polygon':
                return [coords]
            if gtype == 'LineString' and len(coords) >= 4 and coords[0] == coords[-1]:
                return [[coords]]
            return None
        def sig_of(poly):
            # Cheap order-independent dedup key: the outer ring's bbox,
            # point count and area, hashed to one int. (The old frozenset
            # of every point blew RAM on a full-metro run: ~10 KB per
            # building across a million buildings.) A 64-bit hash of 6
            # numbers: collision chance over ~1M buildings is ~1e-7.
            outer = poly[0]
            lons = [p[0] for p in outer]
            lats = [p[1] for p in outer]
            return hash((round(min(lons), 6), round(min(lats), 6),
                         round(max(lons), 6), round(max(lats), 6),
                         len(outer), round(ring_area_m2(outer))))
        def emit_dedup(store, sig, hdm=None):
            def f(cx, cy, rings):
                c = cell(cx, cy)
                if c is None:
                    return
                if hdm is None:
                    c.add_poly(store, rings, sig)
                else:
                    key = (store, sig)
                    if key in c.seen_poly:
                        return
                    c.seen_poly.add(key)
                    c.buildings.append((hdm, rings))
            return f
        if btype or leisure in ('stadium', 'sports_centre'):
            polys = polys_of()
            if polys:
                for poly in polys:
                    area = ring_area_m2(poly[0]) if poly and poly[0] else 0.0
                    if area < DROP_SMALL_M2:
                        stats['dropped_small'] += 1
                        continue
                    hdm = int(round(infer_height(props, area) * 10))
                    stats['buildings'] += 1
                    add_polygon_feature(cells, poly, w, s, e, n,
                                        emit_dedup('buildings', sig_of(poly), hdm), want=want)
                continue
            stats['skipped'] += 1
            continue
        if props.get('natural') == 'water' or props.get('waterway') == 'riverbank':
            polys = polys_of()
            if polys:
                for poly in polys:
                    stats['water'] += 1
                    add_polygon_feature(cells, poly, w, s, e, n,
                                        emit_dedup('water', sig_of(poly)), want=want)
                continue
            stats['skipped'] += 1
            continue
        if props.get('waterway') == 'river' and gtype == 'LineString':
            stats['water'] += 1
            add_line_feature(cells, coords, w, s, e, n, emit_line('rivers', 120), want=want)
            continue
        hw = props.get('highway')
        if hw and gtype == 'LineString':
            # Closed pedestrian ways are plazas (Federation Square,
            # Bourke St Mall), not road ribbons.
            if hw == 'pedestrian' and len(coords) >= 4 and coords[0] == coords[-1]:
                stats['urban'] += 1
                add_polygon_feature(cells, [coords], w, s, e, n,
                                    emit_dedup('urban', sig_of([coords])), want=want)
                continue
            width = ROAD_WIDTHS.get(hw, 5)
            stats['roads'] += 1
            add_line_feature(cells, coords, w, s, e, n,
                             emit_line('roads', width * 10), want=want)
            continue
        if leisure == 'park' or props.get('landuse') in PARK_LANDUSE:
            polys = polys_of()
            if polys:
                for poly in polys:
                    stats['parks'] += 1
                    add_polygon_feature(cells, poly, w, s, e, n,
                                        emit_dedup('parks', sig_of(poly)), want=want)
                continue
            stats['skipped'] += 1
            continue
        if props.get('landuse') in URBAN_LANDUSE:
            polys = polys_of()
            if polys:
                for poly in polys:
                    stats['urban'] += 1
                    add_polygon_feature(cells, poly, w, s, e, n,
                                        emit_dedup('urban', sig_of(poly)), want=want)
                continue
            stats['skipped'] += 1
            continue
        stats['skipped'] += 1

    total_bytes = 0
    sizes = []
    for (cx, cy), builder in sorted(cells.items()):
        if builder.is_empty():
            continue
        data = builder.to_bytes()
        path = os.path.join(args.out, f'{cx}_{cy}.bin')
        with open(path, 'wb') as f:
            f.write(data)
        total_bytes += len(data)
        sizes.append((len(data), cx, cy, len(builder.buildings),
                      len(builder.roads)))
    sizes.sort(reverse=True)
    print(f'features read: {stats["features"]}  '
          f'buildings: {stats["buildings"]} roads: {stats["roads"]} '
          f'water: {stats["water"]} parks: {stats["parks"]} urban: {stats["urban"]} '
          f'skipped: {stats["skipped"]} dropped_small(<{DROP_SMALL_M2:.0f}m2): {stats["dropped_small"]}')
    print(f'simplify: Douglas-Peucker tol {SIMPLIFY_TOL} m on all clipped outlines')
    print(f'cells written: {len(sizes)}  total: {total_bytes/1024:.1f} KiB '
          f'({total_bytes/1048576:.2f} MiB)')
    print('largest 10 cells (bytes, cx, cy, buildings, roads):')
    for row in sizes[:10]:
        print('  ', row)
    if sizes:
        import statistics
        bs = [r[0] for r in sizes]
        print(f'cell size: median {statistics.median(bs):.0f} B, '
              f'mean {statistics.mean(bs):.0f} B, max {max(bs)} B')


if __name__ == '__main__':
    main()
