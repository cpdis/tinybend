// Cars on Bend's roads, and the street lamps along them, from roads.json (life/bake-roads.js).
// Ported from Tiny Perth's site/life/traffic.js (2026-12-03), without its traffic lights,
// roundabouts, Ride along and depth tiles, and driving on the right.
//
// Each road chain is a lane or two each way. Cars come in at a chain's start, drive at the
// road's speed, keep a safe gap to the car in front, and fade out at its end, as if they had
// turned off. Only chains near the screen are simulated: one that comes into view starts with
// cars already spread along it, at the density the hour calls for. Arterials run at about half a
// real rush hour, and residential streets have a car now and then.
//
// Both seasons drive. On a winter map (the switch, or Live with snow on the ground) cars go a
// quarter slower, fewer are out while it snows, and now and then an orange plough works an
// arterial. At night, in Live, cars show headlights and tail lights and the lamps come on.
import { solidSprite, artUnit, groundStep, drawCentred } from "./sprites.js";
import { CARS, TRUCK, PLOUGH } from "./vehicles.js";

// By class: motorway, trunk, primary, secondary, tertiary, link, street.
export const SPEED = [29, 25, 18, 16, 13, 12, 11]; // Metres a second: the parkway's 55 mph down to 25 on a street.
const DENSITY = [18, 14, 12, 9, 6, 5, 1.2]; // Cars per km per lane in the busy part of the day: about half of a real arterial at rush hour.
const LANE = 3.3; // Metres: a little under a real US lane, so outer lanes stay off the verge.
const FADE = 30; // Metres over which a car fades in and out at a chain's ends.
// Chains shorter than this carry lamps but no cars. With a 30 m fade at each end, a car on a
// short chain is never wholly there: it blinks in and out. Tiny Perth's bake dropped stubs under
// 150 m for the same reason; 939 of Bend's 2,664 chains are shorter.
export const SHORT = 150;

/** Traffic through the day: share of the busy-hour density. */
export function busy(hour, weekend) {
  const curve = weekend
    ? [0.12, 0.08, 0.06, 0.05, 0.05, 0.08, 0.15, 0.3, 0.5, 0.7, 0.8, 0.85, 0.85, 0.8, 0.8, 0.8, 0.75, 0.7, 0.6, 0.45, 0.35, 0.3, 0.25, 0.18]
    : [0.1, 0.06, 0.05, 0.05, 0.08, 0.2, 0.55, 1, 1, 0.75, 0.65, 0.65, 0.7, 0.7, 0.75, 0.9, 1, 1, 0.75, 0.5, 0.38, 0.3, 0.22, 0.15];
  const h = Math.floor(hour) % 24, t = hour % 1;
  return curve[h] + (curve[(h + 1) % 24] - curve[h]) * t;
}

/** A road's delta-coded [x, y, metres] back to values. */
export function unpack(flat) {
  const n = flat.length / 3, out = new Float32Array(flat.length);
  let x = 0, y = 0, m = 0;
  for (let i = 0; i < n; i++) {
    x += flat[i * 3]; y += flat[i * 3 + 1]; m += flat[i * 3 + 2];
    out[i * 3] = x; out[i * 3 + 1] = y; out[i * 3 + 2] = m;
  }
  return out;
}

/**
 * The point some metres along a line, written into `out` (x, y, lx, ly, i): lx, ly is one metre
 * to the left of the way the line runs, in camera px. The camera squeezes the ground's up-screen
 * direction by the tilt (0.707), so that is undone, turned left, and squeezed again. `hint` is
 * the segment last found, so a car walks its line instead of searching it.
 */
