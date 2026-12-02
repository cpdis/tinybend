"""Builds a downscaled overview of a drawn map from the areas on the tinybend Volume, and
full-resolution crops around chosen areas' joins. Runs on CPU next to the data, so the
9,472 px area pictures never leave Modal. Writes nothing to the Volume.

    modal run -m modal_app.overview --version winter-v1 --width 4096 --joins v1_city_c3_r0,v1_city_c3_r2
"""
import modal

app = modal.App("tinybend-overview")
image = modal.Image.debian_slim().pip_install("pillow", "numpy")
volume = modal.Volume.from_name("tinybend")


@app.function(image=image, volumes={"/vol": volume}, cpu=4, memory=32768, timeout=3600)
def build(version: str, width: int, joins: list[str]) -> dict:
    import io
    import json
    from pathlib import Path

    from PIL import Image

    Image.MAX_IMAGE_PIXELS = None
    areas = Path("/vol/areas")
    # Only areas drawn so far, so a run that stopped part way can still be looked at.
    order = [n for n in json.loads((areas / f"map-{version}.order.json").read_text()) if (areas / f"{n}.json").exists()]
    meta = {n: json.loads((areas / f"{n}.json").read_text()) for n in order}
    out: dict = {"areas": len(order)}

    # One panel per box, both at one scale, side by side with a gap (as the render overview).
    boxes = {}
    for n, m in meta.items():
        box = n.split("_")[1]
        x0, y0, x1, y1 = boxes.get(box, (m["x"], m["y"], m["x"] + m["size"], m["y"] + m["size"]))
        boxes[box] = (min(x0, m["x"]), min(y0, m["y"]), max(x1, m["x"] + m["size"]), max(y1, m["y"] + m["size"]))
    gap = 48
    k = (width - gap * (len(boxes) - 1)) / sum(b[2] - b[0] for b in boxes.values())
    height = int(max(b[3] - b[1] for b in boxes.values()) * k) + 1
    canvas = Image.new("RGB", (width, height), (42, 42, 42))
    left = 0
    offsets = {}
    for box in ["city", "bachelor"]:
        if box in boxes:
            offsets[box] = left
            left += int((boxes[box][2] - boxes[box][0]) * k) + gap
    # Paste in drawing order: a later area is pinned to the earlier ones, so it wins its overlaps.
    for n in order:
        m, box = meta[n], n.split("_")[1]
        size = max(1, round(m["size"] * k))
        small = Image.open(areas / f"{n}.png").convert("RGB").resize((size, size), Image.LANCZOS)
        canvas.paste(small, (offsets[box] + round((m["x"] - boxes[box][0]) * k), round((m["y"] - boxes[box][1]) * k)))
    # Keep only ground that has a shot: an area's drawing runs on past the map's edge, where
    # its render was filled in, so the shot grid is the true outline of the map.
    import re
    shot = 2048
    keep = Image.new("L", (width, height), 0)
    for p in Path(f"/vol/renders/{meta[order[0]].get('renders', 'bend')}").iterdir():
        mm = re.fullmatch(r"c(-?\d+)_r(-?\d+)\.png", p.name)
        if not mm:
            continue
        sx, sy = int(mm[1]) * shot, int(mm[2]) * shot
        box = min(boxes, key=lambda b: abs((boxes[b][0] + boxes[b][2]) / 2 - sx) + abs((boxes[b][1] + boxes[b][3]) / 2 - sy))
        x0 = offsets[box] + round((sx - boxes[box][0]) * k)
        y0 = round((sy - boxes[box][1]) * k)
        keep.paste(255, (x0, y0, x0 + round(shot * k) + 1, y0 + round(shot * k) + 1))
    canvas = Image.composite(canvas, Image.new("RGB", canvas.size, (42, 42, 42)), keep)
    buf = io.BytesIO()
    canvas.save(buf, "WEBP", quality=78)
    out["overview"] = buf.getvalue()
    out["scale"] = k

    # Join crops: for each named area, the 2,048 px square centred on the middle of each edge it
    # shares with an earlier area, from the drawing (left) and its render (right).
    crops = {}
    for n in joins:
        m = meta[n]
        for p in [q for q in (m.get("pinned_to") or "").split(",") if q]:
            pm = meta[p]
            # Overlap rectangle of the two areas.
            ox0, oy0 = max(m["x"], pm["x"]), max(m["y"], pm["y"])
            ox1, oy1 = min(m["x"] + m["size"], pm["x"] + pm["size"]), min(m["y"] + m["size"], pm["y"] + pm["size"])
            if ox1 <= ox0 or oy1 <= oy0:
                continue
            cx, cy = (ox0 + ox1) // 2, (oy0 + oy1) // 2
            half = 1024
            box = (cx - half - m["x"], cy - half - m["y"], cx + half - m["x"], cy + half - m["y"])
            box = tuple(max(0, min(m["size"], v)) for v in box)
            drawn = Image.open(areas / f"{n}.png").convert("RGB").crop(box)
            render = Image.open(areas / f"{n}.render.png").convert("RGB").crop(box)
            pair = Image.new("RGB", (drawn.width * 2 + 16, drawn.height), (20, 20, 20))
            pair.paste(drawn, (0, 0))
            pair.paste(render, (drawn.width + 16, 0))
            b = io.BytesIO()
            pair.save(b, "WEBP", quality=82)
            crops[f"{n}__{p}"] = b.getvalue()
    out["crops"] = crops
    return out


@app.local_entrypoint()
def main(version: str = "v1", width: int = 4096, joins: str = "", outdir: str = "."):
    from pathlib import Path

    result = build.remote(version, width, [j for j in joins.split(",") if j])
    Path(outdir).mkdir(parents=True, exist_ok=True)
    Path(outdir, f"{version}-overview.webp").write_bytes(result["overview"])
    for name, data in result["crops"].items():
        Path(outdir, f"join-{name}.webp").write_bytes(data)
    print(f"{result['areas']} areas, scale {result['scale']:.4f}; {len(result['crops'])} join crops")
