# Tiny Bend journal

Notes for the write-up (`writeup/how.md`). Add one entry per finished plan step, in the PR that finishes it. Newest entry last.

Each entry covers the date, the plan step, what was tried, what failed and why, the numbers, the cost (from `runs/ledger.tsv`), and the images, saved under `writeup/images/<step>/`. Each entry also has an "In plain words" part for a reader who has never done this work.

## Terms so far

- **3D tiles.** Google's model of the world, cut into many pieces at different levels of detail. The renderer downloads only the pieces it needs for a view.
- **Render.** A picture that a computer draws from a 3D model.
- **Orthographic camera.** A camera whose rays are all parallel. Far things stay the same size as near ones, which is what makes a map isometric.
- **Shot.** One square picture of 2,048 × 2,048 pixels, cut from the one big picture the camera would take of the whole map. Shots sit side by side on a grid with no gaps or overlaps.
- **Depth pass.** A second image from the same shot. Each pixel stores a distance from the camera instead of a colour. It is how the map later knows what is in front of what, and how high things are.
- **Depth range.** The depth image stores 65,535 steps between a near distance and a far distance chosen for each shot. Anything nearer than near, or farther than far, is **clamped**: stored as the end value, so its real distance is lost.
- **DEM (digital elevation model).** A grid of ground heights. We use Copernicus GLO-30 from the European Space Agency: one height every 30 m, free with credit.
- **Ellipsoid and geoid.** Two ways to say "height". GPS and Google's tiles measure from an ellipsoid, a smooth mathematical Earth. Maps and the DEM measure from the geoid, roughly sea level. In Bend the geoid sits about 20 m below the ellipsoid, so a DEM height needs 20 m taken off to match the render.
- **Modal Volume.** A disk in the cloud that our GPU jobs on Modal read and write.

## 2026-11-27: plan and coverage probe

- **Step.** Before Phase 0, and Phase 0b.
- **What.** Wrote `PLAN.md` from Tiny Perth's pipeline: Bend and a Mt. Bachelor patch on one camera, drawn in summer and in winter. Colin picked the winter method (a second LoRA that repaints the finished summer map, so the two seasons line up pixel for pixel), a fresh-storm winter, a city box widened west for Phil's trails, and a relief chart over the 25 km of forest between town and mountain.
- **Probe.** 28 shots at seven spots, rendered on the Mac with Perth's renderer moved to a Bend origin (`probe/`). All 28 clean, no coarse tiles. Town, buttes and near forest are true 3D. The far forest is 2.5D mush with haze, which settled the relief chart. Bachelor was photographed in a late-spring melt, with patchy snow.
- **What failed.** Depth was clamped on the mountain: on up to the whole of a Bachelor shot. The renderer set each shot's depth range to 1 km around one ground height, and Bachelor's ground runs 1,000 m higher than town's. Both Bachelor spots also rendered the same window, because a frame given as x and y used its height only for the depth range.
- **Cost.** Under $0.10 of Google tiles (`runs/ledger.tsv`).
- **Images.** `probe/bend-probe-sheet.webp`, `probe/spots/*.jpg`.

## 2026-11-28: repo, city config and ground height per shot

