// Repaints open water in a drawn area in flat tones. The model invents streaks and patches
// on plain water, because plain water gives it nothing to follow. Where the map data says
// "water" and the render shows it plain, this replaces the drawing with flat bands of the
// model's own water colours, placed by the render's brightness. Shores, boats, jetties and
// water that varies sharply are left as drawn.
//
//   node look/flatten-water.js <render.png> <drawing.png> <x> <y> <out.png>
//   node look/flatten-water.js <render.png> <drawing.png> <x> <y> --learn <tones.json>
//   node look/flatten-water.js <render.png> <drawing.png> <x> <y> <out.png> --tones <tones.json>
//
// x and y are the picture's top-left corner in map pixels. The first form learns the water's
// colours from the picture and repaints it. The whole map is repainted sheet by sheet, and
// every sheet must use the same colours, or the water steps at each sheet's edge. So --learn
// only adds the picture's water colours to tones.json, and --tones repaints with that file.
// --mask <mask.png> names a picture that is black past the map's edge. Nothing there is water.
// --winter repaints only water that stays open in winter (the river, and still water listed in
// openStillWater). Frozen ponds and drained canals are snow-covered ground, left as drawn.
// --summer <summer.png> (with --winter) names the finished summer sheet the winter drawing
// repainted. The two line up pixel for pixel, so the summer river's own crisp banks say where
// the winter river is: see summerWater below. It replaces the tone table, so --learn and
// --tones are not needed with it.
import { createRequire } from "node:module";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { waterLookup, winterWaterLookup } from "./osm-water.js";
import { demSurface } from "./surface.js";

const sharp = createRequire(new URL("../render/", import.meta.url))("sharp");

const CELL = 8; // The mask is worked out on a grid this many pixels wide.
const SHORE = 3; // Cells of water next to land that stay as drawn: 24 px, about 7 m.
const BLOCK = 64; // Cells per side of the block whose median counts as "the water colour here".
const PLAIN = 30; // Brightness levels a cell may differ from that median and still be plain water.
const KEEP = 2; // Cells around a boat or jetty that stay as drawn, so its outline survives.
const FEATHER = 12; // Pixels over which the flat tone fades into the drawing.
const SMOOTH = 40; // Blur on the render, in pixels, before its brightness sets the water's tone.
const STEP = 8; // Brightness levels per tone: smaller gives more, narrower bands of colour.
// Perth's version also had a "deep sea" rule: offshore the render shows near-black or Google's
// blue-violet filler, and every such cell was repainted whole. Bend has no sea. Its dark water
// is the Deschutes in canyon shadow, where that rule would paint over rocks and rafts, so it
// was taken out.
const WINTER_PALE = 110; // Brightness above which a winter water cell is ice or snow, not water.
const MIN_CELLS = 40;
const SUMMER_DARK = 100; // Brightness under which a summer pixel can be the river's slate.
const CLOSE = 3; // Pixels: holes in the winter water mask up to about twice this wide are filled.
const WINTER_SHADE = 0.78; // Winter water is the summer water's colour, this much darker...
const WINTER_COLD = [0, 2, 8]; // ...and this much bluer, as the winter model draws open water. // A tone needs this many cells of evidence before it is used.

const args = process.argv.slice(2);
/** The value after a flag, taken out of the arguments. */
const flag = (name) => (args.includes(name) ? args.splice(args.indexOf(name), 2)[1] : null);
const [learnPath, tonesPath, maskPath, summerPath] = [flag("--learn"), flag("--tones"), flag("--mask"), flag("--summer")];
const winter = args.includes("--winter");
if (winter) args.splice(args.indexOf("--winter"), 1);
const [renderPath, drawingPath, xArg, yArg, outPath] = args;
const [x0, y0] = [Number(xArg), Number(yArg)];
const { data: render, info } = await sharp(renderPath).removeAlpha().greyscale().raw().toBuffer({ resolveWithObject: true });
const { data: drawing } = await sharp(drawingPath).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const [width, height] = [info.width, info.height];
const [cols, rows] = [Math.floor(width / CELL), Math.floor(height / CELL)];
const at = (c, r) => r * cols + c;

