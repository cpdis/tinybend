// Writes the calendar scenes (life/events.md): the days Bend turns out, each on its own date.
//
//   NODE_USE_ENV_PROXY=1 node life/event-scenes.js
//
// Routes are OpenStreetMap ways (ODbL), fetched on 2026-12-02 and kept below as plain
// coordinates, so this needs no Overpass (which the cloud can't reach). Heights come from USGS
// 3DEP bare earth (life/ground.js), the same as every other scene. The scenes and their paths
// are generated: the next run replaces them whole.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { bareEarth } from "./ground.js";

const SCENES = fileURLToPath(new URL("./scenes", import.meta.url));
const OSM = "Routes and places from OpenStreetMap (ODbL); heights from USGS 3DEP. The people are made up.";

// ---- Places, [lat, lon], from OSM ----
const JEWELL = [44.0215545, -121.2975957]; // R. E. Jewell Elementary: Balloons Over Bend launches from its field.
const ATHLETIC_CLUB = [44.0363815, -121.3362633]; // Pole Pedal Paddle's bike-to-run change (2026 course).
const AMPHITHEATER = [44.04635, -121.31800]; // Hayden Homes Amphitheater (way 438346291): the finish.
const CHIMNEYS = [[44.0464556, -121.3150257], [44.046376, -121.3151264], [44.0462836, -121.3152435]]; // The Old Mill's three stacks.
const BLOCKBUSTER = [44.0673282, -121.3036849]; // The last one (node 4441561607).

// The Fourth of July pet parade: lines up in Harmon Park, north on Harmon Boulevard, east on
// Newport, south on Wall, west on Franklin to Drake Park (Bend Park & Recreation's route).
const PET_PARADE = [
  [44.05968, -121.32330], // Harmon Park
  [44.059545, -121.324012], [44.05977, -121.323766], [44.059985, -121.323532], [44.060478, -121.322993], [44.060933, -121.322497],
  [44.061071, -121.322343], [44.06212, -121.321176], [44.062275, -121.321071], [44.062402, -121.321061], // Harmon to Newport
  [44.062405, -121.317917], [44.062403, -121.317202], [44.062362, -121.31698], [44.062125, -121.316369], [44.061918, -121.315817],
  [44.061696, -121.315343], [44.061287, -121.314621], [44.060991, -121.314075], [44.060665, -121.313492], [44.060542, -121.313115],
  [44.060461, -121.312525], // Newport to Wall
  [44.060035, -121.312995], [44.059601, -121.313472], [44.058929, -121.314212], [44.058162, -121.315056], [44.05808, -121.315147], // down Wall
  [44.05841, -121.315682], [44.058635, -121.316074], [44.058713, -121.316221], // Franklin
  [44.05893, -121.31690], [44.05900, -121.31740], // into Drake Park
];

// Century Drive from the map's south-west edge to the Athletic Club: the end of the bike leg.
const CENTURY_DRIVE = [
  [44.0289, -121.344828], [44.029729, -121.343041], [44.030485, -121.341477], [44.030943, -121.340595], [44.031458, -121.339871],
  [44.03191, -121.339366], [44.032484, -121.338874], [44.03309, -121.338504], [44.033828, -121.338206], [44.034703, -121.338033],
  [44.035999, -121.33786], [44.036733, -121.337732], [44.03715, -121.337572], [44.03744, -121.3374], [44.0368, -121.3368], ATHLETIC_CLUB,
];

// The Old Mill District's outline (way 142063243): the strings of lights go round it.
const OLD_MILL = [
  [44.047927, -121.31667], [44.048177, -121.315354], [44.04785, -121.314737], [44.048222, -121.314318], [44.048494, -121.313917],
  [44.04857, -121.313745], [44.048375, -121.313397], [44.048243, -121.312643], [44.047369, -121.312652], [44.047379, -121.313063],
  [44.04702, -121.313552], [44.046357, -121.314002], [44.046201, -121.31314], [44.045825, -121.313191], [44.045398, -121.313061],
  [44.045041, -121.312746], [44.044716, -121.312301], [44.044379, -121.312795], [44.044051, -121.312489], [44.043451, -121.313609],
  [44.042946, -121.314123], [44.042506, -121.31436], [44.042483, -121.314657], [44.043061, -121.315494], [44.043229, -121.315958],
  [44.043305, -121.316232], [44.04384, -121.316046], [44.044585, -121.316051], [44.045154, -121.3162], [44.045946, -121.316464],
  [44.046525, -121.316255], [44.047195, -121.316331], [44.047729, -121.316619], [44.047927, -121.31667],
];

