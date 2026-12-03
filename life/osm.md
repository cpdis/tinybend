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

`roads-raw.json` (for `life/bake-roads.js` and `life/bake-junctions.js`): the drivable roads in both boxes, the street lamps in town, and the junction nodes (`highway=traffic_signals|give_way|stop`, with `direction`). Saved compact as `{ stamp, source, ways: [[id, highway, oneway, lanes, bridge, tunnel, name, junction, deltas]], lamps, nodes: [[id, lat, lon, highway, direction]] }`, with coordinates as whole 1e-5 degrees, so the browser could pass it out. The 2026-12-03 file came from the OSM API (`/api/0.6/map`, in boxes small enough for its limits) in the Mac's browser pane, because Overpass refused it (406) that day; the query below gives the same ways, plus `node["highway"~"^(traffic_signals|give_way|stop)$"]` in the city box for the nodes. The browser saved it to Downloads, and it was copied to `life/out/osm/` (not in git).

`osm-as-rendered.json` (in git, read by both bakes): the Bend North Corridor box (44.085 to 44.111 N, 121.306 to 121.288 W) as OSM had it on 2024-06-01, before the new US 97 opened, because Google's 3D tiles there predate it. Made in the browser from the OSM API: every drivable way in the box edited since the cut, plus every way deleted in the changesets that edited them, each taken at its last version before the cut, with each node at its own last version before the cut. `drop` lists the ways replaced.

```
[out:json][timeout:170];
(
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$"](44.0,-121.42,44.11,-121.25);
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link|service)$"](43.949,-121.73,44.021,-121.63);
  node["highway"="street_lamp"](44.0,-121.42,44.11,-121.25);
);
out geom tags qt;
```
