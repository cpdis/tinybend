// Which tiles to fetch, and when. Loaded before the viewer is made.
//
// OpenSeadragon 4 starts one tile per frame, coarsest first, for wherever the map is at that
// instant. Three things follow. A screen of 30 tiles takes 30 frames to even ask for, which is
// half a second on a fast computer and three or four on a slow phone, however quick the network.
// A move that animates (a zoom, the opening's glide) asks for every zoom it passes through. And
// nothing is asked for until it is already on screen.
//
// This plans the fetching instead:
//   1. All the tiles the view needs are asked for in the same frame, nearest the centre first.
//   2. They are the tiles for where the map is going, not where it is mid-move, with one much
//      coarser tile under them to show until they land. The zooms passed through are skipped.
//   3. While the map is dragged, the plan reaches ahead in the direction of travel. Once it has
//      been still for a moment, the tiles one step past each edge are fetched too, so the next
//      drag finds them already there. That last part is skipped on a slow or metered connection.
//
// The viewer still draws, keeps and throws away tiles exactly as before. Only the asking changes,
// through two of its private functions (_getTile, _loadTile), so this is tied to the version of
// OpenSeadragon the page pins.
(() => {
  // OpenSeadragon draws a tile at no less than MIN_RATIO of its size, counted in the screen's
  // real pixels. Its usual 0.5 means a phone with three real pixels to the CSS pixel fetches
  // up to nine times the tiles a plain screen of the same size does, for detail too fine to
  // see. Past two real pixels per CSS pixel, the extra ones are not counted.
  const DENSITY = window.devicePixelRatio || 1;
  const MIN_RATIO = 0.5 * Math.max(1, DENSITY / 2);
  const UNDER = 2; // The stand-in tile is this many zooms coarser: 1/16 of the data.

  /** The finest zoom worth fetching when `scale` CSS pixels show one map pixel. */
  const levelFor = (layout, scale) => Math.max(0, Math.min(layout.maxZoom, Math.floor(layout.maxZoom + Math.log2((scale * DENSITY) / MIN_RATIO))));

  /**
   * The tiles of one zoom that touch a box, nearest its centre first. The box is in pyramid
   * pixels: map pixels counted from the pyramid's top-left corner. `grow` widens it by that many
   * tiles on every side.
   */
  function tilesIn(layout, level, box, grow = 0) {
    const span = layout.tile * 2 ** (layout.maxZoom - level);
    const cols = Math.ceil(layout.width / span), rows = Math.ceil(layout.height / span);
    const c0 = Math.max(0, Math.floor(box.x / span) - grow), c1 = Math.min(cols - 1, Math.floor((box.x + box.width - 1e-6) / span) + grow);
    const r0 = Math.max(0, Math.floor(box.y / span) - grow), r1 = Math.min(rows - 1, Math.floor((box.y + box.height - 1e-6) / span) + grow);
    const cx = (box.x + box.width / 2) / span - 0.5, cy = (box.y + box.height / 2) / span - 0.5;
    const out = [];
    for (let col = c0; col <= c1; col++) for (let row = r0; row <= r1; row++) out.push({ level, col, row, far: (col - cx) ** 2 + (row - cy) ** 2 });
    return out.sort((a, b) => a.far - b.far);
  }

  /**
   * What a view needs: its own zoom's tiles and, under them, a stand-in two zooms coarser.
   * `view` is the centre in pyramid pixels, the scale (CSS pixels per map pixel) and the
   * screen's size. With `floor`, a zoom already on screen, the stand-ins instead step all the
   * way down to it, so a flight in from that zoom has something to show at every stage.
   */
  function plan(layout, view, floor) {
    const box = { x: view.x - view.width / view.scale / 2, y: view.y - view.height / view.scale / 2, width: view.width / view.scale, height: view.height / view.scale };
    const top = levelFor(layout, view.scale);
    const under = [];
    for (let level = top - UNDER; level > (floor ?? top - UNDER - 1) && level >= 0; level -= UNDER) under.push(...tilesIn(layout, level, box));
    return { top, box, tiles: [...under.reverse(), ...tilesIn(layout, top, box)] };
  }

  /**
   * The zoom the whole map is shown at when a visit opens on it: one coarser than the screen
   * could take. It is on screen for a second, and the finer set is three times the download.
   */
  function wholeLevel(layout, width, height) {
    const fine = levelFor(layout, Math.min(width / layout.width, height / layout.height));
    return Math.min(fine, Math.max(1, fine - 1));
  }

  /**
   * Before the viewer exists: starts fetching a view's tiles, so they are in the browser's
   * cache when the viewer asks. With `whole`, the whole map's coarse tiles (zoom `floor` and
   * below) go first, for an opening that flies in from there.
   */
  const kept = [];
  function early(layout, base, view, floor, whole) {
    const fetch = (t, priority) => new Promise((done) => {
      const img = new Image();
      img.crossOrigin = "anonymous"; // As the viewer's own: the same cache entry, and a readable canvas (site/topbar.js).
      img.fetchPriority = priority;
      img.onload = img.onerror = done;
      img.src = `${base}/${t.level}/${t.col}/${t.row}.${layout.format}`;
      kept.push(img);
    });
    const want = plan(layout, view, floor);
    const rest = () => { for (const t of want.tiles) fetch(t, t.level < want.top ? "high" : "auto"); };
    if (!whole) { rest(); return; }
    // An opening that flies in shows the whole map for its first second, so that picture gets
    // the connection to itself: the city's tiles start when it has landed, or 400 ms on.
    const all = { x: 0, y: 0, width: layout.width, height: layout.height };
    const first = [];
    for (let level = 0; level <= floor; level++) first.push(...tilesIn(layout, level, all));
    let started = false;
    const go = () => { if (!started) { started = true; rest(); } };
    Promise.all(first.map((t) => fetch(t, "high"))).then(go);
    setTimeout(go, 400);
  }

  /**
   * How the viewer downloads a tile: as it always has, an <img>, but saying how urgent it is.
   * A stand-in tile, which covers sixteen of the ones above it, goes ahead of them. Over HTTP/2
   * the tile host sends the urgent ones first, so on a slow connection the view fills in
   * coarse-then-sharp instead of all its tiles arriving together at the end.
   */
  function download(job) {
    const store = job.userData, img = new Image();
    // With CORS, so the map's canvas stays readable: site/topbar.js samples its top edge.
    img.crossOrigin = "anonymous";
    store.image = img;
    store.request = null;
    const finish = (error) => { img.onload = img.onerror = img.onabort = null; job.finish(error ? null : img, null, error); };
    img.onload = () => finish();
    img.onabort = img.onerror = () => finish("Image load aborted.");
    if (job.tile?.urgent) img.fetchPriority = "high";
    img.src = job.src;
  }

  function attach(viewer, layout) {
    const side = layout.tile * 2 ** layout.maxZoom;
    const vp = viewer.viewport;
    let item = null;
    let aim = null; // { view, cap }: set while the page flies the map somewhere frame by frame.
    let asked = false; // True while this file is the one calling _loadTile.
    let last = null, speed = { x: 0, y: 0 }; // Centre last frame, and pyramid pixels per ms.
    let ringTimer;
    const slow = () => { const c = navigator.connection; return !!c && (c.saveData || /2g|3g/.test(c.effectiveType ?? "")); };

    // The whole viewer element, margins included: on iPhone the map also runs under Safari's
    // bars as viewport margins (site/index.html), and those parts need their tiles too.
    const viewOf = (current) => {
      const size = vp.getContainerSize(), c = vp.getBoundsNoRotateWithMargins(current).getCenter();
      return { x: c.x * side, y: c.y * side, scale: (size.x * vp.getZoom(current)) / side, width: size.x, height: size.y };
    };

    function ask(tiles, top = Infinity) {
      const now = Date.now();
      asked = true;
      for (const t of tiles) {
        const n = item.source.getNumTiles(t.level);
        if (t.col >= n.x || t.row >= n.y) continue;
        const tile = item._getTile(t.col, t.row, t.level, now, n, item._worldWidthCurrent, item._worldHeightCurrent);
        if (tile.loaded || tile.loading || !tile.exists || item._tileCache.getImageRecord(tile.cacheKey)) continue;
        if (spare.length) dropSpare();
        tile.urgent = t.level < top;
        item._loadTile(tile, now);
      }
      asked = false;
    }

    // Runs at the start of every frame the viewer draws, before it picks a tile of its own.
    function frame() {
      const here = viewOf(true), there = aim?.view ?? viewOf(false);
      const want = plan(layout, there, aim?.cap);
      // Reach ahead of a drag: 400 ms of travel at the current speed, at most one screen.
      if (!aim && last) {
        const dt = Math.max(1, performance.now() - last.t);
        speed = { x: speed.x * 0.7 + ((here.x - last.x) / dt) * 0.3, y: speed.y * 0.7 + ((here.y - last.y) / dt) * 0.3 };
        const reach = (v, most) => Math.max(-most, Math.min(most, v * 400));
        const dx = reach(speed.x, want.box.width), dy = reach(speed.y, want.box.height);
        if (Math.abs(dx) > layout.tile / there.scale / 8 || Math.abs(dy) > layout.tile / there.scale / 8) {
          const ahead = { x: want.box.x + Math.min(0, dx), y: want.box.y + Math.min(0, dy), width: want.box.width + Math.abs(dx), height: want.box.height + Math.abs(dy) };
          want.tiles.push(...tilesIn(layout, want.top, ahead));
        }
      }
      last = { x: here.x, y: here.y, t: performance.now() };
      ask(want.tiles, want.top);
      clearTimeout(ringTimer);
      if (!aim && !slow()) ringTimer = setTimeout(ring, 350);
    }

    // The tiles one step past every edge of a view that has stopped moving and finished loading.
    // These go to the browser's cache, not to the viewer, at low priority, and any still on
    // their way are dropped the moment the view needs a tile of its own.
    let spare = [];
    function ring() {
      if (aim || !item.getFullyLoaded() || viewer.imageLoader.jobsInProgress > 0) return;
      const want = plan(layout, viewOf(false));
      const inView = new Set(want.tiles.map((t) => `${t.level}/${t.col}/${t.row}`));
      for (const t of tilesIn(layout, want.top, want.box, 1)) {
        const key = `${t.level}/${t.col}/${t.row}`;
        if (inView.has(key) || warmed.has(key)) continue;
        warmed.add(key);
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.fetchPriority = "low";
        img.onload = img.onerror = () => { spare = spare.filter((i) => i !== img); };
        img.src = item.source.getTileUrl(t.level, t.col, t.row);
        img.key = key;
        spare.push(img);
      }
    }
    const warmed = new Set();
    function dropSpare() {
      for (const img of spare) { img.onload = img.onerror = null; img.src = ""; warmed.delete(img.key); }
      spare = [];
    }

    // The viewer's own pick is let through unless the map is on its way to another zoom, when a
    // tile for a zoom it is only passing through would be thrown away as soon as it landed.
    function allowed(tile) {
      if (asked) return true;
      if (aim) return tile.level <= aim.cap;
      const top = levelFor(layout, viewOf(false).scale);
      if (top === levelFor(layout, viewOf(true).scale)) return true;
      return tile.level === top || tile.level <= top - UNDER;
    }

    viewer.addHandler("open", () => {
      item = viewer.world.getItemAt(0);
      const load = item._loadTile, draw = item.draw;
      item._loadTile = function (tile, time) { if (allowed(tile)) load.call(this, tile, time); };
      item.draw = function () { frame(); draw.call(this); };
      item.addHandler("fully-loaded-change", (e) => { if (e.fullyLoaded && !aim && !slow()) { clearTimeout(ringTimer); ringTimer = setTimeout(ring, 350); } });
    });

    return {
      /**
       * Tells the plan where a frame-by-frame flight will end (centre and size in map pixels),
       * so that view's tiles are fetched from the start. Until `land()`, the viewer's own picks
       * are held to zoom `cap` and coarser.
       */
      flyTo(rect, cap) {
        const size = vp.getContainerSize();
        // `rect` is framed in the window between the margins; the element's centre sits lower by half their difference.
        const m = vp._margins ?? {}, inner = Math.max(size.y - (m.top || 0) - (m.bottom || 0), 1);
        const fit = Math.min(size.x / rect.width, inner / rect.height);
        aim = { view: { x: rect.x - layout.x, y: rect.y - layout.y + ((m.bottom || 0) - (m.top || 0)) / 2 / fit, scale: fit, width: size.x, height: size.y }, cap };
        // What is on screen at the start, all at once: every tile of zoom `cap` and coarser in view.
        if (item) {
          const v = viewOf(true);
          const box = { x: v.x - v.width / v.scale / 2, y: v.y - v.height / v.scale / 2, width: v.width / v.scale, height: v.height / v.scale };
          for (let level = 0; level <= cap; level++) ask(tilesIn(layout, level, box));
        }
        viewer.forceRedraw();
      },
      land() { aim = null; viewer.forceRedraw(); },
      /** True once every tile of zoom `level` in the current view has loaded. */
      covered(level) {
        if (!item) return false;
        const v = viewOf(true), now = Date.now();
        const box = { x: v.x - v.width / v.scale / 2, y: v.y - v.height / v.scale / 2, width: v.width / v.scale, height: v.height / v.scale };
        return tilesIn(layout, level, box).every((t) => {
          const tile = item._getTile(t.col, t.row, t.level, now, item.source.getNumTiles(t.level), item._worldWidthCurrent, item._worldHeightCurrent);
          return tile.loaded || !tile.exists;
        });
      },
    };
  }

  window.tinybendTiles = { MIN_RATIO, levelFor, wholeLevel, tilesIn, plan, early, download, attach };
})();
