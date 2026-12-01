// Writes the two generated sentences each winter teacher frame gets, from OpenStreetMap and the
// DEM through the map's camera. Nothing here names a place.
//
//   node look/clear.js look/out/winter-quarters-in
//
// The frames are cut from the finished summer map (look/map-shots.js, then look/quarters.js), so
// <id>.png is a summer drawing and <id>.depth.png the render's depth pass under it.
//
// <id>.clear.json holds:
//   sentence  how deep the snow lies, from the ground's height, and where ground stays clear of
//             snow: ploughed arterials and car parks (look/osm-roads.js) and rock too steep to
//             hold snow (the DEM's slope)
//   water     where water stays open (the flowing river) and where it is frozen or drained
//             (look/osm-water.js winterWaterLookup), with the open water's colours taken from
//             the summer drawing and made one step darker and colder
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { winterWaterLookup } from "./osm-water.js";
import { clearedLookup } from "./osm-roads.js";
import { shotSurface } from "./surface.js";
import { colourSentence, isSidecar } from "./water.js";
import { loadDem } from "../render/dem.js";

const sharp = createRequire(new URL("../render/", import.meta.url))("sharp");

const GRID = 48; // Sample points per side of a frame, as look/water.js.
const MIN_SHARE = 0.005; // Below this share a kind of ground isn't mentioned.
const STEEP_DEG = 40; // Slope above which rock sheds snow. GLO-30's 30 m posts soften cliffs, so this is below the true 45.
const SLOPE_STEP = 30; // Metres between the DEM samples a slope is taken from.
// Snow depth by ground height above the ellipsoid. Town sits at 1,000 to 1,300 m, Bachelor's
// base at about 1,900 m and its summit at 2,760 m.
const DEPTHS = [
  [1450, "Snow depth: a few inches of fresh snow. Kerbs, fences, paths and the tops of low shrubs still show through as thin dark lines and dots."],
  [1900, "Snow depth: about knee deep. Low shrubs and fences are mostly buried and show only as soft mounds and short dark tips."],
  [Infinity, "Snow depth: deep mountain snow, more than a metre. Ground, shrubs and small shapes lie under smooth, rounded snow; every tree, building, lift tower and rock outcrop in the image still stands at its full size. Groomed runs, where the image shows long smooth clearings down the slope, are corduroy: fine parallel lines down the fall line, one tone apart."],
];

const REGIONS = [
  ["upper left", "top", "upper right"],
  ["left", "middle", "right"],
  ["lower left", "bottom", "lower right"],
];

/** Where in the frame a kind of ground is: the thirds it fills more than a fifth of. */
function where(cells) {
  const full = (GRID / 3) ** 2;
  const parts = [];
  cells.forEach((row, j) => row.forEach((c, i) => c / full > 0.2 && parts.push(REGIONS[j][i])));
  return parts.length ? `mainly the ${parts.join(", ")}` : "in small patches";
}

const dem = await loadDem();
const M_PER_DEG_LAT = 111_132;
/** Slope in degrees at a point, from the DEM's height either side of it. */
function slope(lat, lon) {
  const dLat = SLOPE_STEP / M_PER_DEG_LAT;
  const dLon = SLOPE_STEP / (M_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180));
  const h = (a, b) => dem.height(a, b);
  const [n, s, e, w] = [h(lat + dLat, lon), h(lat - dLat, lon), h(lat, lon + dLon), h(lat, lon - dLon)];
  if ([n, s, e, w].some((v) => v === null)) return 0;
  const gx = (e - w) / (2 * SLOPE_STEP);
  const gy = (n - s) / (2 * SLOPE_STEP);
  return (Math.atan(Math.hypot(gx, gy)) * 180) / Math.PI;
}

const share = (n) => `about ${Math.max(1, Math.round(n * 100))}%`;

