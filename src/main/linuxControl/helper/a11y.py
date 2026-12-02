"""AT-SPI access for the automation layer (the UI Automation side of the C# helper).

A KWin window is matched to the AT-SPI top-level of its process (same pid) by title and
size. AT-SPI on Wayland only reports coordinates relative to the window, so global
logical px = KWin client geometry origin + the WINDOW-relative extents.
"""
import dbus
import gi

gi.require_version("Atspi", "2.0")
from gi.repository import Atspi, GLib  # noqa: E402

import bus  # noqa: E402
import geometry  # noqa: E402
import textutil  # noqa: E402

TIMEOUT_MS = 1200
NO_TREE = "A janela não expôs uma árvore de acessibilidade."
FOCUS_SCAN_LIMIT = 4000
INVOKE_ACTIONS = ("press", "click", "activate", "invoke", "jump")
EXPAND_ACTIONS = ("showmenu", "expand or contract", "expand", "open")
TOGGLE_ACTIONS = ("toggle", "check", "uncheck")
FOCUS_ACTIONS = ("setfocus",)
ERRORS = (GLib.Error, RuntimeError, TypeError, AttributeError)

_TYPES = (
    ("Button", ("PUSH_BUTTON", "TOGGLE_BUTTON", "PUSH_BUTTON_MENU", "BUTTON")),
    ("CheckBox", ("CHECK_BOX",)), ("RadioButton", ("RADIO_BUTTON",)), ("ComboBox", ("COMBO_BOX",)),
    ("Edit", ("ENTRY", "PASSWORD_TEXT", "EDITBAR")),
    ("Document", ("DOCUMENT_FRAME", "DOCUMENT_TEXT", "DOCUMENT_WEB", "DOCUMENT_EMAIL",
                  "DOCUMENT_PRESENTATION", "DOCUMENT_SPREADSHEET")),
    ("Text", ("LABEL", "STATIC", "HEADING", "PARAGRAPH", "CAPTION")),
    ("List", ("LIST", "LIST_BOX")), ("ListItem", ("LIST_ITEM",)),
    ("MenuItem", ("MENU", "MENU_ITEM", "CHECK_MENU_ITEM", "RADIO_MENU_ITEM", "TEAROFF_MENU_ITEM")),
    ("Menu", ("POPUP_MENU",)), ("MenuBar", ("MENU_BAR",)),
    ("TabItem", ("PAGE_TAB",)), ("Tab", ("PAGE_TAB_LIST",)),
    ("Tree", ("TREE", "TREE_TABLE")), ("TreeItem", ("TREE_ITEM",)), ("Table", ("TABLE",)),
    ("DataItem", ("TABLE_CELL", "TABLE_ROW")), ("HeaderItem", ("COLUMN_HEADER", "ROW_HEADER", "TABLE_COLUMN_HEADER",
                                                             "TABLE_ROW_HEADER")),
    ("Slider", ("SLIDER",)), ("ScrollBar", ("SCROLL_BAR",)), ("ProgressBar", ("PROGRESS_BAR", "LEVEL_BAR")),
    ("Spinner", ("SPIN_BUTTON",)), ("ToolBar", ("TOOL_BAR",)), ("StatusBar", ("STATUS_BAR",)),
    ("ToolTip", ("TOOL_TIP",)), ("Separator", ("SEPARATOR",)), ("Hyperlink", ("LINK",)),
    ("Image", ("IMAGE", "ICON")), ("Window", ("FRAME", "WINDOW", "DIALOG", "ALERT", "FILE_CHOOSER")),
    ("Pane", ("PANEL", "FILLER", "SCROLL_PANE", "VIEWPORT", "SPLIT_PANE", "LAYERED_PANE", "ROOT_PANE",
              "INTERNAL_FRAME", "DESKTOP_FRAME")),
    ("Group", ("GROUPING", "FORM", "SECTION")), ("TitleBar", ("TITLE_BAR",)), ("Calendar", ("CALENDAR",)),
)
ROLE_TYPES = {}
for _type, _names in _TYPES:
    for _name in _names:
        _role = getattr(Atspi.Role, _name, None)
        if _role is not None:
            ROLE_TYPES[int(_role)] = _type
# Unnamed structural nodes are walked through without a line, like UIA's control view.
TRANSPARENT_ROLES = {int(getattr(Atspi.Role, name)) for name in ("FILLER", "PANEL", "UNKNOWN", "REDUNDANT_OBJECT",
                                                                  "SECTION", "LAYERED_PANE", "ROOT_PANE")
                     if hasattr(Atspi.Role, name)}
