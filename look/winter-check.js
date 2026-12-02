// The winter check (PLAN.md, "Checks for winter"; Gemini review decision 3). Summer's check.js
// tests (green kept, brightness, layout) would reject good snow, so winter is judged against
// the summer drawing it repaints, on three things:
//   1. Outlines: the toggle needs winter's shapes where summer's are. check.js's outline test,
//      summer drawing against winter drawing. Edge strength, not brightness, so snow that
//      turns dark ground light does not count against it.
//   2. Snow: on land that should take snow (not water, not a ploughed road or car park, not
//      steep rock), the share of cells that read as snow: light and nearly grey or blue.
//   3. Clear ground: open river cells stay dark (snow drawn on the river is the worst fault),
//      and ploughed road cells are not mostly snow.
// Where each kind of ground is comes from look/clear.js's lookups, sampled on a coarse grid.
//
//   node look/winter-check.js frames <frames-folder> <drawings-folder> [variant]
//       frames-folder: frames cut from the summer map with sidecars (a teacher set, samples);
//       drawings-folder: <id>.<variant>.jpeg or <id>.png winter drawings. One row per frame.
//
// Limits set on the 219 wb teacher pairs against a by-eye list of 28 bad ones (2026-12-01);
// shaded snow and canopy left out of the snow share, 2026-12-02. The road test mostly guards
// against gross faults: narrow ploughed roads are drawn with snow on them in good pairs too. Pale
// ice on still water and moved or invented shapes inside a frame still need a person.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { outlineFaults } from "./check.js";

const sharp = createRequire(new URL("../render/", import.meta.url))("sharp");

export const GROUND_GRID = 32; // Ground kinds are sampled on this grid per frame or tile.
const OUTLINE_LIMIT = 8; // Faulty outline cells allowed of 64. Summer allows 5; snow hides kerbs and paths.
const SNOW_FLOOR = 0.25; // Share of snow-taking cells that must read as snow. Good pairs ran 0.11 to 0.96 (10th percentile 0.31).
const RIVER_DARK = 170; // Mean brightness (0 to 255) open river cells must stay under. Good pairs peaked at 184, mostly 66 to 165; the white river was 190.
const ROAD_SNOW_LIMIT = 0.9; // Share of ploughed road cells that may read as snow. At 0.6, 30 good pairs failed.
const CANOPY_SHARE = 0.15; // Dark green share of the summer drawing above which the canopy test applies.
const CANOPY_FLOOR = 0.15; // Share of that canopy that must stay dark in winter. Caught 8 of 19 buried forests, no good pair.

const SHADE_FLOOR = 95; // Snow in the wb look's blue shadow goes down to about this brightness.

/**
 * True when a colour reads as snow: light, and grey or blue rather than any other hue; or, in
 * shade, clearly blue. Until 2026-12-02 only the first counted, so snow in the forest's blue
 * shadow read as bare ground and 2,189 good tiles failed "too little snow". On 235 tile pairs
 * the shade rule cut those failures from 69 to 10 while summer tiles (blue-violet shadows on
 * dark ground and green) still scored 0.00 to 0.08 snow.
 */
export function isSnow(r, g, b, shade = true) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (light >= 165) return max - min < 0.18 * max || (b >= r && b >= g);
  return shade && light >= SHADE_FLOOR && b >= r + 8 && b >= g + 4 && r <= g + 6; // Blue, not violet.
}

/**
 * Judges a winter drawing against the summer drawing it repaints. kinds is null or a
 * GROUND_GRID x GROUND_GRID array of "open" | "frozen" | "canal" | "road" | "parking" | "steep"
 * | null (land that takes snow), row by row.
 */
