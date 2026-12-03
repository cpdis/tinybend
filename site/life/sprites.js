// Ported from Tiny Perth (cpdis/tinyperth site/life/sprites.js) for Tiny Bend's cars, buses and planes, 2026-12-03.
// Vehicles and other things that turn, drawn as pixel art. Everything is rasterised afresh for
// each heading onto a whole-pixel grid, testing each pixel's centre, so a turned boat is still
// crisp pixel art and never a blurred rotated image. Each heading and size is drawn once and
// cached.

/** Whether a point is inside a polygon (even-odd). */
function inside(polygon, x, y) {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i], [xj, yj] = polygon[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/**
 * Which of `n` headings (a fraction, 0 = east, n / 4 = south) a screen direction is on the
 * ground. The map is tilted 45°, so north-south distances show at 0.707 of their length: undo
 * that before taking the angle.
 */
export function groundStep(dx, dy, n = 64) {
  return ((Math.atan2(dy / Math.SQRT1_2, dx) / (2 * Math.PI)) * n + n) % n;
}

/** Draw a sprite canvas centred on a device pixel. */
export function drawCentred(ctx, canvas, x, y) {
  ctx.drawImage(canvas, Math.round(x - canvas.width / 2), Math.round(y - canvas.height / 2));
}

// ---------------------------------------------------------------------------------------------
// Solid sprites: vehicles with height, drawn as the map draws its buildings.
//
// The map is seen from the south, 45° above the ground, so a thing on it shows its roof and
// the walls that face the camera, and its roof sits higher on the screen than its footprint.
// A solid sprite is a stack of parts: a footprint polygon (in sprite pixels, pointing right)
// raised from one height to another. For each art pixel of the output,
// the ray from the camera is followed down through the parts, so a part's roof, its walls and
// whatever it stands on come out right at every heading, as crisp pixels. Walls are shaded by
// which way they face: the sun is in the north, so walls facing the camera are a little in shade
// and east-facing ones lighter. Then the outline: one art pixel of near-black round the
// whole silhouette, as on the map's own drawing.
//
// Two scales are separate. `size` is device pixels per sprite pixel, which sets how big the
// thing is (the same as the flat sprites' unit, so nothing changes size). `art` is device
// pixels per art pixel, which sets how fine it is drawn: close up, one art pixel is about one
// map pixel, so a car gets the map's own grain of detail; zoomed out the two are the same and
// the sprite is as small and plain as it needs to be. A part with `min` only shows once there
// are at least that many art pixels to a sprite pixel.

const RISE = Math.SQRT1_2; // Screen rise per unit of height, and the squeeze of north-south.
const LIGHT = [0.55, -0.83]; // On the ground (x east, y south): towards the sun, north-north-east.

/**
 * A solid sprite. `parts` are { at: polygon, z: [bottom, top], top: colour, side: colour or
 * (u, v, z, nx, ny) => colour, min }. A part with bottom == top is a flat patch, such as a
 * window on a roof or a wake on the water. u and v are the point in sprite pixels, nx and ny
 * the wall's outward direction, both before turning. `outline: false` leaves the outline off,
 * and `shadow` casts a shadow that many sprite pixels long on the ground. `reach` is how far
 * from the middle anything is drawn, for a part outside the sprite's box, such as a wake.
 */
export function solid(width, height, parts, options = {}) {
  const zmax = Math.max(0, ...parts.map((p) => p.z[1]));
  // Each part's box and middle, worked out once.
  const prepared = parts.map((p) => {
    const xs = p.at.map((q) => q[0]), ys = p.at.map((q) => q[1]);
    return { ...p, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], mid: [xs.reduce((t, v) => t + v, 0) / xs.length, ys.reduce((t, v) => t + v, 0) / ys.length] };
  });
  return { width, height, parts: prepared, zmax, reach: options.reach ?? Math.hypot(width, height) / 2, outline: options.outline ?? "#22262b", shadow: options.shadow ?? null, cache: new Map(), quick: new Map() };
}

const parsed = new Map();
/** A CSS colour, #rrggbb or rgba(r, g, b, a), as [r, g, b, a] with a from 0 to 255. */
function rgba(colour) {
  let c = parsed.get(colour);
  if (c) return c;
  if (colour[0] === "#") { const n = parseInt(colour.slice(1), 16); c = [n >> 16, (n >> 8) & 255, n & 255, 255]; }
  else { const v = colour.match(/[\d.]+/g).map(Number); c = [v[0], v[1], v[2], Math.round((v[3] ?? 1) * 255)]; }
  parsed.set(colour, c);
  return c;
}
const lit = (c, f) => c.map((v, i) => (i === 3 ? v : Math.max(0, Math.min(255, Math.round(f > 1 ? v + (255 - v) * (f - 1) : v * f)))));

