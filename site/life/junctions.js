// Traffic lights, roundabouts and give-way signs for the cars in traffic.js, from junctions.json
// (life/bake-junctions.js). Ported from Tiny Perth's site/life/junctions.js (2026-12-03), driving
// on the right: rings go round anticlockwise, and a light's head stands at the right-hand kerb.
//
// A lane's stop lines are a short list in order along its direction of travel: the lights it
// meets, the give-way signs, and the line where it joins a roundabout. traffic.js treats the
// next line ahead that says stop as a stopped car there. Each light's colour comes from its
// junction's cycle, worked out at most once a frame however many cars ask; a give-way line asks
// whether a car on the other road is coming; a roundabout's line whether one is coming round.
//
// A roundabout is a ring lane of its own, one way round, anticlockwise (the way OSM draws it). A car that reaches the end
// of a road on a ring goes onto it, picks one of the other roads off it, goes round to it, and
// drives on down that road: the same car, from road to ring to road.
//
// ?signals=off leaves all of it out (the cars drive as they did before), and ?signals=debug
// draws every stop line in its colour, the rings and their entries, for checking by eye.

export const GO = 0, AMBER = 1, STOP = 2, OFF = 3;
export const SIGNAL = 0, GIVE_WAY = 1, ENTRY = 2;
export const RING_SPEED = 8.5; // Metres a second round a roundabout: about 30 km/h.
const LANE = 3.3; // As traffic.js.

const params = typeof location === "undefined" ? new URLSearchParams() : new URLSearchParams(location.search);
export const MODE = params.get("signals") ?? "";

/** A fingerprint of roads.json's chains, worked out as life/bake-junctions.js does. */
export function roadsKey(data) {
  let sum = 0;
  for (const r of data.roads) sum = (sum + r.p.length * 31 + r.p[0] * 7 + r.p[1] * 3 + r.c * 5 + r.o * 11 + r.l * 13) % 1e9;
  return `${data.roads.length}:${sum}`;
}

/** A light's colour at some seconds: GO, AMBER or STOP. The same sum as life/bake-junctions.js. */
export function signalState(cycle, offset, amber, start, green, seconds) {
  const into = (((seconds + offset - start) % cycle) + cycle) % cycle;
  return into < green ? GO : into < green + amber ? AMBER : STOP;
}

const PX = 0.293, PY = 0.293 / Math.SQRT1_2; // Ground metres per camera px, across and up the screen.

/**
 * A ring's delta-coded points (x and y in half camera px) as x, y and metres round it, the
 * metres summed as life/bake-junctions.js sums them.
 */
export function unpackFine(flat) {
  const out = new Float32Array((flat.length / 2) * 3); // As traffic.js unpacks the roads, so its line maths sees one kind of array.
  let ix = 0, iy = 0, m = 0, px = 0, py = 0;
  for (let i = 0, o = 0; i < flat.length; i += 2, o += 3) {
    ix += flat[i]; iy += flat[i + 1];
    const x = ix / 2, y = iy / 2;
    if (o) m += Math.hypot((x - px) * PX, (y - py) * PY);
    out[o] = x; out[o + 1] = y; out[o + 2] = m;
    px = x; py = y;
  }
  return out;
}

/**
 * junctions.json, checked against the roads it was made for, as the pieces traffic.js builds
 * its lanes from: the lights' timings, each road direction's stop lines, the give-way signs,
 * and the rings with their entries and exits. Null if it doesn't fit these roads, or with
 * ?signals=off.
 */
