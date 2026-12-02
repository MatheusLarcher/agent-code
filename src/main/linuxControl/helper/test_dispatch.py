"""Modules that import gi/dbus: skipped where the desktop bindings are missing."""
import tempfile
import unittest

try:
    import dispatch
    import fill
    import steps
except ImportError as missing:  # pragma: no cover - depends on the host
    dispatch = None
    SKIP = f"bindings ausentes: {missing}"
else:
    SKIP = ""


@unittest.skipIf(dispatch is None, SKIP)
class DispatchTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.dispatcher = dispatch.Dispatcher(self.temp.name)

    def tearDown(self):
        self.temp.cleanup()

    def test_ping(self):
        self.assertEqual(self.dispatcher.execute("ping", {}), {"ok": True, "platform": "linux"})

    def test_unknown_method(self):
        with self.assertRaisesRegex(ValueError, "^Método não suportado: nope$"):
            self.dispatcher.execute("nope", {})

    def test_params_are_validated_before_any_desktop_call(self):
        with self.assertRaisesRegex(ValueError, "windowId inválido"):
            self.dispatcher.execute("screenshot", {"windowId": "1"})
        with self.assertRaisesRegex(ValueError, "app é obrigatório"):
            self.dispatcher.execute("launch_app", {"app": " "})


@unittest.skipIf(dispatch is None, SKIP)
class PlanTest(unittest.TestCase):
    def test_fill_plan(self):
        self.assertEqual(fill._plan("b", "ab", True, False), ("b", False))
        self.assertEqual(fill._plan("b", "ab", True, True), ("ab", True))
        self.assertEqual(fill._plan("b", None, True, True), ("b", False))
        self.assertEqual(fill._plan("x", "x", False, False), ("x", True))

    def test_failed_step_shape(self):
        step = {"action": "click", "target": {"index": None, "name": "OK", "type": "Button"}}
        self.assertEqual(steps.failed_step(2, step, RuntimeError(" falhou ")),
                         {"i": 2, "action": "click", "target": {"name": "OK", "type": "Button"},
                          "error": "falhou"})
        self.assertIsNone(steps.target_json(None))


if __name__ == "__main__":
    unittest.main()
