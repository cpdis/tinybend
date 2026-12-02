// Live river, smoke and sky: the sun over Bend, the light and smoke it makes, who the river and
// the air let out, and the alpenglow light map's place on the map.
//   node tests/test_live.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sun, light, glow, glowAt, smoke, shares, aqiWord, riverWord, bendInstant } from "../site/live/rules.js";

import { project } from "../render/camera.js";

const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a.toFixed(2)} not within ${tol} of ${b}`);

// The sun: midsummer noon stands at 90 - 44.06 + 23.44 degrees; sunset and sunrise from NOAA's
// tables for Bend (the sun's centre is 0.83 degrees down at the listed time, refraction included).
const june = sun(new Date(bendInstant(2026, 6, 21, 13, 7))); // Solar noon: 120 W is 12:00 standard, Bend is 5 min later, plus the equation of time.
near(june.elevation, 69.38, 0.3, "midsummer noon");
near(june.azimuth, 180, 2, "noon is due south");
near(sun(new Date(bendInstant(2026, 6, 21, 20, 50))).elevation, -0.83, 0.6, "midsummer sunset, 8:50 PM PDT");
near(sun(new Date(bendInstant(2026, 12, 21, 16, 28))).elevation, -0.83, 0.6, "midwinter sunset, 4:28 PM PST");
near(sun(new Date(bendInstant(2026, 12, 21, 7, 39))).elevation, -0.83, 0.6, "midwinter sunrise, 7:39 AM PST");
assert.ok(sun(new Date(bendInstant(2026, 12, 21, 16, 28))).azimuth > 230, "winter sun sets in the south-west");
assert.equal(new Date(bendInstant(2026, 8, 14, 19, 30)).toISOString(), "2026-08-15T02:30:00.000Z", "Bend's clock in daylight time");
assert.equal(new Date(bendInstant(2026, 1, 14, 19, 30)).toISOString(), "2026-01-15T03:30:00.000Z", "and in standard time");

// The light: full day changes nothing; night darkens and blues; dark mode is lighter-handed.
assert.deepEqual(light(40), { mul: [255, 255, 255], scr: [0, 0, 0] });
const night = light(-30);
assert.ok(night.mul[2] > night.mul[0] && night.mul[0] < 120, "night is dark and blue");
assert.ok(light(-30, { dark: true }).mul[0] >= night.mul[0], "dark mode's night is no darker");
assert.ok(light(2).mul[2] < light(2).mul[0], "sunset is warm");
// Alpenglow: none at noon or deep night, strongest just after sunset.
assert.equal(glow(30), 0);
assert.equal(glow(-12), 0);
assert.equal(glow(-1), 1);
assert.ok(glowAt(1, -0.5, 0, 270) > glowAt(1, 0.5, 0, 270), "the setting sun lights west faces");
assert.equal(glowAt(0.2, -0.5, 0, 270), 0, "low ground does not glow");

// Smoke: none in good air, more as the AQI climbs.
assert.equal(smoke(30).strength, 0);
assert.equal(smoke(null).strength, 0);
assert.ok(smoke(90).strength > 0 && smoke(180).strength > smoke(90).strength && smoke(400).strength <= 0.8);
assert.equal(aqiWord(170), "unhealthy smoke");
assert.equal(riverWord(400), "river low");

// Who is out. A hot August afternoon with the summer river: everyone floats.
const august = shares({ river: { cfs: 1600 }, air: { aqi: 30 }, town: { tempF: 88, falling: null } });
assert.equal(august["river-floaters"], 1);
assert.equal(august["wave-surfers"], 1);
// The winter river: no floaters and no wave, whatever the weather.
const december = shares({ river: { cfs: 420 }, air: { aqi: 20 }, town: { tempF: 70, falling: null } });
assert.equal(december["river-floaters"], 0);
assert.equal(december["wave-surfers"], 0);
// A cool day keeps the river but empties it of tubes; surfers stay.
const cool = shares({ river: { cfs: 1600 }, air: { aqi: 20 }, town: { tempF: 60, falling: null } });
assert.equal(cool["river-floaters"], 0);
assert.equal(cool["wave-surfers"], 1);
// Smoke sends most people home.
const smoky = shares({ river: { cfs: 1600 }, air: { aqi: 180 }, town: { tempF: 90, falling: null } });
assert.ok(smoky["river-floaters"] <= 0.2 && smoky["river-trail-runners"] <= 0.2);
// No report, or a missing reading, leaves the drawn crowd as it is.
assert.deepEqual(shares(null), {});
assert.equal(shares({ town: { tempF: 90 } })["river-floaters"], 1);
// Every id named is a real scene.
const ids = new Set(JSON.parse(readFileSync(new URL("../site/life/scenes.json", import.meta.url), "utf8")).scenes.map((s) => s.id));
for (const id of Object.keys(august)) assert.ok(ids.has(id), `${id} is a scene`);

// The alpenglow map covers Bachelor's summit where the camera puts it.
const meta = JSON.parse(readFileSync(new URL("../site/live/alpenglow.json", import.meta.url), "utf8"));
const top = project(43.9792, -121.6886, 2764);
assert.ok(top.x > meta.x && top.x < meta.x + meta.width * meta.cell && top.y > meta.y && top.y < meta.y + meta.height * meta.cell, "the summit is on the light map");
const html = readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
assert.ok(html.includes('src="live/sky.js"'), "the sky is on the page");
assert.ok(/canvas:not\([^)]*\.sky[^)]*\) \{ filter/.test(html), "dark mode does not dim the sky twice");
console.log("live: ok");