async function describe(water, cleared, surface, window, imagePath) {
  const { data, info } = await sharp(imagePath).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const kinds = ["open", "frozen", "canal", "road", "parking", "steep"];
  const counts = Object.fromEntries(kinds.map((k) => [k, 0]));
  const cells = Object.fromEntries(kinds.map((k) => [k, Array.from({ length: 3 }, () => [0, 0, 0])]));
  const openSamples = [];
  const heights = [];
  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) {
      const x = window.x + ((i + 0.5) / GRID) * window.size;
      const y = window.y + ((j + 0.5) / GRID) * window.size;
      const point = surface(x, y);
      if (!point) continue;
      const kind = water(point.lat, point.lon) ?? cleared(point.lat, point.lon) ?? (slope(point.lat, point.lon) > STEEP_DEG ? "steep" : null);
      if (!["open", "frozen", "canal"].includes(kind)) heights.push(point.height);
      if (!kind) continue;
      counts[kind]++;
      cells[kind][Math.floor((j * 3) / GRID)][Math.floor((i * 3) / GRID)]++;
      if (kind === "open") {
        const scale = info.width / window.size;
        const offset = (Math.floor((y - window.y) * scale) * info.width + Math.floor((x - window.x) * scale)) * info.channels;
        // One step darker and colder than summer's water.
        const [r, g, b] = [data[offset], data[offset + 1], data[offset + 2]];
        openSamples.push([Math.round(r * 0.8), Math.round(g * 0.85), Math.round(Math.min(255, b * 0.95))]);
      }
    }
  }
  const n = GRID ** 2;
  const f = Object.fromEntries(kinds.map((k) => [k, counts[k] / n]));
  heights.sort((a, b) => a - b);
  const height = heights.length ? heights[Math.floor(heights.length / 2)] : null;
  const depth = DEPTHS.find(([top]) => (height ?? 0) < top)[1];

  const clearParts = [];
  if (f.road >= MIN_SHARE) clearParts.push(`ploughed roads, ${share(f.road)} of the frame, ${where(cells.road)}: paint them as wet dark asphalt, one tone darker than in the image, keeping their lines, with a low bank of snow along each edge`);
  if (f.parking >= MIN_SHARE) clearParts.push(`ploughed car parks, ${share(f.parking)}, ${where(cells.parking)}: wet dark asphalt with snow piled in their corners`);
  if (f.steep >= MIN_SHARE) clearParts.push(`rock too steep to hold snow, ${share(f.steep)}, ${where(cells.steep)}: keep its faces bare in their own dark tones, with snow only on ledges and along the top edge`);
  const clear = clearParts.length
    ? `Ground clear of snow: ${clearParts.join("; ")}. All other land takes snow.`
    : "Ground clear of snow: none. Every land surface in this frame takes snow, its streets as packed snow.";

  const waterParts = [];
  if (f.open >= MIN_SHARE) {
    const colour = colourSentence(openSamples).sentence;
    waterParts.push(`Open water: ${share(f.open)} of this frame, ${where(cells.open)}. It flows and stays open, with a thin rim of ice and snow along its shores and snow on any rock standing in it. ${colour}`);
  } else waterParts.push("Open water: none. Nothing in this frame is open water, so give nothing water colours.");
  if (f.frozen >= MIN_SHARE) waterParts.push(`Frozen water: ${share(f.frozen)}, ${where(cells.frozen)}. It is iced over: draw it as smooth, flat snow with no texture, one tone greyer than the snow on land, its shoreline a thin dark line.`);
  if (f.canal >= MIN_SHARE) waterParts.push(`Drained channels: ${share(f.canal)}, ${where(cells.canal)}. Where the image shows narrow water there, the channel is empty for winter: draw a snow-filled hollow between its banks, with no water.`);

  return { shares: f, height, sentence: `${depth} ${clear}`, water: waterParts.join(" ").replace(/\s+/g, " ") };
}

const dir = process.argv[2];
const { lookup: water, frozen } = await winterWaterLookup();
const cleared = await clearedLookup();
console.log(`still water frozen by tag (check against cities/bend.json frozenPonds and openStillWater):`);
for (const w of frozen) console.log(`  ${w.ref} ${w.water} ${w.name}`);
for (const file of readdirSync(dir).filter(isSidecar)) {
  const meta = JSON.parse(readFileSync(join(dir, file), "utf8"));
  const surface = await shotSurface(dir, meta);
  const result = { ...(await describe(water, cleared, surface.at, meta.window, join(dir, `${meta.id}.png`))), surface: surface.source };
  writeFileSync(join(dir, `${meta.id}.clear.json`), JSON.stringify(result, null, 2));
  console.log(`${meta.id}: ${result.sentence} | ${result.water}`);
}
