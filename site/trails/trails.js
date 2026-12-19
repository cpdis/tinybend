// The trail map over the drawing. Winter: Mt. Bachelor's ski runs in the North American signs
// (green circle, blue square, black diamond, double black), its bowls, terrain parks, lifts and
// Nordic trails. Summer: mountain bike singletrack, running and hiking trails and paved paths.
//
// trails.json is baked by trails/build-trails.js from OpenStreetMap, every point already on the
// bare-earth ground and in the camera's pixel space, so a run lies on the snow the drawing
// shows. This file only draws it, in whole art pixels (no smoothing), so the lines read as part
// of the pixel art: each line is stamped square by square into a small buffer that the screen
// scales up, rather than stroked with the browser's soft lines.
//
// Off until asked for: the rail's trail button (remembered on this device), or ?trails=on.
// Hover a line (or tap it on a phone) for its name.
//
// "Open runs only", a switch on the key (remembered too, or ?runs=open, which also turns the
// trail map on): on Mt. Bachelor only what the resort's report calls open today is drawn, lifts,
// runs, parks, bowls and Nordic loops alike, every one with its gold edge. A line the report
// doesn't name can't be shown open, so it goes too. Town's trails are left as they are.

import { inked, wipe, fit, park, settle, slider } from "../ink.js";

// How far past each screen edge the trails are drawn, in CSS px, so a pan can slide them.
const PAD = 96;
import { onReport, readReport } from "../live/bachelor.js";

const params = new URLSearchParams(globalThis.location?.search ?? "");
const store = {
  get: (key) => { try { return localStorage.getItem(key); } catch { return null; } },
  set: (key, value) => { try { localStorage.setItem(key, value); } catch {} },
};

// Colours as 0xAABBGGRR (the buffer is little-endian RGBA).
const rgb = (hex) => { const n = Number.parseInt(hex.slice(1), 16); return (0xff000000 | ((n & 0xff) << 16) | (n & 0xff00) | (n >> 16)) >>> 0; };
export const INK = {
  green: "#1f9d55", blue: "#1d5fd0", black: "#15171c", double: "#15171c",
  park: "#f28a1a", lift: "#15171c", uphill: "#6b4fa0",
  mtb: "#e4572e", trail: "#1ea7a0", paved: "#f6efd9",
  snowCase: "#ffffff", dirtCase: "#2b2420", hot: "#ffd23f", glow: "#ffe873",
};
const C = Object.fromEntries(Object.entries(INK).map(([k, v]) => [k, rgb(v)]));

/**
 * How each kind is drawn: fill width and casing in art pixels, dash [on, period] in art pixels.
 * `now` is the live report's word on this run or lift while the mountain is running: an open one
 * glows (a gold edge), a closed one is dashed, as a resort's own board shows it.
 */
export function styleOf(f, season, fine, now = null) {
  const caseC = now === "open" ? C.glow : season === "winter" ? C.snowCase : C.dirtCase;
  const w = fine ? 2 : 1;
  if (now === "closed") {
    const s = styleOf(f, season, fine);
    return s && { ...s, width: 1, dash: f.k === "lift" ? [3, 5] : [2, 4] };
  }
  switch (f.k) {
    case "run": return { fill: C[f.l] ?? C.blue, width: w, edge: 1, caseC };
    case "bowl": return { fill: C[f.l] ?? C.black, width: 1, edge: 1, caseC, dash: [2, 4] };
    case "park": return { fill: C.park, width: w, edge: 1, caseC };
    case "nordic": return { fill: C[f.l] ?? C.blue, width: 1, edge: 1, caseC, dash: [3, 7] };
    case "uphill": return { fill: C.uphill, width: 1, edge: 1, caseC, dash: [2, 3] };
    case "lift": return { fill: C.lift, width: 1, edge: 1, caseC, stations: true };
    case "mtb": return { fill: C.mtb, width: w, edge: 1, caseC };
    case "trail": return { fill: C.trail, width: w, edge: 1, caseC };
    case "paved": return { fill: C.paved, width: 1, edge: 1, caseC };
    default: return null;
  }
}

