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

### Ground flicker — root-caused and fixed in v1.4.3 (2 Dec 2026)

A report of ground textures flickering in and out on a real iPhone was
investigated headless (`tools/tests/flicker-probe*.mjs`, back-buffer reads
in the page). Four mechanisms were measured and ruled out first:
z-fighting between the ground plane and the flat vector shapes (0 speckle
pixels in the distant-ground band, unchanged by `camera.near` 0.1 → 1.0),
transparent-pass sorting (flipping cell materials opaque after their fade
changed nothing), noise aliasing (a sub-pixel camera move changed 1.39%
of far-band pixels with the procedural noise on vs 1.61% with flat
replacement materials — the noise makes no difference), and the cell fade
itself (static control frames are pixel-identical). The user narrowed it
on 1 Dec: specifically the **grass** texture.

Two phone screen recordings then settled it. Video 1 (freeway, ALT
15.7 m) showed the hover frozen (0.35–1.20 meanDiff) and suggested the
flicker was movement-only. Video 2 (8.9 s, Emu Road, ALT 27.9 m, hover
4.7–7.1 s) corrected that: while hovering, the scene changes in episodic
0.5 s bursts — 6.0→6.5 s meanDiff 2.23, 3.7% of pixels changed (76%
green), concentrated in the bottom ground band (8.8%) and on building
rooftops; 7.0→7.5 s meanDiff 2.65, 4.9% changed (76% tan). A shift test
(dx,dy −3..3) found best alignment (0,0) — the camera is static and the
texture itself changes over time.

Headless reproduction (`/tmp/dje-grass7.mjs`, `/tmp/dje-grass8.mjs`)
confirmed the mechanism: hovering settled at Emu Road the near ground is
**0.00% changed** over 10 s and over 60+ s (only the sky clouds drift,
meanDiff ~2–4 in the sky band, intended animation), but with pack
fetches delayed 3 s (slow phone network) the 25 arriving cells change
the near ground **77–100% (meanDiff 29–34)** as their park/urban/road
polygons fade in over the base ground plane, then it is frozen again.
One arrival event, then frozen — exactly video 2's bursts, one per
late-arriving cell/pack (a park-heavy cell reads green, an urban-heavy
one tan).

**Root cause: the 0.7 s cell fade, applied to flat ground shapes as well
as buildings.** It was meant to stop 3D boxes popping, but it made every
late cell's grass/tan polygons animate in over the base ground — a slow,
eye-catching change, repeated per cell as they stream in. That is the
"in and out" the user sees: grass appearing where plain ground was,
patch by patch, shortly after flying somewhere new.

**Fix (v1.4.3): ground shapes do not fade.** `cellCloneMat(base, kind,
fade)` — park, urban, road and line ribbons are created with
`fade=false` (opaque, opacity 1 from birth, not in `fadeMats`); buildings
(+ water) keep the 0.7 s fade. A flat polygon appearing in one frame is
far less visible than a 0.7 s animated change, and the settled render is
unchanged (post-fix settled frame vs pre-fix: far ground 1.66% / near
ground 0.84% changed, small edge deltas from run-to-run raster jitter;
within a run the settled frame is 0.00%). Verified headless: while
buildings ramp 0 → 0.71 → 1, park/road/urban/line are opacity 1,
transparent=false from the first poll where cells exist; the v14 harness
now checks this on arrival and again after teleporting +900 m east twice
(section 8), plus a settled-hover frozen-ground check. Still needs the
user's real iPhone to confirm — the headless evidence is strong, but his
phone's network and GPU are the final judge.

### Satellite ground — v1.4.4 (2 Dec 2026)

The procedural ground texture is replaced by real satellite imagery where
the network reaches it. Source: Esri World Imagery
(`server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}`,
free, no API key, attribution in the Credits panel). z17 tiles (256 px,
~241 m at Melbourne latitude) are drawn into a 2048×2048 canvas covering
an 8×8-tile region (~1.9 km) centred on the drone's tile; the plane is
tile-aligned (it snaps by one tile when the drone crosses a boundary), so
the imagery never slides against the world. Tiles are cached in memory
and in IndexedDB (`dje-sat`, its own database so the building-cell cache
is untouched), so a flown area loads instantly on the next visit and works
offline once cached. Fetches run at most 6 in flight, centre-first, with
an 8 s timeout; a failed tile is not retried for 60 s.

