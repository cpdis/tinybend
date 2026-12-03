// The vehicles on Tiny Bend's roads and in its sky: cars, trucks, snowploughs, CET's buses and
// planes, as solid sprites (sprites.js). Ported from Tiny Perth (cpdis/tinyperth
// site/life/vehicles.js and buses.js, 2026-12-03); Perth's trains, ferries and yachts are left
// out, its ute is Bend's pickup, and the plough and the bus are Bend's.
//
// Each one is drawn pointing right (+x) in sprite pixels, at its layer's grain (streets.js
// GRAIN): a car is 8 x 4 sprite pixels of 0.59 m, a bus 12.5 x 2.5 of 1 m, a plane at life size.
// Colours are flat and close to the map's own: warm whites, blue-grey glass, near-black tyres.
import { solid, shade } from "./sprites.js";

export const GLASS = "#34424e";
const GLASS_TOP = "#4d6070"; // Glass seen from above catches the sky.
const TYRE = "#1d1f23";
const HEAD = "#f6edc8", TAIL = "#c8322b";

/** A rectangle with its corners cut by `c`. */
export const box = (x0, y0, x1, y1, c = 0) => c ? [[x0 + c, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c], [x0, y0 + c]] : [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

// ---------------------------------------------------------------------------------------------
// Cars: 8 x 4 sprite pixels (4.6 x 1.9 m). The body is the colour; the glasshouse sits on it,
// and the roof on that, so from above a car shows its bonnet, windscreen, roof and rear window,
// and its near side shows the windows down it.

/** Lamps on the car's nose and tail walls, and the darker sill along its sides. */
const carWalls = (body, length, sill) => (u, v, z, nx) => {
  if (nx > 0.7 && z > sill + 0.25 && z < sill + 0.75 && (v < 1.15 || v > 2.85)) return "=" + HEAD;
  if (nx < -0.7 && z > sill + 0.3 && z < sill + 0.8 && (v < 1.2 || v > 2.8)) return "=" + TAIL;
  if (z < sill + 0.18) return shade(body, 0.7);
  return null;
};

const wheels = (x0, x1, length) => [
  { at: box(x0, 0.35, x0 + 1.5, 3.65), z: [0, 0.9], top: TYRE, side: TYRE, min: 2 },
  { at: box(x1, 0.35, x1 + 1.5, 3.65), z: [0, 0.9], top: TYRE, side: TYRE, min: 2 },
];

function sedan(body) {
  return solid(8, 4, [
    ...wheels(1.1, 5.4),
    { at: box(0, 0.45, 7.9, 3.55, 0.55), z: [0.35, 1.5], top: body, side: carWalls(body, 7.9, 0.35) },
    { at: box(1.7, 0.75, 5.7, 3.25, 0.3), z: [1.5, 2.1], top: GLASS_TOP, side: GLASS },
    { at: box(2.3, 0.85, 4.8, 3.15, 0.2), z: [2.1, 2.45], top: shade(body, 1.08), side: GLASS },
  ], { shadow: 1.2 });
}

function hatch(body) {
  return solid(8, 4, [
    ...wheels(0.9, 5.3),
    { at: box(0.1, 0.5, 7.6, 3.5, 0.6), z: [0.35, 1.5], top: body, side: carWalls(body, 7.6, 0.35) },
    { at: box(0.45, 0.75, 5.5, 3.25, 0.3), z: [1.5, 2.15], top: GLASS_TOP, side: GLASS },
    { at: box(0.9, 0.85, 4.7, 3.15, 0.2), z: [2.15, 2.55], top: shade(body, 1.08), side: GLASS },
  ], { shadow: 1.2 });
}

function suv(body) {
  return solid(8, 4, [
    ...wheels(1.0, 5.5),
    { at: box(0, 0.35, 7.9, 3.65, 0.45), z: [0.45, 1.8], top: body, side: carWalls(body, 7.9, 0.45) },
    { at: box(0.3, 0.6, 6.0, 3.4, 0.25), z: [1.8, 2.45], top: GLASS_TOP, side: GLASS },
    { at: box(0.5, 0.7, 5.2, 3.3, 0.15), z: [2.45, 2.95], top: shade(body, 1.08), side: GLASS },
    // Roof rails.
    { at: box(0.8, 0.85, 4.9, 1.1), z: [2.95, 3.1], top: "#3a3f45", side: "#3a3f45", min: 3 },
    { at: box(0.8, 2.9, 4.9, 3.15), z: [2.95, 3.1], top: "#3a3f45", side: "#3a3f45", min: 3 },
  ], { shadow: 1.4 });
}

/** A pickup: a cab up front and an open bed behind. */
function pickup(body) {
  const tray = "#3e4247";
  return solid(8, 4, [
    ...wheels(0.9, 5.6),
    { at: box(0, 0.35, 7.9, 3.65, 0.4), z: [0.45, 1.65], top: body, side: carWalls(body, 7.9, 0.45) },
    { at: box(0.25, 0.6, 3.7, 3.4), z: [1.65, 1.65], top: tray, min: 2 }, // The tray's floor.
    { at: box(3.9, 0.6, 6.1, 3.4, 0.2), z: [1.65, 2.3], top: GLASS_TOP, side: GLASS },
    { at: box(4.1, 0.7, 5.6, 3.3, 0.15), z: [2.3, 2.8], top: shade(body, 1.08), side: GLASS },
  ], { shadow: 1.3 });
}

/** A delivery van: a tall box with only a windscreen. */
function van(body) {
  return solid(8, 4, [
    ...wheels(1.0, 5.6),
    { at: box(0, 0.35, 7.9, 3.65, 0.35), z: [0.4, 1.6], top: body, side: carWalls(body, 7.9, 0.4) },
    { at: box(0, 0.4, 6.6, 3.6, 0.25), z: [1.6, 2.4], top: body, side: (u, v, z, nx) => (u > 5.6 || nx > 0.7 ? GLASS : null) },
    { at: box(0, 0.45, 5.8, 3.55, 0.2), z: [2.4, 3.3], top: shade(body, 1.06), side: body },
  ], { shadow: 1.5 });
}

// The cars' colours: mostly white and silver, some dark, a few bright.
const BODIES = ["#f2f2ee", "#f2f2ee", "#c7cbd0", "#c7cbd0", "#2b2d31", "#1f3f7a", "#a3262a", "#5f6b73", "#e8e1cf", "#3f5f45", "#d9a32a"];
// Bend drives more SUVs and pickups than sedans.
const KINDS = [sedan, hatch, suv, suv, suv, pickup, pickup];
export const CARS = [];
// Both lists repeat themselves to make the common cars common, so the same car in the same
// colour comes up more than once. It is built once and shared: each model draws and keeps its
// own sprites for every heading and size, and a twin would draw them all again.
const built = new Map();
const car = (kind, body) => built.get(`${kind.name} ${body}`) ?? built.set(`${kind.name} ${body}`, kind(body)).get(`${kind.name} ${body}`);
BODIES.forEach((body, i) => KINDS.forEach((kind, k) => { if ((i + k) % 2 === 0 || kind === sedan) CARS.push(car(kind, body)); }));
CARS.push(car(van, "#f2f2ee"), car(van, "#f2f2ee"), car(van, "#c7cbd0"));

/** A rigid truck, 20 x 4 sprite pixels (11.7 m): a cab and a tall white box. */
export const TRUCK = solid(20, 4, [
  { at: box(1.5, 0.3, 3.5, 3.7), z: [0, 1.0], top: TYRE, side: TYRE, min: 2 },
  { at: box(15.5, 0.3, 17.3, 3.7), z: [0, 1.0], top: TYRE, side: TYRE, min: 2 },
  { at: box(0, 0.25, 15.6, 3.75), z: [0.9, 1.3], top: "#4b5056", side: "#4b5056" }, // Chassis.
  { at: box(0, 0.2, 15.4, 3.8), z: [1.3, 5.6], top: "#ecebe6", side: (u, v, z, nx) => (nx < -0.7 && z < 1.9 && (v < 1 || v > 3) ? "=" + TAIL : z < 1.65 ? "#9a9d9f" : null) },
  { at: box(15.8, 0.3, 19.9, 3.7, 0.4), z: [0.9, 4.2], top: "#b8452f", side: (u, v, z, nx) => {
    if (nx > 0.7 && z > 2.6 && z < 3.9) return GLASS;
    if (nx > 0.7 && z > 1.3 && z < 1.8 && (v < 1.1 || v > 2.9)) return "=" + HEAD;
    if (Math.abs(nx) < 0.7 && u > 18.3 && z > 2.6 && z < 3.9) return GLASS;
    return null;
  } },
], { shadow: 2.2 });

/** A snowplough: a county orange truck with its blade angled out front. Winter only (traffic.js). */
export const PLOUGH = solid(14, 4.4, [
  { at: box(1.5, 0.5, 3.3, 3.9), z: [0, 1.0], top: TYRE, side: TYRE, min: 2 },
  { at: box(8.6, 0.5, 10.4, 3.9), z: [0, 1.0], top: TYRE, side: TYRE, min: 2 },
  { at: box(0, 0.5, 9.0, 3.9), z: [1.0, 3.8], top: "#d06a1e", side: (u, v, z, nx) => (nx < -0.7 && z < 1.6 && (v < 1.2 || v > 3.2) ? "=" + TAIL : z < 1.4 ? "#5b4a3a" : null) },
  { at: box(9.2, 0.6, 12.0, 3.8, 0.3), z: [1.0, 3.6], top: "#e07a26", side: (u, v, z, nx) => (nx > 0.7 && z > 2.3 && z < 3.3 ? GLASS : Math.abs(nx) < 0.7 && u > 10.6 && z > 2.3 && z < 3.3 ? GLASS : null) },
  { at: box(10.0, 1.2, 11.2, 3.2), z: [3.6, 3.9], top: "#f2b233", side: "#f2b233", min: 2 }, // The amber light bar.
  { at: [[12.2, -0.2], [13.0, -0.2], [14.0, 4.6], [13.2, 4.6]], z: [0.2, 1.6], top: "#3b4046", side: "#f2b233" }, // The blade.
], { shadow: 2 });

// ---------------------------------------------------------------------------------------------
// The bus: 12.5 x 2.5 sprite pixels of 1 m, 3.25 high (Perth's, with the doors moved to the
// right, the kerb side in America). Cascades East Transit's own buses are white with blue; this
// is a plain white body with a blue band and no operator's livery.

const BUS_LENGTH = 12.5;
const SKIRT = "#3b4046";
export function busModel(body, band, roof) {
  const walls = (u, v, z, nx, ny) => {
    if (nx > 0.7) { // The front.
      if (z > 1.05 && z < 2.7) return "=" + GLASS;
      if (z > 0.5 && z < 0.8 && (v < 0.55 || v > 1.95)) return "=" + HEAD;
      if (z > 2.75) return "=#2a2d31"; // The destination sign.
      return z < 0.45 ? SKIRT : null;
    }
    if (nx < -0.7) { // The back.
      if (z > 0.55 && z < 1.0 && (v < 0.5 || v > 2.0)) return "=" + TAIL;
      if (z > 1.75 && z < 2.6) return GLASS;
      return z < 0.45 ? SKIRT : null;
    }
    if (z < 0.6) return SKIRT;
    // The doors, front and middle, on the right (+y, the kerb side, as America drives on the right).
    if (ny > 0.7 && z < 2.65 && ((u > 10.4 && u < 11.6) || (u > 5.4 && u < 6.6))) return GLASS;
    if (z > 1.3 && z < 2.6) return u < 11.6 && Math.floor(u * 0.8) % 3 === 0 ? null : GLASS; // Windows, with pillars between.
    if (z > 0.85 && z < 1.05) return band;
    return null;
  };
  return solid(BUS_LENGTH, 2.5, [
    { at: box(1.6, 0.1, 2.8, 2.4), z: [0, 0.9], top: TYRE, side: TYRE, min: 2 },
    { at: box(8.6, 0.1, 9.8, 2.4), z: [0, 0.9], top: TYRE, side: TYRE, min: 2 },
    { at: box(0, 0, BUS_LENGTH, 2.5, 0.25), z: [0.3, 2.95], top: roof, side: walls },
    { at: box(3.4, 0.55, 7.9, 1.95, 0.2), z: [2.95, 3.25], top: "#cdd1d2", side: "#9ea4a8", min: 1.5 },
  ], { shadow: 1.6 });
}
export const BUS = busModel("#f0f0eb", "#1f5aa6", "#e3e5e2");

// ---------------------------------------------------------------------------------------------
// Planes: 17 x 17 sprite pixels of 2.3 m, an airliner of about 39 m. A round white fuselage
// (three stacked parts, so its side shades like a tube), swept grey wings with an engine under
// each, a tailplane, and a fin standing up in the airline's colour.

/** Parts drawn at `k` times their size, walls' patterns and all. */
const grow = (k, parts) => parts.map((p) => ({
  ...p,
  at: p.at.map(([x, y]) => [x * k, y * k]),
  z: p.z.map((z) => z * k),
  side: typeof p.side === "function" ? (u, v, z, nx, ny) => p.side(u / k, v / k, z / k, nx, ny) : p.side,
}));

// The plane is drawn 1.3 times its old 13 sprite pixels, about 39 m from nose to tail, the size
// of the 737s and A320s that fly most airline routes; the flat cross before it was smaller
// than life once seen at the map's slant.
const PLANE_SCALE = 1.3;

/** The airliner's parts, in its own 13-pixel frame before PLANE_SCALE: aircraft.js stretches
 * the same parts to each single-aisle type's length and span. */
export function airlinerParts(tail) {
  const wing = "#c9ccd2", belly = "#dfe1e4";
  const cabin = (u, v, z, nx) => {
    if (nx > 0.6 && z > 0.95 && z < 1.3) return "=" + GLASS; // The cockpit windows.
    if (Math.abs(nx) < 0.6 && z > 0.95 && z < 1.15 && u > 2.5 && u < 10.5 && Math.floor(u * 2.2) % 2 === 0) return "=#5a6874";
    return null;
  };
  return [
    // The engines hang under and ahead of the wings.
    { at: box(6.6, 3.7, 8.9, 4.6, 0.2), z: [0.0, 0.75], top: "#9ea4ab", side: "#8b9198" },
    { at: box(6.6, 8.4, 8.9, 9.3, 0.2), z: [0.0, 0.75], top: "#9ea4ab", side: "#8b9198" },
    { at: [[0.3, 6.1], [10.6, 5.95], [12.3, 6.25], [13, 6.5], [12.3, 6.75], [10.6, 7.05], [0.3, 6.9]], z: [0.05, 0.4], top: belly, side: belly },
    { at: [[0.2, 5.75], [10.6, 5.7], [12.4, 6.0], [13, 6.5], [12.4, 7.0], [10.6, 7.3], [0.2, 7.25]], z: [0.4, 1.25], top: "#f4f4f0", side: cabin },
    // The wings: swept back, from the root to the tips.
    { at: [[5.0, 6.5], [8.6, 6.0], [5.2, 0.4], [4.2, 0.4]], z: [0.55, 0.75], top: wing, side: wing },
    { at: [[5.0, 6.5], [8.6, 7.0], [5.2, 12.6], [4.2, 12.6]], z: [0.55, 0.75], top: wing, side: wing },
    { at: [[0.5, 6.0], [10.6, 6.0], [12.2, 6.3], [12.6, 6.5], [12.2, 6.7], [10.6, 7.0], [0.5, 7.0]], z: [1.25, 1.5], top: "#fbfbf8", side: "#f4f4f0" },
    // The tailplane and the fin.
    { at: [[0.2, 6.5], [2.4, 6.3], [0.6, 3.6], [0, 3.6]], z: [1.0, 1.15], top: wing, side: wing },
    { at: [[0.2, 6.5], [2.4, 6.7], [0.6, 9.4], [0, 9.4]], z: [1.0, 1.15], top: wing, side: wing },
    { at: [[0, 6.35], [2.6, 6.35], [2.6, 6.65], [0, 6.65]], z: [1.5, 2.2], top: tail, side: tail },
    { at: [[0, 6.35], [1.8, 6.35], [1.8, 6.65], [0, 6.65]], z: [2.2, 3.0], top: tail, side: tail },
    { at: [[0, 6.35], [1.1, 6.35], [1.1, 6.65], [0, 6.65]], z: [3.0, 3.6], top: tail, side: tail },
  ];
}
const airliner = (tail) => solid(13 * PLANE_SCALE, 13 * PLANE_SCALE, grow(PLANE_SCALE, airlinerParts(tail)));

/** Tail colours: no real airline's livery, just colours that read from above. */
export const TAILS = ["#c8322b", "#1f3f7a", "#d9792a", "#2a8a87", "#5a3f8c", "#c8322b"];
export const PLANES = TAILS.map(airliner);
/** Which tail colour a flight gets: the same for every report of one flight. */
export function tailIndex(flight = "") {
  let h = 0;
  for (const ch of flight) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % TAILS.length;
}
/** The same plane for every report of one flight. */
export const planeFor = (flight = "") => PLANES[tailIndex(flight)];
