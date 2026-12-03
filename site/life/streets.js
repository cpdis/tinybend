// The town's traffic: cars on every road in both seasons, Cascades East Transit's buses where
// they really are, live planes round Bend Municipal and Redmond, and at night in Live the street
// lamps, headlights and nav lights. PLAN.md, "Life layers"; the parts are traffic.js (cars and
// lamps, from roads.json) and transit.js (buses and planes, from /api/buses and /api/planes).
//
// Two canvases. The vehicles' sits just over the map's own drawing, so Live's night
// (live/sky.js) darkens them with the map. The lights' sits over everything and adds light
// (screen), so lamps and headlights glow through the night. It is shown only in Live, when the
// real sun over Bend is low: lamps come on as it sets and off as it rises (live/rules.js sun()),
// so ?at=21:00 previews the night. Summer and Winter stay the drawn afternoon, with no lamps.
//
// The rail's Life button turns these off and on with the people (life.js). ?traffic=off hides
// just this layer; ?signals=off drives the cars without lights and roundabouts, and
// ?signals=debug draws every stop line and ring (junctions.js).
import { makeTraffic, darkness, roadSnapper } from "./traffic.js";
import { makeBuses, makePlanes, makeGround } from "./transit.js";
import { state, bendNow } from "./life.js";
import { sun } from "../live/rules.js";
import { now } from "../live/sky.js";

const params = new URLSearchParams(location.search);
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const root = document.documentElement;

// Map pixels per sprite pixel: a car's is 0.59 m, a bus's 1 m, a plane's 2.34 m (Perth's grains).
const GRAIN = { car: 2, bus: 3.4, plane: 8 };

/** A small seeded generator, so everyone's traffic starts alike. */
function seeded(seed) {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

async function start({ viewer, layout, settled, SPLIT = -52000 }) { // SPLIT: the map x of the gap; Bachelor's box is west of it.
  if (params.get("traffic") === "off") return;
  if (!viewer.world.getItemCount()) await new Promise((done) => viewer.addOnceHandler("open", done));
  await (settled ?? Promise.resolve()); // The map first: the roads load once the opening view is sharp.
  const json = (name) => fetch(new URL(`./${name}`, import.meta.url)).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const [roads, grid, junctions] = await Promise.all([json("roads.json"), json("ground.json"), json("junctions.json")]);
  const ground = makeGround(grid);

  /** The season the map shows at a camera x: each box its own in Live. */
  const seasonAt = (x) => {
    const boxes = root.dataset.mode === "live" ? window.tinybendWeather?.boxes : null;
    if (boxes) return boxes[x < SPLIT ? "bachelor" : "town"] ?? "summer";
    return root.dataset.season === "winter" ? "winter" : "summer";
  };
  // Lights, signs and roundabouts (junctions.js) when junctions.json was baked for these roads.
  const traffic = roads?.roads?.length ? makeTraffic(roads, seeded(77), seasonAt, junctions) : null;
  const wanted = () => state.on;
  // The buses' road index is built the first time a bus is drawn, not on load.
  let snapper = null;
  const snap = roads?.roads?.length ? (...a) => (snapper ??= roadSnapper(roads))(...a) : null;
  const buses = makeBuses({ ground, wanted, snap });
  const planes = makePlanes({ ground, wanted });

  const layer = (className, blend, z) => {
    const c = document.createElement("canvas");
    c.className = className;
    Object.assign(c.style, { position: "absolute", inset: "0", width: "100%", height: "100%", pointerEvents: "none", imageRendering: "pixelated", mixBlendMode: blend, transition: "opacity 1.2s linear" });
    if (z) c.style.zIndex = z;
    return c;
  };
  const canvas = layer("streets", "normal"), glow = layer("lights", "screen", "2");
  // Just over the map's drawing and under Live's sky (live/sky.js), so the night darkens the
  // cars as it does the map. Without the sky's canvases, over everything there is.
  const kids = [...viewer.canvas.children];
  const drawer = viewer.drawer?.canvas ?? kids.find((el) => el.tagName === "CANVAS" && !el.className);
  const sky = kids.find((el) => el.classList?.contains("sky"));
  if (sky) viewer.canvas.insertBefore(canvas, sky);
  else if (drawer?.parentNode === viewer.canvas) drawer.after(canvas);
  else viewer.canvas.appendChild(canvas);
  viewer.canvas.appendChild(glow);
  const ctx = canvas.getContext("2d"), lights = glow.getContext("2d");

  const show = () => { canvas.style.opacity = glow.style.opacity = state.on ? "1" : "0"; };
  addEventListener("tinybend:life", show);
  show();

  window.tinybendStreets = { traffic, buses, planes, ground, darkness: () => lastDark };

  let last = performance.now(), lastDark = 0, moving = false, lastZ = 1;
  viewer.addHandler("animation-start", () => { moving = true; });
  viewer.addHandler("animation-finish", () => { moving = false; });
  function frame(t) {
    requestAnimationFrame(frame);
    if (!moving && t - last < (lastZ < 0.35 ? 30 : 14)) return;
    const dt = calm.matches ? 0 : Math.min(0.1, (t - last) / 1000);
    last = t;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(viewer.canvas.clientWidth * dpr), h = Math.round(viewer.canvas.clientHeight * dpr);
    for (const c of [canvas, glow]) if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, w, h); ctx.imageSmoothingEnabled = false;
    lights.setTransform(1, 0, 0, 1, 0, 0); lights.clearRect(0, 0, w, h); lights.imageSmoothingEnabled = false;
    if (!state.on) return;

    const item = viewer.world.getItemAt(0);
    const a = item.imageToViewerElementCoordinates(new OpenSeadragon.Point(0, 0));
    const b = item.imageToViewerElementCoordinates(new OpenSeadragon.Point(1000, 0));
    const z = ((b.x - a.x) / 1000) * dpr; // Device pixels per map pixel.
    lastZ = z / dpr;
    const ax = a.x * dpr, ay = a.y * dpr, ox = layout.x, oy = layout.y;
    const view = {
      z, dpr, w, h,
      x: (cx) => Math.round(ax + (cx - ox) * z),
      y: (cy) => Math.round(ay + (cy - oy) * z),
      bounds: { left: -ax / z + ox, top: -ay / z + oy, right: (w - ax) / z + ox, bottom: (h - ay) / z + oy },
      unit: (kind) => Math.max(1, Math.round(z * (GRAIN[kind] ?? 2))),
      onScreen(cx, cy, margin = 50) { const sx = this.x(cx), sy = this.y(cy); return sx > -margin && sy > -margin && sx < this.w + margin && sy < this.h + margin; },
    };
    const live = root.dataset.mode === "live";
    const dark = live ? darkness(sun(now()).elevation) : 0;
    lastDark = dark;
    glow.style.display = dark > 0 ? "" : "none";
    const snowing = live && window.tinybendWeather?.report?.town?.falling === "snow";
    if (traffic) {
      traffic.draw(ctx, lights, view, bendNow(), dt, { dark, snowing });
      traffic.drawLamps(lights, view, dark);
    }
    buses.draw(ctx, lights, view, dark);
    planes.draw(ctx, lights, view, dt, dark);
  }
  requestAnimationFrame(frame);
}

if (window.tinybend?.viewer) start(window.tinybend);
else addEventListener("tinybend:ready", () => start(window.tinybend), { once: true });
