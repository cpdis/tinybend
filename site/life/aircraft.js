// Ported from Tiny Perth (cpdis/tinyperth site/life/aircraft.js) for Tiny Bend's cars, buses and planes, 2026-12-03.
// Planes drawn as what they are: each live plane whose type the feed names (planetypes.js) is
// drawn in its family's shape (a twin-aisle jet, a high-wing turboprop, a Cessna, a helicopter
// with its rotor) and at its own length and span. A plane with no type is still drawn as the
// airliner it always was (vehicles.js), so nothing changes where the feed says nothing.
//
// life.js loads this module only once a reply names a type, after the map has settled, so a
// first visit asks for nothing new.
//
// Scale. Every plane is drawn in the same sprite pixels the airliner has always used, 8 map
// pixels or 2.34 m each, so the airliner's 39 m and every other plane's length keep their true
// ratio at every zoom. A sprite pixel is never less than one screen pixel (as for every sprite
// on the map), and on top of that a small plane is never drawn shorter than MIN_PX screen
// pixels, so a Cessna seen from the whole city is still a plane and not a speck.
//
// Cost. A shape is made once for each length, span and tail colour that turns up (one for each
// kind and colour seen so far, 738 at the very most), and each one draws and keeps a sprite per
// heading and size, as every vehicle does. The sprites for a plane are found by a number, so
// drawing a frame makes nothing new.
import { solid, solidSprite, artUnit, drawCentred, shade } from "./sprites.js";
import { box, GLASS, TAILS, tailIndex, airlinerParts } from "./vehicles.js";
import { planeType } from "./planetypes.js";

export { planeType };

const M = 8 * 0.293; // Metres per sprite pixel: the planes' grain in life.js.
const MIN_PX = 8; // The shortest a plane is drawn, in screen (device) pixels.
const SHADOW = "#3b4038"; // As the airliner's.
const GLASS_TOP = "#4d6070";

const WHITE = "#f4f4f0", TOP = "#fbfbf8", BELLY = "#dfe1e4", WING = "#c9ccd2", NACELLE = "#e2e4e7", PROP = "#5f666e";

/** A shape mirrored across the plane's centre line: points on one side, tail to nose. */
const sym = (side) => [...side, ...side.slice().reverse().filter(([, y]) => y !== 0).map(([x, y]) => [x, -y])];

/** Both wings as one shape through the body: the root's leading edge at x0 with chord cr, the tips at ±half, set back `back` with chord ct. */
const planform = (x0, half, back, cr, ct) => [[x0, 0], [x0 - back, half], [x0 - back - ct, half], [x0 - cr, 0], [x0 - back - ct, -half], [x0 - back, -half]];

/** A spinning propeller seen edge on: a thin upright disc (a plus of two boxes reads as round), centred at (x, y) and height z. */
const prop = (x, y, z, d, min = 2) => [
  { at: box(x - 0.15, y - d * 0.32, x + 0.15, y + d * 0.32), z: [z - d / 2, z + d / 2], top: PROP, side: PROP, min },
  { at: box(x - 0.15, y - d / 2, x + 0.15, y + d / 2), z: [z - d * 0.32, z + d * 0.32], top: PROP, side: PROP, min },
];

/** The same turned to face sideways, as a helicopter's tail rotor is. */
const sideProp = (x, y, z, d, min = 2) => [
  { at: box(x - d * 0.32, y - 0.06, x + d * 0.32, y + 0.06), z: [z - d / 2, z + d / 2], top: PROP, side: PROP, min },
  { at: box(x - d / 2, y - 0.06, x + d / 2, y + 0.06), z: [z - d * 0.32, z + d * 0.32], top: PROP, side: PROP, min },
];

/** A fin standing up from the tail: three stacked boxes, each shorter, so it sweeps back. */
const fin = (x0, chord, z0, height, thick, colour) => [0, 1, 2].map((k) => ({
  at: box(x0, -thick / 2, x0 + chord * (1 - k * 0.3), thick / 2),
  z: [z0 + (height * k) / 3, z0 + (height * (k + 1)) / 3], top: colour, side: colour,
}));

