"""Bake the relief chart that fills the undrawn area around Tiny Bend's map, in all four themes.

The drawing covers two islands (town and Mt. Bachelor) and stops at stepped tile edges. Around
and between them the page shows a pixel-art relief chart of the real ground, seen through the
map's camera, and the drawing's rim dissolves into it. Per theme it writes:

  under-relief-<theme>.png  drawn beneath the tiles: height tints, shading, contours, heights
  over-relief-<theme>.png   drawn over the tiles: the trimmed tile steps and the dithered rim

Themes: summer-light, summer-dark, winter-light, winter-dark (the site's four). Winter is the
fresh storm the winter map shows: snow on everything, tinted by height and shade.
Both layers cover the box in <geo>/box.json (1 px per 64 map px, half the map's size past it on
every side), made by look/edges_geo.py. Then make lossless WebPs and the phones' half copies.

  uv run --with numpy --with scipy --with pillow python look/chart.py <tiles-root> <geo> <out>
"""
import json, os, sys
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from edges_asm import region

TILES, GEO, OUT = sys.argv[1:4]
os.makedirs(OUT, exist_ok=True)
box = json.load(open(f"{GEO}/box.json"))
S, PX, PY, W, H = box["scale"], box["padX"], box["padY"], box["width"], box["height"]
mw, mh = W - 2 * PX, H - 2 * PY

# ---- where the drawing is ----
src = np.zeros((H, W, 4), np.uint8)
src[PY:PY + mh, PX:PX + mw] = np.asarray(region(3, 0, 0, mw, mh, root=TILES))
A = src[..., 3]
# Trim the stepped tile edge to a smooth outline: blur the drawn area and keep its solid middle.
M = ndi.binary_opening((A > 128) & (ndi.gaussian_filter((A > 128).astype(float), 12) > 0.6), iterations=2)
M = ndi.binary_fill_holes(M)
trimmed = ndi.binary_dilation(A > 0, iterations=1) & ~M  # tile pixels outside the outline: covered by the chart
din = ndi.distance_transform_edt(M)
dout = ndi.distance_transform_edt(~M)

# ---- the ground ----
Z = np.load(f"{GEO}/z.npy").astype(np.float64)
LL = np.load(f"{GEO}/latlon.npy")
Zs = ndi.gaussian_filter(Z, 1.0)
yy, xx = np.mgrid[0:H, 0:W]
BAYER = np.array([[0, 32, 8, 40, 2, 34, 10, 42], [48, 16, 56, 24, 50, 18, 58, 26], [12, 44, 4, 36, 14, 46, 6, 38],
                  [60, 28, 52, 20, 62, 30, 54, 22], [3, 35, 11, 43, 1, 33, 9, 41], [51, 19, 59, 27, 49, 17, 57, 25],
                  [15, 47, 7, 39, 13, 45, 5, 37], [63, 31, 55, 23, 61, 29, 53, 21]]) / 64 + 1 / 128
bayer = BAYER[yy % 8, xx % 8]
dith = lambda a: a > bayer
# Shading, lit from the north-west (up-left on screen), from the smoothed heights.
gy, gx = np.gradient(ndi.gaussian_filter(Z, 2.5))
slope = (gx + gy) / 18.75  # rise per metre of chart pixel, toward the light is negative
shade = np.clip(slope * 1.5, -1, 1)

def mix(c1, c2, t):
    return tuple(int(round(c1[i] + (c2[i] - c1[i]) * t)) for i in range(3))

def iso(field, lv):
    s = field > lv
    e = np.zeros_like(s)
    e[:, 1:] |= s[:, 1:] & ~s[:, :-1]; e[:, :-1] |= s[:, :-1] & ~s[:, 1:]
    e[1:] |= s[1:] & ~s[:-1]; e[:-1] |= s[:-1] & ~s[1:]
    return e & s  # one pixel wide, on the high side

# A 3 x 5 pixel font for heights and the graticule.
GL = {"0": "111101101101111", "1": "010110010010111", "2": "111001111100111", "3": "111001111001111", "4": "101101111001001",
      "5": "111100111001111", "6": "111100111101111", "7": "111001010010010", "8": "111101111101111", "9": "111101111001111",
      "°": "010101010000000", "'": "010010000000000", "N": "101111111111101", "W": "101101111111101", "m": "000000111111101"}
def text(u, y, x, s, col, halo=None):
    for n, ch in enumerate(s):
        if ch == " ": continue
        for p, bit in enumerate(GL[ch]):
            y0, x0 = y + p // 3, x + n * 4 + p % 3
            if bit == "1" and 0 <= y0 < H and 0 <= x0 < W:
                if halo is not None:
                    u[max(y0 - 1, 0):y0 + 2, max(x0 - 1, 0):x0 + 2, :3] = np.where(u[max(y0 - 1, 0):y0 + 2, max(x0 - 1, 0):x0 + 2, :3] == col, col, halo)
    for n, ch in enumerate(s):
        if ch == " ": continue
        for p, bit in enumerate(GL[ch]):
            y0, x0 = y + p // 3, x + n * 4 + p % 3
            if bit == "1" and 0 <= y0 < H and 0 <= x0 < W: u[y0, x0] = (*col, 255)

def peaks(win=160, min_prom=180):
    """Summits: the highest point in a wide window that stands well above its surroundings."""
    mx = ndi.maximum_filter(Zs, size=win)
    mn = ndi.minimum_filter(Zs, size=win)
    cand = (Zs == mx) & (mx - mn >= min_prom) & ~ndi.binary_dilation(M, iterations=8)
    out = []
    for y, x in sorted(zip(*np.nonzero(cand)), key=lambda p: -Zs[p]):
        if any((y - a) ** 2 + (x - b) ** 2 < (win * 0.55) ** 2 for a, b in out): continue
        if 12 < y < H - 14 and 12 < x < W - 40: out.append((y, x))
    return out
