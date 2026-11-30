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
  you're flying. Everything else — fly-to, map, calibration, credits — lives
  behind the **⋯ Menu** button.

## The world — OpenStreetMap first

- Ground: real OSM raster tiles (`tile.openstreetmap.org`), streamed around
  the drone as it flies.
- Buildings: real OSM footprints via Overpass, extruded to their mapped
  height (`height` / `building:levels`), streamed in ~1 km cells.
- Roads, parks and waterways come from OSM too. Water (e.g. the Maribyrnong)
  gets the swell / rain-ring shader.
- If Overpass is unreachable or rate-limited, the sim falls back to a
  seeded procedural suburb so you can keep flying — the status line says
  which world you are in. It never goes blank.
- Fly anywhere: type `lat, lng` or use the presets (Braybrook, Crown
  Melbourne, MCG, Melbourne CBD, Box Hill North).
- Attribution: © OpenStreetMap contributors, on screen at all times.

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
