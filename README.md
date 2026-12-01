# djoogleearth — DJI Mini SE trainer

A browser drone trainer for Brendan's **DJI Mini SE**, so other people can learn
to fly it before they touch the real one. Fly over real OpenStreetMap streets
and buildings, anywhere in the world. No install, no account, no key — just
send the link.

Live: **https://bthompson91.github.io/djoogleearth/**

## Why this exists

Someone crashed the real Mini SE the other week and broke the front arm —
Brendan is now doing the 19-step front-arm replacement. This sim exists so
the next person learns the limits here first. One line, that's the lesson:
**the Mini SE has no obstacle avoidance.**

## The aircraft — DJI Mini SE (not a generic Mavic)

Numbers from the DJI Mini SE User Manual and DJI's support page, checked
30 Nov 2026:

| | CineSmooth | Position (Normal) | Sport |
|---|---|---|---|
| Max horizontal speed | 4 m/s | 8 m/s | 13 m/s |
| Max ascent | 1.5 m/s | 2 m/s | 4 m/s |
| Max descent | 1 m/s | 1.8 m/s | 3 m/s |
| Max tilt | 12° (sim) | 20° | 30° |

- Weight 242 g (<249 g takeoff), max flight time 30 min, GPS + GLONASS.
- **Obstacle avoidance: not supported** (DJI support: "Does DJI Mini SE
  support obstacle avoidance? No."). Only downward vision positioning
  (0.5–10 m) for holding position. No APAS, no auto-brake.
- Gimbal controllable tilt −90° to +20°. Max altitude in the sim 120 m AGL
  (the AU rule). RTH climbs to 30 m, flies home, lands.
- Yaw rates are not published in the manual — the sim uses 60 / 100 /
  150 °/s (Cine / Normal / Sport) as clearly-labelled sim defaults.

**What that means in the sim:** flying into a building, pole or tree is a
crash in every mode, including Cine and Normal. There is no polite stop.
A crash tells you what would have broken on the real drone (usually a front
arm + props) and resets you to the lesson start.

## Training (the main point)

1. Take off, hover hold, land
2. Yaw and orientation — nose-out vs nose-in (controls reverse coming toward you)
3. Climb / descend to a set altitude and hold it
4. Box pattern, then figure-8
5. Land on a marked pad
6. Gate slalom between poles — judging distance with no obstacle avoidance
7. Return to Home (and low-battery return)
8. Final check: the whole course, no crashes → "Cleared to fly the real Mini SE"

Each lesson has an on-screen coach, a live progress bar, a crash counter,
and a pass screen with stars. Progress is saved in your browser.

**Free Fly** is there too, for anyone who just wants to explore. Crashes
still count.

## Controls — Mode 2, like the DJI controller

| | |
|---|---|
| Left stick ↑↓ | Climb / descend rate |
| Left stick ←→ | Yaw (turn) |
| Right stick ↑↓ | Fly forward / back |
| Right stick ←→ | Strafe left / right |

Let go of both sticks and the Mini SE brakes to a hover and holds position —
it does not fall. Sticks command *speed*, not tilt (this is not acro FPV).

- **Gamepad:** plug in a controller or a RadioMaster T8 Lite by USB and press
  any button. A = take-off / land, Y = return home, LB/RB = mode,
  Back = centre throttle, D-pad = gimbal. The T8 Lite can report axes in a
  non-standard order and its throttle stick is ratcheted, not spring-centred —
  use **🎮 Calibrate** in the HUD: move each stick when prompted, and press
  Back with the throttle centred to record its neutral point.
- **Keyboard:** W/S forward/back, A/D strafe, ↑/↓ climb/descend, ←/→ yaw,
  Space take-off/land, R return home, Shift Sport, C Cine, V camera,
  I/K gimbal, F fly-to.
- **Phone:** touch sticks appear automatically. Tap the big **TAKE OFF** button
  (or push the left stick fully up) to take off; it turns into **LAND** once
  you're flying. Tap the **NORMAL / SPORT / CINE** pill at the top to cycle
  flight modes. Everything else — fly-to, map, calibration, credits — lives
  behind the **⋯ Menu** button, and the menu closes itself once you pick
  something. **📍 My location** in the fly-to panel starts the drone at the
  phone's exact GPS fix (high-accuracy, 10 s timeout; permission denied or
  timeout warns on screen and leaves you where you are — never auto-prompted
  on load). A GPS fix goes through the same spawn guard as a preset, so a
  fix inside a house gets nudged to the nearest open ground.