export const WORDS = {
  run: "Ski run", bowl: "Bowl", park: "Terrain park", nordic: "Nordic trail", uphill: "Uphill route", lift: "Lift",
  mtb: "Mountain bike trail", trail: "Running and hiking trail", paved: "Paved path",
  green: "Easiest", blue: "More difficult", black: "Most difficult", double: "Experts only",
};

/** Decodes the baked file: each part's deltas become absolute map pixels. */
export function decode(data) {
  for (const season of ["summer", "winter"]) for (const f of data[season]) {
    f.parts = f.parts.map((p) => {
      const out = new Float64Array(p.length);
      out[0] = p[0]; out[1] = p[1];
      for (let i = 2; i < p.length; i += 2) { out[i] = out[i - 2] + p[i]; out[i + 1] = out[i - 1] + p[i + 1]; }
      return out;
    });
    f.name = f.n === undefined ? "" : data.names[f.n];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, longest = null, most = 0;
    for (const p of f.parts) {
      let len = 0;
      for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); if (i) len += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); }
      if (len > most) { most = len; longest = p; }
    }
    f.box = [x0, y0, x1, y1];
    f.length = f.parts.reduce((sum, p) => { for (let i = 2; i < p.length; i += 2) sum += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return sum; }, 0);
    // The label's place: halfway along the longest part.
    let half = most / 2, i = 2;
    for (; i < longest.length - 2; i += 2) { const d = Math.hypot(longest[i] - longest[i - 2], longest[i + 1] - longest[i - 1]); if (half <= d) break; half -= d; }
    f.mid = [longest[i - 2] + (longest[i] - longest[i - 2]) * 0.5, longest[i - 1] + (longest[i + 1] - longest[i - 1]) * 0.5];
  }
  return data;
}

/**
 * Stamps lines into a 32-bit buffer one art pixel at a time (a square brush walked along each
 * segment), so every edge is a hard pixel edge. Returns the screen-space segments drawn, for
 * hovering.
 */
export function rasterize(buf, W, H, features, season, toArt, fine, hot, bare = false, statusOf = () => null) {
  const hit = [];
  const stamp = (x, y, size, color) => {
    const r = size >> 1;
    let xa = Math.round(x) - r, ya = Math.round(y) - r;
    const xb = Math.min(W, xa + size), yb = Math.min(H, ya + size);
    xa = Math.max(0, xa); ya = Math.max(0, ya);
    if (xb <= xa || yb <= ya) return; // Off the buffer (and fill() would read a negative end from the back).
    for (let yy = ya; yy < yb; yy++) buf.fill(color, yy * W + xa, yy * W + xb);
  };
  const walk = (pts, size, color, dash) => {
    let run = 0;
    for (let i = 2; i < pts.length; i += 2) {
      const ax = pts[i - 2], ay = pts[i - 1], bx = pts[i], by = pts[i + 1];
      if (Math.max(ax, bx) < -8 || Math.min(ax, bx) > W + 8 || Math.max(ay, by) < -8 || Math.min(ay, by) > H + 8) { run += Math.hypot(bx - ax, by - ay); continue; }
      const n = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay))));
      for (let k = i === 2 ? 0 : 1; k <= n; k++) {
        if (dash && (run + (k / n) * Math.hypot(bx - ax, by - ay)) % dash[1] >= dash[0]) continue;
        stamp(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n, size, color);
      }
      run += Math.hypot(bx - ax, by - ay);
    }
  };
  for (const f of features) {
    const s = styleOf(f, season, fine, statusOf(f));
    if (!s) continue;
    const [bx0, by0] = toArt(f.box[0], f.box[1]), [bx1, by1] = toArt(f.box[2], f.box[3]);
    if (bx1 < -8 || by1 < -8 || bx0 > W + 8 || by0 > H + 8) continue;
    const lit = f === hot;
    const parts = f.parts.map((p) => { const q = new Float64Array(p.length); for (let i = 0; i < p.length; i += 2) { const [x, y] = toArt(p[i], p[i + 1]); q[i] = x; q[i + 1] = y; } return q; });
    // Too small to see at this zoom: a run shorter than two art pixels is left out.
    if (Math.max(bx1 - bx0, by1 - by0) < 2 && f.k !== "lift") continue;
    const edge = lit ? s.edge + 1 : bare ? 0 : s.edge, caseC = lit ? C.hot : s.caseC;
    if (edge) for (const q of parts) walk(q, s.width + 2 * edge, caseC, s.dash && !lit ? s.dash : null);
    for (const q of parts) walk(q, s.width, s.fill, s.dash && !lit ? s.dash : null);
    if (s.stations) for (const q of parts) { stamp(q[0], q[1], 4, caseC); stamp(q[0], q[1], 2, s.fill); stamp(q.at(-2), q.at(-1), 4, caseC); stamp(q.at(-2), q.at(-1), 2, s.fill); }
    hit.push({ f, parts });
  }
  return hit;
}

