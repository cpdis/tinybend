"""The minimap's backdrop: the relief chart cut to the map's own box, small, in the four themes.

The minimap (bottom left of the site) shows the tile pyramid's map box, 220 CSS px wide. Behind
its tiles it shows the same relief chart the page lays around the map (look/chart.py), so the gap
between town and Mt. Bachelor reads as ground rather than a flat card. This cuts the map's box out
of each full-size under-relief layer (the chart runs padX, padY past the map on each side) and
scales it down by area averaging to twice the minimap's width, for sharp edges on hi-dpi screens.

  uv run --with pillow python look/minimap.py site/edge
"""
import json, sys
from PIL import Image

EDGE = sys.argv[1]
WIDTH = 440  # 2 × the minimap's 220 CSS px (site/index.html, miniWidth)
meta = json.load(open(f"{EDGE}/edges.json"))
px, py, w, h = meta["padX"], meta["padY"], meta["width"], meta["height"]
box = (px, py, w - px, h - py)
height = round(WIDTH * (box[3] - box[1]) / (box[2] - box[0]))
for season in ("summer", "winter"):
    for theme in ("light", "dark"):
        look = f"{season}-{theme}"
        img = Image.open(f"{EDGE}/under-relief-{look}.webp").convert("RGB").crop(box)
        out = img.resize((WIDTH, height), Image.BOX)
        out.save(f"{EDGE}/mini-relief-{look}.webp", quality=88, method=6)
        print(look, out.size)
