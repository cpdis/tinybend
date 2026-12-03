// Traffic lights and roundabouts: the junction bake (life/bake-junctions.js), the browser's
// reading of it (site/life/junctions.js) and the cars that obey it (site/life/traffic.js).
// Ported from Tiny Perth's tests/test_junctions.mjs (2026-12-03).
//
//   node tests/test_junctions.mjs
import { readFileSync } from "node:fs";
import * as bake from "../life/bake-junctions.js";
import { readJunctions, makeControl, signalState, roadsKey, unpackFine, GO, AMBER, STOP, OFF, SIGNAL, GIVE_WAY, ENTRY } from "../site/life/junctions.js";
import { stepControlled, pointAt } from "../site/life/traffic.js";

const assert = (c, m) => { if (!c) throw new Error(m); };
const near = (a, b, within) => Math.abs(a - b) <= within;
const PX = 0.293, PY = 0.293 / Math.SQRT1_2;

// --- What ships -----------------------------------------------------------------------------------

// junctions.json names roads by their place in roads.json, so it must have been baked for this
// roads.json: after a road bake, snap or clip, run life/bake-junctions.js again.
const roads = JSON.parse(readFileSync(new URL("../site/life/roads.json", import.meta.url), "utf8"));
const shipped = JSON.parse(readFileSync(new URL("../site/life/junctions.json", import.meta.url), "utf8"));
assert(bake.roadsKey(roads) === roadsKey(roads), "the bake and the browser fingerprint roads.json the same way");
assert(shipped.roads === roadsKey(roads), "site/life/junctions.json is for another roads.json: run node life/bake-junctions.js again");
const plan = readJunctions(shipped, roads);
assert(plan && plan.J > 20 && plan.rings.length > 40 && plan.signalCount > 60, `the shipped plan reads: ${plan && JSON.stringify({ J: plan.J, rings: plan.rings.length, signals: plan.signalCount })}`);
for (const [key, list] of plan.stops) {
  for (let q = 1; q < list.n; q++) assert(list.u[q] >= list.u[q - 1], `road direction ${key}: stop lines in order of travel`);
  for (let q = 0; q < list.n; q++) assert(list.u[q] >= 0 && list.u[q] <= roadLength(roads.roads[key >> 1]) + 0.1, `road direction ${key}: stop line on the road`);
}
// No light shows green (or amber) to two phase groups at once.
for (let j = 0; j < plan.J; j++) for (let t = 0; t < plan.cycle[j]; t += 0.5) {
  const lit = [0, 1, 2].filter((g) => plan.green[j * 3 + g] > 0 && signalState(plan.cycle[j], plan.offset[j], plan.amber[j], plan.start[j * 3 + g], plan.green[j * 3 + g], t) !== STOP);
  const clash = lit.includes(1) && (lit.includes(0) || lit.includes(2));
  assert(!clash, `junction ${j} at ${t} s: groups ${lit} lit together`);
}
// A ring's metres round, as the browser works them out, are the bake's: its entries and exits sit on it.
for (const ring of plan.rings) {
  assert(ring.length > 10 && ring.length < 2000, `ring ${ring.index} is ${ring.length} m round`);
  for (const e of [...ring.entries, ...ring.exits]) assert(e.m >= 0 && e.m <= ring.length + 0.2, `ring ${ring.index}: a link ${e.m} m round a ${ring.length} m ring`);
}

function roadLength(road) { let m = 0; for (let i = 2; i < road.p.length; i += 3) m += road.p[i]; return m; }

// --- A made-up crossing ---------------------------------------------------------------------------

