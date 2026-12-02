"""Pure geometry and matching helpers (no D-Bus), unit-tested in test_geometry.py."""
import re

_KWIN_SUFFIX_RE = re.compile(r"\s+<\d+>$")


def round_rect(rect):
    """KWin QRectF (logical px, may be fractional) -> integer {x, y, width, height}."""
    left = round(rect["x"])
    top = round(rect["y"])
    return {"x": left, "y": top,
            "width": round(rect["x"] + rect["width"]) - left,
            "height": round(rect["y"] + rect["height"]) - top}


def contains(bounds, x, y):
    return (bounds["x"] <= x < bounds["x"] + bounds["width"]
            and bounds["y"] <= y < bounds["y"] + bounds["height"])


def intersects(a, b):
    return (a["x"] < b["x"] + b["width"] and b["x"] < a["x"] + a["width"]
            and a["y"] < b["y"] + b["height"] and b["y"] < a["y"] + a["height"])


def to_screen_point(bounds, x, y):
    """Window-relative logical point -> global point, like WindowCatalog.ToScreenPoint."""
    px = bounds["x"] + round(x)
    py = bounds["y"] + round(y)
    if not contains(bounds, px, py):
        raise ValueError("As coordenadas estão fora da janela.")
    return px, py


def scroll_steps(delta):
    """Wheel delta (120 per notch, positive = down/right) -> discrete steps, magnitude clamped
    to 120..1200 like InputController.Scroll; 0 means no scrolling on that axis."""
    if delta == 0:
        return 0
    magnitude = min(max(abs(delta), 120), 1200)
    return (1 if delta > 0 else -1) * (magnitude // 120)


def drag_path(start, end, steps=16):
    """Intermediate points from start to end (inclusive of end), truncating like C# (int)."""
    (x0, y0), (x1, y1) = start, end
    return [(x0 + int((x1 - x0) * i / steps), y0 + int((y1 - y0) * i / steps)) for i in range(1, steps + 1)]


def normalize_title(title):
    """Collapses whitespace and drops KWin's ' <2>' duplicate-caption suffix."""
    return _KWIN_SUFFIX_RE.sub("", " ".join((title or "").split()))


def desktop_extent(screens):
    """Bounding box of all outputs in logical px: (x, y, width, height)."""
    if not screens:
        raise RuntimeError("O KWin não informou nenhuma tela.")
    left = min(s["geometry"]["x"] for s in screens)
    top = min(s["geometry"]["y"] for s in screens)
    right = max(s["geometry"]["x"] + s["geometry"]["width"] for s in screens)
    bottom = max(s["geometry"]["y"] + s["geometry"]["height"] for s in screens)
    return left, top, right - left, bottom - top


def capture_plan(bounds, extent, image_size, max_width):
    """Where to cut a window out of a full-desktop capture.

    Returns (src_x, src_y, src_w, src_h, dst_x, dst_y, factor, out_w, out_h):
    the source rectangle in image pixels (clipped to the image), its offset in the
    bounds-sized canvas (logical px), the image px per logical px and the final size.
    """
    ex, ey, ew, eh = extent
    image_w, image_h = image_size
    factor = image_w / ew
    left = max(bounds["x"], ex)
    top = max(bounds["y"], ey)
    right = min(bounds["x"] + bounds["width"], ex + ew)
    bottom = min(bounds["y"] + bounds["height"], ey + eh)
    src_x = min(max(round((left - ex) * factor), 0), image_w)
    src_y = min(max(round((top - ey) * factor), 0), image_h)
    src_w = max(min(round((right - ex) * factor), image_w) - src_x, 0)
    src_h = max(min(round((bottom - ey) * factor), image_h) - src_y, 0)
    scale = min(1.0, max_width / bounds["width"])
    out_w = max(1, round(bounds["width"] * scale))
    out_h = max(1, round(bounds["height"] * scale))
    return src_x, src_y, src_w, src_h, left - bounds["x"], top - bounds["y"], factor, out_w, out_h