const M = 111320;
const metres = (a, b) => Math.hypot((b[0] - a[0]) * M, (b[1] - a[1]) * M * Math.cos((a[0] * Math.PI) / 180));
/** Points every `step` metres along a line. */
function every(line, step) {
  const out = [line[0]];
  let carry = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], d = metres(a, b);
    let at = step - carry;
    while (at <= d) { const f = at / d; out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]); at += step; }
    carry = (carry + d) % step;
  }
  return out;
}
const pathFile = (name) => `paths/${name}.geojson`;
const readPath = (name) => {
  const g = JSON.parse(readFileSync(join(SCENES, pathFile(name)), "utf8"));
  return (g.features?.[0]?.geometry ?? g.geometry ?? g).coordinates.map(([lon, lat, h]) => [lat, lon, h]);
};
/** The part of a path between the points nearest `from` and `to`. */
function cut(line, from, to) {
  const near = (p) => line.reduce((best, q, i) => (metres(q, p) < metres(line[best], p) ? i : best), 0);
  const a = near(from), b = near(to);
  return a <= b ? line.slice(a, b + 1) : line.slice(b, a + 1).reverse();
}

const ground = await bareEarth();
const at = ([lat, lon]) => {
  const h = ground(lat, lon);
  if (h === null) throw new Error(`no 3DEP ground at ${lat}, ${lon}`);
  return [+lat.toFixed(6), +lon.toFixed(6), +h.toFixed(1)];
};
const writePath = (name, line) => {
  const coordinates = line.map((p) => { const [lat, lon, h] = p.length === 3 ? p : at(p); return [lon, lat, h]; });
  writeFileSync(join(SCENES, pathFile(name)), `${JSON.stringify({ type: "Feature", properties: { generated: "life/event-scenes.js" }, geometry: { type: "LineString", coordinates } })}\n`);
  return { path: pathFile(name) };
};
const scene = (id, body) => writeFileSync(join(SCENES, `${id}.json`), `${JSON.stringify({ id, ...body, generated: "life/event-scenes.js" }, null, 1)}\n`);

// ---- Balloons Over Bend: the fourth Friday in July and the weekend after ----
// They go up from Jewell's field at sunrise and drift north-west over town. A few still stand
// on the field; the rest are spread over the south-east side and downtown at different heights.
const sky = [JEWELL, [44.0305, -121.2905], [44.0390, -121.3010], [44.0480, -121.2950], [44.0560, -121.3080], [44.0440, -121.2830]].map(at);
scene("balloons-over-bend", {
  when: { season: "any", dates: [{ month: 7, weekday: 5, nth: 4, span: 3 }] },
  note: "Balloons Over Bend this weekend",
  credit: OSM,
  actors: [
    { sprite: "balloon", count: 3, motion: "still", spread: 50, place: { point: at(JEWELL) } },
    { sprite: "balloon", count: 6, motion: "wander", pace: 0.08, spread: 220, place: { points: sky, lift: 120 } },
    { sprite: "balloon", count: 7, motion: "wander", pace: 0.06, spread: 320, place: { points: sky, lift: 280 } },
    { sprite: "balloon", count: 5, motion: "wander", pace: 0.05, spread: 400, place: { points: sky, lift: 480 } },
  ],
});

