// Writes Bend's scene files from OpenStreetMap: life/scenes/*.json and their paths in
// life/scenes/paths/*.geojson, every point with its bare-earth height (life/ground.js).
//
//   node life/osm-scenes.js [--osm life/out/osm]     (city.json and bachelor.json from Overpass)
//
// The Overpass queries are in life/osm.md. What goes where (PLAN.md, "Life layers"):
//   summer: floaters on the Deschutes from Riverbend Park to Drake Park, kayaks and paddleboards
//           on Mirror Pond, surfers on the whitewater park's wave, runners and walkers on the
//           Deschutes River Trail and Pilot Butte, mountain bikers on Phil's trails and the
//           Bachelor bike park, hikers on Bachelor's summit trail, Pine Marten's chair running.
//   winter: skiers and snowboarders down every downhill run, chairs on every chairlift, Nordic
//           skiers on the Nordic trails, sledders on the sled hills, walkers on the river trail.
// Everyone is made up: placed where people go, not where anyone is now.
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CITY } from "../render/dem.js";
import { bareEarth } from "./ground.js";
import { metresBetween } from "./check-scenes.js";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const OSM_CREDIT = "Routes from OpenStreetMap (ODbL); heights from USGS 3DEP. The people are made up.";
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round6 = (v) => Math.round(v * 1e6) / 1e6;

/** A small seeded generator, so a rerun writes the same files. */
function seeded(seed) {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

const lengthOf = (line) => line.slice(1).reduce((m, p, i) => m + metresBetween(line[i], p), 0);
const inBox = ([lat, lon], box) => lat >= box.south && lat <= box.north && lon >= box.west && lon <= box.east;
const key = ([lat, lon]) => `${lat.toFixed(7)},${lon.toFixed(7)}`;

/** Ways as [lat, lon] lines with their tags. */
function ways(osm) {
  return osm.elements.filter((e) => e.type === "way" && e.geometry?.length >= 2).map((e) => ({ id: e.id, tags: e.tags ?? {}, line: e.geometry.map((g) => [g.lat, g.lon]) }));
}

/** Joins ways that share ends into longer lines (keeping each way's direction where it can). */
function chain(list) {
  const pool = list.map((w) => w.line.slice());
  const out = [];
  while (pool.length) {
    let line = pool.pop(), grew = true;
    while (grew) {
      grew = false;
      for (let i = 0; i < pool.length; i++) {
        const w = pool[i];
        if (key(w[0]) === key(line.at(-1))) line = [...line, ...w.slice(1)];
        else if (key(w.at(-1)) === key(line[0])) line = [...w, ...line.slice(1)];
        else if (key(w.at(-1)) === key(line.at(-1))) line = [...line, ...w.slice(0, -1).reverse()];
        else if (key(w[0]) === key(line[0])) line = [...w.slice(1).reverse(), ...line];
        else continue;
        pool.splice(i, 1);
        grew = true;
        break;
      }
    }
    out.push(line);
  }
  return out.sort((a, b) => lengthOf(b) - lengthOf(a));
}

/** A point every `step` metres along a line, each with its ground height. */
function densify(line, step, ground, lift = 0) {
  step = Math.max(step, lengthOf(line) / 1800); // The checker's cap is 2,000 points a path.
  const out = [];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]], n = Math.max(1, Math.ceil(metresBetween(a, b) / step));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  // Many short OSM segments can still pass the cap: keep every k-th point, and both ends.
  const k = Math.ceil(out.length / 1900);
  const thin = k > 1 ? out.filter((_, i) => i % k === 0 || i === out.length - 1) : out;
  return thin.map(([lat, lon]) => { const h = ground(lat, lon); return h === null ? null : [lat, lon, h + lift]; }).filter(Boolean);
}

/** The same line moved `metres` to its right (looking along it). */
function offset(line, metres) {
  return line.map((p, i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)];
    const north = (b[0] - a[0]) * 111320, east = (b[1] - a[1]) * 111320 * Math.cos((p[0] * Math.PI) / 180), d = Math.hypot(north, east) || 1;
    // Right of a heading (east, north) is (north, -east).
    return [p[0] + ((-east / d) * metres) / 111320, p[1] + ((north / d) * metres) / (111320 * Math.cos((p[0] * Math.PI) / 180)), ...p.slice(2)];
  });
}

/** The part of a line nearest to two points, from the first to the second. */
function between(line, from, to) {
  const nearest = (q) => line.reduce((best, p, i) => (metresBetween(p, q) < metresBetween(line[best], q) ? i : best), 0);
  const i = nearest(from), j = nearest(to);
  return i <= j ? line.slice(i, j + 1) : line.slice(j, i + 1).reverse();
}