// Two roads crossing, drawn as the road bake would draw them on flat ground 1,100 m above the
// ellipsoid: a two-lane primary road east, a secondary road north. OSM-style signal nodes sit
// on each approach at its stop line, and a pedestrian light stands alone 300 m east.
const H = 1100, LAT = 44.058, LON = -121.315;
const flat = () => H;
const dLat = (m) => m / bake.M, dLon = (m) => m / (bake.M * Math.cos((LAT * Math.PI) / 180));
function chain(line, c, o, l) {
  const p = [];
  let px = 0, py = 0, pm = 0, m = 0, last = null;
  for (const [lat, lon] of line) {
    const n = bake.landing(lat, lon), x = n.x + n.dx * H, y = n.y + n.dy * H;
    if (last) m += Math.hypot((x - last[0]) * PX, (y - last[1]) * PY);
    last = [x, y];
    const ix = Math.round(x), iy = Math.round(y), im = Math.round(m);
    p.push(ix - px, iy - py, im - pm);
    px = ix; py = iy; pm = im;
  }
  return { c, o, l, p, h: [] };
}
const steps = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
const east = chain(steps(80, (t) => [LAT, LON + dLon(-400 + 800 * t)]), 2, 0, 2);
const north = chain(steps(80, (t) => [LAT + dLat(-400 + 800 * t), LON]), 3, 0, 1);
const made = { classes: roads.classes, roads: [east, north] };
const node = (id, lat, lon, tags = { highway: "traffic_signals" }) => ({ type: "node", id, lat, lon, tags });
const osm = {
  elements: [
    node(1, LAT, LON + dLon(-25)), node(2, LAT, LON + dLon(25)),
    node(3, LAT + dLat(-20), LON), node(4, LAT + dLat(20), LON),
    node(5, LAT, LON + dLon(300)),
  ],
};

// Grouping: the four approach nodes are one junction (each within 40 m of another), the
// pedestrian light another.
const groups = bake.cluster(osm.elements.map((e) => [e.lat, e.lon]));
assert(groups.length === 2 && groups.some((g) => g.length === 4) && groups.some((g) => g.length === 1 && g[0] === 4), `two junctions: ${JSON.stringify(groups)}`);

// Snapping: a node lands on its chain from a few metres off it, and not from far off.
const madeRoads = bake.unpackRoads(made);
const grid = bake.segmentGrid(madeRoads);
const at = (lat, lon, h = H) => { const n = bake.landing(lat, lon); return [n.x + n.dx * h, n.y + n.dy * h]; };
const hit = bake.nearest(grid, ...at(LAT + dLat(3), LON + dLon(-150)));
assert(hit && hit.road === 0 && near(hit.d, 3, 0.5) && near(hit.m, 250, 2), `a node 3 m off the east road snaps to it at 250 m: ${JSON.stringify(hit)}`);
assert(bake.nearest(grid, ...at(LAT + dLat(12), LON + dLon(-150))) === null, "a node 12 m off no road snaps to nothing");

// Crossings: the two roads cross in their middles, unless one is on a bridge there.
const xs = bake.crossings(madeRoads, grid);
assert(xs.some((x) => near(x.am, 400, 3) && near(x.bm, 400, 3)), "the two roads cross in their middles");
{
  const over = bake.unpackRoads({ roads: [{ ...east, b: [350, 450] }, north] });
  assert(!bake.crossings(over, bake.segmentGrid(over)).some((x) => near(x.am, 400, 3)), "a road on a bridge doesn't meet the road under it");
}

// The bake: stop lines at the nodes, two phase groups across each other, and the lone light.
const out = bake.bake(osm, made, flat);
assert(out.roads === roadsKey(made), "the bake fingerprints the roads it was given");
assert(out.junctions.length === 2 * 9, `two junctions baked: ${out.junctions.length / 9}`);
const stops = [];
for (let i = 0; i < out.stops.length; i += 5) stops.push({ road: out.stops[i], dir: out.stops[i + 1], m: out.stops[i + 2], j: out.stops[i + 3], group: out.stops[i + 4] });
const crossing = stops.filter((s) => s.j === 0);
const expect = [[0, 1, 375], [0, -1, 425], [1, 1, 380], [1, -1, 420]];
for (const [road, dir, m] of expect) {
  const s = crossing.find((x) => x.road === road && x.dir === dir);
  assert(s && near(s.m, m, 2), `road ${road} dir ${dir}: stop line at its signal node, ${m} m: ${JSON.stringify(s)}`);
}
assert(crossing.filter((s) => s.road === 0).every((s) => s.group === 0) && crossing.filter((s) => s.road === 1).every((s) => s.group === 1), `the main road is group 0, the cross road group 1: ${JSON.stringify(crossing)}`);
const lone = stops.filter((s) => s.j === 1);
assert(lone.length === 2 && lone.every((s) => s.road === 0 && near(s.m, 700 - s.dir * 3, 2)), `the pedestrian light stops both ways on the east road: ${JSON.stringify(lone)}`);

