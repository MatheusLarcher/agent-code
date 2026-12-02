"""run_steps (AutomationSteps.cs) on AT-SPI: a short sequence of targeted actions, each checked.

Each step finds its target (cached index, or type/automationId/name polled until timeoutMs),
acts on it and confirms the effect; the first failure stops the run. The answer always ends
with the window's current form_fields state.
"""
import time

import a11y
import automation
import bus
import fields
import fill
import inputs
import keys
import kwin
import textutil
import windows

RUN_BUDGET_S = 120.0
POLL_S = 0.1
VERIFY_S = 1.0
FOCUS_VERIFY_S = 0.5
EXPECT_S = 2.0
INPUT_SETTLE_S = 0.15
STATE_ELEMENTS = 300
ERROR_LIMIT = 800
BUDGET_ERROR = "Tempo total da chamada (120 s) esgotado."
ITEM_TYPES = ("ListItem", "TreeItem", "DataItem", "MenuItem")
ITEM_SCAN_LIMIT = 3000


class StepFailure(Exception):
    def __init__(self, message, candidates=None):
        super().__init__(message)
        self.candidates = candidates or []


def _fresh(node):
    return a11y.Node(node.acc)


def _wait_until(condition, window_s):
    end = time.monotonic() + window_s
    while True:
        try:
            if condition():
                return True
        except a11y.ERRORS:
            pass
        if time.monotonic() >= end:
            return False
        bus.pump(0.05)


def _wait_or_fail(step_deadline, run_deadline, timeout_error):
    now = time.monotonic()
    if now >= run_deadline:
        raise StepFailure(BUDGET_ERROR)
    if now >= step_deadline:
        raise StepFailure(timeout_error())
    bus.pump(min(POLL_S, step_deadline - now))


def _window_exists(window_id):
    try:
        windows.find(kwin.state(), window_id)
        return True
    except ValueError:
        return False


def target_text(target):
    parts = []
    if target.get("name") is not None:
        parts.append(f'name="{textutil.clean(target["name"], 80)}"')
    if target.get("automationId") is not None:
        parts.append(f'automationId="{textutil.clean(target["automationId"], 80)}"')
    if target.get("type") is not None:
        parts.append(f"type={target['type']}")
    return " ".join(parts)


def target_json(target):
    if target is None:
        return None
    return {key: target[key] for key in ("index", "name", "automationId", "type", "gone") if target.get(key) is not None}


def error_text(error):
    message = str(error).strip()
    return message[:ERROR_LIMIT] if len(message) > ERROR_LIMIT else message


def failed_step(index, step, error):
    failed = {"i": index, "action": step["action"], "target": target_json(step["target"]), "error": error_text(error)}
    if isinstance(error, StepFailure) and error.candidates:
        failed["candidates"] = error.candidates
    return failed


def locate(window_id, step, step_deadline, run_deadline):
    """(node, window id): the cached element for an index, else the single live match."""
    target = step["target"]
    if target is None:
        raise StepFailure(f"{step['action']} exige target.")
    if target.get("index") is not None:
        cached = automation.cached_entry(window_id, target["index"])
        return cached.node, cached.window_id
    while True:
        matches = fields.find_targets(window_id, target)
        if len(matches) == 1:
            return matches[0].node, matches[0].root.id
        if len(matches) > 1:
            raise StepFailure(
                f"Alvo ambíguo: {len(matches)} elementos correspondem a {target_text(target)}; "
                "refine com type, automationId ou index.",
                [fields.candidate_text(item) for item in matches[:10]])
        _wait_or_fail(step_deadline, run_deadline,
                      lambda: f"Alvo não encontrado em {step['timeoutMs']} ms: {target_text(target)}.")


def step_fill(remote, node, window_id, value, warnings):
    result = fill.fill_core(remote, node, window_id, None, value, False)
    if result.get("clipboardRestored") is False:
        warnings.append(fill.CLIPBOARD_LOST_WARNING)
    if result["verified"] is not True:
        raise StepFailure(
            "O texto foi enviado ao campo, mas o campo não permite reler o valor; o preenchimento NÃO foi conferido.")