While a tile in the region is loaded, the satellite plane shows it (the
canvas is transparent where tiles are missing). Layering (v1.4.7, bottom
to top): base ground y=0, urban shapes y=0.06, park/grass shapes y=0.12,
satellite plane y=0.13, road ribbons y=0.15, water y=0.35. The plane sits
above the grass, so where a tile is loaded its opaque imagery covers the
shapes by depth (the material depthFunc is LessEqualDepth, so the plane
wins ties against the shapes below it), and where no tile is loaded the
plane is transparent and the shapes show through as the fallback — no
park/urban shape is ever hidden. Roads, centre/edge lines, buildings,
water and street labels stay on top (the dark road ribbons line up with
the roads in the imagery — checked visually at Braybrook, ALT 28 m and
110 m). The canvas edges fade to transparent over an 8% band so the
imagery blends into the procedural ground instead of ending in a hard
rectangle.

**Fallback (the critical requirement):** if no tile loads — offline,
blocked, timeout — the satellite plane stays hidden and the park/urban
shapes stay visible, so the sim looks exactly like v1.4.3. A failed tile
never blocks the game, and a partially-loaded region shows imagery where
tiles arrived and procedural ground where they didn't.

**Bug found during verification:** the first edge-fade implementation
applied four separate `destination-in` gradient fills, one per edge —
each pass erased everything outside its own band, so the canvas ended up
empty and the sim showed bare procedural ground with the park/urban
shapes hidden. Fixed by building the fade once on a separate mask canvas
(white, edges erased with `destination-out`) and applying it in a single
`destination-in` draw.

**Verification notes:** the sandbox headless browser cannot CONNECT to
Esri (its egress proxy blocks the browser's tunnel — curl and node fetch
reach it fine, 200, real 256×256 JPEG), so the harness serves the real
tile bytes via route interception, which exercises the app's whole
fetch → Blob → ImageBitmap → canvas → texture → plane path. The raw TLS
connection from a browser is therefore unproven headless; the user's
phone (normal network, no sandbox proxy) is what settles whether Esri
loads there. **Limits:** the imagery covers ~1.9 km around the drone and
blends to procedural ground beyond it (visible as a soft edge at high
altitude); z17 only — z18 for low altitude is a possible follow-up if
phone memory stays sane.

### Green/tan flip — fixed in v1.4.5 (2 Dec 2026)

The user's phone test of v1.4.4 (video 3, 53 s) showed a new defect:
while hovering, the whole ground flipped bright GREEN (procedural
park/urban shapes) ↔ TAN (shapes hidden, no imagery) twice — green to
~36.5 s, tan 37–41.5 s, green again by 49.5 s — and no satellite imagery
ever appeared. The original grass flicker was confirmed fixed in the
same video (hovering ground frozen, 0.0–0.9% changed in all four hover
windows).

**Root cause:** `satRefreshActive` set the satellite active whenever any
tile was loaded **or** any fetch was in flight after any tile had ever
loaded (`loaded > 0 || (satEverLoaded && inflight > 0)`), and active hid
*all* park/urban shapes across the whole map. On a network that only
intermittently reaches Esri, every 700 ms tick started fetches (in
flight → active → tan) which then failed (in flight drops → inactive →
green), and the cycle repeated through the region's 64 tiles.

