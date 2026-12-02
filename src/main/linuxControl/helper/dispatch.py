"""Method table (CommandDispatcher.cs): validates params and calls the module that does the work."""
import a11y
import apps
import automation
import capture
import fields
import fill
import inputs
import params as p
import portal
import steps
import windows


def _element_index(args):
    return p.required_int(args, "elementIndex", 0, 9999)


class Dispatcher:
    def __init__(self, state_dir):
        self.state_dir = state_dir
        self.remote = portal.RemoteDesktop(state_dir)
        self._methods = {
            "ping": lambda a: {"ok": True, "platform": "linux"},
            "list_windows": lambda a: windows.list_windows(),
            "list_apps": lambda a: apps.list_apps(),
            "launch_app": lambda a: apps.launch_app(p.required_string(a, "app"), p.string_array(a, "arguments")),
            "activate_window": lambda a: windows.activate_window(p.window_id(a)),
            "screenshot": lambda a: capture.screenshot(
                state_dir, p.window_id(a), p.optional_int(a, "maxWidth", 1600, 64, 8000)),
            "get_accessibility": self._a11y(lambda a: automation.observe(
                p.window_id(a), p.optional_int(a, "maxDepth", 7, 1, 20), p.optional_int(a, "maxElements", 350, 1, 1000))),
            "click": self._click,
            "click_element": self._a11y(lambda a: automation.click_element(self.remote, p.window_id(a), _element_index(a))),
            "type_text": lambda a: inputs.type_text(
                self.remote, p.window_id(a), p.raw_string(a, "text", inputs.TEXT_LIMIT)),
            "press_key": lambda a: inputs.press_key(self.remote, p.window_id(a), p.required_string(a, "key", 200)),
            "scroll": lambda a: inputs.scroll(
                self.remote, p.window_id(a), p.required_double(a, "x"), p.required_double(a, "y"),
                p.required_int(a, "scrollX", -50000, 50000), p.required_int(a, "scrollY", -50000, 50000)),
            "drag": lambda a: inputs.drag(
                self.remote, p.window_id(a), p.required_double(a, "fromX"), p.required_double(a, "fromY"),
                p.required_double(a, "toX"), p.required_double(a, "toY")),
            "set_value": self._a11y(lambda a: automation.set_value(
                self.remote, p.window_id(a), _element_index(a), p.raw_string(a, "value", 100000))),
            "fill": self._a11y(self._fill),
            "secondary_action": self._a11y(lambda a: automation.secondary_action(
                p.window_id(a), _element_index(a), p.required_string(a, "action", 80))),
            "form_fields": self._a11y(lambda a: fields.form_fields(
                p.window_id(a), p.optional_int(a, "maxElements", 300, 1, 1000))),
            "run_steps": self._a11y(lambda a: steps.run_steps(
                self.remote, p.window_id(a), p.steps(a),
                None if p.get(a, "expect") is None else p.required_string(a, "expect", 500))),
        }

    @staticmethod
    def _a11y(handler):
        def run(args):
            a11y.ensure()
            return handler(args)
        return run

    def _click(self, args):
        window_id = p.window_id(args)
        x, y = p.required_double(args, "x"), p.required_double(args, "y")
        button = p.optional_string(args, "button", "left")
        count = p.optional_int(args, "clickCount", 1, 1, 3)
        return inputs.click(self.remote, window_id, x, y, button, count)

    def _fill(self, args):
        window_id = p.window_id(args)
        text = p.raw_string(args, "text", 100000)
        index = None if p.get(args, "elementIndex") is None else _element_index(args)
        return fill.fill(self.remote, window_id, text, index, p.fill_mode(args))

    def execute(self, method, args):
        handler = self._methods.get(method)
        if handler is None:
            raise ValueError(f"Método não suportado: {method}")
        return handler(args)