def _toggle_state(node):
    current = _fresh(node)
    if current.has(a11y.S.INDETERMINATE):
        return "indeterminate"
    return "on" if current.has(a11y.S.CHECKED) else "off"


def step_toggle(node, value):
    wanted = a11y.TOGGLE_ACTIONS + (("press", "click") if node.has(a11y.S.CHECKABLE) or node.type == "CheckBox" else ())
    index = a11y.find_action(node.acc, wanted) if "Action" in node.ifaces else None
    if index is None:
        raise StepFailure("O elemento não oferece o padrão TogglePattern.")
    if value is None:
        before = _toggle_state(node)
        a11y.do_action(node.acc, index)
        if not _wait_until(lambda: _toggle_state(node) != before, VERIFY_S):
            raise StepFailure(f"O toggle foi enviado, mas o estado continuou {before}.")
        return
    for _ in range(2):
        before = _toggle_state(node)
        if before == value:
            break
        a11y.do_action(node.acc, index)
        _wait_until(lambda: _toggle_state(node) != before, VERIFY_S)
    current = _toggle_state(node)
    if current != value:
        raise StepFailure(f"O elemento ficou {current}, não {value}.")


def _selectable(node):
    """(parent, position) when the parent exposes Selection for this item, else None."""
    parent = a11y.parent(node.acc)
    try:
        if parent is not None and "Selection" in (parent.get_interfaces() or []):
            return parent, node.acc.get_index_in_parent()
    except a11y.ERRORS:
        pass
    return None


def find_items(container, query):
    tiered, stack, seen = [], list(a11y.children(container.acc)), 0
    while stack and seen < ITEM_SCAN_LIMIT:
        acc = stack.pop()
        seen += 1
        try:
            node = a11y.Node(acc)
        except a11y.ERRORS:
            continue
        if node.type in ITEM_TYPES:
            tier = textutil.name_tier(query, node.name)
            if tier:
                tiered.append((node, tier, node.showing))
        stack.extend(a11y.children(acc))
    if not tiered:
        return []
    best = min(tier for _, tier, _ in tiered)
    matches = [entry for entry in tiered if entry[1] == best]
    if len(matches) > 1 and any(visible for _, _, visible in matches):
        matches = [entry for entry in matches if entry[2]]
    return [node for node, _, _ in matches]


def pick_item(remote, item, container, window_id):
    item_name = textutil.normalize_name(item.name)
    selectable = _selectable(item)
    picked = False
    if selectable is not None:
        try:
            picked = bool(a11y.Atspi.Selection.select_child(*selectable))
        except a11y.ERRORS:
            picked = False
    if not picked:
        automation.click_core(remote, item, window_id)

    def selected():
        # ComboBox: o item da lista fica SELECTED ao ser destacado mesmo sem trocar o valor;
        # só vale o texto mostrado pela própria caixa.
        if container is not None and container.type == "ComboBox":
            fresh = _fresh(container)
            shown = fresh.name or a11y.read_value(fresh, 500)
            return textutil.normalize_name(shown) == item_name
        if _fresh(item).has(a11y.S.SELECTED):
            return True
        if container is None:
            return False
        if textutil.normalize_name(a11y.read_value(_fresh(container), 500)) == item_name:
            return True
        return item_name in (textutil.normalize_name(name) for name in a11y.selected_names(container.acc))
    if not _wait_until(selected, VERIFY_S):
        raise StepFailure("O item foi acionado, mas a seleção não se confirmou (nem IsSelected nem o valor da lista).")


def _expanded(node):
    return _fresh(node).has(a11y.S.EXPANDED)


def _expand_action(node):
    if "Action" not in node.ifaces:
        return None
    return a11y.find_action(node.acc, a11y.EXPAND_ACTIONS + (a11y.INVOKE_ACTIONS if node.type == "ComboBox" else ()))


def _collapse(node):
    try:
        if _expanded(node):
            index = _expand_action(node)
            if index is not None:
                a11y.do_action(node.acc, index)
    except a11y.ERRORS:
        pass


