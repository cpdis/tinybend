// Life on the map: the scene checker, the bake and the engine's placement (site/life/scenes.js).
//
//   node tests/test_scenes.mjs
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkScenes } from "../life/check-scenes.js";
import { bakeScenes } from "../life/bake-scenes.js";
import { makeScenes, active, onDate, place, progress } from "../site/life/scenes.js";

const assert = (c, m) => { if (!c) throw new Error(m); };
const FIXTURES = fileURLToPath(new URL("./fixtures/scenes", import.meta.url));
const SHIPPED = new URL("../site/life/scenes.json", import.meta.url);

// What ships is what the bake makes from life/scenes.
if (existsSync(SHIPPED)) {
  const shipped = JSON.parse(readFileSync(SHIPPED, "utf8"));
  assert(JSON.stringify(shipped) === JSON.stringify(bakeScenes()), "site/life/scenes.json is out of date: run node life/bake-scenes.js");
  assert(shipped.scenes.every((s) => ["summer", "winter", "any"].includes(s.when?.season)), "every shipped scene has a season");
  // The calendar scenes come out on their days only (life/events.md).
  const on = (id, year, month, date) => active(shipped.scenes.find((s) => s.id === id).when, { year, month, date, day: new Date(Date.UTC(year, month - 1, date)).getUTCDay(), hour: 10 }, { season: "summer" });
  assert(on("pet-parade", 2026, 7, 4) && !on("pet-parade", 2026, 7, 5), "the pet parade is on the Fourth only");
  assert(on("balloons-over-bend", 2026, 7, 24) && on("balloons-over-bend", 2026, 7, 26) && !on("balloons-over-bend", 2026, 7, 27), "balloons: 24 to 26 July 2026");
  assert(on("balloons-over-bend", 2025, 7, 25) && !on("balloons-over-bend", 2025, 7, 24), "balloons: 25 to 27 July 2025");
  assert(on("pole-pedal-paddle", 2026, 5, 16) && on("pole-pedal-paddle", 2025, 5, 17) && !on("pole-pedal-paddle", 2026, 5, 9), "PPP: the third Saturday in May");
  assert(on("old-mill-lights", 2026, 12, 2) && on("old-mill-lights", 2027, 1, 1) && !on("old-mill-lights", 2026, 11, 1), "lights from late November into January");
  assert(on("last-video-store", 2026, 3, 3), "the sign glows every day");
}

// Date rules, "any" season and Live boxes.
const clockOn = (y, m, d) => ({ year: y, month: m, date: d, day: new Date(Date.UTC(y, m - 1, d)).getUTCDay(), hour: 12 });
assert(onDate("12-25", clockOn(2026, 12, 25)) && !onDate("12-25", clockOn(2026, 12, 24)), "MM-DD");
assert(onDate(["12-30", "01-02"], clockOn(2027, 1, 1)) && !onDate(["12-30", "01-02"], clockOn(2027, 1, 3)), "a run of days across New Year");
assert(onDate({ month: 11, weekday: 4, nth: 4 }, clockOn(2026, 11, 26)) && !onDate({ month: 11, weekday: 4, nth: 4 }, clockOn(2026, 11, 19)), "the fourth Thursday in November");
assert(active({ season: "any" }, clockOn(2026, 1, 1), { season: "winter" }) && active({ season: "any" }, clockOn(2026, 1, 1), { season: "summer" }), "any: either season");
assert(active({ season: "any" }, clockOn(2026, 1, 1), { season: "summer", boxes: { town: "summer", bachelor: "winter" } }, "town"), "any: on town's canvas in Live");
assert(!active({ season: "any" }, clockOn(2026, 1, 1), { season: "winter", boxes: { town: "summer", bachelor: "winter" } }, "town"), "any: but drawn once, not on both");
assert(!active({ season: "any", dates: ["07-04"] }, clockOn(2026, 1, 1), { season: "summer" }) && active({ season: "any", dates: ["07-04"] }, clockOn(2026, 1, 1), { season: "summer", always: true }), "?life=all shows a calendar scene on any day");

const checked = checkScenes(FIXTURES);
assert(checked.errors.length === 0, `fixture has problems: ${checked.errors.join("; ")}`);
const baked = bakeScenes(FIXTURES);
assert(baked.scenes.length === 1 && Object.keys(baked.sprites).length === 6, `one scene, six sprites (${Object.keys(baked.sprites)})`);

