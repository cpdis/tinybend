// Bare-earth ground heights for life's figures, from USGS 3DEP 1/3 arc-second (about 10 m),
// public domain. GLO-30 (render/dem.js) is a surface model: under Phil's pines it reads the
// treetops, 10 to 25 m up, which would float a rider tens of map pixels off the trail. 3DEP is
// bare earth, so figures stand on the trail, the run or the river (PLAN.md, review item 8).
//
//   node life/ground.js at 44.0582 -121.3153
//
// The two boxes are read once, by HTTP range requests on the cloud-optimised GeoTIFFs, and kept
// in life/out/ (ignored). Heights come back above the WGS84 ellipsoid: 3DEP is on NAVD88, within
// about a metre of the geoid here, so the city's geoidOffset is added as for GLO-30.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CITY } from "../render/dem.js";

const OUT = fileURLToPath(new URL("./out/3dep", import.meta.url));
const URL3 = (tile) => `https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/13/TIFF/current/${tile}/USGS_13_${tile}.tif`;
const PAD = 0.005; // Degrees around each box, so a path that leaves it a little still has ground.

/** The 3DEP tile names (n45w122 covers 44 to 45 N, 121 to 122 W) a box needs. */
function tilesFor(box) {
  const names = new Set();
  for (const lat of [box.south - PAD, box.north + PAD]) for (const lon of [box.west - PAD, box.east + PAD]) names.add(`n${Math.floor(lat) + 1}w${String(-Math.floor(lon)).padStart(3, "0")}`);
  return [...names];
}

async function readWindow(tile, box) {
  // geotiff is render/'s dependency (render/package.json); life/ has no packages of its own.
  const { fromUrl } = await import(pathToFileURL(createRequire(new URL("../render/package.json", import.meta.url)).resolve("geotiff")).href);
  const image = await (await fromUrl(URL3(tile))).getImage();
  const [west, south, east, north] = image.getBoundingBox(), W = image.getWidth(), H = image.getHeight();
  const s = Math.max(south, box.south - PAD), n = Math.min(north, box.north + PAD), w = Math.max(west, box.west - PAD), e = Math.min(east, box.east + PAD);
  if (s >= n || w >= e) return null;
  const x0 = Math.floor(((w - west) / (east - west)) * W), x1 = Math.ceil(((e - west) / (east - west)) * W);
  const y0 = Math.floor(((north - n) / (north - south)) * H), y1 = Math.ceil(((north - s) / (north - south)) * H);
  const [data] = await image.readRasters({ window: [x0, y0, x1, y1] });
  const dx = (east - west) / W, dy = (north - south) / H;
  return { west: west + x0 * dx, north: north - y0 * dy, dx, dy, width: x1 - x0, height: y1 - y0, data: Float32Array.from(data) };
}

let loaded = null;
/** A sampler: (lat, lon) to metres above the ellipsoid, bilinear, or null outside the windows. */
export async function bareEarth() {
  loaded ??= (async () => {
    mkdirSync(OUT, { recursive: true });
    const windows = [];
    for (const [area, { box }] of Object.entries(CITY.areas)) for (const tile of tilesFor(box)) {
      const file = join(OUT, `${area}-${tile}.json`), bin = join(OUT, `${area}-${tile}.f32`);
      let win;
      if (existsSync(file) && existsSync(bin)) win = { ...JSON.parse(readFileSync(file, "utf8")), data: new Float32Array(readFileSync(bin).buffer.slice(0)) };
      else {
        win = await readWindow(tile, box);
        if (!win) continue;
        const { data, ...meta } = win;
        writeFileSync(file, JSON.stringify(meta));
        writeFileSync(bin, Buffer.from(data.buffer));
      }
      windows.push(win);
    }
    return windows;
  })();
  const windows = await loaded;
  const offset = CITY.ground.geoidOffset;
  return (lat, lon) => {
    for (const t of windows) {
      const fx = (lon - t.west) / t.dx - 0.5, fy = (t.north - lat) / t.dy - 0.5;
      if (fx < 0 || fy < 0 || fx > t.width - 1 || fy > t.height - 1) continue;
      const x0 = Math.min(t.width - 2, Math.floor(fx)), y0 = Math.min(t.height - 2, Math.floor(fy)), ax = fx - x0, ay = fy - y0;
      const at = (x, y) => t.data[y * t.width + x];
      const v = (at(x0, y0) * (1 - ax) + at(x0 + 1, y0) * ax) * (1 - ay) + (at(x0, y0 + 1) * (1 - ax) + at(x0 + 1, y0 + 1) * ax) * ay;
      if (v > -1000) return v + offset; // 3DEP's no-data is -999999.
    }
    return null;
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, lat, lon] = process.argv.slice(2);
  if (command === "at") {
    const h = (await bareEarth())(Number(lat), Number(lon));
    console.log(h === null ? "outside the 3DEP windows" : `${h.toFixed(1)} m above the ellipsoid (bare earth)`);
  } else console.log("usage: node life/ground.js at <lat> <lon>");
}