def step_select(remote, node, window_id, step, step_deadline, run_deadline):
    item_name = step["value"]
    if item_name is None:
        raise StepFailure("select exige value (nome do item).")
    query = textutil.normalize_name(item_name)
    if _selectable(node) is not None and textutil.normalize_name(node.name) == query:
        pick_item(remote, node, None, window_id)
        return
    expanded_here = False
    action = _expand_action(node) if node.has(a11y.S.EXPANDABLE) or node.type == "ComboBox" else None
    if action is not None and not _expanded(node):
        a11y.do_action(node.acc, action)
        expanded_here = True
        bus.pump(INPUT_SETTLE_S)
    try:
        while True:
            items = find_items(node, query)
            if len(items) == 1:
                pick_item(remote, items[0], node, window_id)
                return
            if len(items) > 1:
                raise StepFailure(f'Alvo ambíguo: {len(items)} itens correspondem a "{textutil.clean(item_name, 80)}".',
                                  [textutil.quote(item.name, 60) for item in items[:10]])
            _wait_or_fail(step_deadline, run_deadline,
                          lambda: f'O item "{textutil.clean(item_name, 80)}" não apareceu na lista em {step["timeoutMs"]} ms.')
    finally:
        if expanded_here:
            _collapse(node)


def step_expand(node):
    action = _expand_action(node)
    if not node.has(a11y.S.EXPANDABLE):
        if action is None:
            raise StepFailure("O elemento não oferece o padrão ExpandCollapsePattern.")
    if _expanded(node):
        return
    if action is None:
        raise StepFailure("O elemento não tem conteúdo para expandir.")
    a11y.do_action(node.acc, action)
    if not _wait_until(lambda: _expanded(node), VERIFY_S):
        raise StepFailure("Expand foi enviado, mas o elemento continuou recolhido.")


def step_focus(node):
    a11y.grab_focus(node)
    if not _wait_until(lambda: _fresh(node).has(a11y.S.FOCUSED), FOCUS_VERIFY_S):
        raise StepFailure("SetFocus foi chamado, mas o elemento não ficou com o foco do teclado.")


def press(remote, window_id, step, step_deadline, run_deadline):
    key = step["value"]
    if key is None:
        raise StepFailure("press exige value.")
    chord = keys.parse_chord(key)
    if step["target"] is not None:
        node, element_window = locate(window_id, step, step_deadline, run_deadline)
        automation.focus_for_input(node, element_window)
    else:
        state = kwin.state()
        windows.find(state, window_id)
        active = state["active"]
        owned = active is not None and (active == window_id or fields.owner_depth(
            state, _find_or_none(state, active), window_id) > 0)
        windows.activate_for_keyboard(active if owned else window_id)
    inputs.send_chord(remote, chord)


def _find_or_none(state, window_id):
    try:
        return windows.find(state, window_id)
    except ValueError:
        return {"transientFor": None}


def _present(window_id, query, wanted_type, exact):
    if not query:
        return False
    roots_ = fields.roots(window_id)
    if (wanted_type is None or wanted_type.lower() == "window") and any(
            query in textutil.normalize_name(root.title) for root in roots_):
        return True
    for items in fields.scan(roots_, True, True):
        for item in items:
            if wanted_type is not None and not fields.type_matches(item, wanted_type):
                continue
            tier = textutil.name_tier(query, item.name, item.label)
            if tier and (not exact or tier == 1):
                return True
    return False


def wait_for(window_id, step, step_deadline, run_deadline):
    target = step["target"]
    if target is None:
        raise StepFailure("wait_for exige target.name ou target.gone.")
    gone = target.get("name") is None
    query = textutil.normalize_name(target.get("name") if not gone else target.get("gone"))
    while True:
        if not _window_exists(window_id):
            if gone:
                return
            raise StepFailure(f'A janela fechou antes de "{target["name"]}" aparecer.')
        try:
            present = _present(window_id, query, target.get("type"), gone)
        except (ValueError, RuntimeError, *a11y.ERRORS):
            present = None
        if present is not None and present != gone:
            return
        _wait_or_fail(step_deadline, run_deadline, lambda: (
            f'"{target["gone"]}" ainda está na tela após {step["timeoutMs"]} ms.' if gone
            else f'"{target["name"]}" não apareceu em {step["timeoutMs"]} ms.'))


