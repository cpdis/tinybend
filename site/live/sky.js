// The Live season's sky: Bend's real light over the drawing, wildfire smoke when the air is bad,
// alpenglow on Bachelor at dusk and dawn, and the river and the air deciding who is out
// (PLAN.md, "Live snow and weather"; the rules are in site/live/rules.js).
//
// Two canvases lie over the map. One multiplies (night blue, sunset rose, smoke's amber cast);
// one screens (golden light, smoke's milky veil, the alpenglow). Each fills the screen with one
// colour, so they cost almost nothing; only the alpenglow has a picture, a 525 x 387 light map
// (alpenglow.png, baked from USGS 3DEP by look/alpenglow.js) laid over Bachelor's drawing.
//
// Only in Live. Summer and Winter stay the drawn afternoon.
//
// For previews: ?at=HH:MM starts the clock at that Bend time (as life does), ?date=YYYY-MM-DD
// moves it to that day, and site/weather.js takes ?aqi=, ?flow= and ?temp= over the real values.
import { inked, fit, park } from "../ink.js";
import { sun, light, glow, glowColour, glowAt, smoke, shares, bendInstant } from "./rules.js";

const params = new URLSearchParams(location.search);
const root = document.documentElement;
const LOADED = Date.now();

const at = /^(\d{1,2}):(\d{2})$/.exec(params.get("at") ?? ""), day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(params.get("date") ?? "");
let start = null;
if (at || day) {
  const today = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(new Date()).map((x) => [x.type, +x.value]));
  const [y, m, d] = day ? [+day[1], +day[2], +day[3]] : [today.year, today.month, today.day];
  const [hh, mm] = at ? [+at[1], +at[2]] : [today.hour, today.minute];
  start = bendInstant(y, m, d, hh, mm);
}
/** Now, or the preview's clock running on from ?at / ?date. */
export const now = () => new Date(start == null ? Date.now() : start + (Date.now() - LOADED));

const live = (window.tinybendLive = { share: null, sun: null, smoke: null });

function refreshShares() {
  const report = window.tinybendWeather?.report;
  live.share = report ? shares(report) : null;
}
addEventListener("tinybend:weather", refreshShares);
refreshShares();

const rgb = (c, a = 1) => `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a})`;
const lerp = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

