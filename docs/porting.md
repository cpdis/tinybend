# What is still Perth's

The pipeline was copied from cpdis/tinyperth at `b372ebf` (2026-11-28). The parts every phase
needs were moved to Bend in the setup PR: the camera, the grid with per-shot ground height,
the DEM, the shot upload, the Modal and R2 names, the places validator and the training-set
caption. What is left is Perth-specific and gets moved in the phase that first runs it. Each
row says what to change. Delete a row when its PR lands.

| File | Still Perth | Change it to | Phase |
| --- | --- | --- | --- |
| `look/check.js` | Green check assumes lawns (60% of the render's clear green) | Recalibrate on Bend frames: high desert is grey-green and sparse. Add the summer snow and lava checks (PLAN.md, "Checks for summer") | 1 to 2 |
| `look/edges.py` | Perth's chart modes (sea depths, coastline, stops capped at 400 m) | Replaced for Bend by `look/chart.py` (2026-12-01); kept for reference. `look/edges_geo.py` is ported (GLO-30 with the W123 tiles, `ground.geoidOffset`). Still to do: the snowline tint for Live mode | site |
| `look/labels.js`, `look/streets.js`, `look/landmark-cards.js` (`look/site-places.js` is Bend's now: search from Overture, 2026-12-03) | `GROUND = -25` (Perth's coastal plain) | `groundProjector()` from `render/dem.js` | site |
| `render/even.js` | Sentinel-2 pass over Perth, `GROUND = -15`, Perth render folders | A Bend pass if the render needs evening out; per-shot ground from the frames | 2 (only if needed) |
| `look/charts.js` | Perth titles and examples | Bend's | when first run |
| `scripts/og/og.html` | tinyperth.com and its tile host | Bend's domain (open) | site |
| `docs/agent-native.md` | Perth's agent API notes | Rewrite for Bend's site | site |
| `modal_app/map_run.py` | `AREA_COST` charged whole for edge areas (summer ran with the spend limit raised instead) | Prorate by shot coverage. Not needed for winter: December's room under the $1,000 limits is far above the guard's $118 | later |
| `look/flatten-water.js` | No winter colour table (Perth's deep-sea rule is gone; canals narrower than about 14 m stay as drawn, inside the 3-cell shore band) | A winter table (open river, frozen ponds) | winter step 5 |
| `look/check.js` | Summer checks only | A winter check (review decision 3) | winter step 2 |

`site/` was started 2026-12-01 with the viewer only: `index.html` (new, Bend's four themes),
`tileplan.js` (Perth's, renamed `tinybendTiles`), OpenSeadragon and `vercel.json` (trimmed).
`site/edge/` came over 2026-12-01 (four themes, crossfade, Bend's chart).
`site/life/scenes.js` came over 2026-12-02 (scenes only, with Bend's seasons; `life/context.md`).
Still in Perth only, brought over later in the site phase: the rest of `site/life/` (traffic, planes, sky, cloud, depth), `labels/`,
`landmarks/`, `agent/`, `api/`, `online.js`, `ui-sound/`, the OG image, `presence/`, and the
other site tests. `ships/` stays behind (no ferries in Bend). Perth's frames, place lists, style reference
and landmark overrides were left out on purpose.