export function readJunctions(data, roadsData) {
  if (!data || MODE === "off" || data.roads !== roadsKey(roadsData)) return null;
  const J = data.junctions.length / 9;
  const cycle = new Float64Array(J), offset = new Float64Array(J), amber = new Float64Array(J);
  const start = new Float64Array(J * 3), green = new Float64Array(J * 3);
  for (let j = 0; j < J; j++) {
    const f = data.junctions, o = j * 9;
    cycle[j] = f[o]; offset[j] = f[o + 1]; amber[j] = f[o + 2];
    for (let g = 0; g < 3; g++) { start[j * 3 + g] = f[o + 3 + g * 2]; green[j * 3 + g] = f[o + 4 + g * 2]; }
  }
  const lengths = roadsData.roads.map((r) => { let m = 0; for (let i = 2; i < r.p.length; i += 3) m += r.p[i]; return m; });
  // Stop lines by road direction (road * 2, + 1 for against the chain), in travel metres.
  const lines = new Map();
  const add = (road, dir, u, kind, ref) => {
    const key = road * 2 + (dir > 0 ? 0 : 1);
    (lines.get(key) ?? lines.set(key, []).get(key)).push([u, kind, ref]);
  };
  const travel = (road, dir, m) => (dir > 0 ? m : lengths[road] - m);
  const s = data.stops;
  for (let i = 0; i < s.length; i += 5) add(s[i], s[i + 1], travel(s[i], s[i + 1], s[i + 2]), SIGNAL, s[i + 3] * 3 + s[i + 4]);
  const giveWays = [];
  const g = data.giveWays;
  for (let i = 0; i < g.length; i += 5) {
    add(g[i], g[i + 1], travel(g[i], g[i + 1], g[i + 2]), GIVE_WAY, giveWays.length);
    giveWays.push({ road: g[i], dir: g[i + 1], m: g[i + 2], other: g[i + 3], at: g[i + 4], lanes: null, stamp: -1, state: GO });
  }
  const rings = data.rings.map((r, index) => {
    const pts = unpackFine(r.p);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < pts.length; i += 3) { minX = Math.min(minX, pts[i]); maxX = Math.max(maxX, pts[i]); minY = Math.min(minY, pts[i + 1]); maxY = Math.max(maxY, pts[i + 1]); }
    // Whole pixels, as a road lane's box is: one kind of array for draw()'s box test.
    const box = [Math.floor(minX), Math.floor(minY), Math.ceil(maxX), Math.ceil(maxY)];
    return { index, c: r.c, l: r.l, pts, length: pts[pts.length - 1], box, entries: [], exits: [], lanes: [] };
  });
  const entries = [], exits = [];
  const k = data.links;
  for (let i = 0; i < k.length; i += 4) {
    const ring = rings[k[i]], m = k[i + 1], road = k[i + 2], end = k[i + 3];
    const two = !roadsData.roads[road].o;
    // A chain ending on the ring drives onto it; against the chain (a two-way road), off it.
    for (const dir of two ? [1, -1] : [1]) {
      const onto = (end === 1) === (dir > 0);
      if (onto) {
        const entry = { ring, m, road, dir, u: lengths[road] - (ring.l * LANE) / 2 - 2.5, stamp: -1, state: GO, index: entries.length };
        entries.push(entry);
        ring.entries.push(entry);
        add(road, dir, entry.u, ENTRY, entry.index);
      } else {
        const exit = { ring, m, road, dir, c: roadsData.roads[road].c, lanes: [] };
        exits.push(exit);
        ring.exits.push(exit);
      }
    }
  }
  const stops = new Map();
  for (const [key, list] of lines) {
    list.sort((a, b) => a[0] - b[0]);
    stops.set(key, { n: list.length, u: Float64Array.from(list, (x) => x[0]), kind: Uint8Array.from(list, (x) => x[1]), ref: Int32Array.from(list, (x) => x[2]) });
  }
  return { J, cycle, offset, amber, start, green, stops, giveWays, rings, entries, exits, signalCount: s.length / 5 };
}

/**
 * The lights and signs at work, once traffic.js has made its lanes: `lanes` every road lane,
 * `ringLanes` the lanes it made for the rings (plan.rings[i].lanes), `random` its own seeded
 * generator, and `pointAt` its line maths.
 */