**Fix (v1.4.5):** the active state is now purely "a tile is loaded in
the region" (the plane shows, transparent where tiles are missing), and
hiding is a separate per-shape decision — a park/urban shape hides only
when every z17 tile overlapped by its bounding box (within the current
region) is actually loaded (`satShapeCovered`). In-flight or failed
fetches can never hide anything, and loaded tiles stay loaded (in-region
tiles are never evicted), so the visibility state can only change when a
tile arrives — it cannot flap on a failing network. Failed tiles keep
their 60 s cooldown and the 6-in-flight cap, so there is no retry storm.
The v14 harness now reproduces the defect (section 10): one tile served
and the rest slow-failing — visibility must not toggle over several
seconds, hidden must equal covered in every sample, and one tile must
not hide the whole ground — plus a zero-tile stability check. Still
needs the user's real iPhone: whether Esri tiles load on his network at
all (his phone shows an Optus VPN active, which may be the blocker —
cheap test is VPN off); if they never load, the sim stays on the
v1.4.3 procedural ground, which is the designed fallback. (Later
update: the VPN test came back negative — VPN off makes no difference —
and by video 4 the tiles were loading on his phone after all.)

### Rapid satellite/procedural flip — fixed in v1.4.6 (2 Dec 2026)

The user's phone test of v1.4.5 (video 4, 15 s) showed the flip was
still there, faster: while hovering at 21.1 m with tiles streaming in,
the whole ground alternated between real satellite imagery (textured,
houses/roofs visible) and flat procedural green in bursts of 1–5 frames
(0.03–0.17 s), several times a second — faster than the 700 ms tick, so
not the region flip and not the in-flight clause. The earlier "tiles
never load" conclusion was wrong for his current network: satellite
imagery IS loading on his phone now. (An earlier 2 fps analysis missed
this entirely by aliasing — it must be sampled at full frame rate.)

**Root cause (established by instrumented headless repros):** the JS
state is monotonic — visibility, region and loaded count never toggle,
no `drawImage` throws, the canvas holds full imagery once tiles load —
so the flip was the texture re-upload churn. v1.4.5 redrew the whole
2048×2048 canvas and re-uploaded the 16 MB texture on EVERY tile
completion, so while tiles streamed in the texture was rebuilt on nearly
every rendered frame, and on iOS the rendered ground alternated between
the imagery and the procedural ground showing through. Measured headless
before the fix: 57 canvas redraws for 64 tiles (one per tile).

**Fix (v1.4.6):** tile arrivals no longer redraw anything — each arrival
only sets `satCanvasDirty` and updates loaded/active. The canvas redraw
+ texture upload happens on the 700 ms `updateSatellite` tick (at most
~1.4/s), so the texture is untouched between uploads and once imagery is
rendered it stays rendered. Measured headless after the fix: 10 redraws
for 64 tiles. The v14 harness (section 11) hovers with IDB-cached tiles
streaming rapidly and asserts the rendered ground changes state at most
once (the single legitimate procedural → satellite transition) and that
canvas redraws are far fewer than tiles. Still needs the user's real
iPhone: the flip does not reproduce in the headless shell (SwiftShader),
so only his phone can confirm it is gone.

### Single-frame green flash — fixed in v1.4.7 (2 Dec 2026)

The user's phone test of v1.4.6 (video 5, 7.3 s, hovering at Crown,
ALT 17.6–18.2 m, HDG 266–273°) showed the centre promenade rock steady
(the whole-ground flip from video 4 was gone there) but a strip of the
nearest ground at the bottom-left corner flashed BRIGHT GREEN for single
frames — 0.83 s, 5.10 s, 5.47 s, 5.70 s, 5.87 s, 6.30 s, 6.57 s, each
lasting 1–3 frames (0.03–0.10 s), 0.17–0.43 s apart, tan in between.
(Measured at full 30 fps — 2 fps sampling aliased this away entirely,
the same mistake as video 4.)

**Root cause:** the z-order was inverted. The satellite plane sat at
y=0.05, BELOW the urban shapes (y=0.06) and the park/grass shapes
(y=0.12). The grass is opaque and the plane is transparent with
depthWrite:false, so wherever a park shape existed it covered the
imagery completely — and the per-shape hiding (`satApplyCellVisibility`,
v1.4.5) was the only thing letting the imagery show. Any frame the
hiding wasn't applied, the nearest grass flashed bright green over the
imagery. The flash timing (0.17–0.43 s apart, irregular) rules out the
700 ms tick and the region flip, and the JS visibility state is
monotonic — so the trigger is render-level, but the hiding flag being
load-bearing is what made any such frame visible as green.

