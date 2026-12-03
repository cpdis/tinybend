// The overlays (life, streets, weather, trails, Live's sky) are canvases the size of the screen,
// stacked over the map. On a phone that is a lot of pixels: an iPhone's screen at three real
// pixels to the CSS pixel is 3.2 million of them a layer. Every canvas that changes in a frame
// has to be handed to the compositor again, whole, even if all that changed was a wipe of an
// already blank canvas. So the layers here only wipe a canvas when something is on it, and a
// layer with nothing to show for a while is taken off the page and its memory let go.

const DRAWS = ["drawImage", "fillRect", "strokeRect", "fill", "stroke", "putImageData", "fillText", "strokeText"];

/** Makes a 2D context remember whether anything was drawn on it since `wipe` last cleared it. */
export function inked(ctx) {
  for (const name of DRAWS) {
    const draw = ctx[name];
    ctx[name] = function (...args) { ctx.inked = true; return draw.apply(ctx, args); };
  }
  ctx.inked = true; // Not known yet: the first wipe clears it.
  return ctx;
}

/** Clears an `inked` context, but only if anything is on it, so a blank layer stays untouched. */
export function wipe(ctx) {
  if (!ctx.inked) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.inked = false;
}

/**
 * Sizes an `inked` context's canvas to `w` × `h` backing pixels. Resizing clears it.
 * Returns true if it changed.
 */
export function fit(ctx, w, h) {
  const c = ctx.canvas;
  if (c.width === w && c.height === h) return false;
  c.width = w; c.height = h;
  ctx.inked = false;
  return true;
}

/**
 * Takes a layer off the page (display: none) or puts it back. Off, its pixels are let go too,
 * after `after` ms (a fade out has run its course by then); `fit` sizes it again when it is back.
 */
export function park(ctx, off, after = 0) {
  const c = ctx.canvas;
  clearTimeout(c.parkTimer);
  if (!off) { c.parkTimer = null; if (c.style.display === "none") c.style.display = ""; return; }
  if (c.style.display === "none" || c.parkTimer) return;
  c.parkTimer = setTimeout(() => {
    c.parkTimer = null;
    c.style.display = "none";
    c.width = c.height = 0;
    ctx.inked = false;
  }, after);
}

/**
 * Hides a layer that has been blank for a while (visibility: hidden, so it keeps its pixels and
 * its place), and shows it again the frame something is drawn on it. A blank layer that is
 * showing still costs the phone a full screen of blending every frame. Call after each frame's
 * drawing.
 */
export function settle(ctx, frames = 20) {
  const c = ctx.canvas;
  if (ctx.inked) { c.blankFor = 0; if (c.style.visibility) c.style.visibility = ""; }
  else if ((c.blankFor = (c.blankFor ?? 0) + 1) === frames) c.style.visibility = "hidden";
}

/**
 * Settle-only redraw, with overscan. A layer that only slides as the map pans (the chart, the
 * trails) is drawn `pad` CSS px past every screen edge. While the map moves without zooming it is
 * just moved with a CSS transform, which costs the phone nothing to draw; it is drawn again when
 * the slide runs out of overscan, when the zoom changes, and once the map settles.
 *
 * `slide()` returns true if a transform was enough; call `drawn()` after each full draw.
 */
export function slider(viewer, canvases, pad) {
  let base = null, shifted = false;
  const where = () => {
    const item = viewer.world.getItemAt(0);
    const a = item.imageToViewerElementCoordinates(new OpenSeadragon.Point(0, 0));
    const b = item.imageToViewerElementCoordinates(new OpenSeadragon.Point(1000, 0));
    return { x: a.x, y: a.y, s: (b.x - a.x) / 1000 };
  };
  const move = (t) => { for (const c of canvases()) c.style.transform = t; };
  return {
    pad,
    slide() {
      if (!base || !viewer.world.getItemCount()) return false;
      const now = where(), dx = now.x - base.x, dy = now.y - base.y;
      if (Math.abs(now.s - base.s) > base.s * 1e-9 || Math.abs(dx) > pad - 2 || Math.abs(dy) > pad - 2) return false;
      // Whole device pixels, as the drawing underneath lands.
      const dpr = window.devicePixelRatio || 1;
      move(`translate(${Math.round(dx * dpr) / dpr}px, ${Math.round(dy * dpr) / dpr}px)`);
      shifted = true;
      return true;
    },
    drawn() {
      base = viewer.world.getItemCount() ? where() : null;
      if (shifted) { move(""); shifted = false; }
    },
    /** How far the layer is slid now, in CSS px (0, 0 once drawn). */
    offset() {
      if (!base || !shifted) return [0, 0];
      const now = where();
      return [now.x - base.x, now.y - base.y];
    },
  };
}
