"""The Cascades skyline on the relief chart: the Three Sisters and Broken Top, raised.

The camera looks north-north-east, so the peaks west of town sit flat on the chart (site/edge/),
seen from above like everything else. This raises them: every point above RISE_FROM metres is
lifted (STRETCH - 1) times its height above that line, and drawn through the map's own camera,
far to near, so the peaks stand up off the chart in their real places, like a pop-up skyline.
The faces that come up with them are drawn in the chart's shade colour and their tops
outlined; edges.json gets each summit's name, real height and raised top for edge.js to label. One RGBA layer per theme, cropped to what it
covers; site/edge/edge.js draws it over the chart. Free: the Copernicus GLO-30 DEM, no model.

  uv run --with numpy --with scipy --with rasterio --with pillow python look/skyline.py

Reads cities/bend.json (camera, DEM url, geoid offset), site/edge/edges.json (the chart's box)
and the published layout in site/index.html; writes site/edge/skyline-<theme>.webp and
-half copies, and adds "skyline" to site/edge/edges.json. Run it again after look/chart.py.
"""
import json, os, re, urllib.request
import numpy as np
import rasterio
from PIL import Image
from scipy import ndimage as ndi

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EDGE = f"{ROOT}/site/edge"
city = json.load(open(f"{ROOT}/cities/bend.json"))
meta = json.load(open(f"{EDGE}/edges.json"))
html = open(f"{ROOT}/site/index.html").read()
layout = json.loads(re.sub(r"(\w+):", r'"\1":', re.search(r"const LAYOUT = (\{[^}]+\});", html).group(1)))
S, PX, PY = meta["scale"], meta["padX"], meta["padY"]

# The ground that is raised, and how much.
BOX = dict(south=44.035, north=44.215, west=-121.86, east=-121.62)
RISE_FROM = 2100.0  # metres above the geoid: the forest plateau stays put
STRETCH = 3.2  # the peaks above it stand this many times taller
PEAKS = [("NORTH SISTER", 44.1663, -121.7700), ("MIDDLE SISTER", 44.1483, -121.7834),
         ("SOUTH SISTER", 44.1036, -121.7692), ("BROKEN TOP", 44.0827, -121.6995)]

# ---- the camera (render/camera.js) ----
A, E2 = 6378137.0, 6.69437999014e-3
cam = city["camera"]
lat0, lon0, h0 = np.radians(cam["origin"]["lat"]), np.radians(cam["origin"]["lon"]), cam["origin"]["height"]
tilt, yaw, mpp = np.radians(cam["tiltDeg"]), np.radians(cam["yawDeg"]), cam["metresPerPixel"]
GEOID = city["ground"]["geoidOffset"]

def ecef(lat, lon, h):
    n = A / np.sqrt(1 - E2 * np.sin(lat) ** 2)
    return np.stack([(n + h) * np.cos(lat) * np.cos(lon), (n + h) * np.cos(lat) * np.sin(lon), (n * (1 - E2) + h) * np.sin(lat)], -1)

east = np.array([-np.sin(lon0), np.cos(lon0), 0])
north = np.array([-np.sin(lat0) * np.cos(lon0), -np.sin(lat0) * np.sin(lon0), np.cos(lat0)])
up = np.array([np.cos(lat0) * np.cos(lon0), np.cos(lat0) * np.sin(lon0), np.sin(lat0)])
heading = east * np.sin(yaw) + north * np.cos(yaw)
right = east * np.cos(yaw) - north * np.sin(yaw)
forward = heading * np.cos(tilt) - up * np.sin(tilt)
image_up = heading * np.sin(tilt) + up * np.cos(tilt)
origin = ecef(lat0, lon0, h0)

def chart_xy(lat_deg, lon_deg, h_geoid):
    """Chart pixel (float) and depth for points in degrees and metres above the geoid."""
    d = ecef(np.radians(lat_deg), np.radians(lon_deg), h_geoid + GEOID) - origin
    mx, my = d @ right / mpp, -(d @ image_up) / mpp
    return (mx - layout["x"]) / S + PX, (my - layout["y"]) / S + PY, d @ forward