const calls = (engine, clock, env) => { const out = []; const ctx = { fillRect: (...a) => out.push(a.join(",")) }; engine.draw(ctx, view, clock, env); return out; };
const view = { z: 1, dpr: 1, unit: () => 2, x: (v) => Math.round(v), y: (v) => Math.round(v), onScreen: () => true };
const summer = { season: "summer", always: false }, morning = { hour: 9, day: 3, month: 7 };
const engine = makeScenes(baked);
assert(engine.list()[0].figures === 49, "49 figures");
assert(calls(engine, morning, summer).length > 500, "drawn in the morning in summer");
assert(JSON.stringify(calls(engine, morning, summer)) === JSON.stringify(calls(makeScenes(bakeScenes(FIXTURES)), morning, summer)), "same clock, same picture");
assert(JSON.stringify(calls(engine, morning, summer)) !== JSON.stringify(calls(engine, { ...morning, hour: 9.01 }, summer)), "they move");
assert(calls(engine, morning, { season: "winter" }).length === 0, "a summer scene is off in winter");
assert(calls(engine, { ...morning, hour: 23 }, summer).length === 0, "off outside its hours");
assert(calls(engine, { ...morning, hour: 23 }, { ...summer, always: true }).length > 500, "?life=all shows it at any hour");
assert(calls(engine, { ...morning, hour: 23 }, { season: "winter", always: true }).length === 0, "but never in the other season");
assert(!active({ season: "winter" }, morning, { season: "summer", always: true }), "season beats always");

// Motions: run goes one way and wraps, sled is slower back up, even spaces chairs evenly.
const [runners, skiers, sleds, chairs] = baked.scenes[0].actors;
const pr = (a, one, t) => progress({ ...a }, one, t);
const ski = { start: 0, dir: 1, speed: 10, side: 0 };
assert(pr(skiers, ski, 1).m > pr(skiers, ski, 0).m && pr(skiers, ski, 1).turn === 1, "a skier goes down");
assert(pr(skiers, ski, skiers.length / 10 + 1).m < 20, "and starts again at the top");
const sled = { start: 0, dir: 1, speed: 5, side: 0 };
const down = sleds.length / 5, up = down / 0.2;
assert(pr(sleds, sled, down / 2).down === true && pr(sleds, sled, down + up / 2).down === false, "a sled goes down, then is walked up");
assert(Math.abs(pr(sleds, sled, down + up / 2).m - sleds.length / 2) < 1, "walked up five times slower");
const chairAt = (i, t) => pr(chairs, { start: (i / 8) * chairs.length, dir: 1, speed: 4.5, side: 0 }, t).m;
assert(Math.abs(((chairAt(1, 30) - chairAt(0, 30) + chairs.length) % chairs.length) - chairs.length / 8) < 0.01, "chairs are evenly spaced");
// A runner stays by its path, whatever the hour.
for (const t of [0, 3600, 40000, 86399]) {
  const at = place(runners, { start: 0, dir: 1, speed: 3, side: 0 }, t);
  let nearest = Infinity;
  for (let i = 0; i < runners.pts.length; i += 3) nearest = Math.min(nearest, Math.hypot(runners.pts[i] - at.x, runners.pts[i + 1] - at.y));
  assert(nearest < 12, `a runner is on the path at ${t}s (off by ${nearest.toFixed(1)} px)`);
}

// The checker refuses what it should, and so does the bake.
const good = JSON.parse(readFileSync(join(FIXTURES, "test-mix.json"), "utf8"));
const refuses = (label, change, expect) => {
  const dir = mkdtempSync(join(tmpdir(), "tb-scenes-"));
  const scene = structuredClone(good);
  change(scene);
  writeFileSync(join(dir, "test-mix.json"), JSON.stringify(scene));
  const { errors } = checkScenes(dir);
  let threw = null;
  try { bakeScenes(dir); } catch (e) { threw = e.message; }
  assert(threw, `${label}: the bake must refuse`);
  assert([...errors, threw].some((e) => e.includes(expect)), `${label}: expected "${expect}", got ${JSON.stringify(errors)} / ${threw}`);
};
refuses("no season", (s) => { delete s.when.season; }, "when.season");
refuses("outside the map", (s) => { s.actors[0].place.path[0] = [45.5, -122.6, 50]; }, "outside the map");
refuses("unknown sprite", (s) => { s.actors[0].sprite = ["runner", "dragon"]; }, 'no sprite "dragon"');
refuses("no height", (s) => { s.actors[4].place.points = [[44.059, -121.317]]; }, "ground height");
refuses("back off a sled", (s) => { s.actors[0].back = 0.5; }, '"back"');
refuses("too many", (s) => { s.actors[0].count = 500; }, '"count"');
refuses("a bad date", (s) => { s.when.dates = ["13-40"]; }, '"when.dates"');
refuses("pace off a walk", (s) => { s.actors[0].pace = 0.5; }, '"pace"');
refuses("a person in the sky", (s) => { s.actors[4].place.lift = 200; }, '"place.lift"');
console.log("scenes: ok");
