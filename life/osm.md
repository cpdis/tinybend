# The Overpass queries behind life/osm-scenes.js

Run on Colin's Mac (the cloud environment can't reach Overpass), saved to `life/out/osm/` (ignored). Overpass is often busy: retry with backoff, and split Bachelor in two if it times out.

`city.json`:

```
[out:json][timeout:170];
(
  way["piste:type"](44.0,-121.42,44.11,-121.25);
  way["waterway"="river"](44.0,-121.42,44.11,-121.25);
  way["highway"~"path|footway|cycleway|track|bridleway"](44.0,-121.42,44.11,-121.25);
  way(142063140);
  nwr["whitewater"](44.0,-121.42,44.11,-121.25);
  nwr["sport"~"surfing|canoe|kayak"](44.0,-121.42,44.11,-121.25);
  nwr["leisure"="park"]["name"](44.0,-121.42,44.11,-121.25);
);
out geom tags;
```

`bachelor.json` (two queries merged):

```
[out:json][timeout:90];
( way["piste:type"](43.949,-121.73,44.021,-121.63); way["aerialway"](43.949,-121.73,44.021,-121.63); );
out geom tags;

[out:json][timeout:90];
( way["highway"~"path|footway|track"](43.949,-121.73,44.021,-121.63); );
out geom tags;
```

`roads-raw.json` (for `life/bake-roads.js`): the drivable roads in both boxes and the street lamps in town. Saved compact as `{ stamp, ways: [[id, highway, oneway, lanes, bridge, tunnel, name, junction, deltas]], lamps }`, with coordinates as whole 1e-5 degrees, so the browser could pass it out.

```
[out:json][timeout:170];
(
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$"](44.0,-121.42,44.11,-121.25);
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link|service)$"](43.949,-121.73,44.021,-121.63);
  node["highway"="street_lamp"](44.0,-121.42,44.11,-121.25);
);
out geom tags qt;
```
