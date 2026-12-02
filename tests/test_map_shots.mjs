// Checks that look/map-shots.js cuts a shot from the sheets' inner squares, never their margins:
//   node tests/test_map_shots.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const sharp = createRequire(new URL("../render/", import.meta.url))("sharp");
const root = fileURLToPath(new URL("..", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "map-shots-"));
for (const d of ["sheets", "drawn", "shots"]) mkdirSync(join(dir, d));

// Two 64 px sheets with 8 px margins, side by side from map (-100, -50). Margins are red.
writeFileSync(join(dir, "sheets", "index.json"), JSON.stringify({ x: -100, y: -50, sheet: 64, margin: 8, cols: 2, rows: 1, sheets: [[0, 0], [1, 0]] }));
for (const [name, inner] of [["0_0", "#00f"], ["1_0", "#0f0"]]) {
  await sharp({ create: { width: 80, height: 80, channels: 3, background: "#f00" } })
    .composite([{ input: { create: { width: 64, height: 64, channels: 3, background: inner } }, left: 8, top: 8 }])
    .png()
    .toFile(join(dir, "drawn", `${name}.png`));
}
// A 40 px shot from (-60, -60): 10 rows above the map, and across the two sheets' join at x = -36.
writeFileSync(join(dir, "shots", "t.json"), JSON.stringify({ id: "t", window: { x: -60, y: -60, size: 40 } }));
execFileSync("node", [join(root, "look", "map-shots.js"), ...["sheets", "drawn", "shots", "out"].map((d) => join(dir, d))], { stdio: "pipe" });

const { data, info } = await sharp(join(dir, "out", "t.png")).raw().toBuffer({ resolveWithObject: true });
const px = (x, y) => [...data.subarray((y * info.width + x) * info.channels, (y * info.width + x) * info.channels + 3)].join(",");
assert.equal(info.channels, 3, "no alpha, as a render");
assert.equal(px(0, 0), "0,0,0", "off the map stays black");
assert.equal(px(23, 15), "0,0,255", "left of the join is the first sheet");
assert.equal(px(24, 15), "0,255,0", "right of the join is the second sheet, not the first's margin");
assert.ok(existsSync(join(dir, "out", "t.json")), "the sidecar is copied");
console.log("map shots: ok");