def _expect_present(window_id, query):
    if not query or not _window_exists(window_id):
        return False
    roots_ = fields.roots(window_id)
    if any(query in textutil.normalize_name(root.title) for root in roots_):
        return True
    for items in fields.scan(roots_, True, True):
        for item in items:
            if textutil.name_tier(query, item.name, item.label):
                return True
            if not item.node.password and item.value is not None and query in textutil.normalize_name(item.value):
                return True
            # item.value stops at 500 chars; multi-line edits (Kate) need the longer read, like UIA's full Value.
            if item.type in ("Document", "Edit") and not item.node.password and query in textutil.normalize_name(
                    fields.document_text(item, automation.DOCUMENT_LIMIT)):
                return True
    return False


def wait_for_expect(window_id, expect, run_deadline):
    query = textutil.normalize_name(expect)
    end = min(time.monotonic() + EXPECT_S, run_deadline)
    while True:
        try:
            if _expect_present(window_id, query):
                return True
        except Exception:  # noqa: BLE001 — a vanished element only means "not yet"
            pass
        if time.monotonic() >= end:
            return False
        bus.pump(POLL_S)


def final_state(window_id):
    closed = f"A janela (windowId {window_id}) foi fechada; não há mais estado para ler."
    if not _window_exists(window_id):
        return closed, window_id
    try:
        text, _, active = fields.build_fields(window_id, STATE_ELEMENTS)
        return text, active
    except Exception as error:  # noqa: BLE001 — the state is a report, never the failure
        if not _window_exists(window_id):
            return closed, window_id
        return f"Não foi possível ler o estado da janela (windowId {window_id}): {error_text(error)}", window_id


def run_step(remote, window_id, step, run_deadline, warnings):
    step_deadline = min(time.monotonic() + step["timeoutMs"] / 1000, run_deadline)
    action = step["action"]
    if action == "wait_for":
        wait_for(window_id, step, step_deadline, run_deadline)
        return
    if action == "press":
        press(remote, window_id, step, step_deadline, run_deadline)
        bus.pump(INPUT_SETTLE_S)
        return
    node, element_window = locate(window_id, step, step_deadline, run_deadline)
    if action == "fill":
        step_fill(remote, node, element_window, step["value"] or "", warnings)
    elif action == "click":
        automation.click_core(remote, node, element_window)
        bus.pump(INPUT_SETTLE_S)
    elif action == "toggle":
        step_toggle(node, step["value"])
        bus.pump(INPUT_SETTLE_S)
    elif action == "select":
        step_select(remote, node, element_window, step, step_deadline, run_deadline)
        bus.pump(INPUT_SETTLE_S)
    elif action == "expand":
        step_expand(node)
        bus.pump(INPUT_SETTLE_S)
    elif action == "focus":
        step_focus(node)
    else:
        raise StepFailure(f"Ação desconhecida: {action}.")


def run_steps(remote, window_id, steps, expect=None):
    windows.find(kwin.state(), window_id)
    run_deadline = time.monotonic() + RUN_BUDGET_S
    warnings, done, failed = [], 0, None
    for index, step in enumerate(steps):
        try:
            if time.monotonic() >= run_deadline:
                raise StepFailure(BUDGET_ERROR)
            run_step(remote, window_id, step, run_deadline, warnings)
            done += 1
        except Exception as error:  # noqa: BLE001 — every failure is reported as failedStep
            failed = failed_step(index, step, error)
            break
    result = {"ok": False, "done": done, "total": len(steps)}
    if failed is not None:
        result["failedStep"] = failed
    expect_found = None
    if failed is None and expect is not None:
        expect_found = wait_for_expect(window_id, expect, run_deadline)
        result["expectFound"] = expect_found
    result["ok"] = failed is None and expect_found is not False
    state, target = final_state(window_id)
    result["targetWindowId"] = target
    result["state"] = state
    if warnings:
        result["warnings"] = list(dict.fromkeys(warnings))
    return result