**Fix (v1.4.7):** the satellite plane now sits ABOVE the grass
(y=0.13, just above park y=0.12, still below the road ribbons at y=0.15),
so where a tile is loaded its opaque imagery covers the grass by depth
and where no tile is loaded the plane is transparent and the grass shows
through as the fallback. The per-shape hiding is removed entirely
(`satApplyCellVisibility`, `satShapeCovered`, `satTileRangeForMesh` all
deleted) — there is no visibility toggle left to flip. The depth
separation is sound: the plane material's depthFunc is LessEqualDepth
(verified against the vendored Three.js), so the plane wins ties against
the shapes below it, while the roads (y=0.15) and water (y=0.35) above it
still win the depth test and stay crisp overlays. Depth precision at
18 m hover is ~0.24 mm at 20 m, ~6 mm at 100 m, so the 1 cm plane/grass
separation holds where it matters; at extreme distances (>~180 m) the
plane may tie with the roads, but there the ribbons are sub-pixel and the
imagery shows the same roads. The v14 harness (section 12) hovers at the
Crown preset with tiles streaming and samples the bottom-left nearest
ground at full frame rate, asserting no single-frame green flash once
satellite has shown, plus the structural checks (plane above grass, no
shape ever hidden). The check detects a flash as a TRANSIENT mean-colour
change (> 20 in any channel, then a revert — at most one change per patch
is allowed, the procedural-to-satellite appearance), not by colour: the
satellite imagery under the bottom patches at Crown is lawn, green like
the procedural grass, differing only in texture (flat sd 3.3–4.4 vs
textured sd 9–18), so a "green after satellite" test would false-positive
on satellite lawn. Still needs the user's real iPhone: the flash does
not reproduce in the headless shell (SwiftShader), so only his phone can
confirm it is gone.

### Mid-ground flicker — the fbm diagnosis was wrong; the sky was the cause — v1.4.10 (2 Dec 2026)

The user tested v1.4.8 (satellite off) and it was still "flickery AF, on
desktop", so the satellite was never the (only) cause. A diagnosis agent
blamed procedural-fbm aliasing in the mid ground and prescribed fading
the fine fbm octaves with fwidth() — but measuring it properly disproved
that: swapping every textured material for a flat one leaves the shimmer
UNCHANGED (far band 4.66% vs 4.84% changed on a 1 cm move, mid band
0.71% vs 0.66%), and a diff image of the 1 cm move is white across the
whole SKY while the ground stays black. The band the diagnosis used
(rows 30-45%) is mostly sky, and the sky's clouds drift with real time
(uTime = wall clock) — a static hover with NO camera move changes 4.4%
of that band in 1.5 s. The "1 cm move flips 7% of mid pixels" number was
the cloud drift between the two grabs, misattributed to the camera move.
The ground itself is pixel-frozen when the camera is still (0% static).

So v1.4.10 fixes the thing that actually moves: the sky clouds now use
terrainAA(), the same fwidth distance attenuation as the ground — the
cloud octaves fade toward their mean where the screen-space footprint
approaches the pattern wavelength, which is exactly the compressed band
near the horizon (the cloud function divides by max(.073, up+.068), so
near the horizon the pattern is ~14x compressed). Measured at the Crown
preset, ALT 18 m, heading west: the sky band went from 4.42% changed
per 1.5 s static to 0% — and with sky uTime confirmed advanced by 11.78 s
between the two grabs, so it is a real fix, not timing luck. The ground
keeps its fwidth attenuation too (fbmAA/noise2AA in textured()): the
fine fbm octaves ARE objectively sub-pixel at 90-260 m, so fading them
is correct anti-aliasing even though it was not the flicker source —
the distant ground loses fine grain and keeps its average colour. The
sky still has clouds overhead (only the horizon band is smoothed); the
look is preserved. Satellite stays OFF (SAT_ENABLED=false).

