import json
import unittest

import protocol


def _execute(method, params):
    if method == "echo":
        return {"params": params}
    if method == "boom":
        raise RuntimeError("x" * 2000)
    raise ValueError(f"Método não suportado: {method}")


def _run(line):
    return json.loads(protocol.handle_line(line, _execute))


class ProtocolTest(unittest.TestCase):
    def test_blank_line_has_no_response(self):
        self.assertIsNone(protocol.handle_line("   \n", _execute))

    def test_result_echoes_id_and_params(self):
        response = _run('{"id":"1","method":"echo","params":{"a":1}}')
        self.assertEqual(response, {"id": "1", "result": {"params": {"a": 1}}, "error": None})

    def test_property_names_are_case_insensitive_and_params_default_to_empty(self):
        self.assertEqual(_run('{"ID":"2","Method":"echo"}')["result"], {"params": {}})

    def test_unknown_method_message(self):
        response = _run('{"id":"3","method":"nope","params":{}}')
        self.assertEqual(response["error"], {"message": "Método não suportado: nope"})
        self.assertIsNone(response["result"])

    def test_invalid_json_and_shapes(self):
        self.assertTrue(_run("{oops")["error"]["message"].startswith("JSON inválido"))
        self.assertEqual(_run("[1]")["error"]["message"], "A solicitação deve ser um objeto JSON.")
        self.assertEqual(_run('{"id":"","method":"echo"}')["error"]["message"], "id inválido.")
        self.assertEqual(_run('{"id":"4"}')["error"]["message"], "method inválido.")
        self.assertEqual(_run('{"id":"5","method":"echo","params":[]}')["error"]["message"],
                         "params deve ser um objeto.")

    def test_error_is_truncated_to_800(self):
        response = _run('{"id":"6","method":"boom"}')
        self.assertEqual(response["id"], "6")
        self.assertEqual(len(response["error"]["message"]), 800)

    def test_output_is_single_ascii_line(self):
        line = protocol.handle_line('{"id":"7","method":"echo","params":{"t":"Olá\\nação"}}', _execute)
        self.assertNotIn("\n", line)
        line.encode("ascii")
        self.assertEqual(json.loads(line)["result"]["params"]["t"], "Olá\nação")


if __name__ == "__main__":
    unittest.main()
