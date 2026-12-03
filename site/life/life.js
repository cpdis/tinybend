// The map's moving life: floaters, paddlers, runners and riders in summer; skiers, boarders,
// chairlifts and sledders in winter. Every figure is a hand-made pixel sprite (life/sprites),
// drawn on one canvas per season over the OpenSeadragon viewer in whole pixels with no
// smoothing, so it reads like the drawing underneath. Places come from scenes.json
// (life/bake-scenes.js), already in the camera's pixel space.
//
// The season is the page's switch. Each season has its own canvas, and a switch fades them over
// the same 4 s as the tiles (--fade), so the floaters leave as the snow comes in.
//
// ?life=off hides it; the rail's button does the same and is remembered on this device.
// ?at=HH:MM starts the clock at that Bend time (for previews and recordings); it then runs on.
// ?date=2026-07-04 makes it that day, so the calendar scenes can be seen out of season.
import { makeScenes } from "./scenes.js";
import { onReport, readReport } from "../live/bachelor.js";
import { inked, wipe, fit, park, settle } from "../ink.js";

const params = new URLSearchParams(location.search);
const calm = matchMedia("(prefers-reduced-motion: reduce)");

// Map pixels per sprite pixel, per kind. One map pixel is 0.293 m, so a person 6 sprite pixels
// tall is about 1.8 m after the tilt at full zoom. Zoomed out, a sprite pixel never goes below
// one screen pixel, so the figures still read (and look a little bigger than life).
// Balloons are bigger than life on purpose, signs and lights smaller.
const GRAIN = { person: 2.2, board: 1.2, boat: 4, chair: 2.2, balloon: 9, sign: 1.4, light: 1.8 };

let AT = /^(\d{1,2}):(\d{2})$/.exec(params.get("at") ?? "");
// ?date=YYYY-MM-DD (or MM-DD) pretends it is that day in Bend, to preview the calendar scenes.
const ON = /^(?:(\d{4})-)?(\d{1,2})-(\d{1,2})$/.exec(params.get("date") ?? "");
const LOADED = Date.now();
const BEND = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", weekday: "short", hour: "numeric", minute: "numeric", second: "numeric" });
const DAYS = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Bend's local time, daylight saving included. The hour runs to the millisecond, so figures glide. */
export function bendNow(date = new Date()) {
  const parts = Object.fromEntries(BEND.formatToParts(date).map((p) => [p.type, p.value]));
  let hour = +parts.hour + +parts.minute / 60 + (+parts.second + date.getMilliseconds() / 1000) / 3600;
  if (AT) hour = (((+AT[1] * 60 + +AT[2]) * 60e3 + (date.getTime() - LOADED)) / 3600e3) % 24;
  if (ON) {
    const year = ON[1] ? +ON[1] : +parts.year, month = +ON[2], date = +ON[3];
    return { day: new Date(Date.UTC(year, month - 1, date)).getUTCDay(), year, month, date, hour };
  }
  return { day: DAYS[parts.weekday], year: +parts.year, month: +parts.month, date: +parts.day, hour };
}

const store = {
  get: (key) => { try { return localStorage.getItem(key); } catch { return null; } },
  set: (key, value) => { try { localStorage.setItem(key, value); } catch {} },
};

export const state = { on: params.get("life") !== "off" && store.get("tb-life") !== "off", always: params.get("life") === "all" };