// 1. Which cells are water, from the map data, through the camera. A drawn area has no depth
// pass, so each cell's ground point comes from the DEM (look/surface.js).
const isWater = winter ? await (async () => {
  const { lookup } = await winterWaterLookup();
  return (lat, lon) => lookup(lat, lon) === "open";
})() : await waterLookup();
const surface = await demSurface();
const inMap = maskPath ? await sharp(maskPath).extractChannel(0).resize(cols, rows, { kernel: "nearest" }).raw().toBuffer() : null;
const water = new Uint8Array(cols * rows);
for (let r = 0; r < rows; r++) {
  for (let c = 0; c < cols; c++) {
    const [px, py] = [x0 + (c + 0.5) * CELL, y0 + (r + 0.5) * CELL];
    const point = surface(px, py);
    water[at(c, r)] = point && isWater(point.lat, point.lon) && (!inMap || inMap[at(c, r)]) ? 1 : 0;
  }
}

/** A copy of the mask with every cell set that has a set cell within `reach` cells. */
function grow(mask, reach) {
  const out = new Uint8Array(mask.length);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let hit = 0;
      for (let dr = -reach; dr <= reach && !hit; dr++) {
        for (let dc = -reach; dc <= reach && !hit; dc++) {
          const [rr, cc] = [r + dr, c + dc];
          if (rr >= 0 && rr < rows && cc >= 0 && cc < cols && mask[at(cc, rr)]) hit = 1;
        }
      }
      out[at(c, r)] = hit;
    }
  }
  return out;
}

// 2. Keep the shore: water within SHORE cells of land is not touched.
const land = water.map((w) => 1 - w);
const nearLand = grow(land, SHORE);
const open = water.map((w, i) => (w && !nearLand[i] ? 1 : 0));

// 3. Each cell's brightest and darkest render pixel, to find what stands out from the water.
const low = new Uint8Array(cols * rows).fill(255);
const high = new Uint8Array(cols * rows);
for (let r = 0; r < rows; r++) {
  for (let c = 0; c < cols; c++) {
    for (let dy = 0; dy < CELL; dy++) {
      for (let dx = 0; dx < CELL; dx++) {
        const v = render[(r * CELL + dy) * width + c * CELL + dx];
        if (v < low[at(c, r)]) low[at(c, r)] = v;
        if (v > high[at(c, r)]) high[at(c, r)] = v;
      }
    }
  }
}

// 4. In each block, the median brightness of open water. A cell far from it is a boat, a
// jetty, weed or shallows, and stays as drawn.
const object = new Uint8Array(cols * rows);
for (let br = 0; br < rows; br += BLOCK) {
  for (let bc = 0; bc < cols; bc += BLOCK) {
    const cells = [];
    for (let r = br; r < Math.min(rows, br + BLOCK); r++) for (let c = bc; c < Math.min(cols, bc + BLOCK); c++) if (open[at(c, r)]) cells.push(at(c, r));
    if (!cells.length) continue;
    const mids = cells.map((i) => (low[i] + high[i]) / 2).sort((a, b) => a - b);
    const median = mids[mids.length >> 1];
    for (const i of cells) if (high[i] - median > PLAIN || median - low[i] > PLAIN) object[i] = 1;
  }
}
const nearObject = grow(object, KEEP);

// In winter, open water the model drew pale is drawn ice, not a boat or shallows, so it is
// repainted too. Cell centres are tested, as in the colour learning below.
const paleCell = (i) => {
  const [c, r] = [i % cols, Math.floor(i / cols)];
  const p = ((r * CELL + 4) * width + c * CELL + 4) * 3;
  return 0.2126 * drawing[p] + 0.7152 * drawing[p + 1] + 0.0722 * drawing[p + 2] > WINTER_PALE;
};
// A narrow river is all shore: with SHORE cells kept on each bank, nothing in the middle is
// left to repaint, and where the model drew it white it stayed white (13 winter-v1 tiles,
// 2026-12-02). So in winter, pale cells are repainted up to one cell from the bank.
const nearBank = winter ? grow(land, 1) : null;
const flat = open.map((o, i) => ((o && (!nearObject[i] || (winter && paleCell(i)))) || (winter && water[i] && !nearBank[i] && paleCell(i)) ? 1 : 0));

if (winter && summerPath) {
  await summerWater();
  process.exit(0);
}