export function makeControl(plan, lanes, random, pointAt) {
  const { J, cycle, offset, amber, start, green, giveWays, rings, entries, exits } = plan;
  const states = new Uint8Array(J * 3), stamps = new Int32Array(J).fill(-1);
  const byRoad = new Map();
  for (const lane of lanes) {
    if (lane.loop) continue;
    const i = lane.ri;
    (byRoad.get(i) ?? byRoad.set(i, []).get(i)).push(lane);
    const key = i * 2 + (lane.dir > 0 ? 0 : 1);
    lane.stops = plan.stops.get(key) ?? null;
  }
  // Each road direction meeting a ring: its lanes, in order out from the middle of the road.
  for (const exit of exits) exit.lanes = (byRoad.get(exit.road) ?? []).filter((l) => l.dir === exit.dir).sort((a, b) => a.l - b.l);
  for (const entry of entries) for (const lane of byRoad.get(entry.road) ?? []) if (lane.dir === entry.dir) lane.entry = entry;
  for (const exit of exits) for (const lane of exit.lanes) lane.exit = exit;
  for (const g of giveWays) g.lanes = byRoad.get(g.other) ?? [];

  let frame = 0, seconds = null, heads = null;
  const ringOn = (ring) => ring.lanes.length > 0 && ring.lanes[0].cars !== null;

  /** A junction's three groups, worked out once this frame. */
  function junction(j) {
    if (stamps[j] === frame) return;
    stamps[j] = frame;
    for (let g = 0; g < 3; g++) states[j * 3 + g] = green[j * 3 + g] > 0 ? signalState(cycle[j], offset[j], amber[j], start[j * 3 + g], green[j * 3 + g], seconds) : STOP;
  }

  /** Whether a car on one of `lanes` is coming up to `at` metres on its road (or is on it). */
  function coming(list, at) {
    for (const lane of list) {
      const cars = lane.cars;
      if (!cars || !cars.length) continue;
      // Cars are in order of metres: find the first that could be in the window, then look on.
      const from = lane.dir > 0 ? at - 35 : at - 5, to = lane.dir > 0 ? at + 5 : at + 35;
      let lo = 0, hi = cars.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (cars[mid].m < from) lo = mid + 1; else hi = mid; }
      for (let k = lo; k < cars.length && cars[k].m <= to; k++) if (cars[k].v > 2 || Math.abs(cars[k].m - at) < 10) return true;
    }
    return false;
  }

  /** Whether a car on a ring is coming round to `at` metres, or is just past it. */
  function ringBusy(ring, at) {
    const L = ring.length;
    for (const lane of ring.lanes) {
      const cars = lane.cars;
      if (cars) for (let k = 0; k < cars.length; k++) {
        const before = (((at - cars[k].m) % L) + L) % L;
        if (before < 14 || before > L - 4) return true;
      }
    }
    return false;
  }

  return {
    /** Once a frame, before any car moves: the lights' clock runs on the frame's own time. */
    begin(dt, clock) {
      frame++;
      // The clock starts at Bend's time of day, so the lights are in the same phase for
      // everyone who opens the map at the same moment, then runs on with the frames (the Life
      // panel's hour slider stops the day, but not the lights).
      seconds = seconds === null ? clock.hour * 3600 : seconds + dt;
    },
    get seconds() { return seconds; },
    /** What a stop line says this frame: GO, AMBER, STOP, or OFF where it doesn't apply. */
    state(kind, ref) {
      if (kind === SIGNAL) { junction((ref / 3) | 0); return states[ref]; }
      if (kind === GIVE_WAY) {
        const g = giveWays[ref];
        if (g.stamp !== frame) { g.stamp = frame; g.state = coming(g.lanes, g.at) ? STOP : GO; }
        return g.state;
      }
      const e = entries[ref];
      if (e.stamp !== frame) { e.stamp = frame; e.state = !ringOn(e.ring) ? OFF : ringBusy(e.ring, e.m) ? STOP : GO; }
      return e.state;
    },
    /** Whether a road end on a ring hands its cars to the ring (or takes them from it) now. */
    ringOn,
    /** A car at the end of an entry lane goes onto the ring, `over` metres past the entry. */
    enter(lane, car, over) {
      const ring = lane.entry.ring;
      const ringLane = ring.lanes[Math.min(lane.l, ring.lanes.length - 1)];
      if (!ringLane?.cars) return false;
      const L = ring.length;
      car.m = (lane.entry.m + over) % L;
      car.hint = 1;
      choose(ring, car, lane.ri);
      const cars = ringLane.cars;
      let k = 0;
      while (k < cars.length && cars[k].m < car.m) k++;
      cars.splice(k, 0, car);
      return true;
    },
    /**
     * A ring car at its exit drives on down that road if it's in play: true. If that road is
     * queued back to the ring, it goes round again for another exit: null. False if the road
     * isn't in play (the car leaves).
     */
    leave(ringLane, car, over) {
      const exit = car.exit;
      const lane = exit?.lanes[Math.min(ringLane.l, exit.lanes.length - 1)];
      if (lane?.cars && !roomAtStart(lane, over)) { choose(ringLane.loop, car, -1); return null; }
      car.exit = null;
      if (!lane?.cars) return false;
      car.m = lane.dir > 0 ? over : lane.length - over;
      car.hint = 1;
      if (lane.dir > 0) lane.cars.unshift(car); else lane.cars.push(car);
      return true;
    },
    /** Sends a car already on a ring (a ring filling up as it comes into view) to an exit. */
    seed(ring, car) { choose(ring, car, -1); },
    /** How bright a ring car is: it fades out before an exit that isn't in play. */
    alpha(ringLane, car) {
      const lane = car.exit?.lanes[Math.min(ringLane.l, car.exit.lanes.length - 1)];
      return lane?.cars ? 1 : Math.max(0, Math.min(1, car.left / 10));
    },
    /** Signal heads at their stop lines, close up only. */
    drawHeads(ctx, lights, view, lightsOn) { drawHeads(ctx, lights, view, lightsOn); },
    /** ?signals=debug: every stop line in its colour, the rings, their entries and exits. */
    drawDebug(ctx, view) { if (MODE === "debug") drawDebug(ctx, view); },
    /** For the console and the tests. */
    get counts() { return { junctions: J, signals: plan.signalCount, giveWays: giveWays.length, rings: rings.length, entries: entries.length, exits: exits.length }; },
  };

  /** Whether a car put `over` metres into a lane would clear the last car queued there. */
  function roomAtStart(lane, over) {
    const cars = lane.cars;
    if (!cars.length) return true;
    const last = lane.dir > 0 ? cars[0] : cars[cars.length - 1];
    return (lane.dir > 0 ? last.m : lane.length - last.m) - over > last.len + 4;
  }

  /** Picks the road a car leaves a ring by, not the one it came on, the bigger roads more often. */
  function choose(ring, car, from) {
    let total = 0;
    for (const x of ring.exits) if (x.road !== from || ring.exits.length === 1) total += (7 - x.c) * (x.lanes[0]?.cars ? 4 : 1);
    let pick = random() * total, exit = ring.exits[0] ?? null;
    for (const x of ring.exits) {
      if (x.road === from && ring.exits.length > 1) continue;
      pick -= (7 - x.c) * (x.lanes[0]?.cars ? 4 : 1);
      if (pick <= 0) { exit = x; break; }
    }
    car.exit = exit;
    const L = ring.length;
    let left = exit ? (((exit.m - car.m) % L) + L) % L : L * 0.5;
    if (left < 6) left += L;
    car.left = left;
  }

  // --- Drawing --------------------------------------------------------------------------------

  /**
   * Each light's spot: at its stop line, just past the kerb on the right of the lanes it stops.
   * Worked out once, the first time heads are drawn (into `heads`, declared up top), in order
   * across the screen, so a frame only looks at the strip in view (from()).
   */
  function placeHeads() {
    const list = [];
    const seenLine = new Set();
    for (const lane of lanes) {
      if (lane.loop || !lane.stops || lane.l !== 0) continue;
      const { n, u, kind, ref } = lane.stops;
      const road = lane.road, count = Math.min(road.l, 3);
      for (let q = 0; q < n; q++) {
        const key = `${lane.ri}:${lane.dir}:${q}`;
        if (seenLine.has(key)) continue;
        seenLine.add(key);
        const m = lane.dir > 0 ? u[q] : lane.length - u[q];
        if (lane.h.length && lane.hidden(lane.h, m)) continue;
        const at = pointAt(lane.pts, m, 1);
        // Negative: to the right of the way the lane drives (a two-way road's lanes are on the
        // right of each direction, as traffic.js's laneSide says).
        const kerb = -(road.o ? (count - 1) / 2 + 0.9 : count + 0.4) * LANE * (road.o ? 1 : lane.dir);
        const across = road.o ? ((count - 1) / 2) * LANE : 0;
        list.push({ x: at.x + at.left[0] * kerb, y: at.y + at.left[1] * kerb, kind: kind[q], ref: ref[q], lane, m, lx: at.left[0], ly: at.left[1], across, count });
      }
    }
    return list.sort((a, b) => a.x - b.x);
  }

  /** The first head at or right of camera px x. */
  function from(x) {
    let lo = 0, hi = heads.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (heads[mid].x < x) lo = mid + 1; else hi = mid; }
    return lo;
  }

  function drawHeads(ctx, lights, view, lightsOn) {
    heads ??= placeHeads();
    const { left, top, right, bottom } = view.bounds;
    const u = view.unit("car");
    const pole = u * 3;
    // The layers drawn after the cars find both canvases' colour as the cars left it.
    const fill = ctx.fillStyle, glow = lights.fillStyle;
    for (let i = from(left); i < heads.length && heads[i].x <= right; i++) {
      const h = heads[i];
      if (h.kind !== SIGNAL || h.y < top || h.y > bottom) continue;
      const s = lightAt(h.ref);
      const sx = view.x(h.x), sy = view.y(h.y);
      ctx.fillStyle = "#1f2228";
      ctx.fillRect(sx, sy - pole, u, pole);
      ctx.fillRect(sx - (u >> 1), sy - pole - u * 2, u * 2, u * 2);
      // One lamp lit in the housing: red at the top, green at the bottom.
      ctx.fillStyle = s === GO ? "#4fe08a" : s === AMBER ? "#ffb21e" : "#ff4a3d";
      ctx.fillRect(sx, sy - pole - (s === GO ? u : u * 2), u, u);
      if (lightsOn) {
        lights.fillStyle = s === GO ? "rgba(90, 240, 150, 0.35)" : s === AMBER ? "rgba(255, 190, 60, 0.35)" : "rgba(255, 80, 60, 0.35)";
        lights.fillRect(sx - u, sy - pole - u * 2, u * 3, u * 3);
      }
    }
    ctx.fillStyle = fill;
    lights.fillStyle = glow;
  }
  function lightAt(ref) { junction((ref / 3) | 0); return states[ref]; }

  function drawDebug(ctx, view) {
    heads ??= placeHeads();
    const { left, top, right, bottom } = view.bounds;
    const w = Math.max(2, Math.round(view.z * 1.5));
    ctx.save(); // Test-only, so a save and restore a frame is fine here.
    ctx.font = `${Math.max(10, Math.round(9 * view.dpr))}px monospace`;
    for (let i = from(left - 40); i < heads.length && heads[i].x <= right + 40; i++) {
      const h = heads[i];
      if (h.y < top - 40 || h.y > bottom + 40) continue;
      const s = h.kind === SIGNAL ? lightAt(h.ref) : h.kind === GIVE_WAY ? giveWays[h.ref].state : entries[h.ref].state;
      // A bar across the lanes the line stops, from the kerb to the middle of the road.
      const kerbX = h.x, kerbY = h.y;
      const reach = -(h.lane.road.o ? h.count + 1.2 : h.count + 0.4) * LANE * (h.lane.road.o ? 1 : h.lane.dir);
      const fx = kerbX - h.lx * reach, fy = kerbY - h.ly * reach;
      ctx.strokeStyle = h.kind === ENTRY ? (s === GO ? "#2ee6ff" : "#ff3dd5") : h.kind === GIVE_WAY ? (s === GO ? "#ffffff" : "#9a9a9a") : s === GO ? "#21d05e" : s === AMBER ? "#ffb000" : "#ff2a1a";
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(view.x(kerbX), view.y(kerbY));
      ctx.lineTo(view.x(fx), view.y(fy));
      ctx.stroke();
      if (h.kind === SIGNAL) {
        const j = (h.ref / 3) | 0, g = h.ref % 3;
        const into = ((((seconds ?? 0) + offset[j] - start[j * 3 + g]) % cycle[j]) + cycle[j]) % cycle[j];
        ctx.fillStyle = "#000";
        ctx.fillText(`j${j}.${g} ${Math.floor(into)}/${cycle[j]}`, view.x(kerbX) + 3, view.y(kerbY) - 3);
        ctx.fillStyle = "#fff";
        ctx.fillText(`j${j}.${g} ${Math.floor(into)}/${cycle[j]}`, view.x(kerbX) + 2, view.y(kerbY) - 4);
      }
    }
    for (const ring of rings) {
      const [x0, y0, x1, y1] = ring.box;
      if (x1 < left || x0 > right || y1 < top || y0 > bottom) continue;
      ctx.strokeStyle = ringOn(ring) ? "#2ee6ff" : "#5a7f88";
      ctx.lineWidth = Math.max(1, w >> 1);
      ctx.beginPath();
      for (let i = 0; i < ring.pts.length; i += 3) (i ? ctx.lineTo : ctx.moveTo).call(ctx, view.x(ring.pts[i]), view.y(ring.pts[i + 1]));
      ctx.stroke();
      for (const x of ring.exits) {
        const at = pointAt(ring.pts, x.m, 1);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(view.x(at.x) - w, view.y(at.y) - w, w * 2, w * 2);
      }
    }
    ctx.restore();
  }
}