ROLE_TEXT = int(Atspi.Role.TEXT)
ROLE_PASSWORD = int(Atspi.Role.PASSWORD_TEXT)
S = Atspi.StateType
_ready = False


def ensure():
    """Turns the accessibility bus on (Qt only exports trees while it is on) and sets timeouts."""
    global _ready
    if _ready:
        return
    try:
        props = dbus.Interface(bus.session().get_object("org.a11y.Bus", "/org/a11y/bus"),
                               "org.freedesktop.DBus.Properties")
        if not bool(props.Get("org.a11y.Status", "IsEnabled")):
            props.Set("org.a11y.Status", "IsEnabled", dbus.Boolean(True))
            bus.pump(0.3)
    except dbus.DBusException:
        pass
    Atspi.set_timeout(TIMEOUT_MS, -1)
    _ready = True


class Node:
    """One element read once: name, role, control type, states and interfaces."""
    __slots__ = ("acc", "name", "role", "type", "aid", "states", "ifaces", "path", "description")

    def __init__(self, acc):
        self.acc = acc
        self.name = _safe(acc.get_name, "") or ""
        self.role = int(_safe(acc.get_role, 0) or 0)
        self.aid = _safe(acc.get_accessible_id, "") or ""
        state_set = _safe(acc.get_state_set, None)
        self.states = {int(s) for s in state_set.get_states()} if state_set is not None else set()
        self.ifaces = set(_safe(acc.get_interfaces, []) or [])
        self.path = getattr(acc, "path", None)
        if self.role == ROLE_TEXT:
            self.type = "Edit" if self.has(S.EDITABLE) else "Text"
        else:
            self.type = ROLE_TYPES.get(self.role, "Custom")

    def has(self, state):
        return int(state) in self.states

    @property
    def fingerprint(self):
        return self.name, self.role, self.path

    @property
    def enabled(self):
        return self.has(S.ENABLED) or self.has(S.SENSITIVE)

    @property
    def showing(self):
        return self.has(S.SHOWING)

    @property
    def hidden(self):
        return not self.has(S.SHOWING) and not self.has(S.VISIBLE)

    @property
    def password(self):
        return self.role == ROLE_PASSWORD

    @property
    def transparent(self):
        return self.role in TRANSPARENT_ROLES and not self.name.strip() and not self.aid and not (
            self.ifaces & {"Text", "Value", "Action", "EditableText"})


def _safe(call, fallback, *args):
    try:
        return call(*args)
    except ERRORS:
        return fallback


def children(acc):
    count = _safe(acc.get_child_count, 0) or 0
    for index in range(min(count, 5000)):
        child = _safe(acc.get_child_at_index, None, index)
        if child is not None:
            yield child


def parent(acc):
    return _safe(acc.get_parent, None)


def belongs_to_root(acc, root):
    current = acc
    for _ in range(100):
        if current is None:
            return False
        if current == root:
            return True
        current = parent(current)
    return False


def extents(acc):
    """WINDOW-relative extents, or None when the element has no usable position."""
    try:
        rect = Atspi.Component.get_extents(acc, Atspi.CoordType.WINDOW)
    except ERRORS:
        return None
    if rect is None or rect.width < 0 or rect.height < 0 or (rect.width == 0 and rect.height == 0):
        return None
    return rect.x, rect.y, rect.width, rect.height


def bounds(acc, origin):
    """Global logical {x, y, width, height} using the window client origin, or None."""
    rect = extents(acc)
    if rect is None:
        return None
    return {"x": origin[0] + rect[0], "y": origin[1] + rect[1], "width": rect[2], "height": rect[3]}


def center(acc, origin):
    rect = bounds(acc, origin)
    if rect is None or rect["width"] < 1 or rect["height"] < 1:
        return None
    return round(rect["x"] + rect["width"] / 2), round(rect["y"] + rect["height"] / 2)


def describe(node, origin):
    fields = [node.type]
    name = textutil.clean(node.name, 240)
    if name:
        fields.append(f'name="{name}"')
    aid = textutil.clean(node.aid, 120)
    if aid:
        fields.append(f'id="{aid}"')
    rect = bounds(node.acc, origin)
    if rect is not None:
        fields.append(f"bounds=({rect['x']},{rect['y']},{rect['width']},{rect['height']})")
    if node.has(S.FOCUSED):
        fields.append("focused=true")
    if not node.enabled:
        fields.append("enabled=false")
    if not node.showing:
        fields.append("offscreen=true")
    return " ".join(fields)