// 5. The water's tone follows the render, not the model. The render's water changes smoothly
// with depth and never in window-sized patches. So blur the render, round its brightness to
// steps, and learn from this area's own drawing which colour the model gives each brightness.
const { data: smooth, info: smoothInfo } = await sharp(render, { raw: { width, height, channels: 1 } }).blur(SMOOTH).raw().toBuffer({ resolveWithObject: true });
const level = (i) => Math.round(smooth[i * smoothInfo.channels] / STEP) * STEP;
// Rounded render brightness to the drawing's summed colour there, and the count of cells.
const saved = [learnPath, tonesPath].find((path) => path && existsSync(path));
const sums = new Map(saved ? JSON.parse(readFileSync(saved, "utf8")) : []);
const learns = !tonesPath; // With --tones the colours are fixed: this picture adds nothing.
for (let r = 0; r < rows; r++) {
  for (let c = 0; c < cols; c++) {
    if (!learns || !flat[at(c, r)]) continue;
    const i = (r * CELL + 4) * width + c * CELL + 4;
    // In winter the model sometimes draws open water frozen. Pale cells are ice or snow, not
    // the water's colour, and would turn the whole repaint milky, so they teach nothing.
    if (winter && 0.2126 * drawing[i * 3] + 0.7152 * drawing[i * 3 + 1] + 0.0722 * drawing[i * 3 + 2] > WINTER_PALE) continue;
    const entry = sums.get(level(i)) ?? [0, 0, 0, 0];
    for (let k = 0; k < 3; k++) entry[k] += drawing[i * 3 + k];
    entry[3]++;
    sums.set(level(i), entry);
  }
}
const share = flat.reduce((sum, v) => sum + v, 0) / flat.length;
if (learnPath) {
  writeFileSync(learnPath, JSON.stringify([...sums]));
  console.log(`learned from ${(share * 100).toFixed(0)}% of the picture: ${sums.size} tones so far`);
  process.exit(0);
}
if (!sums.size || !share) {
  await sharp(drawingPath).png().toFile(outPath);
  console.log("no plain open water in this area: drawing copied unchanged");
  process.exit(0);
}
// A brightness seen in too few cells borrows the colour of the nearest well-seen one.
const known = [...sums.entries()].filter(([, e]) => e[3] >= MIN_CELLS).map(([lum, e]) => [lum, e.slice(0, 3).map((v) => v / e[3])]);
const fallback = [...sums.entries()].sort((p, q) => q[1][3] - p[1][3])[0];
if (!known.length) known.push([fallback[0], fallback[1].slice(0, 3).map((v) => v / fallback[1][3])]);
const tones = new Map();
const toneFor = (lum) => {
  if (!tones.has(lum)) tones.set(lum, known.reduce((best, entry) => (Math.abs(entry[0] - lum) < Math.abs(best[0] - lum) ? entry : best))[1]);
  return tones.get(lum);
};

// 6. Fade the tone in over the flattened cells.
const { data: alpha, info: alphaInfo } = await sharp(Buffer.from(flat.map((v) => v * 255)), { raw: { width: cols, height: rows, channels: 1 } })
  .resize(width, height, { kernel: "nearest" })
  .blur(FEATHER / 2)
  .raw()
  .toBuffer({ resolveWithObject: true });
const out = Buffer.alloc(width * height * 3);
for (let i = 0; i < width * height; i++) {
  // sharp may hand a one-channel image back with three, so step by its real channel count.
  const a = alpha[i * alphaInfo.channels] / 255;
  const tone = a > 0 ? toneFor(level(i)) : null;
  for (let k = 0; k < 3; k++) out[i * 3 + k] = a > 0 ? Math.round(drawing[i * 3 + k] * (1 - a) + tone[k] * a) : drawing[i * 3 + k];
}
await sharp(out, { raw: { width, height, channels: 3 } }).png().toFile(outPath);
console.log(`water ${((water.reduce((s, v) => s + v, 0) / water.length) * 100).toFixed(0)}% of the area, flattened ${(share * 100).toFixed(0)}% into ${known.length} tones`);