async function start({ viewer, layout, settled }) {
  if (!viewer.world.getItemCount()) await new Promise((done) => viewer.addOnceHandler("open", done));
  await (settled ?? Promise.resolve()); // The map first: the figures load once the opening view is sharp.
  const get = () => fetch(new URL("./scenes.json", import.meta.url)).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const data = (await get()) ?? (await get());
  const scenes = makeScenes(data);
  if (!scenes.count) return;

  const ox = layout.x, oy = layout.y; // Camera pixels to the viewer's image pixels: the pyramid's top-left is the map's.
  const root = document.documentElement;
  const canvases = {};
  for (const season of ["summer", "winter"]) {
    const c = document.createElement("canvas");
    c.className = `life life-${season}`;
    Object.assign(c.style, { position: "absolute", inset: "0", width: "100%", height: "100%", pointerEvents: "none", imageRendering: "pixelated", transition: "opacity var(--fade, 4s) linear" });
    viewer.canvas.appendChild(c);
    canvases[season] = { canvas: c, ctx: inked(c.getContext("2d")), shown: 0, until: 0 };
  }
  // Which canvases are showing. A switch keeps drawing the old season until its fade is over.
  // Live (site/weather.js) can show both at once: summer in town and winter on Bachelor.
  let season = null, boxes = null, shown = new Set();
  const sync = () => {
    const now = performance.now();
    const next = boxes ? new Set(Object.values(boxes)) : new Set([root.dataset.season === "winter" ? "winter" : "summer"]);
    const key = [...next].sort().join();
    if (key === [...shown].sort().join() && state.on === sync.on) return;
    sync.on = state.on;
    for (const [name, c] of Object.entries(canvases)) {
      c.canvas.style.opacity = next.has(name) && state.on ? "1" : "0";
      if (shown.has(name) && !next.has(name)) c.until = now + 4600; // The old one fades out while it moves.
    }
    shown = next;
    season = [...next][0];
  };
  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ["data-season"] });
  addEventListener("tinybend:boxes", (e) => { boxes = e.detail; sync(); });
  if (root.dataset.mode === "live" && window.tinybendWeather?.boxes) boxes = window.tinybendWeather.boxes;
  sync();

  // Mt. Bachelor today (site/live/bachelor.js): chairs turn only on lifts that are open, and
  // skiers ride only open runs. With the whole mountain shut (night, before the season) every
  // chair stands still and the runs are empty. No report, no change: the drawn day goes on.
  let live = {};
  onReport((report) => {
    live = {};
    for (const name of ["summer", "winter"]) {
      const r = readReport(report, name);
      if (!r.total) continue;
      live[name] = {
        stopped: (a) => Boolean(a.lift) && r.lift(a.lift) !== "open" && (r.lift(a.lift) === "closed" || !r.open),
        empty: (a) => Boolean(a.run) && (r.open === 0 || r.run(a.run) === "closed"),
      };
    }
  });

  window.tinybendLife = {
    scenes, state, bendNow,
    toggle(on = !state.on) {
      state.on = on;
      store.set("tb-life", on ? "on" : "off");
      for (const name of shown) { canvases[name].canvas.style.opacity = on ? "1" : "0"; canvases[name].until = on ? 0 : performance.now() + 4600; }
      dispatchEvent(new CustomEvent("tinybend:life", { detail: { on } }));
      return on;
    },
  };
  dispatchEvent(new CustomEvent("tinybend:life", { detail: { on: state.on } }));
  // Today in Bend: a calendar scene that is on today says so once, in the toast.
  const today = scenes.today(bendNow());
  if (today.length && state.on) setTimeout(() => window.tinybend?.toast?.(today.join(" · "), 6000), 1200);

  let last = 0, moving = false, frozen = null;
  viewer.addHandler("animation-start", () => { moving = true; });
  viewer.addHandler("animation-finish", () => { moving = false; });
  function frame(now) {
    requestAnimationFrame(frame);
    // At most 60 frames a second, 30 when zoomed out; every frame while the map moves, to keep up.
    const zoomedOut = (window.tinybendLife.lastZ ?? 1) < 0.35;
    if (!moving && now - last < (zoomedOut ? 30 : 14)) return;
    last = now;
    const dpr = window.devicePixelRatio || 1;
    const w = viewer.canvas.clientWidth, h = viewer.canvas.clientHeight;
    // The first image's own transform: the viewport's warns on every call once winter lies over it.
    const item = viewer.world.getItemAt(0);
    const a = item.imageToViewerElementCoordinates(new OpenSeadragon.Point(0, 0));
    const b = item.imageToViewerElementCoordinates(new OpenSeadragon.Point(1000, 0));
    const z = ((b.x - a.x) / 1000) * dpr; // Device pixels per map pixel.
    window.tinybendLife.lastZ = z / dpr;
    const ax = a.x * dpr, ay = a.y * dpr;
    // Reduced motion: everyone stands where they were when the page loaded.
    const clock = calm.matches ? (frozen ??= bendNow()) : bendNow();
    for (const [name, c] of Object.entries(canvases)) {
      const drawing = (shown.has(name) && state.on) || now < c.until; // Not `live`: that is the resort's report above.
      const ctx = c.ctx;
      // A season that is not showing (its fade over) leaves the page and lets its pixels go.
      park(ctx, !drawing);
      if (!drawing) { c.shown = 0; continue; }
      fit(ctx, Math.round(w * dpr), Math.round(h * dpr));
      wipe(ctx); // Only if something is on it: wiping a blank layer still sends it all to the screen.
      ctx.imageSmoothingEnabled = false;
      const view = {
        z, dpr, w: c.canvas.width, h: c.canvas.height,
        x: (cx) => Math.round(ax + (cx - ox) * z),
        y: (cy) => Math.round(ay + (cy - oy) * z),
        unit: (kind) => Math.max(1, Math.round(z * (GRAIN[kind] ?? 2.2))),
        onScreen(cx, cy, margin = 50) { const sx = this.x(cx), sy = this.y(cy); return sx > -margin && sy > -margin && sx < this.w + margin && sy < this.h + margin; },
      };
      // Live: the river, the heat and the smoke decide how many are out (site/live/sky.js).
      const share = root.dataset.mode === "live" ? window.tinybendLive?.share : null;
      c.shown = scenes.draw(ctx, view, clock, { season: name, boxes, always: state.always, on: true, live: live[name], share });
      settle(ctx);
    }
  }
  requestAnimationFrame(frame);
}

// index.html sets window.tinybend once the viewer exists; this module may load before or after.
if (window.tinybend?.viewer) start(window.tinybend);
else addEventListener("tinybend:ready", () => start(window.tinybend), { once: true });