/** A fuselage's walls: cockpit windows at the front, a row of cabin windows down the sides once there are pixels for them. */
const cabin = (L, zLow, zHigh, rows = true) => (u, v, z, nx) => {
  if (nx > 0.6 && z > zLow && z < zHigh) return "=" + GLASS;
  if (rows && Math.abs(nx) < 0.6 && z > zLow && z < zLow + (zHigh - zLow) * 0.6 && u > L * 0.15 && u < L * 0.82 && Math.floor(u / 1.3) % 2 === 0) return "=#5a6874";
  return null;
};

// ---------------------------------------------------------------------------------------------
// The families, in metres: x from the tail (0) to the nose (L), y across from the centre line,
// z up from the plane's lowest point. Parts go from the bottom up, because where the line of
// sight crosses two parts the later one is drawn (sprites.js).

/** A twin-aisle jet, two engines or four, swept wings and a tall fin. */
function widebody(L, S, tail, four) {
  const d = 0.088 * L, h = d / 2, half = S / 2;
  const x0 = 0.6 * L, sweep = Math.tan((32 * Math.PI) / 180), cr = 0.2 * L, ct = 0.045 * L;
  const leading = (y) => x0 - sweep * Math.max(0, y - h * 0.5);
  // The engines hang well ahead of the wing, darker than it, with a dark intake.
  const engines = (four ? [0.36, 0.64] : [0.33]).flatMap((f) => {
    const y = f * half, len = (four ? 0.09 : 0.11) * L, w = (four ? 0.045 : 0.06) * L, front = leading(y) + len * 0.75;
    return [1, -1].map((s) => ({ at: box(front - len, s * y - w / 2, front, s * y + w / 2, w * 0.25), z: [0, w * 0.85], top: "#8f969d", side: (u, v, z, nx) => (nx > 0.7 ? "#3b4046" : "#7f868d") }));
  });
  const tube = sym([[0, 0.3 * h], [0.13 * L, h], [0.86 * L, h], [0.95 * L, 0.72 * h], [0.99 * L, 0.3 * h], [L, 0]]);
  const roof = four ? 1.12 * d : d;
  return [
    ...engines,
    { at: planform(x0, half, sweep * (half - h * 0.5), cr, ct), z: [0.3 * d, 0.4 * d], top: WING, side: WING },
    { at: sym([[0.06 * L, 0.3 * h], [0.15 * L, 0.55 * h], [0.85 * L, 0.55 * h], [0.97 * L, 0.3 * h], [L, 0]]), z: [0, 0.3 * d], top: BELLY, side: BELLY },
    { at: tube, z: [0.3 * d, 0.82 * roof], top: WHITE, side: cabin(L, 0.5 * d, 0.78 * roof) },
    { at: sym([[0.05 * L, 0.25 * h], [0.15 * L, 0.62 * h], [0.85 * L, 0.62 * h], [0.95 * L, 0.4 * h], [0.98 * L, 0]]), z: [0.82 * roof, roof], top: TOP, side: WHITE },
    // The tailplane, low on the tail cone, then the fin.
    { at: planform(0.15 * L, 0.17 * L, 0.11 * L, 0.13 * L, 0.04 * L), z: [0.62 * d, 0.7 * d], top: WING, side: WING },
    ...fin(0, 0.17 * L, roof, 0.14 * L, 0.022 * L, tail),
  ];
}