## The world — OpenStreetMap first, baked in (v1.3, labels + safe spawns in v1.4)

- **No raster map on the floor any more.** The ground is a procedural
  textured base (grass / worn concrete noise, no image) with the map's own
  shapes drawn on it from OpenStreetMap vectors: road ribbons in worn
  asphalt with pale dashed centre lines and edge lines on wide roads,
  parks and grass as grass texture, water (e.g. the Maribyrnong) with the
  swell / rain-ring shader, building footprints as textured boxes. It
  reads as a place from the air — roads you can follow, grass where grass
  is, water where water is — with no blurry map photo. Street names are
  drawn as camera-facing billboards standing on the road near the drone
  (nearest 16 within 400 m, fading with distance), baked from OSM road
  names — see below. The OSM raster is kept only for the minimap UI.
- **Preset spawns sit on open ground, never inside a building.** The
  original Crown / MCG / CBD presets were inside 25–40 m footprints, so
  the drone crashed the moment it took off. They now sit on the nearest
  open road point (Crown 45 m, MCG 158 m, CBD 20 m from the old points;
  the corrected values were picked by an offline check against the baked
  packs, and `tools/tests/v14-harness.mjs` re-checks every preset spawn
  live). A runtime **spawn guard** backs this up: on any
  fly-to (preset or typed `lat, lng`), if the spawn point is inside a
  building footprint in the loaded cell data, the drone is nudged to the
  nearest open point before it can take off (`guardSpawn` in
  `index.html`, also re-checked in `takeoff()` for the case where the
  centre cell loads late). A landing interrupted by a fly-to also used to
  leave `autoLand` set, so the next takeoff descended under the auto-land
  override and sagged to ~1.9 m instead of hovering; `recenter()`,
  `takeoff()` and `landNow()` now clear it, and a crash retry resets
  through the guard as well. A second layer backs the guard up: the building
  crash check only fires when the drone ENTERS a box from outside
  (`_in`/`_entered` per box in `stepFlight`, set at box creation), so a
  box that appears around the drone when a cell streams in late can never
  crash it — flying into a building at speed still crashes exactly as
  before, and creeping in slowly then speeding up inside still crashes
  too. `tools/tests/v14-harness.mjs` covers both: delayed-pack takeoffs
  at CBD / Crown / MCG (0 crashes) and a deliberate flight into a
  building (crash still fires).
- **Street labels are baked into the repo** as a separate dataset
  (`data/labels/<px>_<py>.b64`, format "DJEL": name + cell + integer
  metres + road bearing — see `tools/labels.py` and `decodeLabels()` in
  `index.html`). 153,102 labels from named OSM roads in the same metro
  bbox, shipped as base64 text for the same push-connector reason as the
  building packs. Labels stand on the road near the drone only — no label
  clutter at altitude. v1.4 drew them as flat text lying on the road and
  spaced ~500 m apart: from FPV at 2 m a flat label is edge-on, and the
  nearest midpoint sat 130–150 m from most spawns, so the live check
  found no street names anywhere even though the meshes existed. v1.4.1
  re-baked them denser (one per ~250 m, same name deduped within 200 m)
  and renders them as camera-facing sprites, so the name reads from FPV,
  chase and top-down alike.
