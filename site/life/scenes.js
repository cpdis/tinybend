// Scenes: life on the map described as data instead of code. A scene says what (sprites from
// the catalogue), where (a point, some points, a path or a loop), when (season, hours, days,
// months) and how many, and this one engine draws all of them. Ported from Tiny Perth's
// site/life/scenes.js, with Bend's seasons and three new motions (run, sled and even spacing).
//
// scenes.json is written by life/bake-scenes.js from the files in life/scenes/ and
// life/sprites/, already in the camera's pixel space and on the ground's own height.
// life/context.md says how to write one.
//
// Everyone is placed by the clock, not by stepping, so two people who open the map at the same
// minute see the same skier at the same turn. The file draws nothing when there are no scenes.
//
// Calendar scenes (when.dates) come out on their days only: the balloons, Pole Pedal Paddle,
// the pet parade and the Old Mill's lights (life/events.md).

const PX = 1 / 0.293; // Map pixels to a metre across the screen.
const TILT = Math.SQRT1_2; // A metre away from the camera covers this much of one up the screen.
export const MAX_SCENES = 80, MAX_FIGURES = 4000;
const SPLIT = -52000; // Map x of the gap: Bachelor's box is west of it (site/index.html).

/** A small seeded generator: the same scene looks the same for everyone. */
function seeded(text) {
  let s = 2166136261;
  for (let i = 0; i < text.length; i++) s = Math.imul(s ^ text.charCodeAt(i), 16777619) >>> 0;
  s = s % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/**
 * Is a date rule on for this Bend day? A rule is "MM-DD" (one day every year), ["MM-DD", "MM-DD"]
 * (a run of days, which may wrap past New Year), or { month, weekday, nth, span } for days like
 * "the third Saturday in May" (nth 3, weekday 6) or "the fourth Friday in July and the two days
 * after" (nth 4, weekday 5, span 3). clock needs year, month and date.
 */
export function onDate(rule, clock) {
  const md = (m, d) => m * 100 + d, today = md(clock.month, clock.date);
  const parse = (text) => { const [m, d] = text.split("-").map(Number); return md(m, d); };
  if (typeof rule === "string") return parse(rule) === today;
  if (Array.isArray(rule)) { const a = parse(rule[0]), b = parse(rule[1]); return a <= b ? today >= a && today <= b : today >= a || today <= b; }
  const first = new Date(Date.UTC(clock.year, rule.month - 1, 1)).getUTCDay();
  const start = 1 + ((rule.weekday - first + 7) % 7) + (rule.nth - 1) * 7;
  const now = Date.UTC(clock.year, clock.month - 1, clock.date), from = Date.UTC(clock.year, rule.month - 1, start);
  return now >= from && now < from + (rule.span ?? 1) * 864e5;
}

/**
 * Is a scene on now? `when` may give season (summer, winter, or any: whichever the place shows),
 * hours [from, to], days (0 is Sunday), months and dates (see onDate).
 */
export function active(when, clock, env, box = "town") {
  if (!when) return true;
  const season = when.season === "any" ? null : when.season;
  if (season && season !== env.season) return false; // The season is the switch's, never the calendar's.
  if (env.boxes && season && env.boxes[box] !== season) return false; // Live: each box its own.
  if (env.boxes && !season && env.boxes[box] !== env.season) return false; // "any": drawn once, on the box's own canvas.
  if (env.always) return true;
  const h = clock.hour;
  if (when.hours) { const [a, b] = when.hours; if (a <= b ? h < a || h >= b : h < a && h >= b) return false; }
  if (when.days && !when.days.includes(clock.day)) return false;
  if (when.months && !when.months.includes(clock.month)) return false;
  if (when.dates && !when.dates.some((rule) => onDate(rule, clock))) return false;
  return true;
}

/** The point `metres` along [x, y, metres] triples, and which way the path runs there. */
function along(pts, metres) {
  let lo = 0, hi = pts.length / 3 - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (pts[mid * 3 + 2] <= metres) lo = mid; else hi = mid; }
  const a = lo * 3, b = hi * 3, span = pts[b + 2] - pts[a + 2] || 1;
  const t = Math.min(1, Math.max(0, (metres - pts[a + 2]) / span));
  const dx = pts[b] - pts[a], dy = pts[b + 1] - pts[a + 1], d = Math.hypot(dx, dy) || 1;
  return { x: pts[a] + dx * t, y: pts[a + 1] + dy * t, dx: dx / d, dy: dy / d };
}

