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

export async function GET() {
  try {
    const reply = await fetch(FEED, { headers: { accept: "application/json", "user-agent": "tinybend.city map (live planes, cached)" }, signal: AbortSignal.timeout(8000) });
    if (!reply.ok) throw new Error(String(reply.status));
    const body = { source: "adsb.lol (ODbL)", planes: planesFrom(await reply.json()) };
    return new Response(JSON.stringify(body), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=3", "cdn-cache-control": "public, s-maxage=5, stale-while-revalidate=10" } });
  } catch {
    return new Response(JSON.stringify({ error: "feed unavailable" }), { status: 502, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=30", "cdn-cache-control": "public, s-maxage=60" } });
  }
}
