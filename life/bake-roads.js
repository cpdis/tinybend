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
// Output, read by site/life/traffic.js: classes, then roads as { c, o, l, p, b?, u?, h? } where c
// is the class, o one-way, l lanes each way, and p the chain as delta-coded camera px x, y and
// whole metres along it. lamps: camera px x, y pairs of OSM's street lamps.
//
// Bridges, tunnels and cover (Tiny Perth's lessons, 2026-12-03). Bare earth has no bridges, so a
// road over the Parkway or the river would be drawn at the height of what it crosses. Each
// stretch OSM tags as a bridge is lifted onto a straight deck between the ground at its two
// ends, and listed as b (metres from, to). Tunnels are listed as u: a car there is hidden. And
// with --cover (life/cover-depth.py's reply to the samples this writes with --samples), the
// stretches where the render's depth pass saw something standing over the road, a tree, an
// overpass or a roof, are listed as h: a car there is hidden too, as Tiny Perth's first cars were.
// Roundabout ways are not chains: life/bake-junctions.js makes them rings that cars drive round.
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

const RING = /^(roundabout|circular)$/;
const yes = (v) => Boolean(v) && v !== "no";

/**
 * The raw file's ways ([id, highway, oneway, lanes, bridge, tunnel, name, junction, deltas,
 * layer?]) as roads with [lat, lon, bridge, tunnel] points. Roundabout ways are left out: they
 * are rings (life/bake-junctions.js), unless `rings` is true.
 */
export function readWays(raw, { rings = false } = {}) {
  const out = [];
  for (const [id, highway, oneway, lanes, bridge, tunnel, name, junction, deltas] of raw.ways) {
    const c = CLASS[highway];
    if (c === undefined) continue;
    if (!rings && RING.test(junction ?? "")) continue;
    const pts = [];
    const onBridge = yes(bridge) ? 1 : 0, inTunnel = yes(tunnel) ? 1 : 0;
    let a = 0, b = 0;
    for (let i = 0; i < deltas.length; i += 2) { a += deltas[i]; b += deltas[i + 1]; pts.push([a / 1e5, b / 1e5, onBridge, inTunnel]); }
    let o = oneway === "yes" || oneway === "1" || junction === "roundabout" || junction === "circular" || ((c === 0 || c === 5) && oneway !== "no") ? 1 : 0;
    if (oneway === "-1") { pts.reverse(); o = 1; }
    const n = parseInt(lanes, 10);
    const l = Math.max(1, Math.min(3, Number.isFinite(n) ? (o ? n : Math.floor(n / 2)) : c <= 1 && o ? 2 : 1));
    if (pts.length >= 2) out.push({ id, c, o, l, name: name || "", pts });
  }
  return out;
}

