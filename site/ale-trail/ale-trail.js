// The Bend Ale Trail layer: a pint on every brewery and tasting room on the trail that is on the
// map (ale-trail.json, baked by life/bake-ale-trail.js from the trail's own list). Off until the
// rail's pint button turns it on; the choice is remembered on this device, and ?ale=on links it.
// A pint opens a small card with the name, the address and the trail's territory.
//
// Each pin is an OpenSeadragon overlay pinned at the brewery's ground point, so it stays the
// same size on screen at every zoom. Nothing is fetched until the layer is first turned on,
// except the search entries (the list is small: about 5 kB).
const params = new URLSearchParams(location.search);
const store = {
  get: (key) => { try { return localStorage.getItem(key); } catch { return null; } },
  set: (key, value) => { try { localStorage.setItem(key, value); } catch {} },
};

// A 16 × 16 pint: glass, foam and handle, in whole pixels like the rail's icons.
export const PINT = `<svg viewBox="0 0 16 16" aria-hidden="true">
  <path fill="currentColor" d="M3 1h8v14h-8zM11 6h3v6h-3v-1h2v-4h-2z"/>
  <path class="beer" d="M4 6h6v8h-6z"/>
  <path class="foam" d="M4 2h6v3h-6z"/>
</svg>`;

const css = `
  .ale-pin { width: 26px; height: 32px; cursor: pointer; filter: drop-shadow(2px 2px 0 var(--shadow)); touch-action: manipulation; }
  .ale-pin .badge { position: absolute; left: 0; top: 0; width: 22px; height: 22px; display: grid; place-items: center;
    background: var(--card); color: var(--edge); border: 2px solid var(--edge); border-radius: 4px; }
  .ale-pin .badge svg { width: 16px; height: 16px; shape-rendering: crispEdges; }
  .ale-pin .beer { fill: #e2a13a; }
  .ale-pin .foam { fill: #fffaf0; }
  .ale-pin .tail { position: absolute; left: 10px; top: 24px; width: 6px; height: 8px; background: var(--edge);
    clip-path: polygon(0 0, 100% 0, 50% 100%); }
  .ale-pin:hover .badge, .ale-pin.open .badge { background: var(--accent); }
  .ale-pin:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
  .ale-card { position: fixed; z-index: 40; width: min(260px, calc(100vw - 32px)); padding: 12px 14px 12px; pointer-events: auto; }
  .ale-card h3 { margin: 0 24px 4px 0; font: 400 19px/1.05 var(--display); text-transform: uppercase; letter-spacing: 0.02em; }
  .ale-card p { margin: 0; font-size: 12.5px; color: var(--muted); }
  .ale-card .where { color: var(--ink); }
  .ale-card a { color: var(--accent); font-weight: 600; }
  .ale-card .x { position: absolute; top: 6px; right: 6px; width: 24px; height: 24px; border: 0; background: none; color: var(--ink); cursor: pointer; font: 700 16px/1 var(--ui); }
  .btn.square svg .beer { fill: currentColor; opacity: 0.45; }
  .btn.square svg .foam { fill: currentColor; opacity: 0; }
`;

