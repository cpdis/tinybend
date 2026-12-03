// Traffic lights, roundabouts and give-way signs for the car layer: site/life/junctions.json.
// Ported from Tiny Perth's life/bake-junctions.js (2026-12-03), driving on the right.
//
//   node life/bake-junctions.js [--in life/out/osm/roads-raw.json] [--roads site/life/roads.json] [--out site/life/junctions.json]
//
// The input is the same raw OSM file life/bake-roads.js reads: its traffic_signals, give_way,
// stop and mini_roundabout nodes, and its junction=roundabout ways. roads.json is read, never
// written. Run this again after every road bake: junctions.json names roads by their place in
// roads.json, and carries a fingerprint of the file it was made for, so the browser ignores it
// (and cars drive as they did before) if they differ.
//
// 1. Heights. Perth had to search for each junction's height, because its roads stood on the
//    depth pass. Bend's stand on 3DEP bare earth (life/ground.js), so a node stands there too.
// 2. Junctions. Signal nodes within 40 m of each other are one junction. Its middle is where its
//    chains cross on the screen. Where a chain has a signal node 2-35 m before the middle, that
//    is its stop line; where it has none, one goes half the cross road's width plus 4 m short.
//    Chains that cross on a bridge (b in roads.json) don't meet.
// 3. Phases. Approaches split by bearing into two groups, across each other. Where two big roads
//    meet and one is divided, one direction of the main road keeps its green for a turn phase
//    while the other stops, as a left-turn arrow would. The cycle is 75-120 s by the biggest
//    road, the green shared by the roads' sizes, with amber (3-4 s) and 2 s all-red between.
// 4. A green wave. Along each road, biggest roads first, each junction's green starts when a car
//    that left the last one's green would arrive at 85% of the road's speed.
// 5. Roundabouts. The roundabout ways are joined into rings. OSM draws them in the direction
//    traffic goes round: anticlockwise in America. Every chain that ends or starts on a ring
//    becomes an entry or an exit. Cars entering give way to cars already on the ring.
// 6. Give-way and stop signs, and mini roundabouts. Where one sits on a chain within 25 m of
//    another chain crossing it, cars there give way to that road's cars. Where two signs face
//    each other across one crossing (an all-way stop, common in Bend), only the smaller road's
//    stays, so the two never wait for each other for ever.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { project } from "../render/camera.js";
import { SPEED } from "../site/life/traffic.js";

export { SPEED };

export const M = 111320; // Metres in a degree of latitude.
const PX = 0.293; // Ground metres per camera px across the screen.
const PY = 0.293 / Math.SQRT1_2; // Ground metres per camera px up the screen: the tilt squeezes it.
export const LANE = 3.3; // Metres, as site/life/traffic.js.
const SNAP = 8; // Metres: the most a node may be from its road.
const JOIN = 40; // Metres: signal nodes this close are one junction.
const RING_TOLERANCE = 0.25; // Metres: how far a ring's thinned line may stray from OpenStreetMap's.
const RING_SCALE = 2; // A ring's points are kept to half a camera px.
const AMBER_BIG = 4, AMBER = 3, ALL_RED = 2; // Seconds.

/** Metres between two [lat, lon] points (flat Earth: fine over a city). */
export const metresBetween = ([a, b], [c, d]) => Math.hypot((c - a) * M, (d - b) * M * Math.cos((a * Math.PI) / 180));
/** Ground metres between two camera px points at the same height. */
export const groundMetres = (ax, ay, bx, by) => Math.hypot((bx - ax) * PX, (by - ay) * PY);
const round1 = (v) => Math.round(v * 10) / 10;

/** roads.json's chains as camera px: per road a Float64Array of x, y, metres. */
export function unpackRoads(data) {
  return data.roads.map((road, index) => {
    const pts = new Float64Array(road.p.length);
    let x = 0, y = 0, m = 0;
    for (let i = 0; i < road.p.length; i += 3) {
      x += road.p[i]; y += road.p[i + 1]; m += road.p[i + 2];
      pts[i] = x; pts[i + 1] = y; pts[i + 2] = m;
    }
    return { index, c: road.c, o: road.o, l: road.l, h: road.h ?? [], b: road.b ?? [], pts, length: pts[pts.length - 1] };
  });
}

/**
 * A fingerprint of roads.json's chains, so the browser can tell that junctions.json was made for
 * the roads it has. site/life/junctions.js works it out the same way.
 */
export function roadsKey(data) {
  let sum = 0;
  for (const r of data.roads) sum = (sum + r.p.length * 31 + r.p[0] * 7 + r.p[1] * 3 + r.c * 5 + r.o * 11 + r.l * 13) % 1e9;
  return `${data.roads.length}:${sum}`;
}

/**
 * A grid of chain segments for nearest-point questions, in ground metres. Segment s of road r
 * runs from point s to s + 1.
 */