export async function judgeWinter(summerInput, winterInput, kinds = null) {
  const outline = await outlineFaults(summerInput, winterInput);
  const grid = (input) => sharp(input).removeAlpha().resize(GROUND_GRID, GROUND_GRID, { kernel: "linear" }).raw().toBuffer();
  const [cells, summerCells] = [await grid(winterInput), await grid(summerInput)];
  const at = (i, data = cells) => [data[i * 3], data[i * 3 + 1], data[i * 3 + 2]];
  const lightOf = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const light = (i) => lightOf(...at(i));
  const n = GROUND_GRID * GROUND_GRID;
  const all = Array.from({ length: n }, (_, i) => i);
  const of = (kind) => all.filter((i) => (kinds ? kinds[i] === kind : kind === null));
  const share = (list, test) => (list.length ? list.filter(test).length / list.length : null);
  const land = of(null);
  const river = of("open");
  const roads = of("road");
  // Snow is judged on the ground between the crowns: conifer crowns stay dark green by design
  // (the canopy test below watches them), so they are left out when enough else is land.
  const summerCanopy = (i) => { const [r, g, b] = at(i, summerCells); return g > r && g > b && lightOf(r, g, b) < 110; };
  const open = land.filter((i) => !summerCanopy(i));
  const snow = share(open.length >= n * 0.1 ? open : land, (i) => isSnow(...at(i)));
  const riverLight = river.length ? river.reduce((s, i) => s + light(i), 0) / river.length : null;
  // Ploughed asphalt is drawn wet and blue-grey, the colour of snow in shade, so roads count
  // only light snow (the 2026-12-02 rerun without this flagged 827 roads instead of 119).
  const roadSnow = share(roads, (i) => isSnow(...at(i), false));
  // Canopy kept: forest buried under snow scores high on snow, so it is caught here instead.
  // Conifer crowns are dark green in summer and must stay dark in winter.
  const canopyCells = all.filter((i) => { const [r, g, b] = at(i, summerCells); return g > r && g > b && lightOf(r, g, b) < 110; });
  const canopy = canopyCells.length >= n * CANOPY_SHARE ? share(canopyCells, (i) => light(i) < 140) : null;
  const faults = [];
  if (outline.invented + outline.erased + outline.mismatch >= OUTLINE_LIMIT) faults.push("outlines differ");
  if (snow !== null && land.length >= n * 0.1 && snow < SNOW_FLOOR) faults.push("too little snow");
  if (riverLight !== null && river.length >= 8 && riverLight > RIVER_DARK) faults.push("snow on the river");
  if (roadSnow !== null && roads.length >= 8 && roadSnow > ROAD_SNOW_LIMIT) faults.push("snow on ploughed roads");
  if (canopy !== null && canopy < CANOPY_FLOOR) faults.push("forest buried");
  return { outline, snow, riverLight, roadSnow, canopy, cells: { land: land.length, river: river.length, roads: roads.length }, faults };
}

/** Ground kinds on the grid over a window of map pixels, from a surface function (look/surface.js). */
export async function groundKinds(window, surface) {
  const { winterWaterLookup } = await import("./osm-water.js");
  const { clearedLookup } = await import("./osm-roads.js");
  groundKinds.water ??= (await winterWaterLookup()).lookup;
  groundKinds.cleared ??= await clearedLookup();
  const kinds = [];
  for (let j = 0; j < GROUND_GRID; j++) {
    for (let i = 0; i < GROUND_GRID; i++) {
      const p = surface(window.x + ((i + 0.5) / GROUND_GRID) * window.size, window.y + ((j + 0.5) / GROUND_GRID) * window.size);
      kinds.push(p ? groundKinds.water(p.lat, p.lon) ?? groundKinds.cleared(p.lat, p.lon) : null);
    }
  }
  return kinds;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain && process.argv[2] === "frames") {
  const { shotSurface } = await import("./surface.js");
  const { isSidecar } = await import("./water.js");
  const [, , , framesFolder, drawings, variant] = process.argv;
  console.log("frame\tinvented\terased\tmismatch\tsnow\triver light\troad snow\tcanopy\tverdict");
  for (const file of readdirSync(framesFolder).filter(isSidecar)) {
    const meta = JSON.parse(readFileSync(join(framesFolder, file), "utf8"));
    const drawing = [variant && join(drawings, `${meta.id}.${variant}.jpeg`), join(drawings, `${meta.id}.png`)].find((p) => p && existsSync(p));
    if (!drawing) continue;
    const surface = await shotSurface(framesFolder, meta);
    const kinds = await groundKinds(meta.window, surface.at);
    // The two pictures are compared at the same size: the summer frame's.
    const { width } = await sharp(join(framesFolder, `${meta.id}.png`)).metadata();
    const winter = await sharp(drawing).resize(width, width, { kernel: "lanczos3" }).png().toBuffer();
    const j = await judgeWinter(join(framesFolder, `${meta.id}.png`), winter, kinds);
    const f = (v) => (v === null ? "-" : v.toFixed(2));
    console.log([meta.id, j.outline.invented, j.outline.erased, j.outline.mismatch, f(j.snow), j.riverLight === null ? "-" : j.riverLight.toFixed(0), f(j.roadSnow), f(j.canopy), j.faults.join(", ") || "ok"].join("\t"));
  }
}
