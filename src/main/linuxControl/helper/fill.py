"""fill: writes a field and checks it (AutomationFill.cs) — value interface, then paste, then keys.

Each path re-reads the field; the call only reports verified=true when the text read back
equals the expected text. Paste goes through Klipper (clipboard.py), restored afterwards.
"""
import a11y
import automation
import bus
import clipboard
import inputs
import keys
import kwin
import textutil
import windows

SETTLE_S = 0.15
UNVERIFIED_WARNING = ("O campo não expõe leitura de valor; o texto foi enviado mas NÃO foi conferido. "
                      "Observe a janela para confirmar.")
CLIPBOARD_LOST_WARNING = "Não foi possível restaurar a área de transferência do usuário; ela ficou com o texto colado."
NO_FOCUS = "Nenhum campo com foco na janela alvo; informe elementIndex ou foque o campo antes."


def _read(node):
    try:
        return a11y.read_value(a11y.Node(node.acc))
    except a11y.ERRORS:
        return None


def _result(method, verified, window_id, restored=True):
    result = {"ok": True, "method": method, "verified": verified, "targetWindowId": window_id}
    warnings = []
    if not verified:
        warnings.append(UNVERIFIED_WARNING)
    if not restored:
        result["clipboardRestored"] = False
        warnings.append(CLIPBOARD_LOST_WARNING)
    if warnings:
        result["warning"] = " ".join(warnings)
    return result


def _plan(text, expected, append, modified):
    """(chunk, replace): append only the new text while the field still holds the original."""
    if append and (not modified or expected is None):
        return text, False
    return (expected if expected is not None else text), True


def _select_for(remote, replace):
    inputs.send_chord(remote, keys.parse_chord("Control+a" if replace else "Control+End"))


def fill_core(remote, node, window_id, focus_target, text, append):
    original = _read(node)
    expected = (original + text if original is not None else None) if append else text
    found = None
    if expected is not None and automation.try_value(node, expected):
        bus.pump(0.05)
        found = _read(node)
        if textutil.fill_matches(found, expected):
            return _result("value", True, focus_target or window_id)
    target = focus_target or automation.focus_for_input(node, window_id)
    # After a failed attempt the field may hold anything: later methods rewrite the whole value.
    modified = found is not None
    restored = True
    input_ran = False

    chunk, replace = _plan(text, expected, append, modified)
    if chunk:
        def paste():
            nonlocal input_ran
            windows.ensure_ready(target)
            input_ran = True
            _select_for(remote, replace)
            inputs.send_chord(remote, keys.parse_chord("Control+v"))
        try:
            restored = clipboard.with_text(chunk, paste)
            bus.pump(SETTLE_S)
            found = _read(node)
            if found is None:
                return _result("paste", False, target, restored)
            if expected is not None and textutil.fill_matches(found, expected):
                return _result("paste", True, target, restored)
        except RuntimeError as error:
            if input_ran or str(error) not in (clipboard.UNAVAILABLE, "A área de transferência está ocupada."):
                raise

    modified = modified or input_ran
    if input_ran and expected is None:
        return _result("paste", False, target, restored)
    chunk, replace = _plan(text, expected, append, modified)
    windows.ensure_ready(target)
    _select_for(remote, replace)
    if replace and not chunk:
        inputs.send_chord(remote, keys.parse_chord("Delete"))
    if chunk:
        inputs.send_keysyms(remote, keys.text_keysyms(chunk))
    bus.pump(SETTLE_S)
    found = _read(node)
    if found is None or expected is None:
        return _result("keys", False, target, restored)
    if textutil.fill_matches(found, expected):
        return _result("keys", True, target, restored)
    message = ("O campo não ficou com o texto esperado após value, colagem e teclas. "
               f'Valor encontrado: "{textutil.truncate(found)}"')
    if not restored:
        message += " " + CLIPBOARD_LOST_WARNING
    raise RuntimeError(message)


def _focused_target(window_id):
    target = windows.activate_for_keyboard(window_id)
    bus.pump(0.05)
    window = windows.find(kwin.state(), target)
    focused = a11y.focused_in(a11y.root_for(window))
    if focused is None:
        raise RuntimeError(NO_FOCUS)
    return focused, target


def fill(remote, window_id, text, index=None, append=False):
    if index is None:
        node, target = _focused_target(window_id)
        return fill_core(remote, node, target, target, text, append)
    cached = automation.cached_entry(window_id, index)
    return fill_core(remote, cached.node, cached.window_id, None, text, append)