# ---- the DEM ----
name = "Copernicus_DSM_COG_10_N44_00_W122_00_DEM"
path = f"{ROOT}/render/dem/{name}.tif"
if not os.path.exists(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    urllib.request.urlretrieve(city["ground"]["demUrl"].replace("{name}", name), path + ".part"); os.replace(path + ".part", path)
with rasterio.open(path) as src:
    win = rasterio.windows.from_bounds(BOX["west"], BOX["south"], BOX["east"], BOX["north"], src.transform)
    Z = src.read(1, window=win).astype(np.float64)
    T = src.window_transform(win)
rows, cols = np.mgrid[0:Z.shape[0], 0:Z.shape[1]]
lon = T.c + (cols + 0.5) * T.a
lat = T.f + (rows + 0.5) * T.e
Zs = ndi.gaussian_filter(Z, 1.0)
raised = Zs + np.maximum(0, Zs - RISE_FROM) * (STRETCH - 1)
# Lit from the north-west like the chart: up-slope toward the light is bright.
gy, gx = np.gradient(ndi.gaussian_filter(Z, 2.0))  # rows run south, columns east
shade = np.clip(-(gx + gy) / 30.0 * 1.5, -1, 1)  # >0 faces away from the light (south-east)

keep = raised - Zs > 10.0  # only what actually rises
tx, ty, _ = chart_xy(lat[keep], lon[keep], raised[keep])
# Far to near by where the ground really is: raising a point would also bring it nearer the
# camera (its axis tilts down), and the summits' own walls would then cover their slopes.
bx, by, depth = chart_xy(lat[keep], lon[keep], Zs[keep])
h, sh, lift = Zs[keep], shade[keep], (raised - Zs)[keep]
order = np.argsort(-depth)  # far to near
tx, ty, by, depth, h, sh, lift = tx[order], ty[order], by[order], depth[order], h[order], sh[order], lift[order]

x0, y0 = int(np.floor(tx.min())) - 40, int(np.floor(ty.min())) - 30
x1, y1 = int(np.ceil(tx.max())) + 40, int(np.ceil(by.max())) + 4
W, H = x1 - x0, y1 - y0
BAYER = np.array([[0, 32, 8, 40, 2, 34, 10, 42], [48, 16, 56, 24, 50, 18, 58, 26], [12, 44, 4, 36, 14, 46, 6, 38],
                  [60, 28, 52, 20, 62, 30, 54, 22], [3, 35, 11, 43, 1, 33, 9, 41], [51, 19, 59, 27, 49, 17, 57, 25],
                  [15, 47, 7, 39, 13, 45, 5, 37], [63, 31, 55, 23, 61, 29, 53, 21]]) / 64 + 1 / 128

# Each point paints a column from its raised top down to where the chart already has it: a wall
# that nearer points cover, except on the faces that face the camera. Painted far to near.
which = np.full((H, W), -1, np.int64)  # index of the point that owns each pixel
top = np.zeros((H, W), bool)
ix = np.round(tx).astype(int) - x0
iy = np.round(ty).astype(int) - y0
ib = np.round(by).astype(int) - y0
length = np.maximum(1, ib - iy + 1)
k = np.repeat(np.arange(len(ix)), length)
offs = np.arange(k.size) - np.repeat(np.cumsum(length) - length, length)
for dx in (0, 1):  # two pixels wide: 30 m samples are 1.6 chart pixels apart
    xs, ys = ix[k] + dx, iy[k] + offs
    ok = (xs >= 0) & (xs < W) & (ys >= 0) & (ys < H)
    # numpy keeps the last write for repeated indices, so nearer points win.
    flat = ys[ok] * W + xs[ok]
    w = which.ravel(); w[flat] = k[ok]
    t = top.ravel(); t[flat] = offs[ok] == 0

# A pixel is "surface" if it is a point's own top, "face" if it is a wall below one.
mask = which >= 0
idx = np.where(mask, which, 0)
yy, xx = np.mgrid[0:H, 0:W]
bayer = BAYER[(yy + y0) % 8, (xx + x0) % 8]
pdepth = np.where(mask, depth[idx], np.inf)
# Outline: the top edge of the layer, and wherever a nearer ridge stands in front of a farther one.
above = np.vstack([np.full((1, W), np.inf), pdepth[:-1]])
# Only where the ground stands well up: the low fringe melts into the chart with no line.
outline = mask & (lift[idx] > 80) & ((~np.vstack([np.zeros((1, W), bool), mask[:-1]])) | (above - pdepth > 900))

THEMES = {
    "summer-light": dict(stops=[(0, (150, 162, 112)), (1500, (120, 146, 98)), (1750, (98, 128, 88)), (2000, (128, 136, 108)), (2300, (150, 140, 132)), (2600, (176, 168, 170)), (2750, (238, 236, 232))],
                         dark=(58, 48, 60), lit=(250, 244, 226), edge=(60, 44, 34), ink=(60, 44, 34), halo=(240, 232, 212)),
    "summer-dark": dict(stops=[(0, (44, 54, 52)), (1500, (38, 52, 50)), (1750, (34, 48, 48)), (2000, (44, 50, 58)), (2300, (56, 58, 74)), (2550, (84, 86, 110)), (2750, (150, 154, 188))],
                        dark=(14, 14, 24), lit=(96, 96, 124), edge=(8, 8, 14), ink=(226, 214, 196), halo=(22, 24, 36)),
    "winter-light": dict(stops=[(0, (236, 241, 246)), (1700, (242, 246, 250)), (2200, (248, 250, 253)), (2600, (255, 255, 255))],
                         dark=(132, 156, 192), lit=(255, 255, 255), edge=(40, 60, 88), ink=(40, 60, 88), halo=(236, 242, 248)),
    "winter-dark": dict(stops=[(0, (46, 62, 88)), (1700, (52, 70, 98)), (2200, (66, 86, 118)), (2450, (110, 134, 170)), (2750, (176, 198, 228))],
                        dark=(14, 22, 40), lit=(150, 176, 210), edge=(4, 8, 16), ink=(214, 228, 244), halo=(24, 34, 54)),
}

# A 3 x 5 pixel font, capitals and digits, as the chart's.
GL = {"0": "111101101101111", "1": "010110010010111", "2": "111001111100111", "3": "111001111001111", "4": "101101111001001",
      "5": "111100111001111", "6": "111100111101111", "7": "111001010010010", "8": "111101111101111", "9": "111101111001111",
      "m": "000000111111101", "A": "010101111101101", "B": "110101110101110", "D": "110101101101110", "E": "111100110100111",
      "H": "101101111101101", "I": "111010010010111", "K": "101101110101101", "L": "100100100100111", "M": "101111111101101",
      "N": "101111111111101", "O": "111101101101111", "P": "111101111100100", "R": "110101110101101", "S": "111100111001111",
      "T": "111010010010010", "U": "101101101101111"}
def text(u, y, x, s, col, halo):
    pts = [(y + p // 3, x + n * 4 + p % 3) for n, ch in enumerate(s) if ch != " " for p, bit in enumerate(GL[ch]) if bit == "1"]
    for py, px in pts: u[max(py - 1, 0):py + 2, max(px - 1, 0):px + 2] = (*halo, 255)
    for py, px in pts:
        if 0 <= py < u.shape[0] and 0 <= px < u.shape[1]: u[py, px] = (*col, 255)

def bake(name, t):
    u = np.zeros((H, W, 4), np.uint8)
    hh, s = h[idx], sh[idx]
    jitter = (bayer - 0.5) * 60
    col = np.zeros((H, W, 3), np.uint8); col[:] = t["stops"][0][1]
    for lv, c in t["stops"][1:]: col[hh + jitter >= lv] = c
    surf = mask & top
    col[surf & (bayer < np.clip(s - 0.05, 0, 1) * 0.55)] = t["dark"]
    col[surf & (bayer < np.clip(-s - 0.05, 0, 1) * 0.45)] = t["lit"]
    face = mask & ~top
    # The raised faces: the colour of their ground, half in shade, so the stand-up reads.
    col[face & (bayer < 0.5)] = t["dark"]
    col[outline] = t["edge"]
    u[mask, :3] = col[mask]; u[mask, 3] = 255
    img = Image.fromarray(u, "RGBA")
    img.save(f"{EDGE}/skyline-{name}.webp", lossless=True)
    img.resize((W // 2, H // 2), Image.NEAREST).save(f"{EDGE}/skyline-{name}-half.webp", lossless=True)
    print(name, W, H)

def summits():
    """Each named summit's raised top in chart pixels, and its real height, for edge.js's labels."""
    out = []
    for label, la, lo in PEAKS:
        r, c = rasterio.transform.rowcol(T, lo, la)
        r0, c0 = max(int(r) - 10, 0), max(int(c) - 10, 0)  # the highest point within 300 m
        sub = Z[r0:int(r) + 11, c0:int(c) + 11]; dr, dc = np.unravel_index(np.argmax(sub), sub.shape)
        la2, lo2, top_h = T.f + (r0 + dr + 0.5) * T.e, T.c + (c0 + dc + 0.5) * T.a, Zs[r0 + dr, c0 + dc]
        sx, sy, _ = chart_xy(np.array([la2]), np.array([lo2]), np.array([top_h + max(0, top_h - RISE_FROM) * (STRETCH - 1)]))
        out.append({"name": label.title(), "x": round(float(sx[0]), 1), "y": round(float(sy[0]), 1), "m": int(round(Z[r0 + dr, c0 + dc]))})
    return out

for name, t in THEMES.items():
    bake(name, t)
meta["skyline"] = {"x": x0, "y": y0, "width": W, "height": H, "stretch": STRETCH, "riseFrom": RISE_FROM, "peaks": summits()}
json.dump(meta, open(f"{EDGE}/edges.json", "w"))
print("skyline at", x0, y0, W, H)
