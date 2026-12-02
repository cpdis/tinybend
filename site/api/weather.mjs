// Live weather for the map's Live season: snow on the ground and what is falling, per box.
//
//   GET /api/weather -> { at, town: {...}, bachelor: {...}, metar, river, air }
//
// Open-Meteo (free, keyless, read-only; CC BY 4.0) for one point downtown and one at West
// Village, and Bend Municipal's METAR from aviationweather.gov (Redmond as fallback) for town
// fog and cloud. The Deschutes' flow from the gauge at Benham Falls, run by the Oregon Water
// Resources Department (OWRD; USGS ran it until 1991 and its feeds still list that old series), which
// sets how many floaters and surfers there are, and the air quality downtown, which brings the
// smoke: AirNow's measured AQI when the deployment has an AIRNOW_API_KEY, else Open-Meteo's
// air-quality model (keyless, CC BY 4.0). Nothing here takes input from the visitor, calls a model or anything paid, and
// Vercel's edge cache answers almost every request: about four function runs an hour in all,
// however many people visit (PLAN.md, "Live snow and weather"; CLAUDE.md, "Public cost").
export const POINTS = { town: [44.0582, -121.3153], bachelor: [43.9906, -121.6787] };
export const SNOW_LINE_M = 0.03; // Snow depth (m) at or above which a box shows the winter map.

const OPEN_METEO = "https://api.open-meteo.com/v1/forecast";
const METAR = "https://aviationweather.gov/api/data/metar";
const AIR = "https://air-quality-api.open-meteo.com/v1/air-quality";
const AIRNOW = "https://www.airnowapi.org/aq/observation/latLong/current/";
// Deschutes River at Benham Falls, above Bend: upstream of every diversion, so it reads the
// river's own state (about 1,500 to 2,000 cfs in the irrigation season, a few hundred in
// winter while Wickiup refills). The whitewater park and Drake Park run on what is left after
// the two canals in south Bend, so site/live/rules.js sets its floater thresholds with that in mind.
// No USGS gauge on the river near Bend reports today; OWRD's station page gives the latest
// 15-minute reading, in Bend's local time.
export const GAUGE = "14064500";
const OWRD = `https://apps.wrd.state.or.us/apps/sw/hydro_near_real_time/display_hydro_graph.aspx?station_nbr=${GAUGE}`;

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

const json = (fetcher, url) => fetcher(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);
const number = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(+v) ? +v : null);

export const STALE_DAYS = 3; // An older reading means the station is down, not today's river.

/** Bend local "MM/DD/YYYY HH:MM" as an ISO time, with Pacific daylight time from mid-March to early November. */
function pacific(stamp) {
  const m = /(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})/.exec(stamp ?? "");
  if (!m) return null;
  const [, mo, d, y, hh, mm] = m, day = +mo * 100 + +d;
  const dst = day > 310 && day < 1104; // Close enough for a three-day freshness test.
  return `${y}-${mo}-${d}T${hh}:${mm}:00${dst ? "-07:00" : "-08:00"}`;
}

/** The latest flow from OWRD's station page, if recent: { cfs, time } or null. */
export function flowFrom(html, now = Date.now()) {
  const text = String(html ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
  const m = /Instantaneous Flow:\s*([\d,.]+)\s*cfs\s*@\s*(\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2})/.exec(text);
  if (!m) return null;
  const cfs = Number(m[1].replace(/,/g, "")), time = pacific(m[2]);
  if (!Number.isFinite(cfs) || cfs < 0 || !time || now - Date.parse(time) > STALE_DAYS * 864e5) return null;
  return { cfs, time };
}

/** Air quality from AirNow's observations (the highest AQI there) or Open-Meteo's current values. */
export function airFrom(airnow, meteo) {
  const observed = Array.isArray(airnow) ? airnow.filter((o) => number(o.AQI) !== null && o.AQI >= 0) : [];
  if (observed.length) {
    const top = observed.reduce((a, b) => (b.AQI > a.AQI ? b : a));
    return { aqi: top.AQI, pm25: observed.find((o) => o.ParameterName === "PM2.5")?.AQI ?? null, source: "AirNow" };
  }
  const c = meteo?.current;
  if (c && number(c.us_aqi) !== null) return { aqi: Math.round(c.us_aqi), pm25: number(c.pm2_5), source: "Open-Meteo" };
  return null;
}

export async function weather(fetcher = fetch, env = globalThis.process?.env ?? {}) {
  const q = new URLSearchParams({
    latitude: [POINTS.town[0], POINTS.bachelor[0]].join(","),
    longitude: [POINTS.town[1], POINTS.bachelor[1]].join(","),
    current: "weather_code,temperature_2m,cloud_cover,wind_speed_10m,is_day",
    hourly: "snow_depth", forecast_days: "1", past_days: "1",
    temperature_unit: "fahrenheit", wind_speed_unit: "mph", timezone: "America/Los_Angeles",
  });
  const [town0, town1] = POINTS.town;
  const airQuery = new URLSearchParams({ latitude: town0, longitude: town1, current: "us_aqi,pm2_5", timezone: "America/Los_Angeles" });
  const airnowQuery = env.AIRNOW_API_KEY ? new URLSearchParams({ format: "application/json", latitude: town0, longitude: town1, distance: "25", API_KEY: env.AIRNOW_API_KEY }) : null;
  const [meteo, metar, page, airnow, airModel] = await Promise.all([
    json(fetcher, `${OPEN_METEO}?${q}`),
    json(fetcher, `${METAR}?ids=KBDN,KRDM&format=json`),
    fetcher(OWRD).then((r) => (r.ok ? r.text() : null)).catch(() => null),
    airnowQuery ? json(fetcher, `${AIRNOW}?${airnowQuery}`) : null,
    json(fetcher, `${AIR}?${airQuery}`),
  ]);
  const flow = flowFrom(page);
  const [town, bachelor] = Array.isArray(meteo) ? meteo : [null, null];
  const report = Array.isArray(metar) ? metar.find((m) => m.icaoId === "KBDN") ?? metar.find((m) => m.icaoId === "KRDM") : null;
  return {
    at: new Date().toISOString(),
    ok: !!(town && bachelor),
    town: boxFrom(town),
    bachelor: boxFrom(bachelor),
    river: flow ? { gauge: GAUGE, cfs: flow.cfs, time: flow.time } : null,
    air: airFrom(airnow, airModel),
    metar: report ? { station: report.icaoId, raw: String(report.rawOb ?? "").slice(0, 200), fog: /\b(FG|BR)\b/.test(report.rawOb ?? "") } : null,
    credit: "Weather and air: Open-Meteo (CC BY 4.0)" + (airnowQuery ? ", EPA AirNow" : "") + ", NOAA aviationweather.gov; river: Oregon Water Resources Department",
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
