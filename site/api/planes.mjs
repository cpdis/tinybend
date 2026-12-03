// Live aircraft round Bend and Redmond, for the map's planes (site/life/transit.js). Ported
// from Tiny Perth's site/api/planes.js (2026-12-03).
//
//   GET /api/planes -> { source, planes: [{ flight, lat, lon, alt, gs, track, t, c }] }
//
// Data: adsb.lol (https://adsb.lol), ODbL, free and keyless. One request covers 40 nautical
// miles round a point between Bend Municipal (BDN) and Redmond (RDM), which takes in both
// airports, the town and Mt. Bachelor. Vercel's edge cache answers for 5 s at a time, so all
// visitors share each request, and the visitor sends nothing in. Nothing here costs money or
// writes anything (CLAUDE.md, "Public cost").
//
// Each plane carries what kind it is when the feed knows (site/life/planetypes.js): `t`, the
// ICAO type designator such as E75L, and `c`, the transponder's category such as A3.
export const FEED = "https://api.adsb.lol/v2/point/44.15/-121.2/40";

/** The plane's fields for the map, from one adsb.lol aircraft. */
export function plane(a) {
  return {
    flight: String(a.flight ?? a.hex ?? "").trim().slice(0, 10),
    lat: a.lat,
    lon: a.lon,
    alt: typeof a.alt_baro === "number" ? a.alt_baro : typeof a.alt_geom === "number" ? a.alt_geom : 0, // Feet, near enough above sea level.
    gs: typeof a.gs === "number" ? a.gs : 0, // Knots.
    track: a.track, // Degrees true.
    t: typeof a.t === "string" && /^[A-Z0-9]{2,4}$/.test(a.t) ? a.t : undefined,
    c: typeof a.category === "string" && /^[A-D][0-7]$/.test(a.category) ? a.category : undefined,
  };
}

/** The planes worth drawing from an adsb.lol reply: placed, in the air and going somewhere. */
export const planesFrom = (data) => (data?.ac ?? [])
  .filter((a) => typeof a.lat === "number" && typeof a.lon === "number" && a.alt_baro !== "ground" && typeof a.track === "number")
  .slice(0, 120)
  .map(plane);

// Two guards from Tiny Perth's site/api/planes.js, so strangers can't turn this into traffic for
// adsb.lol. The edge cache keys on the whole address, so /api/planes?x=1 would miss it and reach
// the feed: any query string is refused before the feed is asked. And the last answer (or
// failure) is kept in memory for 2 s, so however many requests get past the edge, each copy of
// this function asks the feed at most once every 2 s.
const FRESH_MS = 2000;
const JSON_TYPE = "application/json; charset=utf-8";
let last = { at: -Infinity, status: 0, text: "" };

export async function GET(request) {
  if (request && new URL(request.url).search) {
    return new Response(JSON.stringify({ error: "This address takes no query string" }), { status: 400, headers: { "content-type": JSON_TYPE, "cache-control": "public, max-age=86400", "cdn-cache-control": "public, s-maxage=86400" } });
  }
  if (Date.now() - last.at >= FRESH_MS) {
    try {
      const reply = await fetch(FEED, { headers: { accept: "application/json", "user-agent": "tinybend.city map (live planes, cached)" }, signal: AbortSignal.timeout(8000) });
      if (!reply.ok) throw new Error(String(reply.status));
      const body = { source: "adsb.lol (ODbL)", planes: planesFrom(await reply.json()) };
      last = { at: Date.now(), status: 200, text: JSON.stringify(body) };
    } catch {
      last = { at: Date.now(), status: 502, text: JSON.stringify({ error: "feed unavailable" }) };
    }
  }
  return last.status === 200
    ? new Response(last.text, { headers: { "content-type": JSON_TYPE, "cache-control": "public, max-age=3", "cdn-cache-control": "public, s-maxage=5, stale-while-revalidate=10" } })
    : new Response(last.text, { status: 502, headers: { "content-type": JSON_TYPE, "cache-control": "public, max-age=30", "cdn-cache-control": "public, s-maxage=60" } });
}

/** For tests: forget the last answer. */
export function forget() { last = { at: -Infinity, status: 0, text: "" }; }