export function segmentGrid(roads, cell = 40) {
  const cells = new Map();
  const key = (i, j) => i * 1e6 + j;
  for (const road of roads) {
    const p = road.pts;
    for (let s = 0; s + 5 < p.length; s += 3) {
      const ax = p[s] * PX, ay = p[s + 1] * PY, bx = p[s + 3] * PX, by = p[s + 4] * PY;
      for (let i = Math.floor(Math.min(ax, bx) / cell); i <= Math.floor(Math.max(ax, bx) / cell); i++)
        for (let j = Math.floor(Math.min(ay, by) / cell); j <= Math.floor(Math.max(ay, by) / cell); j++) {
          const k = key(i, j);
          let list = cells.get(k);
          if (!list) cells.set(k, (list = []));
          list.push(road.index, s / 3);
        }
    }
  }
  return { cells, cell, key, roads };
}

/**
 * The nearest point on any chain to camera px (x, y), within `reach` ground metres: the road,
 * the metres along it, the distance, and where it is. `skip(road)` leaves roads out. Null if
 * none is that close.
 */
export function nearest(grid, x, y, reach = SNAP, skip = null) {
  const gx = x * PX, gy = y * PY;
  let best = null, bestD = reach;
  const { cell, cells, key, roads } = grid;
  for (let i = Math.floor((gx - reach) / cell); i <= Math.floor((gx + reach) / cell); i++)
    for (let j = Math.floor((gy - reach) / cell); j <= Math.floor((gy + reach) / cell); j++) {
      const list = cells.get(key(i, j));
      if (!list) continue;
      for (let k = 0; k < list.length; k += 2) {
        const road = roads[list[k]];
        if (skip && skip(road)) continue;
        const p = road.pts, s = list[k + 1] * 3;
        const ax = p[s] * PX, ay = p[s + 1] * PY, bx = p[s + 3] * PX, by = p[s + 4] * PY;
        const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
        const t = len2 ? Math.max(0, Math.min(1, ((gx - ax) * dx + (gy - ay) * dy) / len2)) : 0;
        const d = Math.hypot(ax + dx * t - gx, ay + dy * t - gy);
        if (d < bestD) {
          bestD = d;
          best = { road: road.index, m: p[s + 2] + (p[s + 5] - p[s + 2]) * t, d, x: p[s] + (p[s + 3] - p[s]) * t, y: p[s + 1] + (p[s + 4] - p[s + 1]) * t };
        }
      }
    }
  return best;
}

/** A road's direction of travel at some metres, as a ground bearing in radians (atan2 of ground x, y). */
export function bearingAt(road, metres) {
  const p = road.pts;
  let s = 0;
  while (s + 5 < p.length - 1 && p[s + 5] < metres) s += 3;
  return Math.atan2((p[s + 4] - p[s + 1]) * PY, (p[s + 3] - p[s]) * PX);
}

/** Camera px at some metres along a road. */
export function pointOn(road, metres) {
  const p = road.pts;
  let s = 0;
  while (s + 5 < p.length - 1 && p[s + 5] < metres) s += 3;
  const t = p[s + 5] > p[s + 2] ? Math.max(0, Math.min(1, (metres - p[s + 2]) / (p[s + 5] - p[s + 2]))) : 0;
  return { x: p[s] + (p[s + 3] - p[s]) * t, y: p[s + 1] + (p[s + 4] - p[s + 1]) * t };
}

/** Whether some metres fall within `pad` of one of a road's runs ([from, to, from, to, ...]). */
export const onRuns = (runs, m, pad = 0) => { for (let k = 0; k < runs.length; k += 2) if (m >= runs[k] - pad && m <= runs[k + 1] + pad) return true; return false; };

/**
 * Where two chains meet on the screen: every crossing of two different chains, and every chain
 * end within 4 m of another chain (a T, or a road changing class at a junction). Motorways have
 * no level junctions and are left out. Each is { x, y, a, am, b, bm }: camera px, and each road
 * with the metres along it.
 */
