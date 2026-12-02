// Checks the scene files before they are baked. This is the "done" signal for a scene: if it
// passes here, the bake will take it and the engine will draw it. Ported from Tiny Perth.
//
//   node life/check-scenes.js [folder]        (life/scenes by default)
//
// It checks: the shape of each file, that sprites exist and fit the size and colour limits,
// that every point is inside the map, that counts and path lengths are under the caps, that
// the season is one the switch has, and that a credit is given. It can't tell water from land,
// so look at the preview for that.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { project } from "../render/camera.js";

const HERE = fileURLToPath(new URL(".", import.meta.url));

const M = 111320; // Metres in a degree of latitude.
export const metresBetween = ([a, b], [c, d]) => Math.hypot((c - a) * M, (d - b) * M * Math.cos((a * Math.PI) / 180));
/** A line of [lat, lon, h?] as [lat, lon, metres along it, h?], with a point at least every `step` metres. */
export function resample(line, step) {
  const out = [[line[0][0], line[0][1], 0, line[0][2]]];
  let metres = 0;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]], d = metresBetween(a, b), n = Math.max(1, Math.ceil(d / step));
    for (let k = 1; k <= n; k++) {
      const f = k / n, h = a[2] !== undefined && b[2] !== undefined ? a[2] + (b[2] - a[2]) * f : undefined;
      out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, metres + d * f, h]);
    }
    metres += d;
  }
  return out;
}
export const SPRITES = join(HERE, "sprites");
export const LIMITS = { scenes: 80, actorsPerScene: 80, count: 80, figures: 1200, total: 4000, pathKm: 25, points: 2000, spriteSide: 12, colours: 8, vary: 12, frames: 4, spread: 60, speed: 20 };
export const SEASONS = ["summer", "winter", "any"];
export const GRAINS = ["person", "board", "boat", "chair", "balloon", "sign", "light"];
const MMDD = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/** A when.dates rule: "MM-DD", ["MM-DD", "MM-DD"], or { month, weekday, nth, span? } (site/life/scenes.js, onDate). */
export const goodDate = (r) => typeof r === "string" ? MMDD.test(r)
  : Array.isArray(r) ? r.length === 2 && r.every((d) => typeof d === "string" && MMDD.test(d))
  : !!r && typeof r === "object" && Number.isInteger(r.month) && r.month >= 1 && r.month <= 12 && Number.isInteger(r.weekday) && r.weekday >= 0 && r.weekday <= 6 && Number.isInteger(r.nth) && r.nth >= 1 && r.nth <= 5 && (r.span === undefined || (Number.isInteger(r.span) && r.span >= 1 && r.span <= 14));
export const MOTIONS = ["still", "wander", "loop", "run", "shuttle", "sled"];
const PATHED = ["loop", "run", "shuttle", "sled"];
// The map's pyramid in camera pixels (tiles.json, the same for summer and winter).
export const MAP = { x: -112229, y: -21792, width: 147456, height: 81920 };
const COLOUR = /^#[0-9a-f]{6}$/i, ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const isPoint = (p) => Array.isArray(p) && (p.length === 2 || p.length === 3) && p.every(Number.isFinite) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180;
const inMap = ([lat, lon, h]) => { const p = project(lat, lon, h ?? 1100); return p.x >= MAP.x && p.y >= MAP.y && p.x < MAP.x + MAP.width && p.y < MAP.y + MAP.height; };