One more correction, for the record: the "1 cm camera move flips 7% of
mid pixels" test is not a valid flicker check at all. At the harness's
800x500 viewport a 1 cm move flips 7.8% of mid-band pixels EVEN WITH
FLAT MATERIALS (7.97% flat vs 7.8% textured) — it measures edge
parallax, normal 3D behaviour that is strongly resolution-dependent
(0.66% at 640x400), not fbm aliasing, and no ground-shader fix can make
it pass. The fbm contributes ~0% to it at either resolution. That is
why section 10 of the v14 harness asserts the static hover (ground
frozen, sky free of sharp flips) and deliberately has no 1 cm move
check.

### Version display + reload latest — v1.4.11 (2 Dec 2026)

He couldn't tell whether his browser had the new version or a cached
old one, and refreshing didn't reliably fetch it. So the running version
is now visible in three places — a small pill in the HUD top bar, a line
on the start screen, and a line in the Menu → Details — all set from the
single `__dje.version` string, so the display can never drift from the
code that's actually running. And the Menu has a "↻ Reload latest
version" button: it navigates to the same page with a fresh cache-buster
(`?v=<timestamp>`), which forces the browser to fetch index.html anew
instead of serving the cached copy. The data packs are fetched by plain
relative URL and haven't changed, so the cache is fine for them.

### Baked grain texture — v1.4.11 (2 Dec 2026)

He said the ground "absolutely flickers" in his phone clip, and the
frame-by-frame check of that clip found the ground frozen while hovering
but the fbm grain still re-rolls as the camera moves. So the ground,
park, urban, road and building materials no longer compute fbm per
fragment: a 256×256 value-noise tile (6 octaves, subtle brightness
variation, mean 0.5) is baked once at startup on a 2D canvas and sampled
as a THREE.CanvasTexture with world-space UVs — one tile per 6 m for the
fine grain, one per 48 m for the coarse dirt/grass blotches. Fixed pixels
plus the GPU's mipmaps (and anisotropy, up to 8) mean distant ground
downsamples properly instead of shimmering. Same base colours, same
heights and layering, same dashed road lines, water shader untouched.
The sky clouds still use the v1.4.10 fwidth() fix.

### Keyboard swap — v1.4.9 (2 Dec 2026)

WASD and the arrow keys were the wrong way round against a flight
controller: WASD (left side of the keyboard) drove the right stick
(pitch/roll) and the arrows (right side) drove the left stick
(throttle/yaw). Swapped, so the same functions sit on the same sides
as a Mode 2 controller — and as the on-screen touch sticks. Now:
W/S climb/descend, A/D yaw, ↑/↓ forward/back, ←/→ strafe. The
Controls list in the app says so too, and the harness yaw/forward/
climb keys were swapped to match.

### Satellite ground disabled — v1.4.8 (2 Dec 2026)

It didn't work. The user's test of v1.4.7 (2 Dec, 16:03) was plain:
"it still flickers, even on pc" — so the flicker is not iOS-specific,
and three satellite fixes in a row (v1.4.5 per-shape hiding, v1.4.6
batched redraw, v1.4.7 plane above the grass) did not kill it. His
call: "turn off the satellite stuff, it's unreliable."

So the satellite ground is OFF in v1.4.8. A single kill-switch,
`SAT_ENABLED = false`, gates the whole path: `updateSatellite()` returns
immediately (it is the only entry point, called from the 700 ms tick),
`satLoadTile()` refuses to fetch, and the `dje-sat` IndexedDB cache is
never opened — zero requests to the Esri tile server, the plane never
visible. The ground is the v1.4.3 procedural vector ground again
(park/urban/road shapes + base plane + water + labels + buildings), and
the park/urban shapes are always visible — there is no hiding code left
(v1.4.7 removed it). The Esri credit is out of the Credits panel. All
the satellite code stays in `index.html`, dormant behind the flag, so it
can be revived later if he asks; nothing is deleted.

If the flicker persists with the satellite off, the procedural ground
itself flickers and the next step is a desktop-browser repro — that is a
separate investigation, not this change.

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
