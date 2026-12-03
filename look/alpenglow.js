// Bakes the light map for the Live sky's alpenglow: which parts of Mt. Bachelor's drawing are
// high and which way they face, so the browser can light the upper west faces pink after sunset
// and the east faces before sunrise (site/live/sky.js; PLAN.md, "Live snow and weather").
//
//   NODE_USE_ENV_PROXY=1 node look/alpenglow.js
//
// USGS 3DEP bare earth (life/ground.js) is sampled every ~10 m over the Bachelor box, projected
// through the map's camera, and kept per 64-map-pixel cell where it is nearest the camera (what
// the drawing shows there). Each cell stores, as one RGBA pixel of site/live/alpenglow.png:
//   R  height, 0 at 1,800 m to 255 at the summit (2,764 m)
//   G  the ground's normal, east part, 128 + 127 * e (in steps of 8)
//   B  the ground's normal, north part, 128 + 127 * n
//   A  255 where the cell has ground, 0 elsewhere
// The bake is free and runs in about a minute.
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { project } from "../render/camera.js";
import { CITY } from "../render/dem.js";
import { bareEarth } from "../life/ground.js";

export const CELL = 64; // Map pixels per cell (about 19 m across).
const LOW = 1800, HIGH = 2764;
const box = CITY.areas.bachelor.box;
const height = await bareEarth();
const dLat = 0.00009, dLon = 0.00012; // About 10 m each way.
const mLat = 111132, mLon = 111320 * Math.cos((44 * Math.PI) / 180);

const pts = [];
let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
for (let lat = box.south; lat <= box.north; lat += dLat) {
  for (let lon = box.west; lon <= box.east; lon += dLon) {
    const h = height(lat, lon);
    if (h == null) continue;
    const he = height(lat, lon + dLon), hw = height(lat, lon - dLon), hn = height(lat + dLat, lon), hs = height(lat - dLat, lon);
    if ([he, hw, hn, hs].some((v) => v == null)) continue;
    // Normal of the surface z = h(east, north): (-dh/de, -dh/dn, 1), made unit length.
    const gx = (he - hw) / (2 * dLon * mLon), gy = (hn - hs) / (2 * dLat * mLat), k = Math.hypot(gx, gy, 1);
    const p = project(lat, lon, h);
    pts.push([p.x, p.y, p.depth, h, -gx / k, -gy / k]);
    x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
  }
}
const ox = Math.floor(x0 / CELL) * CELL, oy = Math.floor(y0 / CELL) * CELL;
const W = Math.ceil((x1 - ox) / CELL) + 1, H = Math.ceil((y1 - oy) / CELL) + 1;
const depth = new Float64Array(W * H).fill(Infinity), rgba = Buffer.alloc(W * H * 4);
for (const [x, y, d, h, e, n] of pts) {
  const i = Math.floor((y - oy) / CELL) * W + Math.floor((x - ox) / CELL);
  if (d >= depth[i]) continue;
  depth[i] = d;
  if (h < LOW) { rgba.fill(0, i * 4, i * 4 + 4); continue; } // Below the glow: nothing to keep.
  rgba[i * 4] = Math.round(255 * Math.min(1, Math.max(0, (h - LOW) / (HIGH - LOW))));
  rgba[i * 4 + 1] = Math.round(128 + 127 * e) & 0xf8; // Steps of 8 are plenty for light, and pack small.
  rgba[i * 4 + 2] = Math.round(128 + 127 * n) & 0xf8;
  rgba[i * 4 + 3] = 255;
}
const sharp = (await import(pathToFileURL(createRequire(new URL("../render/package.json", import.meta.url)).resolve("sharp")).href)).default;
const out = new URL("../site/live/", import.meta.url);
await sharp(rgba, { raw: { width: W, height: H, channels: 4 } }).png({ compressionLevel: 9 }).toFile(new URL("alpenglow.png", out).pathname);
writeFileSync(new URL("alpenglow.json", out), JSON.stringify({ x: ox, y: oy, cell: CELL, width: W, height: H, low: LOW, high: HIGH, samples: pts.length, source: "USGS 3DEP 1/3 arc-second bare earth (public domain), look/alpenglow.js" }, null, 1) + "\n");
console.log(`alpenglow: ${pts.length} samples, ${W} x ${H} cells of ${CELL} map px, origin ${ox}, ${oy}`);
