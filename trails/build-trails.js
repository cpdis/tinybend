// Bakes the trail map that lies over the drawing: Mt. Bachelor's ski runs, lifts and Nordic
// trails in winter; mountain bike singletrack and running and hiking trails in summer.
//
//   node trails/build-trails.js [--osm life/out/osm] [--out site/trails/trails.json]
//
// Routes come from OpenStreetMap (the Overpass extracts life/osm.md describes, saved on the Mac
// in life/out/osm/). Every point is put on the bare earth (life/ground.js, USGS 3DEP) and
// projected through the map's camera (render/camera.js), so a run lies on the snow the drawing
// shows, not on a flat sheet above it. The browser only draws: site/trails/trails.js.
//
// Hidden ground. The camera looks north-north-east at 45°, so ground behind a slope steeper than
// that is not in the drawing. A point whose line of sight back to the camera runs into the
// ground is left out, so no run is drawn across the slope in front of it. On Bachelor (a cone of
// about 30°) and in town, nothing is hidden today; the test stays for any steeper ground.
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { project, CAMERA } from "../render/camera.js";
import { CITY } from "../render/dem.js";

const HERE = fileURLToPath(new URL(".", import.meta.url));
export const CREDIT = "Trails and runs from OpenStreetMap (ODbL); heights from USGS 3DEP.";

// ---- What each OpenStreetMap way is ----

/** Ski difficulty, North American signs: green circle, blue square, black diamond, double black. */
export const PISTE = { novice: "green", easy: "green", intermediate: "blue", advanced: "black", expert: "double", freeride: "double", extreme: "double" };
const PAVED = /^(asphalt|concrete|paved|paving_stones|concrete:plates|sett|chipseal)$/;
const ROADISH = /\b(road|street|avenue|drive|way|lane|nfd|nf-|national forest)\b|^\d|^NF/i;

/** Phil's trail network, the singletrack west of town (as life/osm-scenes.js). */
const PHILS = { south: 43.995, north: 44.075, west: -121.44, east: -121.345 };
const inBox = ([lat, lon], b) => lat >= b.south && lat <= b.north && lon >= b.west && lon <= b.east;

/**
 * The trail-map kind of a way, or null to leave it off. `season` is where it is drawn.
 * `byRiver` says the way runs beside the Deschutes: there an unnamed footpath is the river
 * trail (OpenStreetMap often names the trail on a route, not on its ways), not a sidewalk.
 */
export function classify(tags, area, first, byRiver = false) {
  const name = tags["piste:name"] ?? tags.name ?? "";
  if (area === "bachelor" && tags.aerialway) {
    if (tags.aerialway === "chair_lift" || tags.aerialway === "magic_carpet" || tags.aerialway === "gondola") return { season: "winter", kind: "lift", name };
    return null;
  }
  const piste = tags["piste:type"];
  if (piste === "downhill") {
    const level = PISTE[tags["piste:difficulty"]] ?? "blue";
    return { season: "winter", kind: tags.area === "yes" ? "bowl" : "run", level, name };
  }
  if (piste === "snow_park") return { season: "winter", kind: "park", name };
  if (piste === "nordic") return { season: "winter", kind: "nordic", level: PISTE[tags["piste:difficulty"]] ?? "blue", name };
  if (piste === "skitour") return { season: "winter", kind: "uphill", name };
  if (piste) return null;

  const hw = tags.highway;
  if (!/^(path|footway|cycleway|track|bridleway)$/.test(hw ?? "")) return null;
  if (/^(sidewalk|crossing|access_aisle|traffic_island)$/.test(tags.footway ?? "")) return null;
  if (tags.access === "private" || tags.access === "no") return null;
  if (hw === "track" && !/trail|loop|path/i.test(name)) return null; // Forest roads, not trails.
  if (name && ROADISH.test(name) && !/trail|loop|path/i.test(name)) return null;
  const paved = PAVED.test(tags.surface ?? "");
  // Unnamed footways and cycleways are mostly sidewalks, plazas and bike lanes drawn apart from the road.
  if (!name && !byRiver && (hw === "footway" || hw === "cycleway") && (paved || !tags.surface)) return null;
  const mtbTagged = tags["mtb:scale"] !== undefined || tags["mtb:scale:imba"] !== undefined || /\bmtb\b|bike/i.test(name);
  const bikesOk = tags.bicycle !== "no" && tags.bicycle !== "dismount";
  const dirt = !paved;
  const level = mtbLevel(tags);
  if (bikesOk && dirt && hw !== "footway" && (mtbTagged || (area === "city" && inBox(first, PHILS) && (tags.bicycle === "designated" || tags.bicycle === "yes" || hw === "path")) || (area === "bachelor" && tags.bicycle === "designated"))) {
    return { season: "summer", kind: "mtb", level, name };
  }
  return { season: "summer", kind: paved ? "paved" : "trail", name };
}

