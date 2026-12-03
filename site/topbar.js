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
let last = "", broken = false;

function sample() {
  if (broken || document.hidden) return;
  const layers = [...viewer.drawer.canvas.parentNode.children].filter((c) => c.tagName === "CANVAS" && !c.classList.contains("trails"));
  g.globalCompositeOperation = "source-over"; g.globalAlpha = 1; g.filter = "none";
  g.fillStyle = getComputedStyle(root).getPropertyValue("--paper");
  g.fillRect(0, 0, W, H);
  for (const c of layers) {
    const s = getComputedStyle(c), alpha = +s.opacity;
    if (!c.width || !c.height || s.display === "none" || s.visibility === "hidden" || alpha === 0) continue;
    g.globalAlpha = alpha;
    g.globalCompositeOperation = s.mixBlendMode === "multiply" || s.mixBlendMode === "screen" ? s.mixBlendMode : "source-over";
    g.filter = s.filter && s.filter !== "none" ? s.filter : "none";
    // The top 2% of the canvas: what sits just under the status bar.
    g.drawImage(c, 0, 0, c.width, Math.max(1, Math.round(c.height * 0.02)), 0, 0, W, H);
  }
  let d;
  try { d = g.getImageData(0, 0, W, H).data; } catch { broken = true; root.style.removeProperty("--top-bar-map"); return; }
  const sum = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += d[i + k];
  const n = d.length / 4, colour = `rgb(${sum.map((v) => Math.round(v / n)).join(", ")})`;
  if (colour === last) return;
  last = colour;
  root.style.setProperty("--top-bar-map", colour);
  if (meta) meta.content = colour;
}

// After the view moves or tiles arrive, and through the season and theme fades.
let timer = null;
const soon = () => { if (!timer) timer = setTimeout(() => { timer = null; sample(); }, 200); };
viewer.addHandler("update-viewport", soon);
setInterval(sample, 1000);
sample();
