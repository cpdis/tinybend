// Streets: cars, lamps, live buses and planes (site/life/streets.js and its parts). Checks the
// browser's copy of the camera, the feeds' parsers, the baked roads, lanes and lamp timing.
//   node tests/test_streets.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { project as browserProject } from "../site/life/camera.js";
import { project } from "../render/camera.js";
import { busesFrom, ROUTES } from "../site/api/buses.mjs";
import { planesFrom } from "../site/api/planes.mjs";
import { laneSide, darkness, unpack, locate, busy } from "../site/life/traffic.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// The browser's camera is render/camera.js: same projection at the town, Bachelor and a height.
for (const [lat, lon, h] of [[44.0582, -121.3153, 1100], [43.9792, -121.6886, 2750], [44.1, -121.2, 1500]]) {
  assert.deepEqual(browserProject(lat, lon, h), project(lat, lon, h), `camera at ${lat}, ${lon}`);
}

// Buses: only placed, recent buses near Bend come through, with their route's number and colour.
const now = Date.UTC(2026, 11, 3, 20, 0, 0);
const t = now / 1000;
const feed = { entity: [
  { id: "a", vehicle: { vehicle: { id: "701" }, trip: { route_id: "4385" }, timestamp: t - 20, position: { latitude: 44.0582, longitude: -121.3153, bearing: 90, speed: 8 } } },
  { id: "b", vehicle: { timestamp: t - 20, position: { latitude: 45.5, longitude: -122.6 } } }, // Portland.
  { id: "c", vehicle: { timestamp: t - 900, position: { latitude: 44.06, longitude: -121.31 } } }, // Stale.
  { id: "d", vehicle: { position: { latitude: "44", longitude: -121.3 } } }, // Not a number.
  { id: "e", vehicle: { trip: { route_id: "9999" }, timestamp: t, position: { latitude: 44.07, longitude: -121.3 } } },
] };
const buses = busesFrom(feed, now);
assert.equal(buses.length, 2);
assert.deepEqual(buses[0], { id: "701", lat: 44.0582, lon: -121.3153, bearing: 90, speed: 8, route: "2", colour: "#00a886", at: t - 20 });
assert.equal(buses[1].route, null, "an unknown route is drawn plain");
assert.equal(busesFrom(null).length, 0);
for (const [id, [name, colour]] of Object.entries(ROUTES)) {
  assert.match(id, /^\d+$/); assert.match(name, /^[0-9A-Z]{1,3}$/); assert.match(colour, /^#[0-9a-f]{6}$/);
}

// Planes: in the air with a track; types and categories only when well formed.
const planes = planesFrom({ ac: [
  { hex: "a1", flight: "SKW3401 ", lat: 44.2, lon: -121.1, alt_baro: 9000, gs: 250, track: 180, t: "E75L", category: "A3" },
  { hex: "a2", lat: 44.25, lon: -121.15, alt_baro: "ground", track: 10 },
  { hex: "a3", lat: 44.1, lon: -121.2, alt_baro: 5000 }, // No track.
  { hex: "a4", lat: 44.1, lon: -121.2, alt_geom: 6000, track: 90, t: "<b>", category: "Z9" },
] });
assert.equal(planes.length, 2);
assert.deepEqual(planes[0], { flight: "SKW3401", lat: 44.2, lon: -121.1, alt: 9000, gs: 250, track: 180, t: "E75L", c: "A3" });
assert.equal(planes[1].flight, "a4"); assert.equal(planes[1].alt, 6000);
assert.equal(planes[1].t, undefined); assert.equal(planes[1].c, undefined);

// Neither endpoint takes anything from the visitor, and both are cached at the edge.
for (const f of ["site/api/buses.mjs", "site/api/planes.mjs"]) {
  const src = read(f);
  assert.match(src, /export async function GET\(\)/, `${f} takes no request`);
  assert.match(src, /cdn-cache-control": "public, s-maxage=\d+/, `${f} is edge cached`);
}

// Roads: sane classes, lines and lamps.
const roads = JSON.parse(read("site/life/roads.json"));
assert.equal(roads.classes.length, 7);
assert.ok(roads.roads.length > 2000, "Bend's roads are there");
let km = 0;
for (const r of roads.roads) {
  assert.ok(Number.isInteger(r.c) && r.c >= 0 && r.c < 7);
  assert.equal(r.p.length % 3, 0);
  const pts = unpack(r.p);
  km += pts[pts.length - 1] / 1000;
}
assert.ok(km > 800 && km < 1500, `${km.toFixed(0)} km of road`);
assert.equal(roads.lamps.length % 2, 0);

// Lanes: two-way traffic keeps right. A car going east (+x) has its left to screen-up (-y), so
// its lane, at a negative side, is below the line.
const at = locate(new Float32Array([0, 0, 0, 100, 0, 29.3]), 10, 1, {});
assert.ok(at.ly < 0 && Math.abs(at.lx) < 1e-9, "left of east is up the screen");
assert.ok(laneSide(false, 2, 0) < 0 && laneSide(false, 2, 1) < laneSide(false, 2, 0), "two-way lanes are on the right");
assert.equal(laneSide(true, 2, 0), -laneSide(true, 2, 1), "a one-way road's lanes straddle its line");

// Lamps: off in daylight, on through the dusk, full after dark.
assert.equal(darkness(20), 0); assert.equal(darkness(2), 0);
assert.ok(darkness(-1) > 0 && darkness(-1) < 1);
assert.equal(darkness(-8), 1); assert.equal(darkness(-40), 1); assert.equal(darkness(NaN), 0);

// Traffic: busier at rush hour than at 3 AM.
assert.ok(busy(17, false) > busy(3, false));

// The page loads the layer, and dark mode doesn't filter the light.
const html = read("site/index.html");
assert.match(html, /<script type="module" src="life\/streets\.js"><\/script>/);
assert.match(html, /canvas:not\([^)]*\.lights\)/, "dark mode leaves the lights alone");

console.log("streets: ok");
