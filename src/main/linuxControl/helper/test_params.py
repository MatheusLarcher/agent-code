import unittest

import params as p

WINDOW = "{2A0EAD56-652C-49EB-8B61-282394DFB2AA}"


class ParamsTest(unittest.TestCase):
    def test_window_id_format(self):
        self.assertEqual(p.window_id({"windowId": WINDOW}), WINDOW.lower())
        for bad in ("123", "2a0ead56-652c-49eb-8b61-282394dfb2aa", "{zz}"):
            with self.assertRaisesRegex(p.ParamError, "windowId inválido"):
                p.window_id({"windowId": bad})
        with self.assertRaisesRegex(p.ParamError, "windowId é obrigatório"):
            p.window_id({})

    def test_lookup_is_case_insensitive(self):
        self.assertEqual(p.required_int({"ElementIndex": 3}, "elementIndex", 0, 9999), 3)

    def test_ints_and_doubles(self):
        self.assertEqual(p.optional_int({}, "maxDepth", 7, 1, 20), 7)
        self.assertEqual(p.optional_int({"maxDepth": 4.0}, "maxDepth", 7, 1, 20), 4)
        with self.assertRaisesRegex(p.ParamError, "entre 1 e 20"):
            p.optional_int({"maxDepth": 21}, "maxDepth", 7, 1, 20)
        with self.assertRaisesRegex(p.ParamError, "inteiro"):
            p.required_int({"x": True}, "x", 0, 1)
        self.assertEqual(p.required_double({"x": 3}, "x"), 3.0)
        with self.assertRaisesRegex(p.ParamError, "x inválido"):
            p.required_double({"x": "3"}, "x")

    def test_strings(self):
        self.assertEqual(p.raw_string({"text": ""}, "text", 10), "")
        with self.assertRaisesRegex(p.ParamError, "key é obrigatório"):
            p.required_string({"key": "  "}, "key", 200)
        with self.assertRaisesRegex(p.ParamError, "limite de 3"):
            p.raw_string({"text": "abcd"}, "text", 3)
        self.assertEqual(p.string_array({}, "arguments"), [])
        self.assertEqual(p.string_array({"arguments": ["a", None]}, "arguments"), ["a", ""])

    def test_fill_mode(self):
        self.assertFalse(p.fill_mode({}))
        self.assertTrue(p.fill_mode({"mode": "append"}))
        with self.assertRaisesRegex(p.ParamError, "replace ou append"):
            p.fill_mode({"mode": "x"})

    def test_steps(self):
        parsed = p.steps({"steps": [
            {"action": "fill", "target": {"name": "Nome", "type": "edit"}, "value": "x"},
            {"action": "toggle", "target": {"index": 2}, "value": " ON "},
            {"action": "press", "value": "ctrl+s"},
            {"action": "wait_for", "target": {"gone": "Salvando"}, "timeoutMs": 200},
        ]})
        self.assertEqual(parsed[0]["target"]["type"], "Edit")
        self.assertEqual(parsed[1]["value"], "on")
        self.assertIsNone(parsed[2]["target"])
        self.assertEqual(parsed[3]["timeoutMs"], 200)

    def test_step_errors_carry_the_index(self):
        cases = [
            ({"steps": []}, "steps deve ser uma lista de 1 a 500 passos."),
            ({"steps": [1]}, "steps[0] deve ser um objeto."),
            ({"steps": [{"action": "fly"}]}, "steps[0]: action inválida: fly"),
            ({"steps": [{"action": "click"}]}, "steps[0]: click exige target."),
            ({"steps": [{"action": "fill", "target": {"name": "a"}}]}, "steps[0]: fill exige value."),
            ({"steps": [{"action": "click", "target": {"type": "Edit"}}]},
             "steps[0]: target precisa de index, name ou automationId."),
            ({"steps": [{"action": "click", "target": {"name": "a", "type": "Bogus"}}]},
             "steps[0]: target.type desconhecido: Bogus"),
            ({"steps": [{"action": "toggle", "target": {"name": "a"}, "value": "maybe"}]},
             "steps[0]: value de toggle deve ser on ou off."),
        ]
        for args, message in cases:
            with self.assertRaises(p.ParamError) as caught:
                p.steps(args)
            self.assertTrue(str(caught.exception).startswith(message), (args, str(caught.exception)))


if __name__ == "__main__":
    unittest.main()