// ---- Pole Pedal Paddle: the third Saturday in May ----
// Town legs in either season: the end of the bike down Century Drive, the run along the river
// to Riverbend, the paddle on the Deschutes and the sprint to the amphitheater, with a crowd.
const trail = readPath("river-trail-3"); // Farewell Bend to Riverbend, along the river.
const runLeg = [at(ATHLETIC_CLUB), ...cut(trail, ATHLETIC_CLUB, trail.at(-1))];
const river = readPath("float-riverbend-drake");
const paddle = cut(river, river[0], [44.04345, -121.31639]);
scene("pole-pedal-paddle", {
  when: { season: "any", dates: [{ month: 5, weekday: 6, nth: 3 }] },
  note: "Pole Pedal Paddle today",
  credit: `${OSM} Course from the race's 2026 notes.`,
  actors: [
    { sprite: "mountain-biker", count: 30, motion: "run", speed: [7, 11], spread: 2, place: writePath("ppp-bike", CENTURY_DRIVE) },
    { sprite: "runner", count: 40, motion: "run", speed: [2.8, 4.2], spread: 1.5, place: writePath("ppp-run", runLeg) },
    { sprite: "kayak", count: 24, motion: "shuttle", speed: [1.2, 2], spread: 8, place: writePath("ppp-paddle", paddle) },
    { sprite: "runner", count: 10, motion: "run", speed: [3.5, 5], spread: 2, place: writePath("ppp-sprint", [paddle.at(-1), [44.0459, -121.3172], AMPHITHEATER]) },
    { sprite: ["walker", "dog-walker", "flag-walker"], count: 50, motion: "wander", spread: 25, place: { point: at(AMPHITHEATER) } },
  ],
});
// The mountain legs, on snow, when Bachelor shows winter: skiers and Nordic racers in packs.
scene("pole-pedal-paddle-mountain", {
  when: { season: "winter", dates: [{ month: 5, weekday: 6, nth: 3 }] },
  credit: OSM,
  actors: [
    { sprite: "skier", count: 30, motion: "run", speed: [6, 10], pack: true, weave: [3, 30], place: { path: "paths/run-160695433.geojson" } },
    { sprite: "nordic-skier", count: 30, motion: "run", speed: [3.5, 5], pack: true, place: { path: "paths/nordic-0.geojson" } },
  ],
});

// ---- The Fourth of July pet parade ----
scene("pet-parade", {
  when: { season: "any", dates: ["07-04"] },
  note: "Fourth of July pet parade today",
  credit: `${OSM} Route from Bend Park & Recreation.`,
  actors: [
    { sprite: ["dog-walker", "dog-walker", "flag-walker"], count: 80, motion: "run", speed: [0.8, 1.1], pack: true, place: writePath("pet-parade", PET_PARADE) },
    { sprite: ["walker", "flag-walker"], count: 40, motion: "wander", spread: 40, place: { point: at([44.05930, -121.31780]) } },
  ],
});

// ---- Holiday lights at the Old Mill: the week of Thanksgiving to Epiphany ----
// The district's west edge is the river bank itself, so lights there stood on the water. They
// move 14 m east, onto the trail along the bank.
const RIVER_EDGE = -121.3159, INLAND = 14 / (M * Math.cos((44.046 * Math.PI) / 180));
const ring = every(OLD_MILL, 11).map(([lat, lon]) => (lon < RIVER_EDGE ? [lat, lon + INLAND] : [lat, lon])).map(at);
const half = Math.ceil(ring.length / 2);
const stacks = CHIMNEYS.map(at);
scene("old-mill-lights", {
  when: { season: "any", dates: [["11-24", "01-06"]] },
  note: "Holiday lights at the Old Mill",
  credit: `${OSM} The lights are a sketch, not a plan of the real ones.`,
  actors: [
    { sprite: "light", count: Math.min(80, half), motion: "still", place: { points: ring.slice(0, half) } },
    { sprite: "light", count: Math.min(80, ring.length - half), motion: "still", place: { points: ring.slice(half) } },
    ...[6, 12, 18, 24, 30, 36].map((lift) => ({ sprite: "light", count: 3, motion: "still", place: { points: stacks, lift } })),
  ],
});

// ---- And one sign that glows all year ----
scene("last-video-store", {
  when: { season: "any" },
  credit: "The shop's place from OpenStreetMap (ODbL); height from USGS 3DEP. The sign is made up.",
  actors: [{ sprite: "video-sign", count: 1, motion: "still", place: { point: at(BLOCKBUSTER) } }],
});

console.log("wrote 6 calendar scenes");