/** A jet with its two engines on the tail: the Fokkers and the business jets. T-tail, straighter wings. */
function rearjet(L, S, tail) {
  const d = 0.1 * L, h = d / 2, half = S / 2;
  const x0 = 0.6 * L, back = Math.tan((20 * Math.PI) / 180) * (half - h * 0.5), cr = 0.19 * L, ct = 0.06 * L;
  const ew = 0.065 * L, ey = h + ew * 0.55, top = 0.72 * d + 0.18 * L;
  return [
    { at: planform(x0, half, back, cr, ct), z: [0.15 * d, 0.25 * d], top: WING, side: WING },
    { at: sym([[0.06 * L, 0.3 * h], [0.15 * L, 0.55 * h], [0.85 * L, 0.55 * h], [0.97 * L, 0.3 * h], [L, 0]]), z: [0, 0.3 * d], top: BELLY, side: BELLY },
    { at: sym([[0, 0.35 * h], [0.16 * L, h], [0.84 * L, h], [0.94 * L, 0.7 * h], [0.99 * L, 0.3 * h], [L, 0]]), z: [0.3 * d, 0.82 * d], top: WHITE, side: cabin(L, 0.5 * d, 0.8 * d) },
    { at: sym([[0.05 * L, 0.25 * h], [0.15 * L, 0.62 * h], [0.85 * L, 0.62 * h], [0.95 * L, 0.4 * h], [0.98 * L, 0]]), z: [0.82 * d, d], top: TOP, side: WHITE },
    // The engines, high on the tail cone either side.
    ...[1, -1].map((s) => ({ at: box(0.17 * L, s * ey - ew / 2, 0.36 * L, s * ey + ew / 2, ew * 0.25), z: [0.42 * d, 0.42 * d + ew], top: "#8f969d", side: (u, v, z, nx) => (nx > 0.7 ? "#3b4046" : "#7f868d") })),
    ...fin(0.02 * L, 0.16 * L, 0.72 * d, 0.18 * L, 0.025 * L, tail),
    // The T-tail's tailplane, on top of the fin.
    { at: planform(0.12 * L, 0.17 * L, 0.06 * L, 0.09 * L, 0.04 * L), z: [top, top + 0.012 * L], top: tail, side: tail },
  ];
}

/** A military jet: a pointed nose, a canopy, short swept wings and a fin. Light grey. */
function fastjet(L, S, tail) {
  const d = 0.1 * L, h = d / 2, half = S / 2, grey = "#c3c8cd";
  return [
    { at: planform(0.62 * L, half, Math.tan((38 * Math.PI) / 180) * (half - h), 0.4 * L, 0.09 * L), z: [0.3 * d, 0.42 * d], top: grey, side: grey },
    { at: planform(0.16 * L, 0.21 * L, 0.1 * L, 0.15 * L, 0.06 * L), z: [0.45 * d, 0.55 * d], top: grey, side: grey },
    { at: sym([[0, 0.6 * h], [0.15 * L, h], [0.7 * L, h], [0.86 * L, 0.6 * h], [L, 0]]), z: [0, d], top: shade(grey, 1.06), side: grey },
    { at: sym([[0.6 * L, 0.3 * h], [0.66 * L, 0.55 * h], [0.79 * L, 0.5 * h], [0.84 * L, 0]]), z: [d, 1.35 * d], top: GLASS_TOP, side: GLASS }, // The canopy.
    ...fin(0, 0.2 * L, d, 0.17 * L, 0.03 * L, tail),
  ];
}

/** A high-wing twin turboprop: the Dash 8s, the ATRs, the Hercules. The wing sits on the roof, the engines hang under it, and the tailplane is on top of the fin. */
function turboprop(L, S, tail) {
  const d = 0.09 * L, h = d / 2, half = S / 2;
  const x0 = 0.6 * L, cr = 0.11 * L, ct = 0.055 * L;
  const ny = 0.3 * half, nw = 0.05 * L, top = d + 0.17 * L, pd = Math.min(0.14 * L, 0.8 * ny);
  return [
    { at: sym([[0.08 * L, 0.3 * h], [0.2 * L, 0.6 * h], [0.85 * L, 0.6 * h], [0.97 * L, 0.3 * h], [L, 0]]), z: [0, 0.3 * d], top: BELLY, side: BELLY },
    { at: sym([[0, 0.3 * h], [0.22 * L, h], [0.86 * L, h], [0.95 * L, 0.7 * h], [L, 0.2 * h]]), z: [0.3 * d, 0.85 * d], top: WHITE, side: cabin(L, 0.5 * d, 0.82 * d) },
    { at: sym([[0.1 * L, 0.3 * h], [0.22 * L, 0.65 * h], [0.86 * L, 0.65 * h], [0.94 * L, 0.3 * h]]), z: [0.85 * d, d], top: TOP, side: WHITE },
    // The engines under the wing, reaching ahead of it, with their propellers.
    ...[1, -1].map((s) => ({ at: box(x0 - cr - 0.04 * L, s * ny - nw / 2, x0 + 0.09 * L, s * ny + nw / 2, nw * 0.3), z: [0.5 * d, d * 1.02], top: NACELLE, side: NACELLE })),
    ...[1, -1].flatMap((s) => prop(x0 + 0.095 * L, s * ny, 0.76 * d, pd)),
    { at: planform(x0, half, 0.015 * L, cr, ct), z: [d, d + 0.018 * L], top: WING, side: WING },
    ...fin(0.01 * L, 0.18 * L, 0.8 * d, top - 0.8 * d, 0.025 * L, tail),
    { at: planform(0.1 * L, 0.15 * L, 0.04 * L, 0.08 * L, 0.04 * L), z: [top, top + 0.012 * L], top: tail, side: tail },
  ];
}

