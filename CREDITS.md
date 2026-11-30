# djoogleearth — Credits

## Map data

- **OpenStreetMap** — © OpenStreetMap contributors (ODbL).
  Raster tiles: `tile.openstreetmap.org`. Vector data (buildings, roads,
  parks, water): OpenStreetMap via the Overpass API.

## Shaders (adapted, not copied as assets)

- **gokayfem/glsl-studies** — MIT, Gökay Aydoğan, 2026.
  https://github.com/gokayfem/glsl-studies
  Used: `liquids/lib/12_deep_water_swell.glsl` (hash/noise/fbm, swell
  elevation, small waves, sky with clouds), `14_rain_rings_on_a_pond.glsl`
  (rain rings), `08_shoreline_swash_and_retreat.glsl` (swash foam),
  plus the fbm/strata material treatment from the terrain studies.
  Adapted into Three.js `ShaderMaterial` / `onBeforeCompile` materials in
  `index.html`. No texture arrays are used.
- **threejs-water** — MIT, Yong Su (jeantimex) / Evan Wallace.
  https://jeantimex.github.io/threejs-water/
  Used: the wave-equation / caustics idea, simplified to an analytic
  caustic pattern (`causticPat`) in the water shader.

## Aircraft

- Flight numbers: DJI Mini SE User Manual (DJI) and DJI's Mini SE support
  page — see README.md for the table and sources. DJI Mini SE is a
  trademark of DJI; this is an unofficial training sim, not affiliated
  with or endorsed by DJI.

## Code

- Three.js r160 (MIT), vendored in `vendor/` from the official npm
  package — no CDN dependency.
- Everything else in `index.html` — original work for this project.