- **Buildings are baked into the repo** as compressed binary packs
  (`data/packs/<px>_<py>.bin`, format "DJEP": 10x10 cells per pack, each
  cell format "DJE1": delta-encoded integer metres, 1 m resolution,
  heights as small ints — see `tools/tile.py`, `tools/pack.py` and
  `decodeCell()` in `index.html`). The whole metro is baked from a
  Geofabrik Victoria extract, so the sim shows real buildings in the
  right places with **zero Overpass access**. Baked cells load first; live
  Overpass is tried in the background to refresh them; the seeded procedural suburb
  is only a last resort, and the status line says which world you are
  in (`Buildings: cached / live / procedural`).
- **Cells are cached in IndexedDB**, so once an area has loaded it stays
  loaded on your phone forever, even offline.
- **No pop-in:** cells are prefetched in a 5×5 ring, nearest first and
  biased ahead of the direction of travel, and new cells fade in over
  ~0.7 s instead of appearing whole.
- Buildings come from real OSM footprints, including multipolygon
  relations (outer rings + holes) and stadiums (MCG, Marvel Stadium,
  AAMI Park — mapped as `leisure=stadium`, not `building`). Heights are
  `height` / `building:levels` where mapped, otherwise inferred from
  footprint area and building type (house 6 m, apartments 9 m,
  commercial 9–12 m, industrial 8–10 m, garage 3.5 m, stadium 25 m,
  default 8 m) — **estimated, not surveyed**, and the credits say so.
- Fly anywhere: type `lat, lng` or use the presets (Braybrook,
  Maidstone, Crown Melbourne, MCG, Melbourne CBD, Box Hill North).
- Attribution: © OpenStreetMap contributors, in the Credits panel.

### Rebuilding the baked cells

```bash
# on a machine with osmium-tool and the Geofabrik Victoria extract:
osmium tags-filter victoria-latest.osm.pbf w/building w/highway \
  w/natural=water w/waterway w/leisure=park,stadium,sports_centre \
  w/landuse=grass,meadow,forest,recreation_ground,residential,commercial,industrial,retail \
  r/building r/natural=water r/waterway r/leisure=park,stadium,sports_centre \
  r/landuse=grass,meadow,forest,recreation_ground,residential,commercial,industrial,retail \
  -o filtered.osm.pbf
osmium export -i sparse_file_array,index.dat -f geojsonseq filtered.osm.pbf -o victoria.geojsonseq
python3 tools/tile.py --in victoria.geojsonseq --bbox 144.3,-38.6,145.7,-37.4 --out data/cells
python3 tools/pack.py --in data/cells --out data/packs  # 10x10-cell packs
```
`osmium export` needs a disk-backed node index (`sparse_file_array`) on
small machines — the in-memory index OOMs under 1 GB RAM. The tiler
prints per-cell sizes. Baked 1 Dec 2026 from Geofabrik Victoria
(victoria-261129): whole metro bbox 144.3,−38.6 to 145.7,−37.4 =
**11,937 cells, 24.74 MiB** (1,710,181 buildings), packed into **161
pack files, 24.84 MiB** (`tools/pack.py`, 10x10 cells per pack, 107.7 KiB
index overhead; largest pack 1.3 MB), shipped as **base64 text
(`data/packs/*.b64`, 33.13 MiB)** because the GitHub push connector only
carries UTF-8 — the app decodes them back to binary on fetch. Two slimming filters
are baked in: outlines simplified with Douglas-Peucker at 1.5 m
tolerance, and buildings under 25 m² dropped (77,587 of them). Without
either filter the same bake was 33.45 MiB / 1,786,632 buildings; the
drop alone saved 0.51 MiB, simplification saved 8.20 MiB. Largest cell
is a CBD cell at 48,677 B (2,431 buildings).

### Rebuilding the street labels