export function locate(pts, metres, hint, out) {
  const n = pts.length / 3;
  let i = Math.max(1, Math.min(hint, n - 1));
  while (i > 1 && pts[(i - 1) * 3 + 2] > metres) i--;
  while (i < n - 1 && pts[i * 3 + 2] < metres) i++;
  const x0 = pts[(i - 1) * 3], y0 = pts[(i - 1) * 3 + 1], m0 = pts[(i - 1) * 3 + 2];
  const x1 = pts[i * 3], y1 = pts[i * 3 + 1], m1 = pts[i * 3 + 2];
  const t = m1 > m0 ? Math.min(1, Math.max(0, (metres - m0) / (m1 - m0))) : 0;
  const dx = x1 - x0, dy = y1 - y0;
  const gx = dx, gy = dy / Math.SQRT1_2, g = Math.hypot(gx, gy) || 1;
  out.x = x0 + dx * t; out.y = y0 + dy * t;
  out.lx = (gy / g) / 0.293; out.ly = (-gx / g) * Math.SQRT1_2 / 0.293;
  out.i = i;
  return out;
}
const AT = { x: 0, y: 0, lx: 0, ly: 0, i: 1 }, BACK = { ...AT }, AHEAD = { ...AT }, SPOT = { ...AT };

/**
 * Where a lane's cars drive, in metres to the left of the chain's line (negative is right). A
 * one-way chain is a carriageway, its lanes either side of its line. On a two-way road America
 * drives on the right, so each direction's lanes are on the right of the way it goes.
 */
export function laneSide(oneWay, lanes, l) {
  return oneWay ? (l - (lanes - 1) / 2) * LANE : -(l + 0.5) * LANE;
}

/**
 * Snaps a point to the nearest road in roads.json, for the live buses: a GPS fix is good to a
 * few metres, which at this scale puts a bus on the centre line or the verge. Tiny Perth's
 * lesson (2026-11-23, buses) was to keep a bus just outside the cars' outer lane, 0.8 m, so it
 * drives at the kerb and rarely sits on a car. Returns snap(x, y, hx, hy): camera px, and the
 * way the bus faces in camera px; the answer is { x, y, fx, fy } on the right-hand kerb lane of
 * the nearest road within `reach` metres that it may drive that way on, or null.
 */
export function roadSnapper(data, reach = 12) {
  const CELL = 256, grid = new Map(), roads = [];
  for (const road of data.roads) {
    const pts = unpack(road.p), r = { road, pts };
    roads.push(r);
    // Each segment goes in every cell its box touches, so a search of the 3 by 3 cells round a
    // point finds every segment within a cell's width of it, however long.
    for (let i = 1; i < pts.length / 3; i++) {
      const xa = pts[(i - 1) * 3], ya = pts[(i - 1) * 3 + 1], xb = pts[i * 3], yb = pts[i * 3 + 1];
      for (let cx = Math.floor(Math.min(xa, xb) / CELL); cx <= Math.floor(Math.max(xa, xb) / CELL); cx++) {
        for (let cy = Math.floor(Math.min(ya, yb) / CELL); cy <= Math.floor(Math.max(ya, yb) / CELL); cy++) {
          const k = `${cx},${cy}`;
          (grid.get(k) ?? grid.set(k, []).get(k)).push(r, i);
        }
      }
    }
  }
  // Ground metres from camera px: x is 0.293 m a px, y is squeezed by the 45° tilt.
  const gx = (dx) => dx * 0.293, gy = (dy) => (dy * 0.293) / Math.SQRT1_2;
  return function snap(x, y, hx, hy) {
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    let best = null, bestD = reach;
    for (let i = cx - 1; i <= cx + 1; i++) for (let j = cy - 1; j <= cy + 1; j++) {
      const list = grid.get(`${i},${j}`);
      if (!list) continue;
      for (let k = 0; k < list.length; k += 2) {
        const r = list[k], s = list[k + 1], p = r.pts;
        const x0 = p[(s - 1) * 3], y0 = p[(s - 1) * 3 + 1], x1 = p[s * 3], y1 = p[s * 3 + 1];
        const ex = gx(x1 - x0), ey = gy(y1 - y0), len2 = ex * ex + ey * ey;
        if (!len2) continue;
        const sign = ex * gx(hx) + ey * gy(hy) >= 0 ? 1 : -1;
        if (r.road.o && sign < 0) continue; // Not the wrong way up a one-way street.
        const t = Math.max(0, Math.min(1, (gx(x - x0) * ex + gy(y - y0) * ey) / len2));
        const d = Math.hypot(gx(x - x0) - ex * t, gy(y - y0) - ey * t);
        if (d < bestD) { bestD = d; best = { r, s, t, sign }; }
      }
    }
    if (!best) return null;
    const { r, s, t, sign } = best, p = r.pts, road = r.road;
    const m = p[(s - 1) * 3 + 2] + (p[s * 3 + 2] - p[(s - 1) * 3 + 2]) * t;
    const at = locate(p, m, s, SNAP), n = Math.min(road.l, 3);
    // The right-hand kerb lane of the way it drives, and 0.8 m beyond its middle.
    const right = (road.o ? laneSide(true, n, 0) : laneSide(false, n, n - 1)) - 0.8;
    const off = right * (road.o ? 1 : sign);
    return { x: at.x + at.lx * off, y: at.y + at.ly * off, fx: (p[s * 3] - p[(s - 1) * 3]) * sign, fy: (p[s * 3 + 1] - p[(s - 1) * 3 + 1]) * sign };
  };
}
const SNAP = { x: 0, y: 0, lx: 0, ly: 0, i: 1 };

