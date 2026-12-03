# Tiny Bend plan (draft, 2026-11-27; Colin's decisions of 2026-11-27 folded in)

An isometric pixel-art map of Bend, Oregon, plus a separate Mt. Bachelor patch, drawn twice: once in summer and once in winter, with a toggle in the viewer. Built on the Tiny Perth pipeline (cpdis/tinyperth), copied into a new repo, cpdis/tinybend, with a city config added.

The project ships two things, as Perth did: the map and a write-up of how it was made, built from `writeup/journal.md`.

- **Area:** two boxes on one camera and one pixel grid. City about 166 km² (widened west to take in Phil's trails), Bachelor about 64 km², and a relief chart between them. Decided 2026-11-27.
- **Camera:** Perth's, with a new origin: tilt 45°, yaw 15° (looking north), 0.293 m per pixel. Origin downtown Bend, 44.0582, -121.3153, 1,085 m above the WGS84 ellipsoid, so map pixel (0, 0) sits on the ground downtown.
- **Seasons:** summer is drawn from Google's render. Winter is drawn from the finished summer map by a second LoRA, so both seasons share every pixel position. Decided 2026-11-27. See "Winter".
- **Source data:** Google Photorealistic 3D Tiles on a new Google Cloud project (Phase 0).
- **Compute:** Modal for everything after rendering, as Perth.
- **Expected cost:** about $125 to $160 for summer and $100 to $140 for winter, so about $225 to $300 for both. A lean version (smaller teacher sets) is about $220 to $260 (corrected 2026-11-28: the earlier $200 to $210 did not add up). The grid came out 14% bigger than estimated, which can add up to about $20 across both draws unless edge areas are trimmed. Hosting $0.

## Where each step runs

Unchanged from Perth: render on Colin's Mac (WebGL needs a real GPU), teacher calls and checks on Modal CPU, training and drawing on Modal H100s, tiles to R2, site on Vercel. Long runs on the Mac go through Remote Control.

## Phase 0: repo and accounts ($0, each with Colin's yes)

- [x] Repo `cpdis/tinybend` (Colin made it 2026-11-27). Pipeline copied from tinyperth `b372ebf` (code only, no Perth data), `render/LICENSE-isometric-nyc` kept, `cities/bend.json`, pstack settings and the `tinybend-mode` skill added (2026-11-28). `docs/porting.md` lists what is still Perth's, by phase.
- [x] `scripts/put-shots.py` now uploads every shot whole (colour, depth PNG and sidecar) by default, and refuses to start if any shot is missing a part; `--colour-only` for drawing-only folders (2026-11-28).
- [x] Ground height per shot (2026-11-28). `render/dem.js` reads the Copernicus DEM (GLO-30, two 1° tiles) and adds the geoid offset, -20.1 m, measured on the probe's depth pass. `render/grid.js` finds where each of 17 × 17 view rays per shot meets the DEM: those ground points decide the area test, and the depth range runs from 150 m above to 60 m below them, at least 1 km wide. `render/shoot.js` uses each frame's `near` and `far`. On the probe's Bachelor window, which had a third of its depth clamped, every unclamped depth falls inside the new 1.5 km range; town shots keep a 1 km range. The grid: 368 city shots (ground 1,013 to 1,286 m) and 158 Bachelor shots (1,584 to 2,634 m), 526 in all; 70 have a range wider than 1 km.
- [x] Camera origin in `cities/bend.json`: 44.0582, -121.3153, 1,085 m, mirrored in `render/camera.js` and checked by `tests/test_city.mjs`.
- [x] Google Cloud project `tinybend-maps` (2026-11-28): billed on the General account after Colin freed a slot (Google's limit is 5 projects an account), Map Tiles API only, one key (Map Tiles only, `http://localhost:8080/*`) in the Mac's `.env`, root-tileset cap 150 a day as Perth, $25 monthly budget with alerts at 50/90/100%. `render/shoot.js` refuses to run unless the key belongs to `tinybend-maps` (Perth's first renders, 5 to 8 November, billed 220,000 tile requests to Mailo's key before `tinyperth-maps` existed).
- [x] Modal Volume `tinybend` made 2026-11-28; `huggingface` and `gemini` secrets reused. When a Modal job needs R2, the token becomes Modal secret `r2-tinybend`, never `r2`: secrets are shared across the workspace, and `r2` is Perth's. The code now names `tinybend` with `create_if_missing=False`, so the Volume is made once, on purpose (`modal volume create tinybend`).
- [x] R2 bucket `tinybend-tiles` with CORS GET/HEAD, and a token scoped to it (Colin, dashboard, 2026-11-28; in 1Password as "Tiny Bend R2" and the Mac's `.env`). Proven read-only: the token lists `tinybend-tiles` (empty) and gets 403 on every other bucket. Public at `https://tiles.tinybend.city` since 2026-12-01: Colin registered `tinybend.city` in Cloudflare and connected the custom domain to the bucket in the dashboard (CNAME `tiles`). Summer `v1` uploaded the same day: 11,862 objects, 971,877,339 bytes, equal to the local pyramid. Checked over HTTPS: `v1/tiles.json` returns 200 with `Cache-Control: public, max-age=31536000, immutable` and matches the local file; the z0 tile is 6,332 bytes; a GET with `Origin: https://tinybend.city` and the OPTIONS preflight both return `Access-Control-Allow-Origin: *` (preflight 204, methods GET and HEAD). Edge cache on since 2026-12-01: a Cache Rule on tinybend.city ("tiles: cache everything", `http.host eq "tiles.tinybend.city"`, eligible for cache, edge and browser TTL from the origin) set by Colin in the dashboard; a GET goes MISS, then HIT with an `Age` header, for a z9 tile and for `tiles.json` (which only the rule makes cacheable). Check caching with GET (`curl -s -o /dev/null -D -`), not `curl -I`: HEAD requests never fill the cache and always show DYNAMIC. The Cloudflare API token in 1Password covers only cpd.dev, so zone changes on tinybend.city are made in the dashboard. The Modal secret `r2-tinybend` is made only when a Modal job first writes tiles (no code needs it yet).
- [ ] Vercel project from the repo (Root Directory `site`), Web Analytics on. 2026-11-28: project `tinybend` made, not linked to the repo until `site/` exists (else every push fails a build). `site/` exists from 2026-12-01; linking it deploys, so it waits for Colin's yes. Web Analytics is a dashboard switch for Colin.
- [x] Domain: `tinybend.city`, registered by Colin on Cloudflare 2026-12-01 (`tinybend.com` was taken).
- [ ] Keys into 1Password before any are copied (Colin's to-do).
- [ ] First journal entry with setup screenshots, accounts covered.

## Phase 0b: coverage probe ($0, Mac)

Seven spots, 2 × 2 shots of 2,048 px each (28 shots; it took about 11 minutes, so the full 526-shot render is about 3.5 hours on the Mac), on the real Bend grid: `probe/bend-probe.json`, shot with Perth's renderer and camera.js moved to the Bend origin (`probe/camera.bend.js`). Run `render/check-shots.js` on them and look by eye.

| Spot | Why |
| --- | --- |
| Downtown and the Old Mill | Buildings, river, smokestacks: the town at its densest |
| Pilot Butte | A cinder cone with a road spiralling up |
| Ponderosa forest west of town (Phil's trails) | Canopy and singletrack, where the mountain bikers would go |
| Lava flow by Lava Butte | Basalt, outside the map (no lava patch, decided 2026-11-27): a reference for the lava look only |
| Forest in the gap, Cascade Lakes Highway | What the 25 km between the boxes looks like, for the gap decision |
| Bachelor, West Village | Lodges, car parks, lift bases |
| Bachelor, summit | Steep ground, the summit lift and whatever snow Google photographed |

**Done 2026-11-27** (`probe/RESULTS.md`, `probe/spots/`, under $0.10). 28 of 28 shots clean, 0 coarse or failed tiles.

- Town, Pilot Butte, the forest by Phil's trails and Lava Butte: true 3D, as good as inner Perth. Dry summer photos.
- The forest in the gap: 2.5D, close to mush, with haze from the source photos. Confirms the relief chart over the gap.
- Bachelor: smooth 3D terrain with lodges, roads and lift huts, photographed in a late-spring melt: patchy snow over dark cinder. The summer map's Bachelor will show these snowfields; the winter repaint fills them in.
- The two Bachelor spots fell in the same 2 × 2 window (they are only about 1.2 km apart), which shows the summit and Pine Marten but not West Village. West Village gets checked in the full render.
- Depth was clamped on the mountain: the renderer's ±500 m depth range is centred on one height per frame. Fixed in Phase 0 below.

## Area

Two boxes on one grid. Bachelor is about 30 km west-southwest of downtown, and almost everything between is unbroken forest.

| Box | Edges (degrees) | Ground | Shots (about) | Draw cost per season |
| --- | --- | --- | --- | --- |
| City (widened west to take in Phil's trails, chosen 2026-11-27) | 44.00 to 44.11 N, 121.42 to 121.25 W | 166 km² | 368 (grid, 2026-11-28) | $47 to $50 |
| Bachelor | 43.949 to 44.021 N, 121.73 to 121.63 W | 64 km² | 158 (grid, 2026-11-28) | $18 to $20 |

The city box runs from about Baker Road in the south to Cooley Road in the north, and from the Phil's trail network west of Shevlin Park to past the eastside subdivisions. No Lava Butte patch (decided 2026-11-27). It keeps the river from Farewell Bend to First Street Rapids, Pilot Butte and Awbrey Butte. Bend Municipal Airport is about 4 km east of the box and is not in it. The edges are the boxes in `cities/bend.json`.

Draw cost is about $0.28 to $0.30 per km² of map on H100s, from Perth's ledger. Rendering is under $1 for all of it. The grid (2026-11-28) has more shots than the first estimate because a shot is kept when any of its 17 × 17 ground points is inside a box, against Perth's 5 × 5: the extra shots are part-filled edges. The joint sampler draws areas over shots, so the 14% more shots (526 against about 460) could add up to that much to the draw cost unless the edge areas are trimmed in `modal_app/plan.py`; that gets measured before the draw is asked for.

**Gap.** Decided 2026-11-27: one viewer, one grid, and the gap filled with a relief chart drawn in code from the DEM (Perth's `look/edges.py`), in a summer and a winter tint, with a "Fly to Bachelor" button. $0. In Live mode the chart gets a snowline by height, so bare town and snowy Bachelor meet sensibly; its DEM adds the two W123 tiles (decided 2026-11-28, review item 7).

## Phase 1: the summer look ($10 to $15, a day)

As Perth's Phase 1, with the prompt rules unchanged. Four test frames: downtown and the river, ponderosa forest, lava or rimrock, Bachelor. Five or six variants on one contact sheet; Colin picks. 2x quarters, no reference image, no named ground colours, one measured water sentence per frame.

Done 2026-11-28: six variants plus a seventh (G) on four frames, $14.16 in all. Colin picked **B** (Perth's look with hard high-desert light and blue-violet shadows); `TEACHER_VARIANT = "b"`. Tone drifts between separately drawn quarters, most in forest and rimrock (journal); Phase 2 checks it on the teacher set.

What the Bend variants have to get right: ponderosa canopy and its shadows, juniper and sagebrush high desert (grey-green, sparse), black basalt and red-brown cinder, the Deschutes with its whitewater park and Mirror Pond, canals, golf courses, roundabouts, ski runs and summer snowfields.

## Phase 2: full summer render and teacher set

Done 2026-11-29. All 526 shots rendered on the Mac (0 bad, 0 clamped, 0 coarse, under $1) and backed up whole to `/renders/bend`. Set v1 is 313 frames at 512 px, enlarged 2x for the teacher: 149 general (DINOv2 groups on a T4, under $0.20), 89 hard (OSM) and 75 landmark (15 landmarks × whole frame plus 4 quarters). Frames are left out only where the depth pass shows no geometry; Perth's brightness rule threw out dark Bachelor forest. Teacher run: 399 Gemini drawings, $54.30 (cap $55). B drew 286 of 313 cleanly; B painted grey sagebrush and dry grass green on most of the rest, so the failures were redrawn with **H**, B plus the measured green sentence (`look/check.js sentence`), which fixed 13 of 20. Colin approved all 15 landmarks for summer (Pine Nursery quarters only). 14 frames stay out (`places/set-v1-rejected.json`), leaving **299 training pairs** and 7 held-out samples.

Open for the pilot: 7 dense dark Bachelor forest frames stay near-photographic on B, and the green sentence counts dark conifer as almost no green, so H doesn't help them. If the pilot LoRA draws Bachelor forest as photo, it needs a forest sentence of its own.

**Summer pilot, done 2026-11-29.** `klein-v1-s0`: FLUX.2 klein base 4B, rank 32, 2,000 steps on the 299 pairs, 26.5 minutes on an H100, $1.80. Samples every 250 steps on the 7 held-out frames (`writeup/images/pilot/`). Steps 1000 to 1500 draw clean flat crowns, tan dry ground and blue-violet shadows; 1750 and 2000 slide back toward the photo in forest. Gemini 4 Neon (7 calls, about $0.22) ranked step 1250 best on 5 of 7 frames (mean 6.71 of 10; `writeup/images/pilot/gemini-verdict.md`), and Colin picked **step 1250**. It is copied whole to `/loras/klein-v1-s0-1250/klein-v1-s0-1250.safetensors`, because `sample.py` loads `/loras/<name>/<name>.safetensors` (for `klein-v1-s0` that is step 2000). Draw summer with `--lora klein-v1-s0-1250`. Dense Bachelor forest came out stylised on the Shevlin test place, so no forest sentence is needed yet.

**Summer map v1, drawn 2026-11-29.** 56 areas (37 city from a seed at Mirror Pond, 19 Bachelor from a seed at West Village), 0 failed, $77.20 on Modal H100s in about 4 hours over 9 waves of up to 10. Joins against pinned neighbours 0.0 to 6.4 brightness levels (guard 8): town mostly under 2, Bachelor 2.3 to 4.1, the highest three on the east edge where the join window runs past the last shot. Colin accepted Bachelor's warmer, greener palette. Overview: `writeup/images/draw/summer-v1-overview.webp`. Run 1 stopped under the old $700 spend limit; Colin raised it to $1,000 for run 2. Winter waits for December's billing cycle (Colin, 2026-11-29).

**Summer tiles v1, published 2026-12-01.** Water repainted (`look/flatten-water.js` without Perth's deep-sea rule; 15 shared tones, 24 of 56 sheets changed), 11,861 WebP tiles in zooms 0 to 9 (950 MB), on the Mac at $0. `look/tile-check.js`: pyramid whole (0 structural faults); 83% of 8,110 full tiles pass `look/check.js`'s tests, and the flags are the Perth-tuned green and outline limits against Bend's palette (sagebrush drawn tan, irrigated fields brighter), with no broken tile in the worst 60, so no patch redraws. Published to `tinybend-tiles/v1/` with Colin's yes, verified byte for byte. Retune check.js's limits on Bend before the winter check reuses them.

## Winter

Google's tiles are photographed in one season, almost certainly summer, so winter can't be rendered. It has to be painted. Four ways were weighed:

| Way | How | Alignment with summer | Look | Cost |
| --- | --- | --- | --- | --- |
| **A. Winter LoRA from the render** | Second teacher set: Gemini draws each render in the winter look. Second LoRA, same joint sampler, same render. | Same grid, but two independent drawings: trees, cars and roof details differ, so the toggle shimmers | Good | Full second teacher set and draw |
| **B. Winter LoRA from the summer map (recommended)** | Gemini repaints the summer teacher drawings as winter. A second LoRA learns summer drawing to winter drawing. The joint sampler then runs over the finished summer map, cut into the same 2,048 px shots, instead of over the render. | Pixel-for-pixel by construction: the input is the summer drawing itself, and an edit model keeps its outlines | Good, and consistent with summer by design | Smaller teacher set; same draw cost |
| C. img2img over the summer map with no LoRA | Partial noise plus a "winter" prompt on the base model | Loose | Breaks the trained look | Cheap but poor |
| D. Snow in code | Snow on up-facing surfaces from the depth pass's normals, masked by OpenStreetMap | Exact | Reads as a filter; pines and roofs look wrong | $0 |

**Chosen: B** (Colin, 2026-11-27). It is the only way that is both on the trained look and aligned for a toggle. It needs no new render, no Sentinel-2 pass and no new depth: winter reuses summer's render, depth, sidecars, labels and life-layer geometry. Its cost is that winter waits for summer, and any later summer patch needs a matching winter patch.

### How B runs

1. **Winter look ($5 to $8).** The four Phase 1 test frames' summer drawings, repainted in five variants of a winter look. Colin picks. Same rules: how to draw, never what; no place names. Done 2026-12-01: 80 drawings (4 frames × 4 quarters × 5 variants, 2K), 0 failed, $10.87. Inputs were cut from the published summer map (`look/map-shots.js`), not the render. Colin picked **wb, bluebird cold** (`WINTER_TEACHER_VARIANT`). wc froze Mirror Pond and wd invented buildings on Bachelor's summit. Mirror Pond is tagged a reservoir in OSM, so it is now in `openStillWater`. Sheets: `writeup/images/winter-look`.
2. **Winter teacher pairs ($25 to $45).** Inputs are crops cut from the finished summer map, at the teacher frames' positions, so the winter LoRA learns from exactly the pixels it later repaints (decided 2026-11-28, review item 1). Nothing new is rendered. About 150 to 250 frames, weighted to what snow changes most: roofs, roads and car parks, pine canopy, lawns and golf courses, lava and cinder, water, ski runs and lifts. Done 2026-12-01: 219 frames from the summer map (145 hard, 59 general, 15 landmark), drawn with wb ($29.74). 28 were faulty by eye, most of them Bachelor forest buried under deep snow. They were redrawn with **wf** (wb plus a deeper blue shadow, standing conifers, and a deep-snow sentence that keeps trees up; $3.81), which fixed 20. Colin left the 6 that still fail out (`places/set-winter-v1-rejected.json`), leaving **212 winter pairs**, and approved 13 landmarks for winter (Pine Marten and OSU Cascades out). Teacher total $33.55.
3. **Winter pilot LoRA ($2 to $5).** FLUX.2 klein 4B, rank 32, about 2,000 steps, control image = summer drawing, target = winter drawing, a fixed caption with its own token. One extra run with the snow mask tinted onto the control image (as Perth's "marked water" test), to see if coverage follows the rules better.
4. **Draw winter ($65 to $70).** The summer map's sheets cut back into the shot grid as `/renders/bend-summer-map`, and `map_run.py --renders bend-summer-map --lora winter-v1 --version winter-v1` (without `--version` it finds summer's finished `v1` order and draws nothing; `sample.py` also needs the winter caption and training folder, `docs/porting.md`). Same areas, same pins, same waves. Done 2026-12-01: 56 of 56 areas, 0 failed, $78.25 on Modal in 3 runs (the join guard stopped runs 1 and 2 on small edge areas). Most joins 0.0 to 2.5; one real seam, a 0.6 km strip of forest on Bachelor's east edge where `bachelor_c1_r-1` meets `bachelor_c2_r-1` (step 11.8), to patch as a new area before tiles. Overview: `writeup/images/draw/winter-v1-overview.webp`.
5. **Winter water repaint, tiles, check.** `look/flatten-water.js` with a winter colour table (open river dark and cold, frozen ponds white), tiles as `winter-v1/` with a `tiles.json` identical to summer's. Done 2026-12-02 on the Mac, $0: seam patch `bachelor_c1_r-1_p1` ($1.16, join 1.4); water repaint `--winter` (open water only, colours from dark cells, drawn ice repainted); 11,861 tiles, `tiles.json` the same as summer's; `tile-check.js --against` with the winter checks: 0 structural faults, 71% of 8,110 tiles pass, flags mostly dense forest in blue shadow, no broken tile in the worst 60. Published to `tinybend-tiles/winter-v1/` with Colin's yes ("publish winter", 2026-12-02): 11,862 files, 1,143,060,823 bytes, 0 differences by checksum. **Polish, 2026-12-02, $0:** the winter check counts snow in blue shade; the river is repainted from the summer sheet's own banks (`flatten-water.js --summer`) as `winter-v3` (winter-v2, a faded cell repaint, was not published): 96% of 8,110 tiles pass, 4 canyon tiles keep a snowed river. Published to `tinybend-tiles/winter-v3/` with Colin's yes ("Publish winter v3", 2026-12-03): 11,862 files, 1,142,871,363 bytes, 0 differences by checksum. Pointing the site at it ships with the site PR.

### Where snow goes

Chosen (Colin, 2026-11-27): the day after a good storm, so the two seasons look as different as possible. Snow on everything in both boxes, except:

- **Open water.** The Deschutes keeps flowing, so it stays open, dark water. Still ponds and small lakes freeze white (a hand list in `cities/bend.json`, because OSM can't tell them apart).
- **Cleared roads and car parks.** Arterials and collectors from OSM are ploughed to wet asphalt with banks at the kerb. Residential streets get packed snow with tyre tracks. Ski area car parks are ploughed.
- **Steep rock.** Cliffs and canyon walls steeper than about 45°, from the DEM, stay dark.
- **Pine canopy** stays dark green with snow on top, not white.

Depth by height, from the 30 m Copernicus DEM: the town (about 1,100 m) gets a few inches, with fences, kerbs and shrubs still showing; Bachelor (1,900 to 2,760 m) gets deep, rounded snow, with groomed runs in corduroy and the summit wind-scoured.

How the rules reach the picture: in the teacher prompt, one generated sentence per frame on where ground stays clear, built from OSM and the DEM, exactly as the water sentence is (no place names). In the LoRA, the control image already shows water and road class, so the rules are learned; the tinted-mask run tests whether it needs help. After drawing, the winter water repaint and a code check (below) hold the rest.

A typical patchy January was considered and not chosen: the drawn winter is the fresh storm. Patchy snow comes back in the viewer as a live state, below.

### Live snow and weather

The map has two drawn states, bare summer and fresh-storm winter. With the season on Live, the viewer shows what Bend has right now:

- **Snow on the ground, per box.** Snow depth from Open-Meteo (free, keyless, read-only) for one point downtown and one at West Village, through `site/api/weather.js` beside the METAR, cached for an hour. Each box picks its own state: Bachelor is snowy from about November to June while town is often bare, so the town and Bachelor tile layers are clipped to their own boxes and switch separately.
- **In-between snow** (a dusting, or a melt days after a storm). A third state built in code, $0: a "melt order" tile set baked once from the depth pass, the DEM and OSM, 8-bit like Perth's depth tiles, saying how early each pixel loses its snow. Roads, south-facing roofs and slopes, and sun-warmed open ground go first; north faces, shade under pines and snowbanks last. The viewer shows the winter tiles where the melt order is above a threshold set by snow depth, and summer below it, with an ordered-dither edge in whole map pixels, never a soft alpha fade (decided 2026-11-28, review item 9). Both tile sets are pixel-aligned, so the blend has no ghosting. About 0.3 GB more hosting. A later phase: the two drawn seasons ship first.
- **Falling snow and rain** per box from Open-Meteo's weather code and snowfall (already fetched for snow depth), so Bachelor snows when Bachelor is snowing; Bend Municipal's METAR (Redmond as fallback) still drives fog and low cloud over town (decided 2026-11-28, review item 5).
- **Real cloud** by day from GOES-West via NASA GIBS, using a product that tells cloud from snow (day cloud phase or the 1.6 µm band), or the visible band only when the weather feed reports cloud, so snow on the ground never reads as overcast (decided 2026-11-28, review item 6). METAR drawing at night or when the picture is stale.
- **Night.** Lit windows, street lights and the lodges' and car parks' lights (Bachelor has no night skiing) reflect off snow: the winter tiles get a brighter night glow than summer's.
- Manual override stays: the toggle picks Summer, Winter or Live, and `?season=` links to one.

**First step done 2026-12-02** (Colin asked for options; this is the recommended first one): the switch has Live, the default. `site/api/weather.mjs` (Vercel function, edge-cached 15 minutes) reads Open-Meteo's snow depth and weather code at downtown and West Village and Bend Municipal's METAR; at 3 cm of snow or more a box shows the winter map, clipped to that box (split at map x = -52,000), and its life follows. Snow and rain fall over the box where they are falling, fog hazes town, and the title card says the weather. $0. Still to do from this section: the melt-order in-between state, the chart's snowline, satellite cloud, night glow.

**River, smoke and sky, done 2026-12-02** (Colin: "Do it all"; journal). `/api/weather` also reads the Deschutes at the Benham Falls gauge (14064500, run by OWRD since USGS stopped in 1991; the latest reading from OWRD's station page, ignored when over three days old) and the AQI downtown (Open-Meteo's air-quality model, keyless; EPA AirNow instead when the deployment has `AIRNOW_API_KEY`). In Live, `site/live/rules.js` sets how many floaters (flow 900 to 1,500 cfs and 68 to 84°F), surfers (650 to 1,200 cfs) and paddlers are out, with rain and smoke sending people home; `site/live/sky.js` lays Bend's real light over the map (sun position by NOAA's formulae; multiply and screen washes from golden hour to night, lighter in dark mode), an amber smoke haze from AQI 51, and alpenglow on Bachelor's high faces from a light map baked from 3DEP (`look/alpenglow.js`). $0.

### Checks for winter

Winter gets its own check, not `look/check.js`'s summer tests (lost green, brightness, outlines would reject good snow; decided 2026-11-28, review item 3):

- **Outline agreement with summer.** An outline check, run summer tile against winter tile: fails on 5 or more of 64 cells differing. This is the toggle's proof of alignment.
- **Coverage in code.** Inside each tile, the share of non-water, non-cleared-road ground that is bright and unsaturated stays above a threshold set on the pilot; open-river pixels (OSM) stay dark; cleared arterials stay dark.
- **Snow drawn wrong.** Snow drawn as water or cloud, and grey-blue water drawn as snow: a Jev question in `judge/questions.py`, flagged tiles to a person.

## Checks for summer (new beside Perth's)

- **Green.** `look/check.js`'s "keeps 60% of the render's clear green" assumes lawns. Recalibrate on Bend frames: high desert is grey-green and sparse.
- **Snow (summer).** Snowfields drawn as water, cloud or sand; snow invented on bare grey cinder.
- **Lava.** Basalt drawn as water or asphalt.
- **Water.** As Perth. The Cascade lakes (Todd, Sparks, Elk) are outside the Bachelor box; only Sparks Lake's marshy east tip may touch its north-west corner.

## Bend places in training

All in `places/bend.json` with `id`, `name`, `lat`, `lon`, `kind`. Coordinates come from OSM, fetched on the Mac (the cloud can't reach Overpass): 17 landmarks and 5 test places in `places/bend.json` since 2026-11-28, each with its OSM id. The roundabout is Phoenix Rising on NW Galveston Avenue. The cinder-cone test place is Egan Cone, 0.86 km from West Village's lodge, so its radius is 300 m rather than 500 m to keep West Village's frames clear of it. Landmarks need Colin's approval on a contact sheet before training, for each season's pairs.

### Landmarks (picked 2026-11-27; Colin still approves each landmark's pairs on the contact sheet before training)

Colin asked for distinctive places only. Seventeen picked, fifteen kept:

**Town**

1. Mirror Pond, Drake Park and its footbridge
2. Downtown: Wall and Bond Streets and the Tower Theatre
3. The Old Mill District's three smokestacks, mill buildings and river footbridges
4. The amphitheater in the Old Mill
5. Bend Whitewater Park at McKay Park, under the Colorado Avenue bridge
6. Riverbend and Farewell Bend Parks, where the summer float puts in
7. Pilot Butte and its spiral summit road
8. Awbrey Butte and Central Oregon Community College
9. OSU-Cascades and its old pumice-mine site
10. Pine Nursery Park
11. Phil's Trailhead and the start of the trail network
12. One roundabout with its public art (picked from OSM `artwork` nodes on roundabouts after the probe)

**Bachelor**

13. West Village lodge and base area
14. Sunrise lodge and the tubing hill
15. Pine Marten Lodge
~~16. The summit and the Summit Express lift~~ and ~~17. The Northwest Express lift~~: dropped 2026-11-28 (Colin). On the full render the top station is a small dark shape in the snow, and Northwest shows run clearings with no towers, so neither makes a useful landmark; ordinary frames cover that ground.

### Hard places (from OSM, about ten each)

Ponderosa canopy with singletrack; juniper and sagebrush; lava and rimrock; cinder cones; irrigation canals; golf courses; roundabouts; ski runs and lift lines; quarries and pumice pits; river rapids. For winter's set add: roofs of every size, ploughed against unploughed roads, car parks, frozen against open water, lawns and fairways under snow.

### Test places (never trained, for both seasons)

- **Shevlin Park**: pine forest and Tumalo Creek in a canyon.
- **An eastside subdivision** away from any landmark: houses, lawns, juniper lots.
- **Rimrock along the Deschutes** north of downtown: basalt.
- **A golf course**: one of River's Edge, Awbrey Glen or Widgi Creek.
- **The cinder cone beside Bachelor's West Village**: bare cinder in summer (snow must not be invented), snow cover in winter.

If First Street Rapids or the canyon becomes a landmark, the basalt test place moves elsewhere on the rimrock.

## Site: the viewer and its four themes

The page is Perth's viewer (OpenSeadragon 4.1.0 and `site/tileplan.js`) on Bend's tiles, with its own look. Started 2026-12-01; the first PR brings over the map, search, places, share, minimap and About. Life layers, labels and live weather come later in this phase. Search (2026-12-03) covers every named place and address in both boxes, from Overture Maps, as static files built by `look/overture-search.py` and `look/site-places.js`: no lookup service, so nothing to pay for.

- **Four themes, one set of tokens.** Summer light (high-desert noon: pumice paper, basalt ink, ponderosa-bark orange), summer dark (a clear desert night), winter light (a bluebird day after a storm, snow caps on every card) and winter dark (night skiing). Each is a block of 30 CSS custom properties registered with `@property`, so the browser can fade colours, numbers and lengths between them. `tests/test_site.mjs` fails if a block leaves one out.
- **The chart around the map** (2026-12-01). Everything the drawing doesn't cover, around and between town and Bachelor, is a pixel relief chart of the real ground from the Copernicus GLO-30 DEM, seen through the map's camera so its contours line up with the drawn cones. Four bakes, one per theme (summer: high-desert tan to pine green to rock and snow; winter: snow everywhere, shaded blue; each with a night version), and the drawing's stepped edge dissolves into it with an ordered dither. The view stops at the chart's edge. It crossfades with the rest of the page. Baked by `look/edges_geo.py` and `look/chart.py`, drawn by `site/edge/edge.js` (from Perth). The snowline tint for Live mode is still to do.
- **The Cascades skyline** (2026-12-02). The camera looks north-north-east, so the Three Sisters and Broken Top lie flat on the chart west of town. `look/skyline.py` raises everything above 2,100 m to 3.2 times its height above that line and draws it through the map's camera, far to near, so the peaks stand up off the chart in their true places; `site/edge/edge.js` lays the layer (one per theme) on the chart and names the four summits with their real heights. From GLO-30, no model: $0. Chosen over a painted horizon band past the chart's top edge, which would have put the peaks north of town.
- **Slow fades.** A season change fades over 4 s and light to dark over 2.6 s (Colin asked for longer fades, 2026-12-01). The title card's pixel Cascades skyline is redrawn as the tokens move, so snow creeps down the peaks and the stars come out. No fade on the first paint.
- **Light and dark follow the device** (Colin, 2026-12-01), live, unless the visitor presses the button, which holds for that visit only. The season is remembered (`localStorage`) and can be linked with `?season=`.
- **Winter before winter tiles.** Until the winter map is published, the toggle changes only the UI and says so in a toast. When it is, the season picks the tile version.
- **Fonts.** Parkly Soft for titles and Cartridge for the UI, both SimpleBits fonts Colin bought. Their licence forbids redistribution and the repo is public, so they are never committed (`site/.gitignore`, and the test checks git). They are served from the tile bucket at `https://tiles.tinybend.city/fonts/v1/` (uploaded with Colin's yes, 2026-12-01); private copies are in the project files. The bucket's CORS is still `*`; narrowing it to `tinybend.city` is Colin's call.
- **Deploy.** Vercel project `tinybend`, Root Directory `site`, linked to the repo only with Colin's yes. `scripts/build-site.sh` skips the write-up until `writeup/how.md` exists.

## Life layers

Shared by both seasons: cars on OSM roads, roundabouts and lights (Perth's junction code), planes (adsb.lol), weather from Bend Municipal's METAR (Redmond as fallback), the sun's height, real cloud from GOES-West instead of Himawari, Cascades East Transit buses from its GTFS, ride along, labels, search and landmark cards. No passenger trains (BNSF freight only) and no ferries.

The season toggle switches both the tiles and the life:

| Summer | Winter |
| --- | --- |
| Floaters on tubes from Riverbend Park through the whitewater park's passage channel to Drake Park | Skiers and snowboarders down Bachelor's runs (OSM `piste:type=downhill`) |
| Kayaks and paddleboards on Mirror Pond and the river | Chairlifts with moving chairs (OSM `aerialway`) |
| Surfers on the whitewater park's wave | Nordic skiers on West Village's trails (`piste:type=nordic`) |
| Runners on the Deschutes River Trail and Pilot Butte | Sledders and tubers on sled hills (`piste:type=sled`, plus the Sunrise tubing hill) |
| Mountain bikers on singletrack (OSM `mtb:scale`), and Bachelor's bike park on its lifts | Snowploughs on the arterials; cars slower and in tyre tracks |
| Golfers; hikers on Bachelor's summit trail | Falling snow when the METAR reports snow |
| Fourth of July fireworks over Pilot Butte | New Year's Eve; any winter event Colin names |

**Seasonal people, done 2026-12-02** (journal): Perth's scene engine (`site/life/scenes.js`), 15 scenes and 2,575 figures built from OSM by `life/osm-scenes.js`, heights from USGS 3DEP bare earth (`life/ground.js`), $0. Summer: floaters Riverbend to Drake Park, kayaks and paddleboards on Mirror Pond, surfers on the wave, runners on the river trail and Pilot Butte, riders on Phil's and the bike park, hikers on the summit trail, Pine Marten's chair. Winter: skiers and snowboarders on every downhill run, chairs on every chairlift, Nordic skiers, walkers on the river trail. Still to do: sledders (OSM has no sled hill in either box), golfers, fireworks, snowploughs (need cars first), and hiding figures behind trees (no depth tiles yet).

**Calendar moments, the Ale Trail and an easter egg, done 2026-12-02** (journal; Colin: "Do it all"). Scenes can wait for a date (`when.dates`: a day, a run of days, or "the third Saturday in May") and follow either season (`"any"`), and the toast says when one is on. Balloons Over Bend (fourth Friday in July and the weekend), Pole Pedal Paddle (third Saturday in May; town legs on any map, ski legs when Bachelor shows winter), the Fourth of July pet parade on its real route, and holiday lights round the Old Mill and up its stacks from 24 November to 6 January (`life/events.md`). The last Blockbuster has a small glowing sign, found by search. The Bend Ale Trail is an optional layer: a pint on each of the 24 breweries and tasting rooms inside the town box, from the trail's own list, with a card and search entries (`site/ale-trail/`). $0.

**Streets, done 2026-12-03** (journal; Colin: "streetlights, cars, buses ... and planes"). Shared by both seasons, $0, no keys:

- **Cars** on 1,073 km of OSM roads in both boxes (`life/bake-roads.js` into `site/life/roads.json`: 2,609 chains since 2026-12-03, stood on 3DEP bare earth and projected through the camera). Perth's cars and lanes, driving on the right, as many as the hour calls for. Winter is a quarter slower, with a few plough trucks on the arterials. Since 2026-12-03 (journal, "bridges, cover and roundabouts"): Perth's junctions (`life/bake-junctions.js` into `site/life/junctions.json`): 63 roundabouts that cars drive round anticlockwise, 51 sets of lights and 244 give-way and stop signs; 3.6 km of bridges on straight decks; 130 km of road where the render's depth pass saw a tree, deck or roof over it, where cars are hidden (`life/cover-depth.py` on the Mac's depth shots); and the Bend North Corridor as OSM had it in June 2024, when the 3D tiles were captured (`life/osm-as-rendered.json`). `?signals=off|debug`.
- **Street lamps** along every road plus OSM's 152 mapped lamps, and headlights and tail lights. Only in Live, lit by the real sun: on from 2° above the horizon, full at 8° below (`?at=21:00` previews).
- **Buses, live.** Cascades East Transit publishes GTFS-Realtime vehicle positions through Passio, free, keyless and authorised for public apps, so no schedule fallback is needed. `site/api/buses.mjs` passes on positions and route colours, edge-cached for 10 s.
- **Planes, live** round Bend Municipal and Redmond from adsb.lol (keyless, ODbL) through `site/api/planes.mjs`, edge-cached for 5 s, with Perth's aircraft models, shadows and nav lights. If the feed fails, two practice arrivals fly instead.
- `site/life/streets.js` draws it all; `?traffic=off` hides it, and the Life button turns it off with the people. `tests/test_streets.mjs`.

## Trail map overlay

Asked for by Colin 2026-12-02: Bachelor's ski runs drawn on the mountain like a resort trail map in winter, and mountain bike and running trails in summer. A layer over the drawing, not a repaint: OSM ways (`piste:type`, `aerialway`, `highway=path|footway|cycleway|track`) laid on USGS 3DEP bare earth and projected through the camera by `trails/build-trails.js` into `site/trails/trails.json`; `site/trails/trails.js` stamps them in whole art pixels, with the North American signs, names when there is room, a key, and the name of a hovered or tapped line. Off by default, a rail button turns it on for the device (`?trails=on`). $0.

Live Bachelor status (Colin, 2026-12-02, "do it all"), in the same PR: `site/api/bachelor.js` passes on Mt. Bachelor's public lift and trail report (names and states only, edge-cached 5 minutes), and `site/live/bachelor.js` matches its names to OSM's. Chairs turn only on open lifts and skiers ride only open runs; with the mountain shut, chairs hang still and the runs are empty. On the trail map, while any lift turns, open runs and lifts glow gold and closed ones are dashed; the key says how many lifts are open. `?bachelor=open` shows the mountain running whatever the report says.

The season toggle offers Summer, Winter and Live (the default, from real snow depth; see "Live snow and weather"), with `?season=summer|winter|live`. Switching crossfades the two tile sets without moving the view. US holidays replace Australian event days.

## Cost

| Step | Summer | Winter |
| --- | --- | --- |
| Coverage probe and all renders | under $1 | $0 (reuses summer's) |
| Look choice (Gemini) | $10 to $15 | $5 to $11 (80 calls if drawn as 2x quarters) |
| Teacher pairs | $40 to $60 (250 to 350 frames) | $25 to $45 (150 to 250 frames) |
| Pilot LoRA | $2 to $5 | $4 to $10 (two runs: plain and tinted mask) |
| Draw city box (166 km²) | $47 to $50 | $47 to $50 |
| Draw Bachelor (64 km²) | $18 to $20 | $18 to $20 |
| Tile check and patch redraws | $5 to $10 | $5 to $10 |
| **Total** | **about $125 to $160** | **about $100 to $140** |

Both seasons: about $225 to $300. With 200 summer pairs and 150 winter pairs: about $220 to $260 (teacher calls at about $0.136 each, plus about a quarter redrawn). Live snow, melt order, cloud and weather are code and free data: $0. Each paid run is still asked for on its own, with its estimate. Modal's two limits need room for each drawing phase. `map_run.py` budgets every area as a whole one ($2.10), and the grid has 57 areas (37 city, 20 Bachelor), so its guard wants about $120 plus a $10 margin per season even though the real draw is about $65 to $70. Either prorate `AREA_COST` by how much of an area has shots, or set the limits to about $130 per season, before the summer draw.

Hosting stays at $0: two seasons of about 230 km² come to about 1.4 GiB, plus about 0.3 GB of melt-order tiles, of tiles, well inside R2's free 10 GB.

## Order

1. Phase 0b probe ($0), done. 2. Colin's decisions, done 2026-11-27. 3. Phase 0 repo and accounts. 3b. A second probe of West Village, Sunrise, the Northwest Express and the cinder-cone test place with the fixed grid. Done 2026-11-28: 16 shots, 0 clamped, 0 coarse, all true 3D (journal). 4. Summer: look, render, set, teacher, pilot, draw, sheets, water, tiles, check. 5. Winter: look, teacher, pilot, draw over the summer map, water, tiles, check. 6. Site with the toggle, life layers per season, write-up. Summer can ship alone first.

## Decisions from the Gemini review (Colin, 2026-11-28)

Gemini 4 Neon reviewed this plan and the setup. Its fixes to numbers and facts are folded in above. Colin accepted these design changes on 2026-11-28, all $0:

1. **Winter trains on the finished summer map.** Winter teacher inputs are cut from the summer map, not Gemini's summer drawings (How B runs, step 2).
2. **Winter join fill.** `sample.py` fills the unpinned area from the pinned winter neighbours' own colours, not the dark summer map, so the 20-level brightness seam doesn't come back.
3. **Winter has its own checks** (Checks for winter).
4. **Snow rules the LoRA can't see.** Decided at the winter pilot, trying the tinted guide image (cleared roads, open and frozen water, height bands, steep rock) first; the fallback keeps only rules a picture shows and fixes water and frozen ponds after drawing.
5. **Falling snow per box from Open-Meteo**; METAR for town fog and cloud (Live snow and weather).
6. **Snow-aware cloud** from GOES-West (Live snow and weather).
7. **Gap chart snowline in Live mode**, plus the W123 DEM tiles (Area, Gap). Site phase.
8. **Heights for water and life layers** from the render's depth pass, with USGS 3DEP (10 m bare earth) where depth is missing, not GLO-30. The shot grid stays on GLO-30. Site phase and water steps.
9. **Melt edge dithered** in whole pixels, not a soft fade (Live snow and weather).
10. **A ring origin per box** in `modal_app/plan.py`, so Bachelor grows from one seed. Done 2026-11-29: seeds at Mirror Pond and West Village; 37 city and 19 Bachelor areas.

## Risks

- **Google's season.** The probe found Bachelor photographed in a late-spring melt, with patchy snow. Summer Bachelor keeps those snowfields; the summer snow check (snow drawn as water, cloud or sand) matters most there, and the teacher may need one measured sentence per frame on where snow lies, as for water.
- **Google's terms**, as Perth: the separate GCP project keeps Perth and world.cpd.dev out of any suspension.
- **Snow consistency across areas.** Pinning keeps joins matched, but snow brightness may drift between waves; the join guard (8 levels) applies to winter too.
- **Bachelor mesh.** Lifts and towers may be mush in Google's mesh; check each lift landmark's render before training.
- **Licences.** FLUX.2 klein 4B (Apache 2.0) for both LoRAs; the 9B is non-commercial.
