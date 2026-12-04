// The Live season: real weather over the map (PLAN.md, "Live snow and weather").
//
// Every 15 minutes it asks /api/weather (site/api/weather.mjs, cached at Vercel's edge) for snow
// depth and what is falling at one point downtown and one at West Village. Each box then shows
// its own season: snow on the ground shows the winter map there. Snow or rain falls on the
// screen over the box where it is falling, as whole-pixel flakes and streaks, and fog lays a
// haze over town. The title card says the weather.
//
// ?weather=<url> reads another file instead (on this computer only, for tests and previews).
// ?aqi=, ?flow= (cfs at Benham Falls) and ?temp= (°F in town) replace those readings anywhere,
// for previews of smoke and the river (site/live/sky.js); they change only this visitor's page.
const params = new URLSearchParams(location.search);
const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const SOURCE = local && params.get("weather") ? params.get("weather") : "/api/weather";
const EVERY = 15 * 60e3;
const root = document.documentElement;
const calm = matchMedia("(prefers-reduced-motion: reduce)");

const state = { boxes: null, report: null };
window.tinybendWeather = state;

import { aqiWord } from "./live/rules.js";
import { inked, wipe, fit, park } from "./ink.js";

const WORDS = { snow: "snowing", rain: "raining", fog: "foggy" };
const OVERRIDE = { aqi: Number(params.get("aqi")), flow: Number(params.get("flow")), temp: Number(params.get("temp")) };
function override(report) {
  if (params.has("aqi") && Number.isFinite(OVERRIDE.aqi)) report.air = { aqi: OVERRIDE.aqi, pm25: null, source: "preview" };
  if (params.has("flow") && Number.isFinite(OVERRIDE.flow)) report.river = { ...(report.river ?? {}), cfs: OVERRIDE.flow };
  if (params.has("temp") && Number.isFinite(OVERRIDE.temp)) report.town.tempF = OVERRIDE.temp;
}
/** The lines: each box on its own line, then the river and the air when they are news. A line
 *  per box keeps the title card one height whatever the weather says (its CSS reserves three),
 *  so the bar under it on a phone doesn't move when the report lands. */
function sentence(report) {
  const lines = [`Town ${describe(report.town)}`, `Bachelor ${describe(report.bachelor)}`], extra = [];
  if (Number.isFinite(report.river?.cfs)) extra.push(`Deschutes ${Math.round(report.river.cfs).toLocaleString("en-US")} cfs`);
  if (report.air?.aqi > 100) extra.push(`${aqiWord(report.air.aqi)} (AQI ${Math.round(report.air.aqi)})`);
  if (extra.length) lines.push(extra.join(" · "));
  return lines.join("\n");
}
// A true minus for temperatures below zero, as print uses: "−12°F", not "-12°F".
const degrees = (f) => `${f < 0 ? "\u2212" : ""}${Math.abs(f)}°F`;
function describe(box) {
  if (!box) return "";
  const parts = [];
  if (Number.isFinite(box.tempF)) parts.push(degrees(box.tempF));
  if (box.falling) parts.push(WORDS[box.falling]);
  else if (box.snowDepth >= 0.03) parts.push(`${Math.round(box.snowDepth * 39.37)} in of snow`);
  return parts.join(", ");
}

async function refresh() {
  try {
    const reply = await fetch(SOURCE, { cache: "no-cache" });
    const report = reply.ok ? await reply.json() : null;
    if (!report?.town || !report?.bachelor) return noReport();
    override(report);
    state.report = report;
    state.boxes = { town: report.town.season, bachelor: report.bachelor.season };
    if (report.metar?.fog && !report.town.falling) report.town.falling = "fog";
    dispatchEvent(new CustomEvent("tinybend:weather", { detail: state }));
    const line = document.getElementById("weather-line");
    // The weather now, in every season, as the clock above it gives the time now. (Emptying it
    // outside Live made the card shorter, and on a phone the switch just pressed jumped up.)
    if (line) {
      line.textContent = sentence(report);
      line.title = report.credit ?? "";
      line.dataset.state = "ok";
    }
  } catch { noReport(); }
}
// No report: the line gives back the room it kept, unless an earlier report is still on show.
function noReport() {
  const line = document.getElementById("weather-line");
  if (line && !state.report) line.dataset.state = "none";
}

// ---- What falls ------------------------------------------------------------------------------
// One canvas over the map. Each box gets its own particles, drawn only on its side of the gap.
const FLAKES = 260, DROPS = 220;
let canvas = null, ctx = null;
const seeds = Array.from({ length: FLAKES + DROPS }, (_, i) => { let s = (i + 1) * 9301 % 233280; const r = () => (s = (s * 9301 + 49297) % 233280) / 233280; return [r(), r(), r(), r()]; });

