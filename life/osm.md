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
