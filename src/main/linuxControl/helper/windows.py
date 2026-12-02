"""Window catalog and input target (WindowCatalog.cs + InputTarget.cs) on top of KWin.

Ids are KWin internalIds ("{uuid}"); bounds are the frame geometry in logical px.
A Qt window blocked by a modal dialog keeps receiving focus on Wayland but drops the
input, so input goes to the modal transient child, and the active window is verified
before anything is sent.
"""
import os

import bus
import geometry
import kwin

MAX_MODAL_DEPTH = 5
MISSING = "A janela não existe mais; liste as janelas novamente."


class InputError(RuntimeError):
    pass


def _process(pid):
    name, path = "unknown", None
    try:
        with open(f"/proc/{int(pid)}/comm", encoding="utf-8", errors="replace") as handle:
            name = handle.read().strip() or name
    except (OSError, ValueError):
        pass
    try:
        path = os.readlink(f"/proc/{int(pid)}/exe")
    except (OSError, ValueError):
        path = None
    return name, path


def is_listed(window):
    if window["skip"] or not (window["normalWindow"] or window["dialog"]):
        return False
    if not window["title"].strip():
        return False
    bounds = geometry.round_rect(window["frame"])
    return bounds["width"] >= 2 and bounds["height"] >= 2


def describe(window):
    name, path = _process(window["pid"])
    return {
        "id": window["id"],
        "title": window["title"].strip(),
        "processId": int(window["pid"] or 0),
        "processName": name,
        "executablePath": path,
        "isMinimized": bool(window["minimized"]),
        "bounds": geometry.round_rect(window["frame"]),
    }


def list_windows(state=None):
    state = state or kwin.state()
    entries = [describe(window) for window in state["windows"] if is_listed(window)]
    entries.sort(key=lambda entry: (entry["processName"].lower(), entry["title"].lower()))
    return entries


def find(state, window_id):
    for window in state["windows"]:
        if window["id"] == window_id:
            return window
    raise ValueError(MISSING)


def bounds(window):
    rect = geometry.round_rect(window["frame"])
    if rect["width"] <= 0 or rect["height"] <= 0:
        raise RuntimeError("Não foi possível ler o tamanho da janela.")
    return rect


def to_screen_point(window_id, x, y, state=None):
    window = find(state or kwin.state(), window_id)
    return geometry.to_screen_point(bounds(window), x, y)


def title(window):
    text = (window or {}).get("title", "").strip()
    return text or "sem título"


def _modal_child(state, owner):
    for window in reversed(state["windows"]):  # topmost first
        if (window["transientFor"] == owner["id"] and window["modal"] and not window["minimized"]
                and window["pid"] == owner["pid"]):
            return window
    return None


def resolve(state, window_id):
    """The window that really receives input: the requested one or its innermost modal."""
    current = find(state, window_id)
    for _ in range(MAX_MODAL_DEPTH):
        child = _modal_child(state, current)
        if child is None:
            break
        current = child
    return current


def disabled_error(modal):
    if modal is not None:
        return InputError(f"Janela desabilitada: o diálogo modal '{title(modal)}' (windowId {modal['id']}) está aberto.")
    return InputError("Janela desabilitada e nenhum diálogo modal identificável; liste as janelas com windows_list_windows.")


def activate_window(window_id):
    """activate_window: unminimizes and focuses exactly this window (no modal redirect)."""
    _activate_verified(window_id)
    return {"ok": True}


def _activate_verified(window_id):
    state = None
    for _ in range(3):
        if not kwin.activate(window_id):
            raise ValueError(MISSING)
        bus.pump(0.04)
        state = kwin.state()
        if state["active"] == window_id:
            return state
    raise InputError(
        f"O KWin recusou ativar a janela (alvo={window_id}, atual={state['active'] if state else None}); "
        "tente novamente com a sessão desbloqueada.")


def activate_for_keyboard(window_id):
    target = resolve(kwin.state(), window_id)
    _activate_verified(target["id"])
    return target["id"]


def activate_for_pointer(window_id, screen_points, inside_modal=None):
    """screen_points(state) -> [(x, y)] global points, computed after any redirect check."""
    state = kwin.state()
    target = resolve(state, window_id)
    if target["id"] != window_id:
        if inside_modal is not None and not inside_modal(target):
            raise disabled_error(target)
        target_bounds = bounds(target)
        if not all(geometry.contains(target_bounds, x, y) for x, y in screen_points(state)):
            raise InputError(
                f"Há um diálogo modal aberto ('{title(target)}', windowId {target['id']}); aja nele ou feche-o antes.")
    _activate_verified(target["id"])
    return target["id"]


def ensure_ready(target_id):
    """Re-check right before sending input when something ran after activation."""
    state = kwin.state()
    target = find(state, target_id)
    modal = _modal_child(state, target)
    if modal is not None:
        raise disabled_error(modal)
    if state["active"] != target_id:
        raise InputError(
            f"A entrada não foi enviada: a janela em primeiro plano (windowId {state['active']}) "
            f"não é o alvo (windowId {target_id}).")
    return state
