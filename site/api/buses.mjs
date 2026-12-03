// Cascades East Transit's buses where they are now, for the map's live buses (site/life/transit.js).
//
//   GET /api/buses -> { at, source, buses: [{ id, lat, lon, bearing, speed, route, at }] }
//
// CET publishes GTFS-Realtime vehicle positions through Passio, free and keyless, and says on
// its GTFS page that the feeds are "authorized for testing and production purposes" for public
// apps (https://cascadeseasttransit.com/gtfs/). This reads the feed's JSON form and passes on
// only what the map draws: where each bus is, which way it faces and its route. The browser
// never calls Passio; Vercel's edge cache answers for 10 s at a time, so Passio sees at most a
// request every 10 s from each region however many people watch. The visitor sends nothing in.
// Nothing here costs money or writes anything (CLAUDE.md, "Public cost").
export const FEED = "https://passio3.com/cet/passioTransit/gtfs/realtime/vehiclePositions.json";
// CET's route_id to its number and colour, from the static GTFS's routes.txt (read 2026-12-03).
// The bus's blue band is drawn in its route's colour. A route_id CET adds later is simply plain.
export const ROUTES = {
  "5814": ["9", "#ffc60b"],
  "8060": ["8", "#5a3e2b"],
  "6251": ["A", "#cc3333"],
  "4385": ["2", "#00a886"],
  "4957": ["5", "#f89838"],
  "4388": ["25", "#c85d45"],
  "4398": ["11", "#00a9d1"],
  "4397": ["7", "#006838"],
  "4392": ["30", "#f89839"],
  "5394": ["19", "#990000"],
  "4543": ["18", "#235741"],
  "4393": ["3", "#175ea1"],
  "4394": ["4", "#583e90"],
  "6252": ["B", "#175ea1"],
  "4387": ["24", "#4268af"],
  "4386": ["22", "#72be44"],
  "4389": ["26", "#ef3d3a"],
  "4396": ["6", "#d43285"],
  "5395": ["17", "#294a7b"],
  "4391": ["29", "#ed2690"],
  "4390": ["28", "#983795"],
  "4384": ["1", "#cc3333"],
  "4399": ["20", "#fecd0b"],
  "9159": ["21", "#004e64"],
};
const MAX_AGE_S = 300; // A position older than this is a bus that has stopped reporting: left out.

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** The buses worth drawing from a feed reply: placed, recent, inside a wide box round Bend and Bachelor. */
export function busesFrom(data, now = Date.now()) {
  const out = [];
  for (const e of data?.entity ?? []) {
    const v = e?.vehicle, p = v?.position;
    const lat = num(p?.latitude), lon = num(p?.longitude);
    if (lat === null || lon === null || lat < 43.8 || lat > 44.4 || lon < -121.9 || lon > -121.0) continue;
    const at = num(v.timestamp);
    if (at !== null && now / 1000 - at > MAX_AGE_S) continue;
    const route = String(v.trip?.route_id ?? "").slice(0, 12);
    out.push({
      id: String(v.vehicle?.id ?? e.id ?? "").slice(0, 16),
      lat: Math.round(lat * 1e6) / 1e6,
      lon: Math.round(lon * 1e6) / 1e6,
      bearing: num(p.bearing),
      speed: num(p.speed), // Metres a second.
      route: ROUTES[route]?.[0] ?? null,
      colour: ROUTES[route]?.[1] ?? null,
      at,
    });
  }
  return out.slice(0, 80);
}

export async function GET() {
  try {
    const reply = await fetch(FEED, { headers: { accept: "application/json", "user-agent": "tinybend.city map (live buses, cached)" }, signal: AbortSignal.timeout(8000) });
    if (!reply.ok) throw new Error(String(reply.status));
    const body = { at: new Date().toISOString(), source: "Cascades East Transit GTFS-Realtime (Passio)", buses: busesFrom(await reply.json()) };
    return new Response(JSON.stringify(body), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=5", "cdn-cache-control": "public, s-maxage=10, stale-while-revalidate=20" } });
  } catch {
    return new Response(JSON.stringify({ error: "feed unavailable" }), { status: 502, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=30", "cdn-cache-control": "public, s-maxage=60" } });
  }
}
