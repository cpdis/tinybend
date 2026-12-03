// Live buses and planes over Bend: Cascades East Transit's buses where they really are
// (/api/buses, CET's free GTFS-Realtime feed) and the planes round Bend Municipal and Redmond
// (/api/planes, adsb.lol's free ADS-B). Both feeds are read by our own Vercel functions and
// cached at the edge, so the browser calls nobody else and nothing costs money.
//
// A bus arrives as latitude and longitude every 10 s or so. It glides from where it is drawn
// to each new report over the next ten seconds, so it moves smoothly a report behind, and it
// stands on the ground from ground.json (life/bake-ground-grid.js) so the camera puts it on its
// road. Each bus is drawn in its route's colour band.
//
// Planes are placed by dead reckoning between reports (Tiny Perth's way): knots along the track.
// Each is drawn as its kind and size when the feed names its type (aircraft.js), with its
// shadow on the ground under it while it is low, and lit with nav lights after dark. If the
// plane feed can't be read, two practice arrivals fly in instead, into Bend Municipal and
// Redmond, so the layer never looks broken; they are never shown while the feed works.
import { project } from "./camera.js";
import { solidSprite, artUnit, groundStep, drawCentred } from "./sprites.js";
import { busModel, planeFor } from "./vehicles.js";
import { poll } from "./poll.js";

const GEOID = -20.1; // cities/bend.json ground.geoidOffset: sea level is this far below the ellipsoid here.
const FT = 0.3048, KT = 0.5144;
export const AIRPORTS = { BDN: { lat: 44.0946, lon: -121.2003, elev: 3460 }, RDM: { lat: 44.2541, lon: -121.15, elev: 3080 } };

/** ground.json's boxes as samplers: (lat, lon) -> metres above the ellipsoid, or null outside. */
export function makeGround(data) {
  const boxes = Object.values(data?.boxes ?? {}).map((b) => {
    const bytes = Uint8Array.from(atob(b.h), (c) => c.charCodeAt(0));
    return { ...b, h: new Int16Array(bytes.buffer) };
  });
  return (lat, lon) => {
    for (const b of boxes) {
      const fy = (b.north - lat) / b.dlat, fx = (lon - b.west) / b.dlon;
      if (fx < 0 || fy < 0 || fx > b.cols - 1 || fy > b.rows - 1) continue;
      const x0 = Math.min(b.cols - 2, Math.floor(fx)), y0 = Math.min(b.rows - 2, Math.floor(fy)), ax = fx - x0, ay = fy - y0;
      const at = (x, y) => b.h[y * b.cols + x];
      return (at(x0, y0) * (1 - ax) + at(x0 + 1, y0) * ax) * (1 - ay) + (at(x0, y0 + 1) * (1 - ax) + at(x0 + 1, y0 + 1) * ax) * ay;
    }
    return null;
  };
}

/** A point `metres` from (lat, lon) along a bearing in degrees true. */
export function ahead(lat, lon, bearing, metres) {
  const b = (bearing * Math.PI) / 180;
  return [lat + (metres * Math.cos(b)) / 111320, lon + (metres * Math.sin(b)) / (111320 * Math.cos((lat * Math.PI) / 180))];
}

/** Which of 64 sprite headings a bearing is, seen through the camera at (lat, lon, height). */
export function headingStep(lat, lon, height, bearing) {
  const a = project(lat, lon, height), [la, lo] = ahead(lat, lon, bearing, 20), b = project(la, lo, height);
  return groundStep(b.x - a.x, b.y - a.y);
}

/** The lights a vehicle shows at night: a pair of headlights ahead and a tail light behind. */
function vehicleLights(lights, view, x, y, step, half, unit) {
  const ga = (step / 64) * 2 * Math.PI, fx = Math.cos(ga), fy = Math.sin(ga) * Math.SQRT1_2;
  lights.fillStyle = "rgba(255, 244, 200, 0.9)";
  lights.fillRect(view.x(x + fx * half) - unit, view.y(y + fy * half) - unit, unit * 2, unit * 2);
  lights.fillStyle = "rgba(255, 50, 40, 0.8)";
  lights.fillRect(view.x(x - fx * half) - unit, view.y(y - fy * half), unit * 2, unit);
}

// ---------------------------------------------------------------------------------------------
// Buses.

const GLIDE = 10; // Seconds a bus takes to move to its newest report.
const models = new Map();
const modelFor = (colour) => models.get(colour) ?? models.set(colour, busModel("#f0f0eb", colour ?? "#1f5aa6", "#e3e5e2")).get(colour);

