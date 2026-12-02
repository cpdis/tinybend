// Checks a finished tile pyramid before it is published, in two parts.
//
//   node look/tile-check.js <sheets-folder> <drawn-folder> <tiles-folder> <out-folder>
//
// The sheets folder is what look/sheets.js wrote, the drawn folder the water-repainted sheets
// (look/flatten-sheets.sh), and the tiles folder what look/pyramid.js wrote from them.
//
// 1. Whole. Every full-size tile the map's mask calls for is there, 512 px square, and nothing
//    else is. Every lower zoom has exactly the tiles that cover the zoom above, and tiles.json
//    counts them right. A missing tile shows as a hole in the viewer; nothing else would catch it.
// 2. Drawn right. Every full-size tile wholly inside the map is judged against the render
//    beneath it by look/check.js's tests (green lost or gained, a different scene, outlines
//    that differ), the same tests the teacher drawings passed. Tiles on the map's edge are part
//    black, which those tests would misread, so they are counted and left to the eye.
//
// Winter: --against <summer-drawn-folder> judges each tile against the published summer tile it
// repaints, with look/winter-check.js (outlines, snow on land, river dark, ploughed roads clear,
// forest standing), instead of against the render.
//
// Writes <out>/tile-check.tsv (one row per judged tile), <out>/summary.json and, when any tile
// fails, <out>/flagged.webp: the worst failures, each as its render beside its drawing, for a
// person to decide which areas, if any, need a patch redraw.
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { judge } from "./check.js";
import { groundKinds, judgeWinter } from "./winter-check.js";
import { demSurface } from "./surface.js";

const sharp = createRequire(new URL("../render/", import.meta.url))("sharp");

const BIG = { limitInputPixels: false };
const SHEET_MAX = 60; // Failures shown on the contact sheet.
const THUMB = 256; // Size of each picture on it.

const args = process.argv.slice(2);
const against = args.includes("--against") ? args.splice(args.indexOf("--against"), 2)[1] : null;
const [sheetsFolder, drawnFolder, tilesFolder, outFolder] = args;
const surface = against ? await demSurface() : null;
const index = JSON.parse(readFileSync(join(sheetsFolder, "index.json"), "utf8"));
const layout = JSON.parse(readFileSync(join(tilesFolder, "tiles.json"), "utf8"));
const TILE = layout.tile;
const perSheet = index.sheet / TILE;
const tilePath = (zoom, col, row) => join(tilesFolder, String(zoom), String(col), `${row}.webp`);
mkdirSync(outFolder, { recursive: true });

const problems = []; // Structural faults, as sentences.
const expected = new Set(); // "col,row" of every full-size tile the mask calls for.
const rows = [
  against
    ? "col\trow\tx\ty\tsnow\triver light\troad snow\tcanopy\tinvented\terased\tmismatch\tverdict"
    : "col\trow\tx\ty\trender green\tdrawing green\tkept\tgained\tlayout\tinvented\terased\tmismatch\tverdict",
];
const failed = [];
let edge = 0;

for (const [sheetCol, sheetRow] of index.sheets) {
  const name = `${sheetCol}_${sheetRow}`;
  const inner = { left: index.margin, top: index.margin, width: index.sheet, height: index.sheet };
  const size = { width: index.sheet, height: index.sheet };
  const mask = await sharp(join(sheetsFolder, `${name}.mask.png`), BIG).extractChannel(0).extract(inner).raw().toBuffer();
  // What each tile is judged against: the render, or in winter the summer drawing.
  const render = await sharp(against ? join(against, `${name}.png`) : join(sheetsFolder, `${name}.render.png`), BIG).removeAlpha().extract(inner).raw().toBuffer();
  const drawing = await sharp(join(drawnFolder, `${name}.png`), BIG).removeAlpha().extract(inner).raw().toBuffer();
  /** One tile of a sheet's raw pixels, as a PNG for check.js. */
  const cut = (pixels, c, r) =>
    sharp(pixels, { raw: { ...size, channels: 3 }, ...BIG }).extract({ left: c * TILE, top: r * TILE, width: TILE, height: TILE }).png({ compressionLevel: 0 }).toBuffer();

  for (let r = 0; r < perSheet; r++) {
    for (let c = 0; c < perSheet; c++) {
      // The same test look/pyramid.js uses to decide whether a tile exists.
      const at = (dx, dy) => mask[(r * TILE + dy) * index.sheet + c * TILE + dx];
      const seen = [0, TILE / 2, TILE - 1].some((dy) => [0, TILE / 2, TILE - 1].some((dx) => at(dx, dy)));
      if (!seen) continue;
      const [col, row] = [sheetCol * perSheet + c, sheetRow * perSheet + r];
      expected.add(`${col},${row}`);
      const file = tilePath(layout.maxZoom, col, row);
      if (!existsSync(file)) {
        problems.push(`missing ${file}`);
        continue;
      }
      const made = await sharp(file).metadata();
      if (made.width !== TILE || made.height !== TILE) problems.push(`${file} is ${made.width} x ${made.height}`);

      let whole = true;
      for (let y = 0; y < TILE && whole; y++) for (let x = 0; x < TILE; x++) if (at(x, y) < 255) { whole = false; break; }
      if (!whole) {
        edge++;
        continue;
      }
      const [x, y] = [layout.x + col * TILE, layout.y + row * TILE];
      const f = (v) => (v === null ? "-" : v.toFixed(2));
      const j = against
        ? await judgeWinter(await cut(render, c, r), await cut(drawing, c, r), await groundKinds({ x, y, size: TILE }, surface))
        : await judge(await cut(render, c, r), await cut(drawing, c, r));
      const verdict = j.faults.join(", ") || "ok";
      const scores = against
        ? [f(j.snow), j.riverLight === null ? "-" : j.riverLight.toFixed(0), f(j.roadSnow), f(j.canopy)]
        : [j.renderGreen.toFixed(2), j.drawingGreen.toFixed(2), j.kept.toFixed(2), j.gained.toFixed(2), j.match.toFixed(2)];
      rows.push([col, row, x, y, ...scores, j.outline.invented, j.outline.erased, j.outline.mismatch, verdict].join("\t"));
      if (j.faults.length) {
        const badCells = j.outline.invented + j.outline.erased + j.outline.mismatch;
        failed.push({ col, row, x, y, faults: j.faults, score: j.faults.length * 100 + badCells, render: await cut(render, c, r), drawing: await cut(drawing, c, r) });
        // Keep only the worst, so a bad run can't fill memory with pictures.
        if (failed.length > SHEET_MAX * 2) failed.sort((a, b) => b.score - a.score).splice(SHEET_MAX);
      }
    }
  }
  console.log(`${name}: ${expected.size} tiles so far, ${rows.length - 1} judged, ${failed.length} kept as failures`);
}