```bash
python3 tools/labels.py  # one streaming pass over tools/data/victoria.geojsonseq
```
Named roads only (`motorway`/`trunk`/`primary`/`secondary`/`tertiary`/
`unclassified`/`residential` with a `name` tag), ways under 25 m dropped,
one label per ~250 m of road, same name deduped within 200 m. Baked
1 Dec 2026 (v1.4.1): **153,102 labels, 159 region files, 3.62 MiB binary /
4.83 MiB base64** (`data/labels/*.b64`, same 10x10 pack grid as the
building packs; `.bin` files are local build output, gitignored). The
500 m / 500 m spacing was the v1.4 bake (95,590 labels / 2.98 MiB) and
proved too sparse in the live check — nearest midpoint 130–150 m from
most spawns, nothing readable. See the size/density table in
`tools/labels.py`.

### Ground flicker — investigated, not reproduced (1 Dec 2026)

A report of ground textures flickering in and out on a real iPhone was
investigated headless (`tools/tests/flicker-probe*.mjs`, back-buffer reads
in the page). Four mechanisms were measured and ruled out: z-fighting
between the ground plane and the flat vector shapes (0 speckle pixels in
the distant-ground band, unchanged by `camera.near` 0.1 → 1.0),
transparent-pass sorting (flipping cell materials opaque after their fade
changed nothing), noise aliasing (a sub-pixel camera move changed 1.39%
of far-band pixels with the procedural noise on vs 1.61% with flat
replacement materials — the noise makes no difference), and the cell fade
itself (static control frames are pixel-identical). No rendering change
was made on an unverified theory. If it still flickers on the phone, the
useful next evidence is a short screen recording: whether it flickers
while hovering still or only while moving, and over roads, grass, or
water — that distinguishes streaming/fade from a phone-GPU effect,
which headless Chromium cannot reproduce.

The user narrowed it on 1 Dec: specifically the **grass** texture. Three
more headless probes (screenshot pixel-diff, MCG/Yarra Park, FPV at 2 m
as well as 10 m) still could not reproduce a repeated in-and-out flicker:
hovering still the ground band is **0.00% changed** over 4 s at both
heights; moving 0.5 m changes 1–4% of ground pixels with a small mean
difference — smooth motion of the noise texture, not a flip; returning
to the exact same camera position reproduces the exact same frame
(**0.00%**, so the rendering is deterministic — no z-fight or sort-order
randomness); replacing the procedural noise with flat colours drops the
motion change 3–4×, confirming the small motion change is the noise
itself moving, and at phone pixel density (deviceScaleFactor 2) the still
frame is still 0.00% in the ground band. The one large grass change any
probe found is the **cell fade-in while streaming**: with pack fetches
delayed 3 s (slow phone network), 83% of ground pixels change (mean
difference 37) as the 25 cells arrive and their park polygons fade in
over the ground plane — then 0.00% per second once loaded. So the prime
suspect is the park-grass fade-in over ground-grass as new cells stream
in while flying, which headless can only see once per cell, not
repeatedly. No code change was made for this: shortening or removing the
fade would trade a gradual grass change for a hard pop, and the two
grasses look different by design. The screen recording (hovering still
vs moving, grass vs roads vs water) is still the evidence that would
settle whether it is the streaming fade or a phone-GPU-only effect.

## Texturing — the shaders from the FPS chat

Water and ground/building texturing reuses the shaders from Undertow:
gokayfem/glsl-studies `12_deep_water_swell` (swell elevation, small waves,
sky with clouds), `14_rain_rings_on_a_pond` (rain rings),
`08_shoreline_swash_and_retreat` (foam), and the jeantimex/threejs-water
caustics idea — adapted as Three.js materials. See `CREDITS.md`.

The iOS lesson from Undertow v2 is baked in: **no texture arrays, no
per-fragment variable sampler index** — every shader here is plain GLSL
with literal indices only, plus a fallback water material if a shader
fails to compile, so the sim starts on strict compilers (iOS Safari).

## The world

OSM is the world for now — no Google imagery, no key, nothing to sign up
for. Realism comes from the real map, not a second data source.

## Run it

Single `index.html`, no build step. Three.js r160 is vendored in `vendor/`
(no CDN — the page works even where a CDN is blocked) plus the
`BufferGeometryUtils` addon. GitHub Pages serves it from `main` root.
Open it and fly.
