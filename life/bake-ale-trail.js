// Bakes the Bend Ale Trail layer: site/ale-trail/ale-trail.json.
//
//   NODE_USE_ENV_PROXY=1 node life/bake-ale-trail.js
//
// The breweries and tasting rooms are the trail's own list, as its map gives them
// (bendaletrail.com, read 2026-12-02, life/data/ale-trail.source.json). Only names, addresses,
// territories and places are kept: facts, not the trail's write-ups. The layer shows the ones
// inside the map's town box; Sisters, Redmond, Prineville and Sunriver are off the map. Each is
// placed on its bare-earth ground (life/ground.js) through the map's camera.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { project } from "../render/camera.js";
import { CITY } from "../render/dem.js";
import { bareEarth } from "./ground.js";

const SOURCE = fileURLToPath(new URL("./data/ale-trail.source.json", import.meta.url));
const OUT = fileURLToPath(new URL("../site/ale-trail/ale-trail.json", import.meta.url));

export function inTown({ lat, lon }) {
  const b = CITY.areas.city.box;
  return lat >= b.south && lat <= b.north && lon >= b.west && lon <= b.east;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ground = await bareEarth();
  const all = JSON.parse(readFileSync(SOURCE, "utf8"));
  const stops = all.filter(inTown).map((b) => {
    const h = ground(b.lat, b.lon);
    if (h === null) throw new Error(`no ground for ${b.name}`);
    const p = project(b.lat, b.lon, h);
    return { name: b.name, address: b.address, territory: b.territory, x: Math.round(p.x), y: Math.round(p.y) };
  }).sort((a, b) => a.name.localeCompare(b.name));
  const out = {
    note: "Baked by life/bake-ale-trail.js. Map pixels. The list is the Bend Ale Trail's (bendaletrail.com, 2026-12-02); places on the map, off-map stops left out.",
    source: "https://bendaletrail.com/",
    offMap: all.length - stops.length,
    stops,
  };
  writeFileSync(OUT, `${JSON.stringify(out, null, 1)}\n`);
  console.log(`${stops.length} stops on the map, ${out.offMap} off it -> ${OUT}`);
}
