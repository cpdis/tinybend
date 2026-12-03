// Streets: cars, lamps, live buses and planes (site/life/streets.js and its parts). Checks the
// browser's copy of the camera, the feeds' parsers, the baked roads, lanes and lamp timing.
//   node tests/test_streets.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { project as browserProject } from "../site/life/camera.js";
import { project } from "../render/camera.js";
import { busesFrom, ROUTES, GET as getBuses, forget as forgetBuses } from "../site/api/buses.mjs";
import { planesFrom, GET as getPlanes, forget as forgetPlanes } from "../site/api/planes.mjs";
import { laneSide, darkness, unpack, locate, busy, makeTraffic, roadSnapper, SHORT } from "../site/life/traffic.js";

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
  assert.match(src, /cdn-cache-control": "public, s-maxage=\d+/, `${f} is edge cached`);
}
// Tiny Perth's two guards: a query string (which would miss the edge cache) never reaches the
// feed, and however many requests come, each copy asks the feed at most once in a few seconds.
{
  const realFetch = globalThis.fetch;
  let asked = 0;
  globalThis.fetch = async () => { asked++; return new Response(JSON.stringify({ entity: [], ac: [] }), { status: 200 }); };
  try {
    for (const [GET, forget, path] of [[getBuses, forgetBuses, "buses"], [getPlanes, forgetPlanes, "planes"]]) {
      forget(); asked = 0;
      const refused = await GET(new Request(`https://www.tinybend.city/api/${path}?x=1`));
      assert.equal(refused.status, 400, `${path}: a query string is refused`);
      assert.equal(asked, 0, `${path}: a query string never asks the feed`);
      const replies = await Promise.all([1, 2, 3, 4, 5].map(() => GET(new Request(`https://www.tinybend.city/api/${path}`))));
      for (const r of replies) assert.equal(r.status, 200);
      assert.ok(asked >= 1 && asked <= 5, `${path}: asked ${asked} times`); // Concurrent first requests may each ask once.
      const before = asked;
      await GET(new Request(`https://www.tinybend.city/api/${path}`));
      assert.equal(asked, before, `${path}: a request within the fresh window is answered from memory`);
      globalThis.fetch = async () => { asked++; throw new Error("down"); };
      forget();
      assert.equal((await GET(new Request(`https://www.tinybend.city/api/${path}`))).status, 502, `${path}: a failure is a 502`);
      const failed = asked;
      assert.equal((await GET(new Request(`https://www.tinybend.city/api/${path}`))).status, 502);
      assert.equal(asked, failed, `${path}: a failure is remembered too, so a dead feed isn't hammered`);
      globalThis.fetch = async () => { asked++; return new Response(JSON.stringify({ entity: [], ac: [] }), { status: 200 }); };
      forget();
    }
  } finally { globalThis.fetch = realFetch; }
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

// Short chains carry no cars (they would only blink), and long ones do.
{
  const line = (metres) => { const out = [], n = Math.ceil(metres / 25); let lx = 0, lm = 0; out.push(0, 0, 0); for (let k = 1; k <= n; k++) { const m = Math.round((metres * k) / n), x = Math.round(m / 0.293); out.push(x - lx, 0, m - lm); lx = x; lm = m; } return out; };
  const t = makeTraffic({ roads: [{ c: 6, o: 0, l: 1, p: line(100) }, { c: 6, o: 0, l: 1, p: line(400) }] }, Math.random);
  assert.deepEqual(t.all.map((lane) => lane.short), [true, true, false, false]);
  assert.equal(SHORT, 150);
  const real = makeTraffic(roads, Math.random).all;
  const share = real.filter((lane) => lane.short).length / real.length;
  assert.ok(share > 0.1 && share < 0.6, `${(share * 100).toFixed(0)}% of lanes are short`);
}

// Buses snap to the kerb lane of the nearest road, on the right of the way they face.
{
  // A two-way, one-lane street running east along y = 1000, and a one-way street going east along y = 3000.
  const east = (y) => [0, y, 0, 3413, 0, 1000];
  const snap = roadSnapper({ roads: [{ c: 6, o: 0, l: 1, p: east(1000) }, { c: 2, o: 1, l: 2, p: east(3000) }] });
  const pxY = (m) => (m / 0.293) * Math.SQRT1_2; // Ground metres north-south to camera px.
  const eb = snap(1000, 1000 - pxY(2), 1, 0); // 2 m north of the line, facing east.
  assert.ok(eb && eb.y > 1000, "eastbound sits south of the line, on its right");
  assert.ok(Math.abs((eb.y - 1000) / pxY(1) - 2.45) < 0.05, `eastbound is 2.45 m right of the line (lane middle 1.65 m, then 0.8 m), got ${((eb.y - 1000) / pxY(1)).toFixed(2)}`);
  assert.ok(eb.fx > 0 && Math.abs(eb.fy) < 1e-9, "and faces along the road");
  const wb = snap(1000, 1000 + pxY(2), -1, 0);
  assert.ok(wb && wb.y < 1000 && wb.fx < 0, "westbound sits north of the line, facing west");
  assert.equal(snap(1000, 1000 - pxY(20), 1, 0), null, "nothing within 12 m: left where the feed puts it");
  assert.equal(snap(1000, 3000, -1, 0), null, "never the wrong way up a one-way street");
  const one = snap(1000, 3000, 1, 0);
  assert.ok(one && one.y > 3000, "a one-way street's kerb lane is on its right");
}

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

// The Bend North Corridor as the render saw it: today's roads there are swapped for June 2024's,
// and the Parkway the map shows (the old curve onto 3rd Street) is among them.
{
  const { asRendered } = await import("../life/bake-roads.js");
  const era = JSON.parse(read("life/osm-as-rendered.json"));
  const raw = { ways: [[era.drop[0], "residential", "", "", "", "", "Today", "", [0, 0]], [1, "residential", "", "", "", "", "Elsewhere", "", [0, 0]]], nodes: [[9, 4409000, -12130000, "traffic_signals", ""], [8, 4405800, -12131500, "traffic_signals", ""]] };
  const out = asRendered(raw, era);
  assert.ok(!out.ways.some((w) => w[6] === "Today"), "a way edited since the cut is dropped");
  assert.ok(out.ways.some((w) => w[6] === "Elsewhere"), "ways outside the list stay");
  assert.ok(out.ways.some((w) => w[0] === 765164519 && w[6] === "Bend Parkway"), "the old Parkway curve is back");
  assert.ok(!out.nodes.some((n) => n[0] === 9) && out.nodes.some((n) => n[0] === 8), "only nodes in the box are swapped");
  assert.ok(out.ways.every((w) => w.length === 9));
}

console.log("streets: ok");