/** A low-wing twin turboprop: King Airs, the Beech 1900, the Saab 340. Engines on the wings, a T-tail. */
function turbolow(L, S, tail) {
  const d = 0.11 * L, h = d / 2, half = S / 2;
  const x0 = 0.6 * L, cr = 0.16 * L, ct = 0.065 * L, ny = 0.3 * half, nw = 0.075 * L, top = 0.75 * d + 0.18 * L;
  return [
    { at: planform(x0, half, 0.03 * L, cr, ct), z: [0.12 * d, 0.24 * d], top: WING, side: WING },
    { at: sym([[0, 0.3 * h], [0.25 * L, h], [0.82 * L, h], [0.94 * L, 0.7 * h], [L, 0.25 * h]]), z: [0, 0.85 * d], top: WHITE, side: cabin(L, 0.42 * d, 0.82 * d) },
    { at: sym([[0.15 * L, 0.3 * h], [0.27 * L, 0.65 * h], [0.8 * L, 0.65 * h], [0.9 * L, 0.3 * h]]), z: [0.85 * d, d], top: TOP, side: WHITE },
    ...[1, -1].map((s) => ({ at: box(x0 - cr * 0.9, s * ny - nw / 2, x0 + 0.13 * L, s * ny + nw / 2, nw * 0.35), z: [0.15 * d, 0.75 * d], top: NACELLE, side: NACELLE })),
    ...[1, -1].flatMap((s) => prop(x0 + 0.135 * L, s * ny, 0.45 * d, Math.min(0.18 * L, 0.8 * ny))),
    ...fin(0.01 * L, 0.17 * L, 0.75 * d, top - 0.75 * d, 0.03 * L, tail),
    { at: planform(0.11 * L, 0.18 * L, 0.03 * L, 0.09 * L, 0.05 * L), z: [top, top + 0.015 * L], top: tail, side: tail },
  ];
}

/** A light aircraft's body, as the pieces every small plane shares: a cowling with a propeller, a cabin, a slim tail and a fin, and a stripe of the tail's colour down the side. */
function lightBody(L, d, tail, { glassFrom, glassTo, roof, nose = true, stripe = true }) {
  const h = d / 2;
  const walls = (u, v, z, nx) => {
    if (u > glassFrom && u < glassTo && z > 0.55 * d && z < roof) return nx > 0.5 ? "=" + GLASS : "=#4b5b68";
    if (stripe && z > 0.32 * d && z < 0.46 * d) return tail;
    return null;
  };
  return [
    { at: sym([[0, 0.12 * h], [0.5 * L, 0.72 * h], [0.62 * L, h], [0.88 * L, h], [0.97 * L, 0.65 * h], [L, 0.3 * h]]), z: [0, 0.75 * d], top: WHITE, side: walls },
    { at: sym([[glassFrom - 0.06 * L, 0.6 * h], [glassFrom, 0.85 * h], [glassTo, 0.85 * h], [glassTo + 0.04 * L, 0.4 * h]]), z: [0.75 * d, roof], top: TOP, side: walls },
    ...(nose ? prop(L + 0.1, 0, 0.45 * d, 0.23 * L) : []),
  ];
}

