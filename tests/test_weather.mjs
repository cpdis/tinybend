// Live weather: the API's reading of Open-Meteo, the METAR, the Benham Falls gauge and the air, and the box split.
//   node tests/test_weather.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { weather, boxFrom, falling, flowFrom, airFrom, POINTS, SNOW_LINE_M } from "../site/api/weather.mjs";
import { project } from "../render/camera.js";

const city = JSON.parse(readFileSync(new URL("../cities/bend.json", import.meta.url), "utf8"));
const html = readFileSync(new URL("../site/index.html", import.meta.url), "utf8");

// The split between the boxes lies in the gap, clear of both boxes' corners.
const SPLIT = Number(/const SPLIT = (-?\d+);/.exec(html)[1]);
const xs = (box, h) => [box.south, box.north].flatMap((lat) => [box.west, box.east].map((lon) => project(lat, lon, h).x));
assert.ok(Math.max(...xs(city.areas.bachelor.box, 2800)) < SPLIT - 5000, "Bachelor is west of the split");
assert.ok(Math.min(...xs(city.areas.city.box, 1000)) > SPLIT + 5000, "town is east of the split");
assert.equal(SPLIT, Number(/const SPLIT = (-?\d+);/.exec(readFileSync(new URL("../site/life/scenes.js", import.meta.url), "utf8"))[1]), "life uses the same split");
for (const [name, [lat, lon]] of Object.entries(POINTS)) {
  const box = city.areas[name === "town" ? "city" : "bachelor"].box;
  assert.ok(lat > box.south && lat < box.north && lon > box.west && lon < box.east, `${name}'s weather point is in its box`);
}
assert.ok(html.includes('id="s-live"') && html.includes('src="weather.js"'), "the Live button and its script are on the page");

assert.equal(falling(73), "snow");
assert.equal(falling(63), "rain");
assert.equal(falling(45), "fog");
assert.equal(falling(2), null);

const answer = (depth, code) => ({
  current: { time: "2026-12-02T03:00", weather_code: code, temperature_2m: 27.4, cloud_cover: 80, wind_speed_10m: 9, is_day: 0 },
  hourly: { time: ["2026-12-02T02:00", "2026-12-02T03:00"], snow_depth: [9, depth] },
});
assert.equal(boxFrom(answer(SNOW_LINE_M, 0)).season, "winter", "the hour we are in, at the line");
assert.equal(boxFrom(answer(0.01, 0)).season, "summer", "a trace is summer");
assert.equal(boxFrom(null).season, "summer", "no answer is summer");
assert.equal(boxFrom(answer(0.5, 75)).tempF, 27);

const calls = [];
// OWRD's station page, as it reads (tags trimmed to what matters), stamped a quarter-hour ago in Bend's time.
const bendStamp = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", month: "2-digit", day: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(Date.now() - 15 * 60e3)).replace(",", "");
const PAGE = `<tr><td>Most Recent Values:</td></tr><tr><td>Mean Daily Flow:</td><td>1,510 cfs</td><td>@ 12/01/2026</td></tr><tr><td>Instantaneous Flow:</td><td>1,530&nbsp;cfs</td><td>@ ${bendStamp}</td></tr>`;
const fake = async (url) => {
  calls.push(url);
  if (url.includes("air-quality-api.open-meteo")) return { ok: true, json: async () => ({ current: { us_aqi: 162.4, pm2_5: 77.1 } }) };
  if (url.includes("open-meteo")) return { ok: true, json: async () => [answer(0, 61), answer(1.2, 73)] };
  if (url.includes("apps.wrd.state.or.us")) return { ok: true, text: async () => PAGE };
  if (url.includes("airnowapi")) throw new Error("no key, no AirNow");
  return { ok: true, json: async () => [{ icaoId: "KRDM", rawOb: "KRDM 1SM BR" }, { icaoId: "KBDN", rawOb: "KBDN 021053Z 1/2SM FG OVC002" }] };
};
const report = await weather(fake, {});
assert.equal(calls.length, 4, "weather, METAR, air and the gauge");
assert.ok(calls.every((u) => !/key=/i.test(u)), "keyless without AIRNOW_API_KEY");
assert.equal(report.river.cfs, 1530, "the gauge's latest flow");
assert.ok(Math.abs(Date.parse(report.river.time) - (Date.now() - 15 * 60e3)) < 3700e3, "read in Bend's time");
assert.deepEqual(report.air, { aqi: 162, pm25: 77.1, source: "Open-Meteo" });
assert.equal(report.ok, true);
assert.equal(report.town.season, "summer");
assert.equal(report.bachelor.season, "winter");
assert.equal(report.bachelor.falling, "snow");
assert.equal(report.metar.station, "KBDN", "Bend Municipal first");
assert.equal(report.metar.fog, true);
const down = await weather(async () => ({ ok: false }), {});
assert.equal(down.ok, false, "a failed fetch says so");
assert.equal(down.river, null);
assert.equal(down.air, null);

// The gauge: OWRD's page in winter (standard time); a reading days old is a station that is down.
const NOW = Date.parse("2026-12-02T13:00:00Z");
assert.deepEqual(flowFrom("Instantaneous Flow:\t471 cfs\t@ 12/02/2026 04:30", NOW), { cfs: 471, time: "2026-12-02T04:30:00-08:00" });
assert.equal(flowFrom("Instantaneous Flow: 471 cfs @ 11/20/2026 04:30", NOW), null, "stale");
assert.equal(flowFrom("<html>Service unavailable</html>", NOW), null);
// AirNow, when there is a key, wins with its highest reading.
assert.deepEqual(airFrom([{ AQI: 41, ParameterName: "O3" }, { AQI: 188, ParameterName: "PM2.5" }], { current: { us_aqi: 90 } }), { aqi: 188, pm25: 188, source: "AirNow" });
const keyed = [];
await weather(async (url) => { keyed.push(url); return { ok: false }; }, { AIRNOW_API_KEY: "test" });
assert.ok(keyed.some((u) => u.startsWith("https://www.airnowapi.org/")), "AirNow is asked when the deployment has a key");
console.log("weather: ok");
