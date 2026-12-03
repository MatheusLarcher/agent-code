"""Parameter validation with the same rules and messages as CommandDispatcher.cs.

Property lookup is case-insensitive, like the .NET JsonObject built with
PropertyNameCaseInsensitive.
"""
import math
import re

STEP_ACTIONS = ("fill", "click", "toggle", "select", "expand", "focus", "press", "wait_for")
TARGETED_ACTIONS = ("fill", "click", "toggle", "select", "expand", "focus")
CONTROL_TYPES = (
    "Button", "Calendar", "CheckBox", "ComboBox", "Custom", "DataGrid", "DataItem", "Document",
    "Edit", "Group", "Header", "HeaderItem", "Hyperlink", "Image", "List", "ListItem", "Menu",
    "MenuBar", "MenuItem", "Pane", "ProgressBar", "RadioButton", "ScrollBar", "Separator",
    "Slider", "Spinner", "SplitButton", "StatusBar", "Tab", "TabItem", "Table", "Text", "Thumb",
    "TitleBar", "ToolBar", "ToolTip", "Tree", "TreeItem", "Window",
)
_CONTROL_TYPES_LOWER = {name.lower(): name for name in CONTROL_TYPES}
# KWin internalId: a QUuid rendered with braces.
WINDOW_ID_RE = re.compile(r"^\{[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\}$")


class ParamError(ValueError):
    pass


def known_control_type(name):
    """Canonical .NET ControlType name (case-insensitive), or None."""
    return _CONTROL_TYPES_LOWER.get(str(name).lower())


def get(args, name):
    if name in args:
        return args[name]
    lower = name.lower()
    for key, value in args.items():
        if isinstance(key, str) and key.lower() == lower:
            return value
    return None


def _string_or_none(args, name):
    value = get(args, name)
    if value is None:
        return None
    if not isinstance(value, str):
        raise ParamError(f"{name} deve ser texto.")
    return value


def _int_or_none(args, name):
    value = get(args, name)
    if value is None:
        return None
    if isinstance(value, bool):
        raise ParamError(f"{name} deve ser um número inteiro.")
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    if not isinstance(value, int):
        raise ParamError(f"{name} deve ser um número inteiro.")
    return value


def required_string(args, name, max_length=32000):
    value = _string_or_none(args, name)
    value = value.rstrip() if value is not None else None
    if not value or not value.strip():
        raise ParamError(f"{name} é obrigatório.")
    if len(value) > max_length:
        raise ParamError(f"{name} excede o limite de {max_length} caracteres.")
    return value


def optional_string(args, name, fallback):
    value = _string_or_none(args, name)
    return fallback if value is None else value


def raw_string(args, name, max_length):
    value = _string_or_none(args, name)
    if value is None:
        raise ParamError(f"{name} é obrigatório.")
    if len(value) > max_length:
        raise ParamError(f"{name} excede o limite de {max_length} caracteres.")
    return value


def required_int(args, name, minimum, maximum):
    value = _int_or_none(args, name)
    if value is None:
        raise ParamError(f"{name} é obrigatório.")
    if value < minimum or value > maximum:
        raise ParamError(f"{name} deve estar entre {minimum} e {maximum}.")
    return value


def optional_int(args, name, fallback, minimum, maximum):
    value = _int_or_none(args, name)
    if value is None:
        value = fallback
    if value < minimum or value > maximum:
        raise ParamError(f"{name} deve estar entre {minimum} e {maximum}.")
    return value


def required_double(args, name):
    value = get(args, name)
    if value is None:
        raise ParamError(f"{name} é obrigatório.")
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ParamError(f"{name} inválido.")
    value = float(value)
    if not math.isfinite(value) or value < -100000 or value > 100000:
        raise ParamError(f"{name} inválido.")
    return value


def string_array(args, name):
    array = get(args, name)
    if not isinstance(array, list):
        return []
    if len(array) > 40:
        raise ParamError(f"{name} aceita no máximo 40 itens.")
    result = []
    for item in array:
        if item is None:
            item = ""
        if not isinstance(item, str):
            raise ParamError(f"Itens de {name} devem ser texto.")
        if len(item) > 2000:
            raise ParamError(f"Item de {name} muito longo.")
        result.append(item)
    return result


def window_id(args):
    """Format check only; existence is checked against KWin by the caller."""
    raw = required_string(args, "windowId", 40)
    if not WINDOW_ID_RE.match(raw):
        raise ParamError("windowId inválido.")
    return raw.lower()


def fill_mode(args):
    mode = optional_string(args, "mode", "replace")
    if mode == "replace":
        return False
    if mode == "append":
        return True
    raise ParamError("mode deve ser replace ou append.")


def steps(args):
    array = get(args, "steps")
    if not isinstance(array, list) or not 1 <= len(array) <= 500:
        raise ParamError("steps deve ser uma lista de 1 a 500 passos.")
    result = []
    for i, raw in enumerate(array):
        if not isinstance(raw, dict):
            raise ParamError(f"steps[{i}] deve ser um objeto.")
        try:
            result.append(step(raw))
        except ParamError as error:
            raise ParamError(f"steps[{i}]: {error}") from None
    return result


def step(raw):
    action = required_string(raw, "action", 20)
    if action not in STEP_ACTIONS:
        raise ParamError(f"action inválida: {action}. Use {', '.join(STEP_ACTIONS)}.")
    target = None if get(raw, "target") is None else step_target(get(raw, "target"))
    value = None if get(raw, "value") is None else raw_string(raw, "value", 100000)
    timeout_ms = optional_int(raw, "timeoutMs", 5000, 100, 30000)

    if action in TARGETED_ACTIONS or (action == "press" and target is not None):
        if target is None:
            raise ParamError(f"{action} exige target.")
        if target["index"] is None and target["name"] is None and target["automationId"] is None:
            raise ParamError("target precisa de index, name ou automationId.")
    if action == "wait_for" and (target is None or (target["name"] is None and target["gone"] is None)):
        raise ParamError("wait_for exige target.name ou target.gone.")
    if action == "fill" and value is None:
        raise ParamError("fill exige value.")
    if action in ("select", "press") and (value is None or not value.strip()):
        raise ParamError(f"{action} exige value.")
    if action == "press" and len(value) > 200:
        raise ParamError("value de press excede 200 caracteres.")
    if action == "toggle" and value is not None:
        value = value.strip().lower()
        if value not in ("on", "off"):
            raise ParamError("value de toggle deve ser on ou off.")
    return {"action": action, "target": target, "value": value, "timeoutMs": timeout_ms}


def step_target(raw):
    if not isinstance(raw, dict):
        raise ParamError("target deve ser um objeto.")
    kind = _optional_target_string(raw, "type", 40)
    if kind is not None:
        canonical = known_control_type(kind)
        if canonical is None:
            raise ParamError(f"target.type desconhecido: {kind} (use Button, Edit, CheckBox…).")
        kind = canonical
    return {
        "index": None if get(raw, "index") is None else required_int(raw, "index", 0, 9999),
        "name": _optional_target_string(raw, "name", 500),
        "automationId": _optional_target_string(raw, "automationId", 500),
        "type": kind,
        "gone": _optional_target_string(raw, "gone", 500),
    }


def _optional_target_string(raw, name, max_length):
    return None if get(raw, name) is None else required_string(raw, name, max_length)