// Phase timing: the bake's sum and the browser's agree, and between one group's amber and the
// other's green there is the all-red.
const J = (o) => ({ cycle: out.junctions[o], offset: out.junctions[o + 1], amber: out.junctions[o + 2], groups: [[out.junctions[o + 3], out.junctions[o + 4]], [out.junctions[o + 5], out.junctions[o + 6]]] });
const j0 = J(0);
assert(j0.cycle === 110 && j0.amber === 4, `a primary road crossing: 110 s cycle, 4 s amber: ${JSON.stringify(j0)}`);
let redBoth = 0, greenSeen = [0, 0];
for (let t = 0; t < j0.cycle; t += 0.25) {
  const s = [0, 1].map((g) => bake.signalState(j0, g, t));
  for (const g of [0, 1]) assert(s[g] === signalState(j0.cycle, j0.offset, j0.amber, j0.groups[g][0], j0.groups[g][1], t), `bake and browser agree at ${t} s`);
  assert(s[0] === STOP || s[1] === STOP, `never both lit, at ${t} s`);
  if (s[0] === STOP && s[1] === STOP) redBoth += 0.25;
  for (const g of [0, 1]) if (s[g] === GO) greenSeen[g] += 0.25;
}
assert(near(redBoth, 4, 0.6), `2 s of all-red twice a cycle: ${redBoth} s`);
assert(greenSeen[0] > greenSeen[1] && greenSeen[1] >= 12, `the bigger road gets the longer green: ${greenSeen}`);

// A big junction (a divided trunk road across a primary road) has a turn phase: one direction of
// the main road stops early while the other keeps its green, and the cross road waits for both.
const approach = (road, bearing, c, lanes, oneway) => ({ road, dir: 1, m: 100, bearing, c, lanes, oneway, crossed: true });
const big = [approach(0, 0, 1, 3, 1), approach(1, Math.PI, 1, 3, 1), approach(2, Math.PI / 2, 2, 2, 0), approach(2, -Math.PI / 2, 2, 2, 0)];
const bigPlan = { ...bake.phasePlan(big), offset: 0 };
assert(bigPlan.groups.length === 3 && big[0].group === 0 && big[1].group === 2 && big[2].group === 1, `a turn phase: ${JSON.stringify(bigPlan)} ${big.map((a) => a.group)}`);
for (let t = 0; t < bigPlan.cycle; t += 0.25) {
  const s = [0, 1, 2].map((g) => bake.signalState(bigPlan, g, t));
  assert(s[1] === STOP || (s[0] === STOP && s[2] === STOP), `the cross road never lit with the main road, at ${t} s`);
}
assert(bigPlan.groups[2][1] < bigPlan.groups[0][1], "the turning direction's green ends first");

// --- The green wave -------------------------------------------------------------------------------

// Three lights 300 m apart on a primary road: each one's green starts when a car that left the
// last on green arrives at 85% of the road's speed (18 m/s for a primary road in Bend).
{
  const wave = [0, 1, 2].map(() => ({ cycle: 90, groups: [[0, 50], [56, 28]], offset: 0 }));
  const onRoad = [[{ j: 0, m: 100, group: 0 }, { j: 1, m: 400, group: 0 }, { j: 2, m: 700, group: 0 }]];
  bake.greenWave(wave, onRoad, [{ c: 2, length: 800 }], () => 0);
  const greenAt = (j) => (((wave[j].groups[0][0] - wave[j].offset) % 90) + 90) % 90;
  const travel = 300 / (0.85 * bake.SPEED[2]);
  for (const j of [1, 2]) assert(near((((greenAt(j) - greenAt(j - 1)) % 90) + 90) % 90, travel, 0.11), `light ${j} turns green ${travel.toFixed(1)} s after light ${j - 1}: ${greenAt(j) - greenAt(j - 1)}`);
  // Lights of different cycles along one road are re-timed to the longest first, so the wave
  // holds cycle after cycle; a ramp meter keeps its own.
  const mixed = [{ cycle: 110, groups: [[0, 60], [66, 38]] }, { cycle: 80, groups: [[0, 50], [56, 18]] }, { cycle: 12, groups: [[0, 3], [6, 4]], ramp: true }];
  const asked = [];
  bake.greenWave(mixed, [[{ j: 0, m: 0, group: 0 }, { j: 1, m: 300, group: 0 }, { j: 2, m: 500, group: 0 }]], [{ c: 2, length: 600 }], () => 0, (j, cycle) => { asked.push([j, cycle]); mixed[j].cycle = cycle; });
  assert(JSON.stringify(asked) === "[[1,110]]", `only the 80 s light is re-timed, to 110 s: ${JSON.stringify(asked)}`);
}

