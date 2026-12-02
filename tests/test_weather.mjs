// Live weather: the API's reading of Open-Meteo and the METAR, and the box split.
//   node tests/test_weather.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { weather, boxFrom, falling, POINTS, SNOW_LINE_M } from "../site/api/weather.mjs";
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
const fake = async (url) => {
  calls.push(url);
  if (url.includes("open-meteo")) return { ok: true, json: async () => [answer(0, 61), answer(1.2, 73)] };
  return { ok: true, json: async () => [{ icaoId: "KRDM", rawOb: "KRDM 1SM BR" }, { icaoId: "KBDN", rawOb: "KBDN 021053Z 1/2SM FG OVC002" }] };
};
const report = await weather(fake);
assert.equal(calls.length, 2, "two requests, no more");
assert.ok(calls.every((u) => !u.includes("key=") && !u.includes("apikey")), "keyless");
assert.equal(report.ok, true);
assert.equal(report.town.season, "summer");
assert.equal(report.bachelor.season, "winter");
assert.equal(report.bachelor.falling, "snow");
assert.equal(report.metar.station, "KBDN", "Bend Municipal first");
assert.equal(report.metar.fog, true);
const down = await weather(async () => ({ ok: false }));
assert.equal(down.ok, false, "a failed fetch says so");
console.log("weather: ok");