/**
 * Winter water from the summer sheet. The first winter repaint (winter-v2, 2026-12-02) faded a
 * flat dark tone over 8-pixel cells placed by OpenStreetMap through the DEM. The cells miss the
 * drawn bank by a few metres, and the 12-pixel fade turned the river into a soft grey smear with
 * no bank line, even across trees where the canyon hides the water. The summer map already has
 * the river drawn with a crisp outline, in the same place. So a pixel is winter water where
 *   - it is near open water on the map (within one cell), and
 *   - the summer sheet drew it in the river's dark slate, and
 *   - it joins, through such pixels, a water cell the summer sheet drew mostly in slate.
 * The last rule keeps dark roofs and shadows beside the river out. Each water pixel takes the
 * summer pixel's colour, darker and colder, so the summer water's banding and outline carry over.
 */
async function summerWater() {
  const { data: summer, info: s } = await sharp(summerPath).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  if (s.width !== width || s.height !== height) throw new Error(`summer sheet is ${s.width}x${s.height}, winter is ${width}x${height}`);
  const near = grow(water, 1);
  const cellOf = (p) => at(Math.min(cols - 1, Math.floor((p % width) / CELL)), Math.min(rows - 1, Math.floor(p / width / CELL)));
  const slate = new Uint8Array(width * height);
  for (let p = 0; p < width * height; p++) {
    if (!near[cellOf(p)]) continue;
    const [r, g, b] = [summer[p * 3], summer[p * 3 + 1], summer[p * 3 + 2]];
    slate[p] = 0.2126 * r + 0.7152 * g + 0.0722 * b < SUMMER_DARK && b >= r - 2 && b >= g - 2 && b - r < 30 ? 1 : 0;
  }
  // Seeds: slate pixels in water cells that are mostly slate. A river two cells wide has no
  // cell clear of the bank, so "mostly slate" stands in for "the middle of the water".
  const slateCount = new Uint16Array(cols * rows);
  for (let p = 0; p < width * height; p++) if (slate[p]) slateCount[cellOf(p)]++;
  const core = water.map((w, i) => (w && slateCount[i] >= 0.75 * CELL * CELL ? 1 : 0));
  // Flood out from the seeds through slate pixels, four ways.
  const mask = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let [head, tail] = [0, 0];
  for (let p = 0; p < width * height; p++) if (slate[p] && core[cellOf(p)]) (mask[p] = 1), (queue[tail++] = p);
  while (head < tail) {
    const p = queue[head++];
    const [x, y] = [p % width, Math.floor(p / width)];
    for (const q of [x > 0 ? p - 1 : -1, x < width - 1 ? p + 1 : -1, y > 0 ? p - width : -1, y < height - 1 ? p + width : -1]) {
      if (q >= 0 && slate[q] && !mask[q]) (mask[q] = 1), (queue[tail++] = q);
    }
  }
  // Close small holes (pale ripples the summer drawing put in the water), then soften the edge
  // by under a pixel, so the bank stays a line and not a blur.
  const closed = spread(spread(mask, CLOSE, 1), CLOSE, 0);
  const raw = { raw: { width, height, channels: 1 } };
  const { data: alpha, info: a } = await sharp(Buffer.from(closed.map((v, p) => (near[cellOf(p)] ? v * 255 : 0))), raw).blur(0.6).raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(width * height * 3);
  let count = 0;
  for (let p = 0; p < width * height; p++) {
    const k = alpha[p * a.channels] / 255;
    if (k > 0.5) count++;
    for (let c = 0; c < 3; c++) out[p * 3 + c] = Math.round(drawing[p * 3 + c] * (1 - k) + Math.min(255, summer[p * 3 + c] * WINTER_SHADE + WINTER_COLD[c]) * k);
  }
  await sharp(out, { raw: { width, height, channels: 3 } }).png().toFile(outPath);
  console.log(`winter water from the summer sheet: ${((count / (width * height)) * 100).toFixed(2)}% of the area`);
}

/** A 0/1 pixel mask grown (to = 1) or shrunk (to = 0) by `reach` pixels, square, in two passes. */
function spread(mask, reach, to) {
  const pass = (src, dx, dy) => {
    const out = new Uint8Array(src.length);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let v = src[y * width + x];
        for (let d = -reach; d <= reach && v !== to; d++) {
          const [xx, yy] = [x + d * dx, y + d * dy];
          if (xx >= 0 && xx < width && yy >= 0 && yy < height && src[yy * width + xx] === to) v = to;
        }
        out[y * width + x] = v;
      }
    }
    return out;
  };
  return pass(pass(mask, 1, 0), 0, 1);
}