function start({ viewer, layout }) {
  canvas = document.createElement("canvas");
  canvas.className = "weather";
  // In art pixels (two CSS pixels each, a whole number of real ones), scaled up without
  // smoothing: every flake and streak already sits on that grid, so this is the same picture
  // with a ninth (an iPhone's 3x) of the pixels to fill.
  Object.assign(canvas.style, { position: "absolute", left: "0", top: "0", pointerEvents: "none", imageRendering: "pixelated", transition: "opacity 2s linear" });
  viewer.canvas.appendChild(canvas);
  ctx = inked(canvas.getContext("2d"));
  const t0 = performance.now();
  let last = 0;
  const frame = (now) => {
    requestAnimationFrame(frame);
    if (now - last < 33) return; // 30 frames a second is plenty for weather.
    last = now;
    const report = state.report;
    const falling = root.dataset.mode === "live" && report && (report.bachelor?.falling || report.town?.falling);
    // Nothing falling: the layer is blank, and off the page.
    if (!falling) { wipe(ctx); park(ctx, true); return; }
    park(ctx, false);
    const dpr = window.devicePixelRatio || 1, u = Math.max(1, Math.round(2 * dpr)), art = u / dpr;
    const w = Math.ceil((viewer.canvas.clientWidth * dpr) / u), h = Math.ceil((viewer.canvas.clientHeight * dpr) / u);
    if (fit(ctx, w, h)) Object.assign(canvas.style, { width: `${w * art}px`, height: `${h * art}px` });
    wipe(ctx);
    // The gap's screen x, in art pixels: Bachelor is to its left, town to its right.
    // (The first image's own transform: the viewport's warns on every call once winter lies over it.)
    const split = Math.round((viewer.world.getItemAt(0).imageToViewerElementCoordinates(new OpenSeadragon.Point(window.tinybend.SPLIT - layout.x, 0)).x * dpr) / u);
    const t = calm.matches ? 0 : (now - t0) / 1000;
    for (const [name, box] of [["bachelor", report.bachelor], ["town", report.town]]) {
      if (!box?.falling) continue;
      const [x0, x1] = name === "bachelor" ? [0, Math.min(w, split)] : [Math.max(0, split), w];
      if (x1 <= x0) continue;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, 0, x1 - x0, h);
      ctx.clip();
      draw(box, w, h, t, u);
      ctx.restore();
    }
  };
  requestAnimationFrame(frame);
}

// `w` × `h` art pixels of `u` real pixels each. Speeds and sways are in real pixels a second, as
// they were when this drew at the screen's own resolution, so flakes fall as fast on any screen.
function draw(box, w, h, t, u) {
  const share = Math.max(0.35, box.intensity || 0.35), wind = Math.min(1.5, (box.wind ?? 5) / 12);
  const dpr = window.devicePixelRatio || 1;
  const W = w * u, H = h * u; // The screen in real pixels.
  if (box.falling === "fog") {
    ctx.fillStyle = root.dataset.theme === "dark" ? "rgba(40, 48, 64, 0.35)" : "rgba(235, 238, 242, 0.45)";
    ctx.fillRect(0, 0, w, h);
    return;
  }
  if (box.falling === "snow") {
    const n = Math.round(FLAKES * share);
    for (let i = 0; i < n; i++) {
      const [a, b, c, d] = seeds[i];
      const fall = 30 + c * 40, sway = Math.sin(t * (0.6 + d) + a * 6.28) * 12 * dpr;
      const y = ((b * H + t * fall * dpr) % H + H) % H;
      const x = ((a * W + t * wind * 25 * dpr + sway) % W + W) % W;
      const s = d > 0.7 ? 2 : 1, px = Math.round(x / u), py = Math.round(y / u);
      // A cool shade under each flake, so it still reads over snow.
      ctx.fillStyle = "rgba(70, 92, 128, 0.45)";
      ctx.fillRect(px, py + s, s, 1);
      ctx.fillStyle = "#f4f6fa";
      ctx.fillRect(px, py, s, s);
    }
    return;
  }
  ctx.fillStyle = root.dataset.theme === "dark" ? "rgba(170, 190, 220, 0.55)" : "rgba(90, 110, 150, 0.5)";
  const n = Math.round(DROPS * share);
  for (let i = 0; i < n; i++) {
    const [a, b, c] = seeds[FLAKES + i];
    const fall = 420 + c * 200;
    const y = ((b * H + t * fall * dpr) % H + H) % H;
    const x = ((a * W + t * wind * 60 * dpr) % W + W) % W;
    for (let k = 0; k < 4; k++) ctx.fillRect(Math.round((x + k * wind * u) / u), Math.round((y + k * u * 2) / u), 1, 2);
  }
}

if (window.tinybend?.viewer) start(window.tinybend);
else addEventListener("tinybend:ready", () => start(window.tinybend), { once: true });
refresh();
setInterval(refresh, EVERY);