// --- Stop lines in the browser ----------------------------------------------------------------

// Each road direction's stop lines are in travel metres: from the start of the chain going with
// it, from its end going against it.
{
  const read = readJunctions(out, made);
  const L = roadLength(east);
  const forward = read.stops.get(0 * 2 + 0), back = read.stops.get(0 * 2 + 1);
  assert(forward.n === 2 && near(forward.u[0], 375, 2) && near(forward.u[1], 697, 2), `east road, going east: ${[...forward.u]}`);
  assert(back.n === 2 && near(back.u[0], L - 703, 2) && near(back.u[1], L - 425, 2), `east road, going west: ${[...back.u]}`);
  assert([...forward.kind, ...back.kind].every((k) => k === SIGNAL), "all signal lines");
  assert(forward.ref[0] === 0 * 3 + 0 && forward.ref[1] === 1 * 3 + 0, `refs are junction * 3 + group: ${[...forward.ref]}`);
  assert(readJunctions({ ...out, roads: "1:2" }, made) === null, "a junctions.json for other roads is left out");
  assert(readJunctions(null, made) === null, "no junctions.json, no plan");
}

// --- Cars at a light --------------------------------------------------------------------------

const carAt = (m, v, id) => ({ m, v, sprite: 0, len: 4.6, want: 14, hint: 1, id, moved: -1, exit: null, left: 0 });
const lineAt = (u, kind = SIGNAL) => ({ n: 1, u: Float64Array.of(u), kind: Uint8Array.of(kind), ref: Int32Array.of(0) });
const light = { value: STOP, state: () => light.value, ringOn: () => false };
const run = (lane, seconds, frame = { n: 0 }) => { for (let i = 0; i < seconds * 60; i++) stepControlled(lane, 14, 1 / 60, light, ++frame.n); };
const gapsOk = (cars) => cars.every((c, k) => k === 0 || Math.abs(c.m - cars[k - 1].m) >= (c.len + cars[k - 1].len) / 2 + 1.5);

for (const dir of [1, -1]) {
  // Five cars drive up to a red light 500 m along and queue behind it, front to back.
  const L = 1000, travel = (u) => (dir > 0 ? u : L - u);
  const cars = [100, 140, 180, 220, 260].map((u, i) => carAt(travel(u), 14, i + 1));
  if (dir < 0) cars.reverse();
  const lane = { cars, length: L, dir, loop: null, stops: lineAt(500), entry: null };
  light.value = STOP;
  run(lane, 60);
  const front = dir > 0 ? lane.cars.at(-1) : lane.cars[0];
  const frontU = (dir > 0 ? front.m : L - front.m) + front.len / 2;
  assert(lane.cars.length === 5 && lane.cars.every((c) => c.v < 0.3), `dir ${dir}: the queue stands at red: ${lane.cars.map((c) => c.v.toFixed(1))}`);
  assert(frontU <= 500 && frontU > 495, `dir ${dir}: the first car stops at the line: its front at ${frontU.toFixed(1)} m`);
  assert(gapsOk(lane.cars), `dir ${dir}: the queue keeps its gaps`);
  const ids = lane.cars.map((c) => c.id).join();
  // Green: the queue moves off, in the same order, and the first car crosses the line.
  light.value = GO;
  run(lane, 8);
  assert(lane.cars.map((c) => c.id).join() === ids, `dir ${dir}: the same cars, in the same order`);
  assert(lane.cars.every((c) => c.v > 3), `dir ${dir}: the whole queue is moving on green`);
  const ahead = dir > 0 ? lane.cars.at(-1) : lane.cars[0];
  assert((dir > 0 ? ahead.m : L - ahead.m) > 500, `dir ${dir}: the first car has crossed the line`);
}
{
  // Amber: a car too close to stop goes on through; one with room stops.
  const lane = { cars: [carAt(440, 14, 1), carAt(480, 14, 2)], length: 1000, dir: 1, loop: null, stops: lineAt(500), entry: null };
  light.value = AMBER;
  run(lane, 8);
  assert(lane.cars[1].m > 500, `a car 17 m from the line at amber goes through: ${lane.cars[1].m.toFixed(1)}`);
  assert(lane.cars[0].m + 2.3 <= 500 && lane.cars[0].v < 0.5, `a car 57 m from the line at amber stops: ${lane.cars[0].m.toFixed(1)}`);
  // Red: a car already over the line keeps going.
  const past = { cars: [carAt(499, 10, 3)], length: 1000, dir: 1, loop: null, stops: lineAt(500), entry: null };
  light.value = STOP;
  run(past, 2);
  assert(past.cars[0].m > 510, "a car over the line at red drives on");
  // A line that doesn't apply (a ring not in play) stops no one.
  const off = { cars: [carAt(400, 14, 4)], length: 1000, dir: 1, loop: null, stops: lineAt(500), entry: null };
  light.value = OFF;
  run(off, 10);
  assert(off.cars[0].m > 500, "an OFF line is driven through");
}

