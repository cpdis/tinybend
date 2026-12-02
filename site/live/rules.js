// The Live season's rules, as pure functions: where the sun is over Bend, what light and haze
// that makes, and how many people the river, the heat and the smoke let out. site/live/sky.js
// draws them; tests/test_live.mjs checks them. No dependencies, so Node and the browser share it.
//
// The thresholds are judgement, written down so they can be tuned in one place. River numbers
// are flows at the OWRD gauge at Benham Falls (site/api/weather.mjs), above the two south-Bend
// canals that take several hundred cfs between April and October. So a summer reading of
// 1,500 cfs there is roughly 1,000 through the whitewater park, and the October to April
// readings of 300 to 700 cfs are the low winter river.

export const BEND = { lat: 44.0582, lon: -121.3153 };
const rad = Math.PI / 180;
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const ramp = (v, a, b) => clamp((v - a) / (b - a));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/** The UTC instant of a Bend wall-clock time, daylight saving included. */
export function bendInstant(y, m, d, hh, mm) {
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" });
  let t = Date.UTC(y, m - 1, d, hh + 8, mm); // Standard time first, then correct by what Bend's clock says.
  for (let i = 0; i < 2; i++) {
    const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map((x) => [x.type, +x.value || x.value]));
    const shown = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    t += Date.UTC(y, m - 1, d, hh, mm) - shown;
  }
  return t;
}

/**
 * The sun's elevation and azimuth in degrees at `date` (a Date), seen from lat, lon.
 * NOAA's low-precision formulae (Meeus): within about a tenth of a degree, ample for light.
 * Azimuth is clockwise from north.
 */
export function sun(date, lat = BEND.lat, lon = BEND.lon) {
  const jd = date.getTime() / 86400000 + 2440587.5, t = (jd - 2451545) / 36525;
  const L0 = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360;
  const M = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const C = Math.sin(M * rad) * (1.914602 - t * (0.004817 + 0.000014 * t)) + Math.sin(2 * M * rad) * (0.019993 - 0.000101 * t) + Math.sin(3 * M * rad) * 0.000289;
  const omega = 125.04 - 1934.136 * t, lambda = L0 + C - 0.00569 - 0.00478 * Math.sin(omega * rad);
  const eps0 = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60, eps = eps0 + 0.00256 * Math.cos(omega * rad);
  const decl = Math.asin(Math.sin(eps * rad) * Math.sin(lambda * rad));
  const y = Math.tan((eps / 2) * rad) ** 2;
  const eqTime = 4 / rad * (y * Math.sin(2 * L0 * rad) - 2 * e * Math.sin(M * rad) + 4 * e * y * Math.sin(M * rad) * Math.cos(2 * L0 * rad) - 0.5 * y * y * Math.sin(4 * L0 * rad) - 1.25 * e * e * Math.sin(2 * M * rad)); // minutes
  const minutes = ((date.getTime() / 60000) % 1440 + 1440) % 1440; // UTC minutes of the day
  const hourAngle = ((minutes + eqTime + 4 * lon) / 4 - 180) * rad;
  const phi = lat * rad;
  const cosZ = clamp(Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(hourAngle), -1, 1);
  const zenith = Math.acos(cosZ);
  let az = Math.atan2(Math.sin(hourAngle), Math.cos(hourAngle) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi)) / rad + 180;
  az = (az + 360) % 360;
  return { elevation: 90 - zenith / rad, azimuth: az };
}

// Light by the sun's height, as two washes over the drawing: `multiply` colours that darken
// and tint (1, 1, 1 changes nothing), and `screen` colours that lift (0, 0, 0 changes nothing),
// each with a strength 0 to 1. The drawing is a bright summer afternoon, so full day is no change.
const DAY = { mul: [255, 255, 255], scr: [0, 0, 0] };
const KEYS = [
  // elevation, multiply, screen. Golden hour warms; sunset goes rose; blue hour and night go blue.
  [-18, [78, 92, 140], [6, 10, 26]], // Night: moonless blue, the drawing still readable.
  [-9, [112, 120, 168], [10, 12, 30]], // Nautical twilight.
  [-4, [176, 166, 200], [26, 16, 34]], // Blue hour, the last rose left in it.
  [0, [242, 200, 186], [40, 18, 14]], // The sun on the horizon.
  [5, [255, 226, 188], [30, 16, 4]], // Golden hour.
  [12, [255, 242, 220], [10, 5, 0]],
  [22, DAY.mul, DAY.scr],
];

/** The washes for a sun elevation. dark: the page is in dark mode, which already dims the map, so night is lighter-handed. */
export function light(elevation, { dark = false } = {}) {
  if (!Number.isFinite(elevation)) return { mul: DAY.mul, scr: DAY.scr };
  const e = clamp(elevation, KEYS[0][0], KEYS.at(-1)[0]);
  let k = 0;
  while (k < KEYS.length - 2 && e > KEYS[k + 1][0]) k++;
  const [e0, m0, s0] = KEYS[k], [e1, m1, s1] = KEYS[k + 1], t = (e - e0) / (e1 - e0);
  let mul = mix(m0, m1, t), scr = mix(s0, s1, t);
  if (dark) mul = mix(mul, DAY.mul, 0.45 * (1 - ramp(e, 0, 12))); // Dark mode's own dimming stands in for part of the night.
  return { mul: mul.map(Math.round), scr: scr.map(Math.round) };
}