export function makeBuses({ ground, wanted, snap = null }) {
  const buses = new Map(); // id -> { lat, lon, from, to, t0, bearing, colour, route, step }
  let live = false;
  async function refresh() {
    try {
      const reply = await fetch("/api/buses");
      if (!reply.ok) throw new Error(String(reply.status));
      const data = await reply.json();
      const now = performance.now() / 1000, seen = new Set();
      for (const b of data.buses ?? []) {
        seen.add(b.id);
        const old = buses.get(b.id);
        if (!old) { buses.set(b.id, { from: [b.lat, b.lon], to: [b.lat, b.lon], t0: now, bearing: b.bearing ?? 0, colour: b.colour, route: b.route, step: undefined }); continue; }
        const here = where(old, now);
        if (here[0] !== b.lat || here[1] !== b.lon) Object.assign(old, { from: here, to: [b.lat, b.lon], t0: now });
        if (Number.isFinite(b.bearing)) old.bearing = b.bearing;
        old.colour = b.colour; old.route = b.route;
      }
      for (const id of [...buses.keys()]) if (!seen.has(id)) buses.delete(id);
      live = true;
    } catch { live = false; }
  }
  poll(refresh, 10e3, wanted);

  function where(b, now) {
    const t = Math.min(1, Math.max(0, (now - b.t0) / GLIDE));
    return [b.from[0] + (b.to[0] - b.from[0]) * t, b.from[1] + (b.to[1] - b.from[1]) * t];
  }

  return {
    get live() { return live; },
    get count() { return buses.size; },
    list: () => [...buses.entries()].map(([id, b]) => ({ id, route: b.route, at: where(b, performance.now() / 1000) })),
    draw(ctx, lights, view, dark) {
      if (view.z < 0.15 || !buses.size) return;
      const unit = view.unit("bus"), art = artUnit(view, unit), now = performance.now() / 1000;
      for (const b of buses.values()) {
        const [lat, lon] = where(b, now);
        const h = ground(lat, lon);
        if (h === null) continue; // Outside both boxes: between Bend and Redmond, say.
        let c = project(lat, lon, h);
        if (!view.onScreen(c.x, c.y, 80)) continue;
        // Face the way it is going while it moves, else the feed's bearing.
        const moving = (b.to[0] - b.from[0]) ** 2 + (b.to[1] - b.from[1]) ** 2 > 1e-9 && now - b.t0 < GLIDE;
        let hx, hy;
        if (moving) { const a = project(b.from[0], b.from[1], h), z = project(b.to[0], b.to[1], h); hx = z.x - a.x; hy = z.y - a.y; }
        else { const [la, lo] = ahead(lat, lon, b.bearing ?? 0, 20), z = project(la, lo, h); hx = z.x - c.x; hy = z.y - c.y; }
        // On its road, at the kerb, facing along it (traffic.js roadSnapper). Off any road (the
        // transit centre, a yard), where the feed puts it.
        const on = snap?.(c.x, c.y, hx, hy);
        if (on) { c = on; hx = on.fx; hy = on.fy; }
        const f = groundStep(hx, hy);
        if (b.step === undefined || Math.abs(((f - b.step + 96) % 64) - 32) > 0.65) b.step = Math.round(f) % 64;
        drawCentred(ctx, solidSprite(modelFor(b.colour), b.step, 64, unit, art), view.x(c.x), view.y(c.y));
        if (dark > 0.35) vehicleLights(lights, view, c.x, c.y, b.step, 6.25 / 0.293, unit);
      }
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Planes.

/** Practice arrivals for when the feed can't be read: final approaches into BDN and RDM. */
export function practice() {
  const final = (airport, track, km, gs, flight, t) => {
    const ap = AIRPORTS[airport], [lat, lon] = ahead(ap.lat, ap.lon, track + 180, km * 1000);
    return { flight, t, lat, lon, alt: ap.elev + km * 1000 * 0.0524 / FT, sink: gs * KT * 0.0524 / FT, gs, track, floor: ap.elev, practice: true };
  };
  return [final("BDN", 355, 6, 75, "PRACTICE1", "C172"), final("RDM", 245, 14, 140, "PRACTICE2", "E75L")];
}

export function makePlanes({ ground, wanted }) {
  let planes = [], live = false;
  // Planes by type (aircraft.js), loaded the first time a reply names a type.
  let aircraft = null, asked = false;
  function dress() {
    if (aircraft) for (const p of planes) aircraft.dress(p);
    else if (!asked && planes.some((p) => p.t || p.c)) {
      asked = true;
      import("./aircraft.js").then((m) => { aircraft = m; dress(); }, () => { asked = false; });
    }
  }
  async function refresh() {
    try {
      const reply = await fetch("/api/planes");
      if (!reply.ok) throw new Error(String(reply.status));
      const data = await reply.json();
      planes = (data.planes ?? []).map((p) => ({ ...p }));
      live = true;
    } catch {
      if (live || !planes.length) planes = practice();
      live = false;
    }
    dress();
  }
  poll(refresh, 10e3, wanted);

  return {
    get live() { return live; },
    get count() { return planes.length; },
    get list() { return planes; },
    draw(ctx, lights, view, dt, dark) {
      const u = view.unit("plane"), art = artUnit(view, u, 2.5);
      const chart = window.tinybend?.chart;
      for (const p of planes) {
        if (p.look?.hidden) continue; // A tug or a fire truck with a transponder.
        const metres = p.gs * KT * dt, track = (p.track * Math.PI) / 180;
        p.lat += (metres * Math.cos(track)) / 111320;
        p.lon += (metres * Math.sin(track)) / (111320 * Math.cos((p.lat * Math.PI) / 180));
        if (p.practice) p.alt = Math.max(p.floor, p.alt - p.sink * dt);
        const below = ground(p.lat, p.lon) ?? 1100;
        const height = Math.max(below + 2, GEOID + p.alt * FT);
        const air = project(p.lat, p.lon, height), shade = project(p.lat, p.lon, below);
        if (!view.onScreen(air.x, air.y, 100)) continue;
        if (chart && !chart.contains(air.x, air.y, 40)) continue; // Planes leave the picture at the chart's edge.
        const [la, lo] = ahead(p.lat, p.lon, p.track, 30), next = project(la, lo, height);
        const step = groundStep(next.x - air.x, next.y - air.y);
        // A shadow while it is low enough for one to read as its own (about 3 km up).
        const showShadow = height - below < 3000 && (!chart || chart.contains(shade.x, shade.y, 40));
        if (p.look) aircraft.draw(ctx, view, p.look, step, u, air, showShadow ? shade : null);
        else {
          const model = planeFor(p.flight);
          if (showShadow) drawCentred(ctx, solidSprite(model, step, 64, u, art, "#3b4038"), view.x(shade.x), view.y(shade.y));
          drawCentred(ctx, solidSprite(model, step, 64, u, art), view.x(air.x), view.y(air.y));
        }
        if (dark > 0.2) navLights(lights, view, air, step, p.look?.family ? (p.type?.spanM ?? 30) : 30);
      }
      if (!live) planes = planes.filter((p) => !p.practice || p.alt > p.floor + 1 || (p.landed = (p.landed ?? 0) + dt) < 20);
      // A practice arrival that has landed starts its approach again.
      if (!live) for (const p of practice()) if (!planes.some((q) => q.flight === p.flight)) { planes.push(p); if (aircraft) aircraft.dress(p); }
    },
  };
}

/** Red on the left wingtip, green on the right, a white strobe and a red beacon that flash. */
function navLights(lights, view, air, step, spanM) {
  const ga = (step / 64) * 2 * Math.PI, half = spanM / 2 / 0.293;
  const lx = Math.sin(ga) * half, ly = -Math.cos(ga) * Math.SQRT1_2 * half; // One wingtip; the other is opposite.
  const u = Math.max(1, Math.round(view.z * 4)), cx = view.x(air.x), cy = view.y(air.y);
  lights.fillStyle = "rgba(255, 60, 50, 0.95)";
  lights.fillRect(view.x(air.x + lx) - u, view.y(air.y + ly) - u, u * 2, u * 2);
  lights.fillStyle = "rgba(80, 255, 120, 0.95)";
  lights.fillRect(view.x(air.x - lx) - u, view.y(air.y - ly) - u, u * 2, u * 2);
  const t = performance.now() % 1200;
  if (t < 90) { lights.fillStyle = "rgba(255, 255, 255, 1)"; lights.fillRect(cx - u * 2, cy - u * 2, u * 4, u * 4); }
  else if (t > 600 && t < 700) { lights.fillStyle = "rgba(255, 40, 30, 1)"; lights.fillRect(cx - u, cy - u * 2, u * 2, u * 2); }
}