/** Every sprite in the catalogue, by id, with what is wrong with each. */
export function loadSprites(errors = []) {
  const sprites = {};
  for (const file of readdirSync(SPRITES).filter((f) => f.endsWith(".json")).sort()) {
    const fail = (text) => errors.push(`sprites/${file}: ${text}`);
    let s;
    try { s = read(join(SPRITES, file)); } catch (e) { fail(`not valid JSON (${e.message})`); continue; }
    if (s.id !== basename(file, ".json") || !ID.test(s.id ?? "")) fail(`"id" must be the file's name, lower case with hyphens`);
    if (!GRAINS.includes(s.grain)) fail(`"grain" must be one of ${GRAINS.join(", ")}`);
    const used = new Set();
    for (const [key, frames] of [["frames", s.frames], ["back", s.back]]) {
      if (frames === undefined && key === "back") continue;
      if (!Array.isArray(frames) || !frames.length || frames.length > LIMITS.frames) { fail(`"${key}" needs 1 to ${LIMITS.frames} frames`); continue; }
      const [w, h] = [frames[0]?.[0]?.length ?? 0, frames[0]?.length ?? 0];
      if (!w || !h || w > LIMITS.spriteSide || h > LIMITS.spriteSide) fail(`"${key}" must be 1 to ${LIMITS.spriteSide} pixels a side`);
      for (const rows of frames) {
        if (!Array.isArray(rows) || rows.length !== h || rows.some((r) => typeof r !== "string" || r.length !== w)) { fail(`every frame in "${key}" must be ${w} x ${h}, as rows of text`); break; }
        for (const row of rows) for (const ch of row) if (ch !== ".") used.add(ch);
      }
    }
    const colours = s.colours ?? {};
    for (const ch of used) if (!COLOUR.test(colours[ch] ?? "")) fail(`pixel "${ch}" needs a colour like "#1d1d22" in "colours"`);
    if (Object.keys(colours).length > LIMITS.colours) fail(`at most ${LIMITS.colours} colours`);
    for (const [key, list] of Object.entries(s.vary ?? {})) {
      if (!used.has(key)) fail(`"vary.${key}" isn't a pixel in the frames`);
      if (!Array.isArray(list) || !list.length || list.length > LIMITS.vary || list.some((c) => !COLOUR.test(c))) fail(`"vary.${key}" must be 1 to ${LIMITS.vary} colours`);
    }
    if (s.stride !== undefined && !(s.stride > 0)) fail(`"stride" is metres per frame and must be above 0`);
    if (s.tick !== undefined && !(s.tick >= 0.1 && s.tick <= 10)) fail(`"tick" is seconds a frame, 0.1 to 10`);
    if (s.minZoom !== undefined && !(s.minZoom >= 0.05 && s.minZoom <= 4)) fail(`"minZoom" must be between 0.05 and 4`);
    sprites[s.id] = { grain: s.grain, frames: s.frames, ...(s.back ? { back: s.back } : {}), colours, ...(s.vary ? { vary: s.vary } : {}), ...(s.stride ? { stride: s.stride } : {}), ...(s.tick ? { tick: s.tick } : {}), ...(s.minZoom ? { minZoom: s.minZoom } : {}) };
  }
  return sprites;
}

/** A path from a scene file: [lat, lon] or [lat, lon, height] inline, or a GeoJSON file beside it (heights as the third coordinate). */
export function readPath(value, folder) {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string" || !/^[\w./-]+\.geojson$/.test(value) || value.includes("..")) throw new Error(`a path is a list of [lat, lon] or a .geojson file in the scenes folder`);
  const file = join(folder, value);
  if (!existsSync(file)) throw new Error(`${value} doesn't exist`);
  const json = read(file), geometry = json.type === "FeatureCollection" ? json.features?.[0]?.geometry : json.geometry ?? json;
  const line = geometry?.type === "LineString" ? geometry.coordinates : geometry?.type === "Polygon" ? geometry.coordinates[0] : geometry?.type === "MultiPoint" ? geometry.coordinates : null;
  if (!line) throw new Error(`${value} must hold a LineString, a Polygon or a MultiPoint`);
  return line.map(([lon, lat, h]) => (h === undefined ? [lat, lon] : [lat, lon, h])); // GeoJSON is longitude first.
}