function start({ viewer, layout }) {
  const side = layout.tile * 2 ** layout.maxZoom;
  const point = (x, y) => new OpenSeadragon.Point((x - layout.x) / side, (y - layout.y) / side);
  const button = document.getElementById("ale");
  if (!button) return;
  document.head.insertAdjacentHTML("beforeend", `<style>${css}</style>`);

  let data = null, pins = [], on = false, card = null, openPin = null;
  const load = () => (data ??= fetch(new URL("./ale-trail.json", import.meta.url)).then((r) => r.json()).catch(() => ({ stops: [] })));

  function closeCard() {
    card?.remove(); card = null;
    openPin?.classList.remove("open"); openPin = null;
  }
  function openCard(stop, pin) {
    closeCard();
    openPin = pin; pin.classList.add("open");
    card = document.createElement("div");
    card.className = "card ale-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", stop.name);
    card.innerHTML = `<button class="x" type="button" aria-label="Close">×</button><h3></h3><p class="where"></p><p class="territory"></p><p><a href="https://bendaletrail.com/" target="_blank" rel="noopener">On the Bend Ale Trail</a></p>`;
    card.querySelector("h3").textContent = stop.name;
    card.querySelector(".where").textContent = stop.address;
    card.querySelector(".territory").textContent = `${stop.territory} territory`;
    card.querySelector(".x").addEventListener("click", closeCard);
    document.body.append(card);
    place();
  }
  // The card sits above its pin, kept on screen; it follows the map while open.
  function place() {
    if (!card || !openPin) return;
    const r = openPin.getBoundingClientRect(), w = card.offsetWidth, h = card.offsetHeight;
    const left = Math.min(Math.max(16, r.left + r.width / 2 - w / 2), innerWidth - w - 16);
    let top = r.top - h - 10;
    if (top < 16) top = r.bottom + 10;
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
    if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) closeCard();
  }
  viewer.addHandler("update-viewport", place);
  addEventListener("keydown", (e) => { if (e.key === "Escape") closeCard(); });
  viewer.addHandler("canvas-click", (e) => { if (e.quick) closeCard(); });

  async function show(next, fly = false) {
    on = next;
    button.setAttribute("aria-pressed", String(on));
    if (!on) { closeCard(); for (const p of pins) viewer.removeOverlay(p); pins = []; return; }
    const { stops } = await load();
    if (!on || pins.length) return;
    for (const stop of stops) {
      const pin = document.createElement("div");
      pin.className = "ale-pin";
      pin.tabIndex = 0;
      pin.setAttribute("role", "button");
      pin.setAttribute("aria-label", `${stop.name}, on the Bend Ale Trail`);
      pin.title = stop.name;
      pin.innerHTML = `<div class="badge">${PINT}</div><div class="tail"></div>`;
      new OpenSeadragon.MouseTracker({ element: pin, clickHandler: (e) => { e.preventDefaultAction = true; openCard(stop, pin); } });
      pin.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openCard(stop, pin); } });
      viewer.addOverlay({ element: pin, location: point(stop.x, stop.y), placement: OpenSeadragon.Placement.BOTTOM, checkResize: false });
      pins.push(pin);
      stop.pin = pin;
    }
    // Turned on with no pint in view: go to where they are.
    if (fly) {
      const b = viewer.viewport.getBounds();
      const seen = stops.some((s) => { const p = point(s.x, s.y); return p.x > b.x && p.x < b.x + b.width && p.y > b.y && p.y < b.y + b.height; });
      if (!seen) {
        const xs = stops.map((s) => s.x), ys = stops.map((s) => s.y), pad = 1500;
        const x0 = Math.min(...xs) - pad, y0 = Math.min(...ys) - pad, x1 = Math.max(...xs) + pad, y1 = Math.max(...ys) + pad;
        viewer.viewport.fitBounds(new OpenSeadragon.Rect((x0 - layout.x) / side, (y0 - layout.y) / side, (x1 - x0) / side, (y1 - y0) / side));
      }
    }
  }

  button.addEventListener("click", () => { const next = !on; store.set("tb-ale", next ? "on" : "off"); show(next, next); });
  const wanted = params.get("ale") ?? store.get("tb-ale");
  if (wanted === "on") show(true);

  // The breweries are in the search box too; picking one turns the layer on and opens its card.
  load().then(({ stops }) => {
    window.tinybendSearch = (window.tinybendSearch ?? []).concat(stops.map((stop) => ({
      name: stop.name, x: stop.x, y: stop.y, span: 1600,
      async onPick() { if (!on) { store.set("tb-ale", "on"); await show(true); } setTimeout(() => stop.pin && openCard(stop, stop.pin), 900); },
    })));
  });
}

if (window.tinybend?.viewer) start(window.tinybend);
else addEventListener("tinybend:ready", () => start(window.tinybend), { once: true });