// Full size: no tile on disk that the mask doesn't call for.
const onDisk = (zoom) => {
  const folder = join(tilesFolder, String(zoom));
  if (!existsSync(folder)) return new Set();
  const found = new Set();
  for (const col of readdirSync(folder)) for (const file of readdirSync(join(folder, col))) if (file.endsWith(".webp")) found.add(`${col},${file.replace(".webp", "")}`);
  return found;
};
for (const key of onDisk(layout.maxZoom)) if (!expected.has(key)) problems.push(`extra tile ${layout.maxZoom}/${key.replace(",", "/")}.webp`);
if (layout.counts[layout.maxZoom] !== expected.size) problems.push(`tiles.json counts ${layout.counts[layout.maxZoom]} full-size tiles, the mask calls for ${expected.size}`);

// Lower zooms: exactly the parents of the zoom above.
let below = expected;
for (let zoom = layout.maxZoom - 1; zoom >= 0; zoom--) {
  const want = new Set([...below].map((key) => key.split(",").map((v) => Number(v) >> 1).join(",")));
  const have = onDisk(zoom);
  const missing = [...want].filter((key) => !have.has(key));
  const extra = [...have].filter((key) => !want.has(key));
  if (missing.length) problems.push(`zoom ${zoom}: ${missing.length} missing, such as ${missing[0]}`);
  if (extra.length) problems.push(`zoom ${zoom}: ${extra.length} extra, such as ${extra[0]}`);
  if (layout.counts[zoom] !== want.size) problems.push(`tiles.json counts ${layout.counts[zoom]} tiles at zoom ${zoom}, should be ${want.size}`);
  below = want;
}

writeFileSync(join(outFolder, "tile-check.tsv"), rows.join("\n") + "\n");
const byFault = {};
for (const line of rows.slice(1)) {
  const verdict = line.split("\t").pop();
  for (const fault of verdict.split(", ")) byFault[fault] = (byFault[fault] ?? 0) + 1;
}
const summary = { tiles: expected.size, judged: rows.length - 1, edge, byFault, structural: problems };
writeFileSync(join(outFolder, "summary.json"), JSON.stringify(summary, null, 2));

// The worst failures, render on the left of each pair, drawing on the right.
if (failed.length) {
  failed.sort((a, b) => b.score - a.score).splice(SHEET_MAX);
  const perRow = 4; // Pairs per row.
  const [w, h] = [perRow * 2 * THUMB, Math.ceil(failed.length / perRow) * THUMB];
  const parts = [];
  for (const [i, f] of failed.entries()) {
    const [left, top] = [(i % perRow) * 2 * THUMB, Math.floor(i / perRow) * THUMB];
    parts.push({ input: await sharp(f.render).resize(THUMB, THUMB).png().toBuffer(), left, top });
    parts.push({ input: await sharp(f.drawing).resize(THUMB, THUMB).png().toBuffer(), left: left + THUMB, top });
  }
  await sharp({ create: { width: w, height: h, channels: 3, background: "#000" } }).composite(parts).webp({ quality: 85 }).toFile(join(outFolder, "flagged.webp"));
  writeFileSync(join(outFolder, "flagged.tsv"), failed.map((f, i) => `${i + 1}\t${f.col}\t${f.row}\t${f.x}\t${f.y}\t${f.faults.join(", ")}`).join("\n") + "\n");
}

console.log(JSON.stringify(summary, null, 2));
if (problems.length) process.exitCode = 1;
