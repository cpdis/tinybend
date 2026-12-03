// The colour of the strip above the page.
//
// iPhone Safari (iOS 26) won't draw the page under its status bar. It fills that strip with the
// page's background colour instead, so the background follows whatever is at the top of the
// screen: the map's canvases are read along their top edge, blended as the page shows them
// (the dark mode filter, the chart over and under the drawing, Live's light), and averaged.
// Android Chrome takes the same colour for its address bar from theme-color.
//
// Reading the drawing's canvas needs its tiles fetched with CORS (site/tileplan.js). If a canvas
// can't be read, the background falls back to Live's estimate (live/sky.js) or the theme's paper.
const root = document.documentElement;
await new Promise((resolve) => {
  if (window.tinybend?.viewer) resolve();
  else addEventListener("tinybend:ready", resolve, { once: true });
});
const { viewer } = window.tinybend;
const meta = document.querySelector('meta[name="theme-color"]');

const W = 24, H = 2;
const out = document.createElement("canvas");
out.width = W; out.height = H;
const g = out.getContext("2d", { willReadFrequently: true });
// Safari's 2D canvas ignores ctx.filter, so a filtered layer is drawn here and filtered by hand.
const tmp = document.createElement("canvas");
tmp.width = W; tmp.height = H;
const t = tmp.getContext("2d", { willReadFrequently: true });

/** brightness() and saturate() from a CSS filter list (the dark mode dim), applied to pixels. */
function filterPixels(css) {
  const amount = (name) => { const m = css.match(new RegExp(`${name}\\(([\\d.]+)(%?)\\)`)); return m ? +m[1] / (m[2] ? 100 : 1) : 1; };
  const b = amount("brightness"), s = amount("saturate");
  if (b === 1 && s === 1) return;
  const img = t.getImageData(0, 0, W, H), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i] * b, gg = d[i + 1] * b, bl = d[i + 2] * b, y = 0.2126 * r + 0.7152 * gg + 0.0722 * bl;
    d[i] = y + (r - y) * s; d[i + 1] = y + (gg - y) * s; d[i + 2] = y + (bl - y) * s;
  }
  t.putImageData(img, 0, 0);
}
let last = "", broken = false;

function sample() {
  if (broken || document.hidden) return;
  try { read(); } catch { broken = true; root.style.removeProperty("--top-bar-map"); }
}

function read() {
  const layers = [...viewer.drawer.canvas.parentNode.children].filter((c) => c.tagName === "CANVAS" && !c.classList.contains("trails"));
  g.globalCompositeOperation = "source-over"; g.globalAlpha = 1;
  g.fillStyle = getComputedStyle(root).getPropertyValue("--paper");
  g.fillRect(0, 0, W, H);
  const host = viewer.canvas.getBoundingClientRect();
  for (const c of layers) {
    const s = getComputedStyle(c), alpha = +s.opacity;
    if (!c.width || !c.height || s.display === "none" || s.visibility === "hidden" || alpha === 0) continue;
    g.globalAlpha = alpha;
    g.globalCompositeOperation = s.mixBlendMode === "multiply" || s.mixBlendMode === "screen" ? s.mixBlendMode : "source-over";
    // The top 2% of the screen: what sits just under the status bar. Some layers run past the
    // screen (the chart's overscan) or are drawn at their own scale, so map the screen onto each.
    const r = c.getBoundingClientRect(), kx = c.width / r.width, ky = c.height / r.height;
    if (!r.width || !r.height) continue;
    const strip = [(host.left - r.left) * kx, (host.top - r.top) * ky, host.width * kx, Math.max(1, host.height * 0.02 * ky), 0, 0, W, H];
    if (s.filter && s.filter !== "none") {
      t.clearRect(0, 0, W, H);
      t.drawImage(c, ...strip);
      filterPixels(s.filter);
      g.drawImage(tmp, 0, 0);
    } else g.drawImage(c, ...strip);
  }
  const d = g.getImageData(0, 0, W, H).data; // Throws if a canvas is unreadable (tiles without CORS).
  const sum = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += d[i + k];
  const n = d.length / 4, colour = `rgb(${sum.map((v) => Math.round(v / n)).join(", ")})`;
  if (colour === last) return;
  last = colour;
  root.style.setProperty("--top-bar-map", colour);
  if (meta) meta.content = colour;
}

// Once the view stops moving, and every second for tiles arriving and the season and theme fades.
// Never in the middle of a pan: reading a canvas back makes the browser finish drawing every layer
// first, which on a phone is a dropped frame or two each time.
let timer = null, moved = 0;
viewer.addHandler("update-viewport", () => {
  moved = performance.now();
  clearTimeout(timer);
  timer = setTimeout(sample, 250);
});
setInterval(() => { if (performance.now() - moved > 250) sample(); }, 1000);
sample();