/** How dark it is for lamps, 0 to 1: off with the sun 2° up, fully on once it is 8° down. */
export function darkness(elevation) {
  if (!Number.isFinite(elevation)) return 0;
  return Math.min(1, Math.max(0, (2 - elevation) / 10));
}

/** A lamp's pool of light on the road: a soft ellipse, made once per size. */
const glows = new Map();
function lampGlow(r) {
  if (glows.has(r)) return glows.get(r);
  const c = document.createElement("canvas");
  c.width = r * 2; c.height = Math.round(r * 1.4);
  const g = c.getContext("2d");
  g.scale(1, 0.7);
  const fill = g.createRadialGradient(r, r, 0, r, r, r);
  fill.addColorStop(0, "rgba(255, 196, 110, 0.34)");
  fill.addColorStop(1, "rgba(255, 196, 110, 0)");
  g.fillStyle = fill;
  g.fillRect(0, 0, r * 2, r * 2);
  glows.set(r, c);
  return c;
}

/**
 * The traffic. data: roads.json. random: a seeded generator. seasonAt(x): "summer" or "winter"
 * for a camera x (the boxes can differ in Live).
 */
export function makeTraffic(data, random, seasonAt = () => "summer") {
  const lanes = [];
  for (const road of data.roads) {
    const pts = unpack(road.p);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < pts.length; i += 3) { minX = Math.min(minX, pts[i]); maxX = Math.max(maxX, pts[i]); minY = Math.min(minY, pts[i + 1]); maxY = Math.max(maxY, pts[i + 1]); }
    const length = pts[pts.length - 1];
    const n = Math.min(road.l, 3);
    for (const dir of road.o ? [1] : [1, -1]) for (let l = 0; l < n; l++) {
      lanes.push({ road, pts, length, dir, l, side: laneSide(road.o, n, l), box: [minX, minY, maxX, maxY], cars: null, timer: 0, lamps: null, short: length < SHORT });
    }
  }
  const osmLamps = Float64Array.from(data.lamps ?? []);
  let active = 0;

  /** Where a lane's street lamps stand (camera px, x then y), one every `spacing` metres, on its kerb. */
  function lampSpots(lane, spacing) {
    lane.lamps ??= {};
    let spots = lane.lamps[spacing];
    if (spots) return spots;
    const list = [];
    let hint = 1;
    for (let m = 20; m < lane.length - 10; m += spacing) {
      const at = locate(lane.pts, m, hint, SPOT);
      hint = at.i;
      // The right-hand kerb of the lane's direction (a one-way chain: its right side).
      const off = lane.road.o ? -(LANE * lane.road.l * 0.5 + 1.5) : -(LANE * Math.min(lane.road.l, 3) + 1.5) * lane.dir;
      list.push(at.x + at.lx * off, at.y + at.ly * off);
    }
    return (lane.lamps[spacing] = Float64Array.from(list));
  }

  function seed(lane, density, winter) {
    lane.cars = [];
    const speed = SPEED[lane.road.c] * (winter ? 0.75 : 1);
    for (let m = random() * 80; m < lane.length; m += (1000 / Math.max(0.05, density)) * (0.4 + random() * 1.2)) lane.cars.push(newCar(lane, m, speed, winter));
  }
  function newCar(lane, m, speed, winter) {
    const c = lane.road.c;
    const plough = winter && c >= 1 && c <= 3 && lane.l === 0 && random() < 0.05;
    const truck = !plough && c <= 2 && random() < 0.07;
    const sprite = plough ? PLOUGH : truck ? TRUCK : CARS[Math.floor(random() * CARS.length)];
    const len = plough ? 8.2 : truck ? 11.7 : 4.6;
    const want = (plough ? Math.min(speed, 11) : speed) * (0.88 + random() * 0.22);
    return { m, v: want, sprite, len, want, hint: 1, step: undefined, plough };
  }

  return {
    get lanes() { return lanes.length; },
    get active() { return active; },
    get all() { return lanes; },
    /**
     * One frame: move the cars near the screen and draw them on ctx, their lamps on `lights`
     * when dark (0 to 1) is past dusk. clock: Bend's ({ hour, day }). snowing: fewer out.
     */
    draw(ctx, lights, view, clock, dt, { dark = 0, snowing = false } = {}) {
      const zoomedIn = view.z >= 0.22; // Further out, cars would be bigger than the roads.
      const { left, top, right, bottom } = view.bounds;
      const margin = 600;
      const share = busy(clock.hour, clock.day === 0 || clock.day === 6) * (snowing ? 0.7 : 1);
      const unit = view.unit("car"), art = artUnit(view, unit);
      const lightsOn = dark > 0.35;
      active = 0;
      for (const lane of lanes) {
        const box = lane.box;
        const near = zoomedIn && box[2] > left - margin && box[0] < right + margin && box[3] > top - margin && box[1] < bottom + margin;
        if (!near || lane.short) { lane.cars = null; continue; }
        const c = lane.road.c;
        // Big roads from a little way out; the tertiaries closer; residential streets only close up.
        if ((c >= 3 && c < 6 && view.z < 0.4) || (c === 6 && view.z < 0.7)) { lane.cars = null; continue; }
        active++;
        const winter = seasonAt((box[0] + box[2]) / 2) === "winter";
        const density = DENSITY[c] * share;
        if (!lane.cars) seed(lane, density, winter);
        const speed = SPEED[c] * (winter ? 0.75 : 1);
        lane.timer -= dt;
        if (lane.timer <= 0) {
          const first = lane.cars[lane.dir > 0 ? 0 : lane.cars.length - 1];
          const from = lane.dir > 0 ? 0 : lane.length;
          if (!first || Math.abs(first.m - from) > 14) {
            const car = newCar(lane, from, speed, winter);
            if (lane.dir > 0) lane.cars.unshift(car); else lane.cars.push(car);
          }
          lane.timer = (-Math.log(1 - random()) * 1000) / Math.max(0.02, density * speed);
        }
        // Move: cars are sorted by metres; the one ahead is the next in the direction of travel.
        const cars = lane.cars;
        const order = lane.dir > 0 ? cars.length - 1 : 0, step = lane.dir > 0 ? -1 : 1;
        let gone = false;
        for (let k = order; k >= 0 && k < cars.length; k += step) {
          const car = cars[k], ahead = cars[k - step];
          let target = Math.min(car.want, speed * 1.1);
          if (ahead) {
            const gap = Math.abs(ahead.m - car.m) - ahead.len - 2;
            target = Math.min(target, Math.max(0, (gap - 4) / 1.3));
          }
          car.v += Math.max(-6 * dt, Math.min(2.5 * dt, target - car.v));
          car.m += car.v * dt * lane.dir;
          if (!(car.m >= 0 && car.m <= lane.length)) gone = true;
        }
        if (gone) lane.cars = cars.filter((car) => car.m >= 0 && car.m <= lane.length);

        // Draw.
        const side = lane.side * (lane.road.o ? 1 : lane.dir), L = lane.length;
        for (const car of lane.cars) {
          const at = locate(lane.pts, car.m, car.hint, AT);
          car.hint = at.i;
          const x = at.x + at.lx * side, y = at.y + at.ly * side;
          if (x < left - 20 || x > right + 20 || y < top - 20 || y > bottom + 20) continue;
          // The heading over 16 m of road, and it only turns to the next of the 64 sprite
          // headings once past the halfway mark, so a car on a wobbly line doesn't flicker.
          const back = locate(lane.pts, car.m - 8, at.i, BACK), ahead = locate(lane.pts, car.m + 8, at.i, AHEAD);
          const f = groundStep((ahead.x - back.x) * lane.dir, (ahead.y - back.y) * lane.dir);
          if (car.step === undefined || Math.abs(((f - car.step + 96) % 64) - 32) > 0.65) car.step = Math.round(f) % 64;
          ctx.globalAlpha = Math.min(1, Math.min(car.m, L - car.m) / FADE);
          drawCentred(ctx, solidSprite(car.sprite, car.step, 64, unit, art), view.x(x), view.y(y));
          ctx.globalAlpha = 1;
          if (lightsOn || car.plough) {
            const ga = (car.step / 64) * 2 * Math.PI, fx = Math.cos(ga), fy = Math.sin(ga) * Math.SQRT1_2, half = (car.len / 2) / 0.293;
            if (lightsOn) {
              const hx = view.x(x + fx * half), hy = view.y(y + fy * half), tx = view.x(x - fx * half), ty = view.y(y - fy * half);
              lights.fillStyle = "rgba(255, 244, 200, 0.9)";
              lights.fillRect(hx - unit, hy - unit, unit * 2, unit * 2);
              lights.fillStyle = "rgba(255, 244, 200, 0.18)";
              lights.fillRect(hx + Math.round(fx * unit * 3) - unit * 2, hy + Math.round(fy * unit * 3) - unit * 2, unit * 4, unit * 4);
              lights.fillStyle = "rgba(255, 50, 40, 0.8)";
              lights.fillRect(tx - unit, ty, unit * 2, unit);
            }
            // A plough's amber beacon turns, day and night.
            // (On the cars' own canvas by day: the lights' canvas is hidden then.)
            if (car.plough && Math.floor(performance.now() / 350) % 2 === 0) {
              const on = lightsOn ? lights : ctx;
              on.fillStyle = "rgba(255, 176, 40, 0.95)";
              on.fillRect(view.x(x + fx * half * 0.4) - unit, view.y(y + fy * half * 0.4) - unit * 3, unit * 2, unit * 2);
            }
          }
        }
      }
    },
    /**
     * Street lamps near the screen: along every road every 45 m on its kerbs (streets every
     * 110 m, close up only), and OSM's own lamps. `dark` from 0 (day) to 1 (night).
     */
    drawLamps(lights, view, dark) {
      if (dark < 0.3 || view.z < 0.025) return;
      const { left, top, right, bottom } = view.bounds;
      const u = Math.max(1, Math.round(view.z * 2.5));
      const glow = lampGlow(Math.max(4, Math.round(view.z * 16)));
      const far = view.z < 0.12;
      const spacing = far ? 160 : view.z < 0.25 ? 90 : 45;
      const put = (x, y) => {
        const sx = view.x(x), sy = view.y(y);
        lights.drawImage(glow, sx - (glow.width >> 1), sy - (glow.height >> 1));
        lights.fillStyle = "rgba(255, 214, 150, 0.95)";
        lights.fillRect(sx - (u >> 1), sy - (u >> 1), u, u);
      };
      for (const lane of lanes) {
        const c = lane.road.c;
        // One row of lamps per kerb: the lane nearest each kerb carries them.
        if (lane.l !== 0) continue;
        // Zoomed out, only the big roads, so the town glows without tens of thousands of lamps.
        if ((far && c >= 3) || (view.z < 0.25 && c >= 4) || (c === 6 && view.z < 0.5)) continue;
        const [x0, y0, x1, y1] = lane.box;
        if (x1 < left || x0 > right || y1 < top || y0 > bottom) continue;
        const spots = lampSpots(lane, c === 6 ? Math.max(110, spacing) : spacing);
        for (let k = 0; k < spots.length; k += 2) {
          const x = spots[k], y = spots[k + 1];
          if (x >= left && x <= right && y >= top && y <= bottom) put(x, y);
        }
      }
      for (let k = 0; k < osmLamps.length; k += 2) {
        const x = osmLamps[k], y = osmLamps[k + 1];
        if (x >= left && x <= right && y >= top && y <= bottom) put(x, y);
      }
    },
  };
}
