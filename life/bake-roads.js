// Bakes Bend's roads and street lamps into what the browser draws: site/life/roads.json.
//
//   NODE_USE_ENV_PROXY=1 node life/bake-roads.js [--in life/out/osm/roads-raw.json]
//
// The input is OpenStreetMap's drivable roads in the two boxes, and the street lamps in town
// (the Overpass query is in life/osm.md, "roads-raw.json"). Ways of one road are joined end to
// end into chains, so a car drives a whole street instead of fading out at every block. Each
// chain is cut to its box, given a point at least every 25 m, stood on USGS 3DEP bare earth
// (life/ground.js, as the people are) and projected through the map's camera.
//
// Output, read by site/life/traffic.js: classes, then roads as { c, o, l, p } where c is the
// class, o one-way, l lanes each way, and p the chain as delta-coded camera px x, y and whole
// metres along it. lamps: camera px x, y pairs of OSM's street lamps.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { project } from "../render/camera.js";
import { CITY } from "../render/dem.js";
import { bareEarth } from "./ground.js";

export const CLASSES = ["motorway", "trunk", "primary", "secondary", "tertiary", "link", "street"];
const CLASS = {
  motorway: 0, trunk: 1, primary: 2, secondary: 3, tertiary: 4,
  motorway_link: 5, trunk_link: 5, primary_link: 5, secondary_link: 5, tertiary_link: 5,
  unclassified: 6, residential: 6, living_street: 6, service: 6,
};
const STEP = 25; // Metres: the longest gap between two points of a chain.
const MIN_CHAIN = 60; // Metres: shorter pieces are left out (a car would only fade in and out).

const R = 6371008.8, rad = Math.PI / 180;
export const metres = (a, b) => {
  const x = (b[1] - a[1]) * rad * Math.cos(((a[0] + b[0]) / 2) * rad), y = (b[0] - a[0]) * rad;
  return Math.hypot(x, y) * R;
};

/** The raw file's ways ([id, highway, oneway, lanes, bridge, tunnel, name, junction, deltas]) as roads with lat, lon points. */
export function readWays(raw) {
  const out = [];
  for (const [id, highway, oneway, lanes, , , name, junction, deltas] of raw.ways) {
    const c = CLASS[highway];
    if (c === undefined) continue;
    const pts = [];
    let a = 0, b = 0;
    for (let i = 0; i < deltas.length; i += 2) { a += deltas[i]; b += deltas[i + 1]; pts.push([a / 1e5, b / 1e5]); }
    let o = oneway === "yes" || oneway === "1" || junction === "roundabout" || junction === "circular" || ((c === 0 || c === 5) && oneway !== "no") ? 1 : 0;
    if (oneway === "-1") { pts.reverse(); o = 1; }
    const n = parseInt(lanes, 10);
    const l = Math.max(1, Math.min(3, Number.isFinite(n) ? (o ? n : Math.floor(n / 2)) : c <= 1 && o ? 2 : 1));
    if (pts.length >= 2) out.push({ id, c, o, l, name: name || "", pts });
  }
  return out;
}

