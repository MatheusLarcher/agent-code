"""Window screenshot on Plasma Wayland: a full-desktop capture by Spectacle, cropped to the
window frame (the same bounds used for coordinates) and scaled down to maxWidth.

Wayland gives no per-window pixels to ordinary clients, so an occluded window is raised
first; the image therefore shows exactly what is on screen inside the frame.
"""
import base64
import itertools
import os
import subprocess

import gi

gi.require_version("GdkPixbuf", "2.0")
from gi.repository import GdkPixbuf, GLib  # noqa: E402

import bus  # noqa: E402
import geometry  # noqa: E402
import kwin  # noqa: E402
import windows  # noqa: E402

SPECTACLE_TIMEOUT_S = 20
_counter = itertools.count(1)


def _occluded(state, window):
    rect = geometry.round_rect(window["frame"])
    above = False
    for other in state["windows"]:  # bottom to top
        if other["id"] == window["id"]:
            above = True
            continue
        if above and other["visible"] and not other["skip"] and geometry.intersects(rect, geometry.round_rect(other["frame"])):
            return True
    return False


def _spectacle(path):
    try:
        completed = subprocess.run(
            ["spectacle", "-b", "-n", "-f", "-o", path],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
            timeout=SPECTACLE_TIMEOUT_S, check=False)
    except FileNotFoundError:
        raise RuntimeError("O Spectacle não está instalado; instale o pacote spectacle para capturar janelas.") from None
    except subprocess.TimeoutExpired:
        raise RuntimeError(f"O Spectacle não terminou a captura em {SPECTACLE_TIMEOUT_S} s.") from None
    if completed.returncode != 0 or not os.path.exists(path):
        detail = completed.stderr.decode("utf-8", "replace").strip().splitlines()[-1:] or [""]
        raise RuntimeError(f"O Spectacle não conseguiu capturar a tela. {detail[0]}".strip())


def _crop(image, rect, extent, max_width):
    src_x, src_y, src_w, src_h, dst_x, dst_y, _factor, out_w, out_h = geometry.capture_plan(
        rect, extent, (image.get_width(), image.get_height()), max_width)
    canvas = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, image.get_has_alpha(), 8, out_w, out_h)
    canvas.fill(0x000000FF)
    if src_w > 0 and src_h > 0:
        scale = out_w / rect["width"]  # output px per logical px
        left = min(round(dst_x * scale), out_w - 1)
        top = min(round(dst_y * scale), out_h - 1)
        width = max(1, min(round(src_w / _factor * scale), out_w - left))
        height = max(1, min(round(src_h / _factor * scale), out_h - top))
        part = image.new_subpixbuf(src_x, src_y, src_w, src_h).scale_simple(
            width, height, GdkPixbuf.InterpType.BILINEAR)
        part.copy_area(0, 0, width, height, canvas, left, top)
    return canvas


def screenshot(state_dir, window_id, max_width=1600):
    state = kwin.state()
    window = windows.find(state, window_id)
    if window["minimized"]:
        raise RuntimeError("A janela está minimizada; ative-a com activate_window antes de capturar.")
    rect = windows.bounds(window)
    if not window["visible"] or _occluded(state, window):
        if not kwin.activate(window_id):
            raise ValueError(windows.MISSING)
        bus.pump(0.25)  # let the compositor repaint the raised window
        state = kwin.state()
        rect = windows.bounds(windows.find(state, window_id))
    extent = geometry.desktop_extent(state["screens"])
    folder = os.path.join(state_dir, "shots")
    os.makedirs(folder, mode=0o700, exist_ok=True)
    path = os.path.join(folder, f"shot-{os.getpid()}-{next(_counter)}.png")
    try:
        _spectacle(path)
        try:
            image = GdkPixbuf.Pixbuf.new_from_file(path)
        except GLib.Error as error:
            raise RuntimeError(f"Não foi possível ler a captura do Spectacle: {error.message}") from None
        canvas = _crop(image, rect, extent, max_width)
        ok, data = canvas.save_to_bufferv("png", [], [])
        if not ok:
            raise RuntimeError("Não foi possível codificar a captura em PNG.")
    finally:
        try:
            os.unlink(path)
        except OSError:
            pass
    return {"data": base64.b64encode(data).decode("ascii"), "width": canvas.get_width(), "height": canvas.get_height()}