// --- A roundabout ---------------------------------------------------------------------------------

// A ring 20 m across (one way round, as OSM draws them), a one-way road ending on it
// and another starting from it a quarter of the way round.
{
  const R = 10, N = 24, cx = 1000, cy = 1000;
  const ringPts = steps(N, (t) => [cx + (R / PX) * Math.cos(2 * Math.PI * t), cy + (R / PY) * Math.sin(2 * Math.PI * t)]);
  let p = [], ix = 0, iy = 0;
  for (const [x, y] of ringPts) { const a = Math.round(x * 2), b = Math.round(y * 2); p.push(a - ix, b - iy); ix = a; iy = b; }
  const ringLine = unpackFine(p);
  const ringLength = ringLine.at(-1);
  assert(near(ringLength, 2 * Math.PI * R, 0.5), `the ring unpacks to its length: ${ringLength}`);
  const inRoad = { c: 2, o: 1, l: 1, p: [Math.round(cx - 300), cy, 0, Math.round(300 - R / PX), 0, Math.round(300 * PX - R)], h: [] };
  const outRoad = { c: 2, o: 1, l: 1, p: [cx, Math.round(cy + R / PY), 0, 0, 300, Math.round(300 * PY)], h: [] };
  const madeRing = { classes: roads.classes, roads: [inRoad, outRoad] };
  const entryM = ringLength / 2, exitM = ringLength / 4; // West of the middle, and south of it (down the screen).
  // The give-way line says: cars on road 1 at 50 m give way to road 0's cars coming up to 60 m.
  const data = { roads: roadsKey(madeRing), junctions: [], stops: [], giveWays: [1, 1, 50, 0, 60], rings: [{ c: 2, l: 1, p }], links: [0, entryM, 0, 1, 0, exitM, 1, 0] };
  const read = readJunctions(data, madeRing);
  assert(read.entries.length === 1 && read.exits.length === 1, "one entry, one exit");
  const lane = (ri, road, length) => ({ road, pts: null, length, dir: 1, side: 0, box: [0, 0, 0, 0], cars: [], timer: 0, h: [], u: [], hidden: () => false, lamps: null, ri, l: 0, stops: null, entry: null, exit: null, loop: null });
  const into = lane(0, inRoad, roadLength(inRoad)), outOf = lane(1, outRoad, roadLength(outRoad));
  const ring = { ...lane(-1, { c: 2, o: 1, l: 1, h: [] }, ringLength), pts: read.rings[0].pts, loop: read.rings[0] };
  read.rings[0].lanes.push(ring);
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const control = makeControl(read, [into, outOf, ring], random, pointAt);
  assert(into.entry && into.stops.kind[0] === ENTRY && outOf.exit, "the road in has the ring's entry line; the road out is its exit");
  const frame = () => control.begin(1 / 60, { hour: 8 });
  frame();
  // Give way to a car coming round to the entry, or just past it; go when the ring is clear.
  ring.cars = [carAt(entryM - 8, 8, 1)];
  assert(control.state(ENTRY, 0) === STOP, "a ring car 8 m before the entry: wait");
  frame();
  ring.cars = [carAt(entryM + 2, 8, 1)];
  assert(control.state(ENTRY, 0) === STOP, "a ring car just past the entry: wait");
  frame();
  ring.cars = [carAt(entryM + 20, 8, 1)];
  assert(control.state(ENTRY, 0) === GO, "the ring clear: go");
  frame();
  ring.cars = null;
  assert(control.state(ENTRY, 0) === OFF, "a ring not in play: the line doesn't apply");
  // A car reaching the end of the road goes onto the ring, then off down the road out: the same car.
  frame();
  ring.cars = [];
  const car = carAt(into.length + 1, 8, 42);
  assert(control.enter(into, car, 1) && ring.cars[0] === car && near(car.m, entryM + 1, 0.01), "onto the ring, 1 m past the entry");
  assert(car.exit === read.exits[0] && near(car.left, ringLength * 0.75 - 1, 0.5), `bound for the exit three quarters round: ${car.left}`);
  assert(control.leave(ring, car, 0.5) && outOf.cars[0] === car && car.id === 42 && near(car.m, 0.5, 0.01), "off the ring, the same car, at the start of the road out");
  // The road out queued back to the ring: the car stays on and goes round again.
  outOf.cars = [carAt(3, 0, 44)];
  const circler = carAt(exitM + 0.5, 8, 45);
  circler.exit = read.exits[0];
  assert(control.leave(ring, circler, 0.5) === null && circler.exit && near(circler.left, ringLength - 0.5, 0.5) && outOf.cars.length === 1, `the road out queued back to the ring: round again (${circler.left})`);
  outOf.cars = [carAt(14, 0, 44)];
  assert(control.leave(ring, circler, 0.5) === true && outOf.cars[0] === circler, "room at the start of the road out: off the ring");
  // A ring car drives round to its exit and off it, in stepControlled.
  outOf.cars = [];
  const rider = carAt(entryM, 8, 43);
  ring.cars = [rider];
  control.seed(read.rings[0], rider);
  for (let i = 0; i < 60 * 12 && ring.cars.length; i++) { frame(); stepControlled(ring, 8.5, 1 / 60, control, i + 1000); }
  assert(!ring.cars.length && outOf.cars[0] === rider, "a ring car leaves by its exit onto the road out");
  // Give way: road 1's line says stop while a car on road 0 is coming up to the crossing.
  frame();
  into.cars = [carAt(40, 10, 50)];
  assert(control.state(GIVE_WAY, 0) === STOP, "a car coming on the other road: give way");
  frame();
  into.cars = [carAt(70, 10, 50)];
  assert(control.state(GIVE_WAY, 0) === GO, "the other road clear past the crossing: go");
}

