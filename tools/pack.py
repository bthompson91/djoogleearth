#!/usr/bin/env python3
"""Pack DJE1 cell files (data/cells/<cx>_<cy>.bin) into regional packs
(data/packs/<px>_<py>.bin), 10x10 cells per pack, so the repo ships ~120
files instead of ~12,000 and the phone fetches one pack per area instead
of one file per cell.

Pack format "DJEP" (decoder: index.html fetchBaked — keep in sync):
  'DJEP', uvarint N, then N entries:
    zigzag-varint cx, zigzag-varint cy, uvarint offset, uvarint length
  then the N raw DJE1 cell byte strings concatenated. Offsets are relative
  to the start of the payload (just after the index).

Usage:
  python3 tools/pack.py --in data/cells --out data/packs [--size 10]
  for f in data/packs/*.bin; do base64 -w0 "$f" > "${f%.bin}.b64"; done
  # ^ the .b64 files are what ships in the repo: the GitHub push connector
  # only carries UTF-8, so the binary DJEP packs are base64-encoded for
  # the repo (data/packs/*.bin are local build output, gitignored).
"""
import argparse
import os
import re
import sys

CELL_RE = re.compile(r"^(-?\d+)_(-?\d+)\.bin$")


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


def pack_cells(cells):
    """cells: list of (cx, cy, bytes) -> DJEP bytes."""
    out = bytearray(b"DJEP")
    out += uvarint(len(cells))
    header = bytearray()
    payload = bytearray()
    for cx, cy, data in cells:
        header += uvarint(zigzag(cx))
        header += uvarint(zigzag(cy))
        header += uvarint(len(payload))
        header += uvarint(len(data))
        payload += data
    out += header
    out += payload
    return bytes(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--in", dest="src", default="data/cells")
    ap.add_argument("--out", dest="dst", default="data/packs")
    ap.add_argument("--size", type=int, default=10,
                    help="cells per pack side (default 10)")
    args = ap.parse_args()

    groups = {}
    for name in sorted(os.listdir(args.src)):
        m = CELL_RE.match(name)
        if not m:
            continue
        cx, cy = int(m.group(1)), int(m.group(2))
        with open(os.path.join(args.src, name), "rb") as f:
            data = f.read()
        px, py = cx // args.size, cy // args.size
        groups.setdefault((px, py), []).append((cx, cy, data))

    os.makedirs(args.dst, exist_ok=True)
    total_in = total_out = 0
    largest = (0, None)
    for (px, py), cells in sorted(groups.items()):
        blob = pack_cells(cells)
        path = os.path.join(args.dst, f"{px}_{py}.bin")
        with open(path, "wb") as f:
            f.write(blob)
        total_in += sum(len(d) for _, _, d in cells)
        total_out += len(blob)
        if len(blob) > largest[0]:
            largest = (len(blob), path)

    print(f"packs written: {len(groups)}  cells: "
          f"{sum(len(v) for v in groups.values())}")
    print(f"input: {total_in / 1048576:.2f} MiB  "
          f"packed: {total_out / 1048576:.2f} MiB  "
          f"overhead: {(total_out - total_in) / 1024:.1f} KiB")
    print(f"largest pack: {largest[1]} {largest[0] / 1024:.1f} KiB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