/** A colour made lighter (f > 1) or darker (f < 1). */
export function shade(hex, f) {
  return `#${lit(rgba(hex), f).slice(0, 3).map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/** Device pixels per art pixel: about one map pixel per art pixel, never finer than a device pixel or coarser than a sprite pixel. */
export function artUnit(view, size, mapPixels = 1) {
  return Math.max(1, Math.min(size, Math.round(view.z * mapPixels)));
}

function nearestEdge(polygon, x, y, mid) {
  let best = Infinity, nx = 0, ny = 1;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [x0, y0] = polygon[j], [x1, y1] = polygon[i];
    const ex = x1 - x0, ey = y1 - y0, len2 = ex * ex + ey * ey || 1;
    const t = Math.max(0, Math.min(1, ((x - x0) * ex + (y - y0) * ey) / len2));
    const d = Math.hypot(x - (x0 + ex * t), y - (y0 + ey * t));
    if (d < best) { best = d; const l = Math.sqrt(len2); nx = ey / l; ny = -ex / l; }
  }
  // Outward: polygons may wind either way, so point away from the polygon's middle.
  if ((x - mid[0]) * nx + (y - mid[1]) * ny < 0) { nx = -nx; ny = -ny; }
  return [nx, ny];
}

/**
 * A solid sprite on one of `n` ground headings (a whole step from groundStep), `size` device
 * pixels per sprite pixel and `art` device pixels per art pixel. `tint` draws only the
 * footprint on the ground, in one colour: a shadow. The canvas's centre is the middle of the
 * footprint on the ground, so it is placed exactly where a flat sprite was.
 */
export function solidSprite(model, step, n, size, art, tint) {
  const index = ((Math.round(step) % n) + n) % n;
  // Asked for thousands of times a frame, so the usual case (no tint) is found by numbers
  // alone: one list of headings per size, with no key to put together.
  let headings = null;
  if (!tint && Number.isInteger(size) && Number.isInteger(art) && size < 4096 && art < 4096 && n < 4096) {
    const sizes = (n * 4096 + size) * 4096 + art;
    headings = model.quick.get(sizes);
    if (!headings) model.quick.set(sizes, (headings = new Array(n).fill(null)));
    if (headings[index]) return headings[index];
  }
  const key = `s${n}:${index}:${size}:${art}:${tint ?? ""}`;
  let canvas = model.cache.get(key);
  if (canvas) return canvas;

  const phi = (index / n) * 2 * Math.PI, cos = Math.cos(phi), sin = Math.sin(phi);
  const r = size / art; // Art pixels per sprite pixel.
  const zmax = tint ? 0 : model.zmax;
  const halfW = Math.ceil(model.reach * r) + 1, halfH = Math.ceil((model.reach + zmax) * RISE * r) + 1;
  const W = halfW * 2, H = halfH * 2;
  const [cx, cy] = [model.width / 2, model.height / 2];
  const parts = model.parts.filter((p) => !(p.min > r));
  const image = new ImageData(W, H), px = image.data;
  const put = (i, j, c) => {
    const o = (j * W + i) * 4;
    if (c[3] === 255 || px[o + 3] === 0) { px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; px[o + 3] = c[3]; return; }
    const a = c[3] / 255; // See-through over what is there: a shadow under a wake, say.
    for (let k = 0; k < 3; k++) px[o + k] = Math.round(px[o + k] * (1 - a) + c[k] * a);
    px[o + 3] = Math.max(px[o + 3], c[3]);
  };
  const solidMask = new Uint8Array(W * H);
  // The ray through a screen point (sx, sy), in the sprite's own pixels, starts on the ground at
  // u0 = cx + sx * cos + gy * sin, v0 = cy - sx * sin + gy * cos, where gy = sy / RISE, and at
  // height z it is at (u0 + z * sin, v0 + z * cos). So a part's box tells at once which heights
  // can hit it. Both sums are written out in the loops below, with nothing made per pixel: a
  // sprite is tens of thousands of rays, and thousands of sprites are made while zooming.
  const flatU = Math.abs(sin) < 1e-9, flatV = Math.abs(cos) < 1e-9;

  if (tint || model.shadow) {
    // The footprint on the ground. As a shadow under the sprite it is cast away from the sun
    // (south-south-west, down and to the left on the screen), as the map's own trees cast theirs.
    const k = tint ? 0 : model.shadow, ox = -0.35 * k, oy = k * RISE;
    const colour = rgba(tint ?? "rgba(24, 30, 34, 0.32)");
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const sx = (i + 0.5 - halfW) / r - ox, gy = ((j + 0.5 - halfH) / r - oy) / RISE;
      const u = cx + sx * cos + gy * sin, v = cy - sx * sin + gy * cos;
      for (const p of parts) {
        if (p.z[0] >= 1.5 || (!tint && p.z[1] <= p.z[0])) continue;
        if (u < p.box[0] || u > p.box[2] || v < p.box[1] || v > p.box[3] || !inside(p.at, u, v)) continue;
        put(i, j, colour);
        break;
      }
    }
  }
  if (!tint) for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const sx = (i + 0.5 - halfW) / r, gy = ((j + 0.5 - halfH) / r) / RISE;
      const u0 = cx + sx * cos + gy * sin, v0 = cy - sx * sin + gy * cos;
      let colour = null;
      for (const p of parts) {
        const z0 = p.z[0], z1 = p.z[1], box = p.box;
        // The heights, from lo to hi, at which the ray is over the part's box.
        let lo = z0, hi = z1;
        if (flatU) { if (u0 < box[0] || u0 > box[2]) continue; }
        else {
          const a = (box[0] - u0) / sin, b = (box[2] - u0) / sin;
          if (a > b) { lo = Math.max(lo, b); hi = Math.min(hi, a); } else { lo = Math.max(lo, a); hi = Math.min(hi, b); }
        }
        if (flatV) { if (v0 < box[1] || v0 > box[3]) continue; }
        else {
          const a = (box[1] - v0) / cos, b = (box[3] - v0) / cos;
          if (a > b) { lo = Math.max(lo, b); hi = Math.min(hi, a); } else { lo = Math.max(lo, a); hi = Math.min(hi, b); }
        }
        if (!(lo <= hi)) continue;
        const tu = u0 + z1 * sin, tv = v0 + z1 * cos;
        if (hi >= z1 - 1e-9 && inside(p.at, tu, tv)) {
          if (p.top) colour = rgba(p.top);
          continue;
        }
        if (z1 <= z0) continue;
        // Down the wall from the top: the first height where the ray is inside is the wall it meets.
        const steps = Math.max(2, Math.ceil((hi - lo) * r * 2));
        for (let k = 0; k <= steps; k++) {
          const z = hi - ((hi - lo) * k) / steps;
          const u = u0 + z * sin, v = v0 + z * cos;
          if (!inside(p.at, u, v)) continue;
          const [lx, ly] = nearestEdge(p.at, u, v, p.mid);
          const custom = typeof p.side === "function" ? p.side(u, v, z, lx, ly) : null;
          if (custom && custom[0] === "=") { colour = rgba(custom.slice(1)); break; }
          // The wall's direction on the ground, then its light, in steps so colours repeat.
          const gx = lx * cos - ly * sin, gy = lx * sin + ly * cos;
          const light = Math.round((0.88 + 0.16 * (gx * LIGHT[0] + gy * LIGHT[1])) * 50) / 50;
          colour = lit(rgba(custom ?? (typeof p.side === "string" ? p.side : p.top)), light);
          break;
        }
      }
      if (colour) {
        solidMask[j * W + i] = 1;
        put(i, j, colour);
      }
    }
  }
  if (!tint && model.outline) {
    const at = (i, j) => i >= 0 && j >= 0 && i < W && j < H && solidMask[j * W + i];
    const ink = rgba(model.outline);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      if (!at(i, j) && (at(i - 1, j) || at(i + 1, j) || at(i, j - 1) || at(i, j + 1))) put(i, j, ink);
    }
  }
  // One pixel per art pixel, then scaled up to device pixels with no smoothing.
  const small = document.createElement("canvas");
  small.width = W; small.height = H;
  small.getContext("2d").putImageData(image, 0, 0);
  if (art === 1) canvas = small;
  else {
    canvas = document.createElement("canvas");
    canvas.width = W * art; canvas.height = H * art;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(small, 0, 0, W * art, H * art);
  }
  model.cache.set(key, canvas);
  if (headings) headings[index] = canvas;
  return canvas;
}
