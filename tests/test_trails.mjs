// The trail map: how OpenStreetMap ways are sorted (trails/build-trails.js), the shipped file,
// and the browser's decoding and pixel stamping (site/trails/trails.js).
//
//   node tests/test_trails.mjs
import { readFileSync } from "node:fs";
import { classify, simplify, visible, densify } from "../trails/build-trails.js";
import { decode, rasterize, nearest, styleOf } from "../site/trails/trails.js";

const assert = (c, m) => { if (!c) throw new Error(m); };
const kind = (tags, area = "city", first = [44.05, -121.3]) => classify(tags, area, first)?.kind ?? null;

// Winter: runs by their sign, bowls, parks, lifts; stations and other piste types are left off.
assert(classify({ "piste:type": "downhill", "piste:difficulty": "advanced", name: "Cliffhanger" }, "bachelor", [43.98, -121.69]).level === "black", "advanced is a black diamond");
assert(classify({ "piste:type": "downhill", "piste:difficulty": "expert", area: "yes" }, "bachelor", [43.98, -121.69]).kind === "bowl", "an expert area is a bowl");
assert(kind({ aerialway: "chair_lift" }, "bachelor") === "lift" && kind({ aerialway: "station" }, "bachelor") === null, "chairs, not stations");
assert(kind({ "piste:type": "sled" }, "bachelor") === null, "unknown piste types are left off");

// Summer: sidewalks and roads are not trails; Phil's singletrack is bike; a riverside path counts.
assert(kind({ highway: "footway", footway: "sidewalk" }) === null, "sidewalks are not trails");
assert(kind({ highway: "footway" }) === null, "an unnamed footway in town is a sidewalk");
assert(classify({ highway: "footway" }, "city", [44.05, -121.31], true)?.kind === "paved" || classify({ highway: "footway" }, "city", [44.05, -121.31], true)?.kind === "trail", "but beside the river it is the river trail");
assert(kind({ highway: "track", name: "NFD 4606-090" }) === null, "forest roads are not trails");
assert(kind({ highway: "path", name: "Ben's Trail", bicycle: "designated", surface: "ground" }, "city", [44.04, -121.42]) === "mtb", "Phil's singletrack is a bike trail");
assert(kind({ highway: "path", name: "Pilot Butte Nature Trail", bicycle: "no", surface: "dirt" }) === "trail", "no bikes: a running and hiking trail");
assert(kind({ highway: "cycleway", name: "Larkspur Trail", surface: "asphalt" }) === "paved", "a named paved path");

// Simplify keeps the ends and the corners, and keeps a closed outline open enough to draw.
const zig = [[0, 0], [5, 0.2], [10, 0], [10, 10]];
assert(simplify(zig, 1).length === 3, `straight run then a corner (${simplify(zig, 1).length})`);
assert(simplify([[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], 1).length >= 3, "a closed outline survives");
assert(densify([[44, -121], [44.001, -121]], 10).length >= 12, "densify every 10 m");

// Visibility: flat ground is seen, a point behind a 500 m wall to the south is not.
assert(visible(() => 1000, 44, -121.3, 1000, 1400), "flat ground is in view");
assert(!visible((lat) => (lat < 43.999 ? 1600 : 1000), 44, -121.3, 1000, 2000), "behind a wall to the south is hidden");

// The shipped file: both seasons, every kind drawable, every name used.
const data = decode(JSON.parse(readFileSync(new URL("../site/trails/trails.json", import.meta.url), "utf8")));
assert(data.winter.some((f) => f.k === "run") && data.winter.some((f) => f.k === "lift"), "winter has runs and lifts");
assert(data.summer.some((f) => f.k === "mtb") && data.summer.some((f) => f.k === "trail"), "summer has bike and running trails");
for (const season of ["summer", "winter"]) for (const f of data[season]) {
  assert(styleOf(f, season, true), `${season} ${f.k} has a style`);
  assert(f.parts.every((p) => p.length >= 4 && p.length % 2 === 0), `${f.name || f.k}: parts are point pairs`);
}
assert(data.winter.filter((f) => f.k === "run").every((f) => ["green", "blue", "black", "double"].includes(f.l)), "every run has a sign");

// Stamping: a line across a small buffer lands where it should, and is found by hovering.
const W = 40, H = 20, buf = new Uint32Array(W * H);
const line = { k: "run", l: "blue", parts: [Float64Array.from([2, 10, 38, 10])], box: [2, 10, 38, 10] };
const hit = rasterize(buf, W, H, [line], "winter", (x, y) => [x, y], true, null);
assert(buf[10 * W + 20] !== 0 && buf[2 * W + 20] === 0, "the line is stamped on its row and nowhere else");
assert(nearest(hit, 20, 12, 5) === line && nearest(hit, 20, 2, 5) === null, "hover finds the line within reach");

console.log("trails: ok");