/** The scenes in a folder, checked. Returns { scenes, sprites, errors }; actors carry their points as `at`. */
export function checkScenes(folder = join(HERE, "scenes")) {
  folder = resolve(folder);
  const errors = [];
  const sprites = loadSprites(errors);
  const files = existsSync(folder) ? readdirSync(folder).filter((f) => f.endsWith(".json")).sort() : [];
  if (files.length > LIMITS.scenes) errors.push(`${files.length} scenes: the cap is ${LIMITS.scenes}`);
  const scenes = [], ids = new Set();
  let total = 0;
  for (const file of files) {
    const fail = (text) => errors.push(`${file}: ${text}`);
    let s;
    try { s = read(join(folder, file)); } catch (e) { fail(`not valid JSON (${e.message})`); continue; }
    if (s.id !== basename(file, ".json") || !ID.test(s.id ?? "")) fail(`"id" must be the file's name, lower case with hyphens`);
    if (ids.has(s.id)) fail(`"${s.id}" is used twice`);
    ids.add(s.id);
    if (typeof s.credit !== "string" || s.credit.trim().length < 8) fail(`"credit" must say where the places come from`);
    const when = s.when ?? {};
    for (const key of Object.keys(when)) if (!["season", "hours", "days", "months", "dates"].includes(key)) fail(`"when.${key}" isn't something a scene can wait for`);
    if (!SEASONS.includes(when.season)) fail(`"when.season" must be ${SEASONS.join(" or ")}: every scene belongs to one side of the switch ("any" follows whichever the place shows)`);
    if (when.dates !== undefined && !(Array.isArray(when.dates) && when.dates.length && when.dates.every(goodDate))) fail(`"when.dates" is a list of "MM-DD", ["MM-DD", "MM-DD"] or { month, weekday, nth, span }`);
    if (s.note !== undefined && !(typeof s.note === "string" && s.note.length >= 4 && s.note.length <= 80)) fail(`"note" is a short line for the toast, 4 to 80 characters`);
    if (when.hours && !(Array.isArray(when.hours) && when.hours.length === 2 && when.hours.every((h) => h >= 0 && h <= 24))) fail(`"when.hours" is [from, to] in Bend hours, 0 to 24`);
    if (when.days && !(Array.isArray(when.days) && when.days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6))) fail(`"when.days" is a list of 0 (Sunday) to 6`);
    if (when.months && !(Array.isArray(when.months) && when.months.every((m) => Number.isInteger(m) && m >= 1 && m <= 12))) fail(`"when.months" is a list of 1 to 12`);
    const actors = Array.isArray(s.actors) ? s.actors : [];
    if (!actors.length || actors.length > LIMITS.actorsPerScene) fail(`needs 1 to ${LIMITS.actorsPerScene} actors`);
    let figures = 0;
    const checked = actors.map((a, k) => {
      const bad = (text) => fail(`actor ${k + 1}: ${text}`);
      const names = [].concat(a.sprite ?? []);
      if (!names.length) bad(`needs a "sprite", or a list of them`);
      for (const name of names) if (!sprites[name]) bad(`no sprite "${name}" in life/sprites`);
      if (!MOTIONS.includes(a.motion)) bad(`"motion" must be one of ${MOTIONS.join(", ")}`);
      const count = a.count ?? 1;
      if (!Number.isInteger(count) || count < 1 || count > LIMITS.count) bad(`"count" must be 1 to ${LIMITS.count}`);
      figures += Number.isInteger(count) ? count : 0;
      if (a.speed !== undefined && !(Array.isArray(a.speed) && a.speed.length === 2 && a.speed[0] >= 0 && a.speed[1] >= a.speed[0] && a.speed[1] <= LIMITS.speed)) bad(`"speed" is [slowest, fastest] in metres a second, up to ${LIMITS.speed}`);
      const flying = names.some((n) => sprites[n]?.grain === "balloon"); // Balloons drift wider and fly higher.
      const maxSpread = flying ? 600 : LIMITS.spread;
      if (a.spread !== undefined && !(a.spread >= 0 && a.spread <= maxSpread)) bad(`"spread" is metres, up to ${maxSpread}`);
      if (a.against !== undefined && !(a.against >= 0 && a.against <= 1)) bad(`"against" is the share going the other way, 0 to 1`);
      if (a.back !== undefined && !(a.motion === "sled" && a.back > 0 && a.back <= 1)) bad(`"back" is for sled: the climb's speed as a share of the ride's, above 0 and up to 1`);
      if (a.weave !== undefined && !(Array.isArray(a.weave) && a.weave.length === 2 && a.weave[0] >= 0 && a.weave[0] <= 30 && a.weave[1] >= 5)) bad(`"weave" is [metres to each side, metres per turn]`);
      if (a.even !== undefined && typeof a.even !== "boolean") bad(`"even" is true or false`);
      if (a.pace !== undefined && !(a.motion === "wander" && a.pace > 0 && a.pace <= 1)) bad(`"pace" is for wander: how much slower than a walk, above 0 and up to 1`);
      const p = a.place ?? {}, kinds = ["point", "points", "path", "loop"].filter((key) => p[key] !== undefined);
      if (kinds.length !== 1) { bad(`"place" needs exactly one of point, points, path or loop`); return null; }
      const kind = kinds[0], moving = PATHED.includes(a.motion);
      if (moving !== (kind === "path" || kind === "loop")) bad(`${a.motion} goes with ${moving ? "a path or a loop" : "a point or points"}`);
      if (a.motion === "loop" && kind !== "loop") bad(`a loop motion needs a "loop" place; use shuttle or run for a path with two ends`);
      if (moving && !a.speed) bad(`a moving actor needs "speed"`);
      const maxLift = flying ? 600 : 40; // Up to 40 m for chairs and lights.
      if (p.lift !== undefined && !(p.lift >= 0 && p.lift <= maxLift)) bad(`"place.lift" is metres above the ground, 0 to ${maxLift}`);
      let at;
      try { at = kind === "point" ? [p.point] : kind === "points" ? p.points : readPath(p[kind], folder); } catch (e) { bad(e.message); return null; }
      if (!Array.isArray(at) || !at.length || at.length > LIMITS.points || !at.every(isPoint)) { bad(`${kind} must be 1 to ${LIMITS.points} [lat, lon] or [lat, lon, height] points`); return null; }
      if (moving && at.length < 2) bad(`a ${kind} needs at least two points`);
      const outside = at.filter((point) => !inMap(point));
      if (outside.length) bad(`${outside.length} point(s) are outside the map, the first at ${outside[0].join(", ")}`);
      if (kind === "loop" && at.length > 2 && at[0][0] === at.at(-1)[0] && at[0][1] === at.at(-1)[1]) at = at.slice(0, -1);
      const ring = kind === "loop" ? [...at, at[0]] : at;
      const km = ring.slice(1).reduce((m, point, i) => m + metresBetween(ring[i], point), 0) / 1000;
      if (moving && km > LIMITS.pathKm) bad(`the ${kind} is ${km.toFixed(1)} km: the cap is ${LIMITS.pathKm} km`);
      if (moving && km < 0.02) bad(`the ${kind} is under 20 m long`);
      return { ...a, count, kind, at: ring, lift: p.lift ?? 0 };
    });
    if (figures > LIMITS.figures) fail(`${figures} figures: the cap for one scene is ${LIMITS.figures}`);
    total += figures;
    if (!errors.some((e) => e.startsWith(`${file}:`))) scenes.push({ id: s.id, when: s.when, credit: s.credit.trim(), ...(s.note ? { note: s.note } : {}), actors: checked });
  }
  if (total > LIMITS.total) errors.push(`${total} figures in all: the cap is ${LIMITS.total}`);
  return { scenes, sprites, errors };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { scenes, sprites, errors } = checkScenes(process.argv[2]);
  for (const error of errors) console.error(`✗ ${error}`);
  console.log(`${scenes.length} scene(s), ${Object.keys(sprites).length} sprite(s), ${errors.length} problem(s)`);
  process.exit(errors.length ? 1 : 0);
}