export function crossings(roads, grid) {
  const out = [];
  const seen = new Set();
  const { cells } = grid;
  for (const list of cells.values()) {
    for (let i = 0; i < list.length; i += 2) for (let j = i + 2; j < list.length; j += 2) {
      const ra = list[i], rb = list[j];
      if (ra === rb || roads[ra].c === 0 || roads[rb].c === 0) continue;
      const sa = list[i + 1] * 3, sb = list[j + 1] * 3;
      const key = ra < rb ? `${ra}:${sa}:${rb}:${sb}` : `${rb}:${sb}:${ra}:${sa}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const p = roads[ra].pts, q = roads[rb].pts;
      const ax = p[sa], ay = p[sa + 1], bx = p[sa + 3], by = p[sa + 4];
      const cx = q[sb], cy = q[sb + 1], dx = q[sb + 3], dy = q[sb + 4];
      const den = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
      if (!den) continue;
      const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / den;
      const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / den;
      if (t < 0 || t > 1 || u < 0 || u > 1) continue;
      const am = p[sa + 2] + (p[sa + 5] - p[sa + 2]) * t, bm = q[sb + 2] + (q[sb + 5] - q[sb + 2]) * u;
      // One over the other on a bridge: they cross on the screen, not on the ground.
      if (onRuns(roads[ra].b, am, 2) || onRuns(roads[rb].b, bm, 2)) continue;
      out.push({ x: ax + (bx - ax) * t, y: ay + (by - ay) * t, a: ra, am, b: rb, bm });
    }
  }
  for (const road of roads) {
    if (road.c === 0) continue;
    for (const end of [0, road.pts.length - 3]) {
      const hit = nearest(grid, road.pts[end], road.pts[end + 1], 4, (r) => r.index === road.index || r.c === 0);
      if (hit) out.push({ x: hit.x, y: hit.y, a: road.index, am: road.pts[end + 2], b: hit.road, bm: hit.m });
    }
  }
  return out;
}

/** A grid of points (anything with x, y in camera px) for finding those near a place. */
export function pointGrid(points, cell = 40) {
  const cells = new Map();
  const key = (i, j) => i * 1e6 + j;
  for (const p of points) {
    const k = key(Math.floor((p.x * PX) / cell), Math.floor((p.y * PY) / cell));
    (cells.get(k) ?? cells.set(k, []).get(k)).push(p);
  }
  return {
    /** Points within `reach` ground metres of camera px (x, y), nearest first, each with its distance d. */
    near(x, y, reach) {
      const gx = x * PX, gy = y * PY, out = [];
      for (let i = Math.floor((gx - reach) / cell); i <= Math.floor((gx + reach) / cell); i++)
        for (let j = Math.floor((gy - reach) / cell); j <= Math.floor((gy + reach) / cell); j++)
          for (const p of cells.get(key(i, j)) ?? []) {
            const d = Math.hypot(p.x * PX - gx, p.y * PY - gy);
            if (d <= reach) out.push({ p, d });
          }
      return out.sort((a, b) => a.d - b.d);
    },
  };
}

/** Where a point lands at height 0, and how far each metre of height moves it (camera px). */
export function landing(lat, lon) {
  const a = project(lat, lon, 0), b = project(lat, lon, 10);
  return { x: a.x, y: a.y, dx: (b.x - a.x) / 10, dy: (b.y - a.y) / 10 };
}
const at = (n, h) => [n.x + n.dx * h, n.y + n.dy * h];
/** Camera px of a point standing on the ground. */
const onGround = (ground, lat, lon) => { const p = project(lat, lon, ground(lat, lon) ?? 1100); return [p.x, p.y]; };

/**
 * Groups points ([lat, lon]) that lie within `within` metres of another in the group (single
 * linkage). Returns arrays of indices.
 */
export function cluster(points, within = JOIN) {
  const parent = points.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const cells = new Map();
  const cellOf = ([lat, lon]) => [Math.floor((lat * M) / within), Math.floor((lon * M * Math.cos((lat * Math.PI) / 180)) / within)];
  points.forEach((p, i) => {
    const [a, b] = cellOf(p);
    for (let da = -1; da <= 1; da++) for (let db = -1; db <= 1; db++)
      for (const j of cells.get(`${a + da},${b + db}`) ?? []) if (metresBetween(p, points[j]) <= within) parent[find(i)] = find(j);
    const k = `${a},${b}`;
    (cells.get(k) ?? cells.set(k, []).get(k)).push(i);
  });
  const groups = new Map();
  points.forEach((_, i) => { const r = find(i); (groups.get(r) ?? groups.set(r, []).get(r)).push(i); });
  return [...groups.values()];
}

// --- Signalised junctions ----------------------------------------------------------------------

/** A road's width in metres: its lanes each way, both ways unless it is one carriageway of a divided road. */
const widthOf = (road) => road.l * LANE * (road.o ? 1 : 2);

/**
 * One junction's approaches: for each chain through it and each direction that drives into it,
 * the stop line's metres and the bearing of travel there.
 *
 * `hits` are the group's nodes snapped to chains ({ road, m }); `near` the crossings near its
 * middle. Returns { roads, approaches, centre } or null.
 */
export function approachesOf(roads, hits, near, middle) {
  const inside = new Set(hits.map((h) => h.road));
  for (const { p } of near) { inside.add(p.a); inside.add(p.b); }
  const approaches = [];
  for (const r of inside) {
    const road = roads[r];
    if (road.c === 0) continue;
    const crossAll = near.filter(({ p }) => (p.a === r && inside.has(p.b)) || (p.b === r && inside.has(p.a))).map(({ p }) => (p.a === r ? { m: p.am, other: roads[p.b] } : { m: p.bm, other: roads[p.a] }));
    const mineAll = hits.filter((h) => h.road === r).map((h) => h.m);
    // A chain can pass through one junction twice: the road bake joins both carriageways of a
    // divided road into one chain, out along one and back along the other. Each pass is its own
    // approach: the crossings and nodes on the chain, split where they are 80 m apart along it.
    const marks = [...crossAll.map((c) => c.m), ...mineAll].sort((a, b) => a - b);
    const passes = [];
    for (const m of marks) if (passes.length && m - passes.at(-1)[1] <= 80) passes.at(-1)[1] = m; else passes.push([m, m]);
    for (const [from, to] of passes) {
      const cross = crossAll.filter((c) => c.m >= from && c.m <= to);
      const mine = mineAll.filter((m) => m >= from && m <= to);
      // Where this road is in the junction: from its first to its last crossing with the others.
      let lo, hi, loOther = null, hiOther = null;
      if (cross.length) {
        cross.sort((a, b) => a.m - b.m);
        // A road through two junctions in one group: keep the crossings near the middle.
        const mid = cross.reduce((s, c) => s + c.m, 0) / cross.length;
        const kept = cross.filter((c) => Math.abs(c.m - mid) < 40);
        const use = kept.length ? kept : cross;
        lo = use[0].m; hi = use.at(-1).m; loOther = use[0].other; hiOther = use.at(-1).other;
      } else if (mine.length) {
        lo = hi = mine.reduce((s, m) => s + m, 0) / mine.length;
      } else continue;
      for (const dir of road.o ? [1] : [1, -1]) {
        const other = dir > 0 ? loOther : hiOther;
        const setback = other ? widthOf(other) / 2 + 4 : 3;
        let stop = null, fromNode = false;
        if (dir > 0) {
          const before = mine.filter((m) => m <= lo - 2 && m >= lo - 35);
          if (before.length) { stop = Math.max(...before); fromNode = true; }
          else if (!cross.length && mine.length === 1 && !road.o) stop = lo - setback;
          else if (cross.length) stop = lo - setback;
          else if (mine.length) stop = Math.min(...mine) <= lo ? Math.min(...mine) : null;
        } else {
          const after = mine.filter((m) => m >= hi + 2 && m <= hi + 35);
          if (after.length) { stop = Math.min(...after); fromNode = true; }
          else if (!cross.length && mine.length === 1) stop = hi + setback;
          else if (cross.length) stop = hi + setback;
          else if (mine.length) stop = Math.max(...mine) >= hi ? Math.max(...mine) : null;
        }
        // An approach needs road behind its stop line, or there is nothing to queue on.
        if (stop === null || (dir > 0 ? stop < 20 : stop > road.length - 20)) continue;
        const bearing = bearingAt(road, stop) + (dir > 0 ? 0 : Math.PI);
        approaches.push({ road: r, dir, m: stop, bearing, c: road.c, lanes: road.l, oneway: road.o, fromNode, crossed: cross.length > 0, pass: from });
      }
    }
  }
  if (!approaches.length) return null;
  return { roads: inside, approaches, centre: middle };
}

/** The angle between two bearings as axes (0 to pi/2: a road and its reverse are one axis). */
const axisGap = (a, b) => { const d = Math.abs((((a - b) % Math.PI) + Math.PI) % Math.PI); return Math.min(d, Math.PI - d); };
const angleGap = (a, b) => { const d = Math.abs((((a - b) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)); return Math.min(d, 2 * Math.PI - d); };

/**
 * Splits a junction's approaches into phase groups and times them. Group 0 is the main road's
 * axis, group 1 across it; a big junction's group 2 is the main road's other direction, which
 * stops early for a turn phase. Returns { cycle, amber, groups: [[start, green], ...] } and sets
 * each approach's group.
 */
export function phasePlan(approaches, { ramp = false, cycle: forced = null } = {}) {
  const major = approaches.reduce((a, b) => (b.c < a.c || (b.c === a.c && b.lanes > a.lanes) ? b : a));
  for (const a of approaches) a.group = axisGap(a.bearing, major.bearing) < Math.PI / 4 ? 0 : 1;
  const big = Math.min(...approaches.map((a) => a.c));
  const amber = SPEED[big] >= 16 ? AMBER_BIG : AMBER;
  const lost = amber + ALL_RED;
  if (ramp) {
    // A freeway on-ramp's meter: a car or two each few seconds.
    for (const a of approaches) a.group = 0;
    return { cycle: 12, amber: 1, groups: [[0, 3], [3 + 1 + ALL_RED, 12 - 3 - 1 - 2 * ALL_RED]] };
  }
  const across = approaches.filter((a) => a.group === 1);
  const main = approaches.filter((a) => a.group === 0);
  const weight = (list) => (list.length ? Math.max(...list.map((a) => [5, 4.2, 3.4, 2.6, 2, 2.2, 1.6][a.c] * (1 + 0.15 * (Math.min(a.lanes, 3) - 1)))) : 1.3);
  const crossed = approaches.some((a) => a.crossed);
  const cycle = forced ?? (crossed ? [120, 120, 110, 90, 75, 90, 75][big] : across.length ? [110, 110, 100, 90, 75, 90, 75][big] : 80);
  // A turn phase: two big roads, and the main one divided (a carriageway each way, not one
  // one-way street).
  const divided = major.oneway && main.some((a) => a.oneway && angleGap(a.bearing, major.bearing) > Math.PI / 2);
  const turn = across.length > 0 && divided && Math.max(...main.map((a) => a.c)) <= 2 && Math.min(...across.map((a) => a.c)) <= 2;
  if (turn) for (const a of main) if (angleGap(a.bearing, major.bearing) > Math.PI / 2) a.group = 2;
  const phases = turn ? 3 : 2;
  const T = turn ? 12 : 0;
  const G = cycle - phases * lost - T;
  const w0 = weight(main), w1 = across.length ? weight(across) : 1.3;
  let g1 = across.length ? Math.max(12, (G * w1) / (w0 + w1)) : Math.min(30, Math.max(18, (G * w1) / (w0 + w1)));
  let g0 = G - g1;
  if (g0 < 14) { g0 = 14; g1 = G - g0; }
  if (turn) {
    // Group 0 keeps its green through the turn phase; group 2 stops when it starts.
    const groups = [[0, round1(g0 + lost + T)], [round1(g0 + lost + T + lost), round1(g1)], [0, round1(g0)]];
    return { cycle, amber, groups };
  }
  return { cycle, amber, groups: [[0, round1(g0)], [round1(g0 + lost), round1(g1)]] };
}

/** The state of a phase group at some seconds: 0 green, 1 amber, 2 red. site/life/junctions.js has the same. */
export function signalState(junction, group, seconds) {
  const { cycle, offset, amber, groups } = junction;
  const [start, green] = groups[group];
  const into = (((seconds + offset - start) % cycle) + cycle) % cycle;
  return into < green ? 0 : into < green + amber ? 1 : 2;
}

/**
 * Offsets for a green wave. Roads are taken biggest first, then longest. Along each, the first
 * junction already timed (or the first junction) anchors it, and each one after starts its
 * green for this road when a car that left the one before on green arrives, at 85% of the
 * road's speed; each one before, that much earlier. A junction keeps the first offset it gets.
 * A wave only holds if the lights along it share one cycle, so with `replan(j, cycle)` each
 * junction a road times is first re-timed to the road's cycle: the anchor's, or the longest
 * along it. `junctions` are { cycle, groups, offset?, ramp? }; `onRoad` is per road a list of
 * { j, m, group }.
 */
export function greenWave(junctions, onRoad, roads, hash = (j) => (j * 37.7) % 1, replan = null) {
  const order = onRoad.map((list, r) => r).filter((r) => onRoad[r].length > 1).sort((a, b) => roads[a].c - roads[b].c || roads[b].length - roads[a].length);
  const fixed = new Set();
  const start = (x) => junctions[x.j].groups[x.group][0];
  const mod = (v, c) => ((v % c) + c) % c;
  for (const r of order) {
    const list = [...onRoad[r]].sort((a, b) => a.m - b.m);
    let anchor = list.findIndex((x) => fixed.has(x.j));
    const C = anchor >= 0 ? junctions[list[anchor].j].cycle : Math.max(...list.map((x) => (junctions[x.j].ramp ? 0 : junctions[x.j].cycle)));
    const fit = (x) => { if (replan && !junctions[x.j].ramp && junctions[x.j].cycle !== C) replan(x.j, C); };
    if (anchor < 0) {
      anchor = 0;
      fit(list[0]);
      const j = junctions[list[0].j];
      j.offset = round1(hash(list[0].j) * j.cycle);
      fixed.add(list[0].j);
    }
    const travel = (a, b) => Math.abs(b.m - a.m) / (0.85 * SPEED[roads[r].c]);
    for (let i = anchor + 1; i < list.length; i++) {
      const x = list[i], prev = list[i - 1];
      if (fixed.has(x.j) || x.j === prev.j) continue;
      fit(x);
      const j = junctions[x.j];
      j.offset = round1(mod(start(x) - start(prev) + junctions[prev.j].offset - travel(prev, x), j.cycle));
      fixed.add(x.j);
    }
    for (let i = anchor - 1; i >= 0; i--) {
      const x = list[i], next = list[i + 1];
      if (fixed.has(x.j) || x.j === next.j) continue;
      fit(x);
      const j = junctions[x.j];
      j.offset = round1(mod(start(x) - start(next) + junctions[next.j].offset + travel(x, next), j.cycle));
      fixed.add(x.j);
    }
  }
  junctions.forEach((j, i) => { if (!fixed.has(i)) j.offset = round1(hash(i) * j.cycle); });
}

// --- Roundabouts -------------------------------------------------------------------------------

/** Joins roundabout ways ({ geometry: [{ lat, lon }], tags }) into closed rings of [lat, lon], each with its ways' tags. */
export function rings(ways) {
  const key = (g) => `${g.lat.toFixed(5)},${g.lon.toFixed(5)}`;
  const byStart = new Map();
  for (const w of ways) byStart.set(key(w.geometry[0]), [...(byStart.get(key(w.geometry[0])) ?? []), w]);
  const used = new Set(), out = [];
  for (const w of ways) {
    if (used.has(w)) continue;
    used.add(w);
    const line = w.geometry.map((g) => [g.lat, g.lon]), tags = [w.tags];
    const first = key(w.geometry[0]);
    let last = key(w.geometry.at(-1)), closed = first === last;
    while (!closed) {
      const next = (byStart.get(last) ?? []).find((o) => !used.has(o));
      if (!next) break;
      used.add(next);
      line.push(...next.geometry.slice(1).map((g) => [g.lat, g.lon]));
      tags.push(next.tags);
      last = key(next.geometry.at(-1));
      closed = first === last;
    }
    if (closed && line.length >= 4) out.push({ line, tags });
  }
  return out;
}

/**
 * Places a ring on the ground (the median of bare earth round it) and finds the chain ends on
 * it. Returns { h, points: [[x, y, metres]], links: [{ road, end, m }] } or null if fewer than
 * two chains meet it.
 */
export function placeRing(ring, ends, ground) {
  const hs = ring.line.map(([lat, lon]) => ground(lat, lon)).filter((v) => v !== null).sort((a, b) => a - b);
  const h = hs.length ? hs[hs.length >> 1] : 1100;
  const lands = simplify(ring.line.map(([lat, lon]) => landing(lat, lon)), RING_TOLERANCE);
  const centre = landing(ring.line.reduce((s, p) => s + p[0], 0) / ring.line.length, ring.line.reduce((s, p) => s + p[1], 0) / ring.line.length);
  let radius = 0;
  for (const p of lands) radius = Math.max(radius, groundMetres(...at(p, h), ...at(centre, h)));
  // The line as junctions.json keeps it (to half a camera px), with metres round it as the
  // browser works them out from that, so the links' metres agree with the browser's.
  const points = [];
  let metres = 0;
  for (const p of lands) {
    const [x, y] = at(p, h).map((v) => Math.round(v * RING_SCALE) / RING_SCALE);
    if (points.length) metres += groundMetres(points.at(-1)[0], points.at(-1)[1], x, y);
    points.push([x, y, metres]);
  }
  const links = [];
  for (const { p } of ends.near(...at(centre, h), radius + 12)) {
    const m = alongRing(points, p.x, p.y);
    if (m === null) continue;
    const on = pointOnRing(points, m);
    if (groundMetres(on[0], on[1], p.x, p.y) < 6) links.push({ road: p.road, end: p.end, m });
  }
  if (new Set(links.map((l) => l.road)).size < 2) return null;
  return { h, points, links };
}

/** Camera px some metres round a ring's points. */
function pointOnRing(points, m) {
  for (let i = 1; i < points.length; i++) {
    const [ax, ay, am] = points[i - 1], [bx, by, bm] = points[i];
    if (m <= bm || i === points.length - 1) { const t = bm > am ? Math.max(0, Math.min(1, (m - am) / (bm - am))) : 0; return [ax + (bx - ax) * t, ay + (by - ay) * t]; }
  }
  return [points[0][0], points[0][1]];
}

/** How far round a ring's points ([x, y, metres]) the nearest spot to x, y is, in metres. */
export function alongRing(points, x, y) {
  let best = Infinity, m = null;
  for (let i = 1; i < points.length; i++) {
    const [ax, ay, am] = points[i - 1], [bx, by, bm] = points[i];
    const gx = (bx - ax) * PX, gy = (by - ay) * PY, len2 = gx * gx + gy * gy;
    const t = len2 ? Math.max(0, Math.min(1, ((x - ax) * PX * gx + (y - ay) * PY * gy) / len2)) : 0;
    const d = groundMetres(ax + (bx - ax) * t, ay + (by - ay) * t, x, y);
    if (d < best) { best = d; m = am + (bm - am) * t; }
  }
  return m;
}

/**
 * Drops the points of a line that sit within `tolerance` metres of the line without them
 * (Douglas and Peucker's way), keeping both ends. Points have camera px x and y.
 */
export function simplify(points, tolerance) {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const span = [[0, points.length - 1]];
  while (span.length) {
    const [a, b] = span.pop();
    const ax = points[a].x * PX, ay = points[a].y * PY, bx = points[b].x * PX, by = points[b].y * PY;
    const gx = bx - ax, gy = by - ay, len2 = gx * gx + gy * gy;
    let far = -1, most = tolerance;
    for (let i = a + 1; i < b; i++) {
      const px = points[i].x * PX, py = points[i].y * PY;
      const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * gx + (py - ay) * gy) / len2)) : 0;
      const d = Math.hypot(px - ax - gx * t, py - ay - gy * t);
      if (d > most) { most = d; far = i; }
    }
    if (far < 0) continue;
    keep[far] = 1;
    span.push([a, far], [far, b]);
  }
  return points.filter((_, i) => keep[i]);
}

/**
 * A ring's points as delta-coded integers of x and y in half camera px. The browser works the
 * metres round it out again (site/life/junctions.js), as placeRing did.
 */
export function packFine(points) {
  const out = [];
  let px = 0, py = 0;
  for (const [x, y] of points) {
    const ix = Math.round(x * RING_SCALE), iy = Math.round(y * RING_SCALE);
    out.push(ix - px, iy - py);
    px = ix; py = iy;
  }
  return out;
}

// --- Give-way points ---------------------------------------------------------------------------

/**
 * A give-way or stop sign on a chain near a crossing with another: the chain's cars there give
 * way to the other road's. `hit` is the node snapped to its chain. Returns { road, dir, m, other,
 * otherM } or null.
 */
export function giveWayAt(roads, hit, crossingsNear, mini = false) {
  const road = roads[hit.road];
  const xs = crossingsNear.near(hit.x, hit.y, 25).map(({ p }) => p).filter((p) => p.a === hit.road || p.b === hit.road);
  if (!xs.length) return null;
  const x = xs[0];
  const mine = x.a === hit.road ? x.am : x.bm, other = x.a === hit.road ? x.b : x.a, otherM = x.a === hit.road ? x.bm : x.am;
  const width = widthOf(roads[other]) / 2 + 2.5;
  if (mini || Math.abs(mine - hit.m) < 3) {
    // At the crossing itself (a mini roundabout, or a sign mapped on the junction's node): the
    // smaller road gives way, both directions.
    const minor = road.c > roads[other].c || (road.c === roads[other].c && road.l <= roads[other].l) ? hit.road : other;
    const major = minor === hit.road ? other : hit.road;
    const mm = minor === hit.road ? mine : otherM, MM = minor === hit.road ? otherM : mine;
    return (roads[minor].o ? [1] : [1, -1]).map((dir) => ({ road: minor, dir, m: mm - dir * width, other: major, otherM: MM })).filter((g) => g.m > 20 && g.m < roads[minor].length - 20);
  }
  const dir = hit.m < mine ? 1 : -1;
  if (dir < 0 && road.o) return null;
  return [{ road: hit.road, dir, m: hit.m, other, otherM }];
}

// --- The bake ----------------------------------------------------------------------------------

/**
 * The raw OSM file's nodes and roundabout ways in the shape the bake reads: nodes as { lat, lon,
 * tags: { highway, direction } }, ways as { tags, geometry: [{ lat, lon }] }.
 */
export function fromRaw(raw) {
  const nodes = (raw.nodes ?? []).map(([id, la, lo, highway, direction]) => ({ type: "node", id, lat: la / 1e5, lon: lo / 1e5, tags: { highway, direction } }));
  const ways = [];
  for (const [id, highway, oneway, lanes, , , name, junction, deltas] of raw.ways) {
    if (!/^(roundabout|circular)$/.test(junction ?? "")) continue;
    const geometry = [];
    let a = 0, b = 0;
    for (let i = 0; i < deltas.length; i += 2) { a += deltas[i]; b += deltas[i + 1]; geometry.push({ lat: a / 1e5, lon: b / 1e5 }); }
    ways.push({ type: "way", id, tags: { highway, junction, lanes, name }, geometry });
  }
  return { elements: [...nodes, ...ways] };
}

export function bake(osm, roadsData, ground, log = () => {}) {
  const roads = unpackRoads(roadsData);
  const grid = segmentGrid(roads);
  const xs = crossings(roads, grid);
  const xsNear = pointGrid(xs);
  const noMotorway = (r) => r.c === 0;
  log(`roads: ${roads.length} chains, ${xs.length} crossings and ends`);

  // Signals, grouped into junctions, each node where it stands on bare earth.
  const nodes = osm.elements.filter((e) => e.type === "node");
  const signals = nodes.filter((e) => e.tags?.highway === "traffic_signals");
  const solved = cluster(signals.map((s) => [s.lat, s.lon])).map((idx) => {
    const lat = idx.reduce((s, i) => s + signals[i].lat, 0) / idx.length, lon = idx.reduce((s, i) => s + signals[i].lon, 0) / idx.length;
    return { lat, lon, middle: onGround(ground, lat, lon), nodes: idx.map((i) => ({ at: onGround(ground, signals[i].lat, signals[i].lon), tags: signals[i].tags })) };
  });
  log(`signals: ${signals.length} nodes in ${solved.length} groups`);

  const junctions = [], approachesBy = [], stops = [], centres = [], onRoad = roads.map(() => []);
  let fromNodes = 0, placed = 0, unplaced = 0;
  for (const g of solved) {
    const hits = g.nodes.map((n) => nearest(grid, ...n.at, SNAP, noMotorway)).filter(Boolean);
    const [mx, my] = g.middle;
    const near = xsNear.near(mx, my, 25).filter(({ p }) => hits.some((h) => h.road === p.a || h.road === p.b) || !hits.length);
    if (!hits.length && !near.length) { unplaced++; continue; }
    const found = approachesOf(roads, hits, near, { x: mx, y: my });
    if (!found) { unplaced++; continue; }
    const ramp = g.nodes.some((n) => n.tags?.traffic_signals === "ramp_meter");
    const plan = phasePlan(found.approaches, { ramp });
    const j = junctions.length;
    junctions.push({ ...plan, offset: 0, ramp });
    approachesBy.push(found.approaches);
    centres.push(mx, my);
    placed++;
    for (const a of found.approaches) {
      stops.push({ road: a.road, dir: a.dir, m: a.m, j, group: a.group });
      if (a.fromNode) fromNodes++;
    }
    // For the green wave: where this junction is on each road, and which group drives it.
    for (const r of found.roads) for (const pass of new Set(found.approaches.filter((a) => a.road === r).map((a) => a.pass))) {
      const mine = found.approaches.filter((a) => a.road === r && a.pass === pass);
      const forward = mine.find((a) => a.dir > 0) ?? mine[0];
      onRoad[r].push({ j, m: mine.reduce((s, a) => s + a.m, 0) / mine.length, group: forward.group });
    }
  }
  greenWave(junctions, onRoad, roads, undefined, (j, cycle) => Object.assign(junctions[j], phasePlan(approachesBy[j], { cycle })));
  log(`junctions: ${placed} placed (${unplaced} groups off the car roads), ${stops.length} stop lines, ${fromNodes} of them at a signal node`);

  // Roundabouts.
  const ends = [];
  for (const road of roads) if (road.c !== 0) {
    ends.push({ x: road.pts[0], y: road.pts[1], road: road.index, end: 0 });
    ends.push({ x: road.pts[road.pts.length - 3], y: road.pts[road.pts.length - 2], road: road.index, end: 1 });
  }
  const endsNear = pointGrid(ends);
  const ringWays = osm.elements.filter((e) => e.type === "way" && /^(roundabout|circular)$/.test(e.tags?.junction ?? "") && e.geometry?.length && !/^(proposed|construction)$/.test(e.tags.highway ?? ""));
  const ringsOut = [], links = [];
  let ringLinks = 0;
  for (const ring of rings(ringWays)) {
    const placedRing = placeRing(ring, endsNear, ground);
    if (!placedRing) continue;
    const r = ringsOut.length;
    const cls = Math.min(...placedRing.links.map((l) => roads[l.road].c));
    const tagged = Math.max(0, ...ring.tags.map((t) => Number.parseInt(t.lanes, 10) || 0));
    const lanes = Math.min(2, tagged || (Math.max(...placedRing.links.map((l) => roads[l.road].l)) >= 2 && cls <= 2 ? 2 : 1));
    ringsOut.push({ c: cls, l: lanes, p: packFine(placedRing.points) });
    for (const l of placedRing.links) { links.push(r, round1(l.m), l.road, l.end); ringLinks++; }
  }
  log(`roundabouts: ${ringsOut.length} rings meet the car roads, with ${ringLinks} entries and exits`);

  // Give-way and stop signs, and mini roundabouts.
  const nearSignal = pointGrid(junctions.map((_, j) => ({ x: centres[j * 2], y: centres[j * 2 + 1] })));
  const giveWays = [];
  const seen = new Set();
  for (const node of nodes) {
    const kind = node.tags?.highway;
    if (kind !== "give_way" && kind !== "stop" && kind !== "mini_roundabout") continue;
    const hit = nearest(grid, ...onGround(ground, node.lat, node.lon), 5, noMotorway);
    if (!hit) continue;
    if (nearSignal.near(hit.x, hit.y, 40).length || endsNear.near(hit.x, hit.y, 12).length) continue;
    for (const g of giveWayAt(roads, hit, xsNear, kind === "mini_roundabout") ?? []) {
      const key = `${g.road}:${g.dir}:${g.other}:${Math.round(g.otherM / 20)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      giveWays.push(g);
    }
  }
  // Two signs facing each other across one crossing (an all-way stop) would wait for each
  // other for ever: only the smaller road's stays.
  const keep = giveWays.filter((g) => !giveWays.some((o) => o.road === g.other && o.other === g.road && Math.abs(o.otherM - g.m) < 30 && (roads[o.road].c > roads[g.road].c || (roads[o.road].c === roads[g.road].c && o.road > g.road))));
  log(`give-way and stop signs: ${keep.length} on the car roads`);

  const flat = (list, fields) => list.flatMap((x) => fields.map((f) => (typeof x[f] === "number" && !Number.isInteger(x[f]) ? round1(x[f]) : x[f])));
  return {
    note: "Baked by life/bake-junctions.js (ported from Tiny Perth) from OpenStreetMap (ODbL) signals, signs and roundabouts, on the chains of roads.json. junctions: cycle, offset, amber, then start and green seconds for phase groups 0, 1 and 2 (green 0: no group 2). stops: road, dir, metres, junction, group. giveWays: road, dir, metres, other road, its metres. rings: c (class), l (lanes), p (x, y in half camera px, delta-coded; metres round are worked out from them). links: ring, metres round it, road, end (0 its start, 1 its end).",
    roads: roadsKey(roadsData),
    junctions: junctions.flatMap((j) => [j.cycle, j.offset, j.amber, ...j.groups[0], ...j.groups[1], ...(j.groups[2] ?? [0, 0])]),
    stops: flat(stops, ["road", "dir", "m", "j", "group"]),
    giveWays: flat(keep, ["road", "dir", "m", "other", "otherM"]),
    rings: ringsOut,
    links,
  };
}

async function main() {
  const arg = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
  const input = arg("--in", fileURLToPath(new URL("./out/osm/roads-raw.json", import.meta.url)));
  const roadsFile = arg("--roads", fileURLToPath(new URL("../site/life/roads.json", import.meta.url)));
  const outFile = arg("--out", fileURLToPath(new URL("../site/life/junctions.json", import.meta.url)));
  const started = Date.now();
  const { bareEarth } = await import("./ground.js");
  const out = bake(fromRaw((await import("./bake-roads.js")).asRendered(JSON.parse(readFileSync(input, "utf8")))), JSON.parse(readFileSync(roadsFile, "utf8")), await bareEarth(), console.log);
  const text = JSON.stringify(out);
  writeFileSync(outFile, `${text}\n`);
  console.log(`${outFile}: ${(text.length / 1024).toFixed(0)} KB in ${((Date.now() - started) / 1000).toFixed(1)} s`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
