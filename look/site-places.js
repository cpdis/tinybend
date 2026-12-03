// Builds the site's search index: every named place and every address inside the two drawn
// boxes, projected to map pixels on their own ground.
//
//   uv run --with pyarrow python look/overture-search.py    (free, public S3, under a minute)
//   node look/site-places.js [overture.json] [out-folder]
//
// In: look/out/search/overture.json from Overture Maps (OpenStreetMap, county address points
// and other open data). Out: site/search/places.json and site/search/addresses.json, static
// files the viewer loads on first use. Nothing is looked up from the browser, so search costs
// nothing however much it's used.
//
// places.json:    [[name, kind, x, y, span], ...] in map pixels. Streets and trails come in
//                 many pieces; pieces of one name within 600 m of each other become one entry,
//                 framed around them all. One name twice within 600 m (a park as a place and
//                 as land use) is kept once, as the more specific source.
// addresses.json: { "NW Wall St": [[number, x, y], ...], ... }, numbers sorted, so a number
//                 that isn't mapped can land between its neighbours.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { groundProjector, CITY } from "../render/dem.js";

const here = new URL(".", import.meta.url);
const [inPath = new URL("out/search/overture.json", here).pathname, outDir = new URL("../site/search/", here).pathname] = process.argv.slice(2);
const project = await groundProjector();
const boxes = Object.values(CITY.areas).map((a) => a.box);
const inside = (lat, lon) => boxes.some((b) => lat >= b.south && lat <= b.north && lon >= b.west && lon <= b.east);
const MPP = CITY.camera.metresPerPixel;
const source = JSON.parse(readFileSync(inPath, "utf8"));

const nice = (v) => { const s = String(v).split(";")[0].replaceAll("_", " "); return s[0].toUpperCase() + s.slice(1); };
// "Northwest Wall Street" is shown as Bend's signs write it, "NW Wall St". Search matches either.
const SHORT = { Northwest: "NW", Northeast: "NE", Southwest: "SW", Southeast: "SE", Street: "St", Avenue: "Ave", Road: "Rd", Drive: "Dr", Lane: "Ln", Court: "Ct", Place: "Pl", Boulevard: "Blvd", Circle: "Cir", Parkway: "Pkwy", Highway: "Hwy", Terrace: "Ter" };
const shortStreet = (name) => name.split(" ").map((w, i, all) => (i === 0 || i === all.length - 1 ? SHORT[w] ?? w : w)).join(" ");

/** A readable kind, or null to leave the feature out. Lower `order` wins a same-name clash. */
function kindOf({ kind, detail }) {
  if (kind === "division") return ["neighborhood", "microhood", "macrohood"].includes(detail) ? ["Neighbourhood", 0] : detail === "locality" ? ["Town", 0] : null;
  if (kind === "land") return detail === "tree" || detail === "grass" ? null : [nice(detail), 1];
  if (kind === "water") return detail === "ditch" || detail === "canal" ? ["Canal", 1] : [nice(detail ?? "water"), 1];
  if (kind === "land_use") {
    if (detail === "downhill") return ["Ski run", 1];
    if (detail === "nordic") return ["Nordic trail", 1];
    if (/^(residential|retail|commercial|industrial|education|medical)$/.test(detail)) return ["District", 3];
    return [nice(detail ?? "area"), 1];
  }
  if (kind === "infrastructure") {
    if (/lift|gondola|tow|cable_car|aerialway|t-bar|platter|magic_carpet/.test(detail ?? "")) return ["Lift", 1];
    if (/^(bridge|tower|dam|weir|pier|viewpoint|trailhead)$/.test(detail ?? "")) return [nice(detail), 2];
    return null;
  }
  if (kind === "street") return ["Street", 2];
  if (kind === "trail") return [detail === "cycleway" ? "Bike path" : "Trail", 1];
  if (kind === "place") {
    if (detail === "geographic_entities" || !detail) return ["Place", 2];
    if (detail === "park" || detail === "national_park" || detail === "state_park") return ["Park", 1];
    return [nice(detail), 2];
  }
  return null;
}