/**
 * How far along its path a figure is at `t` seconds, and which way it faces along it (1 or -1).
 * loop: round and round. run: start to end, then from the start again (a skier riding back up,
 * a floater carrying the tube back to the put-in). shuttle: there and back. sled: down at speed,
 * then back up at `back` times that speed.
 */
export function progress(actor, one, t) {
  const L = actor.length, travelled = one.start + one.dir * t * one.speed;
  if (actor.motion === "loop" || actor.motion === "run") return { m: ((travelled % L) + L) % L, turn: 1, moved: Math.abs(travelled) };
  if (actor.motion === "shuttle") {
    const there = ((travelled % (2 * L)) + 2 * L) % (2 * L);
    return there > L ? { m: 2 * L - there, turn: -1, moved: Math.abs(travelled) } : { m: there, turn: 1, moved: Math.abs(travelled) };
  }
  // sled: the cycle is down (L / v) then up (L / (v * back)), measured in "down" metres.
  const back = actor.back ?? 0.25, cycle = L + L / back;
  const c = ((travelled % cycle) + cycle) % cycle;
  return c <= L ? { m: c, turn: 1, moved: Math.abs(travelled), down: true } : { m: L - (c - L) * back, turn: -1, moved: Math.abs(travelled) * back, down: false };
}

/** Where one of an actor's figures is at `t` seconds into the Bend day: { x, y, dx, moved } in map pixels. */
export function place(actor, one, t) {
  const pts = actor.pts;
  if (actor.length) {
    const { m, turn, moved, down } = progress(actor, one, t);
    const at = along(pts, m);
    // Sideways off the line: two or three abreast for a pack, and a slow weave for skiers.
    let side = one.side;
    if (actor.weave) side += actor.weave[0] * Math.sin((m / actor.weave[1]) * 2 * Math.PI + one.px);
    return { x: at.x - at.dy * side * PX, y: at.y + at.dx * side * PX, dx: (at.dx + (actor.weave ? Math.cos((m / actor.weave[1]) * 2 * Math.PI + one.px) * 0.6 : 0)) * one.dir * turn, moved, down };
  }
  const home = (one.home % (pts.length / 3)) * 3;
  if (actor.motion === "wander") {
    // A slow figure of eight around home, different for each figure.
    // pace slows it down: a balloon drifts over a few hundred metres at walking speed.
    const r = (actor.spread ?? 6) * PX, k = actor.pace ?? 1, sx = Math.sin(t * one.wx * k + one.px), sy = Math.sin(t * one.wy * k + one.py);
    return { x: pts[home] + one.ex + sx * r, y: pts[home + 1] + one.ey + sy * r * TILT, dx: Math.cos(t * one.wx * k + one.px) * one.wx, moved: t * one.speed };
  }
  return { x: pts[home] + one.ex, y: pts[home + 1] + one.ey, dx: one.dir, moved: 0 };
}

