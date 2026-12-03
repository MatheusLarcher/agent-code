"""Pointer and keyboard input (InputController.cs) through the RemoteDesktop portal.

Every command activates the real target first (windows.activate_for_*) and computes the
screen points only after activation, since unminimizing can move the window.
"""
import geometry
import keys
import kwin
import portal
import windows

TEXT_LIMIT = 100000
_BUTTONS = {"left": portal.BTN_LEFT, "l": portal.BTN_LEFT, "right": portal.BTN_RIGHT, "r": portal.BTN_RIGHT,
            "middle": portal.BTN_MIDDLE, "m": portal.BTN_MIDDLE}


def _acted(target):
    return {"ok": True, "targetWindowId": target}


def parse_button(name):
    code = _BUTTONS.get(str(name).lower())
    if code is None:
        raise ValueError("button deve ser left, right ou middle.")
    return code


def _points(window_id, coordinates, state=None):
    window = windows.find(state or kwin.state(), window_id)
    rect = windows.bounds(window)
    return [geometry.to_screen_point(rect, x, y) for x, y in coordinates]


def _activate_pointer(window_id, coordinates):
    _points(window_id, coordinates)  # validates before activating (coordinates outside the window)
    target = windows.activate_for_pointer(window_id, lambda state: _points(window_id, coordinates, state))
    return target, _points(window_id, coordinates)


def click_at(remote, point, button_code, count):
    remote.move(*point)
    for _ in range(count):
        remote.button(button_code, True)
        remote.button(button_code, False)


def click(remote, window_id, x, y, button="left", count=1):
    code = parse_button(button)
    target, points = _activate_pointer(window_id, [(x, y)])
    click_at(remote, points[0], code, count)
    return _acted(target)


def send_keysyms(remote, keysyms):
    for keysym in keysyms:
        remote.keysym(keysym, True)
        remote.keysym(keysym, False)


def send_chord(remote, keysyms):
    pressed = []
    try:
        for keysym in keysyms:
            remote.keysym(keysym, True)
            pressed.append(keysym)
    finally:
        for keysym in reversed(pressed):
            remote.keysym(keysym, False)


def type_text(remote, window_id, text):
    if len(text) > TEXT_LIMIT:
        raise ValueError(f"Texto excede o limite de {TEXT_LIMIT} caracteres.")
    keysyms = keys.text_keysyms(text)
    target = windows.activate_for_keyboard(window_id)
    send_keysyms(remote, keysyms)
    return _acted(target)


def press_key(remote, window_id, chord):
    keysyms = keys.parse_chord(chord)
    target = windows.activate_for_keyboard(window_id)
    send_chord(remote, keysyms)
    return _acted(target)


def scroll(remote, window_id, x, y, scroll_x, scroll_y):
    target, points = _activate_pointer(window_id, [(x, y)])
    remote.move(*points[0])
    vertical = geometry.scroll_steps(scroll_y)
    horizontal = geometry.scroll_steps(scroll_x)
    if vertical:
        remote.scroll_notches(portal.AXIS_VERTICAL, vertical)
    if horizontal:
        remote.scroll_notches(portal.AXIS_HORIZONTAL, horizontal)
    return _acted(target)


def drag(remote, window_id, from_x, from_y, to_x, to_y):
    target, (start, end) = _activate_pointer(window_id, [(from_x, from_y), (to_x, to_y)])
    remote.move(*start)
    remote.button(portal.BTN_LEFT, True)
    try:
        for point in geometry.drag_path(start, end):
            remote.move(*point)
    finally:
        remote.button(portal.BTN_LEFT, False)
    return _acted(target)