/** A single-engined high-wing plane: the Cessnas and the Airvan. The wing sits on the cabin roof. */
function singlehigh(L, S, tail) {
  const d = 0.14 * L, roof = 1.15 * d, top = 0.62 * d + 0.17 * L;
  return [
    { at: planform(0.14 * L, 0.21 * L, 0.03 * L, 0.14 * L, 0.09 * L), z: [0.5 * d, 0.58 * d], top: WHITE, side: WING },
    ...lightBody(L, d, tail, { glassFrom: 0.6 * L, glassTo: 0.82 * L, roof }),
    { at: planform(0.8 * L, S / 2, 0, 0.18 * L, 0.17 * L), z: [roof, roof + 0.025 * L], top: WHITE, side: WING },
    ...fin(0, 0.2 * L, 0.6 * d, top - 0.6 * d, 0.03 * L, tail),
  ];
}

/** A single-engined low-wing plane: Pipers, Cirrus, Diamonds. The wing is under the cabin, which has a glass canopy. */
function singlelow(L, S, tail) {
  const d = 0.14 * L, roof = 1.1 * d, top = 0.6 * d + 0.17 * L;
  return [
    { at: planform(0.71 * L, S / 2, 0.02 * L, 0.18 * L, 0.13 * L), z: [0.1 * d, 0.2 * d], top: WHITE, side: WING },
    ...lightBody(L, d, tail, { glassFrom: 0.56 * L, glassTo: 0.8 * L, roof }),
    { at: sym([[0.58 * L, 0.25 * d], [0.66 * L, 0.36 * d], [0.78 * L, 0.36 * d], [0.82 * L, 0.15 * d]]), z: [roof, roof + 0.02 * L], top: GLASS_TOP, side: GLASS, min: 3 },
    { at: planform(0.14 * L, 0.2 * L, 0.03 * L, 0.13 * L, 0.08 * L), z: [0.5 * d, 0.58 * d], top: WHITE, side: WING },
    ...fin(0, 0.2 * L, 0.6 * d, top - 0.6 * d, 0.03 * L, tail),
  ];
}
/** A single-engined turboprop: Pilatus, TBM, the Air Tractor. Low wing, a long nose. */
function turbosingle(L, S, tail) {
  const d = 0.12 * L, roof = 1.08 * d, top = 0.6 * d + 0.18 * L;
  return [
    { at: planform(0.66 * L, S / 2, 0.03 * L, 0.17 * L, 0.08 * L), z: [0.1 * d, 0.2 * d], top: WHITE, side: WING },
    ...lightBody(L, d, tail, { glassFrom: 0.62 * L, glassTo: 0.76 * L, roof }),
    { at: planform(0.15 * L, 0.21 * L, 0.04 * L, 0.12 * L, 0.06 * L), z: [0.55 * d, 0.62 * d], top: WHITE, side: WING },
    ...fin(0, 0.18 * L, 0.6 * d, top - 0.6 * d, 0.03 * L, tail),
  ];
}

/** A twin-engined light aircraft: Seminole, Seneca, Duchess, Baron. Low wing, an engine on each, a T-tail. */
function twin(L, S, tail) {
  const d = 0.14 * L, roof = 1.1 * d, ny = 0.3 * (S / 2), nw = 0.11 * L, top = 0.6 * d + 0.2 * L;
  return [
    { at: planform(0.68 * L, S / 2, 0.02 * L, 0.17 * L, 0.11 * L), z: [0.1 * d, 0.2 * d], top: WHITE, side: WING },
    ...lightBody(L, d, tail, { glassFrom: 0.55 * L, glassTo: 0.78 * L, roof, nose: false }),
    ...[1, -1].map((s) => ({ at: box(0.48 * L, s * ny - nw / 2, 0.86 * L, s * ny + nw / 2, nw * 0.35), z: [0.12 * d, 0.72 * d], top: NACELLE, side: NACELLE })),
    ...[1, -1].flatMap((s) => prop(0.87 * L, s * ny, 0.42 * d, Math.min(0.22 * L, 0.85 * ny))),
    ...fin(0, 0.2 * L, 0.6 * d, top - 0.6 * d, 0.03 * L, tail),
    { at: planform(0.1 * L, 0.2 * L, 0.03 * L, 0.1 * L, 0.06 * L), z: [top, top + 0.02 * L], top: tail, side: tail },
  ];
}

