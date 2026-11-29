"""The plan for drawing the whole map: which areas, and which can be drawn at the same time.

Plain Python with no GPU or Modal code, so it can be tested and costed on a laptop.
An area is a dict with name, x, y and size, in map pixels.
"""

SHOT = 2048  # Shot size in the full render. Shot c{col}_r{row} covers x from col * SHOT.
AREA = 9472  # One area: 1,024 px plus eleven strides of 768 px. About 2.8 km.
OVERLAP = 1024  # Neighbouring areas share this much, and the later one is pinned to it.
# Each box grows in rings from its own seed area, so neither waits on the other and Bachelor
# doesn't start from an edge (PLAN.md, review decision 10). A seed is the corner of an area
# centred on a place, from groundProjector() in render/dem.js (map pixels, 2026-11-29):
# Mirror Pond and downtown for the city, West Village for Bachelor. A shot belongs to the box
# whose seed is nearest; the boxes are about 50 km of map pixels apart, so this never wavers.
ORIGINS = {
    "city": (-560 - 9472 // 2, -160 - 9472 // 2),
    "bachelor": (-90597 - 9472 // 2, 30524 - 9472 // 2),
}


def shots_under(x: int, y: int, size: int) -> list[tuple[int, int]]:
    """The (col, row) of every shot position an area touches."""
    return [(col, row) for row in range(y // SHOT, (y + size - 1) // SHOT + 1) for col in range(x // SHOT, (x + size - 1) // SHOT + 1)]


def overlap(a: dict, b: dict) -> bool:
    return a["x"] < b["x"] + b["size"] and b["x"] < a["x"] + a["size"] and a["y"] < b["y"] + b["size"] and b["y"] < a["y"] + a["size"]


def box_of(shot: tuple[int, int], origins: dict[str, tuple[int, int]]) -> str:
    """The box a shot belongs to: the one whose seed is nearest the shot's centre."""
    cx, cy = shot[0] * SHOT + SHOT // 2, shot[1] * SHOT + SHOT // 2
    return min(origins, key=lambda b: (origins[b][0] + AREA // 2 - cx) ** 2 + (origins[b][1] + AREA // 2 - cy) ** 2)


def grid(shots: set[tuple[int, int]], prefix: str = "v1", earlier: set[tuple[int, int]] | None = None, origins: dict[str, tuple[int, int]] = ORIGINS) -> list[dict]:
    """Every grid area that has at least one rendered shot under it, nearest its box's seed first.

    Each box has its own grid, laid out from its seed. Areas are named <prefix>_<box>_c<i>_r<j>,
    and ring is the area's distance from its seed in grid steps, so both seeds are ring 0.

    earlier is the shot set of a map already drawn on the same grid. An area is left out when
    that map drew all of it: every shot position under it is in earlier. An area the earlier
    map drew only in part, at its edge, stays in. It is drawn again under the new prefix,
    pinned to the part that exists.
    """
    step = AREA - OVERLAP
    areas = []
    for box, origin in origins.items():
        mine = {s for s in shots if box_of(s, origins) == box}
        if not mine:
            continue
        cols = [c * SHOT for c, _ in mine]
        rows = [r * SHOT for _, r in mine]
        for j in range((min(rows) - origin[1]) // step - 1, (max(rows) + SHOT - origin[1]) // step + 1):
            for i in range((min(cols) - origin[0]) // step - 1, (max(cols) + SHOT - origin[0]) // step + 1):
                x, y = origin[0] + i * step, origin[1] + j * step
                under = shots_under(x, y, AREA)
                if earlier is not None and all(shot in earlier for shot in under):
                    continue
                if any(shot in mine for shot in under):
                    areas.append({"name": f"{prefix}_{box}_c{i}_r{j}", "box": box, "x": x, "y": y, "size": AREA, "ring": max(abs(i), abs(j))})
    return sorted(areas, key=lambda a: (a["ring"], a["name"]))


def next_wave(pending: list[dict], limit: int) -> list[dict]:
    """The areas to draw now: taken in order, skipping any that overlaps one already taken.

    Two areas that overlap must not be drawn at the same time, because the later one has to
    be pinned to the earlier one's finished pixels.
    """
    wave = []
    for area in pending:
        if len(wave) < limit and not any(overlap(area, taken) for taken in wave):
            wave.append(area)
    return wave


def pins(area: dict, drawn: list[dict]) -> list[str]:
    """The finished areas this one overlaps, in the order they were drawn."""
    return [d["name"] for d in drawn if overlap(area, d)]
