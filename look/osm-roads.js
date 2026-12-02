// Which ground the ploughs clear, from OpenStreetMap, for the winter teacher's clear-ground
// sentence and the winter check. The map data downloads once (on the Mac: the cloud can't reach
// Overpass) and is kept in look/out/osm-roads.json.
//
// Cleared: arterials and collectors (trunk, primary, secondary, tertiary and their links) to
// their carriageway's edge, and surface car parks. Residential streets and service roads are
// left as packed snow: the prompt draws them with tyre tracks.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const city = JSON.parse(readFileSync(join(here, "..", "cities", "bend.json"), "utf8"));
const MARGIN = 0.01; // Degrees around the boxes, as look/osm-water.js.
const boxes = Object.values(city.areas).map((a) => a.box);
const [SOUTH, WEST, NORTH, EAST] = [
  Math.min(...boxes.map((b) => b.south)) - MARGIN,
  Math.min(...boxes.map((b) => b.west)) - MARGIN,
  Math.max(...boxes.map((b) => b.north)) + MARGIN,
  Math.max(...boxes.map((b) => b.east)) + MARGIN,
];
const BBOX = [SOUTH, WEST, NORTH, EAST].map((v) => v.toFixed(3)).join(",");
const CACHE = join(here, "out", "osm-roads.json");
const BANDS = 400;
const M_PER_DEG_LAT = 111_132;
const LANE = 3.6; // Metres per lane, with the shoulder: Oregon's arterials are 3.3 to 3.6 m lanes.
// Lanes when OSM has no lanes tag. Bend's arterials are mostly two or three lanes, the parkway four.
const LANES = { trunk: 4, primary: 3, secondary: 2, tertiary: 2 };
const CLEARED = /^(trunk|primary|secondary|tertiary)(_link)?$/;

async function fetchRoads() {
  if (existsSync(CACHE)) return JSON.parse(readFileSync(CACHE, "utf8"));
  const query = `[out:json][timeout:240];(
    way["highway"~"^(trunk|primary|secondary|tertiary)(_link)?$"](${BBOX});
    way["amenity"="parking"]["parking"!~"^(underground|multi-storey|rooftop)$"](${BBOX});
    relation["amenity"="parking"](${BBOX});
  );out geom;`;
  const response = await fetch("https://overpass-api.de/api/interpreter", {
    method: "POST",
    body: new URLSearchParams({ data: query }),
    headers: { "User-Agent": "tinybend/0.1" },
  });
  if (!response.ok) throw new Error(`Overpass returned ${response.status}`);
  const data = await response.json();
  mkdirSync(dirname(CACHE), { recursive: true });
  writeFileSync(CACHE, JSON.stringify(data));
  return data;
}

/** A road's half width in metres, from its width or lanes tag, or its class. */
function halfWidth(tags) {
  const width = Number.parseFloat(tags.width);
  if (Number.isFinite(width) && width > 0) return width / 2;
  const lanes = Number.parseInt(tags.lanes, 10);
  const kind = tags.highway.replace("_link", "");
  const n = Number.isFinite(lanes) && lanes > 0 ? lanes : tags.highway.endsWith("_link") ? 1 : LANES[kind] ?? 2;
  return (n * LANE) / 2;
}

function byBand(segments, pad = () => 0) {
  const bands = Array.from({ length: BANDS }, () => []);
  const band = (lat) => Math.min(BANDS - 1, Math.max(0, Math.floor(((lat - SOUTH) / (NORTH - SOUTH)) * BANDS)));
  for (const s of segments) {
    const p = pad(s);
    for (let i = band(Math.min(s[0].lat, s[1].lat) - p); i <= band(Math.max(s[0].lat, s[1].lat) + p); i++) bands[i].push(s);
  }
  return (lat) => bands[band(lat)];
}

/**
 * Returns cleared(lat, lon): "road" on a ploughed carriageway, "parking" in a ploughed car park,
 * or null. Bridges count (they are ploughed); tunnels don't (they show nothing).
 */
export async function clearedLookup(osm) {
  const data = osm ?? (await fetchRoads());
  const lines = [];
  const outlines = [];
  for (const [index, el] of data.elements.entries()) {
    const t = el.tags ?? {};
    if (el.type === "way" && t.highway && CLEARED.test(t.highway)) {
      if (t.tunnel && t.tunnel !== "no") continue;
      const half = halfWidth(t);
      for (let i = 1; i < el.geometry.length; i++) lines.push([el.geometry[i - 1], el.geometry[i], half]);
    } else if (t.amenity === "parking") {
      const rings = el.type === "way" ? [el.geometry] : (el.members ?? []).map((m) => m.geometry).filter(Boolean);
      for (const ring of rings) for (let i = 1; i < ring.length; i++) outlines.push([ring[i - 1], ring[i], index]);
    }
  }
  const linesAt = byBand(lines, ([, , half]) => half / M_PER_DEG_LAT);
  const outlinesAt = byBand(outlines);
  return (lat, lon) => {
    const k = Math.cos((lat * Math.PI) / 180) * M_PER_DEG_LAT;
    for (const [a, b, half] of linesAt(lat)) {
      const [ax, ay] = [(a.lon - lon) * k, (a.lat - lat) * M_PER_DEG_LAT];
      const [dx, dy] = [(b.lon - a.lon) * k, (b.lat - a.lat) * M_PER_DEG_LAT];
      const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
      if ((ax + t * dx) ** 2 + (ay + t * dy) ** 2 <= half * half) return "road";
    }
    const odd = new Set();
    for (const [a, b, element] of outlinesAt(lat)) {
      if (a.lat > lat === b.lat > lat) continue;
      const x = a.lon + ((lat - a.lat) / (b.lat - a.lat)) * (b.lon - a.lon);
      if (x < lon) odd.has(element) ? odd.delete(element) : odd.add(element);
    }
    return odd.size ? "parking" : null;
  };
}
