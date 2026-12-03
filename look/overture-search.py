"""Fetches the names and addresses the site's search needs from Overture Maps.

    uv run --with pyarrow python look/overture-search.py [out.json]

Overture (overturemaps.org) publishes OpenStreetMap, county address points and other open
sources as GeoParquet on a public S3 bucket. Reading it needs no account and costs nothing,
and only the row groups inside the two boxes are downloaded (a few MB, under a minute). It
also works from cloud sessions, where the OpenStreetMap servers are blocked.

Writes look/out/search/overture.json (ignored): named features with their bounding boxes, and
address points. look/site-places.js projects them to map pixels and writes site/search/.
"""
import json
import os
import sys
from pathlib import Path
from urllib.parse import urlparse

import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as pfs

RELEASE = "2026-11-18.0"
ROOT = Path(__file__).resolve().parent.parent
CITY = json.loads((ROOT / "cities" / "bend.json").read_text())
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "look" / "out" / "search" / "overture.json"


def filesystem():
    options = {}
    proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    if proxy:
        p = urlparse(proxy)
        options["proxy_options"] = {"scheme": p.scheme, "host": p.hostname, "port": p.port}
    return pfs.S3FileSystem(anonymous=True, region="us-west-2", **options)


FS = filesystem()


def read(theme, columns):
    """Rows of one Overture type whose bounding box touches either area's box."""
    data = ds.dataset(f"overturemaps-us-west-2/release/{RELEASE}/theme={theme}/", filesystem=FS, format="parquet")
    rows = []
    for area in CITY["areas"].values():
        b = area["box"]
        touch = (
            (pc.field("bbox", "xmax") > b["west"]) & (pc.field("bbox", "xmin") < b["east"])
            & (pc.field("bbox", "ymax") > b["south"]) & (pc.field("bbox", "ymin") < b["north"])
        )
        rows += data.to_table(filter=touch, columns=columns + ["id", "bbox"]).to_pylist()
    seen = set()
    return [r for r in rows if not (r["id"] in seen or seen.add(r["id"]))]


def name_of(row):
    return ((row.get("names") or {}).get("primary") or "").strip()


named = []


def add(row, kind, detail=None):
    name = name_of(row)
    if name and kind:
        b = row["bbox"]
        named.append({"name": name, "kind": kind, "detail": detail, "box": [round(b["xmin"], 6), round(b["ymin"], 6), round(b["xmax"], 6), round(b["ymax"], 6)]})


# Places: shops, cafés, schools, trailheads and the like. Overture scores how sure it is that a
# place exists; below 0.5 is mostly closed or duplicate businesses.
for r in read("places/type=place", ["names", "basic_category", "confidence", "operating_status"]):
    if (r["confidence"] or 0) >= 0.5 and r.get("operating_status") in (None, "open"):
        add(r, "place", r["basic_category"])

# Streets and trails, by class. Rail and unnamed service roads are left out.
for r in read("transportation/type=segment", ["names", "subtype", "class"]):
    if r["subtype"] != "road" or not r["class"]:
        continue
    trail = r["class"] in ("footway", "path", "cycleway", "track", "bridleway", "steps")
    add(r, "trail" if trail else "street", r["class"])

for theme in ("base/type=water", "base/type=land", "base/type=land_use", "base/type=infrastructure"):
    for r in read(theme, ["names", "subtype", "class"]):
        add(r, theme.split("=")[-1], r["class"])

for r in read("divisions/type=division", ["names", "subtype"]):
    add(r, "division", r["subtype"])

addresses = []
for r in read("addresses/type=address", ["number", "street", "unit"]):
    if r["number"] and r["street"]:
        b = r["bbox"]
        addresses.append([r["number"].strip(), r["street"].strip(), r["unit"], round(b["ymin"], 6), round(b["xmin"], 6)])

OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps({"release": RELEASE, "named": named, "addresses": addresses}))
print(f"Overture {RELEASE}: {len(named)} named features, {len(addresses)} addresses -> {OUT}")
