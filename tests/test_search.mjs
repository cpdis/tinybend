// Checks the site's search index (site/search/, built by look/site-places.js): node tests/test_search.mjs
// - every place and address is on the published map,
// - the names people try first are there, and Bend's street names are shortened as signed,
// - the files stay small enough to load on first use.
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";

const root = new URL("..", import.meta.url);
const read = (f) => JSON.parse(readFileSync(new URL(`site/search/${f}`, root), "utf8"));
const places = read("places.json"), addresses = read("addresses.json");
// The published v1 tiles.json, as tests/test_site.mjs.
const V1 = { x: -112229, y: -21792, width: 147456, height: 81920 };
const onMap = (x, y) => x >= V1.x && y >= V1.y && x < V1.x + V1.width && y < V1.y + V1.height;

assert.ok(places.length > 5000, `only ${places.length} places`);
for (const [name, kind, x, y, span] of places) {
  assert.ok(name && kind && Number.isFinite(span), `bad entry ${name}`);
  assert.ok(onMap(x, y), `${name} (${kind}) is off the map at ${x}, ${y}`);
}
const has = (name, kind) => places.some((p) => p[0] === name && (!kind || p[1] === kind));
for (const [name, kind] of [["Drake Park", "Park"], ["NW Wall St", "Street"], ["Pine Marten Express", "Lift"], ["Mount Bachelor"], ["Pilot Butte"]]) {
  assert.ok(has(name, kind), `${name} missing`);
}
assert.ok(!places.some((p) => p[0].startsWith("Northwest ") && p[1] === "Street"), "a street name was not shortened");

const streets = Object.keys(addresses);
assert.ok(streets.length > 1000, `only ${streets.length} streets with addresses`);
let count = 0;
for (const [street, homes] of Object.entries(addresses)) {
  for (const [n, x, y] of homes) {
    count++;
    assert.ok(onMap(x, y), `${n} ${street} is off the map`);
  }
}
assert.ok(addresses["NW Wall St"]?.some(([n]) => n === 1001), "1001 NW Wall St missing");

for (const f of ["places.json", "addresses.json"]) {
  const size = statSync(new URL(`site/search/${f}`, root)).size;
  assert.ok(size < 1.5e6, `${f} is ${size} bytes`);
}
console.log(`search ok: ${places.length} places, ${count} addresses on ${streets.length} streets`);
