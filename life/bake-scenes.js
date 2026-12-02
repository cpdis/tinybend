// Bakes the scene files into what the browser draws: site/life/scenes.json.
//
//   node life/bake-scenes.js [--dir life/scenes] [--out site/life/scenes.json]
//
// Scene files give places as latitude, longitude and the ground's height in metres above the
// WGS84 ellipsoid (life/ground.js samples USGS 3DEP bare earth for them, so a rider under the
// pines is placed on the trail, not on the canopy). This projects them through the map's
// camera to map pixels, resamples paths every 10 m and adds the sprites the scenes use. It needs
// no network: the heights are already in the files.
//
// It refuses to write anything if life/check-scenes.js finds a problem.
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { project } from "../render/camera.js";
import { checkScenes, resample } from "./check-scenes.js";

const round1 = (v) => Math.round(v * 10) / 10;

/** The checked scenes in a folder, as the browser wants them. Throws with every problem found. */
export function bakeScenes(folder) {
  const { scenes, sprites, errors } = checkScenes(folder);
  for (const scene of scenes) for (const [k, a] of scene.actors.entries()) {
    if (a.at.some((p) => !Number.isFinite(p[2]))) errors.push(`${scene.id}: actor ${k + 1}: every point needs its ground height (life/ground.js)`);
  }
  if (errors.length) throw new Error(`The scenes have problems:\n${errors.map((e) => `  ${e}`).join("\n")}`);
  const used = {};
  const baked = scenes.map((scene) => ({
    id: scene.id,
    when: scene.when,
    credit: scene.credit,
    ...(scene.note ? { note: scene.note } : {}),
    actors: scene.actors.map((a) => {
      for (const name of [].concat(a.sprite)) used[name] = sprites[name];
      const out = { sprite: a.sprite, count: a.count, motion: a.motion };
      for (const key of ["speed", "spread", "pack", "against", "back", "weave", "even", "lift", "run", "pace"]) if (a[key] !== undefined) out[key] = a[key];
      const moving = a.kind === "path" || a.kind === "loop";
      const line = moving ? resample(a.at, 10) : a.at.map(([lat, lon, h]) => [lat, lon, 0, h]);
      out.pts = line.flatMap(([lat, lon, metres, h]) => { const c = project(lat, lon, h + a.lift); return [round1(c.x), round1(c.y), round1(metres)]; });
      if (moving) out.length = out.pts.at(-1);
      return out;
    }),
  }));
  return {
    note: "Baked by life/bake-scenes.js from life/scenes and life/sprites. Map pixels; pts are [x, y, metres] triples.",
    sprites: Object.fromEntries(Object.entries(used).sort(([a], [b]) => a.localeCompare(b))),
    scenes: baked,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
  const folder = arg("--dir", fileURLToPath(new URL("./scenes", import.meta.url)));
  const out = arg("--out", fileURLToPath(new URL("../site/life/scenes.json", import.meta.url)));
  try {
    const baked = bakeScenes(folder);
    writeFileSync(out, `${JSON.stringify(baked)}\n`);
    const figures = baked.scenes.reduce((n, s) => n + s.actors.reduce((m, a) => m + a.count, 0), 0);
    console.log(`${baked.scenes.length} scene(s), ${figures} figure(s), ${Object.keys(baked.sprites).length} sprite(s) -> ${out}`);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
