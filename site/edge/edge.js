// The chart around the map. The drawing stops at stepped tile edges, so the page lays a relief
// chart under it (real heights from the Copernicus DEM, baked by look/chart.py) and dissolves the
// drawing's rim into it. The view is kept inside the chart: no zooming out or panning past its edge.
// Adapted from Tiny Perth's site/edge/edge.js.
//
//   under-relief-<season>-<theme>.webp  drawn beneath the tiles: heights, contours, peaks, graticule
//   over-relief-<season>-<theme>.webp   drawn over the tiles: the dissolving rim
//   skyline-<season>-<theme>.webp       drawn on the chart: the Sisters and Broken Top, raised
//
// Both are 1 px per 64 map px over a box that runs half the map's size past it on every side.
// A full-size layer is 4,608 × 2,560, about 47 MB once the browser unpacks it, so phones get the
// *-half.webp copies (nearest-neighbour, a quarter of that), and only the shown chart is kept,
// plus the one it is fading from. A season or light/dark change crossfades over the same time as
// the rest of the page (FADE in site/index.html).
// ?edge=none turns it off (for comparing with the bare tiles).
import { slider } from "../ink.js";

const off = new URLSearchParams(location.search).get("edge") === "none";
// How far past each screen edge the chart is drawn, in CSS px, so a pan can slide it.
const PAD = 96;

const ready = new Promise((resolve) => {
  if (window.tinybend?.viewer) resolve();
  else addEventListener("tinybend:ready", resolve, { once: true });
});

const here = new URL(".", import.meta.url);
const meta = await fetch(new URL("edges.json", here)).then((r) => r.json());
await ready;
const { viewer, layout } = window.tinybend;
const side = layout.tile * 2 ** layout.maxZoom;
const S = meta.scale;

// The chart's box, in map pixels and in viewer units (the pyramid's side is 1).
const chart = {
  x: layout.x - meta.padX * S,
  y: layout.y - meta.padY * S,
  width: meta.width * S,
  height: meta.height * S,
};
window.tinybend.chart = { ...chart, contains: (x, y, margin = 0) => x >= chart.x + margin && y >= chart.y + margin && x < chart.x + chart.width - margin && y < chart.y + chart.height - margin };
const box = new OpenSeadragon.Rect((-meta.padX * S) / side, (-meta.padY * S) / side, chart.width / side, chart.height / side);

// ---- Keep the view on the chart ----
// OpenSeadragon keeps the view inside its content's bounds when visibilityRatio is 1; it is
// pointed at the chart's box instead of the tile pyramid's square for that one check.
const vp = viewer.viewport;
vp.visibilityRatio = 1;
viewer.constrainDuringPan = true;
const boundary = vp._applyBoundaryConstraints;
vp._applyBoundaryConstraints = function (bounds) {
  const saved = this._contentBoundsNoRotate;
  this._contentBoundsNoRotate = box;
  try {
    // On iPhone the map also runs under Safari's bars (viewport margins). Keep that part on the
    // chart too: constrain the box with the margins, then move the view as it moved.
    const m = this._margins;
    if (!m || !(m.top || m.bottom || m.left || m.right)) return boundary.call(this, bounds);
    const k = bounds.width / Math.max(this._containerInnerSize.x, 1);
    const wide = new OpenSeadragon.Rect(bounds.x - m.left * k, bounds.y - m.top * k, bounds.width + (m.left + m.right) * k, bounds.height + (m.top + m.bottom) * k);
    const kept = boundary.call(this, wide), out = bounds.clone();
    out.x += kept.x - wide.x; out.y += kept.y - wide.y;
    out.xConstrained = kept.xConstrained; out.yConstrained = kept.yConstrained; out.constraintApplied = kept.constraintApplied;
    return out;
  } finally { this._contentBoundsNoRotate = saved; }
};
// Furthest zoom out: the view's width and height both fit inside the chart.
function minZoom() {
  const size = vp.getContainerSize();
  const aspect = size.y / Math.max(size.x, 1);
  vp.minZoomLevel = Math.max(1 / box.width, aspect / box.height);
}
minZoom();
viewer.addHandler("resize", () => { minZoom(); vp.applyConstraints(); });
vp.applyConstraints(true);

if (off) {
  document.documentElement.dataset.edge = "none";
} else {
  draws();
}

