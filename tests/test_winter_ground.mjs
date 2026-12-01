// Checks the winter water and cleared-ground lookups on hand-made data:
//   node tests/test_winter_ground.mjs
import assert from "node:assert/strict";
import { winterWaterLookup } from "../look/osm-water.js";
import { clearedLookup } from "../look/osm-roads.js";

const ring = (lat, lon, d) => [[lat, lon], [lat + d, lon], [lat + d, lon + d], [lat, lon + d], [lat, lon]].map(([a, b]) => ({ lat: a, lon: b }));
const pond = (lat, lon, d, id, tags) => ({ type: "way", id, tags: { natural: "water", ...tags }, geometry: ring(lat, lon, d) });
const road = (lat, id, tags) => ({ type: "way", id, tags, geometry: [{ lat, lon: -121.3 }, { lat, lon: -121.29 }] });
const metres = (m) => m / 111_132;

const { lookup: water, frozen } = await winterWaterLookup({
  elements: [
    pond(44.05, -121.32, 0.002, 1, { water: "river" }), // the river: open
    pond(44.06, -121.32, 0.002, 2, { water: "pond" }), // a still pond: frozen
    pond(44.0605, -121.3195, 0.0005, 3, { water: "river" }), // a river channel inside a pond outline: open wins
    pond(44.07, -121.32, 0.002, 4, { water: "canal" }), // a canal drawn as an area: drained
    road(44.08, 5, { waterway: "canal" }), // a canal line: drained
  ],
});
assert.equal(water(44.051, -121.319), "open", "on the river");
assert.equal(water(44.0615, -121.3185), "frozen", "on the pond");
assert.equal(water(44.0607, -121.3193), "open", "on the river inside the pond");
assert.equal(water(44.071, -121.319), "canal", "on a canal area");
assert.equal(water(44.08 + metres(2), -121.295), "canal", "on a canal line");
assert.equal(water(44.09, -121.295), null, "on land");
assert.deepEqual(frozen.map((w) => w.ref), ["way/2"], "only the pond is listed as frozen");

const cleared = await clearedLookup({
  elements: [
    road(44.05, 1, { highway: "primary" }), // no lanes tag: 3 lanes, 5.4 m either side
    road(44.06, 2, { highway: "secondary", lanes: "4" }), // 7.2 m either side
    road(44.07, 3, { highway: "tertiary", tunnel: "yes" }), // under ground: not shown
    { type: "way", id: 4, tags: { amenity: "parking" }, geometry: ring(44.08, -121.3, 0.001) },
  ],
});
assert.equal(cleared(44.05 + metres(5), -121.295), "road", "5 m from a primary's centre line");
assert.equal(cleared(44.05 + metres(7), -121.295), null, "7 m from a primary's centre line");
assert.equal(cleared(44.06 + metres(7), -121.295), "road", "7 m from a four-lane secondary");
assert.equal(cleared(44.07, -121.295), null, "over a tunnel");
assert.equal(cleared(44.0805, -121.2995), "parking", "in a car park");
console.log("winter ground: ok");