/** The nearest drawn feature to an art-pixel point, within `reach` art pixels. */
export function nearest(hit, x, y, reach) {
  let best = null, bd = reach;
  for (const { f, parts } of hit) for (const q of parts) for (let i = 2; i < q.length; i += 2) {
    const ax = q[i - 2], ay = q[i - 1], dx = q[i] - ax, dy = q[i + 1] - ay, L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
    const d = Math.hypot(x - ax - dx * t, y - ay - dy * t);
    // Lifts and runs win a tie with the bowls they cross.
    const bias = f.k === "bowl" ? 1.5 : 0;
    if (d + bias < bd) { bd = d + bias; best = f; }
  }
  return best;
}

/** The pixel sign for a difficulty, drawn with fillRect in art pixels of `u` screen pixels. */
function sign(ctx, x, y, u, level) {
  const box = (cx, cy, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(x + cx * u, y + cy * u, w * u, h * u); };
  if (level === "green") { box(1, 0, 3, 5, INK.green); box(0, 1, 5, 3, INK.green); }
  else if (level === "blue") box(0, 0, 5, 5, INK.blue);
  else if (level === "black" || level === "double") {
    // On a night card the diamond gets a white edge, as its line does on the snow.
    const dark = document.documentElement.dataset.theme === "dark";
    const diamond = (ox, c, g = 0) => { box(ox + 2 - g, 0 - g, 1 + 2 * g, 5 + 2 * g, c); box(ox + 1 - g, 1 - g, 3 + 2 * g, 3 + 2 * g, c); box(ox - g, 2 - g, 5 + 2 * g, 1 + 2 * g, c); };
    if (dark) { diamond(0, "#ffffff", 0.5); if (level === "double") diamond(5, "#ffffff", 0.5); }
    diamond(0, INK.black);
    if (level === "double") diamond(5, INK.black);
  } else return 0;
  return level === "double" ? 10 : 5;
}

