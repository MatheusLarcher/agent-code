"""form_fields and run_steps targets (AutomationFields.cs) on AT-SPI.

Roots are the window plus same-process windows whose transient chain leads to it (dialogs,
popups) and, while that family is active, the process's popup menus. Each AT-SPI element
belongs to the first root (deepest first) that reaches it.
"""
import a11y
import automation
import kwin
import textutil
import windows

FIELD_TYPES = frozenset(("Edit", "Document", "ComboBox", "List", "ListItem", "CheckBox", "RadioButton", "Button",
                         "SplitButton", "MenuItem", "TabItem", "TreeItem", "Hyperlink", "Slider", "Spinner"))
PART_BUTTON_IDS = frozenset(("SmallDecrement", "SmallIncrement", "LargeDecrement", "LargeIncrement", "DropDown"))
DOCUMENT_PREVIEW_LIMIT = 120
FIELD_VALUE_LIMIT = 80
OPTION_LIMIT = 15
SCAN_LIMIT = 6000
MAX_DEPTH = 60


class Root:
    __slots__ = ("window", "acc", "kind", "depth")

    def __init__(self, window, acc, kind, depth):
        self.window, self.acc, self.kind, self.depth = window, acc, kind, depth

    @property
    def id(self):
        return self.window["id"]

    @property
    def title(self):
        return self.window["title"].strip()


class Item:
    __slots__ = ("node", "root", "label", "offscreen", "empty", "value", "toggle", "selected", "expanded")

    def __init__(self, node, root):
        self.node, self.root = node, root
        self.label = _label(node.acc)
        self.offscreen = not node.showing
        rect = a11y.extents(node.acc)
        self.empty = rect is None or rect[2] < 1 or rect[3] < 1
        self.value = None if node.password else a11y.read_value(node, 500)
        self.toggle = None
        self.selected = node.has(a11y.S.SELECTED)
        if node.type == "RadioButton":
            self.selected = self.selected or node.has(a11y.S.CHECKED)
        elif node.type == "CheckBox" or node.has(a11y.S.CHECKABLE):
            self.toggle = ("indeterminate" if node.has(a11y.S.INDETERMINATE)
                           else "on" if node.has(a11y.S.CHECKED) else "off")
        self.expanded = node.has(a11y.S.EXPANDED) if node.has(a11y.S.EXPANDABLE) else None

    @property
    def type(self):
        return self.node.type

    @property
    def name(self):
        return self.node.name

    @property
    def aid(self):
        return self.node.aid

    @property
    def enabled(self):
        return self.node.enabled

    @property
    def usable(self):
        return self.enabled and not self.offscreen and not self.empty

    @property
    def display(self):
        return self.node.name or self.label


def _label(acc):
    try:
        for relation in acc.get_relation_set() or []:
            if relation.get_relation_type() == a11y.Atspi.RelationType.LABELLED_BY and relation.get_n_targets():
                return relation.get_target(0).get_name() or ""
    except a11y.ERRORS:
        pass
    return ""


def owner_depth(state, window, owner_id):
    current = window
    for depth in range(1, windows.MAX_MODAL_DEPTH + 1):
        parent_id = current["transientFor"]
        if parent_id is None:
            return 0
        if parent_id == owner_id:
            return depth
        try:
            current = windows.find(state, parent_id)
        except ValueError:
            return 0
    return 0


def _visible(window):
    frame = window["frame"]
    return window["visible"] and frame["width"] > 0 and frame["height"] > 0


def roots(window_id, state=None):
    state = state or kwin.state()
    main = windows.find(state, window_id)
    result = [Root(main, a11y.root_for(main), "janela", 0)]
    owned, menus = [], []
    for window in state["windows"]:
        if window["id"] == window_id or window["pid"] != main["pid"] or not _visible(window):
            continue
        if window["menu"]:
            menus.append(window)
            continue
        depth = owner_depth(state, window, window_id)
        if depth > 0:
            owned.append((depth, window))
    owned.sort(key=lambda entry: entry[0])
    candidates = [(window, "diálogo" if window["title"].strip() else "popup", depth) for depth, window in owned]
    family = {window_id} | {window["id"] for _, window in owned}
    if state["active"] in family:
        candidates += [(window, "menu", windows.MAX_MODAL_DEPTH + 1) for window in menus]
    for window, kind, depth in candidates:
        try:
            acc = a11y.root_for(window)
        except RuntimeError:
            continue
        if any(root.acc == acc for root in result):
            continue
        result.append(Root(window, acc, kind, depth))
    return result


def _key(node):
    return node.path or node.fingerprint


def scan(roots_, visible_only, include_text):
    """Per-root item lists (parallel to roots_); deepest roots claim shared elements first."""
    wanted = FIELD_TYPES | {"Text"} if include_text else FIELD_TYPES
    claimed = set()
    result = [[] for _ in roots_]
    for index in sorted(range(len(roots_)), key=lambda i: -roots_[i].depth):
        root = roots_[index]
        stack, seen = [(child, 1) for child in reversed(list(a11y.children(root.acc)))], 0
        while stack and seen < SCAN_LIMIT:
            acc, depth = stack.pop()
            seen += 1
            try:
                node = a11y.Node(acc)
            except a11y.ERRORS:
                continue
            if visible_only and node.hidden:
                continue
            if node.type in wanted and (not visible_only or node.showing):
                key = _key(node)
                if key not in claimed:
                    claimed.add(key)
                    result[index].append(Item(node, root))
            if depth < MAX_DEPTH:
                stack.extend((child, depth + 1) for child in reversed(list(a11y.children(acc))))
    return result