- **Step.** Phase 0: repo, city config, per-shot ground height, shot upload, and the accounts (Colin said yes to all four on 2026-11-28).
- **Repo.** Copied Tiny Perth's pipeline at commit `b372ebf`: the renderer, the look and training scripts, the Modal jobs, the place tools and four tests. Perth's data stayed behind (its frames, place lists, style reference and the website's baked life layers). `docs/porting.md` lists each file that still holds something of Perth's and the phase that changes it.
- **City config.** `cities/bend.json` holds the camera (origin downtown, 44.0582, -121.3153, 1,085 m; tilt 45°, yaw 15°, 0.293 m per pixel), the two boxes, the DEM tiles, the geoid offset, the seasons and the account names. `render/camera.js` keeps a copy for the browser, and `tests/test_city.mjs` fails if they differ.
- **Geoid offset.** Measured, not looked up: for 16,384 points in four probe shots (downtown, Pilot Butte, Phil's forest, Lava Butte) the render's height minus the DEM's height has a median of -20.1 m. The four shots' medians run from -18.2 to -20.8 m; the spread is trees and roofs, which both models see slightly differently.
- **Ground per shot.** `render/grid.js` now asks, for 17 × 17 pixels across each shot, where that pixel's view ray meets the DEM. Those ground points (found by walking each ray down to the DEM, see Outside review) decide whether the shot is in the map, and set its depth range: from 150 m above the highest point to 60 m below the lowest, at least 1 km. This also fixes the probe's second bug, since a shot is placed by where its pixels really land.
- **Proof.** On the probe's Bachelor window, the old range clamped 33% of the pixels. The new range is 1,501 m, and every one of the 2.8 million depths the probe did record falls inside it; the DEM's ground falls inside it at every pixel. On the four town and forest shots, 100% of the recorded depths fall inside the new range, which stays 1 km wide.
- **Grid.** 368 city shots (ground 1,013 to 1,286 m) and 158 Bachelor shots (1,584 to 2,634 m): 526 shots, 2.2 billion pixels. 70 shots need a range wider than 1 km, 50 of them on Bachelor. The plan guessed about 460: the new area test keeps part-filled edge shots that Perth's coarser test dropped.
- **Shot upload.** Perth uploaded colour only, and later lost the depth pass for all but 731 of its 4,640 shots when the Mac's copy was cleaned up. `scripts/put-shots.py` now uploads colour, depth and sidecar together, and refuses to start if any shot is missing one.
- **Outside review.** Gemini 4 Neon (through agy on the Mac) reviewed the setup and the plan. It found a weakness in the first ground search: it guessed a height and refined it, which can settle on ground hidden behind a cliff steeper than 45°, and converges slowly on slopes facing away from the camera. `groundUnder` now walks each ray down from above Bachelor's summit in 15 m steps and bisects at the first crossing, which always finds the surface the camera sees. On Bend's DEM the two gave the same 526 shots, with no shot's ground or range moving more than 0.8 m, so the old search hadn't failed here yet; the walk is about 4 times slower (28 s for the whole grid). It also caught Perth's seed areas left in `modal_app/map_run.py`, a partial DEM download that would have silently dropped Bachelor shots, and several Perth-only water and place scripts, now in `docs/porting.md`. Its design questions are in `PLAN.md`.
- **Accounts.** Modal Volume `tinybend` made. Google Cloud project `tinybend-maps` made with the Map Tiles API, a localhost-only key, Perth's cap of 150 root-tileset requests a day and a $25 monthly budget. Linking billing first failed: Google allows 5 projects on a billing account, and Colin freed one by turning billing off on an idle project. Checking keys showed that Tiny Perth's first renders (5 to 8 November) were billed to another project's key, about 220,000 tile requests, before Perth had its own project; so `render/shoot.js` now looks up which project its key belongs to and stops unless it is `tinybend-maps`. R2: Colin made the bucket `tinybend-tiles` and a token for that bucket only in the dashboard, since the agents' Cloudflare token is kept to DNS; the token lists the empty bucket and is refused on every other bucket. Vercel project `tinybend` made, not yet linked to the repo.
- **Cost.** $0. The DEM is free (two 1° tiles, 78 MB). The Gemini review used Colin's sign-in quota.
- **Images.** `writeup/images/setup/bachelor-depth-range.webp` (the probe's Bachelor depth with the old clamped pixels in red, beside the new range), `writeup/images/setup/grid.svg` (the 526 shots, shaded by ground height). Account screenshots come with the account steps.

**In plain words.** Every shot of the map also records how far away each pixel is, and that distance has to fit between a near and a far limit set for the shot. In Perth the ground is flat and near sea level, so one setting worked everywhere. Bend's ground climbs from about 1,000 m in town to 2,760 m on Bachelor's summit, so on the mountain a third of the picture fell outside the limits and lost its distance. Now each shot looks up the real ground under its own pixels in a free height map of the Earth and sets its own limits. The same lookup decides which shots belong to the map.

## 2026-11-28: places and a second Bachelor probe

- **Step.** Phase 0: places in `places/bend.json`, and the second probe (plan step 3b).
- **Places.** 17 landmarks and 5 test places, each at an OpenStreetMap feature with its id, fetched on the Mac (the cloud container can't reach Overpass). All 22 fall inside a box: Sunrise Lodge is at -121.661, inside Bachelor's east edge. The roundabout landmark is Phoenix Rising on NW Galveston Avenue, picked from 25 artworks on roundabouts as the tallest and brightest from above and away from the other town landmarks. Test places sit 1.8 to 4.4 km from the nearest landmark, except Egan Cone, the cinder cone beside West Village, 0.86 km from the lodge: its circle is 300 m instead of 500 m so West Village's own frames stay clear of it.
- **Probe.** 16 shots, 2 x 2 at West Village, Sunrise Lodge, the Northwest Express and Egan Cone, chosen from the real grid by `render/probe-frames.js` and rendered on the Mac with Tiny Bend's own key. 0 failed, 0 bad in check-shots, 0 clamped depth pixels and 0 coarse tiles on every shot: the per-shot depth range holds on the mountain. 13,311 tiles shown. All 48 files (colour, depth, sidecar) are on the Volume in `/renders/probe2`.
- **What it showed.** Bachelor's mesh is true 3D, not mush: West Village's lodge and outbuildings have walls and roofs and the cars in the car park read as cars; Sunrise's lodge is small but clean; the Northwest Express runs are clear cuts through 3D tree crowns, though the lift line and towers can't be made out at this scale. Egan Cone is bare red-brown cinder with one snow patch on its north rim, as the test place needs. The season is late spring: bare ground at the base, patchy snow higher up.
- **Cost.** Under $0.05 of Google tiles (`runs/ledger.tsv`).
- **Images.** `writeup/images/probe2/probe2-sheet.webp` and one picture per place in `writeup/images/probe2/`.

**In plain words.** The first test render missed the bottom of the mountain, so this one aimed straight at the ski lodges, a lift and the small volcanic cone next to the main lodge. They all came out as proper 3D, and the new depth limits held everywhere. The list of places is now pinned to real map features, including the five places the model must never see in training, so they can be used later to check it honestly.

## 2026-11-28: the summer look

- **Step.** Phase 1: the summer look.
- **Terms.**
  - **Teacher.** A large image model (Google's Gemini 3 Pro Image) that redraws a render as pixel art from a written prompt. Its drawings become the training pairs for our own, much cheaper model later.
  - **Variant.** One version of the teacher prompt. Each variant is the same base prompt with one paragraph changed or added, so a contact sheet shows what that paragraph does.
  - **Quarter.** A shot cut into four 1,024-pixel squares, each enlarged 2x before the teacher draws it. Perth found that at this zoom the teacher redraws instead of copying the photo.
  - **Water sentence.** One generated sentence per quarter saying how much of it is open water, where, and in what colours, measured from OpenStreetMap and the render. It's the only thing in a prompt that differs between frames.
  - **Flat share.** The share of pixels whose 3 × 3 neighbourhood is one flat tone. Photos score low, pixel art high.
- **Frames.** Four windows centred on downtown and Mirror Pond, pine forest by Phil's trails, the basalt canyon of the Deschutes north of downtown, and Bachelor's summit (`render/frames/phase1.json`). None touches a test place. Rendered on the Mac: 0 clamped depth, 0 coarse tiles, 3,777 tiles.
- **Water in Bend.** Perth's water sentence projected every pixel onto one water height (-31 m) and treated everything west of the coast as sea. Bend has no coast, and the Deschutes drops about 110 m across town, so each pixel's ground point now comes from the shot's own depth pass (`look/surface.js`), and water comes from 362 OpenStreetMap features: 200 water areas, 41 canals and 121 ditches, a canal counting as water within half its width of its line.
- **What failed.** The first water sentences said downtown had no water at all, with Mirror Pond in plain view. The depth pass is a 16-bit greyscale PNG, and the image library read it as 8-bit colour unless told otherwise, so every pixel decoded to the near end of its depth range and landed about 500 m in the air and 570 m south of where it was. One line fixed it (`toColourspace("grey16")`), and `tests/test_surface.mjs` now fails without it. With the fix, downtown's two upper quarters read 18% and 28% water and the other 14 quarters none, which matches the renders.
- **Variants.** A is Tiny Perth's chosen prompt, unchanged: every colour taken from the render, no ground colour named. B adds hard high-desert light with every cast shadow one flat blue-violet; C adds separate tree crowns over open ground; D adds rock ledges as stepped faces and snow kept exactly where the render has it; E a thin coloured line; F is B, C and D together. No image other than the render goes into any call.
- **Numbers.** 96 drawings (4 frames × 4 quarters × 6 variants), 0 failed. Every variant roughly doubles to triples the render's flat share (downtown 0.16 to 0.33–0.37, forest 0.01 to 0.24–0.26, rimrock 0.09 to 0.38–0.40, Bachelor 0.36 to 0.73–0.77), and the six differ by at most 0.043 in any frame, so the score can't choose: the pick was by eye.
- **Pick.** Colin chose B on all four frames: its blue-violet shadows read as mountain light on the snow, and it keeps the river, fairways and roofs closest to the render. D left one forest quarter almost photographic; F put white blobs in the forest and stray contour lines on the rimrock; E washed downtown's trees to lime.
- **G.** B is dark and dense in the forest, so a seventh variant, G (B plus C's canopy), was tried on the forest and rimrock: more open ground and more separate crowns, closer to real pine stands, but more drift between quarters (below). B stays.
- **Drift between quarters.** Each quarter is a separate call, and the teacher's tone wanders from one to the next. Measured as the mean colour jump across the four joins between quarters (RGB distance over a 30-pixel strip each side), with the render's own jump as the floor:

  | Frame | Render | B | C | G |
  | --- | --- | --- | --- | --- |
  | Downtown | 17.2 | 19.2 | | |
  | Forest | 7.5 | 15.2 | 16.6 | 20.8 |
  | Rimrock | 5.4 | 14.9 | 23.7 | 24.8 |
  | Bachelor | 31.4 | 40.8 | | |

  The seams themselves never reach the map: teacher pairs are trained one quarter at a time, and the map is drawn in overlapping windows. But the drift is what the trained model learns, so it is checked again in Phase 2 on the teacher set, where a drawing whose tone strays far from its render's can be rejected and redrawn.
- **Cost.** $13.07 for the 96 drawings and $1.09 for G's 8 (from token counts; `runs/ledger.tsv`), plus under $0.05 of tiles. The first attempt at the draw was refused with "prepayment credits are depleted" at $0: Bend's new Gemini key sits in its own Google project, which needed its own credits in AI Studio.
- **Images.** `writeup/images/phase1-look/<frame>.webp` (render and A to F, four to a row), `writeup/images/phase1-look/b-c-g.webp` (render, B, C and G on the forest and rimrock).

**In plain words.** Before training anything, we asked Google's best image model to redraw four test pictures of Bend in six slightly different ways, and Colin picked the one he liked. The model got the same instructions each time except for one paragraph, so the differences show what each paragraph does. The winner, B, uses strong sunlight with cool blue-violet shadows. The surprise was not in the styles but in the joins: each picture is drawn in four pieces, and the pieces don't quite agree on colour, most of all in the forest. That doesn't break the map, but it is something to watch when we make the hundreds of example drawings the real model learns from.

## 2026-11-29: the summer render and the teacher set

- **Step.** Phase 2: render all of Bend and Bachelor, pick the frames to teach from, and have the teacher draw them.
- **Terms.**
  - **Training pair.** A render and the teacher's drawing of it. The model we train later sees thousands of these steps and learns to turn any render into a drawing.
  - **LoRA.** A small add-on to an existing image model that changes its style without retraining the whole model. Ours learns "render in, Bend pixel art out" from the training pairs.
  - **Frame.** One square of the map, 512 pixels here (about 150 m across), enlarged 2x before the teacher draws it.
  - **General, hard and landmark frames.** General frames are chosen by a vision model so that every kind of ground appears in proportion. Hard frames are places OpenStreetMap says are tricky (singletrack, sagebrush, rimrock, cinder, canals, golf, roundabouts, ski runs, lifts, quarries, rapids). Landmarks are places a local would check.
  - **Held-out samples.** The five test places plus two landmarks, never trained on, drawn at every checkpoint to see whether the model has learnt the look or memorised the pictures.
- **Render.** 526 shots, 368 in town and 158 on Bachelor, about 17 seconds each on the Mac, 417,115 tiles, 0 bad. The first start stalled when the Mac's display went to sleep (the browser stops drawing frames when nothing is on screen), so the run now holds the display awake and each shot has a wall-clock watchdog. Google's photos are a patchwork: bluish in the west, tan in the east, with rectangular blocks where flights met. The drawings inherit it.
- **Frames.** 8,182 candidate quarters were embedded with DINOv2 on a T4 GPU and grouped into 30 look-alike groups, 5 picked from each (150 general). OpenStreetMap gave 89 hard frames. 15 landmarks gave 75 frames: one whole 1,024 px frame, where the teacher keeps the landmark's shape, plus its four quarters, where it redraws the detail. Colin dropped two weak landmarks (two chairlifts) before drawing.
- **What failed, twice.** Perth's set builder threw out any frame darker than a brightness of 40 as deep ocean, because the teacher invents stripes on black water. Bend has no ocean; the rule dropped 9 frames of dense fir forest on Bachelor. The first fix counted near-black pixels as "unrendered" and would have dropped 40 fully rendered frames of forest shadow and dark lava. The fix that stuck asks the depth pass instead: a pixel with depth 0 is one where the camera hit nothing, and only frames with more than 5% of those are left out. In this render, none.
- **The teacher's green problem.** B drew 268 of 313 frames cleanly the first time, and 286 after one redraw. Nearly all of the rest failed the same way twice: grey-olive sagebrush, juniper and tan dry grass came back as bright green lawn and trees. Bend is a high desert; Gemini's idea of "park" and "field" is wet. Variant **H** is B plus one measured sentence per frame: how much of the render is green and in what colours, and that grey, olive, tan and brown surfaces keep their colour. It says how to colour, never what is there. H fixed 13 of 20, and in the worst cases the green share fell from about 0.4 to 0. The check passed one H drawing that was greener than both B and the render; by eye it was worse, so that frame keeps B.
- **Dark forest.** Seven frames of dense Bachelor conifer went the other way: the drawing stayed dark and almost photographic. The green sentence can't help, because crowns that dark don't measure as green. They are left out for now, and the pilot will show whether the model draws that forest well without them.
- **Landmarks.** Colin approved ten on their B drawings and four more on their H redraws (OSU-Cascades' dry oval, Pilot Butte, Sunrise Lodge's car park, Phil's trailhead). Pine Nursery's whole frame still turns a dry field into green sports pitches, so only its quarters train. Downtown and Old Mill show the most tone drift between the whole frame and its quarters (stitched quarters jump about 28 across their joins, against 16 for the whole drawing).
- **Numbers.** 313 frames, 399 drawings, 0 API failures. 299 training pairs after 14 frames are left out (`places/set-v1-rejected.json`), plus 7 held-out samples.
- **Cost.** Render under $1, frame picking under $0.20, teacher $54.30 (304 + 9 + 45 redraws on B, 41 on H; token-count estimates in `runs/ledger.tsv`). Bend's AI Studio credit ran low once: the account started at -$3, so a $30 top-up left about $11 after Phase 1, and Colin added more before the draw.
- **Images.** `writeup/images/render/overview.webp` (the whole render), `writeup/images/training-set/` (landmark and test-place sheets), `writeup/images/teacher/landmarks-v1.webp` (render, whole drawing and four quarters for each landmark), `check-failures-v1.webp` (the 27 failures, render beside drawing), `fix-h-v1.webp` (render, B and H for the 41 redraws).

**In plain words.** We photographed the whole map from Google's 3D model, then chose about 300 small squares of it to teach from: a spread of ordinary ground, places we knew would be hard, and the landmarks. Gemini redrew each square as pixel art, about 13 cents a drawing. A simple code check compares each drawing to its photo and flags the ones that went wrong. The main thing that went wrong was colour. Gemini kept turning Bend's dry, grey-green scrub into lush green lawn, so we added one sentence to each prompt, measured from the photo, saying how much green there really is and that dry ground stays dry. That fixed most of them. The few that never came right are simply left out, because a model learns whatever its examples show, mistakes included.

## 2026-11-29: the summer pilot LoRA

- **Step.** Phase 3: train a first summer model on the 299 teacher pairs, and pick the checkpoint that draws the map.
- **Terms.**
  - **Base model.** FLUX.2 klein 4B, an open image model from Black Forest Labs with 4 billion parameters. It can redraw an image it is given ("control image") from a short caption.
  - **Rank.** How big the LoRA is. Rank 32 adds about 92 MB to the base model, against its several gigabytes.
  - **Step.** One small update of the LoRA from one training pair. 2,000 steps shows each of the 299 pairs about 7 times.
  - **Checkpoint.** A saved copy of the LoRA partway through training, here every 250 steps. Later is not always better: a model can start copying the quirks of its examples instead of the style.
  - **Overfitting.** When a model fits its examples so closely that it gets worse on new ground. Here it shows as the drawings drifting back toward photo texture.
  - **Caption token.** A made-up phrase, `<isometric bend pixel art>`, that the LoRA learns to attach the style to.
- **Run.** `modal_app/train.py` with ai-toolkit (pinned commit), on one H100 GPU on Modal: rank 32, learning rate 0.0001, 2,000 steps, batch 1, 512 and 1,024 px. About 3.1 steps a second while training; 26.5 minutes in all, including loading the model and drawing the 7 held-out frames at every checkpoint. Cost $1.80. Before starting, Modal's two limits were checked against this month's Perth spending: about $76 of room under the $700 spend limit.
- **What the checkpoints show.** Step 0 is the base model: the photo with boosted colour. By 250 the drawn style appears, soft. At 500 and 750 it firms up, but some sagebrush still goes green and shadows are grey. From 1,000 to 1,500 it draws clean outlined crowns, tan dry ground and hard blue-violet shadows, and follows each render's layout closely. At 1,750 and 2,000 the forest slides back toward photo texture and crowns lose their outlines: the model has started fitting fine detail in its examples rather than the style.
- **The worries from Phase 2.** Dense forest was left out of the training set where the teacher kept it photographic. The test place at Shevlin Park, dense forest the model never saw, comes out as stylised crowns at 1,000 to 1,500, so nothing more is needed yet. Dry ground stays tan, and golf greens stay green. No test place looks memorised.
- **A second opinion.** Gemini 4 Neon, at its highest thinking level, was shown one sheet per held-out frame (render plus all nine checkpoints) and the same seven criteria, with no reference images and no word of Claude's pick. It ranked step 1,250 best on 5 of 7 frames, mean 6.71 of 10. It preferred 1,000 on the cinder cone (stray shrub dots on bare slope at 1,250) and 2,000 on the eastside subdivision, where there is little forest for the late drift to spoil. Cost about $0.22.

  | Step | 0 | 250 | 500 | 750 | 1,000 | **1,250** | 1,500 | 1,750 | 2,000 |
  | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
  | Gemini's mean score | 3.14 | 4.71 | 5.57 | 5.71 | 6.00 | **6.71** | 5.86 | 4.00 | 4.71 |

- **Pick.** Colin chose step 1,250. It is copied whole to `/loras/klein-v1-s0-1250/` on the Volume, because the drawing code loads `/loras/<name>/<name>.safetensors`, which for `klein-v1-s0` is the step-2,000 file.
- **Cost.** $1.80 on Modal and about $0.22 on Gemini (`runs/ledger.tsv`).
- **Images.** `writeup/images/pilot/klein-v1-s0.webp` (7 held-out frames × render and all checkpoints), `klein-v1-s0-frames/` (one larger sheet per frame), `klein-v1-s0-options.webp` (render, 1,000, 1,250, 1,500 and 2,000 side by side), `gemini-verdict.md`.

**In plain words.** We taught a small add-on for an open image model to draw like our 299 example drawings. Training took under half an hour on a rented GPU and cost less than two dollars. Every so often we saved a copy and asked it to draw seven places it had never seen. Early copies hadn't learnt the style yet; the last copies had learnt it too hard and started drifting back toward the photos. The copy from the middle, step 1,250, drew best, and Google's Gemini, asked separately, picked the same one.

## 2026-11-29: drawing the summer map

- **Step.** Phase 4: draw every shot of Bend and Bachelor with the summer LoRA, so the whole map is one continuous drawing.
- **Terms.**
  - **Area.** A 9,472 px square of the map (about 2.8 km), drawn in one job on one GPU. Areas overlap their neighbours by 1,024 px.
  - **Joint sampler.** The drawing code inside an area: it draws overlapping 1,024 px windows and blends them as it goes, so there are no seams inside an area.
  - **Pinning.** When an area overlaps one already drawn, the overlap is fixed to the finished pixels and the new area draws outward from it, so the two meet without a seam.
  - **Seed and rings.** Each part of the map starts from one area drawn with no neighbours (the seed) and grows outward in rings, so every later area has something to pin to.
  - **Wave.** A set of areas that don't overlap each other, drawn at the same time on up to 10 GPUs.
  - **Join step.** The difference in brightness, in levels out of 255, between an area and the finished neighbours it is pinned to. Under 3 is invisible; the run stops itself above 8.
- **A Perth leftover.** Perth's plan laid every area out from one corner of the city. Bachelor is about 50 km of map pixels away, so it would have grown from an edge, with no seed of its own. The plan now gives each box its own seed, Mirror Pond in town and West Village on Bachelor, and both are drawn in the first wave: 37 town areas and 19 on Bachelor.
- **Test.** The two seeds first ($4.12, about 27 minutes each). Mirror Pond, the footbridge, the Old Mill stacks and the amphitheatre all read; West Village is the look we set out for. Bachelor came out warmer and greener than the render (orange pumice, bright forest), consistent across the area, and Colin kept it. The first two starts failed in seconds at $0, because Bend's Volume had no folder for finished areas yet.
- **The full draw.** 54 more areas in 9 waves, about 4 hours. Modal's safety guard reads this month's bill and stops before a wave that could pass the account's limits: the first run stopped after 20 areas, as planned, under the $700 spend limit that Perth's work had nearly used; Colin raised it and the second run finished the other 34. 0 areas failed.
- **Joins.** All 54 pinned areas joined at 0.0 to 6.4 levels. Town mostly under 2; Bachelor 2.3 to 4.1, because its forest is busier. The three highest are small areas on the east edge, where more than half the join strip lies past the last shot; that part is cut away when the map is made into tiles.
- **What shows.** One continuous drawing at overview scale: no area edges, river, buttes, golf courses and the street grid all clear. Dense Bachelor forest, the worry from the teacher set, is drawn as flat outlined crowns. Google's photo patchwork still shows faintly as tan and green blocks in the east, and a few vacant lots come out orange.
- **Cost.** $77.20 on Modal for 56 areas ($4.12 + $33.68 + $39.40), plus $0.08 for the overview job (`runs/ledger.tsv`). The plan's estimate was $65 to $70.
- **Images.** `writeup/images/draw/seeds-v1.webp` and close-ups of Mirror Pond, downtown, Old Mill and West Village; `summer-v1-overview.webp` (the whole map, town and Bachelor side by side); three join crops, the worst east-edge joins and a Bachelor forest join.

**In plain words.** The map is too big to draw in one go, so it is drawn as 56 overlapping squares. Each new square is told exactly what its finished neighbours look like where they overlap, and draws outward from there, so the joins disappear. Ten graphics cards worked at once, in rounds, for about four hours, for $77. The result is one drawing of all of Bend and Bachelor's lower slopes, ready to be cut into the small tiles a web map loads.

## 2026-12-01: water, tiles and the tile check

- **Step.** Turn the finished summer drawing into what a web map loads: even out the water, cut the map into small tiles at every zoom, and check the tiles before they go public.
- **Terms.**
  - **Sheet.** The drawing is about 147,000 by 82,000 pixels, too big for one picture file, so it is cut into 8,192 px squares, each with 256 px of its neighbours around it. Every later step works one sheet at a time.
  - **Tile.** A 512 px square image. A web map never loads the whole map, only the tiles on screen.
  - **Zoom level and pyramid.** Zoom 9 is the map at full size, in 8,726 tiles. Each lower zoom joins four tiles into one and halves it, down to zoom 0, the whole map in a single tile. Stacked, the levels make a pyramid.
  - **WebP.** An image format about a third smaller than PNG at the same look.
  - **R2.** Cloudflare's file storage, where the tiles are served from. It doesn't charge for downloads.
- **Water.** Plain water gives the model nothing to follow, so it sometimes invents streaks and patches. `look/flatten-water.js` finds open water from OpenStreetMap, leaves a strip about 7 m wide along every shore, boats and jetties alone, and repaints the rest in flat bands of the model's own water colours, banded by the render's brightness. All sheets share one table of 15 colours, so the water doesn't step at sheet edges. Perth's version also flat-painted anything near-black as "deep sea". In Bend that would have painted over the Deschutes in canyon shadow, rocks and rafts included, so it was taken out. 24 of 56 sheets had open water to repaint, at most 0.7% of a sheet, all on the Deschutes and Mirror Pond. The drawing's water was already calm, so the change is small: the pond and river even out, and the shallow bed stays tan.
- **Tiles.** `look/pyramid.js` cut 11,861 tiles in 10 zooms, 950 MB, in 9 minutes. Town and Bachelor are about 50,000 px apart, but only tiles with map on them are written, so the gap costs nothing.
- **The tile check (new, `look/tile-check.js`).** It does two things:
  - It confirms the pyramid is complete: every tile the map needs is there at 512 px, nothing extra, and every zoom has exactly the tiles that cover the one above. Result: 0 faults.
  - It runs the teacher check (`look/check.js`) on every full-size tile against the render underneath: green lost or gained, a different scene, outlines that differ. Of 8,110 tiles wholly inside the map, 6,698 (83%) passed: 679 were flagged for outlines, 455 for gained green, 340 for lost green. The 60 worst, side by side with their renders, show no broken, blank, photographic or misplaced tile. Lost green is grey-green sagebrush drawn tan, which the teacher was told to do. Gained green is irrigated fields and lawns drawn brighter and flatter. Outline flags are sparse scrub and open slopes that the drawing simplifies. The check's limits were set for Perth's lawns and need retuning on Bend before the winter check reuses them. No patch redraws.
- **Where it ran.** Colin's Mac, $0. The drawn areas came down from the Modal Volume read-only (16 GB, 3 minutes), then sheets 9 minutes, water 93 minutes, tiles 9 minutes, check 5 minutes. The first try at the water lost its work when the Mac slept; it was restarted as a job that outlives the session.
- **Published.** `scripts/r2 publish` copied the pyramid to `tinybend-tiles/v1/` in 134 seconds: 11,862 files (tiles plus `tiles.json`), 971,877,339 bytes, the same byte for byte as on the Mac. Publishing never overwrites or deletes, so v1 can't change; fixes would ship as a new version. Upload and storage are inside R2's free tier.
- **Images.** `writeup/images/tiles/water-before-after-1..3.webp` (Mirror Pond, the river south of downtown, the river toward the Old Mill), `tiles-overview.webp` (zoom 5, town and Bachelor side by side), `flagged.webp` and `flagged.tsv` (the 60 worst flagged tiles, render left, tile right), `summary.json`.

**In plain words.** A web map shows a picture far too big to download, by cutting it into thousands of small squares at several sizes and loading only the ones on screen. We evened out the river and ponds, cut Bend into 11,861 squares, had a script check that none were missing and that each still matched the place it shows, and uploaded them. It all ran on a laptop for nothing. The summer map is ready for a website.

## 2026-12-01: the viewer's four themes

- **Step.** Site phase, first part: the web page that shows the map, with a look of its own for summer and winter, each in light and dark, and slow fades between them.
- **Terms.**
  - **Viewer.** The page that loads tiles as you pan and zoom. Ours is OpenSeadragon, a free library for very large images, with a small file from Tiny Perth that decides which tiles to fetch first.
  - **Theme.** A set of colours and shapes for the page around the map: cards, buttons, shadows, corners. The map itself doesn't change with the theme, except that it dims a little at night.
  - **CSS custom property (token).** A named value, such as `--paper` for the card background, that the whole page uses. A theme is a list of these values.
  - **`@property`.** A way to tell the browser what kind of value a token holds (a colour, a number, a length). Without it, a browser can't fade from one theme's value to another's and jumps instead. With it, all 30 tokens fade together.
  - **Dark mode.** Phones and computers have a light or dark setting. The page follows it, and changes over live when the device does at sunset.
- **The four looks.** Summer light is high-desert noon: pumice and dust paper, basalt-black outlines, ponderosa-bark orange, Deschutes teal. Summer dark is a clear desert night. Winter light is a bluebird day after a storm, with rounder corners and a snow cap on every card. Winter dark is night skiing: navy, alpenglow pink, lodge-light amber. The title card has a pixel skyline of the Cascades (Bachelor, Tumalo, Broken Top, the Sisters, Black Butte), drawn in code, not copied from any picture. It is redrawn as the colours move, so the snow line creeps down the peaks when winter comes in and stars fade in at night.
- **The fades.** A season change takes 4 seconds and light to dark 2.6, slow enough to watch. Colin first saw shorter fades and asked for longer ones. The page doesn't fade on its first paint, only when something changes.
- **Fonts.** Two pixel fonts by SimpleBits, which Colin bought: Parkly Soft for titles and Cartridge for everything else. Their licence doesn't allow passing the files on, and this repo is public, so they're kept out of git and served from our own tile bucket, which the page already loads from. A test fails if a font file is ever committed. Parkly came as desktop font files (OTF), so it was converted to WOFF2, the compressed format browsers load, with fontTools.
- **Winter before the winter map.** The winter tiles aren't drawn yet, so for now the toggle changes only the page around the map and says so in a short message.
- **Test.** `tests/test_site.mjs` checks that no font is in git, that every theme sets every token (a missing one would snap instead of fading), that the page's tile layout matches the published `v1/tiles.json`, and that every place in the Places strip is on the map. The page was also opened in a headless browser in light and dark, the season toggled with the real button, and the phone layout checked: no errors, all five fonts loaded.
- **Cost.** $0.
- **Images.** `writeup/images/site/summer-light.webp`, `summer-dark.webp`, `winter-light.webp`, `winter-dark.webp` (the same view of Mirror Pond in each theme), `mid.webp` (a frame halfway through a season fade), `parkly-titles.webp` (the title font tried at sizes) and `phone.webp`.

**In plain words.** The map sits inside a page of cards and buttons. We gave that page four outfits, summer and winter, each for day and night, all in colours taken from Bend: pumice, basalt, pine bark, river water, fresh snow. Each outfit is a list of 30 values, and the browser slides every value from one list to the other over a few seconds, so changing season looks like weather coming in rather than a switch being flipped.

## 2026-12-01: the chart around the map

- **Step.** Site phase: fill everything the drawing doesn't cover, around town, around Bachelor and in the 20 km between them, so the map never ends in a blank page.
- **Terms.**
  - **DEM (digital elevation model).** A grid of ground heights. We use the Copernicus GLO-30 DEM, which gives a height every 30 m for the whole world and is free to use with a credit.
  - **Relief chart.** A map that shows the shape of the land with colour by height (tan low, green higher, grey rock, white peaks), shading as if lit from one side, and contour lines joining points of equal height.
  - **Ray-casting.** For each pixel of the chart, follow the camera's line of sight down until it hits the ground, and take the height there. Our map is drawn from a camera tilted 45°, so a mountain leans back up the screen. Ray-casting through the same camera makes the chart lean the same way, and its contours land on the drawn cones.
  - **Ordered dither.** Mixing two colours with a fixed pattern of dots instead of a smooth blend, which keeps the hard-pixel look. It is how the drawing's stepped edge fades into the chart.
- **How.** `look/edges_geo.py` downloads the six DEM tiles the area needs and ray-casts a 4,608 × 2,560 grid, one chart pixel for every 64 × 64 map pixels, covering the map plus half its size again on every side. `look/chart.py` turns those heights into four pictures, one per theme: summer light (desert tan, sage, pine green, rock, snow on the high Cascades), summer dark, winter light (snow everywhere, shaded blue) and winter dark. Each has contours every 100 m, a line every 5 minutes of latitude and longitude, and the heights of 71 peaks in a tiny pixel font. A second, mostly see-through layer goes over the drawing: a band of dither dots that eats into the drawing's stair-stepped edge so it melts into the chart. The page (`site/edge/edge.js`, adapted from Tiny Perth) draws the chart under the tiles, stops you from scrolling or zooming out past its edge, and crossfades it with the rest of the page when the season or light changes.
- **Size.** About 700 KB per full-size chart and 150 KB for the half-size copy that phones and the first paint use. The full-size one loads once the map has settled.
- **Test.** Opened in a headless browser in all four themes and at phone size: the chart lines up with the drawing (the Bachelor and Tumalo contours sit on the drawn cones), zooming out all the way stops at the chart's edge, a season change fades the chart over 4 s, no page errors.
- **Cost.** $0. The DEM is free, and the chart is baked on a laptop-sized machine in about a minute and a half.
- **Images.** `writeup/images/site/chart-layers.webp` (the four baked charts on their own), `chart-summer-light.webp`, `chart-summer-dark.webp`, `chart-winter-light.webp`, `chart-winter-dark.webp` (the whole map zoomed out in each theme) and `chart-rim.webp` (the drawing's edge dissolving into the chart).

**In plain words.** We only drew two patches of Bend, so around them there was nothing. Now the page fills that space with a map of the real ground, made from free satellite height data and coloured to match each season, seen from the same tilted angle as the drawing so that the mountains line up. Where the drawing stops, its edge breaks into dots and fades into that map.

## 2026-12-01: the winter look

- **Step.** Winter, step 1: choose how winter is drawn, before any winter training.
- **Terms.**
  - **Repaint.** Winter is not drawn from Google's render. The teacher gets the finished summer drawing and paints snow onto it, keeping every outline, so summer and winter line up pixel for pixel when the viewer switches season.
  - **Clear-ground sentence.** A second generated sentence per quarter, beside the water sentence. It says how deep the snow is (from the ground's height: a few inches in town, more than a metre on Bachelor) and which ground stays clear: ploughed main roads and car parks from OpenStreetMap, and rock too steep to hold snow from the terrain model. It names no place.
  - **Open and frozen water.** Rivers and streams stay open; lakes and ponds freeze. OpenStreetMap's tags decide, with two lists in `cities/bend.json` to override them.
- **Frames.** The same four windows as the summer look: downtown and Mirror Pond, pine forest, the rimrock canyon, Bachelor's summit. `look/map-shots.js` cut each one out of the published summer map, so the teacher repainted exactly the pixels the winter model will later repaint.
- **What went wrong first.** The list of water that would freeze included Mirror Pond: OpenStreetMap tags it a reservoir, not part of the river. It is a dammed stretch of the Deschutes and stays open in winter, so its id went into `openStillWater`. After the fix, downtown's two upper quarters say the water "flows and stays open".
- **Variants.** Five ways to light the same snow:
  - **wa:** summer's hard sun, with cool white snow and blue-violet shadows. This is the control.
  - **wb:** a cloudless, very cold day, with saturated cyan-blue shadows.
  - **wc:** overcast, with no cast shadows.
  - **wd:** a low, warm sun, with cream light and violet shade.
  - **we:** wa with deeper, rounded snow.

  Each variant changes only its light paragraph. No image other than the summer drawing goes into any call.
- **Numbers.** 80 drawings (4 frames × 4 quarters × 5 variants, at 2K), 0 failed, $10.87. Flat share falls from the summer drawing to every winter variant (downtown 0.47 to about 0.25, forest 0.45 to 0.24–0.30, rimrock 0.54 to 0.34–0.37, Bachelor 0.81 to 0.56–0.69). The snow adds fine texture: twig masses, tyre tracks, snow caps. The variants differ by at most 0.06 except wd on Bachelor, so the pick was by eye, as in summer.
- **Faults seen.**
  - wc froze Mirror Pond white, against its prompt.
  - wd added a small village, with houses, roads and trees, to Bachelor's bare summit.
  - we painted part of the river white.
  - wa drew one forest quarter's pines as bare grey twigs.
  - Every variant shows tone steps where the Bachelor summit's quarters meet. This is the drift between quarters seen in summer.
- **Pick.** Colin chose **wb, bluebird cold** (`WINTER_TEACHER_VARIANT` in `look/prompts.js`). It looks the least like summer. The river and pond stay open, and the forest stays clean. Its cyan is strongest on the summit.
- **Where it ran.** Colin's Mac, with the Gemini key of the project's own Google Cloud project. Drawings are backed up on the Modal Volume at `/pairs/winter-look-quarters` and `/pairs/winter-look`.
- **Images.** `writeup/images/winter-look/<frame>.webp`. Each row shows the summer drawing, then wa to we.

**In plain words.** To make a winter map that lines up exactly with the summer one, we don't draw winter from scratch: we take the finished summer drawing and paint snow on it. First we needed to decide what that snow looks like. Google's image model repainted four test pieces of the map in five kinds of winter light, from overcast grey to a warm low sun. Colin picked the crisp, very cold blue day. Along the way we caught one error in the map data: Mirror Pond was tagged as a lake that would freeze. It is part of the river and stays open, so we fixed it before any training.

## 2026-12-01: the winter teacher pairs

- **Step.** Winter, step 2: the example drawings the winter model learns from.
- **Terms.**
  - **Teacher pair.** One input and one target. For winter the input is a crop of the finished summer map, and the target is Gemini's snowy repaint of it. The winter model learns to turn the first into the second.
  - **Fix variant.** A second prompt, tried only on drawings that came out wrong, as summer's H was.
- **Frames.** 219, all cut from the published summer map (`look/map-shots.js` on all 526 shots), so the model learns from exactly the pixels it will repaint:
  - 89 summer hard frames.
  - 56 winter hard frames: 8 each of main roads, car parks, ponds, river, big roofs, houses and lawns (`places/hard.js --winter`).
  - 59 general frames.
  - 15 landmarks, each one whole frame.
- **Sentences.**
  - **Snow depth:** a few inches on 168 frames, knee deep on 11, more than a metre on 40.
  - **Cleared ground:** ploughed roads on 79 frames, car parks on 42.
  - **Water:** open river on 21 frames, frozen ponds on 11, drained canals on 13.
- **First pass.** 219 drawings with wb, $29.74, 0 failed calls. Town came out well. 28 were wrong by eye:
  - 19 Bachelor forest frames under deep snow. The sentence said "every small shape is buried", and Gemini buried the forest too: blank snow, bare twigs or lone clumps, with buildings invented in two.
  - 5 frames got invented cyan pools, because wb's shadow colour read as water.
  - 4 had wrong water or moved shapes.
  
  The outline check flagged 39, but most town flags were only the snow turning light and dark areas around.
- **Fix.** Variant **wf**: wb with a deeper blue shadow that doesn't read as water, plus a paragraph that keeps every conifer standing at its size. The deep-snow sentence now says trees, buildings and rock "still stand at full size". 28 redrawn, $3.81: 20 fixed, 2 borderline, 6 still wrong. Colin left the 6 out (`places/set-winter-v1-rejected.json`), leaving **212 pairs**, and approved 13 of 15 landmarks for winter. Pine Marten's lodge was redrawn, and OSU Cascades still showed pale pools.
- **Cost.** $33.55 for 247 drawings, under the $40 cap.
- **Images.** In `writeup/images/winter-teacher/`:
  - `inputs.webp`: 24 sample inputs.
  - `pairs-all.webp`: all 219 pairs.
  - `landmarks.webp` and `landmarks-fix-wf.webp`: the landmarks, before and after the fix.
  - `failures.webp`: the 28 faulty pairs.
  - `fix-wf.webp`: each faulty frame as summer, wb and wf.
  - `failures.tsv`: the faults and what wf did.

**In plain words.** To teach a model to paint snow, we need examples: a summer picture next to the same picture after a snowstorm. Google's image model made 219 of them from our finished summer map. Town looked right the first time. On the mountain, told that deep snow buries small things, it buried whole forests, so we rewrote that one sentence and redrew the bad ones. That fixed most of them, and we left the last six out. The winter model now has 212 good examples.

## 2026-12-01: the winter pilot LoRA

- **Step.** Winter step 3: train the winter model, which takes a summer drawing and paints snow on it.
- **Terms.**
  - **Control and target.** Each training pair is a summer crop of the finished map (the control) and Gemini's winter repaint of it (the target). The model learns the change from one to the other.
  - **Caption.** A fixed sentence, "repaint the image as <winter bend pixel art>", with a made-up token the LoRA ties the winter style to.
- **Run.** `modal_app/train.py` on one H100: FLUX.2 klein 4B, rank 32, 2,000 steps on the 212 winter pairs, a sample of 7 held-out frames every 250 steps. 25.8 minutes, $1.74.
- **What the checkpoints show.** Every step keeps the summer drawing's outlines, so the toggle can line up. From 250 to 1,750 the river near Mirror Pond is often painted white. At 2,000 the forest stands with snow on the crowns, car parks and main roads are ploughed grey, the creek and most of the river stay dark. At every step the pond's still stretch reads as frozen, and at 2,000 a road in Shevlin Park keeps a bare brown strip.
- **Pick.** Step 2,000, copied whole to `/loras/winter-v1-s0-2000/`. The pond is left to the winter water repaint (step 5), which paints open water by map data, not by what the model drew.
- **Cost.** $1.74 on Modal (`runs/ledger.tsv`).
- **Images.** `writeup/images/winter-pilot/winter-v1-s0.webp` (7 frames by checkpoint) and `frames/` (one larger sheet per frame).

**In plain words.** We trained a second small add-on, this time to turn a summer drawing into a winter one, from 212 before-and-after examples. It took 26 minutes on a rented GPU for under two dollars. The last saved copy drew snow best and kept every road and roof where summer had it. It still freezes one pond that stays open in real life, and a later step fixes that from map data.

## 2026-12-01: the winter map

- **Step.** Winter step 4: repaint the whole summer map as winter with the winter LoRA, area by area, the same way summer was drawn.
- **Terms.**
  - **Repaint.** The model's input is not Google's render but the finished summer drawing, cut back into the same 2,048 px shots (`/renders/bend-summer-map`). So every roof, road and tree stays where summer put it, and the toggle between seasons doesn't shimmer.
  - **Join guard.** After each wave, the run reads every new area's join step (see the summer map entry) and stops before the next wave if one is over 8.
- **The draw.** The same 56 areas, seeds and waves as summer, with `winter-v1-s0-2000`. It took three runs, because the join guard stopped the first two:
  - Run 1, 20 areas, stopped on `bachelor_c1_r-1` at 11.8.
  - Run 2, 27 areas, stopped on `bachelor_c-2_r1` at 9.2 and `city_c3_r2` at 8.6.
  - Run 3, the last 9 areas, no stop. 0 areas failed in all.
- **Joins.** Most areas joined at 0.0 to 2.5 levels. The 9 higher ones (4.0 to 12.6) are all small edge areas, drawn in 2 to 12 minutes because most of each lies past the map. Splitting each join by neighbour showed where the steps come from:
  - `bachelor_c1_r-1` joins the Bachelor seed at 1.0. Its 11.8 comes from the east-edge area `bachelor_c2_r-1`, which on its 0.6 km strip of real forest drew more snow than the area beside it. That strip is the one real seam. It will be patched as a new area, so nothing drawn is overwritten.
  - The other high joins are mostly on ground past the last shot, where the summer source is flat fill and the model drew grey or pale blur. That ground is cut away when the map is made into tiles.
- **What shows.** Town reads well under snow: Mirror Pond and the river stay dark and open, downtown streets and the parkway are clear, lawns and golf courses go white. Bachelor's summit and runs are white, the forest stays standing with snow between the trees. Some rectangular tone blocks on Bachelor come straight from the summer map's own photo patchwork.
- **Cost.** $78.25 on Modal by its billing report ($29.00 + $42.16 + $7.09), close to summer's $77.20. Checking the joins and making the overview cost $0.03.
- **Images.** In `writeup/images/draw/`: `winter-v1-overview.webp` (town and Bachelor side by side) and `join-winter-*.webp` (the high joins, winter left and summer source right).

**In plain words.** We took the finished summer map and had the winter model paint snow over it, one big square at a time, on rented graphics cards, for about $78. A safety check stopped the job twice when a square didn't blend into its neighbour. Each time the cause was a sliver at the map's edge, mostly ground no one will see, so we let it carry on. One thin strip of forest on the mountain's east edge does show a seam, and it will get a small redraw of its own.

## 2026-12-02: winter water, tiles and the winter tile check

- **Step.** Winter step 5: make the finished winter drawing into tiles, the same way as summer, and check them against the summer tiles.
- **The seam patch first.** `map_run.py patch` draws one finished area again under a new name, pinned to every neighbour except the ones named, and lays it last in the drawing order. `bachelor_c1_r-1` was redrawn without the east-edge area it had pinned to. It now joins at 1.4 instead of 11.8, and the pale band is gone. Near its south edge a little summer red-brown ground shows through the snow. $1.16. Nothing on the Volume was overwritten.
- **Sheets.** The 56 areas plus the patch, cut into the same 56 sheets as summer, with the summer map as the "render" under each.
- **Water.** In winter only open water is repainted: the river, and Mirror Pond, which OSM tags as a reservoir and `cities/bend.json` keeps open. Frozen ponds and drained canals stay as drawn, under snow. The first try learned its colours from every water cell, including the white ice the model had drawn on Mirror Pond, and painted the pond milky grey with a white end. The repaint now learns only from dark cells, and also repaints drawn ice inside open water. Mirror Pond is now dark and open, with summer's shallows kept as a lighter tone. 11 shared tones.
- **Tiles.** 11,861 tiles in 10 zooms, 1.1 GB, laid out exactly as summer's (`tiles.json` is byte for byte the same), so the viewer can swap seasons tile for tile.
- **The winter tile check.** `look/tile-check.js --against <summer sheets>` judges each full-size winter tile against the summer tile it repaints with `look/winter-check.js`: outlines, snow on land, river dark, ploughed roads clear, forest standing.
  - 0 structural faults.
  - 5,755 of 8,110 judged tiles pass (71%). 2,189 are flagged "too little snow", 119 "snow on ploughed roads", 33 "forest buried", 14 "outlines differ" and 13 "snow on the river" (25 before the water fix).
  - The 60 worst, side by side with summer, show no broken, blank or misplaced tile. "Too little snow" is mostly dense forest, where snow between crowns sits in blue shadow that the test doesn't count as snow. Its limit was tuned on teacher frames, which have less forest per frame than a Bachelor tile. "Snow on ploughed roads" is mostly car parks drawn with a snow edge. A few river tiles are drawn pale grey; they are left for now.
- **Where it ran.** Colin's Mac, $0. Sheets 9 minutes, water 89 minutes, tiles 10 minutes, check 12 minutes.
- **Published.** `scripts/r2 publish` copied the pyramid to `tinybend-tiles/winter-v1/` in 201 seconds: 11,862 files (tiles plus `tiles.json`), 1,143,060,823 bytes, 0 differences from the Mac by checksum. Like v1, it can't be overwritten.
- **Images.** In `writeup/images/winter-tiles/`: `tiles-overview.webp` (zoom 5), `mirror-pond-summer-winter-water.webp` (summer, winter as drawn, winter after the water repaint), `flagged.webp` and `flagged.tsv` (the 60 worst flags, summer left, winter right), `summary.json`. In `writeup/images/draw/`: `winter-v1-patch-bachelor-east.webp` (before and after the patch).

**In plain words.** We fixed the one bad seam by redrawing that square, then cut the winter map into the same small squares as summer. The winter model had frozen a pond that stays open in real life, so a script repainted open water from map data, after we stopped it learning the colour of the ice. A checker compared all 8,110 full squares with their summer twins. None were broken; most of its complaints were snowy forest it couldn't see as snow. The winter map is now published beside the summer one.

## 2026-12-02: life on the map, per season

- **Step.** Site phase, life layers: the seasonal people (PLAN.md, "Life layers"). Cars, buses, planes, weather and labels are still to come.
- **How it works.** Tiny Perth's scene engine, ported. A *scene* is a small data file: which sprites, how many, along which route, and how they move. One engine draws every scene on a transparent canvas laid over the map, in whole pixels, so the figures look like part of the drawing. Everyone is placed by the clock, not stepped frame by frame, so two people who open the map in the same minute see the same skier at the same turn.
- **Sprites.** A *sprite* is a tiny picture drawn as text, one letter per pixel (`life/sprites/`). Twelve new ones, drawn by hand for Bend: skier, snowboarder, Nordic skier, sledder, a lift chair with riders and an empty one, mountain biker, hiker, inner-tube floater, paddleboarder and surfer, plus Perth's runner, walker and kayak. No image model is involved. A figure is about 3 by 6 sprite pixels, and one sprite pixel covers 2.2 map pixels (about 0.64 m).
- **Routes.** From OpenStreetMap, the free map anyone can edit: every downhill run on Bachelor (tagged by difficulty, which sets the skiers' speed), every chairlift, the Nordic trails, the bike park, the summit trail, the Deschutes from Riverbend Park to Drake Park, Mirror Pond, the whitewater park, the Deschutes River Trail, Pilot Butte and the named singletrack in Phil's. `life/osm-scenes.js` turns them into 15 scenes with 2,575 figures. The Overpass servers that answer OSM queries were overloaded; the Bachelor query only went through split in two.
- **Heights.** The map is seen at 45°, so a figure's place on screen depends on how high the ground is. The render's elevation model (GLO-30) measures the top of whatever is there, treetops included, which would have floated a rider under Phil's pines 10 to 25 m above the trail. So each route point gets its height from USGS 3DEP instead, a bare-earth model at about 10 m (`life/ground.js`). Chairs hang 8 m above it.
- **New motions.** Perth's figures walked loops or went there and back. Bend adds `run` (top to bottom, then from the top again: skiers, floaters), `sled` (down fast, walked back up at a fifth of the speed), evenly spaced chairs that move up one side of the lift line and down the other, and a side-to-side `weave` for skiers' turns.
- **Seasons.** Every scene belongs to summer or winter. Each season has its own canvas, and the switch fades them over the same 4 s as the tiles, so the floaters leave as the snow comes in. The map is drawn on a sunny day, so its life is out whenever you look, night included; `?life=off` or the new walking-figure button on the rail turns it off.
- **Not yet.** No sledders: OSM has no sled hill in either box. Nothing hides behind trees or buildings: Bend has no depth tiles, so a figure is drawn over whatever stands in front of it, which on open runs and water rarely shows.
- **Cost.** $0. The Overpass fetch and the scene build ran on Colin's Mac; the bake and checks in the cloud.
- **Images.** In `writeup/images/life/`: `summer-pond.webp` (kayaks and paddleboards on Mirror Pond), `summer-wave.webp` (floaters and a surfer at the whitewater park), `winter-runs.webp` (chairs and skiers on Bachelor).

**In plain words.** The map now has little people on it. In summer they float the river on inner tubes, paddle Mirror Pond, surf the wave and ride Phil's trails; in winter they ski Bachelor's runs, ride the chairlifts and kick along the Nordic trails. The routes come from OpenStreetMap, the heights from a US government elevation map of the bare ground, and every figure is a few pixels drawn by hand.

## 2026-12-02: Live, the season that follows the weather

- **Step.** The first part of "Live snow and weather" (PLAN.md). The season switch gets a third setting, Live, and it is the default.
- **What it does.** Every 15 minutes the page asks a small server function, `/api/weather`, what the weather is at two points: downtown Bend and West Village on Bachelor. The function asks Open-Meteo, a free weather service that needs no key, for the snow depth and the current weather code, and the US aviation weather service for Bend's airport report (a *METAR*, the short coded weather report airports publish every hour). With 3 cm of snow or more, that box shows the winter map; with less, summer. Town and Bachelor decide separately, so on most winter days town is bare and Bachelor is white.
- **Why a server function.** Vercel, which hosts the site, keeps the function's answer at its edge for 15 minutes, so however many people visit, the weather services are asked about four times an hour, and nothing a visitor does can make it cost anything.
- **Clipping.** The winter map lies over the summer one as a second layer. Live clips that layer to the boxes that have snow, along a line through the empty gap between town and Bachelor. The figures follow the same split: skiers on Bachelor while town has runners.
- **Falling weather.** Snow, rain and fog are drawn on one more transparent layer, only over the box where they are happening: whole-pixel flakes with a little shade under each so they show on snow, short rain streaks blown by the real wind, and a haze for fog.
- **Not yet.** The in-between state (a dusting or a half melt, dithered pixel by pixel between the two maps), the relief chart's snowline, real satellite cloud and the night glow off snow.
- **Cost.** $0.
- **Images.** In `writeup/images/live/`: `live-bachelor.webp` (Bachelor snowing under the winter map while town is summer) and `live-whole.webp`, both from a test weather file.

**In plain words.** The map now looks out of the window. If there is snow on the ground in town, town turns white; if it is snowing on the mountain, it snows on the mountain. The weather comes from free public services, asked a few times an hour, never by your browser directly.

## 2026-12-02: a trail map over the drawing

- **Step.** Site phase, a new layer Colin asked for: Bachelor's ski runs drawn on the mountain like a resort trail map in winter, and mountain bike and running trails in summer (PLAN.md, "Trail map overlay").
- **Overlay, not repaint.** The runs are not painted into the tiles. They sit on a see-through layer over the drawing, so they can be switched off, and changed without redrawing anything. The rail's new zig-zag button turns it on; it is off until you ask, and remembered on your device.
- **Where the lines come from.** OpenStreetMap again, from the same downloads life used. Ski runs are ways tagged `piste:type=downhill` with a `piste:difficulty`, which become the North American signs: easy is a green circle, intermediate a blue square, advanced a black diamond, expert a double black. Areas tagged as runs (Bachelor's summit bowls) are drawn as dotted outlines, terrain parks in orange, chairlifts as black lines with their stations, Nordic trails dashed. In summer, a trail is a path, track or named footway that isn't a sidewalk or a forest road; it is a bike trail if OSM gives it a mountain-bike grade or it is open-to-bikes dirt in Phil's, a paved path if it is asphalt or concrete, and otherwise a running and hiking trail. An unnamed footpath counts only if it runs beside the Deschutes, where it is the river trail. 110 runs, 15 bowls, 8 parks, 15 lifts, 41 Nordic trails; 302 bike trails, 627 running and hiking trails, 101 paved paths.
- **Putting a line on the mountain.** The map is a picture taken from one fixed camera, 45° down, looking north. To find where a point on a run appears in it, the script takes the point's latitude and longitude, looks up how high the bare ground is there (USGS 3DEP, as for life's figures), and runs the three numbers through the same camera maths the renderer used (`render/camera.js`). A run then lands on the snow the drawing shows, even on steep ground where a flat map would be off by hundreds of pixels.
- **Behind the mountain?** A camera at 45° can't see ground behind a slope steeper than 45°. The script checks every point by walking back towards the camera over the ground model. On Bachelor, a cone of about 30°, the whole mountain is in view, north side included, and only 6 points in town (in the river canyon) were hidden and left out.
- **Pixel lines.** A browser draws lines with soft, smoothed edges, which looks wrong on pixel art. So each line is stamped square by square into a small grid where one square is two screen pixels, and the grid is scaled up without smoothing. Every line has a one-square edge, white on the snow and dark on summer ground, so a black run still shows on dark forest. Names go on small cards in the map's own type when a run is long enough on screen to carry one, longest first, never overlapping. Hover a line (or tap it on a phone) for its name and grade. Zoomed right out, the layer stays away: lines come in at about a fiftieth of full size.
- **Cost.** $0. The bake runs in under a second from the cached height model; the file is 248 KB and only loads when the layer is turned on.
- **Images.** In `writeup/images/trails/`: `bachelor-winter-off.webp` and `bachelor-winter-on.webp` (the same view without and with the trail map), `bachelor-winter-dark.webp` (dark mode, with a hovered run's name), `bachelor-summer-bike-park.webp`, `town-summer-river.webp`, `phone-winter.webp`.

**In plain words.** Turn on the trail map and Bachelor looks like the map at the ticket window: every run coloured by how hard it is, the lifts, the terrain parks and the bowls, each drawn on the exact patch of snow where it is. In summer the same button shows the bike trails and running paths. The lines come from OpenStreetMap, are lifted onto the real shape of the ground, and are drawn in the same chunky pixels as the map.

## 2026-12-02: Mt. Bachelor today, live

- **Step.** Site phase, live layers: Colin asked that the chairs only turn on lifts that are open today, and that open runs light up on the trail map.
- **Where it comes from.** Mt. Bachelor's own website reads its lift and run states from a public feed of plain data (JSON) on `api.mtbachelor.com`: every lift and run, with its name, open or closed, and its season. The map doesn't ask that feed from your browser. A tiny *server function* (a few lines of code that Vercel runs on request, `site/api/bachelor.js`) fetches it, keeps only names and states, and lets Vercel's cache answer everyone else for five minutes. So the resort sees one request every few minutes, not one per visitor, and nothing on the page can run up a bill.
- **Matching names.** The resort and OpenStreetMap spell things differently: "Pine Marten" and "Pine Marten Express", "Roostertail" and "Rooster Tail", and the resort splits long runs into "(upper)" and "(lower)". `site/live/bachelor.js` folds names (lower case, no brackets, no "express" or "chair", no spaces) and accepts a match two letters out; a run counts as open if any part of it is.
- **What changes.** In the life layer, a closed lift's chairs hang still and a closed run has no skiers. When nothing is open (at night, or before the season, as on the day this was built) the whole mountain is still. On the trail map, while any lift is turning, open runs and lifts get a gold edge and closed ones are dashed, as on the board at the lift. The key says "Today: 4 of 14 lifts open", or that the lifts are closed. If the report can't be had, nothing changes: the drawn day goes on.
- **Cost.** $0: Vercel's free functions, called a few times an hour.
- **Images.** In `writeup/images/trails/`: `live-open-mock.webp` and `live-closed-mock.webp`, made with a stand-in report (the resort was all closed on 2 December, before opening day).

**In plain words.** The map now checks Mt. Bachelor's lift report every few minutes. Lifts that are running turn, and the rest stand still; skiers only ride open runs; and with the trail map on, open runs glow gold.

## 2026-12-02: Live river, smoke and sky

- **Step.** More of "Live snow and weather" (PLAN.md): the river, the air and the light. Colin asked for all three from a list of ideas ("Do it all").
- **The river.** The same `/api/weather` function now also reads the Deschutes' flow from the stream gauge at Benham Falls, just upstream of town. A *gauge* is a station on the riverbank that measures how much water goes by, in cubic feet a second (*cfs*), every 15 minutes. The US Geological Survey ran this one until 1991, and its new data service still lists that last 1991 reading as the "latest", which our first preview showed as today's river. The Oregon Water Resources Department runs the gauge now and posts each reading on its station page, so the function reads it there and ignores any reading more than three days old. On 2 December it read 471 cfs. The Deschutes through Bend is a managed river: in summer the reservoirs upstream release water for the irrigation canals, so it runs at 1,500 to 2,000 cfs at Benham Falls, and from October to April it drops to a few hundred while they refill. The floaters on their inner tubes now come out only when the river is up and it's warm in town (fully at 1,500 cfs and 84°F), the surfers only when there's enough water to build the wave, and the paddlers on Mirror Pond only on a warm day. Rain sends nearly everyone home. The rules are in one file (`site/live/rules.js`), and the numbers in them are our judgement rather than measured, so they can be tuned in one place.
- **Smoke.** August in Bend can bring wildfire smoke. The function reads the *air quality index* (AQI, the US 0 to 500 scale; over 150 is "unhealthy"). The source is Open-Meteo's air-quality model, which is free and needs no key. EPA's AirNow, which reports what the monitors actually measure, needs a free key; the function uses it as soon as the site has one as `AIRNOW_API_KEY`. From AQI 51 a warm haze lies over the map, thicker towards the top of the screen (farther away) and more amber as it gets worse. Above 100 fewer people are out, and above 150 only a fifth.
- **The light.** The browser works out where the sun is over Bend from the date and time, with NOAA's standard formulae, to about a tenth of a degree. Two see-through layers lie over the map: one *multiplies* the colours under it, darkening and tinting, and one *screens* them, lightening. Each is a single colour for the sun's height: no change by day, warm in the golden hour, rose at sunset, blue through dusk to night. They're blend modes in the browser, so they cost almost nothing.
- **Alpenglow.** Just after sunset the summit of a high mountain still catches pink light that the valley has lost. To draw it only where it belongs, `look/alpenglow.js` samples the USGS bare-earth elevation every 10 m over the Bachelor box (667,200 points), puts each point through the map's camera, and keeps, for every 64-pixel cell of the drawing, how high the ground is and which way it faces. That light map is a 525 by 387 picture (`site/live/alpenglow.png`, 200 KB; `alpenglow-map.webp` shows it in false colour). At dusk the page lights the high cells facing the sun's last direction, west in the evening and east at dawn. Cloud over Bachelor or thick smoke dims it.
- **Only in Live.** Summer and Winter still show the drawn afternoon with everyone out. The weather line on the title card now gives the river's flow, and the smoke when the AQI is over 100.
- **Previews.** `?date=2026-08-14&at=20:20` moves the clock; `?aqi=180`, `?flow=450` and `?temp=60` replace the real readings, on that visitor's page only.
- **Cost.** $0. No new accounts or keys.
- **Images.** In `writeup/images/live-sky/`: `light-and-smoke.webp` (town at 2 PM, in the golden hour, under AQI 178 smoke and at night; alpenglow on Bachelor in August and December), `river-flow.webp` (the same August afternoon at 1,620 cfs and at 450 cfs) and `alpenglow-map.webp` (the light map: red is height, green and blue the slope's direction). All from test weather files.

**In plain words.** The map now follows the day: it warms in the evening, turns pink on Bachelor's summit after sunset and goes blue at night. When the air is smoky, a brown haze settles over it and most people stay in. The floaters only come out when the river is high and the day is hot, as they do in real life, and the river reading comes from the government gauge just upstream.

## 2026-12-02: Bend's own days, the Ale Trail and the Cascades skyline

- **Step.** Site phase: life layers and the chart (PLAN.md, "Life layers" and "Site"). Colin picked these from a list of ideas for making the map feel more like Bend, and said to do them all.
- **Calendar moments.** A scene can now wait for a date. A date is either fixed (the Fourth of July), a run of days (the Old Mill's lights, late November into January), or a rule like "the third Saturday in May", so moving events need no yearly edit. Five scenes use it: hot air balloons over the south-east side for Balloons Over Bend, Pole Pedal Paddle racers (bikes, runners, kayaks and the sprint to the amphitheater, with skiers on Bachelor when it shows winter), people and their dogs on the pet parade's real route from Harmon Park to Drake Park, and twinkling lights round the Old Mill District and up its three smokestacks. When one is on, a small note says so. `?date=2026-07-04` shows any day early.
- **Sprites.** Five new ones, drawn by hand as text like the others: a striped balloon whose burner flares, a person walking a dog, a parade walker with a flag, a holiday light, and a little sign. Lights and signs animate by the clock (a *tick*), so they twinkle while standing still.
- **The easter egg.** Bend has the last Blockbuster video store on Earth. Its roof now has a tiny glowing sign that flickers now and then. It is only visible very close up; searching "Blockbuster" goes there.
- **The Ale Trail.** The Bend Ale Trail is a passport of local breweries. A new button on the rail puts a pint on each of the 24 stops inside the map's town box, taken from the trail's own map (names, addresses and territories only), placed on the ground through the map's camera. A pint opens a card; the breweries are in the search box too.
- **The skyline.** Seen from above at 45°, the Three Sisters and Broken Top were flat shapes on the relief chart. Now the ground above 2,100 m is stretched to 3.2 times its height and redrawn through the same camera, farthest first, so the peaks stand up off the chart like a pop-up book, in their real places. Their faces are shaded, their ridges outlined, and each summit is named with its real height. The first try sorted the points by their raised height, which made each summit's own column cover its slopes; sorting by where the ground really is fixed it.
- **Data.** Routes and places from OpenStreetMap, fetched through the Mac's browser (the cloud can't reach the OSM query service); heights from USGS 3DEP and the Copernicus DEM; the brewery list from bendaletrail.com.
- **Cost.** $0.
- **Images.** In `writeup/images/bend-extras/`: `pet-parade.webp`, `balloons.webp`, `old-mill-lights.webp`, `pole-pedal-paddle-river.webp`, `last-video-store.webp`, `ale-trail-card.webp`, `skyline-summer.webp` and `skyline-winter.webp` (winter night left, winter day right).

**In plain words.** The map now knows Bend's calendar: balloons in late July, a dog parade on the Fourth, racers in May and lights at the Old Mill for the holidays. You can turn on the breweries, and the mountains west of town stand up instead of lying flat.

## 2026-12-02: winter polish, snow in shade and a river with banks

- **Step.** Winter polish, after winter-v1 went live: the winter check mistook snow in forest shade for bare ground, and 13 tiles showed the river pale grey or white.
- **Snow in shade.** Snow in shadow isn't white. In this drawing it's a mid blue, darker than the old test's floor, so a Bachelor tile full of trees and blue shadow read as "too little snow". `look/winter-check.js` now also counts mid-blue pixels (brightness 95 and up, clearly bluer than red or green) as snow, and judges the snow share only between the tree crowns. Roads still count only bright snow, or every shaded road would read as unploughed. On a 235-tile sample, "too little snow" went from 69 to 3, and summer tiles still score near zero.
- **The river, first try (winter-v2, not published).** The model sometimes drew the Deschutes white, as if frozen, and the water repaint left a 7 m strip along each bank as drawn, which on a narrow river is the whole river. v2 repainted pale cells right up to the bank. The check liked it (96% pass), but by eye it was wrong: the repaint works in 8-pixel squares placed from map data, and fades over 12 pixels, so the river became a soft grey smear with no bank line, and in the canyon the smear ran over trees and rock.
- **The river, second try (winter-v3).** The winter map is the summer map repainted, so the two line up pixel for pixel, and the summer river already has crisp, drawn banks. `look/flatten-water.js --summer` copies them: a pixel is winter water where the map says water is near, the summer drawing shows the river's dark slate, and it joins a patch that is mostly slate, which keeps dark roofs and shadows beside the river out. Each such pixel takes the summer colour, a little darker and bluer, so summer's ripples and outline carry over. Small holes are filled, and the edge is softened by less than a pixel.
- **What it doesn't fix.** In the canyon north of downtown the summer drawing shows the river as a thin pale stripe between blue-grey rocks. Rock and stripe are too alike in colour to tell apart, so those 4 tiles keep winter-v1's snowed-over river. One corner downtown (tile 217/35) has a ragged edge where trees overhang the water.
- **Check, winter-v3 against v1.** 7,818 of 8,110 judged tiles pass (96%, was 71%). "Too little snow" 125 (was 2,189), "snow on the river" 4 (was 13), "snow on ploughed roads" 119, "forest buried" 33, "outlines differ" 15, 0 structural faults. 9 of 56 sheets changed, at most 2% of a sheet.
- **Where it ran.** Colin's Mac, $0: water 22 minutes, then tiles and the check.
- **Images.** In `writeup/images/winter-tiles/`: `river-fix.webp` (summer, winter-v1, winter-v2: the smoky try), `river-fix-v3.webp` (summer, winter-v1, winter-v3), `recheck/`, `v2-check/` and `v3-check/` (the worst flags and counts for each run).

**In plain words.** The checker was calling shady snow "bare ground", so we taught it that snow in shadow is blue. Then we fixed the river. The first fix painted a blurry dark band roughly where the map said the river was. The second copies the river's exact outline from the summer map, which sits underneath pixel for pixel, so the winter river now has the same sharp banks as summer's.

## 2026-12-02: What's new, and a minimap with ground

- **Step.** Site phase, two small changes Colin asked for: a dated list of changes in the About box, as Tiny Perth has, and the relief chart behind the minimap.
- **What's new.** `site/whatsnew.json` is a short list, newest first: a date, one plain sentence, and a link. The page fetches it only when someone opens About, so it adds nothing to the first load. Each line ends in "Show me", a real link (it can be copied or opened in a new tab). A plain click closes the box and shows it on the same page: the season, the trail map or the Ale Trail switched on, and the map moved to the spot. A link that sets the clock or the date (the Old Mill's lights in December, alpenglow on an August evening) loads the page afresh, because those are read only as it loads. `tests/test_whatsnew.mjs` checks every line: a real date, one sentence under 120 characters with no markup, and a link to a spot on the map or its chart using only settings the page reads.
- **The minimap.** The small overview in the bottom left showed the two drawings on a flat tan card. Now the card shows the same relief chart that fills the rest of the page. `look/minimap.py` cuts the map's own box out of each of the four full-size charts and shrinks it to 440 × 244 pixels (twice the minimap's width, for sharp edges on high-resolution screens) by averaging, so the contours soften into shading rather than breaking up. Each is 8 to 17 KB. The page fetches only the one for the theme on show, and on a season or light/dark change lays the new one over the old and fades it in over the same 4 or 2.6 seconds as the rest of the page.
- **Cost.** $0.
- **Images.** In `writeup/images/site/`: `minimap-relief.webp` (the minimap in the four themes) and `whats-new.webp` (the About box with the list).

**In plain words.** The About box now has a list of what's changed, each with a button that takes you to it. And the little overview map in the corner shows hills, valleys and the Cascades between town and Bachelor, instead of a plain tan card.

## 2026-12-03: search for places and addresses

- **Step.** Site phase: make the search box find any place or street address on the map. It only knew the 14 names on the Places strip, so most of what Colin typed found nothing.
- **Terms.**
  - **Geocoding.** Turning a name or address into a spot on a map. Sites usually ask a paid service on every keystroke. We don't: the whole list is a static file the page loads once, and matching runs in the browser.
  - **Overture Maps.** A free, open map dataset that combines OpenStreetMap with business listings and government address points, published as files on Amazon S3 that anyone can read. A short Python script reads just the parts inside our two boxes in about 30 seconds.
- **What's in it.** 11,540 named places (parks, peaks, lifts, ski runs, trails, streets, shops, breweries) and 43,578 addresses on 2,276 streets, each projected to map pixels on its own ground height with `groundProjector()`. Street pieces with one name within 600 m are joined into one entry, framed around the whole street. Names are shown as Bend signs them (`NW Wall St`), and search accepts either form ("northwest wall street").
- **Addresses.** Typing a house number loads the address file (350 KB) and drops a pixel pin on the house. A number that isn't in the data lands between its neighbours on the same street, marked "About here".
- **Why not OpenStreetMap directly.** Its query servers are blocked in cloud sessions and were overloaded from the Mac that day (502s and timeouts). Overture carries the same OpenStreetMap data plus the State of Oregon's address points.
- **Cost.** $0. Files: `site/search/places.json` (205 KB gzipped) and `addresses.json` (353 KB gzipped), loaded only when someone uses search.
- **Images.** `writeup/images/search/address-search.webp`: typing an address, then the pin downtown.

**In plain words.** The search box now knows every named place and street address on the map. Instead of paying a service to look things up, we downloaded the list once from a free open map dataset and ship it with the site, so searching costs nothing however many people use it.

## 2026-12-03: cars, street lamps, buses and planes

- **Step.** Site phase, life layers (PLAN.md, "Life layers"). Colin asked for streetlights, cars, buses ("only add if there's a public API") and planes.
- **Terms.**
  - **GTFS-Realtime.** The standard way a transit agency publishes where its buses are right now. Each bus reports its position, heading and route every few seconds.
  - **ADS-B.** The radio signal most aircraft broadcast with their position, height and speed. Volunteers' receivers pick it up, and sites like adsb.lol share it for free.
  - **Edge cache.** A copy of an answer kept on the hosting company's servers near the visitor. Our two small functions ask the bus and plane feeds at most once every 10 s and 5 s, however many people are watching, so the feeds aren't hammered and nothing costs us money.
- **Roads.** OpenStreetMap's drivable roads in both boxes, fetched through the Mac's browser (the cloud can't reach the OSM query service). `life/bake-roads.js` joins the many short pieces of each street into one line, so a car drives the whole street instead of vanishing at every block. It adds a point every 25 m, stands each point on the USGS bare-earth height and projects it through the map's camera, the same way the people are placed. 2,664 lines, 1,073 km, 210 KB to download.
- **Cars.** Tiny Perth's little 3D cars, which are drawn as blocks of colour from 64 angles, adapted to drive on the right. There are more on main roads, a few on side streets, and the number follows the hour of day. Bend gets more pickups and SUVs, and in winter cars go slower and an orange snowplough with a flashing light now and then works an arterial.
- **Street lamps.** A lamp every 45 to 160 m along the right-hand kerb, depending on zoom, plus the 152 lamps mapped in OSM. They are drawn on a separate layer that *adds* light. It only shows in Live mode, and only once the real sun over Bend is setting: lamps come on 2° above the horizon and are full 8° below it. Cars turn on headlights and tail lights at the same time.
- **Buses.** Cascades East Transit, Bend's bus service, publishes GTFS-Realtime through its vendor, Passio. It needs no key, and its site says the feed is allowed for public apps, so the map shows the real buses, not a timetable guess. Each bus is drawn with its route's colour band, from CET's published route list.
- **Planes.** adsb.lol covers 40 nautical miles round a point between Bend's airport and Redmond's. Each plane is drawn by type (a Cessna, a SkyWest regional jet), at its real height, with a shadow on the ground and red, green and white lights at night. If the feed is down, two practice flights land at Bend and Redmond instead.
- **Cost.** $0. No accounts, no keys.
- **Images.** In `writeup/images/streets/`: `night-before-after.webp` (Live at 9:30 PM, without and with lamps and cars), `night-wide.webp` (the same night, zoomed out), `day-summer-winter.webp` (the same street in both seasons) and `wide-with-plane.webp` (a small plane and its shadow over town). The buses and planes in these shots are test positions, since the cloud can't reach the feeds.

**In plain words.** Cars now drive Bend's real streets in both seasons, with ploughs out in winter. At night in Live mode the street lamps and headlights come on as the real sun sets. The buses and planes you see are where the real ones are, read from free public feeds.

## 2026-12-03: checking the streets against Tiny Perth's lessons

- **Step.** Site phase, life layers (PLAN.md, "Life layers"): a follow-up to the cars, lamps, buses and planes above. Colin asked whether the cars had every lesson Tiny Perth's traffic learnt. They had the ones about speed (nothing thrown away each frame, lamps placed once, each car model built once, nothing loaded before the map is sharp), but not all the ones about where a car is drawn.
- **Fixed here.**
  - **Short roads.** A car fades in over its road's first 30 m and out over its last 30 m. On a road under 150 m it is never wholly there, so it seems to blink. Tiny Perth left such stubs out; 939 of Bend's 2,664 road pieces are that short. They keep their street lamps and no longer get cars.
  - **Buses at the kerb.** A bus's position comes from its GPS, good to a few metres, which at this scale can put it on the centre line or the verge. Each bus is now *snapped*: moved to the nearest road within 12 m that it may drive on that way, into the right-hand lane and 0.8 m towards the kerb, facing along the road. Tiny Perth found 0.8 m keeps a bus on the road, where 1.6 m put it on the footpath.
  - **Guarding the feeds.** The edge cache (see above) remembers an answer by its whole address, so `/api/planes?x=1`, `?x=2` and so on would each miss it and reach adsb.lol or Passio. Both functions now refuse any address with a query string, and keep their last answer in memory for 2 to 3 s, so however many requests arrive, the feed is asked at most once in that time.
- **Still to do then.** Bridges, cars behind trees and overpasses, and roundabouts. All three are done in the next entry.
- **Cost.** $0.

## 2026-12-03: bridges, cover and roundabouts

- **Step.** Site phase, life layers (PLAN.md, "Streets"): the rest of Tiny Perth's traffic lessons, which Colin asked for in full ("Everything incl. roundabouts").
- **New road data.** The cars' roads come from OpenStreetMap (OSM). The first bake had kept only each road's class, lanes and one-way tag. This one keeps three more things OSM records: whether a stretch is a *bridge* or a *tunnel*, whether a road is part of a *roundabout*, and the points where there are *traffic signals*, *give-way* or *stop* signs. Overpass, the usual way to ask OSM for a whole area, refused us that day, so the data came from OSM's own editing API in small boxes, fetched in the browser on Colin's Mac and saved as one 664 KB file (`life/osm.md`).
- **Bridges.** Every road is stood on *bare earth*: a height map of the ground with buildings, trees and bridges taken away (USGS 3DEP). That is right for almost every road, and wrong on a bridge: a car on an overpass was drawn at the height of the road underneath, a few metres too low, which on this camera is several pixels too far down the screen (one metre up is 2.4 px up). Now each stretch OSM tags as a bridge gets a straight *deck* from the ground at one end to the ground at the other. Bend has 3.6 km of them, mostly the Parkway's overpasses.
- **Cars behind things.** The camera looks down at 45 degrees, so a pine, a roof or a bridge deck can stand between it and a road. A car there should be out of sight, but the cars are drawn on top of the map, so they showed through. When the map was rendered, each shot also saved a *depth pass*: a greyscale image whose every pixel is the distance from the camera to whatever it saw there. The *cover check* (`life/cover-depth.py`) reads it every 5 m along every road. On open road it sees the road itself. If it sees something 3.5 m or more nearer than the road, something stands over the road there. Two such samples in a row make a *hidden run*, padded by 3 m and joined across gaps under 15 m, and a car inside one is not drawn.
  - It ran on Colin's Mac, where the 526 depth shots are, in about a minute: 214,435 samples, 13% covered. Residential streets under the westside pines are covered most (15%), highways least (3%). In all, 130 of 1,062 km are hidden.
  - **How we know it lines up.** On open road the depth pass should agree with the road's own depth. It does: on 35,000 samples the middle half disagree by 1.15 to 1.45 m, the same small offset everywhere (bare earth sits a little under the mesh's road surface). So the 3.5 m threshold has room to spare, and the hidden runs are real cover, not a misaligned map.
  - Below, magenta is hidden, cyan open, yellow bridge.

![Cover runs over westside streets: magenta stretches under the pines](images/streets/cover-trees.webp)

- **Roads newer than the map.** North of Empire, today's OSM has the new US 97, which opened in July 2024, but Google's 3D tiles there were captured while it was still being built. So the map shows a dirt strip where OSM has the Parkway, and the old Parkway's curve onto 3rd Street where OSM no longer has a road: cars drove across the dirt and through a block of storage units. The fix is to use OSM *as it was when the map was captured*. OSM keeps every version of every road, so for that box we read the history of each road edited since, and of each point along them, and took the versions from 1 June 2024. That is 101 roads, kept in `life/osm-as-rendered.json`, and both bakes swap them in for today's roads in that box. (The file was carried out of the browser as text and checked against the browser's SHA-256 of it, as the cloud can't reach OSM.)

![The Parkway north of Empire, before (today's OSM, over the storage units) and after (OSM as of June 2024, on the roads the map shows)](images/streets/cover-parkway.webp)

- **Roundabouts and lights.** Before, a roundabout in OSM was just a few short curved roads, so a car reaching one faded out and another faded in on the far side. Now each roundabout is a *ring*: a loop with its *entries* and *exits* where the roads meet it. Cars wait at the entry for a gap, go round anticlockwise (as you do when driving on the right) and leave by a chosen exit, bigger roads more often. Signals near each other are grouped into one junction with a cycle of 75 to 120 s, amber for 3 or 4 s and 2 s of all-red, and lights along a road are timed so a car at 85% of the speed limit meets green after green (a *green wave*). Give-way and stop signs make a car stop and look. All of it is Tiny Perth's code (`life/bake-junctions.js`, `site/life/junctions.js`), turned for the right-hand side: rings the other way round, and light heads at the right-hand kerb. 63 roundabouts, 51 sets of lights and 244 signs are on the car roads.
  - `?signals=debug` draws it: rings and their entries in cyan, stop lines in the colour of their light.

![A roundabout before (cars fade in and out of short curves) and after (one ring, with its entries)](images/streets/roundabout-before-after.webp)

![Stop lines at a signalled crossing, each at the right-hand kerb, labelled with its junction, phase and place in the cycle](images/streets/signal-debug.webp)

- **Speed.** Measured in headless Chromium at 1200 by 800, three views (downtown, the roundabout above, the westside), 6 s each, twice: the page's script time per frame is 0.3 to 1.1 ms before and after, the same within noise, and frames stay at 60 a second. Hidden cars cost nothing to skip, and the rings add one small loop each.
- **Proof.** `tests/test_junctions.mjs` (ported from Tiny Perth, plus a road on a bridge not meeting the road under it) and `tests/test_streets.mjs` pass.
- **Cost.** $0.
