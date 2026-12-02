// Live weather for the map's Live season: snow on the ground and what is falling, per box.
//
//   GET /api/weather -> { at, town: {...}, bachelor: {...}, metar }
//
// Open-Meteo (free, keyless, read-only; CC BY 4.0) for one point downtown and one at West
// Village, and Bend Municipal's METAR from aviationweather.gov (Redmond as fallback) for town
// fog and cloud. Nothing here takes input from the visitor, calls a model or anything paid, and
// Vercel's edge cache answers almost every request: about four function runs an hour in all,
// however many people visit (PLAN.md, "Live snow and weather"; CLAUDE.md, "Public cost").
export const POINTS = { town: [44.0582, -121.3153], bachelor: [43.9906, -121.6787] };
export const SNOW_LINE_M = 0.03; // Snow depth (m) at or above which a box shows the winter map.

const OPEN_METEO = "https://api.open-meteo.com/v1/forecast";
const METAR = "https://aviationweather.gov/api/data/metar";

/** WMO weather code to what falls: "snow", "rain", "fog" or null. */
export function falling(code) {
  if ([71, 73, 75, 77, 85, 86].includes(code)) return "snow";
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99].includes(code)) return "rain";
  if ([45, 48].includes(code)) return "fog";
  return null;
}
/** How hard it falls, 0 to 1, from the WMO code. */
export function intensity(code) {
  if ([51, 56, 61, 66, 71, 77, 80, 85].includes(code)) return 0.35;
  if ([53, 63, 73, 81].includes(code)) return 0.65;
  if ([55, 57, 65, 67, 75, 82, 86, 95, 96, 99].includes(code)) return 1;
  return 0;
}

/** One box's weather from an Open-Meteo answer for its point. */
export function boxFrom(answer) {
  const c = answer?.current ?? {};
  // snow_depth is hourly in Open-Meteo: take the hour we are in.
  const times = answer?.hourly?.time ?? [], depths = answer?.hourly?.snow_depth ?? [];
  const hour = (c.time ?? "").slice(0, 13);
  const k = times.findIndex((t) => t.slice(0, 13) === hour);
  const depth = k >= 0 ? depths[k] : depths.find((d) => Number.isFinite(d)) ?? null;
  const code = Number.isFinite(c.weather_code) ? c.weather_code : null;
  return {
    snowDepth: Number.isFinite(depth) ? depth : null,
    season: Number.isFinite(depth) && depth >= SNOW_LINE_M ? "winter" : "summer",
    code, falling: falling(code), intensity: intensity(code),
    tempF: Number.isFinite(c.temperature_2m) ? Math.round(c.temperature_2m) : null,
    cloud: Number.isFinite(c.cloud_cover) ? c.cloud_cover : null,
    wind: Number.isFinite(c.wind_speed_10m) ? c.wind_speed_10m : null,
    day: c.is_day === 1,
  };
}

export async function weather(fetcher = fetch) {
  const q = new URLSearchParams({
    latitude: [POINTS.town[0], POINTS.bachelor[0]].join(","),
    longitude: [POINTS.town[1], POINTS.bachelor[1]].join(","),
    current: "weather_code,temperature_2m,cloud_cover,wind_speed_10m,is_day",
    hourly: "snow_depth", forecast_days: "1", past_days: "1",
    temperature_unit: "fahrenheit", wind_speed_unit: "mph", timezone: "America/Los_Angeles",
  });
  const [meteo, metar] = await Promise.all([
    fetcher(`${OPEN_METEO}?${q}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetcher(`${METAR}?ids=KBDN,KRDM&format=json`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  const [town, bachelor] = Array.isArray(meteo) ? meteo : [null, null];
  const report = Array.isArray(metar) ? metar.find((m) => m.icaoId === "KBDN") ?? metar.find((m) => m.icaoId === "KRDM") : null;
  return {
    at: new Date().toISOString(),
    ok: !!(town && bachelor),
    town: boxFrom(town),
    bachelor: boxFrom(bachelor),
    metar: report ? { station: report.icaoId, raw: String(report.rawOb ?? "").slice(0, 200), fog: /\b(FG|BR)\b/.test(report.rawOb ?? "") } : null,
    credit: "Weather: Open-Meteo (CC BY 4.0) and NOAA aviationweather.gov",
  };
}

export async function GET() {
  const body = await weather();
  // Cached at Vercel's edge for 15 minutes, then served stale for up to an hour while it refreshes.
  return new Response(JSON.stringify(body), {
    status: body.ok ? 200 : 502,
    headers: { "content-type": "application/json", "cache-control": "public, max-age=300", "cdn-cache-control": "public, s-maxage=900, stale-while-revalidate=3600" },
  });
}
