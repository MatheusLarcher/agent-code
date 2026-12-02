"""Accessibility state and element actions (AutomationSession.cs + AutomationInvoke.cs) on AT-SPI.

Snapshots are kept per KWin window id for the life of the helper process, like the C#
session: an elementIndex is only reused while the element keeps its name, role and path.
"""
from gi.repository import GLib

import a11y
import bus
import inputs
import keys
import kwin
import portal
import textutil
import windows

MAX_SNAPSHOTS = 64
DOCUMENT_LIMIT = 8000
INVOKE_WAIT_S = 1.2
NO_SNAPSHOT = "Capture o estado de acessibilidade da janela antes de usar elementIndex."
BAD_INDEX = "elementIndex não pertence ao último estado capturado."
BLOCKED = "A janela do elemento está bloqueada por um diálogo modal; aja no diálogo primeiro."
NOT_RESPONDING = ("O botão não respondeu em 1,2 s e nenhum diálogo da janela apareceu; "
                  "o aplicativo pode estar ocupado. Observe a janela antes de repetir.")
BAD_SECONDARY = "Ação secundária inválida. Use invoke, expand, collapse, select, toggle, scroll_into_view ou focus."


class Cached:
    """An element found in a capture: its node, root and the KWin window that holds it."""
    __slots__ = ("node", "root", "window_id")

    def __init__(self, node, root, window_id):
        self.node, self.root, self.window_id = node, root, window_id


_snapshots = {}


def window_and_root(window_id, state=None):
    state = state or kwin.state()
    window = windows.find(state, window_id)
    return window, a11y.root_for(window)


def _visit(acc, depth, max_depth, max_elements, elements, lines, root, window_id, origin):
    if len(elements) >= max_elements or depth > max_depth:
        return
    try:
        node = a11y.Node(acc)
        description = a11y.describe(node, origin)
    except a11y.ERRORS:
        node, description = None, "Element unavailable=true"
    if node is not None and depth > 0 and node.transparent:
        for child in a11y.children(acc):
            if len(elements) >= max_elements:
                return
            if not a11y.Node(child).hidden:
                _visit(child, depth, max_depth, max_elements, elements, lines, root, window_id, origin)
        return
    index = len(elements)
    elements.append(Cached(node, root, window_id))
    lines.append("  " * depth + f"[{index}] {description}")
    if node is None or depth == max_depth:
        return
    for child in a11y.children(acc):
        if len(elements) >= max_elements:
            return
        if a11y.Node(child).hidden:
            continue
        _visit(child, depth + 1, max_depth, max_elements, elements, lines, root, window_id, origin)


def store(window_id, elements):
    if window_id not in _snapshots and len(_snapshots) >= MAX_SNAPSHOTS:
        _snapshots.pop(next(iter(_snapshots)))
    _snapshots[window_id] = elements


def read_document(root, focused):
    for node in (focused, a11y.Node(root)):
        if node is None:
            continue
        if "Text" in node.ifaces:
            text = a11y.read_text(node.acc, DOCUMENT_LIMIT)
            if text is not None:
                return textutil.clean(text, DOCUMENT_LIMIT)
        if "Value" in node.ifaces:
            return textutil.clean(a11y.read_number(node.acc), DOCUMENT_LIMIT)
    return None


def observe(window_id, max_depth=7, max_elements=350):
    window, root = window_and_root(window_id)
    origin = a11y.origin(window)
    elements, lines = [], []
    _visit(root, 0, max_depth, max_elements, elements, lines, root, window_id, origin)
    store(window_id, elements)
    focused = a11y.focused_in(root)
    return {
        "tree": "\n".join(lines).rstrip(),
        "focusedElement": a11y.describe(focused, origin) if focused is not None else None,
        "documentText": read_document(root, focused),
        "elementCount": len(elements),
    }


def still_matches(cached):
    if cached.node is None:
        return False
    try:
        windows.find(kwin.state(), cached.window_id)
    except ValueError:
        return False
    try:
        current = a11y.Node(cached.node.acc)
    except a11y.ERRORS:
        return False
    if current.fingerprint != cached.node.fingerprint or current.role == 0:
        return False
    return a11y.belongs_to_root(cached.node.acc, cached.root)


def cached_entry(window_id, index):
    windows.find(kwin.state(), window_id)
    elements = _snapshots.get(window_id)
    if elements is None:
        raise RuntimeError(NO_SNAPSHOT)
    if index < 0 or index >= len(elements):
        raise ValueError(BAD_INDEX)
    cached = elements[index]
    if not still_matches(cached):
        _snapshots.pop(window_id, None)
        raise RuntimeError(
            f"O elemento [{index}] mudou ou não existe mais; capture o estado novamente com windows_get_state.")
    return cached


def window_origin(window_id, state=None):
    return a11y.origin(windows.find(state or kwin.state(), window_id))


def inside_window(node, window):
    try:
        return a11y.belongs_to_root(node.acc, a11y.root_for(window))
    except RuntimeError:
        return False


def center_of(node, window_id, state=None, message="O elemento não possui posição na tela."):
    point = a11y.center(node.acc, window_origin(window_id, state))
    if point is None:
        raise RuntimeError(message)
    return point


def family_windows(state, window_id):
    """Other windows of the same process: dialogs, popups and menus it may open."""
    owner = windows.find(state, window_id)
    return {window["id"] for window in state["windows"] if window["pid"] == owner["pid"] and window["id"] != window_id}