def document_text(item, limit):
    text = a11y.read_text(item.node.acc, limit + 1) if "Text" in item.node.ifaces else None
    return text if text is not None else item.value


def field_value(item):
    if item.node.password:
        return "(senha)"
    if item.toggle is not None:
        return item.toggle
    if item.type == "Document":
        text = document_text(item, DOCUMENT_PREVIEW_LIMIT)
        return None if text is None else textutil.quote(text, DOCUMENT_PREVIEW_LIMIT)
    value = item.value
    if value is None and item.type == "ComboBox":
        names = a11y.selected_names(item.node.acc)
        value = ", ".join(names) if names else None
    is_input = item.type in ("Edit", "ComboBox")
    if value is not None and (is_input or (value and value != item.display)):
        return textutil.quote(value, FIELD_VALUE_LIMIT)
    return "selected" if item.selected else None


def options(acc):
    names, more = [], False

    def walk(parent, nested):
        nonlocal more
        for visited, child in enumerate(a11y.children(parent)):
            if visited >= 40 or more:
                return
            node = a11y.Node(child)
            if node.type == "ListItem":
                if len(names) >= OPTION_LIMIT:
                    more = True
                else:
                    names.append(textutil.quote(node.name, 60))
            elif node.type == "List" and not nested:
                walk(child, True)

    walk(acc, False)
    if more:
        names.append("…")
    return names


def field_line(index, item):
    line = f"{index} {item.type}{'' if item.enabled else '*'} \"{textutil.clean(item.display, 120)}\""
    if item.aid:
        line += f" ({textutil.clean(item.aid, 80)})"
    value = field_value(item)
    if value is not None:
        line += f" = {value}"
    if item.expanded:
        line += " [expandido]"
    if item.type in ("ComboBox", "List"):
        found = options(item.node.acc)
        if found:
            line += f" [opções: {', '.join(found)}]"
    return line


def _title_or_default(title):
    return title if title else "sem título"


def active_root(window_id, roots_, state):
    if any(root.id == state["active"] for root in roots_):
        return state["active"]
    try:
        return windows.resolve(state, window_id)["id"]
    except ValueError:
        return window_id


def build_fields(window_id, max_elements):
    state = kwin.state()
    roots_ = roots(window_id, state)
    scanned = scan(roots_, True, False)
    lines, cached, truncated = [], [], False
    for root, items in zip(roots_, scanned):
        lines.append(f'# {root.kind} "{textutil.clean(_title_or_default(root.title), 160)}" (windowId {root.id})')
        for item in items:
            if item.empty or (item.type == "Button" and item.aid in PART_BUTTON_IDS):
                continue
            if len(cached) >= max_elements:
                truncated = True
                break
            lines.append(field_line(len(cached), item))
            cached.append(automation.Cached(item.node, root.acc, root.id))
    if truncated:
        lines.append(f"… limite de {max_elements} elementos atingido; aumente maxElements para ver o resto.")
    active = active_root(window_id, roots_, state)
    try:
        active_title = windows.find(state, active)["title"].strip()
    except ValueError:
        active_title = ""
    lines.append(f'ativo: "{textutil.clean(_title_or_default(active_title), 160)}" (windowId {active})')
    automation.store(window_id, cached)
    return "\n".join(lines), len(cached), active


def form_fields(window_id, max_elements=300):
    text, count, active = build_fields(window_id, max_elements)
    return {"text": text, "count": count, "targetWindowId": active}


def type_matches(item, wanted):
    return item.type.lower() == wanted.lower()


def _reachable(item, state):
    try:
        return windows.resolve(state, item.root.id)["id"] == item.root.id
    except ValueError:
        return False


def find_targets(window_id, target):
    state = kwin.state()
    items = [item for items in scan(roots(window_id, state), False, False) for item in items]
    if target.get("type"):
        items = [item for item in items if type_matches(item, target["type"])]
    if target.get("automationId") is not None:
        items = [item for item in items if item.aid == target["automationId"]]
    if target.get("name") is not None:
        query = textutil.normalize_name(target["name"])
        if not query:
            return []
        tiered = [(textutil.name_tier(query, item.name, item.label), item) for item in items]
        tiered = [entry for entry in tiered if entry[0] > 0]
        if not tiered:
            return []
        best = min(tier for tier, _ in tiered)
        items = [item for tier, item in tiered if tier == best]
    if len(items) < 2:
        return items
    reachable = [item for item in items if _reachable(item, state)]
    items = reachable or items
    usable = [item for item in items if item.usable]
    return usable or items


def candidate_text(item):
    text = f'{item.type} "{textutil.clean(item.display, 60)}"'
    if item.aid:
        text += f" ({textutil.clean(item.aid, 60)})"
    text += f' em "{textutil.clean(_title_or_default(item.root.title), 60)}" (windowId {item.root.id})'
    if not item.enabled:
        text += " desabilitado"
    if item.offscreen or item.empty:
        text += " fora da tela"
    return text
