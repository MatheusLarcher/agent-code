"""NDJSON request/response framing, equivalent to Program.cs.

One JSON request per line: {"id", "method", "params"} (property names are
case-insensitive). One JSON response per line: {"id", "result", "error"}.
"""
import json

MAX_ERROR_LENGTH = 800


def clean_error(error):
    message = str(error).strip()
    if isinstance(error, KeyError) and error.args:
        message = str(error.args[0]).strip()
    if not message:
        message = type(error).__name__
    return message[:MAX_ERROR_LENGTH]


def _field(obj, name):
    for key, value in obj.items():
        if key.lower() == name:
            return value
    return None


def handle_line(line, execute):
    """Returns the serialized response for one request line, or None for a blank line.

    execute(method, params) -> result; any exception becomes the error message.
    """
    if not line.strip():
        return None
    request_id = None
    try:
        try:
            data = json.loads(line)
        except ValueError as error:
            raise ValueError(f"JSON inválido: {error}") from None
        if data is None:
            raise ValueError("Solicitação JSON vazia.")
        if not isinstance(data, dict):
            raise ValueError("A solicitação deve ser um objeto JSON.")
        raw_id, method, params = _field(data, "id"), _field(data, "method"), _field(data, "params")
        if raw_id is not None and not isinstance(raw_id, str):
            raise ValueError("id inválido.")
        if method is not None and not isinstance(method, str):
            raise ValueError("method inválido.")
        if params is not None and not isinstance(params, dict):
            raise ValueError("params deve ser um objeto.")
        request_id = raw_id
        if raw_id is None or not raw_id.strip() or len(raw_id) > 100:
            raise ValueError("id inválido.")
        if method is None or not method.strip() or len(method) > 80:
            raise ValueError("method inválido.")
        result = execute(method, params if params is not None else {})
        response = {"id": request_id, "result": result, "error": None}
    except Exception as error:  # every failure is reported to the caller, like Program.cs
        response = {"id": request_id or "", "result": None, "error": {"message": clean_error(error)}}
    try:
        return json.dumps(response, ensure_ascii=True, separators=(",", ":"), allow_nan=False)
    except ValueError as error:
        fallback = {"id": request_id or "", "result": None, "error": {"message": clean_error(error)}}
        return json.dumps(fallback, ensure_ascii=True, separators=(",", ":"))