/** A glider: a slim white body, a canopy, long thin wings and a T-tail. */
function glider(L, S, tail) {
  const d = 0.1 * L, top = 0.6 * d + 0.16 * L;
  return [
    { at: sym([[0, 0.15 * d], [0.5 * L, 0.3 * d], [0.72 * L, 0.5 * d], [0.9 * L, 0.45 * d], [L, 0]]), z: [0, 0.8 * d], top: WHITE, side: WHITE },
    { at: planform(0.7 * L, S / 2, 0.06 * L, 0.14 * L, 0.05 * L), z: [0.65 * d, 0.75 * d], top: WHITE, side: WING },
    { at: sym([[0.7 * L, 0.2 * d], [0.76 * L, 0.36 * d], [0.88 * L, 0.3 * d], [0.93 * L, 0]]), z: [0.8 * d, 1.15 * d], top: GLASS_TOP, side: GLASS },
    ...fin(0, 0.13 * L, 0.5 * d, top - 0.5 * d, 0.025 * L, tail),
    { at: planform(0.07 * L, 0.2 * L, 0.03 * L, 0.07 * L, 0.04 * L), z: [top, top + 0.015 * L], top: WHITE, side: WING },
  ];
}

/**
 * A helicopter, centred on its rotor mast (so the rotor disc, drawn on its own, sits over it):
 * a cabin with a glass nose, the engine on its roof, skids, a slim tail boom, a fin and a tail
 * rotor. L is the length with the rotors turning and D the main rotor's diameter; the rotor's
 * front edge is the front of that length.
 */
function helicopter(L, D, tail) {
  const k = D / 10.2; // Heights are an H135's, scaled to this one's rotor.
  const mast = L - D / 2, nose = Math.min(L, mast + 0.32 * D), back = mast - 0.22 * D, w = 0.085 * D; // w: half the cabin's width.
  return {
    cx: mast,
    parts: [
      ...[1, -1].map((s) => ({ at: box(back + 0.02 * D, s * 1.3 * w - 0.06 * k, nose - 0.08 * D, s * 1.3 * w + 0.06 * k), z: [0, 0.12 * k], top: "#3b4046", side: "#3b4046", min: 3 })), // The skids.
      { at: box(0.05 * D, -0.28 * w, back + 0.05 * D, 0.28 * w), z: [1.2 * k, 1.7 * k], top: tail, side: tail }, // The tail boom.
      { at: planform(0.22 * D, 0.12 * D, 0.01 * D, 0.06 * D, 0.05 * D), z: [1.3 * k, 1.4 * k], top: tail, side: tail },
      { at: sym([[back, 0.6 * w], [back + 0.08 * D, w], [nose - 0.1 * D, w], [nose - 0.03 * D, 0.7 * w], [nose, 0.25 * w]]), z: [0.3 * k, 1.95 * k], top: WHITE, side: (u, v, z, nx) => (nx > 0.4 && u > nose - 0.15 * D && z > 0.9 * k ? "=" + GLASS : null) },
      { at: sym([[nose - 0.13 * D, 0.75 * w], [nose - 0.05 * D, 0.55 * w], [nose - 0.015 * D, 0.12 * w]]), z: [1.95 * k, 2.0 * k], top: GLASS_TOP, side: GLASS, min: 2 }, // The glass over the cockpit.
      { at: box(back + 0.03 * D, -0.6 * w, mast + 0.05 * D, 0.6 * w, 0.15 * w), z: [1.95 * k, 2.5 * k], top: shade(WHITE, 0.95), side: WHITE }, // The engine.
      { at: box(mast - 0.025 * D, -0.025 * D, mast + 0.025 * D, 0.025 * D), z: [2.5 * k, 2.95 * k], top: "#3b4046", side: "#3b4046" }, // The mast.
      ...fin(0, 0.075 * D, 1.35 * k, 1.5 * k, 0.035 * D, tail),
      ...sideProp(0.04 * D, 0.05 * D, 2.1 * k, 0.18 * D, 3),
    ],
  };
}