const named = new Map(); // `${kind}\t${name}` -> pieces
let outside = 0;
for (const f of source.named) {
  const k = kindOf(f);
  if (!k) continue;
  const [w, s, e, n] = f.box;
  const lat = (s + n) / 2, lon = (w + e) / 2;
  if (!inside(lat, lon)) { outside++; continue; }
  const corners = [[s, w], [s, e], [n, w], [n, e]].filter(([a, b]) => inside(a, b)).map(([a, b]) => project(a, b));
  const c = project(lat, lon);
  const name = k[0] === "Street" ? shortStreet(f.name) : f.name;
  const key = `${k[0]}\t${name}`;
  if (!named.has(key)) named.set(key, { order: k[1], pieces: [] });
  named.get(key).pieces.push({ x: c.x, y: c.y, corners: corners.length ? corners : [c] });
}

const addresses = new Map(); // street -> Map(number -> point)
for (const [number, street, , lat, lon] of source.addresses) {
  if (!inside(lat, lon)) { outside++; continue; }
  const key = shortStreet(street);
  if (!addresses.has(key)) addresses.set(key, new Map());
  const homes = addresses.get(key);
  if (!homes.has(number)) homes.set(number, project(lat, lon)); // one point per number, not per unit
}

// Pieces of one name close together are one thing; far apart (two "Pine Ridge" streets) are two.
const JOIN = 600 / MPP;
const entries = [];
for (const [key, { order, pieces }] of named) {
  const [kind, name] = key.split("\t");
  const groups = [];
  for (const p of pieces) {
    const near = groups.filter((g) => g.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < JOIN));
    for (const g of near) groups.splice(groups.indexOf(g), 1);
    groups.push(near.flat().concat(p));
  }
  for (const g of groups) {
    const pts = g.flatMap((p) => p.corners);
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    entries.push({ name, kind, order, x: (x0 + x1) / 2, y: (y0 + y1) / 2, span: Math.max(x1 - x0, y1 - y0) * 1.2, n: g.length });
  }
}
// One name in one spot once: Drake Park the park beats Drake Park the place listing.
entries.sort((a, b) => a.order - b.order || b.span - a.span);
const kept = [];
for (const e of entries) {
  const lower = e.name.toLowerCase();
  if (kept.some((k) => k.name.toLowerCase() === lower && Math.hypot(k.x - e.x, k.y - e.y) < JOIN + k.span / 2)) continue;
  kept.push(e);
}
const places = kept.map((e) => [e.name, e.kind, Math.round(e.x), Math.round(e.y), Math.round(e.span)]);
places.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));

const houseNumber = (n) => parseFloat(n) || 0;
const byStreet = {};
let addressCount = 0;
for (const street of [...addresses.keys()].sort()) {
  const list = [...addresses.get(street)].map(([n, p]) => [n, Math.round(p.x), Math.round(p.y)]);
  list.sort((a, b) => houseNumber(a[0]) - houseNumber(b[0]) || String(a[0]).localeCompare(b[0]));
  byStreet[street] = list.map(([n, x, y]) => [/^\d+$/.test(n) ? Number(n) : n, x, y]);
  addressCount += list.length;
}

mkdirSync(outDir, { recursive: true });
writeFileSync(`${outDir}/places.json`, JSON.stringify(places));
writeFileSync(`${outDir}/addresses.json`, JSON.stringify(byStreet));
const kinds = {};
for (const p of places) kinds[p[1]] = (kinds[p[1]] ?? 0) + 1;
const top = Object.entries(kinds).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, n]) => `${n} ${k}`).join(", ");
console.log(`Overture ${source.release}: ${places.length} places (${top}); ${addressCount} addresses on ${Object.keys(byStreet).length} streets; ${outside} outside both boxes`);