const key = (p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`;

/**
 * Joins ways into chains: two ways meeting end to start join when they are the same class, one-way
 * or not alike, the same lanes, and either share a name or are the only two ways at that point.
 */
export function chain(ways) {
  const ends = new Map(); // point -> ways with an end there
  const add = (k, w) => (ends.get(k) ?? ends.set(k, []).get(k)).push(w);
  for (const w of ways) { add(key(w.pts[0]), w); add(key(w.pts.at(-1)), w); }
  const used = new Set(), out = [];
  const fits = (a, b, k) => a.c === b.c && a.o === b.o && a.l === b.l && (a.name === b.name || ends.get(k).length === 2);
  for (const w of ways) {
    if (used.has(w)) continue;
    used.add(w);
    let pts = w.pts.slice();
    // Forward from the end, then back from the start.
    for (const forward of [true, false]) {
      for (;;) {
        const k = key(forward ? pts.at(-1) : pts[0]);
        const next = ends.get(k).find((v) => !used.has(v) && fits(w, v, k) && (!w.o || key(forward ? v.pts[0] : v.pts.at(-1)) === k)); // One-way: only on in its own direction.
        if (!next) break;
        used.add(next);
        let more = next.pts.slice();
        if (forward) { if (key(more[0]) !== k) more.reverse(); pts = pts.concat(more.slice(1)); }
        else { if (key(more.at(-1)) !== k) more.reverse(); pts = more.slice(0, -1).concat(pts); }
      }
    }
    out.push({ c: w.c, o: w.o, l: w.l, pts });
  }
  return out;
}

const inside = (box, [lat, lon]) => lat >= box.south && lat <= box.north && lon >= box.west && lon <= box.east;

/** A chain cut to the parts inside a box (pieces of at least MIN_CHAIN metres). */
export function clip(road, box) {
  const pieces = [];
  let cur = [];
  for (const p of road.pts) {
    if (inside(box, p)) cur.push(p);
    else { if (cur.length > 1) pieces.push(cur); cur = []; }
  }
  if (cur.length > 1) pieces.push(cur);
  return pieces.map((pts) => ({ ...road, pts })).filter((r) => {
    let m = 0;
    for (let i = 1; i < r.pts.length; i++) m += metres(r.pts[i - 1], r.pts[i]);
    return m >= MIN_CHAIN;
  });
}

/** Points no more than STEP apart, with metres along: [lat, lon, metres]. */
export function densify(pts, step = STEP) {
  const out = [[pts[0][0], pts[0][1], 0]];
  let m = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], d = metres(a, b), n = Math.max(1, Math.ceil(d / step));
    for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * (k / n), a[1] + (b[1] - a[1]) * (k / n), m + (d * k) / n]);
    m += d;
  }
  return out;
}

/** Whole numbers, each the step from the one before. */
export function deltas(flat, stride = 3) {
  const out = new Array(flat.length), last = new Array(stride).fill(0);
  for (let i = 0; i < flat.length; i++) { const v = Math.round(flat[i]); out[i] = v - last[i % stride]; last[i % stride] = v; }
  return out;
}

export async function bakeRoads(raw) {
  const ground = await bareEarth();
  const ways = readWays(raw);
  const roads = [];
  let km = 0, missing = 0;
  for (const area of Object.values(CITY.areas)) {
    const mine = ways.filter((w) => w.pts.some((p) => inside(area.box, p)));
    for (const road of chain(mine)) for (const piece of clip(road, area.box)) {
      const line = densify(piece.pts), flat = [];
      for (const [lat, lon, m] of line) {
        let h = ground(lat, lon);
        if (h === null) { missing++; h = CITY.camera.origin.height; }
        const c = project(lat, lon, h);
        flat.push(c.x, c.y, m);
      }
      km += line.at(-1)[2] / 1000;
      roads.push({ c: piece.c, o: piece.o, l: piece.l, p: deltas(flat) });
    }
  }
  const lamps = [];
  for (const [a, b] of raw.lamps ?? []) {
    const lat = a / 1e5, lon = b / 1e5, h = ground(lat, lon);
    if (h === null) continue;
    const c = project(lat, lon, h + 6); // The lamp's head, 6 m up.
    lamps.push(Math.round(c.x), Math.round(c.y));
  }
  // Big roads first: they are drawn from further out.
  roads.sort((a, b) => a.c - b.c);
  return {
    out: {
      note: `Baked by life/bake-roads.js from OpenStreetMap (ODbL, ${raw.stamp ?? "?"}); heights from USGS 3DEP. c: class (see classes), o: one-way, l: lanes each way, p: delta-coded camera px x, y and metres along. lamps: OSM street lamps, camera px x, y.`,
      classes: CLASSES,
      roads,
      lamps,
    },
    km, missing,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
  const input = arg("--in", fileURLToPath(new URL("./out/osm/roads-raw.json", import.meta.url)));
  const output = arg("--out", fileURLToPath(new URL("../site/life/roads.json", import.meta.url)));
  const { out, km, missing } = await bakeRoads(JSON.parse(readFileSync(input, "utf8")));
  const text = JSON.stringify(out);
  writeFileSync(output, `${text}\n`);
  const by = CLASSES.map((name, c) => `${name} ${out.roads.filter((r) => r.c === c).length}`).join(", ");
  console.log(`${out.roads.length} chains (${by}), ${km.toFixed(0)} km, ${out.lamps.length / 2} lamps, ${(text.length / 1024).toFixed(0)} KB -> ${output}${missing ? ` (${missing} points had no 3DEP height)` : ""}`);
}
