// Cuts the finished summer map back into shots, for winter: the winter teacher's inputs and the
// winter draw's control images are the summer map itself, so the two seasons share every pixel.
//
//   node look/map-shots.js <sheets-folder> <drawn-folder> <shots-folder> <out-folder> [id ...]
//
//   node look/map-shots.js look/out/sheets look/out/drawn render/out/phase1 look/out/winter-look-in
//   node look/map-shots.js look/out/sheets look/out/drawn render/out/bend render/out/bend-summer-map
//
// The sheets folder is look/sheets.js's (only its index.json is read), the drawn folder the
// water-repainted sheets (look/flatten-sheets.sh), the same pixels as the published summer
// tiles. For every shot sidecar in the shots folder, <out>/<id>.png is the summer map over that
// shot's window, and the sidecar and depth pass are copied beside it unchanged, so the water and
// clear-ground sentences and the checks work on it as on the render. Only each sheet's inner
// square is used, never its margin. Pixels off the map stay black, as in the render.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { isSidecar } from "./water.js";

const sharp = createRequire(new URL("../render/", import.meta.url))("sharp");
const BIG = { limitInputPixels: false };

const [sheetsFolder, drawnFolder, shotsFolder, out, ...only] = process.argv.slice(2);
const index = JSON.parse(readFileSync(join(sheetsFolder, "index.json"), "utf8"));
const { sheet: SHEET, margin: MARGIN } = index;
mkdirSync(out, { recursive: true });

let made = 0;
for (const file of readdirSync(shotsFolder).filter(isSidecar)) {
  const meta = JSON.parse(readFileSync(join(shotsFolder, file), "utf8"));
  if (!meta.window || (only.length && !only.includes(meta.id))) continue;
  const { x, y, size } = meta.window;
  const parts = [];
  for (const [col, row] of index.sheets) {
    // The sheet's inner square in map pixels.
    const sx = index.x + col * SHEET;
    const sy = index.y + row * SHEET;
    const [left, top, right, bottom] = [Math.max(sx, x), Math.max(sy, y), Math.min(sx + SHEET, x + size), Math.min(sy + SHEET, y + size)];
    if (left >= right || top >= bottom) continue;
    const drawn = join(drawnFolder, `${col}_${row}.png`);
    if (!existsSync(drawn)) throw new Error(`${drawn} is missing: the map has a sheet there`);
    const cut = { left: left - sx + MARGIN, top: top - sy + MARGIN, width: right - left, height: bottom - top };
    parts.push({ input: await sharp(drawn, BIG).removeAlpha().extract(cut).png({ compressionLevel: 1 }).toBuffer(), left: left - x, top: top - y });
  }
  // Composite adds an alpha channel; the render has none, so it comes off in a second pass.
  const joined = await sharp({ create: { width: size, height: size, channels: 3, background: "#000" } }).composite(parts).png().toBuffer();
  await sharp(joined).removeAlpha().png().toFile(join(out, `${meta.id}.png`));
  copyFileSync(join(shotsFolder, file), join(out, file));
  const depth = join(shotsFolder, `${meta.id}.depth.png`);
  if (existsSync(depth)) copyFileSync(depth, join(out, `${meta.id}.depth.png`));
  made++;
  console.log(`${meta.id}: ${parts.length} sheets`);
}
console.log(`${made} shots cut from the summer map`);