def read_text(acc, limit=None):
    try:
        count = Atspi.Text.get_character_count(acc)
        return Atspi.Text.get_text(acc, 0, count if limit is None else min(count, limit))
    except ERRORS:
        return None


def read_number(acc):
    try:
        value = Atspi.Value.get_current_value(acc)
    except ERRORS:
        return None
    return str(int(value)) if float(value).is_integer() else f"{value:g}"


def read_value(node, limit=None):
    """Text content first (edits), then the numeric Value interface; None if unreadable."""
    if "Text" in node.ifaces:
        text = read_text(node.acc, limit)
        if text is not None:
            return text
    if "Value" in node.ifaces:
        return read_number(node.acc)
    return None


def writable_text(node):
    return "EditableText" in node.ifaces and node.has(S.EDITABLE)


def set_text(node, value):
    try:
        return bool(Atspi.EditableText.set_text_contents(node.acc, value))
    except ERRORS:
        return False


def set_number(node, value):
    try:
        return bool(Atspi.Value.set_current_value(node.acc, float(value.replace(",", "."))))
    except (ValueError, *ERRORS):
        return False


def action_names(acc):
    try:
        count = Atspi.Action.get_n_actions(acc)
        return [(Atspi.Action.get_action_name(acc, i) or "").strip().lower() for i in range(count)]
    except ERRORS:
        return []


def find_action(acc, wanted):
    for index, name in enumerate(action_names(acc)):
        if name in wanted:
            return index
    return None


def do_action(acc, index):
    """Runs an action; raises GLib.Error on timeout (a modal loop inside the app)."""
    return bool(Atspi.Action.do_action(acc, index))


def grab_focus(node):
    index = find_action(node.acc, FOCUS_ACTIONS) if "Action" in node.ifaces else None
    if index is not None:
        try:
            if do_action(node.acc, index):
                return True
        except ERRORS:
            pass
    try:
        return bool(Atspi.Component.grab_focus(node.acc))
    except ERRORS:
        return False


def selected_names(acc, limit=15):
    names = []
    try:
        count = Atspi.Selection.get_n_selected_children(acc)
        for index in range(min(count, limit)):
            child = Atspi.Selection.get_selected_child(acc, index)
            if child is not None:
                names.append(_safe(child.get_name, "") or "")
    except ERRORS:
        pass
    return [name for name in names if name]


def focused_in(root, limit=FOCUS_SCAN_LIMIT):
    """The focused element inside root (deepest, editable preferred: Qt keeps stale FOCUSED)."""
    best, best_key, seen = None, None, 0
    stack = [(root, 0)]
    while stack and seen < limit:
        acc, depth = stack.pop()
        seen += 1
        node = Node(acc)
        if depth and node.hidden:
            continue
        if node.has(S.FOCUSED):
            key = (writable_text(node) or node.type in ("Edit", "Document"), depth)
            if best_key is None or key > best_key:
                best, best_key = node, key
        stack.extend((child, depth + 1) for child in children(acc))
    return best


def apps_for_pid(pid):
    ensure()
    desktop = Atspi.get_desktop(0)
    for app in children(desktop):
        if _safe(app.get_process_id, -1) == pid:
            yield app


def root_for(window):
    """The AT-SPI top-level of a KWin window; raises RuntimeError(NO_TREE) when absent."""
    title = textutil.normalize_name(geometry.normalize_title(window["title"]))
    width, height = window["client"]["width"], window["client"]["height"]
    best, best_score = None, None
    for app in apps_for_pid(window["pid"]):
        for top in children(app):
            node = Node(top)
            named = bool(title) and textutil.normalize_name(geometry.normalize_title(node.name)) == title
            rect = extents(top)
            diff = abs(rect[2] - width) + abs(rect[3] - height) if rect else 10 ** 6
            sized = diff <= 4
            if not (named or sized):
                continue
            score = (named and sized, named, node.showing, -diff)
            if best_score is None or score > best_score:
                best, best_score = top, score
    if best is None:
        raise RuntimeError(NO_TREE)
    return best


def origin(window):
    client = window["client"]
    return round(client["x"]), round(client["y"])
