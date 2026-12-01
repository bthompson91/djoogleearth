#!/usr/bin/env python3
"""Find named buildings near given points, for bake spot-checks.
Usage: find_named.py <geojsonseq> <lon> <lat> <radius_deg> <label> [...]"""
import json, sys

path = sys.argv[1]
queries = []
i = 2
while i + 3 < len(sys.argv) + 1:
    queries.append((float(sys.argv[i]), float(sys.argv[i + 1]), float(sys.argv[i + 2]), sys.argv[i + 3]))
    i += 4

found = []
with open(path) as f:
    for line in f:
        line = line.strip()
        if not line or '"name"' not in line:
            continue
        feat = json.loads(line)
        p = feat.get("properties") or {}
        name = p.get("name")
        if not name or not p.get("building"):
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
        for lon, lat, rad, label in queries:
            if ((clon - lon) ** 2 + (clat - lat) ** 2) ** 0.5 < rad:
                found.append((label, name, round(clon, 6), round(clat, 6), g, p.get("building"), p.get("height"), p.get("building:levels")))
                break
for row in found:
    print(row)
print("total:", len(found))
