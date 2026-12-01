"""Ground height for every pixel of the chart around the map, seen through the map's camera.

The chart (site/edge/) is 1 px per 64 map px over a box that runs half the map's size past it
on every side. Each chart pixel is a ray from the isometric camera (cities/bend.json). We find
where it meets the ground: start near town's height, look the ground up where the ray is, move
along the ray to that height, and repeat. Heights come from the Copernicus DEM GLO-30 (above the
EGM2008 geoid), plus the measured geoid offset to put them on the ellipsoid the camera uses.

Downloads the GLO-30 tiles it needs into render/dem/ (shared with render/dem.js, git-ignored).
Writes <out>/z.npy (metres above the geoid) and <out>/latlon.npy on the chart's grid.

  uv run --with numpy --with scipy --with rasterio python look/edges_geo.py <tiles.json> <out>
"""
import json, os, sys, urllib.request
import numpy as np
import rasterio
from rasterio.merge import merge
from scipy import ndimage as ndi

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
city = json.load(open(f"{ROOT}/cities/bend.json"))
layout = json.load(open(sys.argv[1]))
OUT = sys.argv[2]
os.makedirs(OUT, exist_ok=True)

S = 64  # map px per chart px
mw, mh = layout["width"] // S, layout["height"] // S
PX, PY = mw // 2, mh // 2
W, H = mw + 2 * PX, mh + 2 * PY

# ---- the camera (render/camera.js) ----
A, E2 = 6378137.0, 6.69437999014e-3
cam = city["camera"]
lat0, lon0, h0 = np.radians(cam["origin"]["lat"]), np.radians(cam["origin"]["lon"]), cam["origin"]["height"]
tilt, yaw, mpp, standoff = np.radians(cam["tiltDeg"]), np.radians(cam["yawDeg"]), cam["metresPerPixel"], cam["standoffMetres"]
GEOID = city["ground"]["geoidOffset"]  # ellipsoid height = DEM height + GEOID

def ecef(lat, lon, h):
    n = A / np.sqrt(1 - E2 * np.sin(lat) ** 2)
    return np.stack([(n + h) * np.cos(lat) * np.cos(lon), (n + h) * np.cos(lat) * np.sin(lon), (n * (1 - E2) + h) * np.sin(lat)], -1)

def geodetic(p):
    x, y, z = p[..., 0], p[..., 1], p[..., 2]
    b = A * np.sqrt(1 - E2); ep2 = (A * A - b * b) / (b * b)
    pp = np.hypot(x, y); th = np.arctan2(z * A, pp * b)
    phi = np.arctan2(z + ep2 * b * np.sin(th) ** 3, pp - E2 * A * np.cos(th) ** 3)
    n = A / np.sqrt(1 - E2 * np.sin(phi) ** 2)
    return phi, np.arctan2(y, x), pp / np.cos(phi) - n

east = np.array([-np.sin(lon0), np.cos(lon0), 0])
north = np.array([-np.sin(lat0) * np.cos(lon0), -np.sin(lat0) * np.sin(lon0), np.cos(lat0)])
up = np.array([np.cos(lat0) * np.cos(lon0), np.cos(lat0) * np.sin(lon0), np.sin(lat0)])
heading = east * np.sin(yaw) + north * np.cos(yaw)
right = east * np.cos(yaw) - north * np.sin(yaw)
forward = heading * np.cos(tilt) - up * np.sin(tilt)
image_up = heading * np.sin(tilt) + up * np.cos(tilt)
position = ecef(lat0, lon0, h0) - forward * standoff

def rays(r0, r1, c0=0, c1=W, step=1):
    jj, ii = np.mgrid[r0:r1:step, c0:c1:step].astype(np.float64)
    mx = (ii - PX + 0.5) * S + layout["x"]
    my = (jj - PY + 0.5) * S + layout["y"]
    return position + right * (mx[..., None] * mpp) - image_up * (my[..., None] * mpp)

def depth_at(base, h, depth):
    """Distance along the ray from `base` to where the ray is at ellipsoid height `h`."""
    for _ in range(4):
        _, _, hh = geodetic(base + forward * depth[..., None])
        depth = depth + (hh - h) / np.sin(tilt)
    return depth

# ---- which GLO-30 tiles: where the box's rays cross the lowest and highest ground ----
lats, lons = [], []
for h in (GEOID + 500, GEOID + 3200):
    base = rays(0, H, 0, W, 64)
    lat, lon, _ = geodetic(base + forward * depth_at(base, h, np.full(base.shape[:2], standoff))[..., None])
    lats += [np.degrees(lat).min(), np.degrees(lat).max()]; lons += [np.degrees(lon).min(), np.degrees(lon).max()]
names = [f"Copernicus_DSM_COG_10_N{la:02d}_00_W{-lo:03d}_00_DEM"
         for la in range(int(np.floor(min(lats))), int(np.floor(max(lats))) + 1)
         for lo in range(int(np.floor(min(lons))), int(np.floor(max(lons))) + 1)]
print(f"box lat {min(lats):.3f}..{max(lats):.3f} lon {min(lons):.3f}..{max(lons):.3f}: {len(names)} tiles", file=sys.stderr)
folder = f"{ROOT}/render/dem"
os.makedirs(folder, exist_ok=True)
paths = []
for name in names:
    path = f"{folder}/{name}.tif"
    if not os.path.exists(path):
        url = city["ground"]["demUrl"].replace("{name}", name)
        print("fetch", name, file=sys.stderr)
        urllib.request.urlretrieve(url, path + ".part"); os.replace(path + ".part", path)
    paths.append(path)

srcs = [rasterio.open(p) for p in paths]
mosaic, transform = merge(srcs)
dem = mosaic[0].astype(np.float32)
inv = ~transform

def ground(lat, lon):
    c, r = inv * (np.degrees(lon), np.degrees(lat))
    return ndi.map_coordinates(dem, [r - 0.5, c - 0.5], order=1, mode="nearest")

Z = np.zeros((H, W), np.float32); LL = np.zeros((2, H, W), np.float32)
for r0 in range(0, H, 256):
    r1 = min(r0 + 256, H)
    base = rays(r0, r1)
    depth = depth_at(base, np.full(base.shape[:2], GEOID + 1100.0), np.full(base.shape[:2], standoff))
    for _ in range(6):
        lat, lon, _ = geodetic(base + forward * depth[..., None])
        # Damped, so steep slopes (Bachelor's cone, the rims) settle instead of swinging.
        target = GEOID + ground(lat, lon)
        _, _, hh = geodetic(base + forward * depth[..., None])
        depth = depth + 0.7 * (hh - target) / np.sin(tilt)
    lat, lon, _ = geodetic(base + forward * depth[..., None])
    Z[r0:r1] = ground(lat, lon); LL[0, r0:r1] = np.degrees(lat); LL[1, r0:r1] = np.degrees(lon)
    print(r0, file=sys.stderr)
np.save(f"{OUT}/z.npy", Z); np.save(f"{OUT}/latlon.npy", LL)
json.dump({"scale": S, "padX": PX, "padY": PY, "width": W, "height": H}, open(f"{OUT}/box.json", "w"))
print(f"z {Z.min():.0f}..{Z.max():.0f} m", file=sys.stderr)