def invoke_guarded(node, window_id, action_index):
    """'invoke' when the action returned in time; 'invoke-async' when it is still running but a
    new window of the process (a modal dialog, a menu) appeared; an error otherwise."""
    state = kwin.state()
    if windows.resolve(state, window_id)["id"] != window_id:
        raise RuntimeError(BLOCKED)
    before = family_windows(state, window_id)
    a11y.Atspi.set_timeout(round(INVOKE_WAIT_S * 1000), -1)
    try:
        a11y.do_action(node.acc, action_index)
        return "invoke"
    except GLib.Error:
        bus.pump(0.1)
        state = kwin.state()
        if any(w["id"] == window_id for w in state["windows"]) and family_windows(state, window_id) - before:
            return "invoke-async"
        raise RuntimeError(NOT_RESPONDING) from None
    finally:
        a11y.Atspi.set_timeout(a11y.TIMEOUT_MS, -1)


def invoke_index(node):
    if "Action" not in node.ifaces or node.type in ("Edit", "Document"):
        return None
    return a11y.find_action(node.acc, a11y.INVOKE_ACTIONS)


def click_core(remote, node, window_id):
    # Clique em controle desativado não faz nada; responder "ok" enganaria o agente.
    if not a11y.Node(node.acc).enabled:
        raise RuntimeError("O elemento está desativado; confira o que falta preencher antes de clicar.")
    index = invoke_index(node)
    if index is not None:
        return {"ok": True, "method": invoke_guarded(node, window_id, index)}
    center_of(node, window_id, message="O elemento não possui um ponto clicável.")
    target = windows.activate_for_pointer(
        window_id, lambda state: [center_of(node, window_id, state, "O elemento não possui um ponto clicável.")],
        lambda modal: inside_window(node, modal))
    point = center_of(node, window_id, message="O elemento não possui um ponto clicável.")
    inputs.click_at(remote, point, portal.BTN_LEFT, 1)
    return {"ok": True, "method": "input", "targetWindowId": target}


def click_element(remote, window_id, index):
    cached = cached_entry(window_id, index)
    return click_core(remote, cached.node, cached.window_id)


def focus_for_input(node, window_id):
    """Activates the element's window (or the modal holding it), focuses it, re-checks."""
    center_of(node, window_id)
    target = windows.activate_for_pointer(
        window_id, lambda state: [center_of(node, window_id, state)], lambda modal: inside_window(node, modal))
    a11y.grab_focus(node)
    bus.pump(0.05)
    windows.ensure_ready(target)
    return target


def try_value(node, value):
    """True when the value was written through EditableText/Value (no focus, no keys)."""
    if a11y.writable_text(node):
        return a11y.set_text(node, value)
    if "Value" in node.ifaces and "Text" not in node.ifaces:
        return a11y.set_number(node, value)
    return False


def set_value(remote, window_id, index, value):
    cached = cached_entry(window_id, index)
    node = cached.node
    if "EditableText" in node.ifaces and not node.has(a11y.S.EDITABLE):
        raise RuntimeError("O elemento é somente leitura.")
    if try_value(node, value):
        return {"ok": True, "method": "value-pattern"}
    target = focus_for_input(node, cached.window_id)
    inputs.send_chord(remote, keys.parse_chord("Control+a"))
    inputs.send_keysyms(remote, keys.text_keysyms(value))
    return {"ok": True, "method": "keyboard", "targetWindowId": target}


def _pattern_action(node, wanted, pattern):
    index = a11y.find_action(node.acc, wanted) if "Action" in node.ifaces else None
    if index is None:
        raise RuntimeError(f"O elemento não oferece o padrão {pattern}.")
    a11y.do_action(node.acc, index)


def _expanded(node):
    return node.has(a11y.S.EXPANDED)


def _select(node):
    parent = a11y.parent(node.acc)
    try:
        position = node.acc.get_index_in_parent()
        if parent is not None and "Selection" in (parent.get_interfaces() or []) \
                and a11y.Atspi.Selection.select_child(parent, position):
            return
    except a11y.ERRORS:
        pass
    _pattern_action(node, ("select", "press", "click", "activate"), "SelectionItemPattern")


def _scroll_into_view(node):
    try:
        if a11y.Atspi.Component.scroll_to(node.acc, a11y.Atspi.ScrollType.ANYWHERE):
            return
    except a11y.ERRORS:
        pass
    raise RuntimeError("O elemento não oferece o padrão ScrollItemPattern.")


def secondary_action(window_id, index, action):
    cached = cached_entry(window_id, index)
    node = cached.node
    name = action.strip().lower()
    if name == "invoke":
        action_index = invoke_index(node) if node.type not in ("Edit", "Document") else None
        if action_index is None:
            raise RuntimeError("O elemento não oferece o padrão InvokePattern.")
        return {"ok": True, "method": invoke_guarded(node, cached.window_id, action_index)}
    if name in ("expand", "collapse"):
        if not node.has(a11y.S.EXPANDABLE) and a11y.find_action(node.acc, a11y.EXPAND_ACTIONS) is None:
            raise RuntimeError("O elemento não oferece o padrão ExpandCollapsePattern.")
        if _expanded(node) != (name == "expand"):
            _pattern_action(node, a11y.EXPAND_ACTIONS + a11y.INVOKE_ACTIONS, "ExpandCollapsePattern")
    elif name == "select":
        _select(node)
    elif name == "toggle":
        _pattern_action(node, a11y.TOGGLE_ACTIONS + (("press", "click") if node.has(a11y.S.CHECKABLE) else ()),
                        "TogglePattern")
    elif name in ("scroll into view", "scroll_into_view"):
        _scroll_into_view(node)
    elif name == "focus":
        a11y.grab_focus(node)
    else:
        raise ValueError(BAD_SECONDARY)
    return {"ok": True}