// --- Rings from OSM ways ----------------------------------------------------------------------

{
  const g = (lat, lon) => ({ lat, lon });
  const half1 = { geometry: [g(0, 0), g(0, 1), g(1, 1)], tags: { lanes: "2" } };
  const half2 = { geometry: [g(1, 1), g(1, 0), g(0, 0)], tags: {} };
  const open = { geometry: [g(5, 5), g(5, 6), g(6, 6), g(6, 7)], tags: {} };
  const found = bake.rings([half1, open, half2]);
  assert(found.length === 1 && found[0].line.length === 5 && found[0].tags.length === 2, `two halves join into one ring, the open way is dropped: ${JSON.stringify(found)}`);
}

// --- Rings from the raw file, and the bake on Bend's own rings --------------------------------------

{
  const raw = { ways: [[1, "residential", "", "", "", "", "", "roundabout", [4405800, -12131500, 10, 0, 0, 10, -10, 0, 0, -10]], [2, "residential", "", "", "", "", "A St", "", [4405800, -12131600, 0, 10]]], nodes: [[9, 4405800, -12131500, "stop", ""]] };
  const osmRaw = bake.fromRaw(raw);
  assert(osmRaw.elements.filter((e) => e.type === "way").length === 1, "only roundabout ways come through as ways");
  assert(osmRaw.elements.some((e) => e.type === "node" && e.tags.highway === "stop" && near(e.lat, 44.058, 1e-9)), "nodes come through with their kind");
}

console.log(`ok: ${plan.J} junctions, ${plan.signalCount} stop lines, ${plan.rings.length} roundabouts, ${plan.giveWays.length} give-way signs`);
