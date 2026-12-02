// Builds a training set's render frames from the three frame lists: general, hard and landmark.
// Every 512 px frame is enlarged 2x for the teacher, and a 1,024 px landmark frame is drawn as it is. Each frame gets a sidecar, so the water
// sentence and the checks work on it as they did in Phase 1.
//
//   node places/build-set.js render/out/bend look/out/sets/v1
//   node look/water.js look/out/sets/v1
//
//   node places/build-set.js render/out/bend-summer-map look/out/sets/winter-v1 --winter
//   node look/clear.js look/out/sets/winter-v1
//
// --winter builds the winter teacher set from the summer map's shots (look/map-shots.js), about
// 200 frames: every summer hard frame, the winter hard frames (places/hard.js --winter), two
// general frames from each look group, and each landmark's whole frame only. Summer's rejects
// (places/set-v1-rejected.json) were the teacher's failures on the render; the summer map exists
// there, so they stay eligible. Writes places/set-winter-v1.json.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { CAMERA } from "../render/camera.js";
import { cropWindow, emptyShare } from "../render/crop.js";
import { testPlacesTouched } from "./test-places.js";

const sharp = createRequire(new URL("../render/", import.meta.url))("sharp");
const here = dirname(fileURLToPath(import.meta.url));
const TEACHER = 1024; // The size the teacher draws at.
const EMPTY = 0.05; // Share of pixels with no geometry (depth 0) above which a frame is left out.
const read = (name) => JSON.parse(readFileSync(join(here, name), "utf8"));

const WINTER = process.argv.includes("--winter");
const [renders, out] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const GENERAL_PER_GROUP = 2; // Winter: general frames kept from each of the 30 look groups.
mkdirSync(out, { recursive: true });

// Hard frames first, so a quarter that is both hard and general keeps its hard label.
const frames = new Map();
const add = (id, window, source, kind) => {
  const key = `${window.x},${window.y},${window.size}`;
  if (!frames.has(key)) frames.set(key, { id, window, source, kind });
};
for (const f of read("hard-frames.json")) add(f.id, { x: f.x, y: f.y, size: f.size }, "hard", f.kind);
if (WINTER) for (const f of read("winter-hard-frames.json")) add(`w${f.id}`, { x: f.x, y: f.y, size: f.size }, "hard", f.kind);
const general = read("general-frames.json");
const kept = new Map();
for (const f of [...general].sort((a, b) => a.id.localeCompare(b.id))) {
  if (WINTER && (kept.get(f.group) ?? 0) >= GENERAL_PER_GROUP) continue;
  kept.set(f.group, (kept.get(f.group) ?? 0) + 1);
  add(`gen-g${f.group}-${f.id}`, { x: f.x, y: f.y, size: f.size }, "general", `group ${f.group}`);
}
// A landmark is one whole frame plus its four quarters: on the whole frame the teacher keeps the
// landmark's shape, and on a quarter it redraws the detail.
for (const f of read("landmark-frames.json")) {
  add(`lm-${f.id}`, { x: f.x, y: f.y, size: f.size }, "landmark", f.id);
  if (WINTER) continue;
  const half = f.size / 2;
  for (let q = 0; q < 4; q++) add(`lm-${f.id}-q${q}`, { x: f.x + (q % 2) * half, y: f.y + Math.floor(q / 2) * half, size: half }, "landmark", f.id);
}

const counts = {};
let empty = 0;
const manifest = [];
for (const { id, window, source, kind } of frames.values()) {
  if (testPlacesTouched(window).length) throw new Error(`${id} touches a test place`);
  const png = await cropWindow(renders, window);
  if (!png) {
    console.log(`${id}: outside the rendered area, skipped`);
    continue;
  }
  // Perth left out frames darker than a brightness of 40 as deep ocean. Bend has no ocean, and
  // dark colour is mostly deep shadow in fir forest or on lava, so the test is the depth pass:
  // only frames where the render has no geometry (the teacher invents things there) are left out.
  const share = await emptyShare(renders, window);
  if (share > EMPTY) {
    console.log(`${id}: ${(100 * share).toFixed(1)}% no geometry, skipped`);
    empty++;
    continue;
  }
  await sharp(png).resize(TEACHER, TEACHER, { kernel: "lanczos3" }).png().toFile(join(out, `${id}.png`));
  writeFileSync(join(out, `${id}.json`), JSON.stringify({ id, window, camera: CAMERA, enlarged: TEACHER / window.size, source, kind }, null, 2));
  manifest.push({ id, ...window, source, kind });
  counts[source] = (counts[source] ?? 0) + 1;
}
writeFileSync(join(here, WINTER ? "set-winter-v1.json" : "set-v1.json"), `${JSON.stringify(manifest)}\n`);
console.log(`${manifest.length} frames:`, JSON.stringify(counts), `(${empty} frames with missing geometry left out)`);