/**
 * Alpenglow: how strongly the high ground glows, 0 to 1, by the sun's height. It peaks just
 * after sunset and just before sunrise, when the summit still has light the valley has lost.
 */
export function glow(elevation) {
  if (!Number.isFinite(elevation)) return 0;
  return elevation < -1 ? ramp(elevation, -6, -1) : 1 - ramp(elevation, -1, 7);
}

/** The glow colour for a sun elevation: orange with the sun still up, rose then violet after. */
export function glowColour(elevation) {
  return elevation > 0 ? mix([255, 150, 90], [255, 120, 120], ramp(-elevation, -7, 0)).map(Math.round) : mix([255, 120, 150], [190, 110, 190], ramp(-elevation, 0, 6)).map(Math.round);
}

/**
 * How lit one cell of the alpenglow map is: its height (0 to 1) times how square it faces the
 * sun's azimuth with the sun on the horizon. e, n are the ground normal's east and north parts.
 */
export function glowAt(height, e, n, azimuth) {
  const se = Math.sin(azimuth * rad), sn = Math.cos(azimuth * rad), up = Math.sqrt(Math.max(0, 1 - e * e - n * n));
  const facing = clamp(e * se + n * sn + up * 0.25); // A little for flat summits too.
  return clamp(ramp(height, 0.35, 0.95) * facing * 1.6);
}

/**
 * Smoke from the air quality index: { strength 0 to 1, colour }. Below 51 (Good) there is none;
 * by 300 (Hazardous) the sky is a heavy amber. Bend's smoke season is wildfire smoke, which
 * colours the light as much as it hides things, so the colour warms as it thickens.
 */
export function smoke(aqi) {
  if (!Number.isFinite(aqi) || aqi < 51) return { strength: 0, colour: [214, 168, 104], aqi: aqi ?? null };
  const strength = 0.12 + 0.68 * ramp(aqi, 51, 300) ** 0.8;
  return { strength, colour: mix([200, 178, 140], [222, 140, 60], ramp(aqi, 80, 260)).map(Math.round), aqi };
}

/** The AQI's word, for the weather line. */
export function aqiWord(aqi) {
  if (!Number.isFinite(aqi)) return "";
  return aqi <= 50 ? "good air" : aqi <= 100 ? "moderate air" : aqi <= 150 ? "smoky" : aqi <= 200 ? "unhealthy smoke" : aqi <= 300 ? "very unhealthy smoke" : "hazardous smoke";
}

/** The river in a word, for the weather line, from the Benham Falls flow. */
export function riverWord(cfs) {
  if (!Number.isFinite(cfs)) return "";
  return cfs < 700 ? "river low" : cfs < 1200 ? "river fair" : "river high";
}

/**
 * What share of each summer scene's people are out, 0 to 1, from the live report:
 * { river, air, town: { tempF, falling } }. Scenes not named here keep everyone.
 *  - Floaters need the summer river (irrigation releases) and a hot day, and go home in rain.
 *  - Surfers need the river high enough to build the wave; they wear wetsuits, so cold is fine.
 *  - Paddlers on Mirror Pond need a warm day.
 *  - Smoke keeps most people indoors: above 100, fewer; above 150, few.
 */
export function shares(report) {
  if (!report) return {};
  const cfs = report.river?.cfs, tempF = report.town?.tempF, aqi = report.air?.aqi, wet = report.town?.falling === "rain" || report.town?.falling === "snow";
  const indoors = !Number.isFinite(aqi) ? 1 : aqi > 150 ? 0.2 : aqi > 100 ? 0.6 : 1;
  const rain = wet ? 0.15 : 1;
  const warm = (a, b) => (Number.isFinite(tempF) ? ramp(tempF, a, b) : 1);
  const flow = (a, b) => (Number.isFinite(cfs) ? ramp(cfs, a, b) : 1);
  const out = {
    "river-floaters": flow(900, 1500) * warm(68, 84) * rain * indoors,
    "wave-surfers": flow(650, 1200) * rain * indoors,
    "mirror-pond-paddlers": warm(55, 75) * rain * indoors,
  };
  for (const id of ["river-trail-runners", "pilot-butte", "phils-trails-riders"]) out[id] = Math.max(0.1, rain) * indoors;
  for (const id of ["bachelor-bike-park", "bachelor-hikers"]) out[id] = indoors; // Town's rain is not Bachelor's.
  for (const k of Object.keys(out)) out[k] = Math.round(clamp(out[k]) * 100) / 100;
  return out;
}
