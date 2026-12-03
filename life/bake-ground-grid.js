// A coarse ground-height grid for things placed live in the browser: CET's buses and the
// planes' shadows (site/life/transit.js). Scenes and roads carry their own heights; a bus
// arrives as latitude and longitude only, and without the ground under it the camera would
// put it tens of metres off its road (100 m of height is 240 map pixels up the screen).
//
//   NODE_USE_ENV_PROXY=1 node life/bake-ground-grid.js
//
// USGS 3DEP bare earth (life/ground.js), one height every 0.001 degrees of latitude and
// 0.0013 of longitude (about 110 by 105 m) over each box, in whole metres above the WGS84
// ellipsoid, as little-endian 16-bit numbers in base64.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CITY } from "../render/dem.js";
import { bareEarth } from "./ground.js";

const DLAT = 0.001, DLON = 0.0013;

export async function bakeGrid() {
  const ground = await bareEarth();
  const boxes = {};
  for (const [name, { box }] of Object.entries(CITY.areas)) {
    const rows = Math.ceil((box.north - box.south) / DLAT) + 1, cols = Math.ceil((box.east - box.west) / DLON) + 1;
    const h = new Int16Array(rows * cols);
    let last = CITY.camera.origin.height;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const v = ground(box.north - r * DLAT, box.west + c * DLON);
      h[r * cols + c] = Math.round((last = v ?? last));
    }
    boxes[name] = { north: box.north, west: box.west, dlat: DLAT, dlon: DLON, rows, cols, h: Buffer.from(h.buffer).toString("base64") };
  }
  return { note: "Baked by life/bake-ground-grid.js from USGS 3DEP bare earth (public domain). Metres above the WGS84 ellipsoid, int16 little-endian, base64, rows north to south.", boxes };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = fileURLToPath(new URL("../site/life/ground.json", import.meta.url));
  const grid = await bakeGrid();
  writeFileSync(out, `${JSON.stringify(grid)}\n`);
  console.log(Object.entries(grid.boxes).map(([k, b]) => `${k} ${b.rows}x${b.cols}`).join(", "), "->", out);
}