PEAKS = peaks()

# Heights (m) and colours, low to high. Light summer runs from sage desert east of town, through
# ponderosa and fir, to bare cinder and the Sisters' summer snow; winter is a fresh storm everywhere.
THEMES = {
    "summer-light": dict(
        stops=[(0, (214, 198, 156)), (1000, (205, 190, 146)), (1150, (184, 180, 132)), (1300, (150, 162, 112)), (1500, (120, 146, 98)),
               (1750, (98, 128, 88)), (2000, (128, 136, 108)), (2300, (150, 140, 132)), (2600, (176, 168, 170)), (2850, (238, 236, 232))],
        dark=(58, 48, 60), lit=(250, 244, 226), line=(112, 86, 60), index=(84, 60, 40), ink=(60, 44, 34), halo=None, grat=(120, 104, 90)),
    "summer-dark": dict(
        stops=[(0, (52, 50, 56)), (1000, (54, 52, 58)), (1150, (50, 54, 56)), (1300, (44, 54, 52)), (1500, (38, 52, 50)),
               (1750, (34, 48, 48)), (2000, (44, 50, 58)), (2300, (56, 58, 74)), (2600, (70, 72, 92)), (2850, (122, 126, 160))],
        dark=(14, 14, 24), lit=(96, 96, 124), line=(96, 92, 112), index=(130, 120, 140), ink=(226, 214, 196), halo=None, grat=(96, 98, 120)),
    "winter-light": dict(
        stops=[(0, (226, 232, 238)), (1000, (230, 236, 242)), (1300, (236, 241, 246)), (1700, (242, 246, 250)), (2200, (248, 250, 253)), (2600, (255, 255, 255))],
        dark=(132, 156, 192), lit=(255, 255, 255), line=(150, 172, 200), index=(102, 128, 164), ink=(40, 60, 88), halo=None, grat=(146, 166, 192)),
    "winter-dark": dict(
        stops=[(0, (40, 54, 78)), (1000, (42, 57, 82)), (1300, (46, 62, 88)), (1700, (52, 70, 98)), (2200, (60, 80, 110)), (2600, (76, 98, 132))],
        dark=(14, 22, 40), lit=(150, 176, 210), line=(70, 92, 124), index=(108, 132, 168), ink=(214, 228, 244), halo=None, grat=(64, 84, 116)),
}

def graticule(u, step, col):
    lat, lon = LL[0], LL[1]
    a = np.floor(lat / step); b = np.floor(lon / step)
    e = np.zeros((H, W), bool)
    e[:, 1:] |= a[:, 1:] != a[:, :-1]; e[1:] |= a[1:] != a[:-1]
    e[:, 1:] |= b[:, 1:] != b[:, :-1]; e[1:] |= b[1:] != b[:-1]
    e &= ~ndi.binary_dilation(M, iterations=4)
    u[e & ((xx + yy) % 4 < 2), :3] = col
    def dm(v):
        d, m = int(v), int(round((v - int(v)) * 60))
        return (d + 1, 0) if m == 60 else (d, m)
    for j in range(40, H - 40):  # latitude labels along the left side
        if a[j, 30] != a[j - 1, 30]:
            d, m = dm(max(a[j, 30], a[j - 1, 30]) * step); text(u, j + 3, 30, f"{d}°{m:02d}'N", col)
    for i in range(40, W - 60):  # longitude labels along the top
        if b[30, i] != b[30, i - 1]:
            d, m = dm(-max(b[30, i], b[30, i - 1]) * step); text(u, 30, i + 3, f"{d}°{m:02d}'W", col)

def bake(name, t):
    u = np.zeros((H, W, 4), np.uint8); u[..., 3] = 255
    stops = t["stops"]
    u[..., :3] = stops[0][1]
    jitter = (bayer - 0.5) * 60  # dithered band edges, 60 m wide
    for lv, col in stops[1:]:
        u[Zs + jitter >= lv, :3] = col
    # Shade and light, dithered to at most half cover.
    u[dith(np.clip(shade - 0.05, 0, 1) * 0.55), :3] = t["dark"]
    u[dith(np.clip(-shade - 0.05, 0, 1) * 0.45), :3] = t["lit"]
    # Contours: every 100 m dotted, every 500 m solid.
    for lv in range(700, 3200, 100):
        e = iso(Zs, lv)
        if lv % 500: u[e & (((xx + yy) // 2) % 3 != 0), :3] = t["line"]
        else: u[e, :3] = t["index"]
    graticule(u, 1 / 12, t["grat"])
    for y, x in PEAKS:  # summit dots and heights in metres
        u[y - 1:y + 2, x - 1:x + 2, :3] = t["ink"]
        text(u, y - 2, x + 4, str(int(round(Z[y, x]))), t["ink"])
    # The rim: the chart shows through the drawing's edge, thinning over 10 px, and covers the tile steps.
    o = np.zeros((H, W, 4), np.uint8)
    rim = M & dith(np.clip(1 - (din - 0.5) / 14, 0, 1) ** 1.2)
    o[rim | trimmed] = u[rim | trimmed]
    Image.fromarray(u, "RGBA").convert("RGB").save(f"{OUT}/under-relief-{name}.png", optimize=True)
    Image.fromarray(o, "RGBA").save(f"{OUT}/over-relief-{name}.png", optimize=True)
    print(name, file=sys.stderr)

for name, t in THEMES.items():
    bake(name, t)
json.dump({"scale": S, "padX": PX, "padY": PY, "width": W, "height": H, "peaks": len(PEAKS)}, open(f"{OUT}/edges.json", "w"))
print("peaks", len(PEAKS), file=sys.stderr)