const centroid = (line) => [line.reduce((s, p) => s + p[0], 0) / line.length, line.reduce((s, p) => s + p[1], 0) / line.length];
function insidePolygon(poly, [lat, lon]) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [yi, xi] = poly[i], [yj, xj] = poly[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

export async function osmScenes(osmFolder = join(HERE, "out/osm")) {
  const ground = await bareEarth();
  const city = ways(JSON.parse(readFileSync(join(osmFolder, "city.json"), "utf8")));
  const bachelor = ways(JSON.parse(readFileSync(join(osmFolder, "bachelor.json"), "utf8")));
  const cityOsm = JSON.parse(readFileSync(join(osmFolder, "city.json"), "utf8")).elements;
  const { city: { box: cityBox }, bachelor: { box: bachelorBox } } = CITY.areas;
  const scenes = {}, paths = {}, report = [];

  const addPath = (name, line) => {
    const coords = line.map(([lat, lon, h]) => [round6(lon), round6(lat), Math.round(h * 10) / 10]);
    paths[name] = { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: coords } };
    return `paths/${name}.geojson`;
  };
  const scene = (id, season, actors, credit = OSM_CREDIT) => {
    if (!actors.length) { report.push(`${id}: nothing found, left out`); return; }
    scenes[id] = { id, when: { season }, credit, actors };
    report.push(`${id}: ${actors.length} actor(s), ${actors.reduce((n, a) => n + a.count, 0)} figure(s)`);
  };
  const downhill = (line) => (line[0][2] >= line.at(-1)[2] ? line : line.slice().reverse());
  const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

  // ---- Winter on Bachelor -----------------------------------------------------------------
  const pisteSpeed = { novice: [4, 7], easy: [5, 9], intermediate: [7, 12], advanced: [8, 14], expert: [9, 15], freeride: [8, 14] };
  const runs = bachelor.filter((w) => w.tags["piste:type"] === "downhill" && w.tags.area !== "yes" && key(w.line[0]) !== key(w.line.at(-1)));
  const byLevel = {};
  for (const w of runs) {
    const line = downhill(densify(w.line, 10, ground));
    const metres = line.length > 1 ? lengthOf(line) : 0;
    if (metres < 80) continue;
    const level = pisteSpeed[w.tags["piste:difficulty"]] ? w.tags["piste:difficulty"] : "intermediate";
    (byLevel[level] ??= []).push({
      sprite: ["skier", "skier", "snowboarder"], count: clamp(Math.round(metres / 110), 1, 24), motion: "run",
      speed: pisteSpeed[level], spread: 6, weave: [level === "novice" || level === "easy" ? 7 : 5, level === "expert" ? 18 : 30],
      place: { path: addPath(`run-${w.id}`, line) },
      ...(w.tags["piste:name"] ?? w.tags.name ? { run: w.tags["piste:name"] ?? w.tags.name } : {}), // For the live lift and run report.
    });
  }
  for (const [level, actors] of Object.entries(byLevel)) scene(`bachelor-runs-${level}`, "winter", actors.slice(0, 80));

  const chairs = bachelor.filter((w) => ["chair_lift", "mixed_lift", "gondola"].includes(w.tags.aerialway));
  const liftActors = (w, emptyDown = true) => {
    const up = densify(w.line, 20, ground, 8);
    if (up.length < 2) return [];
    const line = up[0][2] <= up.at(-1)[2] ? up : up.slice().reverse();
    const metres = lengthOf(line), count = clamp(Math.round(metres / 32), 2, 80);
    const id = `lift-${w.id}`, lift = w.tags.name ? { lift: w.tags.name } : {}; // The name the live report matches.
    return [
      { sprite: "chair", count, motion: "run", even: true, speed: [4.5, 4.5], place: { path: addPath(`${id}-up`, offset(line, -2.4)) }, ...lift },
      { sprite: emptyDown ? "chair-empty" : "chair", count, motion: "run", even: true, speed: [4.5, 4.5], place: { path: addPath(`${id}-down`, offset(line.slice().reverse(), -2.4)) }, ...lift },
    ];
  };
  scene("bachelor-lifts", "winter", chairs.flatMap((w) => liftActors(w)));
  const pineMarten = chairs.filter((w) => /pine marten/i.test(w.tags.name ?? ""));
  scene("bachelor-summer-lift", "summer", pineMarten.flatMap((w) => liftActors(w)));

  const nordic = chain(bachelor.filter((w) => w.tags["piste:type"] === "nordic"));
  scene("bachelor-nordic", "winter", nordic.filter((l) => lengthOf(l) > 300).slice(0, 30).map((l, i) => {
    const line = densify(l, 10, ground);
    return { sprite: "nordic-skier", count: clamp(Math.round(lengthOf(line) / 300), 1, 12), motion: "shuttle", speed: [2.5, 4.5], spread: 1.5, place: { path: addPath(`nordic-${i}`, line) } };
  }));

  const sleds = [...bachelor, ...city].filter((w) => w.tags["piste:type"] === "sled" || w.tags["piste:type"] === "snow_park" && /tub/i.test(w.tags.name ?? ""));
  scene("sled-hills", "winter", sleds.flatMap((w, i) => {
    const line = downhill(densify(w.line, 5, ground));
    if (line.length < 2 || lengthOf(line) < 25) return [];
    return [{ sprite: "sledder", count: clamp(Math.round(lengthOf(line) / 12), 2, 16), motion: "sled", back: 0.2, speed: [4, 7], spread: 8, place: { path: addPath(`sled-${w.id ?? i}`, line) } }];
  }));

  // ---- Summer on Bachelor -----------------------------------------------------------------
  const bikePark = chain(bachelor.filter((w) => w.tags["mtb:scale"] !== undefined || /bike|mtb/i.test(w.tags.name ?? "") || w.tags.bicycle === "designated"));
  scene("bachelor-bike-park", "summer", bikePark.filter((l) => lengthOf(l) > 300).slice(0, 30).map((l, i) => {
    const line = downhill(densify(l, 10, ground));
    return { sprite: "mountain-biker", count: clamp(Math.round(lengthOf(line) / 250), 1, 10), motion: "run", speed: [4, 8], spread: 1, place: { path: addPath(`bike-park-${i}`, line) } };
  }));
  const summit = chain(bachelor.filter((w) => /summit/i.test(w.tags.name ?? "") && /path|footway|track/.test(w.tags.highway ?? "")));
  scene("bachelor-hikers", "summer", summit.filter((l) => lengthOf(l) > 300).slice(0, 3).map((l, i) => {
    const line = densify(l, 10, ground);
    return { sprite: "hiker", count: clamp(Math.round(lengthOf(line) / 150), 2, 30), motion: "shuttle", speed: [0.6, 1.1], spread: 1, place: { path: addPath(`summit-${i}`, line) } };
  }));

  // ---- Town ----------------------------------------------------------------------------------
  const park = (name) => {
    const e = cityOsm.find((x) => (x.tags?.name ?? "").toLowerCase() === name.toLowerCase() && (x.geometry || x.members));
    const pts = e?.geometry ?? e?.members?.flatMap((m) => m.geometry ?? []);
    return pts?.length ? centroid(pts.map((g) => [g.lat, g.lon])) : null;
  };
  // Riverbend Park's polygon may be missing or named otherwise; its put-in is on the west bank by the footbridge.
  const riverbend = park("Riverbend Park") ?? park("Riverbend Community Park") ?? [44.0453, -121.3224], drake = park("Drake Park") ?? [44.0595, -121.3185];
  const river = chain(city.filter((w) => w.tags.waterway === "river" && /deschutes/i.test(w.tags.name ?? "")))[0];
  if (river && riverbend && drake) {
    // OSM draws a river's ways downstream; the Deschutes runs north through town.
    const reach = densify(between(river, riverbend, drake), 8, ground, 0.3);
    scene("river-floaters", "summer", [{ sprite: "floater", count: 70, motion: "run", speed: [0.6, 1.1], spread: 7, place: { path: addPath("float-riverbend-drake", reach) } }]);
  } else report.push(`river-floaters: no river (${!!river}), Riverbend (${!!riverbend}) or Drake (${!!drake})`);

  const pond = city.find((w) => w.id === 142063140);
  if (pond) {
    const random = seeded(142063140), lats = pond.line.map((p) => p[0]), lons = pond.line.map((p) => p[1]), points = [];
    for (let tries = 0; points.length < 40 && tries < 5000; tries++) {
      const p = [Math.min(...lats) + random() * (Math.max(...lats) - Math.min(...lats)), Math.min(...lons) + random() * (Math.max(...lons) - Math.min(...lons))];
      // Well inside: the point and four around it, 8 m out, are all on the pond.
      const m = 8 / 111320, around = [[m, 0], [-m, 0], [0, m * 1.4], [0, -m * 1.4]];
      if (insidePolygon(pond.line, p) && around.every(([a, b]) => insidePolygon(pond.line, [p[0] + a, p[1] + b]))) points.push(p);
    }
    const water = points.map(([lat, lon]) => [round6(lat), round6(lon), Math.round((ground(lat, lon) + 0.3) * 10) / 10]);
    scene("mirror-pond-paddlers", "summer", [
      { sprite: "kayak", count: 14, motion: "wander", spread: 5, place: { points: water.slice(0, 20) } },
      { sprite: "paddleboarder", count: 16, motion: "wander", spread: 5, place: { points: water.slice(20) } },
    ]);
  }

  const wave = cityOsm.find((x) => x.tags?.whitewater || /whitewater|wave/i.test(x.tags?.name ?? ""));
  const waveAt = wave ? (wave.lat ? [wave.lat, wave.lon] : centroid((wave.geometry ?? []).map((g) => [g.lat, g.lon]))) : null;
  if (waveAt) scene("wave-surfers", "summer", [{ sprite: "surfer", count: 3, motion: "wander", spread: 2.5, place: { point: [round6(waveAt[0]), round6(waveAt[1]), Math.round(ground(...waveAt) * 10) / 10] } }]);
  else report.push("wave-surfers: no whitewater feature in OSM, left out");

  const riverTrail = chain(city.filter((w) => /deschutes river trail/i.test(w.tags.name ?? "")));
  const trailActors = (summer) => riverTrail.filter((l) => lengthOf(l) > 400).slice(0, 12).map((l, i) => {
    const line = densify(l, 10, ground), metres = lengthOf(line);
    return { sprite: summer ? ["runner", "runner", "walker"] : ["walker", "runner"], count: clamp(Math.round(metres / (summer ? 90 : 260)), 1, 40), motion: "shuttle", speed: summer ? [1.2, 3.6] : [1.1, 3], spread: 1.2, place: { path: addPath(`river-trail-${i}`, line) } };
  });
  scene("river-trail-runners", "summer", trailActors(true));
  scene("river-trail-winter", "winter", trailActors(false));

  const butte = chain(city.filter((w) => /pilot butte/i.test(w.tags.name ?? "") && /path|footway|track/.test(w.tags.highway ?? "")));
  scene("pilot-butte", "summer", butte.filter((l) => lengthOf(l) > 300).slice(0, 4).map((l, i) => {
    const line = densify(l, 8, ground);
    return { sprite: ["walker", "runner", "hiker"], count: clamp(Math.round(lengthOf(line) / 70), 2, 30), motion: "shuttle", speed: [0.9, 3], spread: 1, place: { path: addPath(`pilot-butte-${i}`, line) } };
  }));

  // Phil's trails: the singletrack west of town. Named paths that bikes may use.
  const phils = { south: 43.995, north: 44.075, west: -121.43, east: -121.345 };
  const singletrack = city.filter((w) => inBox(w.line[0], phils) && w.tags.highway === "path" && w.tags.name && w.tags.bicycle !== "no" && (w.tags["mtb:scale"] !== undefined || w.tags.bicycle === "designated" || w.tags.bicycle === "yes" || w.tags.surface === "dirt" || w.tags.surface === "ground"));
  const byName = {};
  for (const w of singletrack) (byName[w.tags.name] ??= []).push(w);
  const trails = Object.entries(byName).map(([name, list]) => [name, chain(list)[0]]).filter(([, l]) => lengthOf(l) > 500).sort((a, b) => lengthOf(b[1]) - lengthOf(a[1])).slice(0, 40);
  scene("phils-trails-riders", "summer", trails.map(([name, l]) => {
    const line = densify(l, 10, ground);
    return { sprite: "mountain-biker", count: clamp(Math.round(lengthOf(line) / 300), 1, 12), motion: "shuttle", speed: [3.5, 7], spread: 0.6, place: { path: addPath(`phils-${slug(name)}`, line) } };
  }));

  return { scenes, paths, report };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
  const { scenes, paths, report } = await osmScenes(arg("--osm", join(HERE, "out/osm")));
  const folder = join(HERE, "scenes");
  // The generated files are replaced whole; a hand-written scene (no "generated" mark) is kept.
  mkdirSync(join(folder, "paths"), { recursive: true });
  for (const f of readdirSync(join(folder, "paths"))) rmSync(join(folder, "paths", f));
  for (const f of readdirSync(folder).filter((f) => f.endsWith(".json"))) if (JSON.parse(readFileSync(join(folder, f), "utf8")).generated) rmSync(join(folder, f));
  for (const [name, feature] of Object.entries(paths)) writeFileSync(join(folder, "paths", `${name}.geojson`), `${JSON.stringify(feature)}\n`);
  for (const [id, s] of Object.entries(scenes)) writeFileSync(join(folder, `${id}.json`), `${JSON.stringify({ ...s, generated: "life/osm-scenes.js" }, null, 1)}\n`);
  console.log(report.join("\n"));
}