async function begin({ viewer, layout }) {
  const make = (blend) => {
    const c = document.createElement("canvas");
    c.className = `sky sky-${blend}`;
    Object.assign(c.style, { position: "absolute", inset: "0", width: "100%", height: "100%", pointerEvents: "none", mixBlendMode: blend, opacity: "0", transition: "opacity var(--fade, 4s) linear" });
    viewer.canvas.appendChild(c);
    return c;
  };
  const mul = make("multiply"), scr = make("screen");
  const mctx = inked(mul.getContext("2d")), sctx = inked(scr.getContext("2d"));

  // The alpenglow light map, fetched the first time it is needed.
  let map = null, mapLoading = null, glowCanvas = null, glowKey = "";
  const loadMap = () => (mapLoading ??= (async () => {
    const meta = await fetch(new URL("./alpenglow.json", import.meta.url)).then((r) => r.json());
    const img = new Image();
    img.src = new URL("./alpenglow.png", import.meta.url);
    await img.decode();
    const c = document.createElement("canvas");
    c.width = meta.width; c.height = meta.height;
    const x = c.getContext("2d", { willReadFrequently: true });
    x.drawImage(img, 0, 0);
    map = { ...meta, data: x.getImageData(0, 0, meta.width, meta.height).data };
    glowCanvas = Object.assign(document.createElement("canvas"), { width: meta.width, height: meta.height });
    dirty = true;
  })().catch(() => {}));

  // Paints the alpenglow for this sun into the small canvas, once per change of a tenth of a degree.
  function paintGlow(s, strength) {
    const key = `${s.azimuth.toFixed(1)}/${s.elevation.toFixed(1)}/${strength.toFixed(2)}`;
    if (key === glowKey) return;
    glowKey = key;
    const g = glowCanvas.getContext("2d"), out = g.createImageData(map.width, map.height), colour = glowColour(s.elevation);
    for (let i = 0; i < map.width * map.height; i++) {
      if (!map.data[i * 4 + 3]) continue;
      const lit = glowAt(map.data[i * 4] / 255, (map.data[i * 4 + 1] - 128) / 127, (map.data[i * 4 + 2] - 128) / 127, s.azimuth) * strength;
      if (lit < 0.02) continue;
      out.data[i * 4] = colour[0]; out.data[i * 4 + 1] = colour[1]; out.data[i * 4 + 2] = colour[2];
      out.data[i * 4 + 3] = Math.round(255 * Math.min(1, lit));
    }
    g.putImageData(out, 0, 0);
  }

  let dirty = true, last = 0, lastMinute = -1, topBar = "";
  const show = (c, on) => { const v = on ? "" : "hidden"; if (c.style.visibility !== v) c.style.visibility = v; };
  // The washes are flat, so a pan only changes the sky when the alpenglow (pinned to Bachelor) is on.
  let glowing = false;
  viewer.addHandler("update-viewport", () => { if (glowing) dirty = true; });
  viewer.addHandler("resize", () => { dirty = true; });
  addEventListener("tinybend:weather", () => { dirty = true; });
  new MutationObserver(() => { dirty = true; }).observe(root, { attributes: true, attributeFilter: ["data-mode", "data-theme"] });

  function frame(t) {
    requestAnimationFrame(frame);
    const minute = Math.floor(now().getTime() / 15000); // The light moves every 15 s.
    if (!dirty && minute === lastMinute) return;
    if (t - last < 50 && minute === lastMinute) return; // At most 20 redraws a second while the map moves.
    dirty = false; last = t; lastMinute = minute;

    const on = root.dataset.mode === "live";
    mul.style.opacity = scr.style.opacity = on ? "1" : "0";
    // Off Live, the two layers fade out and then leave the page.
    for (const g of [mctx, sctx]) park(g, !on, 4600);
    if (!on) { root.style.removeProperty("--top-bar"); topBar = ""; return; }
    // The light is soft (flat washes, a gradient and the blurred alpenglow), so one canvas pixel
    // a CSS pixel is plenty: on a phone that is a ninth of the pixels to blend, every frame.
    const dpr = 1, w = Math.round(viewer.canvas.clientWidth), h = Math.round(viewer.canvas.clientHeight);
    for (const g of [mctx, sctx]) fit(g, w, h);

    const report = window.tinybendWeather?.report;
    const s = sun(now()), wash = light(s.elevation, { dark: root.dataset.theme === "dark" }), haze = smoke(report?.air?.aqi);
    live.sun = s; live.smoke = haze;
    const daylight = Math.min(1, Math.max(0, (s.elevation + 6) / 12));

    // Multiply: the light, then smoke's cast (stronger by day, when the sun shines through it).
    const cast = lerp([255, 255, 255], haze.colour, haze.strength * (0.35 + 0.35 * daylight));
    const mulColour = wash.mul.map((v, i) => Math.round((v * cast[i]) / 255));
    mctx.clearRect(0, 0, w, h);
    mctx.fillStyle = rgb(mulColour);
    mctx.fillRect(0, 0, w, h);
    // Multiplying by white changes nothing: then the layer is hidden, one less full-screen blend.
    show(mul, mulColour.some((v) => v < 255));

    // Screen: golden light, then smoke's veil, thicker towards the top of the screen (farther off).
    sctx.clearRect(0, 0, w, h);
    sctx.fillStyle = rgb(wash.scr);
    sctx.fillRect(0, 0, w, h);
    if (haze.strength > 0) {
      const veil = haze.strength * (0.25 + 0.5 * daylight), grad = sctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, rgb(haze.colour, Math.min(0.85, veil * 1.1)));
      grad.addColorStop(1, rgb(haze.colour, veil * 0.55));
      sctx.fillStyle = grad;
      sctx.fillRect(0, 0, w, h);
    }

    // iPhone Safari fills its status bar with the page's background: give it the paper in this
    // light, as it looks at the top of the screen (multiply, then screen with the veil's top).
    const paperCss = getComputedStyle(root).getPropertyValue("--paper").trim(), hex = paperCss.match(/^#(..)(..)(..)$/);
    const base = hex ? hex.slice(1).map((h) => parseInt(h, 16)) : (paperCss.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    if (base.length === 3) {
      const veil = haze.strength > 0 ? Math.min(0.85, haze.strength * (0.25 + 0.5 * daylight) * 1.1) : 0;
      const top = lerp(wash.scr, haze.colour, veil);
      const c = base.map((v, i) => { const m = (v * wash.mul[i] * cast[i]) / 255 / 255; return Math.round(255 - ((255 - m) * (255 - top[i])) / 255); });
      // Only when it changes: a new value restyles the whole page, every frame of a pan.
      if (rgb(c) !== topBar) root.style.setProperty("--top-bar", topBar = rgb(c));
    }

    // Alpenglow on Bachelor, dimmed by Bachelor's cloud and by thick smoke.
    const cloud = report?.bachelor?.cloud ?? 0;
    const strength = glow(s.elevation) * (1 - 0.85 * Math.min(1, Math.max(0, (cloud - 55) / 40))) * (1 - 0.5 * haze.strength);
    glowing = strength > 0.02 && !!map;
    // Screening with black, and no veil or glow, changes nothing either.
    show(scr, wash.scr.some((v) => v > 0) || haze.strength > 0 || strength > 0.02);
    if (strength > 0.02) {
      if (!map) { loadMap(); return; }
      paintGlow(s, strength);
      const item = viewer.world.getItemAt(0); // Summer's image: winter lies exactly on it.
      const a = item.imageToViewerElementCoordinates(new OpenSeadragon.Point(map.x - layout.x, map.y - layout.y));
      const b = item.imageToViewerElementCoordinates(new OpenSeadragon.Point(map.x - layout.x + map.width * map.cell, map.y - layout.y + map.height * map.cell));
      sctx.imageSmoothingEnabled = true; // Light is soft; the drawing under it keeps its hard pixels.
      sctx.drawImage(glowCanvas, a.x * dpr, a.y * dpr, (b.x - a.x) * dpr, (b.y - a.y) * dpr);
    }
  }
  requestAnimationFrame(frame);
}

if (window.tinybend?.viewer) begin(window.tinybend);
else addEventListener("tinybend:ready", () => begin(window.tinybend), { once: true });