function draws() {
  const root = document.documentElement;
  function canvas() {
    const el = document.createElement("canvas");
    el.className = "edge";
    el.setAttribute("aria-hidden", "true");
    // Overscan: PAD CSS px past each edge, so a pan can slide it (see `slide` below).
    el.style.cssText = `position:absolute;left:${-PAD}px;top:${-PAD}px;width:calc(100% + ${2 * PAD}px);height:calc(100% + ${2 * PAD}px);pointer-events:none`;
    return el;
  }
  const under = canvas(), over = canvas();
  const host = viewer.drawer.canvas;
  host.parentNode.insertBefore(under, host);
  host.parentNode.insertBefore(over, host.nextSibling);

  // Every screen starts on the half-size copies. A big screen swaps to the full-size ones once
  // the map itself is sharp, and lets the half-size ones go.
  const small = matchMedia("(max-width: 900px), (pointer: coarse)").matches;
  let full = false;
  if (!small) (window.tinybend.settled ?? Promise.resolve()).then(() => { full = true; redraw(); });
  const images = new Map();
  function load(name) {
    if (!images.has(name)) {
      const img = new Image();
      img.src = new URL(`${name}.webp`, here);
      img.decode().then(redraw, () => {});
      images.set(name, img);
    }
    const img = images.get(name);
    return img.complete && img.naturalWidth ? img : null;
  }
  function image(name) {
    const big = full ? load(name) : null;
    if (big) { const half = images.get(`${name}-half`); if (half) { half.src = ""; images.delete(`${name}-half`); } return big; }
    return load(`${name}-half`);
  }
  const look = () => `${root.dataset.season === "winter" ? "winter" : "summer"}-${root.dataset.theme === "dark" ? "dark" : "light"}`;
  // Shown while a layer loads: the chart's own lowest ground in each look.
  const FILL = { "summer-light": "rgb(214 198 156)", "summer-dark": "rgb(52 50 56)", "winter-light": "rgb(226 232 238)", "winter-dark": "rgb(40 54 78)" };

  // The look on show, and the one it is fading from (with when the fade started and how long it runs).
  let now = look(), from = null, t0 = 0, dur = 0;

  /** Screen position (CSS px) of the layers' top-left corner, and CSS px per layer pixel. */
  function frame() {
    const p0 = vp.pixelFromPoint(new OpenSeadragon.Point(box.x, box.y), true);
    const p1 = vp.pixelFromPoint(new OpenSeadragon.Point(box.x + box.width, box.y), true);
    return { x: p0.x, y: p0.y, s: (p1.x - p0.x) / meta.width };
  }

  /** A layer's drawing context, sized to `cw` × `ch` CSS px of screen and wiped clean. */
  function size(el, cw, ch) {
    const dpr = devicePixelRatio || 1;
    const w = Math.round(cw * dpr), h = Math.round(ch * dpr);
    if (el.width !== w || el.height !== h) { el.width = w; el.height = h; }
    const g = el.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.imageSmoothingEnabled = false;
    g.globalAlpha = 1;
    g.clearRect(0, 0, cw, ch);
    return g;
  }

  // The rim is a thin band: 98% of its layer is empty. edges.json marks which 32 px blocks of
  // the layer hold any of it (look/edge-rim.py), one bit each.
  const rim = meta.rim && { ...meta.rim, bits: Uint8Array.from(atob(meta.rim.cells), (c) => c.charCodeAt(0)) };
  /** Whether any of the rim falls on a screen `w` × `h` CSS px. Without the grid, it always may. */
  function rimOnScreen(f, w, h) {
    if (!rim) return true;
    const i0 = Math.max(0, Math.floor(-f.x / f.s)), j0 = Math.max(0, Math.floor(-f.y / f.s));
    const i1 = Math.min(meta.width, Math.ceil((w - f.x) / f.s)), j1 = Math.min(meta.height, Math.ceil((h - f.y) / f.s));
    if (i1 <= i0 || j1 <= j0) return false;
    const c0 = Math.floor(i0 / rim.cell), c1 = Math.min(rim.cols - 1, Math.floor((i1 - 1) / rim.cell));
    const r0 = Math.floor(j0 / rim.cell), r1 = Math.min(rim.rows - 1, Math.floor((j1 - 1) / rim.cell));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const n = r * rim.cols + c;
      if (rim.bits[n >> 3] & (128 >> (n & 7))) return true;
    }
    return false;
  }

  /** Lets go of every look's layers but these, so at most two looks are held in memory. */
  function release(keep) {
    for (const [name, img] of images) if (!keep.some((k) => name.endsWith(k) || name.endsWith(`${k}-half`))) { img.src = ""; images.delete(name); }
  }

  // Only the part on screen, with whole-pixel edges. i, j count full-size layer pixels; k turns
  // them into the loaded image's pixels (1, or 0.5 for the half copies).
  function blit(g, img, f, w, h) {
    const k = img.naturalWidth / meta.width;
    const i0 = Math.max(0, Math.floor(-f.x / f.s)), j0 = Math.max(0, Math.floor(-f.y / f.s));
    const i1 = Math.min(meta.width, Math.ceil((w - f.x) / f.s)), j1 = Math.min(meta.height, Math.ceil((h - f.y) / f.s));
    if (i1 <= i0 || j1 <= j0) return;
    const x0 = Math.round(f.x + i0 * f.s), y0 = Math.round(f.y + j0 * f.s);
    g.drawImage(img, i0 * k, j0 * k, (i1 - i0) * k, (j1 - j0) * k, x0, y0, Math.round(f.x + i1 * f.s) - x0, Math.round(f.y + j1 * f.s) - y0);
  }

  function draw() {
    const w = under.clientWidth, h = under.clientHeight, f0 = frame(), f = { x: f0.x + PAD, y: f0.y + PAD, s: f0.s };
    const u = image(`under-relief-${now}`), o = image(`over-relief-${now}`);
    // The fade's clock starts once the new look has loaded, so it never fades to the plain fill.
    if (from && u && !t0) t0 = performance.now();
    const a = from ? (t0 ? 1 - Math.min(1, (performance.now() - t0) / dur) : 1) : 0;
    if (from && a <= 0) from = null;
    release(from ? [now, from] : [now]);
    const fu = from && image(`under-relief-${from}`), fo = from && image(`over-relief-${from}`);

    const gu = size(under, w, h);
    gu.fillStyle = FILL[now];
    gu.fillRect(0, 0, w, h);
    if (u) blit(gu, u, f, w, h);
    if (fu) { gu.globalAlpha = a; blit(gu, fu, f, w, h); }
    skyline(gu, f, w, h, a);

    // The rim's layer is only on the page while some of the rim is in view. Anywhere inside the
    // map it would be a full-screen, fully see-through layer for the browser to blend over
    // everything, every frame.
    const show = !!(o || fo) && rimOnScreen(f, w, h);
    if (show !== shown) { shown = show; over.style.display = show ? "" : "none"; }
    if (show) {
      const go = size(over, w, h);
      if (o) blit(go, o, f, w, h);
      if (fo) { go.globalAlpha = a; blit(go, fo, f, w, h); }
    }
    if (from) redraw();
    slide.drawn();
  }

  // The Cascades skyline (look/skyline.py): the Sisters and Broken Top raised off the chart, a
  // small layer at its own place on the chart, faded like the rest, with each summit named.
  const sky = meta.skyline;
  function skyline(g, f, w, h, a) {
    if (!sky) return;
    const left = f.x + sky.x * f.s, top = f.y + sky.y * f.s, right = left + sky.width * f.s, bottom = top + sky.height * f.s;
    if (right < 0 || bottom < 0 || left > w || top > h) return;
    const layer = (look) => image(`skyline-${look}`);
    const put = (img, alpha) => {
      if (!img) return;
      g.globalAlpha = alpha;
      g.drawImage(img, Math.round(left), Math.round(top), Math.round(right) - Math.round(left), Math.round(bottom) - Math.round(top));
    };
    put(layer(now), 1);
    if (from) put(layer(from), a);
    g.globalAlpha = 1;
    const css = getComputedStyle(root);
    g.font = `600 11px ${css.getPropertyValue("--ui")}`;
    g.textAlign = "center";
    g.lineJoin = "round";
    for (const p of sky.peaks) {
      const x = Math.round(f.x + p.x * f.s), y = Math.round(f.y + p.y * f.s);
      if (x < -80 || y < -40 || x > w + 80 || y > h + 40) continue;
      for (const [text, dy] of [[p.name, -18], [`${p.m.toLocaleString("en-US")} m`, -6]]) {
        g.lineWidth = 3; g.strokeStyle = css.getPropertyValue("--card"); g.strokeText(text, x, y + dy);
        g.fillStyle = css.getPropertyValue("--ink"); g.fillText(text, x, y + dy);
      }
    }
  }

  let queued = false, shown = true, settleTimer = null;
  const slide = slider(viewer, () => [under, over], PAD);
  function redraw() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; draw(); });
  }
  // OpenSeadragon raises update-viewport right after it draws the tiles, inside the same frame.
  // Drawing the chart there (not on the next animation frame) keeps the two in step: a frame's
  // lag shows the tiles' stepped edge past the rim as thin slivers during fast pans.
  // While the map pans without zooming, a slide of the layers drawn last time is enough: the
  // chart only moves with the map. It is drawn again once the map stops, or when the slide runs
  // past the overscan.
  viewer.addHandler("update-viewport", () => {
    queued = false;
    if (!from && slide.slide()) { clearTimeout(settleTimer); settleTimer = setTimeout(draw, 120); return; }
    draw();
  });
  viewer.addHandler("animation-finish", () => { clearTimeout(settleTimer); draw(); });
  for (const ev of ["resize", "open"]) viewer.addHandler(ev, redraw);
  new MutationObserver(() => {
    const next = look();
    if (next === now) return;
    // A change in the middle of a fade starts again from the look on show now.
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const ms = parseFloat(getComputedStyle(root).getPropertyValue("--fade")) || 0;
    from = calm || !ms ? null : now;
    now = next; t0 = 0; dur = ms;
    redraw();
  }).observe(root, { attributes: true, attributeFilter: ["data-theme", "data-season"] });
  redraw();
}