const circle = (cx, r, n = 20) => Array.from({ length: n }, (_, i) => [cx + r * Math.cos(((i + 0.5) / n) * 2 * Math.PI), r * Math.sin(((i + 0.5) / n) * 2 * Math.PI)]);

/** A helicopter's main rotor turning: a see-through disc with a darker rim and a hub. Round, so one heading does. */
function rotor(D) {
  const z = (2.95 * D) / 10.2;
  return [
    { at: circle(D / 2, D / 2), z: [z, z], top: "rgba(52, 58, 66, 0.34)" },
    { at: circle(D / 2, D / 2 - 0.45), z: [z, z], top: "rgba(225, 230, 235, 0.22)" },
    { at: circle(D / 2, 0.35, 8), z: [z, z + 0.15], top: "#3b4046", side: "#3b4046" },
  ];
}

/** A hot-air balloon, centred on its basket: an envelope of coloured and white panels, the crown in the colour. Round, so one heading does. */
function balloon(D, tail) {
  const c = D / 2, mouth = 0.25 * D, tall = 1.15 * D;
  // The envelope's bands from the mouth up to the crown: where each starts (a share of its
  // height) and its radius (a share of the widest).
  const bands = [[0, 0.18], [0.08, 0.45], [0.18, 0.72], [0.3, 0.9], [0.45, 1], [0.62, 0.95], [0.76, 0.8], [0.87, 0.58], [0.95, 0.3]];
  const panels = (u, v) => (Math.floor(((Math.atan2(v, u - c) + Math.PI) / (2 * Math.PI)) * 12) % 2 ? tail : WHITE);
  return [
    { at: circle(c, c), z: [0, 0] }, // No colour: it only casts the envelope's shadow on the ground.
    { at: box(c - 0.7, -0.7, c + 0.7, 0.7), z: [0, 1.1], top: "#6b5038", side: "#7c5e42" }, // The basket.
    ...bands.map(([from, r], i) => ({
      at: circle(c, r * c, 18),
      z: [mouth + from * tall, mouth + (bands[i + 1]?.[0] ?? 1) * tall],
      top: i === bands.length - 1 ? tail : shade(WHITE, 0.97), side: panels,
    })),
  ];
}

// ---------------------------------------------------------------------------------------------
// Shapes into sprites.

/** Parts in metres, centred on (cx, 0), made into a solid sprite model in the planes' sprite pixels. */
function model(parts, { cx, outline = true } = {}) {
  const k = 1 / M;
  let reach = 0, ymax = 0;
  for (const p of parts) for (const [x, y] of p.at) { reach = Math.max(reach, Math.hypot(x - cx, y)); ymax = Math.max(ymax, Math.abs(y)); }
  const width = 2 * cx * k, height = 2 * ymax * k;
  const scaled = parts.map((p) => ({
    ...p,
    at: p.at.map(([x, y]) => [x * k, y * k + height / 2]),
    z: p.z.map((z) => z * k),
    side: typeof p.side === "function" ? (u, v, z, nx, ny) => p.side(u * M, v * M - ymax, z * M, nx, ny) : p.side,
  }));
  return solid(width, height, scaled, { reach: reach * k + 0.5, ...(outline ? {} : { outline: false }) });
}

/** The airliner's own parts, stretched to a single-aisle type's length and span. */
function narrowbody(L, S, tail) {
  const ku = (1.3 * L) / (12.8 * 1.3 * M), kv = (1.3 * S) / (12.2 * 1.3 * M); // The airliner is 12.8 x 12.2 of its 13-pixel units, 1.3 sprite pixels each.
  const parts = airlinerParts(tail).map((p) => ({
    ...p,
    at: p.at.map(([x, y]) => [x * ku, y * kv]),
    z: p.z.map((z) => z * ku),
    side: typeof p.side === "function" ? (u, v, z, nx, ny) => p.side(u / ku, v / kv, z / ku, nx, ny) : p.side,
  }));
  return solid(13 * ku, 13 * kv, parts);
}