/** A mountain bike trail's difficulty, where OpenStreetMap has one, in the same four signs. */
function mtbLevel(tags) {
  const imba = tags["mtb:scale:imba"], scale = tags["mtb:scale"];
  if (imba !== undefined) return ["green", "green", "blue", "black", "double"][Math.min(4, Number.parseInt(imba, 10) || 0)];
  if (scale !== undefined) return ["green", "green", "blue", "black", "double", "double", "double"][Math.min(6, Number.parseInt(scale, 10) || 0)];
  return undefined;
}

// ---- Geometry ----

const metres = (a, b) => {
  const k = Math.cos(((a[0] + b[0]) / 2) * (Math.PI / 180));
  return Math.hypot((b[0] - a[0]) * 111320, (b[1] - a[1]) * 111320 * k);
};

/** A point at least every `step` metres along a [lat, lon] line. */
export function densify(line, step) {
  const out = [line[0]];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], n = Math.max(1, Math.ceil(metres(a, b) / step));
    for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}

/**
 * Can the camera see a point on the ground? The camera's line of sight is fixed (orthographic,
 * 45° down, looking 15° east of north), so the way back to it from (lat, lon, h) climbs one
 * metre for every metre it runs south-south-west. If the ground ever rises above it, the point
 * is behind a ridge. Two metres of slack keep a point from hiding behind its own slope.
 */
export function visible(ground, lat, lon, h, top, camera = CAMERA) {
  const yaw = (camera.yawDeg * Math.PI) / 180, rise = Math.tan((camera.tiltDeg * Math.PI) / 180);
  const dn = -Math.cos(yaw), de = -Math.sin(yaw), k = 111320 * Math.cos((lat * Math.PI) / 180);
  for (let s = 12; h + s * rise <= top; s += s < 200 ? 6 : 12) {
    const g = ground(lat + (dn * s) / 111320, lon + (de * s) / k);
    if (g !== null && g > h + s * rise + 2) return false;
  }
  return true;
}

