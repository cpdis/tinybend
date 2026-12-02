// Mt. Bachelor's lift and run report, trimmed and cached, for the map's live lifts and trail
// map (site/live/bachelor.js). The resort publishes it as open JSON (the same feed its own
// conditions page reads); this passes on only names and states, so the browser never calls
// anyone else's server and the resort sees at most one request per cache period per region.
//
//   GET /api/bachelor  ->  { at, lifts: [[name, status, season]], trails: [[name, status, type, season]] }
//
// No keys, nothing written, nothing that costs money: Vercel's edge cache answers almost every
// request (s-maxage), and a failure answers 502 with a short cache so the page falls back to
// the drawn day.
const FEED = "https://api.mtbachelor.com/api/v1/dor/drupal";
const CACHE = "public, max-age=60, s-maxage=300, stale-while-revalidate=900";

async function list(what) {
  const reply = await fetch(`${FEED}/${what}`, { headers: { accept: "application/json", "user-agent": "tinybend.city map (lift report, cached)" }, signal: AbortSignal.timeout(8000) });
  if (!reply.ok) throw new Error(`${what}: ${reply.status}`);
  const body = await reply.json();
  return Array.isArray(body) ? body : Object.values(body ?? {});
}

const text = (v, n = 80) => String(v ?? "").slice(0, n);

export async function GET() {
  try {
    const [lifts, trails] = await Promise.all([list("lifts"), list("trails")]);
    const body = {
      at: new Date().toISOString(),
      source: "Mt. Bachelor lift and trail report",
      lifts: lifts.slice(0, 60).map((l) => [text(l.name), text(l.status, 20), text(l.season, 10)]),
      trails: trails.slice(0, 400).map((t) => [text(t.name), text(t.status, 20), text(t.type, 30), text(t.season, 10)]),
    };
    return new Response(JSON.stringify(body), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": CACHE } });
  } catch (error) {
    return new Response(JSON.stringify({ error: "report unavailable" }), { status: 502, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=30, s-maxage=60" } });
  }
}
