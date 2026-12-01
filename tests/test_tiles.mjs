// Runs look/sheets.js, look/pyramid.js and look/tile-check.js on a small made-up map of two
// boxes far apart, as Bend's town and Bachelor are: node tests/test_tiles.mjs
// Checks that no sheet is cut in the gap, that the pyramid is whole, that a faithful drawing
// passes the tile check and a wrong one fails, and that a missing tile is reported.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const sharp = createRequire(new URL("../render/", import.meta.url))("sharp");
// fileURLToPath, not .pathname: the Mac checkout's path has a space, which .pathname keeps as %20.
const root = fileURLToPath(new URL("..", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "tiles-"));
const [shots, areas, sheets, tiles, check] = ["shots", "areas", "sheets", "tiles", "check"].map((d) => join(dir, d));
for (const d of [shots, areas]) mkdirSync(d);

/** A 2048 px picture with a pattern of blocks, so the check has outlines to compare. */
const pattern = (seed) => {
  const blocks = [];
  for (let i = 0; i < 40; i++) {
    const s = (seed * 97 + i * 131) % 1000;
    blocks.push({ input: { create: { width: 120, height: 80, channels: 3, background: { r: 60 + (s % 150), g: 70 + ((s * 3) % 120), b: 50 + ((s * 7) % 90) } } }, left: (s * 37) % 1900, top: (s * 53 + i * 47) % 1950 });
  }
  return sharp({ create: { width: 2048, height: 2048, channels: 3, background: "#8a8070" } }).composite(blocks).png().toBuffer();
};

// Two boxes of one shot each, ten shots apart. Each area is its shot, drawn as the render.
for (const [c, r, seed] of [[0, 0, 1], [10, 2, 2]]) {
  const picture = await pattern(seed);
  writeFileSync(join(shots, `c${c}_r${r}.png`), picture);
  writeFileSync(join(areas, `a${c}.png`), picture);
  writeFileSync(join(areas, `a${c}.json`), JSON.stringify({ x: c * 2048, y: r * 2048, size: 2048 }));
}
writeFileSync(join(areas, "order.json"), JSON.stringify(["a0", "a10"]));

const env = { ...process.env, SHOTS: shots, SHEET_PX: "1024", MARGIN_PX: "64" };
const run = (script, ...args) => execFileSync("node", [join(root, script), ...args], { env, encoding: "utf8" });
run("look/sheets.js", areas, join(areas, "order.json"), sheets);
const index = JSON.parse(readFileSync(join(sheets, "index.json"), "utf8"));
assert.equal(index.sheets.length, 8, "4 sheets per box, none in the gap");
run("look/pyramid.js", sheets, sheets, tiles);
const layout = JSON.parse(readFileSync(join(tiles, "tiles.json"), "utf8"));
assert.equal(layout.counts[layout.maxZoom], 32, "16 full-size tiles per box");
assert.equal(layout.counts[0], 1);

// The drawings are the renders, so every tile passes.
run("look/tile-check.js", sheets, sheets, tiles, check);
let summary = JSON.parse(readFileSync(join(check, "summary.json"), "utf8"));
assert.deepEqual(summary.structural, []);
assert.equal(summary.judged, 32);
assert.deepEqual(summary.byFault, { ok: 32 });

// A drawing of another place fails, and a missing tile is reported.
const wrong = join(dir, "wrong");
mkdirSync(wrong);
for (const [c, r] of index.sheets) copyFileSync(join(sheets, `${c}_${r}.png`), join(wrong, `${c}_${r}.png`));
const [c0, r0] = index.sheets[0];
await sharp(join(sheets, `${c0}_${r0}.png`)).flop().flip().toFile(join(wrong, `${c0}_${r0}.flipped.png`));
copyFileSync(join(wrong, `${c0}_${r0}.flipped.png`), join(wrong, `${c0}_${r0}.png`));
rmSync(join(tiles, String(layout.maxZoom), "0", "0.webp"));
let failed = false;
try {
  run("look/tile-check.js", sheets, wrong, tiles, check);
} catch {
  failed = true;
}
assert.ok(failed, "a missing tile fails the check");
summary = JSON.parse(readFileSync(join(check, "summary.json"), "utf8"));
assert.ok(summary.structural.some((p) => p.startsWith("missing")));
assert.ok(summary.judged === 31 && (summary.byFault.ok ?? 0) < 31, "the flipped sheet's tiles fail");
assert.ok(existsSync(join(check, "flagged.webp")));
console.log("tiles ok");