export function makeScenes(data) {
  const sprites = data?.sprites ?? {};
  let total = 0;
  const scenes = (data?.scenes ?? []).slice(0, MAX_SCENES).map((scene) => ({
    ...scene,
    box: (scene.actors[0]?.pts?.[0] ?? 0) < SPLIT ? "bachelor" : "town",
    actors: scene.actors.map((spec, k) => {
      const actor = { ...spec }, names = [].concat(actor.sprite), list = names.map((n) => sprites[n]).filter(Boolean);
      if (list.length !== names.length || !actor.pts?.length) return null;
      const random = seeded(`${scene.id}/${k}`), between = ([lo, hi]) => lo + random() * (hi - lo);
      const speed = actor.speed ?? [0, 0], spread = (actor.spread ?? 0) * PX;
      const count = Math.max(0, Math.min(actor.count ?? 1, MAX_FIGURES - total));
      total += count;
      const figures = Array.from({ length: count }, (_, i) => {
        const angle = random() * 2 * Math.PI, out = Math.sqrt(random()) * spread;
        const which = Math.floor(random() * list.length), sprite = list[which];
        const colours = { ...sprite.colours };
        for (const [key, options] of Object.entries(sprite.vary ?? {})) colours[key] = options[Math.floor(random() * options.length)];
        const one = {
          sprite, colours, home: i, phase: random() * 4,
          ex: actor.motion === "still" || actor.motion === "wander" ? Math.cos(angle) * out : 0,
          ey: actor.motion === "still" || actor.motion === "wander" ? Math.sin(angle) * out * TILT : 0,
          wx: 0.05 + random() * 0.08, wy: 0.04 + random() * 0.07, px: random() * 6.28, py: random() * 6.28,
        };
        if (actor.even) Object.assign(one, { start: (i / count) * (actor.length ?? 0), side: 0, speed: (speed[0] + speed[1]) / 2, dir: 1 });
        else if (actor.pack) Object.assign(one, { start: -(Math.floor(i / 3) * 2.2 + random() * 0.8), side: ((i % 3) - 1) * 0.9, speed: (speed[0] + speed[1]) / 2, dir: 1 });
        else Object.assign(one, { start: random() * (actor.length ?? 0) * (actor.motion === "sled" ? 1 + 1 / (actor.back ?? 0.25) : 1), side: (random() - 0.5) * 2 * (actor.spread ?? 1), speed: between(speed), dir: actor.motion === "loop" && random() < (actor.against ?? 0) ? -1 : 1 });
        return one;
      });
      return { ...actor, figures };
    }).filter((a) => a && a.figures.length),
  })).filter((scene) => scene.actors.length);

  return {
    get count() { return scenes.length; },
    list: () => scenes.map((s) => ({ id: s.id, season: s.when?.season ?? "both", figures: s.actors.reduce((n, a) => n + a.figures.length, 0), credit: s.credit, ...(s.note ? { note: s.note } : {}) })),
    /** The calendar scenes on today, whatever the season, for the "today in Bend" note. */
    today: (clock) => scenes.filter((s) => s.when?.dates && s.note && active({ ...s.when, season: undefined }, clock, {})).map((s) => s.note),
    /**
     * Draws the scenes that are on. env: { season, always, on, live, share }. Returns the number of
     * figures drawn. live, when the resort's report is in, says which lifts stand still (`stopped`)
     * and which runs have nobody on them (`empty`), by the actor's `lift` or `run` name. share (Live
     * only, site/live/rules.js) maps a scene id to the part of its people that are out, 0 to 1.
     */
    draw(ctx, view, clock, env) {
      if (!scenes.length || env.on === false) return 0;
      const t = clock.hour * 3600, items = [];
      for (const scene of scenes) {
        if (!active(scene.when, clock, env, scene.box)) continue;
        const share = env.always ? 1 : env.share?.[scene.id] ?? 1;
        if (!(share > 0)) continue;
        for (const actor of scene.actors) {
          if (env.live?.empty(actor)) continue;
          const at_t = env.live?.stopped(actor) ? 0 : t; // A stopped lift's chairs hang where they are.
          // Figures start at random points, so the first n of them are as good a crowd as all.
          const out = share >= 1 ? actor.figures.length : Math.ceil(actor.figures.length * share);
          for (let k = 0; k < out; k++) {
            const one = actor.figures[k];
            const sprite = one.sprite;
            if (view.z < (sprite.minZoom ?? 0.3) * (view.dpr ?? 1)) continue;
            const at = place(actor, one, at_t);
            if (!view.onScreen(at.x, at.y, 30)) continue;
            // A sled goes down on its own frames and comes back up on the walking ones, if it has them.
            const frames = at.down === false && sprite.back ? sprite.back : sprite.frames;
            // A sprite with `tick` (seconds a frame) animates by the clock instead: lights twinkle, signs flicker.
            const step = sprite.tick ? t / sprite.tick : at.moved / (sprite.stride ?? 1);
            const rows = frames[Math.floor(step + one.phase) % frames.length];
            items.push([at.y, view.x(at.x), view.y(at.y), view.unit(sprite.grain), rows, one.colours, at.dx < 0]);
          }
        }
      }
      // Back to front, so nearer figures overlap farther ones.
      items.sort((a, b) => a[0] - b[0]);
      for (const [, x, y, u, rows, colours, flip] of items) {
        const h = rows.length, w = rows[0].length;
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
          const colour = colours[rows[j][flip ? w - 1 - i : i]];
          if (!colour) continue;
          ctx.fillStyle = colour;
          ctx.fillRect(x + (i - (w >> 1)) * u, y + (j - h) * u, u, u); // Feet at the bottom middle.
        }
      }
      return items.length;
    },
  };
}