// Which families are drawn at the finer grain (one map pixel to an art pixel, as the cars are)
// and which as the airliner always was (2.5 map pixels): big jets stay chunky, and the small
// planes get enough pixels to show a high wing from a low one.
const FINE = new Set(["turbolow", "turbosingle", "singlehigh", "singlelow", "twin", "helicopter", "fastjet", "glider", "balloon"]);
const BUILD = { widebody: (L, S, t) => widebody(L, S, t, false), widebody4: (L, S, t) => widebody(L, S, t, true), rearjet, fastjet, turboprop, turbolow, turbosingle, singlehigh, singlelow, twin, glider };

const looks = new Map();
/** Not drawn: things on the ground, and fixed obstacles. */
const HIDDEN = Object.freeze({ hidden: true });

/**
 * How a plane is drawn: its shape for its type and tail colour, made once and shared by every
 * plane that has the same. Null when the feed doesn't say what it is (it is drawn as before).
 */
export function lookFor(t, category, flight) {
  const type = planeType(t, category);
  if (!type) return null;
  if (type.family === "surface" || type.family === "obstacle") return HIDDEN;
  const tail = tailIndex(flight);
  const key = `${type.family} ${type.lengthM} ${type.spanM} ${tail}`;
  let look = looks.get(key);
  if (look) return look;
  const L = type.lengthM, S = type.spanM, colour = TAILS[tail];
  look = { hidden: false, family: type.family, turns: true, rotor: null, grain: FINE.has(type.family) ? 1 : 2.5, floor: MIN_PX / (L / M), sprites: new Map() };
  if (type.family === "narrowbody") look.model = narrowbody(L, S, colour);
  else if (type.family === "helicopter") {
    const body = helicopter(L, S, colour);
    look.model = model(body.parts, { cx: body.cx });
    look.rotor = model(rotor(S), { cx: S / 2, outline: false });
  } else if (type.family === "balloon") {
    look.model = model(balloon(L, colour), { cx: L / 2 });
    look.turns = false;
  } else look.model = model(BUILD[type.family](L, S, colour), { cx: L / 2 });
  looks.set(key, look);
  return look;
}

/** Sets a live plane's `type` (planeType's answer, for cards) and `look` (how it is drawn). */
export function dress(p) {
  p.type = planeType(p.t, p.c);
  p.look = lookFor(p.t, p.c, p.flight);
}

/** One of a look's sprites: 0 the plane, 1 its shadow, 2 its rotor; found by a number, made once. */
function sprite(look, which, index, size, art) {
  const key = ((Math.round(size * 4) * 32 + art) * 4 + which) * 64 + index;
  let canvas = look.sprites.get(key);
  if (!canvas) {
    canvas = solidSprite(which === 2 ? look.rotor : look.model, index, 64, size, art, which === 1 ? SHADOW : undefined);
    look.sprites.set(key, canvas);
  }
  return canvas;
}

/**
 * Draw a plane with a look: its shadow at the ground point (if `ground` is given), the plane at
 * `air`, and a helicopter's rotor over it. `u` is the planes' unit (view.unit("plane")) and
 * `step` the heading as groundStep gives it, as for the airliner.
 */
export function draw(ctx, view, look, step, u, air, ground) {
  if (look.hidden) return;
  const floored = u < look.floor;
  const size = floored ? look.floor : u, art = floored ? 1 : artUnit(view, u, look.grain);
  const index = look.turns ? ((Math.round(step) % 64) + 64) % 64 : 0;
  if (ground) drawCentred(ctx, sprite(look, 1, index, size, art), view.x(ground.x), view.y(ground.y));
  const x = view.x(air.x), y = view.y(air.y);
  drawCentred(ctx, sprite(look, 0, index, size, art), x, y);
  if (look.rotor) drawCentred(ctx, sprite(look, 2, 0, size, art), x, y);
}

/** How many plane sprites are kept, and how many shapes: for the proof that the cache stays bounded. */
export function cacheSize() {
  let sprites = 0;
  for (const look of looks.values()) sprites += look.sprites.size;
  return { looks: looks.size, sprites };
}
