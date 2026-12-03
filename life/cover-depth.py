# The cover check: where the render's depth pass saw something standing over a road.
#
#   python3 life/cover-depth.py <samples.json> <shots folder> <cover.json>
#
# Run where the shots are (Colin's Mac, render/out/bend/: each shot's .depth.png and .json).
# Needs numpy and Pillow (`uv run --with numpy --with pillow python life/cover-depth.py ...`).
#
# samples.json is written by `node life/bake-roads.js --samples`: every 5 m along each road, the
# camera px x, y and the depth (metres from the camera plane) the road stands at. At that pixel
# the depth pass holds the depth of whatever the camera saw there. On open road that is the road.
# Where a tree, an overpass deck or a roof stands between the camera and the road, it is nearer:
# the camera looks down at 45 degrees, so something 2.5 m above the road is about 3.5 m nearer.
# The reply, cover.json, is one string per road, a character per sample: "1" covered, "0" open,
# "-" no shot. life/bake-roads.js --cover turns it into hidden runs (Tiny Perth's cover sweep
# and patch, 2026-11-24, done once at bake time).
import json
import os
import sys

import numpy as np
from PIL import Image

NEARER = 3.5  # Metres nearer the camera than the road before a sample counts as covered.


def main(samples_path, shots, out_path):
    samples = json.load(open(samples_path))
    roads = samples["roads"]
    windows = []
    for name in sorted(os.listdir(shots)):
        if not name.endswith(".json") or not os.path.exists(os.path.join(shots, name[:-5] + ".depth.png")):
            continue
        side = json.load(open(os.path.join(shots, name)))
        w = side["window"]
        windows.append((w["x"], w["y"], w["size"], side["depth"]["near"], side["depth"]["far"], name[:-5]))
    # Which shot reads each sample. The shots tile the map edge to edge in squares of one size
    # (render/: c<col>_r<row>, window x = col * size), so it is found by dividing.
    size = windows[0][2]
    at = {(wx // size, wy // size): si for si, (wx, wy, *_rest) in enumerate(windows)}
    by_shot = {}
    hits = [["-"] * (len(r) // 3) for r in roads]
    for ri, r in enumerate(roads):
        for k in range(len(r) // 3):
            si = at.get((r[k * 3] // size, r[k * 3 + 1] // size))
            if si is not None:
                by_shot.setdefault(si, []).append((ri, k))
    covered = total = 0
    for si, items in by_shot.items():
        wx, wy, size, near, far, name = windows[si]
        raw = np.asarray(Image.open(os.path.join(shots, name + ".depth.png")), dtype=np.uint16)
        for ri, k in items:
            x, y, depth = roads[ri][k * 3], roads[ri][k * 3 + 1], roads[ri][k * 3 + 2]
            px, py = x - wx, y - wy
            patch = raw[max(0, py - 1):py + 2, max(0, px - 1):px + 2].astype(np.float64)
            patch = patch[patch > 0]
            if patch.size == 0:
                continue  # No geometry: leave it open.
            seen = near + (np.median(patch) - 1) / 65534 * (far - near)
            hit = seen < depth - NEARER
            hits[ri][k] = "1" if hit else "0"
            covered += hit
            total += 1
    json.dump({"note": f"life/cover-depth.py: per road, a character per {samples['step']} m sample: 1 something stands {NEARER} m or more nearer the camera than the road, 0 open, - no shot.", "hits": ["".join(h) for h in hits]}, open(out_path, "w"))
    print(f"{total} samples read from {len(by_shot)} shots, {covered} covered ({100 * covered / max(1, total):.1f}%)")


if __name__ == "__main__":
    main(*sys.argv[1:4])