const key = (p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`;
/** A point shared by two ways is on a bridge (or in a tunnel) if either way says so. */
const merge = (a, b) => [a[0], a[1], a[2] | b[2], a[3] | b[3]];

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
        if (forward) { if (key(more[0]) !== k) more.reverse(); pts[pts.length - 1] = merge(pts.at(-1), more[0]); pts = pts.concat(more.slice(1)); }
        else { if (key(more.at(-1)) !== k) more.reverse(); pts[0] = merge(pts[0], more.at(-1)); pts = more.slice(0, -1).concat(pts); }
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

/**
 * Points no more than STEP apart, with metres along: [lat, lon, metres, bridge, tunnel]. A
 * point added inside a segment is on a bridge (or in a tunnel) when both its ends are.
 */
export function densify(pts, step = STEP) {
  const out = [[pts[0][0], pts[0][1], 0, pts[0][2] ?? 0, pts[0][3] ?? 0]];
  let m = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], d = metres(a, b), n = Math.max(1, Math.ceil(d / step));
    const br = (a[2] ?? 0) & (b[2] ?? 0), tu = (a[3] ?? 0) & (b[3] ?? 0);
    for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * (k / n), a[1] + (b[1] - a[1]) * (k / n), m + (d * k) / n, k < n ? br : b[2] ?? 0, k < n ? tu : b[3] ?? 0]);
    m += d;
  }
  return out;
}

/**
 * The stretches of a densified line where `flag` (3 bridge, 4 tunnel) holds on both ends of a
 * segment, as [from, to] metres.
 */
export function runsOf(line, flag) {
  const runs = [];
  for (let i = 1; i < line.length; i++) {
    if (!(line[i - 1][flag] && line[i][flag])) continue;
    if (runs.length && runs.at(-1)[1] === line[i - 1][2]) runs.at(-1)[1] = line[i][2];
    else runs.push([line[i - 1][2], line[i][2]]);
  }
  return runs;
}

/**
 * Heights along a densified line: bare earth, except on a bridge, where the deck runs straight
 * from the ground at one end of the bridge to the ground at the other. Bare earth has no decks:
 * under a bridge it is the river or the road below.
 */
export function heightsOf(line, ground, fallback) {
  const h = line.map(([lat, lon]) => ground(lat, lon) ?? fallback);
  for (const [from, to] of runsOf(line, 3)) {
    const i = line.findIndex((p) => p[2] === from), j = line.findIndex((p) => p[2] === to);
    for (let k = i + 1; k < j; k++) h[k] = h[i] + ((h[j] - h[i]) * (line[k][2] - from)) / (to - from || 1);
  }
  return h;
}

/** Joins runs of [from, to] metres less than `gap` apart, and pads each by `pad`, inside 0..length. */
export function tidyRuns(runs, length, pad = 0, gap = 0) {
  const out = [];
  for (const [a, b] of [...runs].sort((x, y) => x[0] - y[0])) {
    const from = Math.max(0, a - pad), to = Math.min(length, b + pad);
    if (out.length && from - out.at(-1)[1] < gap) out.at(-1)[1] = Math.max(out.at(-1)[1], to);
    else out.push([from, to]);
  }
  return out.flatMap(([a, b]) => [Math.round(a), Math.round(b)]);
}

export const SAMPLE = 5; // Metres between the points where the depth pass is read along a road.

/**
 * Hidden runs from the cover check (life/cover-depth.py): `hits` is one string per road, a
 * character per sample, "1" where something stands over the road. A single covered sample is a
 * sign or a branch's edge and is left; two or more in a row are a stretch, padded by 3 m and
 * joined to one less than 15 m away so a car doesn't blink out twice (Tiny Perth's cover-patch).
 */
export function coverRuns(hits, length) {
  const runs = [];
  let start = -1;
  for (let k = 0; k <= hits.length; k++) {
    if (hits[k] === "1") { if (start < 0) start = k; continue; }
    if (start >= 0 && k - start >= 2) runs.push([start * SAMPLE, (k - 1) * SAMPLE]);
    start = -1;
  }
  return tidyRuns(runs, length, 3, 15);
}

/** Whole numbers, each the step from the one before. */
export function deltas(flat, stride = 3) {
  const out = new Array(flat.length), last = new Array(stride).fill(0);
  for (let i = 0; i < flat.length; i++) { const v = Math.round(flat[i]); out[i] = v - last[i % stride]; last[i % stride] = v; }
  return out;
}

/**
 * OSM as the render saw it. Google's 3D tiles over the Bend North Corridor were captured before
 * the new US 97 opened in July 2024, so today's OSM puts the Parkway on what the map shows as a
 * dirt strip and has no road where the map still shows the old one. life/osm-as-rendered.json
 * holds that box as OSM had it on 2024-06-01 (from the ways' and nodes' histories): `drop` is
 * every way there edited or deleted since, `ways` and `nodes` their earlier versions, in
 * roads-raw.json's own format. Swapped in here, the cars drive the roads the map shows.
 */
export const AS_RENDERED = fileURLToPath(new URL("./osm-as-rendered.json", import.meta.url));
export function asRendered(raw, era = JSON.parse(readFileSync(AS_RENDERED, "utf8"))) {
  const drop = new Set(era.drop);
  const [s, w, n, e] = era.box;
  const inBox = ([, la, lo]) => la / 1e5 >= s && la / 1e5 <= n && lo / 1e5 >= w && lo / 1e5 <= e;
  return {
    ...raw,
    ways: [...raw.ways.filter((way) => !drop.has(way[0])), ...era.ways.map((way) => way.slice(0, 9))],
    nodes: [...(raw.nodes ?? []).filter((node) => !inBox(node)), ...era.nodes],
    asRendered: era.cut,
  };
}

/**
 * The baked roads. `cover`, when given, is life/cover-depth.py's reply: { hits: [string per
 * road] } for the samples this same bake writes (same raw file, same order).
 */
export async function bakeRoads(raw, { cover = null } = {}) {
  const ground = await bareEarth();
  const ways = readWays(raw);
  const roads = [], samples = [];
  let km = 0, missing = 0, bridgeKm = 0, hiddenKm = 0;
  for (const area of Object.values(CITY.areas)) {
    const mine = ways.filter((w) => w.pts.some((p) => inside(area.box, p)));
    for (const road of chain(mine)) for (const piece of clip(road, area.box)) {
      const line = densify(piece.pts), flat = [];
      for (const [lat, lon] of line) if (ground(lat, lon) === null) missing++;
      const h = heightsOf(line, ground, CITY.camera.origin.height);
      line.forEach(([lat, lon, m], k) => { const c = project(lat, lon, h[k]); flat.push(c.x, c.y, m); });
      const length = line.at(-1)[2];
      km += length / 1000;
      const out = { c: piece.c, o: piece.o, l: piece.l, p: deltas(flat) };
      // Whole metres, as p's metres are.
      const b = tidyRuns(runsOf(line, 3), length), u = tidyRuns(runsOf(line, 4), length, 3);
      if (b.length) { out.b = b; for (let k = 0; k < b.length; k += 2) bridgeKm += (b[k + 1] - b[k]) / 1000; }
      if (u.length) out.u = u;
      // Where the depth pass is read: every SAMPLE m, as camera px and the depth the road there
      // stands at, so the check only compares two numbers.
      const pts = [];
      for (let m = 0, k = 1; m <= length; m += SAMPLE) {
        while (k < line.length - 1 && line[k][2] < m) k++;
        const a = line[k - 1], z = line[k], t = z[2] > a[2] ? Math.min(1, Math.max(0, (m - a[2]) / (z[2] - a[2]))) : 0;
        const c = project(a[0] + (z[0] - a[0]) * t, a[1] + (z[1] - a[1]) * t, h[k - 1] + (h[k] - h[k - 1]) * t);
        pts.push(Math.round(c.x), Math.round(c.y), Math.round(c.depth * 100) / 100);
      }
      samples.push(pts);
      roads.push({ out, length });
    }
  }
  // Big roads first: they are drawn from further out. A stable sort, so the order (and the
  // samples' order, which the cover check's reply follows) is the same every bake.
  const order = roads.map((r, i) => i).sort((a, b) => roads[a].out.c - roads[b].out.c || a - b);
  if (cover && cover.hits?.length !== roads.length) throw new Error(`--cover has ${cover.hits?.length} roads, the bake ${roads.length}: made from another raw file?`);
  // The reply is in roads.json's order, not the bake's.
  if (cover) order.forEach((i, at) => {
    const r = roads[i], hits = cover.hits[at];
    if (hits.length !== samples[i].length / 3) throw new Error(`--cover road ${at} has ${hits.length} samples, the bake ${samples[i].length / 3}: made from another raw file?`);
    const h = coverRuns(hits, r.length);
    if (h.length) { r.out.h = h; for (let k = 0; k < h.length; k += 2) hiddenKm += (h[k + 1] - h[k]) / 1000; }
  });
  const lamps = [];
  for (const [a, b] of raw.lamps ?? []) {
    const lat = a / 1e5, lon = b / 1e5, h = ground(lat, lon);
    if (h === null) continue;
    const c = project(lat, lon, h + 6); // The lamp's head, 6 m up.
    lamps.push(Math.round(c.x), Math.round(c.y));
  }
  return {
    out: {
      note: `Baked by life/bake-roads.js from OpenStreetMap (ODbL, ${raw.stamp ?? "?"}${raw.asRendered ? `; the Bend North Corridor as of ${raw.asRendered}, as the render saw it` : ""}); heights from USGS 3DEP, bridges on straight decks between their ends. c: class (see classes), o: one-way, l: lanes each way, p: delta-coded camera px x, y and metres along. b: bridge runs, u: tunnel runs, h: hidden runs (the render's depth pass saw something over the road), each as metres from, to. lamps: OSM street lamps, camera px x, y.`,
      classes: CLASSES,
      roads: order.map((i) => roads[i].out),
      lamps,
    },
    samples: { note: `Every ${SAMPLE} m along each road of roads.json, in its order: camera px x, y and the depth (metres from the camera plane) the road stands at. For life/cover-depth.py.`, step: SAMPLE, roads: order.map((i) => samples[i]) },
    km, missing, bridgeKm, hiddenKm,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
  const input = arg("--in", fileURLToPath(new URL("./out/osm/roads-raw.json", import.meta.url)));
  const output = arg("--out", fileURLToPath(new URL("../site/life/roads.json", import.meta.url)));
  const coverFile = arg("--cover", null), samplesFile = arg("--samples", null);
  const cover = coverFile ? JSON.parse(readFileSync(coverFile, "utf8")) : null;
  const { out, samples, km, missing, bridgeKm, hiddenKm } = await bakeRoads(asRendered(JSON.parse(readFileSync(input, "utf8"))), { cover });
  const text = JSON.stringify(out);
  writeFileSync(output, `${text}\n`);
  if (samplesFile) writeFileSync(samplesFile, JSON.stringify(samples));
  const by = CLASSES.map((name, c) => `${name} ${out.roads.filter((r) => r.c === c).length}`).join(", ");
  console.log(`${out.roads.length} chains (${by}), ${km.toFixed(0)} km (${bridgeKm.toFixed(1)} km on bridges${cover ? `, ${hiddenKm.toFixed(1)} km hidden` : ""}), ${out.lamps.length / 2} lamps, ${(text.length / 1024).toFixed(0)} KB -> ${output}${missing ? ` (${missing} points had no 3DEP height)` : ""}`);
}