async function start({ viewer, layout, settled }) {
  if (!viewer.world.getItemCount()) await new Promise((done) => viewer.addOnceHandler("open", done));
  const root = document.documentElement;
  const button = document.getElementById("trails");
  const legend = document.getElementById("trails-legend");
  const tip = document.getElementById("trails-tip");
  const asked = params.get("trails");
  const onlyAsked = params.get("runs");
  const state = {
    on: asked === "on" || onlyAsked === "open" || (asked !== "off" && store.get("tb-trails") === "on"),
    openOnly: onlyAsked === "open" || (onlyAsked !== "all" && store.get("tb-open-only") === "on"),
    data: null, loading: null,
  };
  const onlyButton = document.getElementById("trails-open");

  // Two canvases per season, faded with the tiles (--fade): the lines, in art pixels scaled up
  // without smoothing, and the labels at the screen's own resolution.
  const host = viewer.drawer.canvas;
  const layers = {};
  const slide = slider(viewer, () => Object.values(layers).flatMap((L) => [L.lines, L.labels]), PAD);
  for (const season of ["summer", "winter"]) {
    const lines = document.createElement("canvas"), labels = document.createElement("canvas");
    for (const c of [lines, labels]) {
      c.className = `trails trails-${season}`;
      c.setAttribute("aria-hidden", "true");
      Object.assign(c.style, { position: "absolute", left: `${-PAD}px`, top: `${-PAD}px`, pointerEvents: "none", opacity: "0", transition: "opacity var(--fade, 4s) linear" });
    }
    lines.style.imageRendering = "pixelated";
    // Both run PAD CSS px past each screen edge (overscan), so a pan can slide them.
    labels.style.width = `calc(100% + ${2 * PAD}px)`; labels.style.height = `calc(100% + ${2 * PAD}px)`;
    // Over the drawing and the chart's rim, under life's figures.
    const before = host.parentNode.querySelector("canvas.life");
    host.parentNode.insertBefore(labels, before);
    host.parentNode.insertBefore(lines, labels);
    layers[season] = { lines, labels, linesCtx: inked(lines.getContext("2d")), labelsCtx: inked(labels.getContext("2d")), hit: [], art: 2, until: 0 };
  }

  let season = root.dataset.season === "winter" ? "winter" : "summer", hot = null, queued = false;
  // Live mode (site/weather.js) can show each box in its own season: summer in town and winter
  // on Bachelor. Then both layers show, each drawing only the boxes in its season.
  let boxes = root.dataset.mode === "live" ? window.tinybendWeather?.boxes ?? null : null;

  // Mt. Bachelor today (site/live/bachelor.js). Only while some lift is turning: open runs and
  // lifts glow and closed ones are dashed. With the mountain shut the map stays a plain trail
  // map, and the key says so.
  const live = {};
  // The report's word on a line, whether or not a lift is turning: the Nordic loops open on
  // their own days.
  const statusOf = (f, name) => {
    const r = live[name];
    if (!r || !f.name) return null;
    if (f.k === "lift") return r.lift(f.name);
    if (f.k === "run" || f.k === "bowl" || f.k === "park" || f.k === "mtb") return r.run(f.name);
    if (f.k === "nordic" || f.k === "uphill" || f.k === "trail") return r.path(f.name);
    return null;
  };
  // Open runs only applies on Bachelor, in a season the report covers.
  const filtering = (name) => Boolean(state.openOnly && live[name]);
  const statusNow = (f, name) => {
    if (filtering(name) && f.a === "b") return statusOf(f, name);
    const r = live[name];
    if (!r || !r.open || !f.name) return null;
    if (f.k === "lift") return r.lift(f.name);
    if (f.k === "run" || f.k === "bowl" || f.k === "park") return r.run(f.name);
    return null;
  };
  const liveLine = document.getElementById("trails-live");
  // The season the key speaks for: Bachelor's, in live mode.
  const keySeason = () => (boxes ? boxes.bachelor : season);
  function showLive() {
    const name = keySeason(), r = live[name];
    if (onlyButton) {
      onlyButton.hidden = !r;
      onlyButton.setAttribute("aria-pressed", String(state.openOnly));
      onlyButton.querySelector(".label").textContent = name === "winter" ? "Open runs only" : "Open trails only";
    }
    if (!liveLine) return;
    liveLine.hidden = !r || (name === "summer" && !state.openOnly);
    if (!r) return;
    if (state.openOnly) {
      const some = r.open + r.runsOpen + r.pathsOpen;
      const parts = name === "winter"
        ? [`${r.runsOpen} of ${r.runsTotal} runs`, `${r.open} of ${r.total} lifts`, `${r.pathsOpen} Nordic, snowshoe and uphill trails`]
        : [`${r.runsOpen} of ${r.runsTotal} bike trails`, `${r.open} of ${r.total} lifts`, `${r.pathsOpen} hiking trails`];
      liveLine.textContent = some ? `Open on Mt. Bachelor today: ${parts.join(", ")}.` : "Nothing on Mt. Bachelor is open right now.";
    } else liveLine.textContent = r.open ? `Today: ${r.open} of ${r.total} lifts open. Open runs glow gold.` : "Mt. Bachelor's lifts are closed right now.";
  }
  onReport((report) => {
    for (const name of ["summer", "winter"]) { const r = readReport(report, name); if (r.total) live[name] = r; else delete live[name]; }
    showLive();
    redraw();
  });
  const seasons = () => (boxes ? new Set([boxes.town, boxes.bachelor]) : new Set([season]));
  const showing = (name) => Boolean(state.on && state.data && seasons().has(name));
  const featuresFor = (name) => {
    if (!state.data) return [];
    let list = boxes ? state.data[name].filter((f) => boxes[f.a === "b" ? "bachelor" : "town"] === name) : state.data[name];
    if (filtering(name)) list = list.filter((f) => f.a !== "b" || statusOf(f, name) === "open");
    return list;
  };

  function draw() {
    const now = performance.now();
    const dpr = window.devicePixelRatio || 1;
    const w = viewer.canvas.clientWidth, h = viewer.canvas.clientHeight;
    // The first image's own transform: winter lies over it at the same size, and the viewport's
    // version warns once there are two.
    const item = viewer.world.getItemAt(0);
    const a = item.imageToViewerElementCoordinates(new OpenSeadragon.Point(0, 0));
    const b = item.imageToViewerElementCoordinates(new OpenSeadragon.Point(1000, 0));
    const zCss = (b.x - a.x) / 1000; // Screen (CSS) pixels per map pixel.
    for (const [name, L] of Object.entries(layers)) {
      const live = showing(name) || now < L.until;
      // A season not on show (its fade over) leaves the page and lets its pixels go.
      park(L.linesCtx, !live); park(L.labelsCtx, !live);
      if (!live) { if (L.drawn) { L.drawn = false; L.hit = []; } continue; }
      // One art pixel is 2 screen pixels (a whole number of device pixels), like the UI's icons.
      // The overscan is a whole number of art pixels; the layer's left and top sit that far out.
      const unit = Math.max(1, Math.round(2 * dpr)), art = unit / dpr, padA = Math.ceil(PAD / art);
      const W = Math.ceil((w * dpr) / unit) + 2 * padA, H = Math.ceil((h * dpr) / unit) + 2 * padA;
      const ctx = L.linesCtx;
      if (fit(ctx, W, H)) { Object.assign(L.lines.style, { width: `${W * art}px`, height: `${H * art}px`, left: `${-padA * art}px`, top: `${-padA * art}px` }); L.img = null; }
      L.img ??= ctx.createImageData(W, H);
      const buf = new Uint32Array(L.img.data.buffer);
      buf.fill(0);
      const k = zCss / art, ox = a.x / art - layout.x * k + padA, oy = a.y / art - layout.y * k + padA;
      const toArt = (x, y) => [ox + x * k, oy + y * k];
      // Zoomed right out the lines would be a scribble over the drawing: they come in from about
      // a fiftieth of full size, hairlines first, then two pixels wide once there is room.
      const fine = zCss > 0.05;
      L.hit = zCss < 0.018 ? [] : rasterize(buf, W, H, featuresFor(name), name, toArt, fine, hot, zCss < 0.035, (f) => statusNow(f, name));
      L.toArt = toArt; L.art = art; L.padA = padA;
      ctx.putImageData(L.img, 0, 0);
      labelsFor(L, name, zCss, dpr, w, h);
      settle(L.labelsCtx, 2); // Drawn only when the map moves, so two blank draws is enough.
      L.drawn = true;
    }
    slide.drawn();
  }

  // Each name's width, measured once (again once the web font arrives): measuring every label
  // every frame of a pan adds up on a phone.
  const widths = new Map();
  document.fonts?.addEventListener?.("loadingdone", () => widths.clear());
  const textWidth = (ctx, text) => {
    let w = widths.get(text);
    if (w === undefined) widths.set(text, (w = Math.ceil(ctx.measureText(text).width)));
    return w;
  };

  // Names, once a run is long enough on screen to carry one, longest first, none overlapping.
  function labelsFor(L, name, zCss, dpr, w, h) {
    const ctx = L.labelsCtx;
    fit(ctx, Math.round((w + 2 * PAD) * dpr), Math.round((h + 2 * PAD) * dpr));
    wipe(ctx); // Only if a label is on it: most of a pan through town has none.
    // Labels are placed on the screen only (none in the overscan); P moves screen into canvas space.
    const P = PAD;
    ctx.setTransform(dpr, 0, 0, dpr, P * dpr, P * dpr);
    const css = getComputedStyle(root);
    const card = css.getPropertyValue("--card").trim(), ink = css.getPropertyValue("--ink").trim(), edge = css.getPropertyValue("--edge").trim();
    ctx.font = `700 12px Cartridge, system-ui, sans-serif`;
    ctx.textBaseline = "middle";
    const taken = [];
    // Lifts first, then runs, then the rest (Nordic and summer trails want more room).
    const rank = { lift: 0, run: 1, bowl: 1, park: 1, mtb: 2 };
    const room = { lift: 90, run: 140, bowl: 140, park: 140, mtb: 160 };
    const list = featuresFor(name).filter((f) => f.name && f.length * zCss > (room[f.k] ?? 220)).sort((p, q) => (rank[p.k] ?? 3) - (rank[q.k] ?? 3) || q.length - p.length);
    const seen = new Set();
    for (const f of list) {
      const [ax, ay] = L.toArt(f.mid[0], f.mid[1]), x = (ax - L.padA) * L.art, y = (ay - L.padA) * L.art;
      if (x < 0 || y < 0 || x > w || y > h) continue;
      const key = `${f.name}|${Math.round(x / 200)}|${Math.round(y / 200)}`;
      if (seen.has(key)) continue;
      const u = 2, signW = f.l && f.k !== "lift" && name === "winter" ? (f.l === "double" ? 10 : 5) * u + 5 : 0;
      const tw = textWidth(ctx, f.name) + signW + 12, th = 20;
      const box = [Math.round(x - tw / 2), Math.round(y - th - 6), tw, th];
      if (box[0] < 4 || box[0] + tw > w - 4 || box[1] < 4) continue;
      if (taken.some((t) => box[0] < t[0] + t[2] + 4 && t[0] < box[0] + tw + 4 && box[1] < t[1] + t[3] + 4 && t[1] < box[1] + th + 4)) continue;
      taken.push(box);
      seen.add(key);
      ctx.fillStyle = edge; ctx.fillRect(box[0], box[1], tw, th);
      ctx.fillStyle = card; ctx.fillRect(box[0] + 2, box[1] + 2, tw - 4, th - 4);
      ctx.fillStyle = edge; ctx.fillRect(Math.round(x) - 1, box[1] + th, 2, 4); // The pin down to the line.
      if (signW) sign(ctx, box[0] + 6, box[1] + 5, u, f.l);
      ctx.fillStyle = ink;
      ctx.fillText(f.name, box[0] + 6 + signW, box[1] + th / 2 + 1);
    }
  }

  function redraw() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; draw(); });
  }
  // Drawn right after OpenSeadragon draws the tiles, in the same frame, so the lines never lag a pan.
  // While the map pans without zooming, the layers drawn last time are only slid (ink.js
  // slider); they are drawn again once the map stops, or when the slide runs past the overscan.
  let settleTimer = null;
  viewer.addHandler("update-viewport", () => {
    if (!(state.on || layers.summer.drawn || layers.winter.drawn)) return;
    queued = false;
    if (slide.slide()) { clearTimeout(settleTimer); settleTimer = setTimeout(draw, 120); return; }
    draw();
  });
  viewer.addHandler("animation-finish", () => { if (layers.summer.drawn || layers.winter.drawn) { clearTimeout(settleTimer); draw(); } });
  for (const ev of ["resize", "open"]) viewer.addHandler(ev, redraw);

  // A season change fades the trails with the map (--fade); the button is quick both ways. (Turned
  // on, they come back from display: none, which never animates; turned off, a 4 s fade would hang on.)
  const QUICK = 150;
  function sync(fading, quick = false) {
    const before = seasons();
    season = root.dataset.season === "winter" ? "winter" : "summer";
    const after = seasons();
    if (fading) for (const name of before) if (!after.has(name)) layers[name].until = performance.now() + 4600;
    for (const [name, L] of Object.entries(layers)) for (const c of [L.lines, L.labels]) {
      c.style.transition = quick ? `opacity ${QUICK}ms linear` : "opacity var(--fade, 4s) linear";
      c.style.opacity = showing(name) ? "1" : "0";
    }
    if (legend) {
      legend.hidden = !state.on;
      legend.dataset.season = after.size > 1 ? "both" : [...after][0];
    }
    showLive();
    hideTip();
    redraw();
    // Keep drawing the old season while it fades out.
    if (fading) setTimeout(redraw, 4700);
  }
  new MutationObserver(() => sync(true)).observe(root, { attributes: true, attributeFilter: ["data-season"] });
  addEventListener("tinybend:boxes", (e) => { boxes = e.detail; sync(true); });

  async function load() {
    state.loading ??= fetch(new URL("./trails.json", import.meta.url)).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status)))).then(decode);
    try { state.data = await state.loading; } catch { state.loading = null; return false; }
    return true;
  }

  async function toggle(on = !state.on) {
    state.on = on;
    store.set("tb-trails", on ? "on" : "off");
    button?.setAttribute("aria-pressed", String(on));
    if (on && !state.data) {
      button?.setAttribute("aria-busy", "true");
      const ok = await load();
      button?.removeAttribute("aria-busy");
      if (!ok) { state.on = false; button?.setAttribute("aria-pressed", "false"); return false; }
    }
    if (!on) for (const L of Object.values(layers)) L.until = performance.now() + QUICK + 50;
    sync(false, true);
    if (!on) setTimeout(redraw, QUICK + 100);
    return state.on;
  }

  // Hover (or tap) for a name.
  function hideTip() { if (tip) tip.hidden = true; if (hot) { hot = null; redraw(); } }
  function pick(clientX, clientY) {
    const shown = [...seasons()].filter(showing);
    if (!shown.length) return hideTip();
    const r = viewer.canvas.getBoundingClientRect();
    let f = null, fSeason = season;
    for (const name of shown) {
      const L = layers[name], [sx, sy] = slide.offset(), hit = nearest(L.hit, (clientX - r.left - sx) / L.art + L.padA, (clientY - r.top - sy) / L.art + L.padA, 5);
      if (hit) { f = hit; fSeason = name; }
    }
    if (f !== hot) { hot = f; redraw(); }
    if (!tip) return;
    if (!f) { tip.hidden = true; return; }
    const now = statusNow(f, fSeason);
    const kind = (f.l && f.k !== "lift" && f.k !== "park" && f.k !== "uphill" ? `${WORDS[f.l]} · ${WORDS[f.k]}` : WORDS[f.k]) + (now ? ` · ${now === "open" ? "open now" : "closed today"}` : "");
    tip.replaceChildren(Object.assign(document.createElement("b"), { textContent: f.name || WORDS[f.k] }), Object.assign(document.createElement("small"), { textContent: f.name ? kind : "" }));
    tip.hidden = false;
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    tip.style.left = `${Math.min(innerWidth - tw - 8, Math.max(8, clientX - tw / 2))}px`;
    tip.style.top = `${clientY - th - 14 < 8 ? clientY + 18 : clientY - th - 14}px`;
  }
  const el = viewer.canvas;
  let dragging = false;
  el.addEventListener("pointerdown", () => { dragging = true; });
  addEventListener("pointerup", () => { dragging = false; });
  el.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse" && !dragging) pick(e.clientX, e.clientY); });
  el.addEventListener("pointerleave", hideTip);
  viewer.addHandler("canvas-click", (e) => {
    if (!e.quick || e.originalEvent?.pointerType === "mouse") return;
    pick(e.originalEvent.clientX, e.originalEvent.clientY);
  });
  viewer.addHandler("animation-start", () => { if (tip && !tip.hidden && !hot) tip.hidden = true; });

  function only(on = !state.openOnly) {
    state.openOnly = on;
    store.set("tb-open-only", on ? "on" : "off");
    showLive();
    hideTip();
    redraw();
    return on;
  }
  onlyButton?.addEventListener("click", () => only());

  window.tinybendTrails = { toggle, only, state, draw };
  button?.addEventListener("click", () => toggle());
  button?.setAttribute("aria-pressed", String(state.on));
  if (state.on) { await (settled ?? Promise.resolve()); await toggle(true); }
  else sync(false);
}

if (typeof window !== "undefined") {
  if (window.tinybend?.viewer) start(window.tinybend);
  else addEventListener("tinybend:ready", () => start(window.tinybend), { once: true });
}
