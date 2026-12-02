// Checks the winter check's snow colour test and its verdicts on hand-made pictures:
//   node tests/test_winter_check.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { GROUND_GRID, isSnow, judgeWinter } from "../look/winter-check.js";

const sharp = createRequire(new URL("../render/", import.meta.url))("sharp");

assert.equal(isSnow(242, 246, 252), true, "cool white");
assert.equal(isSnow(184, 212, 240), true, "pale blue shade");
assert.equal(isSnow(120, 130, 150), true, "snow in blue shade");
assert.equal(isSnow(60, 70, 95), false, "too dark");
assert.equal(isSnow(120, 130, 150, false), false, "shade does not count on ploughed roads");
assert.equal(isSnow(110, 120, 112), false, "grey-green shade");
assert.equal(isSnow(118, 96, 140), false, "summer violet shadow on dark ground");
assert.equal(isSnow(230, 200, 150), false, "tan");
assert.equal(isSnow(150, 220, 120), false, "green");

// Summer: a grid of dark squares on tan. Winter: the same squares on snow, or the same squares
// with the river band (rows 12 to 15) painted white too.
const size = 256;
const squares = Array.from({ length: 16 }, (_, k) => ({ input: { create: { width: 12, height: 12, channels: 3, background: "#203020" } }, left: (k % 4) * 64 + 20, top: Math.floor(k / 4) * 64 + 20 }));
const picture = (ground, river) =>
  sharp({ create: { width: size, height: size, channels: 3, background: ground } })
    .composite([{ input: { create: { width: size, height: 32, channels: 3, background: river } }, left: 0, top: 96 }, ...squares])
    .png()
    .toBuffer();
const summer = await picture("#c8a884", "#304848");
const good = await picture("#f2f4f8", "#203038");
const whiteRiver = await picture("#f2f4f8", "#f2f4f8");
const kinds = Array.from({ length: GROUND_GRID * GROUND_GRID }, (_, i) => (Math.floor(i / GROUND_GRID) >= 12 && Math.floor(i / GROUND_GRID) < 16 ? "open" : null));

const ok = await judgeWinter(summer, good, kinds);
assert.deepEqual(ok.faults, [], `a good repaint passes: ${JSON.stringify(ok)}`);
assert.ok(ok.snow > 0.8, "snow on land");
const bad = await judgeWinter(summer, whiteRiver, kinds);
assert.ok(bad.faults.includes("snow on the river"), "a white river fails");
const bare = await judgeWinter(summer, summer, kinds);
assert.ok(bare.faults.includes("too little snow"), "summer passed off as winter fails");
// Forest: a dark green block over a quarter of the frame. Buried, it goes white; kept, it stays dark.
const forest = (ground, crowns) =>
  sharp({ create: { width: size, height: size, channels: 3, background: ground } })
    .composite([{ input: { create: { width: 160, height: 160, channels: 3, background: crowns } }, left: 48, top: 48 }])
    .png()
    .toBuffer();
const forestSummer = await forest("#c8a884", "#2a4a2a");
const kept = await judgeWinter(forestSummer, await forest("#f2f4f8", "#24382c"));
assert.ok(!kept.faults.includes("forest buried"), `standing forest passes: ${JSON.stringify(kept)}`);
const buried = await judgeWinter(forestSummer, await forest("#f2f4f8", "#eef2f8"));
assert.ok(buried.faults.includes("forest buried"), "buried forest fails");
console.log("winter check: ok");
