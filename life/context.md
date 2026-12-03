# Adding life to the map

Everything that moves on Tiny Bend is a **scene**: a file that says what, where, when and how many. One engine (`site/life/scenes.js`, ported from Tiny Perth) draws every scene, so new life needs no new code.

## Making the scenes

1. `life/osm-scenes.js` writes the scenes from OpenStreetMap (`life/out/osm/city.json` and `bachelor.json`, from the Overpass queries in `life/osm.md`). It densifies every route to a point every 5 to 20 m and gives each point its bare-earth height from USGS 3DEP (`life/ground.js`). GLO-30, which the render uses, is a surface model: under Phil's pines it reads the treetops and would float a rider off the trail.
2. `node life/check-scenes.js` checks them. `node life/bake-scenes.js` projects them through the map's camera into `site/life/scenes.json`. The bake needs no network: the heights are in the files.
3. `node tests/test_scenes.mjs`.

Generated scene files carry `"generated"` and are replaced whole on the next run. A hand-written scene (no `"generated"`) is kept.

## A scene file

```json
{
  "id": "sled-hills",
  "when": { "season": "winter" },
  "credit": "Routes from OpenStreetMap (ODbL); heights from USGS 3DEP. The people are made up.",
  "actors": [
    { "sprite": "sledder", "count": 8, "motion": "sled", "back": 0.2, "speed": [4, 7], "spread": 8,
      "place": { "path": "paths/sled-123.geojson" } }
  ]
}
```

| Field | Values |
| --- | --- |
| `when.season` | Required: `summer` or `winter`. It follows the page's switch, never the calendar. |
| `when.season` `any` | Follows whichever map the place shows. For the calendar scenes, which belong to a date, not a season. |
| `when.hours`, `days`, `months` | Optional, Bend time. None of the shipped scenes use them: the map is drawn on a sunny day, so its life is out whenever you look. `?life=all` ignores them. |
| `when.dates` | Optional list: `"07-04"`, `["11-24", "01-06"]` (may wrap past New Year), or `{ "month": 5, "weekday": 6, "nth": 3, "span": 1 }` for "the third Saturday in May". See `life/events.md`; `?date=YYYY-MM-DD` previews a day. |
| `note` | Optional, on the scene: a short line the toast shows when a calendar scene is on today. |
| `pace` | For `wander`: how much slower than a walk (0 to 1). Balloons drift at 0.05. |
| `sprite` | A file name from `life/sprites/`, or a list of them; each figure picks one. |
| `motion` | `still`, `wander` (a slow figure of eight), `loop` (round a closed line), `shuttle` (there and back), `run` (start to end, then from the start again: skiers, floaters, chairs), `sled` (down at `speed`, back up at `back` times it). |
| `even` | `true` spaces figures evenly at one speed (lift chairs). |
| `weave` | `[metres, metres per turn]`: a skier's side-to-side. |
| `place` | One of `point`, `points`, `path`, `loop`. `lift` is up to 40 m, or 600 m for balloons. Points are `[lat, lon, height]`, height in metres above the WGS84 ellipsoid; a `.geojson` path holds them as `[lon, lat, height]`. `lift` raises it that many metres (chairs hang 8 m up). |

## Sprites

Text files in `life/sprites/`, drawn by hand. No image model is involved and none is allowed. Each row is a row of pixels, `.` is see-through, every other letter needs a colour; draw facing right with the feet on the bottom row; `vary` gives a letter a list of colours each figure picks from; `back` is an optional second set of frames for a sled's walk back up. At most 12 pixels a side, 4 frames and 8 colours. One sprite pixel is 2.2 map pixels for people (about 0.64 m), 4 for boats, 9 for balloons (bigger than life, so they read zoomed out), 1.4 for signs and 1.8 for lights. `tick` (seconds a frame) animates a sprite by the clock instead of by distance: lights twinkle and signs flicker standing still.

## Limits

- Nothing hides behind trees or buildings yet: a figure is drawn over whatever is in front of it. Bend has no depth tiles (Perth's `depth1/`); the routes are open ground, runs, trails and water, so it rarely shows.
- A scene is data. It never fetches anything and never calls a model or a paid service.
