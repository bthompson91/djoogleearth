#!/usr/bin/env python3
"""Nearest building to a point (ground truth from GeoJSONSeq, not the bake).
Usage: nearest_building.py <geojsonseq> <lon> <lat>"""
import json, sys, math

path, lon0, lat0 = sys.argv[1], float(sys.argv[2]), float(sys.argv[3])
best = None
with open(path) as f:
    for line in f:
        line = line.strip()
        if not line or '"building"' not in line:
            continue
        feat = json.loads(line)
        p = feat.get("properties") or {}
        if not p.get("building"):
            continue
        g = (feat.get("geometry") or {}).get("type")
        if g not in ("MultiPolygon", "LineString"):
            continue
        coords = feat["geometry"]["coordinates"]
        flat = []
        def walk(c):
            if isinstance(c[0], (int, float)):
                flat.append(c)
            else:
                for x in c:
                    walk(x)
        walk(coords)
        clon = sum(c[0] for c in flat) / len(flat)
        clat = sum(c[1] for c in flat) / len(flat)
        d = math.hypot((clon - lon0) * 87973, (clat - lat0) * 110540)
        if best is None or d < best[0]:
            best = (d, p.get("name"), round(clon, 6), round(clat, 6), g, p.get("building"), p.get("height"), p.get("building:levels"), len(flat))
print("nearest building to", lon0, lat0, ":", best)