/** Douglas-Peucker on map pixels. */
export function simplify(pts, tolerance) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  // A closed outline (a bowl) starts and ends on one point: keep the point farthest from it too.
  let far0 = 0;
  for (let i = 1; i < pts.length; i++) if (Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]) > Math.hypot(pts[far0][0] - pts[0][0], pts[far0][1] - pts[0][1])) far0 = i;
  keep[far0] = 1;
  const forced = [];
  for (let i = 0; i < pts.length; i++) if (keep[i]) forced.push(i);
  const stack = forced.slice(1).map((b, i) => [forced[i], b]);
  while (stack.length) {
    const [a, b] = stack.pop();
    let worst = -1, far = 0;
    const [ax, ay] = pts[a], [bx, by] = pts[b], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / L;
      if (d > far) { far = d; worst = i; }
    }
    if (worst > 0 && far > tolerance) { keep[worst] = 1; stack.push([a, worst], [worst, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Joins ways of one name that meet end to end, so a run is one line with one label. */
function chain(lines) {
  const key = (p) => `${p[0].toFixed(7)},${p[1].toFixed(7)}`;
  const pool = lines.map((l) => l.slice());
  const out = [];
  while (pool.length) {
    let line = pool.pop(), grew = true;
    while (grew) {
      grew = false;
      for (let i = 0; i < pool.length; i++) {
        const w = pool[i];
        if (key(w[0]) === key(line.at(-1))) line = [...line, ...w.slice(1)];
        else if (key(w.at(-1)) === key(line[0])) line = [...w, ...line.slice(1)];
        else continue;
        pool.splice(i, 1);
        grew = true;
        break;
      }
    }
    out.push(line);
  }
  return out;
}

/** A test for "this line runs beside the river": four in five of its points within 90 m of the Deschutes (Mirror Pond is wide). */
function riverside(elements, reach = 90) {
  const cell = 0.001, grid = new Map();
  const at = (lat, lon) => `${Math.floor(lat / cell)},${Math.floor(lon / cell)}`;
  for (const e of elements) {
    if (e.type !== "way" || e.tags?.waterway !== "river" || !e.geometry) continue;
    for (const p of densify(e.geometry.map((g) => [g.lat, g.lon]), 10)) {
      const k = at(p[0], p[1]);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(p);
    }
  }
  const near = (p) => {
    const y = Math.floor(p[0] / cell), x = Math.floor(p[1] / cell);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) for (const q of grid.get(`${y + dy},${x + dx}`) ?? []) if (metres(p, q) <= reach) return true;
    return false;
  };
  return (line) => { const d = densify(line, 15); return d.filter(near).length >= d.length * 0.8; };
}

// ---- The bake ----

const ORDER = { bowl: 0, park: 1, trail: 2, paved: 2, nordic: 3, uphill: 3, mtb: 4, run: 5, lift: 9 };
const LEVEL_ORDER = { green: 0, blue: 1, black: 2, double: 3 };

export async function buildTrails(osmFolder, { ground } = {}) {
  ground ??= await (await import("../life/ground.js")).bareEarth();
  const features = [];
  let hidden = 0;
  for (const area of ["city", "bachelor"]) {
    const box = CITY.areas[area].box;
    const top = area === "bachelor" ? 2800 : 1400; // Above every summit in the box (m, ellipsoid).
    const osm = JSON.parse(readFileSync(join(osmFolder, `${area}.json`), "utf8"));
    const nearRiver = riverside(osm.elements);
    const groups = new Map();
    for (const e of osm.elements) {
      if (e.type !== "way" || !(e.geometry?.length >= 2)) continue;
      const line = e.geometry.map((g) => [g.lat, g.lon]);
      const c = classify(e.tags ?? {}, area, line[0], nearRiver(line));
      if (!c) continue;
      if (c.kind === "lift" && e.tags.aerialway === "station") continue;
      // One feature per name and kind (Bachelor's runs come in many short ways).
      const id = c.name ? `${c.season}|${c.kind}|${c.level ?? ""}|${c.name}` : `${c.season}|${c.kind}|${e.id}`;
      if (!groups.has(id)) groups.set(id, { ...c, lines: [], ways: [] });
      groups.get(id).lines.push(line);
      groups.get(id).ways.push(e.id);
    }
    for (const g of groups.values()) {
      const closed = g.kind === "bowl";
      const lines = closed ? g.lines : chain(g.lines);
      const parts = [];
      for (const line of lines) {
        // Keep what is in the drawn box (with a little room: the drawing runs slightly past it).
        const pad = 0.002;
        const inside = (p) => p[0] >= box.south - pad && p[0] <= box.north + pad && p[1] >= box.west - pad && p[1] <= box.east + pad;
        let run = [];
        const flush = () => { if (run.length >= 2) parts.push(run); run = []; };
        for (const p of densify(line, 6)) {
          if (!inside(p)) { flush(); continue; }
          const h = ground(p[0], p[1]);
          if (h === null || !visible(ground, p[0], p[1], h, top)) { hidden += h !== null; flush(); continue; }
          const c = project(p[0], p[1], h);
          run.push([c.x, c.y]);
        }
        flush();
      }
      const pts = parts.map((p) => simplify(p, 2.5)).filter((p) => p.length >= 2);
      if (!pts.length) continue;
      let px = 0;
      for (const p of pts) for (let i = 1; i < p.length; i++) px += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
      if (px < 40 && g.kind !== "lift") continue; // Shorter than 12 m: stubs and mapping slips.
      features.push({ ...g, area, parts: pts, px });
    }
  }
  features.sort((a, b) => a.season.localeCompare(b.season) || ORDER[a.kind] - ORDER[b.kind] || (LEVEL_ORDER[a.level] ?? 0) - (LEVEL_ORDER[b.level] ?? 0) || b.px - a.px);

  // Encode: whole map pixels, each part as [x0, y0, dx1, dy1, ...], so the file stays small.
  const names = [...new Set(features.map((f) => f.name).filter(Boolean))].sort();
  const out = { note: "Baked by trails/build-trails.js. Map pixels (camera space); each part is [x0, y0, dx, dy, ...]; a is the box (c town, b Bachelor).", credit: CREDIT, hidden, names, summer: [], winter: [] };
  for (const f of features) {
    const parts = [];
    for (const p of f.parts) {
      const xs = p.map((q) => Math.round(q[0])), ys = p.map((q) => Math.round(q[1]));
      const flat = [xs[0], ys[0]];
      for (let i = 1; i < p.length; i++) flat.push(xs[i] - xs[i - 1], ys[i] - ys[i - 1]);
      parts.push(flat);
    }
    const item = { k: f.kind, a: f.area === "bachelor" ? "b" : "c", parts }; // a: which box, for Live's per-box seasons.
    if (f.level) item.l = f.level;
    if (f.name) item.n = names.indexOf(f.name);
    out[f.season].push(item);
  }
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
  const osm = arg("--osm", join(HERE, "../life/out/osm"));
  const file = arg("--out", join(HERE, "../site/trails/trails.json"));
  const out = await buildTrails(osm);
  writeFileSync(file, `${JSON.stringify(out)}\n`);
  const count = (list, k) => list.filter((f) => f.k === k).length;
  console.log(`winter: ${count(out.winter, "run")} runs, ${count(out.winter, "bowl")} bowls, ${count(out.winter, "park")} parks, ${count(out.winter, "lift")} lifts, ${count(out.winter, "nordic")} Nordic, ${count(out.winter, "uphill")} uphill`);
  console.log(`summer: ${count(out.summer, "mtb")} bike, ${count(out.summer, "trail")} trail, ${count(out.summer, "paved")} paved; ${out.hidden} point(s) behind the ground left out`);
  console.log(`${(readFileSync(file).length / 1024).toFixed(0)} KB -> ${file}`);
}
